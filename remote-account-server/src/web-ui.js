function renderWebAdminHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GPT Set · 远端账号管理控制台</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #080f1d;
      --panel: #0f1a2e;
      --panel-2: #13213a;
      --border: #23375a;
      --text: #eaf2ff;
      --muted: #8ea5c9;
      --accent: #3b82f6;
      --accent-hover: #2563eb;
      --ok: #4ade80;
      --danger: #f87171;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      padding: 18px 28px;
      border-bottom: 1px solid var(--border);
      background: #0b1425;
      flex-wrap: wrap;
    }
    header h1 { margin: 0; font-size: 20px; }
    header p { margin: 4px 0 0; font-size: 12.5px; color: var(--muted); }
    .header-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    main { max-width: 1120px; margin: 0 auto; padding: 22px 24px 48px; }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px;
      margin-bottom: 18px;
    }
    .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .between { justify-content: space-between; }
    .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    @media (max-width: 760px) { .grid2 { grid-template-columns: 1fr; } }
    label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: #c4d6f4; }
    input, textarea, select {
      width: 100%;
      background: #081020;
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 8px;
      padding: 9px 11px;
      font-size: 13px;
      font-family: inherit;
    }
    textarea { font-family: Consolas, "Cascadia Mono", monospace; font-size: 12px; resize: vertical; }
    input:focus, textarea:focus, select:focus { outline: none; border-color: var(--accent); }
    button {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 14px;
      font-size: 13px;
      cursor: pointer;
      color: var(--text);
      background: #172744;
      transition: background 0.15s ease;
    }
    button:hover { background: #1e3357; }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
    button.primary:hover { background: var(--accent-hover); }
    button.danger { border-color: #6b2934; color: #fca5a5; background: #2c131b; }
    button.danger:hover { background: #411b27; }
    button.small { padding: 5px 10px; font-size: 12px; }
    .badge {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 2px 9px; border-radius: 999px; font-size: 11.5px;
      background: #132c4e; border: 1px solid #2b5a94; color: #86cbff;
    }
    .badge.ok { background: #103322; border-color: #216e43; color: var(--ok); }
    .muted { color: var(--muted); font-size: 12.5px; }
    #notice {
      display: none;
      margin-bottom: 16px;
      padding: 10px 14px;
      border-radius: 9px;
      font-size: 13px;
      border: 1px solid #255a3b;
      background: #0d2a1c;
      color: #a7f3d0;
    }
    #notice.error { border-color: #7f2934; background: #2c1218; color: #fecaca; }
    .account-list { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; }
    .account-item {
      display: flex; justify-content: space-between; align-items: center; gap: 14px;
      padding: 13px 15px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--panel-2);
      flex-wrap: wrap;
    }
    .account-info { flex: 1; min-width: 260px; }
    .account-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
    .account-title strong { font-size: 14.5px; }
    .account-meta { font-size: 12px; color: var(--muted); line-height: 1.5; word-break: break-all; }
    .empty {
      text-align: center; padding: 28px 16px; color: var(--muted);
      border: 1px dashed var(--border); border-radius: 10px; font-size: 13px;
    }
    dialog {
      background: var(--panel); color: var(--text);
      border: 1px solid var(--border); border-radius: 14px;
      width: min(680px, 94vw); padding: 20px;
    }
    dialog::backdrop { background: rgba(3, 8, 18, 0.75); }
    pre {
      background: #070d19; border: 1px solid var(--border); border-radius: 8px;
      padding: 12px; overflow: auto; max-height: 300px; font-size: 12px; color: #9dd5ff;
      white-space: pre-wrap; word-break: break-all;
    }
    .kpi-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
    @media (max-width: 720px) { .kpi-row { grid-template-columns: 1fr; } }
    .kpi { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
    .kpi span { display: block; font-size: 12px; color: var(--muted); }
    .kpi strong { display: block; margin-top: 6px; font-size: 19px; }
    [hidden] { display: none !important; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>☁️ GPT Set 远端账号管理控制台</h1>
      <p>AES-256-GCM 静态加密存储 · 兼容完整 Cookie 会话包与单条 SessionToken · 供本地 GPT Set 客户端 API 调用登录</p>
    </div>
    <div class="header-right">
      <span id="status-badge" class="badge">未验证令牌</span>
      <button id="copy-client-cfg-btn" class="small" hidden>📋 复制客户端连接信息</button>
      <button id="logout-btn" class="small danger" hidden>退出令牌</button>
    </div>
  </header>

  <main>
    <div id="notice" role="status" aria-live="polite"></div>

    <!-- 登录鉴权卡片 -->
    <section id="auth-section" class="card">
      <h2 style="margin:0 0 8px;font-size:16px;">🔐 验证 API 访问令牌</h2>
      <p class="muted" style="margin:0 0 14px;">输入服务端配置的 <code>API_TOKEN</code>（首次启动会自动打印在控制台并保存在 <code>data/.api-token</code>）。令牌仅缓存在当前浏览器标签页会话中。</p>
      <div class="row">
        <input id="token-input" type="password" placeholder="粘贴 API_TOKEN…" style="flex:1;min-width:240px;" />
        <button type="button" id="toggle-token-btn">显示</button>
        <button type="button" id="login-btn" class="primary">验证并进入控制台</button>
      </div>
    </section>

    <!-- 主管理控制台 -->
    <section id="app-section" hidden>
      <div class="kpi-row">
        <div class="kpi">
          <span>服务端地址（填入 GPT Set 插件）</span>
          <strong id="kpi-url" style="font-size:15px;word-break:break-all;">—</strong>
        </div>
        <div class="kpi">
          <span>远端已存账号数</span>
          <strong id="kpi-count">0</strong>
        </div>
        <div class="kpi">
          <span>存储安全状态</span>
          <strong style="color:var(--ok);font-size:15px;">AES-256-GCM 加密已启用</strong>
        </div>
      </div>

      <section class="card">
        <div class="row between">
          <div class="row" style="flex:1;">
            <input id="search-input" type="search" placeholder="搜索账号名称、邮箱、备注或站点地址…" style="flex:1;min-width:220px;" />
            <button type="button" id="refresh-btn">🔄 刷新列表</button>
          </div>
          <div class="row">
            <label style="flex-direction:row;align-items:center;cursor:pointer;">
              <input id="import-json-file" type="file" accept=".json" hidden />
              <button type="button" id="import-json-btn">📥 导入登录态 JSON</button>
            </label>
            <button type="button" id="add-account-btn" class="primary">+ 新增远端账号</button>
          </div>
        </div>
        <div id="account-list" class="account-list"></div>
      </section>
    </section>
  </main>

  <!-- 新增 / 编辑账号弹窗 -->
  <dialog id="account-dialog">
    <form id="account-form">
      <div class="row between" style="margin-bottom:14px;">
        <h2 id="dialog-title" style="margin:0;font-size:17px;">新增远端账号</h2>
        <button type="button" class="small" id="close-dialog-btn">关闭</button>
      </div>
      <div class="grid2" style="margin-bottom:12px;">
        <label>账号名称（必填）<input id="f-name" required maxlength="80" placeholder="例如：工作账号 #1" /></label>
        <label>邮箱 / 标签（可选）<input id="f-email" maxlength="160" placeholder="user@example.com" /></label>
      </div>
      <div class="grid2" style="margin-bottom:12px;">
        <label>站点地址<input id="f-baseurl" type="url" value="https://chatgpt.com/" /></label>
        <label>代理地址（可选）<input id="f-proxy" placeholder="留空跟随客户端，如 http://127.0.0.1:7890" /></label>
      </div>
      <div class="grid2" style="margin-bottom:12px;">
        <label>语言<input id="f-locale" value="zh-CN" /></label>
        <label>时区<input id="f-timezone" value="Asia/Shanghai" /></label>
      </div>
      <label style="margin-bottom:12px;">备注（可选）<input id="f-notes" maxlength="500" placeholder="如：Plus 订阅 / 美区节点" /></label>
      <label style="margin-bottom:12px;">SessionToken（<code>__Secure-next-auth.session-token</code> 值，编辑留空则保留原凭证）
        <textarea id="f-token" rows="2" spellcheck="false" placeholder="粘贴 __Secure-next-auth.session-token 的值…"></textarea>
      </label>
      <label style="margin-bottom:14px;">完整 Cookie JSON（可选，支持 Cookie 数组或导出的 <code>gpt-set-cookie-sessions</code> JSON）
        <textarea id="f-cookies" rows="4" spellcheck="false" placeholder='[{"name":"__Secure-next-auth.session-token","value":"...","domain":"chatgpt.com","hostOnly":true,"path":"/","secure":true,"httpOnly":true,"session":false,"expirationDate":1893456000,"sameSite":"lax"}]'></textarea>
      </label>
      <div class="row" style="justify-content:flex-end;">
        <button type="button" id="cancel-dialog-btn">取消</button>
        <button type="submit" class="primary" id="save-account-btn">💾 加密保存到服务器</button>
      </div>
    </form>
  </dialog>

  <!-- 查看凭证弹窗 -->
  <dialog id="cred-dialog">
    <div class="row between" style="margin-bottom:12px;">
      <h2 id="cred-dialog-title" style="margin:0;font-size:17px;">账号凭证详情</h2>
      <button type="button" class="small" id="close-cred-btn">关闭</button>
    </div>
    <p id="cred-summary" class="muted" style="margin:0 0 10px;"></p>
    <div class="row" style="margin-bottom:10px;">
      <button type="button" class="primary small" id="copy-cred-token-btn">📋 复制 SessionToken</button>
      <button type="button" class="small" id="copy-cred-cookies-btn">{ } 复制完整 Cookie JSON</button>
    </div>
    <pre id="cred-preview"></pre>
  </dialog>

  <script>
    const TOKEN_KEY = 'gptSetRemoteAdminToken';
    const BASE_PATH = location.pathname.replace(/\\/index\\.html$/i, '').replace(/\\/+$/, '');
    const PUBLIC_SERVER_URL = location.origin + BASE_PATH;
    let apiToken = sessionStorage.getItem(TOKEN_KEY) || '';
    let accounts = [];
    let editingId = '';
    let viewingCreds = null;

    const $ = (s) => document.querySelector(s);
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtTime = (iso) => {
      if (!iso) return '—';
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('zh-CN');
    };

    function notify(msg, isError = false) {
      const el = $('#notice');
      el.textContent = msg;
      el.className = isError ? 'error' : '';
      el.style.display = 'block';
    }

    async function api(path, opts = {}) {
      const targetUrl = BASE_PATH + (path.startsWith('/') ? path : ('/' + path));
      const headers = { Accept: 'application/json', Authorization: 'Bearer ' + apiToken, ...(opts.headers || {}) };
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(targetUrl, { method: opts.method || 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      return data;
    }

    function credBadge(acc) {
      if (acc.credentialType === 'session-token') return '🔑 SessionToken';
      if (acc.hasSessionToken) return '🍪 Cookie (' + (acc.cookieCount || 0) + ') + Token';
      return '🍪 Cookie (' + (acc.cookieCount || 0) + ')';
    }

    function renderAccounts() {
      const q = ($('#search-input').value || '').trim().toLowerCase();
      const shown = accounts.filter((a) => !q || [a.id, a.name, a.email, a.notes, a.baseUrl].some((f) => String(f || '').toLowerCase().includes(q)));
      $('#kpi-count').textContent = String(accounts.length);
      if (!shown.length) {
        $('#account-list').innerHTML = '<div class="empty">暂无远端账号记录。可点击右上角「+ 新增远端账号」、「📥 导入登录态 JSON」，或在 GPT Set 客户端点击「☁️ 上传远端」。</div>';
        return;
      }
      $('#account-list').innerHTML = shown.map((a) => \`
        <div class="account-item">
          <div class="account-info">
            <div class="account-title">
              <strong>\${esc(a.name)}</strong>
              <span class="badge">\${esc(credBadge(a))}</span>
              <span class="badge ok">v\${esc(a.version || 1)}</span>
            </div>
            <div class="account-meta">
              ID: <code>\${esc(a.id)}</code>\${a.email ? ' · 邮箱: ' + esc(a.email) : ''} · 站点: \${esc(a.baseUrl)}<br/>
              代理: \${esc(a.proxy || '跟随客户端')} · 区域: \${esc(a.timezone)} (\${esc(a.locale)}) · 更新: \${esc(fmtTime(a.updatedAt))}
              \${a.notes ? '<br/>备注: ' + esc(a.notes) : ''}
            </div>
          </div>
          <div class="row">
            <button type="button" class="small" data-act="view" data-id="\${esc(a.id)}">查看凭证</button>
            <button type="button" class="small" data-act="edit" data-id="\${esc(a.id)}">编辑 / 更新</button>
            <button type="button" class="small danger" data-act="delete" data-id="\${esc(a.id)}">删除</button>
          </div>
        </div>
      \`).join('');
    }

    async function loadAccounts() {
      const data = await api('/api/accounts');
      accounts = Array.isArray(data.accounts) ? data.accounts : [];
      renderAccounts();
    }

    async function verifyAndEnter(token) {
      apiToken = String(token || '').trim();
      if (!apiToken) return notify('请先填写 API_TOKEN。', true);
      try {
        const health = await api('/health');
        if (!health.authenticated) throw new Error('API_TOKEN 校验失败，请检查令牌是否正确。');
        sessionStorage.setItem(TOKEN_KEY, apiToken);
        $('#auth-section').hidden = true;
        $('#app-section').hidden = false;
        $('#copy-client-cfg-btn').hidden = false;
        $('#logout-btn').hidden = false;
        $('#status-badge').className = 'badge ok';
        $('#status-badge').textContent = '已认证 · AES-256-GCM';
        $('#kpi-url').textContent = PUBLIC_SERVER_URL;
        await loadAccounts();
        notify('✅ 已连接远端账号服务端，共 ' + accounts.length + ' 个账号。');
      } catch (err) {
        apiToken = '';
        sessionStorage.removeItem(TOKEN_KEY);
        notify(err.message || String(err), true);
      }
    }

    function openAccountDialog(acc = null) {
      editingId = acc ? acc.id : '';
      $('#dialog-title').textContent = acc ? ('编辑 / 更新凭证：' + acc.name) : '新增远端账号';
      $('#f-name').value = acc ? acc.name : '';
      $('#f-email').value = acc ? (acc.email || '') : '';
      $('#f-baseurl').value = acc ? (acc.baseUrl || 'https://chatgpt.com/') : 'https://chatgpt.com/';
      $('#f-proxy').value = acc ? (acc.proxy || '') : '';
      $('#f-locale').value = acc ? (acc.locale || 'zh-CN') : 'zh-CN';
      $('#f-timezone').value = acc ? (acc.timezone || 'Asia/Shanghai') : 'Asia/Shanghai';
      $('#f-notes').value = acc ? (acc.notes || '') : '';
      $('#f-token').value = '';
      $('#f-cookies').value = '';
      $('#account-dialog').showModal();
    }

    $('#toggle-token-btn').onclick = () => {
      const inp = $('#token-input');
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      $('#toggle-token-btn').textContent = show ? '隐藏' : '显示';
    };
    $('#login-btn').onclick = () => verifyAndEnter($('#token-input').value);
    $('#token-input').onkeydown = (e) => { if (e.key === 'Enter') verifyAndEnter($('#token-input').value); };
    $('#logout-btn').onclick = () => {
      apiToken = '';
      sessionStorage.removeItem(TOKEN_KEY);
      $('#auth-section').hidden = false;
      $('#app-section').hidden = true;
      $('#copy-client-cfg-btn').hidden = true;
      $('#logout-btn').hidden = true;
      $('#status-badge').className = 'badge';
      $('#status-badge').textContent = '未验证令牌';
      $('#token-input').value = '';
      notify('已退出当前管理会话。');
    };
    $('#copy-client-cfg-btn').onclick = async () => {
      const text = '服务器地址: ' + PUBLIC_SERVER_URL + '\\nAPI Token: ' + apiToken;
      await navigator.clipboard.writeText(text);
      notify('📋 已复制服务器地址与 API Token，可直接粘贴到 GPT Set 插件配置中。');
    };
    $('#refresh-btn').onclick = () => loadAccounts().then(() => notify('🔄 已刷新远端账号列表。')).catch((e) => notify(e.message, true));
    $('#search-input').oninput = renderAccounts;
    $('#add-account-btn').onclick = () => openAccountDialog(null);
    $('#close-dialog-btn').onclick = () => $('#account-dialog').close();
    $('#cancel-dialog-btn').onclick = () => $('#account-dialog').close();
    $('#close-cred-btn').onclick = () => $('#cred-dialog').close();

    $('#import-json-btn').onclick = () => $('#import-json-file').click();
    $('#import-json-file').onchange = async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (parsed.format === 'gpt-set-cookie-sessions' && Array.isArray(parsed.environments)) {
          let imported = 0;
          for (const env of parsed.environments) {
            await api('/api/accounts', {
              method: 'POST',
              body: {
                name: env.name || ('导入账号 #' + (imported + 1)),
                provider: env.provider || 'chatgpt',
                baseUrl: env.baseUrl || 'https://chatgpt.com/',
                proxy: env.proxy || '',
                locale: env.locale || 'zh-CN',
                timezone: env.timezone || 'Asia/Shanghai',
                imageBridgeEnabled: env.imageBridgeEnabled !== false,
                cookies: env.cookies || [],
              },
            });
            imported += 1;
          }
          await loadAccounts();
          notify('✅ 已成功导入 ' + imported + ' 个登录态账号到加密远端存储！');
        } else {
          openAccountDialog(null);
          $('#f-cookies').value = JSON.stringify(parsed, null, 2);
          notify('已载入 JSON 内容，请填写账号名称后保存。');
        }
      } catch (err) {
        notify('导入失败：' + (err.message || err), true);
      }
    };

    $('#account-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const payload = {
          name: $('#f-name').value.trim(),
          email: $('#f-email').value.trim(),
          baseUrl: $('#f-baseurl').value.trim() || 'https://chatgpt.com/',
          proxy: $('#f-proxy').value.trim(),
          locale: $('#f-locale').value.trim() || 'zh-CN',
          timezone: $('#f-timezone').value.trim() || 'Asia/Shanghai',
          notes: $('#f-notes').value.trim(),
        };
        const rawToken = $('#f-token').value.trim();
        const rawCookies = $('#f-cookies').value.trim();
        if (rawToken) payload.sessionToken = rawToken;
        if (rawCookies) {
          const parsed = JSON.parse(rawCookies);
          if (Array.isArray(parsed)) payload.cookies = parsed;
          else if (parsed.format === 'gpt-set-cookie-sessions' && Array.isArray(parsed.environments) && parsed.environments[0]) {
            payload.cookies = parsed.environments[0].cookies || [];
          } else if (Array.isArray(parsed.cookies)) payload.cookies = parsed.cookies;
          else throw new Error('Cookie JSON 必须是数组或导出的登录态包。');
        }
        if (editingId) {
          await api('/api/accounts/' + encodeURIComponent(editingId), { method: 'PUT', body: payload });
          notify('✅ 已更新远端账号「' + payload.name + '」。');
        } else {
          await api('/api/accounts', { method: 'POST', body: payload });
          notify('✅ 已新增并加密保存远端账号「' + payload.name + '」。');
        }
        $('#account-dialog').close();
        await loadAccounts();
      } catch (err) {
        notify(err.message || String(err), true);
      }
    };

    $('#account-list').onclick = async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      const id = btn.dataset.id;
      const acc = accounts.find((x) => x.id === id);
      try {
        if (act === 'edit' && acc) {
          openAccountDialog(acc);
        } else if (act === 'delete' && acc) {
          if (!confirm('确认从远端服务器永久删除「' + acc.name + '」？')) return;
          await api('/api/accounts/' + encodeURIComponent(id), { method: 'DELETE' });
          await loadAccounts();
          notify('已删除远端账号「' + acc.name + '」。');
        } else if (act === 'view') {
          const data = await api('/api/accounts/' + encodeURIComponent(id) + '/credentials');
          viewingCreds = data;
          $('#cred-dialog-title').textContent = '凭证详情：' + (data.account?.name || id);
          $('#cred-summary').textContent = '版本 v' + (data.credentials?.version || 1)
            + ' · Cookie 数量: ' + (data.credentials?.cookies?.length || 0)
            + ' · SessionToken: ' + (data.credentials?.sessionToken ? '已包含' : '无');
          $('#cred-preview').textContent = JSON.stringify({
            account: data.account,
            sessionTokenPreview: data.credentials?.sessionToken
              ? (data.credentials.sessionToken.slice(0, 16) + '••••••' + data.credentials.sessionToken.slice(-8))
              : '',
            cookieNames: (data.credentials?.cookies || []).map((c) => c.name + ' (' + c.domain + ')'),
          }, null, 2);
          $('#cred-dialog').showModal();
        }
      } catch (err) {
        notify(err.message || String(err), true);
      }
    };

    $('#copy-cred-token-btn').onclick = async () => {
      const token = viewingCreds?.credentials?.sessionToken || '';
      if (!token) return notify('该账号未保存 SessionToken。', true);
      await navigator.clipboard.writeText(token);
      notify('📋 已复制完整 SessionToken！');
    };
    $('#copy-cred-cookies-btn').onclick = async () => {
      const cookies = viewingCreds?.credentials?.cookies || [];
      if (!cookies.length) return notify('该账号未保存完整 Cookie 数组。', true);
      await navigator.clipboard.writeText(JSON.stringify(cookies, null, 2));
      notify('📋 已复制完整 Cookie JSON 数组（共 ' + cookies.length + ' 条）！');
    };

    if (apiToken) {
      verifyAndEnter(apiToken);
    }
  </script>
</body>
</html>`;
}

module.exports = { renderWebAdminHtml };
