/*
 * 网页翻译 —— 内容脚本
 * 负责：提取页面文本 → 分批送翻译 → 把译文写回 DOM → 支持一键还原。
 */

(() => {
  if (window.__LMT_CONTENT__) return;
  window.__LMT_CONTENT__ = true;

  const DEFAULTS = {
    provider: 'local',
    endpoint: 'http://127.0.0.1:1234/v1',
    model: 'hy-mt3-7b',
    apiEndpoint: 'https://api.openai.com/v1',
    apiModel: '',
    apiKey: '',
    targetLang: 'zh-CN',
    batchSegments: 30,
    batchChars: 1500,
    concurrency: 4,
    markTranslated: false,
    autoTranslate: false,
    ballEnabled: true,
    ballPos: { x: 0.985, y: 0.55 }
  };

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
    'CODE', 'PRE', 'KBD', 'SAMP', 'VAR', 'SVG', 'CANVAS', 'MATH', 'IFRAME', 'OBJECT',
    'EMBED', 'VIDEO', 'AUDIO', 'HEAD', 'META', 'LINK', 'TITLE'
  ]);

  const SKIP_SELECTOR = [
    '[contenteditable=""]',
    '[contenteditable="true"]',
    '[translate="no"]',
    '.notranslate',
    '[data-lmt-skip]',
    '#lmt-ui',
    '#lmt-ball-host',
    '#lmt-popup',
    '.lmt-toast'
  ].join(',');

  const cache = new Map();          // 原文 -> 译文，跨批次复用
  let originals = new WeakMap();    // 文本节点 -> 原始内容
  let appliedNodes = new WeakSet(); // 已翻译过的文本节点
  let attrApplied = new WeakMap();  // 元素 -> 已翻译的属性集合
  let records = [];                 // 用于还原
  let settings = Object.assign({}, DEFAULTS);
  let active = false;
  let busy = false;
  let aborted = false;
  let observer = null;
  let rescanTimer = null;
  let stats = { total: 0, done: 0, translated: 0, error: '' };

  /* ---------------- 设置 ---------------- */

  function loadSettings() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(DEFAULTS, (v) => {
          settings = Object.assign({}, DEFAULTS, v || {});
          const pos = settings.ballPos;
          if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
            ballPos = { x: pos.x, y: pos.y };
          }
          resolve(settings);
        });
      } catch (e) {
        resolve(settings);
      }
    });
  }

  /* ---------------- 文本筛选 ---------------- */

  function hasKana(text) {
    return /[\u3040-\u30ff]/.test(text);
  }

  function looksTranslatable(text) {
    const t = text.trim();
    if (t.length < 2) return false;
    if (/^[\s\d\p{P}\p{S}]+$/u.test(t)) return false;
    if (!/\p{L}/u.test(t)) return false;
    if (/^(https?:\/\/|www\.)\S+$/i.test(t)) return false;
    if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t)) return false;
    if (/^[\w.-]+\.(jpg|jpeg|png|gif|webp|svg|pdf|mp4)$/i.test(t)) return false;
    if (t.length > 4000) return false;
    return true;
  }

  function isAlreadyTarget(text) {
    const lang = settings.targetLang || 'zh-CN';
    const letters = (text.match(/\p{L}/gu) || []).length;
    if (!letters) return true;

    if (lang.startsWith('zh')) {
      // 日文假名、韩文谚文必须继续翻译；不能因为“没有拉丁字母”就当成中文
      if (hasKana(text) || /[\uac00-\ud7af]/.test(text)) return false;
      const han = (text.match(/[\u4e00-\u9fff]/g) || []).length;
      return han / letters > 0.6;
    }
    if (lang === 'en') {
      // 英语和法语/德语/西班牙语等共用拉丁字母，字符级无法可靠区分；
      // 这里不跳过，交给模型逐段判断，避免多语言评论被漏翻。
      return false;
    }
    if (lang === 'ja') {
      // 含汉字的日文仍是日文；只要出现假名且没有拉丁/韩文，就视为目标语言
      return /[\u3040-\u30ff]/.test(text) && !/[A-Za-z\uac00-\ud7af]/.test(text);
    }
    if (lang === 'ko') {
      return /[\uac00-\ud7af]/.test(text) && !/[A-Za-z\u3040-\u30ff]/.test(text);
    }
    if (lang === 'ar') {
      return /[\u0600-\u06ff]/.test(text) && !/[A-Za-z\u4e00-\u9fff]/.test(text);
    }
    if (lang === 'hi') {
      return /[\u0900-\u097f]/.test(text);
    }
    if (lang === 'th') {
      return /[\u0e00-\u0e7f]/.test(text);
    }
    return false;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (typeof el.checkVisibility === 'function') {
      try {
        return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
      } catch (e) { /* 降级 */ }
    }
    return el.getClientRects().length > 0;
  }

  /* ---------------- 收集文本节点 ---------------- */

  function collectNodes(root) {
    const out = [];
    if (!root) return out;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const value = node.nodeValue;
        if (!value) return NodeFilter.FILTER_REJECT;
        const core = value.trim();
        if (!core) return NodeFilter.FILTER_REJECT;
        if (appliedNodes.has(node) || originals.has(node)) return NodeFilter.FILTER_REJECT;

        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
        if (parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
        if (parent.closest('svg')) return NodeFilter.FILTER_REJECT;

        if (!looksTranslatable(core)) return NodeFilter.FILTER_REJECT;
        if (isAlreadyTarget(core)) return NodeFilter.FILTER_REJECT;
        if (!isVisible(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let node = walker.nextNode();
    while (node) {
      out.push(node);
      node = walker.nextNode();
    }
    return out;
  }

  function buildUnits(nodes) {
    const map = new Map();
    for (const node of nodes) {
      const original = node.nodeValue;
      const core = original.trim();
      if (!core) continue;
      let unit = map.get(core);
      if (!unit) {
        unit = { text: core, nodes: [], attrs: [] };
        map.set(core, unit);
      }
      unit.nodes.push(node);
    }
    return map;
  }

  /* 输入框占位符、按钮文案、title 提示等属性文本 */
  function addAttributeUnits(map, root) {
    if (!root) return;
    let elements;
    try {
      elements = root.querySelectorAll(
        'input[placeholder], textarea[placeholder], input[type="submit"], input[type="button"], [title]'
      );
    } catch (e) {
      return;
    }
    let titleBudget = 300;
    for (const el of elements) {
      if (el.closest(SKIP_SELECTOR)) continue;
      const plan = [];
      if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.getAttribute('placeholder')) {
        plan.push('placeholder');
      }
      if (el.tagName === 'INPUT' && (el.type === 'submit' || el.type === 'button') && el.getAttribute('value')) {
        plan.push('value');
      }
      if (el.hasAttribute('title')) {
        if (titleBudget <= 0) continue;
        titleBudget--;
        plan.push('title');
      }
      if (!plan.length) continue;
      if (!isVisible(el)) continue;

      const done = attrApplied.get(el);
      for (const attr of plan) {
        if (done && done.has(attr)) continue;
        const value = el.getAttribute(attr);
        if (!value) continue;
        const core = value.trim();
        if (!looksTranslatable(core)) continue;
        if (isAlreadyTarget(core)) continue;
        if (core.length > 200) continue;
        let unit = map.get(core);
        if (!unit) {
          unit = { text: core, nodes: [], attrs: [] };
          map.set(core, unit);
        }
        unit.attrs.push({ el, attr });
      }
    }
  }

  function sortByViewport(units) {
    const vh = window.innerHeight || 800;
    const decorated = units.map((u, i) => {
      let top = Number.MAX_SAFE_INTEGER;
      let inView = 0;
      const el = (u.nodes[0] && u.nodes[0].parentElement) || (u.attrs[0] && u.attrs[0].el);
      if (el) {
        const rect = el.getBoundingClientRect();
        top = rect.top + window.scrollY;
        if (rect.bottom > 0 && rect.top < vh) inView = 1;
      }
      return { u, i, top, inView };
    });
    decorated.sort((a, b) => {
      if (a.inView !== b.inView) return b.inView - a.inView;
      if (a.top !== b.top) return a.top - b.top;
      return a.i - b.i;
    });
    return decorated.map((d) => d.u);
  }

  /* ---------------- 写回 DOM ---------------- */

  function applyTranslation(unit, translated) {
    if (translated == null) return false;
    const out = String(translated).trim();
    if (!out) return false;
    let applied = false;
    for (const node of unit.nodes) {
      if (!node.isConnected) continue;
      const original = node.nodeValue;
      if (!original || !original.trim()) continue;
      const lead = (original.match(/^\s*/) || [''])[0];
      const trail = (original.match(/\s*$/) || [''])[0];
      originals.set(node, original);
      node.nodeValue = lead + out + trail;
      appliedNodes.add(node);
      records.push({ node, original });
      const el = node.parentElement;
      if (el && settings.markTranslated) el.classList.add('lmt-done');
      applied = true;
    }
    for (const item of unit.attrs || []) {
      const target = item.el;
      if (!target || !target.isConnected) continue;
      const original = target.getAttribute(item.attr);
      if (original == null) continue;
      records.push({ el: target, attr: item.attr, original: original });
      target.setAttribute(item.attr, out);
      let set = attrApplied.get(target);
      if (!set) {
        set = new Set();
        attrApplied.set(target, set);
      }
      set.add(item.attr);
      applied = true;
    }
    return applied;
  }

  function restoreAll() {
    aborted = true;
    for (let i = records.length - 1; i >= 0; i--) {
      const rec = records[i];
      if (rec.node && rec.node.isConnected) {
        rec.node.nodeValue = rec.original;
      } else if (rec.el && rec.attr && rec.el.isConnected) {
        rec.el.setAttribute(rec.attr, rec.original);
      }
    }
    records = [];
    appliedNodes = new WeakSet();
    originals = new WeakMap();
    attrApplied = new WeakMap();
    document.querySelectorAll('.lmt-done').forEach((el) => el.classList.remove('lmt-done'));
    document.documentElement.classList.remove('lmt-marked');
    active = false;
    stats = { total: 0, done: 0, translated: 0, error: '' };
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    clearTimeout(rescanTimer);
    if (pill) {
      pillText.textContent = '已还原原文';
      pill.classList.add('lmt-pill-done');
      hidePillLater(1500);
    }
    sendProgress('idle');
    updateBall();
    return { ok: true };
  }

  /* ---------------- 分批与队列 ---------------- */

  // 与后台通信：翻译期间定时发心跳，避免 MV3 Service Worker 被回收
  async function sendToBackground(payload) {
    const timer = setInterval(() => {
      try {
        chrome.runtime.sendMessage({ type: 'LMT_KEEPALIVE' }, () => void chrome.runtime.lastError);
      } catch (e) { /* ignore */ }
    }, 15000);
    try {
      return await chrome.runtime.sendMessage(payload);
    } catch (e) {
      // 后台被浏览器回收后会拒绝一次，重试即可自动唤醒
      await new Promise((r) => setTimeout(r, 400));
      return await chrome.runtime.sendMessage(payload);
    } finally {
      clearInterval(timer);
    }
  }

  function makeBatches(units) {
    const maxSegments = Math.max(1, Number(settings.batchSegments) || 30);
    const maxChars = Math.max(200, Number(settings.batchChars) || 1500);
    const batches = [];
    let current = [];
    let chars = 0;
    for (const unit of units) {
      const len = unit.text.length;
      if (current.length && (current.length >= maxSegments || chars + len > maxChars)) {
        batches.push(current);
        current = [];
        chars = 0;
      }
      current.push(unit);
      chars += len;
    }
    if (current.length) batches.push(current);
    return batches;
  }

  async function runQueue(units) {
    const batches = makeBatches(units);
    if (!batches.length) return;
    let cursor = 0;

    const worker = async () => {
      while (cursor < batches.length) {
        if (aborted) return;
        const batch = batches[cursor++];

        const pending = [];
        for (const unit of batch) {
          if (cache.has(unit.text)) {
            if (applyTranslation(unit, cache.get(unit.text))) stats.translated++;
          } else {
            pending.push(unit);
          }
        }

        if (pending.length) {
          let resp;
          try {
            resp = await sendToBackground({
              type: 'LMT_TRANSLATE',
              segments: pending.map((u) => u.text),
              context: { title: document.title, host: location.host }
            });
          } catch (e) {
            throw new Error('扩展后台无响应，请刷新页面后重试');
          }
          if (aborted) return;
          if (!resp || !resp.ok) throw new Error((resp && resp.error) || '翻译请求失败');

          const arr = resp.translations || [];
          for (let i = 0; i < pending.length; i++) {
            const text = arr[i];
            if (text == null) continue;
            cache.set(pending[i].text, text);
            if (applyTranslation(pending[i], text)) stats.translated++;
          }
        }

        stats.done += batch.length;
        updatePill();
        sendProgress('running');
      }
    };

    const provider = settings.provider || 'local';
    const maxWorkers = provider === 'mymemory' ? 2 : (provider === 'local' ? 8 : 4);
    const workers = Math.max(1, Math.min(maxWorkers, Number(settings.concurrency) || 4));
    const list = [];
    for (let i = 0; i < Math.min(workers, batches.length); i++) list.push(worker());
    await Promise.all(list);
  }

  /* ---------------- 主流程 ---------------- */

  async function startTranslation(options) {
    const silent = !!(options && options.silent);
    if (busy) return { ok: false, error: '正在翻译中' };
    await loadSettings();
    const provider = settings.provider || 'local';
    if (provider === 'local' && !settings.model) {
      toast('尚未选择模型，请先在扩展设置里选择本地模型');
      return { ok: false, error: '未选择模型' };
    }
    if (provider === 'online' && !settings.apiModel) {
      toast('尚未填写在线模型，请先在扩展设置里配置在线大模型');
      return { ok: false, error: '未填写在线模型' };
    }
    if (provider === 'online' && !settings.apiKey) {
      toast('尚未填写在线模型 API Key，请先在扩展设置里配置');
      return { ok: false, error: '未填写 API Key' };
    }

    busy = true;
    aborted = false;
    active = true;
    stats = { total: 0, done: 0, translated: 0, error: '' };
    document.documentElement.classList.toggle('lmt-marked', !!settings.markTranslated);
    if (!silent) showPill('准备中…');

    try {
      const nodes = collectNodes(document.body);
      const unitMap = buildUnits(nodes);
      addAttributeUnits(unitMap, document.body);
      const units = sortByViewport(Array.from(unitMap.values()));
      stats.total = units.length;

      if (!units.length) {
        if (silent) {
          active = records.length > 0;
          return { ok: true, translated: 0, empty: true };
        }
        if (records.length) {
          showPill('没有新的可翻译内容');
        } else {
          showPill('未找到可翻译的英文文本');
        }
        pill.classList.add('lmt-pill-done');
        hidePillLater(2200);
        sendProgress('done');
        active = records.length > 0;
        return { ok: true, translated: 0 };
      }

      updatePill();
      sendProgress('running');
      await runQueue(units);

      if (silent) {
        if (stats.translated > 0) sendProgress('done');
        else sendProgress('idle');
        return { ok: true, translated: stats.translated };
      }

      if (aborted) {
        showPill('已停止');
      } else {
        showPill('翻译完成 · ' + stats.translated + ' 段');
        sendProgress('done');
      }
      pill.classList.add('lmt-pill-done');
      hidePillLater(2600);
      if (!observer) startObserver();
      return { ok: true, translated: stats.translated };
    } catch (e) {
      aborted = true;
      stats.error = e && e.message ? e.message : String(e);
      showPill('翻译中断', true);
      pill.classList.add('lmt-pill-done');
      hidePillLater(4000);
      toast(stats.error + '。已翻译的部分会保留，再次点击翻译可从断点继续。');
      sendProgress('error');
      flashBallError();
      return { ok: false, error: stats.error };
    } finally {
      busy = false;
      if (!records.length) active = false;
      updateBall();
    }
  }

  async function toggle() {
    if (busy) {
      aborted = true;
      showPill('正在停止…');
      return { ok: true, stopping: true };
    }
    if (records.length) return restoreAll();
    return startTranslation();
  }

  /* ---------------- 动态内容 ---------------- */

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      if (!active || busy || aborted) return;
      let hasNew = false;
      for (const m of mutations) {
        if (m.type !== 'childList' || !m.addedNodes || !m.addedNodes.length) continue;
        for (const n of m.addedNodes) {
          if (n.nodeType === 1 && (n.id === 'lmt-ui' || n.id === 'lmt-popup' || n.classList.contains('lmt-toast'))) continue;
          if (n.nodeType === 3 && appliedNodes.has(n)) continue;
          hasNew = true;
          break;
        }
        if (hasNew) break;
      }
      if (hasNew) scheduleRescan();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  function scheduleRescan() {
    clearTimeout(rescanTimer);
    rescanTimer = setTimeout(() => {
      if (!active || busy || aborted) return;
      startTranslation({ silent: true });
    }, 1500);
  }

  /* ---------------- 页面内 UI ---------------- */

  let pill = null;
  let pillText = null;
  let pillTimer = null;

  /* ---------------- 悬浮球 ---------------- */

  let ballHost = null;
  let ballEl = null;
  let ballLabel = null;
  let ballRing = null;
  let ballDrag = null;
  let ballPos = { x: 0.985, y: 0.55 };
  let ballResizeBound = false;

  function applyBallVisibility() {
    if (settings.ballEnabled === false) {
      if (ballHost) {
        ballHost.remove();
        ballHost = null;
        ballEl = null;
        ballLabel = null;
        ballRing = null;
      }
      return;
    }
    ensureBall();
  }

  function ensureBall() {
    if (ballHost && ballHost.isConnected) return;
    ballHost = document.createElement('div');
    ballHost.id = 'lmt-ball-host';
    ballHost.innerHTML =
      '<div class="lmt-ball" role="button" tabindex="0" aria-label="译点网页翻译">' +
      '<div class="lmt-ball-ring"></div>' +
      '<div class="lmt-ball-core"></div>' +
      '<span class="lmt-ball-label">译</span>' +
      '</div>';
    document.documentElement.appendChild(ballHost);

    ballEl = ballHost.querySelector('.lmt-ball');
    ballLabel = ballHost.querySelector('.lmt-ball-label');
    ballRing = ballHost.querySelector('.lmt-ball-ring');
    wireBall();
    applyBallPosition();
    updateBall();
  }

  function applyBallPosition() {
    if (!ballHost) return;
    const size = 48;
    const margin = 10;
    const maxX = Math.max(margin, window.innerWidth - size - margin);
    const maxY = Math.max(margin, window.innerHeight - size - margin);
    const left = Math.min(maxX, Math.max(margin, ballPos.x * window.innerWidth - size / 2));
    const top = Math.min(maxY, Math.max(margin, ballPos.y * window.innerHeight - size / 2));
    ballHost.style.left = left + 'px';
    ballHost.style.top = top + 'px';
  }

  function saveBallPosition() {
    if (!ballHost) return;
    const rect = ballHost.getBoundingClientRect();
    const x = (rect.left + 24) / Math.max(1, window.innerWidth);
    const y = (rect.top + 24) / Math.max(1, window.innerHeight);
    ballPos = {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y))
    };
    try {
      chrome.storage.local.set({ ballPos: ballPos });
    } catch (e) { /* ignore */ }
  }

  function wireBall() {
    ballEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const rect = ballHost.getBoundingClientRect();
      ballDrag = {
        id: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        left: rect.left,
        top: rect.top,
        moved: false
      };
      try {
        ballEl.setPointerCapture(e.pointerId);
      } catch (err) { /* ignore */ }
      e.preventDefault();
      e.stopPropagation();
    });

    ballEl.addEventListener('pointermove', (e) => {
      if (!ballDrag || ballDrag.id !== e.pointerId) return;
      const dx = e.clientX - ballDrag.sx;
      const dy = e.clientY - ballDrag.sy;
      if (!ballDrag.moved && Math.abs(dx) + Math.abs(dy) > 4) ballDrag.moved = true;
      if (!ballDrag.moved) return;
      const size = 48;
      const margin = 8;
      const maxX = window.innerWidth - size - margin;
      const maxY = window.innerHeight - size - margin;
      const left = Math.min(maxX, Math.max(margin, ballDrag.left + dx));
      const top = Math.min(maxY, Math.max(margin, ballDrag.top + dy));
      ballHost.style.left = left + 'px';
      ballHost.style.top = top + 'px';
      e.preventDefault();
    });

    const finish = (e) => {
      if (!ballDrag || ballDrag.id !== e.pointerId) return;
      const moved = ballDrag.moved;
      ballDrag = null;
      try {
        ballEl.releasePointerCapture(e.pointerId);
      } catch (err) { /* ignore */ }
      if (moved) saveBallPosition();
      else toggle();
      e.stopPropagation();
    };
    ballEl.addEventListener('pointerup', finish);
    ballEl.addEventListener('pointercancel', () => {
      ballDrag = null;
    });
    ballEl.addEventListener('click', (e) => e.stopPropagation());

    ballEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        chrome.runtime.sendMessage({ type: 'LMT_OPEN_OPTIONS' });
      } catch (err) { /* ignore */ }
    });

    ballEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    });

    if (!ballResizeBound) {
      window.addEventListener('resize', applyBallPosition);
      ballResizeBound = true;
    }
  }
  function updateBall() {
    if (!ballHost || !ballEl || !ballLabel || !ballRing) return;
    ballHost.classList.remove('lmt-ball-host-busy', 'lmt-ball-host-done', 'lmt-ball-host-error');
    if (busy) {
      ballHost.classList.add('lmt-ball-host-busy');
      const pct = stats.total ? Math.min(99, Math.round((stats.done / stats.total) * 100)) : 0;
      ballLabel.textContent = pct + '%';
      ballLabel.style.fontSize = '11px';
      ballRing.style.background = 'conic-gradient(from -90deg, #7dd3fc ' + pct + '%, rgba(255,255,255,0.16) 0)';
      ballHost.title = '翻译中 ' + pct + '%，点击停止';
    } else if (records.length) {
      ballHost.classList.add('lmt-ball-host-done');
      ballLabel.textContent = '✓';
      ballLabel.style.fontSize = '20px';
      ballRing.style.background = 'conic-gradient(from -90deg, #7dd3fc 100%, rgba(255,255,255,0.16) 0)';
      ballHost.title = '已翻译，点击还原原文';
    } else {
      ballLabel.textContent = '译';
      ballLabel.style.fontSize = '18px';
      ballHost.title = '点击翻译此页面（右键打开设置）';
    }
    if (ballEl) ballEl.setAttribute('aria-label', ballHost.title);
  }

  function flashBallError() {
    if (!ballHost) return;
    ballHost.classList.add('lmt-ball-host-error');
    setTimeout(() => updateBall(), 2600);
  }

  function showPill(text, isError) {
    ensurePill();
    pill.classList.remove('lmt-pill-hide', 'lmt-pill-done');
    pill.classList.toggle('lmt-pill-error', !!isError);
    pillText.textContent = text;
    clearTimeout(pillTimer);
    updateBall();
  }

  function updatePill() {
    if (!pill || !pillText) return;
    if (pill.classList.contains('lmt-pill-hide')) return;
    const done = Math.min(stats.done, stats.total);
    pillText.textContent = '翻译中 ' + done + '/' + stats.total;
    pill.classList.remove('lmt-pill-done');
    updateBall();
  }

  function hidePillLater(ms) {
    clearTimeout(pillTimer);
    pillTimer = setTimeout(() => {
      if (pill) pill.classList.add('lmt-pill-hide');
    }, ms);
  }

  function ensurePill() {
    if (pill && pill.isConnected) return pill;
    pill = document.createElement('div');
    pill.id = 'lmt-ui';
    pill.className = 'lmt-pill';
    pill.innerHTML =
      '<span class="lmt-pill-dot"></span>' +
      '<span class="lmt-pill-text">翻译中</span>' +
      '<button class="lmt-pill-stop" type="button">停止</button>';
    pill.querySelector('.lmt-pill-stop').addEventListener('click', () => {
      aborted = true;
      if (pillText) pillText.textContent = '正在停止…';
    });
    document.documentElement.appendChild(pill);
    pillText = pill.querySelector('.lmt-pill-text');
    return pill;
  }

  function toast(message) {
    const el = document.createElement('div');
    el.className = 'lmt-toast';
    el.textContent = message;
    document.documentElement.appendChild(el);
    setTimeout(() => el.classList.add('lmt-toast-hide'), 6000);
    setTimeout(() => el.remove(), 6600);
  }

  function sendProgress(state) {
    try {
      chrome.runtime.sendMessage({
        type: 'LMT_PROGRESS',
        state: state,
        done: stats.done,
        total: stats.total,
        translated: stats.translated
      }, () => void chrome.runtime.lastError);
    } catch (e) { /* 扩展已重载，忽略 */ }
  }

  /* ---------------- 划词翻译卡片 ---------------- */

  let popupEl = null;
  let popupDrag = null;
  let popupSeq = 0;

  function showSelectionCard(source, output, rect, loading, reposition) {
    const isNew = !popupEl || !popupEl.isConnected;
    if (isNew) {
      popupEl = document.createElement('div');
      popupEl.id = 'lmt-popup';
      popupEl.className = 'lmt-pop';
      popupEl.innerHTML =
        '<div class="lmt-pop-head"><span class="lmt-pop-title"><span class="lmt-pop-grip" aria-hidden="true">⠿</span>译点 LingoDot</span><button class="lmt-pop-close" type="button">×</button></div>' +
        '<div class="lmt-pop-body"><div class="lmt-pop-src"></div><div class="lmt-pop-out"></div></div>' +
        '<div class="lmt-pop-foot"><button class="lmt-pop-copy" type="button">复制译文</button></div>';
      const head = popupEl.querySelector('.lmt-pop-head');
      popupEl.querySelector('.lmt-pop-close').addEventListener('click', () => {
        popupSeq++;
        popupDrag = null;
        popupEl.remove();
      });
      popupEl.querySelector('.lmt-pop-copy').addEventListener('click', () => {
        const text = popupEl.querySelector('.lmt-pop-out').textContent || '';
        navigator.clipboard.writeText(text).catch(() => {});
        popupEl.querySelector('.lmt-pop-copy').textContent = '已复制';
      });
      head.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('.lmt-pop-close')) return;
        const box = popupEl.getBoundingClientRect();
        popupDrag = {
          pointerId: e.pointerId,
          dx: e.clientX - box.left,
          dy: e.clientY - box.top
        };
        popupEl.style.left = box.left + 'px';
        popupEl.style.top = box.top + 'px';
        popupEl.style.transform = 'none';
        popupEl.classList.add('lmt-pop-dragging');
        if (head.setPointerCapture) head.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      head.addEventListener('pointermove', (e) => {
        if (!popupDrag || e.pointerId !== popupDrag.pointerId) return;
        const width = popupEl.offsetWidth;
        const height = popupEl.offsetHeight;
        let left = e.clientX - popupDrag.dx;
        let top = e.clientY - popupDrag.dy;
        left = Math.max(8, Math.min(window.innerWidth - width - 8, left));
        top = Math.max(8, Math.min(window.innerHeight - height - 8, top));
        popupEl.style.left = left + 'px';
        popupEl.style.top = top + 'px';
      });
      const endDrag = (e) => {
        if (!popupDrag || (e && e.pointerId !== popupDrag.pointerId)) return;
        popupDrag = null;
        popupEl.classList.remove('lmt-pop-dragging');
      };
      head.addEventListener('pointerup', endDrag);
      head.addEventListener('pointercancel', endDrag);
      document.documentElement.appendChild(popupEl);
    }

    popupEl.querySelector('.lmt-pop-src').textContent = source.length > 160 ? source.slice(0, 160) + '…' : source;
    const outEl = popupEl.querySelector('.lmt-pop-out');
    outEl.textContent = output;
    outEl.classList.toggle('lmt-pop-loading', !!loading);
    popupEl.querySelector('.lmt-pop-copy').textContent = '复制译文';

    if (!reposition && !isNew) return;

    if (rect && rect.width !== undefined) {
      const width = Math.min(420, window.innerWidth - 24);
      let left = rect.left;
      let top = rect.bottom + 8;
      if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12;
      if (left < 12) left = 12;
      const estimated = 190;
      if (top + estimated > window.innerHeight && rect.top > estimated) top = rect.top - estimated;
      if (top < 12) top = 12;
      popupEl.style.left = left + 'px';
      popupEl.style.top = top + 'px';
      popupEl.style.width = width + 'px';
      popupEl.style.transform = 'none';
    } else {
      popupEl.style.left = '50%';
      popupEl.style.top = '20%';
      popupEl.style.transform = 'translateX(-50%)';
      popupEl.style.width = 'min(420px, 90vw)';
    }
  }

  async function translateSelection(textFromMenu) {
    const selection = window.getSelection();
    const text = String(textFromMenu || (selection ? selection.toString() : '')).trim();
    if (!text) {
      toast('请先选中需要翻译的文字');
      return;
    }
    const clipped = text.slice(0, 2000);
    let rect = null;
    if (selection && selection.rangeCount) {
      try {
        rect = selection.getRangeAt(0).getBoundingClientRect();
      } catch (e) { /* ignore */ }
    }
    const seq = ++popupSeq;
    showSelectionCard(clipped, '翻译中…', rect, true, true);
    await loadSettings();
    if (seq !== popupSeq) return;
    try {
      const resp = await sendToBackground({
        type: 'LMT_TRANSLATE',
        segments: [clipped],
        context: { title: document.title, host: location.host }
      });
      if (seq !== popupSeq) return;
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || '翻译失败');
      const out = resp.translations && resp.translations[0] ? resp.translations[0] : '（空）';
      showSelectionCard(clipped, out, rect, false, false);
    } catch (e) {
      if (seq !== popupSeq) return;
      showSelectionCard(clipped, '翻译失败：' + (e && e.message ? e.message : e), rect, false, false);
    }
  }

  /* ---------------- 状态与消息 ---------------- */

  function getState() {
    return {
      active: active || records.length > 0,
      busy: busy,
      done: stats.done,
      total: stats.total,
      translated: stats.translated,
      error: stats.error,
      provider: settings.provider || 'local',
      model: (settings.provider || 'local') === 'online' ? settings.apiModel : settings.model,
      targetLang: settings.targetLang
    };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || !msg.type) return;

    if (msg.type === 'LMT_PING') {
      sendResponse({ ok: true, state: getState() });
      return;
    }
    if (msg.type === 'LMT_STATE') {
      sendResponse({ ok: true, state: getState() });
      return;
    }
    if (msg.type === 'LMT_START') {
      startTranslation().catch(() => {});
      sendResponse({ ok: true, state: getState() });
      return;
    }
    if (msg.type === 'LMT_RESTORE') {
      sendResponse(restoreAll());
      return;
    }
    if (msg.type === 'LMT_TOGGLE') {
      toggle().catch(() => {});
      sendResponse({ ok: true, state: getState() });
      return;
    }
    if (msg.type === 'LMT_TRANSLATE_SELECTION') {
      translateSelection(msg.text);
      sendResponse({ ok: true });
      return;
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    loadSettings().then(applyBallVisibility);
  });

  /* ---------------- 自动翻译 ---------------- */

  loadSettings().then(() => {
    applyBallVisibility();
    if (!settings.autoTranslate) return;
    if (!document.body) return;
    setTimeout(() => {
      if (!records.length && !busy) startTranslation();
    }, 1200);
  });
})();
