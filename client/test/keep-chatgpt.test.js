const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {
  KeepChatGptManager,
  DEFAULT_KEEP_CONFIG,
  normalizeKeepConfig,
  isSupportedChatGptUrl,
  buildKeepChatGptInjectionScript,
} = require('../src/keep-chatgpt');

test('normalizeKeepConfig validates bounds and preserves defaults', () => {
  const cfg = normalizeKeepConfig({
    intervalSeconds: 2,
    buttonHue: 999,
    wideScreen: false,
    dataSecRules: '  secret_token  \r\n\r\n  13800138000  ',
  });
  assert.equal(cfg.intervalSeconds, 10);
  assert.equal(cfg.buttonHue, 180);
  assert.equal(cfg.wideScreen, false);
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.dataSecRules, 'secret_token\n13800138000');
  assert.equal(DEFAULT_KEEP_CONFIG.keepAlive, true);
});

test('isSupportedChatGptUrl matches chatgpt pages and skips checkout/stripe pages', () => {
  assert.equal(isSupportedChatGptUrl('https://chatgpt.com/'), true);
  assert.equal(isSupportedChatGptUrl('https://chatgpt.com/c/1234-5678'), true);
  assert.equal(isSupportedChatGptUrl('https://chat.openai.com/'), true);
  assert.equal(isSupportedChatGptUrl('https://chatgpt.com/checkout/openai_llc/oaics_123'), false);
  assert.equal(isSupportedChatGptUrl('https://pay.openai.com/c/pay/cs_live_123'), false);
  assert.equal(isSupportedChatGptUrl('http://chatgpt.com/'), false);
});

test('KeepChatGptManager persists config, injects live into open windows, blocks tracking, and tears down cleanly', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-keep-test-'));
  const classSet = new Set();

  const pageContext = vm.createContext({
    Response,
    Request,
    URL,
    Proxy,
    WeakSet,
    console: { log() {}, error() {} },
    localStorage: {
      _map: new Map(),
      getItem(k) { return this._map.has(k) ? this._map.get(k) : null; },
      setItem(k, v) { this._map.set(k, String(v)); },
    },
    indexedDB: {
      open: () => ({ onupgradeneeded: null, onsuccess: null, onerror: null }),
    },
    navigator: { sendBeacon: () => true },
    XMLHttpRequest: function () {},
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval: () => 101,
    clearInterval: () => {},
    setTimeout: () => 102,
    clearTimeout: () => {},
    addEventListener() {},
    removeEventListener() {},
    location: { hostname: 'chatgpt.com', origin: 'https://chatgpt.com', href: 'https://chatgpt.com/' },
    fetch: async (url) => new Response(JSON.stringify({ url, expires: '2026-12-31T00:00:00.000Z' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
    document: {
      documentElement: {
        style: { setProperty() {} },
        appendChild() {},
      },
      head: { appendChild() {} },
      body: {
        appendChild() {},
        classList: {
          toggle(cls, force) {
            if (force) classSet.add(cls);
            else classSet.delete(cls);
          },
          remove(...names) { names.forEach((n) => classSet.delete(n)); },
        },
      },
      createElement: () => ({
        style: {},
        setAttribute() {},
        remove() {},
        appendChild() {},
      }),
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  });
  pageContext.window = pageContext;

  const mockWin = {
    isDestroyed: () => false,
    webContents: {
      on() {},
      getURL: () => 'https://chatgpt.com/',
      mainFrame: {
        executeJavaScript: (code) => vm.runInContext(code, pageContext),
      },
    },
  };

  const envs = [{ id: 'env-1', name: 'Main Account', archived: false }];
  const winMap = new Map([['env-1', new Set([mockWin])]]);

  try {
    const manager = new KeepChatGptManager({
      app: { getPath: () => tempRoot },
      getEnvironments: () => envs,
      getEnvironmentWindows: () => winMap,
      openEnvironment: async () => ({ opened: true }),
    });
    await manager.load();

    // Update config and verify live injection
    const updated = await manager.updateConfig({ wideScreen: true, purifyPage: true, interceptTracking: true });
    assert.equal(updated.syncedCount, 1);
    assert.equal(classSet.has('largescreen'), true);
    assert.equal(classSet.has('kpurifypage'), true);

    // Verify tracking fetch is intercepted with 204
    const blockedResp = await pageContext.window.fetch('https://ab.chatgpt.com/v1/initialize');
    assert.equal(blockedResp.status, 204);

    // Verify moderation endpoint is short-circuited when cancelAudit=true
    const modResp = await pageContext.window.fetch('https://chatgpt.com/backend-api/moderations');
    assert.equal(modResp.status, 200);
    assert.deepEqual(await modResp.json(), {});

    // Verify stats reflect 1 blocked tracking request
    const state = await manager.getState();
    assert.equal(state.windows[0].active, true);
    assert.equal(state.windows[0].blockedTrackingCount, 1);

    // Verify teardown removes body classes and deactivates hooks
    await manager.applyToEnvironments({ environmentIds: ['env-1'], mode: 'teardown' });
    assert.equal(classSet.has('largescreen'), false);
    assert.equal(classSet.has('kpurifypage'), false);

    const scriptSyntax = buildKeepChatGptInjectionScript(updated.config);
    assert.doesNotThrow(() => new vm.Script(scriptSyntax));
    // Regression guard: never emit comma-separated selector before ::after (which leaks avatar circle onto message container)
    assert.doesNotMatch(scriptSyntax, /main div\[data-chatgpt-search-unit-key[^\n{};]*,[^\n{};]*::after/);
    // Regression guard: never override generic main .mx-auto in wideScreen mode
    assert.doesNotMatch(scriptSyntax, /body\.largescreen\s+main\s+\.mx-auto/);
    assert.match(scriptSyntax, /--thread-content-max-width:\s*min\(90rem,\s*calc\(100vw\s*-\s*8rem\)\)\s*!important/);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
