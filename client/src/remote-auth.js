const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const {
  LIMITS: COOKIE_LIMITS,
  parsePackage,
  serializeCookie,
  cookieToSetDetails,
} = require('./cookie-transfer');

const DEFAULT_REMOTE_AUTH_CONFIG = Object.freeze({
  serverUrl: '',
  apiToken: '',
  authHeaderName: 'Authorization',
  timeoutMs: 10000,
  allowInsecureHttp: false,
  autoPushOnClose: true,
  openWindowAfterPull: true,
  syncMetadataOnPull: true,
  clearBeforeInject: true,
});

const SESSION_TOKEN_COOKIE_NAME = '__Secure-next-auth.session-token';
const SESSION_TOKEN_CHUNK_SIZE = 3800;
const SESSION_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const IP_BOUND_CF_COOKIE_NAMES = new Set([
  'cf_clearance',
  '__cf_bm',
  '_cfuvid',
  '__cflb',
  'cf_chl_rc_ni',
]);

function isSessionTokenCookieName(name) {
  const n = String(name || '');
  return n === SESSION_TOKEN_COOKIE_NAME || /^__Secure-next-auth\.session-token\.\d+$/.test(n);
}

function isCookieExpired(cookie, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!cookie || cookie.session) return false;
  const exp = Number(cookie.expirationDate);
  return Number.isFinite(exp) && exp > 0 && exp <= nowSeconds;
}

function cleanCookieDomain(domain) {
  return String(domain || '').trim().replace(/^\./, '').toLowerCase();
}

function isPreservableAuthOrDeviceCookie(cookie) {
  if (!cookie || !cookie.name) return false;
  if (isSessionTokenCookieName(cookie.name)) return false;
  const nameLower = String(cookie.name).toLowerCase();
  if (IP_BOUND_CF_COOKIE_NAMES.has(nameLower)) return true;
  if (nameLower === 'oai-did' || nameLower === 'oai-sc' || nameLower === '_puid') return true;
  const host = cleanCookieDomain(cookie.domain);
  return host === 'openai.com' || host.endsWith('.openai.com');
}

function cookieRemovalUrl(cookie) {
  const host = cleanCookieDomain(cookie.domain) || 'chatgpt.com';
  const cookiePath = String(cookie.path || '/').startsWith('/') ? String(cookie.path || '/') : '/';
  return `${cookie.secure ? 'https' : 'http'}://${host}${cookiePath}`;
}

function stripBom(text) {
  return String(text || '').replace(/^\uFEFF/, '');
}

function clampInt(value, min, max, fallback) {
  const num = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function isLoopbackHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function normalizeServerUrl(rawUrl, { allowInsecureHttp = false } = {}) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('远端服务器地址格式无效，请输入完整的 http(s):// 地址。');
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error('远端服务器地址必须使用 https:// 或 http:// 协议。');
  }
  if (parsed.protocol === 'http:' && !allowInsecureHttp && !isLoopbackHost(parsed.hostname)) {
    throw new Error('非本机地址请使用 HTTPS，或在配置中显式勾选「允许非本机 HTTP（仅内网调试）」。');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('远端服务器地址不能包含内嵌账号密码、查询参数或片段。');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

function normalizeAuthHeaderName(value) {
  const raw = String(value || 'Authorization').trim();
  if (!raw || raw.length > 64 || !/^[A-Za-z0-9-]+$/.test(raw)) {
    return 'Authorization';
  }
  return raw;
}

function normalizeRemoteAuthConfig(input = {}, base = DEFAULT_REMOTE_AUTH_CONFIG) {
  const src = input && typeof input === 'object' ? input : {};
  const fallback = { ...DEFAULT_REMOTE_AUTH_CONFIG, ...(base && typeof base === 'object' ? base : {}) };
  const bool = (key) => (src[key] !== undefined ? Boolean(src[key]) : Boolean(fallback[key]));
  const allowInsecureHttp = bool('allowInsecureHttp');
  const rawServerUrl = src.serverUrl !== undefined ? src.serverUrl : fallback.serverUrl;
  const serverUrl = normalizeServerUrl(rawServerUrl, { allowInsecureHttp });
  const apiToken = String(src.apiToken !== undefined ? src.apiToken : fallback.apiToken || '').trim().slice(0, 512);
  const authHeaderName = normalizeAuthHeaderName(src.authHeaderName !== undefined ? src.authHeaderName : fallback.authHeaderName);

  return {
    serverUrl,
    apiToken,
    authHeaderName,
    timeoutMs: clampInt(src.timeoutMs, 2000, 30000, fallback.timeoutMs || 10000),
    allowInsecureHttp,
    autoPushOnClose: bool('autoPushOnClose'),
    openWindowAfterPull: bool('openWindowAfterPull'),
    syncMetadataOnPull: bool('syncMetadataOnPull'),
    clearBeforeInject: bool('clearBeforeInject'),
  };
}

function cleanRawSessionToken(rawValue) {
  let token = String(rawValue ?? '').trim();
  if (!token) return '';
  const prefixed = /^__Secure-next-auth\.session-token(?:\.\d+)?=(.+)$/i.exec(token);
  if (prefixed) token = prefixed[1].trim();
  if (token.includes(';')) token = token.split(';')[0].trim();
  if (/[\u0000-\u001f\u007f]/.test(token)) {
    throw new Error('SessionToken 包含无效控制字符。');
  }
  return token;
}

function extractSessionTokenFromCookies(cookies = []) {
  if (!Array.isArray(cookies) || !cookies.length) return '';
  const exact = cookies.find((c) => c && c.name === SESSION_TOKEN_COOKIE_NAME && c.value);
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

function buildSessionTokenCookies(rawToken, baseUrl = 'https://chatgpt.com/', nowSeconds = Math.floor(Date.now() / 1000)) {
  const token = cleanRawSessionToken(rawToken);
  if (!token) return [];
  let host = 'chatgpt.com';
  try {
    const parsed = new URL(baseUrl || 'https://chatgpt.com/');
    if (parsed.hostname) host = parsed.hostname.toLowerCase();
  } catch {
    host = 'chatgpt.com';
  }
  const expirationDate = nowSeconds + SESSION_TOKEN_TTL_SECONDS;

  if (token.length <= SESSION_TOKEN_CHUNK_SIZE) {
    return [serializeCookie({
      name: SESSION_TOKEN_COOKIE_NAME,
      value: token,
      domain: host,
      hostOnly: true,
      path: '/',
      secure: true,
      httpOnly: true,
      session: false,
      expirationDate,
      sameSite: 'lax',
    })];
  }

  const chunks = [];
  for (let offset = 0, index = 0; offset < token.length; offset += SESSION_TOKEN_CHUNK_SIZE, index += 1) {
    chunks.push(serializeCookie({
      name: `${SESSION_TOKEN_COOKIE_NAME}.${index}`,
      value: token.slice(offset, offset + SESSION_TOKEN_CHUNK_SIZE),
      domain: host,
      hostOnly: true,
      path: '/',
      secure: true,
      httpOnly: true,
      session: false,
      expirationDate,
      sameSite: 'lax',
    }));
  }
  return chunks;
}

function hasSessionTokenCookie(cookies = []) {
  return cookies.some((c) => c && (
    c.name === SESSION_TOKEN_COOKIE_NAME
    || /^__Secure-next-auth\.session-token\.\d+$/.test(String(c.name || ''))
  ));
}

function resolvePulledCredentials(payload, fallbackBaseUrl = 'https://chatgpt.com/') {
  if (!payload || typeof payload !== 'object') {
    throw new Error('远端返回的凭证数据结构无效。');
  }

  // 1. Compatible with direct gpt-set-cookie-sessions package response
  if (payload.format === 'gpt-set-cookie-sessions' && Array.isArray(payload.environments)) {
    const pkg = parsePackage(JSON.stringify(payload));
    const first = pkg.environments[0];
    if (!first) throw new Error('远端登录态包中不包含任何环境。');
    return {
      accountMeta: {
        name: first.name,
        provider: first.provider,
        baseUrl: first.baseUrl,
        proxy: first.proxy,
        locale: first.locale,
        timezone: first.timezone,
        imageBridgeEnabled: first.imageBridgeEnabled,
      },
      cookies: first.cookies,
      sessionToken: extractSessionTokenFromCookies(first.cookies),
      credentialType: 'cookie-bundle',
      version: 1,
    };
  }

  // 2. Standard GPT Set Remote Account Server format or flat third-party API format
  const accountMeta = (payload.account && typeof payload.account === 'object') ? payload.account : payload;
  const credsSource = (payload.credentials && typeof payload.credentials === 'object') ? payload.credentials : payload;
  const effectiveBaseUrl = String(accountMeta.baseUrl || fallbackBaseUrl || 'https://chatgpt.com/').trim() || 'https://chatgpt.com/';

  const rawCookies = Array.isArray(credsSource.cookies) ? credsSource.cookies : [];
  if (rawCookies.length > COOKIE_LIMITS.cookiesPerEnvironment) {
    throw new Error(`远端账号 Cookie 数量超过上限（${COOKIE_LIMITS.cookiesPerEnvironment}）。`);
  }
  const cookies = rawCookies.map((cookie) => serializeCookie(cookie));

  const explicitSessionToken = cleanRawSessionToken(
    credsSource.sessionToken ?? credsSource.session_token ?? credsSource.token ?? '',
  );
  if (explicitSessionToken && !hasSessionTokenCookie(cookies)) {
    cookies.push(...buildSessionTokenCookies(explicitSessionToken, effectiveBaseUrl));
  }

  if (!cookies.length) {
    throw new Error('远端账号未返回有效的 Cookie 或 SessionToken。');
  }

  const finalSessionToken = explicitSessionToken || extractSessionTokenFromCookies(cookies);
  const credentialType = credsSource.credentialType
    || (rawCookies.length && explicitSessionToken ? 'mixed' : (rawCookies.length ? 'cookie-bundle' : 'session-token'));

  return {
    accountMeta: {
      id: String(accountMeta.id || '').trim(),
      name: String(accountMeta.name || '').trim(),
      email: String(accountMeta.email || '').trim(),
      notes: String(accountMeta.notes || '').trim(),
      provider: accountMeta.provider === 'custom' ? 'custom' : 'chatgpt',
      baseUrl: effectiveBaseUrl,
      proxy: String(accountMeta.proxy || '').trim(),
      locale: String(accountMeta.locale || 'zh-CN').trim() || 'zh-CN',
      timezone: String(accountMeta.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai',
      imageBridgeEnabled: accountMeta.imageBridgeEnabled !== false,
      version: Number(credsSource.version || accountMeta.version || 1),
    },
    cookies,
    sessionToken: finalSessionToken,
    credentialType,
    version: Number(credsSource.version || accountMeta.version || 1),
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

class RemoteAuthManager {
  constructor({
    app,
    session: electronSession,
    getEnvironments,
    getEnvironmentWindows,
    createEnvironment,
    updateEnvironment,
    persistEnvironments,
    openEnvironment,
    isPluginInstalled,
    fetchImpl,
    onSyncEvent,
  }) {
    this.app = app;
    this.session = electronSession;
    this.getEnvironments = getEnvironments;
    this.getEnvironmentWindows = getEnvironmentWindows;
    this.createEnvironment = createEnvironment;
    this.updateEnvironment = updateEnvironment;
    this.persistEnvironments = persistEnvironments;
    this.openEnvironment = openEnvironment;
    this.isPluginInstalled = typeof isPluginInstalled === 'function' ? isPluginInstalled : () => true;
    this.fetchImpl = fetchImpl || globalThis.fetch;
    this.onSyncEvent = typeof onSyncEvent === 'function' ? onSyncEvent : () => {};
    this.configFile = path.join(app.getPath('userData'), 'remote-auth-config.json');
    this.config = { ...DEFAULT_REMOTE_AUTH_CONFIG };
    this.configMtimeMs = 0;
    this.cachedAccounts = [];
    this.lastFetchedAt = '';
    this.autoPushInFlight = new Set();
    this.inFlightSyncPromises = new Set();
    this.syncingBeforeOpen = new Set();
    this.watchedPartitions = new Set();
    this.rotationTimers = new Map();
    this.suppressCookieWatch = new Set();
    this.envAuthStates = new Map();
    this.lastKnownSessionTokens = new Map();
  }

  async load() {
    try {
      const stat = await fs.stat(this.configFile);
      const raw = await fs.readFile(this.configFile, 'utf8');
      this.config = normalizeRemoteAuthConfig(JSON.parse(stripBom(raw)), DEFAULT_REMOTE_AUTH_CONFIG);
      this.configMtimeMs = stat.mtimeMs || 0;
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        try {
          const bak = await fs.readFile(`${this.configFile}.bak`, 'utf8');
          this.config = normalizeRemoteAuthConfig(JSON.parse(stripBom(bak)), DEFAULT_REMOTE_AUTH_CONFIG);
          return;
        } catch {
          // Fall back to defaults
        }
      }
    }
    this.config = { ...DEFAULT_REMOTE_AUTH_CONFIG };
  }

  async reloadIfChangedOnDisk() {
    try {
      const stat = await fs.stat(this.configFile);
      if (stat.mtimeMs && stat.mtimeMs !== this.configMtimeMs) {
        const raw = await fs.readFile(this.configFile, 'utf8');
        this.config = normalizeRemoteAuthConfig(JSON.parse(stripBom(raw)), DEFAULT_REMOTE_AUTH_CONFIG);
        this.configMtimeMs = stat.mtimeMs;
      }
    } catch {
      // Ignore if file missing or mid-write
    }
  }

  async persistConfig() {
    await atomicWriteJson(this.configFile, this.config);
    try {
      const stat = await fs.stat(this.configFile);
      this.configMtimeMs = stat.mtimeMs || 0;
    } catch {
      // Ignore
    }
  }

  getConfig() {
    return {
      ...this.config,
      configured: Boolean(this.config.serverUrl),
      pluginInstalled: Boolean(this.isPluginInstalled()),
      lastFetchedAt: this.lastFetchedAt,
    };
  }

  async updateConfig(patch = {}) {
    this.config = normalizeRemoteAuthConfig(patch, this.config);
    await this.persistConfig();
    return this.getConfig();
  }

  async resetConfig() {
    this.config = { ...DEFAULT_REMOTE_AUTH_CONFIG };
    this.cachedAccounts = [];
    this.lastFetchedAt = '';
    await this.persistConfig();
    return this.getConfig();
  }

  async applyPluginPreset(remoteConfig = {}) {
    if (!remoteConfig || typeof remoteConfig !== 'object') return this.getConfig();
    const patch = {};
    if (remoteConfig.serverUrl) patch.serverUrl = remoteConfig.serverUrl;
    if (remoteConfig.apiToken && !this.config.apiToken) patch.apiToken = remoteConfig.apiToken;
    if (remoteConfig.authHeaderName) patch.authHeaderName = remoteConfig.authHeaderName;
    if (remoteConfig.allowInsecureHttp !== undefined) patch.allowInsecureHttp = remoteConfig.allowInsecureHttp;
    if (remoteConfig.autoPushOnClose !== undefined) patch.autoPushOnClose = remoteConfig.autoPushOnClose;
    if (remoteConfig.openWindowAfterPull !== undefined) patch.openWindowAfterPull = remoteConfig.openWindowAfterPull;
    if (remoteConfig.syncMetadataOnPull !== undefined) patch.syncMetadataOnPull = remoteConfig.syncMetadataOnPull;
    if (!Object.keys(patch).length) return this.getConfig();
    return this.updateConfig(patch);
  }

  buildHeaders(cfg, extra = {}) {
    const headers = {
      Accept: 'application/json',
      ...extra,
    };
    if (cfg.apiToken) {
      if (cfg.authHeaderName.toLowerCase() === 'authorization') {
        headers.Authorization = /^Bearer\s+/i.test(cfg.apiToken) ? cfg.apiToken : `Bearer ${cfg.apiToken}`;
      } else {
        headers[cfg.authHeaderName] = cfg.apiToken;
      }
    }
    return headers;
  }

  async requestJson(endpointPath, { method = 'GET', body, overrideConfig, timeoutMs } = {}) {
    if (!overrideConfig) {
      await this.reloadIfChangedOnDisk();
    }
    const cfg = overrideConfig ? normalizeRemoteAuthConfig(overrideConfig, this.config) : this.config;
    if (!cfg.serverUrl) {
      throw new Error('尚未配置远端账号 API 服务器地址，请先在「插件市场 → 远端账号云登录与同步」中配置。');
    }
    const effectiveTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : (cfg.timeoutMs || 10000);
    const url = `${cfg.serverUrl}${endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeoutMs);
    const headers = this.buildHeaders(cfg, body !== undefined ? { 'Content-Type': 'application/json' } : {});

    try {
      const response = await this.fetchImpl(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await response.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(stripBom(text));
        } catch {
          data = { rawText: text };
        }
      }
      if (!response.ok) {
        const reason = data?.error || data?.message || `HTTP ${response.status}`;
        const err = new Error(`远端接口请求失败（${response.status}）：${reason}`);
        err.statusCode = response.status;
        throw err;
      }
      return data || {};
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error(`连接远端服务器超时（${cfg.timeoutMs}ms）：${cfg.serverUrl}`);
      }
      if (error?.statusCode) throw error;
      const causeCode = error?.cause?.code || error?.code || '';
      const causeMsg = error?.cause?.message || error?.message || String(error);
      const detail = causeCode && !causeMsg.includes(causeCode) ? `${causeCode}: ${causeMsg}` : causeMsg;
      throw new Error(`无法连接远端服务器 ${cfg.serverUrl}（${detail}），请检查服务地址、网络或代理设置。`);
    } finally {
      clearTimeout(timer);
    }
  }

  async testConnection(overrideConfig) {
    const started = Date.now();
    const health = await this.requestJson('/health', { overrideConfig });
    if (health.authenticated === false) {
      throw new Error('已连通服务器，但 API Token 鉴权未通过，请检查访问令牌。');
    }
    // Verify list endpoint works as well (supports custom APIs without /health.authenticated)
    const listData = await this.requestJson('/api/accounts', { overrideConfig });
    const list = Array.isArray(listData.accounts) ? listData.accounts : (Array.isArray(listData) ? listData : []);
    return {
      ok: true,
      latencyMs: Date.now() - started,
      service: health.service || 'remote-account-api',
      version: health.version || '',
      encrypted: Boolean(health.encrypted),
      accountCount: list.length,
    };
  }

  annotateAccountsWithLocalLinks(accounts = []) {
    const envs = this.getEnvironments() || [];
    return accounts.map((acc) => {
      const linkedIndex = envs.findIndex((env) => env.remoteAccountId && env.remoteAccountId === acc.id);
      const linked = linkedIndex >= 0 ? envs[linkedIndex] : null;
      return {
        ...acc,
        linkedEnvironmentId: linked ? linked.id : '',
        linkedEnvironmentName: linked ? linked.name : '',
        linkedEnvironmentIndex: linked ? linkedIndex + 1 : 0,
        localSyncedAt: linked?.remoteSyncedAt || '',
      };
    });
  }

  async listRemoteAccounts({ query = '', overrideConfig } = {}) {
    const qs = query ? `?q=${encodeURIComponent(String(query).trim())}` : '';
    const data = await this.requestJson(`/api/accounts${qs}`, { overrideConfig });
    const rawList = Array.isArray(data.accounts) ? data.accounts : (Array.isArray(data) ? data : []);
    const annotated = this.annotateAccountsWithLocalLinks(rawList);
    if (!query) {
      this.cachedAccounts = rawList;
      this.lastFetchedAt = new Date().toISOString();
    }
    return {
      accounts: annotated,
      lastFetchedAt: this.lastFetchedAt,
    };
  }

  async setCookieWithFallback(browserSession, cookie) {
    const details = cookieToSetDetails(cookie);
    try {
      await browserSession.cookies.set(details);
      return true;
    } catch (firstError) {
      if (details.domain) {
        const hostOnlyRetry = { ...details };
        delete hostOnlyRetry.domain;
        try {
          await browserSession.cookies.set(hostOnlyRetry);
          return true;
        } catch {
          // Fall through
        }
      }
      if (isSessionTokenCookieName(cookie.name)) {
        throw firstError;
      }
      return false;
    }
  }

  async injectCookiesToEnvironment(environment, cookies, { clearBeforeInject = true, replaceAll = false } = {}) {
    const browserSession = this.session.fromPartition(environment.partition);
    const nowSec = Math.floor(Date.now() / 1000);
    this.suppressCookieWatch.add(environment.partition);

    try {
      const existingRaw = await browserSession.cookies.get({}).catch(() => []);
      const existingValid = [];
      for (const raw of existingRaw) {
        try {
          const serialized = serializeCookie(raw);
          if (!isCookieExpired(serialized, nowSec)) existingValid.push(serialized);
        } catch {
          // Ignore malformed existing cookies
        }
      }

      const validIncoming = cookies.filter((c) => !isCookieExpired(c, nowSec));
      const effectiveIncoming = validIncoming.length ? validIncoming : cookies;
      const incomingHasSessionToken = hasSessionTokenCookie(effectiveIncoming);

      const localCfByKey = new Map(
        existingValid
          .filter((c) => IP_BOUND_CF_COOKIE_NAMES.has(String(c.name).toLowerCase()))
          .map((c) => [`${cleanCookieDomain(c.domain)}|${String(c.name).toLowerCase()}`, c.value]),
      );
      const filteredIncoming = effectiveIncoming.filter((c) => {
        const key = `${cleanCookieDomain(c.domain)}|${String(c.name).toLowerCase()}`;
        if (IP_BOUND_CF_COOKIE_NAMES.has(String(c.name).toLowerCase()) && localCfByKey.has(key)) {
          return localCfByKey.get(key) === c.value;
        }
        return true;
      });

      const incomingKeys = new Set(
        filteredIncoming.map((c) => `${cleanCookieDomain(c.domain)}|${String(c.name).toLowerCase()}`),
      );

      let count = 0;
      try {
        if (!existingValid.length || replaceAll) {
          if (clearBeforeInject) {
            await browserSession.clearStorageData({ storages: ['cookies'] });
          }
          for (const cookie of filteredIncoming) {
            if (await this.setCookieWithFallback(browserSession, cookie)) count += 1;
          }
        } else if (typeof browserSession.cookies.remove === 'function') {
          // Non-destructive smart merge: remove stale session-token chunks without wiping local oai-did / CF / auth.openai.com
          if (incomingHasSessionToken) {
            for (const old of existingRaw) {
              if (isSessionTokenCookieName(old?.name)) {
                await browserSession.cookies.remove(cookieRemovalUrl(old), old.name).catch(() => {});
              }
            }
          }
          for (const cookie of filteredIncoming) {
            if (await this.setCookieWithFallback(browserSession, cookie)) count += 1;
          }
        } else {
          // Fallback for mock sessions without cookies.remove
          const preserved = existingValid.filter((c) => {
            if (incomingHasSessionToken && isSessionTokenCookieName(c.name)) return false;
            const key = `${cleanCookieDomain(c.domain)}|${String(c.name).toLowerCase()}`;
            if (incomingKeys.has(key)) return false;
            return !clearBeforeInject || isPreservableAuthOrDeviceCookie(c);
          });
          if (clearBeforeInject) {
            await browserSession.clearStorageData({ storages: ['cookies'] });
          }
          for (const old of preserved) {
            await this.setCookieWithFallback(browserSession, old).catch(() => {});
          }
          for (const cookie of filteredIncoming) {
            if (await this.setCookieWithFallback(browserSession, cookie)) count += 1;
          }
        }
      } catch (injectError) {
        // Atomic rollback to snapshot if critical session-token injection failed
        if (existingValid.length) {
          await browserSession.clearStorageData({ storages: ['cookies'] }).catch(() => {});
          for (const old of existingValid) {
            await this.setCookieWithFallback(browserSession, old).catch(() => {});
          }
        }
        throw injectError;
      }

      const latestToken = extractSessionTokenFromCookies(filteredIncoming);
      if (latestToken) {
        this.lastKnownSessionTokens.set(environment.id, latestToken);
        this.envAuthStates.set(environment.id, 'logged-in');
      }

      if (typeof browserSession.flushStorageData === 'function') {
        await browserSession.flushStorageData();
      }
      return count;
    } finally {
      this.suppressCookieWatch.delete(environment.partition);
    }
  }

  async pullAndLogin({
    remoteAccountId,
    targetEnvironmentId = '',
    openWindow,
    clearBeforeInject,
    forceOverwrite = false,
  } = {}) {
    const cleanRemoteId = String(remoteAccountId || '').trim();
    if (!cleanRemoteId) throw new Error('请选择要拉取登录的远端账号。');

    const raw = await this.requestJson(`/api/accounts/${encodeURIComponent(cleanRemoteId)}/credentials`);
    const resolved = resolvePulledCredentials(raw);
    const shouldOpen = openWindow !== undefined ? Boolean(openWindow) : Boolean(this.config.openWindowAfterPull);
    const shouldClear = clearBeforeInject !== undefined ? Boolean(clearBeforeInject) : Boolean(this.config.clearBeforeInject);

    const envs = this.getEnvironments() || [];
    let targetEnv = null;
    if (targetEnvironmentId) {
      targetEnv = envs.find((item) => item.id === targetEnvironmentId) || null;
      if (!targetEnv) throw new Error('指定的目标本地环境不存在。');
    } else {
      targetEnv = envs.find((item) => item.remoteAccountId === cleanRemoteId) || null;
    }

    if (targetEnv && !forceOverwrite && targetEnv.provider !== 'custom' && !resolved.sessionToken) {
      const targetSession = this.session.fromPartition(targetEnv.partition);
      const localRaw = await targetSession.cookies.get({}).catch(() => []);
      const localToken = extractSessionTokenFromCookies(localRaw);
      if (localToken) {
        throw new Error(`远端账号「${resolved.accountMeta.name || cleanRemoteId}」当前不包含有效 SessionToken，已阻止覆盖本地仍有效的登录会话。`);
      }
    }

    const syncedAt = new Date().toISOString();
    const remoteLinkPatch = {
      remoteAccountId: cleanRemoteId,
      remoteAccountName: resolved.accountMeta.name || cleanRemoteId,
      remoteServerUrl: this.config.serverUrl,
      remoteSyncedAt: syncedAt,
      remoteVersion: resolved.version,
    };

    let createdNew = false;
    let finalEnv = targetEnv;

    if (!finalEnv) {
      finalEnv = await this.createEnvironment({
        name: resolved.accountMeta.name || `远端账号 ${cleanRemoteId.slice(0, 8)}`,
        provider: resolved.accountMeta.provider || 'chatgpt',
        baseUrl: resolved.accountMeta.baseUrl || 'https://chatgpt.com/',
        proxy: resolved.accountMeta.proxy || '',
        locale: resolved.accountMeta.locale || 'zh-CN',
        timezone: resolved.accountMeta.timezone || 'Asia/Shanghai',
        imageBridgeEnabled: resolved.accountMeta.imageBridgeEnabled !== false,
        accountSource: 'remote',
        ...remoteLinkPatch,
      });
      createdNew = true;
    } else if (this.config.syncMetadataOnPull) {
      // Never overwrite a configured local proxy with an empty remote proxy (prevents sudden IP switch & risk-control logout)
      const safeProxy = resolved.accountMeta.proxy ? resolved.accountMeta.proxy : (finalEnv.proxy || '');
      finalEnv = await this.updateEnvironment(finalEnv.id, {
        name: finalEnv.name || resolved.accountMeta.name,
        provider: resolved.accountMeta.provider || finalEnv.provider || 'chatgpt',
        baseUrl: resolved.accountMeta.baseUrl || finalEnv.baseUrl || 'https://chatgpt.com/',
        proxy: safeProxy,
        locale: finalEnv.locale || resolved.accountMeta.locale || 'zh-CN',
        timezone: finalEnv.timezone || resolved.accountMeta.timezone || 'Asia/Shanghai',
        imageBridgeEnabled: resolved.accountMeta.imageBridgeEnabled !== undefined
          ? resolved.accountMeta.imageBridgeEnabled
          : finalEnv.imageBridgeEnabled,
        ...remoteLinkPatch,
      });
    } else {
      finalEnv = await this.updateEnvironment(finalEnv.id, remoteLinkPatch);
    }

    let injectedCookies = 0;
    try {
      injectedCookies = await this.injectCookiesToEnvironment(finalEnv, resolved.cookies, {
        clearBeforeInject: shouldClear,
      });
    } catch (error) {
      if (createdNew) {
        const browserSession = this.session.fromPartition(finalEnv.partition);
        await Promise.allSettled([
          browserSession.clearStorageData(),
          browserSession.clearCache(),
        ]);
      }
      throw error;
    }

    let opened = false;
    let loadError = '';
    if (shouldOpen) {
      const openWindows = [...(this.getEnvironmentWindows()?.get(finalEnv.id) || [])].filter((w) => !w.isDestroyed());
      if (openWindows.length) {
        const win = openWindows[0];
        if (win.isMinimized()) win.restore();
        win.focus();
        try {
          await win.loadURL(finalEnv.baseUrl);
          opened = true;
        } catch (error) {
          loadError = error.message || String(error);
        }
      } else if (typeof this.openEnvironment === 'function') {
        const openRes = await this.openEnvironment(finalEnv.id);
        opened = Boolean(openRes?.opened);
        loadError = openRes?.loadError || '';
      }
    }

    const result = {
      ok: true,
      createdNew,
      environmentId: finalEnv.id,
      environmentName: finalEnv.name,
      remoteAccountId: cleanRemoteId,
      remoteAccountName: resolved.accountMeta.name || finalEnv.name,
      credentialType: resolved.credentialType,
      cookiesInjected: injectedCookies,
      hasSessionToken: Boolean(resolved.sessionToken),
      opened,
      loadError,
      syncedAt,
    };
    this.onSyncEvent({ type: 'pulled', ...result });
    return result;
  }

  async pushEnvironment(environmentId, {
    remoteAccountId = '',
    name = '',
    email = '',
    notes = '',
    createNew = false,
    source = 'manual',
    allowClearAuth = false,
  } = {}) {
    const envs = this.getEnvironments() || [];
    const env = envs.find((item) => item.id === environmentId);
    if (!env) throw new Error('指定的本地环境不存在。');

    const browserSession = this.session.fromPartition(env.partition);
    if (typeof browserSession.flushStorageData === 'function') {
      await browserSession.flushStorageData().catch(() => {});
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const rawCookies = await browserSession.cookies.get({});
    const cookies = rawCookies
      .map((cookie) => serializeCookie(cookie))
      .filter((cookie) => !isCookieExpired(cookie, nowSec));
    const sessionToken = extractSessionTokenFromCookies(cookies);

    if (!cookies.length && !sessionToken) {
      throw new Error(`环境「${env.name}」当前没有任何登录 Cookie，请先打开窗口完成登录后再上传。`);
    }

    const authState = this.envAuthStates.get(env.id) || 'unknown';
    const isAutoSync = source === 'auto-close' || source === 'token-rotation';
    const targetRemoteId = createNew ? '' : String(remoteAccountId || env.remoteAccountId || '').trim();

    if (env.provider !== 'custom' && !allowClearAuth) {
      if (!sessionToken && (isAutoSync || targetRemoteId)) {
        const err = new Error(`环境「${env.name}」当前未检测到有效 SessionToken（可能已退出登录或仅加载了验证页），已阻止覆盖远端登录态。`);
        err.code = 'MISSING_SESSION_TOKEN';
        throw err;
      }
      if (isAutoSync && (authState === 'expired' || authState === 'logged-out')) {
        const err = new Error(`环境「${env.name}」当前会话状态为 ${authState}，已跳过自动覆盖远端登录态。`);
        err.code = 'INACTIVE_AUTH_STATE';
        throw err;
      }
    }

    if (sessionToken) {
      this.lastKnownSessionTokens.set(env.id, sessionToken);
    }

    const payload = {
      name: String(name || env.name || '').trim() || env.name,
      email: String(email || '').trim(),
      notes: String(notes || '').trim(),
      provider: env.provider === 'custom' ? 'custom' : 'chatgpt',
      baseUrl: env.baseUrl || 'https://chatgpt.com/',
      proxy: env.proxy || '',
      locale: env.locale || 'zh-CN',
      timezone: env.timezone || 'Asia/Shanghai',
      imageBridgeEnabled: env.imageBridgeEnabled !== false,
      source,
      cookies,
      sessionToken,
      ...(allowClearAuth ? { allowClearAuth: true } : {}),
    };
    let action = 'created';
    let response;
    if (targetRemoteId) {
      try {
        response = await this.requestJson(`/api/accounts/${encodeURIComponent(targetRemoteId)}`, {
          method: 'PUT',
          body: payload,
        });
        action = 'updated';
      } catch (error) {
        if (error?.statusCode === 404) {
          response = await this.requestJson('/api/accounts', { method: 'POST', body: payload });
          action = 'created';
        } else {
          throw error;
        }
      }
    } else {
      response = await this.requestJson('/api/accounts', { method: 'POST', body: payload });
      action = 'created';
    }

    const account = response.account || response;
    const syncedAt = new Date().toISOString();
    await this.updateEnvironment(env.id, {
      remoteAccountId: account.id || targetRemoteId,
      remoteAccountName: account.name || payload.name,
      remoteServerUrl: this.config.serverUrl,
      remoteSyncedAt: syncedAt,
      remoteVersion: Number(account.version || 1),
    });

    const result = {
      ok: true,
      action,
      source,
      environmentId: env.id,
      environmentName: env.name,
      remoteAccountId: account.id || targetRemoteId,
      remoteAccount: account,
      cookieCount: cookies.length,
      hasSessionToken: Boolean(sessionToken),
      syncedAt,
    };
    this.onSyncEvent({ type: 'pushed', ...result });
    return result;
  }

  async createRemoteAccountDirectly(input = {}) {
    const name = String(input.name || '').trim();
    if (!name) throw new Error('请填写远端账号名称。');
    const baseUrl = String(input.baseUrl || 'https://chatgpt.com/').trim() || 'https://chatgpt.com/';
    let cookies = [];
    let sessionToken = cleanRawSessionToken(input.sessionToken || '');

    if (typeof input.cookiesJson === 'string' && input.cookiesJson.trim()) {
      const parsed = JSON.parse(stripBom(input.cookiesJson));
      if (Array.isArray(parsed)) {
        cookies = parsed.map((c) => serializeCookie(c));
      } else if (parsed?.format === 'gpt-set-cookie-sessions' && Array.isArray(parsed.environments) && parsed.environments[0]) {
        const pkg = parsePackage(input.cookiesJson);
        cookies = pkg.environments[0].cookies;
      } else if (Array.isArray(parsed?.cookies)) {
        cookies = parsed.cookies.map((c) => serializeCookie(c));
      } else {
        throw new Error('Cookie JSON 必须是 Cookie 数组，或导出的 gpt-set-cookie-sessions JSON。');
      }
    } else if (Array.isArray(input.cookies)) {
      cookies = input.cookies.map((c) => serializeCookie(c));
    }

    if (!sessionToken && cookies.length) {
      sessionToken = extractSessionTokenFromCookies(cookies);
    }
    if (!cookies.length && !sessionToken) {
      throw new Error('请至少提供 SessionToken 或 Cookie JSON。');
    }

    const res = await this.requestJson('/api/accounts', {
      method: 'POST',
      body: {
        name,
        email: String(input.email || '').trim(),
        notes: String(input.notes || '').trim(),
        provider: input.provider === 'custom' ? 'custom' : 'chatgpt',
        baseUrl,
        proxy: String(input.proxy || '').trim(),
        locale: String(input.locale || 'zh-CN').trim() || 'zh-CN',
        timezone: String(input.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai',
        cookies,
        sessionToken,
      },
    });
    return res.account || res;
  }

  async deleteRemoteAccount(remoteAccountId) {
    const cleanId = String(remoteAccountId || '').trim();
    if (!cleanId) throw new Error('远端账号 ID 不能为空。');
    await this.requestJson(`/api/accounts/${encodeURIComponent(cleanId)}`, { method: 'DELETE' });

    const envs = this.getEnvironments() || [];
    let changed = false;
    for (const env of envs) {
      if (env.remoteAccountId === cleanId) {
        env.remoteAccountId = '';
        env.remoteAccountName = '';
        env.remoteSyncedAt = '';
        env.remoteVersion = undefined;
        changed = true;
      }
    }
    if (changed && typeof this.persistEnvironments === 'function') {
      await this.persistEnvironments();
    }
    this.onSyncEvent({ type: 'deleted', remoteAccountId: cleanId });
    return { deleted: true, id: cleanId };
  }

  async runForEnvironment(env, envIndex, { mode = 'push', onStatus } = {}) {
    const report = (msg) => {
      if (typeof onStatus === 'function') onStatus(msg);
    };
    if (mode === 'pull') {
      if (!env.remoteAccountId) {
        throw new Error(`#${envIndex}「${env.name}」尚未关联远端账号，请先在下方远端账号列表拉取登录，或先上传一次建立关联。`);
      }
      report(`正在从远端拉取「${env.name}」最新登录态…`);
      const res = await this.pullAndLogin({
        remoteAccountId: env.remoteAccountId,
        targetEnvironmentId: env.id,
        openWindow: false,
      });
      report(`✅ 已拉取写入 ${res.cookiesInjected} 条 Cookie`);
      return {
        id: randomUUID(),
        ok: true,
        kind: 'remote-auth',
        action: 'pull',
        pluginId: 'remote-account-sync',
        pluginName: '远端账号云登录与同步',
        environmentId: env.id,
        environmentIndex: envIndex,
        environmentName: env.name,
        remoteAccountId: res.remoteAccountId,
        cookieCount: res.cookiesInjected,
        hasSessionToken: res.hasSessionToken,
        prompt: `已从远端拉取写入 ${res.cookiesInjected} 条 Cookie${res.hasSessionToken ? '（含 SessionToken）' : ''}`,
        completedAt: res.syncedAt,
      };
    }

    report(`正在上传 #${envIndex}「${env.name}」的最新 Cookie 到远端…`);
    const res = await this.pushEnvironment(env.id);
    report(`✅ 已${res.action === 'updated' ? '更新' : '创建'}远端账号（${res.cookieCount} 条 Cookie）`);
    return {
      id: randomUUID(),
      ok: true,
      kind: 'remote-auth',
      action: res.action,
      pluginId: 'remote-account-sync',
      pluginName: '远端账号云登录与同步',
      environmentId: env.id,
      environmentIndex: envIndex,
      environmentName: env.name,
      remoteAccountId: res.remoteAccountId,
      cookieCount: res.cookieCount,
      hasSessionToken: res.hasSessionToken,
      prompt: `已${res.action === 'updated' ? '更新' : '上传至'}远端账号 · ${res.cookieCount} 条 Cookie${res.hasSessionToken ? ' · 含 SessionToken' : ''}`,
      completedAt: res.syncedAt,
    };
  }

  trackSyncPromise(promise) {
    this.inFlightSyncPromises.add(promise);
    promise.finally(() => {
      this.inFlightSyncPromises.delete(promise);
    });
    return promise;
  }

  hasPendingSyncs() {
    return this.inFlightSyncPromises.size > 0 || this.rotationTimers.size > 0;
  }

  async flushPendingSyncs({ timeoutMs = 4000 } = {}) {
    for (const [envId, timer] of [...this.rotationTimers.entries()]) {
      clearTimeout(timer);
      this.rotationTimers.delete(envId);
      this.triggerRotationSync(envId);
    }
    if (!this.inFlightSyncPromises.size) return;
    await Promise.race([
      Promise.allSettled([...this.inFlightSyncPromises]),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  triggerRotationSync(environmentId) {
    const envs = this.getEnvironments() || [];
    const env = envs.find((item) => item.id === environmentId);
    if (!env || !env.remoteAccountId || !this.isPluginInstalled() || !this.config.autoPushOnClose || !this.config.serverUrl) {
      return null;
    }
    if (env.remoteServerUrl && env.remoteServerUrl !== this.config.serverUrl) {
      return null;
    }
    if (this.autoPushInFlight.has(environmentId)) return null;

    const task = (async () => {
      const browserSession = this.session.fromPartition(env.partition);
      const rawCookies = await browserSession.cookies.get({}).catch(() => []);
      const token = extractSessionTokenFromCookies(rawCookies);
      if (!token) {
        this.envAuthStates.set(environmentId, 'logged-out');
        return;
      }
      if (token === this.lastKnownSessionTokens.get(environmentId)) {
        return;
      }
      const state = this.envAuthStates.get(environmentId);
      if (state === 'expired' || state === 'logged-out') return;

      this.autoPushInFlight.add(environmentId);
      try {
        await this.pushEnvironment(environmentId, {
          remoteAccountId: env.remoteAccountId,
          source: 'token-rotation',
        });
      } catch {
        // Silent background rotation sync
      } finally {
        this.autoPushInFlight.delete(environmentId);
      }
    })();
    return this.trackSyncPromise(task);
  }

  scheduleRotationSync(environmentId, delayMs = 2500) {
    const existingTimer = this.rotationTimers.get(environmentId);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      this.rotationTimers.delete(environmentId);
      this.triggerRotationSync(environmentId);
    }, delayMs);
    if (typeof timer.unref === 'function') timer.unref();
    this.rotationTimers.set(environmentId, timer);
  }

  attachEnvironmentSessionWatcher(environment, win) {
    if (!environment?.id || !environment?.partition) return;
    const browserSession = this.session.fromPartition(environment.partition);

    browserSession.cookies.get({}).then((raw) => {
      const initialToken = extractSessionTokenFromCookies(raw);
      if (initialToken && !this.lastKnownSessionTokens.has(environment.id)) {
        this.lastKnownSessionTokens.set(environment.id, initialToken);
      }
    }).catch(() => {});

    if (!this.watchedPartitions.has(environment.partition) && typeof browserSession.cookies?.on === 'function') {
      this.watchedPartitions.add(environment.partition);
      browserSession.cookies.on('changed', (_event, cookie) => {
        if (this.suppressCookieWatch.has(environment.partition)) return;
        if (!isSessionTokenCookieName(cookie?.name)) return;
        const currentEnv = (this.getEnvironments() || []).find((item) => item.partition === environment.partition);
        if (!currentEnv || !currentEnv.remoteAccountId) return;
        this.scheduleRotationSync(currentEnv.id, 2500);
      });
    }

    if (win && !win.isDestroyed() && win.webContents && typeof win.webContents.on === 'function') {
      win.webContents.on('did-finish-load', async () => {
        if (win.isDestroyed()) return;
        const currentEnv = (this.getEnvironments() || []).find((item) => item.id === environment.id);
        if (!currentEnv || currentEnv.provider === 'custom') return;
        const currentUrl = String(win.webContents.getURL?.() || '');
        if (!/^https:\/\/([^/]+\.)?(chatgpt\.com|chat\.openai\.com)\//i.test(currentUrl)) return;
        try {
          const probe = await win.webContents.executeJavaScript(`
            (async () => {
              try {
                const r = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
                const d = await r.json().catch(() => ({}));
                return {
                  ok: r.ok,
                  hasToken: Boolean(d && d.accessToken),
                  err: d && d.error ? String(d.error) : '',
                };
              } catch {
                return null;
              }
            })()
          `, true);
          if (!probe) return;
          if (probe.hasToken && !probe.err) {
            this.envAuthStates.set(environment.id, 'logged-in');
            if (currentEnv.remoteAccountId) {
              this.scheduleRotationSync(environment.id, 1500);
            }
          } else if (probe.err) {
            this.envAuthStates.set(environment.id, 'expired');
          } else if (probe.ok) {
            this.envAuthStates.set(environment.id, 'logged-out');
          }
        } catch {
          // Ignore navigation races
        }
      });
    }
  }

  async syncLinkedEnvironmentBeforeOpen(environmentId) {
    if (!this.isPluginInstalled() || !this.config.serverUrl) {
      return { synced: false, reason: 'disabled' };
    }
    if (this.syncingBeforeOpen.has(environmentId)) {
      return { synced: false, reason: 'in-progress' };
    }
    const envs = this.getEnvironments() || [];
    const env = envs.find((item) => item.id === environmentId);
    if (!env || !env.remoteAccountId) {
      return { synced: false, reason: 'not-linked' };
    }
    if (env.remoteServerUrl && env.remoteServerUrl !== this.config.serverUrl) {
      return { synced: false, reason: 'server-mismatch' };
    }

    this.syncingBeforeOpen.add(environmentId);
    try {
      const metaRes = await this.requestJson(
        `/api/accounts/${encodeURIComponent(env.remoteAccountId)}`,
        { timeoutMs: Math.min(this.config.timeoutMs || 10000, 3500) },
      );
      const remoteMeta = metaRes.account || metaRes;
      const remoteVersion = Number(remoteMeta?.version || 0);
      const localVersion = Number(env.remoteVersion || 0);

      if (remoteMeta?.hasSessionToken === false && env.provider !== 'custom') {
        return { synced: false, reason: 'remote-missing-token' };
      }
      if (remoteVersion <= localVersion) {
        return { synced: false, reason: 'up-to-date', localVersion, remoteVersion };
      }

      const pulled = await this.pullAndLogin({
        remoteAccountId: env.remoteAccountId,
        targetEnvironmentId: env.id,
        openWindow: false,
      });
      return {
        synced: true,
        previousVersion: localVersion,
        remoteVersion: pulled.remoteVersion || remoteVersion,
        cookiesInjected: pulled.cookiesInjected,
      };
    } catch (error) {
      return { synced: false, reason: 'unreachable', error: error.message || String(error) };
    } finally {
      this.syncingBeforeOpen.delete(environmentId);
    }
  }

  async handleWindowClosed(environmentId) {
    const pendingTimer = this.rotationTimers.get(environmentId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      this.rotationTimers.delete(environmentId);
    }
    if (!this.isPluginInstalled() || !this.config.autoPushOnClose || !this.config.serverUrl) {
      return { skipped: true, reason: 'disabled' };
    }
    const envs = this.getEnvironments() || [];
    const env = envs.find((item) => item.id === environmentId);
    if (!env || !env.remoteAccountId) {
      return { skipped: true, reason: 'not-linked' };
    }
    if (env.remoteServerUrl && env.remoteServerUrl !== this.config.serverUrl) {
      return { skipped: true, reason: 'server-mismatch' };
    }
    if (this.autoPushInFlight.has(environmentId)) {
      return { skipped: true, reason: 'in-flight' };
    }

    const task = (async () => {
      this.autoPushInFlight.add(environmentId);
      try {
        const res = await this.pushEnvironment(environmentId, {
          remoteAccountId: env.remoteAccountId,
          source: 'auto-close',
        });
        return { skipped: false, ...res };
      } catch (error) {
        if (error?.code === 'MISSING_SESSION_TOKEN' || error?.code === 'INACTIVE_AUTH_STATE') {
          return { skipped: true, reason: 'not-authenticated', detail: error.message };
        }
        console.error(`关闭窗口自动回传「${env.name}」Cookie 失败:`, error.message || error);
        this.onSyncEvent({
          type: 'auto-push-error',
          environmentId,
          environmentName: env.name,
          error: error.message || String(error),
        });
        return { skipped: false, ok: false, error: error.message || String(error) };
      } finally {
        this.autoPushInFlight.delete(environmentId);
      }
    })();

    return this.trackSyncPromise(task);
  }
}

module.exports = {
  DEFAULT_REMOTE_AUTH_CONFIG,
  SESSION_TOKEN_COOKIE_NAME,
  SESSION_TOKEN_CHUNK_SIZE,
  isLoopbackHost,
  normalizeServerUrl,
  normalizeRemoteAuthConfig,
  cleanRawSessionToken,
  extractSessionTokenFromCookies,
  buildSessionTokenCookies,
  resolvePulledCredentials,
  RemoteAuthManager,
};
