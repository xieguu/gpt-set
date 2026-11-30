const MIN_IMAGE_SIZE = 512;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_SENT_SOURCES = 256;
const MAX_RETRIES = 3;
const MAX_CONCURRENT_UPLOADS = 2;
const MAX_PENDING_IMAGES = 32;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const CAPTURE_TIMEOUT_MS = 25_000;
const SCAN_DEBOUNCE_MS = 350;
const SUPPORTED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

const sent = new Set();
const pending = new Set();
const queue = [];
const candidates = new Set();

let activeUploads = 0;
let scanTimer = null;

function imageError(message, retryable = false) {
  const error = new Error(message);
  error.retryable = retryable;
  return error;
}

function isSupportedSource(source) {
  if (!source) return false;
  try {
    const { protocol } = new URL(source, location.href);
    return protocol === 'http:' || protocol === 'https:' || protocol === 'blob:';
  } catch {
    return false;
  }
}

function rememberSent(source) {
  sent.delete(source);
  sent.add(source);
  while (sent.size > MAX_SENT_SOURCES) {
    sent.delete(sent.values().next().value);
  }
}

function dataUrlFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
    reader.readAsDataURL(blob);
  });
}

async function createPayload(source) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(source, { signal: controller.signal });
    if (!response.ok) {
      throw imageError(`读取图片失败：HTTP ${response.status}`, response.status === 408 || response.status === 429 || response.status >= 500);
    }
    const mimeType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!SUPPORTED_MIME_TYPES.has(mimeType)) throw imageError('不支持的图片类型');
    if (Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) throw imageError('图片超过 10 MB');

    const reader = response.body?.getReader();
    let blob;
    if (reader) {
      const chunks = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_IMAGE_BYTES) throw imageError('图片超过 10 MB');
          chunks.push(value);
        }
        blob = new Blob(chunks, { type: mimeType });
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw error;
      } finally {
        reader.releaseLock();
      }
    } else {
      blob = await response.blob();
    }
    if (!blob.size || blob.size > MAX_IMAGE_BYTES) throw imageError('图片必须在 1 byte 到 10 MB 之间');

    const dataUrl = await dataUrlFromBlob(blob);
    return {
      mimeType,
      data: String(dataUrl).split(',', 2)[1],
      sourceUrl: source,
    };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

function sendCapture(payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('图片上传响应超时')), CAPTURE_TIMEOUT_MS);
    try {
      chrome.runtime.sendMessage({ type: 'capture', payload }, (response) => {
        clearTimeout(timer);
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve(response);
      });
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

async function upload(job) {
  try {
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        job.payload ||= await createPayload(job.source);
        const result = await sendCapture(job.payload);
        if (result?.skipped) return;
        if (!result?.ok) {
          const error = new Error(result?.error || '图片上传失败');
          error.retryable = result?.retryable !== false;
          throw error;
        }
        rememberSent(job.source);
        return;
      } catch (error) {
        if (attempt === MAX_RETRIES || error.retryable === false) {
          console.debug('[GPT Set Image Bridge] capture failed', job.source, error);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** attempt)));
      }
    }
  } finally {
    job.payload = null;
    pending.delete(job.source);
  }
}

function pumpQueue() {
  while (activeUploads < MAX_CONCURRENT_UPLOADS && queue.length > 0) {
    const job = queue.shift();
    activeUploads += 1;
    upload(job).finally(() => {
      activeUploads -= 1;
      pumpQueue();
      if (candidates.size) scheduleInspect(0);
    });
  }
}

function isAssistantImage(image) {
  if (!image || typeof image.closest !== 'function') return false;
  const directRole = image.closest('[data-message-author-role]');
  if (directRole) return directRole.getAttribute('data-message-author-role') === 'assistant';
  const turnArticle = image.closest('article[data-turn], [data-testid^="conversation-turn-"]');
  if (turnArticle) {
    if (turnArticle.getAttribute('data-turn') === 'assistant') return true;
    if (turnArticle.querySelector?.('[data-message-author-role="assistant"]')) return true;
  }
  return false;
}

function enqueueImage(image) {
  const source = image.currentSrc || image.src;
  if (!isAssistantImage(image)) return true;
  if (!isSupportedSource(source)) return true;
  if (sent.has(source) || pending.has(source)) return true;
  if (image.naturalWidth < MIN_IMAGE_SIZE || image.naturalHeight < MIN_IMAGE_SIZE) return true;
  if (pending.size >= MAX_PENDING_IMAGES) return false;

  pending.add(source);
  queue.push({ source, payload: null });
  pumpQueue();
  return true;
}

function inspectImages() {
  scanTimer = null;
  for (const image of candidates) {
    if (image.isConnected && !enqueueImage(image)) break;
    candidates.delete(image);
  }
}

function scheduleInspect(delay = SCAN_DEBOUNCE_MS) {
  if (scanTimer !== null || !candidates.size) return;
  scanTimer = setTimeout(inspectImages, delay);
}

function collectImages(root) {
  if (root instanceof HTMLImageElement) candidates.add(root);
  else if (root.querySelectorAll) {
    for (const image of root.querySelectorAll('img')) candidates.add(image);
  }
}

new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    if (mutation.type === 'attributes') collectImages(mutation.target);
    else for (const node of mutation.addedNodes) collectImages(node);
  }
  scheduleInspect();
}).observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['src', 'srcset', 'data-message-author-role'],
});

document.addEventListener('load', (event) => {
  if (event.target instanceof HTMLImageElement) {
    candidates.add(event.target);
    scheduleInspect();
  }
}, true);

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !['endpoint', 'token', 'enabled'].some((key) => key in changes)) return;
  collectImages(document);
  scheduleInspect(0);
});

collectImages(document);
scheduleInspect(0);

// ================= GPT Set 生图与原图下载自动化插件 =================

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function enhancePromptIfNeeded(rawPrompt, autoEnhance = true) {
  const trimmed = String(rawPrompt || '').trim();
  if (!trimmed) return '生成图片：日系动漫美女，穿白色连衣裙站在樱花树下微笑，唯美清新插画';
  if (!autoEnhance) return trimmed;
  const bareMatch = /^(?:生成图片[:：]?\s*)?(动漫美女|美女|少女|动漫少女)$/.exec(trimmed);
  if (bareMatch) {
    return `生成图片：日系${bareMatch[1]}，穿白色连衣裙站在樱花树下微笑，唯美清新插画`;
  }
  if (!/^(?:生成图片|画一|绘制|创建图像|generate image)/i.test(trimmed)) {
    return `生成图片：${trimmed}`;
  }
  return trimmed;
}

function findGeneratedImages() {
  const all = Array.from(document.querySelectorAll('img'));
  return all.filter((img) => {
    const w = Math.max(img.naturalWidth || 0, img.width || 0);
    const h = Math.max(img.naturalHeight || 0, img.height || 0);
    if (w < 380 || h < 380) return false;
    return isAssistantImage(img) || Boolean(img.closest('[role="dialog"]'));
  });
}

function findComposerElement() {
  return document.querySelector('#prompt-textarea')
    || document.querySelector('[data-testid="prompt-textarea"]')
    || document.querySelector('form [contenteditable]:not([contenteditable="false"])')
    || document.querySelector('[contenteditable]:not([contenteditable="false"])')
    || document.querySelector('form textarea')
    || document.querySelector('textarea');
}

function setComposerText(text) {
  const proseMirror = findComposerElement();
  if (!proseMirror) throw new Error('未找到 ChatGPT 输入框');
  proseMirror.focus();
  if (proseMirror.tagName === 'TEXTAREA') {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    if (setter) setter.call(proseMirror, text);
    else proseMirror.value = text;
    proseMirror.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  try {
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(proseMirror);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, text);
  } catch {
    while (proseMirror.firstChild) proseMirror.removeChild(proseMirror.firstChild);
    const p = document.createElement('p');
    p.textContent = text;
    proseMirror.appendChild(p);
    proseMirror.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: text,
    }));
  }
}

async function clickSendButtonSafely() {
  for (let i = 0; i < 15; i += 1) {
    const sendBtn = document.querySelector('[data-testid="send-button"]')
      || document.querySelector('button[aria-label*="发送提示"], button[aria-label*="Send prompt"]');
    if (sendBtn && !sendBtn.disabled) {
      sendBtn.click();
      return true;
    }
    await sleep(120);
  }
  throw new Error('发送按钮未激活（已阻止误触语音按钮）');
}

function findLightboxDownloadButton() {
  const direct = document.querySelector(
    '[role="dialog"] button[aria-label*="下载"], [role="dialog"] button[aria-label*="Download"], button[aria-label*="下载图像"], button[aria-label*="Download image"]',
  );
  if (direct) return direct;

  // 在全屏大图查看器顶部工具栏中，定位「分享」或「在侧面板中打开」左侧的下载按钮（右上角第3个按钮区）
  const buttons = Array.from(document.querySelectorAll('button'));
  const shareIdx = buttons.findIndex((btn) => {
    const text = (btn.textContent || '').trim();
    const rect = btn.getBoundingClientRect();
    return rect.top > 20 && rect.top < 180 && (text === '分享' || text === 'Share');
  });
  if (shareIdx > 0) {
    const candidate = buttons[shareIdx - 1];
    const rect = candidate.getBoundingClientRect();
    if (rect.top > 20 && rect.top < 180 && rect.width >= 24 && rect.width <= 80) {
      return candidate;
    }
  }
  return null;
}

async function openImageAndClickDownload(targetImg, onStatus = () => {}) {
  if (!targetImg) throw new Error('当前对话未找到已生成的图片');
  enqueueImage(targetImg);

  let dlBtn = findLightboxDownloadButton();
  if (!dlBtn) {
    onStatus('正在打开大图预览…');
    targetImg.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(400);
    const clickable = targetImg.closest('button, [role="button"]') || targetImg;
    clickable.click();
    for (let i = 0; i < 20; i += 1) {
      await sleep(250);
      dlBtn = findLightboxDownloadButton();
      if (dlBtn) break;
    }
  }

  if (!dlBtn) {
    throw new Error('未找到右上角下载按钮 [↓]，请确认图片预览已打开');
  }

  onStatus('正在点击右上角下载按钮 [↓]…');
  dlBtn.click();
  return { ok: true };
}

async function runGenerateAndDownloadFlow({ prompt, autoEnhance = true, onStatus = () => {} }) {
  const finalPrompt = enhancePromptIfNeeded(prompt, autoEnhance);
  const existingSources = new Set(findGeneratedImages().map((img) => img.currentSrc || img.src));

  onStatus(`正在输入提示词：${finalPrompt}`);
  setComposerText(finalPrompt);
  await sleep(300);

  onStatus('正在点击发送按钮…');
  await clickSendButtonSafely();

  onStatus('等待 ChatGPT 生成图片中…');
  const deadline = Date.now() + 95_000;
  let newImage = null;

  while (Date.now() < deadline) {
    await sleep(1500);
    const isGenerating = Boolean(document.querySelector('[data-testid="stop-button"]'));
    const currentImages = findGeneratedImages();
    const candidate = currentImages.find((img) => {
      const src = img.currentSrc || img.src;
      return src && !existingSources.has(src) && img.complete && (img.naturalWidth || 0) >= 512;
    });
    if (candidate && !isGenerating) {
      newImage = candidate;
      break;
    }
  }

  if (!newImage) {
    throw new Error('等待图片生成超时或被内容策略拦截，请尝试开启“自动优化提示词”重试');
  }

  await sleep(800);
  await openImageAndClickDownload(newImage, onStatus);
  onStatus('已触发原图下载！');
  return { ok: true, prompt: finalPrompt };
}

function mountInPageAssistant() {
  if (typeof document?.createElement !== 'function' || !document.body) return;
  if (document.querySelector('#gpt-set-image-assistant')) return;

  const container = document.createElement('div');
  container.id = 'gpt-set-image-assistant';
  container.style.cssText = [
    'position:fixed', 'right:18px', 'bottom:88px', 'z-index:2147483640',
    'font:13px/1.45 Inter,"Microsoft YaHei",system-ui,sans-serif', 'color:#edf2ff',
  ].join(';');

  container.innerHTML = `
    <button id="gpt-set-assistant-toggle" type="button" style="
      background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#fff;border:1px solid #60a5fa;
      border-radius:999px;padding:8px 14px;font-weight:600;cursor:pointer;
      box-shadow:0 6px 20px rgba(0,0,0,0.35);display:flex;align-items:center;gap:6px;">
      <span>🎨 生图下载助手</span>
    </button>
    <div id="gpt-set-assistant-panel" hidden style="
      margin-top:8px;width:300px;background:#111827;border:1px solid #374151;
      border-radius:12px;padding:14px;box-shadow:0 12px 32px rgba(0,0,0,0.5);">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <strong style="font-size:14px;color:#f9fafb;">GPT Set 一键生图与下载</strong>
        <button id="gpt-set-assistant-close" type="button" style="
          background:transparent;border:0;color:#9ca3af;font-size:18px;cursor:pointer;padding:0 4px;">×</button>
      </div>
      <input id="gpt-set-assistant-prompt" type="text" value="生成图片：动漫美女" placeholder="输入生图提示词…" style="
        width:100%;box-sizing:border-box;padding:8px 10px;border-radius:7px;
        border:1px solid #4b5563;background:#1f2937;color:#f9fafb;margin-bottom:8px;" />
      <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:#d1d5db;margin-bottom:10px;cursor:pointer;">
        <input id="gpt-set-assistant-enhance" type="checkbox" checked />
        自动优化简短提示词（防风控拦截）
      </label>
      <div style="display:flex;gap:8px;">
        <button id="gpt-set-assistant-run" type="button" style="
          flex:1;background:#3b82f6;color:#fff;border:0;border-radius:7px;
          padding:8px 10px;font-weight:600;cursor:pointer;">一键生图并下载</button>
        <button id="gpt-set-assistant-dl-latest" type="button" style="
          background:#1f2937;color:#e5e7eb;border:1px solid #4b5563;border-radius:7px;
          padding:8px 10px;cursor:pointer;">⬇ 下载最新图</button>
      </div>
      <div id="gpt-set-assistant-status" style="margin-top:8px;font-size:12px;color:#93c5fd;min-height:18px;"></div>
    </div>
  `;

  document.body.appendChild(container);

  const toggleBtn = container.querySelector('#gpt-set-assistant-toggle');
  const closeBtn = container.querySelector('#gpt-set-assistant-close');
  const panel = container.querySelector('#gpt-set-assistant-panel');
  const promptInput = container.querySelector('#gpt-set-assistant-prompt');
  const enhanceCheck = container.querySelector('#gpt-set-assistant-enhance');
  const runBtn = container.querySelector('#gpt-set-assistant-run');
  const dlLatestBtn = container.querySelector('#gpt-set-assistant-dl-latest');
  const statusEl = container.querySelector('#gpt-set-assistant-status');

  const setStatus = (msg, isError = false) => {
    statusEl.textContent = msg;
    statusEl.style.color = isError ? '#fca5a5' : '#93c5fd';
  };

  toggleBtn.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
  });
  closeBtn.addEventListener('click', () => {
    panel.hidden = true;
  });

  runBtn.addEventListener('click', async () => {
    runBtn.disabled = true;
    dlLatestBtn.disabled = true;
    try {
      await runGenerateAndDownloadFlow({
        prompt: promptInput.value,
        autoEnhance: enhanceCheck.checked,
        onStatus: (msg) => setStatus(msg, false),
      });
    } catch (error) {
      setStatus(error.message, true);
    } finally {
      runBtn.disabled = false;
      dlLatestBtn.disabled = false;
    }
  });

  dlLatestBtn.addEventListener('click', async () => {
    dlLatestBtn.disabled = true;
    try {
      const images = findGeneratedImages();
      await openImageAndClickDownload(images[images.length - 1], (msg) => setStatus(msg, false));
      setStatus('已触发右上角下载按钮 [↓]！', false);
    } catch (error) {
      setStatus(error.message, true);
    } finally {
      dlLatestBtn.disabled = false;
    }
  });
}

if (typeof document?.createElement === 'function') {
  if (document.body) mountInPageAssistant();
  else document.addEventListener('DOMContentLoaded', mountInPageAssistant);
}

if (chrome?.runtime?.onMessage?.addListener) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'assistant:generate-and-download') {
      runGenerateAndDownloadFlow({
        prompt: message.prompt,
        autoEnhance: message.autoEnhance !== false,
      })
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    if (message?.type === 'assistant:download-latest') {
      const images = findGeneratedImages();
      openImageAndClickDownload(images[images.length - 1])
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    return false;
  });
}
