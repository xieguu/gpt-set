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
    console: { log() {}, info() {}, warn() {}, error() {}, dir() {}, table() {}, clear() {} },
    document: {
      title: 'ChatGPT Mock Page',
      querySelector: (sel) => (sel === '#app' ? { tagName: 'DIV', id: 'app', className: 'main' } : null),
      querySelectorAll: () => [{ tagName: 'P' }, { tagName: 'P' }],
    },
    location: { href: 'https://chatgpt.com/c/123' },
  });
  pageContext.window = pageContext;

  const mockWin = {
    isDestroyed: () => false,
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
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
