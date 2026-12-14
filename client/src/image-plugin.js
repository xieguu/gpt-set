const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { PluginStoreManager } = require('./plugin-store');

const CODEX_OAUTH_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const CODEX_OAUTH_AUTHORIZE_URL = 'https://auth.openai.com/oauth/authorize';
const CODEX_OAUTH_TOKEN_URL = 'https://auth.openai.com/oauth/token';
const CODEX_OAUTH_REDIRECT_URI = 'http://localhost:1455/auth/callback';
const CODEX_OAUTH_SCOPE = 'openid profile email offline_access';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BUILTIN_PLUGINS = [
  {
    id: 'multi-image-gen',
    name: '多窗口 AI 批量生图与无损下载',
    icon: '🎨',
    version: '1.2.0',
    author: 'GPT Set 官方',
    category: '图像生成',
    type: 'image-gen',
    builtin: true,
    installed: true,
    description: '向选定编号的窗口发送生图文本，自动完成防风控修饰、防误触语音发送、打开大图并点击右上角第 3 个下载按钮 [↓]，将无损原图直存自定义目录并回传展示。',
    defaultPrompt: '生成图片：动漫美女',
    autoEnhance: true,
  },
  {
    id: 'mcp-image-bridge',
    name: 'MCP 图片桥接扩展',
    icon: '🌉',
    version: '0.3.0',
    author: 'GPT Set 官方',
    category: '浏览器扩展',
    type: 'image-bridge',
    builtin: true,
    installed: true,
    description: '为浏览器环境注入 GPT Set Image Bridge 扩展，自动捕获 ChatGPT 生成图片投递至绑定 MCP 收件箱（.chatgpt-image-inbox），支持按环境启停扩展与同步归档已捕获原图。',
    defaultPrompt: '',
    autoEnhance: false,
  },
  {
    id: 'local-file-mcp',
    name: '本地文件管理 MCP 服务',
    icon: '🔌',
    version: '0.4.3',
    author: 'GPT Set 官方',
    category: '本地服务',
    type: 'local-mcp',
    builtin: true,
    installed: false,
    description: '按需启停本地固定目录文件读写 MCP 服务（多实例并发、独立端口、Bearer Token 鉴权与 Cloudflare Quick Tunnel）。停用本插件时不会自动启动后台进程，主界面自动隐藏 MCP 面板与导航入口。',
    defaultPrompt: '',
    autoEnhance: false,
  },
  {
    id: 'ip-timezone-align',
    name: 'IP 自动时区与区域对齐',
    icon: '🌐',
    version: '1.0.0',
    author: 'GPT Set 官方',
    category: '网络与风控',
    type: 'region-align',
    builtin: true,
    installed: true,
    description: '通过可自定义配置的 IP 判断 API 自动识别各环境代理出口的国家、城市与精确时区，在打开窗口及跨站结账时通过 Chromium 原生协议自动对齐时区与语言。',
    defaultPrompt: '',
    autoEnhance: false,
  },
  {
    id: 'js-console-runner',
    name: 'JS 控制台运行器',
    icon: '💻',
    version: '1.0.0',
    author: 'GPT Set 官方',
    category: '开发调试',
    type: 'js-console',
    builtin: true,
    installed: true,
    description: '参考网页端 DevTools Console，在所选环境窗口中实时输入并执行任意 JavaScript / async 代码，支持 $ / $$ 选择器、console.log/warn/error/table 捕获、表达式自动求值与命令历史回溯。',
    defaultPrompt: "console.log('页面标题:', document.title);\n({ title: document.title, url: location.href, messages: $$('[data-message-author-role]').length })",
    autoEnhance: false,
  },
  {
    id: 'token-exporter',
    name: '账号 AccessToken 一键批量导出',
    icon: '🔑',
    version: '1.0.0',
    author: 'GPT Set 官方',
    category: '账号工具',
    type: 'token-export',
    builtin: true,
    installed: true,
    description: '一键读取所选编号账号环境的 /api/auth/session 会话接口，批量提取各账号的 accessToken、邮箱与过期时间，自动导出 JSON 与纯文本 TXT 并支持单条或批量复制。',
    defaultPrompt: '',
    autoEnhance: false,
  },
  {
    id: 'oauth-callback-helper',
    name: 'OAuth 认证链接跳转与回调获取',
    icon: '🔗',
    version: '1.0.0',
    author: 'GPT Set 官方',
    category: '账号工具',
    type: 'oauth-callback',
    builtin: true,
    installed: true,
    description: '粘贴 CPA / OpenAI OAuth 认证链接（支持单条或多行批量），在所选账号独立环境完成登录授权后，自动拦截并输出完整的 localhost 回调返回网址并一键复制。',
    defaultPrompt: '',
    autoEnhance: false,
  },
  {
    id: 'codex-auth-exporter',
    name: 'Codex 认证配置一键批量导出',
    icon: '🔐',
    version: '1.1.0',
    author: 'GPT Set 官方',
    category: '账号工具',
    type: 'codex-auth-export',
    builtin: true,
    installed: true,
    description: '基于 OpenAI 官方 Codex OAuth2 PKCE 流程获取真实 refresh_token (rt.1...) 与签名 id_token，按 CPA 标准平铺格式 (type: "codex") 独立生成 JSON 文件至保存目录（绝不覆盖已有文件）。',
    defaultPrompt: '',
    autoEnhance: false,
  },
  {
    id: 'remote-account-sync',
    name: '远端账号云登录与同步',
    icon: '☁️',
    version: '1.0.0',
    author: 'GPT Set 官方',
    category: '账号工具',
    type: 'remote-auth',
    builtin: true,
    installed: true,
    description: '连接远端账号 API 服务器，兼容完整 Cookie 会话包与单 SessionToken 拉取注入隔离环境并一键打开登录，支持手动批量上传与关闭窗口时自动回传最新 Cookie。',
    defaultPrompt: '',
    autoEnhance: false,
  },
  {
    id: 'multi-chat-broadcast',
    name: '多窗口群发提问与回答采集',
    icon: '💬',
    version: '1.0.0',
    author: 'GPT Set 官方',
    category: '批量对话',
    type: 'chat-broadcast',
    builtin: true,
    installed: true,
    description: '向多个选定编号的 ChatGPT 窗口同步下发同一段文本指令或问题，自动等待各窗口回答完成，采集各账号回复文本与窗口画面快照进行对比。',
    defaultPrompt: '请用三句话总结人工智能 Agent 的核心能力。',
    autoEnhance: false,
  },
  {
    id: 'prompt-pipeline',
    name: '多步提示词接力生图工作流',
    icon: '📝',
    version: '1.0.0',
    author: 'GPT Set 官方',
    category: '工作流',
    type: 'prompt-pipeline',
    builtin: true,
    installed: false,
    description: '支持用“---”分隔多步提示词，按顺序在目标窗口中接力执行（例如第 1 步构思分镜描述，第 2 步自动生图并下载无损原图）。',
    defaultPrompt: '请先构思一段“樱花树下穿白色连衣裙微笑的日系动漫少女”的详细唯美画面描述（100字以内）。\n---\n生成图片：请直接根据你刚才构思的画面描述生成唯美插画。',
    autoEnhance: false,
  },
  {
    id: 'session-inspector',
    name: '多窗口会话巡检与状态快照',
    icon: '🔍',
    version: '1.0.0',
    author: 'GPT Set 官方',
    category: '运维工具',
    type: 'session-inspect',
    builtin: true,
    installed: false,
    description: '批量巡检选定编号窗口的页面连通性与登录状态，自动采集各窗口实时高清快照并归档到自定义保存目录。',
    defaultPrompt: '',
    autoEnhance: false,
  },
];

function resolvePromptTemplate(template, context = {}) {
  const raw = String(template ?? '').trim();
  const userPrompt = String(context.prompt ?? '').trim();
  if (!raw) return userPrompt;
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 8);
  let resolved = raw
    .replace(/\{\{\s*prompt\s*\}\}/gi, userPrompt)
    .replace(/\{\{\s*envIndex\s*\}\}/gi, String(context.envIndex ?? ''))
    .replace(/\{\{\s*envName\s*\}\}/gi, String(context.envName ?? ''))
    .replace(/\{\{\s*envId\s*\}\}/gi, String(context.envId ?? ''))
    .replace(/\{\{\s*date\s*\}\}/gi, dateStr)
    .replace(/\{\{\s*time\s*\}\}/gi, timeStr);
  return resolved;
}

function enhanceImagePrompt(rawPrompt, autoEnhance = true) {
  const trimmed = String(rawPrompt || '').trim();
  if (!trimmed) {
    return '生成图片：日系动漫美女，穿白色连衣裙站在樱花树下微笑，唯美清新插画';
  }
  if (!autoEnhance) return trimmed;
  const bareMatch = /^(?:生成图片[:：]?\s*)?(动漫美女|美女|少女|动漫少女|二次元美女)$/.exec(trimmed);
  if (bareMatch) {
    return `生成图片：日系${bareMatch[1]}，穿白色连衣裙站在樱花树下微笑，唯美清新插画`;
  }
  if (!/^(?:生成图片|画一|绘制|创建图像|请直接生成图片|generate image)/i.test(trimmed)) {
    return `生成图片：${trimmed}`;
  }
  return trimmed;
}

function safeFileName(name, fallback = 'chatgpt-image.png') {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim();
  if (!cleaned) return fallback;
  const ext = path.extname(cleaned).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) {
    return `${cleaned}.png`;
  }
  return cleaned;
}

function mimeFromExt(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
}

function maskTokenPreview(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  if (raw.length <= 20) return `${raw.slice(0, 4)}••••${raw.slice(-4)}`;
  return `${raw.slice(0, 14)}••••••${raw.slice(-8)}`;
}

function parseAuthSessionPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const token = typeof payload.accessToken === 'string' ? payload.accessToken.trim() : '';
  if (!token) return null;
  const user = payload.user && typeof payload.user === 'object' ? payload.user : {};
  return {
    accessToken: token,
    email: String(user.email || '').trim(),
    userName: String(user.name || '').trim(),
    userId: String(user.id || '').trim(),
    expires: String(payload.expires || '').trim(),
  };
}

function formatCompactTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function decodeJwtPayloadSafe(jwt) {
  try {
    const parts = String(jwt || '').split('.');
    if (parts.length < 2) return null;
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function extractSessionTokenFromCookieList(cookies = []) {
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
  return chunks.length ? chunks.map((item) => item.value).join('').trim() : '';
}

function formatRfc3339Local(inputDate = new Date()) {
  const d = inputDate instanceof Date ? inputDate : new Date(inputDate);
  const pad = (n) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const offH = pad(Math.floor(Math.abs(offsetMin) / 60));
  const offM = pad(Math.abs(offsetMin) % 60);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    + `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${offH}:${offM}`;
}

function createCodexPkceRequest() {
  const codeVerifier = randomBytes(48).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  const state = randomBytes(24).toString('base64url');
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CODEX_OAUTH_CLIENT_ID,
    redirect_uri: CODEX_OAUTH_REDIRECT_URI,
    scope: CODEX_OAUTH_SCOPE,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    id_token_add_organizations: 'true',
    codex_cli_simplified_flow: 'true',
    state,
  });
  return {
    codeVerifier,
    codeChallenge,
    state,
    authorizeUrl: `${CODEX_OAUTH_AUTHORIZE_URL}?${params.toString()}`,
  };
}

function parseCodexOAuthCallbackUrl(rawUrl, expectedState = '') {
  const text = String(rawUrl || '').trim();
  if (!/^http:\/\/(?:localhost|127\.0\.0\.1):1455\/auth\/callback(?:\?|$)/i.test(text)) {
    return null;
  }
  const parsed = new URL(text);
  const oauthError = parsed.searchParams.get('error');
  if (oauthError) {
    const desc = parsed.searchParams.get('error_description') || oauthError;
    throw new Error(`OpenAI OAuth 授权返回错误：${desc}`);
  }
  const returnedState = parsed.searchParams.get('state') || '';
  if (expectedState && returnedState && returnedState !== expectedState) {
    throw new Error('OpenAI OAuth state 校验不一致。');
  }
  const code = String(parsed.searchParams.get('code') || '').trim();
  if (!code) {
    throw new Error('OpenAI OAuth 回调缺少 authorization code。');
  }
  return { code, state: returnedState };
}

function buildCodexAuthConfig(oauthTokens, { nowMs = Date.now(), fallbackEmail = '' } = {}) {
  if (!oauthTokens || typeof oauthTokens !== 'object') return null;
  const accessToken = String(oauthTokens.access_token || oauthTokens.accessToken || '').trim();
  const idToken = String(oauthTokens.id_token || oauthTokens.idToken || '').trim();
  const refreshToken = String(oauthTokens.refresh_token || oauthTokens.refreshToken || '').trim();
  if (!accessToken || !idToken || !refreshToken) return null;

  const idClaims = decodeJwtPayloadSafe(idToken) || {};
  const accessClaims = decodeJwtPayloadSafe(accessToken) || {};
  const idAuth = idClaims['https://api.openai.com/auth'] || {};
  const accessAuth = accessClaims['https://api.openai.com/auth'] || {};
  const accessProfile = accessClaims['https://api.openai.com/profile'] || {};

  const accountId = String(
    idAuth.chatgpt_account_id || accessAuth.chatgpt_account_id || '',
  ).trim();
  const email = String(
    idClaims.email || accessProfile.email || accessClaims.email || fallbackEmail || '',
  ).trim();
  const userName = String(
    idClaims.name || accessProfile.name || email || '',
  ).trim();
  const userId = String(
    idAuth.chatgpt_user_id || idAuth.user_id || accessAuth.chatgpt_user_id || accessAuth.user_id || '',
  ).trim();
  const planType = String(
    idAuth.chatgpt_plan_type || accessAuth.chatgpt_plan_type || 'free',
  ).trim().toLowerCase() || 'free';

  const nowDate = new Date(nowMs);
  const accessExpSec = Number(accessClaims.exp || 0);
  const expiresInSec = Number(oauthTokens.expires_in || 0);
  const expMs = accessExpSec > 0
    ? accessExpSec * 1000
    : (expiresInSec > 0 ? nowMs + expiresInSec * 1000 : nowMs + 10 * 24 * 3600 * 1000);
  const expiredStr = formatRfc3339Local(new Date(expMs));
  const lastRefreshStr = formatRfc3339Local(nowDate);

  const authConfig = {
    access_token: accessToken,
    account_id: accountId,
    disabled: false,
    email,
    expired: expiredStr,
    id_token: idToken,
    last_refresh: lastRefreshStr,
    plan_type: planType,
    refresh_token: refreshToken,
    type: 'codex',
  };

  return {
    authConfig,
    email,
    userName,
    userId,
    accountId,
    planType,
    expires: expiredStr,
    accessToken,
    refreshToken,
  };
}

async function writeUniqueUtf8File(dirPath, desiredName, content) {
  await fs.mkdir(dirPath, { recursive: true });
  const ext = path.extname(desiredName);
  const stem = ext ? desiredName.slice(0, -ext.length) : desiredName;
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const candidateName = attempt === 0 ? `${stem}${ext}` : `${stem}-${attempt + 1}${ext}`;
    const candidatePath = path.join(dirPath, candidateName);
    try {
      await fs.writeFile(candidatePath, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      return {
        filePath: candidatePath,
        fileName: candidateName,
        fileSize: Buffer.byteLength(content, 'utf8'),
      };
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
    }
  }
  const fallbackName = `${stem}-${randomUUID().slice(0, 8)}${ext}`;
  const fallbackPath = path.join(dirPath, fallbackName);
  await fs.writeFile(fallbackPath, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  return {
    filePath: fallbackPath,
    fileName: fallbackName,
    fileSize: Buffer.byteLength(content, 'utf8'),
  };
}

function canParseAsyncBody(body) {
  try {
    // Syntax check only; never executed in Node
    // eslint-disable-next-line no-new
    new vm.Script(`(async () => {\n${body}\n})`);
    return true;
  } catch {
    return false;
  }
}

function compileConsoleUserCode(rawCode) {
  const code = String(rawCode ?? '').trim();
  if (!code) return { ok: true, asyncBody: 'return undefined;' };

  const trimmedNoSemi = code.replace(/^[;\s]+/, '').replace(/;+\s*$/, '');
  if (!trimmedNoSemi) return { ok: true, asyncBody: 'return undefined;' };
  const exprBody = `return (\n${trimmedNoSemi}\n);`;
  if (canParseAsyncBody(exprBody)) {
    return { ok: true, asyncBody: exprBody };
  }

  const lines = code.split(/\r?\n/);
  let lastNonEmptyIdx = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const t = lines[i].trim();
    if (t && !t.startsWith('//')) {
      lastNonEmptyIdx = i;
      break;
    }
  }
  if (lastNonEmptyIdx > 0) {
    const head = lines.slice(0, lastNonEmptyIdx).join('\n');
    const tail = lines[lastNonEmptyIdx].trim().replace(/;+\s*$/, '');
    const splitBody = `${head}\nreturn (\n${tail}\n);`;
    if (canParseAsyncBody(splitBody)) {
      return { ok: true, asyncBody: splitBody };
    }
  }

  const lastSemi = trimmedNoSemi.lastIndexOf(';');
  if (lastSemi > 0) {
    const head = trimmedNoSemi.slice(0, lastSemi + 1);
    const tail = trimmedNoSemi.slice(lastSemi + 1).trim();
    if (tail) {
      const semiBody = `${head}\nreturn (\n${tail}\n);`;
      if (canParseAsyncBody(semiBody)) {
        return { ok: true, asyncBody: semiBody };
      }
    }
  }

  if (canParseAsyncBody(code)) {
    return { ok: true, asyncBody: code };
  }

  try {
    // eslint-disable-next-line no-new
    new vm.Script(`(async () => {\n${code}\n})`);
  } catch (syntaxErr) {
    return {
      ok: false,
      syntaxError: `${syntaxErr.name || 'SyntaxError'}: ${syntaxErr.message}`,
    };
  }
  return { ok: false, syntaxError: 'SyntaxError: 无效的 JavaScript 代码' };
}

function buildConsoleEvalWrapper(asyncBody, envMeta = {}) {
  return `
    (async () => {
      const __logs = [];
      let __cleared = false;
      let __copiedText = '';
      let __navigateUrl = '';
      const __MAX_LOGS = 200;
      const __MAX_STR = 16000;

      const __clip = (s) => {
        const str = String(s ?? '');
        return str.length > __MAX_STR ? str.slice(0, __MAX_STR) + '… [已截断]' : str;
      };

      const __formatVal = (val, { quoteStrings = true, depth = 0, seen = new WeakSet() } = {}) => {
        if (val === undefined) return 'undefined';
        if (val === null) return 'null';
        const t = typeof val;
        if (t === 'string') return quoteStrings ? JSON.stringify(__clip(val)) : __clip(val);
        if (t === 'number' || t === 'boolean') return String(val);
        if (t === 'bigint') return String(val) + 'n';
        if (t === 'symbol') return String(val);
        if (t === 'function') return 'ƒ ' + (val.name || 'anonymous') + '()';
        if (val instanceof Error) return __clip(val.stack || (val.name + ': ' + val.message));
        if (typeof Element !== 'undefined' && val instanceof Element) {
          const idPart = val.id ? '#' + val.id : '';
          const clsPart = typeof val.className === 'string' && val.className.trim()
            ? '.' + val.className.trim().split(/\\s+/).slice(0, 3).join('.')
            : '';
          return '<' + val.tagName.toLowerCase() + idPart + clsPart + '>';
        }
        if (typeof NodeList !== 'undefined' && (val instanceof NodeList || (typeof HTMLCollection !== 'undefined' && val instanceof HTMLCollection))) {
          const arr = Array.from(val);
          if (depth >= 2) return 'NodeList(' + arr.length + ')';
          return 'NodeList(' + arr.length + ') [' + arr.slice(0, 20).map((x) => __formatVal(x, { quoteStrings: true, depth: depth + 1, seen })).join(', ') + (arr.length > 20 ? ', …' : '') + ']';
        }
        if (val instanceof Date) return Number.isNaN(val.getTime()) ? 'Invalid Date' : val.toISOString();
        if (val instanceof RegExp) return String(val);
        if (t === 'object') {
          if (seen.has(val)) return '[Circular]';
          seen.add(val);
          if (val instanceof Map) {
            const entries = Array.from(val.entries()).slice(0, 30)
              .map(([k, v]) => __formatVal(k, { quoteStrings: true, depth: depth + 1, seen }) + ' => ' + __formatVal(v, { quoteStrings: true, depth: depth + 1, seen }));
            return 'Map(' + val.size + ') { ' + entries.join(', ') + (val.size > 30 ? ', …' : '') + ' }';
          }
          if (val instanceof Set) {
            const items = Array.from(val.values()).slice(0, 30)
              .map((v) => __formatVal(v, { quoteStrings: true, depth: depth + 1, seen }));
            return 'Set(' + val.size + ') [ ' + items.join(', ') + (val.size > 30 ? ', …' : '') + ' ]';
          }
          try {
            const safeClone = (obj, d) => {
              if (obj === null || typeof obj !== 'object') {
                if (typeof obj === 'bigint') return String(obj) + 'n';
                if (typeof obj === 'function') return 'ƒ ' + (obj.name || 'anonymous') + '()';
                if (typeof obj === 'symbol') return String(obj);
                return obj;
              }
              if (typeof Element !== 'undefined' && obj instanceof Element) {
                return __formatVal(obj);
              }
              if (d > 4) return Array.isArray(obj) ? '[Array(' + obj.length + ')]' : '[Object]';
              if (Array.isArray(obj)) {
                return obj.slice(0, 80).map((item) => safeClone(item, d + 1));
              }
              const out = {};
              const keys = Object.keys(obj);
              for (const k of keys.slice(0, 80)) {
                try { out[k] = safeClone(obj[k], d + 1); } catch (e) { out[k] = '[Getter Error: ' + e.message + ']'; }
              }
              if (keys.length > 80) out['…'] = '+' + (keys.length - 80) + ' keys';
              return out;
            };
            return __clip(JSON.stringify(safeClone(val, 0), null, 2));
          } catch {
            return Object.prototype.toString.call(val);
          }
        }
        return String(val);
      };

      const __pushLog = (level, args) => {
        if (__logs.length >= __MAX_LOGS) return;
        const text = args.map((a) => __formatVal(a, { quoteStrings: false })).join(' ');
        __logs.push({ level, text: __clip(text) });
      };

      const __origConsole = {
        log: console.log,
        info: console.info,
        warn: console.warn,
        error: console.error,
        dir: console.dir,
        table: console.table,
        clear: console.clear,
      };

      console.log = (...args) => { __pushLog('log', args); __origConsole.log?.apply(console, args); };
      console.info = (...args) => { __pushLog('info', args); __origConsole.info?.apply(console, args); };
      console.warn = (...args) => { __pushLog('warn', args); __origConsole.warn?.apply(console, args); };
      console.error = (...args) => { __pushLog('error', args); __origConsole.error?.apply(console, args); };
      console.dir = (item) => { __pushLog('log', [__formatVal(item, { quoteStrings: true })]); __origConsole.dir?.call(console, item); };
      console.table = (data) => { __pushLog('table', [__formatVal(data, { quoteStrings: true })]); __origConsole.table?.call(console, data); };
      console.clear = () => { __cleared = true; __logs.length = 0; __origConsole.clear?.call(console); };

      const $ = (sel, root = document) => root.querySelector(sel);
      const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
      const $x = (xpath, root = document) => {
        const snap = document.evaluate(xpath, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        const list = [];
        for (let i = 0; i < snap.snapshotLength; i += 1) list.push(snap.snapshotItem(i));
        return list;
      };
      const clear = () => console.clear();
      const copy = (value) => {
        __copiedText = typeof value === 'string' ? value : __formatVal(value, { quoteStrings: false });
        return __copiedText;
      };
      const goto = (rawUrl) => {
        const trimmed = String(rawUrl ?? '').trim();
        if (!trimmed) throw new Error('请输入要跳转的网址。');
        const withProto = /^[a-zA-Z][a-zA-Z0-9+.-]*:\\/\\//.test(trimmed) ? trimmed : ('https://' + trimmed);
        let finalHref = withProto;
        if (typeof URL === 'function') {
          const parsed = new URL(withProto);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            throw new Error('仅支持跳转到 https:// 或 http:// 网址。');
          }
          finalHref = parsed.href;
        } else if (!/^https?:\\/\\/\\S+/i.test(withProto)) {
          throw new Error('仅支持跳转到 https:// 或 http:// 网址。');
        }
        __navigateUrl = finalHref;
        return '正在跳转到 ' + finalHref;
      };

      const __origWriteText = (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function')
        ? navigator.clipboard.writeText.bind(navigator.clipboard)
        : null;
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        try {
          navigator.clipboard.writeText = async (txt) => {
            __copiedText = String(txt ?? '');
            try { if (__origWriteText) await __origWriteText(__copiedText); } catch {}
          };
        } catch {}
      }

      window.__gptSetConsole = window.__gptSetConsole || {};
      const $_ = window.__gptSetConsole._;
      window.__gptSetPlugin = {
        env: ${JSON.stringify(envMeta)},
        $,
        $$,
        $x,
        copy,
        clear,
        goto,
      };

      try {
        const __result = await (async () => {
          ${asyncBody}
        })();
        window.__gptSetConsole._ = __result;
        const rType = __result === null ? 'null' : Array.isArray(__result) ? 'array' : typeof __result;
        return {
          isError: false,
          resultType: rType,
          resultText: __formatVal(__result, { quoteStrings: true }),
          logs: __logs,
          cleared: __cleared,
          copiedText: __copiedText,
          navigateUrl: __navigateUrl,
          pageUrl: __navigateUrl || (typeof location !== 'undefined' ? location.href : ''),
          pageTitle: typeof document !== 'undefined' ? document.title : '',
        };
      } catch (err) {
        const errMsg = err instanceof Error ? (err.stack || (err.name + ': ' + err.message)) : ('Uncaught ' + String(err));
        return {
          isError: true,
          errorText: __clip(errMsg),
          resultType: 'error',
          resultText: '',
          logs: __logs,
          cleared: __cleared,
          copiedText: __copiedText,
          pageUrl: typeof location !== 'undefined' ? location.href : '',
          pageTitle: typeof document !== 'undefined' ? document.title : '',
        };
      } finally {
        Object.assign(console, __origConsole);
        if (__origWriteText && typeof navigator !== 'undefined' && navigator.clipboard) {
          try { navigator.clipboard.writeText = __origWriteText; } catch {}
        }
      }
    })()
  `;
}

function normalizePluginDefinition(input, existing = {}) {
  if (!input || typeof input !== 'object') throw new Error('插件配置格式无效。');
  const name = String(input.name || existing.name || '').trim();
  if (!name || name.length > 80) throw new Error('插件名称必须为 1–80 个字符。');
  const allowedTypes = ['image-gen', 'image-bridge', 'local-mcp', 'region-align', 'remote-auth', 'js-console', 'oauth-callback', 'token-export', 'codex-auth-export', 'chat-broadcast', 'prompt-pipeline', 'session-inspect', 'custom-script'];
  const type = allowedTypes.includes(input.type) ? input.type : (existing.type || 'image-gen');
  const remoteConfig = (input.remoteConfig && typeof input.remoteConfig === 'object')
    ? input.remoteConfig
    : ((existing.remoteConfig && typeof existing.remoteConfig === 'object') ? existing.remoteConfig : undefined);
  return {
    id: String(existing.id || input.id || `custom-${randomUUID().slice(0, 8)}`).trim(),
    name,
    icon: String(input.icon || existing.icon || '🧩').trim().slice(0, 4) || '🧩',
    version: String(input.version || existing.version || '1.0.0').trim().slice(0, 24) || '1.0.0',
    author: String(input.author || existing.author || '本地自定义').trim().slice(0, 40) || '本地自定义',
    category: String(input.category || existing.category || '自定义插件').trim().slice(0, 32) || '自定义插件',
    type,
    builtin: Boolean(existing.builtin),
    installed: input.installed !== undefined ? Boolean(input.installed) : (existing.installed ?? true),
    description: String(input.description || existing.description || '').trim().slice(0, 300) || '自定义自动化工作流插件。',
    defaultPrompt: String(input.defaultPrompt ?? existing.defaultPrompt ?? '').slice(0, 20000),
    customScript: String(input.customScript ?? existing.customScript ?? '').slice(0, 50000),
    autoEnhance: input.autoEnhance !== undefined ? Boolean(input.autoEnhance) : Boolean(existing.autoEnhance),
    fromStore: input.fromStore !== undefined ? Boolean(input.fromStore) : Boolean(existing.fromStore),
    storeName: String(input.storeName || existing.storeName || '').trim().slice(0, 60),
    ...(remoteConfig ? { remoteConfig } : {}),
    updatedAt: new Date().toISOString(),
  };
}

class ImagePluginManager {
  constructor({
    app,
    BrowserWindow: ElectronBrowserWindow,
    projectRoot,
    storeFetch,
    session: electronSession,
    getEnvironments,
    getEnvironmentWindows,
    openEnvironment,
    getMainWindow,
    getMcpManager,
    getRegionAlignManager,
    getRemoteAuthManager,
    syncEnvironmentBridge,
  }) {
    this.app = app;
    this.BrowserWindow = ElectronBrowserWindow || null;
    this.projectRoot = projectRoot || path.resolve(__dirname, '..', '..');
    this.session = electronSession || null;
    this.getEnvironments = getEnvironments;
    this.getEnvironmentWindows = getEnvironmentWindows;
    this.openEnvironment = openEnvironment;
    this.getMainWindow = getMainWindow;
    this.getMcpManager = typeof getMcpManager === 'function' ? getMcpManager : () => null;
    this.getRegionAlignManager = typeof getRegionAlignManager === 'function' ? getRegionAlignManager : () => null;
    this.getRemoteAuthManager = typeof getRemoteAuthManager === 'function' ? getRemoteAuthManager : () => null;
    this.syncEnvironmentBridge = typeof syncEnvironmentBridge === 'function' ? syncEnvironmentBridge : null;
    this.configFile = path.join(app.getPath('userData'), 'plugin-config.json');
    this.pluginsDir = path.join(app.getPath('userData'), 'plugins');
    this.downloadDir = path.join(app.getPath('downloads'), 'GPT-Set-Images');
    this.storeManager = new PluginStoreManager({
      app,
      projectRoot: this.projectRoot,
      normalizePluginDefinition,
      fetchImpl: storeFetch,
    });
    this.plugins = [];
    this.builtinState = {};
    this.history = [];
    this.configuredSessions = new WeakSet();
    this.pendingDownloads = new Map();
    this.oauthCallbackWaiters = new Map();
  }

  notifyCapturedCallbackUrl(environmentId, callbackUrl) {
    const waiters = this.oauthCallbackWaiters.get(environmentId);
    if (!waiters || !waiters.size) return false;
    for (const resolve of [...waiters]) {
      resolve(callbackUrl);
    }
    waiters.clear();
    this.oauthCallbackWaiters.delete(environmentId);
    return true;
  }

  waitForEnvironmentCallbackUrl(environmentId, timeoutMs = 180_000) {
    return new Promise((resolve) => {
      if (!this.oauthCallbackWaiters.has(environmentId)) {
        this.oauthCallbackWaiters.set(environmentId, new Set());
      }
      const bucket = this.oauthCallbackWaiters.get(environmentId);
      let timer = null;
      const onCapture = (url) => {
        if (timer) clearTimeout(timer);
        bucket.delete(onCapture);
        resolve(url);
      };
      timer = setTimeout(() => {
        bucket.delete(onCapture);
        resolve('');
      }, timeoutMs);
      bucket.add(onCapture);
    });
  }

  isImageBridgeInstalled() {
    return this.plugins.some((item) => item.type === 'image-bridge' && item.installed);
  }

  isLocalMcpInstalled() {
    return this.plugins.some((item) => item.type === 'local-mcp' && item.installed);
  }

  isRegionAlignInstalled() {
    return this.plugins.some((item) => item.type === 'region-align' && item.installed);
  }

  isRemoteAuthInstalled() {
    return this.plugins.some((item) => item.type === 'remote-auth' && item.installed);
  }

  async load() {
    await fs.mkdir(this.pluginsDir, { recursive: true }).catch(() => {});
    try {
      const raw = await fs.readFile(this.configFile, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (parsed && typeof parsed.downloadDir === 'string' && parsed.downloadDir.trim()) {
        this.downloadDir = path.resolve(parsed.downloadDir.trim());
      }
      if (parsed && parsed.builtinState && typeof parsed.builtinState === 'object') {
        this.builtinState = parsed.builtinState;
      }
    } catch {
      // Use defaults
    }
    await fs.mkdir(this.downloadDir, { recursive: true }).catch(() => {});
    await this.storeManager.load();
    await this.reloadPlugins();
  }

  async reloadPlugins() {
    const builtins = BUILTIN_PLUGINS.map((item) => {
      const override = this.builtinState[item.id] || {};
      return {
        ...item,
        localInstalled: true,
        fromStore: false,
        remoteAvailable: false,
        hasUpdate: false,
        installed: override.installed !== undefined ? Boolean(override.installed) : item.installed,
        defaultPrompt: override.defaultPrompt !== undefined ? override.defaultPrompt : item.defaultPrompt,
        autoEnhance: override.autoEnhance !== undefined ? Boolean(override.autoEnhance) : item.autoEnhance,
      };
    });

    const customPlugins = [];
    try {
      const entries = await fs.readdir(this.pluginsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
        try {
          const content = await fs.readFile(path.join(this.pluginsDir, entry.name), 'utf8');
          const parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
          const normalized = normalizePluginDefinition(parsed, { builtin: false });
          if (!builtins.some((b) => b.id === normalized.id)) {
            customPlugins.push(normalized);
          }
        } catch {
          // Ignore malformed file
        }
      }
    } catch {
      // Ignore directory read error
    }

    this.plugins = this.storeManager.mergeWithLocalPlugins(builtins, customPlugins);
    return this.plugins;
  }

  async saveConfig() {
    await fs.mkdir(path.dirname(this.configFile), { recursive: true });
    await fs.writeFile(
      this.configFile,
      JSON.stringify({ downloadDir: this.downloadDir, builtinState: this.builtinState }, null, 2),
      'utf8',
    );
  }

  async setDownloadDir(dirPath) {
    const resolved = path.resolve(String(dirPath || '').trim());
    if (!String(dirPath || '').trim()) throw new Error('下载目录不能为空。');
    await fs.mkdir(resolved, { recursive: true });
    this.downloadDir = resolved;
    await this.saveConfig();
    return this.downloadDir;
  }

  async savePlugin(input) {
    await this.reloadPlugins();
    const existing = input?.id ? this.plugins.find((p) => p.id === input.id) : null;
    if (existing?.builtin) {
      this.builtinState[existing.id] = {
        ...this.builtinState[existing.id],
        installed: input.installed !== undefined ? Boolean(input.installed) : existing.installed,
        defaultPrompt: input.defaultPrompt !== undefined ? String(input.defaultPrompt) : existing.defaultPrompt,
        autoEnhance: input.autoEnhance !== undefined ? Boolean(input.autoEnhance) : existing.autoEnhance,
      };
      await this.saveConfig();
      await this.reloadPlugins();
      return this.plugins.find((p) => p.id === existing.id);
    }

    const plugin = normalizePluginDefinition(input, existing || { builtin: false, installed: true });
    const filePath = path.join(this.pluginsDir, `${safeFileName(plugin.id, 'custom').replace(/\.png$/i, '')}.plugin.json`);
    await fs.writeFile(filePath, JSON.stringify(plugin, null, 2), 'utf8');
    await this.reloadPlugins();
    return plugin;
  }

  async setPluginInstalled(pluginId, installed) {
    await this.reloadPlugins();
    const plugin = this.plugins.find((p) => p.id === pluginId);
    if (!plugin) throw new Error('插件不存在。');
    if (installed && !plugin.builtin && plugin.localInstalled === false && plugin.remoteAvailable) {
      return this.installFromStore(pluginId);
    }
    if (plugin.builtin) {
      this.builtinState[plugin.id] = {
        ...this.builtinState[plugin.id],
        installed: Boolean(installed),
      };
      await this.saveConfig();
    } else {
      plugin.installed = Boolean(installed);
      const filePath = path.join(this.pluginsDir, `${safeFileName(plugin.id, 'custom').replace(/\.png$/i, '')}.plugin.json`);
      await fs.writeFile(filePath, JSON.stringify(plugin, null, 2), 'utf8');
    }
    await this.reloadPlugins();
    return this.plugins.find((p) => p.id === pluginId);
  }

  async installFromStore(pluginId) {
    const pkg = await this.storeManager.fetchPluginPackage(pluginId);
    await fs.mkdir(this.pluginsDir, { recursive: true });
    const filePath = path.join(this.pluginsDir, `${safeFileName(pkg.id, 'custom').replace(/\.png$/i, '')}.plugin.json`);
    await fs.writeFile(filePath, JSON.stringify(pkg, null, 2), 'utf8');
    await this.reloadPlugins();
    return this.plugins.find((p) => p.id === pkg.id) || pkg;
  }

  async installFromUrl(directUrl) {
    const pkg = await this.storeManager.fetchPluginFromDirectUrl(directUrl);
    await fs.mkdir(this.pluginsDir, { recursive: true });
    const filePath = path.join(this.pluginsDir, `${safeFileName(pkg.id, 'custom').replace(/\.png$/i, '')}.plugin.json`);
    await fs.writeFile(filePath, JSON.stringify(pkg, null, 2), 'utf8');
    await this.reloadPlugins();
    return this.plugins.find((p) => p.id === pkg.id) || pkg;
  }

  async refreshStore() {
    const store = await this.storeManager.refreshCatalog();
    await this.reloadPlugins();
    return { store, state: await this.getState() };
  }

  async updateStoreSources(rawSources) {
    const store = await this.storeManager.updateStoreSources(rawSources);
    await this.reloadPlugins();
    return { store, state: await this.getState() };
  }

  async resetStoreSources() {
    const store = await this.storeManager.resetStoreSources();
    await this.reloadPlugins();
    return { store, state: await this.getState() };
  }

  async deletePlugin(pluginId) {
    await this.reloadPlugins();
    const plugin = this.plugins.find((p) => p.id === pluginId);
    if (!plugin) throw new Error('插件不存在。');
    if (plugin.builtin) {
      return this.setPluginInstalled(pluginId, false);
    }
    const entries = await fs.readdir(this.pluginsDir);
    for (const name of entries) {
      if (!name.endsWith('.json')) continue;
      const full = path.join(this.pluginsDir, name);
      try {
        const parsed = JSON.parse((await fs.readFile(full, 'utf8')).replace(/^\uFEFF/, ''));
        if (parsed?.id === pluginId) await fs.rm(full, { force: true });
      } catch {
        // Ignore
      }
    }
    await this.reloadPlugins();
    return true;
  }

  async importPluginFromFile(filePath) {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    const newId = parsed.builtin ? `custom-${parsed.id}-${randomUUID().slice(0, 4)}` : (parsed.id || `custom-${randomUUID().slice(0, 8)}`);
    return this.savePlugin({ ...parsed, id: newId, builtin: false, installed: true });
  }

  openEnvironmentIds() {
    const map = this.getEnvironmentWindows();
    const ids = [];
    for (const [id, wins] of map.entries()) {
      const active = [...(wins || [])].some((w) => !w.isDestroyed());
      if (active) ids.push(id);
    }
    return ids;
  }

  async getState() {
    await this.reloadPlugins();
    return {
      downloadDir: this.downloadDir,
      pluginsDir: this.pluginsDir,
      plugins: this.plugins,
      store: this.storeManager.getStoreConfig(),
      openEnvironmentIds: this.openEnvironmentIds(),
      history: this.history.slice(0, 24),
    };
  }

  attachSessionDownloadInterceptor(browserSession) {
    if (!browserSession || this.configuredSessions.has(browserSession)) return;
    this.configuredSessions.add(browserSession);

    browserSession.on('will-download', (_event, item, webContents) => {
      const wcId = webContents?.id;
      const pending = wcId ? this.pendingDownloads.get(wcId) : null;
      const targetDir = pending?.downloadDir || this.downloadDir;
      const prefix = pending?.prefix ? `${pending.prefix}-` : '';
      const rawName = safeFileName(item.getFilename(), `chatgpt-${Date.now()}.png`);
      const finalName = `${prefix}${Date.now()}-${rawName}`;
      const savePath = path.join(targetDir, finalName);

      try {
        item.setSavePath(savePath);
      } catch (err) {
        if (pending) pending.reject(err);
        return;
      }

      item.once('done', (_e, state) => {
        if (!pending) return;
        this.pendingDownloads.delete(wcId);
        if (state === 'completed') {
          pending.resolve({ filePath: savePath, fileName: finalName });
        } else {
          pending.reject(new Error(`文件下载未完成：${state}`));
        }
      });
    });
  }

  emitProgress(payload) {
    const mainWin = this.getMainWindow();
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('plugin:imageProgress', payload);
    }
  }

  async evalInWindow(win, code, timeoutMs = 1800) {
    if (win.isDestroyed()) throw new Error('目标环境窗口已关闭。');
    const runner = win.webContents.mainFrame
      ? win.webContents.mainFrame.executeJavaScript(code, true)
      : win.webContents.executeJavaScript(code, true);
    let timer = null;
    try {
      return await Promise.race([
        runner,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('EVAL_TIMEOUT')), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async captureWindowFrame(win) {
    if (win.isDestroyed()) throw new Error('目标环境窗口已关闭。');
    const image = await win.webContents.capturePage();
    const { width: bmpW, height: bmpH } = image.getSize();
    const contentBounds = win.getContentBounds();
    const bitmap = image.toBitmap();
    return {
      image,
      bitmap,
      bmpW: Math.max(1, bmpW),
      bmpH: Math.max(1, bmpH),
      dipW: Math.max(1, contentBounds.width),
      dipH: Math.max(1, contentBounds.height),
    };
  }

  findBlueComposerButton(frame) {
    const { bitmap, bmpW, bmpH, dipW, dipH } = frame;
    const minX = Math.floor(bmpW * 0.68);
    const maxX = Math.floor(bmpW * 0.985);
    const minY = Math.floor(bmpH * 0.30);
    const maxY = Math.floor(bmpH * 0.975);

    const isSolidBlue = (x, y) => {
      if (x < 0 || x >= bmpW || y < 0 || y >= bmpH) return false;
      const idx = (y * bmpW + x) * 4;
      const b = bitmap[idx];
      const g = bitmap[idx + 1];
      const r = bitmap[idx + 2];
      return b >= 175 && r <= 95 && g >= 55 && g <= 165 && (b - r) >= 95;
    };

    // Scan from the BOTTOM upward for a dense 18x18 solid-blue circular button block.
    // This guarantees:
    // 1. We always lock onto the bottom composer bar instead of blue elements/images in chat history above.
    // 2. We ignore light-blue pills like "🧠 思考" (whose thin text strokes are sparse, not a dense 18x18 solid circle).
    let bestSeedX = -1;
    let bestSeedY = -1;

    for (let y = maxY - 18; y >= minY; y -= 6) {
      let rowBestX = -1;
      let rowBestScore = 0;
      for (let x = maxX - 18; x >= minX; x -= 6) {
        let solid = 0;
        for (let dy = 0; dy < 18; dy += 3) {
          for (let dx = 0; dx < 18; dx += 3) {
            if (isSolidBlue(x + dx, y + dy)) solid += 1;
          }
        }
        // Out of 36 sample points in 18x18, the solid blue circular button has >= 18 solid points.
        // We scan right-to-left (x from maxX down to minX) and prefer the RIGHTMOST dense circle on this row.
        if (solid >= 16 && (rowBestX === -1 || x > rowBestX || solid > rowBestScore + 8)) {
          if (rowBestX === -1) {
            rowBestX = x + 9;
            rowBestScore = solid;
          }
        }
      }
      if (rowBestX !== -1) {
        bestSeedX = rowBestX;
        bestSeedY = y + 9;
        break;
      }
    }

    // Refine centroid ONLY within a tight 28px radius around the rightmost dense circular button seed
    // so it can NEVER average across the gap onto the Microphone ("🎤") or "🧠 思考" button.
    if (bestSeedX !== -1 && bestSeedY !== -1) {
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      const rBox = Math.max(24, Math.round(bmpW * 0.025));
      const x0 = Math.max(minX, bestSeedX - rBox);
      const x1 = Math.min(maxX, bestSeedX + rBox);
      const y0 = Math.max(minY, bestSeedY - rBox);
      const y1 = Math.min(maxY, bestSeedY + rBox);

      for (let y = y0; y <= y1; y += 2) {
        for (let x = x0; x <= x1; x += 2) {
          if (isSolidBlue(x, y)) {
            sumX += x;
            sumY += y;
            count += 1;
          }
        }
      }

      if (count >= 12) {
        const avgX = sumX / count;
        const avgY = sumY / count;
        const ratioX = avgX / bmpW;
        const ratioY = avgY / bmpH;
        return {
          found: true,
          count,
          bmpX: Math.round(avgX),
          bmpY: Math.round(avgY),
          ratioX,
          ratioY,
          dipX: Math.round(ratioX * dipW),
          dipY: Math.round(ratioY * dipH),
        };
      }
    }

    return {
      found: false,
      count: 0,
      bmpX: Math.round(bmpW * 0.932),
      bmpY: Math.round(bmpH * 0.935),
      dipX: Math.round(dipW * 0.932),
      dipY: Math.round(dipH * 0.935),
      ratioX: 0.932,
      ratioY: 0.935,
    };
  }

  countDarkTextNearComposer(frame, blueRatioY) {
    const { bitmap, bmpW, bmpH } = frame;
    const centerBmpY = Math.round(bmpH * blueRatioY);
    const minX = Math.floor(bmpW * 0.09);
    const maxX = Math.floor(bmpW * 0.62);
    // Strictly inside the composer pill row (±22px around the button center Y)
    // so chat history messages above the composer pill are NEVER counted.
    const minY = Math.max(0, centerBmpY - Math.round(bmpH * 0.022));
    const maxY = Math.min(bmpH - 1, centerBmpY + Math.round(bmpH * 0.012));

    let dark = 0;
    for (let y = minY; y <= maxY; y += 2) {
      for (let x = minX; x < maxX; x += 2) {
        const idx = (y * bmpW + x) * 4;
        const b = bitmap[idx];
        const g = bitmap[idx + 1];
        const r = bitmap[idx + 2];
        if (r < 72 && g < 72 && b < 72) {
          dark += 1;
        }
      }
    }
    return dark;
  }

  measureComposerInsertionDiff(emptyFrame, typedFrame, blueBtnTyped) {
    const { bitmap: bmp1, bmpW: w1, bmpH: h1 } = emptyFrame;
    const { bitmap: bmp2, bmpW: w2, bmpH: h2 } = typedFrame;
    if (w1 !== w2 || h1 !== h2) {
      const darkNow = this.countDarkTextNearComposer(typedFrame, blueBtnTyped.ratioY);
      return { newlyDark: darkNow, diffPixels: darkNow * 2 };
    }

    const centerY = Math.round(h2 * blueBtnTyped.ratioY);
    const minX = Math.floor(w2 * 0.08);
    const maxX = Math.floor(w2 * 0.64);
    // Check inside the composer pill (up to 42px above button center to cover 1-2 lines of typed prompt)
    const minY = Math.max(0, centerY - Math.round(h2 * 0.042));
    const maxY = Math.min(h2 - 1, centerY + Math.round(h2 * 0.012));

    let newlyDark = 0;
    let diffPixels = 0;
    for (let y = minY; y <= maxY; y += 2) {
      for (let x = minX; x < maxX; x += 2) {
        const idx = (y * w2 + x) * 4;
        const b1 = bmp1[idx];
        const g1 = bmp1[idx + 1];
        const r1 = bmp1[idx + 2];
        const b2 = bmp2[idx];
        const g2 = bmp2[idx + 1];
        const r2 = bmp2[idx + 2];

        const wasDark = r1 < 78 && g1 < 78 && b1 < 78;
        const isDark = r2 < 78 && g2 < 78 && b2 < 78;
        if (!wasDark && isDark) newlyDark += 1;
        if (Math.abs(r2 - r1) + Math.abs(g2 - g1) + Math.abs(b2 - b1) > 70) {
          diffPixels += 1;
        }
      }
    }
    return { newlyDark, diffPixels };
  }

  isVoiceWaveformIcon(frame, blueBtn) {
    if (!blueBtn || !blueBtn.found) return false;
    const { bitmap, bmpW, bmpH } = frame;
    const cx = blueBtn.bmpX || Math.round(blueBtn.ratioX * bmpW);
    const cy = blueBtn.bmpY || Math.round(blueBtn.ratioY * bmpH);

    // In the Send Up-Arrow icon (↑), the lower half of the circle (cy + 3 to cy + 7)
    // has ONLY the central vertical shaft at cx (±2px), and the left/right flanks (cx ± 5..9) are pure blue.
    // In the Voice Waveform icon (|┃|┃|), there are vertical white bars on the left and right flanks (cx ± 4..8) across cy - 2..cy + 5.
    let flankWhite = 0;
    for (let y = Math.max(0, cy + 2); y <= Math.min(bmpH - 1, cy + 6); y += 1) {
      for (const offset of [-7, -6, -5, 5, 6, 7]) {
        const x = cx + offset;
        if (x >= 0 && x < bmpW) {
          const idx = (y * bmpW + x) * 4;
          const b = bitmap[idx];
          const g = bitmap[idx + 1];
          const r = bitmap[idx + 2];
          if (r > 175 && g > 175 && b > 205) {
            flankWhite += 1;
          }
        }
      }
    }
    return flankWhite >= 4;
  }

  analyzeGeneratedImageArea(frame) {
    const { bitmap, bmpW, bmpH, dipW, dipH } = frame;
    const minX = Math.floor(bmpW * 0.06);
    const maxX = Math.floor(bmpW * 0.72);
    const minY = Math.floor(bmpH * 0.13);
    const maxY = Math.floor(bmpH * 0.80);

    let colorful = 0;
    let checksum = 0;
    let sumX = 0;
    let sumY = 0;
    let boundMinX = bmpW;
    let boundMaxX = 0;
    let boundMinY = bmpH;
    let boundMaxY = 0;

    for (let y = minY; y < maxY; y += 4) {
      for (let x = minX; x < maxX; x += 4) {
        const idx = (y * bmpW + x) * 4;
        const b = bitmap[idx];
        const g = bitmap[idx + 1];
        const r = bitmap[idx + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const isLightBlueBubble = r > 215 && g > 230 && b > 242;
        if (!isLightBlueBubble && (maxC - minC > 24 || maxC < 175)) {
          colorful += 1;
          sumX += x;
          sumY += y;
          if (x < boundMinX) boundMinX = x;
          if (x > boundMaxX) boundMaxX = x;
          if (y < boundMinY) boundMinY = y;
          if (y > boundMaxY) boundMaxY = y;
        }
        checksum = ((checksum * 31) + ((r << 16) | (g << 8) | b)) | 0;
      }
    }

    const centerRatioX = colorful > 100 ? (sumX / colorful) / bmpW : 0.32;
    const centerRatioY = colorful > 100 ? (sumY / colorful) / bmpH : 0.38;

    return {
      colorful,
      checksum,
      centerDipX: Math.round(centerRatioX * dipW),
      centerDipY: Math.round(centerRatioY * dipH),
      cropRect: boundMaxX > boundMinX + 120 && boundMaxY > boundMinY + 120
        ? { x: boundMinX, y: boundMinY, width: boundMaxX - boundMinX, height: boundMaxY - boundMinY }
        : { x: Math.floor(bmpW * 0.06), y: Math.floor(bmpH * 0.13), width: Math.floor(bmpW * 0.56), height: Math.floor(bmpH * 0.65) },
    };
  }

  isLightboxVisible(frame) {
    const { bitmap, bmpW, bmpH } = frame;
    const y = Math.floor(bmpH * 0.815);
    let dark = 0;
    for (let x = Math.floor(bmpW * 0.25); x < Math.floor(bmpW * 0.65); x += 8) {
      const idx = (y * bmpW + x) * 4;
      const b = bitmap[idx];
      const g = bitmap[idx + 1];
      const r = bitmap[idx + 2];
      if (r < 75 && g < 75 && b < 75) dark += 1;
    }
    return dark >= 8;
  }

  async clickPoint(webContents, x, y) {
    const px = Math.round(Number(x) || 0);
    const py = Math.round(Number(y) || 0);
    if (px <= 0 || py <= 0) return;
    webContents.sendInputEvent({ type: 'mouseMove', x: px, y: py });
    await sleep(45);
    webContents.sendInputEvent({ type: 'mouseDown', x: px, y: py, button: 'left', clickCount: 1 });
    await sleep(55);
    webContents.sendInputEvent({ type: 'mouseUp', x: px, y: py, button: 'left', clickCount: 1 });
  }

  async selectAllAndDelete(webContents) {
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'a', modifiers: ['control'] });
    await sleep(30);
    webContents.sendInputEvent({ type: 'keyUp', keyCode: 'a', modifiers: ['control'] });
    await sleep(30);
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' });
    await sleep(30);
    webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' });
  }

  async pressEnter(webContents) {
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
    await sleep(40);
    webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
    await sleep(40);
    webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  }

  async waitForComposer(win, timeoutMs = 20_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (win.isDestroyed()) throw new Error('目标环境窗口已关闭。');
      try {
        const frame = await this.captureWindowFrame(win);
        if (this.isLightboxVisible(frame)) {
          await this.clickPoint(win.webContents, frame.dipW * 0.955, frame.dipH * 0.085);
          await sleep(500);
          continue;
        }
        const blueBtn = this.findBlueComposerButton(frame);
        if (blueBtn.found) return blueBtn;
      } catch {
        // Ignore transient capture error
      }
      await sleep(500);
    }
    const frame = await this.captureWindowFrame(win);
    return this.findBlueComposerButton(frame);
  }

  async focusComposerElement(win) {
    try {
      await this.evalInWindow(win, `
        (() => {
          const el = document.querySelector('#prompt-textarea')
            || document.querySelector('[contenteditable="plaintext-only"]')
            || document.querySelector('[contenteditable="true"]')
            || document.querySelector('[role="textbox"]')
            || document.querySelector('textarea');
          if (el) {
            el.focus();
            return true;
          }
          return false;
        })()
      `, 650);
    } catch {
      // Optional DOM focus; pixel click below also focuses
    }
  }

  async inputAndSendPrompt(win, promptText, onStatus = () => {}) {
    if (win.isMinimized()) win.restore();
    win.focus();
    await sleep(150);

    const frame1 = await this.captureWindowFrame(win);
    const blueBtn1 = this.findBlueComposerButton(frame1);

    // Click at the exact same vertical height (blueBtn1.dipY) on the left text area of the composer pill.
    // This lands directly on "询问 ChatGPT" / "随便写点什么" and never above the composer pill.
    const inputDipX = Math.round(frame1.dipW * 0.26);
    const inputDipY = blueBtn1.dipY;

    await this.focusComposerElement(win);
    await this.clickPoint(win.webContents, inputDipX, inputDipY);
    await sleep(100);
    await this.clickPoint(win.webContents, inputDipX, inputDipY);
    await sleep(120);

    // Always clear any leftover draft inside the composer first, then capture the clean empty baseline frame.
    await this.selectAllAndDelete(win.webContents);
    await sleep(140);
    const frameEmpty = await this.captureWindowFrame(win);
    const blueBtnEmpty = this.findBlueComposerButton(frameEmpty);
    const emptyDark = this.countDarkTextNearComposer(frameEmpty, blueBtnEmpty.ratioY);

    onStatus(`正在填入提示词：${promptText}`);
    await win.webContents.insertText(promptText);
    await sleep(450);

    let frame2 = await this.captureWindowFrame(win);
    let blueBtn2 = this.findBlueComposerButton(frame2);
    let diff = this.measureComposerInsertionDiff(frameEmpty, frame2, blueBtn2);

    if (diff.newlyDark < 25 && diff.diffPixels < 65) {
      // Retry focusing composer once more (try both DOM focus and direct click at blueBtn2.dipY)
      await this.focusComposerElement(win);
      await this.clickPoint(win.webContents, Math.round(frame2.dipW * 0.25), blueBtn2.dipY);
      await sleep(150);
      await this.selectAllAndDelete(win.webContents);
      await sleep(100);
      await win.webContents.insertText(promptText);
      await sleep(500);
      frame2 = await this.captureWindowFrame(win);
      blueBtn2 = this.findBlueComposerButton(frame2);
      diff = this.measureComposerInsertionDiff(frameEmpty, frame2, blueBtn2);
    }

    if (diff.newlyDark < 20 && diff.diffPixels < 55) {
      throw new Error('输入框未检测到新填入的文字像素（已中止发送以防误触麦克风或语音按钮）。');
    }

    // Primary submission: press Enter on the keyboard while the composer is focused.
    // Pressing Enter sends the message natively and can NEVER accidentally click the Microphone (🎤) or Voice (🔵) buttons.
    onStatus(`已填入文字（新增文字像素=${diff.newlyDark}），正在按 Enter 键发送…`);
    win.focus();
    await this.pressEnter(win.webContents);
    await sleep(600);

    // Check if Enter already sent the prompt (either composer text cleared OR blue button turned into black Stop button).
    const frame3 = await this.captureWindowFrame(win);
    const blueBtn3 = this.findBlueComposerButton(frame3);
    const darkRemaining = this.countDarkTextNearComposer(frame3, blueBtn3.ratioY);

    // Only click the rightmost blue Up-Arrow button if:
    // 1. The typed text is STILL sitting in the composer (darkRemaining > emptyDark + 35)
    // 2. The dense solid-blue circular button is still found (blueBtn3.found === true)
    // 3. Its X position is strictly in the rightmost circular button zone (ratioX >= 0.885, never near 🎤 at ~0.867)
    // 4. Its icon is NOT the Voice Waveform icon (|┃|┃|)
    if (
      darkRemaining > emptyDark + 35 &&
      blueBtn3.found &&
      blueBtn3.ratioX >= 0.885 &&
      !this.isVoiceWaveformIcon(frame3, blueBtn3)
    ) {
      onStatus('正在点击右侧蓝色发送箭头 [↑]…');
      await this.clickPoint(win.webContents, blueBtn3.dipX, blueBtn3.dipY);
      await sleep(300);
    }
  }

  async waitForNewImage(win, timeoutMs = 110_000, onTick = () => {}) {
    const startTime = Date.now();
    const deadline = startTime + timeoutMs;

    for (let i = 1; i <= 4; i += 1) {
      await sleep(3000);
      onTick(`已发送，正在等待 ChatGPT 生图（${i * 3}s）…`);
    }

    let prevChecksum = 0;
    let stableFrames = 0;

    while (Date.now() < deadline) {
      if (win.isDestroyed()) throw new Error('窗口在等待生图期间被关闭。');
      await sleep(3500);

      const elapsedSec = Math.round((Date.now() - startTime) / 1000);
      const bounds = win.getContentBounds();

      win.webContents.sendInputEvent({
        type: 'mouseWheel',
        x: Math.round(bounds.width * 0.45),
        y: Math.round(bounds.height * 0.45),
        deltaX: 0,
        deltaY: -480,
        wheelTicksX: 0,
        wheelTicksY: -4,
      });
      await sleep(400);

      const frame = await this.captureWindowFrame(win);
      const analysis = this.analyzeGeneratedImageArea(frame);
      onTick(`正在生图与渲染检测（已耗时 ${elapsedSec}s，色彩像素=${analysis.colorful}）…`);

      if (analysis.colorful > 2400 && analysis.checksum === prevChecksum && elapsedSec >= 18) {
        stableFrames += 1;
        if (stableFrames >= 2) {
          return { frame, analysis };
        }
      } else {
        stableFrames = 0;
      }
      prevChecksum = analysis.checksum;
    }

    const finalFrame = await this.captureWindowFrame(win);
    const finalAnalysis = this.analyzeGeneratedImageArea(finalFrame);
    if (finalAnalysis.colorful > 1800) {
      return { frame: finalFrame, analysis: finalAnalysis };
    }
    throw new Error('等待图片生成超时或未检测到生成的图片画面。');
  }

  async waitForTextReplyAndSnapshot(win, envNumber, targetDir, onTick = () => {}) {
    await fs.mkdir(targetDir, { recursive: true });
    const startTime = Date.now();
    let prevChecksum = 0;
    let stableFrames = 0;

    for (let step = 1; step <= 18; step += 1) {
      await sleep(2000);
      const elapsedSec = Math.round((Date.now() - startTime) / 1000);
      onTick(`正在等待回答生成完成（${elapsedSec}s）…`);
      const frame = await this.captureWindowFrame(win);
      const analysis = this.analyzeGeneratedImageArea(frame);
      if (elapsedSec >= 6 && analysis.checksum === prevChecksum) {
        stableFrames += 1;
        if (stableFrames >= 2) break;
      } else {
        stableFrames = 0;
      }
      prevChecksum = analysis.checksum;
    }

    let replyText = '';
    try {
      replyText = await this.evalInWindow(win, `
        (() => {
          const nodes = Array.from(document.querySelectorAll('[data-message-author-role="assistant"], article'));
          return nodes.length ? (nodes[nodes.length - 1].innerText || '').trim().slice(0, 600) : '';
        })()
      `, 1500);
    } catch {
      // Optional text extraction
    }

    const finalFrame = await this.captureWindowFrame(win);
    const fileName = `窗口${envNumber}-回复快照-${Date.now()}.png`;
    const filePath = path.join(targetDir, fileName);
    const pngBytes = finalFrame.image.toPNG();
    await fs.writeFile(filePath, pngBytes);
    return {
      filePath,
      fileName,
      fileSize: pngBytes.length,
      replyText,
      dataUrl: `data:image/png;base64,${pngBytes.toString('base64')}`,
    };
  }

  async openLightboxAndDownload(win, envNumber, targetDir, lastCapture, onStatus = () => {}) {
    await fs.mkdir(targetDir, { recursive: true });

    this.evalInWindow(win, `
      try { delete window.showSaveFilePicker; window.showSaveFilePicker = undefined; } catch {}
    `, 1000).catch(() => {});

    onStatus('正在打开图片全屏预览…');
    const frame = lastCapture?.frame || await this.captureWindowFrame(win);
    const analysis = lastCapture?.analysis || this.analyzeGeneratedImageArea(frame);

    win.focus();
    await this.clickPoint(win.webContents, analysis.centerDipX, analysis.centerDipY);
    await sleep(1400);

    let lbFrame = await this.captureWindowFrame(win);
    if (!this.isLightboxVisible(lbFrame)) {
      await this.clickPoint(win.webContents, lbFrame.dipW * 0.30, lbFrame.dipH * 0.32);
      await sleep(1400);
      lbFrame = await this.captureWindowFrame(win);
    }

    onStatus('正在点击右上角第 3 个下载按钮 [↓] 并直存原图…');

    const wcId = win.webContents.id;
    const downloadPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingDownloads.delete(wcId);
        reject(new Error('DOWNLOAD_INTERCEPT_TIMEOUT'));
      }, 7500);

      this.pendingDownloads.set(wcId, {
        downloadDir: targetDir,
        prefix: `窗口${envNumber}`,
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });

    const dlDipX = Math.round(lbFrame.dipW * 0.565);
    const dlDipY = Math.round(lbFrame.dipH * 0.086);
    await this.clickPoint(win.webContents, dlDipX, dlDipY);
    await sleep(180);
    await this.clickPoint(win.webContents, dlDipX, dlDipY);

    let savedFile;
    try {
      savedFile = await downloadPromise;
    } catch {
      onStatus('正在直接从大图预览画面提取高清原图…');
      const freshFrame = await this.captureWindowFrame(win);
      const isLb = this.isLightboxVisible(freshFrame);
      const cropRect = isLb
        ? {
            x: Math.floor(freshFrame.bmpW * 0.305),
            y: Math.floor(freshFrame.bmpH * 0.122),
            width: Math.floor(freshFrame.bmpW * 0.385),
            height: Math.floor(freshFrame.bmpH * 0.640),
          }
        : analysis.cropRect;
      const croppedImage = freshFrame.image.crop(cropRect);
      const fileName = `窗口${envNumber}-${Date.now()}-${randomUUID().slice(0, 6)}.png`;
      const filePath = path.join(targetDir, fileName);
      await fs.writeFile(filePath, croppedImage.toPNG());
      savedFile = { filePath, fileName };
    }

    await this.clickPoint(win.webContents, lbFrame.dipW * 0.955, lbFrame.dipH * 0.086);
    await sleep(300);

    const bytes = await fs.readFile(savedFile.filePath);
    const mimeType = mimeFromExt(savedFile.filePath);
    return {
      filePath: savedFile.filePath,
      fileName: savedFile.fileName,
      fileSize: bytes.length,
      dataUrl: `data:${mimeType};base64,${bytes.toString('base64')}`,
    };
  }

  async extractAccountSessionToken(env, envNumber, { mode = 'generate', onStatus = () => {} } = {}) {
    const origin = new URL(env.baseUrl || 'https://chatgpt.com/').origin;
    const sessionUrl = `${origin}/api/auth/session`;

    const fetchFromWindow = async (win) => {
      const res = await this.evalInWindow(win, `
        (async () => {
          const response = await fetch('/api/auth/session', {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
          });
          const text = await response.text();
          let data = null;
          try { data = JSON.parse(text); } catch {}
          return { ok: response.ok, status: response.status, data };
        })()
      `, 12_000);
      return parseAuthSessionPayload(res?.data);
    };

    const map = this.getEnvironmentWindows();
    let wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
    const wasAlreadyOpen = wins.length > 0;

    if (wasAlreadyOpen) {
      onStatus(`正在从已打开的 #${envNumber} 窗口读取会话…`);
      try {
        const fromOpenWin = await fetchFromWindow(wins[0]);
        if (fromOpenWin) return { ...fromOpenWin, source: 'open-window' };
      } catch {
        // Fall through to partition fetch
      }
    }

    const browserSession = this.session ? this.session.fromPartition(env.partition) : null;
    if (browserSession) {
      const cookies = await browserSession.cookies.get({ url: origin }).catch(() => []);
      if (!cookies.length && !wasAlreadyOpen) {
        throw new Error('该环境尚未登录（无会话 Cookie），请先打开窗口完成登录。');
      }
      if (typeof browserSession.setProxy === 'function') {
        await browserSession.setProxy(env.proxy ? { proxyRules: env.proxy } : { mode: 'system' }).catch(() => {});
      }
      if (typeof browserSession.fetch === 'function') {
        onStatus(`正在静默读取 #${envNumber} 会话接口 (/api/auth/session)…`);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        try {
          const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome || '138.0.0.0'} Safari/537.36`;
          const resp = await browserSession.fetch(sessionUrl, {
            method: 'GET',
            credentials: 'include',
            headers: {
              Accept: 'application/json',
              Referer: `${origin}/`,
              'User-Agent': ua,
            },
            signal: controller.signal,
          });
          if (resp.ok) {
            const json = await resp.json().catch(() => null);
            const parsed = parseAuthSessionPayload(json);
            if (parsed) return { ...parsed, source: 'partition-session' };
          }
        } catch {
          // Fall through to window refresh if allowed
        } finally {
          clearTimeout(timer);
        }
      }
    }

    if (!wasAlreadyOpen && mode !== 'silent' && typeof this.openEnvironment === 'function') {
      onStatus(`正在通过独立窗口同步 #${envNumber} 登录态…`);
      let tempWin = null;
      try {
        await this.openEnvironment(env.id);
        wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
        tempWin = wins[0] || null;
        if (tempWin) {
          await sleep(1500);
          const fromTempWin = await fetchFromWindow(tempWin);
          if (fromTempWin) return { ...fromTempWin, source: 'window-refresh' };
        }
      } finally {
        if (tempWin && !tempWin.isDestroyed()) {
          tempWin.close();
        }
      }
    }

    throw new Error('未获取到有效 accessToken（账号可能未登录或会话已过期）。');
  }

  async exchangeCodexAuthorizationCode(browserSession, code, codeVerifier, ua) {
    const fetchImpl = (browserSession && typeof browserSession.fetch === 'function')
      ? browserSession.fetch.bind(browserSession)
      : globalThis.fetch;
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CODEX_OAUTH_CLIENT_ID,
      code,
      redirect_uri: CODEX_OAUTH_REDIRECT_URI,
      code_verifier: codeVerifier,
    }).toString();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const resp = await fetchImpl(CODEX_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': ua,
        },
        body,
        signal: controller.signal,
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.access_token) {
        const reason = data?.error_description || data?.error || `HTTP ${resp.status}`;
        throw new Error(`换取 Codex OAuth Token 失败：${reason}`);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async trySilentHttpCodexAuthorize(browserSession, authorizeUrl, expectedState, ua) {
    if (!browserSession || typeof browserSession.fetch !== 'function') return null;
    let currentUrl = authorizeUrl;
    for (let hop = 0; hop < 8; hop += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      let resp;
      try {
        resp = await browserSession.fetch(currentUrl, {
          method: 'GET',
          credentials: 'include',
          redirect: 'manual',
          headers: {
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'User-Agent': ua,
          },
          signal: controller.signal,
        });
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }

      const locationHeader = resp?.headers?.get ? resp.headers.get('location') : '';
      if (!locationHeader) return null;
      const resolvedNext = new URL(locationHeader, currentUrl).toString();
      const matched = parseCodexOAuthCallbackUrl(resolvedNext, expectedState);
      if (matched) return matched.code;
      if (resp.status >= 300 && resp.status < 400 && resolvedNext.startsWith('https://')) {
        currentUrl = resolvedNext;
      } else {
        return null;
      }
    }
    return null;
  }

  async acquireCodexCodeViaWindow(env, envNumber, authorizeUrl, expectedState, { mode = 'generate', ua, onStatus = () => {} } = {}) {
    const WindowCtor = this.BrowserWindow;
    if (typeof WindowCtor !== 'function') return null;

    let oauthWin = null;
    let revealTimer = null;
    let deadlineTimer = null;
    let windowWasShown = false;

    try {
      const result = await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (err, val) => {
          if (settled) return;
          settled = true;
          if (revealTimer) clearTimeout(revealTimer);
          if (deadlineTimer) clearTimeout(deadlineTimer);
          if (err) reject(err);
          else resolve(val);
        };

        oauthWin = new WindowCtor({
          width: 540,
          height: 740,
          show: false,
          title: `GPT Set · Codex OAuth 授权 (#${envNumber} ${env.name})`,
          webPreferences: {
            partition: env.partition,
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            webSecurity: true,
          },
        });
        if (typeof oauthWin.removeMenu === 'function') oauthWin.removeMenu();
        if (oauthWin.webContents?.setUserAgent) oauthWin.webContents.setUserAgent(ua);

        const inspectCandidateUrl = (event, targetUrl) => {
          let parsed = null;
          try {
            parsed = parseCodexOAuthCallbackUrl(targetUrl, expectedState);
          } catch (cbErr) {
            if (event && typeof event.preventDefault === 'function') event.preventDefault();
            finish(cbErr);
            return true;
          }
          if (parsed) {
            if (event && typeof event.preventDefault === 'function') event.preventDefault();
            finish(null, { code: parsed.code, shown: windowWasShown });
            return true;
          }
          return false;
        };

        const bindPopupHandlers = (targetWin) => {
          targetWin.webContents.on('will-redirect', (event, url) => inspectCandidateUrl(event, url));
          targetWin.webContents.on('will-navigate', (event, url) => inspectCandidateUrl(event, url));
          targetWin.webContents.on('did-fail-load', (_event, _code, _desc, validatedURL) => {
            inspectCandidateUrl(null, validatedURL);
          });
          if (typeof targetWin.webContents.setWindowOpenHandler === 'function') {
            targetWin.webContents.setWindowOpenHandler(({ url }) => {
              if (!url || url === 'about:blank' || url.startsWith('https://')) {
                return {
                  action: 'allow',
                  overrideBrowserWindowOptions: {
                    width: 520,
                    height: 720,
                    webPreferences: {
                      partition: env.partition,
                      contextIsolation: true,
                      sandbox: true,
                      nodeIntegration: false,
                      webSecurity: true,
                    },
                  },
                };
              }
              return { action: 'deny' };
            });
          }
          targetWin.webContents.on('did-create-window', (childWin) => {
            if (typeof childWin.removeMenu === 'function') childWin.removeMenu();
            if (childWin.webContents?.setUserAgent) childWin.webContents.setUserAgent(ua);
            bindPopupHandlers(childWin);
          });
        };

        bindPopupHandlers(oauthWin);
        oauthWin.once('closed', () => {
          finish(new Error('已关闭 Codex OAuth 授权窗口，未完成授权。'));
        });

        // Give hidden window 4.5s to complete silent SSO redirect without flashing on screen
        revealTimer = setTimeout(() => {
          if (settled || !oauthWin || oauthWin.isDestroyed()) return;
          if (mode === 'silent') {
            finish(new Error('该环境在 auth.openai.com 会话未激活（需交互授权），仅静默提取模式已跳过弹窗。'));
            return;
          }
          windowWasShown = true;
          onStatus(`等待在弹窗中完成 #${envNumber}「${env.name}」的 OpenAI Codex 登录确认（完成后自动关窗）…`);
          oauthWin.show();
          oauthWin.focus();
        }, 4500);

        const maxMs = mode === 'silent' ? 5500 : 150_000;
        deadlineTimer = setTimeout(() => {
          finish(new Error('等待 OpenAI Codex OAuth 授权回调超时。'));
        }, maxMs);

        oauthWin.loadURL(authorizeUrl).catch((err) => {
          if (!settled) {
            // Ignore ERR_ABORTED when callback navigation was prevented after capturing code
            const msg = String(err?.message || '');
            if (!/ERR_ABORTED/i.test(msg)) finish(err);
          }
        });
      });

      return result;
    } finally {
      if (revealTimer) clearTimeout(revealTimer);
      if (deadlineTimer) clearTimeout(deadlineTimer);
      if (oauthWin && !oauthWin.isDestroyed()) {
        if (typeof oauthWin.destroy === 'function') oauthWin.destroy();
        else oauthWin.close();
      }
    }
  }

  async extractCodexAuthSession(env, envNumber, { mode = 'generate', onStatus = () => {} } = {}) {
    const browserSession = this.session ? this.session.fromPartition(env.partition) : null;
    if (!browserSession) {
      throw new Error('无法访问浏览器隔离分区会话。');
    }

    if (typeof browserSession.setProxy === 'function') {
      await browserSession.setProxy(env.proxy ? { proxyRules: env.proxy } : { mode: 'system' }).catch(() => {});
    }

    const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome || '138.0.0.0'} Safari/537.36`;
    const pkce = createCodexPkceRequest();

    onStatus(`正在为 #${envNumber}「${env.name}」静默请求 OpenAI Codex OAuth 凭证…`);
    let authCode = await this.trySilentHttpCodexAuthorize(
      browserSession,
      pkce.authorizeUrl,
      pkce.state,
      ua,
    );
    let source = 'partition-session';

    if (!authCode) {
      const winResult = await this.acquireCodexCodeViaWindow(
        env,
        envNumber,
        pkce.authorizeUrl,
        pkce.state,
        { mode, ua, onStatus },
      );
      if (winResult?.code) {
        authCode = winResult.code;
        source = winResult.shown ? 'window-oauth' : 'partition-session';
      }
    }

    if (!authCode) {
      throw new Error('未能获取 OpenAI Codex OAuth 授权码（请先在环境中登录账号，或使用标准模式完成一次授权）。');
    }

    onStatus(`正在为 #${envNumber}「${env.name}」换取 refresh_token (rt.1...) 与签名 id_token…`);
    const tokenPayload = await this.exchangeCodexAuthorizationCode(
      browserSession,
      authCode,
      pkce.codeVerifier,
      ua,
    );
    const built = buildCodexAuthConfig(tokenPayload, { fallbackEmail: env.name });
    if (!built) {
      throw new Error('OpenAI OAuth Token 响应缺少完整的 access_token / id_token / refresh_token。');
    }
    return { ...built, source };
  }

  async extractSingleToken(environmentId, options = {}) {
    const allEnvs = this.getEnvironments();
    const idx = allEnvs.findIndex((e) => String(e.id) === String(environmentId));
    if (idx === -1) throw new Error('目标浏览器环境不存在。');
    const env = allEnvs[idx];
    const envNumber = idx + 1;
    const tokenInfo = await this.extractAccountSessionToken(env, envNumber, {
      mode: options.mode || 'generate',
      onStatus: (status) => this.emitProgress({
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        status,
      }),
    });
    return {
      ok: true,
      environmentId: env.id,
      environmentIndex: envNumber,
      environmentName: env.name,
      email: tokenInfo.email || env.name,
      userName: tokenInfo.userName,
      userId: tokenInfo.userId,
      expires: tokenInfo.expires,
      source: tokenInfo.source,
      accessToken: tokenInfo.accessToken,
      tokenPreview: maskTokenPreview(tokenInfo.accessToken),
    };
  }

  async runForEnvironment(env, envNumber, { plugin, prompt, autoEnhance = true, downloadDir, mode = 'generate' }) {
    const targetDir = downloadDir ? path.resolve(downloadDir) : this.downloadDir;
    const pluginType = plugin?.type || 'image-gen';
    const report = (status) => {
      this.emitProgress({
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        status,
      });
    };

    if (pluginType === 'oauth-callback') {
      const rawUrl = String(prompt || '').trim();
      if (!rawUrl) {
        throw new Error('请先粘贴要跳转的 OAuth 认证链接（例如 https://auth.openai.com/oauth/authorize?...）。');
      }
      let parsedTarget;
      try {
        parsedTarget = new URL(rawUrl);
      } catch {
        throw new Error('认证链接格式无效，请输入完整的 https:// 网址。');
      }
      if (!['https:', 'http:'].includes(parsedTarget.protocol)) {
        throw new Error('认证链接必须使用 https:// 或 http:// 协议。');
      }
      const targetAuthUrl = parsedTarget.toString();
      const closeAfterCapture = mode !== 'keep-window';

      const map = this.getEnvironmentWindows();
      let wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
      const wasAlreadyOpen = wins.length > 0;

      // Register callback waiter BEFORE navigation so fast silent redirects are never missed
      let cancelClosedWatch = () => {};
      const callbackWaitPromise = this.waitForEnvironmentCallbackUrl(env.id, 180_000);

      if (!wasAlreadyOpen) {
        report(`正在打开 #${envNumber}「${env.name}」认证窗口并跳转授权页…`);
        await this.openEnvironment(env.id, { initialUrl: targetAuthUrl });
        wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
      } else {
        const existingWin = wins[0];
        if (typeof existingWin.isMinimized === 'function' && existingWin.isMinimized()) existingWin.restore();
        if (typeof existingWin.show === 'function') existingWin.show();
        if (typeof existingWin.focus === 'function') existingWin.focus();
        report(`正在 #${envNumber}「${env.name}」窗口加载认证链接…`);
        existingWin.loadURL(targetAuthUrl).catch((err) => {
          const msg = String(err?.message || err || '');
          if (!/ERR_ABORTED/i.test(msg)) {
            console.warn(`环境「${env.name}」加载认证链接异常:`, msg);
          }
        });
      }

      const activeWin = wins[0];
      if (!activeWin) {
        throw new Error(`未能打开 #${envNumber}「${env.name}」认证窗口。`);
      }

      report(`⏳ 等待在 #${envNumber}「${env.name}」窗口完成认证以获取返回网址…`);
      const closedPromise = new Promise((resolve) => {
        if (typeof activeWin.once !== 'function') return;
        const onClosed = () => {
          // Wait briefly in case callback fired on the exact closing tick
          const t = setTimeout(() => resolve('__WINDOW_CLOSED__'), 350);
          cancelClosedWatch = () => clearTimeout(t);
        };
        activeWin.once('closed', onClosed);
        cancelClosedWatch = () => {
          if (typeof activeWin.removeListener === 'function') {
            activeWin.removeListener('closed', onClosed);
          }
        };
      });

      let outcome = '';
      try {
        outcome = await Promise.race([callbackWaitPromise, closedPromise]);
      } finally {
        cancelClosedWatch();
      }

      if (!outcome || outcome === '__WINDOW_CLOSED__') {
        this.oauthCallbackWaiters.delete(env.id);
        throw new Error(outcome === '__WINDOW_CLOSED__'
          ? '认证窗口已关闭，未获取到回调返回网址。'
          : '等待 OAuth 认证回调超时（180 秒）。');
      }

      if (closeAfterCapture && !wasAlreadyOpen && !activeWin.isDestroyed() && typeof activeWin.close === 'function') {
        setTimeout(() => {
          if (!activeWin.isDestroyed()) activeWin.close();
        }, 250);
      }

      report(`✅ 已捕获返回网址：${outcome.slice(0, 96)}${outcome.length > 96 ? '…' : ''}`);
      const record = {
        id: randomUUID(),
        ok: true,
        kind: 'oauth-callback',
        pluginId: plugin?.id || 'oauth-callback-helper',
        pluginName: plugin?.name || 'OAuth 认证链接跳转与回调获取',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        authorizeUrl: targetAuthUrl,
        callbackUrl: outcome,
        copiedText: autoEnhance ? outcome : '',
        prompt: outcome,
        completedAt: new Date().toISOString(),
      };
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      return record;
    }

    if (pluginType === 'js-console') {
      const rawCode = String(prompt ?? '').trim()
        || String(plugin?.customScript || plugin?.defaultPrompt || '').trim();
      if (!rawCode) {
        throw new Error('请输入要执行的 JavaScript 代码。');
      }

      const compiled = compileConsoleUserCode(rawCode);
      if (!compiled.ok) {
        const syntaxRecord = {
          id: randomUUID(),
          ok: true,
          kind: 'js-console',
          pluginId: plugin?.id || 'js-console-runner',
          pluginName: plugin?.name || 'JS 控制台运行器',
          environmentId: env.id,
          environmentIndex: envNumber,
          environmentName: env.name,
          code: rawCode,
          isError: true,
          errorText: compiled.syntaxError,
          resultType: 'error',
          resultText: '',
          logs: [],
          cleared: false,
          copiedText: '',
          durationMs: 0,
          prompt: `❌ ${compiled.syntaxError}`,
          completedAt: new Date().toISOString(),
        };
        this.history.unshift(syntaxRecord);
        this.history = this.history.slice(0, 24);
        report(`❌ 语法错误：${compiled.syntaxError}`);
        return syntaxRecord;
      }

      const map = this.getEnvironmentWindows();
      let wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
      if (!wins.length) {
        report(`正在打开 #${envNumber}「${env.name}」窗口并等待站点加载…`);
        await this.openEnvironment(env.id);
        wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
      }
      const win = wins[0];
      if (!win) throw new Error(`未能打开 #${envNumber}「${env.name}」窗口。`);

      if (typeof win.webContents.isLoadingMainFrame === 'function' && win.webContents.isLoadingMainFrame()) {
        report(`正在等待 #${envNumber}「${env.name}」页面完成加载…`);
        for (let i = 0; i < 32; i += 1) {
          await sleep(250);
          if (win.isDestroyed() || !win.webContents.isLoadingMainFrame()) break;
        }
      }

      report(`正在 #${envNumber}「${env.name}」上下文执行 JS 代码…`);
      const startedAt = Date.now();
      const wrapper = buildConsoleEvalWrapper(compiled.asyncBody, {
        id: env.id,
        index: envNumber,
        name: env.name,
        baseUrl: env.baseUrl,
      });
      let evalRes;
      try {
        evalRes = await this.evalInWindow(win, wrapper, 30_000);
      } catch (evalErr) {
        const msg = String(evalErr?.message || evalErr || '');
        if (/Render frame was disposed|Script failed to execute/i.test(msg)) {
          evalRes = {
            isError: false,
            resultType: 'string',
            resultText: '"已触发页面跳转"',
            logs: [],
            pageUrl: !win.isDestroyed() && typeof win.webContents?.getURL === 'function'
              ? win.webContents.getURL()
              : env.baseUrl,
            pageTitle: '',
          };
        } else {
          throw evalErr;
        }
      }
      const expectsOAuthLoopback = (() => {
        const probeText = `${evalRes?.navigateUrl || ''}\n${rawCode}`;
        return /redirect_uri=(?:http%3A%2F%2F|http:\/\/)(?:localhost|127\.0\.0\.1)/i.test(probeText)
          || /\/oauth\/authorize\?/i.test(probeText);
      })();

      let callbackPromise = null;
      if (expectsOAuthLoopback) {
        callbackPromise = this.waitForEnvironmentCallbackUrl(env.id, 180_000);
        if (!win.isDestroyed()) {
          if (typeof win.isMinimized === 'function' && win.isMinimized()) win.restore();
          if (typeof win.show === 'function') win.show();
          if (typeof win.focus === 'function') win.focus();
        }
      }

      if (evalRes?.navigateUrl && !win.isDestroyed() && typeof win.loadURL === 'function') {
        win.loadURL(evalRes.navigateUrl).catch((navErr) => {
          const msg = String(navErr?.message || navErr || '');
          if (!/ERR_ABORTED/i.test(msg)) {
            console.warn(`环境「${env.name}」跳转 ${evalRes.navigateUrl} 失败:`, msg);
          }
        });
      }

      if (callbackPromise) {
        report(`正在等待 #${envNumber}「${env.name}」完成认证跳转并返回回调网址…`);
        const capturedCallbackUrl = await callbackPromise;
        if (capturedCallbackUrl) {
          evalRes = {
            ...(evalRes || {}),
            isError: false,
            resultType: 'string',
            resultText: JSON.stringify(capturedCallbackUrl),
            copiedText: capturedCallbackUrl,
            pageUrl: capturedCallbackUrl,
            logs: [
              ...(Array.isArray(evalRes?.logs) ? evalRes.logs : []),
              { level: 'log', text: `✅ 已捕获并自动复制认证返回网址: ${capturedCallbackUrl}` },
            ],
          };
        }
      }
      const durationMs = Math.max(1, Date.now() - startedAt);

      const record = {
        id: randomUUID(),
        ok: true,
        kind: 'js-console',
        pluginId: plugin?.id || 'js-console-runner',
        pluginName: plugin?.name || 'JS 控制台运行器',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        code: rawCode,
        pageUrl: evalRes?.pageUrl || env.baseUrl,
        pageTitle: evalRes?.pageTitle || '',
        isError: Boolean(evalRes?.isError),
        errorText: evalRes?.errorText || '',
        resultType: evalRes?.resultType || 'undefined',
        resultText: evalRes?.resultText ?? 'undefined',
        logs: Array.isArray(evalRes?.logs) ? evalRes.logs : [],
        cleared: Boolean(evalRes?.cleared),
        copiedText: evalRes?.copiedText || '',
        durationMs,
        prompt: evalRes?.isError
          ? `❌ ${evalRes.errorText}`
          : `<- ${String(evalRes?.resultText ?? 'undefined').slice(0, 140)}`,
        completedAt: new Date().toISOString(),
      };
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      report(record.isError
        ? `❌ 执行异常 (${durationMs}ms)：${record.errorText.split('\n')[0]}`
        : `✅ 执行完成 (${durationMs}ms)`);
      return record;
    }

    if (pluginType === 'image-bridge') {
      const wantEnable = mode !== 'disable-bridge';
      report(wantEnable ? '正在同步注入图片桥接扩展配置…' : '正在卸载停用图片桥接扩展…');
      const syncResult = this.syncEnvironmentBridge
        ? await this.syncEnvironmentBridge(env.id, { enabled: wantEnable })
        : { bridgeEnabled: wantEnable, mcpInstance: null };

      let mcpInstance = syncResult?.mcpInstance || null;
      if (!mcpInstance) {
        const mgr = this.getMcpManager();
        if (mgr) {
          let raw = null;
          try { raw = mgr.find(env.mcpInstanceId || mgr.defaultInstance()?.id); } catch { raw = mgr.defaultInstance?.() || null; }
          if (raw) mcpInstance = typeof mgr.view === 'function' ? mgr.view(raw) : raw;
        }
      }

      const workspaceRoot = mcpInstance?.workspaceRoot ? path.resolve(mcpInstance.workspaceRoot) : '';
      const inboxDir = workspaceRoot ? path.join(workspaceRoot, '.chatgpt-image-inbox') : '';
      const captureEndpoint = mcpInstance?.captureEndpoint
        || (mcpInstance?.port ? `http://127.0.0.1:${mcpInstance.port}/bridge/capture` : '未绑定 MCP');

      let capturedFiles = [];
      if (inboxDir) {
        await fs.mkdir(inboxDir, { recursive: true }).catch(() => {});
        const entries = await fs.readdir(inboxDir, { withFileTypes: true }).catch(() => []);
        const imageEntries = [];
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (!['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) continue;
          const full = path.join(inboxDir, entry.name);
          const stat = await fs.stat(full).catch(() => null);
          if (stat && stat.size > 0) {
            imageEntries.push({ name: entry.name, fullPath: full, size: stat.size, mtimeMs: stat.mtimeMs });
          }
        }
        imageEntries.sort((a, b) => b.mtimeMs - a.mtimeMs);
        capturedFiles = imageEntries;
      }

      if (!wantEnable) {
        const record = {
          id: randomUUID(),
          ok: true,
          kind: 'image-bridge',
          bridgeEnabled: false,
          pluginId: plugin?.id || 'mcp-image-bridge',
          pluginName: plugin?.name || 'MCP 图片桥接扩展',
          environmentId: env.id,
          environmentIndex: envNumber,
          environmentName: env.name,
          mcpName: mcpInstance?.name || '未绑定 MCP',
          mcpRunning: Boolean(mcpInstance?.running),
          captureEndpoint,
          inboxDir,
          capturedCount: capturedFiles.length,
          syncedCount: 0,
          prompt: `已从该环境卸载停用图片桥接扩展（收件箱保留 ${capturedFiles.length} 张图片）`,
          completedAt: new Date().toISOString(),
        };
        this.history.unshift(record);
        this.history = this.history.slice(0, 24);
        report(`🔌 已卸载 #${envNumber}「${env.name}」的图片桥接扩展`);
        return record;
      }

      let syncedCount = 0;
      let latestSynced = null;
      if (capturedFiles.length > 0) {
        await fs.mkdir(targetDir, { recursive: true });
        for (const img of capturedFiles.slice(0, 20)) {
          const destName = safeFileName(`窗口${envNumber}-桥接-${img.name}`);
          const destPath = path.join(targetDir, destName);
          await fs.copyFile(img.fullPath, destPath).catch(() => {});
          syncedCount += 1;
          if (!latestSynced) {
            const bytes = await fs.readFile(destPath).catch(() => fs.readFile(img.fullPath));
            const mimeType = mimeFromExt(destPath);
            latestSynced = {
              filePath: destPath,
              fileName: destName,
              fileSize: bytes.length,
              dataUrl: `data:${mimeType};base64,${bytes.toString('base64')}`,
            };
          }
        }
      }

      const record = {
        id: randomUUID(),
        ok: true,
        kind: 'image-bridge',
        bridgeEnabled: Boolean(syncResult?.bridgeEnabled !== false),
        pluginId: plugin?.id || 'mcp-image-bridge',
        pluginName: plugin?.name || 'MCP 图片桥接扩展',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        mcpName: mcpInstance?.name || '未绑定 MCP',
        mcpRunning: Boolean(mcpInstance?.running),
        captureEndpoint,
        inboxDir,
        capturedCount: capturedFiles.length,
        syncedCount,
        filePath: latestSynced?.filePath || '',
        fileName: latestSynced?.fileName || '',
        fileSize: latestSynced?.fileSize || 0,
        dataUrl: latestSynced?.dataUrl || '',
        prompt: capturedFiles.length > 0
          ? `桥接已启用 · 已同步 ${syncedCount} 张捕获原图（MCP：${mcpInstance?.name || '默认'}）`
          : `桥接已注入启用 · 等待捕获新生成图片（收件箱暂无图片）`,
        completedAt: new Date().toISOString(),
      };
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      report(capturedFiles.length > 0
        ? `✅ 桥接已同步，已拉取 ${syncedCount} 张收件箱图片`
        : `✅ 桥接扩展已启用（端点 ${captureEndpoint}）`);
      return record;
    }

    if (pluginType === 'region-align') {
      const regionManager = this.getRegionAlignManager();
      if (!regionManager) throw new Error('IP 区域对齐管理器尚未初始化。');
      const record = await regionManager.runForEnvironment(env, envNumber, {
        mode,
        onStatus: report,
      });
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      return record;
    }

    if (pluginType === 'remote-auth') {
      const remoteManager = this.getRemoteAuthManager();
      if (!remoteManager) throw new Error('远端账号云登录管理器尚未初始化。');
      const record = await remoteManager.runForEnvironment(env, envNumber, {
        mode: mode === 'pull' ? 'pull' : 'push',
        onStatus: report,
      });
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      return record;
    }

    if (pluginType === 'codex-auth-export') {
      const codexInfo = await this.extractCodexAuthSession(env, envNumber, {
        mode,
        onStatus: report,
      });
      const displayAccount = codexInfo.email || env.name;
      const stamp = formatCompactTimestamp();
      const slug = safeFileName(displayAccount, `env-${envNumber}`).slice(0, 48);
      const desiredFileName = `codex-${slug}-窗口${envNumber}-${stamp}.json`;
      const authJson = JSON.stringify(codexInfo.authConfig, null, 2);
      const saved = await writeUniqueUtf8File(targetDir, desiredFileName, authJson);
      const expiryLabel = codexInfo.expires || '未知';
      report(`✅ 已生成 CPA Codex 认证文件：${saved.fileName}（${displayAccount} · ${codexInfo.planType.toUpperCase()}）`);
      const record = {
        id: randomUUID(),
        ok: true,
        kind: 'codex-auth-export',
        pluginId: plugin?.id || 'codex-auth-exporter',
        pluginName: plugin?.name || 'Codex 认证配置一键批量导出',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        email: displayAccount,
        userName: codexInfo.userName,
        userId: codexInfo.userId,
        accountId: codexInfo.accountId,
        planType: codexInfo.planType.toUpperCase(),
        expires: codexInfo.expires,
        source: codexInfo.source,
        authConfig: codexInfo.authConfig,
        authJson,
        tokenPreview: maskTokenPreview(codexInfo.refreshToken || codexInfo.accessToken),
        filePath: saved.filePath,
        fileName: saved.fileName,
        fileSize: saved.fileSize,
        prompt: `账号：${displayAccount} · 套餐：${codexInfo.planType.toUpperCase()} · 过期：${expiryLabel}`,
        completedAt: new Date().toISOString(),
      };
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      return record;
    }

    if (pluginType === 'token-export') {
      const tokenInfo = await this.extractAccountSessionToken(env, envNumber, {
        mode,
        onStatus: report,
      });
      const displayAccount = tokenInfo.email || env.name;
      const expiryLabel = tokenInfo.expires ? tokenInfo.expires.slice(0, 19).replace('T', ' ') : '未知';
      report(`✅ 已提取 accessToken（${displayAccount}）`);
      return {
        id: randomUUID(),
        ok: true,
        kind: 'token-export',
        pluginId: plugin?.id || 'token-exporter',
        pluginName: plugin?.name || '账号 AccessToken 一键批量导出',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        email: displayAccount,
        userName: tokenInfo.userName,
        userId: tokenInfo.userId,
        expires: tokenInfo.expires,
        source: tokenInfo.source,
        accessToken: tokenInfo.accessToken,
        tokenPreview: maskTokenPreview(tokenInfo.accessToken),
        prompt: `账号：${displayAccount} · 过期：${expiryLabel}`,
        completedAt: new Date().toISOString(),
      };
    }

    report('正在检查环境窗口状态…');
    const map = this.getEnvironmentWindows();
    let wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
    if (!wins.length) {
      report(`正在打开 #${envNumber}「${env.name}」窗口…`);
      this.openEnvironment(env.id).catch(() => {});
      for (let i = 0; i < 30; i += 1) {
        await sleep(300);
        wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
        if (wins.length) break;
      }
    }
    const win = wins[0];
    if (!win) throw new Error(`未能打开 #${envNumber}「${env.name}」窗口。`);

    if (win.isMinimized()) win.restore();
    const curBounds = win.getBounds();
    if (curBounds.width < 1100 || curBounds.height < 900) {
      win.setBounds({ x: Math.max(40, curBounds.x), y: Math.max(30, curBounds.y), width: 1464, height: 1200 });
    }

    this.attachSessionDownloadInterceptor(win.webContents.session);
    report(`正在等待 #${envNumber}「${env.name}」页面就绪…`);
    await this.waitForComposer(win);

    // Plugin Type 1: Session Inspector / Custom Script
    if (pluginType === 'session-inspect' || pluginType === 'custom-script') {
      let scriptResult = '';
      let nextAction = null;
      if (pluginType === 'custom-script' && plugin?.customScript) {
        report('正在注入 __gptSetPlugin SDK 并执行自定义插件脚本…');
        const resolvedScriptPrompt = resolvePromptTemplate(prompt || plugin?.defaultPrompt || '', {
          prompt,
          envIndex: envNumber,
          envName: env.name,
          envId: env.id,
        });
        try {
          const res = await this.evalInWindow(win, `
            (async () => {
              window.__gptSetPlugin = {
                env: ${JSON.stringify({ id: env.id, index: envNumber, name: env.name, baseUrl: env.baseUrl })},
                input: ${JSON.stringify({ prompt: resolvedScriptPrompt, downloadDir: targetDir, autoEnhance })},
                findComposer: () => document.querySelector('#prompt-textarea')
                  || document.querySelector('[contenteditable]:not([contenteditable="false"])')
                  || document.querySelector('textarea'),
                getLatestReplyText: () => {
                  const nodes = Array.from(document.querySelectorAll('[data-message-author-role="assistant"], article'));
                  return nodes.length ? (nodes[nodes.length - 1].innerText || '').trim() : '';
                },
                findGeneratedImages: (minSize = 320) => Array.from(document.querySelectorAll('img')).filter((img) => {
                  const w = Math.max(img.naturalWidth || 0, img.width || 0);
                  const h = Math.max(img.naturalHeight || 0, img.height || 0);
                  return w >= minSize && h >= minSize && img.complete;
                }),
                openLatestImageLightbox: () => {
                  const imgs = window.__gptSetPlugin.findGeneratedImages();
                  if (!imgs.length) return false;
                  const target = imgs[imgs.length - 1];
                  target.scrollIntoView({ behavior: 'instant', block: 'center' });
                  (target.closest('button, [role="button"]') || target).click();
                  return true;
                },
                clickLightboxDownload: () => {
                  const byAria = document.querySelector('[role="dialog"] button[aria-label*="下载"], [role="dialog"] button[aria-label*="Download"]');
                  if (byAria) { byAria.click(); return true; }
                  const buttons = Array.from(document.querySelectorAll('button')).filter((b) => {
                    const r = b.getBoundingClientRect();
                    return r.width > 0 && r.top >= 12 && r.top <= 180;
                  });
                  const shareIdx = buttons.findIndex((b) => ['分享', 'Share'].includes((b.textContent || '').trim()));
                  if (shareIdx > 0) { buttons[shareIdx - 1].click(); return true; }
                  return false;
                },
                getSessionInfo: () => fetch('/api/auth/session', {
                  method: 'GET',
                  credentials: 'include',
                  cache: 'no-store',
                  headers: { Accept: 'application/json' },
                }).then((r) => r.json()),
              };
              const fn = new Function('__gptSetPlugin', ${JSON.stringify(plugin.customScript)});
              return await fn(window.__gptSetPlugin);
            })()
          `, 10_000);
          if (res && typeof res === 'object' && res.nextAction) {
            nextAction = res;
            scriptResult = res.message || `触发后续动作：${res.nextAction}`;
          } else {
            scriptResult = res !== undefined ? String(typeof res === 'object' ? JSON.stringify(res) : res) : '脚本执行成功';
          }
        } catch (err) {
          scriptResult = `脚本返回：${err.message}`;
        }
      }

      if (nextAction?.nextAction === 'download-latest-image') {
        const downloaded = await this.openLightboxAndDownload(win, envNumber, targetDir, null, report);
        const record = {
          id: randomUUID(),
          ok: true,
          pluginId: plugin?.id,
          pluginName: plugin?.name,
          environmentId: env.id,
          environmentIndex: envNumber,
          environmentName: env.name,
          prompt: scriptResult,
          filePath: downloaded.filePath,
          fileName: downloaded.fileName,
          fileSize: downloaded.fileSize,
          dataUrl: downloaded.dataUrl,
          completedAt: new Date().toISOString(),
        };
        this.history.unshift(record);
        this.history = this.history.slice(0, 24);
        return record;
      }

      if (nextAction?.nextAction === 'generate-image') {
        const genPrompt = enhanceImagePrompt(nextAction.prompt || prompt, autoEnhance);
        await this.inputAndSendPrompt(win, genPrompt, report);
        const cap = await this.waitForNewImage(win, 110_000, report);
        const downloaded = await this.openLightboxAndDownload(win, envNumber, targetDir, cap, report);
        const record = {
          id: randomUUID(),
          ok: true,
          pluginId: plugin?.id,
          pluginName: plugin?.name,
          environmentId: env.id,
          environmentIndex: envNumber,
          environmentName: env.name,
          prompt: genPrompt,
          filePath: downloaded.filePath,
          fileName: downloaded.fileName,
          fileSize: downloaded.fileSize,
          dataUrl: downloaded.dataUrl,
          completedAt: new Date().toISOString(),
        };
        this.history.unshift(record);
        this.history = this.history.slice(0, 24);
        return record;
      }

      await fs.mkdir(targetDir, { recursive: true });
      const snap = await this.captureWindowFrame(win);
      const fileName = `窗口${envNumber}-巡检快照-${Date.now()}.png`;
      const filePath = path.join(targetDir, fileName);
      const pngBytes = snap.image.toPNG();
      await fs.writeFile(filePath, pngBytes);
      const record = {
        id: randomUUID(),
        ok: true,
        pluginId: plugin?.id || 'session-inspector',
        pluginName: plugin?.name || '会话巡检',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        prompt: scriptResult || '窗口登录与页面状态正常',
        filePath,
        fileName,
        fileSize: pngBytes.length,
        dataUrl: `data:image/png;base64,${pngBytes.toString('base64')}`,
        completedAt: new Date().toISOString(),
      };
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      report(`✅ 巡检快照已保存：${fileName}`);
      return record;
    }

    const resolvedInputPrompt = resolvePromptTemplate(prompt || plugin?.defaultPrompt || '', {
      prompt,
      envIndex: envNumber,
      envName: env.name,
      envId: env.id,
    });

    // Plugin Type 2: Chat Broadcast (send text, wait for reply, capture snapshot)
    if (pluginType === 'chat-broadcast') {
      const textToSend = String(resolvedInputPrompt || '你好').trim();
      await this.inputAndSendPrompt(win, textToSend, report);
      const snap = await this.waitForTextReplyAndSnapshot(win, envNumber, targetDir, report);
      const record = {
        id: randomUUID(),
        ok: true,
        pluginId: plugin?.id || 'multi-chat-broadcast',
        pluginName: plugin?.name || '多窗口群发提问',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        prompt: snap.replyText ? `回复摘要：${snap.replyText}` : textToSend,
        filePath: snap.filePath,
        fileName: snap.fileName,
        fileSize: snap.fileSize,
        dataUrl: snap.dataUrl,
        completedAt: new Date().toISOString(),
      };
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      report(`✅ 已采集回复快照：${snap.fileName}`);
      return record;
    }

    // Plugin Type 3: Multi-Step Prompt Pipeline
    if (pluginType === 'prompt-pipeline') {
      const steps = String(resolvedInputPrompt || '')
        .split(/\r?\n---\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!steps.length) throw new Error('多步工作流至少需要包含一步提示词。');
      let lastCapture = null;
      for (let idx = 0; idx < steps.length; idx += 1) {
        const isLast = idx === steps.length - 1;
        const stepPrompt = isLast ? enhanceImagePrompt(steps[idx], autoEnhance) : steps[idx];
        report(`正在执行第 ${idx + 1}/${steps.length} 步：${stepPrompt}`);
        await this.inputAndSendPrompt(win, stepPrompt, report);
        if (!isLast) {
          await this.waitForTextReplyAndSnapshot(win, envNumber, targetDir, report);
        } else {
          lastCapture = await this.waitForNewImage(win, 110_000, report);
        }
      }
      const downloaded = await this.openLightboxAndDownload(win, envNumber, targetDir, lastCapture, report);
      const record = {
        id: randomUUID(),
        ok: true,
        pluginId: plugin?.id || 'prompt-pipeline',
        pluginName: plugin?.name || '多步提示词接力',
        environmentId: env.id,
        environmentIndex: envNumber,
        environmentName: env.name,
        prompt: `共 ${steps.length} 步流水线完成`,
        filePath: downloaded.filePath,
        fileName: downloaded.fileName,
        fileSize: downloaded.fileSize,
        dataUrl: downloaded.dataUrl,
        completedAt: new Date().toISOString(),
      };
      this.history.unshift(record);
      this.history = this.history.slice(0, 24);
      report(`✅ 流水线原图已下载：${downloaded.fileName}`);
      return record;
    }

    // Default Plugin Type: Multi-Window AI Image Gen & Lossless Download
    const effectivePrompt = enhanceImagePrompt(resolvedInputPrompt, autoEnhance);
    let lastCapture = null;

    if (mode !== 'download-only') {
      await this.inputAndSendPrompt(win, effectivePrompt, report);
      lastCapture = await this.waitForNewImage(win, 110_000, report);
    }

    const downloaded = await this.openLightboxAndDownload(win, envNumber, targetDir, lastCapture, report);
    const record = {
      id: randomUUID(),
      ok: true,
      pluginId: plugin?.id || 'multi-image-gen',
      pluginName: plugin?.name || '多窗口 AI 批量生图',
      environmentId: env.id,
      environmentIndex: envNumber,
      environmentName: env.name,
      prompt: effectivePrompt,
      filePath: downloaded.filePath,
      fileName: downloaded.fileName,
      fileSize: downloaded.fileSize,
      dataUrl: downloaded.dataUrl,
      completedAt: new Date().toISOString(),
    };
    this.history.unshift(record);
    this.history = this.history.slice(0, 24);
    report(`✅ 原图已下载：${downloaded.fileName}`);
    return record;
  }

  async runBatch({ pluginId = 'multi-image-gen', environmentIds = [], prompt = '', autoEnhance = true, downloadDir = '', mode = 'generate' }) {
    await this.reloadPlugins();
    let plugin = this.plugins.find((p) => p.id === pluginId) || this.plugins[0];
    if (plugin?.type === 'image-bridge' && mode !== 'disable-bridge' && !plugin.installed) {
      plugin = await this.setPluginInstalled(plugin.id, true);
    }
    if (plugin?.type === 'region-align' && mode !== 'clear-override' && !plugin.installed) {
      plugin = await this.setPluginInstalled(plugin.id, true);
    }
    if (plugin?.type === 'remote-auth' && !plugin.installed) {
      plugin = await this.setPluginInstalled(plugin.id, true);
    }
    if (downloadDir && String(downloadDir).trim()) {
      await this.setDownloadDir(downloadDir);
    }
    const allEnvs = this.getEnvironments();
    const targets = [];
    for (let i = 0; i < allEnvs.length; i += 1) {
      const env = allEnvs[i];
      if (environmentIds.includes(env.id) || environmentIds.includes(String(i + 1)) || environmentIds.includes(i + 1)) {
        targets.push({ env, envNumber: i + 1 });
      }
    }
    if (!targets.length) {
      throw new Error('请至少选择一个目标窗口编号。');
    }

    const oauthUrlLines = plugin?.type === 'oauth-callback'
      ? String(prompt || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
      : [];

    const results = [];
    for (let tIdx = 0; tIdx < targets.length; tIdx += 1) {
      const { env, envNumber } = targets[tIdx];
      const perEnvPrompt = plugin?.type === 'oauth-callback'
        ? (oauthUrlLines[tIdx] || oauthUrlLines[0] || '')
        : prompt;
      try {
        const res = await this.runForEnvironment(env, envNumber, {
          plugin,
          prompt: perEnvPrompt,
          autoEnhance,
          downloadDir: this.downloadDir,
          mode,
        });
        results.push(res);
      } catch (error) {
        this.emitProgress({
          environmentId: env.id,
          environmentIndex: envNumber,
          environmentName: env.name,
          status: `❌ 失败：${error.message}`,
          error: true,
        });
        results.push({
          ok: false,
          pluginId: plugin?.id,
          pluginName: plugin?.name,
          environmentId: env.id,
          environmentIndex: envNumber,
          environmentName: env.name,
          error: error.message,
          completedAt: new Date().toISOString(),
        });
      }
    }

    if (plugin?.type === 'token-export') {
      const validItems = results.filter((item) => item.ok && item.accessToken);
      let batchJsonPath = '';
      let batchTxtPath = '';
      if (validItems.length > 0) {
        await fs.mkdir(this.downloadDir, { recursive: true });
        const stamp = formatCompactTimestamp();
        const jsonFileName = `access-tokens-${stamp}.json`;
        const txtFileName = `access-tokens-${stamp}.txt`;
        batchJsonPath = path.join(this.downloadDir, jsonFileName);
        batchTxtPath = path.join(this.downloadDir, txtFileName);

        const jsonContent = JSON.stringify({
          exportedAt: new Date().toISOString(),
          totalSelected: targets.length,
          exportedCount: validItems.length,
          accounts: validItems.map((item) => ({
            index: item.environmentIndex,
            environmentId: item.environmentId,
            name: item.environmentName,
            email: item.email,
            userName: item.userName || undefined,
            userId: item.userId || undefined,
            expires: item.expires || undefined,
            accessToken: item.accessToken,
          })),
        }, null, 2);
        const txtContent = `${validItems.map((item) => item.accessToken).join('\n')}\n`;

        await fs.writeFile(batchJsonPath, jsonContent, { encoding: 'utf8', mode: 0o600 });
        await fs.writeFile(batchTxtPath, txtContent, { encoding: 'utf8', mode: 0o600 });
        const jsonByteLen = Buffer.byteLength(jsonContent, 'utf8');

        for (const item of validItems) {
          item.filePath = batchJsonPath;
          item.txtFilePath = batchTxtPath;
          item.fileName = jsonFileName;
          item.fileSize = jsonByteLen;
          this.history.unshift(item);
        }
        this.history = this.history.slice(0, 24);
      }

      return {
        downloadDir: this.downloadDir,
        batchJsonPath,
        batchTxtPath,
        exportedCount: validItems.length,
        results,
      };
    }

    if (plugin?.type === 'codex-auth-export') {
      const validItems = results.filter((item) => item.ok && item.authConfig);
      return {
        downloadDir: this.downloadDir,
        exportedCount: validItems.length,
        exportedFiles: validItems.map((item) => item.filePath).filter(Boolean),
        results,
      };
    }

    return {
      downloadDir: this.downloadDir,
      results,
    };
  }
}

module.exports = {
  ImagePluginManager,
  BUILTIN_PLUGINS,
  enhanceImagePrompt,
  safeFileName,
  maskTokenPreview,
  parseAuthSessionPayload,
  formatRfc3339Local,
  createCodexPkceRequest,
  parseCodexOAuthCallbackUrl,
  buildCodexAuthConfig,
  writeUniqueUtf8File,
  compileConsoleUserCode,
  buildConsoleEvalWrapper,
};
