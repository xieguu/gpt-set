const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRemoteAccountServer } = require('../src/server');
const { EncryptedAccountStore } = require('../src/store');

const SAMPLE_COOKIES = [
  {
    name: '__Secure-next-auth.session-token',
    value: 'secret-jwe-token-value-123456',
    domain: 'chatgpt.com',
    hostOnly: true,
    path: '/',
    secure: true,
    httpOnly: true,
    session: false,
    expirationDate: 1893456000,
    sameSite: 'lax',
  },
  {
    name: 'oai-did',
    value: 'device-id-xyz',
    domain: '.chatgpt.com',
    hostOnly: false,
    path: '/',
    secure: true,
    httpOnly: false,
    session: false,
    expirationDate: 1893456000,
    sameSite: 'lax',
  },
];

test('remote-account-server encrypts credentials at rest, enforces auth, and supports CRUD', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gpt-set-remote-srv-'));
  const apiToken = 'test-api-token-987654321';
  const encryptionKey = 'super-secret-master-passphrase';
  const srv = await createRemoteAccountServer({
    host: '127.0.0.1',
    port: 0,
    dataDir,
    apiToken,
    encryptionKey,
  });

  try {
    // 0. Root serves Web Admin UI without leaking API token
    const uiRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(uiRes.status, 200);
    assert.match(uiRes.headers.get('content-type') || '', /text\/html/i);
    const uiHtml = await uiRes.text();
    assert.equal(uiHtml.includes('GPT Set 远端账号管理控制台'), true);
    assert.equal(uiHtml.includes(apiToken), false);
    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(uiHtml);
    assert.ok(scriptMatch);
    assert.doesNotThrow(() => new Function(scriptMatch[1]));

    // 1. Health endpoint reports unauthenticated without token, authenticated with token
    const healthAnon = await (await fetch(`${srv.baseUrl}/health`)).json();
    assert.equal(healthAnon.ok, true);
    assert.equal(healthAnon.authenticated, false);
    assert.equal(healthAnon.accountCount, undefined);

    const unauthList = await fetch(`${srv.baseUrl}/api/accounts`);
    assert.equal(unauthList.status, 401);

    const wrongAuthList = await fetch(`${srv.baseUrl}/api/accounts`, {
      headers: { Authorization: 'Bearer wrong-token' },
    });
    assert.equal(wrongAuthList.status, 401);

    const healthAuthed = await (await fetch(`${srv.baseUrl}/health`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    })).json();
    assert.equal(healthAuthed.authenticated, true);
    assert.equal(healthAuthed.encrypted, true);
    assert.equal(healthAuthed.accountCount, 0);

    // 2. Create account with full Cookie bundle via Authorization Bearer
    const createRes = await fetch(`${srv.baseUrl}/api/accounts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Team Account A',
        email: 'team-a@example.com',
        proxy: 'http://127.0.0.1:7890',
        cookies: SAMPLE_COOKIES,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.ok, true);
    assert.equal(created.account.name, 'Team Account A');
    assert.equal(created.account.credentialType, 'mixed');
    assert.equal(created.account.cookieCount, 2);
    assert.equal(created.account.hasSessionToken, true);
    assert.equal(created.account.cookies, undefined);
    assert.equal(created.account.sessionToken, undefined);

    // 3. Create account with sessionToken only via X-API-Key
    const tokenOnlyRes = await fetch(`${srv.baseUrl}/api/accounts`, {
      method: 'POST',
      headers: {
        'X-API-Key': apiToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Token Only B',
        sessionToken: '__Secure-next-auth.session-token=raw-session-token-only-abc; Path=/',
      }),
    });
    assert.equal(tokenOnlyRes.status, 201);
    const tokenOnly = await tokenOnlyRes.json();
    assert.equal(tokenOnly.account.credentialType, 'session-token');
    assert.equal(tokenOnly.account.cookieCount, 0);
    assert.equal(tokenOnly.account.hasSessionToken, true);

    // 4. Verify disk file is encrypted (plaintext secrets must NOT appear)
    const rawOnDisk = await fs.readFile(path.join(dataDir, 'accounts.json'), 'utf8');
    assert.equal(rawOnDisk.includes('secret-jwe-token-value-123456'), false);
    assert.equal(rawOnDisk.includes('raw-session-token-only-abc'), false);
    assert.equal(rawOnDisk.includes('device-id-xyz'), false);
    assert.equal(rawOnDisk.includes('aes-256-gcm'), true);

    // 5. List endpoint never leaks credentials and supports search
    const listData = await (await fetch(`${srv.baseUrl}/api/accounts?q=Team`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    })).json();
    assert.equal(listData.accounts.length, 1);
    assert.equal(listData.accounts[0].id, created.account.id);
    assert.equal(listData.accounts[0].cookies, undefined);
    assert.equal(listData.accounts[0].encryptedCredentials, undefined);

    // 6. Credentials endpoint decrypts accurately
    const credsA = await (await fetch(`${srv.baseUrl}/api/accounts/${created.account.id}/credentials`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    })).json();
    assert.equal(credsA.credentials.cookies.length, 2);
    assert.equal(credsA.credentials.sessionToken, 'secret-jwe-token-value-123456');

    const credsB = await (await fetch(`${srv.baseUrl}/api/accounts/${tokenOnly.account.id}/credentials`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    })).json();
    assert.equal(credsB.credentials.cookies.length, 0);
    assert.equal(credsB.credentials.sessionToken, 'raw-session-token-only-abc');

    // 7. Update credentials increments version & preserves existing cookies; rejects unauthenticated wipe with 409
    const wipeAttempt = await fetch(`${srv.baseUrl}/api/accounts/${created.account.id}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Team Pro #1',
        cookies: [SAMPLE_COOKIES[1]], // oai-did only, no sessionToken!
        sessionToken: '',
      }),
    });
    assert.equal(wipeAttempt.status, 409);

    const updateRes = await fetch(`${srv.baseUrl}/api/accounts/${created.account.id}/credentials`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sessionToken: 'rotated-session-token-v2',
      }),
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.account.version, 2);
    // Preserved oai-did from v1 while stripping stale v1 session-token cookie
    const credsAfterV2 = srv.store.getCredentials(created.account.id);
    assert.equal(credsAfterV2.credentials.sessionToken, 'rotated-session-token-v2');
    assert.equal(credsAfterV2.credentials.cookies.some((c) => c.name === 'oai-did'), true);
    assert.equal(credsAfterV2.credentials.cookies.some((c) => c.name === '__Secure-next-auth.session-token'), false);

    // 8. Delete removes account cleanly
    const delRes = await fetch(`${srv.baseUrl}/api/accounts/${tokenOnly.account.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    assert.equal(delRes.status, 200);
    const afterDel = await fetch(`${srv.baseUrl}/api/accounts/${tokenOnly.account.id}/credentials`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    assert.equal(afterDel.status, 404);
  } finally {
    await srv.close();
  }

  // 9. Reloading with wrong encryption key fails fast; reloading with right key succeeds
  const badStore = new EncryptedAccountStore({ dataDir, encryptionKey: 'wrong-key' });
  await assert.rejects(() => badStore.load(), /ENCRYPTION_KEY/);

  const goodStore = new EncryptedAccountStore({ dataDir, encryptionKey });
  await goodStore.load();
  assert.equal(goodStore.records.length, 1);
  assert.equal(goodStore.getCredentials(goodStore.records[0].id).credentials.sessionToken, 'rotated-session-token-v2');

  await fs.rm(dataDir, { recursive: true, force: true });
});
