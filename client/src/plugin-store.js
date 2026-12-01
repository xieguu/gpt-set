const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const DEFAULT_STORE_SOURCES = Object.freeze([
  'https://cdn.jsdelivr.net/gh/xieguu/gpt-set@main/marketplace/registry.json',
  'https://raw.githubusercontent.com/xieguu/gpt-set/main/marketplace/registry.json',
]);

function compareSemver(left = '0.0.0', right = '0.0.0') {
  const parse = (v) => String(v || '0.0.0')
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(left);
  const b = parse(right);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i += 1) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

function buildMirrorUrls(rawUrl) {
  const primary = String(rawUrl || '').trim();
  if (!primary) return [];
  const candidates = [primary];

  // raw.githubusercontent.com/<owner>/<repo>/<ref>/<rest> <-> cdn.jsdelivr.net/gh/<owner>/<repo>@<ref>/<rest>
  const rawMatch = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i.exec(primary);
  if (rawMatch) {
    const [, owner, repo, ref, rest] = rawMatch;
    candidates.push(`https://cdn.jsdelivr.net/gh/${owner}/${repo}@${ref}/${rest}`);
  }

  const jsdMatch = /^https:\/\/cdn\.jsdelivr\.net\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.+)$/i.exec(primary);
  if (jsdMatch) {
    const [, owner, repo, ref, rest] = jsdMatch;
    candidates.push(`https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${rest}`);
  }

  return [...new Set(candidates)];
}

function normalizeStoreSources(input) {
  const lines = Array.isArray(input)
    ? input
    : String(input ?? '').replace(/\r/g, '\n').split('\n');
  const out = [];
  for (const raw of lines) {
    const trimmed = String(raw || '').trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    try {
      const parsed = new URL(trimmed);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !out.includes(parsed.href)) {
        out.push(parsed.href);
      }
    } catch {
      // Skip invalid URL
    }
  }
  return out.length ? out : [...DEFAULT_STORE_SOURCES];
}

function parseStoreRegistry(rawText, registryUrl = '') {
  const parsed = typeof rawText === 'string'
    ? JSON.parse(rawText.replace(/^\uFEFF/, ''))
    : rawText;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('无效的插件源索引格式。');
  }

  const storeName = String(
    parsed.storeName || parsed.name || parsed.title || (() => {
      try { return new URL(registryUrl).host; } catch { return '在线插件源'; }
    })(),
  ).trim().slice(0, 60);

  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.plugins)
      ? parsed.plugins
      : Array.isArray(parsed.items)
        ? parsed.items
        : [];

  const entries = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim();
    const name = String(item.name || '').trim();
    const rawDl = String(item.downloadUrl || item.url || item.manifestUrl || '').trim();
    if (!id || !name || (!rawDl && !item.inlinePlugin)) continue;

    let resolvedUrl = rawDl;
    let relativePath = '';
    if (rawDl) {
      if (/^https?:\/\//i.test(rawDl)) {
        resolvedUrl = rawDl;
      } else if (registryUrl && /^https?:\/\//i.test(registryUrl)) {
        try {
          resolvedUrl = new URL(rawDl, registryUrl).href;
        } catch {
          continue;
        }
      } else {
        relativePath = rawDl.replace(/^\.\//, '');
      }
    }

    entries.push({
      id,
      name: name.slice(0, 80),
      icon: String(item.icon || '🧩').trim().slice(0, 4) || '🧩',
      version: String(item.version || '1.0.0').trim().slice(0, 24) || '1.0.0',
      author: String(item.author || storeName || '社区贡献').trim().slice(0, 40),
      category: String(item.category || '商店插件').trim().slice(0, 32),
      type: String(item.type || 'js-console').trim(),
      description: String(item.description || '').trim().slice(0, 300) || '来自在线插件市场的扩展插件。',
      downloadUrl: resolvedUrl,
      relativePath,
      sha256: typeof item.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(item.sha256.trim())
        ? item.sha256.trim().toLowerCase()
        : '',
      storeName,
      registryUrl,
      inlinePlugin: item.inlinePlugin && typeof item.inlinePlugin === 'object' ? item.inlinePlugin : null,
    });
  }

  return { storeName, entries };
}

class PluginStoreManager {
  constructor({ app, projectRoot, normalizePluginDefinition, fetchImpl }) {
    this.app = app;
    this.projectRoot = projectRoot || '';
    this.normalizePluginDefinition = normalizePluginDefinition;
    this.fetchImpl = fetchImpl || globalThis.fetch;
    this.cacheFile = path.join(app.getPath('userData'), 'plugin-store-cache.json');
    this.storeSources = [...DEFAULT_STORE_SOURCES];
    this.remoteItems = [];
    this.sourceStatuses = [];
    this.lastSyncedAt = '';
  }

  localSeedMarketplaceDir() {
    if (!this.projectRoot) return '';
    return path.join(this.projectRoot, 'marketplace');
  }

  async load() {
    try {
      const raw = await fs.readFile(this.cacheFile, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (parsed?.storeSources) {
        this.storeSources = normalizeStoreSources(parsed.storeSources);
      }
      if (Array.isArray(parsed?.remoteItems)) {
        this.remoteItems = parsed.remoteItems;
      }
      if (Array.isArray(parsed?.sourceStatuses)) {
        this.sourceStatuses = parsed.sourceStatuses;
      }
      if (typeof parsed?.lastSyncedAt === 'string') {
        this.lastSyncedAt = parsed.lastSyncedAt;
      }
    } catch {
      this.storeSources = [...DEFAULT_STORE_SOURCES];
    }

    if (!this.remoteItems.length) {
      await this.loadLocalSeedItems().catch(() => {});
    }
  }

  async loadLocalSeedItems() {
    const seedDir = this.localSeedMarketplaceDir();
    if (!seedDir) return [];
    try {
      const raw = await fs.readFile(path.join(seedDir, 'registry.json'), 'utf8');
      const { entries } = parseStoreRegistry(raw, '');
      for (const entry of entries) {
        if (!entry.downloadUrl && entry.relativePath) {
          entry.localSeedPath = path.join(seedDir, entry.relativePath);
        }
      }
      if (!this.remoteItems.length) {
        this.remoteItems = entries;
      }
      return entries;
    } catch {
      return [];
    }
  }

  async persist() {
    await fs.mkdir(path.dirname(this.cacheFile), { recursive: true });
    const tmp = `${this.cacheFile}.${process.pid}.${randomUUID()}.tmp`;
    const payload = {
      storeSources: this.storeSources,
      lastSyncedAt: this.lastSyncedAt,
      sourceStatuses: this.sourceStatuses,
      remoteItems: this.remoteItems,
    };
    await fs.writeFile(tmp, JSON.stringify(payload, null, 2), 'utf8');
    try {
      await fs.rename(tmp, this.cacheFile);
    } catch {
      await fs.rm(this.cacheFile, { force: true }).catch(() => {});
      await fs.rename(tmp, this.cacheFile);
    }
  }

  getStoreConfig() {
    return {
      storeSources: [...this.storeSources],
      defaultSources: [...DEFAULT_STORE_SOURCES],
      lastSyncedAt: this.lastSyncedAt,
      sourceStatuses: this.sourceStatuses,
      remoteCount: this.remoteItems.length,
    };
  }

  async updateStoreSources(rawSources) {
    this.storeSources = normalizeStoreSources(rawSources);
    await this.persist();
    return this.refreshCatalog();
  }

  async resetStoreSources() {
    this.storeSources = [...DEFAULT_STORE_SOURCES];
    await this.persist();
    return this.refreshCatalog();
  }

  async fetchTextWithFallback(rawUrl, timeoutMs = 6000) {
    const candidates = buildMirrorUrls(rawUrl);
    let lastErr = null;
    for (const url of candidates) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const sep = url.includes('?') ? '&' : '?';
        const bustUrl = `${url}${sep}_t=${Math.floor(Date.now() / 60000)}`;
        const resp = await this.fetchImpl(bustUrl, {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/json, text/plain;q=0.9, */*;q=0.8' },
          signal: controller.signal,
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const text = await resp.text();
        return { text, resolvedUrl: url };
      } catch (err) {
        lastErr = err;
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
    }
    throw lastErr || new Error('无法连接插件源');
  }

  async refreshCatalog() {
    const mergedById = new Map();

    // Load local seed first as offline fallback baseline
    const seedItems = await this.loadLocalSeedItems();
    for (const item of seedItems) {
      mergedById.set(item.id, item);
    }

    const statuses = await Promise.all(this.storeSources.map(async (sourceUrl) => {
      const started = Date.now();
      try {
        const { text, resolvedUrl } = await this.fetchTextWithFallback(sourceUrl, 6000);
        const { storeName, entries } = parseStoreRegistry(text, resolvedUrl);
        for (const entry of entries) {
          const prev = mergedById.get(entry.id);
          if (!prev || compareSemver(entry.version, prev.version) >= 0) {
            // Preserve localSeedPath if same ID exists in local seed for offline download fallback
            const localSeedPath = prev?.localSeedPath || '';
            mergedById.set(entry.id, { ...entry, localSeedPath });
          }
        }
        return {
          url: sourceUrl,
          resolvedUrl,
          storeName,
          ok: true,
          count: entries.length,
          latencyMs: Math.max(1, Date.now() - started),
        };
      } catch (err) {
        return {
          url: sourceUrl,
          ok: false,
          count: 0,
          error: err?.message || String(err),
          latencyMs: Math.max(1, Date.now() - started),
        };
      }
    }));

    this.sourceStatuses = statuses;
    if (mergedById.size > 0 || statuses.some((s) => s.ok)) {
      this.remoteItems = [...mergedById.values()];
    }
    this.lastSyncedAt = new Date().toISOString();
    await this.persist();
    return this.getStoreConfig();
  }

  mergeWithLocalPlugins(builtins, customPlugins) {
    const remoteMap = new Map(this.remoteItems.map((item) => [item.id, item]));
    const builtinIds = new Set(builtins.map((b) => b.id));

    const enrichedCustoms = customPlugins.map((local) => {
      const remote = remoteMap.get(local.id);
      if (!remote) {
        return {
          ...local,
          localInstalled: true,
          fromStore: Boolean(local.fromStore),
          remoteAvailable: false,
          hasUpdate: false,
        };
      }
      const hasUpdate = compareSemver(remote.version, local.version) > 0;
      return {
        ...local,
        localInstalled: true,
        fromStore: true,
        remoteAvailable: true,
        storeName: remote.storeName,
        remoteVersion: remote.version,
        downloadUrl: remote.downloadUrl,
        hasUpdate,
      };
    });

    const localIds = new Set([...builtinIds, ...customPlugins.map((c) => c.id)]);
    const uninstalledStoreItems = [];
    for (const remote of this.remoteItems) {
      if (localIds.has(remote.id)) continue;
      uninstalledStoreItems.push({
        id: remote.id,
        name: remote.name,
        icon: remote.icon,
        version: remote.version,
        remoteVersion: remote.version,
        author: remote.author,
        category: remote.category,
        type: remote.type,
        builtin: false,
        installed: false,
        localInstalled: false,
        fromStore: true,
        remoteAvailable: true,
        hasUpdate: false,
        storeName: remote.storeName,
        downloadUrl: remote.downloadUrl,
        description: remote.description,
        defaultPrompt: '',
        customScript: '',
        autoEnhance: false,
      });
    }

    return [...builtins, ...enrichedCustoms, ...uninstalledStoreItems];
  }

  async fetchPluginPackage(pluginId) {
    let remote = this.remoteItems.find((item) => item.id === pluginId);
    if (!remote) {
      await this.refreshCatalog();
      remote = this.remoteItems.find((item) => item.id === pluginId);
    }
    if (!remote) {
      throw new Error(`在线插件源中未找到插件「${pluginId}」。`);
    }

    if (remote.inlinePlugin) {
      return this.normalizePluginDefinition(
        { ...remote.inlinePlugin, id: remote.id, installed: true },
        { id: remote.id, builtin: false, installed: true },
      );
    }

    let rawJsonText = '';
    if (remote.downloadUrl) {
      try {
        const { text } = await this.fetchTextWithFallback(remote.downloadUrl, 8000);
        rawJsonText = text;
      } catch (netErr) {
        if (remote.localSeedPath) {
          rawJsonText = await fs.readFile(remote.localSeedPath, 'utf8');
        } else {
          throw new Error(`下载插件失败：${netErr.message}`);
        }
      }
    } else if (remote.localSeedPath) {
      rawJsonText = await fs.readFile(remote.localSeedPath, 'utf8');
    } else {
      throw new Error('该商店插件缺少下载地址。');
    }

    if (remote.sha256) {
      const actualHash = createHash('sha256').update(rawJsonText, 'utf8').digest('hex').toLowerCase();
      if (actualHash !== remote.sha256) {
        throw new Error('插件包 SHA-256 校验不匹配，已拒绝安装。');
      }
    }

    const parsed = JSON.parse(rawJsonText.replace(/^\uFEFF/, ''));
    const normalized = this.normalizePluginDefinition(
      { ...parsed, id: remote.id, version: parsed.version || remote.version, installed: true },
      { id: remote.id, builtin: false, installed: true },
    );
    return {
      ...normalized,
      fromStore: true,
      storeName: remote.storeName,
    };
  }

  async fetchPluginFromDirectUrl(directUrl) {
    const trimmed = String(directUrl || '').trim();
    let parsedUrl;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      throw new Error('请输入有效的 http/https 插件 JSON 地址。');
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error('仅支持 http 或 https 协议地址。');
    }
    const { text } = await this.fetchTextWithFallback(parsedUrl.href, 8000);
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    const id = String(parsed.id || `store-${randomUUID().slice(0, 8)}`).trim();
    const normalized = this.normalizePluginDefinition(
      { ...parsed, id, installed: true },
      { id, builtin: false, installed: true },
    );
    return { ...normalized, fromStore: true };
  }
}

module.exports = {
  PluginStoreManager,
  DEFAULT_STORE_SOURCES,
  compareSemver,
  buildMirrorUrls,
  normalizeStoreSources,
  parseStoreRegistry,
};
