const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { loadEnvFile } = require('./env');
const { EncryptedAccountStore } = require('./store');
const { renderWebAdminHtml } = require('./web-ui');

const SERVICE_NAME = 'gpt-set-remote-account-server';
const SERVICE_VERSION = '1.0.0';
const DEFAULT_MAX_BODY_BYTES = 25 * 1024 * 1024;

function hashToken(value) {
  return createHash('sha256').update(String(value || ''), 'utf8').digest();
}

function tokensEqual(expected, received) {
  if (!expected || !received) return false;
  return timingSafeEqual(hashToken(expected), hashToken(received));
}

function extractRequestToken(req) {
  const authHeader = String(req.headers.authorization || '').trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  const apiKeyHeader = String(req.headers['x-api-key'] || '').trim();
  if (apiKeyHeader) return apiKeyHeader;
  return '';
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendHtml(res, statusCode, html) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html, 'utf8'),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
  });
  res.end(html);
}

async function readJsonBody(req, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const error = new Error(`请求体超过最大限制（${maxBytes} 字节）。`);
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const error = new Error('请求体必须是 JSON 对象。');
      error.statusCode = 400;
      throw error;
    }
    return parsed;
  } catch (error) {
    if (error.statusCode) throw error;
    const parseError = new Error('请求体不是有效的 JSON。');
    parseError.statusCode = 400;
    throw parseError;
  }
}

async function resolveApiToken(dataDir, providedToken = '') {
  const explicit = String(providedToken || '').trim();
  if (explicit) return { token: explicit, generated: false };

  const tokenFile = path.join(path.resolve(dataDir), '.api-token');
  try {
    const existing = (await fs.readFile(tokenFile, 'utf8')).trim();
    if (existing) return { token: existing, generated: false, tokenFile };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const generated = randomBytes(24).toString('hex');
  await fs.mkdir(path.resolve(dataDir), { recursive: true });
  await fs.writeFile(tokenFile, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
  return { token: generated, generated: true, tokenFile };
}

async function createRemoteAccountServer(options = {}) {
  const host = String(options.host ?? process.env.HOST ?? '127.0.0.1').trim() || '127.0.0.1';
  const port = options.port !== undefined ? Number(options.port) : Number(process.env.PORT ?? 8790);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT 必须是 0–65535 之间的整数，当前值：${port}`);
  }
  const dataDir = path.resolve(options.dataDir || process.env.DATA_DIR || path.resolve(__dirname, '..', 'data'));
  const maxBodyBytes = Math.max(1024, Number(options.maxBodyBytes ?? process.env.MAX_BODY_BYTES ?? DEFAULT_MAX_BODY_BYTES));
  const resolvedToken = await resolveApiToken(dataDir, options.apiToken ?? process.env.API_TOKEN ?? '');
  const apiToken = resolvedToken.token;
  const encryptionKey = String(options.encryptionKey ?? process.env.ENCRYPTION_KEY ?? '').trim();

  const store = new EncryptedAccountStore({ dataDir, encryptionKey });
  await store.load();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const method = String(req.method || 'GET').toUpperCase();
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const requestToken = extractRequestToken(req);
      const isAuthed = tokensEqual(apiToken, requestToken);

      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        return sendHtml(res, 200, renderWebAdminHtml());
      }

      if (method === 'GET' && pathname === '/health') {
        const body = {
          ok: true,
          service: SERVICE_NAME,
          version: SERVICE_VERSION,
          authenticated: isAuthed,
        };
        if (isAuthed) {
          body.accountCount = store.records.length;
          body.encrypted = true;
        }
        return sendJson(res, 200, body);
      }

      if (!isAuthed) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized: 缺少或无效的 API Token。' });
      }

      // GET /api/accounts
      if (method === 'GET' && pathname === '/api/accounts') {
        const query = url.searchParams.get('q') || '';
        return sendJson(res, 200, {
          ok: true,
          accounts: store.list({ query }),
        });
      }

      // POST /api/accounts
      if (method === 'POST' && pathname === '/api/accounts') {
        const body = await readJsonBody(req, maxBodyBytes);
        const account = await store.create(body);
        return sendJson(res, 201, { ok: true, account });
      }

      // /api/accounts/:id/credentials
      const credMatch = /^\/api\/accounts\/([^/]+)\/credentials$/.exec(pathname);
      if (credMatch) {
        const accountId = decodeURIComponent(credMatch[1]);
        if (method === 'GET') {
          const result = store.getCredentials(accountId);
          return sendJson(res, 200, { ok: true, ...result });
        }
        if (method === 'PUT' || method === 'PATCH') {
          const body = await readJsonBody(req, maxBodyBytes);
          const account = await store.update(accountId, body);
          return sendJson(res, 200, { ok: true, account });
        }
        return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
      }

      // /api/accounts/:id
      const accountMatch = /^\/api\/accounts\/([^/]+)$/.exec(pathname);
      if (accountMatch) {
        const accountId = decodeURIComponent(accountMatch[1]);
        if (method === 'GET') {
          return sendJson(res, 200, { ok: true, account: store.getMeta(accountId) });
        }
        if (method === 'PUT' || method === 'PATCH') {
          const body = await readJsonBody(req, maxBodyBytes);
          const account = await store.update(accountId, body);
          return sendJson(res, 200, { ok: true, account });
        }
        if (method === 'DELETE') {
          const result = await store.remove(accountId);
          return sendJson(res, 200, { ok: true, ...result });
        }
        return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
      }

      return sendJson(res, 404, { ok: false, error: 'Not Found' });
    } catch (error) {
      const status = Number.isInteger(error?.statusCode) ? error.statusCode : 400;
      return sendJson(res, status, { ok: false, error: error?.message || String(error) });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const baseUrl = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${actualPort}`;

  return {
    server,
    store,
    host,
    port: actualPort,
    baseUrl,
    apiToken,
    tokenGenerated: resolvedToken.generated,
    tokenFile: resolvedToken.tokenFile || '',
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (require.main === module) {
  loadEnvFile();
  createRemoteAccountServer()
    .then((instance) => {
      console.log(`[gpt-set-remote-account-server] 已启动：http://${instance.host}:${instance.port}`);
      console.log(`[gpt-set-remote-account-server] 账号数据目录：${instance.store.dataDir}（AES-256-GCM 加密存储）`);
      if (instance.tokenGenerated) {
        console.log(`[gpt-set-remote-account-server] 首次启动已生成 API_TOKEN（保存于 ${instance.tokenFile}）：`);
        console.log(`  ${instance.apiToken}`);
      } else {
        console.log('[gpt-set-remote-account-server] 已启用 API_TOKEN 鉴权。');
      }

      const shutdown = () => {
        instance.close().then(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((error) => {
      console.error('[gpt-set-remote-account-server] 启动失败:', error);
      process.exit(1);
    });
}

module.exports = {
  SERVICE_NAME,
  SERVICE_VERSION,
  createRemoteAccountServer,
};
