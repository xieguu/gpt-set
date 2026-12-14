const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {
  ImagePluginManager,
  BUILTIN_PLUGINS,
  maskTokenPreview,
  parseAuthSessionPayload,
  compileConsoleUserCode,
} = require('../src/image-plugin');

test('builtin plugins include token-exporter enabled by default', () => {
  const tokenPlugin = BUILTIN_PLUGINS.find((item) => item.id === 'token-exporter');
  assert.ok(tokenPlugin);
  assert.equal(tokenPlugin.type, 'token-export');
  assert.equal(tokenPlugin.installed, true);
});

test('parseAuthSessionPayload extracts token and user metadata safely', () => {
  assert.equal(parseAuthSessionPayload(null), null);
  assert.equal(parseAuthSessionPayload({ user: { email: 'a@example.com' } }), null);

  const parsed = parseAuthSessionPayload({
    user: { id: 'u-1', name: 'Alice', email: 'alice@example.com' },
    expires: '2026-12-31T00:00:00.000Z',
    accessToken: '  tok_demo_abcdefghijklmnopqrstuvwxyz_12345678  ',
  });
  assert.deepEqual(parsed, {
    accessToken: 'tok_demo_abcdefghijklmnopqrstuvwxyz_12345678',
    email: 'alice@example.com',
    userName: 'Alice',
    userId: 'u-1',
    expires: '2026-12-31T00:00:00.000Z',
  });
  assert.equal(maskTokenPreview(parsed.accessToken), 'tok_demo_abcde••••••12345678');
});

test('token-exporter batch writes JSON and TXT files and handles unauthenticated environments', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-token-test-'));
  const userDataDir = path.join(tempRoot, 'userData');
  const exportDir = path.join(tempRoot, 'exports');

  const envs = [
    { id: 'env-1', name: 'acct1@example.com', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-1', proxy: '' },
    { id: 'env-2', name: 'acct2@example.com', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-2', proxy: '' },
  ];

  const mockSession = {
    fromPartition(partition) {
      if (partition === 'persist:gpt-env-1') {
        return {
          cookies: { get: async () => [{ name: 'session', value: 'ok' }] },
          setProxy: async () => {},
          fetch: async () => ({
            ok: true,
            json: async () => ({
              user: { email: 'acct1@example.com', name: 'Acct One', id: 'uid-1' },
              expires: '2026-12-01T12:00:00.000Z',
              accessToken: 'tok_alpha_value_0000000000000001',
            }),
          }),
        };
      }
      return {
        cookies: { get: async () => [] },
        setProxy: async () => {},
        fetch: async () => ({ ok: false, json: async () => ({}) }),
      };
    },
  };

  try {
    const manager = new ImagePluginManager({
      app: {
        getPath: (key) => (key === 'userData' ? userDataDir : exportDir),
      },
      session: mockSession,
      getEnvironments: () => envs,
      getEnvironmentWindows: () => new Map(),
      openEnvironment: async () => ({ opened: false }),
      getMainWindow: () => null,
    });
    await manager.load();

    const batch = await manager.runBatch({
      pluginId: 'token-exporter',
      environmentIds: ['env-1', 'env-2'],
      downloadDir: exportDir,
    });

    assert.equal(batch.exportedCount, 1);
    assert.equal(batch.results.length, 2);
    assert.equal(batch.results[0].ok, true);
    assert.equal(batch.results[0].kind, 'token-export');
    assert.equal(batch.results[0].source, 'partition-session');
    assert.equal(batch.results[1].ok, false);

    const savedJson = JSON.parse(await fs.readFile(batch.batchJsonPath, 'utf8'));
    assert.equal(savedJson.exportedCount, 1);
    assert.equal(savedJson.accounts[0].email, 'acct1@example.com');
    assert.equal(savedJson.accounts[0].accessToken, 'tok_alpha_value_0000000000000001');

    const savedTxt = await fs.readFile(batch.batchTxtPath, 'utf8');
    assert.equal(savedTxt, 'tok_alpha_value_0000000000000001\n');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('mcp-image-bridge is registered in plugin marketplace and syncs inbox images and bridge state', async () => {
  const bridgePlugin = BUILTIN_PLUGINS.find((item) => item.id === 'mcp-image-bridge');
  assert.ok(bridgePlugin);
  assert.equal(bridgePlugin.type, 'image-bridge');
  assert.equal(bridgePlugin.installed, true);

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-bridge-plugin-test-'));
  const userDataDir = path.join(tempRoot, 'userData');
  const exportDir = path.join(tempRoot, 'exports');
  const mcpWorkspace = path.join(tempRoot, 'mcp-workspace');
  const inboxDir = path.join(mcpWorkspace, '.chatgpt-image-inbox');
  await fs.mkdir(inboxDir, { recursive: true });
  // 1x1 valid PNG bytes
  const samplePng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  await fs.writeFile(path.join(inboxDir, 'chatgpt-sample.png'), samplePng);

  const envs = [
    { id: 'env-1', name: 'Work Account', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-1', mcpInstanceId: 'mcp-1', imageBridgeEnabled: true },
  ];
  const syncCalls = [];

  try {
    const manager = new ImagePluginManager({
      app: {
        getPath: (key) => (key === 'userData' ? userDataDir : exportDir),
      },
      getEnvironments: () => envs,
      getEnvironmentWindows: () => new Map(),
      openEnvironment: async () => ({ opened: false }),
      getMainWindow: () => null,
      syncEnvironmentBridge: async (envId, opts) => {
        syncCalls.push({ envId, opts });
        envs[0].imageBridgeEnabled = opts.enabled;
        return {
          bridgeEnabled: opts.enabled,
          mcpInstance: {
            id: 'mcp-1',
            name: '默认工作区',
            port: 8787,
            running: true,
            workspaceRoot: mcpWorkspace,
            captureEndpoint: 'http://127.0.0.1:8787/bridge/capture',
          },
        };
      },
    });
    await manager.load();
    assert.equal(manager.isImageBridgeInstalled(), true);

    await manager.setPluginInstalled('mcp-image-bridge', false);
    assert.equal(manager.isImageBridgeInstalled(), false);

    // Running generate re-enables the plugin and syncs inbox images
    const syncRes = await manager.runBatch({
      pluginId: 'mcp-image-bridge',
      environmentIds: ['env-1'],
      downloadDir: exportDir,
      mode: 'generate',
    });
    assert.equal(manager.isImageBridgeInstalled(), true);
    assert.equal(syncRes.results.length, 1);
    assert.equal(syncRes.results[0].ok, true);
    assert.equal(syncRes.results[0].kind, 'image-bridge');
    assert.equal(syncRes.results[0].bridgeEnabled, true);
    assert.equal(syncRes.results[0].capturedCount, 1);
    assert.equal(syncRes.results[0].syncedCount, 1);
    assert.ok(syncRes.results[0].filePath.startsWith(exportDir));

    // Running disable-bridge unloads bridge for selected environments
    const disableRes = await manager.runBatch({
      pluginId: 'mcp-image-bridge',
      environmentIds: ['env-1'],
      downloadDir: exportDir,
      mode: 'disable-bridge',
    });
    assert.equal(disableRes.results[0].ok, true);
    assert.equal(disableRes.results[0].bridgeEnabled, false);
    assert.equal(envs[0].imageBridgeEnabled, false);
    assert.equal(syncCalls.length, 2);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('js-console-runner evaluates expressions, multi-line async code, console logs, $_, and errors', async () => {
  const consolePlugin = BUILTIN_PLUGINS.find((item) => item.id === 'js-console-runner');
  assert.ok(consolePlugin);
  assert.equal(consolePlugin.type, 'js-console');
  assert.equal(consolePlugin.installed, true);

  assert.equal(compileConsoleUserCode('{ a: 1, b: 2 }').ok, true);
  assert.equal(compileConsoleUserCode(';(async () => { return 99; })();').ok, true);
  assert.match(compileConsoleUserCode(';(async () => { return 99; })();').asyncBody, /^return \(/);
  assert.equal(compileConsoleUserCode('const x = 6;\nx * 7').ok, true);
  assert.equal(compileConsoleUserCode('const y = 10; y + 5;').ok, true);
  assert.equal(compileConsoleUserCode('const = ;').ok, false);

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-console-plugin-test-'));
  const userDataDir = path.join(tempRoot, 'userData');
  const exportDir = path.join(tempRoot, 'exports');

    const pageContext = vm.createContext({
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    TextEncoder,
    fetch: async (url) => {
      if (url === '/api/auth/session') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: { id: 'user-codex-1', name: 'Codex User', email: 'codex@example.com' },
            account: { id: 'acct-codex-99', planType: 'pro' },
            expires: '2027-01-15T00:00:00.000Z',
            accessToken: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyLWNvZGV4LTEifQ.sig',
            sessionToken: 'sess-refresh-tok-xyz',
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    console: { log() {}, info() {}, warn() {}, error() {}, dir() {}, table() {}, clear() {} },
    document: {
      title: 'ChatGPT Mock Page',
      querySelector: (sel) => (sel === '#app' ? { tagName: 'DIV', id: 'app', className: 'main' } : null),
      querySelectorAll: () => [{ tagName: 'P' }, { tagName: 'P' }],
    },
    location: { href: 'https://chatgpt.com/c/123', hostname: 'chatgpt.com' },
  });
  pageContext.window = pageContext;

  const loadedUrls = [];
  const mockWin = {
    isDestroyed: () => false,
    loadURL: async (target) => { loadedUrls.push(target); },
    webContents: {
      isLoadingMainFrame: () => false,
      mainFrame: {
        executeJavaScript: (code) => vm.runInContext(code, pageContext),
      },
    },
  };

  const envs = [
    { id: 'env-1', name: 'Dev Account', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-1' },
  ];
  const winMap = new Map([['env-1', new Set([mockWin])]]);

  try {
    const manager = new ImagePluginManager({
      app: { getPath: (key) => (key === 'userData' ? userDataDir : exportDir) },
      getEnvironments: () => envs,
      getEnvironmentWindows: () => winMap,
      openEnvironment: async () => ({ opened: true }),
      getMainWindow: () => null,
    });
    await manager.load();

    // 1. Multi-line expression + console.log/warn + $$ helper
    const r1 = await manager.runBatch({
      pluginId: 'js-console-runner',
      environmentIds: ['env-1'],
      prompt: 'console.log("title:", document.title);\nconsole.warn("careful");\nconst n = $$("p").length;\nn * 21',
    });
    const item1 = r1.results[0];
    assert.equal(item1.ok, true);
    assert.equal(item1.kind, 'js-console');
    assert.equal(item1.isError, false);
    assert.equal(item1.resultType, 'number');
    assert.equal(item1.resultText, '42');
    assert.equal(item1.logs.length, 2);
    assert.equal(item1.logs[0].level, 'log');
    assert.equal(item1.logs[0].text, 'title: ChatGPT Mock Page');
    assert.equal(item1.logs[1].level, 'warn');

    // 2. $_ references previous return value (42), plus copy()
    const r2 = await manager.runBatch({
      pluginId: 'js-console-runner',
      environmentIds: ['env-1'],
      prompt: 'copy("copied-" + $_); $_ + 8',
    });
    assert.equal(r2.results[0].resultText, '50');
    assert.equal(r2.results[0].copiedText, 'copied-42');

    // 3. Runtime uncaught exception is captured cleanly
    const r3 = await manager.runBatch({
      pluginId: 'js-console-runner',
      environmentIds: ['env-1'],
      prompt: 'throw new Error("custom boom")',
    });
    assert.equal(r3.results[0].ok, true);
    assert.equal(r3.results[0].isError, true);
    assert.match(r3.results[0].errorText, /custom boom/);

    // 4. Custom URL redirect snippet navigates target window to https://www.baidu.com
    const r4 = await manager.runBatch({
      pluginId: 'js-console-runner',
      environmentIds: ['env-1'],
      prompt: 'const targetUrl = "https://www.baidu.com";\nconsole.log("正在跳转到自定义网址:", targetUrl);\ntypeof goto === "function" ? goto(targetUrl) : (setTimeout(() => { location.href = targetUrl; }, 50), `已触发跳转: ${targetUrl}`)',
    });
    assert.equal(r4.results[0].isError, false);
    assert.match(r4.results[0].resultText, /https:\/\/www\.baidu\.com/);
    assert.equal(loadedUrls.length, 1);
    assert.equal(loadedUrls[0], 'https://www.baidu.com');

    // 5. OAuth authorize URL redirect waits for and returns captured http://localhost:1455/auth/callback?... URL
    const sampleAuthUrl = 'https://auth.openai.com/oauth/authorize?client_id=app_EMoamEEZ73f0CkXaXp7hrann&code_challenge=hTZdTZ0Zz-Tu0ShTTSXSblbsNSNN2oCGyMrymCUe6K8&code_challenge_method=S256&codex_cli_simplified_flow=true&id_token_add_organizations=true&prompt=login&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&response_type=code&scope=openid+email+profile+offline_access&state=089a4df169e03684d474e10a1460869f';
    const expectedCbUrl = 'http://localhost:1455/auth/callback?code=ac_demo_998877&state=089a4df169e03684d474e10a1460869f';
    setTimeout(() => {
      manager.notifyCapturedCallbackUrl('env-1', expectedCbUrl);
    }, 30);
    const rOAuth = await manager.runBatch({
      pluginId: 'js-console-runner',
      environmentIds: ['env-1'],
      prompt: `goto(${JSON.stringify(sampleAuthUrl)})`,
    });
    assert.equal(rOAuth.results[0].isError, false);
    assert.equal(rOAuth.results[0].copiedText, expectedCbUrl);
    assert.equal(JSON.parse(rOAuth.results[0].resultText), expectedCbUrl);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('codex-auth-exporter runs PKCE OAuth silently without opening windows and writes CPA type="codex" JSON with rt.1 refresh_token', async () => {
  const { createHash } = require('node:crypto');
  const codexPlugin = BUILTIN_PLUGINS.find((item) => item.id === 'codex-auth-exporter');
  assert.ok(codexPlugin);
  assert.equal(codexPlugin.type, 'codex-auth-export');
  assert.equal(codexPlugin.installed, true);

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-codex-export-test-'));
  const userDataDir = path.join(tempRoot, 'userData');
  const exportDir = path.join(tempRoot, 'exports');

  const envs = [
    { id: 'env-1', name: 'same@example.com', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-1', proxy: '' },
    { id: 'env-2', name: 'same@example.com', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-2', proxy: '' },
    { id: 'env-3', name: 'loggedout@example.com', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-3', proxy: '' },
  ];

  const makeFakeJwt = (payloadObj) => {
    const hdr = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const pay = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
    return `${hdr}.${pay}.rs256sig`;
  };

  let openEnvironmentCalls = 0;
  const pendingChallenges = new Map();

  const mockSession = {
    fromPartition(partition) {
      if (partition === 'persist:gpt-env-1' || partition === 'persist:gpt-env-2') {
        const suffix = partition.endsWith('1') ? '1' : '2';
        return {
          setProxy: async () => {},
          fetch: async (url, init = {}) => {
            const parsed = new URL(url);
            if (parsed.pathname === '/oauth/authorize') {
              assert.equal(parsed.searchParams.get('client_id'), 'app_EMoamEEZ73f0CkXaXp7hrann');
              assert.equal(parsed.searchParams.get('redirect_uri'), 'http://localhost:1455/auth/callback');
              assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
              const state = parsed.searchParams.get('state');
              const challenge = parsed.searchParams.get('code_challenge');
              const code = `authcode_${suffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
              pendingChallenges.set(code, challenge);
              return {
                status: 302,
                ok: false,
                headers: new Map([
                  ['location', `http://localhost:1455/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`],
                ]),
              };
            }
            if (parsed.pathname === '/oauth/token') {
              const form = new URLSearchParams(init.body);
              assert.equal(form.get('grant_type'), 'authorization_code');
              assert.equal(form.get('client_id'), 'app_EMoamEEZ73f0CkXaXp7hrann');
              const code = form.get('code');
              const verifier = form.get('code_verifier');
              const expectedChallenge = pendingChallenges.get(code);
              assert.ok(expectedChallenge, 'Authorization code must match issued challenge');
              assert.equal(createHash('sha256').update(verifier).digest('base64url'), expectedChallenge);

              const nowSec = Math.floor(Date.now() / 1000);
              const plan = suffix === '1' ? 'pro' : 'free';
              return {
                status: 200,
                ok: true,
                json: async () => ({
                  access_token: makeFakeJwt({
                    iat: nowSec,
                    exp: nowSec + 864000,
                    client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
                    'https://api.openai.com/auth': {
                      chatgpt_account_id: `fd9ba362-0000-0000-0000-00000000000${suffix}`,
                      chatgpt_plan_type: plan,
                      chatgpt_user_id: `user-${suffix}`,
                      user_id: `user-${suffix}`,
                    },
                    'https://api.openai.com/profile': {
                      email: 'same@example.com',
                      name: `User ${suffix}`,
                    },
                  }),
                  id_token: makeFakeJwt({
                    iat: nowSec,
                    exp: nowSec + 3600,
                    email: 'same@example.com',
                    name: `User ${suffix}`,
                    aud: ['app_EMoamEEZ73f0CkXaXp7hrann'],
                    'https://api.openai.com/auth': {
                      chatgpt_account_id: `fd9ba362-0000-0000-0000-00000000000${suffix}`,
                      chatgpt_plan_type: plan,
                      chatgpt_user_id: `user-${suffix}`,
                      user_id: `user-${suffix}`,
                    },
                  }),
                  refresh_token: `rt.1.AAB_real_codex_oauth_refresh_token_${suffix}`,
                  expires_in: 864000,
                }),
              };
            }
            return { status: 404, ok: false, json: async () => ({}) };
          },
        };
      }
      return {
        setProxy: async () => {},
        fetch: async () => ({ status: 200, ok: true, headers: new Map() }),
      };
    },
  };

  try {
    const manager = new ImagePluginManager({
      app: { getPath: (key) => (key === 'userData' ? userDataDir : exportDir) },
      session: mockSession,
      getEnvironments: () => envs,
      getEnvironmentWindows: () => new Map(),
      openEnvironment: async () => {
        openEnvironmentCalls += 1;
        return { opened: false };
      },
      getMainWindow: () => null,
    });
    await manager.load();

    // First batch run across 3 environments (mode: silent)
    const batch1 = await manager.runBatch({
      pluginId: 'codex-auth-exporter',
      environmentIds: ['env-1', 'env-2', 'env-3'],
      downloadDir: exportDir,
      mode: 'silent',
    });

    assert.equal(openEnvironmentCalls, 0, 'Silent PKCE extraction must not open browser windows');
    assert.equal(batch1.exportedCount, 2);
    assert.equal(batch1.results[0].ok, true);
    assert.equal(batch1.results[0].kind, 'codex-auth-export');
    assert.equal(batch1.results[0].source, 'partition-session');
    assert.equal(batch1.results[0].planType, 'PRO');
    assert.equal(batch1.results[1].ok, true);
    assert.equal(batch1.results[1].planType, 'FREE');
    assert.equal(batch1.results[2].ok, false);
    assert.notEqual(batch1.results[0].filePath, batch1.results[1].filePath);

    // Second immediate run MUST NOT overwrite batch1's files
    const batch2 = await manager.runBatch({
      pluginId: 'codex-auth-exporter',
      environmentIds: ['env-1'],
      downloadDir: exportDir,
      mode: 'silent',
    });
    assert.equal(batch2.exportedCount, 1);
    assert.notEqual(batch2.results[0].filePath, batch1.results[0].filePath);

    const filesOnDisk = (await fs.readdir(exportDir)).filter((f) => f.endsWith('.json'));
    assert.equal(filesOnDisk.length, 3, 'All 3 exported files must coexist without overwriting');

    const savedAuth1 = JSON.parse(await fs.readFile(batch1.results[0].filePath, 'utf8'));
    assert.deepEqual(Object.keys(savedAuth1), [
      'access_token',
      'account_id',
      'disabled',
      'email',
      'expired',
      'id_token',
      'last_refresh',
      'plan_type',
      'refresh_token',
      'type',
    ]);
    assert.equal(savedAuth1.type, 'codex');
    assert.equal(savedAuth1.disabled, false);
    assert.equal(savedAuth1.account_id, 'fd9ba362-0000-0000-0000-000000000001');
    assert.equal(savedAuth1.email, 'same@example.com');
    assert.equal(savedAuth1.plan_type, 'pro');
    assert.equal(savedAuth1.refresh_token, 'rt.1.AAB_real_codex_oauth_refresh_token_1');
    assert.match(savedAuth1.expired, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    assert.match(savedAuth1.last_refresh, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('oauth-callback-helper opens authorize URLs per environment, outputs captured callback URLs, and closes temporary windows', async () => {
  const oauthPlugin = BUILTIN_PLUGINS.find((item) => item.id === 'oauth-callback-helper');
  assert.ok(oauthPlugin);
  assert.equal(oauthPlugin.type, 'oauth-callback');
  assert.equal(oauthPlugin.installed, true);

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-oauth-cb-test-'));
  const userDataDir = path.join(tempRoot, 'userData');
  const exportDir = path.join(tempRoot, 'exports');

  const envs = [
    { id: 'env-a', name: 'acct-a@example.com', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-a' },
    { id: 'env-b', name: 'acct-b@example.com', baseUrl: 'https://chatgpt.com/', partition: 'persist:gpt-env-b' },
  ];
  const winMap = new Map();
  const openedInitialUrls = [];
  const closedEnvIds = [];

  let manager;
  const openEnvironment = async (id, options = {}) => {
    openedInitialUrls.push({ id, initialUrl: options.initialUrl });
    let destroyed = false;
    const win = {
      isDestroyed: () => destroyed,
      once: () => {},
      removeListener: () => {},
      close: () => {
        destroyed = true;
        closedEnvIds.push(id);
      },
    };
    winMap.set(id, new Set([win]));
    const parsedState = new URL(options.initialUrl).searchParams.get('state') || '';
    setTimeout(() => {
      manager.notifyCapturedCallbackUrl(id, `http://localhost:1455/auth/callback?code=code_for_${id}&state=${parsedState}`);
    }, 15);
    return { opened: true };
  };

  try {
    manager = new ImagePluginManager({
      app: { getPath: (key) => (key === 'userData' ? userDataDir : exportDir) },
      getEnvironments: () => envs,
      getEnvironmentWindows: () => winMap,
      openEnvironment,
      getMainWindow: () => null,
    });
    await manager.load();

    const urlA = 'https://auth.openai.com/oauth/authorize?client_id=app_EMoamEEZ73f0CkXaXp7hrann&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&response_type=code&state=stateA';
    const urlB = 'https://auth.openai.com/oauth/authorize?client_id=app_EMoamEEZ73f0CkXaXp7hrann&redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback&response_type=code&state=stateB';

    const batch = await manager.runBatch({
      pluginId: 'oauth-callback-helper',
      environmentIds: ['env-a', 'env-b'],
      prompt: `${urlA}\n${urlB}`,
      autoEnhance: true,
      mode: 'close-new-window',
    });

    assert.equal(batch.results.length, 2);
    assert.equal(batch.results[0].ok, true);
    assert.equal(batch.results[0].kind, 'oauth-callback');
    assert.equal(batch.results[0].callbackUrl, 'http://localhost:1455/auth/callback?code=code_for_env-a&state=stateA');
    assert.equal(batch.results[0].copiedText, 'http://localhost:1455/auth/callback?code=code_for_env-a&state=stateA');
    assert.equal(batch.results[1].ok, true);
    assert.equal(batch.results[1].callbackUrl, 'http://localhost:1455/auth/callback?code=code_for_env-b&state=stateB');
    assert.deepEqual(openedInitialUrls, [
      { id: 'env-a', initialUrl: urlA },
      { id: 'env-b', initialUrl: urlB },
    ]);

    await new Promise((resolve) => setTimeout(resolve, 320));
    assert.deepEqual(closedEnvIds, ['env-a', 'env-b']);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('local-file-mcp builtin plugin is disabled by default and toggles cleanly', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-local-mcp-plugin-'));
  try {
    const manager = new ImagePluginManager({
      app: { getPath: () => tempRoot },
      session: null,
      getEnvironments: () => [],
      getEnvironmentWindows: () => new Map(),
      openEnvironment: async () => null,
      getMainWindow: () => null,
    });
    await manager.load();

    const plugin = manager.plugins.find((item) => item.id === 'local-file-mcp');
    assert.ok(plugin, 'local-file-mcp builtin plugin should exist');
    assert.equal(plugin.type, 'local-mcp');
    assert.equal(plugin.installed, false);
    assert.equal(manager.isLocalMcpInstalled(), false);

    await manager.setPluginInstalled('local-file-mcp', true);
    assert.equal(manager.isLocalMcpInstalled(), true);

    await manager.setPluginInstalled('local-file-mcp', false);
    assert.equal(manager.isLocalMcpInstalled(), false);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
