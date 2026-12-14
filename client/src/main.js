const { app, BrowserWindow, session, ipcMain, shell, dialog, clipboard, net } = require('electron');
const fs = require('node:fs/promises');
const tcpNet = require('node:net');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { McpManager, stripBom } = require('./mcp-manager');
const { LIMITS: COOKIE_TRANSFER_LIMITS, buildPackage, parsePackage, cookieToSetDetails } = require('./cookie-transfer');
const { ImagePluginManager } = require('./image-plugin');
const { KeepChatGptManager } = require('./keep-chatgpt');
const { RegionAlignManager } = require('./region-align');
const { RemoteAuthManager } = require('./remote-auth');
const { cleanClientCaches } = require('./cache-cleaner');

const DEFAULT_URL = 'https://chatgpt.com/';
const USER_DATA_DIRECTORY = 'gpt-set-client';
app.setPath('userData', path.join(app.getPath('appData'), USER_DATA_DIRECTORY));
const PROJECT_ROOT = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..', '..');
const MCP_EXTENSION_SOURCE = path.join(PROJECT_ROOT, 'chatgpt-image-bridge-extension');
const hasSingleInstanceLock = app.requestSingleInstanceLock();

let mainWindow;
let environments = [];
let environmentsConfigError = null;
let mcpManager;
let imagePluginManager;
let keepChatGptManager;
let regionAlignManager;
let remoteAuthManager;
let environmentWriteQueue = Promise.resolve();
const activeEnvironmentSessions = new Set();
const extensionSignatures = new Map();
const extensionInstallPromises = new Map();
const environmentWindows = new Map();
let extensionSourceSignaturePromise = null;

const clone = (value) => JSON.parse(JSON.stringify(value));
const configPath = () => path.join(app.getPath('userData'), 'environments.json');
const extensionRoot = () => path.join(app.getPath('userData'), 'extensions');
const portableExecutableDirectory = () => path.resolve(
  String(process.env.PORTABLE_EXECUTABLE_DIR || '').trim() || path.dirname(process.execPath),
);
const manualExtensionDirectory = () => app.isPackaged
  ? path.join(portableExecutableDirectory(), 'chatgpt-image-bridge-extension')
  : MCP_EXTENSION_SOURCE;

async function atomicWriteJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    await fs.copyFile(file, `${file}.bak`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    await fs.rename(temporary, file);
  } catch (error) {
    if (!['EEXIST', 'EPERM'].includes(error.code)) throw error;
    await fs.rm(file, { force: true });
    await fs.rename(temporary, file);
  }
}

async function atomicWriteSelectedJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      await fs.rename(temporary, file);
    } catch (error) {
      if (!['EEXIST', 'EPERM'].includes(error.code)) throw error;
      await fs.rm(file, { force: true });
      await fs.rename(temporary, file);
    }
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}

function normalizeLoadedEnvironments(data) {
  if (!Array.isArray(data)) throw new Error('环境配置根节点必须是数组。');
  const ids = new Set();
  return data.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('环境配置包含无效项目。');
    const id = String(item.id || '').trim();
    const partition = String(item.partition || '').trim();
    if (!id || ids.has(id) || !partition.startsWith('persist:gpt-env-')) throw new Error('环境 ID 或 partition 无效。');
    ids.add(id);
    return { ...item, id, partition };
  });
}

async function loadEnvironments() {
  environmentsConfigError = null;
  const file = configPath();
  try {
    environments = normalizeLoadedEnvironments(JSON.parse(stripBom(await fs.readFile(file, 'utf8'))));
    return;
  } catch (error) {
    if (error.code === 'ENOENT') {
      environments = [];
      return;
    }
    console.error('读取环境配置失败，尝试备份:', error);
  }

  try {
    environments = normalizeLoadedEnvironments(JSON.parse(stripBom(await fs.readFile(`${file}.bak`, 'utf8'))));
    await fs.rename(file, `${file}.corrupt-${Date.now()}`).catch(() => {});
    await atomicWriteJson(file, environments);
  } catch (backupError) {
    environments = [];
    environmentsConfigError = new Error(`环境配置和备份都已损坏，原文件未被覆盖：${backupError.message}`);
  }
}

async function persistEnvironments() {
  if (environmentsConfigError) throw environmentsConfigError;
  const snapshot = clone(environments);
  const task = environmentWriteQueue.then(() => atomicWriteJson(configPath(), snapshot));
  environmentWriteQueue = task.catch(() => {});
  await task;
}

function assertEnvironmentConfig() {
  if (environmentsConfigError) throw environmentsConfigError;
}

function findEnvironment(id) {
  assertEnvironmentConfig();
  const environment = environments.find((item) => item.id === id);
  if (!environment) throw new Error('环境不存在。');
  return environment;
}

function normalizeUrl(value) {
  const url = new URL(value || DEFAULT_URL);
  if (url.protocol !== 'https:') throw new Error('站点地址必须使用 HTTPS。');
  return url.toString();
}

function normalizeProxy(value) {
  if (!value) return '';
  const proxy = new URL(value);
  if (!['http:', 'https:', 'socks4:', 'socks5:'].includes(proxy.protocol) || !proxy.hostname || !proxy.port) {
    throw new Error('代理必须为带端口的 http、https、socks4 或 socks5 地址。');
  }
  if (proxy.username || proxy.password || (proxy.pathname && proxy.pathname !== '/') || proxy.search || proxy.hash) {
    throw new Error('代理地址不能包含账号、路径、参数或片段。');
  }
  return `${proxy.protocol}//${proxy.host}`;
}

function defaultMcpInstanceId() {
  return mcpManager?.defaultInstance()?.id || '';
}

function normalizeMcpInstanceId(value) {
  const id = String(value || '').trim();
  if (!id) return defaultMcpInstanceId();
  mcpManager.find(id);
  return id;
}

function sanitizeInput(input, current = {}) {
  const name = String(input.name || '').trim();
  if (!name || name.length > 80) throw new Error('环境名称必须为 1–80 个字符。');
  const nextBridgeEnabled = input.imageBridgeEnabled === undefined
    ? (current.imageBridgeEnabled !== false)
    : (input.imageBridgeEnabled === true || input.imageBridgeEnabled === 'on');
  const next = {
    ...current,
    name,
    provider: input.provider === 'custom' ? 'custom' : 'chatgpt',
    baseUrl: normalizeUrl(input.baseUrl),
    proxy: normalizeProxy(String(input.proxy || '').trim()),
    locale: String(input.locale || 'zh-CN').trim().slice(0, 32) || 'zh-CN',
    timezone: String(input.timezone || 'Asia/Shanghai').trim().slice(0, 64) || 'Asia/Shanghai',
    imageBridgeEnabled: nextBridgeEnabled,
    mcpInstanceId: normalizeMcpInstanceId(
      Object.prototype.hasOwnProperty.call(input, 'mcpInstanceId') ? input.mcpInstanceId : current.mcpInstanceId,
    ),
    updatedAt: new Date().toISOString(),
  };
  for (const key of ['remoteAccountId', 'remoteAccountName', 'remoteServerUrl', 'remoteSyncedAt']) {
    if (Object.prototype.hasOwnProperty.call(input, key)) {
      next[key] = String(input[key] || '').trim().slice(0, 256);
    }
  }
  if (Object.prototype.hasOwnProperty.call(input, 'remoteVersion')) {
    const parsedVersion = Number(input.remoteVersion);
    next.remoteVersion = Number.isFinite(parsedVersion) && parsedVersion > 0 ? parsedVersion : undefined;
  }
  if (Object.prototype.hasOwnProperty.call(input, 'accountSource')) {
    next.accountSource = input.accountSource === 'remote' ? 'remote' : 'local';
  } else if (!next.accountSource) {
    next.accountSource = 'local';
  }
  return next;
}

async function createEnvironmentRecord(input) {
  assertEnvironmentConfig();
  const now = new Date().toISOString();
  const id = randomUUID();
  const environment = sanitizeInput(input, { id, partition: `persist:gpt-env-${id}`, createdAt: now, archived: false });
  environments.unshift(environment);
  try {
    await persistEnvironments();
  } catch (error) {
    environments = environments.filter((item) => item.id !== id);
    throw error;
  }
  return clone(environment);
}

async function updateEnvironmentRecord(id, input) {
  const environment = findEnvironment(id);
  const original = { ...environment };
  Object.assign(environment, sanitizeInput({ ...environment, ...input }, environment));
  try {
    await persistEnvironments();
  } catch (error) {
    Object.assign(environment, original);
    throw error;
  }
  if (activeEnvironmentSessions.has(id)) await applyImageBridgeExtension(environment, { force: true });
  return clone(environment);
}

function isImageBridgePluginEnabled() {
  return imagePluginManager ? imagePluginManager.isImageBridgeInstalled() : true;
}

function effectiveImageBridgeEnabled(environment) {
  return isImageBridgePluginEnabled() && environment.imageBridgeEnabled !== false;
}

function chromiumUserAgent() {
  const version = process.versions.chrome || '138.0.0.0';
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`;
}

function configureSession(browserSession) {
  browserSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(['clipboard-sanitized-write', 'fullscreen', 'payment-handler'].includes(permission));
  });
  browserSession.setPermissionCheckHandler((_webContents, permission) => ['clipboard-sanitized-write', 'fullscreen', 'payment-handler'].includes(permission));
}

function bridgeConfigForEnvironment(environment) {
  let instance;
  try { instance = mcpManager.find(environment.mcpInstanceId || defaultMcpInstanceId()); } catch { instance = mcpManager.defaultInstance(); }
  if (!instance) return { endpoint: 'http://127.0.0.1:8787/bridge/capture', token: '', enabled: false, managed: true };
  return {
    endpoint: `http://127.0.0.1:${instance.port}/bridge/capture`,
    token: instance.token,
    enabled: effectiveImageBridgeEnabled(environment),
    managed: true,
  };
}

async function extensionSourceSignature() {
  if (extensionSourceSignaturePromise) return extensionSourceSignaturePromise;
  extensionSourceSignaturePromise = (async () => {
    const hash = createHash('sha256');
    const visit = async (directory, relativeDirectory = '') => {
      const entries = await fs.readdir(directory, { withFileTypes: true });
      entries.sort((left, right) => left.name.localeCompare(right.name));
      for (const entry of entries) {
        const relativePath = path.join(relativeDirectory, entry.name);
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          await visit(fullPath, relativePath);
        } else if (entry.isFile()) {
          hash.update(relativePath.replaceAll('\\', '/'));
          hash.update('\0');
          hash.update(await fs.readFile(fullPath));
          hash.update('\0');
        }
      }
    };
    await visit(MCP_EXTENSION_SOURCE);
    return hash.digest('hex');
  })().catch((error) => {
    extensionSourceSignaturePromise = null;
    throw error;
  });
  return extensionSourceSignaturePromise;
}

async function syncExtensionSource(destination) {
  const sourceSignature = await extensionSourceSignature();
  const signatureFile = `${destination}.source-signature`;
  const [installedSignature, manifestAvailable] = await Promise.all([
    fs.readFile(signatureFile, 'utf8').catch((error) => error.code === 'ENOENT' ? '' : Promise.reject(error)),
    fs.access(path.join(destination, 'manifest.json')).then(() => true, () => false),
  ]);
  if (manifestAvailable && installedSignature === sourceSignature) return;
  await fs.cp(MCP_EXTENSION_SOURCE, destination, { recursive: true, force: true });
  await fs.writeFile(signatureFile, sourceSignature, 'utf8');
}

async function ensureManualExtensionDirectory() {
  const destination = manualExtensionDirectory();
  if (destination === MCP_EXTENSION_SOURCE) return destination;
  try {
    await fs.access(path.join(destination, 'manifest.json'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await fs.cp(MCP_EXTENSION_SOURCE, destination, { recursive: true, force: true });
  }
  return destination;
}

async function installExtensionForEnvironment(environment) {
  if (extensionInstallPromises.has(environment.id)) return extensionInstallPromises.get(environment.id);
  const task = (async () => {
    const destination = path.join(extensionRoot(), `image-bridge-${environment.id}`);
    await fs.mkdir(extensionRoot(), { recursive: true });
    await syncExtensionSource(destination);
    const managedConfig = `export default ${JSON.stringify(bridgeConfigForEnvironment(environment), null, 2)};\n`;
    const managedConfigPath = path.join(destination, 'managed-config.js');
    const installedConfig = await fs.readFile(managedConfigPath, 'utf8').catch((error) => error.code === 'ENOENT' ? '' : Promise.reject(error));
    if (installedConfig !== managedConfig) await fs.writeFile(managedConfigPath, managedConfig, 'utf8');
    return { destination, signature: managedConfig };
  })().finally(() => {
    if (extensionInstallPromises.get(environment.id) === task) extensionInstallPromises.delete(environment.id);
  });
  extensionInstallPromises.set(environment.id, task);
  return task;
}

async function loadImageBridgeExtension(browserSession, environment, { force = false } = {}) {
  const { destination, signature } = await installExtensionForEnvironment(environment);
  const loaded = browserSession.getAllExtensions().find((extension) => extension.name === 'GPT Set Image Bridge');
  if (!force && loaded && extensionSignatures.get(environment.id) === signature) return loaded;
  if (loaded) await browserSession.removeExtension(loaded.id);
  const extension = await browserSession.loadExtension(destination, { allowFileAccess: true });
  extensionSignatures.set(environment.id, signature);
  return extension;
}

async function unloadImageBridgeExtension(browserSession, environment) {
  const loaded = browserSession.getAllExtensions().find((extension) => extension.name === 'GPT Set Image Bridge');
  if (loaded) await browserSession.removeExtension(loaded.id);
  extensionSignatures.delete(environment.id);
}

async function applyImageBridgeExtension(environment, { force = false } = {}) {
  const browserSession = session.fromPartition(environment.partition);
  if (!effectiveImageBridgeEnabled(environment)) {
    await unloadImageBridgeExtension(browserSession, environment);
    for (const win of environmentWindows.get(environment.id) || []) {
      if (!win.isDestroyed()) {
        win.webContents.executeJavaScript('document.querySelector("#gpt-set-image-assistant")?.remove()').catch(() => {});
      }
    }
    return;
  }
  await loadImageBridgeExtension(browserSession, environment, { force });
}

async function syncAllActiveImageBridges() {
  const targets = environments.filter((environment) => activeEnvironmentSessions.has(environment.id));
  await Promise.allSettled(targets.map((environment) => applyImageBridgeExtension(environment, { force: true })));
}

async function syncImageBridgeForInstance(instanceId) {
  const targets = environments.filter((environment) => environment.mcpInstanceId === instanceId && activeEnvironmentSessions.has(environment.id));
  await Promise.allSettled(targets.map((environment) => applyImageBridgeExtension(environment, { force: true })));
}

const recentCapturedCallbacks = new Map();

function isLoopbackOAuthCallbackUrl(rawUrl) {
  const text = String(rawUrl || '').trim();
  if (!/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//i.test(text)) return false;
  try {
    const parsed = new URL(text);
    const hasOAuthParam = ['code', 'error', 'token', 'id_token', 'access_token', 'state']
      .some((k) => parsed.searchParams.has(k) || parsed.hash.includes(`${k}=`));
    return hasOAuthParam || /callback/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function probeLocalTcpPort(port, timeoutMs = 180) {
  return new Promise((resolve) => {
    const numPort = Number(port) || 80;
    const socket = new tcpNet.Socket();
    let done = false;
    const finish = (open) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(numPort, '127.0.0.1');
  });
}

function buildCapturedCallbackDataUrl(callbackUrl, homeUrl = DEFAULT_URL) {
  const safeJsonUrl = JSON.stringify(String(callbackUrl || ''));
  const safeHomeUrl = JSON.stringify(String(homeUrl || DEFAULT_URL));
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>认证回调网址已捕获</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09111f;color:#eaf2ff;font-family:system-ui,-apple-system,sans-serif;padding:24px;box-sizing:border-box}
.box{max-width:720px;width:100%;background:#101d33;border:1px solid #2b4570;border-radius:14px;padding:24px;box-shadow:0 18px 48px rgba(0,0,0,.45)}
h1{margin:0 0 8px;font-size:18px;color:#4ade80}
p{margin:0 0 14px;font-size:13px;color:#a9c1e8;line-height:1.6}
textarea{width:100%;box-sizing:border-box;background:#08101e;color:#93c5fd;border:1px solid #314f80;border-radius:10px;padding:12px;font-family:Consolas,monospace;font-size:13px;line-height:1.5;resize:vertical}
.row{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap}
button{padding:9px 16px;border-radius:8px;border:none;font-weight:600;font-size:13px;cursor:pointer}
.pri{background:#2563eb;color:#fff}.sec{background:#1e2f4d;color:#eaf2ff;border:1px solid #35507f}
</style></head><body><div class="box">
<h1>✅ 认证跳转完成 · 已捕获并自动复制返回网址</h1>
<p>检测到本地回调地址（端口未在本地监听），已为你完整拦截保留回调 URL 并自动复制到剪贴板，可直接粘贴回认证工具：</p>
<textarea id="cb-url" rows="4" readonly></textarea>
<div class="row">
<button class="pri" id="copy-btn">📋 复制完整返回网址</button>
<button class="sec" id="home-btn">↩ 返回站点首页</button>
</div></div>
<script>
const url=${safeJsonUrl};const home=${safeHomeUrl};
const box=document.getElementById('cb-url');box.value=url;box.focus();box.select();
document.getElementById('copy-btn').onclick=async()=>{box.select();try{await navigator.clipboard.writeText(url);}catch{document.execCommand('copy');}document.getElementById('copy-btn').textContent='✅ 已复制到剪贴板';};
document.getElementById('home-btn').onclick=()=>{location.href=home;};
</script></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function attachOAuthLoopbackInterceptor(targetWin, environment) {
  if (!targetWin || targetWin.isDestroyed()) return;

  const handleCandidate = (event, candidateUrl, { fromFailLoad = false } = {}) => {
    if (!isLoopbackOAuthCallbackUrl(candidateUrl)) return false;
    const dedupKey = `${environment.id}|${candidateUrl}`;
    const prevTs = recentCapturedCallbacks.get(dedupKey) || 0;
    const isDuplicate = Date.now() - prevTs < 1500;
    recentCapturedCallbacks.set(dedupKey, Date.now());

    if (!isDuplicate) {
      clipboard.writeText(String(candidateUrl));
      const notifiedWaiter = imagePluginManager?.notifyCapturedCallbackUrl?.(environment.id, candidateUrl);
      if (!notifiedWaiter && mainWindow && !mainWindow.isDestroyed()) {
        const idx = environments.findIndex((item) => item.id === environment.id) + 1;
        mainWindow.webContents.send('plugin:oauthCallbackCaptured', {
          environmentId: environment.id,
          environmentIndex: idx > 0 ? idx : 0,
          environmentName: environment.name,
          callbackUrl: candidateUrl,
        });
      }
    }

    if (fromFailLoad) {
      if (!targetWin.isDestroyed()) {
        targetWin.loadURL(buildCapturedCallbackDataUrl(candidateUrl, environment.baseUrl)).catch(() => {});
      }
      return true;
    }

    let port = 80;
    try {
      const parsed = new URL(candidateUrl);
      port = Number(parsed.port) || 80;
    } catch {
      port = 80;
    }

    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    probeLocalTcpPort(port, 180).then((portOpen) => {
      if (targetWin.isDestroyed()) return;
      if (portOpen) {
        fetch(candidateUrl).catch(() => {});
      }
      targetWin.loadURL(buildCapturedCallbackDataUrl(candidateUrl, environment.baseUrl)).catch(() => {});
    });
    return true;
  };

  targetWin.webContents.on('will-redirect', (event, url) => {
    handleCandidate(event, url);
  });
  targetWin.webContents.on('will-navigate', (event, url) => {
    handleCandidate(event, url);
  });
  targetWin.webContents.on('did-fail-load', (_event, _errCode, _errDesc, validatedURL) => {
    handleCandidate(null, validatedURL, { fromFailLoad: true });
  });
}

function configureChildWindow(child, environment) {
  if (!environmentWindows.has(environment.id)) environmentWindows.set(environment.id, new Set());
  environmentWindows.get(environment.id).add(child);
  child.on('closed', () => {
    const windows = environmentWindows.get(environment.id);
    windows?.delete(child);
    if (!windows?.size) {
      environmentWindows.delete(environment.id);
      remoteAuthManager?.handleWindowClosed(environment.id).catch(console.error);
    }
  });
  child.removeMenu();
  const childUa = chromiumUserAgent();
  child.webContents.setUserAgent(childUa);
  if (regionAlignManager) {
    regionAlignManager.attachWindowLifecycle(child, environment, childUa);
    const childRegion = regionAlignManager.effectiveRegionForEnvironment(environment, regionAlignManager.envStatus.get(environment.id));
    regionAlignManager.applyCdpRegionToWebContents(child.webContents, childRegion, childUa).catch(() => {});
  }
  attachOAuthLoopbackInterceptor(child, environment);
  child.webContents.on('will-navigate', (event, url) => {
    if (isLoopbackOAuthCallbackUrl(url)) return;
    if (url !== 'about:blank' && !url.startsWith('https://') && !url.startsWith('data:text/html')) {
      event.preventDefault();
    }
  });
  child.webContents.setWindowOpenHandler(({ url }) => securePopupOptions(url, environment));
  child.webContents.on('did-create-window', (nested) => configureChildWindow(nested, environment));
}

function securePopupOptions(url, environment) {
  try {
    const blankBootstrap = !url || url === 'about:blank';
    const target = blankBootstrap ? null : new URL(url);
    if (target && target.protocol !== 'https:') return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 1120,
        height: 820,
        webPreferences: {
          partition: environment.partition,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
        },
      },
    };
  } catch {
    return { action: 'deny' };
  }
}

async function openEnvironment(id, options = {}) {
  let environment = findEnvironment(id);
  const existingOpenWindows = [...(environmentWindows.get(environment.id) || [])].filter((w) => !w.isDestroyed());
  if (!existingOpenWindows.length && environment.remoteAccountId && remoteAuthManager) {
    await remoteAuthManager.syncLinkedEnvironmentBeforeOpen(environment.id).catch(() => {});
    environment = findEnvironment(id);
  }
  const browserSession = session.fromPartition(environment.partition);
  activeEnvironmentSessions.add(environment.id);
  configureSession(browserSession);
  imagePluginManager?.attachSessionDownloadInterceptor(browserSession);
  await applyImageBridgeExtension(environment);
  const ua = chromiumUserAgent();
  browserSession.setUserAgent(ua);
  const proxyRules = environment.proxy ? normalizeProxy(environment.proxy) : '';
  await browserSession.setProxy(proxyRules ? { proxyRules } : { mode: 'system' });
  const alignedRegion = await regionAlignManager?.alignBeforeWindowOpen(environment, browserSession, {
    userAgent: ua,
    normalizeProxy,
  });

  const win = new BrowserWindow({
    width: environment.windowBounds?.width || 1280,
    height: environment.windowBounds?.height || 900,
    minWidth: 720,
    minHeight: 520,
    title: `GPT Set · ${environment.name}`,
    webPreferences: {
      partition: environment.partition,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  if (!environmentWindows.has(environment.id)) environmentWindows.set(environment.id, new Set());
  environmentWindows.get(environment.id).add(win);
  win.removeMenu();
  win.webContents.setUserAgent(ua);
  regionAlignManager?.attachWindowLifecycle(win, environment, ua);
  if (alignedRegion?.region) {
    await regionAlignManager?.applyCdpRegionToWebContents(win.webContents, alignedRegion.region, ua);
  }
  win.webContents.setWindowOpenHandler(({ url }) => securePopupOptions(url, environment));
  win.webContents.on('did-create-window', (child) => configureChildWindow(child, environment));
  attachOAuthLoopbackInterceptor(win, environment);
  keepChatGptManager?.attachWindowAutoInject(win, environment.id);
  remoteAuthManager?.attachEnvironmentSessionWatcher(environment, win);
  win.on('close', () => {
    const bounds = win.getBounds();
    const existing = environments.find((item) => item.id === environment.id);
    if (existing) {
      existing.windowBounds = { width: bounds.width, height: bounds.height };
      persistEnvironments().catch(console.error);
    }
  });
  win.on('closed', () => {
    const windows = environmentWindows.get(environment.id);
    windows?.delete(win);
    if (!windows?.size) {
      environmentWindows.delete(environment.id);
      remoteAuthManager?.handleWindowClosed(environment.id).catch(console.error);
    }
  });
  environment.lastOpenedAt = new Date().toISOString();
  await persistEnvironments();
  let loadError = '';
  const targetLoadUrl = options?.initialUrl ? normalizeUrl(options.initialUrl) : environment.baseUrl;
  try {
    await win.loadURL(targetLoadUrl);
  } catch (error) {
    if (error?.code !== 'ERR_ABORTED') {
      loadError = `${error.code || 'LOAD_ERROR'}: ${error.message}`;
      console.error(`环境「${environment.name}」加载失败:`, error);
    }
  }
  return { opened: true, loadError };
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    show: false,
    title: 'GPT Set',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  mainWindow.removeMenu();
  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
    mainWindow.focus();
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
}

function registerMcpHandlers() {
  ipcMain.handle('mcp:list', () => mcpManager.list());
  ipcMain.handle('mcp:create', async (_event, input) => mcpManager.create(input));
  ipcMain.handle('mcp:update', async (_event, id, input) => {
    try {
      return await mcpManager.update(id, input);
    } finally {
      await syncImageBridgeForInstance(id);
    }
  });
  ipcMain.handle('mcp:delete', async (_event, id) => {
    const fallback = mcpManager.instances.find((instance) => instance.id !== id)?.id || '';
    const affected = environments.filter((environment) => environment.mcpInstanceId === id);
    for (const environment of affected) environment.mcpInstanceId = fallback;
    try {
      if (affected.length) await persistEnvironments();
    } catch (error) {
      for (const environment of affected) environment.mcpInstanceId = id;
      throw error;
    }
    let result;
    try {
      result = await mcpManager.remove(id);
    } catch (error) {
      for (const environment of affected) environment.mcpInstanceId = id;
      if (affected.length) await persistEnvironments();
      throw error;
    }
    await Promise.allSettled(affected.filter((environment) => activeEnvironmentSessions.has(environment.id))
      .map((environment) => applyImageBridgeExtension(environment, { force: true })));
    return result;
  });
  ipcMain.handle('mcp:findPort', (_event, preferred) => mcpManager.findAvailablePort(preferred));
  ipcMain.handle('mcp:pickWorkspace', async (_event, defaultPath) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择 MCP 工作目录', defaultPath: defaultPath || mcpManager.defaultWorkspace,
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? '' : (result.filePaths[0] || '');
  });
  ipcMain.handle('mcp:start', (_event, id) => mcpManager.start(id));
  ipcMain.handle('mcp:stop', (_event, id) => mcpManager.stop(id));
  ipcMain.handle('mcp:restart', (_event, id) => mcpManager.restart(id));
  ipcMain.handle('mcp:startTunnel', (_event, id) => mcpManager.startTunnel(id || defaultMcpInstanceId()));
  ipcMain.handle('mcp:stopTunnel', (_event, id) => mcpManager.stopTunnel(id));
  ipcMain.handle('mcp:startAll', () => mcpManager.startAll());
  ipcMain.handle('mcp:stopAll', () => mcpManager.stopAll());
  ipcMain.handle('mcp:rotateToken', async (_event, id) => {
    try {
      return await mcpManager.rotateToken(id);
    } finally {
      await syncImageBridgeForInstance(id);
    }
  });
  ipcMain.handle('mcp:openExtension', async () => {
    const destination = await ensureManualExtensionDirectory();
    const openError = await shell.openPath(destination);
    if (openError) throw new Error(`打开图片桥接扩展目录失败：${openError}`);
    return { path: destination };
  });

  // 兼容旧版渲染器；升级过程中不会因为 IPC 名称变化而丢失控制能力。
  ipcMain.handle('mcp:status', async () => {
    const items = await mcpManager.list();
    const first = items[0] || { running: false, workspaceRoot: '', port: 8787, endpoint: 'http://127.0.0.1:8787/mcp' };
    return { ...first, count: items.length, runningCount: items.filter((item) => item.running).length };
  });
  ipcMain.handle('mcp:chooseWorkspace', async (_event, id) => {
    const target = id ? mcpManager.find(id) : mcpManager.defaultInstance();
    if (!target) return null;
    const selected = await dialog.showOpenDialog(mainWindow, {
      title: '选择 MCP 工作目录', defaultPath: target.workspaceRoot,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (selected.canceled || !selected.filePaths[0]) return null;
    return mcpManager.update(target.id, { ...target, workspaceRoot: selected.filePaths[0] });
  });
}

function registerEnvironmentHandlers() {
  ipcMain.handle('environments:list', () => { assertEnvironmentConfig(); return clone(environments); });
  ipcMain.handle('environments:create', async (_event, input) => createEnvironmentRecord(input));
  ipcMain.handle('environments:update', async (_event, id, input) => updateEnvironmentRecord(id, input));
  ipcMain.handle('environments:copy', async (_event, id) => {
    const source = findEnvironment(id);
    const now = new Date().toISOString();
    const newId = randomUUID();
    const copy = {
      ...source, id: newId, name: `${source.name} 副本`, partition: `persist:gpt-env-${newId}`,
      createdAt: now, updatedAt: now, lastOpenedAt: undefined, windowBounds: undefined,
      accountSource: 'local',
      remoteAccountId: '', remoteAccountName: '', remoteServerUrl: '', remoteSyncedAt: '', remoteVersion: undefined,
    };
    environments.unshift(copy);
    try { await persistEnvironments(); } catch (error) {
      environments = environments.filter((item) => item.id !== newId);
      throw error;
    }
    return clone(copy);
  });
  ipcMain.handle('environments:setArchived', async (_event, id, archived) => {
    const environment = findEnvironment(id);
    const previousArchived = environment.archived;
    environment.archived = Boolean(archived);
    environment.updatedAt = new Date().toISOString();
    try { await persistEnvironments(); } catch (error) {
      environment.archived = previousArchived;
      throw error;
    }
  });
  ipcMain.handle('environments:open', (_event, id) => openEnvironment(id));
  ipcMain.handle('environments:wipe', async (_event, id) => {
    const environment = findEnvironment(id);
    const browserSession = session.fromPartition(environment.partition);
    await browserSession.clearStorageData({ storages: ['cookies', 'filesystem', 'indexdb', 'localstorage', 'serviceworkers', 'cache_storage', 'websql'] });
    await browserSession.clearCache();
  });
  ipcMain.handle('environments:cleanCache', async () => {
    assertEnvironmentConfig();
    const openEnvironmentIds = [];
    for (const [envId, windows] of environmentWindows.entries()) {
      if (windows && [...windows].some((win) => !win.isDestroyed())) {
        openEnvironmentIds.push(envId);
      }
    }
    return cleanClientCaches({
      userDataDir: app.getPath('userData'),
      environments,
      openEnvironmentIds,
      clearSessionCache: (partition) => session.fromPartition(partition).clearCache(),
    });
  });
  ipcMain.handle('environments:delete', async (_event, id) => {
    const environment = findEnvironment(id);
    const nextEnvironments = environments.filter((item) => item.id !== environment.id);
    const previousEnvironments = environments;
    environments = nextEnvironments;
    try {
      await persistEnvironments();
    } catch (error) {
      environments = previousEnvironments;
      throw error;
    }
    for (const win of environmentWindows.get(environment.id) || []) {
      if (!win.isDestroyed()) win.destroy();
    }
    environmentWindows.delete(environment.id);
    const browserSession = session.fromPartition(environment.partition);
    const cleanup = await Promise.allSettled([
      browserSession.clearStorageData(),
      browserSession.clearCache(),
      fs.rm(path.join(extensionRoot(), `image-bridge-${environment.id}`), { recursive: true, force: true }),
    ]);
    for (const result of cleanup) {
      if (result.status === 'rejected') console.error(`环境「${environment.name}」删除后清理失败:`, result.reason);
    }
    activeEnvironmentSessions.delete(environment.id);
    extensionSignatures.delete(environment.id);
  });
  ipcMain.handle('environments:import', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: '导入环境配置', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths[0]) return 0;
    const parsed = JSON.parse(stripBom(await fs.readFile(filePaths[0], 'utf8')));
    if (!Array.isArray(parsed.environments)) throw new Error('无效的环境配置文件。');
    const now = new Date().toISOString();
    const imported = parsed.environments.map((item) => {
      const id = randomUUID();
      return sanitizeInput({ ...item, mcpInstanceId: '' }, { id, partition: `persist:gpt-env-${id}`, createdAt: now, archived: false });
    });
    environments.unshift(...imported);
    try { await persistEnvironments(); } catch (error) {
      const importedIds = new Set(imported.map((item) => item.id));
      environments = environments.filter((item) => !importedIds.has(item.id));
      throw error;
    }
    return imported.length;
  });
  ipcMain.handle('environments:export', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: '导出环境配置', defaultPath: 'gpt-set-environments.json', filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return false;
    const safe = environments.map(({ partition, mcpInstanceId, ...environment }) => environment);
    await fs.writeFile(filePath, JSON.stringify({ version: 2, environments: safe }, null, 2), 'utf8');
    return true;
  });
  ipcMain.handle('environments:exportSessions', async () => {
    assertEnvironmentConfig();
    if (!environments.length) throw new Error('没有可导出的浏览器环境。');
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: '导出登录态', defaultPath: 'gpt-set-cookie-sessions.json', filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return null;
    const items = [];
    let cookieCount = 0;
    for (const environment of environments) {
      const cookies = await session.fromPartition(environment.partition).cookies.get({});
      cookieCount += cookies.length;
      items.push({ environment, cookies });
    }
    const payload = buildPackage(items);
    await atomicWriteSelectedJson(filePath, payload);
    return { environments: items.length, cookies: cookieCount };
  });
  ipcMain.handle('environments:importSessions', async () => {
    assertEnvironmentConfig();
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: '导入登录态', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths[0]) return null;
    const sourcePath = filePaths[0];
    const sourceStat = await fs.stat(sourcePath);
    if (!sourceStat.isFile() || sourceStat.size > COOKIE_TRANSFER_LIMITS.fileBytes) {
      throw new Error('登录态文件无效或超过大小限制。');
    }
    const payload = parsePackage(await fs.readFile(sourcePath, 'utf8'));
    const now = new Date().toISOString();
    const imported = payload.environments.map((item) => {
      const id = randomUUID();
      const environment = sanitizeInput(
        { ...item, mcpInstanceId: '' },
        { id, partition: `persist:gpt-env-${id}`, createdAt: now, archived: false },
      );
      return { environment, cookies: item.cookies };
    });
    let cookieCount = 0;
    try {
      for (const item of imported) {
        const browserSession = session.fromPartition(item.environment.partition);
        for (const cookie of item.cookies) {
          await browserSession.cookies.set(cookieToSetDetails(cookie));
          cookieCount += 1;
        }
        await browserSession.flushStorageData();
      }
      environments.unshift(...imported.map((item) => item.environment));
      try {
        await persistEnvironments();
      } catch (error) {
        const importedIds = new Set(imported.map((item) => item.environment.id));
        environments = environments.filter((item) => !importedIds.has(item.id));
        throw error;
      }
    } catch (error) {
      await Promise.allSettled(imported.map(({ environment }) => {
        const browserSession = session.fromPartition(environment.partition);
        return Promise.all([browserSession.clearStorageData(), browserSession.clearCache()]);
      }));
      throw error;
    }
    return { environments: imported.length, cookies: cookieCount };
  });
}

function registerPluginHandlers() {
  ipcMain.handle('plugin:getState', () => imagePluginManager.getState());
  ipcMain.handle('plugin:setDownloadDir', (_event, dirPath) => imagePluginManager.setDownloadDir(dirPath));
  ipcMain.handle('plugin:pickDownloadDir', async (_event, defaultPath) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择图片下载保存目录',
      defaultPath: defaultPath || imagePluginManager.downloadDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return '';
    return imagePluginManager.setDownloadDir(result.filePaths[0]);
  });
  ipcMain.handle('plugin:openDownloadDir', async (_event, dirPath) => {
    const target = String(dirPath || imagePluginManager.downloadDir).trim();
    await fs.mkdir(target, { recursive: true });
    const openError = await shell.openPath(target);
    if (openError) throw new Error(`打开下载目录失败：${openError}`);
    return { path: target };
  });
  ipcMain.handle('plugin:openPluginsDir', async () => {
    await fs.mkdir(imagePluginManager.pluginsDir, { recursive: true });
    const openError = await shell.openPath(imagePluginManager.pluginsDir);
    if (openError) throw new Error(`打开插件目录失败：${openError}`);
    return { path: imagePluginManager.pluginsDir };
  });
  ipcMain.handle('plugin:savePlugin', async (_event, input) => {
    const saved = await imagePluginManager.savePlugin(input);
    await syncAllActiveImageBridges();
    await regionAlignManager?.syncAllOpenWindows({ userAgent: chromiumUserAgent() });
    return saved;
  });
  ipcMain.handle('plugin:setInstalled', async (_event, pluginId, installed) => {
    const updated = await imagePluginManager.setPluginInstalled(pluginId, installed);
    if (!imagePluginManager.isLocalMcpInstalled()) {
      await mcpManager?.stopAll().catch(() => {});
    }
    await syncAllActiveImageBridges();
    await regionAlignManager?.syncAllOpenWindows({ userAgent: chromiumUserAgent() });
    return updated;
  });
  ipcMain.handle('plugin:deletePlugin', async (_event, pluginId) => {
    const removed = await imagePluginManager.deletePlugin(pluginId);
    if (!imagePluginManager.isLocalMcpInstalled()) {
      await mcpManager?.stopAll().catch(() => {});
    }
    await syncAllActiveImageBridges();
    await regionAlignManager?.syncAllOpenWindows({ userAgent: chromiumUserAgent() });
    return removed;
  });
  ipcMain.handle('plugin:refreshStore', () => imagePluginManager.refreshStore());
  ipcMain.handle('plugin:installFromStore', async (_event, pluginId) => {
    const installed = await imagePluginManager.installFromStore(pluginId);
    if (installed?.type === 'remote-auth' && installed.remoteConfig) {
      await remoteAuthManager?.applyPluginPreset(installed.remoteConfig).catch(() => {});
    }
    await syncAllActiveImageBridges();
    await regionAlignManager?.syncAllOpenWindows({ userAgent: chromiumUserAgent() });
    return installed;
  });
  ipcMain.handle('plugin:installFromUrl', async (_event, directUrl) => {
    const installed = await imagePluginManager.installFromUrl(directUrl);
    if (installed?.type === 'remote-auth' && installed.remoteConfig) {
      await remoteAuthManager?.applyPluginPreset(installed.remoteConfig).catch(() => {});
    }
    await syncAllActiveImageBridges();
    await regionAlignManager?.syncAllOpenWindows({ userAgent: chromiumUserAgent() });
    return installed;
  });
  ipcMain.handle('plugin:updateStoreSources', (_event, rawSources) => imagePluginManager.updateStoreSources(rawSources));
  ipcMain.handle('plugin:resetStoreSources', () => imagePluginManager.resetStoreSources());
  ipcMain.handle('plugin:importPlugin', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: '导入插件包 (.json)',
      properties: ['openFile'],
      filters: [{ name: 'GPT Set Plugin JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths[0]) return null;
    const imported = await imagePluginManager.importPluginFromFile(filePaths[0]);
    if (imported?.type === 'remote-auth' && imported.remoteConfig) {
      await remoteAuthManager?.applyPluginPreset(imported.remoteConfig).catch(() => {});
    }
    await syncAllActiveImageBridges();
    return imported;
  });
  ipcMain.handle('plugin:exportPlugin', async (_event, pluginId) => {
    await imagePluginManager.reloadPlugins();
    const plugin = imagePluginManager.plugins.find((p) => p.id === pluginId);
    if (!plugin) throw new Error('插件不存在。');
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: '导出插件配置',
      defaultPath: `${plugin.id}.plugin.json`,
      filters: [{ name: 'GPT Set Plugin JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return false;
    const exportPayload = { ...plugin };
    if (plugin.type === 'remote-auth' && remoteAuthManager) {
      const cfg = remoteAuthManager.getConfig();
      exportPayload.remoteConfig = {
        serverUrl: cfg.serverUrl,
        authHeaderName: cfg.authHeaderName,
        allowInsecureHttp: cfg.allowInsecureHttp,
        autoPushOnClose: cfg.autoPushOnClose,
        openWindowAfterPull: cfg.openWindowAfterPull,
        syncMetadataOnPull: cfg.syncMetadataOnPull,
      };
    }
    await fs.writeFile(filePath, JSON.stringify(exportPayload, null, 2), 'utf8');
    return true;
  });
  ipcMain.handle('plugin:openFile', async (_event, filePath) => {
    const target = String(filePath || '').trim();
    if (!target) throw new Error('文件路径无效。');
    const openError = await shell.openPath(target);
    if (openError) throw new Error(`打开文件失败：${openError}`);
    return true;
  });
  ipcMain.handle('plugin:showFileInFolder', (_event, filePath) => {
    const target = String(filePath || '').trim();
    if (!target) throw new Error('文件路径无效。');
    shell.showItemInFolder(target);
    return true;
  });
  ipcMain.handle('plugin:runImageBatch', async (_event, payload) => {
    const res = await imagePluginManager.runBatch(payload || {});
    const copied = (res?.results || []).map((r) => r?.copiedText).filter(Boolean).pop();
    if (copied) clipboard.writeText(String(copied));
    return res;
  });
  ipcMain.handle('plugin:extractToken', (_event, environmentId, options) => imagePluginManager.extractSingleToken(environmentId, options || {}));
  ipcMain.handle('plugin:openDevTools', async (_event, environmentIds) => {
    const ids = Array.isArray(environmentIds) ? environmentIds : [];
    if (!ids.length) throw new Error('请先至少勾选一个目标环境窗口。');
    let openedCount = 0;
    for (const id of ids) {
      findEnvironment(id);
      let wins = [...(environmentWindows.get(id) || [])].filter((w) => !w.isDestroyed());
      if (!wins.length) {
        await openEnvironment(id);
        wins = [...(environmentWindows.get(id) || [])].filter((w) => !w.isDestroyed());
      }
      const win = wins[0];
      if (win && !win.isDestroyed()) {
        regionAlignManager?.prepareForDevTools(win.webContents);
        win.webContents.openDevTools({ mode: 'detach', activate: true });
        openedCount += 1;
      }
    }
    return { openedCount };
  });
  ipcMain.handle('plugin:saveConsoleLog', async (_event, textContent) => {
    const targetDir = imagePluginManager.downloadDir;
    await fs.mkdir(targetDir, { recursive: true });
    const fileName = `console-log-${Date.now()}.txt`;
    const filePath = path.join(targetDir, fileName);
    await fs.writeFile(filePath, String(textContent || ''), 'utf8');
    return { filePath, fileName };
  });
}

function registerKeepChatGptHandlers() {
  ipcMain.handle('keep:getState', () => keepChatGptManager.getState());
  ipcMain.handle('keep:updateConfig', (_event, patch) => keepChatGptManager.updateConfig(patch || {}));
  ipcMain.handle('keep:resetRules', () => keepChatGptManager.resetDefaultRules());
  ipcMain.handle('keep:applyToEnvironments', (_event, payload) => keepChatGptManager.applyToEnvironments(payload || {}));
}

function registerRegionAlignHandlers() {
  ipcMain.handle('region:getConfig', () => regionAlignManager.getConfig());
  ipcMain.handle('region:updateConfig', async (_event, patch) => {
    const cfg = await regionAlignManager.updateConfig(patch || {});
    await regionAlignManager.syncAllOpenWindows({ userAgent: chromiumUserAgent() });
    return cfg;
  });
  ipcMain.handle('region:resetConfig', async () => {
    const cfg = await regionAlignManager.resetDefaults();
    await regionAlignManager.syncAllOpenWindows({ userAgent: chromiumUserAgent() });
    return cfg;
  });
}

function registerRemoteAuthHandlers() {
  ipcMain.handle('remoteAuth:getConfig', async () => {
    await remoteAuthManager.reloadIfChangedOnDisk();
    return remoteAuthManager.getConfig();
  });
  ipcMain.handle('remoteAuth:updateConfig', (_event, patch) => remoteAuthManager.updateConfig(patch || {}));
  ipcMain.handle('remoteAuth:resetConfig', () => remoteAuthManager.resetConfig());
  ipcMain.handle('remoteAuth:testConnection', (_event, overrideConfig) => remoteAuthManager.testConnection(overrideConfig));
  ipcMain.handle('remoteAuth:listAccounts', (_event, options) => remoteAuthManager.listRemoteAccounts(options || {}));
  ipcMain.handle('remoteAuth:pullLogin', (_event, options) => remoteAuthManager.pullAndLogin(options || {}));
  ipcMain.handle('remoteAuth:pushEnvironment', (_event, environmentId, options) => remoteAuthManager.pushEnvironment(environmentId, options || {}));
  ipcMain.handle('remoteAuth:createAccount', (_event, input) => remoteAuthManager.createRemoteAccountDirectly(input || {}));
  ipcMain.handle('remoteAuth:deleteAccount', (_event, remoteAccountId) => remoteAuthManager.deleteRemoteAccount(remoteAccountId));
}

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
  mcpManager = new McpManager({ app, projectRoot: PROJECT_ROOT });
  await mcpManager.load();
  await loadEnvironments();
  imagePluginManager = new ImagePluginManager({
    app,
    BrowserWindow,
    projectRoot: PROJECT_ROOT,
    session,
    getEnvironments: () => environments,
    getEnvironmentWindows: () => environmentWindows,
    openEnvironment,
    getMainWindow: () => mainWindow,
    getMcpManager: () => mcpManager,
    getRegionAlignManager: () => regionAlignManager,
    getRemoteAuthManager: () => remoteAuthManager,
    syncEnvironmentBridge: async (environmentId, { enabled } = {}) => {
      const environment = findEnvironment(environmentId);
      if (typeof enabled === 'boolean') {
        environment.imageBridgeEnabled = enabled;
        environment.updatedAt = new Date().toISOString();
        await persistEnvironments();
      }
      activeEnvironmentSessions.add(environment.id);
      await applyImageBridgeExtension(environment, { force: true });
      let instance = null;
      try { instance = mcpManager.find(environment.mcpInstanceId || defaultMcpInstanceId()); } catch { instance = mcpManager.defaultInstance(); }
      return {
        bridgeEnabled: effectiveImageBridgeEnabled(environment),
        mcpInstance: instance ? mcpManager.view(instance) : null,
      };
    },
  });
  await imagePluginManager.load();
  regionAlignManager = new RegionAlignManager({
    app,
    session,
    getEnvironments: () => environments,
    getEnvironmentWindows: () => environmentWindows,
    persistEnvironments,
    isPluginInstalled: () => imagePluginManager.isRegionAlignInstalled(),
    normalizeProxy,
    getUserAgent: chromiumUserAgent,
  });
  await regionAlignManager.load();
  keepChatGptManager = new KeepChatGptManager({
    app,
    getEnvironments: () => environments,
    getEnvironmentWindows: () => environmentWindows,
    openEnvironment,
  });
  await keepChatGptManager.load();
  remoteAuthManager = new RemoteAuthManager({
    app,
    session,
    getEnvironments: () => environments,
    getEnvironmentWindows: () => environmentWindows,
    createEnvironment: createEnvironmentRecord,
    updateEnvironment: updateEnvironmentRecord,
    persistEnvironments,
    openEnvironment,
    isPluginInstalled: () => imagePluginManager.isRemoteAuthInstalled(),
    fetchImpl: (url, init) => net.fetch(url, init),
    onSyncEvent: (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('remoteAuth:syncEvent', event);
      }
    },
  });
  await remoteAuthManager.load();
  if (!environmentsConfigError) {
    const fallbackMcpId = defaultMcpInstanceId();
    const migrated = environments.some((environment) => environment.mcpInstanceId === undefined);
    if (migrated) {
      for (const environment of environments) {
        if (environment.mcpInstanceId === undefined) environment.mcpInstanceId = fallbackMcpId;
      }
      await persistEnvironments();
    }
  }
  registerMcpHandlers();
  registerEnvironmentHandlers();
  registerPluginHandlers();
  registerKeepChatGptHandlers();
  registerRegionAlignHandlers();
  registerRemoteAuthHandlers();
  createMainWindow();
  if (environmentsConfigError) dialog.showErrorBox('环境配置损坏', environmentsConfigError.message);
  if (imagePluginManager.isLocalMcpInstalled()) {
    for (const instance of mcpManager.instances.filter((item) => item.autoStart)) {
      mcpManager.start(instance.id).catch((error) => console.error(`自动启动 MCP「${instance.name}」失败:`, error));
    }
  }

  if (process.env.GPT_SET_DEV_TASK_POLL === '1') {
    let externalTaskBusy = false;
    const pollExternalConsoleTask = async () => {
      if (externalTaskBusy) return;
      const taskFile = path.join(app.getPath('userData'), 'pending-console-task.json');
      const resultFile = path.join(app.getPath('userData'), 'pending-console-result.json');
      let rawTask = '';
      try {
        rawTask = await fs.readFile(taskFile, 'utf8');
      } catch {
        return;
      }
      externalTaskBusy = true;
      await fs.rm(taskFile, { force: true }).catch(() => {});
      try {
        const task = JSON.parse(stripBom(rawTask));
        const res = await imagePluginManager.runBatch(task);
        const copied = (res?.results || []).map((r) => r?.copiedText).filter(Boolean).pop();
        if (copied) clipboard.writeText(String(copied));
        await fs.writeFile(resultFile, JSON.stringify({ ok: true, completedAt: new Date().toISOString(), ...res }, null, 2), 'utf8');
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('plugin:externalConsoleResult', { code: task.prompt || '', results: res.results || [] });
        }
      } catch (error) {
        await fs.writeFile(resultFile, JSON.stringify({ ok: false, error: error.message, completedAt: new Date().toISOString() }, null, 2), 'utf8').catch(() => {});
      } finally {
        externalTaskBusy = false;
      }
    };
    setTimeout(pollExternalConsoleTask, 1200);
    setInterval(pollExternalConsoleTask, 1500).unref();
  }

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
  }).catch((error) => {
    console.error('GPT Set 启动失败:', error);
    dialog.showErrorBox('GPT Set 启动失败', error.message);
    app.quit();
  });
}

let quittingAfterRemoteSync = false;
app.on('before-quit', (event) => {
  mcpManager?.shutdown();
  if (!quittingAfterRemoteSync && remoteAuthManager?.hasPendingSyncs()) {
    event.preventDefault();
    quittingAfterRemoteSync = true;
    remoteAuthManager.flushPendingSyncs({ timeoutMs: 4000 }).finally(() => {
      app.quit();
    });
  }
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
