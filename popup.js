/* 译点 LingoDot —— 弹窗逻辑 */

const DEFAULTS = {
  provider: 'local',
  endpoint: 'http://127.0.0.1:1234/v1',
  model: 'hy-mt3-7b',
  apiEndpoint: 'https://api.openai.com/v1',
  apiModel: '',
  apiKey: '',
  deeplKey: '',
  targetLang: 'zh-CN',
  markTranslated: false
};

const PROVIDER_LABELS = {
  local: '本地模型',
  online: '在线大模型',
  'bing-free': '微软翻译（免费）',
  'google-free': 'Google 翻译（免费）',
  mymemory: 'MyMemory（免费）',
  deepl: 'DeepL API'
};

const $ = (id) => document.getElementById(id);

let tab = null;
let state = null;
let settings = Object.assign({}, DEFAULTS);
let pollTimer = null;

function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(DEFAULTS, (v) => resolve(Object.assign({}, DEFAULTS, v || {})));
  });
}

function isRestricted(url) {
  if (!url) return true;
  return /^(chrome|edge|about|devtools|chrome-extension|view-source):/i.test(url) ||
    /^https:\/\/chrome\.google\.com\/webstore/i.test(url) ||
    /^https:\/\/chromewebstore\.google\.com/i.test(url);
}

async function ping() {
  if (!tab || typeof tab.id !== 'number') return null;
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'LMT_PING' });
    return r && r.ok ? r.state : null;
  } catch (e) {
    return null;
  }
}

async function ensureContent() {
  let s = await ping();
  if (s) return s;
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ['content.css'] });
  } catch (e) { /* ignore */ }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  } catch (e) { /* ignore */ }
  await new Promise((r) => setTimeout(r, 150));
  return await ping();
}

function renderSettings() {
  const provider = settings.provider || 'local';
  $('lang').value = settings.targetLang || 'zh-CN';
  if (provider === 'local') {
    $('modelName').textContent = settings.model || '未选择模型';
    try {
      const u = new URL(settings.endpoint);
      const path = u.pathname.replace(/\/+$/, '');
      $('endpoint').textContent = u.host + (path && path !== '/' ? path : '');
    } catch (e) {
      $('endpoint').textContent = settings.endpoint || '';
    }
  } else if (provider === 'online') {
    $('modelName').textContent = settings.apiModel || '未填写模型';
    try {
      const u = new URL(settings.apiEndpoint);
      $('endpoint').textContent = u.host;
    } catch (e) {
      $('endpoint').textContent = settings.apiEndpoint || '';
    }
  } else {
    $('modelName').textContent = PROVIDER_LABELS[provider] || provider;
    $('endpoint').textContent = provider === 'deepl'
      ? 'api-free.deepl.com'
      : (provider === 'bing-free' ? 'edge.microsoft.com' : (provider === 'google-free' ? 'clients5.google.com' : 'mymemory.translated.net'));
  }
}

function renderState() {
  const btn = $('mainBtn');
  const wrap = $('progressWrap');
  const s = state;

  if (!s) {
    btn.textContent = '翻译此页';
    btn.className = 'main-btn';
    btn.disabled = false;
    wrap.hidden = true;
    return;
  }

  if (s.busy) {
    btn.textContent = '停止翻译';
    btn.className = 'main-btn stop';
    btn.disabled = false;
    wrap.hidden = false;
    const done = Math.min(s.done || 0, s.total || 0);
    const pct = s.total ? Math.round((done / s.total) * 100) : 0;
    $('progressInner').style.width = pct + '%';
    $('progressText').textContent = done + ' / ' + (s.total || 0);
    return;
  }

  if (s.active) {
    btn.textContent = '还原原文';
    btn.className = 'main-btn restore';
    btn.disabled = false;
    wrap.hidden = false;
    $('progressInner').style.width = '100%';
    $('progressText').textContent = '已翻译 ' + (s.translated || 0) + ' 段';
    return;
  }

  btn.textContent = '翻译此页';
  btn.className = 'main-btn';
  btn.disabled = false;
  wrap.hidden = true;
}

async function refreshState() {
  state = await ping();
  renderState();
}

function setHint(text) {
  $('hint').textContent = text;
}

async function checkConnection() {
  const conn = $('conn');
  const text = $('connText');
  conn.className = 'conn';
  text.textContent = '检测中…';

  const provider = settings.provider || 'local';
  if (provider === 'online') {
    if (!settings.apiKey) {
      conn.classList.add('bad');
      text.textContent = '未配置在线模型 Key';
      setHint('请到设置页填写在线大模型的 API Key 和模型 id');
      return;
    }
    if (!settings.apiModel) {
      conn.classList.add('bad');
      text.textContent = '未填写在线模型';
      setHint('请到设置页填写在线大模型的模型 id');
      return;
    }
    conn.classList.add('ok');
    text.textContent = '在线大模型已配置';
    setHint('当前使用「' + settings.apiModel + '」，文本会发往你填写的 API 地址');
    return;
  }
  if (provider !== 'local') {
    if (provider === 'deepl' && !settings.deeplKey) {
      conn.classList.add('bad');
      text.textContent = '未配置 DeepL Key';
      setHint('请到设置页填写 DeepL API Key，或换一个免 Key 的在线翻译源');
      return;
    }
    conn.classList.add('ok');
    text.textContent = '在线翻译源';
    setHint('当前使用「' + (PROVIDER_LABELS[provider] || provider) + '」，不依赖本地模型');
    return;
  }

  try {
    const r = await chrome.runtime.sendMessage({ type: 'LMT_GET_MODELS' });
    if (r && r.ok) {
      conn.classList.add('ok');
      text.textContent = '已连接 · ' + r.models.length + ' 个模型';
      if (settings.model && r.models.length && r.models.indexOf(settings.model) === -1) {
        setHint('注意：当前模型「' + settings.model + '」不在本地服务已加载列表中');
      }
    } else {
      throw new Error((r && r.error) || '连接失败');
    }
  } catch (e) {
    conn.classList.add('bad');
    text.textContent = '未连接本地模型服务';
    setHint('无法连接翻译服务，请确认本地模型服务已启动并允许扩展访问');
  }
}

async function onMainClick() {
  if (!tab || isRestricted(tab.url)) {
    setHint('当前页面不支持翻译，请在普通网页上使用');
    return;
  }
  const btn = $('mainBtn');
  btn.disabled = true;
  try {
    const s = await ensureContent();
    if (!s) {
      setHint('无法访问当前页面，请刷新后重试');
      return;
    }
    if (s.busy) {
      await chrome.tabs.sendMessage(tab.id, { type: 'LMT_TOGGLE' });
    } else if (s.active) {
      await chrome.tabs.sendMessage(tab.id, { type: 'LMT_RESTORE' });
      setHint('已还原原文');
    } else {
      await chrome.tabs.sendMessage(tab.id, { type: 'LMT_START' });
      setHint('翻译进行中，可关闭此面板，进度会显示在页面右下角');
    }
    await new Promise((r) => setTimeout(r, 250));
    await refreshState();
  } finally {
    btn.disabled = false;
  }
}

async function init() {
  settings = await getSettings();
  renderSettings();

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  tab = tabs && tabs[0] ? tabs[0] : null;

  await refreshState();
  pollTimer = setInterval(refreshState, 600);
  window.addEventListener('unload', () => clearInterval(pollTimer));

  checkConnection();
}

$('mainBtn').addEventListener('click', onMainClick);

$('lang').addEventListener('change', async () => {
  settings.targetLang = $('lang').value;
  await new Promise((r) => chrome.storage.local.set({ targetLang: settings.targetLang }, r));
  setHint('目标语言已更新，重新翻译后生效');
});

$('settingsBtn').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('optionsLink').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

init();
