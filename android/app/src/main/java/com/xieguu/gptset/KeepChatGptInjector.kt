package com.xieguu.gptset

import android.net.Uri

object KeepChatGptInjector {
    fun isSupportedChatGptUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return false
        val host = uri.host?.lowercase().orEmpty()
        val path = uri.path?.lowercase().orEmpty()
        if (host != "chatgpt.com" && host != "chat.openai.com") return false
        if (path.startsWith("/checkout") || path.startsWith("/payments")) return false
        return true
    }

    fun buildInjectionScript(config: KeepChatGptConfig): String {
        val cfgJson = config.toJson().toString()
        return """
            (function() {
              try {
                const cfg = $cfgJson;
                const state = window.__gptSetKeepMobile || {
                  timers: [],
                  observer: null,
                  fetchPatched: false,
                  beaconPatched: false,
                  inputBound: false,
                  blockedCount: 0,
                  redactedCount: 0
                };
                window.__gptSetKeepMobile = state;
                state.cfg = cfg;

                // Clear old timers and styles
                while (state.timers.length) {
                  clearInterval(state.timers.pop());
                }
                if (state.observer) {
                  state.observer.disconnect();
                  state.observer = null;
                }
                const oldStyle = document.getElementById('gptset-keep-mobile-style');
                if (oldStyle) oldStyle.remove();

                if (!cfg.enabled) return 'keep-disabled';

                // 1. Keep Alive
                if (cfg.keepAlive) {
                  const ms = Math.max(10, Number(cfg.keepAliveIntervalSec) || 50) * 1000;
                  const id = setInterval(() => {
                    if (!state.cfg || !state.cfg.enabled || !state.cfg.keepAlive) return;
                    fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' }).catch(() => {});
                  }, ms);
                  state.timers.push(id);
                }

                // 2. Patch fetch once for Cancel Audit + Intercept Tracking
                if (!state.fetchPatched && typeof window.fetch === 'function') {
                  const origFetch = window.fetch.bind(window);
                  const trackPattern = /(datadoghq|sentry\.io|statsig|intercom|google-analytics|googletagmanager|doubleclick|segment\.io|\/ces\/v1\/|\/ab\.chatgpt\.com)/i;
                  window.fetch = function(input, init) {
                    const c = state.cfg || {};
                    const reqUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
                    if (c.enabled && c.interceptTracking && trackPattern.test(reqUrl)) {
                      state.blockedCount += 1;
                      return Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
                    }
                    if (c.enabled && c.cancelAudit && /\/backend-api\/moderations/i.test(reqUrl)) {
                      state.blockedCount += 1;
                      return Promise.resolve(new Response(JSON.stringify({ flagged: false, blocked: false }), {
                        status: 200,
                        headers: { 'Content-Type': 'application/json' }
                      }));
                    }
                    if (c.enabled && c.cancelAudit && /\/backend-api\/conversation/i.test(reqUrl) && init && typeof init.body === 'string') {
                      try {
                        const parsed = JSON.parse(init.body);
                        if (parsed && parsed.supports_modapi !== undefined) {
                          parsed.supports_modapi = false;
                          init = Object.assign({}, init, { body: JSON.stringify(parsed) });
                        }
                      } catch (_) {}
                    }
                    return origFetch(input, init);
                  };
                  state.fetchPatched = true;
                }

                if (!state.beaconPatched && navigator && typeof navigator.sendBeacon === 'function') {
                  const origBeacon = navigator.sendBeacon.bind(navigator);
                  navigator.sendBeacon = function(url, data) {
                    if (state.cfg && state.cfg.enabled && state.cfg.interceptTracking) {
                      state.blockedCount += 1;
                      return true;
                    }
                    return origBeacon(url, data);
                  };
                  state.beaconPatched = true;
                }

                // 3. Auto continue generating (言无不尽)
                if (cfg.speakCompletely) {
                  const tryContinue = () => {
                    const buttons = document.querySelectorAll('button');
                    for (const btn of buttons) {
                      const txt = (btn.innerText || btn.textContent || '').trim();
                      if (/^(Continue generating|继续生成)$/i.test(txt) && !btn.disabled) {
                        btn.click();
                        break;
                      }
                    }
                  };
                  state.observer = new MutationObserver(() => tryContinue());
                  if (document.body) {
                    state.observer.observe(document.body, { childList: true, subtree: true });
                  }
                }

                // 4. Sensitive data redaction
                if (!state.inputBound) {
                  const sensitiveRegexes = [
                    /sk-[A-Za-z0-9_-]{20,}/g,
                    /\b1[3-9]\d{9}\b/g
                  ];
                  document.addEventListener('input', (ev) => {
                    const c = state.cfg || {};
                    if (!c.enabled || !c.dataSecurity) return;
                    const el = ev.target;
                    if (!el) return;
                    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
                      let v = el.value || '';
                      let changed = false;
                      for (const re of sensitiveRegexes) {
                        if (re.test(v)) {
                          v = v.replace(re, '[已脱敏]');
                          changed = true;
                        }
                      }
                      if (changed) {
                        el.value = v;
                        state.redactedCount += 1;
                      }
                    } else if (el.isContentEditable) {
                      let txt = el.textContent || '';
                      let changed = false;
                      for (const re of sensitiveRegexes) {
                        if (re.test(txt)) {
                          txt = txt.replace(re, '[已脱敏]');
                          changed = true;
                        }
                      }
                      if (changed) {
                        el.textContent = txt;
                        state.redactedCount += 1;
                      }
                    }
                  }, true);
                  state.inputBound = true;
                }

                // 5. Purify Page
                if (cfg.purifyPage) {
                  const style = document.createElement('style');
                  style.id = 'gptset-keep-mobile-style';
                  style.textContent = '[data-testid="disclaimer"], footer, .text-token-text-secondary.text-xs.text-center { display: none !important; }';
                  (document.head || document.documentElement).appendChild(style);
                }

                return 'keep-active';
              } catch (err) {
                return 'keep-err:' + (err && err.message ? err.message : err);
              }
            })();
        """.trimIndent()
    }
}
