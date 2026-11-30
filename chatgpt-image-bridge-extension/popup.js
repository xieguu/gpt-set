import managedConfig from './managed-config.js';

const endpointInput = document.querySelector('#endpoint');
const tokenInput = document.querySelector('#token');
const enabledInput = document.querySelector('#enabled');
const currentEndpoint = document.querySelector('#currentEndpoint');
const managedState = document.querySelector('#managedState');
const status = document.querySelector('#status');
const promptInput = document.querySelector('#promptText');
const autoEnhanceInput = document.querySelector('#autoEnhance');

async function effectiveConfig() {
  if (managedConfig.managed) return { ...managedConfig };
  const stored = await chrome.storage.local.get(['endpoint', 'token', 'enabled']);
  return { ...managedConfig, ...stored };
}

async function render() {
  const config = await effectiveConfig();
  endpointInput.value = config.endpoint;
  tokenInput.value = config.token;
  enabledInput.checked = config.enabled;
  currentEndpoint.textContent = config.endpoint;
  managedState.textContent = config.managed
    ? '由 GPT Set 环境托管；请在主界面修改绑定。'
    : '默认配置，可在下方手动覆盖。';
  for (const input of [endpointInput, tokenInput, enabledInput]) input.disabled = Boolean(config.managed);
  document.querySelector('#save').disabled = Boolean(config.managed);
  document.querySelector('#reset').disabled = Boolean(config.managed);
}

document.querySelector('#save').addEventListener('click', async () => {
  if (managedConfig.managed) return;
  const endpoint = endpointInput.value.trim();
  if (!/^http:\/\/127\.0\.0\.1(?::\d+)?\//.test(endpoint)) {
    status.textContent = '端点必须是 127.0.0.1 本地 HTTP 地址';
    return;
  }

  await chrome.storage.local.set({
    endpoint,
    token: tokenInput.value,
    enabled: enabledInput.checked,
  });
  currentEndpoint.textContent = endpoint;
  status.textContent = '已保存手动配置';
});

document.querySelector('#reset').addEventListener('click', async () => {
  if (managedConfig.managed) return;
  await chrome.storage.local.remove(['endpoint', 'token', 'enabled']);
  await render();
  status.textContent = '已恢复托管默认值';
});

async function sendToActiveChatTab(message) {
  if (!chrome.tabs?.query) throw new Error('当前环境不支持标签页通信，请使用页面右下角「🎨 生图下载助手」悬浮按钮');
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];
  if (!activeTab?.id) throw new Error('未找到当前活动的 ChatGPT 标签页');
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(activeTab.id, message, (response) => {
      const err = chrome.runtime.lastError;
      if (err) reject(new Error(err.message));
      else resolve(response);
    });
  });
}

document.querySelector('#generateAndDownload')?.addEventListener('click', async () => {
  status.textContent = '正在执行生图与下载流程…';
  try {
    const res = await sendToActiveChatTab({
      type: 'assistant:generate-and-download',
      prompt: promptInput?.value || '生成图片：动漫美女',
      autoEnhance: autoEnhanceInput?.checked !== false,
    });
    status.textContent = res?.ok ? '已完成生图并触发原图下载！' : `执行失败：${res?.error || '未知错误'}`;
  } catch (error) {
    status.textContent = error.message;
  }
});

document.querySelector('#downloadLatest')?.addEventListener('click', async () => {
  status.textContent = '正在打开大图并触发右上角下载按钮…';
  try {
    const res = await sendToActiveChatTab({ type: 'assistant:download-latest' });
    status.textContent = res?.ok ? '已触发右上角下载按钮 [↓]！' : `下载失败：${res?.error || '未知错误'}`;
  } catch (error) {
    status.textContent = error.message;
  }
});

render().catch((error) => {
  status.textContent = `读取配置失败：${error.message}`;
});
