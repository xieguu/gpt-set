const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  normalizeServerUrl,
  buildSessionTokenCookies,
  extractSessionTokenFromCookies,
  resolvePulledCredentials,
  RemoteAuthManager,
  SESSION_TOKEN_COOKIE_NAME,
} = require('../src/remote-auth');
const { ImagePluginManager } = require('../src/image-plugin');
const { buildPackage } = require('../src/cookie-transfer');
const { createRemoteAccountServer } = require('../../remote-account-server/src/server');

test('normalizeServerUrl enforces HTTPS for remote hosts while allowing loopback HTTP', () => {
  assert.equal(normalizeServerUrl('https://accounts.example.com/api/'), 'https://accounts.example.com/api');
  assert.equal(normalizeServerUrl('http://127.0.0.1:8790/'), 'http://127.0.0.1:8790');
  assert.equal(normalizeServerUrl('http://localhost:8790'), 'http://localhost:8790');
  assert.throws(() => normalizeServerUrl('http://192.168.1.50:8790'), /HTTPS/);
  assert.equal(
    normalizeServerUrl('http://192.168.1.50:8790/', { allowInsecureHttp: true }),
    'http://192.168.1.50:8790',
  );
  assert.throws(() => normalizeServerUrl('https://user:pass@accounts.example.com'), /内嵌账号密码/);
});

test('buildSessionTokenCookies supports both single and chunked NextAuth tokens', () => {
  const shortCookies = buildSessionTokenCookies(
    '__Secure-next-auth.session-token=short-jwe-value; Path=/',
    'https://chatgpt.com/',
    1700000000,
  );
  assert.equal(shortCookies.length, 1);
  assert.equal(shortCookies[0].name, SESSION_TOKEN_COOKIE_NAME);
  assert.equal(shortCookies[0].value, 'short-jwe-value');
  assert.equal(shortCookies[0].secure, true);
  assert.equal(shortCookies[0].httpOnly, true);
  assert.equal(shortCookies[0].hostOnly, true);
  assert.equal(extractSessionTokenFromCookies(shortCookies), 'short-jwe-value');

  const hugeToken = 'A'.repeat(4000) + 'B'.repeat(4000) + 'C'.repeat(200);
  const chunked = buildSessionTokenCookies(hugeToken, 'https://chatgpt.com/', 1700000000);
  assert.equal(chunked.length, 3);
  assert.equal(chunked[0].name, `${SESSION_TOKEN_COOKIE_NAME}.0`);
  assert.equal(chunked[1].name, `${SESSION_TOKEN_COOKIE_NAME}.1`);
  assert.equal(chunked[2].name, `${SESSION_TOKEN_COOKIE_NAME}.2`);
  assert.equal(extractSessionTokenFromCookies(chunked), hugeToken);
});

test('resolvePulledCredentials supports server format, gpt-set-cookie-sessions package, and flat sessionToken', () => {
  // 1. Flat sessionToken only
  const fromToken = resolvePulledCredentials({
    name: 'Flat Token User',
    baseUrl: 'https://chatgpt.com/',
    sessionToken: 'flat-token-123',
  });
  assert.equal(fromToken.cookies.length, 1);
  assert.equal(fromToken.cookies[0].name, SESSION_TOKEN_COOKIE_NAME);
  assert.equal(fromToken.sessionToken, 'flat-token-123');

  // 2. Existing gpt-set-cookie-sessions package format
  const pkg = buildPackage([{
    environment: {
      name: 'Pkg Account',
      provider: 'chatgpt',
      baseUrl: 'https://chatgpt.com/',
      proxy: '',
      locale: 'en-US',
      timezone: 'America/New_York',
      imageBridgeEnabled: true,
    },
    cookies: [{
      name: SESSION_TOKEN_COOKIE_NAME,
      value: 'pkg-session-token-999',
      domain: 'chatgpt.com',
      hostOnly: true,
      path: '/',
      secure: true,
      httpOnly: true,
      session: false,
      expirationDate: 1893456000,
      sameSite: 'lax',
    }],
  }]);
  const fromPkg = resolvePulledCredentials(pkg);
  assert.equal(fromPkg.accountMeta.name, 'Pkg Account');
  assert.equal(fromPkg.cookies.length, 1);
  assert.equal(fromPkg.sessionToken, 'pkg-session-token-999');
});

test('RemoteAuthManager end-to-end: pull SessionToken login, auto-push on close, batch push/pull, and delete', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-remote-e2e-'));
  const serverDataDir = path.join(tempRoot, 'server-data');
  const userDataDir = path.join(tempRoot, 'user-data');
  await fs.mkdir(userDataDir, { recursive: true });

  const srv = await createRemoteAccountServer({
    host: '127.0.0.1',
    port: 0,
    dataDir: serverDataDir,
    apiToken: 'e2e-secret-token',
    encryptionKey: 'e2e-encryption-key',
  });

  // In-memory mock Electron partition cookie store
  const partitionCookies = new Map();
  const getBucket = (partition) => {
    if (!partitionCookies.has(partition)) partitionCookies.set(partition, []);
    return partitionCookies.get(partition);
  };
  const mockElectronSession = {
    fromPartition(partition) {
      return {
        cookies: {
          get: async () => [...getBucket(partition)],
          set: async (details) => {
            const bucket = getBucket(partition);
            const host = new URL(details.url).hostname;
            const item = {
              name: details.name,
              value: details.value,
              domain: details.domain || host,
              hostOnly: !details.domain,
              path: details.path || '/',
              secure: Boolean(details.secure),
              httpOnly: Boolean(details.httpOnly),
              session: details.expirationDate === undefined,
              expirationDate: details.expirationDate ?? null,
              sameSite: details.sameSite || 'unspecified',
            };
            const idx = bucket.findIndex((c) => c.name === item.name && c.domain === item.domain && c.path === item.path);
            if (idx >= 0) bucket[idx] = item;
            else bucket.push(item);
          },
        },
        clearStorageData: async ({ storages } = {}) => {
          if (!storages || storages.includes('cookies')) partitionCookies.set(partition, []);
        },
        clearCache: async () => {},
        flushStorageData: async () => {},
      };
    },
  };

  const envs = [];
  const openedIds = [];
  const syncEvents = [];
  const mockApp = {
    getPath: (name) => (name === 'userData' ? userDataDir : tempRoot),
  };

  const createEnv = async (input) => {
    const id = `env-${envs.length + 1}`;
    const env = {
      id,
      partition: `persist:gpt-env-${id}`,
      archived: false,
      ...input,
    };
    envs.unshift(env);
    return env;
  };
  const updateEnv = async (id, patch) => {
    const env = envs.find((item) => item.id === id);
    assert.ok(env);
    Object.assign(env, patch);
    return env;
  };

  const remoteManager = new RemoteAuthManager({
    app: mockApp,
    session: mockElectronSession,
    getEnvironments: () => envs,
    getEnvironmentWindows: () => new Map(),
    createEnvironment: createEnv,
    updateEnvironment: updateEnv,
    persistEnvironments: async () => {},
    openEnvironment: async (id) => {
      openedIds.push(id);
      return { opened: true, loadError: '' };
    },
    isPluginInstalled: () => true,
    onSyncEvent: (ev) => syncEvents.push(ev),
  });

  const pluginManager = new ImagePluginManager({
    app: mockApp,
    session: mockElectronSession,
    getEnvironments: () => envs,
    getEnvironmentWindows: () => new Map(),
    openEnvironment: async () => ({ opened: true }),
    getMainWindow: () => null,
    getRemoteAuthManager: () => remoteManager,
  });

  try {
    await remoteManager.load();
    await pluginManager.load();

    // Verify builtin plugin registered and enabled by default
    const remotePlugin = pluginManager.plugins.find((p) => p.id === 'remote-account-sync');
    assert.ok(remotePlugin);
    assert.equal(remotePlugin.type, 'remote-auth');
    assert.equal(remotePlugin.installed, true);

    // 1. Save config & test connection
    await remoteManager.updateConfig({
      serverUrl: srv.baseUrl,
      apiToken: 'e2e-secret-token',
      autoPushOnClose: true,
      openWindowAfterPull: true,
    });
    const conn = await remoteManager.testConnection();
    assert.equal(conn.ok, true);
    assert.equal(conn.encrypted, true);
    assert.equal(conn.accountCount, 0);

    // 2. Upload a SessionToken-only account directly to remote server
    const createdAcc = await remoteManager.createRemoteAccountDirectly({
      name: 'Cloud Pro Account',
      email: 'pro@example.com',
      sessionToken: 'initial-session-token-v1',
    });
    assert.ok(createdAcc.id);
    assert.equal(createdAcc.credentialType, 'session-token');

    // 3. Pull and login -> creates new isolated environment, injects synthesized cookie, opens window
    const pullRes = await remoteManager.pullAndLogin({ remoteAccountId: createdAcc.id });
    assert.equal(pullRes.ok, true);
    assert.equal(pullRes.createdNew, true);
    assert.equal(pullRes.cookiesInjected, 1);
    assert.equal(pullRes.opened, true);
    assert.deepEqual(openedIds, [pullRes.environmentId]);

    const linkedEnv = envs.find((e) => e.id === pullRes.environmentId);
    assert.equal(linkedEnv.remoteAccountId, createdAcc.id);
    assert.equal(linkedEnv.accountSource, 'remote');
    const injected = getBucket(linkedEnv.partition);
    assert.equal(injected.length, 1);
    assert.equal(injected[0].name, SESSION_TOKEN_COOKIE_NAME);
    assert.equal(injected[0].value, 'initial-session-token-v1');

    // 4. Simulate browser refreshing session cookies during use, then closing window -> auto-push!
    const sess = mockElectronSession.fromPartition(linkedEnv.partition);
    await sess.cookies.set({
      url: 'https://chatgpt.com/',
      name: SESSION_TOKEN_COOKIE_NAME,
      value: 'refreshed-session-token-v2',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      expirationDate: 1893456000,
    });
    await sess.cookies.set({
      url: 'https://chatgpt.com/',
      name: 'cf_clearance',
      value: 'cf-cookie-val',
      domain: '.chatgpt.com',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      expirationDate: 1893456000,
    });

    const autoPushRes = await remoteManager.handleWindowClosed(linkedEnv.id);
    assert.equal(autoPushRes.skipped, false);
    assert.equal(autoPushRes.action, 'updated');
    assert.equal(autoPushRes.source, 'auto-close');
    assert.equal(autoPushRes.cookieCount, 2);

    // Confirm remote server now holds version 2 with both cookies
    const listed = await remoteManager.listRemoteAccounts();
    assert.equal(listed.accounts.length, 1);
    assert.equal(listed.accounts[0].version, 2);
    assert.equal(listed.accounts[0].cookieCount, 2);
    assert.equal(listed.accounts[0].linkedEnvironmentId, linkedEnv.id);

    // 5. Batch push/pull via ImagePluginManager
    const batchPull = await pluginManager.runBatch({
      pluginId: 'remote-account-sync',
      environmentIds: [linkedEnv.id],
      mode: 'pull',
    });
    assert.equal(batchPull.results.length, 1);
    assert.equal(batchPull.results[0].ok, true);
    assert.equal(batchPull.results[0].kind, 'remote-auth');
    assert.equal(batchPull.results[0].cookieCount, 2);

    // 6. Delete remote account clears linkage without removing local environment
    await remoteManager.deleteRemoteAccount(createdAcc.id);
    assert.equal(envs.length, 1);
    assert.equal(linkedEnv.remoteAccountId, '');
    assert.ok(syncEvents.some((e) => e.type === 'pushed' && e.source === 'auto-close'));
  } finally {
    await srv.close();
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
