const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const DEFAULT_API_ENDPOINTS = [
  'https://api.ip.sb/geoip',
  'https://ipwho.is/?output=json',
  'https://ipapi.co/json/',
  'https://chatgpt.com/cdn-cgi/trace',
].join('\n');

const COUNTRY_DEFAULTS = Object.freeze({
  US: { timezone: 'America/New_York', locale: 'en-US', name: '美国' },
  GB: { timezone: 'Europe/London', locale: 'en-GB', name: '英国' },
  UK: { timezone: 'Europe/London', locale: 'en-GB', name: '英国' },
  JP: { timezone: 'Asia/Tokyo', locale: 'ja-JP', name: '日本' },
  SG: { timezone: 'Asia/Singapore', locale: 'en-SG', name: '新加坡' },
  HK: { timezone: 'Asia/Hong_Kong', locale: 'zh-HK', name: '中国香港' },
  TW: { timezone: 'Asia/Taipei', locale: 'zh-TW', name: '中国台湾' },
  MO: { timezone: 'Asia/Macau', locale: 'zh-MO', name: '中国澳门' },
  CN: { timezone: 'Asia/Shanghai', locale: 'zh-CN', name: '中国大陆' },
  KR: { timezone: 'Asia/Seoul', locale: 'ko-KR', name: '韩国' },
  DE: { timezone: 'Europe/Berlin', locale: 'de-DE', name: '德国' },
  FR: { timezone: 'Europe/Paris', locale: 'fr-FR', name: '法国' },
  NL: { timezone: 'Europe/Amsterdam', locale: 'nl-NL', name: '荷兰' },
  CH: { timezone: 'Europe/Zurich', locale: 'de-CH', name: '瑞士' },
  SE: { timezone: 'Europe/Stockholm', locale: 'sv-SE', name: '瑞典' },
  NO: { timezone: 'Europe/Oslo', locale: 'nb-NO', name: '挪威' },
  DK: { timezone: 'Europe/Copenhagen', locale: 'da-DK', name: '丹麦' },
  FI: { timezone: 'Europe/Helsinki', locale: 'fi-FI', name: '芬兰' },
  IE: { timezone: 'Europe/Dublin', locale: 'en-IE', name: '爱尔兰' },
  ES: { timezone: 'Europe/Madrid', locale: 'es-ES', name: '西班牙' },
  IT: { timezone: 'Europe/Rome', locale: 'it-IT', name: '意大利' },
  PT: { timezone: 'Europe/Lisbon', locale: 'pt-PT', name: '葡萄牙' },
  AT: { timezone: 'Europe/Vienna', locale: 'de-AT', name: '奥地利' },
  BE: { timezone: 'Europe/Brussels', locale: 'nl-BE', name: '比利时' },
  PL: { timezone: 'Europe/Warsaw', locale: 'pl-PL', name: '波兰' },
  CZ: { timezone: 'Europe/Prague', locale: 'cs-CZ', name: '捷克' },
  TR: { timezone: 'Europe/Istanbul', locale: 'tr-TR', name: '土耳其' },
  CA: { timezone: 'America/Toronto', locale: 'en-CA', name: '加拿大' },
  AU: { timezone: 'Australia/Sydney', locale: 'en-AU', name: '澳大利亚' },
  NZ: { timezone: 'Pacific/Auckland', locale: 'en-NZ', name: '新西兰' },
  IN: { timezone: 'Asia/Kolkata', locale: 'en-IN', name: '印度' },
  TH: { timezone: 'Asia/Bangkok', locale: 'th-TH', name: '泰国' },
  MY: { timezone: 'Asia/Kuala_Lumpur', locale: 'en-MY', name: '马来西亚' },
  ID: { timezone: 'Asia/Jakarta', locale: 'id-ID', name: '印度尼西亚' },
  PH: { timezone: 'Asia/Manila', locale: 'en-PH', name: '菲律宾' },
  VN: { timezone: 'Asia/Ho_Chi_Minh', locale: 'vi-VN', name: '越南' },
  AE: { timezone: 'Asia/Dubai', locale: 'en-AE', name: '阿联酋' },
  IL: { timezone: 'Asia/Jerusalem', locale: 'he-IL', name: '以色列' },
  SA: { timezone: 'Asia/Riyadh', locale: 'ar-SA', name: '沙特阿拉伯' },
  BR: { timezone: 'America/Sao_Paulo', locale: 'pt-BR', name: '巴西' },
  MX: { timezone: 'America/Mexico_City', locale: 'es-MX', name: '墨西哥' },
  AR: { timezone: 'America/Argentina/Buenos_Aires', locale: 'es-AR', name: '阿根廷' },
  CL: { timezone: 'America/Santiago', locale: 'es-CL', name: '智利' },
  CO: { timezone: 'America/Bogota', locale: 'es-CO', name: '哥伦比亚' },
  ZA: { timezone: 'Africa/Johannesburg', locale: 'en-ZA', name: '南非' },
  RU: { timezone: 'Europe/Moscow', locale: 'ru-RU', name: '俄罗斯' },
  UA: { timezone: 'Europe/Kyiv', locale: 'uk-UA', name: '乌克兰' },
});

const DEFAULT_REGION_CONFIG = Object.freeze({
  autoAlignOnOpen: true,
  syncLocale: true,
  persistToEnvironment: true,
  timeoutMs: 2800,
  cacheTtlMinutes: 10,
  apiEndpoints: DEFAULT_API_ENDPOINTS,
  countryOverrides: '',
});

function clampInt(value, min, max, fallback) {
  const num = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function isValidTimeZone(tz) {
  const candidate = String(tz || '').trim();
  if (!candidate || candidate.length > 64) return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return true;
  } catch {
    return false;
  }
}

function normalizeLocaleTag(locale, fallback = 'en-US') {
  const raw = String(locale || '').trim().replace(/_/g, '-');
  if (!raw || raw.length > 32) return fallback;
  try {
    const canonical = Intl.getCanonicalLocales(raw);
    return canonical[0] || fallback;
  } catch {
    return fallback;
  }
}

function buildAcceptLanguageHeader(locale) {
  const primary = normalizeLocaleTag(locale, 'en-US');
  const base = primary.split('-')[0].toLowerCase();
  if (base === 'en') {
    return primary === 'en' ? 'en-US,en;q=0.9' : `${primary},en;q=0.9`;
  }
  return `${primary},${base};q=0.9,en-US;q=0.8,en;q=0.7`;
}

function parseApiEndpoints(rawText) {
  const lines = String(rawText ?? DEFAULT_API_ENDPOINTS)
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

  const valid = [];
  for (const item of lines) {
    try {
      const parsed = new URL(item);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !valid.includes(parsed.href)) {
        valid.push(parsed.href);
      }
    } catch {
      // Skip malformed URL
    }
  }
  return valid.length ? valid : DEFAULT_API_ENDPOINTS.split('\n');
}

function parseCountryOverrides(rawText) {
  const map = new Map();
  String(rawText || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const match = /^([A-Za-z]{2})\s*=\s*([^,\s]+)(?:\s*,\s*([A-Za-z0-9_-]+))?$/.exec(trimmed);
      if (!match) return;
      const code = match[1].toUpperCase();
      const tz = match[2].trim();
      const loc = match[3] ? normalizeLocaleTag(match[3].trim(), '') : '';
      if (isValidTimeZone(tz)) {
        map.set(code, { timezone: tz, locale: loc || COUNTRY_DEFAULTS[code]?.locale || 'en-US' });
      }
    });
  return map;
}

function normalizeRegionConfig(input = {}, base = DEFAULT_REGION_CONFIG) {
  const src = input && typeof input === 'object' ? input : {};
  const fallback = { ...DEFAULT_REGION_CONFIG, ...(base && typeof base === 'object' ? base : {}) };
  const bool = (key) => (src[key] !== undefined ? Boolean(src[key]) : Boolean(fallback[key]));
  const rawEndpoints = src.apiEndpoints !== undefined ? String(src.apiEndpoints) : String(fallback.apiEndpoints);
  const endpoints = parseApiEndpoints(rawEndpoints);
  const rawOverrides = src.countryOverrides !== undefined ? String(src.countryOverrides) : String(fallback.countryOverrides || '');

  return {
    autoAlignOnOpen: bool('autoAlignOnOpen'),
    syncLocale: bool('syncLocale'),
    persistToEnvironment: bool('persistToEnvironment'),
    timeoutMs: clampInt(src.timeoutMs, 800, 15000, fallback.timeoutMs || 2800),
    cacheTtlMinutes: clampInt(src.cacheTtlMinutes, 0, 1440, fallback.cacheTtlMinutes ?? 10),
    apiEndpoints: endpoints.join('\n'),
    countryOverrides: rawOverrides.replace(/\r/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean).join('\n'),
  };
}

function inferLocaleFromTimezone(tz) {
  if (!tz) return 'en-US';
  if (tz === 'Asia/Shanghai' || tz === 'Asia/Chongqing' || tz === 'Asia/Harbin') return 'zh-CN';
  if (tz === 'Asia/Hong_Kong') return 'zh-HK';
  if (tz === 'Asia/Taipei') return 'zh-TW';
  if (tz === 'Asia/Tokyo') return 'ja-JP';
  if (tz === 'Asia/Seoul') return 'ko-KR';
  if (tz === 'Asia/Singapore') return 'en-SG';
  if (tz === 'Europe/London') return 'en-GB';
  if (tz === 'Europe/Berlin') return 'de-DE';
  if (tz === 'Europe/Paris') return 'fr-FR';
  if (tz.startsWith('Australia/')) return 'en-AU';
  return 'en-US';
}

function parseGeoApiResponse(rawBody, sourceUrl = '', overridesMap = new Map()) {
  const text = String(rawBody || '').trim();
  if (!text) return null;

  // 1. Key=Value trace format (e.g. Cloudflare /cdn-cgi/trace)
  if (!text.startsWith('{') && text.includes('ip=') && text.includes('loc=')) {
    const kv = {};
    for (const line of text.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0) kv[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    const countryCode = String(kv.loc || '').toUpperCase();
    if (!countryCode || countryCode === 'XX') return null;
    const override = overridesMap.get(countryCode);
    const preset = override || COUNTRY_DEFAULTS[countryCode] || { timezone: 'UTC', locale: 'en-US', name: countryCode };
    return {
      ip: String(kv.ip || ''),
      countryCode,
      countryName: COUNTRY_DEFAULTS[countryCode]?.name || countryCode,
      city: String(kv.colo || ''),
      timezone: preset.timezone,
      locale: preset.locale,
      precision: 'country',
      sourceUrl,
    };
  }

  // 2. Generic JSON GeoIP formats (ip.sb, ipwho.is, ipapi.co, ipinfo.io, ip-api, freeipapi, etc.)
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  if (data.success === false || data.error === true || data.status === 'fail') return null;

  const ip = String(
    data.ip
    || data.query
    || data.ipAddress
    || data.ip_address
    || data.traits?.ip_address
    || '',
  ).trim();

  const rawCountry = String(
    data.country_code
    || data.countryCode
    || data.country_code2
    || data.countryIsoCode
    || data.loc
    || (typeof data.country === 'string' && data.country.length === 2 ? data.country : '')
    || data.location?.country_code
    || '',
  ).trim().toUpperCase();
  const countryCode = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : '';

  const rawTz = String(
    (typeof data.timezone === 'object' && data.timezone !== null ? (data.timezone.id || data.timezone.name) : data.timezone)
    || (typeof data.time_zone === 'object' && data.time_zone !== null ? (data.time_zone.name || data.time_zone.id) : data.time_zone)
    || data.timeZone
    || data.tz
    || data.location?.time_zone
    || '',
  ).trim();

  const override = countryCode ? overridesMap.get(countryCode) : null;
  const preset = countryCode ? COUNTRY_DEFAULTS[countryCode] : null;
  const validApiTz = isValidTimeZone(rawTz) ? rawTz : '';
  const finalTimezone = validApiTz || override?.timezone || preset?.timezone || '';
  if (!finalTimezone) return null;

  const rawLang = typeof data.languages === 'string' ? data.languages.split(',')[0].trim() : '';
  const finalLocale = override?.locale
    || preset?.locale
    || (rawLang ? normalizeLocaleTag(rawLang, '') : '')
    || inferLocaleFromTimezone(finalTimezone);

  const city = String(
    data.city
    || data.cityName
    || data.region_name
    || data.regionName
    || data.region
    || '',
  ).trim();

  const countryName = preset?.name
    || String(data.country_name || data.countryName || (typeof data.country === 'string' && data.country.length > 2 ? data.country : '') || countryCode)
    || countryCode;

  return {
    ip,
    countryCode,
    countryName,
    city,
    timezone: finalTimezone,
    locale: normalizeLocaleTag(finalLocale, 'en-US'),
    precision: validApiTz ? 'city' : 'country',
    sourceUrl,
  };
}

class RegionAlignManager {
  constructor({ app, session, getEnvironments, getEnvironmentWindows, persistEnvironments, isPluginInstalled, normalizeProxy, getUserAgent, fetchWithSession }) {
    this.app = app;
    this.session = session;
    this.getEnvironments = getEnvironments;
    this.getEnvironmentWindows = getEnvironmentWindows;
    this.persistEnvironments = persistEnvironments;
    this.isPluginInstalled = isPluginInstalled || (() => true);
    this.normalizeProxy = normalizeProxy || null;
    this.getUserAgent = getUserAgent || (() => '');
    this.fetchWithSession = fetchWithSession || null;
    this.configFile = path.join(app.getPath('userData'), 'region-align-config.json');
    this.config = { ...DEFAULT_REGION_CONFIG };
    this.proxyCache = new Map();
    this.envStatus = new Map();
    this.sessionHeadersMap = new Map();
    this.hookedSessions = new WeakSet();
    this.attachedWebContents = new WeakMap();
  }

  async load() {
    try {
      const raw = await fs.readFile(this.configFile, 'utf8');
      this.config = normalizeRegionConfig(JSON.parse(raw.replace(/^\uFEFF/, '')));
    } catch {
      this.config = { ...DEFAULT_REGION_CONFIG };
    }
    return this.config;
  }

  async persist() {
    await fs.mkdir(path.dirname(this.configFile), { recursive: true });
    const tmp = `${this.configFile}.${process.pid}.${randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(this.config, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      await fs.rename(tmp, this.configFile);
    } catch {
      await fs.rm(this.configFile, { force: true }).catch(() => {});
      await fs.rename(tmp, this.configFile);
    }
  }

  getConfig() {
    return {
      ...this.config,
      defaultEndpoints: DEFAULT_API_ENDPOINTS,
      envResults: Object.fromEntries(this.envStatus.entries()),
    };
  }

  async updateConfig(patch = {}) {
    this.config = normalizeRegionConfig(patch, this.config);
    this.proxyCache.clear();
    await this.persist();
    return this.getConfig();
  }

  async resetDefaults() {
    this.config = { ...DEFAULT_REGION_CONFIG };
    this.proxyCache.clear();
    await this.persist();
    return this.getConfig();
  }

  async requestTextViaSession(browserSession, url, signal) {
    if (typeof this.fetchWithSession === 'function') {
      return this.fetchWithSession(browserSession, url, signal);
    }
    if (browserSession && typeof browserSession.fetch === 'function') {
      const resp = await browserSession.fetch(url, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/138.0.0.0 Safari/537.36',
        },
        signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp.text();
    }
    const resp = await fetch(url, { cache: 'no-store', signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.text();
  }

  async probeSessionRegion(browserSession, { proxyKey = '', forceRefresh = false } = {}) {
    const ttlMs = (Number(this.config.cacheTtlMinutes) || 0) * 60_000;
    if (!forceRefresh && proxyKey && ttlMs > 0) {
      const cached = this.proxyCache.get(proxyKey);
      if (cached && Date.now() - cached.detectedAtMs < ttlMs) {
        return { ...cached, fromCache: true };
      }
    }

    const endpoints = parseApiEndpoints(this.config.apiEndpoints);
    const overrides = parseCountryOverrides(this.config.countryOverrides);
    const timeoutMs = clampInt(this.config.timeoutMs, 800, 15000, 2800);

    const jsonEndpoints = endpoints.filter((u) => !u.includes('/cdn-cgi/trace'));
    const traceEndpoints = endpoints.filter((u) => u.includes('/cdn-cgi/trace'));

    const runEndpoint = async (url, budgetMs) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), budgetMs);
      const started = Date.now();
      try {
        const body = await this.requestTextViaSession(browserSession, url, controller.signal);
        const parsed = parseGeoApiResponse(body, url, overrides);
        if (!parsed) throw new Error('UNRECOGNIZED_GEO_PAYLOAD');
        return {
          ...parsed,
          latencyMs: Math.max(1, Date.now() - started),
          detectedAt: new Date().toISOString(),
          detectedAtMs: Date.now(),
          fromCache: false,
        };
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
    };

    let detected = null;
    const errors = [];

    if (jsonEndpoints.length > 0) {
      try {
        detected = await Promise.any(jsonEndpoints.map((u) => runEndpoint(u, timeoutMs)));
      } catch (aggErr) {
        if (Array.isArray(aggErr?.errors)) {
          errors.push(...aggErr.errors.map((e) => e?.message || String(e)));
        }
      }
    }

    if (!detected && traceEndpoints.length > 0) {
      try {
        detected = await Promise.any(traceEndpoints.map((u) => runEndpoint(u, Math.min(timeoutMs, 2200))));
      } catch (aggErr) {
        if (Array.isArray(aggErr?.errors)) {
          errors.push(...aggErr.errors.map((e) => e?.message || String(e)));
        }
      }
    }

    if (!detected) {
      throw new Error(`IP 识别接口请求未成功（${errors.slice(0, 2).join('; ') || '连接超时'}）`);
    }

    if (proxyKey) {
      this.proxyCache.set(proxyKey, detected);
    }
    return detected;
  }

  ensureSessionLanguageHeader(browserSession, partitionKey) {
    if (!browserSession?.webRequest?.onBeforeSendHeaders) return;
    if (this.hookedSessions.has(browserSession)) return;
    this.hookedSessions.add(browserSession);

    browserSession.webRequest.onBeforeSendHeaders((details, callback) => {
      const acceptLanguage = this.sessionHeadersMap.get(partitionKey);
      if (acceptLanguage && this.isPluginInstalled() && this.config.syncLocale) {
        const requestHeaders = { ...details.requestHeaders };
        delete requestHeaders['accept-language'];
        requestHeaders['Accept-Language'] = acceptLanguage;
        callback({ requestHeaders });
        return;
      }
      callback({ requestHeaders: details.requestHeaders });
    });
  }

  effectiveRegionForEnvironment(environment, detected = null) {
    const timezone = (detected?.timezone && isValidTimeZone(detected.timezone))
      ? detected.timezone
      : (isValidTimeZone(environment.timezone) ? environment.timezone : 'Asia/Shanghai');
    const locale = this.config.syncLocale
      ? normalizeLocaleTag(detected?.locale || environment.locale || 'zh-CN', 'en-US')
      : normalizeLocaleTag(environment.locale || 'zh-CN', 'zh-CN');
    const acceptLanguage = buildAcceptLanguageHeader(locale);
    return { timezone, locale, acceptLanguage };
  }

  async applyCdpRegionToWebContents(webContents, region, userAgent = '') {
    if (!webContents || webContents.isDestroyed?.()) return false;
    const dbg = webContents.debugger;
    if (!dbg) return false;

    if (!this.isPluginInstalled()) {
      if (dbg.isAttached()) {
        try { await dbg.sendCommand('Emulation.setTimezoneOverride', { timezoneId: '' }); } catch {}
        try { await dbg.sendCommand('Emulation.setLocaleOverride', { locale: '' }); } catch {}
        try { dbg.detach(); } catch {}
      }
      return false;
    }

    if (typeof webContents.isDevToolsOpened === 'function' && webContents.isDevToolsOpened()) {
      return false;
    }

    try {
      if (!dbg.isAttached()) {
        dbg.attach('1.3');
      }
      await dbg.sendCommand('Emulation.setTimezoneOverride', { timezoneId: region.timezone });
      if (this.config.syncLocale) {
        await dbg.sendCommand('Emulation.setLocaleOverride', { locale: region.locale }).catch(() => {});
        if (userAgent) {
          await dbg.sendCommand('Network.setUserAgentOverride', {
            userAgent,
            acceptLanguage: region.acceptLanguage,
            platform: 'Win32',
          }).catch(() => {});
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  prepareForDevTools(webContents) {
    try {
      if (webContents?.debugger?.isAttached()) {
        webContents.debugger.detach();
      }
    } catch {}
  }

  attachWindowLifecycle(win, environment, userAgent = '') {
    if (!win || win.isDestroyed?.() || !win.webContents) return;
    const wc = win.webContents;
    if (this.attachedWebContents.has(wc)) return;

    const getRegion = () => this.effectiveRegionForEnvironment(environment, this.envStatus.get(environment.id));
    this.attachedWebContents.set(wc, { environmentId: environment.id, userAgent });

    wc.on('did-start-navigation', (_event, _url, _isInPlace, isMainFrame) => {
      if (isMainFrame && this.isPluginInstalled()) {
        this.applyCdpRegionToWebContents(wc, getRegion(), userAgent).catch(() => {});
      }
    });

    wc.on('devtools-closed', () => {
      if (this.isPluginInstalled()) {
        this.applyCdpRegionToWebContents(wc, getRegion(), userAgent).catch(() => {});
      }
    });
  }

  async alignBeforeWindowOpen(environment, browserSession, { userAgent = '', normalizeProxy } = {}) {
    this.ensureSessionLanguageHeader(browserSession, environment.partition);
    if (!this.isPluginInstalled()) {
      this.sessionHeadersMap.delete(environment.partition);
      return null;
    }

    let detected = null;
    if (this.config.autoAlignOnOpen) {
      const proxyRules = environment.proxy && typeof normalizeProxy === 'function'
        ? normalizeProxy(environment.proxy)
        : String(environment.proxy || '');
      const proxyKey = proxyRules || '__system__';
      try {
        detected = await this.probeSessionRegion(browserSession, { proxyKey, forceRefresh: false });
        this.envStatus.set(environment.id, detected);
        if (this.config.persistToEnvironment) {
          let changed = false;
          if (detected.timezone && environment.timezone !== detected.timezone) {
            environment.timezone = detected.timezone;
            changed = true;
          }
          if (this.config.syncLocale && detected.locale && environment.locale !== detected.locale) {
            environment.locale = detected.locale;
            changed = true;
          }
          environment.lastRegionInfo = {
            ip: detected.ip,
            countryCode: detected.countryCode,
            countryName: detected.countryName,
            city: detected.city,
            timezone: detected.timezone,
            locale: detected.locale,
            latencyMs: detected.latencyMs,
            detectedAt: detected.detectedAt,
          };
          if (changed && typeof this.persistEnvironments === 'function') {
            await this.persistEnvironments().catch(() => {});
          }
        }
      } catch {
        // Fallback gracefully to environment's stored timezone/locale without blocking window launch
      }
    }

    const region = this.effectiveRegionForEnvironment(environment, detected);
    if (this.config.syncLocale) {
      this.sessionHeadersMap.set(environment.partition, region.acceptLanguage);
    } else {
      this.sessionHeadersMap.delete(environment.partition);
    }
    return { region, detected };
  }

  async syncAllOpenWindows({ userAgent = '' } = {}) {
    const envs = this.getEnvironments();
    const map = this.getEnvironmentWindows();
    for (const env of envs) {
      const wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
      if (!wins.length) continue;
      const region = this.effectiveRegionForEnvironment(env, this.envStatus.get(env.id));
      if (this.isPluginInstalled() && this.config.syncLocale) {
        this.sessionHeadersMap.set(env.partition, region.acceptLanguage);
      } else {
        this.sessionHeadersMap.delete(env.partition);
      }
      for (const win of wins) {
        await this.applyCdpRegionToWebContents(win.webContents, region, userAgent);
      }
    }
  }

  async runForEnvironment(env, envNumber, { mode = 'detect-align', normalizeProxy, userAgent = '', onStatus } = {}) {
    const report = (status) => onStatus?.(status);
    const normProxyFn = normalizeProxy || this.normalizeProxy;
    const ua = userAgent || this.getUserAgent();
    const browserSession = this.session.fromPartition(env.partition);
    const proxyRules = env.proxy && typeof normProxyFn === 'function'
      ? normProxyFn(env.proxy)
      : String(env.proxy || '');
    await browserSession.setProxy(proxyRules ? { proxyRules } : { mode: 'system' });
    this.ensureSessionLanguageHeader(browserSession, env.partition);

    const wins = [...(this.getEnvironmentWindows().get(env.id) || [])].filter((w) => !w.isDestroyed());

    if (mode === 'clear-override') {
      this.sessionHeadersMap.delete(env.partition);
      for (const win of wins) {
        if (win.webContents?.debugger?.isAttached()) {
          try { await win.webContents.debugger.sendCommand('Emulation.setTimezoneOverride', { timezoneId: '' }); } catch {}
          try { await win.webContents.debugger.sendCommand('Emulation.setLocaleOverride', { locale: '' }); } catch {}
          try { win.webContents.debugger.detach(); } catch {}
        }
      }
      report('🔌 已解除该窗口的时区/语言覆盖');
      return {
        id: randomUUID(),
        ok: true,
        kind: 'region-align',
        cleared: true,
        pluginId: 'ip-timezone-align',
        pluginName: 'IP 自动时区与区域对齐',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        proxy: proxyRules || '跟随系统代理',
        timezone: env.timezone || 'Asia/Shanghai',
        locale: env.locale || 'zh-CN',
        prompt: '已解除动态时区覆盖（恢复系统默认）',
        completedAt: new Date().toISOString(),
      };
    }

    report(`正在通过环境代理请求 IP 判断 API（${proxyRules || '系统网络'}）…`);
    const detected = await this.probeSessionRegion(browserSession, {
      proxyKey: proxyRules || '__system__',
      forceRefresh: true,
    });
    this.envStatus.set(env.id, detected);

    const region = this.effectiveRegionForEnvironment(env, detected);
    if (this.config.persistToEnvironment) {
      env.timezone = region.timezone;
      if (this.config.syncLocale) env.locale = region.locale;
      env.lastRegionInfo = {
        ip: detected.ip,
        countryCode: detected.countryCode,
        countryName: detected.countryName,
        city: detected.city,
        timezone: region.timezone,
        locale: region.locale,
        latencyMs: detected.latencyMs,
        detectedAt: detected.detectedAt,
      };
      env.updatedAt = new Date().toISOString();
      if (typeof this.persistEnvironments === 'function') {
        await this.persistEnvironments().catch(() => {});
      }
    }

    if (this.config.syncLocale) {
      this.sessionHeadersMap.set(env.partition, region.acceptLanguage);
    }

    let verifiedInWindow = '';
    for (const win of wins) {
      this.attachWindowLifecycle(win, env, ua);
      await this.applyCdpRegionToWebContents(win.webContents, region, ua);
      try {
        const res = await win.webContents.executeJavaScript(
          '({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, lang: navigator.language })',
          true,
        );
        if (res?.tz) verifiedInWindow = `${res.tz} / ${res.lang}`;
      } catch {}
    }

    let apiHost = '';
    try { apiHost = new URL(detected.sourceUrl).host; } catch { apiHost = detected.sourceUrl; }
    const locLabel = [detected.countryCode, detected.countryName, detected.city].filter(Boolean).join(' · ');
    report(`✅ ${locLabel || detected.ip} → ${region.timezone} (${detected.latencyMs}ms)`);

    return {
      id: randomUUID(),
      ok: true,
      kind: 'region-align',
      pluginId: 'ip-timezone-align',
      pluginName: 'IP 自动时区与区域对齐',
      environmentId: env.id,
      environmentIndex: envNumber,
      environmentName: env.name,
      proxy: proxyRules || '跟随系统代理',
      ip: detected.ip || '未知',
      countryCode: detected.countryCode || '',
      countryName: detected.countryName || '',
      city: detected.city || '',
      timezone: region.timezone,
      locale: region.locale,
      acceptLanguage: region.acceptLanguage,
      precision: detected.precision,
      apiHost,
      latencyMs: detected.latencyMs,
      windowApplied: wins.length > 0,
      verifiedInWindow,
      prompt: `${detected.ip || '出口'} (${locLabel || '自动'}) → ${region.timezone} / ${region.locale}`,
      completedAt: new Date().toISOString(),
    };
  }
}

module.exports = {
  RegionAlignManager,
  DEFAULT_REGION_CONFIG,
  DEFAULT_API_ENDPOINTS,
  COUNTRY_DEFAULTS,
  isValidTimeZone,
  normalizeLocaleTag,
  buildAcceptLanguageHeader,
  parseApiEndpoints,
  parseCountryOverrides,
  normalizeRegionConfig,
  parseGeoApiResponse,
};
