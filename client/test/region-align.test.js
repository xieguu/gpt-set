const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  RegionAlignManager,
  parseGeoApiResponse,
  parseCountryOverrides,
  buildAcceptLanguageHeader,
  isValidTimeZone,
} = require('../src/region-align');
const { ImagePluginManager } = require('../src/image-plugin');

test('parseGeoApiResponse supports ip.sb, ipwho.is, ipapi.co, and cloudflare trace formats', () => {
  // 1. ip.sb style
  const ipSb = parseGeoApiResponse(JSON.stringify({
    ip: '146.70.10.2',
    country_code: 'GB',
    country: 'United Kingdom',
    city: 'London',
    timezone: 'Europe/London',
  }), 'https://api.ip.sb/geoip');
  assert.equal(ipSb.ip, '146.70.10.2');
  assert.equal(ipSb.countryCode, 'GB');
  assert.equal(ipSb.timezone, 'Europe/London');
  assert.equal(ipSb.locale, 'en-GB');
  assert.equal(ipSb.precision, 'city');

  // 2. ipwho.is nested timezone.id style (multi-timezone US West Coast)
  const ipWho = parseGeoApiResponse(JSON.stringify({
    success: true,
    ip: '45.33.12.8',
    country_code: 'US',
    country: 'United States',
    city: 'Los Angeles',
    timezone: { id: 'America/Los_Angeles' },
  }), 'https://ipwho.is/?output=json');
  assert.equal(ipWho.timezone, 'America/Los_Angeles');
  assert.equal(ipWho.locale, 'en-US');
  assert.equal(ipWho.precision, 'city');

  // 3. Cloudflare trace fallback + custom countryOverrides
  const overrides = parseCountryOverrides('US=America/Chicago,en-US');
  const trace = parseGeoApiResponse('fl=29f\nip=104.28.1.9\nloc=US\ncolo=ORD\n', 'https://chatgpt.com/cdn-cgi/trace', overrides);
  assert.equal(trace.ip, '104.28.1.9');
  assert.equal(trace.countryCode, 'US');
  assert.equal(trace.timezone, 'America/Chicago');
  assert.equal(trace.locale, 'en-US');
  assert.equal(trace.precision, 'country');

  assert.equal(isValidTimeZone('Europe/London'), true);
  assert.equal(isValidTimeZone('Invalid/Zone_Name'), false);
  assert.equal(buildAcceptLanguageHeader('ja-JP'), 'ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7');
});

test('RegionAlignManager races custom API endpoints, applies CDP timezone/locale, and clears cleanly', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-region-test-'));
  const cdpCommands = [];
  let attached = false;
  let pluginEnabled = true;
  let capturedHeadersCallback = null;

  const mockSession = {
    setProxy: async () => {},
    webRequest: {
      onBeforeSendHeaders(fn) {
        capturedHeadersCallback = fn;
      },
    },
  };

  const mockWin = {
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      isDevToolsOpened: () => false,
      on() {},
      executeJavaScript: async () => ({ tz: 'Asia/Tokyo', lang: 'ja-JP' }),
      debugger: {
        isAttached: () => attached,
        attach: () => { attached = true; },
        detach: () => { attached = false; },
        sendCommand: async (method, params) => {
          cdpCommands.push({ method, params });
        },
      },
    },
  };

  const envs = [{
    id: 'env-jp',
    name: 'JP Account',
    partition: 'persist:gpt-env-jp',
    proxy: 'http://127.0.0.1:7890',
    timezone: 'Asia/Shanghai',
    locale: 'zh-CN',
  }];
  const winMap = new Map([['env-jp', new Set([mockWin])]]);

  try {
    const regionManager = new RegionAlignManager({
      app: { getPath: () => tempRoot },
      session: { fromPartition: () => mockSession },
      getEnvironments: () => envs,
      getEnvironmentWindows: () => winMap,
      persistEnvironments: async () => {},
      isPluginInstalled: () => pluginEnabled,
      getUserAgent: () => 'Mozilla/5.0 Chrome/138.0.0.0',
      fetchWithSession: async (_sess, url) => {
        if (url.includes('broken.example')) throw new Error('HTTP 503');
        return JSON.stringify({
          ip: '203.0.113.88',
          country_code: 'JP',
          city: 'Tokyo',
          timezone: 'Asia/Tokyo',
        });
      },
    });
    await regionManager.load();
    await regionManager.updateConfig({
      apiEndpoints: 'https://broken.example/geo\nhttps://custom-geo.example/json',
      timeoutMs: 2000,
    });

    const pluginManager = new ImagePluginManager({
      app: { getPath: () => tempRoot },
      session: { fromPartition: () => mockSession },
      getEnvironments: () => envs,
      getEnvironmentWindows: () => winMap,
      openEnvironment: async () => ({ opened: true }),
      getMainWindow: () => null,
      getRegionAlignManager: () => regionManager,
    });
    await pluginManager.load();
    assert.equal(pluginManager.isRegionAlignInstalled(), true);

    const batchRes = await pluginManager.runBatch({
      pluginId: 'ip-timezone-align',
      environmentIds: ['env-jp'],
      mode: 'generate',
    });
    assert.equal(batchRes.results[0].ok, true);
    assert.equal(batchRes.results[0].timezone, 'Asia/Tokyo');
    assert.equal(batchRes.results[0].locale, 'ja-JP');
    assert.equal(batchRes.results[0].verifiedInWindow, 'Asia/Tokyo / ja-JP');
    assert.equal(envs[0].timezone, 'Asia/Tokyo');
    assert.equal(attached, true);
    assert.equal(cdpCommands.some((c) => c.method === 'Emulation.setTimezoneOverride' && c.params.timezoneId === 'Asia/Tokyo'), true);

    // Verify Accept-Language header hook
    let sentHeaders = null;
    capturedHeadersCallback({ requestHeaders: { Host: 'chatgpt.com' } }, (out) => { sentHeaders = out.requestHeaders; });
    assert.match(sentHeaders['Accept-Language'], /^ja-JP/);

    // Verify disabling plugin detaches CDP override
    pluginEnabled = false;
    await regionManager.syncAllOpenWindows({ userAgent: 'Mozilla/5.0' });
    assert.equal(attached, false);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
