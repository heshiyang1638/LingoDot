/*
 * 网页翻译 —— 后台服务
 * 支持本地 OpenAI 兼容服务、在线大模型 API，以及微软 / Google / MyMemory / DeepL 在线翻译源。
 */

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

const PROVIDER_LABELS = {
  local: '本地模型',
  online: '在线大模型',
  'bing-free': '微软翻译（免费）',
  'google-free': 'Google 翻译（免费）',
  mymemory: 'MyMemory（免费）',
  deepl: 'DeepL API'
};

const PROVIDER_ORDER = ['local', 'online', 'bing-free', 'google-free', 'mymemory', 'deepl'];


const LANG_LABELS = {
  'zh-CN': '简体中文（Simplified Chinese）',
  'zh-TW': '繁體中文（Traditional Chinese）',
  en: 'English（英语）',
  ja: '日本語（日语）',
  ko: '한국어（韩语）',
  de: 'Deutsch（德语）',
  fr: 'Français（法语）',
  es: 'Español（西班牙语）',
  ru: 'Русский（俄语）',
  pt: 'Português（葡萄牙语）',
  it: 'Italiano（意大利语）',
  nl: 'Nederlands（荷兰语）',
  pl: 'Polski（波兰语）',
  tr: 'Türkçe（土耳其语）',
  vi: 'Tiếng Việt（越南语）',
  th: 'ไทย（泰语）',
  id: 'Bahasa Indonesia（印尼语）',
  ar: 'العربية（阿拉伯语）',
  hi: 'हिन्दी（印地语）'
};

const MS_LANG = {
  'zh-CN': 'zh-Hans',
  'zh-TW': 'zh-Hant',
  en: 'en',
  ja: 'ja',
  ko: 'ko',
  de: 'de',
  fr: 'fr',
  es: 'es',
  ru: 'ru',
  pt: 'pt',
  it: 'it',
  nl: 'nl',
  pl: 'pl',
  tr: 'tr',
  vi: 'vi',
  th: 'th',
  id: 'id',
  ar: 'ar',
  hi: 'hi'
};

const DEEPL_LANG = {
  'zh-CN': 'ZH-HANS',
  'zh-TW': 'ZH-HANT',
  en: 'EN-US',
  ja: 'JA',
  ko: 'KO',
  de: 'DE',
  fr: 'FR',
  es: 'ES',
  ru: 'RU',
  pt: 'PT-PT',
  it: 'IT',
  nl: 'NL',
  pl: 'PL',
  tr: 'TR',
  id: 'ID'
};

const SEP = '@@@';

/* ---------------- 译文缓存（IndexedDB，跨页面/跨会话） ---------------- */

const CACHE_DB = 'lmt-cache';
const CACHE_STORE = 'translations';
const CACHE_VERSION = 'v2';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 20000;
const CACHE_TRIM_TO = 18000;
let cacheDbPromise = null;

function openCacheDb() {
  if (cacheDbPromise) return cacheDbPromise;
  cacheDbPromise = new Promise((resolve) => {
    let req;
    try {
      req = indexedDB.open(CACHE_DB, 1);
    } catch (e) {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        const store = db.createObjectStore(CACHE_STORE, { keyPath: 'k' });
        store.createIndex('t', 't');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return cacheDbPromise;
}

function providerOf(settings) {
  const id = settings && settings.provider;
  return PROVIDER_ORDER.includes(id) ? id : 'local';
}

function isChatProvider(settings) {
  const provider = providerOf(settings);
  return provider === 'local' || provider === 'online';
}

function endpointFor(settings) {
  if (providerOf(settings) === 'online') {
    return normalizeBase(settings.apiEndpoint, 'https://api.openai.com/v1');
  }
  return normalizeBase(settings.endpoint);
}

function modelFor(settings) {
  if (providerOf(settings) === 'online') return String(settings.apiModel || '').trim();
  return String(settings.model || '').trim();
}

function apiKeyFor(settings) {
  return String(settings.apiKey || '').trim();
}

function chatHeaders(settings) {
  const headers = { 'Content-Type': 'application/json' };
  if (providerOf(settings) === 'online') {
    const key = apiKeyFor(settings);
    if (!key) throw new TranslationError('在线大模型需要 API Key，请先在扩展设置里填写');
    headers.Authorization = 'Bearer ' + key;
  }
  return headers;
}

function cacheKey(text, settings, ctx) {
  const page = ctx ? ((ctx.host || '') + '\u0002' + (ctx.title || '')) : '';
  const provider = providerOf(settings);
  const model = (provider === 'local' || provider === 'online') ? modelFor(settings) : '';
  const endpoint = provider === 'online' ? endpointFor(settings) : '';
  return [CACHE_VERSION, provider, endpoint, model, settings.targetLang || '', page, text].join('\u0001');
}

async function cacheGetMany(keys) {
  const out = new Map();
  const db = await openCacheDb();
  if (!db || !keys.length) return out;
  try {
    await new Promise((resolve) => {
      const tx = db.transaction(CACHE_STORE, 'readonly');
      const store = tx.objectStore(CACHE_STORE);
      let left = keys.length;
      const done = () => {
        if (--left <= 0) resolve();
      };
      for (const key of keys) {
        const req = store.get(key);
        req.onsuccess = () => {
          if (req.result && typeof req.result.v === 'string') out.set(key, req.result.v);
          done();
        };
        req.onerror = done;
      }
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch (e) {
    /* 缓存不可用时静默降级 */
  }
  return out;
}

async function cachePutMany(entries) {
  if (!entries.length) return;
  const db = await openCacheDb();
  if (!db) return;
  try {
    await new Promise((resolve) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      const store = tx.objectStore(CACHE_STORE);
      const now = Date.now();
      for (const entry of entries) store.put({ k: entry.k, v: entry.v, t: now });
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
  } catch (e) {
    /* ignore */
  }
}

async function clearCache() {
  const db = await openCacheDb();
  if (!db) return 0;
  return new Promise((resolve) => {
    let count = 0;
    try {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      const store = tx.objectStore(CACHE_STORE);
      const countReq = store.count();
      countReq.onsuccess = () => {
        count = countReq.result || 0;
        store.clear();
      };
      tx.oncomplete = () => resolve(count);
      tx.onerror = () => resolve(0);
      tx.onabort = () => resolve(0);
    } catch (e) {
      resolve(0);
    }
  });
}

async function pruneCache() {
  const db = await openCacheDb();
  if (!db) return;
  try {
    const tx = db.transaction(CACHE_STORE, 'readwrite');
    const store = tx.objectStore(CACHE_STORE);
    const index = store.index('t');
    const cutoff = Date.now() - CACHE_TTL_MS;
    const req = index.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      if (cursor.value && cursor.value.t < cutoff) cursor.delete();
      cursor.continue();
    };
  } catch (e) {
    /* ignore */
  }
}

async function trimCache() {
  const db = await openCacheDb();
  if (!db) return;
  try {
    const count = await new Promise((resolve) => {
      const tx = db.transaction(CACHE_STORE, 'readonly');
      const req = tx.objectStore(CACHE_STORE).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
      tx.onerror = () => resolve(0);
      tx.onabort = () => resolve(0);
    });
    if (count <= CACHE_MAX_ENTRIES) return;

    let left = count - CACHE_TRIM_TO;
    await new Promise((resolve) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      const index = tx.objectStore(CACHE_STORE).index('t');
      const req = index.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || left <= 0) return;
        cursor.delete();
        left--;
        cursor.continue();
      };
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
  } catch (e) {
    /* ignore */
  }
}

setTimeout(() => {
  pruneCache();
  trimCache();
}, 8000);

class TranslationError extends Error {
  constructor(message, fatal) {
    super(message);
    this.name = 'TranslationError';
    this.fatal = fatal !== false;
  }
}

/* ---------------- 配置 ---------------- */

function normalizeBase(url, fallback) {
  let u = String(url || '').trim();
  if (!u) u = fallback || DEFAULTS.endpoint;
  u = u.replace(/\/+$/, '');
  u = u.replace(/\/chat\/completions$/i, '');
  u = u.replace(/\/models$/i, '');
  if (!/\/v\d+$/i.test(u)) u += '/v1';
  return u;
}

function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(DEFAULTS, (v) => {
      const merged = Object.assign({}, DEFAULTS, v || {});
      merged.endpoint = normalizeBase(merged.endpoint);
      merged.apiEndpoint = normalizeBase(merged.apiEndpoint, 'https://api.openai.com/v1');
      resolve(merged);
    });
  });
}

/* ---------------- 提示词 ---------------- */

function buildSystemPrompt(count, settings, ctx) {
  const lang = LANG_LABELS[settings.targetLang] || settings.targetLang;
  const page = ctx && ctx.title
    ? '页面背景（仅用于把握术语，不要翻译也不要输出）：标题「' + ctx.title + '」，站点 ' + (ctx.host || '') + '。'
    : '';
  return [
    '你是一名专业的网页本地化翻译引擎，把网页文本翻译成' + lang + '。',
    page,
    '用户消息包含 ' + count + ' 段网页文本，段与段之间用单独一行的 ' + SEP + ' 分隔。请逐段翻译。',
    '输入可能混合多种语言（例如同一页有英语、日语、韩语、俄语、阿拉伯语等）。请逐段独立判断该段源语言，不要把整批文本当成同一种语言，也不要因为前一段是某种语言就沿用它的译法。',
    '硬性要求：',
    '1. 输出必须正好 ' + count + ' 段，顺序与输入一致，段与段之间用单独一行的 ' + SEP + ' 分隔。',
    '2. 不要输出编号、解释、说明或多余空行，只输出译文本身。',
    '3. 数字、价格、货币符号、百分比、型号、品牌名、网址、邮箱、代码、占位符（如 {0}、%s）保持原样。',
    '4. 不增删信息、不总结、不合并段落；短标签的译文要简短，符合电商页面与软件界面的用语习惯。',
    '5. 若某段本身已是目标语言，或是纯符号、编号、人名地名等无需翻译的内容，原样返回该段。'
  ].filter(Boolean).join('\n');
}

/* ---------------- 调用模型 ---------------- */

async function chat(messages, settings, maxTokens) {
  const provider = providerOf(settings);
  const label = provider === 'online' ? '在线大模型' : '本地模型';
  const endpoint = endpointFor(settings);
  const url = endpoint + '/chat/completions';
  const headers = chatHeaders(settings);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(10, Number(settings.timeoutSec) || 180) * 1000);

  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({
        model: modelFor(settings),
        messages,
        temperature: Number(settings.temperature),
        max_tokens: maxTokens,
        stream: false
      }),
      signal: controller.signal
    });
  } catch (e) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') {
      throw new TranslationError('请求超时（' + settings.timeoutSec + ' 秒），模型可能仍在加载');
    }
    throw new TranslationError('无法连接' + label + '，请检查接口地址、网络和访问权限（' + endpoint + '）');
  }
  clearTimeout(timer);

  if (!resp.ok) {
    let detail = '';
    try {
      detail = (await resp.text()).slice(0, 300);
    } catch (e) { /* ignore */ }
    throw new TranslationError(label + '返回 HTTP ' + resp.status + (detail ? '：' + detail : ''));
  }

  let data;
  try {
    data = await resp.json();
  } catch (e) {
    throw new TranslationError('返回内容不是合法 JSON，请检查接口地址是否为 OpenAI 兼容接口');
  }

  const msg = data && data.choices && data.choices[0] && data.choices[0].message;
  const content = msg && typeof msg.content === 'string' ? msg.content : '';
  if (!content.trim()) throw new TranslationError('模型返回了空内容，可能上下文超限或模型未正确响应');
  return content;
}

/* ---------------- 在线翻译源 ---------------- */

async function fetchWithTimeout(url, options, settings, label) {
  const controller = new AbortController();
  const seconds = Math.max(10, Number(settings.timeoutSec) || 180);
  const timer = setTimeout(() => controller.abort(), seconds * 1000);
  try {
    return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
  } catch (e) {
    if (e && e.name === 'AbortError') {
      throw new TranslationError(label + '请求超时（' + seconds + ' 秒），请稍后重试或换一个翻译源');
    }
    throw new TranslationError('无法连接' + label + '，请检查网络或换一个翻译源');
  } finally {
    clearTimeout(timer);
  }
}

async function onlineHttpError(label, resp) {
  let detail = '';
  try {
    detail = (await resp.text()).slice(0, 300);
  } catch (e) { /* ignore */ }
  return new TranslationError(label + '返回 HTTP ' + resp.status + (detail ? '：' + detail : ''));
}

function chunkBy(list, maxItems, maxChars) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const text of list) {
    if (current.length && (current.length >= maxItems || size + text.length > maxChars)) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(text);
    size += text.length;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function splitTextByBytes(text, maxBytes) {
  const parts = [];
  let current = '';
  for (const ch of String(text)) {
    if (current && new TextEncoder().encode(current + ch).length > maxBytes) {
      parts.push(current);
      current = ch;
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function textFromRow(row) {
  if (typeof row === 'string') return row;
  if (Array.isArray(row) && typeof row[0] === 'string') return row[0];
  return '';
}

async function translateBingFree(list, settings) {
  const target = MS_LANG[settings.targetLang] || settings.targetLang || 'zh-Hans';
  const chunks = chunkBy(list, 50, 45000);
  const out = [];
  for (const chunk of chunks) {
    const url = 'https://edge.microsoft.com/translate/translatetext?to=' +
      encodeURIComponent(target) + '&isEnterpriseClient=false';
    const resp = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(chunk)
    }, settings, '微软翻译');
    if (!resp.ok) throw await onlineHttpError('微软翻译', resp);
    let data;
    try {
      data = await resp.json();
    } catch (e) {
      throw new TranslationError('微软翻译返回的不是合法 JSON，接口可能已变更');
    }
    if (!Array.isArray(data) || data.length !== chunk.length) {
      throw new TranslationError('微软翻译返回的段数不一致，请稍后重试或换一个翻译源');
    }
    for (const row of data) {
      const text = row && Array.isArray(row.translations) && row.translations[0]
        ? row.translations[0].text
        : '';
      if (typeof text !== 'string' || !text.trim()) {
        throw new TranslationError('微软翻译返回了空内容，接口可能被限流');
      }
      out.push(text);
    }
  }
  return out;
}

async function translateGoogleFree(list, settings) {
  const target = settings.targetLang || 'zh-CN';
  const chunks = [];
  let current = [];
  let size = 0;
  for (const text of list) {
    const cost = encodeURIComponent(text).length + 8;
    if (current.length && (current.length >= 15 || size + cost > 6000)) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(text);
    size += cost;
  }
  if (current.length) chunks.push(current);

  const out = [];
  for (const chunk of chunks) {
    const params = new URLSearchParams({ client: 'dict-chrome-ex', sl: 'auto', tl: target });
    for (const text of chunk) params.append('q', text);
    const resp = await fetchWithTimeout(
      'https://clients5.google.com/translate_a/t?' + params.toString(),
      { method: 'GET' },
      settings,
      'Google 翻译'
    );
    if (!resp.ok) throw await onlineHttpError('Google 翻译', resp);
    let data;
    try {
      data = await resp.json();
    } catch (e) {
      throw new TranslationError('Google 翻译返回的不是合法 JSON，接口可能已变更');
    }
    if (!Array.isArray(data) || data.length !== chunk.length) {
      throw new TranslationError('Google 翻译返回的段数不一致，请稍后重试或换一个翻译源');
    }
    for (const row of data) {
      const text = textFromRow(row);
      if (!text || !String(text).trim()) {
        throw new TranslationError('Google 翻译返回了空内容，接口可能被限流');
      }
      out.push(text);
    }
  }
  return out;
}

async function translateMyMemory(list, settings) {
  const target = settings.targetLang || 'zh-CN';
  const result = new Array(list.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= list.length) return;
      const pieces = splitTextByBytes(list[index], 450);
      let translated = '';
      for (const piece of pieces) {
        const params = new URLSearchParams({
          q: piece,
          langpair: 'Autodetect|' + target
        });
        const resp = await fetchWithTimeout(
          'https://api.mymemory.translated.net/get?' + params.toString(),
          { method: 'GET' },
          settings,
          'MyMemory'
        );
        if (!resp.ok) throw await onlineHttpError('MyMemory', resp);
        let data;
        try {
          data = await resp.json();
        } catch (e) {
          throw new TranslationError('MyMemory 返回的不是合法 JSON，接口可能已变更');
        }
        const status = Number(data && data.responseStatus);
        const text = data && data.responseData && data.responseData.translatedText;
        if (status !== 200 || typeof text !== 'string' || /INVALID SOURCE LANGUAGE|MYMEMORY WARNING/i.test(text)) {
          throw new TranslationError('MyMemory 免费额度可能已用完或语言不支持，请换一个翻译源');
        }
        translated += text;
      }
      result[index] = translated;
    }
  }

  const workers = Math.min(2, list.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return result;
}

async function translateDeepL(list, settings) {
  const key = String(settings.deeplKey || '').trim();
  if (!key) throw new TranslationError('请先在扩展设置里填写 DeepL API Key');
  const target = DEEPL_LANG[settings.targetLang];
  if (!target) throw new TranslationError('DeepL 暂不支持这个目标语言，请换一个翻译源');
  const base = key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const chunks = chunkBy(list, 50, 40000);
  const out = [];
  for (const chunk of chunks) {
    const body = new URLSearchParams();
    body.set('target_lang', target);
    body.set('preserve_formatting', '1');
    for (const text of chunk) body.append('text', text);
    const resp = await fetchWithTimeout(base + '/v2/translate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'DeepL-Auth-Key ' + key
      },
      body: body.toString()
    }, settings, 'DeepL');
    if (!resp.ok) throw await onlineHttpError('DeepL', resp);
    let data;
    try {
      data = await resp.json();
    } catch (e) {
      throw new TranslationError('DeepL 返回的不是合法 JSON，接口可能已变更');
    }
    const translations = data && data.translations;
    if (!Array.isArray(translations) || translations.length !== chunk.length) {
      throw new TranslationError('DeepL 返回的段数不一致，请稍后重试');
    }
    for (const item of translations) {
      if (!item || typeof item.text !== 'string' || !item.text.trim()) {
        throw new TranslationError('DeepL 返回了空内容，请检查 Key 和额度');
      }
      out.push(item.text);
    }
  }
  return out;
}

async function translateOnlineSegments(segments, settings, provider) {
  if (provider === 'bing-free') return translateBingFree(segments, settings);
  if (provider === 'google-free') return translateGoogleFree(segments, settings);
  if (provider === 'mymemory') return translateMyMemory(segments, settings);
  if (provider === 'deepl') return translateDeepL(segments, settings);
  throw new TranslationError('未知的翻译源：' + provider);
}

/* ---------------- 解析与容错 ---------------- */

function cleanOutput(s) {
  let t = String(s == null ? '' : s).trim();
  t = t.replace(/^```[a-zA-Z]*\s*\n?/, '').replace(/\n?```$/, '').trim();
  t = t.replace(/^(译文|翻译结果|翻译|Translation|Translated text)\s*[:：]\s*/i, '').trim();
  if (t.length > 1 && /^".*"$/.test(t)) t = t.slice(1, -1).trim();
  return t;
}

function splitSegments(raw) {
  let parts = String(raw).split(/\r?\n\s*@@@\s*\r?\n/);
  if (parts.length === 1) parts = String(raw).split(/\s*@@@\s*/);
  return parts.map(cleanOutput);
}

async function translateSegments(segments, settings, ctx, retried) {
  const list = (segments || []).map((s) => String(s == null ? '' : s));
  const count = list.length;
  if (count === 0) return [];

  const provider = providerOf(settings);
  if (!isChatProvider(settings)) {
    return translateOnlineSegments(list, settings, provider);
  }

  const totalChars = list.reduce((n, s) => n + s.length, 0);
  const maxTokens = Math.min(6144, Math.max(256, Math.round(200 + totalChars * 1.8 + count * 14)));

  const raw = await chat(
    [
      { role: 'system', content: buildSystemPrompt(count, settings, ctx) },
      { role: 'user', content: list.join('\n' + SEP + '\n') }
    ],
    settings,
    maxTokens
  );

  const parts = splitSegments(raw);

  if (parts.length === count) return parts;

  if (count === 1) {
    return [cleanOutput(String(raw).trim())];
  }

  if (!retried) {
    return translateSegments(list, Object.assign({}, settings, { temperature: 0 }), ctx, true);
  }

  // 仍然对不齐：折半分别翻译，尽量保住结果
  const mid = Math.ceil(count / 2);
  const left = list.slice(0, mid);
  const right = list.slice(mid);
  const a = await translateSegments(left, settings, ctx, false).catch(() => new Array(left.length).fill(null));
  const b = await translateSegments(right, settings, ctx, false).catch(() => new Array(right.length).fill(null));
  return a.concat(b);
}

/* ---------------- 带缓存的翻译 ---------------- */

async function translateWithCache(segments, settings, ctx) {
  const list = (segments || []).map((s) => String(s == null ? '' : s));
  if (!list.length) return [];

  const keys = list.map((text) => cacheKey(text, settings, ctx));
  const cached = await cacheGetMany([...new Set(keys)]);

  const result = new Array(list.length);
  const missing = new Map();

  list.forEach((text, i) => {
    const hit = cached.get(keys[i]);
    if (typeof hit === 'string') {
      result[i] = hit;
    } else {
      if (!missing.has(text)) missing.set(text, []);
      missing.get(text).push(i);
    }
  });

  const texts = [...missing.keys()];
  if (!texts.length) return result;

  const translated = await translateSegments(texts, settings, ctx, false);
  if (!Array.isArray(translated) || translated.length !== texts.length) {
    throw new TranslationError('翻译结果数量不一致，已停止写入');
  }

  const puts = [];
  texts.forEach((text, j) => {
    const value = translated[j];
    for (const i of missing.get(text)) result[i] = value;
    if (typeof value === 'string' && value.length) {
      puts.push({ k: cacheKey(text, settings, ctx), v: value });
    }
  });

  await cachePutMany(puts);
  await trimCache();
  return result;
}

/* ---------------- 模型列表 ---------------- */

async function listModels(settings) {
  const provider = providerOf(settings);
  if (!isChatProvider(settings)) return [];
  const endpoint = endpointFor(settings);
  const url = endpoint + '/models';
  const headers = provider === 'online'
    ? { Authorization: 'Bearer ' + apiKeyFor(settings) }
    : {};
  if (provider === 'online' && !apiKeyFor(settings)) {
    throw new TranslationError('在线大模型需要 API Key，请先在扩展设置里填写');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(url, { headers: headers, signal: controller.signal });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    return (data && data.data ? data.data : []).map((m) => m && m.id).filter(Boolean);
  } catch (e) {
    throw new TranslationError('无法获取模型列表：' + (e && e.message ? e.message : e));
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- 角标 ---------------- */

function ignorePromise(promise) {
  // chrome.action 在 MV3 返回 Promise；标签页关闭后再设置角标会异步 reject，
  // 必须显式吞掉，否则 Chrome 扩展页会累积 “No tab with id” 错误。
  if (promise && typeof promise.catch === 'function') promise.catch(() => {});
}

function setBadge(tabId, text, color) {
  if (typeof tabId !== 'number') return;
  try {
    ignorePromise(chrome.action.setBadgeText({ tabId, text: text || '' }));
    if (color) ignorePromise(chrome.action.setBadgeBackgroundColor({ tabId, color }));
  } catch (e) { /* ignore */ }
}

/* ---------------- 注入兜底 ---------------- */

async function ensureContent(tabId) {
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: 'LMT_PING' });
    if (r && r.ok) return true;
  } catch (e) { /* 未注入 */ }
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] });
  } catch (e) { /* ignore */ }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  } catch (e) { /* ignore */ }
  await new Promise((r) => setTimeout(r, 150));
  return true;
}

/* ---------------- 消息处理 ---------------- */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'LMT_TRANSLATE') {
    (async () => {
      const base = await getSettings();
      const settings = Object.assign({}, base, msg.settings || {});
      settings.endpoint = normalizeBase(settings.endpoint);
      const translations = await translateWithCache(msg.segments || [], settings, msg.context || {});
      sendResponse({ ok: true, translations: translations });
    })().catch((e) => {
      sendResponse({ ok: false, error: (e && e.message) || String(e), fatal: !!(e && e.fatal) });
    });
    return true;
  }

  if (msg.type === 'LMT_CACHE_CLEAR') {
    clearCache()
      .then((n) => sendResponse({ ok: true, cleared: n }))
      .catch((e) => sendResponse({ ok: false, error: (e && e.message) || String(e) }));
    return true;
  }

  if (msg.type === 'LMT_GET_MODELS') {
    (async () => {
      const settings = Object.assign({}, await getSettings(), msg.settings || {});
      const models = await listModels(settings);
      sendResponse({ ok: true, models: models, provider: providerOf(settings) });
    })().catch((e) => sendResponse({ ok: false, error: (e && e.message) || String(e) }));
    return true;
  }

  if (msg.type === 'LMT_GET_SETTINGS') {
    getSettings().then((s) => sendResponse({ ok: true, settings: s }));
    return true;
  }

  if (msg.type === 'LMT_OPEN_OPTIONS') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'LMT_KEEPALIVE') {
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'LMT_PROGRESS') {
    const tabId = sender && sender.tab ? sender.tab.id : msg.tabId;
    if (msg.state === 'done') {
      setBadge(tabId, '✓', '#16a34a');
      setTimeout(() => setBadge(tabId, ''), 4000);
    } else if (msg.state === 'error') {
      setBadge(tabId, '!', '#dc2626');
    } else if (msg.state === 'idle') {
      setBadge(tabId, '');
    } else if (msg.total > 0) {
      const pct = Math.min(99, Math.round((msg.done / msg.total) * 100));
      setBadge(tabId, pct + '%', '#2563eb');
    }
    sendResponse({ ok: true });
    return;
  }
});

/* ---------------- 右键菜单 ---------------- */

function buildMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'lmt-translate-selection',
      title: '翻译选中文字',
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: 'lmt-toggle-page',
      title: '翻译 / 还原当前页面（Alt+T）',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: 'lmt-restore-page',
      title: '还原页面原文',
      contexts: ['page']
    });
  });
}

chrome.runtime.onInstalled.addListener(buildMenus);
chrome.runtime.onStartup.addListener(buildMenus);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || typeof tab.id !== 'number') return;
  await ensureContent(tab.id);
  if (info.menuItemId === 'lmt-translate-selection') {
    chrome.tabs.sendMessage(tab.id, { type: 'LMT_TRANSLATE_SELECTION', text: info.selectionText || '' }).catch(() => {});
  } else if (info.menuItemId === 'lmt-toggle-page') {
    chrome.tabs.sendMessage(tab.id, { type: 'LMT_TOGGLE' }).catch(() => {});
  } else if (info.menuItemId === 'lmt-restore-page') {
    chrome.tabs.sendMessage(tab.id, { type: 'LMT_RESTORE' }).catch(() => {});
  }
});

/* ---------------- 快捷键 ---------------- */

chrome.commands.onCommand.addListener(async (command) => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs && tabs[0];
  if (!tab || typeof tab.id !== 'number') return;
  await ensureContent(tab.id);
  if (command === 'restore-page') {
    chrome.tabs.sendMessage(tab.id, { type: 'LMT_RESTORE' }).catch(() => {});
  } else {
    chrome.tabs.sendMessage(tab.id, { type: 'LMT_TOGGLE' }).catch(() => {});
  }
});
