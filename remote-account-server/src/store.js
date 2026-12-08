const fs = require('node:fs/promises');
const path = require('node:path');
const {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
  scryptSync,
} = require('node:crypto');

const STORE_FORMAT = 'gpt-set-remote-accounts';
const STORE_VERSION = 1;
const LIMITS = Object.freeze({
  accounts: 1000,
  cookiesPerAccount: 5000,
  cookieName: 1024,
  cookieValue: 16 * 1024,
  sessionToken: 64 * 1024,
  domain: 255,
  path: 2048,
});
const SAME_SITES = new Set(['unspecified', 'no_restriction', 'lax', 'strict']);

function stripBom(text) {
  return String(text || '').replace(/^\uFEFF/, '');
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertString(value, label, maximum, { empty = true } = {}) {
  if (typeof value !== 'string' || value.length > maximum || (!empty && !value.length)) {
    throw new Error(`${label}格式无效。`);
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`${label}包含无效字符。`);
  }
}

function validateDomain(value) {
  assertString(value, 'Cookie 域名', LIMITS.domain, { empty: false });
  const host = value.replace(/^\./, '').toLowerCase();
  if (!host || host.endsWith('.') || host.includes('..') || !/^[a-z0-9.-]+$/i.test(host)) {
    throw new Error('Cookie 域名格式无效。');
  }
  if (host.length > 253 || host.split('.').some((label) => !label || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label))) {
    throw new Error('Cookie 域名格式无效。');
  }
  return host;
}

function normalizeCookie(cookie) {
  if (!isObject(cookie)) throw new Error('Cookie 项必须是对象。');
  const domain = String(cookie.domain || '').trim();
  validateDomain(domain);
  if (cookie.hostOnly === true && domain.startsWith('.')) {
    throw new Error('host-only Cookie 的域名不能以“.”开头。');
  }
  const cookiePath = String(cookie.path || '/');
  const name = String(cookie.name ?? '');
  const value = String(cookie.value ?? '');
  assertString(name, 'Cookie 名称', LIMITS.cookieName, { empty: false });
  assertString(value, 'Cookie 值', LIMITS.cookieValue);
  assertString(cookiePath, 'Cookie 路径', LIMITS.path, { empty: false });
  if (!cookiePath.startsWith('/')) throw new Error('Cookie 路径必须以“/”开头。');
  const session = cookie.session === true || !Number.isFinite(Number(cookie.expirationDate)) || cookie.expirationDate === null;
  const sameSite = String(cookie.sameSite || 'unspecified').toLowerCase();
  if (!SAME_SITES.has(sameSite)) throw new Error('Cookie SameSite 值无效。');
  const secure = Boolean(cookie.secure);
  if (sameSite === 'no_restriction' && !secure) {
    throw new Error('SameSite=None 的 Cookie 必须启用 Secure。');
  }
  const expirationDate = session ? null : Number(cookie.expirationDate);
  if (!session && (!Number.isFinite(expirationDate) || expirationDate <= 0)) {
    throw new Error('持久 Cookie 的过期时间无效。');
  }
  return {
    name,
    value,
    domain,
    hostOnly: Boolean(cookie.hostOnly),
    path: cookiePath,
    secure,
    httpOnly: Boolean(cookie.httpOnly),
    session,
    expirationDate,
    sameSite,
  };
}

function normalizeBaseUrl(value) {
  const raw = String(value || 'https://chatgpt.com/').trim() || 'https://chatgpt.com/';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('站点地址必须是有效的 HTTPS URL。');
  }
  if (parsed.protocol !== 'https:') throw new Error('站点地址必须使用 HTTPS。');
  return parsed.toString();
}

function normalizeProxy(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('代理地址格式无效。');
  }
  if (!['http:', 'https:', 'socks4:', 'socks5:'].includes(parsed.protocol) || !parsed.hostname || !parsed.port) {
    throw new Error('代理必须为带端口的 http、https、socks4 或 socks5 地址。');
  }
  if (parsed.username || parsed.password || (parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    throw new Error('代理地址不能包含账号、路径、参数或片段。');
  }
  return `${parsed.protocol}//${parsed.host}`;
}

function normalizeSessionToken(value) {
  let raw = String(value ?? '').trim();
  if (!raw) return '';
  // Accept pasted "Cookie" style prefix like "__Secure-next-auth.session-token=..."
  const prefixed = /^__Secure-next-auth\.session-token(?:\.\d+)?=(.+)$/i.exec(raw);
  if (prefixed) raw = prefixed[1].trim();
  if (raw.includes(';')) raw = raw.split(';')[0].trim();
  assertString(raw, 'SessionToken', LIMITS.sessionToken, { empty: false });
  return raw;
}

function extractSessionTokenFromCookies(cookies = []) {
  if (!Array.isArray(cookies) || !cookies.length) return '';
  const exact = cookies.find((c) => c && c.name === '__Secure-next-auth.session-token' && c.value);
  if (exact) return String(exact.value).trim();

  const chunks = cookies
    .map((c) => {
      const m = /^__Secure-next-auth\.session-token\.(\d+)$/.exec(String(c?.name || ''));
      return m ? { idx: Number(m[1]), value: String(c.value || '') } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.idx - b.idx);
  if (chunks.length) return chunks.map((item) => item.value).join('').trim();
  return '';
}

function normalizeTags(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const item of input) {
    const clean = String(item || '').trim().slice(0, 32);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= 16) break;
  }
  return out;
}

function isSessionTokenCookieName(name) {
  const n = String(name || '');
  return n === '__Secure-next-auth.session-token' || /^__Secure-next-auth\.session-token\.\d+$/.test(n);
}

function cleanCookieDomain(domain) {
  return String(domain || '').trim().replace(/^\./, '').toLowerCase();
}

function isPreservableCrossDeviceCookie(cookie, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!cookie || !cookie.name || isSessionTokenCookieName(cookie.name)) return false;
  if (!cookie.session && Number.isFinite(Number(cookie.expirationDate)) && Number(cookie.expirationDate) <= nowSeconds) {
    return false;
  }
  const lower = String(cookie.name).toLowerCase();
  if (lower === 'oai-did' || lower === 'oai-sc' || lower === '_puid') return true;
  const host = cleanCookieDomain(cookie.domain);
  return host === 'openai.com' || host.endsWith('.openai.com');
}

function normalizeMetadata(input = {}, existing = {}) {
  const name = String(input.name ?? existing.name ?? '').trim();
  if (!name || name.length > 80) throw new Error('账号名称必须为 1–80 个字符。');
  const email = String(input.email ?? existing.email ?? '').trim().slice(0, 160);
  const notes = String(input.notes ?? existing.notes ?? '').trim().slice(0, 500);
  const provider = (input.provider ?? existing.provider) === 'custom' ? 'custom' : 'chatgpt';
  const baseUrl = normalizeBaseUrl(input.baseUrl ?? existing.baseUrl);
  const isAutoOrMobileSync = input.preserveEmptyProxy === true
    || ['auto-close', 'token-rotation', 'android-sync'].includes(String(input.source || ''));
  const rawProxyInput = (input.proxy === '' && existing.proxy && isAutoOrMobileSync)
    ? existing.proxy
    : (input.proxy !== undefined ? input.proxy : existing.proxy);
  const proxy = normalizeProxy(rawProxyInput);
  const locale = String(input.locale ?? existing.locale ?? 'zh-CN').trim().slice(0, 32) || 'zh-CN';
  const timezone = String(input.timezone ?? existing.timezone ?? 'Asia/Shanghai').trim().slice(0, 64) || 'Asia/Shanghai';
  const imageBridgeEnabled = input.imageBridgeEnabled !== undefined
    ? Boolean(input.imageBridgeEnabled)
    : (existing.imageBridgeEnabled !== false);
  const tags = input.tags !== undefined ? normalizeTags(input.tags) : (Array.isArray(existing.tags) ? existing.tags : []);
  return {
    name,
    email,
    notes,
    provider,
    baseUrl,
    proxy,
    locale,
    timezone,
    imageBridgeEnabled,
    tags,
  };
}

function normalizeCredentials(input = {}) {
  const rawCookies = Array.isArray(input.cookies) ? input.cookies : [];
  if (rawCookies.length > LIMITS.cookiesPerAccount) {
    throw new Error(`单个账号最多保存 ${LIMITS.cookiesPerAccount} 个 Cookie。`);
  }
  const cookies = rawCookies.map(normalizeCookie);
  const explicitToken = normalizeSessionToken(input.sessionToken ?? input.session_token ?? '');
  const extractedToken = extractSessionTokenFromCookies(cookies);
  const sessionToken = explicitToken || extractedToken;

  if (!cookies.length && !sessionToken) {
    throw new Error('请至少提供 cookies 数组或 sessionToken。');
  }

  let credentialType = 'cookie-bundle';
  if (cookies.length && sessionToken) credentialType = 'mixed';
  else if (sessionToken && !cookies.length) credentialType = 'session-token';

  return {
    credentialType,
    cookies,
    sessionToken,
    cookieCount: cookies.length,
    hasSessionToken: Boolean(sessionToken),
  };
}

async function atomicWriteJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    await fs.copyFile(file, `${file}.bak`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    await fs.rename(temp, file);
  } catch (error) {
    if (!['EEXIST', 'EPERM'].includes(error.code)) throw error;
    await fs.rm(file, { force: true });
    await fs.rename(temp, file);
  }
}

class EncryptedAccountStore {
  constructor({ dataDir, encryptionKey = '' } = {}) {
    this.dataDir = path.resolve(dataDir || path.resolve(__dirname, '..', 'data'));
    this.storeFile = path.join(this.dataDir, 'accounts.json');
    this.keyFile = path.join(this.dataDir, '.encryption-key');
    this.providedKey = String(encryptionKey || '').trim();
    this.saltHex = '';
    this.derivedKey = null;
    this.records = [];
    this.writeQueue = Promise.resolve();
  }

  async resolveMasterSecret() {
    if (this.providedKey) return this.providedKey;
    try {
      const existing = (await fs.readFile(this.keyFile, 'utf8')).trim();
      if (existing) return existing;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const generated = randomBytes(32).toString('hex');
    await fs.mkdir(this.dataDir, { recursive: true });
    await fs.writeFile(this.keyFile, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
    return generated;
  }

  deriveAesKey(secret, saltHex) {
    return scryptSync(secret, Buffer.from(saltHex, 'hex'), 32);
  }

  encryptCredentials(credentialsPayload) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.derivedKey, iv);
    const plaintext = Buffer.from(JSON.stringify(credentialsPayload), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      alg: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: ciphertext.toString('base64'),
    };
  }

  decryptCredentials(envelope) {
    if (!isObject(envelope) || envelope.alg !== 'aes-256-gcm') {
      throw new Error('加密凭证格式无效。');
    }
    const iv = Buffer.from(String(envelope.iv || ''), 'base64');
    const tag = Buffer.from(String(envelope.tag || ''), 'base64');
    const ciphertext = Buffer.from(String(envelope.data || ''), 'base64');
    const decipher = createDecipheriv('aes-256-gcm', this.derivedKey, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(plaintext);
  }

  publicView(record) {
    return {
      id: record.id,
      name: record.name,
      email: record.email || '',
      notes: record.notes || '',
      provider: record.provider || 'chatgpt',
      baseUrl: record.baseUrl || 'https://chatgpt.com/',
      proxy: record.proxy || '',
      locale: record.locale || 'zh-CN',
      timezone: record.timezone || 'Asia/Shanghai',
      imageBridgeEnabled: record.imageBridgeEnabled !== false,
      tags: Array.isArray(record.tags) ? [...record.tags] : [],
      credentialType: record.credentialType || 'cookie-bundle',
      cookieCount: Number(record.cookieCount || 0),
      hasSessionToken: Boolean(record.hasSessionToken),
      version: Number(record.version || 1),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      lastSyncedAt: record.lastSyncedAt || record.updatedAt,
    };
  }

  async load() {
    await fs.mkdir(this.dataDir, { recursive: true });
    const secret = await this.resolveMasterSecret();

    const tryRead = async (file) => {
      const raw = await fs.readFile(file, 'utf8');
      const parsed = JSON.parse(stripBom(raw));
      if (!isObject(parsed) || parsed.format !== STORE_FORMAT || !Array.isArray(parsed.accounts) || !parsed.saltHex) {
        throw new Error('远端账号存储文件格式无效。');
      }
      return parsed;
    };

    let parsed = null;
    try {
      parsed = await tryRead(this.storeFile);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        try {
          parsed = await tryRead(`${this.storeFile}.bak`);
        } catch {
          throw new Error(`无法加载远端账号存储：${error.message}`);
        }
      }
    }

    if (!parsed) {
      this.saltHex = randomBytes(16).toString('hex');
      this.derivedKey = this.deriveAesKey(secret, this.saltHex);
      this.records = [];
      await this.persist();
      return;
    }

    this.saltHex = String(parsed.saltHex);
    this.derivedKey = this.deriveAesKey(secret, this.saltHex);
    this.records = parsed.accounts;

    // Verify decryption key on first record if present so misconfigured key fails early
    if (this.records.length && this.records[0]?.encryptedCredentials) {
      try {
        this.decryptCredentials(this.records[0].encryptedCredentials);
      } catch {
        throw new Error('ENCRYPTION_KEY 与已有加密账号存储不匹配，无法解密凭证。');
      }
    }
  }

  async persist() {
    const snapshot = {
      format: STORE_FORMAT,
      version: STORE_VERSION,
      saltHex: this.saltHex,
      updatedAt: new Date().toISOString(),
      accounts: JSON.parse(JSON.stringify(this.records)),
    };
    const task = this.writeQueue.then(() => atomicWriteJson(this.storeFile, snapshot));
    this.writeQueue = task.catch(() => {});
    await task;
  }

  list({ query = '' } = {}) {
    const q = String(query || '').trim().toLowerCase();
    return this.records
      .filter((rec) => {
        if (!q) return true;
        return [rec.id, rec.name, rec.email, rec.notes, rec.baseUrl, ...(rec.tags || [])]
          .some((field) => String(field || '').toLowerCase().includes(q));
      })
      .map((rec) => this.publicView(rec));
  }

  findRecord(id) {
    const cleanId = String(id || '').trim();
    const found = this.records.find((rec) => rec.id === cleanId);
    if (!found) {
      const error = new Error('远端账号不存在。');
      error.statusCode = 404;
      throw error;
    }
    return found;
  }

  getMeta(id) {
    return this.publicView(this.findRecord(id));
  }

  getCredentials(id) {
    const record = this.findRecord(id);
    const decrypted = this.decryptCredentials(record.encryptedCredentials);
    return {
      account: this.publicView(record),
      credentials: {
        credentialType: record.credentialType,
        cookies: Array.isArray(decrypted.cookies) ? decrypted.cookies : [],
        sessionToken: String(decrypted.sessionToken || ''),
        version: Number(record.version || 1),
        updatedAt: record.updatedAt,
      },
    };
  }

  async create(input = {}) {
    if (this.records.length >= LIMITS.accounts) {
      throw new Error(`远端存储最多保存 ${LIMITS.accounts} 个账号。`);
    }
    const requestedId = String(input.id || '').trim();
    if (requestedId && this.records.some((r) => r.id === requestedId)) {
      if (input.upsert) {
        return this.update(requestedId, input);
      }
      const error = new Error('指定的账号 ID 已存在。');
      error.statusCode = 409;
      throw error;
    }
    if (requestedId && !/^[a-zA-Z0-9_-]{1,64}$/.test(requestedId)) {
      throw new Error('自定义账号 ID 仅支持 1–64 位字母、数字、下划线或连字符。');
    }

    const meta = normalizeMetadata(input);
    const creds = normalizeCredentials(input.credentials && isObject(input.credentials) ? input.credentials : input);
    const now = new Date().toISOString();
    const record = {
      id: requestedId || randomUUID(),
      ...meta,
      credentialType: creds.credentialType,
      cookieCount: creds.cookieCount,
      hasSessionToken: creds.hasSessionToken,
      version: 1,
      createdAt: now,
      updatedAt: now,
      lastSyncedAt: now,
      encryptedCredentials: this.encryptCredentials({
        cookies: creds.cookies,
        sessionToken: creds.sessionToken,
      }),
    };
    this.records.unshift(record);
    try {
      await this.persist();
    } catch (error) {
      this.records = this.records.filter((r) => r.id !== record.id);
      throw error;
    }
    return this.publicView(record);
  }

  async update(id, input = {}) {
    const record = this.findRecord(id);
    const backup = JSON.parse(JSON.stringify(record));
    const hasCredsUpdate = (
      Array.isArray(input.cookies)
      || input.sessionToken !== undefined
      || input.session_token !== undefined
      || (isObject(input.credentials) && (
        Array.isArray(input.credentials.cookies)
        || input.credentials.sessionToken !== undefined
        || input.credentials.session_token !== undefined
      ))
    );

    const meta = normalizeMetadata(input, record);
    Object.assign(record, meta);

    const now = new Date().toISOString();
    if (hasCredsUpdate) {
      const credsSource = isObject(input.credentials) ? input.credentials : input;
      const creds = normalizeCredentials(credsSource);
      const allowClearAuth = input.allowClearAuth === true || credsSource.allowClearAuth === true;
      if (record.hasSessionToken && !creds.hasSessionToken && !allowClearAuth) {
        Object.assign(record, backup);
        const err = new Error('远端账号已有有效 SessionToken，拒绝被未登录或缺少登录凭证的会话覆盖。');
        err.statusCode = 409;
        throw err;
      }

      let mergedCookies = creds.cookies;
      if (record.encryptedCredentials) {
        try {
          const prev = this.decryptCredentials(record.encryptedCredentials);
          const prevCookies = Array.isArray(prev?.cookies) ? prev.cookies : [];
          if (prevCookies.length) {
            const nowSec = Math.floor(Date.now() / 1000);
            const incomingKeys = new Set(
              mergedCookies.map((c) => `${cleanCookieDomain(c.domain)}|${String(c.name).toLowerCase()}`),
            );
            const preserved = prevCookies
              .filter((old) => {
                if (!isPreservableCrossDeviceCookie(old, nowSec)) return false;
                const key = `${cleanCookieDomain(old.domain)}|${String(old.name).toLowerCase()}`;
                return !incomingKeys.has(key);
              })
              .map((old) => normalizeCookie(old));
            if (preserved.length && mergedCookies.length + preserved.length <= LIMITS.cookiesPerAccount) {
              mergedCookies = [...mergedCookies, ...preserved];
            }
          }
        } catch {
          // Keep incoming cookies as-is if previous envelope couldn't be merged
        }
      }

      const finalType = mergedCookies.length && creds.sessionToken
        ? 'mixed'
        : (mergedCookies.length ? 'cookie-bundle' : 'session-token');
      record.credentialType = finalType;
      record.cookieCount = mergedCookies.length;
      record.hasSessionToken = creds.hasSessionToken;
      record.version = Number(record.version || 1) + 1;
      record.lastSyncedAt = now;
      record.encryptedCredentials = this.encryptCredentials({
        cookies: mergedCookies,
        sessionToken: creds.sessionToken,
      });
    }
    record.updatedAt = now;

    try {
      await this.persist();
    } catch (error) {
      Object.assign(record, backup);
      throw error;
    }
    return this.publicView(record);
  }

  async remove(id) {
    const record = this.findRecord(id);
    const previous = [...this.records];
    this.records = this.records.filter((item) => item.id !== record.id);
    try {
      await this.persist();
    } catch (error) {
      this.records = previous;
      throw error;
    }
    return { deleted: true, id: record.id };
  }
}

module.exports = {
  STORE_FORMAT,
  STORE_VERSION,
  LIMITS,
  normalizeCookie,
  normalizeMetadata,
  normalizeCredentials,
  extractSessionTokenFromCookies,
  EncryptedAccountStore,
};
