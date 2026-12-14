const environmentList = document.querySelector('#environment-list');
const environmentEmpty = document.querySelector('#empty');
const remoteAccountsPage = document.querySelector('#remote-accounts-page');
const remotePageList = document.querySelector('#remote-page-list');
const remotePageEmpty = document.querySelector('#remote-page-empty');
const environmentDialog = document.querySelector('#environment-dialog');
const environmentForm = document.querySelector('#environment-form');
const pluginMarket = document.querySelector('#plugin-market');
const pluginCatalogList = document.querySelector('#plugin-catalog-list');
const pluginMarketSummary = document.querySelector('#plugin-market-summary');
const pluginMarketSearch = document.querySelector('#plugin-market-search');
const pluginWindowList = document.querySelector('#plugin-window-list');
const pluginNumberInput = document.querySelector('#plugin-number-input');
const pluginDownloadDirInput = document.querySelector('#plugin-download-dir');
const pluginPromptInput = document.querySelector('#plugin-prompt');
const pluginAutoEnhanceInput = document.querySelector('#plugin-auto-enhance');
const pluginProgressList = document.querySelector('#plugin-progress-list');
const pluginGallery = document.querySelector('#plugin-gallery');
const pluginResultSummary = document.querySelector('#plugin-result-summary');
const pluginDialog = document.querySelector('#plugin-dialog');
const pluginForm = document.querySelector('#plugin-form');
const pluginDocsDialog = document.querySelector('#plugin-docs-dialog');
const pluginSourcesDialog = document.querySelector('#plugin-sources-dialog');
const remoteLoginDialog = document.querySelector('#remote-login-dialog');
const archivedCountNode = document.querySelector('#archived-count');
const archivedDrawerBody = document.querySelector('#archived-drawer-body');
const keepPage = document.querySelector('#keep-page');
const mcpPage = document.querySelector('#mcp-page');
const mcpList = document.querySelector('#mcp-instance-list');
const mcpEmpty = document.querySelector('#mcp-empty');
const mcpDialog = document.querySelector('#mcp-dialog');
const mcpForm = document.querySelector('#mcp-form');
const notice = document.querySelector('#notice');
const environmentSearch = document.querySelector('#environment-search');

let environments = [];
let mcpInstances = [];
let filter = 'active';
let searchQuery = '';
let currentView = 'environments';
let editingEnvironmentId = null;
let editingMcpId = null;
const busyInstances = new Set();
let mcpRefreshInFlight = null;
let environmentRenderSignature = '';
let mcpRenderSignature = '';
let mcpOptionsSignature = '';

// 插件市场与工作台状态
let plugins = [];
let activePluginId = 'multi-image-gen';
let pluginMarketFilter = 'all';
let pluginSearchQuery = '';
let editingPluginId = null;
const selectedPluginEnvIds = new Set();
let openEnvironmentIds = new Set();
let pluginGalleryItems = [];
const pluginLiveProgress = new Map();
let pluginRunning = false;
let regionAlignConfig = null;
let remoteAuthConfig = null;
let remoteAccounts = [];
let remoteAccountSearch = '';
let remoteQuickSearch = '';
let remoteAuthStatusText = '未连接';
let pluginStoreInfo = null;

// JS 控制台运行器状态（仿网页端 DevTools Console）
const consoleOutputStream = document.querySelector('#console-output-stream');
const consoleCodeInput = document.querySelector('#console-code-input');
const consoleEnterToRunInput = document.querySelector('#console-enter-to-run');
const consoleFilterInput = document.querySelector('#console-filter-input');
const consoleSnippetSelect = document.querySelector('#console-snippet-select');
const consoleRunStatus = document.querySelector('#console-run-status');
let consoleEntries = [];
let consoleLevelFilter = 'all';
let consoleTextFilter = '';
let lastConsoleReturnText = '';
let consoleCommandHistory = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('gptSet.consoleHistory') || '[]');
    return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string').slice(-60) : [];
  } catch {
    return [];
  }
})();
let consoleHistoryCursor = -1;
let consoleDraftBeforeHistory = '';

const BIZ_PROMO_SCRIPT = `;(async () => {
  const CONFIG = {
    seats: 5,
    interval: 'month',          // 'month' | 'year'
    promo: 'team-1-month-free',
    enableLink: true,           // 开启 Stripe Link 付款方式 (supports_saved_payment_link)
    country: 'GB',              // 'GB'(英区GBP) / 'DE'(欧区EUR) 结账页显示独立 Link 付款方式；设为 null 跟随账号原地区
    currency: null,             // null = 按国家自动匹配货币；也可手动设 'GBP' / 'EUR' / 'USD'
    uiMode: 'hosted',           // 'hosted' = pay.openai.com 长链接 | 'custom' = 站内 /checkout 页面
    copyLink: true,
    openCheckout: true
  };
  const FX = {
    US: 'USD', JP: 'JPY', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', CH: 'CHF',
    SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', TR: 'TRY',
    IL: 'ILS', AE: 'AED', SA: 'SAR', ZA: 'ZAR', IN: 'INR', KR: 'KRW', SG: 'SGD',
    HK: 'HKD', TW: 'TWD', TH: 'THB', MY: 'MYR', ID: 'IDR', PH: 'PHP', VN: 'VND',
    BR: 'BRL', MX: 'MXN', AR: 'ARS', CL: 'CLP', CO: 'COP', CN: 'CNY',
    DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR', PT: 'EUR',
    AT: 'EUR', BE: 'EUR', FI: 'EUR', GR: 'EUR', LU: 'EUR', SK: 'EUR', SI: 'EUR',
    EE: 'EUR', LV: 'EUR', LT: 'EUR', MT: 'EUR', CY: 'EUR', HR: 'EUR'
  };
  const log = function () { console.log.apply(console, ['[biz-promo]'].concat([].slice.call(arguments))); };
  const bad = function (m, x) { console.error('[biz-promo] ' + m, x || ''); };
  const pickLink = function (d) {
    const raw = d.url || d.stripe_hosted_url || d.checkout_url || d.hosted_checkout_url || '';
    let link = String(raw || '');
    if (!link && d.checkout_session_id) {
      const id = String(d.checkout_session_id);
      link = /^cs_/.test(id)
        ? 'https://pay.openai.com/c/pay/' + id
        : location.origin + '/checkout/openai_llc/' + id;
    }
    if (link && link.charAt(0) === '/') link = location.origin + link;
    return link;
  };
  const copyText = async function (text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    return false;
  };
  try {
    const sess = await (await fetch('/api/auth/session', { credentials: 'include' })).json();
    if (!sess || !sess.accessToken) { bad('Not logged in. Open chatgpt.com and sign in first.'); return null; }
    const H = {
      Authorization: 'Bearer ' + sess.accessToken,
      'ChatGPT-Account-Id': (sess.account && sess.account.id) || ''
    };
    const api = function (p, opt) {
      opt = opt || {};
      return fetch(p, {
        credentials: 'include',
        method: opt.method || 'GET',
        headers: Object.assign({}, H, opt.headers || {}),
        body: opt.body
      });
    };
    const me = await (await api('/backend-api/me')).json();
    const who = String(me.name || (me.email || '').split('@')[0] || 'My').trim();
    const accountCountry = String(me.country || 'US').toUpperCase();
    const accountCurrency = FX[accountCountry] || 'USD';
    let country = String(CONFIG.country || accountCountry).toUpperCase();
    let currency = CONFIG.currency || FX[country] || 'USD';

    const cc = await (await api('/backend-api/promo_campaign/check_coupon?coupon=' +
      encodeURIComponent(CONFIG.promo) + '&is_coupon_from_query_param=false')).json();
    if (cc.state !== 'eligible') { bad('This account is not eligible for the promo. Stopped.', cc); return cc; }
    log('account=' + who + ' accountCountry=' + accountCountry + ' targetBilling=' + country + '/' + currency + ' linkPay=' + Boolean(CONFIG.enableLink) + ' coupon=eligible');

    const buildBody = function (ctry, curr, withLinkFlag) {
      const b = {
        entry_point: 'pricing_page',
        plan_name: 'chatgptteamplan',
        team_plan_data: {
          workspace_name: who + ' workspace',
          price_interval: CONFIG.interval,
          seat_quantity: Math.max(2, Number(CONFIG.seats) || 5)
        },
        promo_campaign: { promo_campaign_id: CONFIG.promo, is_coupon_from_query_param: false },
        billing_details: { country: ctry, currency: curr },
        checkout_ui_mode: CONFIG.uiMode === 'hosted' ? 'hosted' : 'custom',
        checkout_source: 'chatgpt_web_merged',
        cancel_url: location.origin + '/?cta_tab=business&highlight_plan=team#pricing',
        purchase_attempt_id: crypto.randomUUID()
      };
      if (withLinkFlag) {
        b.supports_saved_payment_link = true;
      }
      if (b.checkout_ui_mode === 'custom') {
        b.checkout_appearance = 'light';
      }
      return b;
    };

    const postCheckout = async function (b) {
      const r = await api('/backend-api/payments/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(b)
      });
      const json = await r.json().catch(function () { return {}; });
      return { res: r, d: json, body: b };
    };

    let attempt = await postCheckout(buildBody(country, currency, Boolean(CONFIG.enableLink)));
    if (!attempt.res.ok && (country !== accountCountry || currency !== accountCurrency)) {
      const errStr = JSON.stringify(attempt.d.detail || attempt.d.error || attempt.d || '');
      if (/country|currency/i.test(errStr)) {
        log('Billing region locked to account country, retrying with ' + accountCountry + '/' + accountCurrency + ' + Link enabled…');
        country = accountCountry;
        currency = accountCurrency;
        attempt = await postCheckout(buildBody(country, currency, Boolean(CONFIG.enableLink)));
      }
    }
    if (!attempt.res.ok && CONFIG.enableLink && attempt.body.checkout_ui_mode === 'hosted') {
      const errStr = JSON.stringify(attempt.d.detail || attempt.d.error || attempt.d || '');
      if (/supports_saved_payment_link|extra_forbidden|unprocessable/i.test(errStr)) {
        log('Retrying hosted checkout without extra Link flag (keeping Link-supported region ' + country + '/' + currency + ')…');
        attempt = await postCheckout(buildBody(country, currency, false));
      }
    }

    const { res, d, body } = attempt;
    if (!res.ok) {
      const msg = JSON.stringify(d.detail || d.error || d || '');
      if (msg.indexOf('Billing country') >= 0) bad('Billing country mismatch. Set CONFIG.country = null (account country=' + accountCountry + ')');
      else if (msg.indexOf('minimum of 2 seats') >= 0) bad('At least 2 seats required.');
      else bad('Checkout failed ' + res.status, msg.slice(0, 300));
      return d;
    }
    const link = pickLink(d);
    const promoOk = !!d.promo_campaign;
    console.table([{
      session: d.checkout_session_id,
      mode: d.checkout_ui_mode || body.checkout_ui_mode,
      link_pay: Boolean(CONFIG.enableLink),
      promo: promoOk ? (d.promo_campaign.promo_campaign_id || 'applied') : 'NOT APPLIED',
      seats: body.team_plan_data.seat_quantity,
      interval: CONFIG.interval,
      billing: country + '/' + currency,
      manual_approval: d.requires_manual_approval,
      link_chars: link.length
    }]);
    log('LINK: ' + link);
    if (CONFIG.copyLink && link) {
      const ok = await copyText(link);
      log(ok ? 'link copied to clipboard' : 'clipboard blocked - copy the LINK line above manually');
    }
    if (!promoOk) { bad('Server dropped the promo (promo_campaign is null). Account/region not eligible for this entry point.'); return d; }
    log('OK. Checkout should show Link payment method + total due today = 0.');
    if (CONFIG.openCheckout && link) setTimeout(function () { location.href = link; }, 180);
    return link;
  } catch (e) {
    bad('Script error: ' + ((e && e.message) || e), e);
    throw e;
  }
})();`;

const CONSOLE_SNIPPETS = {
  'goto-url': 'const targetUrl = "https://www.baidu.com";\nconsole.log("正在跳转到自定义网址:", targetUrl);\ntypeof goto === "function" ? goto(targetUrl) : (setTimeout(() => { location.href = targetUrl; }, 50), `已触发跳转: ${targetUrl}`)',
  'biz-promo': BIZ_PROMO_SCRIPT,
  'page-info': "console.log('当前标题:', document.title);\n({\n  title: document.title,\n  url: location.href,\n  readyState: document.readyState,\n  messages: $$('[data-message-author-role]').length,\n  images: $$('img').length\n})",
  'auth-session': "const res = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });\nconst data = await res.json();\nconsole.log('登录账号:', data?.user?.email || '未登录');\ndata",
  'chat-messages': "$$('[data-message-author-role]').map((el, idx) => ({\n  index: idx + 1,\n  role: el.getAttribute('data-message-author-role'),\n  preview: (el.innerText || '').trim().slice(0, 120)\n}))",
  'generated-images': "$$('img')\n  .filter((img) => Math.max(img.naturalWidth || 0, img.width || 0) >= 380)\n  .map((img, idx) => ({\n    index: idx + 1,\n    size: `${img.naturalWidth}x${img.naturalHeight}`,\n    src: img.currentSrc || img.src\n  }))",
  'storage-keys': "console.log('非 HttpOnly Cookie:', document.cookie || '(空)');\nObject.fromEntries(\n  Object.keys(localStorage).slice(0, 25).map((k) => [k, String(localStorage.getItem(k)).slice(0, 80)])\n)",
  'fill-composer': "const box = $('#prompt-textarea') || $('[contenteditable=\"true\"]') || $('textarea');\nif (!box) throw new Error('未找到当前页面的对话输入框');\nbox.focus();\ndocument.execCommand('selectAll', false, null);\ndocument.execCommand('insertText', false, '你好！这是通过 JS 控制台插件注入的测试消息。');\n'已成功填入输入框'",
};

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

const formatTime = (value) => {
  if (!value) return '从未打开';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未知';
  return dateTimeFormatter.format(date);
};

const formatBytes = (bytes) => {
  const num = Number(bytes) || 0;
  if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  if (num >= 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${num} B`;
};

function escapeHtml(value) {
  const node = document.createElement('span');
  node.textContent = String(value ?? '');
  return node.innerHTML;
}

function errorText(error, fallback = '操作失败。') {
  return error?.message || String(error || fallback);
}

function message(text, error = false) {
  notice.textContent = String(text || '');
  notice.classList.toggle('error', error);
}

function environmentField(name) {
  return environmentForm.elements.namedItem(name);
}

function mcpField(name) {
  return mcpForm.elements.namedItem(name);
}

function pluginField(name) {
  return pluginForm?.elements.namedItem(name);
}

function getMcpInstance(id) {
  return mcpInstances.find((item) => String(item.id) === String(id));
}

function getActivePlugin() {
  return plugins.find((p) => p.id === activePluginId) || plugins.find((p) => p.installed) || plugins[0] || null;
}

function mcpEndpoint(instance) {
  return instance.endpoint || `http://127.0.0.1:${instance.port}/mcp`;
}

function tunnelAddress(instance) {
  return instance.tunnel?.publicAddress || instance.publicAddress || '';
}

function logText(logs, emptyText) {
  if (Array.isArray(logs)) return logs.length ? logs.join('\n') : emptyText;
  return logs ? String(logs) : emptyText;
}

function syncNumberInputFromSelection() {
  if (!pluginNumberInput) return;
  const numbers = [];
  environments.forEach((env, index) => {
    if (selectedPluginEnvIds.has(env.id)) numbers.push(index + 1);
  });
  pluginNumberInput.value = numbers.join(', ');
}

function renderPluginCatalog() {
  if (!pluginCatalogList) return;
  const installedCount = plugins.filter((p) => p.installed).length;
  const updateCount = plugins.filter((p) => p.installed && p.hasUpdate).length;
  if (pluginMarketSummary) {
    const storeSuffix = updateCount > 0
      ? ` · ⬆ ${updateCount} 个可更新`
      : pluginStoreInfo?.remoteCount
        ? ` · ☁️ 在线源收录 ${pluginStoreInfo.remoteCount} 个`
        : ' · 支持在线商店与自建导入';
    pluginMarketSummary.textContent = `已装 ${installedCount} / 共 ${plugins.length} 个插件${storeSuffix}`;
  }

  document.querySelectorAll('.plugin-filter-btn').forEach((btn) => {
    const f = btn.dataset.pluginFilter;
    btn.classList.toggle('active', f === pluginMarketFilter);
    if (f === 'all') btn.textContent = `全部 (${plugins.length})`;
    else if (f === 'installed') btn.textContent = `已安装 (${installedCount}${updateCount ? ` · ⬆${updateCount}` : ''})`;
    else if (f === 'market') btn.textContent = `☁️ 商店/未装 (${plugins.length - installedCount})`;
  });

  const q = pluginSearchQuery.trim().toLocaleLowerCase();
  const filtered = plugins.filter((plugin) => {
    if (pluginMarketFilter === 'installed' && !plugin.installed) return false;
    if (pluginMarketFilter === 'market' && plugin.installed) return false;
    if (!q) return true;
    return [plugin.name, plugin.category, plugin.description, plugin.author, plugin.storeName]
      .some((v) => String(v || '').toLocaleLowerCase().includes(q));
  });

  if (!filtered.length) {
    pluginCatalogList.innerHTML = '<div class="plugin-gallery-empty">没有匹配的插件，可点击顶部「🔄 刷新商店」同步在线插件源，或「🔗 插件源」添加第三方商店。</div>';
    return;
  }

  const currentPlugin = getActivePlugin();
  pluginCatalogList.innerHTML = filtered.map((plugin) => {
    const isSelected = currentPlugin?.id === plugin.id;
    const isCloudUninstalled = !plugin.installed && plugin.remoteAvailable && plugin.localInstalled === false;
    const originLabel = plugin.builtin
      ? '官方内置'
      : plugin.fromStore
        ? `☁️ ${plugin.storeName || '在线商店'}`
        : '本地自建';

    const statusBadgeClass = plugin.hasUpdate
      ? 'plugin-badge update-avail'
      : plugin.installed
        ? 'plugin-badge'
        : isCloudUninstalled
          ? 'plugin-badge store-cloud'
          : 'plugin-badge uninstalled';

    const statusBadgeText = plugin.hasUpdate
      ? `⬆ 可更新 v${escapeHtml(plugin.remoteVersion)} (当前 v${escapeHtml(plugin.version)})`
      : plugin.installed
        ? `已安装 · v${escapeHtml(plugin.version)}`
        : isCloudUninstalled
          ? `☁️ 云端可下载 · v${escapeHtml(plugin.version)}`
          : `未启用 · v${escapeHtml(plugin.version)}`;

    return `
      <article class="plugin-card${isSelected ? ' active' : ''}" data-select-plugin="${escapeHtml(plugin.id)}">
        <div class="plugin-card-top">
          <span class="${statusBadgeClass}">${statusBadgeText}</span>
          <span class="plugin-tag${plugin.fromStore ? ' store-origin' : ''}">${escapeHtml(plugin.category)} · ${escapeHtml(originLabel)}</span>
        </div>
        <h3>${escapeHtml(plugin.icon || '🧩')} ${escapeHtml(plugin.name)}</h3>
        <p>${escapeHtml(plugin.description)}</p>
        <div class="plugin-card-actions">
          ${plugin.installed
            ? `${plugin.hasUpdate ? `<button type="button" class="primary small" data-plugin-action="update-store" data-id="${escapeHtml(plugin.id)}">⬆ 更新 v${escapeHtml(plugin.remoteVersion)}</button>` : `<button type="button" class="primary small" data-plugin-action="open" data-id="${escapeHtml(plugin.id)}">${isSelected ? '当前工作台' : '打开工作台'}</button>`}
               <button type="button" class="secondary small" data-plugin-action="edit" data-id="${escapeHtml(plugin.id)}">编辑</button>
               <button type="button" class="secondary small" data-plugin-action="export" data-id="${escapeHtml(plugin.id)}">导出</button>
               <button type="button" class="secondary small danger" data-plugin-action="uninstall" data-id="${escapeHtml(plugin.id)}">${plugin.builtin ? '停用' : '卸载'}</button>`
            : isCloudUninstalled
              ? `<button type="button" class="primary small" data-plugin-action="install-store" data-id="${escapeHtml(plugin.id)}">⬇ 下载安装</button>`
              : `<button type="button" class="primary small" data-plugin-action="install" data-id="${escapeHtml(plugin.id)}">＋ 安装启用</button>
                 <button type="button" class="secondary small" data-plugin-action="export" data-id="${escapeHtml(plugin.id)}">导出</button>`
          }
        </div>
      </article>
    `;
  }).join('');
}

function updateWorkbenchHeaderForPlugin(plugin, { syncPrompt = false } = {}) {
  if (!plugin) return;
  const titleEl = document.querySelector('#workbench-plugin-title');
  const badgeEl = document.querySelector('#workbench-plugin-badge');
  const descEl = document.querySelector('#workbench-plugin-desc');
  const dirLabel = document.querySelector('#workbench-dir-label');
  const promptSection = document.querySelector('#workbench-prompt-section');
  const promptLabel = document.querySelector('#workbench-prompt-label');
  const enhanceWrap = document.querySelector('#workbench-enhance-wrap');
  const runGenBtn = document.querySelector('#plugin-run-generate');
  const runDlBtn = document.querySelector('#plugin-run-download-only');
  const copyAllTokensBtn = document.querySelector('#plugin-copy-all-tokens');
  const copyAllJsonBtn = document.querySelector('#plugin-copy-all-json');

  if (titleEl) titleEl.textContent = `${plugin.icon || '🧩'} ${plugin.name}`;
  if (badgeEl) {
    badgeEl.textContent = `${plugin.installed ? '已启用' : '未安装'} · v${plugin.version} · ${plugin.category}`;
    badgeEl.classList.toggle('uninstalled', !plugin.installed);
  }
  if (descEl) descEl.textContent = plugin.description;

  const openBridgeExtBtn = document.querySelector('#workbench-open-bridge-ext');
  const dirSection = document.querySelector('#workbench-dir-section');
  const localMcpSection = document.querySelector('#workbench-local-mcp-section');
  const regionSection = document.querySelector('#workbench-region-section');
  const remoteAuthSection = document.querySelector('#workbench-remote-auth-section');
  const consoleSection = document.querySelector('#workbench-console-section');
  const oauthSection = document.querySelector('#workbench-oauth-section');
  const gallerySection = document.querySelector('#workbench-gallery-section');

  const isLocalMcp = plugin.type === 'local-mcp';
  const isJsConsole = plugin.type === 'js-console';
  const isOAuthCallback = plugin.type === 'oauth-callback';
  const isImageBridge = plugin.type === 'image-bridge';
  const isRegionAlign = plugin.type === 'region-align';
  const isRemoteAuth = plugin.type === 'remote-auth';
  const isCodexAuth = plugin.type === 'codex-auth-export';
  const isTokenExport = plugin.type === 'token-export' || isCodexAuth;
  const isInspect = plugin.type === 'session-inspect' || plugin.type === 'custom-script';
  const isChat = plugin.type === 'chat-broadcast';
  const isPipeline = plugin.type === 'prompt-pipeline';

  if (openBridgeExtBtn) openBridgeExtBtn.hidden = !isImageBridge;
  if (localMcpSection) localMcpSection.hidden = !isLocalMcp;
  if (consoleSection) consoleSection.hidden = !isJsConsole;
  if (oauthSection) oauthSection.hidden = !isOAuthCallback;
  if (regionSection) regionSection.hidden = !isRegionAlign;
  if (remoteAuthSection) remoteAuthSection.hidden = !isRemoteAuth;
  if (dirSection) dirSection.hidden = isLocalMcp || isJsConsole || isOAuthCallback || isRegionAlign || isRemoteAuth;
  if (gallerySection) gallerySection.hidden = isLocalMcp || isJsConsole;

  if (isLocalMcp) {
    renderLocalMcpPluginStatus();
    if (promptSection) promptSection.hidden = true;
    return;
  }

  if (isRegionAlign) {
    renderRegionAlignForm();
  }
  if (isRemoteAuth) {
    renderRemoteAuthForm();
    renderRemoteAccountLists();
  }

  if (isOAuthCallback) {
    if (promptSection) promptSection.hidden = true;
    return;
  }

  if (isJsConsole) {
    if (promptSection) promptSection.hidden = true;
    if (syncPrompt && consoleCodeInput && !consoleCodeInput.value.trim()) {
      const seed = plugin.customScript || plugin.defaultPrompt || '';
      if (seed) consoleCodeInput.value = seed;
    }
    renderConsoleOutput();
    return;
  }

  if (dirLabel) {
    if (isCodexAuth) {
      dirLabel.textContent = '2. 导出文件保存目录（每个账号独立生成 codex-auth-*.json，不覆盖已有文件）';
    } else if (isTokenExport) {
      dirLabel.textContent = '2. 导出文件保存目录（自动生成含 "accessToken" 的 JSON 与纯文本 TXT）';
    } else if (isImageBridge) {
      dirLabel.textContent = '2. 捕获图片同步归档目录（自动将选中环境 MCP 收件箱 .chatgpt-image-inbox 图片复制到此目录）';
    } else {
      dirLabel.textContent = '2. 自定义图片/结果下载地址（保存目录）';
    }
  }
  if (promptSection) promptSection.hidden = false;
  if (pluginPromptInput) pluginPromptInput.hidden = isTokenExport || isImageBridge || isRegionAlign || isRemoteAuth;
  if (enhanceWrap) enhanceWrap.hidden = isInspect || isChat || isTokenExport || isImageBridge || isRegionAlign || isRemoteAuth;
  if (runDlBtn) {
    runDlBtn.hidden = isInspect || isChat;
    runDlBtn.textContent = isTokenExport
      ? '⚡ 仅静默提取（不自动打开未登录窗口）'
      : isImageBridge
        ? '🔌 从选中环境卸载停用桥接扩展'
        : isRegionAlign
          ? '🔌 解除选中窗口动态时区覆盖'
          : isRemoteAuth
            ? '⬇ 批量从远端拉取更新选中已关联环境'
            : '⬇ 仅从选中窗口下载当前最新原图';
  }
  if (copyAllTokensBtn) copyAllTokensBtn.hidden = !isTokenExport || isCodexAuth;
  if (copyAllJsonBtn) {
    copyAllJsonBtn.hidden = !isTokenExport;
    copyAllJsonBtn.textContent = isCodexAuth ? '{ } 复制全部 Codex JSON' : '{ } 复制全部 JSON';
  }

  if (promptLabel) {
    if (isCodexAuth) promptLabel.textContent = '3. 一键批量生成 Codex 认证文件（后台静默读取所选账号会话，无需逐个打开窗口）';
    else if (isTokenExport) promptLabel.textContent = '3. 一键批量提取与导出（自动读取所选账号的 /api/auth/session 并保存文件）';
    else if (isImageBridge) promptLabel.textContent = '3. 图片桥接扩展注入与 MCP 收件箱同步（按所选环境启用/卸载扩展并拉取已捕获原图）';
    else if (isRegionAlign) promptLabel.textContent = '3. 批量检测出口 IP 并对齐时区（无需打开窗口即可通过环境代理识别时区，已打开窗口将实时热更新）';
    else if (isRemoteAuth) promptLabel.textContent = '3. 批量同步选中本地环境与远端服务器（可先上传登录好的本地环境，或批量拉取更新）';
    else if (isInspect) promptLabel.textContent = '3. 巡检备注 / 脚本执行（无需输入提示词，直接点击下方按钮执行）';
    else if (isChat) promptLabel.textContent = '3. 输入要群发到各窗口的提问文本';
    else if (isPipeline) promptLabel.textContent = '3. 输入多步接力提示词（使用 --- 分隔每一步，最后一步自动触发原图下载）';
    else promptLabel.textContent = '3. 输入发送文本（生图提示词，支持发送到任意勾选编号窗口）';
  }

  if (runGenBtn) {
    if (isCodexAuth) runGenBtn.textContent = '🔐 一键生成选中账号的 Codex 认证文件';
    else if (isTokenExport) runGenBtn.textContent = '🔑 一键导出选中账号的 accessToken';
    else if (isImageBridge) runGenBtn.textContent = '🌉 为选中环境启用桥接扩展并同步收件箱图片';
    else if (isRegionAlign) runGenBtn.textContent = '🌐 立即识别选中环境出口 IP 并对齐时区';
    else if (isRemoteAuth) runGenBtn.textContent = '☁️ 批量上传选中本地环境 Cookie 到远端';
    else if (isInspect) runGenBtn.textContent = '🔍 立即巡检选中窗口并采集状态快照';
    else if (isChat) runGenBtn.textContent = '🚀 群发文本到选中窗口并采集回复快照';
    else if (isPipeline) runGenBtn.textContent = '🚀 启动多步接力工作流并自动下载原图';
    else runGenBtn.textContent = '🚀 发送到选中窗口并自动下载原图';
  }

  if (syncPrompt && pluginPromptInput) {
    pluginPromptInput.value = plugin.defaultPrompt || '';
    if (pluginAutoEnhanceInput) pluginAutoEnhanceInput.checked = plugin.autoEnhance !== false;
  }
}

function renderPluginWorkbench({ syncPrompt = false } = {}) {
  if (!pluginMarket) return;
  renderPluginCatalog();
  const activePlugin = getActivePlugin();
  if (activePlugin) {
    activePluginId = activePlugin.id;
    updateWorkbenchHeaderForPlugin(activePlugin, { syncPrompt });
  }

  const archivedEnvs = environments.filter((env) => Boolean(env.archived));
  if (archivedCountNode) archivedCountNode.textContent = String(archivedEnvs.length);
  if (archivedDrawerBody) {
    archivedDrawerBody.innerHTML = archivedEnvs.length
      ? archivedEnvs.map((env) => `
          <div class="archived-mini-card">
            <div style="min-width:0;flex:1;">
              <strong title="${escapeHtml(env.name)}">${escapeHtml(env.name)}</strong>
              <small>${escapeHtml(formatTime(env.lastOpenedAt))}</small>
            </div>
            <div style="display:flex;gap:6px;">
              <button type="button" class="secondary small" data-action="archive" data-id="${escapeHtml(env.id)}">恢复</button>
              <button type="button" class="secondary small danger" data-action="delete" data-id="${escapeHtml(env.id)}">删除</button>
            </div>
          </div>
        `).join('')
      : '<p class="muted-text">当前没有已归档环境。</p>';
  }

  if (selectedPluginEnvIds.size === 0 && environments.length > 0 && !pluginNumberInput?.dataset.touched) {
    const opened = environments.filter((env) => openEnvironmentIds.has(env.id));
    if (opened.length) opened.forEach((env) => selectedPluginEnvIds.add(env.id));
    else selectedPluginEnvIds.add(environments[0].id);
    syncNumberInputFromSelection();
  }

  if (pluginWindowList) {
    pluginWindowList.innerHTML = environments.length
      ? environments.map((env, idx) => {
          const num = idx + 1;
          const isSelected = selectedPluginEnvIds.has(env.id);
          const isOpen = openEnvironmentIds.has(env.id);
          return `
            <label class="window-chip${isSelected ? ' selected' : ''}" data-env-id="${escapeHtml(env.id)}">
              <input type="checkbox" data-plugin-env-id="${escapeHtml(env.id)}" ${isSelected ? 'checked' : ''} />
              <div class="window-chip-info">
                <div class="window-chip-title">
                  <span class="env-index-badge">#${num}</span>
                  <span class="window-chip-name" title="${escapeHtml(env.name)}">${escapeHtml(env.name)}</span>
                </div>
                <div class="window-chip-state${isOpen ? ' open' : ''}">
                  ${activePlugin?.type === 'image-bridge'
                    ? (env.imageBridgeEnabled === false || !activePlugin.installed
                      ? '⚪ 桥接已停用'
                      : isOpen
                        ? '🟢 已打开窗口 · 桥接已注入'
                        : '🟢 桥接已启用（打开环境自动挂载）')
                    : activePlugin?.type === 'region-align'
                      ? `${env.lastRegionInfo?.countryCode ? `🟢 ${escapeHtml(env.lastRegionInfo.countryCode)} · ` : (isOpen ? '🟢 ' : '⚪ ')}${escapeHtml(env.timezone || 'Asia/Shanghai')} (${escapeHtml(env.locale || 'zh-CN')})`
                      : activePlugin?.type === 'remote-auth'
                        ? (env.remoteAccountId
                          ? `☁️ 已关联远端 · 同步于 ${escapeHtml(formatTime(env.remoteSyncedAt))}`
                          : '⚪ 未关联远端（点击上传即可存入云端）')
                        : activePlugin?.type === 'js-console'
                      ? (isOpen ? '🟢 已打开 · 可即时执行 JS' : '⚪ 未打开（运行时自动打开）')
                      : isOpen
                        ? '🟢 已打开窗口'
                        : (activePlugin?.type === 'token-export' || activePlugin?.type === 'codex-auth-export')
                          ? '⚪ 未打开（优先静默提取）'
                          : '⚪ 未打开（执行时自动打开）'}
                </div>
              </div>
            </label>
          `;
        }).join('')
      : '<p class="muted-text">还没有浏览器环境，请先点击右上角「+ 新建环境」。</p>';
  }

  renderPluginGallery();
}

function renderPluginProgress() {
  if (!pluginProgressList) return;
  if (pluginLiveProgress.size === 0) {
    pluginProgressList.hidden = true;
    pluginProgressList.innerHTML = '';
    return;
  }
  pluginProgressList.hidden = false;
  pluginProgressList.innerHTML = [...pluginLiveProgress.values()].map((item) => `
    <div class="progress-item${item.error ? ' error' : ''}">
      <span><strong>#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong></span>
      <span>${escapeHtml(item.status)}</span>
    </div>
  `).join('');
}

function renderPluginGallery() {
  if (!pluginGallery) return;
  if (!pluginGalleryItems.length) {
    pluginGallery.innerHTML = '<div class="plugin-gallery-empty">在左侧插件市场选择插件、勾选目标窗口编号并点击执行，返回的原图与结果将展示在此处。</div>';
    return;
  }
  pluginGallery.innerHTML = pluginGalleryItems.map((item) => {
    if (!item.ok) {
      return `
        <article class="gallery-card">
          <div class="gallery-meta">
            <strong>#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
            <p class="inline-error">执行失败：${escapeHtml(item.error || '未知错误')}</p>
          </div>
        </article>
      `;
    }
    if (item.kind === 'region-align') {
      const badgeClass = item.cleared ? 'plugin-badge uninstalled' : 'plugin-badge';
      const badgeText = item.cleared ? '已解除覆盖' : '时区已对齐';
      const regionTag = item.cleared
        ? '默认'
        : [item.countryCode, item.city].filter(Boolean).join(' · ') || `${item.latencyMs || 0}ms`;
      return `
        <article class="gallery-card token-card">
          <div class="token-card-head">
            <span class="${badgeClass}">${escapeHtml(badgeText)}</span>
            <span class="plugin-tag">${escapeHtml(regionTag)}</span>
          </div>
          <div class="gallery-meta">
            <strong title="#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}">#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
            <div>代理通道：<code>${escapeHtml(item.proxy || '跟随系统')}</code></div>
            ${item.cleared ? '' : `<div>出口 IP：<code>${escapeHtml(item.ip || '未知')}</code>${item.apiHost ? ` · 接口 ${escapeHtml(item.apiHost)} (${escapeHtml(String(item.latencyMs || 0))}ms)` : ''}</div>`}
            <div>生效区域：<code>${escapeHtml(item.timezone || 'Asia/Shanghai')}</code> · <code>${escapeHtml(item.locale || 'zh-CN')}</code></div>
            ${item.verifiedInWindow ? `<div>窗口内核实测：<code>${escapeHtml(item.verifiedInWindow)}</code> ✅</div>` : ''}
          </div>
        </article>
      `;
    }
    if (item.kind === 'remote-auth') {
      const actionLabel = item.action === 'pull'
        ? '已拉取登录态'
        : item.action === 'updated'
          ? '已更新远端'
          : '已上传建档';
      return `
        <article class="gallery-card token-card">
          <div class="token-card-head">
            <span class="plugin-badge store-cloud">${escapeHtml(actionLabel)}</span>
            <span class="plugin-tag">${escapeHtml(String(item.cookieCount || 0))} 条 Cookie</span>
          </div>
          <div class="gallery-meta">
            <strong title="#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}">#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
            <div>远端账号 ID：<code>${escapeHtml(item.remoteAccountId || '—')}</code></div>
            <div>凭证状态：${item.hasSessionToken ? '✅ 含 SessionToken 与完整 Cookie' : '🍪 完整 Cookie 包'}</div>
            <div>详情：${escapeHtml(item.prompt || '')}</div>
          </div>
        </article>
      `;
    }
    if (item.kind === 'js-console') {
      const statusBadge = item.isError ? 'plugin-badge uninstalled' : 'plugin-badge';
      return `
        <article class="gallery-card token-card">
          <div class="token-card-head">
            <span class="${statusBadge}">${item.isError ? '执行异常' : 'JS 已执行'}</span>
            <span class="plugin-tag">${escapeHtml(String(item.durationMs || 0))}ms</span>
          </div>
          <div class="gallery-meta">
            <strong title="#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}">#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
            <div>代码：<code>${escapeHtml(String(item.code || '').slice(0, 80))}</code></div>
            <div class="token-preview-box">
              <code>${escapeHtml(item.isError ? item.errorText : String(item.resultText ?? 'undefined'))}</code>
            </div>
          </div>
        </article>
      `;
    }
    if (item.kind === 'image-bridge') {
      const badgeClass = item.bridgeEnabled ? 'plugin-badge' : 'plugin-badge uninstalled';
      const badgeText = item.bridgeEnabled ? '桥接已启用' : '桥接已停用';
      const mcpBadge = `${item.mcpName || '未绑定 MCP'}${item.mcpRunning ? ' · 运行中' : ''}`;
      return `
        <article class="gallery-card token-card">
          ${item.dataUrl ? `
            <div class="gallery-thumb-wrap">
              <img src="${escapeHtml(item.dataUrl)}" alt="${escapeHtml(item.fileName)}" data-gallery-action="open-file" data-path="${escapeHtml(item.filePath)}" title="点击查看已捕获原图" />
            </div>
          ` : ''}
          <div class="token-card-head">
            <span class="${badgeClass}">${escapeHtml(badgeText)}</span>
            <span class="plugin-tag">${escapeHtml(mcpBadge)}</span>
          </div>
          <div class="gallery-meta">
            <strong title="#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}">#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
            <div>收件箱图片：共 ${escapeHtml(String(item.capturedCount || 0))} 张${item.syncedCount ? `（本次同步 ${escapeHtml(String(item.syncedCount))} 张）` : ''}</div>
            <div>捕获端点：<code>${escapeHtml(item.captureEndpoint || '—')}</code></div>
            <div>详情：${escapeHtml(item.prompt || '')}</div>
            ${item.inboxDir ? `<div class="gallery-path" title="${escapeHtml(item.inboxDir)}">${escapeHtml(item.inboxDir)}</div>` : ''}
          </div>
          <div class="gallery-actions token-actions">
            ${item.filePath ? `<button type="button" class="primary small" data-gallery-action="open-file" data-path="${escapeHtml(item.filePath)}">查看最新捕获图</button>` : ''}
            ${item.inboxDir ? `<button type="button" class="secondary small" data-gallery-action="open-file" data-path="${escapeHtml(item.inboxDir)}">打开收件箱目录</button>` : ''}
            ${item.filePath ? `<button type="button" class="secondary small" data-gallery-action="show-folder" data-path="${escapeHtml(item.filePath)}">归档文件夹</button>` : ''}
          </div>
        </article>
      `;
    }
    if (item.kind === 'oauth-callback') {
      return `
        <article class="gallery-card token-card">
          <div class="token-card-head">
            <span class="plugin-badge">认证回调已捕获</span>
            <span class="plugin-tag">${escapeHtml(formatTime(item.completedAt))}</span>
          </div>
          <div class="gallery-meta">
            <strong>#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
            <div class="token-preview-box" title="${escapeHtml(item.callbackUrl || '')}" style="word-break:break-all;max-height:76px;overflow-y:auto;">
              <code>${escapeHtml(item.callbackUrl || '')}</code>
            </div>
          </div>
          <div class="gallery-actions token-actions">
            <button type="button" class="primary small" data-gallery-action="copy-oauth-callback" data-record-id="${escapeHtml(item.id)}">📋 复制返回网址</button>
          </div>
        </article>
      `;
    }
    if (item.kind === 'codex-auth-export') {
      const srcLabel = item.source === 'partition-session' ? '静默 OAuth' : 'OAuth 授权';
      return `
        <article class="gallery-card token-card">
          <div class="token-card-head">
            <span class="plugin-badge">type: codex · ${escapeHtml(item.planType || 'FREE')}</span>
            <span class="plugin-tag">${escapeHtml(srcLabel)}</span>
          </div>
          <div class="gallery-meta">
            <strong>#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
            <div>账号：${escapeHtml(item.email || item.environmentName)}</div>
            <div>过期：${escapeHtml(item.expires ? formatTime(item.expires) : '默认周期')}</div>
            <div class="token-preview-box" title="已脱敏显示 refresh_token (rt.1...)，点击下方复制完整 CPA JSON">
              <code>"refresh_token": "${escapeHtml(item.tokenPreview || 'rt.1.••••••')}"</code>
            </div>
            <div class="gallery-path" title="${escapeHtml(item.filePath)}">${escapeHtml(item.filePath)}</div>
          </div>
          <div class="gallery-actions token-actions">
            <button type="button" class="primary small" data-gallery-action="copy-codex-json" data-record-id="${escapeHtml(item.id)}">复制 JSON</button>
            <button type="button" class="secondary small" data-gallery-action="open-file" data-path="${escapeHtml(item.filePath)}">打开文件</button>
            <button type="button" class="secondary small" data-gallery-action="show-folder" data-path="${escapeHtml(item.filePath)}">文件夹</button>
          </div>
        </article>
      `;
    }
    if (item.kind === 'token-export') {
      const sourceLabel = item.source === 'open-window'
        ? '活动窗口'
        : item.source === 'partition-session'
          ? '静默提取'
          : '窗口同步';
      const expiresText = item.expires ? formatTime(item.expires) : '默认会话周期';
      return `
        <article class="gallery-card token-card">
          <div class="token-card-head">
            <span class="plugin-badge">有效 Token</span>
            <span class="plugin-tag">${escapeHtml(sourceLabel)}</span>
          </div>
          <div class="gallery-meta">
            <strong title="#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}">#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
            <div>账号：${escapeHtml(item.email || item.environmentName)}</div>
            <div>过期：${escapeHtml(expiresText)}</div>
            <div class="token-preview-box" title="已脱敏显示，点击下方按钮复制完整 accessToken">
              <code>"accessToken": "${escapeHtml(item.tokenPreview || '••••••')}"</code>
            </div>
            ${item.filePath ? `<div class="gallery-path" title="${escapeHtml(item.filePath)}">${escapeHtml(item.filePath)}</div>` : ''}
          </div>
          <div class="gallery-actions token-actions">
            <button type="button" class="primary small" data-gallery-action="copy-token" data-record-id="${escapeHtml(item.id)}">复制 Token</button>
            <button type="button" class="secondary small" data-gallery-action="copy-token-json" data-record-id="${escapeHtml(item.id)}">复制 JSON</button>
            ${item.filePath ? `<button type="button" class="secondary small" data-gallery-action="open-file" data-path="${escapeHtml(item.filePath)}">打开文件</button>` : ''}
            ${item.filePath ? `<button type="button" class="secondary small" data-gallery-action="show-folder" data-path="${escapeHtml(item.filePath)}">文件夹</button>` : ''}
          </div>
        </article>
      `;
    }
    return `
      <article class="gallery-card">
        <div class="gallery-thumb-wrap">
          <img src="${escapeHtml(item.dataUrl)}" alt="${escapeHtml(item.fileName)}" data-gallery-action="open-file" data-path="${escapeHtml(item.filePath)}" title="点击查看原图" />
        </div>
        <div class="gallery-meta">
          <strong title="#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}">#${escapeHtml(item.environmentIndex)} ${escapeHtml(item.environmentName)}</strong>
          <div>插件：${escapeHtml(item.pluginName || '多窗口 AI 生图')}</div>
          <div>文件：${escapeHtml(item.fileName)} (${escapeHtml(formatBytes(item.fileSize))})</div>
          <div>详情：${escapeHtml(item.prompt || '当前最新图')}</div>
          <div class="gallery-path" title="${escapeHtml(item.filePath)}">${escapeHtml(item.filePath)}</div>
        </div>
        <div class="gallery-actions">
          <button type="button" class="primary small" data-gallery-action="open-file" data-path="${escapeHtml(item.filePath)}">查看原图</button>
          <button type="button" class="secondary small" data-gallery-action="show-folder" data-path="${escapeHtml(item.filePath)}">打开所在文件夹</button>
        </div>
      </article>
    `;
  }).join('');
}

async function refreshPluginState({ quiet = false, syncPrompt = false } = {}) {
  if (!window.gptSet.getPluginState) return;
  try {
    const state = await window.gptSet.getPluginState();
    if (state?.downloadDir && pluginDownloadDirInput && !pluginDownloadDirInput.matches(':focus')) {
      pluginDownloadDirInput.value = state.downloadDir;
    }
    if (Array.isArray(state?.plugins)) {
      plugins = state.plugins;
    }
    if (state?.store) {
      pluginStoreInfo = state.store;
      renderStoreSourcesStatus();
    }
    openEnvironmentIds = new Set(Array.isArray(state?.openEnvironmentIds) ? state.openEnvironmentIds : []);
    if (Array.isArray(state?.history) && state.history.length && pluginGalleryItems.length === 0) {
      pluginGalleryItems = state.history;
    }
    renderPluginWorkbench({ syncPrompt });
    syncLocalMcpVisibility();
  } catch (error) {
    if (!quiet) message(errorText(error), true);
  }
}

function openPluginDialog(plugin = null) {
  if (!pluginDialog || !pluginForm) return;
  editingPluginId = plugin?.id || null;
  pluginForm.reset();
  document.querySelector('#plugin-dialog-title').textContent = plugin ? `编辑插件：${plugin.name}` : '新增自定义插件';
  pluginField('name').value = plugin?.name || '';
  pluginField('icon').value = plugin?.icon || '⚡';
  pluginField('category').value = plugin?.category || '自定义工作流';
  pluginField('type').value = plugin?.type || 'image-gen';
  pluginField('version').value = plugin?.version || '1.0.0';
  pluginField('description').value = plugin?.description || '';
  pluginField('defaultPrompt').value = plugin?.defaultPrompt || '';
  pluginField('customScript').value = plugin?.customScript || '';
  pluginField('autoEnhance').checked = plugin ? plugin.autoEnhance !== false : true;
  document.querySelector('#plugin-custom-script-wrap').hidden = !['custom-script', 'js-console'].includes(plugin?.type || 'image-gen');
  pluginDialog.showModal();
  pluginField('name').focus();
}

function renderEnvironments() {
  const isArchivedTab = currentView === 'environments' && filter === 'archived';
  const isRemoteTab = currentView === 'environments' && filter === 'remote';
  if (pluginMarket) pluginMarket.hidden = !isArchivedTab;
  if (remoteAccountsPage) remoteAccountsPage.hidden = !isRemoteTab;

  if (isArchivedTab) {
    environmentEmpty.hidden = true;
    environmentList.hidden = true;
    renderPluginWorkbench();
    return;
  }

  if (isRemoteTab) {
    environmentEmpty.hidden = true;
    environmentList.hidden = true;
    renderRemoteAccountsPage();
    return;
  }

  environmentList.hidden = currentView !== 'environments';
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase();
  const inFilter = environments.filter((env) => !env.archived && env.accountSource !== 'remote');
  const shown = inFilter.filter((env) => {
    if (!normalizedQuery) return true;
    const boundMcp = env.mcpInstanceId ? getMcpInstance(env.mcpInstanceId) : null;
    return [env.name, env.baseUrl, env.proxy, boundMcp?.name, boundMcp?.workspaceRoot]
      .some((value) => String(value || '').toLocaleLowerCase().includes(normalizedQuery));
  });
  const signature = JSON.stringify([
    currentView,
    filter,
    searchQuery,
    shown,
    [...openEnvironmentIds].sort(),
    mcpInstances.map((instance) => [instance.id, instance.name, instance.running, instance.port]),
  ]);
  if (signature === environmentRenderSignature) return;
  environmentRenderSignature = signature;
  environmentEmpty.hidden = currentView !== 'environments' || shown.length !== 0;
  const emptyTitle = environmentEmpty.querySelector('h2');
  const emptyDescription = environmentEmpty.querySelector('p');
  if (!shown.length && normalizedQuery && inFilter.length) {
    emptyTitle.textContent = '没有匹配的环境';
    emptyDescription.textContent = '换个关键词，或清空搜索条件。';
  } else {
    emptyTitle.textContent = '还没有浏览器环境';
    emptyDescription.textContent = '创建一个环境，在独立窗口中手动登录你的 GPT 账号。';
  }
  environmentList.innerHTML = shown.map((env) => {
    const globalIndex = environments.findIndex((item) => item.id === env.id) + 1;
    const boundMcp = env.mcpInstanceId ? getMcpInstance(env.mcpInstanceId) : null;
    const mcpDescription = boundMcp
      ? `${boundMcp.name} · ${boundMcp.running ? '运行中' : '已停止'} · ${mcpEndpoint(boundMcp)}`
      : env.mcpInstanceId ? '绑定的 MCP 实例已不存在' : '未绑定';
    return `
      <article class="card">
        <div class="card-head-row">
          <span class="env-index-badge">#${globalIndex}</span>
          <h2 title="${escapeHtml(env.name)}">${escapeHtml(env.name)}</h2>
        </div>
        <p class="url" title="${escapeHtml(env.baseUrl)}">${escapeHtml(env.baseUrl)}</p>
        <div class="meta">
          最后打开：${escapeHtml(formatTime(env.lastOpenedAt))}<br>
          代理：${env.proxy ? escapeHtml(env.proxy) : '跟随系统'}<br>
          区域：${env.lastRegionInfo?.countryCode ? `${escapeHtml(env.lastRegionInfo.countryCode)} · ` : ''}${escapeHtml(env.timezone || 'Asia/Shanghai')} (${escapeHtml(env.locale || 'zh-CN')})<br>
          MCP：<span title="${escapeHtml(mcpDescription)}">${escapeHtml(boundMcp?.name || (env.mcpInstanceId ? '绑定失效' : '未绑定'))}</span>
          ${env.remoteAccountId ? `<br><span class="env-cloud-badge" title="远端 ID：${escapeHtml(env.remoteAccountId)}">☁️ 云端已关联 · ${escapeHtml(formatTime(env.remoteSyncedAt))}</span>` : ''}
        </div>
        <div class="actions">
          <button class="primary" data-action="open" data-id="${escapeHtml(env.id)}">打开</button>
          <button class="secondary" data-action="push-remote" data-id="${escapeHtml(env.id)}">${env.remoteAccountId ? '☁️ 同步远端' : '☁️ 上传远端'}</button>
          ${env.remoteAccountId ? `<button class="secondary" data-action="pull-remote" data-id="${escapeHtml(env.id)}">⬇ 拉取远端</button>` : ''}
          <button class="secondary" data-action="export-token" data-id="${escapeHtml(env.id)}">提取 Token</button>
          <button class="secondary" data-action="edit" data-id="${escapeHtml(env.id)}">编辑</button>
          <button class="secondary" data-action="copy" data-id="${escapeHtml(env.id)}">复制</button>
          <button class="secondary" data-action="wipe" data-id="${escapeHtml(env.id)}">清除会话</button>
          <button class="secondary" data-action="archive" data-id="${escapeHtml(env.id)}">${env.archived ? '恢复' : '归档'}</button>
          <button class="secondary danger" data-action="delete" data-id="${escapeHtml(env.id)}">删除</button>
        </div>
      </article>`;
  }).join('');
}

function mcpState(instance) {
  if (instance.error) return { label: '异常', className: 'error' };
  if (instance.running) return { label: '运行中', className: 'running' };
  if (['starting', 'stopping', 'restarting'].includes(instance.state)) {
    return { label: instance.state === 'starting' ? '启动中' : instance.state === 'stopping' ? '停止中' : '重启中', className: 'pending' };
  }
  return { label: '已停止', className: 'stopped' };
}

function renderMcpInstances() {
  const signature = JSON.stringify([mcpInstances, [...busyInstances].sort()]);
  if (signature === mcpRenderSignature) return;
  mcpRenderSignature = signature;
  const runningCount = mcpInstances.filter((item) => item.running).length;
  document.querySelector('#mcp-summary').textContent = `${runningCount} 个运行中 / 共 ${mcpInstances.length} 个实例`;
  document.querySelector('#mcp-page-summary').textContent = `${runningCount} 个运行中 / 共 ${mcpInstances.length} 个实例；每个实例拥有独立目录、端口、Token 和 Tunnel。`;
  mcpEmpty.hidden = mcpInstances.length !== 0;
  mcpList.innerHTML = mcpInstances.map((instance) => {
    const state = mcpState(instance);
    const tunnelRunning = Boolean(instance.tunnel?.running);
    const publicAddress = tunnelAddress(instance);
    const busy = busyInstances.has(String(instance.id));
    const disabled = busy ? ' disabled' : '';
    const serviceLogs = logText(instance.logs, '暂无服务日志。');
    const tunnelLogs = logText(instance.tunnel?.logs, '暂无 Tunnel 日志。');
    return `
      <article class="mcp-card${busy ? ' busy' : ''}">
        <div class="mcp-card-head">
          <div class="mcp-title-row">
            <h3 title="${escapeHtml(instance.name)}">${escapeHtml(instance.name)}</h3>
            <span class="state ${state.className}">${state.label}</span>
            ${tunnelRunning ? '<span class="state tunnel">Tunnel</span>' : ''}
          </div>
          <div class="mcp-card-tools">
            <button class="secondary small" data-mcp-action="edit" data-id="${escapeHtml(instance.id)}"${disabled}>编辑</button>
            <button class="secondary small" data-mcp-action="choose-workspace" data-id="${escapeHtml(instance.id)}"${disabled}>选择目录</button>
          </div>
        </div>

        <dl class="mcp-meta">
          <div><dt>端口</dt><dd>${escapeHtml(instance.port)}</dd></div>
          <div><dt>PID</dt><dd>${escapeHtml(instance.pid || '—')}</dd></div>
          <div><dt>自动启动</dt><dd>${instance.autoStart ? '是' : '否'}</dd></div>
          <div class="wide"><dt>工作目录</dt><dd title="${escapeHtml(instance.workspaceRoot)}">${escapeHtml(instance.workspaceRoot || '未配置')}</dd></div>
        </dl>

        <div class="address-block">
          <span>本地地址</span>
          <div class="address-row">
            <code title="${escapeHtml(mcpEndpoint(instance))}">${escapeHtml(mcpEndpoint(instance))}</code>
            <button class="secondary small" data-mcp-action="copy-local" data-id="${escapeHtml(instance.id)}"${disabled}>复制</button>
          </div>
        </div>
        <div class="address-block">
          <span>公网地址</span>
          <div class="address-row">
            <code class="${publicAddress ? '' : 'muted'}" title="${escapeHtml(publicAddress)}">${escapeHtml(publicAddress || '启动 Tunnel 后显示')}</code>
            <button class="secondary small" data-mcp-action="copy-public" data-id="${escapeHtml(instance.id)}"${publicAddress && !busy ? '' : ' disabled'}>复制</button>
          </div>
        </div>

        ${instance.error ? `<p class="inline-error">服务：${escapeHtml(instance.error)}</p>` : ''}
        ${instance.tunnel?.error ? `<p class="inline-error">Tunnel：${escapeHtml(instance.tunnel.error)}</p>` : ''}

        <div class="mcp-controls">
          <button class="primary" data-mcp-action="start" data-id="${escapeHtml(instance.id)}"${instance.running || instance.pid || busy ? ' disabled' : ''}>启动</button>
          <button class="secondary" data-mcp-action="stop" data-id="${escapeHtml(instance.id)}"${(!instance.running && !instance.pid) || busy ? ' disabled' : ''}>停止</button>
          <button class="secondary" data-mcp-action="restart" data-id="${escapeHtml(instance.id)}"${busy ? ' disabled' : ''}>重启</button>
          <button class="secondary" data-mcp-action="${tunnelRunning ? 'stop-tunnel' : 'start-tunnel'}" data-id="${escapeHtml(instance.id)}"${disabled}>${tunnelRunning ? '停止 Tunnel' : '启动 Tunnel'}</button>
          <button class="secondary" data-mcp-action="rotate-token" data-id="${escapeHtml(instance.id)}"${disabled}>轮换 Token</button>
          <button class="secondary danger" data-mcp-action="delete" data-id="${escapeHtml(instance.id)}"${disabled}>删除</button>
        </div>

        <details class="logs">
          <summary>服务日志</summary>
          <pre>${escapeHtml(serviceLogs)}</pre>
        </details>
        <details class="logs">
          <summary>Tunnel 日志</summary>
          <pre>${escapeHtml(tunnelLogs)}</pre>
        </details>
      </article>`;
  }).join('');
}

function populateMcpOptions(selectedValue) {
  const select = environmentField('mcpInstanceId');
  const current = selectedValue !== undefined ? String(selectedValue || '') : select.value;
  const signature = JSON.stringify([
    current,
    mcpInstances.map((instance) => [instance.id, instance.name, instance.running, instance.port]),
  ]);
  if (signature === mcpOptionsSignature) return;
  mcpOptionsSignature = signature;
  select.innerHTML = '<option value="">默认 MCP 实例（自动）</option>' + mcpInstances.map((instance) =>
    `<option value="${escapeHtml(instance.id)}">${escapeHtml(instance.name)} · ${instance.running ? '运行中' : '已停止'} · :${escapeHtml(instance.port)}</option>`
  ).join('');
  select.value = mcpInstances.some((item) => String(item.id) === current) ? current : '';
}

async function refreshEnvironments() {
  const result = await window.gptSet.list();
  environments = Array.isArray(result) ? result : [];
  environmentRenderSignature = '';
  renderEnvironments();
}

async function refreshMcpInstances({ quiet = false } = {}) {
  if (mcpRefreshInFlight) return mcpRefreshInFlight;
  mcpRefreshInFlight = (async () => {
    try {
      const result = await window.gptSet.listMcpInstances();
      mcpInstances = Array.isArray(result) ? result : [];
      populateMcpOptions();
      renderMcpInstances();
      renderLocalMcpPluginStatus();
      renderEnvironments();
    } catch (error) {
      if (!quiet) throw error;
    }
  })().finally(() => { mcpRefreshInFlight = null; });
  return mcpRefreshInFlight;
}

async function refreshRegionAlignConfig() {
  if (!window.gptSet.getRegionAlignConfig) return;
  try {
    regionAlignConfig = await window.gptSet.getRegionAlignConfig();
    renderRegionAlignForm();
  } catch {
    // Ignore
  }
}

function renderRegionAlignForm() {
  if (!regionAlignConfig) return;
  const autoAlignEl = document.querySelector('#region-auto-align');
  const syncLocaleEl = document.querySelector('#region-sync-locale');
  const persistEnvEl = document.querySelector('#region-persist-env');
  const timeoutEl = document.querySelector('#region-timeout-ms');
  const cacheTtlEl = document.querySelector('#region-cache-ttl');
  const endpointsEl = document.querySelector('#region-api-endpoints');
  const overridesEl = document.querySelector('#region-country-overrides');

  if (autoAlignEl) autoAlignEl.checked = regionAlignConfig.autoAlignOnOpen !== false;
  if (syncLocaleEl) syncLocaleEl.checked = regionAlignConfig.syncLocale !== false;
  if (persistEnvEl) persistEnvEl.checked = regionAlignConfig.persistToEnvironment !== false;
  if (timeoutEl && !timeoutEl.matches(':focus')) timeoutEl.value = String(regionAlignConfig.timeoutMs || 2800);
  if (cacheTtlEl && !cacheTtlEl.matches(':focus')) cacheTtlEl.value = String(regionAlignConfig.cacheTtlMinutes ?? 10);
  if (endpointsEl && !endpointsEl.matches(':focus')) endpointsEl.value = regionAlignConfig.apiEndpoints || '';
  if (overridesEl && !overridesEl.matches(':focus')) overridesEl.value = regionAlignConfig.countryOverrides || '';
}

async function refreshAll() {
  await Promise.all([
    refreshEnvironments(),
    refreshMcpInstances(),
    refreshPluginState({ quiet: true, syncPrompt: true }),
    refreshKeepState({ quiet: true }),
    refreshRegionAlignConfig(),
    refreshRemoteAuthConfig(),
  ]);
}

function openEnvironmentDialog(env) {
  editingEnvironmentId = env?.id || null;
  document.querySelector('#dialog-title').textContent = env ? '编辑环境' : '新建环境';
  environmentField('name').value = env?.name || '';
  environmentField('baseUrl').value = env?.baseUrl || 'https://chatgpt.com/';
  environmentField('provider').value = env?.provider || 'chatgpt';
  environmentField('proxy').value = env?.proxy || '';
  environmentField('locale').value = env?.locale || 'zh-CN';
  environmentField('timezone').value = env?.timezone || 'Asia/Shanghai';
  populateMcpOptions(env?.mcpInstanceId || '');
  environmentDialog.showModal();
  environmentField('name').focus();
}

async function performEnvironmentAction(action, id) {
  const env = environments.find((item) => String(item.id) === String(id));
  if (!env) return message('环境不存在，请刷新后重试。', true);
  try {
    if (action === 'open') {
      const result = await window.gptSet.open(id);
      await Promise.all([refreshEnvironments(), refreshPluginState({ quiet: true })]);
      message(result?.loadError ? `「${env.name}」窗口已创建，但页面加载失败：${result.loadError}` : `已打开「${env.name}」独立窗口。`, Boolean(result?.loadError));
    } else if (action === 'push-remote') {
      if (!remoteAuthConfig?.configured) {
        openRemoteAuthPluginPage();
        return message('尚未配置远端账号 API 服务器，已为你跳转到插件配置页。', true);
      }
      message(`正在将「${env.name}」的最新登录态上传至远端服务器…`);
      const res = await window.gptSet.pushEnvironmentToRemote(id);
      await Promise.all([refreshEnvironments(), refreshRemoteAccounts({ quiet: true })]);
      message(`☁️ 已将「${env.name}」${res.action === 'updated' ? '同步更新至' : '上传保存到'}远端服务器（${res.cookieCount} 条 Cookie）！`);
    } else if (action === 'pull-remote') {
      if (!env.remoteAccountId) return message('该环境尚未关联远端账号。', true);
      message(`正在从远端拉取「${env.name}」最新登录态…`);
      const res = await window.gptSet.pullRemoteAccountLogin({
        remoteAccountId: env.remoteAccountId,
        targetEnvironmentId: env.id,
        openWindow: true,
      });
      await Promise.all([refreshEnvironments(), refreshPluginState({ quiet: true }), refreshRemoteAccounts({ quiet: true })]);
      message(`✅ 已从远端拉取写入 ${res.cookiesInjected} 条 Cookie 并打开「${res.environmentName}」！`);
    } else if (action === 'export-token') {
      message(`正在提取「${env.name}」的 accessToken…`);
      const res = await window.gptSet.extractEnvironmentToken(id);
      await copyText(res.accessToken);
      const expText = res.expires ? ` · 有效期至 ${formatTime(res.expires)}` : '';
      message(`✅ 已提取并复制 #${res.environmentIndex}「${env.name}」的 accessToken（${res.email}${expText}）！`);
    } else if (action === 'edit') {
      openEnvironmentDialog(env);
    } else if (action === 'copy') {
      await window.gptSet.copy(id);
      await refreshEnvironments();
      message('已复制配置，新环境不包含登录会话。');
    } else if (action === 'archive') {
      await window.gptSet.setArchived(id, !env.archived);
      await refreshEnvironments();
    } else if (action === 'wipe' && confirm(`清除「${env.name}」的全部登录状态、Cookie 和站点数据？`)) {
      await window.gptSet.wipe(id);
      message('环境会话已清除。');
    } else if (action === 'delete' && confirm(`彻底删除「${env.name}」及其本地会话数据？`)) {
      await window.gptSet.remove(id);
      selectedPluginEnvIds.delete(id);
      await refreshEnvironments();
      message('环境已删除。');
    }
  } catch (error) {
    await refreshMcpInstances({ quiet: true });
    message(errorText(error), true);
  }
}

function editableMcpPayload(instance, overrides = {}) {
  return {
    name: overrides.name ?? instance.name,
    workspaceRoot: overrides.workspaceRoot ?? instance.workspaceRoot,
    port: Number(overrides.port ?? instance.port),
    autoStart: overrides.autoStart ?? Boolean(instance.autoStart),
  };
}

function selectedWorkspace(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;
  return result.workspaceRoot || result.path || result.filePath || '';
}

function selectedPort(result) {
  const port = Number(typeof result === 'object' && result ? result.port : result);
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : 0;
}

async function openMcpDialog(instance = null) {
  editingMcpId = instance?.id || null;
  mcpForm.reset();
  document.querySelector('#mcp-dialog-title').textContent = instance ? '编辑 MCP 实例' : '新增 MCP 实例';
  document.querySelector('#mcp-form-error').textContent = '';
  mcpField('name').value = instance?.name || '';
  mcpField('workspaceRoot').value = instance?.workspaceRoot || '';
  mcpField('port').value = instance?.port || 8787;
  mcpField('autoStart').checked = Boolean(instance?.autoStart);
  mcpDialog.showModal();
  mcpField('name').focus();
  if (!instance) {
    try {
      const result = await window.gptSet.findMcpPort(8787);
      const port = selectedPort(result);
      if (port && mcpDialog.open && !editingMcpId) mcpField('port').value = port;
    } catch {
      // 保留默认端口
    }
  }
}

async function copyText(text) {
  if (!text) throw new Error('当前没有可复制的地址。');
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    if (!copied) throw new Error('复制失败。');
  }
}

async function performMcpAction(action, id) {
  const instance = getMcpInstance(id);
  if (!instance) return message('MCP 实例不存在，请刷新后重试。', true);
  if (action === 'edit') return openMcpDialog(instance);
  if (action === 'copy-local' || action === 'copy-public') {
    try {
      await copyText(action === 'copy-local' ? mcpEndpoint(instance) : tunnelAddress(instance));
      message(action === 'copy-local' ? '本地 MCP 地址已复制。' : '公网 MCP 地址已复制。');
    } catch (error) {
      message(errorText(error), true);
    }
    return;
  }
  if (action === 'delete' && !confirm(`删除 MCP 实例「${instance.name}」？运行中的服务和 Tunnel 会一并停止。`)) return;
  if (action === 'rotate-token' && !confirm(`轮换「${instance.name}」的 Token？旧的公网 MCP 地址会立即失效。`)) return;

  busyInstances.add(String(id));
  renderMcpInstances();
  try {
    if (action === 'start') await window.gptSet.startMcpInstance(id);
    else if (action === 'stop') await window.gptSet.stopMcpInstance(id);
    else if (action === 'restart') await window.gptSet.restartMcpInstance(id);
    else if (action === 'start-tunnel') await window.gptSet.startMcpTunnel(id);
    else if (action === 'stop-tunnel') await window.gptSet.stopMcpTunnel(id);
    else if (action === 'rotate-token') await window.gptSet.rotateMcpToken(id);
    else if (action === 'delete') await window.gptSet.deleteMcpInstance(id);
    else if (action === 'choose-workspace') {
      const picked = selectedWorkspace(await window.gptSet.pickMcpWorkspace(instance.workspaceRoot));
      if (!picked) return;
      await window.gptSet.updateMcpInstance(id, editableMcpPayload(instance, { workspaceRoot: picked }));
    }
    await refreshMcpInstances();
    if (action === 'delete') await refreshEnvironments();
    message(`MCP 实例「${instance.name}」操作完成。`);
  } catch (error) {
    await refreshMcpInstances({ quiet: true });
    message(errorText(error), true);
  } finally {
    busyInstances.delete(String(id));
    renderMcpInstances();
  }
}

function isLocalMcpInstalled() {
  return plugins.some((item) => item.type === 'local-mcp' && item.installed);
}

function renderLocalMcpPluginStatus() {
  const statusEl = document.querySelector('#plugin-local-mcp-status');
  if (!statusEl) return;
  const installed = isLocalMcpInstalled();
  const running = mcpInstances.filter((item) => item.running).length;
  const ports = mcpInstances.map((item) => `:${item.port}`).join('、');
  if (!installed) {
    statusEl.textContent = `当前插件未启用（已配置 ${mcpInstances.length} 个实例）。点击左侧「＋ 安装启用」后将开放主界面 MCP 管理入口。`;
    return;
  }
  statusEl.textContent = mcpInstances.length
    ? `插件已启用：共 ${mcpInstances.length} 个实例，运行中 ${running} 个（端口 ${ports}）。`
    : '插件已启用：暂未创建本地 MCP 实例，可点击右侧「打开 MCP 多实例管理」新建。';
}

function syncLocalMcpVisibility() {
  const installed = isLocalMcpInstalled();
  const mcpTab = document.querySelector('#mcp-address');
  if (mcpTab) mcpTab.hidden = !installed;
  const mcpPanel = document.querySelector('.mcp-panel');
  if (mcpPanel) {
    mcpPanel.hidden = !installed || currentView !== 'environments' || filter === 'remote';
  }
  renderLocalMcpPluginStatus();
  if (!installed && currentView === 'mcp') {
    const activeTab = document.querySelector('.tab[data-filter="active"]');
    if (activeTab) showEnvironmentView(activeTab);
  }
}

function showEnvironmentView(tab) {
  currentView = 'environments';
  filter = tab.dataset.filter;
  const isArchived = filter === 'archived';
  const isRemote = filter === 'remote';
  environmentSearch.hidden = isArchived;
  environmentSearch.placeholder = isRemote ? '搜索远端账号名称、邮箱、备注或地址' : '搜索环境、地址或代理';
  mcpPage.hidden = true;
  if (keepPage) keepPage.hidden = true;
  document.querySelector('#add').hidden = isRemote;
  document.querySelectorAll('.tab').forEach((item) => item.classList.toggle('active', item === tab));
  syncLocalMcpVisibility();
  environmentRenderSignature = '';
  renderEnvironments();
  if (isArchived) refreshPluginState({ quiet: true });
  if (isRemote) refreshRemoteAuthConfig().catch(() => {});
}

async function showKeepPage() {
  currentView = 'keep';
  environmentSearch.hidden = true;
  document.querySelectorAll('.tab').forEach((item) => item.classList.toggle('active', item.id === 'keep-chatgpt-tab'));
  environmentList.hidden = true;
  environmentEmpty.hidden = true;
  if (remoteAccountsPage) remoteAccountsPage.hidden = true;
  if (pluginMarket) pluginMarket.hidden = true;
  mcpPage.hidden = true;
  document.querySelector('.mcp-panel').hidden = true;
  document.querySelector('#add').hidden = true;
  if (keepPage) keepPage.hidden = false;
  await refreshKeepState();
}

async function showMcpPage() {
  currentView = 'mcp';
  environmentSearch.hidden = true;
  document.querySelectorAll('.tab').forEach((item) => item.classList.toggle('active', item.id === 'mcp-address'));
  environmentList.hidden = true;
  environmentEmpty.hidden = true;
  if (remoteAccountsPage) remoteAccountsPage.hidden = true;
  if (pluginMarket) pluginMarket.hidden = true;
  if (keepPage) keepPage.hidden = true;
  document.querySelector('.mcp-panel').hidden = true;
  document.querySelector('#add').hidden = true;
  mcpPage.hidden = false;
  await refreshMcpInstances();
}

async function performAllMcp(action) {
  const startButton = document.querySelector('#start-all-mcp');
  const stopButton = document.querySelector('#stop-all-mcp');
  startButton.disabled = true;
  stopButton.disabled = true;
  try {
    if (action === 'start') await window.gptSet.startAllMcp();
    else await window.gptSet.stopAllMcp();
    await refreshMcpInstances();
    message(action === 'start' ? '全部 MCP 实例已启动。' : '全部 MCP 实例已停止。');
  } catch (error) {
    await refreshMcpInstances({ quiet: true });
    message(errorText(error), true);
  } finally {
    startButton.disabled = false;
    stopButton.disabled = false;
  }
}

// ==================== 插件市场与工作台事件绑定 ====================

if (window.gptSet.onPluginImageProgress) {
  window.gptSet.onPluginImageProgress((data) => {
    if (!data?.environmentId) return;
    pluginLiveProgress.set(data.environmentId, data);
    renderPluginProgress();
  });
}

if (window.gptSet.onExternalConsoleResult) {
  window.gptSet.onExternalConsoleResult((payload) => {
    const results = Array.isArray(payload?.results) ? payload.results : [];
    if (!results.length) return;
    for (const res of results) {
      if (res?.resultText && !res.isError) lastConsoleReturnText = String(res.resultText);
      consoleEntries.push({ ...res, code: payload.code || res.code || '' });
    }
    renderConsoleOutput({ scrollToBottom: true });
    refreshPluginState({ quiet: true });
  });
}

if (window.gptSet.onOAuthCallbackCaptured) {
  window.gptSet.onOAuthCallbackCaptured((payload) => {
    const callbackUrl = String(payload?.callbackUrl || '').trim();
    if (!callbackUrl) return;
    const callbackOutputBox = document.querySelector('#oauth-callback-output');
    if (callbackOutputBox) {
      callbackOutputBox.value = callbackUrl;
    }
    lastConsoleReturnText = JSON.stringify(callbackUrl);
    consoleEntries.push({
      id: `oauth-cb-${Date.now()}`,
      ok: true,
      kind: 'js-console',
      environmentId: payload.environmentId || '',
      environmentIndex: payload.environmentIndex || 0,
      environmentName: payload.environmentName || '环境窗口',
      code: '// OAuth 认证跳转返回网址捕获',
      isError: false,
      resultType: 'string',
      resultText: JSON.stringify(callbackUrl),
      logs: [{ level: 'log', text: `✅ 已捕获并自动复制返回网址: ${callbackUrl}` }],
      durationMs: 1,
      completedAt: new Date().toISOString(),
    });
    renderConsoleOutput({ scrollToBottom: true });
    message(`✅ 已捕获 #${payload.environmentIndex || ''}「${payload.environmentName || ''}」认证返回网址并自动复制到剪贴板！`);
  });
}

document.querySelector('#create-plugin-btn')?.addEventListener('click', () => openPluginDialog(null));
document.querySelector('#close-plugin-dialog')?.addEventListener('click', () => pluginDialog?.close());
document.querySelector('#cancel-plugin-dialog')?.addEventListener('click', () => pluginDialog?.close());
document.querySelector('#open-plugin-docs-btn')?.addEventListener('click', () => pluginDocsDialog?.showModal());
document.querySelector('#open-docs-from-create')?.addEventListener('click', () => pluginDocsDialog?.showModal());
document.querySelector('#close-plugin-docs')?.addEventListener('click', () => pluginDocsDialog?.close());

function renderStoreSourcesStatus() {
  const lastSyncEl = document.querySelector('#store-last-sync-text');
  const listEl = document.querySelector('#store-source-status-list');
  const textareaEl = document.querySelector('#store-sources-textarea');
  if (!pluginStoreInfo) return;

  if (textareaEl && !textareaEl.matches(':focus')) {
    textareaEl.value = (pluginStoreInfo.storeSources || []).join('\n');
  }
  if (lastSyncEl) {
    lastSyncEl.textContent = pluginStoreInfo.lastSyncedAt
      ? `上次同步：${formatTime(pluginStoreInfo.lastSyncedAt)} · 共收录 ${pluginStoreInfo.remoteCount || 0} 个插件`
      : `本地缓存收录 ${pluginStoreInfo.remoteCount || 0} 个插件`;
  }
  if (listEl) {
    const statuses = Array.isArray(pluginStoreInfo.sourceStatuses) ? pluginStoreInfo.sourceStatuses : [];
    listEl.innerHTML = statuses.length
      ? statuses.map((s) => `
          <div class="store-source-item">
            <code title="${escapeHtml(s.url)}">${escapeHtml(s.url)}</code>
            <span class="${s.ok ? 'ok' : 'err'}">
              ${s.ok
                ? `✅ ${escapeHtml(s.storeName || '已连通')} · ${escapeHtml(String(s.count || 0))} 个插件 (${escapeHtml(String(s.latencyMs || 0))}ms)`
                : `❌ ${escapeHtml(s.error || '连接失败')}`}
            </span>
          </div>
        `).join('')
      : '<div class="muted-text" style="font-size:12px;">点击「🔄 刷新商店」或「💾 保存并刷新商店」即可检测各插件源连通状态。</div>';
  }
}

document.querySelector('#open-store-sources-btn')?.addEventListener('click', () => {
  renderStoreSourcesStatus();
  pluginSourcesDialog?.showModal();
});
document.querySelector('#close-plugin-sources')?.addEventListener('click', () => pluginSourcesDialog?.close());
document.querySelector('#cancel-plugin-sources')?.addEventListener('click', () => pluginSourcesDialog?.close());

document.querySelector('#refresh-store-btn')?.addEventListener('click', async () => {
  const btn = document.querySelector('#refresh-store-btn');
  if (btn) btn.disabled = true;
  try {
    message('正在从在线插件源同步最新插件列表…');
    const res = await window.gptSet.refreshPluginStore();
    if (res?.store) pluginStoreInfo = res.store;
    await refreshPluginState({ syncPrompt: false });
    const okSources = (res?.store?.sourceStatuses || []).filter((s) => s.ok).length;
    message(`☁️ 插件商店同步完成！连通 ${okSources} 个源，共收录 ${res?.store?.remoteCount || 0} 个在线插件。`);
  } catch (error) {
    message(errorText(error), true);
  } finally {
    if (btn) btn.disabled = false;
  }
});

document.querySelector('#save-store-sources-btn')?.addEventListener('click', async () => {
  const btn = document.querySelector('#save-store-sources-btn');
  const raw = document.querySelector('#store-sources-textarea')?.value || '';
  if (btn) btn.disabled = true;
  try {
    const res = await window.gptSet.updatePluginStoreSources(raw);
    if (res?.store) pluginStoreInfo = res.store;
    renderStoreSourcesStatus();
    await refreshPluginState({ syncPrompt: false });
    message('🔗 插件源已保存并完成在线同步！');
  } catch (error) {
    message(errorText(error), true);
  } finally {
    if (btn) btn.disabled = false;
  }
});

document.querySelector('#reset-store-sources-btn')?.addEventListener('click', async () => {
  try {
    const res = await window.gptSet.resetPluginStoreSources();
    if (res?.store) pluginStoreInfo = res.store;
    renderStoreSourcesStatus();
    await refreshPluginState({ syncPrompt: false });
    message('已恢复官方默认插件源（jsDelivr CDN + GitHub Raw 双通道）。');
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#store-direct-install-btn')?.addEventListener('click', async () => {
  const input = document.querySelector('#store-direct-url-input');
  const url = input?.value?.trim() || '';
  if (!url) {
    message('请先输入插件 .json 直链地址。', true);
    return;
  }
  const btn = document.querySelector('#store-direct-install-btn');
  if (btn) btn.disabled = true;
  try {
    const installed = await window.gptSet.installPluginFromUrl(url);
    if (input) input.value = '';
    pluginSourcesDialog?.close();
    if (installed?.id) activePluginId = installed.id;
    await refreshPluginState({ syncPrompt: true });
    message(`⬇ 已通过直链成功下载并安装插件「${installed.name}」！`);
  } catch (error) {
    message(errorText(error), true);
  } finally {
    if (btn) btn.disabled = false;
  }
});

document.querySelector('#plugin-type-select')?.addEventListener('change', (event) => {
  const wrap = document.querySelector('#plugin-custom-script-wrap');
  if (wrap) wrap.hidden = !['custom-script', 'js-console'].includes(event.target.value);
});

if (pluginForm) {
  pluginForm.onsubmit = async (event) => {
    event.preventDefault();
    const payload = {
      id: editingPluginId || undefined,
      name: pluginField('name').value.trim(),
      icon: pluginField('icon').value.trim() || '🧩',
      category: pluginField('category').value.trim() || '自定义工作流',
      type: pluginField('type').value,
      version: pluginField('version').value.trim() || '1.0.0',
      description: pluginField('description').value.trim(),
      defaultPrompt: pluginField('defaultPrompt').value,
      customScript: pluginField('customScript').value,
      autoEnhance: pluginField('autoEnhance').checked,
      installed: true,
    };
    try {
      const saved = await window.gptSet.savePlugin(payload);
      pluginDialog.close();
      if (saved?.id) activePluginId = saved.id;
      await refreshPluginState({ syncPrompt: true });
      message(editingPluginId ? `插件「${saved.name}」已更新。` : `新插件「${saved.name}」已添加到插件市场并启用！`);
      editingPluginId = null;
    } catch (error) {
      message(errorText(error), true);
    }
  };
}

document.querySelector('#import-plugin-btn')?.addEventListener('click', async () => {
  try {
    const imported = await window.gptSet.importPlugin();
    if (imported?.id) {
      activePluginId = imported.id;
      await refreshPluginState({ syncPrompt: true });
      message(`已成功导入并启用插件「${imported.name}」！`);
    }
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#open-plugins-dir-btn')?.addEventListener('click', async () => {
  try {
    await window.gptSet.openPluginsDir();
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#workbench-open-bridge-ext')?.addEventListener('click', async () => {
  try {
    await window.gptSet.openExtension();
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#workbench-edit-plugin')?.addEventListener('click', () => {
  const plugin = getActivePlugin();
  if (plugin) openPluginDialog(plugin);
});

document.querySelector('#workbench-export-plugin')?.addEventListener('click', async () => {
  const plugin = getActivePlugin();
  if (!plugin) return;
  try {
    if (await window.gptSet.exportPlugin(plugin.id)) {
      message(`插件「${plugin.name}」已导出为 JSON 插件包。`);
    }
  } catch (error) {
    message(errorText(error), true);
  }
});

if (pluginMarketSearch) {
  pluginMarketSearch.addEventListener('input', () => {
    pluginSearchQuery = pluginMarketSearch.value;
    renderPluginCatalog();
  });
}

document.querySelectorAll('.plugin-filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    pluginMarketFilter = btn.dataset.pluginFilter || 'all';
    renderPluginCatalog();
  });
});

if (pluginCatalogList) {
  pluginCatalogList.addEventListener('click', async (event) => {
    const actionBtn = event.target.closest('button[data-plugin-action]');
    if (actionBtn) {
      event.stopPropagation();
      const action = actionBtn.dataset.pluginAction;
      const id = actionBtn.dataset.id;
      const plugin = plugins.find((p) => p.id === id);
      if (!plugin) return;

      try {
        if (action === 'open') {
          activePluginId = id;
          renderPluginWorkbench({ syncPrompt: true });
        } else if (action === 'install-store' || action === 'update-store') {
          actionBtn.disabled = true;
          message(action === 'update-store' ? `正在从在线源更新「${plugin.name}」…` : `正在从在线插件商店下载「${plugin.name}」…`);
          const installed = await window.gptSet.installPluginFromStore(id);
          activePluginId = installed?.id || id;
          await refreshPluginState({ syncPrompt: true });
          message(action === 'update-store'
            ? `⬆ 插件「${installed?.name || plugin.name}」已在线热更新至 v${installed?.version}！`
            : `⬇ 已从在线商店下载并启用插件「${installed?.name || plugin.name}」！`);
        } else if (action === 'install') {
          await window.gptSet.setPluginInstalled(id, true);
          activePluginId = id;
          await refreshPluginState({ syncPrompt: true });
          message(`已安装并启用插件「${plugin.name}」！`);
        } else if (action === 'uninstall') {
          if (!plugin.builtin) {
            const promptText = plugin.remoteAvailable
              ? `确定卸载插件「${plugin.name}」？\n卸载将移除本地插件文件，之后你随时可在「☁️ 商店/未装」中一键重新下载。`
              : `「${plugin.name}」为纯本地自建插件（未收录于在线插件源），删除后无法在线重装，确定删除？`;
            if (!confirm(promptText)) return;
          }
          await window.gptSet.deletePlugin(id);
          await refreshPluginState({ syncPrompt: true });
          message(plugin.builtin
            ? `已停用内置插件「${plugin.name}」，可在「☁️ 商店/未装」重新启用。`
            : plugin.remoteAvailable
              ? `已卸载「${plugin.name}」，可随时在「☁️ 商店/未装」重新下载安装。`
              : `已删除本地插件「${plugin.name}」。`);
        } else if (action === 'edit') {
          openPluginDialog(plugin);
        } else if (action === 'export') {
          if (await window.gptSet.exportPlugin(id)) {
            message(`插件「${plugin.name}」已导出。`);
          }
        }
      } catch (error) {
        message(errorText(error), true);
      }
      return;
    }

    const card = event.target.closest('[data-select-plugin]');
    if (card) {
      activePluginId = card.dataset.selectPlugin;
      renderPluginWorkbench({ syncPrompt: true });
    }
  });
}

if (pluginWindowList) {
  pluginWindowList.addEventListener('change', (event) => {
    const checkbox = event.target.closest('input[data-plugin-env-id]');
    if (!checkbox) return;
    if (pluginNumberInput) pluginNumberInput.dataset.touched = '1';
    const envId = checkbox.dataset.pluginEnvId;
    if (checkbox.checked) selectedPluginEnvIds.add(envId);
    else selectedPluginEnvIds.delete(envId);
    syncNumberInputFromSelection();
    renderPluginWorkbench();
  });
}

if (archivedDrawerBody) {
  archivedDrawerBody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (button) performEnvironmentAction(button.dataset.action, button.dataset.id);
  });
}

if (pluginNumberInput) {
  pluginNumberInput.addEventListener('input', () => {
    pluginNumberInput.dataset.touched = '1';
    selectedPluginEnvIds.clear();
    const parts = pluginNumberInput.value.split(/[,，\s]+/).map((s) => Number.parseInt(s.trim(), 10));
    for (const num of parts) {
      if (Number.isInteger(num) && num >= 1 && num <= environments.length) {
        selectedPluginEnvIds.add(environments[num - 1].id);
      }
    }
    renderPluginWorkbench();
  });
}

document.querySelector('#plugin-select-open')?.addEventListener('click', () => {
  if (pluginNumberInput) pluginNumberInput.dataset.touched = '1';
  selectedPluginEnvIds.clear();
  environments.forEach((env) => {
    if (openEnvironmentIds.has(env.id)) selectedPluginEnvIds.add(env.id);
  });
  syncNumberInputFromSelection();
  renderPluginWorkbench();
});

document.querySelector('#plugin-select-all')?.addEventListener('click', () => {
  if (pluginNumberInput) pluginNumberInput.dataset.touched = '1';
  selectedPluginEnvIds.clear();
  environments.forEach((env) => selectedPluginEnvIds.add(env.id));
  syncNumberInputFromSelection();
  renderPluginWorkbench();
});

document.querySelector('#plugin-select-none')?.addEventListener('click', () => {
  if (pluginNumberInput) pluginNumberInput.dataset.touched = '1';
  selectedPluginEnvIds.clear();
  syncNumberInputFromSelection();
  renderPluginWorkbench();
});

document.querySelector('#plugin-refresh-state')?.addEventListener('click', () => {
  refreshPluginState();
  message('窗口状态与插件列表已刷新。');
});

document.querySelector('#plugin-pick-dir')?.addEventListener('click', async () => {
  try {
    const picked = await window.gptSet.pickPluginDownloadDir(pluginDownloadDirInput?.value || '');
    if (picked && pluginDownloadDirInput) {
      pluginDownloadDirInput.value = picked;
      message(`已设置图片/结果保存目录：${picked}`);
    }
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#plugin-open-dir')?.addEventListener('click', async () => {
  try {
    await window.gptSet.openPluginDownloadDir(pluginDownloadDirInput?.value || '');
  } catch (error) {
    message(errorText(error), true);
  }
});

// ==================== JS 控制台运行器（仿网页端 DevTools Console） ====================

function formatClockTime(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toTimeString().slice(0, 8);
}

function saveConsoleHistory(code) {
  const trimmed = String(code || '').trim();
  if (!trimmed) return;
  if (consoleCommandHistory[consoleCommandHistory.length - 1] !== trimmed) {
    consoleCommandHistory.push(trimmed);
    if (consoleCommandHistory.length > 60) {
      consoleCommandHistory = consoleCommandHistory.slice(-60);
    }
    try {
      localStorage.setItem('gptSet.consoleHistory', JSON.stringify(consoleCommandHistory));
    } catch {
      // Ignore storage quota errors
    }
  }
  consoleHistoryCursor = -1;
  consoleDraftBeforeHistory = '';
}

function renderConsoleOutput({ scrollToBottom = false } = {}) {
  if (!consoleOutputStream) return;

  document.querySelectorAll('.devtools-level-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.consoleLevel === consoleLevelFilter);
  });

  const welcomeHtml = `
    <div class="console-welcome">
      💻 <strong>浏览器 JS 控制台就绪</strong> · 内置 <code>$(sel)</code>、<code>$$(sel)</code>、<code>$x(xpath)</code>、<code>$_</code>（上次结果）、<code>copy(val)</code>、<code>clear()</code>，支持直接输入表达式与顶层 <code>await</code>。
    </div>
  `;

  if (!consoleEntries.length) {
    consoleOutputStream.innerHTML = welcomeHtml;
    return;
  }

  const q = consoleTextFilter.trim().toLocaleLowerCase();
  const groupsHtml = consoleEntries.map((entry, entryIdx) => {
    if (!entry.ok) {
      if (consoleLevelFilter !== 'all' && consoleLevelFilter !== 'error') return '';
      const errMsg = entry.error || '执行失败';
      if (q && ![entry.environmentName, entry.code, errMsg].some((s) => String(s || '').toLocaleLowerCase().includes(q))) {
        return '';
      }
      return `
        <div class="console-group">
          <div class="console-row uncaught">
            <span class="console-chevron err">✖</span>
            <div class="console-cell">
              <div class="console-meta-line">
                <span class="console-env-pill">#${escapeHtml(entry.environmentIndex)} ${escapeHtml(entry.environmentName)}</span>
                <span>${escapeHtml(formatClockTime(entry.completedAt))}</span>
              </div>
              <pre class="console-pre">${escapeHtml(errMsg)}</pre>
            </div>
          </div>
        </div>
      `;
    }

    const logs = Array.isArray(entry.logs) ? entry.logs : [];
    const filteredLogs = logs.filter((logItem) => {
      if (consoleLevelFilter === 'warn' && logItem.level !== 'warn') return false;
      if (consoleLevelFilter === 'error' && logItem.level !== 'error') return false;
      if (consoleLevelFilter === 'log' && !['log', 'info', 'table'].includes(logItem.level)) return false;
      if (q && !String(logItem.text || '').toLocaleLowerCase().includes(q)
          && !String(entry.code || '').toLocaleLowerCase().includes(q)) return false;
      return true;
    });

    const showCmdAndReturn = (() => {
      if (consoleLevelFilter === 'warn') return false;
      if (consoleLevelFilter === 'error') return Boolean(entry.isError);
      if (q) {
        const hay = [entry.environmentName, entry.code, entry.resultText, entry.errorText].join(' ').toLocaleLowerCase();
        return hay.includes(q) || filteredLogs.length > 0;
      }
      return true;
    })();

    if (!showCmdAndReturn && !filteredLogs.length) return '';

    const cmdHtml = `
      <div class="console-row cmd">
        <span class="console-chevron cmd">&gt;</span>
        <div class="console-cell">
          <div class="console-meta-line">
            <span class="console-env-pill">#${escapeHtml(entry.environmentIndex)} ${escapeHtml(entry.environmentName)}${entry.pageTitle ? ` · ${escapeHtml(entry.pageTitle.slice(0, 26))}` : ''}</span>
            <span class="console-mini-actions">
              <span>${escapeHtml(formatClockTime(entry.completedAt))} · ${escapeHtml(String(entry.durationMs || 0))}ms</span>
              <button type="button" class="console-mini-btn" data-console-refill="${entryIdx}">填入输入栏</button>
              <button type="button" class="console-mini-btn" data-console-copy-cmd="${entryIdx}">复制代码</button>
            </span>
          </div>
          <pre class="console-pre">${escapeHtml(entry.code || '')}</pre>
        </div>
      </div>
    `;

    const logsHtml = filteredLogs.map((logItem) => {
      const lvl = logItem.level || 'log';
      const icon = lvl === 'warn' ? '⚠' : lvl === 'error' ? '✖' : '·';
      const chevronCls = lvl === 'warn' ? 'warn' : lvl === 'error' ? 'err' : 'log';
      return `
        <div class="console-row ${escapeHtml(lvl)}">
          <span class="console-chevron ${chevronCls}">${icon}</span>
          <div class="console-cell">
            <pre class="console-pre">${escapeHtml(logItem.text || '')}</pre>
          </div>
        </div>
      `;
    }).join('');

    let retHtml = '';
    if (showCmdAndReturn) {
      if (entry.isError) {
        retHtml = `
          <div class="console-row uncaught">
            <span class="console-chevron err">✖</span>
            <div class="console-cell">
              <div class="console-meta-line">
                <span>Uncaught Exception</span>
                <button type="button" class="console-mini-btn" data-console-copy-ret="${entryIdx}">复制报错</button>
              </div>
              <pre class="console-pre">${escapeHtml(entry.errorText || 'Error')}</pre>
            </div>
          </div>
        `;
      } else {
        const valCls = `val-${escapeHtml(entry.resultType || 'undefined')}`;
        retHtml = `
          <div class="console-row ret">
            <span class="console-chevron ret">&lt;-</span>
            <div class="console-cell">
              <div class="console-meta-line">
                <span>返回值 (${escapeHtml(entry.resultType || 'undefined')})</span>
                <button type="button" class="console-mini-btn" data-console-copy-ret="${entryIdx}">复制结果</button>
              </div>
              <pre class="console-pre ${valCls}">${escapeHtml(String(entry.resultText ?? 'undefined'))}</pre>
            </div>
          </div>
        `;
      }
    }

    return `<div class="console-group">${cmdHtml}${logsHtml}${retHtml}</div>`;
  }).filter(Boolean).join('');

  consoleOutputStream.innerHTML = welcomeHtml + (groupsHtml || '<div class="console-welcome">当前过滤条件下没有匹配的控制台记录。</div>');
  if (scrollToBottom) {
    consoleOutputStream.scrollTop = consoleOutputStream.scrollHeight;
  }
}

function clearConsoleOutput() {
  consoleEntries = [];
  renderConsoleOutput();
  if (consoleRunStatus) consoleRunStatus.textContent = '控制台已清空';
}

async function runConsoleCommand() {
  if (pluginRunning) return;
  const targetIds = [...selectedPluginEnvIds];
  if (!targetIds.length) {
    message('请先在上方「1. 选择目标窗口编号」勾选至少一个环境窗口（如 #1）。', true);
    return;
  }
  const code = String(consoleCodeInput?.value || '').trim();
  if (!code) {
    message('请输入要运行的 JavaScript 代码。', true);
    consoleCodeInput?.focus();
    return;
  }

  saveConsoleHistory(code);
  const activePlugin = getActivePlugin();
  const runBtn = document.querySelector('#console-run-btn');
  pluginRunning = true;
  if (runBtn) runBtn.disabled = true;
  if (consoleRunStatus) consoleRunStatus.textContent = `正在 ${targetIds.length} 个窗口执行…`;

  try {
    const response = await window.gptSet.runPluginImageBatch({
      pluginId: activePlugin?.type === 'js-console' ? activePlugin.id : 'js-console-runner',
      environmentIds: targetIds,
      prompt: code,
      mode: 'generate',
    });
    const results = Array.isArray(response?.results) ? response.results : [];
    let hasSyntaxOrExecError = false;
    let copiedFromScript = '';

    for (const res of results) {
      if (res?.cleared) {
        consoleEntries = [];
      }
      if (res?.copiedText) {
        copiedFromScript = res.copiedText;
      }
      if (!res?.ok || res?.isError) {
        hasSyntaxOrExecError = true;
      } else {
        lastConsoleReturnText = String(res.resultText ?? '');
      }
      consoleEntries.push({ ...res, code });
    }
    if (consoleEntries.length > 120) {
      consoleEntries = consoleEntries.slice(-120);
    }

    renderConsoleOutput({ scrollToBottom: true });
    await refreshPluginState({ quiet: true });

    if (copiedFromScript) {
      await copyText(copiedFromScript).catch(() => {});
      message('📋 已通过控制台 copy() 将内容复制到系统剪贴板！');
    } else if (!hasSyntaxOrExecError) {
      message(`✅ JS 代码已在 ${results.length} 个环境窗口执行完毕。`);
    } else {
      message('控制台代码执行返回了错误，请查看控制台红色报错详情。', true);
    }

    if (consoleRunStatus) {
      const totalMs = results.reduce((acc, r) => acc + (Number(r?.durationMs) || 0), 0);
      consoleRunStatus.textContent = hasSyntaxOrExecError ? '执行返回异常' : `执行完成 (${totalMs}ms)`;
    }

    if (!hasSyntaxOrExecError && consoleCodeInput) {
      consoleCodeInput.value = '';
    }
  } catch (error) {
    if (consoleRunStatus) consoleRunStatus.textContent = '执行失败';
    message(errorText(error), true);
  } finally {
    pluginRunning = false;
    if (runBtn) runBtn.disabled = false;
    consoleCodeInput?.focus();
  }
}

document.querySelector('#console-run-btn')?.addEventListener('click', () => runConsoleCommand());
document.querySelector('#console-clear-btn')?.addEventListener('click', () => clearConsoleOutput());

document.querySelectorAll('.devtools-level-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    consoleLevelFilter = btn.dataset.consoleLevel || 'all';
    renderConsoleOutput();
  });
});

if (consoleFilterInput) {
  consoleFilterInput.addEventListener('input', () => {
    consoleTextFilter = consoleFilterInput.value;
    renderConsoleOutput();
  });
}

if (consoleSnippetSelect) {
  consoleSnippetSelect.addEventListener('change', () => {
    const key = consoleSnippetSelect.value;
    if (key && CONSOLE_SNIPPETS[key] && consoleCodeInput) {
      consoleCodeInput.value = CONSOLE_SNIPPETS[key];
      consoleCodeInput.focus();
    }
    consoleSnippetSelect.value = '';
  });
}

document.querySelector('#console-copy-last-btn')?.addEventListener('click', async () => {
  if (!lastConsoleReturnText) {
    message('当前还没有可复制的控制台返回值。', true);
    return;
  }
  try {
    await copyText(lastConsoleReturnText);
    message('📋 已复制最近一次控制台返回值！');
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#console-export-log-btn')?.addEventListener('click', async () => {
  if (!consoleEntries.length) {
    message('当前控制台还没有可导出的输出记录。', true);
    return;
  }
  try {
    const lines = consoleEntries.map((entry) => {
      const header = `[${formatClockTime(entry.completedAt)}] #${entry.environmentIndex} ${entry.environmentName} (${entry.durationMs || 0}ms)`;
      const cmd = `> ${entry.code || ''}`;
      const logs = (entry.logs || []).map((l) => `  [${l.level}] ${l.text}`).join('\n');
      const ret = entry.isError ? `✖ ${entry.errorText}` : `<- ${entry.resultText}`;
      return [header, cmd, logs, ret].filter(Boolean).join('\n');
    }).join('\n\n----------------------------------------\n\n');
    const saved = await window.gptSet.saveConsoleLog(lines);
    message(`💾 控制台日志已导出：${saved.filePath}`);
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#console-open-devtools-btn')?.addEventListener('click', async () => {
  const targetIds = [...selectedPluginEnvIds];
  if (!targetIds.length) {
    message('请先勾选至少一个目标环境窗口（如 #1）。', true);
    return;
  }
  try {
    const res = await window.gptSet.openPluginDevTools(targetIds);
    message(`🛠 已为 ${res.openedCount} 个环境窗口弹出原生 Chromium DevTools！`);
  } catch (error) {
    message(errorText(error), true);
  }
});

if (consoleOutputStream) {
  consoleOutputStream.addEventListener('click', async (event) => {
    const refillBtn = event.target.closest('button[data-console-refill]');
    if (refillBtn && consoleCodeInput) {
      const item = consoleEntries[Number(refillBtn.dataset.consoleRefill)];
      if (item?.code) {
        consoleCodeInput.value = item.code;
        consoleCodeInput.focus();
      }
      return;
    }
    const copyCmdBtn = event.target.closest('button[data-console-copy-cmd]');
    if (copyCmdBtn) {
      const item = consoleEntries[Number(copyCmdBtn.dataset.consoleCopyCmd)];
      if (item?.code) {
        await copyText(item.code).catch(() => {});
        message('📋 已复制该条控制台代码。');
      }
      return;
    }
    const copyRetBtn = event.target.closest('button[data-console-copy-ret]');
    if (copyRetBtn) {
      const item = consoleEntries[Number(copyRetBtn.dataset.consoleCopyRet)];
      if (item) {
        const text = item.isError ? item.errorText : String(item.resultText ?? 'undefined');
        await copyText(text).catch(() => {});
        message('📋 已复制该条执行结果。');
      }
    }
  });
}

if (consoleCodeInput) {
  consoleCodeInput.addEventListener('keydown', (event) => {
    if (event.isComposing) return;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      clearConsoleOutput();
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      runConsoleCommand();
      return;
    }

    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && consoleEnterToRunInput?.checked) {
      event.preventDefault();
      runConsoleCommand();
      return;
    }

    if (event.key === 'Tab') {
      event.preventDefault();
      const start = consoleCodeInput.selectionStart;
      const end = consoleCodeInput.selectionEnd;
      const val = consoleCodeInput.value;
      consoleCodeInput.value = `${val.slice(0, start)}  ${val.slice(end)}`;
      consoleCodeInput.selectionStart = start + 2;
      consoleCodeInput.selectionEnd = start + 2;
      return;
    }

    if (event.key === 'ArrowUp' && consoleCommandHistory.length > 0) {
      const beforeCursor = consoleCodeInput.value.slice(0, consoleCodeInput.selectionStart);
      if (!beforeCursor.includes('\n')) {
        event.preventDefault();
        if (consoleHistoryCursor === -1) {
          consoleDraftBeforeHistory = consoleCodeInput.value;
          consoleHistoryCursor = consoleCommandHistory.length - 1;
        } else if (consoleHistoryCursor > 0) {
          consoleHistoryCursor -= 1;
        }
        consoleCodeInput.value = consoleCommandHistory[consoleHistoryCursor];
        consoleCodeInput.selectionStart = consoleCodeInput.value.length;
        consoleCodeInput.selectionEnd = consoleCodeInput.value.length;
      }
      return;
    }

    if (event.key === 'ArrowDown' && consoleHistoryCursor !== -1) {
      const afterCursor = consoleCodeInput.value.slice(consoleCodeInput.selectionEnd);
      if (!afterCursor.includes('\n')) {
        event.preventDefault();
        if (consoleHistoryCursor < consoleCommandHistory.length - 1) {
          consoleHistoryCursor += 1;
          consoleCodeInput.value = consoleCommandHistory[consoleHistoryCursor];
        } else {
          consoleHistoryCursor = -1;
          consoleCodeInput.value = consoleDraftBeforeHistory;
        }
        consoleCodeInput.selectionStart = consoleCodeInput.value.length;
        consoleCodeInput.selectionEnd = consoleCodeInput.value.length;
      }
    }
  });
}

async function executePluginBatch(mode) {
  if (pluginRunning) return;
  const targetIds = [...selectedPluginEnvIds];
  if (!targetIds.length) {
    message('请至少勾选或输入一个目标窗口编号（例如 #1、#3）。', true);
    return;
  }
  const activePlugin = getActivePlugin();
  const genBtn = document.querySelector('#plugin-run-generate');
  const dlBtn = document.querySelector('#plugin-run-download-only');
  pluginRunning = true;
  if (genBtn) genBtn.disabled = true;
  if (dlBtn) dlBtn.disabled = true;
  pluginLiveProgress.clear();
  renderPluginProgress();
  if (pluginResultSummary) {
    pluginResultSummary.textContent = `正在使用「${activePlugin?.name || '插件'}」向 ${targetIds.length} 个窗口执行…`;
  }

  try {
    const response = await window.gptSet.runPluginImageBatch({
      pluginId: activePlugin?.id || 'multi-image-gen',
      environmentIds: targetIds,
      prompt: pluginPromptInput?.value || '',
      autoEnhance: pluginAutoEnhanceInput?.checked !== false,
      downloadDir: pluginDownloadDirInput?.value || '',
      mode,
    });
    const results = Array.isArray(response?.results) ? response.results : [];
    const successCount = results.filter((r) => r.ok).length;
    pluginGalleryItems = [...results, ...pluginGalleryItems].slice(0, 24);
    renderPluginGallery();
    await Promise.all([
      refreshEnvironments(),
      refreshPluginState({ quiet: true }),
      activePlugin?.type === 'remote-auth' ? refreshRemoteAccounts({ quiet: true }) : Promise.resolve(),
    ]);
    if (pluginResultSummary) {
      pluginResultSummary.textContent = response?.batchJsonPath
        ? `执行完成：成功导出 ${successCount} / ${results.length} 个账号 · 已保存 ${response.batchJsonPath}`
        : `执行完成：成功 ${successCount} / 共 ${results.length} 个窗口`;
    }
    message(
      activePlugin?.type === 'codex-auth-export'
        ? `✅ 已生成 ${successCount} 个账号的 Codex 认证文件，保存在：${response?.downloadDir || ''}`
        : response?.batchJsonPath
        ? `✅ 已成功导出 ${successCount} 个账号的 accessToken！JSON 文件：${response.batchJsonPath}`
        : successCount === results.length
          ? `插件「${activePlugin?.name || ''}」已成功在 ${successCount} 个窗口完成执行并回传结果！`
          : `执行完成：成功 ${successCount} 个，失败 ${results.length - successCount} 个。`,
      successCount === 0,
    );
  } catch (error) {
    if (pluginResultSummary) pluginResultSummary.textContent = '执行出错';
    message(errorText(error), true);
  } finally {
    pluginRunning = false;
    if (genBtn) genBtn.disabled = false;
    if (dlBtn) dlBtn.disabled = false;
  }
}

function latestValidTokenRecords() {
  const seen = new Set();
  const list = [];
  for (const item of pluginGalleryItems) {
    if (item?.ok && item.kind === 'token-export' && item.accessToken && !seen.has(item.environmentId)) {
      seen.add(item.environmentId);
      list.push(item);
    }
  }
  return list.sort((a, b) => (a.environmentIndex || 0) - (b.environmentIndex || 0));
}

document.querySelector('#oauth-paste-input-btn')?.addEventListener('click', async () => {
  const inputBox = document.querySelector('#oauth-authorize-input');
  const outputBox = document.querySelector('#oauth-callback-output');
  if (!inputBox) return;
  try {
    const clip = await navigator.clipboard.readText();
    if (!clip || !clip.trim()) {
      return message('当前剪贴板为空，请先复制认证跳转链接。', true);
    }
    inputBox.value = clip.trim();
    if (outputBox) outputBox.value = '';
    inputBox.focus();
    message('📋 已从剪贴板填入认证跳转链接！');
  } catch (error) {
    inputBox.focus();
    message('读取剪贴板失败，请在输入框按 Ctrl+V 粘贴。', true);
  }
});

document.querySelector('#oauth-clear-input-btn')?.addEventListener('click', () => {
  const inputBox = document.querySelector('#oauth-authorize-input');
  const outputBox = document.querySelector('#oauth-callback-output');
  if (inputBox) inputBox.value = '';
  if (outputBox) outputBox.value = '';
});

document.querySelector('#oauth-copy-output-btn')?.addEventListener('click', async () => {
  const outputBox = document.querySelector('#oauth-callback-output');
  const val = String(outputBox?.value || '').trim();
  if (!val) {
    return message('输出框当前还没有认证返回网址，请先执行跳转认证。', true);
  }
  try {
    await copyText(val);
    message('📋 已复制认证返回网址到系统剪贴板！');
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#oauth-run-btn')?.addEventListener('click', async () => {
  if (pluginRunning) return;
  const targetIds = [...selectedPluginEnvIds];
  if (!targetIds.length) {
    return message('请先在上方勾选至少一个要执行认证的目标账号窗口（例如 #1）。', true);
  }
  const inputBox = document.querySelector('#oauth-authorize-input');
  const outputBox = document.querySelector('#oauth-callback-output');
  const closeWinOpt = document.querySelector('#oauth-close-window');
  const autoCopyOpt = document.querySelector('#oauth-auto-copy');
  const rawAuthUrls = String(inputBox?.value || '').trim();
  if (!rawAuthUrls) {
    inputBox?.focus();
    return message('请先在输入框粘贴认证跳转网址（https://auth.openai.com/oauth/authorize?...）。', true);
  }

  const runBtn = document.querySelector('#oauth-run-btn');
  const activePlugin = getActivePlugin();
  pluginRunning = true;
  if (runBtn) runBtn.disabled = true;
  if (outputBox) outputBox.value = '';
  pluginLiveProgress.clear();
  renderPluginProgress();
  if (pluginResultSummary) {
    pluginResultSummary.textContent = `正在等待 ${targetIds.length} 个账号窗口完成认证跳转…`;
  }

  try {
    const response = await window.gptSet.runPluginImageBatch({
      pluginId: activePlugin?.id || 'oauth-callback-helper',
      environmentIds: targetIds,
      prompt: rawAuthUrls,
      autoEnhance: autoCopyOpt ? autoCopyOpt.checked : true,
      mode: (closeWinOpt && !closeWinOpt.checked) ? 'keep-window' : 'close-new-window',
    });
    const results = Array.isArray(response?.results) ? response.results : [];
    const okItems = results.filter((r) => r.ok && r.callbackUrl);
    const joinedUrls = okItems.map((r) => r.callbackUrl).join('\n');
    if (outputBox && joinedUrls) {
      outputBox.value = joinedUrls;
      outputBox.focus();
      outputBox.select();
    }
    if (joinedUrls && (autoCopyOpt ? autoCopyOpt.checked : true)) {
      await copyText(joinedUrls).catch(() => {});
    }
    pluginGalleryItems = [...results, ...pluginGalleryItems].slice(0, 24);
    renderPluginGallery();
    await Promise.all([
      refreshEnvironments(),
      refreshPluginState({ quiet: true }),
    ]);
    if (pluginResultSummary) {
      pluginResultSummary.textContent = `认证完成：成功获取 ${okItems.length} / ${results.length} 条返回网址`;
    }
    message(
      okItems.length
        ? `✅ 已成功获取 ${okItems.length} 条认证返回网址并输出到下方文本框${(autoCopyOpt ? autoCopyOpt.checked : true) ? '（已自动复制到剪贴板）' : ''}！`
        : '未能获取到认证返回网址，请检查窗口是否已完成登录授权。',
      okItems.length === 0,
    );
  } catch (error) {
    if (pluginResultSummary) pluginResultSummary.textContent = '认证执行出错';
    message(errorText(error), true);
  } finally {
    pluginRunning = false;
    if (runBtn) runBtn.disabled = false;
  }
});

document.querySelector('#plugin-run-generate')?.addEventListener('click', () => {
  const activePlugin = getActivePlugin();
  const mode = activePlugin?.type === 'remote-auth' ? 'push' : 'generate';
  executePluginBatch(mode);
});
document.querySelector('#plugin-run-download-only')?.addEventListener('click', () => {
  const activePlugin = getActivePlugin();
  const mode = (activePlugin?.type === 'token-export' || activePlugin?.type === 'codex-auth-export')
    ? 'silent'
    : activePlugin?.type === 'image-bridge'
      ? 'disable-bridge'
      : activePlugin?.type === 'region-align'
        ? 'clear-override'
        : activePlugin?.type === 'remote-auth'
          ? 'pull'
          : 'download-only';
  executePluginBatch(mode);
});

document.querySelector('#region-save-config-btn')?.addEventListener('click', async () => {
  try {
    const patch = {
      autoAlignOnOpen: Boolean(document.querySelector('#region-auto-align')?.checked),
      syncLocale: Boolean(document.querySelector('#region-sync-locale')?.checked),
      persistToEnvironment: Boolean(document.querySelector('#region-persist-env')?.checked),
      timeoutMs: Number.parseInt(document.querySelector('#region-timeout-ms')?.value || '2800', 10),
      cacheTtlMinutes: Number.parseInt(document.querySelector('#region-cache-ttl')?.value || '10', 10),
      apiEndpoints: document.querySelector('#region-api-endpoints')?.value || '',
      countryOverrides: document.querySelector('#region-country-overrides')?.value || '',
    };
    regionAlignConfig = await window.gptSet.updateRegionAlignConfig(patch);
    renderRegionAlignForm();
    message('🌐 IP 自动时区策略与 API 列表已保存生效！');
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#region-reset-config-btn')?.addEventListener('click', async () => {
  try {
    regionAlignConfig = await window.gptSet.resetRegionAlignConfig();
    renderRegionAlignForm();
    message('已恢复默认 IP 判断 API 地址列表与策略参数。');
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#plugin-copy-all-tokens')?.addEventListener('click', async () => {
  const valid = latestValidTokenRecords();
  if (!valid.length) return message('当前还没有已提取的有效 accessToken，请先点击「🔑 一键导出选中账号的 accessToken」。', true);
  try {
    await copyText(valid.map((item) => item.accessToken).join('\n'));
    message(`✅ 已复制 ${valid.length} 个账号的纯文本 accessToken（每行一个）！`);
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#plugin-copy-all-json')?.addEventListener('click', async () => {
  const activePlugin = getActivePlugin();
  if (activePlugin?.type === 'codex-auth-export') {
    const seen = new Set();
    const codexItems = [];
    for (const item of pluginGalleryItems) {
      if (item?.ok && item.kind === 'codex-auth-export' && item.authConfig && !seen.has(item.environmentId)) {
        seen.add(item.environmentId);
        codexItems.push(item);
      }
    }
    codexItems.sort((a, b) => (a.environmentIndex || 0) - (b.environmentIndex || 0));
    if (!codexItems.length) {
      return message('当前还没有已生成的 Codex 认证记录，请先点击「🔐 一键生成选中账号的 Codex 认证文件」。', true);
    }
    try {
      const payload = codexItems.length === 1
        ? codexItems[0].authConfig
        : codexItems.map((item) => ({
          index: item.environmentIndex,
          name: item.environmentName,
          email: item.email,
          planType: item.planType,
          filePath: item.filePath,
          auth: item.authConfig,
        }));
      await copyText(JSON.stringify(payload, null, 2));
      message(`✅ 已复制 ${codexItems.length} 个账号的 Codex 认证 JSON！`);
    } catch (error) {
      message(errorText(error), true);
    }
    return;
  }

  const valid = latestValidTokenRecords();
  if (!valid.length) return message('当前还没有已提取的有效 accessToken，请先点击「🔑 一键导出选中账号的 accessToken」。', true);
  try {
    const payload = valid.map((item) => ({
      index: item.environmentIndex,
      name: item.environmentName,
      email: item.email,
      expires: item.expires || undefined,
      accessToken: item.accessToken,
    }));
    await copyText(JSON.stringify(payload, null, 2));
    message(`✅ 已复制 ${valid.length} 个账号的 JSON 数组（含 "accessToken" 字段）！`);
  } catch (error) {
    message(errorText(error), true);
  }
});

if (pluginGallery) {
  pluginGallery.addEventListener('click', async (event) => {
    const target = event.target.closest('[data-gallery-action]');
    if (!target) return;
    const filePath = target.dataset.path;
    const recordId = target.dataset.recordId;
    const action = target.dataset.galleryAction;
    try {
      if (action === 'copy-oauth-callback') {
        const rec = pluginGalleryItems.find((r) => String(r.id) === String(recordId));
        if (!rec?.callbackUrl) throw new Error('未找到对应的回调网址记录。');
        await copyText(rec.callbackUrl);
        message(`✅ 已复制 #${rec.environmentIndex}「${rec.environmentName}」的认证返回网址！`);
      } else if (action === 'copy-codex-json') {
        const rec = pluginGalleryItems.find((r) => String(r.id) === String(recordId));
        if (!rec?.authJson) throw new Error('未找到对应的 Codex 认证记录。');
        await copyText(rec.authJson);
        message(`✅ 已复制 #${rec.environmentIndex}「${rec.environmentName}」的 Codex 认证 JSON！`);
      } else if (action === 'copy-token') {
        const rec = pluginGalleryItems.find((r) => String(r.id) === String(recordId));
        if (!rec?.accessToken) throw new Error('未找到对应的 accessToken 记录。');
        await copyText(rec.accessToken);
        message(`✅ 已复制 #${rec.environmentIndex}「${rec.environmentName}」的 accessToken！`);
      } else if (action === 'copy-token-json') {
        const rec = pluginGalleryItems.find((r) => String(r.id) === String(recordId));
        if (!rec?.accessToken) throw new Error('未找到对应的 accessToken 记录。');
        await copyText(JSON.stringify({
          index: rec.environmentIndex,
          name: rec.environmentName,
          email: rec.email,
          expires: rec.expires || undefined,
          accessToken: rec.accessToken,
        }, null, 2));
        message(`✅ 已复制 #${rec.environmentIndex}「${rec.environmentName}」的 JSON 对象！`);
      } else if (action === 'open-file') {
        await window.gptSet.openPluginFile(filePath);
      } else if (action === 'show-folder') {
        await window.gptSet.showPluginFileInFolder(filePath);
      }
    } catch (error) {
      message(errorText(error), true);
    }
  });
}

document.querySelector('#export-tokens-shortcut')?.addEventListener('click', async () => {
  const archivedTab = document.querySelector('.tab[data-filter="archived"]');
  if (archivedTab) showEnvironmentView(archivedTab);
  activePluginId = 'token-exporter';
  if (pluginNumberInput) pluginNumberInput.dataset.touched = '1';
  selectedPluginEnvIds.clear();
  const activeEnvs = environments.filter((env) => !env.archived);
  const pool = activeEnvs.length ? activeEnvs : environments;
  pool.forEach((env) => selectedPluginEnvIds.add(env.id));
  syncNumberInputFromSelection();
  await refreshPluginState({ quiet: true, syncPrompt: true });
  message(pool.length
    ? `已打开「账号 AccessToken 一键批量导出」插件并全选 ${pool.length} 个账号，点击「🔑 一键导出选中账号的 accessToken」即可执行！`
    : '已打开「账号 AccessToken 一键批量导出」插件，请先创建并登录环境。');
});

// ==================== 远端账号云登录与同步插件与快捷入口逻辑 ====================

function readRemoteAuthFormPayload() {
  return {
    serverUrl: String(document.querySelector('#remote-server-url')?.value || '').trim(),
    apiToken: String(document.querySelector('#remote-api-token')?.value || '').trim(),
    authHeaderName: String(document.querySelector('#remote-auth-header')?.value || 'Authorization').trim() || 'Authorization',
    timeoutMs: Number.parseInt(document.querySelector('#remote-timeout-ms')?.value || '10000', 10),
    allowInsecureHttp: Boolean(document.querySelector('#remote-allow-http')?.checked),
    autoPushOnClose: Boolean(document.querySelector('#remote-auto-push-close')?.checked),
    openWindowAfterPull: Boolean(document.querySelector('#remote-open-after-pull')?.checked),
    syncMetadataOnPull: Boolean(document.querySelector('#remote-sync-metadata')?.checked),
  };
}

function renderRemoteAuthForm() {
  if (!remoteAuthConfig) return;
  const urlEl = document.querySelector('#remote-server-url');
  const tokenEl = document.querySelector('#remote-api-token');
  const headerEl = document.querySelector('#remote-auth-header');
  const timeoutEl = document.querySelector('#remote-timeout-ms');
  const allowHttpEl = document.querySelector('#remote-allow-http');
  const autoPushEl = document.querySelector('#remote-auto-push-close');
  const openPullEl = document.querySelector('#remote-open-after-pull');
  const syncMetaEl = document.querySelector('#remote-sync-metadata');
  const statusEl = document.querySelector('#remote-conn-status');

  if (urlEl && !urlEl.matches(':focus')) urlEl.value = remoteAuthConfig.serverUrl || '';
  if (tokenEl && !tokenEl.matches(':focus')) tokenEl.value = remoteAuthConfig.apiToken || '';
  if (headerEl && !headerEl.matches(':focus')) headerEl.value = remoteAuthConfig.authHeaderName || 'Authorization';
  if (timeoutEl && !timeoutEl.matches(':focus')) timeoutEl.value = String(remoteAuthConfig.timeoutMs || 10000);
  if (allowHttpEl) allowHttpEl.checked = Boolean(remoteAuthConfig.allowInsecureHttp);
  if (autoPushEl) autoPushEl.checked = remoteAuthConfig.autoPushOnClose !== false;
  if (openPullEl) openPullEl.checked = remoteAuthConfig.openWindowAfterPull !== false;
  if (syncMetaEl) syncMetaEl.checked = remoteAuthConfig.syncMetadataOnPull !== false;
  if (statusEl) {
    statusEl.textContent = remoteAuthConfig.configured ? remoteAuthStatusText : '尚未配置远端服务器';
  }
}

function formatCredentialBadge(acc) {
  if (acc.credentialType === 'session-token') return '🔑 SessionToken';
  if (acc.credentialType === 'mixed' || acc.hasSessionToken) {
    return `🍪 Cookie (${acc.cookieCount || 0}) + Token`;
  }
  return `🍪 Cookie (${acc.cookieCount || 0})`;
}

function renderRemoteAccountItemsHtml(items, { isQuickDialog = false } = {}) {
  if (!remoteAuthConfig?.configured) {
    return '<div class="remote-empty-tip">尚未配置远端账号 API 服务器地址，请先填写服务器地址与 API Token 并保存。</div>';
  }
  if (!items.length) {
    return '<div class="remote-empty-tip">远端暂无匹配的账号记录。可先在本地登录后点击「☁️ 上传远端」，或展开下方表单直接录入 SessionToken / Cookie JSON。</div>';
  }
  return items.map((acc) => {
    const linkedBadge = acc.linkedEnvironmentIndex
      ? `<span class="plugin-badge">#${escapeHtml(String(acc.linkedEnvironmentIndex))} 已关联本地</span>`
      : '<span class="plugin-badge store-cloud">云端待拉取</span>';
    const credBadge = `<span class="plugin-tag">${escapeHtml(formatCredentialBadge(acc))}</span>`;
    const subBits = [
      acc.email ? `邮箱：${acc.email}` : '',
      acc.baseUrl || 'https://chatgpt.com/',
      acc.proxy ? `代理：${acc.proxy}` : '',
      `版本 v${acc.version || 1}`,
      `更新：${formatTime(acc.updatedAt)}`,
    ].filter(Boolean).join(' · ');
    return `
      <div class="remote-account-row" data-remote-id="${escapeHtml(acc.id)}">
        <div class="remote-account-info">
          <div class="remote-account-title">
            <strong title="${escapeHtml(acc.name)}">${escapeHtml(acc.name)}</strong>
            ${linkedBadge}
            ${credBadge}
          </div>
          <div class="remote-account-meta">${escapeHtml(subBits)}${acc.notes ? `<br>备注：${escapeHtml(acc.notes)}` : ''}</div>
        </div>
        <div class="remote-account-actions">
          <button type="button" class="primary small" data-remote-action="pull-login" data-remote-id="${escapeHtml(acc.id)}">🚀 拉取并登录</button>
          <button type="button" class="secondary small" data-remote-action="pull-silent" data-remote-id="${escapeHtml(acc.id)}">⬇ 仅同步 Cookie</button>
          ${isQuickDialog ? '' : `<button type="button" class="secondary danger small" data-remote-action="delete" data-remote-id="${escapeHtml(acc.id)}">删除</button>`}
        </div>
      </div>
    `;
  }).join('');
}

function filterRemoteAccounts(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return remoteAccounts;
  return remoteAccounts.filter((acc) => [acc.id, acc.name, acc.email, acc.notes, acc.baseUrl, acc.linkedEnvironmentName]
    .some((field) => String(field || '').toLowerCase().includes(q)));
}

function renderRemoteAccountsPage() {
  if (!remoteAccountsPage || !remotePageList || !remotePageEmpty) return;
  const summaryEl = document.querySelector('#remote-page-summary');
  const emptyTitle = document.querySelector('#remote-page-empty-title');
  const emptyDesc = document.querySelector('#remote-page-empty-desc');
  const configured = Boolean(remoteAuthConfig?.configured);
  if (summaryEl) {
    summaryEl.textContent = configured
      ? `${remoteAuthConfig.serverUrl} · ${remoteAuthStatusText}（点击「🚀 连接并打开」自动拉取最新登录态并打开独立窗口）`
      : '尚未配置远端账号 API 服务器，请先点击右侧「⚙️ 服务器配置」填入地址与令牌。';
  }

  const shown = configured ? filterRemoteAccounts(searchQuery) : [];
  remotePageEmpty.hidden = shown.length !== 0;
  remotePageList.hidden = shown.length === 0;

  if (!configured) {
    if (emptyTitle) emptyTitle.textContent = '尚未连接远端账号服务器';
    if (emptyDesc) emptyDesc.textContent = '点击「⚙️ 服务器配置」填写远端服务器地址与 API Token 后，即可在此直接启用服务器提供的账号。';
    remotePageList.innerHTML = '';
    return;
  }

  if (!shown.length) {
    if (searchQuery.trim() && remoteAccounts.length) {
      if (emptyTitle) emptyTitle.textContent = '没有匹配的远端账号';
      if (emptyDesc) emptyDesc.textContent = '换个搜索关键词，或清空搜索框查看全部服务器账号。';
    } else {
      if (emptyTitle) emptyTitle.textContent = '远端服务器当前有 0 个账号';
      if (emptyDesc) emptyDesc.textContent = '可点击下方「⬆️ 批量上传本地账号」把本机账号同步上云，或在网页控制台导入/添加账号后再刷新。';
    }
    remotePageList.innerHTML = '';
    return;
  }

  remotePageList.innerHTML = shown.map((acc, idx) => {
    const isOpen = acc.linkedEnvironmentId && openEnvironmentIds.has(acc.linkedEnvironmentId);
    const linkLabel = acc.linkedEnvironmentId
      ? (isOpen ? `🟢 窗口运行中（本地通道 #${acc.linkedEnvironmentIndex}）` : `🔗 已建立隔离通道（#${acc.linkedEnvironmentIndex}）`)
      : '☁️ 首次连接将自动创建隔离通道';
    return `
      <article class="card remote-account-card">
        <div class="card-head-row">
          <span class="env-index-badge remote-index-badge">☁️ #${idx + 1}</span>
          <h2 title="${escapeHtml(acc.name)}">${escapeHtml(acc.name)}</h2>
        </div>
        <p class="url" title="${escapeHtml(acc.baseUrl || 'https://chatgpt.com/')}">${escapeHtml(acc.baseUrl || 'https://chatgpt.com/')}</p>
        <div class="meta">
          凭证：${escapeHtml(formatCredentialBadge(acc))} · v${escapeHtml(String(acc.version || 1))}<br>
          ${acc.email ? `邮箱：${escapeHtml(acc.email)}<br>` : ''}
          代理：${acc.proxy ? escapeHtml(acc.proxy) : '跟随本机系统'} · 区域：${escapeHtml(acc.timezone || 'Asia/Shanghai')} (${escapeHtml(acc.locale || 'zh-CN')})<br>
          远端更新：${escapeHtml(formatTime(acc.updatedAt))}<br>
          状态：<span class="env-cloud-badge">${escapeHtml(linkLabel)}</span>
          ${acc.notes ? `<br>备注：${escapeHtml(acc.notes)}` : ''}
        </div>
        <div class="actions">
          <button class="primary" data-remote-action="pull-login" data-remote-id="${escapeHtml(acc.id)}">🚀 连接并打开</button>
          <button class="secondary" data-remote-action="pull-silent" data-remote-id="${escapeHtml(acc.id)}">🔄 刷新登录态</button>
          ${acc.linkedEnvironmentId ? `<button class="secondary" data-remote-action="push-linked" data-remote-id="${escapeHtml(acc.id)}" data-env-id="${escapeHtml(acc.linkedEnvironmentId)}">☁️ 回传最新</button>` : ''}
          <button class="secondary danger" data-remote-action="delete" data-remote-id="${escapeHtml(acc.id)}">删除远端</button>
        </div>
      </article>
    `;
  }).join('');
}

function renderRemoteAccountLists() {
  const workbenchList = document.querySelector('#remote-account-list');
  if (workbenchList) {
    workbenchList.innerHTML = renderRemoteAccountItemsHtml(filterRemoteAccounts(remoteAccountSearch), { isQuickDialog: false });
  }
  const quickList = document.querySelector('#remote-quick-list');
  if (quickList) {
    quickList.innerHTML = renderRemoteAccountItemsHtml(filterRemoteAccounts(remoteQuickSearch), { isQuickDialog: true });
  }
  const statusEl = document.querySelector('#remote-conn-status');
  if (statusEl) {
    statusEl.textContent = remoteAuthConfig?.configured ? remoteAuthStatusText : '尚未配置远端服务器';
  }
  if (currentView === 'environments' && filter === 'remote') {
    renderRemoteAccountsPage();
  }
}

function populateRemoteQuickTargetSelect() {
  const select = document.querySelector('#remote-quick-target-env');
  if (!select) return;
  const current = select.value;
  select.innerHTML = '<option value="">自动匹配已关联环境（未关联则新建隔离环境）</option>'
    + environments.map((env, idx) => (
      `<option value="${escapeHtml(env.id)}">覆盖写入 #${idx + 1} ${escapeHtml(env.name)}</option>`
    )).join('');
  if (environments.some((env) => env.id === current)) select.value = current;
}

async function refreshRemoteAccounts({ quiet = false } = {}) {
  if (!window.gptSet.listRemoteAccounts) return;
  if (!remoteAuthConfig?.configured) {
    remoteAccounts = [];
    remoteAuthStatusText = '尚未配置远端服务器';
    renderRemoteAccountLists();
    return;
  }
  try {
    const res = await window.gptSet.listRemoteAccounts();
    remoteAccounts = Array.isArray(res?.accounts) ? res.accounts : [];
    remoteAuthStatusText = `已连接 · ${remoteAccounts.length} 个远端账号`;
    renderRemoteAccountLists();
    const quickStatus = document.querySelector('#remote-quick-status');
    if (quickStatus) {
      quickStatus.textContent = `远端服务器：${remoteAuthConfig.serverUrl} · 共 ${remoteAccounts.length} 个账号（点击「🚀 拉取并登录」自动注入 Cookie 并打开窗口）`;
    }
  } catch (error) {
    remoteAuthStatusText = `连接失败：${errorText(error)}`;
    renderRemoteAccountLists();
    const quickStatus = document.querySelector('#remote-quick-status');
    if (quickStatus) {
      quickStatus.textContent = `读取远端账号失败：${errorText(error)}`;
    }
    if (!quiet) throw error;
  }
}

async function refreshRemoteAuthConfig() {
  if (!window.gptSet.getRemoteAuthConfig) return;
  try {
    remoteAuthConfig = await window.gptSet.getRemoteAuthConfig();
    renderRemoteAuthForm();
    if (remoteAuthConfig.configured) {
      await refreshRemoteAccounts({ quiet: true });
    } else {
      renderRemoteAccountLists();
    }
  } catch {
    // Ignore
  }
}

function openRemoteAuthPluginPage() {
  const archivedTab = document.querySelector('.tab[data-filter="archived"]');
  if (archivedTab) showEnvironmentView(archivedTab);
  activePluginId = 'remote-account-sync';
  refreshPluginState({ quiet: true, syncPrompt: true })
    .then(() => refreshRemoteAuthConfig())
    .catch(() => {});
}

async function openRemoteLoginQuickDialog() {
  if (!remoteLoginDialog) return;
  await refreshRemoteAuthConfig();
  populateRemoteQuickTargetSelect();
  const quickSearchInput = document.querySelector('#remote-quick-search');
  if (quickSearchInput) quickSearchInput.value = remoteQuickSearch;
  const quickStatus = document.querySelector('#remote-quick-status');
  if (!remoteAuthConfig?.configured) {
    if (quickStatus) {
      quickStatus.textContent = '尚未配置远端账号 API 服务器，请先点击右侧「⚙️ 配置插件」填写服务器地址与 API Token。';
    }
    renderRemoteAccountLists();
    remoteLoginDialog.showModal();
    return;
  }
  if (quickStatus) quickStatus.textContent = `正在从 ${remoteAuthConfig.serverUrl} 拉取远端账号列表…`;
  remoteLoginDialog.showModal();
  await refreshRemoteAccounts({ quiet: true });
}

async function handleRemoteAccountListAction(event, { fromQuickDialog = false } = {}) {
  const btn = event.target.closest('[data-remote-action]');
  if (!btn) return;
  const action = btn.dataset.remoteAction;
  const remoteId = btn.dataset.remoteId;
  if (!remoteId) return;

  const targetEnvSelect = fromQuickDialog ? document.querySelector('#remote-quick-target-env') : null;
  const targetEnvironmentId = targetEnvSelect ? targetEnvSelect.value : '';

  btn.disabled = true;
  try {
    if (action === 'pull-login' || action === 'pull-silent') {
      const openWindow = action === 'pull-login';
      message(openWindow ? '正在从远端拉取账号登录态并准备打开窗口…' : '正在后台拉取远端 Cookie 写入本地环境…');
      const res = await window.gptSet.pullRemoteAccountLogin({
        remoteAccountId: remoteId,
        targetEnvironmentId,
        openWindow,
      });
      await Promise.all([
        refreshEnvironments(),
        refreshPluginState({ quiet: true }),
        refreshRemoteAccounts({ quiet: true }),
      ]);
      populateRemoteQuickTargetSelect();
      if (fromQuickDialog && openWindow && remoteLoginDialog?.open) {
        remoteLoginDialog.close();
      }
      const envTag = res.createdNew ? `新建环境「${res.environmentName}」` : `环境「${res.environmentName}」`;
      message(res.loadError
        ? `已写入 ${res.cookiesInjected} 条 Cookie 到${envTag}，但窗口加载出错：${res.loadError}`
        : `✅ 已从远端拉取 ${res.cookiesInjected} 条 Cookie 到${envTag}${openWindow ? '并打开窗口' : ''}！`, Boolean(res.loadError));
    } else if (action === 'push-linked') {
      const envId = btn.dataset.envId;
      if (!envId) throw new Error('该远端账号尚未在本地打开过隔离通道。');
      message('正在将本地隔离通道的最新 Cookie 回传到远端服务器…');
      const res = await window.gptSet.pushEnvironmentToRemote(envId, { remoteAccountId: remoteId });
      await Promise.all([refreshEnvironments(), refreshRemoteAccounts({ quiet: true })]);
      message(`☁️ 已将最新登录态回传更新至远端服务器（${res.cookieCount} 条 Cookie）！`);
    } else if (action === 'delete') {
      const acc = remoteAccounts.find((item) => item.id === remoteId);
      if (!confirm(`确认从远端服务器删除账号「${acc?.name || remoteId}」？（不会删除本地环境，仅解除云端关联）`)) return;
      await window.gptSet.deleteRemoteAccount(remoteId);
      await Promise.all([refreshEnvironments(), refreshRemoteAccounts({ quiet: true })]);
      message(`已从远端服务器删除「${acc?.name || remoteId}」。`);
    }
  } catch (error) {
    message(errorText(error), true);
  } finally {
    btn.disabled = false;
  }
}

document.querySelector('#remote-toggle-token-btn')?.addEventListener('click', (event) => {
  const input = document.querySelector('#remote-api-token');
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  event.currentTarget.textContent = show ? '隐藏' : '显示';
});

document.querySelector('#remote-save-config-btn')?.addEventListener('click', async () => {
  try {
    remoteAuthConfig = await window.gptSet.updateRemoteAuthConfig(readRemoteAuthFormPayload());
    renderRemoteAuthForm();
    if (remoteAuthConfig.configured) {
      await refreshRemoteAccounts({ quiet: true });
      message('☁️ 远端账号 API 配置已保存并已尝试拉取账号列表！');
    } else {
      renderRemoteAccountLists();
      message('已保存配置（当前未填写远端服务器地址）。');
    }
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#remote-test-conn-btn')?.addEventListener('click', async (event) => {
  const btn = event.currentTarget;
  btn.disabled = true;
  try {
    const res = await window.gptSet.testRemoteAuthConnection(readRemoteAuthFormPayload());
    remoteAuthStatusText = `连接正常 · ${res.accountCount} 个账号 (${res.latencyMs}ms)`;
    renderRemoteAuthForm();
    message(`✅ 远端服务器连接成功！共 ${res.accountCount} 个账号 · 延迟 ${res.latencyMs}ms${res.encrypted ? ' · AES-256-GCM 加密存储' : ''}`);
  } catch (error) {
    remoteAuthStatusText = `连接失败：${errorText(error)}`;
    renderRemoteAuthForm();
    message(errorText(error), true);
  } finally {
    btn.disabled = false;
  }
});

document.querySelector('#remote-refresh-accounts-btn')?.addEventListener('click', async (event) => {
  const btn = event.currentTarget;
  btn.disabled = true;
  try {
    await refreshRemoteAccounts({ quiet: false });
    message(`🔄 已刷新远端账号列表（共 ${remoteAccounts.length} 个账号）。`);
  } catch (error) {
    message(errorText(error), true);
  } finally {
    btn.disabled = false;
  }
});

document.querySelector('#remote-account-search')?.addEventListener('input', (event) => {
  remoteAccountSearch = event.target.value || '';
  renderRemoteAccountLists();
});

document.querySelector('#remote-quick-search')?.addEventListener('input', (event) => {
  remoteQuickSearch = event.target.value || '';
  renderRemoteAccountLists();
});

document.querySelector('#remote-account-list')?.addEventListener('click', (event) => {
  handleRemoteAccountListAction(event, { fromQuickDialog: false });
});

document.querySelector('#remote-quick-list')?.addEventListener('click', (event) => {
  handleRemoteAccountListAction(event, { fromQuickDialog: true });
});

remotePageList?.addEventListener('click', (event) => {
  handleRemoteAccountListAction(event, { fromQuickDialog: false });
});

document.querySelector('#remote-page-refresh-btn')?.addEventListener('click', async (event) => {
  const btn = event.currentTarget;
  btn.disabled = true;
  try {
    await refreshRemoteAuthConfig();
    await refreshRemoteAccounts({ quiet: false });
    message(`🔄 已刷新远端服务器账号列表（共 ${remoteAccounts.length} 个账号）。`);
  } catch (error) {
    message(errorText(error), true);
  } finally {
    btn.disabled = false;
  }
});

document.querySelector('#remote-page-quick-dialog-btn')?.addEventListener('click', () => {
  openRemoteLoginQuickDialog().catch((error) => message(errorText(error), true));
});

function openRemoteBatchUploadWorkbench() {
  const archivedTab = document.querySelector('.tab[data-filter="archived"]');
  if (archivedTab) showEnvironmentView(archivedTab);
  activePluginId = 'remote-account-sync';
  if (pluginNumberInput) pluginNumberInput.dataset.touched = '1';
  selectedPluginEnvIds.clear();
  const localEnvs = environments.filter((env) => !env.archived && env.accountSource !== 'remote');
  localEnvs.forEach((env) => selectedPluginEnvIds.add(env.id));
  syncNumberInputFromSelection();
  refreshPluginState({ quiet: true, syncPrompt: true })
    .then(() => refreshRemoteAuthConfig())
    .catch(() => {});
  message(localEnvs.length
    ? `已为你全选 ${localEnvs.length} 个本地账号，点击「☁️ 批量上传选中本地环境 Cookie 到远端」即可一键同步上云！`
    : '已打开「远端账号云登录与同步」工作台。');
}

document.querySelector('#remote-page-batch-upload-btn')?.addEventListener('click', openRemoteBatchUploadWorkbench);
document.querySelector('#remote-page-empty-upload')?.addEventListener('click', openRemoteBatchUploadWorkbench);
document.querySelector('#remote-page-settings-btn')?.addEventListener('click', openRemoteAuthPluginPage);
document.querySelector('#remote-page-empty-settings')?.addEventListener('click', openRemoteAuthPluginPage);

document.querySelector('#remote-direct-submit-btn')?.addEventListener('click', async (event) => {
  const btn = event.currentTarget;
  btn.disabled = true;
  try {
    const payload = {
      name: document.querySelector('#remote-direct-name')?.value?.trim() || '',
      email: document.querySelector('#remote-direct-email')?.value?.trim() || '',
      baseUrl: document.querySelector('#remote-direct-baseurl')?.value?.trim() || 'https://chatgpt.com/',
      proxy: document.querySelector('#remote-direct-proxy')?.value?.trim() || '',
      sessionToken: document.querySelector('#remote-direct-token')?.value?.trim() || '',
      cookiesJson: document.querySelector('#remote-direct-cookies')?.value?.trim() || '',
    };
    const account = await window.gptSet.createRemoteAccountDirect(payload);
    ['#remote-direct-name', '#remote-direct-email', '#remote-direct-proxy', '#remote-direct-token', '#remote-direct-cookies']
      .forEach((sel) => { const el = document.querySelector(sel); if (el) el.value = ''; });
    await refreshRemoteAccounts({ quiet: true });
    message(`☁️ 已将远端账号「${account.name}」加密上传至服务器！`);
  } catch (error) {
    message(errorText(error), true);
  } finally {
    btn.disabled = false;
  }
});

document.querySelector('#remote-login-shortcut')?.addEventListener('click', () => {
  const remoteTab = document.querySelector('.tab[data-filter="remote"]');
  if (remoteTab) {
    showEnvironmentView(remoteTab);
    return;
  }
  openRemoteLoginQuickDialog().catch((error) => message(errorText(error), true));
});

document.querySelector('#close-remote-login-dialog')?.addEventListener('click', () => remoteLoginDialog?.close());
document.querySelector('#cancel-remote-login-dialog')?.addEventListener('click', () => remoteLoginDialog?.close());
document.querySelector('#remote-quick-refresh-btn')?.addEventListener('click', async (event) => {
  const btn = event.currentTarget;
  btn.disabled = true;
  try {
    await refreshRemoteAccounts({ quiet: false });
  } catch (error) {
    message(errorText(error), true);
  } finally {
    btn.disabled = false;
  }
});
document.querySelector('#remote-quick-open-settings-btn')?.addEventListener('click', () => {
  remoteLoginDialog?.close();
  openRemoteAuthPluginPage();
});

if (window.gptSet.onRemoteAuthSyncEvent) {
  window.gptSet.onRemoteAuthSyncEvent((event) => {
    refreshEnvironments().catch(() => {});
    refreshRemoteAccounts({ quiet: true }).catch(() => {});
    if (event?.type === 'pushed' && event?.source === 'auto-close') {
      message(`☁️ 关闭窗口后已自动将「${event.environmentName}」最新登录态（${event.cookieCount} 条 Cookie）回传至远端服务器。`);
    } else if (event?.type === 'auto-push-error') {
      message(`关闭窗口自动回传「${event.environmentName}」Cookie 失败：${event.error}`, true);
    }
  });
}

// ==================== KeepChatGPT 独立功能中心逻辑 ====================

let keepStateSnapshot = null;

function renderKeepPage(state) {
  if (!keepPage || !state?.config) return;
  keepStateSnapshot = state;
  const cfg = state.config;
  const winItems = Array.isArray(state.windows) ? state.windows : [];
  const openWins = winItems.filter((w) => w.isOpen);
  const activeWins = openWins.filter((w) => w.active);
  const totalBlocked = openWins.reduce((sum, w) => sum + (Number(w.blockedTrackingCount) || 0), 0);
  const totalSanitized = openWins.reduce((sum, w) => sum + (Number(w.sanitizedCount) || 0), 0);

  const badge = document.querySelector('#keep-master-badge');
  if (badge) {
    badge.textContent = cfg.enabled ? '已全局启用 · v35.0 内核' : '已全局暂停 · v35.0 内核';
    badge.classList.toggle('uninstalled', !cfg.enabled);
  }

  const kpiMode = document.querySelector('#keep-kpi-mode');
  if (kpiMode) {
    kpiMode.textContent = !cfg.enabled
      ? '已关闭'
      : cfg.autoInject
        ? '打开窗口自动挂载'
        : '仅手动同步挂载';
  }
  const kpiInterval = document.querySelector('#keep-kpi-interval');
  if (kpiInterval) {
    kpiInterval.textContent = cfg.enabled && cfg.keepAlive ? `每 ${cfg.intervalSeconds} 秒静默保活` : '自动保活已关闭';
  }
  const kpiWindows = document.querySelector('#keep-kpi-windows');
  if (kpiWindows) {
    kpiWindows.textContent = `${activeWins.length} / ${openWins.length} 个打开窗口`;
  }
  const kpiStats = document.querySelector('#keep-kpi-stats');
  if (kpiStats) {
    kpiStats.textContent = `拦截 ${totalBlocked} · 脱敏 ${totalSanitized}`;
  }

  keepPage.querySelectorAll('input[data-keep-toggle]').forEach((input) => {
    const key = input.dataset.keepToggle;
    if (key in cfg) input.checked = Boolean(cfg[key]);
  });

  const intervalInput = document.querySelector('#keep-interval-input');
  if (intervalInput && !intervalInput.matches(':focus')) {
    intervalInput.value = String(cfg.intervalSeconds || 50);
  }

  const rulesInput = document.querySelector('#keep-rules-textarea');
  if (rulesInput && !rulesInput.matches(':focus')) {
    rulesInput.value = String(cfg.dataSecRules || '');
  }

  const hueSlider = document.querySelector('#keep-hue-slider');
  const hueLabel = document.querySelector('#keep-hue-label');
  if (hueSlider && !hueSlider.matches(':active')) {
    hueSlider.value = String(cfg.buttonHue || 0);
  }
  if (hueLabel) {
    const h = Number(cfg.buttonHue) || 0;
    hueLabel.textContent = h === 0 ? '0°（默认色调）' : `${h > 0 ? '+' : ''}${h}°`;
  }

  const winSummary = document.querySelector('#keep-window-summary');
  if (winSummary) {
    winSummary.textContent = openWins.length
      ? `当前打开 ${openWins.length} 个环境，已挂载 ${activeWins.length} 个`
      : '暂无已打开的环境窗口';
  }

  const winListEl = document.querySelector('#keep-window-list');
  if (winListEl) {
    const visibleCandidates = [
      ...openWins,
      ...winItems.filter((w) => !w.isOpen && !w.archived).slice(0, 8),
    ];
    if (!visibleCandidates.length) {
      winListEl.innerHTML = '<div class="muted-text">还没有可用环境，请先创建浏览器环境。</div>';
    } else {
      winListEl.innerHTML = visibleCandidates.map((w) => {
        let statusLine = '⚪ 窗口未打开';
        if (w.isOpen) {
          if (w.nonChatPage) {
            statusLine = '🟡 当前在结账/外部页（返回 ChatGPT 自动生效）';
          } else if (w.active) {
            statusLine = `🟢 已挂载 · 保活 ${w.keepAliveCount} 次 · 拦截 ${w.blockedTrackingCount} 次`;
          } else {
            statusLine = '⚪ 已打开但未挂载';
          }
        }
        return `
          <div class="keep-win-row">
            <div class="keep-win-meta">
              <strong title="#${escapeHtml(w.index)} ${escapeHtml(w.name)}">#${escapeHtml(w.index)} ${escapeHtml(w.name)}</strong>
              <small>${escapeHtml(statusLine)}</small>
            </div>
            <div class="keep-win-actions">
              ${w.isOpen
                ? (w.active
                  ? `<button type="button" class="secondary small" data-keep-win-action="apply" data-id="${escapeHtml(w.environmentId)}">重刷</button>
                     <button type="button" class="secondary small danger" data-keep-win-action="teardown" data-id="${escapeHtml(w.environmentId)}">卸载</button>`
                  : `<button type="button" class="primary small" data-keep-win-action="apply" data-id="${escapeHtml(w.environmentId)}">立即挂载</button>`)
                : `<button type="button" class="secondary small" data-keep-win-action="open-apply" data-id="${escapeHtml(w.environmentId)}">打开并挂载</button>`
              }
            </div>
          </div>
        `;
      }).join('');
    }
  }
}

async function refreshKeepState({ quiet = false } = {}) {
  if (!window.gptSet.getKeepState) return;
  try {
    const state = await window.gptSet.getKeepState();
    renderKeepPage(state);
  } catch (error) {
    if (!quiet) message(errorText(error), true);
  }
}

async function saveKeepPatch(patch, noticeLabel = 'KeepChatGPT 配置已更新') {
  try {
    const res = await window.gptSet.updateKeepConfig(patch);
    if (res?.state) renderKeepPage(res.state);
    else await refreshKeepState({ quiet: true });
    const syncNote = res?.syncedCount ? `（已实时同步至 ${res.syncedCount} 个活动窗口）` : '';
    message(`🛡️ ${noticeLabel}${syncNote}`);
  } catch (error) {
    message(errorText(error), true);
  }
}

if (keepPage) {
  keepPage.addEventListener('change', (event) => {
    const toggle = event.target.closest('input[data-keep-toggle]');
    if (!toggle) return;
    const key = toggle.dataset.keepToggle;
    saveKeepPatch({ [key]: toggle.checked });
  });

  keepPage.addEventListener('click', async (event) => {
    const presetBtn = event.target.closest('button[data-keep-preset-interval]');
    if (presetBtn) {
      const sec = Number.parseInt(presetBtn.dataset.keepPresetInterval, 10);
      const input = document.querySelector('#keep-interval-input');
      if (input) input.value = String(sec);
      await saveKeepPatch({ intervalSeconds: sec }, `保活间隔已设为 ${sec} 秒`);
      return;
    }

    const winBtn = event.target.closest('button[data-keep-win-action]');
    if (winBtn) {
      const action = winBtn.dataset.keepWinAction;
      const envId = winBtn.dataset.id;
      winBtn.disabled = true;
      try {
        const res = await window.gptSet.applyKeepToEnvironments({
          environmentIds: [envId],
          openIfClosed: action === 'open-apply',
          mode: action === 'teardown' ? 'teardown' : 'apply',
        });
        if (res?.state) renderKeepPage(res.state);
        message(action === 'teardown' ? '已从该窗口卸载 KeepChatGPT 效果。' : '🛡️ 已在目标环境窗口挂载 KeepChatGPT 增强！');
      } catch (error) {
        message(errorText(error), true);
      } finally {
        winBtn.disabled = false;
      }
    }
  });
}

document.querySelector('#keep-save-interval-btn')?.addEventListener('click', () => {
  const sec = Number.parseInt(document.querySelector('#keep-interval-input')?.value || '50', 10);
  if (!Number.isFinite(sec) || sec < 10 || sec > 3600) {
    message('保活间隔建议填写 10 ~ 3600 秒之间的整数。', true);
    return;
  }
  saveKeepPatch({ intervalSeconds: sec }, `保活间隔已设为 ${sec} 秒`);
});

document.querySelector('#keep-save-rules-btn')?.addEventListener('click', () => {
  const rules = document.querySelector('#keep-rules-textarea')?.value || '';
  saveKeepPatch({ dataSecRules: rules }, '敏感数据正则脱敏规则已保存');
});

document.querySelector('#keep-reset-rules-btn')?.addEventListener('click', async () => {
  try {
    const res = await window.gptSet.resetKeepRules();
    if (res?.state) renderKeepPage(res.state);
    message('已恢复默认敏感数据脱敏规则。');
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#keep-hue-slider')?.addEventListener('input', (event) => {
  const h = Number(event.target.value) || 0;
  const hueLabel = document.querySelector('#keep-hue-label');
  if (hueLabel) hueLabel.textContent = h === 0 ? '0°（默认色调）' : `${h > 0 ? '+' : ''}${h}°`;
});

document.querySelector('#keep-hue-slider')?.addEventListener('change', (event) => {
  const h = Number(event.target.value) || 0;
  saveKeepPatch({ buttonHue: h }, `徽标色调偏移已设为 ${h}°`);
});

document.querySelector('#keep-sync-open-btn')?.addEventListener('click', async () => {
  try {
    const res = await window.gptSet.applyKeepToEnvironments({ mode: 'apply' });
    if (res?.state) renderKeepPage(res.state);
    const applied = (res?.results || []).filter((r) => r.ok && !r.skipped).length;
    message(applied ? `⚡ 已向 ${applied} 个打开的 ChatGPT 窗口同步 KeepChatGPT 增强配置！` : '当前没有处于 ChatGPT 对话页的活动窗口，打开任意环境即可自动生效。');
  } catch (error) {
    message(errorText(error), true);
  }
});

document.querySelector('#keep-refresh-btn')?.addEventListener('click', async () => {
  await refreshKeepState();
  message('已刷新 KeepChatGPT 运行与挂载状态。');
});

document.querySelector('#keep-chatgpt-tab')?.addEventListener('click', () => {
  showKeepPage().catch((error) => message(errorText(error), true));
});

// ==================== 原有事件绑定 ====================

document.querySelector('#add').onclick = () => openEnvironmentDialog();
document.querySelector('#empty-add').onclick = () => openEnvironmentDialog();
document.querySelector('#close-dialog').onclick = () => environmentDialog.close();
document.querySelector('#cancel').onclick = () => environmentDialog.close();
document.querySelector('#close-mcp-dialog').onclick = () => mcpDialog.close();
document.querySelector('#cancel-mcp').onclick = () => mcpDialog.close();

document.querySelector('#import').onclick = async () => {
  try {
    const count = await window.gptSet.importConfig();
    if (count) {
      await refreshEnvironments();
      message(`已导入 ${count} 个环境，未包含会话数据。`);
    }
  } catch (error) {
    message(errorText(error), true);
  }
};

document.querySelector('#export').onclick = async () => {
  try {
    if (await window.gptSet.exportConfig()) message('配置已导出（不含会话数据）。');
  } catch (error) {
    message(errorText(error), true);
  }
};

document.querySelector('#clean-cache').onclick = async () => {
  if (!confirm('确认清理所有环境的浏览器缓存及已删除环境的孤立分区目录？\n\n所有账号的 Cookie 与登录态将被完整保留。')) return;
  const button = document.querySelector('#clean-cache');
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = '🧹 清理中…';
  try {
    const result = await window.gptSet.cleanCache();
    const freedMb = ((Number(result?.freedBytes) || 0) / (1024 * 1024)).toFixed(1);
    const afterMb = ((Number(result?.afterBytes) || 0) / (1024 * 1024)).toFixed(1);
    const parts = [
      `缓存清理完成：释放 ${freedMb} MB（当前剩余 ${afterMb} MB）`,
      `已保留 ${result?.activePartitions ?? 0} 个活跃环境登录态`,
    ];
    if (result?.removedOrphanPartitions > 0) {
      parts.push(`移除 ${result.removedOrphanPartitions} 个孤立分区`);
    }
    if (result?.skippedLockedCount > 0) {
      parts.push(`跳过 ${result.skippedLockedCount} 个占用中文件（关闭对应窗口后可再次清理）`);
    }
    message(parts.join('，') + '。');
  } catch (error) {
    message(errorText(error), true);
  } finally {
    button.textContent = originalText;
    button.disabled = false;
  }
};

document.querySelector('#import-sessions').onclick = async () => {
  if (!confirm('登录态文件包含账号 Cookie。仅导入你信任且由 GPT Set 导出的文件；导入后会创建新的独立环境。继续？')) return;
  const button = document.querySelector('#import-sessions');
  button.disabled = true;
  try {
    const result = await window.gptSet.importSessions();
    if (result) {
      await refreshEnvironments();
      message(`已导入 ${result.environments} 个环境和 ${result.cookies} 个 Cookie。`);
    }
  } catch (error) {
    message(errorText(error), true);
  } finally {
    button.disabled = false;
  }
};

document.querySelector('#export-sessions').onclick = async () => {
  if (!environments.length) return message('没有可导出的浏览器环境。', true);
  if (!confirm('导出的登录态文件包含可用于登录账号的 Cookie。请只保存到可信位置。继续？')) return;
  const button = document.querySelector('#export-sessions');
  button.disabled = true;
  try {
    const result = await window.gptSet.exportSessions();
    if (result) message(`已导出 ${result.environments} 个环境和 ${result.cookies} 个 Cookie。`);
  } catch (error) {
    message(errorText(error), true);
  } finally {
    button.disabled = false;
  }
};

document.querySelectorAll('.tab[data-filter]').forEach((tab) => {
  tab.onclick = () => showEnvironmentView(tab);
});
environmentSearch.addEventListener('input', () => {
  searchQuery = environmentSearch.value;
  renderEnvironments();
});
document.querySelector('#mcp-address').onclick = () => showMcpPage().catch((error) => message(errorText(error), true));
document.querySelector('#manage-mcp').onclick = () => showMcpPage().catch((error) => message(errorText(error), true));
document.querySelector('#plugin-mcp-open-manager').onclick = async () => {
  try {
    if (!isLocalMcpInstalled()) {
      await window.gptSet.setPluginInstalled('local-file-mcp', true);
      await refreshPluginState({ quiet: true });
    }
    await showMcpPage();
  } catch (error) {
    message(errorText(error), true);
  }
};
document.querySelector('#plugin-mcp-start-all').onclick = async () => {
  try {
    if (!isLocalMcpInstalled()) {
      await window.gptSet.setPluginInstalled('local-file-mcp', true);
      await refreshPluginState({ quiet: true });
    }
    await performAllMcp('start');
  } catch (error) {
    message(errorText(error), true);
  }
};
document.querySelector('#plugin-mcp-stop-all').onclick = () => performAllMcp('stop');
document.querySelector('#add-mcp').onclick = () => openMcpDialog();
document.querySelector('#empty-add-mcp').onclick = () => openMcpDialog();
document.querySelector('#start-all-mcp').onclick = () => performAllMcp('start');
document.querySelector('#stop-all-mcp').onclick = () => performAllMcp('stop');

environmentList.onclick = (event) => {
  const button = event.target.closest('button[data-action]');
  if (button) performEnvironmentAction(button.dataset.action, button.dataset.id);
};

mcpList.onclick = (event) => {
  const button = event.target.closest('button[data-mcp-action]');
  if (button && !button.disabled) performMcpAction(button.dataset.mcpAction, button.dataset.id);
};

document.querySelector('#pick-mcp-workspace').onclick = async () => {
  try {
    const picked = selectedWorkspace(await window.gptSet.pickMcpWorkspace(mcpField('workspaceRoot').value));
    if (picked) mcpField('workspaceRoot').value = picked;
  } catch (error) {
    document.querySelector('#mcp-form-error').textContent = errorText(error);
  }
};

document.querySelector('#find-mcp-port').onclick = async () => {
  const button = document.querySelector('#find-mcp-port');
  button.disabled = true;
  try {
    const port = selectedPort(await window.gptSet.findMcpPort(Number(mcpField('port').value) || 8787));
    if (!port) throw new Error('没有找到可用端口。');
    mcpField('port').value = port;
    document.querySelector('#mcp-form-error').textContent = '';
  } catch (error) {
    document.querySelector('#mcp-form-error').textContent = errorText(error);
  } finally {
    button.disabled = false;
  }
};

environmentForm.onsubmit = async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(environmentForm));
  data.mcpInstanceId = environmentField('mcpInstanceId').value || '';
  const id = editingEnvironmentId;
  try {
    if (id) await window.gptSet.update(id, data);
    else await window.gptSet.create(data);
    environmentDialog.close();
    editingEnvironmentId = null;
    await refreshEnvironments();
    message(id ? '环境已更新。' : '环境已创建。');
  } catch (error) {
    message(errorText(error, '保存失败。'), true);
  }
};

mcpForm.onsubmit = async (event) => {
  event.preventDefault();
  const errorNode = document.querySelector('#mcp-form-error');
  const port = Number(mcpField('port').value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    errorNode.textContent = '端口必须是 1024–65535 之间的整数。';
    return;
  }
  const data = {
    name: mcpField('name').value.trim(),
    workspaceRoot: mcpField('workspaceRoot').value.trim(),
    port,
    autoStart: mcpField('autoStart').checked,
  };
  const id = editingMcpId;
  const submitButton = mcpForm.querySelector('button[value="default"]');
  submitButton.disabled = true;
  errorNode.textContent = '';
  try {
    if (id) await window.gptSet.updateMcpInstance(id, data);
    else await window.gptSet.createMcpInstance(data);
    mcpDialog.close();
    editingMcpId = null;
    await refreshMcpInstances();
    message(id ? 'MCP 实例已更新。' : 'MCP 实例已创建。');
  } catch (error) {
    errorNode.textContent = errorText(error, '保存失败。');
  } finally {
    submitButton.disabled = false;
  }
};

refreshAll()
  .then(() => {
    if (window.gptSet.refreshPluginStore) {
      window.gptSet.refreshPluginStore()
        .then(() => refreshPluginState({ quiet: true }))
        .catch(() => {});
    }
  })
  .catch((error) => message(errorText(error), true));

setInterval(() => {
  if (!document.hidden) {
    if (isLocalMcpInstalled()) {
      refreshMcpInstances({ quiet: true });
    }
    if (currentView === 'environments' && filter === 'archived') {
      refreshPluginState({ quiet: true });
    } else if (currentView === 'keep') {
      refreshKeepState({ quiet: true });
    }
  }
}, 3000);
