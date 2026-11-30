const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const KEEP_ICON_SVG_BASE64 = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDUiIGhlaWdodD0iNDUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjQ1IiBoZWlnaHQ9IjQ1IiByeD0iMTAiIGZpbGw9IiMxZTNmNzgiLz48cGF0aCBkPSJNMTQgMTJ2MjFoNXYtOS41bDcuNSA5LjVoNi4ybC04LjgtMTAuOCAzLjctNC43TDMyIDEyaC02bC03IDkuMlYxMmgtNXoiIGZpbGw9IiM4ZWYwYjAiLz48L3N2Zz4=';

const DEFAULT_DATA_SEC_RULES = [
  '18888888888',
  'https://securiy-domain.com',
  '([\\w-]+(\\.[\\w-]+)*)@163\\.com',
  'my-secret-username',
].join('\n');

const DEFAULT_KEEP_CONFIG = Object.freeze({
  enabled: true,
  autoInject: true,
  showInPageBadge: true,
  keepAlive: true,
  intervalSeconds: 50,
  cancelAudit: true,
  interceptTracking: true,
  dataSecurity: true,
  dataSecRules: DEFAULT_DATA_SEC_RULES,
  wideScreen: true,
  purifyPage: false,
  keenObservation: true,
  speakCompletely: true,
  cloneChat: false,
  everChanging: false,
  darkTheme: true,
  buttonHue: 0,
  showDebug: false,
});

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeKeepConfig(input = {}, base = DEFAULT_KEEP_CONFIG) {
  const src = input && typeof input === 'object' ? input : {};
  const fallback = { ...DEFAULT_KEEP_CONFIG, ...(base && typeof base === 'object' ? base : {}) };
  const bool = (key) => (src[key] !== undefined ? Boolean(src[key]) : Boolean(fallback[key]));
  const rawRules = src.dataSecRules !== undefined ? String(src.dataSecRules) : String(fallback.dataSecRules ?? DEFAULT_DATA_SEC_RULES);
  const cleanedRules = rawRules.replace(/\r/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean).join('\n');

  return {
    enabled: bool('enabled'),
    autoInject: bool('autoInject'),
    showInPageBadge: bool('showInPageBadge'),
    keepAlive: bool('keepAlive'),
    intervalSeconds: clampInt(src.intervalSeconds, 10, 3600, fallback.intervalSeconds || 50),
    cancelAudit: bool('cancelAudit'),
    interceptTracking: bool('interceptTracking'),
    dataSecurity: bool('dataSecurity'),
    dataSecRules: cleanedRules || DEFAULT_DATA_SEC_RULES,
    wideScreen: bool('wideScreen'),
    purifyPage: bool('purifyPage'),
    keenObservation: bool('keenObservation'),
    speakCompletely: bool('speakCompletely'),
    cloneChat: bool('cloneChat'),
    everChanging: bool('everChanging'),
    darkTheme: bool('darkTheme'),
    buttonHue: clampInt(src.buttonHue, -180, 180, fallback.buttonHue || 0),
    showDebug: bool('showDebug'),
  };
}

function isSupportedChatGptUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:'
      && /^(?:.*\.)?(chatgpt\.com|chat\.openai\.com)$/i.test(parsed.hostname)
      && !parsed.pathname.startsWith('/checkout/');
  } catch {
    return false;
  }
}

function buildKeepChatGptInjectionScript(config) {
  const normalized = normalizeKeepConfig(config);
  const SCRIPT_VERSION = '35.0.2';
  return `
    (() => {
      const SCRIPT_VERSION = ${JSON.stringify(SCRIPT_VERSION)};
      const incomingConfig = ${JSON.stringify(normalized)};
      const ICON_DATA_URL = ${JSON.stringify(KEEP_ICON_SVG_BASE64)};
      if (!/^(?:.*\\.)?(chatgpt\\.com|chat\\.openai\\.com)$/i.test(location.hostname)) {
        return { ok: true, skipped: true, reason: 'non-chatgpt-host' };
      }

      if (window.__gptSetKeepChatGPT) {
        if (window.__gptSetKeepChatGPT.version === SCRIPT_VERSION) {
          if (!incomingConfig.enabled) {
            return window.__gptSetKeepChatGPT.teardown();
          }
          return window.__gptSetKeepChatGPT.applyConfig(incomingConfig);
        }
        try { window.__gptSetKeepChatGPT.teardown(); } catch {}
        delete window.__gptSetKeepChatGPT;
      }

      document.querySelectorAll('#kcg, #kcg-style, #kcg-keep-tag, #xcanwin, .kdialog-overlay').forEach((el) => el.remove());

      if (!incomingConfig.enabled) {
        return { ok: true, active: false, stats: { blockedTrackingCount: 0, sanitizedCount: 0, autoContinuedCount: 0 } };
      }

      const state = {
        active: true,
        config: { ...incomingConfig },
        stats: {
          mountedAt: new Date().toISOString(),
          lastKeepAliveAt: '',
          lastExpireAt: '',
          keepAliveCount: 0,
          blockedTrackingCount: 0,
          sanitizedCount: 0,
          autoContinuedCount: 0,
        },
        timers: { fast: null, keepAlive: null, kecAttach: null, convRecord: null, boot: null },
        observers: { boot: null, tracking: null, everChanging: null, dataSec: null },
        st_ec: null,
        keenAvatar: '',
      };

      const GM_PREFIX = '__kcg_gm_';
      const GM_setValue = (key, value = '') => {
        try { localStorage.setItem(GM_PREFIX + key, JSON.stringify(value)); } catch {}
      };
      const GM_getValue = (key, fallback = '') => {
        try {
          const raw = localStorage.getItem(GM_PREFIX + key);
          return raw === null ? fallback : JSON.parse(raw);
        } catch {
          return fallback;
        }
      };
      const GM_addStyle = (css) => {
        const style = document.createElement('style');
        style.textContent = css;
        (document.head || document.documentElement).appendChild(style);
        return style;
      };

      const syncGmFromConfig = (cfg) => {
        GM_setValue('k_interval', cfg.intervalSeconds);
        GM_setValue('k_closeModer', cfg.cancelAudit);
        GM_setValue('k_intercepttracking', cfg.interceptTracking);
        GM_setValue('k_datasec_enabled', cfg.dataSecurity);
        GM_setValue('k_datasecblocklist', cfg.dataSecRules + '\\n');
        GM_setValue('k_largescreen', cfg.wideScreen);
        GM_setValue('k_cleanlyhome', cfg.purifyPage);
        GM_setValue('k_keenObservation', cfg.keenObservation);
        GM_setValue('k_speakcompletely', cfg.speakCompletely);
        GM_setValue('k_clonechat', cfg.cloneChat);
        GM_setValue('k_everchanging', cfg.everChanging);
        GM_setValue('k_theme', cfg.darkTheme ? 'dark' : 'light');
        GM_setValue('k_kcgHue_dark', cfg.buttonHue);
        GM_setValue('k_kcgHue_light', cfg.buttonHue);
        GM_setValue('k_showDebug', cfg.showDebug);
        GM_setValue('k_lastupdate', Date.now());
        GM_setValue('k_last_support_author', Date.now());
      };

      syncGmFromConfig(state.config);

      const $ = (sel, el) => (el || document).querySelector(sel);
      const $$ = (sel, el) => (el || document).querySelectorAll(sel);

      const sidebarSelector = '[data-sidebar-navigation-root] nav';
      const promptSelector = 'form[data-chatgpt-composer] .ProseMirror[contenteditable="true"], form.w-full #prompt-textarea, #prompt-textarea';
      const userMsgSelector = 'main div[data-chatgpt-search-unit-key$=":user"]';
      const assistantMsgSelector = 'main div[data-chatgpt-search-unit-key$=":assistant"]';

      const getSidebarNav = () => (
        $(sidebarSelector)
        || $('.sidebar-navigation nav')
        || Array.from($$('nav')).find((n) => !n.closest('[inert]') && (typeof getComputedStyle !== 'function' || getComputedStyle(n).pointerEvents !== 'none'))
        || null
      );

      const trackingHostRegex = /(^|\\.)((google-analytics|googletagmanager)\\.com|browser-intake-datadoghq\\.com|gravatar\\.com|intercomcdn\\.com|intercom\\.io|featuregates\\.org|statsigapi\\.net|ab\\.chatgpt\\.com)$/i;
      const trackingPathRegex = /\\/v1\\/initialize|\\/messenger\\/|\\/rgstr|\\/v1\\/sdk_exception|\\/ces\\/v1\\/(?:t|p|i|m)(?:\\?|$)|\\/ces\\/v1\\/telemetry\\/intake(?:\\?|$)|\\/ces\\/statsc\\/flush(?:\\?|$)|\\/backend-api\\/beacons\\//i;
      const trackingBlockRegex = /gravatar\\.com|browser-intake-datadoghq\\.com|\\.wp\\.com|intercomcdn\\.com|sentry\\.io|sentry_key=|intercom\\.io|featuregates\\.org|\\/v1\\/initialize|\\/messenger\\/|statsigapi\\.net|\\/rgstr|\\/v1\\/sdk_exception|google-analytics\\.com|googletagmanager\\.com|\\/ces\\/v1\\/telemetry\\/intake|\\/ces\\/statsc\\/flush|\\/ces\\/v1\\/(?:t|p|i|m)(?:\\?|$)|\\/backend-api\\/beacons\\//i;
      const trackingScriptRegex = /widget\\.intercom\\.io|googletagmanager\\.com|google-analytics\\.com/i;

      const htmlEncode = (text) => {
        const div = document.createElement('div');
        div.textContent = String(text ?? '');
        return div.innerHTML;
      };

      const getPromptTextarea = () => {
        const nodes = Array.from($$(promptSelector));
        for (const node of nodes) {
          if (node.getClientRects().length > 0) return node;
        }
        return nodes[0] || null;
      };

      const setPromptPlainText = (promptEl, text) => {
        if (!promptEl) return;
        if ('value' in promptEl && promptEl.tagName === 'TEXTAREA') {
          promptEl.value = String(text || '');
          promptEl.dispatchEvent(new Event('input', { bubbles: true }));
          return;
        }
        const html = String(text || '')
          .split(/\\r?\\n/)
          .map((line) => '<p>' + (htmlEncode(line) || '<br>') + '</p>')
          .join('');
        promptEl.innerHTML = '';
        promptEl.focus?.();
        if (typeof window.getSelection === 'function' && typeof document.createRange === 'function') {
          try {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(promptEl);
            range.collapse(false);
            if (selection) {
              selection.removeAllRanges();
              selection.addRange(range);
            }
            if (typeof range.createContextualFragment === 'function') {
              const fragment = range.createContextualFragment(html);
              range.insertNode(fragment);
              range.collapse(false);
              if (selection) {
                selection.removeAllRanges();
                selection.addRange(range);
              }
            } else {
              promptEl.innerHTML = html;
            }
          } catch {
            promptEl.innerHTML = html;
          }
        } else {
          promptEl.innerHTML = html;
        }
        promptEl.dispatchEvent?.(new Event('input', { bubbles: true }));
      };

      const isTrackingRequest = (reqUrl) => {
        if (typeof URL !== 'undefined' && reqUrl instanceof URL) reqUrl = reqUrl.href;
        if (typeof reqUrl !== 'string' || !reqUrl.trim()) return false;
        if (trackingBlockRegex.test(reqUrl)) return true;
        try {
          const parsed = new URL(reqUrl, location.origin);
          return trackingHostRegex.test(parsed.hostname) || trackingPathRegex.test(parsed.pathname + parsed.search);
        } catch {
          return false;
        }
      };

      const isConversationSendUrl = (reqUrl) => typeof reqUrl === 'string' && /\\/backend-api\\/(f\\/)?conversation(\\?|$)/.test(reqUrl);

      const patchConversationSendBody = (bodyText) => {
        try {
          const postBody = JSON.parse(bodyText);
          if (postBody && typeof postBody === 'object' && 'supports_modapi' in postBody) {
            postBody.supports_modapi = false;
            return JSON.stringify(postBody);
          }
        } catch {}
        return bodyText;
      };

      // IndexedDB helper for Ever-Changing sidebar previews
      class KcgIndexedDB {
        constructor(dbName, storeName) {
          this.dbName = dbName;
          this.storeName = storeName;
          this.ready = null;
        }
        async open() {
          if (this.ready) await this.ready;
          return new Promise((resolve, reject) => {
            const req = indexedDB.open(this.dbName, 1);
            req.onupgradeneeded = (e) => {
              const db = e.target.result;
              if (!db.objectStoreNames.contains(this.storeName)) {
                const store = db.createObjectStore(this.storeName, { keyPath: 'id' });
                store.createIndex('name', 'name', { unique: false });
              }
            };
            req.onsuccess = (e) => resolve(e.target.result);
            req.onerror = () => reject(new Error('IDB open failed'));
          });
        }
        async put(item) {
          const db = await this.open();
          return new Promise((resolve, reject) => {
            const tx = db.transaction(this.storeName, 'readwrite');
            const req = tx.objectStore(this.storeName).put(item);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            tx.oncomplete = () => db.close();
          });
        }
        async get(id) {
          const db = await this.open();
          return new Promise((resolve, reject) => {
            const tx = db.transaction(this.storeName, 'readonly');
            const req = tx.objectStore(this.storeName).get(id);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            tx.oncomplete = () => db.close();
          });
        }
        async delete(idObj) {
          const db = await this.open();
          return new Promise((resolve, reject) => {
            const tx = db.transaction(this.storeName, 'readwrite');
            const req = tx.objectStore(this.storeName).delete(idObj.id || idObj);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            tx.oncomplete = () => db.close();
          });
        }
      }

      const rawFetch = window.__kcgOrigFetch || window.fetch.bind(window);
      window.__kcgOrigFetch = rawFetch;

      const initUserDb = () => {
        state.st_ec = new KcgIndexedDB('KeepChatGPT_default', 'conversations');
        state.st_ec.ready = rawFetch('/api/auth/session', { credentials: 'same-origin' })
          .then((r) => r.json())
          .then((sess) => {
            const user = sess?.user || {};
            if (user.email) state.st_ec.dbName = 'KeepChatGPT_' + user.email;
            if (user.image || user.picture) {
              state.userAvatar = user.image || user.picture;
              applyKeenAvatar();
            }
            if (sess?.expires) {
              state.stats.lastExpireAt = sess.expires;
            }
          })
          .catch(() => {});
      };

      const applyKeenAvatar = () => {
        const imgUrl = state.userAvatar
          || $('[data-sidebar-navigation-root] button[aria-haspopup="menu"] img')?.src
          || '';
        if (state.keenAvatar !== imgUrl) {
          state.keenAvatar = imgUrl;
          document.documentElement.style.setProperty('--keenobservation-user-image-url', imgUrl ? "url('" + imgUrl + "')" : 'none');
        }
        const aiIcon = $('link[rel="apple-touch-icon"]')?.href || 'https://cdn.oaistatic.com/assets/favicon-180x180-od45eci6.webp';
        document.documentElement.style.setProperty('--keenobservation-assistant-image-url', "url('" + aiIcon + "')");
      };

      const formatShortDate = (dtInput) => {
        const dt = dtInput instanceof Date ? dtInput : new Date(dtInput);
        if (Number.isNaN(dt.getTime())) return '';
        const pad = (n) => String(n).padStart(2, '0');
        if (dt.toLocaleDateString() === new Date().toLocaleDateString()) {
          return pad(dt.getHours()) + ':' + pad(dt.getMinutes());
        }
        return pad(dt.getMonth() + 1) + '/' + pad(dt.getDate());
      };

      const flattenConvText = (val) => {
        if (val === null || val === undefined) return '';
        if (typeof val === 'string') return val;
        if (Array.isArray(val)) return val.map(flattenConvText).join(' ');
        if (typeof val === 'object') {
          if (typeof val.text === 'string') return val.text;
          if (typeof val.content === 'string') return val.content;
          if (val.content) return flattenConvText(val.content);
          if (Array.isArray(val.parts)) return flattenConvText(val.parts);
        }
        return '';
      };

      const extractConvPreview = (msg) => flattenConvText(msg?.content?.parts || msg?.content)
        .replace(/[\\r\\n]+/g, ' ')
        .replace(/\\s+/g, ' ')
        .trim()
        .slice(0, 100);

      const buildConvRecord = (payload, fallbackId = '') => {
        if (!payload || typeof payload !== 'object') return null;
        const id = payload.conversation_id || payload.id || fallbackId;
        const rawTime = payload.update_time || payload.create_time;
        if (!id || !rawTime) return null;
        const updateTime = new Date(rawTime < 1e10 ? rawTime * 1000 : rawTime);
        if (Number.isNaN(updateTime.getTime())) return null;
        let previewMsg = null;
        if (Array.isArray(payload.messages)) {
          const msgs = payload.messages.filter(Boolean);
          const isVis = (m) => (m.author?.role === 'assistant' || m.author?.role === 'user')
            && m.metadata?.is_visually_hidden_from_conversation !== true
            && extractConvPreview(m) !== '';
          const cur = msgs.find((m) => m.id === payload.current_node);
          if (cur && isVis(cur)) previewMsg = cur;
          else {
            for (let i = msgs.length - 1; i >= 0; i -= 1) {
              if (isVis(msgs[i])) { previewMsg = msgs[i]; break; }
            }
          }
        } else if (payload.mapping) {
          previewMsg = payload.mapping[payload.current_node]?.message
            || Object.values(payload.mapping)
              .map((n) => n?.message)
              .filter(Boolean)
              .sort((a, b) => Number(b?.create_time || 0) - Number(a?.create_time || 0))[0]
            || null;
        }
        return {
          id,
          title: payload.title || '',
          update_time: updateTime,
          last: extractConvPreview(previewMsg),
          model: previewMsg?.metadata?.model_slug || previewMsg?.metadata?.default_model_slug || '',
        };
      };

      const updateEverChangingFromCurrentPage = async () => {
        if (!state.active || !state.config.everChanging || !state.st_ec) return;
        const m = location.pathname.match(/\\/c\\/([a-zA-Z0-9-]{8,})/);
        if (!m) return;
        const convId = m[1];
        const msgs = Array.from($$(assistantMsgSelector));
        let last = '';
        for (let i = msgs.length - 1; i >= 0; i -= 1) {
          const md = $('[data-markdown-text-style="assistant-message"]', msgs[i]) || msgs[i];
          const txt = String(md.innerText || '').replace(/[\\r\\n]+/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 100);
          if (txt) { last = txt; break; }
        }
        if (!last) return;
        const prev = (await state.st_ec.get(convId).catch(() => null)) || {};
        if (prev.last === last && prev.update_time) return;
        await state.st_ec.put({
          id: convId,
          title: (document.title && document.title !== 'ChatGPT') ? document.title : (prev.title || ''),
          update_time: prev.update_time || new Date(),
          last,
          model: prev.model || '',
        }).catch(() => {});
        attachEverChangingSidebar();
      };

      const attachEverChangingSidebar = () => {
        if (!state.active || !state.config.everChanging || !state.st_ec) return;
        const nav = getSidebarNav();
        if (!nav) return;
        $$('a[href*="/c/"]', nav).forEach(async (el) => {
          const m = el.href.match(/\\/c\\/([a-zA-Z0-9-]{8,})/);
          if (!m) return;
          const rec = await state.st_ec.get(m[1]).catch(() => null);
          if (!rec || !rec.title || !rec.update_time || !(rec.last || rec.model)) return;
          const preview = rec.last || rec.model || '';
          const oldTitle = $('[data-thread-title]', el) || el.firstElementChild;
          if (oldTitle && !oldTitle.hasAttribute('data-kcg-everchanging')) {
            oldTitle.style.display = 'none';
            oldTitle.setAttribute('data-kcg-original-hidden', 'true');
          }
          let box = $('[data-kcg-everchanging="true"]', el);
          const html = '<div class="navhead"><div class="navtitle">' + htmlEncode(rec.title) + '</div><div class="navdate">' + formatShortDate(rec.update_time) + '</div></div><div class="navlast">' + htmlEncode(preview) + '</div>';
          if (!box) {
            box = document.createElement('div');
            box.setAttribute('data-kcg-everchanging', 'true');
            box.innerHTML = html;
            el.appendChild(box);
          } else if (box.innerHTML !== html) {
            box.innerHTML = html;
          }
        });
      };

      const restoreEverChangingSidebar = () => {
        $$('[data-kcg-everchanging="true"]').forEach((el) => el.remove());
        $$('[data-kcg-original-hidden="true"]').forEach((el) => {
          el.style.display = '';
          el.removeAttribute('data-kcg-original-hidden');
        });
      };

      state.syncEverChangingResponse = async (resp, reqUrl, method) => {
        if (!resp?.ok || !state.config.everChanging || !state.st_ec || typeof reqUrl !== 'string') return;
        if (/\\/backend-api\\/conversations\\?.*offset=/.test(reqUrl) && method === 'GET') {
          const data = await resp.clone().json().catch(() => null);
          if (Array.isArray(data?.items)) {
            for (const item of data.items) {
              const prev = (await state.st_ec.get(item.id).catch(() => null)) || {};
              await state.st_ec.put({
                id: item.id,
                title: item.title,
                update_time: new Date(item.update_time),
                last: prev.last || '',
                model: prev.model || '',
              }).catch(() => {});
            }
            setTimeout(attachEverChangingSidebar, 200);
          }
          return;
        }
        const convMatch = reqUrl.match(/\\/backend-api\\/conversations?\\/(?:id\\/)?([a-zA-Z0-9-]{8,})(\\?|$)/);
        if (convMatch && method === 'GET') {
          const data = await resp.clone().json().catch(() => null);
          const rec = buildConvRecord(data, convMatch[1]);
          if (rec) {
            await state.st_ec.put(rec).catch(() => {});
            setTimeout(attachEverChangingSidebar, 150);
          }
        } else if (convMatch && method === 'DELETE') {
          await state.st_ec.delete({ id: convMatch[1] }).catch(() => {});
          setTimeout(attachEverChangingSidebar, 150);
        }
      };

      window.__kcgActiveState = state;

      // Install fetch / sendBeacon / XHR hooks once per page lifecycle (reading live __kcgActiveState)
      if (!window.__kcgFetchHooked) {
        window.__kcgFetchHooked = true;
        const origBeacon = navigator.sendBeacon ? navigator.sendBeacon.bind(navigator) : null;

        window.fetch = new Proxy(rawFetch, {
          apply(target, thisArg, args) {
            const cur = window.__kcgActiveState;
            if (!cur || !cur.active) return target.apply(thisArg, args);
            let reqUrl = '';
            if (typeof args[0] === 'string' || args[0] instanceof URL) {
              reqUrl = args[0] instanceof URL ? args[0].href : args[0];
            } else if (args[0] instanceof Request) {
              reqUrl = args[0].url;
            }
            const method = (args[1]?.method || (args[0] instanceof Request ? args[0].method : 'GET') || 'GET').toUpperCase();

            try {
              if (cur.config.cancelAudit && typeof reqUrl === 'string' && /\\/backend-api\\/moderations(\\?|$)/.test(reqUrl)) {
                return Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
              }
              if (cur.config.cancelAudit && isConversationSendUrl(reqUrl) && args[1] && typeof args[1].body === 'string') {
                args[1] = { ...args[1], body: patchConversationSendBody(args[1].body) };
              }
              if (cur.config.interceptTracking && isTrackingRequest(reqUrl)) {
                cur.stats.blockedTrackingCount += 1;
                return Promise.resolve(new Response(null, { status: 204, statusText: 'No Content', headers: { 'X-KeepChatGPT-Blocked': 'tracking' } }));
              }
              if (typeof reqUrl === 'string' && /\\/backend-api\\/compliance/.test(reqUrl)) {
                return Promise.resolve(new Response(JSON.stringify({
                  registration_country: null,
                  require_cookie_consent: false,
                  terms_of_use: { is_required: false, display: null },
                  cookie_consent: null,
                  age_verification: null,
                }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
              }
            } catch {}

            const p = target.apply(thisArg, args);
            if (cur.config.everChanging && typeof reqUrl === 'string') {
              p.then((resp) => {
                if (method === 'POST' && isConversationSendUrl(reqUrl)) {
                  setTimeout(() => cur.updateEverChangingFromCurrentPage?.(), 3000);
                }
                cur.syncEverChangingResponse?.(resp, reqUrl, method);
              }).catch(() => {});
            }
            return p;
          },
        });

        if (origBeacon) {
          navigator.sendBeacon = (url, data) => {
            const cur = window.__kcgActiveState;
            if (cur && cur.active && cur.config.interceptTracking && isTrackingRequest(url)) {
              cur.stats.blockedTrackingCount += 1;
              return true;
            }
            return origBeacon(url, data);
          };
        }

        const XHR = window.XMLHttpRequest;
        if (XHR?.prototype && !XHR.prototype._kcgHooked) {
          XHR.prototype._kcgHooked = true;
          const origOpen = XHR.prototype.open;
          const origSend = XHR.prototype.send;
          XHR.prototype.open = function (method, url, ...rest) {
            this._kcg_url = typeof url === 'string' ? url : String(url || '');
            return origOpen.call(this, method, url, ...rest);
          };
          XHR.prototype.send = function (...args) {
            const cur = window.__kcgActiveState;
            if (cur && cur.active && cur.config.interceptTracking && isTrackingRequest(this._kcg_url || '')) {
              cur.stats.blockedTrackingCount += 1;
              this.abort();
              return;
            }
            return origSend.apply(this, args);
          };
        }
      }
      state.updateEverChangingFromCurrentPage = updateEverChangingFromCurrentPage;

      const showInPageToast = (title, messageText, matchedText = '') => {
        $('.kdialog-overlay')?.remove();
        const overlay = document.createElement('div');
        overlay.className = 'kdialog-overlay';
        overlay.innerHTML = \`
          <div class="kdialog-shell" role="dialog" aria-modal="true">
            <div class="kdialog-head"><h2>\${htmlEncode(title)}</h2></div>
            <div class="kdialog-body">
              <p class="kdialogcontent">\${htmlEncode(messageText)}</p>
              \${matchedText ? '<textarea class="kdialoginput" readonly style="height:6.5rem;">' + htmlEncode(matchedText) + '</textarea>' : ''}
              <div class="kdialog-actions">
                <button type="button" class="kdialogbtn">知道了</button>
              </div>
            </div>
          </div>
        \`;
        const close = () => overlay.remove();
        $('.kdialogbtn', overlay).onclick = close;
        overlay.onclick = (e) => { if (e.target === overlay) close(); };
        document.body.appendChild(overlay);
      };

      // Data Security Scanner
      const sanitizeTextByRules = (text, rulesStr) => {
        let output = String(text || '');
        const matches = [];
        String(rulesStr || '').split('\\n').forEach((line) => {
          const ruleText = line.trim();
          if (!ruleText) return;
          try {
            const re = new RegExp(ruleText, 'g');
            const found = output.match(re) || [];
            found.forEach((m) => { if (!matches.includes(m)) matches.push(m); });
            output = output.replace(re, '');
          } catch {}
        });
        return { text: output, matches };
      };

      const onComposerInput = (event) => {
        if (!state.active || !state.config.dataSecurity) return;
        const runScan = () => {
          const el = getPromptTextarea();
          if (!el || !el.isConnected) return;
          const raw = 'value' in el && el.tagName === 'TEXTAREA' ? el.value : (el.innerText || el.textContent || '');
          const res = sanitizeTextByRules(raw, state.config.dataSecRules);
          if (!res.matches.length) return;
          state.stats.sanitizedCount += res.matches.length;
          setPromptPlainText(el, res.text);
          showInPageToast('⚠️ KeepChatGPT 数据安全拦截', '检测到你输入的内容包含敏感数据，已自动脱敏剔除：', res.matches.join('\\n'));
        };
        if (event?.type === 'paste') setTimeout(runScan, 30);
        else runScan();
      };

      const bindDataSec = () => {
        const hooked = new WeakSet();
        const attach = () => {
          $$(promptSelector).forEach((el) => {
            if (hooked.has(el)) return;
            hooked.add(el);
            el.addEventListener('input', onComposerInput);
            el.addEventListener('paste', onComposerInput);
          });
        };
        attach();
        if (!state.observers.dataSec && document.body) {
          state.observers.dataSec = new MutationObserver(attach);
          state.observers.dataSec.observe(document.body, { childList: true, subtree: true });
        }
      };

      // Clone Chat handler
      const onCloneClick = (event) => {
        if (!state.active || !state.config.cloneChat) return;
        const target = document.elementFromPoint(event.clientX, event.clientY);
        const msgRow = target?.closest?.(userMsgSelector);
        if (!msgRow) return;
        const rect = msgRow.getBoundingClientRect();
        if (event.clientX >= rect.right - 36 && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.top + 36) {
          const contentEl = $('.whitespace-pre-wrap', msgRow) || $('[data-user-message-bubble]', msgRow) || msgRow;
          const composer = getPromptTextarea();
          if (contentEl && composer) {
            setPromptPlainText(composer, (contentEl.innerText || '').trim());
          }
        }
      };
      window.addEventListener?.('click', onCloneClick, true);

      // Speak Completely (auto-click Continue generating)
      const checkSpeakCompletely = () => {
        if (!state.active || !state.config.speakCompletely) return;
        const btn = Array.from($$('main button')).find((b) => {
          if (b.disabled || b.getAttribute('aria-disabled') === 'true' || b.dataset.kcgCont === '1') return false;
          if (b.closest('[role="dialog"], [contenteditable="true"]')) return false;
          const label = (b.getAttribute('aria-label') || b.textContent || '').trim();
          return /^(继续生成|繼續生成|繼續產生|Continue generating|Continuar generando)$/i.test(label);
        });
        if (btn) {
          btn.dataset.kcgCont = '1';
          setTimeout(() => {
            if (state.active && state.config.speakCompletely && btn.isConnected) {
              state.stats.autoContinuedCount += 1;
              btn.click();
            }
          }, 800);
        }
      };

      // Keep-Alive heartbeat
      const updateDebugBanner = (text) => {
        let box = $('#xcanwin');
        if (!state.config.showDebug) {
          box?.remove();
          return;
        }
        if (!box) {
          box = document.createElement('div');
          box.id = 'xcanwin';
          box.style.cssText = 'position:fixed;right:16px;bottom:14px;z-index:2147482900;background:rgba(9,18,36,0.94);color:#8ef0b0;border:1px solid #355992;border-radius:8px;padding:7px 11px;font:12px/1.45 Consolas,monospace;box-shadow:0 8px 24px rgba(0,0,0,0.45);max-width:360px;';
          document.body.appendChild(box);
        }
        box.textContent = text;
      };

      const runKeepAlivePing = async () => {
        if (!state.active || !state.config.keepAlive) return;
        try {
          const resp = await rawFetch('/api/auth/session', {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
          });
          if (resp.ok) {
            const json = await resp.json().catch(() => null);
            state.stats.keepAliveCount += 1;
            state.stats.lastKeepAliveAt = new Date().toISOString();
            if (json?.expires) state.stats.lastExpireAt = json.expires;
            updateDebugBanner(
              '[KeepChatGPT 保活] #' + state.stats.keepAliveCount
              + ' · 间隔 ' + state.config.intervalSeconds + 's'
              + (json?.expires ? ' · 会话过期: ' + new Date(json.expires).toLocaleString() : '')
            );
          }
        } catch (err) {
          updateDebugBanner('[KeepChatGPT 保活异常] ' + (err?.message || err));
        }
      };

      // Inject KeepChatGPT Stylesheet
      const ensureStyle = () => {
        if ($('#kcg-style')) return;
        const styleEl = GM_addStyle(\`
          :root {
            --kcg-hue-rotate: 0deg;
            --kcg-hue-saturate: 1;
            --kcg-ec-sidebar-bg: linear-gradient(to right top, #d0dcff, #f0f0ff, #fff3f3);
            --kcg-ec-row-bg: rgba(255, 255, 255, 0.25);
            --kcg-ec-row-selected-bg: #bfcbfd;
            --kcg-ec-row-hover-bg: #d5ddff;
          }
          :root[data-theme="dark"], .dark {
            --kcg-ec-sidebar-bg: linear-gradient(to right top, #171717, #060606, #171717);
            --kcg-ec-row-bg: rgba(255, 255, 255, 0.05);
            --kcg-ec-row-selected-bg: #444444;
            --kcg-ec-row-hover-bg: #2f2f2f;
          }
          #kcg {
            position: relative;
            margin: 0.5rem 0.5rem 0.3rem;
            padding: 0.52rem 0.72rem;
            display: flex;
            align-items: center;
            gap: 0.52rem;
            flex-shrink: 0;
            border-radius: 0.6rem;
            background: linear-gradient(138deg, #fff6cf 0%, #dff1ff 52%, #e8fff2 100%);
            color: #0d1b42;
            border: 1px solid rgba(44, 95, 180, 0.34);
            font-size: 0.8rem;
            font-weight: 700;
            line-height: 1.25;
            cursor: pointer;
            user-select: none;
            transition: transform 0.16s ease;
            filter: hue-rotate(var(--kcg-hue-rotate)) saturate(var(--kcg-hue-saturate));
          }
          #kcg:hover {
            transform: translateY(-1px);
          }
          body.kdark #kcg {
            background: linear-gradient(135deg, #162447 0%, #0d172f 100%);
            color: #f0f6ff;
            border-color: rgba(130, 185, 255, 0.42);
          }
          #kcg img { width: 1.1rem; height: 1.1rem; border-radius: 0.3rem; flex-shrink: 0; }
          #kcg .kcg-sub {
            margin-left: auto;
            font-size: 0.68rem;
            font-weight: 600;
            padding: 1px 6px;
            border-radius: 999px;
            background: rgba(22, 163, 74, 0.16);
            color: #15803d;
          }
          body.kdark #kcg .kcg-sub {
            background: rgba(48, 209, 88, 0.2);
            color: #4ade80;
          }

          /* 展示大屏：仅调整 ChatGPT 官方对话区 CSS 变量，不破坏内部 .mx-auto 弹性布局 */
          @media (min-width: 1024px) {
            body.largescreen main [class*="--thread-content-max-width:"] {
              --thread-content-max-width: min(90rem, calc(100vw - 8rem)) !important;
            }
          }

          /* 净化页面 */
          body.kpurifypage main section[class*="home-suggestions"],
          body.kpurifypage main .text-center.text-xs.select-none[data-markdown-copy="exclude"],
          body.kpurifypage main .text-center.text-xs.select-none,
          body.kpurifypage main [class*="aria-live=polite"] {
            display: none !important;
          }

          /* 明察秋毫：双侧头像 + 气泡背景增强 */
          body.kkeenobservation \${userMsgSelector} {
            position: relative;
            padding-right: 2.75rem;
          }
          body.kkeenobservation \${userMsgSelector} [data-user-message-bubble="true"] {
            background-color: #e1eaff;
          }
          :is(:root[data-theme="dark"], .dark) body.kkeenobservation \${userMsgSelector} [data-user-message-bubble="true"] {
            background-color: #525452;
          }
          body.kkeenobservation \${userMsgSelector}::after {
            content: '';
            position: absolute;
            right: 0;
            top: 0;
            width: 2rem;
            height: 2rem;
            background-color: #64748b;
            background-image: var(--keenobservation-user-image-url);
            background-size: cover;
            background-position: center;
            background-repeat: no-repeat;
            border-radius: 50%;
            pointer-events: auto;
          }
          body.kclonechat.kkeenobservation \${userMsgSelector}::after {
            cursor: pointer;
          }

          body.kkeenobservation \${assistantMsgSelector} {
            position: relative;
            padding-left: 3rem;
          }
          body.kkeenobservation \${assistantMsgSelector} [data-chatgpt-selection-message-id] {
            width: fit-content;
            max-width: 100%;
            border-radius: 1.5rem;
            padding: 0.75rem 1.25rem;
            background-color: #f3f4f6;
          }
          :is(:root[data-theme="dark"], .dark) body.kkeenobservation \${assistantMsgSelector} [data-chatgpt-selection-message-id] {
            background-color: rgba(255, 255, 255, 0.08);
          }
          body.kkeenobservation [data-talvt-turn-state] > .turn-action-controls,
          body.kkeenobservation [data-talvt-turn-state] .turn-action-controls {
            padding-left: 3rem;
          }
          body.kkeenobservation \${assistantMsgSelector}::after {
            content: '';
            position: absolute;
            left: 0;
            top: 0;
            width: 2rem;
            height: 2rem;
            background-color: #cbd5e1;
            background-image: var(--keenobservation-assistant-image-url);
            background-size: cover;
            background-position: center;
            background-repeat: no-repeat;
            border-radius: 50%;
            pointer-events: auto;
          }

          /* 日新月异侧边栏 */
          body.ever-changing [data-sidebar-navigation-root] {
            background: var(--kcg-ec-sidebar-bg);
          }
          body.ever-changing \${sidebarSelector} .sidebar-item:has(a[href*="/c/"]) {
            height: 3.5rem;
            margin-block: 0.125rem;
            background-color: var(--kcg-ec-row-bg);
          }
          body.ever-changing \${sidebarSelector} .sidebar-item:has(a[aria-current="page"]) {
            background-color: var(--kcg-ec-row-selected-bg);
          }
          body.ever-changing \${sidebarSelector} .sidebar-item:has(a[href*="/c/"]):hover {
            background-color: var(--kcg-ec-row-hover-bg);
          }
          body.ever-changing [data-kcg-everchanging="true"] {
            flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 2px;
          }
          body.ever-changing .navhead { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
          body.ever-changing .navtitle { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 700; }
          body.ever-changing .navdate { font-size: 0.7rem; opacity: 0.58; flex-shrink: 0; }
          body.ever-changing .navlast { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.73rem; opacity: 0.66; }
          body.ever-changing \${sidebarSelector} .sidebar-item:hover .navdate {
            visibility: hidden;
          }

          /* 提示弹窗 */
          .kdialog-overlay {
            position: fixed; inset: 0; z-index: 2147483100; background: rgba(7, 13, 28, 0.55);
            display: grid; place-items: center; padding: 1rem;
          }
          .kdialog-shell {
            width: min(32rem, calc(100vw - 2rem)); border-radius: 0.9rem;
            border: 1px solid rgba(63, 124, 255, 0.25); background: #ffffff; color: #15213a;
            box-shadow: 0 24px 54px rgba(15, 23, 42, 0.28); overflow: hidden;
          }
          body.kdark .kdialog-shell {
            border-color: rgba(110, 188, 255, 0.45); background: #0d172a; color: #f0f6ff;
            box-shadow: 0 24px 54px rgba(0, 0, 0, 0.65);
          }
          .kdialog-head { padding: 0.9rem 1.1rem; border-bottom: 1px solid rgba(148, 163, 184, 0.25); }
          .kdialog-head h2 { margin: 0; font-size: 0.98rem; font-weight: 700; }
          .kdialog-body { padding: 1rem 1.1rem; }
          .kdialogcontent { margin: 0 0 0.75rem; font-size: 0.85rem; color: #475569; line-height: 1.55; }
          body.kdark .kdialogcontent { color: #cbd5e1; }
          .kdialoginput {
            width: 100%; border: 1px solid #cbd5e1; border-radius: 0.6rem;
            background: #f8fafc; color: #b91c1c; padding: 0.6rem 0.75rem; font-family: Consolas, monospace; font-size: 12px;
          }
          body.kdark .kdialoginput {
            border-color: #334155; background: #060b16; color: #fca5a5;
          }
          .kdialog-actions { margin-top: 0.9rem; display: flex; justify-content: flex-end; gap: 0.5rem; }
          .kdialogbtn {
            border: 0; border-radius: 0.55rem; padding: 0.45rem 0.95rem;
            background: #3b82f6; color: #fff; font-weight: 600; cursor: pointer; font-size: 0.82rem;
          }
        \`);
        if (styleEl) styleEl.id = 'kcg-style';
      };

      const mountSidebarBadge = () => {
        if (!state.active || !state.config.showInPageBadge) {
          $$('#kcg').forEach((el) => el.remove());
          return;
        }
        const nav = getSidebarNav();
        if (!nav) return;
        let badge = $('#kcg', nav);
        $$('#kcg').forEach((el) => {
          if (el !== badge) el.remove();
        });
        if (!badge) {
          badge = document.createElement('div');
          badge.id = 'kcg';
          badge.title = 'KeepChatGPT 增强运行中（可在 GPT Set 主界面「🛡️ KeepChatGPT 增强」统一配置）';
          badge.innerHTML = '<img src="' + ICON_DATA_URL + '" alt="KCG" /><span>KeepChatGPT</span><span class="kcg-sub">运行中</span>';
          badge.onclick = () => {
            const enabledList = [
              state.config.keepAlive ? '自动保活(' + state.config.intervalSeconds + 's)' : '',
              state.config.wideScreen ? '展示大屏' : '',
              state.config.keenObservation ? '明察秋毫' : '',
              state.config.cancelAudit ? '取消审计' : '',
              state.config.interceptTracking ? '拦截跟踪(' + state.stats.blockedTrackingCount + ')' : '',
              state.config.dataSecurity ? '数据脱敏' : '',
              state.config.speakCompletely ? '言无不尽' : '',
              state.config.purifyPage ? '净化页面' : '',
              state.config.cloneChat ? '克隆对话' : '',
              state.config.everChanging ? '日新月异' : '',
            ].filter(Boolean).join(' · ');
            showInPageToast(
              '🛡️ KeepChatGPT 增强已挂载',
              '当前启用项：' + (enabledList || '基础模式') + '。可在 GPT Set 客户端顶部「🛡️ KeepChatGPT 增强」标签页实时开关各项功能。',
              state.stats.lastExpireAt ? ('会话有效期：' + new Date(state.stats.lastExpireAt).toLocaleString()) : ''
            );
          };
          nav.insertBefore(badge, nav.firstChild);
        }
      };

      const purifyHomeLogo = () => {
        const h1 = $('main h1');
        if (!h1) return;
        const existingTag = $('#kcg-keep-tag', h1);
        if (state.active && state.config.purifyPage) {
          if (!existingTag && /^ChatGPT/i.test((h1.innerText || '').trim())) {
            const span = document.createElement('span');
            span.id = 'kcg-keep-tag';
            span.style.cssText = 'margin-left:6px;background:#fef08a;color:#713f12;padding:2px 6px;font-size:12px;border-radius:6px;vertical-align:middle;';
            span.textContent = 'KEEP';
            h1.appendChild(span);
          }
        } else {
          existingTag?.remove();
        }
      };

      const applyTrackingDomBlock = () => {
        if (!state.active || !state.config.interceptTracking) {
          state.observers.tracking?.disconnect();
          state.observers.tracking = null;
          return;
        }
        const blockScript = (node) => {
          if (node?.tagName === 'SCRIPT' && trackingScriptRegex.test(node.src || '')) {
            node.textContent = '';
            node.remove();
            state.stats.blockedTrackingCount += 1;
          }
        };
        $$('script').forEach(blockScript);
        if (!state.observers.tracking && document.documentElement) {
          state.observers.tracking = new MutationObserver((mutations) => {
            for (const m of mutations) {
              if (m.type === 'attributes') blockScript(m.target);
              else m.addedNodes.forEach((n) => {
                if (n.nodeType !== 1) return;
                blockScript(n);
                n.querySelectorAll?.('script').forEach(blockScript);
              });
            }
          });
          state.observers.tracking.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src'],
          });
        }
      };

      const applyConfig = (nextCfg) => {
        state.active = Boolean(nextCfg.enabled);
        state.config = { ...state.config, ...nextCfg };
        syncGmFromConfig(state.config);
        ensureStyle();

        const hue = Number(state.config.buttonHue) || 0;
        const sat = (1 + (Math.min(180, Math.abs(hue)) / 180) * 0.25).toFixed(3);
        document.documentElement.style.setProperty('--kcg-hue-rotate', Math.round(hue) + 'deg');
        document.documentElement.style.setProperty('--kcg-hue-saturate', sat);

        if (document.body) {
          document.body.classList.toggle('kdark', Boolean(state.config.darkTheme));
          document.body.classList.toggle('largescreen', Boolean(state.config.wideScreen));
          document.body.classList.toggle('kpurifypage', Boolean(state.config.purifyPage));
          document.body.classList.toggle('kkeenobservation', Boolean(state.config.keenObservation));
          document.body.classList.toggle('kclonechat', Boolean(state.config.cloneChat));
          document.body.classList.toggle('ever-changing', Boolean(state.config.everChanging));
        }

        applyKeenAvatar();
        mountSidebarBadge();
        purifyHomeLogo();
        applyTrackingDomBlock();
        bindDataSec();

        if (state.config.everChanging) {
          updateEverChangingFromCurrentPage();
          attachEverChangingSidebar();
        } else {
          restoreEverChangingSidebar();
        }

        if (state.timers.keepAlive) {
          clearInterval(state.timers.keepAlive);
          state.timers.keepAlive = null;
        }
        if (state.config.keepAlive) {
          const ms = Math.max(10, Number(state.config.intervalSeconds) || 50) * 1000;
          state.timers.keepAlive = setInterval(runKeepAlivePing, ms);
          if (!state.stats.lastKeepAliveAt) runKeepAlivePing();
        }

        if (!state.timers.fast) {
          state.timers.fast = setInterval(() => {
            if (!state.active) return;
            mountSidebarBadge();
            checkSpeakCompletely();
            if (state.config.keenObservation) applyKeenAvatar();
          }, 1200);
        }

        if (state.config.showDebug) {
          updateDebugBanner(
            '[KeepChatGPT 已启用] 保活=' + (state.config.keepAlive ? state.config.intervalSeconds + 's' : '关闭')
            + ' · 已拦截追踪=' + state.stats.blockedTrackingCount
          );
        } else {
          $('#xcanwin')?.remove();
        }

        return { ok: true, active: state.active, stats: { ...state.stats } };
      };

      const teardown = () => {
        state.active = false;
        window.removeEventListener?.('click', onCloneClick, true);
        Object.keys(state.timers).forEach((k) => {
          if (state.timers[k]) clearInterval(state.timers[k]);
          state.timers[k] = null;
        });
        Object.keys(state.observers).forEach((k) => {
          state.observers[k]?.disconnect?.();
          state.observers[k] = null;
        });
        $$('#kcg').forEach((el) => el.remove());
        $('#kcg-keep-tag')?.remove();
        $('#kcg-style')?.remove();
        $('#xcanwin')?.remove();
        $('.kdialog-overlay')?.remove();
        restoreEverChangingSidebar();
        if (document.body) {
          document.body.classList.remove('kdark', 'largescreen', 'kpurifypage', 'kkeenobservation', 'kclonechat', 'ever-changing');
        }
        return { ok: true, active: false, stats: { ...state.stats } };
      };

      initUserDb();
      window.__gptSetKeepChatGPT = {
        version: SCRIPT_VERSION,
        applyConfig,
        teardown,
        getStats: () => ({ ok: true, active: state.active, version: SCRIPT_VERSION, stats: { ...state.stats } }),
      };

      return applyConfig(state.config);
    })()
  `;
}

class KeepChatGptManager {
  constructor({ app, getEnvironments, getEnvironmentWindows, openEnvironment }) {
    this.app = app;
    this.getEnvironments = getEnvironments;
    this.getEnvironmentWindows = getEnvironmentWindows;
    this.openEnvironment = openEnvironment;
    this.configFile = path.join(app.getPath('userData'), 'keep-chatgpt-config.json');
    this.config = { ...DEFAULT_KEEP_CONFIG };
    this.attachedWebContents = new WeakSet();
    this.windowStats = new Map();
  }

  async load() {
    try {
      const raw = await fs.readFile(this.configFile, 'utf8');
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      this.config = normalizeKeepConfig(parsed);
    } catch {
      this.config = { ...DEFAULT_KEEP_CONFIG };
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

  attachWindowAutoInject(win, environmentId) {
    if (!win || win.isDestroyed() || !win.webContents) return;
    if (this.attachedWebContents.has(win.webContents)) return;
    this.attachedWebContents.add(win.webContents);

    const tryInject = () => {
      if (win.isDestroyed()) return;
      if (!this.config.enabled || !this.config.autoInject) return;
      const currentUrl = typeof win.webContents.getURL === 'function' ? win.webContents.getURL() : '';
      if (!isSupportedChatGptUrl(currentUrl)) return;
      this.injectIntoWindow(win, environmentId, this.config).catch(() => {});
    };

    win.webContents.on('did-finish-load', tryInject);
    win.webContents.on('did-navigate-in-page', tryInject);
  }

  async injectIntoWindow(win, environmentId, cfg = this.config) {
    if (!win || win.isDestroyed()) return { ok: false, error: '窗口已关闭' };
    const currentUrl = typeof win.webContents.getURL === 'function' ? win.webContents.getURL() : '';
    if (!isSupportedChatGptUrl(currentUrl)) {
      return { ok: true, skipped: true, reason: '当前页面非 ChatGPT 对话页' };
    }
    const script = buildKeepChatGptInjectionScript(cfg);
    const runner = win.webContents.mainFrame
      ? win.webContents.mainFrame.executeJavaScript(script, true)
      : win.webContents.executeJavaScript(script, true);
    let timer = null;
    const res = await Promise.race([
      runner,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('INJECT_TIMEOUT')), 6000);
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
    if (res?.stats) {
      this.windowStats.set(environmentId, { active: Boolean(res.active), ...res.stats });
    } else if (res?.active === false) {
      this.windowStats.set(environmentId, { active: false });
    }
    return res;
  }

  async probeWindowStats(win, environmentId) {
    if (!win || win.isDestroyed()) return null;
    const currentUrl = typeof win.webContents.getURL === 'function' ? win.webContents.getURL() : '';
    if (!isSupportedChatGptUrl(currentUrl)) return { active: false, nonChatPage: true, url: currentUrl };
    let timer = null;
    try {
      const runner = win.webContents.mainFrame
        ? win.webContents.mainFrame.executeJavaScript('window.__gptSetKeepChatGPT ? window.__gptSetKeepChatGPT.getStats() : { active: false }', true)
        : win.webContents.executeJavaScript('window.__gptSetKeepChatGPT ? window.__gptSetKeepChatGPT.getStats() : { active: false }', true);
      const res = await Promise.race([
        runner,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ active: false }), 1200);
        }),
      ]);
      const info = { active: Boolean(res?.active), ...(res?.stats || {}) };
      this.windowStats.set(environmentId, info);
      return info;
    } catch {
      return { active: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async syncOpenWindows(targetEnvironmentIds = null) {
    const map = this.getEnvironmentWindows();
    const filterSet = Array.isArray(targetEnvironmentIds) && targetEnvironmentIds.length
      ? new Set(targetEnvironmentIds.map(String))
      : null;

    const synced = [];
    for (const [envId, wins] of map.entries()) {
      if (filterSet && !filterSet.has(String(envId))) continue;
      const openWins = [...(wins || [])].filter((w) => !w.isDestroyed());
      for (const win of openWins) {
        this.attachWindowAutoInject(win, envId);
        const res = await this.injectIntoWindow(win, envId, this.config).catch((err) => ({ ok: false, error: err.message }));
        synced.push({ environmentId: envId, ...res });
      }
    }
    return synced;
  }

  async updateConfig(patch = {}) {
    this.config = normalizeKeepConfig(patch, this.config);
    await this.persist();
    const synced = await this.syncOpenWindows();
    return {
      config: { ...this.config },
      syncedCount: synced.filter((s) => s.ok && !s.skipped).length,
      state: await this.getState(),
    };
  }

  async resetDefaultRules() {
    return this.updateConfig({ dataSecRules: DEFAULT_DATA_SEC_RULES });
  }

  async applyToEnvironments({ environmentIds = [], openIfClosed = false, mode = 'apply' } = {}) {
    const envs = this.getEnvironments();
    const map = this.getEnvironmentWindows();
    const ids = Array.isArray(environmentIds) && environmentIds.length
      ? environmentIds.map(String)
      : [...map.keys()].map(String);

    const effectiveCfg = mode === 'teardown' ? { ...this.config, enabled: false } : { ...this.config, enabled: true };
    if (mode === 'apply' && !this.config.enabled) {
      this.config.enabled = true;
      await this.persist();
    }

    const results = [];
    for (const id of ids) {
      const idx = envs.findIndex((e) => String(e.id) === id);
      if (idx === -1) continue;
      const env = envs[idx];
      let wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
      if (!wins.length && openIfClosed && mode === 'apply' && typeof this.openEnvironment === 'function') {
        await this.openEnvironment(env.id);
        wins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
      }
      if (!wins.length) {
        results.push({ environmentId: env.id, index: idx + 1, name: env.name, ok: false, skipped: true, reason: '窗口未打开' });
        continue;
      }
      this.attachWindowAutoInject(wins[0], env.id);
      const res = await this.injectIntoWindow(wins[0], env.id, effectiveCfg).catch((err) => ({ ok: false, error: err.message }));
      results.push({ environmentId: env.id, index: idx + 1, name: env.name, ...res });
    }

    return {
      results,
      state: await this.getState(),
    };
  }

  async getState() {
    const envs = this.getEnvironments();
    const map = this.getEnvironmentWindows();
    const windows = [];

    for (let i = 0; i < envs.length; i += 1) {
      const env = envs[i];
      const openWins = [...(map.get(env.id) || [])].filter((w) => !w.isDestroyed());
      const isOpen = openWins.length > 0;
      let stats = null;
      if (isOpen) {
        stats = await this.probeWindowStats(openWins[0], env.id);
      }
      windows.push({
        environmentId: env.id,
        index: i + 1,
        name: env.name,
        archived: Boolean(env.archived),
        isOpen,
        active: Boolean(stats?.active),
        lastKeepAliveAt: stats?.lastKeepAliveAt || '',
        lastExpireAt: stats?.lastExpireAt || '',
        keepAliveCount: stats?.keepAliveCount || 0,
        blockedTrackingCount: stats?.blockedTrackingCount || 0,
        sanitizedCount: stats?.sanitizedCount || 0,
        autoContinuedCount: stats?.autoContinuedCount || 0,
        nonChatPage: Boolean(stats?.nonChatPage),
      });
    }

    return {
      config: { ...this.config },
      defaultRules: DEFAULT_DATA_SEC_RULES,
      windows,
    };
  }
}

module.exports = {
  KeepChatGptManager,
  DEFAULT_KEEP_CONFIG,
  DEFAULT_DATA_SEC_RULES,
  normalizeKeepConfig,
  isSupportedChatGptUrl,
  buildKeepChatGptInjectionScript,
};
