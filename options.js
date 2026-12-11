/* 本地模型网页翻译 —— 设置页逻辑 */

const DEFAULTS = {
  endpoint: 'http://127.0.0.1:1234/v1',
  model: 'hy-mt3-7b',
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

const $ = (id) => document.getElementById(id);

const PRESET_FIELDS = ['model', 'targetLang', 'batchSegments', 'batchChars', 'concurrency', 'temperature', 'timeoutSec'];

const BUILTIN_PRESETS = [
  {
    id: 'quality',
    name: '质量优先 · 7B（8k / 4 并发）',
    values: {
      model: 'hy-mt3-7b',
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
    name: '速度优先 · 1.8B（16k / 8 并发）',
    values: {
      model: 'hy-mt3-1.8b',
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

function normalizeBase(url) {
  let u = String(url || '').trim();
  if (!u) u = DEFAULTS.endpoint;
  u = u.replace(/\/+$/, '');
  u = u.replace(/\/chat\/completions$/i, '');
  u = u.replace(/\/models$/i, '');
  if (!/\/v\d+$/i.test(u)) u += '/v1';
  return u;
}

function isLocalHost(url) {
  try {
    const u = new URL(url);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1';
  } catch (e) {
    return false;
  }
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
    endpoint: normalizeBase($('endpoint').value),
    model: $('model').value.trim(),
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
  $('endpoint').value = s.endpoint;
  $('model').value = s.model;
  $('targetLang').value = s.targetLang || 'zh-CN';
  $('batchSegments').value = s.batchSegments;
  $('batchChars').value = s.batchChars;
  $('concurrency').value = s.concurrency;
  $('temperature').value = s.temperature;
  $('timeoutSec').value = s.timeoutSec;
  $('markTranslated').checked = !!s.markTranslated;
  $('autoTranslate').checked = !!s.autoTranslate;
  $('ballEnabled').checked = s.ballEnabled !== false;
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
  return PRESET_FIELDS.every((key) => String(preset.values[key]) === String(settings[key]));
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
  if (isLocalHost(endpoint)) return true;
  const pattern = originPattern(endpoint);
  if (!pattern) return false;
  try {
    // 已授权时直接返回 true；未授权会弹窗询问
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
      resolve(s);
    });
  });
}

/* ---------------- 获取模型 ---------------- */

async function fetchModels() {
  const settings = readForm();
  showResult('正在连接 ' + settings.endpoint + ' …');
  const allowed = await ensureOriginPermission(settings.endpoint);
  if (!allowed) {
    showResult('未获得访问 ' + settings.endpoint + ' 的权限，请在弹窗中允许。', 'err');
    return [];
  }
  try {
    const r = await chrome.runtime.sendMessage({
      type: 'LMT_GET_MODELS',
      settings: { endpoint: settings.endpoint }
    });
    if (!r || !r.ok) throw new Error((r && r.error) || '无法获取模型列表');

    const list = $('modelList');
    list.innerHTML = '';
    for (const id of r.models) {
      const opt = document.createElement('option');
      opt.value = id;
      list.appendChild(opt);
    }
    if (r.models.length && !settings.model) {
      $('model').value = r.models[0];
    }
    const current = $('model').value.trim();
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
  const allowed = await ensureOriginPermission(settings.endpoint);
  if (!allowed) {
    showResult('未获得访问 ' + settings.endpoint + ' 的权限，请先允许。', 'err');
    return;
  }
  showResult('正在请求模型 ' + (settings.model || '默认模型') + ' …');
  const started = Date.now();
  try {
    const r = await chrome.runtime.sendMessage({
      type: 'LMT_TRANSLATE',
      segments: ['Add to Basket', 'FREE delivery Monday, 15 December', 'Industry-leading noise cancellation'],
      settings: {
        endpoint: settings.endpoint,
        model: settings.model || undefined,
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
  const allowed = await ensureOriginPermission(settings.endpoint);
  if (!allowed) {
    showResult('未获得访问 ' + settings.endpoint + ' 的权限，请允许后再保存。', 'err');
    return false;
  }
  await new Promise((r) => chrome.storage.local.set(settings, r));
  showSave('已保存 · ' + settings.endpoint + ' · ' + (settings.model || '默认模型'), true);
  return true;
}

/* ---------------- 初始化 ---------------- */

$('fetchModels').addEventListener('click', fetchModels);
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

for (const id of ['model', 'targetLang', 'batchSegments', 'batchChars', 'concurrency', 'temperature', 'timeoutSec']) {
  $(id).addEventListener('change', updatePresetSelection);
}

(async () => {
  const s = await loadSettings();
  fillForm(s);
  customPresets = await getCustomPresets();
  renderPresets(currentPresetId());
})();
