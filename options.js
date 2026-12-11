/* 译点 LingoDot —— 设置页逻辑 */

const DEFAULTS = {
  provider: 'local',
  endpoint: 'http://127.0.0.1:1234/v1',
  model: 'hy-mt3-7b',
  apiEndpoint: 'https://api.openai.com/v1',
  apiModel: '',
  apiKey: '',
  deeplKey: '',
  targetLang: 'zh-CN',
  batchSegments: 30,
  batchChars: 1500,
  concurrency: 4,
  temperature: 0.1,
  timeoutSec: 180,
  markTranslated: false,
  autoTranslate: false,
  ballEnabled: true
};

const PROVIDER_INFO = {
  local: {
    label: '本地模型（LM Studio / Ollama / llama.cpp）',
    hint: '调用本机或局域网里的 OpenAI 兼容服务；文本默认不出本机。'
  },
  online: {
    label: '在线大模型（OpenAI 兼容 API）',
    hint: '填写 API 地址、模型和 Key；文本会发往该在线服务商，支持 DeepSeek、OpenAI、Moonshot 等兼容接口。'
  },
  'bing-free': {
    label: '微软翻译（免费，无需 Key）',
    hint: '使用微软 Edge 的免费翻译端点；不需要 Key，稳定性和额度由微软控制。'
  },
  'google-free': {
    label: 'Google 翻译（免费，无需 Key）',
    hint: '使用 Google Chrome 词典扩展的免 Key 端点；速度快，但属于非官方接口，可能限流。'
  },
  mymemory: {
    label: 'MyMemory（免费，无需 Key）',
    hint: '免费公共翻译 API；匿名大约每天 5000 字符，单次文本上限约 500 字节。'
  },
  deepl: {
    label: 'DeepL API（需要 Key）',
    hint: '翻译质量好；免费版 Key 以 :fx 结尾，会自动走 api-free.deepl.com。'
  }
};

const $ = (id) => document.getElementById(id);

const PRESET_FIELDS = ['provider', 'model', 'apiModel', 'targetLang', 'batchSegments', 'batchChars', 'concurrency', 'temperature', 'timeoutSec'];

const BUILTIN_PRESETS = [
  {
    id: 'quality',
    name: 'LM Studio · 质量优先 7B（8k / 4 并发）',
    values: {
      provider: 'local',
      model: 'hy-mt3-7b',
      apiModel: '',
      targetLang: 'zh-CN',
      batchSegments: 30,
      batchChars: 1500,
      concurrency: 4,
      temperature: 0.1,
      timeoutSec: 180
    }
  },
  {
    id: 'speed',
    name: 'LM Studio · 速度优先 1.8B（16k / 8 并发）',
    values: {
      provider: 'local',
      model: 'hy-mt3-1.8b',
      apiModel: '',
      targetLang: 'zh-CN',
      batchSegments: 30,
      batchChars: 1500,
      concurrency: 8,
      temperature: 0.1,
      timeoutSec: 180
    }
  }
];

let customPresets = [];

function normalizeBase(url, fallback) {
  let u = String(url || '').trim();
  if (!u) u = fallback || DEFAULTS.endpoint;
  u = u.replace(/\/+$/, '');
  u = u.replace(/\/chat\/completions$/i, '');
  u = u.replace(/\/models$/i, '');
  if (!/\/v\d+$/i.test(u)) u += '/v1';
  return u;
}

function originPattern(url) {
  try {
    const u = new URL(url);
    return u.origin + '/*';
  } catch (e) {
    return null;
  }
}

function readForm() {
  return {
    provider: $('provider').value || 'local',
    endpoint: normalizeBase($('endpoint').value),
    model: $('model').value.trim(),
    apiEndpoint: normalizeBase($('apiEndpoint').value, 'https://api.openai.com/v1'),
    apiModel: $('apiModel').value.trim(),
    apiKey: $('apiKey').value.trim(),
    deeplKey: $('deeplKey').value.trim(),
    targetLang: $('targetLang').value,
    batchSegments: clampInt($('batchSegments').value, 1, 80, 30),
    batchChars: clampInt($('batchChars').value, 200, 6000, 1500),
    concurrency: clampInt($('concurrency').value, 1, 8, 4),
    temperature: clampFloat($('temperature').value, 0, 1, 0.1),
    timeoutSec: clampInt($('timeoutSec').value, 10, 600, 180),
    markTranslated: $('markTranslated').checked,
    autoTranslate: $('autoTranslate').checked,
    ballEnabled: $('ballEnabled').checked
  };
}

function clampInt(v, min, max, fallback) {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampFloat(v, min, max, fallback) {
  const n = parseFloat(v);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function fillForm(s) {
  $('provider').value = s.provider || 'local';
  $('endpoint').value = s.endpoint;
  $('model').value = s.model;
  $('apiEndpoint').value = s.apiEndpoint || DEFAULTS.apiEndpoint;
  $('apiModel').value = s.apiModel || '';
  $('apiKey').value = s.apiKey || '';
  $('deeplKey').value = s.deeplKey || '';
  $('targetLang').value = s.targetLang || 'zh-CN';
  $('batchSegments').value = s.batchSegments;
  $('batchChars').value = s.batchChars;
  $('concurrency').value = s.concurrency;
  $('temperature').value = s.temperature;
  $('timeoutSec').value = s.timeoutSec;
  $('markTranslated').checked = !!s.markTranslated;
  $('autoTranslate').checked = !!s.autoTranslate;
  $('ballEnabled').checked = s.ballEnabled !== false;
  syncProviderUI();
}

function syncProviderUI() {
  const provider = $('provider').value || 'local';
  const info = PROVIDER_INFO[provider] || PROVIDER_INFO.local;
  $('providerHint').textContent = info.hint;
  $('localFields').hidden = provider !== 'local';
  $('onlineFields').hidden = provider !== 'online';
  $('deeplKeyField').hidden = provider !== 'deepl';
}

/* ---------------- 预设 ---------------- */

function allPresets() {
  return BUILTIN_PRESETS.concat(customPresets);
}

function getCustomPresets() {
  return new Promise((resolve) => {
    chrome.storage.local.get({ presets: [] }, (v) => {
      resolve(Array.isArray(v.presets) ? v.presets : []);
    });
  });
}

function setCustomPresets(list) {
  return new Promise((resolve) => chrome.storage.local.set({ presets: list }, resolve));
}

function renderPresets(selectedId) {
  const sel = $('presetSelect');
  sel.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '自定义设置（未匹配预设）';
  sel.appendChild(placeholder);
  for (const p of allPresets()) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    sel.appendChild(opt);
  }
  if (selectedId) sel.value = selectedId;
}

function presetMatches(preset, settings) {
  return PRESET_FIELDS.every((key) => String(preset.values[key] == null ? '' : preset.values[key]) === String(settings[key] == null ? '' : settings[key]));
}

function currentPresetId() {
  const settings = readForm();
  const hit = allPresets().find((p) => presetMatches(p, settings));
  return hit ? hit.id : '';
}

function updatePresetSelection() {
  $('presetSelect').value = currentPresetId();
}

async function applyPreset() {
  const id = $('presetSelect').value;
  const preset = allPresets().find((p) => p.id === id);
  if (!preset) {
    showSave('先选择一个预设', false);
    return;
  }
  fillForm(Object.assign({}, readForm(), preset.values));
  const saved = await save();
  if (!saved) {
    showSave('预设未保存：先允许接口地址的访问权限', false);
    return;
  }
  showSave('已应用预设 · ' + preset.name, true);
  renderPresets(id);
}

async function savePreset() {
  const name = $('presetName').value.trim();
  if (!name) {
    showSave('先给预设起个名字', false);
    return;
  }
  const settings = readForm();
  const values = {};
  for (const key of PRESET_FIELDS) values[key] = settings[key];

  const list = await getCustomPresets();
  const existing = list.find((p) => p.name === name);
  let selectedId = '';
  if (existing) {
    existing.values = values;
    selectedId = existing.id;
  } else {
    const preset = { id: 'custom-' + Date.now(), name, values };
    list.push(preset);
    selectedId = preset.id;
  }
  await setCustomPresets(list);
  customPresets = list;
  renderPresets(selectedId);
  $('presetName').value = '';
  showSave('已保存预设 · ' + name, true);
}

async function deletePreset() {
  const id = $('presetSelect').value;
  if (!id) {
    showSave('先选择一个自定义预设', false);
    return;
  }
  if (BUILTIN_PRESETS.some((p) => p.id === id)) {
    showSave('内置预设不能删除', false);
    return;
  }
  const list = (await getCustomPresets()).filter((p) => p.id !== id);
  await setCustomPresets(list);
  customPresets = list;
  renderPresets('');
  showSave('已删除预设', true);
}

function showResult(text, type) {
  const el = $('result');
  el.textContent = text;
  el.className = type || '';
}

function showSave(text, ok) {
  const el = $('saveResult');
  el.textContent = text;
  el.style.color = ok === false ? '#b91c1c' : '#15803d';
}

async function ensureOriginPermission(endpoint) {
  const pattern = originPattern(endpoint);
  if (!pattern) return false;
  try {
    // manifest 里已声明的本机端口会直接命中；其他端口会弹窗请求可选权限
    const granted = await chrome.permissions.contains({ origins: [pattern] });
    if (granted) return true;
    return await chrome.permissions.request({ origins: [pattern] });
  } catch (e) {
    return false;
  }
}

async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(DEFAULTS, (v) => {
      const s = Object.assign({}, DEFAULTS, v || {});
      s.endpoint = normalizeBase(s.endpoint);
      s.apiEndpoint = normalizeBase(s.apiEndpoint, 'https://api.openai.com/v1');
      resolve(s);
    });
  });
}

/* ---------------- 获取模型 ---------------- */

async function fetchModels() {
  const settings = readForm();
  const provider = settings.provider;
  if (provider !== 'local' && provider !== 'online') {
    showResult('当前翻译源不需要模型列表；切回「本地模型」或「在线大模型」后再获取。');
    return [];
  }
  const endpoint = provider === 'online' ? settings.apiEndpoint : settings.endpoint;
  const modelInput = provider === 'online' ? $('apiModel') : $('model');
  if (provider === 'online' && !settings.apiKey) {
    showResult('在线大模型需要 API Key，请先填写。', 'err');
    return [];
  }
  showResult('正在连接 ' + endpoint + ' …');
  const allowed = await ensureOriginPermission(endpoint);
  if (!allowed) {
    showResult('未获得访问 ' + endpoint + ' 的权限，请在弹窗中允许。', 'err');
    return [];
  }
  try {
    const r = await chrome.runtime.sendMessage({
      type: 'LMT_GET_MODELS',
      settings: {
        provider: provider,
        endpoint: endpoint,
        apiEndpoint: endpoint,
        apiKey: settings.apiKey
      }
    });
    if (!r || !r.ok) throw new Error((r && r.error) || '无法获取模型列表');

    const list = $('modelList');
    list.innerHTML = '';
    for (const id of r.models) {
      const opt = document.createElement('option');
      opt.value = id;
      list.appendChild(opt);
    }
    if (r.models.length && !modelInput.value.trim()) {
      modelInput.value = r.models[0];
    }
    const current = modelInput.value.trim();
    const hit = r.models.includes(current);
    showResult(
      '连接成功，已加载 ' + r.models.length + ' 个模型：\n' + r.models.join('\n') +
      (hit ? '\n\n当前填写的模型在列表中。' : '\n\n注意：当前填写的「' + current + '」不在列表中。'),
      'ok'
    );
    return r.models;
  } catch (e) {
    showResult('连接失败：' + (e && e.message ? e.message : e), 'err');
    return [];
  }
}

/* ---------------- 测试翻译 ---------------- */

async function testTranslation() {
  const settings = readForm();
  const provider = settings.provider;
  if (provider === 'local' || provider === 'online') {
    const endpoint = provider === 'online' ? settings.apiEndpoint : settings.endpoint;
    const allowed = await ensureOriginPermission(endpoint);
    if (!allowed) {
      showResult('未获得访问 ' + endpoint + ' 的权限，请先允许。', 'err');
      return;
    }
  }
  if (provider === 'online' && !settings.apiKey) {
    showResult('在线大模型需要 API Key，请先填写。', 'err');
    return;
  }
  if (provider === 'online' && !settings.apiModel) {
    showResult('在线大模型需要填写模型 id，请先填写。', 'err');
    return;
  }
  if (provider === 'deepl' && !settings.deeplKey) {
    showResult('DeepL 需要 API Key，请先填写。', 'err');
    return;
  }
  const providerName = (PROVIDER_INFO[provider] || PROVIDER_INFO.local).label;
  showResult('正在请求 ' + providerName + ' …');
  const started = Date.now();
  try {
    const r = await chrome.runtime.sendMessage({
      type: 'LMT_TRANSLATE',
      segments: ['Add to Basket', 'FREE delivery Monday, 15 December', 'Industry-leading noise cancellation'],
      settings: {
        provider: provider,
        endpoint: provider === 'online' ? settings.apiEndpoint : settings.endpoint,
        model: provider === 'online' ? settings.apiModel : (settings.model || undefined),
        apiEndpoint: settings.apiEndpoint,
        apiModel: settings.apiModel,
        apiKey: settings.apiKey,
        deeplKey: settings.deeplKey,
        temperature: settings.temperature,
        timeoutSec: settings.timeoutSec
      }
    });
    if (!r || !r.ok) throw new Error((r && r.error) || '翻译失败');
    const cost = ((Date.now() - started) / 1000).toFixed(1);
    const lines = (r.translations || []).map((t, i) => (i + 1) + '. ' + t).join('\n');
    showResult('连接成功，用时 ' + cost + ' 秒。试译结果：\n' + lines, 'ok');
  } catch (e) {
    showResult('测试失败：' + (e && e.message ? e.message : e), 'err');
  }
}

/* ---------------- 保存 ---------------- */

async function save() {
  const settings = readForm();
  const provider = settings.provider;
  if (provider === 'local' || provider === 'online') {
    const endpoint = provider === 'online' ? settings.apiEndpoint : settings.endpoint;
    const allowed = await ensureOriginPermission(endpoint);
    if (!allowed) {
      showResult('未获得访问 ' + endpoint + ' 的权限，请允许后再保存。', 'err');
      return false;
    }
  }
  if (provider === 'online' && !settings.apiKey) {
    showResult('在线大模型需要 API Key，请先填写再保存。', 'err');
    return false;
  }
  if (provider === 'online' && !settings.apiModel) {
    showResult('在线大模型需要填写模型 id，请先填写再保存。', 'err');
    return false;
  }
  if (provider === 'deepl' && !settings.deeplKey) {
    showResult('DeepL 需要 API Key，请先填写再保存。', 'err');
    return false;
  }
  await new Promise((r) => chrome.storage.local.set(settings, r));
  const providerName = (PROVIDER_INFO[provider] || PROVIDER_INFO.local).label;
  let detail = '';
  if (provider === 'local') detail = ' · ' + (settings.model || '默认模型');
  if (provider === 'online') detail = ' · ' + (settings.apiModel || '未填写模型');
  showSave('已保存 · ' + providerName + detail, true);
  return true;
}

/* ---------------- 初始化 ---------------- */

$('fetchModels').addEventListener('click', fetchModels);
$('fetchOnlineModels').addEventListener('click', fetchModels);
$('testBtn').addEventListener('click', testTranslation);
$('saveBtn').addEventListener('click', save);
$('applyPreset').addEventListener('click', applyPreset);
$('savePreset').addEventListener('click', savePreset);
$('deletePreset').addEventListener('click', deletePreset);

$('clearCache').addEventListener('click', async () => {
  try {
    const r = await chrome.runtime.sendMessage({ type: 'LMT_CACHE_CLEAR' });
    if (r && r.ok) showSave('已清除 ' + (r.cleared || 0) + ' 条译文缓存', true);
    else showSave('清除失败：' + ((r && r.error) || '未知错误'), false);
  } catch (e) {
    showSave('清除失败：' + (e && e.message ? e.message : e), false);
  }
});

$('provider').addEventListener('change', () => {
  syncProviderUI();
  updatePresetSelection();
});

for (const id of ['model', 'apiModel', 'targetLang', 'batchSegments', 'batchChars', 'concurrency', 'temperature', 'timeoutSec']) {
  $(id).addEventListener('change', updatePresetSelection);
}

(async () => {
  const s = await loadSettings();
  fillForm(s);
  customPresets = await getCustomPresets();
  renderPresets(currentPresetId());
})();
