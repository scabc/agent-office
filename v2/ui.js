'use strict';

/*
 * Agent Office V2 · Studio Workspace Frontend
 * Icons embedded from Lucide v0.511.0 (https://lucide.dev)
 * Licensed under ISC License (portions from Feather Icons under MIT License).
 */

const LUCIDE_ICONS = {
  inbox: [
    ['polyline', { points: '22 12 16 12 14 15 10 15 8 12 2 12' }],
    ['path', { d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z' }],
  ],
  folder: [
    ['path', { d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' }],
  ],
  plug: [
    ['path', { d: 'M12 22v-5' }],
    ['path', { d: 'M9 8V2' }],
    ['path', { d: 'M15 8V2' }],
    ['path', { d: 'M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z' }],
  ],
  plus: [
    ['path', { d: 'M5 12h14' }],
    ['path', { d: 'M12 5v14' }],
  ],
  download: [
    ['path', { d: 'M12 15V3' }],
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['path', { d: 'm7 10 5 5 5-5' }],
  ],
  check: [
    ['path', { d: 'M20 6 9 17l-5-5' }],
  ],
  rotateCcw: [
    ['path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }],
    ['path', { d: 'M3 3v5h5' }],
  ],
  arrowRight: [
    ['path', { d: 'M5 12h14' }],
    ['path', { d: 'm12 5 7 7-7 7' }],
  ],
  fileText: [
    ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }],
    ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }],
    ['path', { d: 'M10 9H8' }],
    ['path', { d: 'M16 13H8' }],
    ['path', { d: 'M16 17H8' }],
  ],
  image: [
    ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2', ry: '2' }],
    ['circle', { cx: '9', cy: '9', r: '2' }],
    ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }],
  ],
  globe: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20' }],
    ['path', { d: 'M2 12h20' }],
  ],
  terminal: [
    ['path', { d: 'M12 19h8' }],
    ['path', { d: 'm4 17 6-6-6-6' }],
  ],
  search: [
    ['path', { d: 'm21 21-4.34-4.34' }],
    ['circle', { cx: '11', cy: '11', r: '8' }],
  ],
  sparkles: [
    ['path', { d: 'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z' }],
    ['path', { d: 'M20 3v4' }],
    ['path', { d: 'M22 5h-4' }],
    ['path', { d: 'M4 17v2' }],
    ['path', { d: 'M5 18H3' }],
  ],
  x: [
    ['path', { d: 'M18 6 6 18' }],
    ['path', { d: 'm6 6 12 12' }],
  ],
  chevronRight: [
    ['path', { d: 'm9 18 6-6-6-6' }],
  ],
  alert: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['line', { x1: '12', x2: '12', y1: '8', y2: '12' }],
    ['line', { x1: '12', x2: '12.01', y1: '16', y2: '16' }],
  ],
  play: [
    ['polygon', { points: '6 3 20 12 6 21 6 3' }],
  ],
  square: [
    ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }],
  ],
  eye: [
    ['path', { d: 'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0' }],
    ['circle', { cx: '12', cy: '12', r: '3' }],
  ],
  eyeOff: [
    ['path', { d: 'M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49' }],
    ['path', { d: 'M14.084 14.158a3 3 0 0 1-4.242-4.242' }],
    ['path', { d: 'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143' }],
    ['path', { d: 'm2 2 20 20' }],
  ],
  maximize: [
    ['path', { d: 'M15 3h6v6' }],
    ['path', { d: 'm21 3-7 7' }],
    ['path', { d: 'm3 21 7-7' }],
    ['path', { d: 'M9 21H3v-6' }],
  ],
  menu: [
    ['path', { d: 'M4 12h16' }],
    ['path', { d: 'M4 18h16' }],
    ['path', { d: 'M4 6h16' }],
  ],
  layers: [
    ['path', { d: 'M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z' }],
    ['path', { d: 'M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12' }],
    ['path', { d: 'M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17' }],
  ],
  clock: [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['polyline', { points: '12 6 12 12 16 14' }],
  ],
  refresh: [
    ['path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }],
    ['path', { d: 'M21 3v5h-5' }],
    ['path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }],
    ['path', { d: 'M8 16H3v5' }],
  ],
  paperclip: [
    ['path', { d: 'M13.234 20.252 21 12.3' }],
    ['path', { d: 'm16 6-8.414 8.586a2 2 0 0 0 0 2.828 2 2 0 0 0 2.828 0l8.414-8.586a4 4 0 0 0 0-5.656 4 4 0 0 0-5.656 0l-8.415 8.585a6 6 0 1 0 8.486 8.486' }],
  ],
  code: [
    ['path', { d: 'm16 18 6-6-6-6' }],
    ['path', { d: 'm8 6-6 6 6 6' }],
  ],
};

const q = s => document.querySelector(s);
const qa = s => [...document.querySelectorAll(s)];
const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '');

function getCsrfToken() {
  return document.querySelector('meta[name="ao-token"]')?.getAttribute('content') || window.AO_TOKEN || '';
}

function isSafeFileUrl(url) {
  return /^\/api\/file\/[a-f0-9-]{36}$/i.test(String(url || ''));
}

function iconHtml(name, cls = '') {
  const nodes = LUCIDE_ICONS[name];
  if (!nodes) return '';
  const body = nodes.map(([tag, attrs]) => {
    const attrStr = Object.entries(attrs).map(([k, v]) => k + '="' + e(v) + '"').join(' ');
    return '<' + tag + ' ' + attrStr + '></' + tag + '>';
  }).join('');
  return '<svg class="svg-icon' + (cls ? ' ' + e(cls) : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
}

function btn(act, labelHtml, value = '', cls = 'btn', extraAttrs = '') {
  return '<button type="button" class="' + cls + '" data-act="' + e(act) + '" data-value="' + e(value) + '"' + (extraAttrs ? ' ' + extraAttrs : '') + '>' + labelHtml + '</button>';
}

let state = null;
let page = 'projects';
let project = '';
let selectedTaskId = '';
let selectedVersion = '';
let inboxFilter = 'all';
let inboxSelectedKey = '';
let selectedFileByVersion = Object.create(null);
let rawSourceUrls = new Set();
let fileCache = new Map();
let imageDims = new Map();
let reviseOpenFor = '';
let logsOpen = false;
let officeOpen = true;
let addingProject = false;
let mobileNavOpen = false;
let modal = null;
let lastFocusedBeforeModal = null;
let busy = false;
let pollTimer = null;
let dirty = false;
let focusSelector = '';
let prevLatestByTask = new Map();
let officeAnimFrame = null;
let officeTick = 0;

function msg(text) {
  const box = q('#notice');
  if (!box) return;
  if (!text) {
    box.replaceChildren();
    return;
  }
  const span = document.createElement('span');
  span.textContent = text;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'icon-btn';
  close.setAttribute('aria-label', '关闭提示');
  close.dataset.act = 'clearNotice';
  close.innerHTML = iconHtml('x');
  box.replaceChildren(span, close);
}

async function api(path, data) {
  const r = await fetch('/api/' + path, data === undefined ? undefined : {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-ao-token': getCsrfToken(),
    },
    body: JSON.stringify(data),
  });
  const j = await r.json();
  if (!r.ok) throw Error(j.error || '操作没有完成');
  return j;
}

const taskBy = id => state.tasks.find(t => t.id === id);
const projectBy = id => state.projects.find(p => p.id === id);
const versionsForTask = taskId => state.versions.filter(v => v.taskId === taskId);
const latestVersionForTask = taskId => versionsForTask(taskId).at(-1) || null;
const rFor = t => state.runs.filter(r => r.taskId === t.id).at(-1) || null;
const runnerLabel = id => {
  if (id === 'demo') return '本地示例';
  return state.connections.find(c => c.id === id)?.label || id;
};
const runnerIsDemo = id => id === 'demo';

function activeFileForVersion(v) {
  if (!v?.files?.length) return null;
  let idx = Number(selectedFileByVersion[v.id] ?? 0);
  if (idx < 0 || idx >= v.files.length) idx = 0;
  return v.files[idx];
}

function downloadLinkHtml(fileObj, cls = 'btn') {
  if (!fileObj || !isSafeFileUrl(fileObj.url)) return '';
  return '<a class="' + cls + '" href="' + e(fileObj.url) + '?download" download>' + iconHtml('download') + '<span>下载原件</span></a>';
}

function taskStatusMeta(t) {
  const latestRun = rFor(t);
  const latestV = latestVersionForTask(t.id);
  if (t.state === 'running') {
    return { label: '运行中', dot: 'running', pill: 'running', textCls: 'running' };
  }
  if (t.state === 'review') {
    return { label: '已交件 · 待验收', dot: 'warn', pill: 'warn', textCls: 'review' };
  }
  if (t.state === 'accepted') {
    return { label: '已验收', dot: 'ok', pill: 'ok', textCls: 'accepted' };
  }
  if (t.state === 'blocked') {
    const isInt = latestRun?.state === 'interrupted';
    return {
      label: isInt ? '执行中断' : '执行失败',
      dot: 'danger',
      pill: 'danger',
      textCls: 'blocked',
    };
  }
  if (latestV?.decision === 'revise') {
    return { label: '退回待重跑', dot: 'warn', pill: 'warn', textCls: 'review' };
  }
  return { label: '待运行', dot: 'idle', pill: '', textCls: '' };
}

function versionDecisionMeta(v) {
  const t = taskBy(v.taskId);
  const latest = latestVersionForTask(v.taskId);
  const isLatest = latest?.id === v.id;
  if (v.decision === 'accept') {
    return { label: '已验收', pill: 'ok', isLatest };
  }
  if (v.decision === 'revise') {
    return { label: '已退回修改', pill: 'danger', isLatest };
  }
  if (t?.state === 'review' && isLatest) {
    return { label: '已交件 · 待你验收', pill: 'warn', isLatest };
  }
  return { label: '历史交付', pill: '', isLatest };
}

function runStateLabel(r) {
  if (r.state === 'running') return { label: '运行中', pill: 'running' };
  if (r.state === 'finished') return { label: '运行结束', pill: 'ok' };
  if (r.state === 'interrupted') return { label: '执行中断', pill: 'danger' };
  return { label: '执行失败', pill: 'danger' };
}

function isImageMime(mime) {
  return /^image\/(png|jpeg|webp)$/.test(String(mime || ''));
}

function isTextMime(mime) {
  return /^text\/(plain|markdown)$/.test(String(mime || ''));
}

function isHtmlFile(f) {
  return f.mime === 'text/html' || /\.html?$/i.test(String(f.name || ''));
}

function isPdfFile(f) {
  return f.mime === 'application/pdf' || /\.pdf$/i.test(String(f.name || ''));
}

function fileIconName(f) {
  if (isImageMime(f.mime)) return 'image';
  if (isHtmlFile(f)) return 'globe';
  return 'fileText';
}

function ensureSelectionIntegrity() {
  if (!state) return;
  if (!projectBy(project)) {
    project = state.projects[0]?.id || '';
  }
  const pTasks = state.tasks.filter(t => t.projectId === project);
  if (!pTasks.some(t => t.id === selectedTaskId)) {
    const reviewTask = pTasks.find(t => t.state === 'review');
    const latestProjectVersion = [...state.versions].reverse().find(v => taskBy(v.taskId)?.projectId === project);
    selectedTaskId = reviewTask?.id || latestProjectVersion?.taskId || pTasks[0]?.id || '';
  }
  const t = taskBy(selectedTaskId);
  if (t) {
    const tVersions = versionsForTask(t.id);
    if (!tVersions.some(v => v.id === selectedVersion)) {
      selectedVersion = tVersions.at(-1)?.id || '';
    }
  } else {
    selectedVersion = '';
  }
}

/* ---------- Safe DOM Markdown Renderer ---------- */
function appendInlineMarkdown(parent, text) {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.append(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const tok = match[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = tok.slice(2, -2);
      parent.append(strong);
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = tok.slice(1, -1);
      parent.append(code);
    } else if (tok.startsWith('[')) {
      const m = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m && /^https?:\/\//i.test(m[2].trim())) {
        const a = document.createElement('a');
        const href = m[2].trim();
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = href;
        a.textContent = m[1];
        parent.append(a);
      } else {
        parent.append(document.createTextNode(tok));
      }
    }
    lastIndex = tokenRe.lastIndex;
  }
  if (lastIndex < text.length) {
    parent.append(document.createTextNode(text.slice(lastIndex)));
  }
}

function renderMarkdownSafe(container, rawText, mime) {
  const fragment = document.createDocumentFragment();
  if (mime !== 'text/markdown') {
    for (const para of String(rawText || '').split(/\r?\n\r?\n/)) {
      const p = document.createElement('p');
      p.textContent = para;
      fragment.append(p);
    }
    container.replaceChildren(fragment);
    return;
  }

  const lines = String(rawText || '').split(/\r?\n/).slice(0, 600);
  let listEl = null;
  let listTag = '';
  let inCode = false;
  let codeLines = [];
  let tableRows = [];

  const flushList = () => {
    listEl = null;
    listTag = '';
  };

  const flushTable = () => {
    if (!tableRows.length) return;
    const wrap = document.createElement('div');
    wrap.className = 'stage-doc-table-wrap';
    const table = document.createElement('table');
    const isDivider = row => row.every(cell => /^:?-{2,}:?$/.test(cell.trim()));
    let bodyStart = 0;
    if (tableRows.length >= 2 && isDivider(tableRows[1])) {
      const thead = document.createElement('thead');
      const tr = document.createElement('tr');
      for (const cell of tableRows[0]) {
        const th = document.createElement('th');
        appendInlineMarkdown(th, cell.trim());
        tr.append(th);
      }
      thead.append(tr);
      table.append(thead);
      bodyStart = 2;
    }
    const tbody = document.createElement('tbody');
    for (let i = bodyStart; i < tableRows.length; i++) {
      if (isDivider(tableRows[i])) continue;
      const tr = document.createElement('tr');
      for (const cell of tableRows[i]) {
        const td = document.createElement('td');
        appendInlineMarkdown(td, cell.trim());
        tr.append(td);
      }
      tbody.append(tr);
    }
    table.append(tbody);
    wrap.append(table);
    fragment.append(wrap);
    tableRows = [];
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      flushList();
      flushTable();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = codeLines.join('\n');
        pre.append(code);
        fragment.append(pre);
        inCode = false;
        codeLines = [];
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    if (/^\|.+\|$/.test(line.trim())) {
      flushList();
      const cells = line.trim().slice(1, -1).split('|');
      tableRows.push(cells);
      continue;
    }
    flushTable();

    if (!line.trim()) {
      flushList();
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      flushList();
      fragment.append(document.createElement('hr'));
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushList();
      const el = document.createElement('h' + heading[1].length);
      appendInlineMarkdown(el, heading[2]);
      fragment.append(el);
      continue;
    }

    const quote = line.match(/^>\s*(.+)$/);
    if (quote) {
      flushList();
      const bq = document.createElement('blockquote');
      appendInlineMarkdown(bq, quote[1]);
      fragment.append(bq);
      continue;
    }

    const ul = line.match(/^[-*]\s+(.+)$/);
    if (ul) {
      if (!listEl || listTag !== 'ul') {
        listEl = document.createElement('ul');
        listTag = 'ul';
        fragment.append(listEl);
      }
      const li = document.createElement('li');
      appendInlineMarkdown(li, ul[1]);
      listEl.append(li);
      continue;
    }

    const ol = line.match(/^\d+\.\s+(.+)$/);
    if (ol) {
      if (!listEl || listTag !== 'ol') {
        listEl = document.createElement('ol');
        listTag = 'ol';
        fragment.append(listEl);
      }
      const li = document.createElement('li');
      appendInlineMarkdown(li, ol[1]);
      listEl.append(li);
      continue;
    }

    flushList();
    const p = document.createElement('p');
    appendInlineMarkdown(p, line);
    fragment.append(p);
  }

  flushTable();
  if (inCode && codeLines.length) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = codeLines.join('\n');
    pre.append(code);
    fragment.append(pre);
  }
  container.replaceChildren(fragment);
}

function hydrateDocuments() {
  for (const el of qa('[data-doc-url]')) {
    const url = el.dataset.docUrl;
    const mime = el.dataset.docMime;
    if (!isSafeFileUrl(url)) continue;
    const rawMode = rawSourceUrls.has(url);
    const cached = fileCache.get(url);

    if (cached?.status === 'ok') {
      if (rawMode) {
        const pre = document.createElement('pre');
        pre.className = 'stage-raw-source';
        pre.textContent = cached.text;
        el.replaceChildren(pre);
      } else {
        const body = document.createElement('div');
        body.className = 'stage-doc-body';
        renderMarkdownSafe(body, cached.text, mime);
        el.replaceChildren(body);
      }
      continue;
    }

    if (cached?.status === 'err') {
      el.innerHTML = '<div class="stage-doc-body"><p>预览未能读取，请直接点击右上角「下载原件」。</p></div>';
      continue;
    }

    if (!cached) {
      fileCache.set(url, { status: 'loading' });
      fetch(url)
        .then(r => {
          if (!r.ok) throw Error('load failed');
          return r.text();
        })
        .then(txt => {
          fileCache.set(url, { status: 'ok', text: txt.slice(0, 60000) });
          hydrateDocuments();
        })
        .catch(() => {
          fileCache.set(url, { status: 'err' });
          hydrateDocuments();
        });
    }
  }

  for (const img of qa('img.stage-image[data-file-url]')) {
    const url = img.dataset.fileUrl;
    const applyDims = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        imageDims.set(url, img.naturalWidth + ' × ' + img.naturalHeight);
        const target = document.querySelector('[data-dims-for="' + CSS.escape(url) + '"]');
        if (target) target.textContent = imageDims.get(url);
      }
    };
    if (img.complete) applyDims();
    else img.addEventListener('load', applyDims, { once: true });
  }
}

/* ---------- Deliverable Canvas Renderer ---------- */
function renderDeliverableCanvas(v, allowViewer) {
  if (!v.files.length) {
    return '<div class="stage-state-card"><p>此版本未包含可显示的文件。</p></div>';
  }
  if (!allowViewer) {
    return (
      '<div class="stage-state-card">' +
        '<div class="stage-file-card-top">' +
          '<div class="stage-file-icon-box">' + iconHtml('eyeOff') + '</div>' +
          '<div class="stage-file-card-meta">' +
            '<div class="stage-file-card-title">已关闭内置成果预览</div>' +
            '<p class="stage-file-card-desc">在「连接」关闭了工作台内预览；原件下载、验收与指定版本接棒仍可正常使用。</p>' +
          '</div>' +
        '</div>' +
        '<div class="attachment-chips">' +
          v.files.filter(f => isSafeFileUrl(f.url)).map(f => (
            '<a class="btn btn-sm" href="' + e(f.url) + '?download" download>' +
              iconHtml('download') + '<span>' + e(f.name) + '</span>' +
            '</a>'
          )).join('') +
        '</div>' +
        '<div>' + btn('tab', '前往连接设置', 'connections', 'btn btn-ghost btn-sm') + '</div>' +
      '</div>'
    );
  }

  let fileIdx = Number(selectedFileByVersion[v.id] ?? 0);
  if (fileIdx < 0 || fileIdx >= v.files.length) fileIdx = 0;
  const f = v.files[fileIdx];
  if (!isSafeFileUrl(f?.url)) return '';

  const tabsHtml = v.files.length > 1
    ? '<div class="file-tabs" role="tablist" aria-label="交付文件列表">' +
        v.files.map((item, idx) => (
          '<button type="button" role="tab" class="file-tab" aria-selected="' + (idx === fileIdx ? 'true' : 'false') + '" data-act="selectFile" data-version="' + e(v.id) + '" data-value="' + idx + '" title="' + e(item.name) + '">' +
            iconHtml(fileIconName(item)) +
            '<span>' + e(item.name) + '</span>' +
          '</button>'
        )).join('') +
      '</div>'
    : '';

  if (isImageMime(f.mime)) {
    const dims = imageDims.get(f.url) || '';
    return (
      tabsHtml +
      '<section class="stage-image-card" aria-label="图片交付预览">' +
        '<div class="stage-image-well">' +
          '<button type="button" class="stage-image-btn" data-act="lightbox" data-url="' + e(f.url) + '" data-name="' + e(f.name) + '" aria-label="放大查看 ' + e(f.name) + '">' +
            '<img class="stage-image" src="' + e(f.url) + '" data-file-url="' + e(f.url) + '" alt="' + e(f.name) + '">' +
          '</button>' +
        '</div>' +
        '<div class="stage-file-caption">' +
          '<div class="stage-file-name-group">' +
            iconHtml('image') +
            '<span class="stage-file-name" title="' + e(f.name) + '">' + e(f.name) + '</span>' +
            '<span class="stage-file-dims tnum" data-dims-for="' + e(f.url) + '">' + e(dims) + '</span>' +
          '</div>' +
          '<div class="stage-file-tools">' +
            btn('lightbox', iconHtml('maximize') + '<span>放大查看</span>', '', 'btn btn-ghost btn-sm', 'data-url="' + e(f.url) + '" data-name="' + e(f.name) + '"') +
            downloadLinkHtml(f, 'btn btn-sm') +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  if (isTextMime(f.mime)) {
    const rawMode = rawSourceUrls.has(f.url);
    return (
      tabsHtml +
      '<section class="stage-doc-card" aria-label="文档交付预览">' +
        '<div class="stage-doc-head">' +
          '<div class="stage-file-name-group">' +
            iconHtml('fileText') +
            '<span class="stage-file-name" title="' + e(f.name) + '">' + e(f.name) + '</span>' +
            '<span class="pill">' + (f.mime === 'text/markdown' ? '排版简报' : '纯文本') + '</span>' +
          '</div>' +
          '<div class="stage-file-tools">' +
            btn('toggleRaw', iconHtml('code') + '<span>' + (rawMode ? '返回排版' : '查看源码') + '</span>', f.url, 'btn btn-ghost btn-sm') +
            downloadLinkHtml(f, 'btn btn-sm') +
          '</div>' +
        '</div>' +
        '<div data-doc-url="' + e(f.url) + '" data-doc-mime="' + e(f.mime) + '">' +
          '<div class="stage-doc-body"><p>正在载入文档…</p></div>' +
        '</div>' +
      '</section>'
    );
  }

  const isHtml = isHtmlFile(f);
  const isPdf = isPdfFile(f);
  const badgeText = isHtml ? '网页原型 · 安全隔离，不在主界面直接执行' : isPdf ? 'PDF 文档 · 下载原件查看' : '原件交付';
  const desc = isHtml
    ? '为防止未知脚本在工作台内执行，HTML 原型默认不直接内嵌运行。请下载原件后在本地浏览器单独打开查看。'
    : '当前文件格式不直接在台面展开，请下载原件查看。';

  return (
    tabsHtml +
    '<section class="stage-file-card" aria-label="安全文件交付卡片">' +
      '<div class="stage-file-card-top">' +
        '<div class="stage-file-icon-box">' + iconHtml(fileIconName(f)) + '</div>' +
        '<div class="stage-file-card-meta">' +
          '<div class="stage-file-card-title" title="' + e(f.name) + '">' + e(f.name) + '</div>' +
          '<div><span class="pill ' + (isHtml ? 'running' : '') + '">' + badgeText + '</span></div>' +
        '</div>' +
      '</div>' +
      '<p class="stage-file-card-desc">' + desc + '</p>' +
      '<div>' +
        downloadLinkHtml(f, 'btn btn-primary btn-sm') +
      '</div>' +
    '</section>'
  );
}

/* ---------- Project Workspace View ---------- */
function renderVersionStage(v) {
  const t = taskBy(v.taskId);
  if (!t) return '';
  const taskVersions = versionsForTask(t.id);
  const latest = taskVersions.at(-1);
  const decMeta = versionDecisionMeta(v);
  const isReviewable = t.state === 'review' && !v.decision && decMeta.isLatest;
  const isReviseReady = t.state === 'open' && v.decision === 'revise' && decMeta.isLatest;
  const primaryFile = activeFileForVersion(v);
  const srcVersion = t.sourceVersionId ? state.versions.find(x => x.id === t.sourceVersionId) : null;
  const srcTask = srcVersion ? taskBy(srcVersion.taskId) : null;

  let primaryActions = '';
  if (isReviewable) {
    primaryActions =
      btn('acceptVersion', iconHtml('check') + '<span>验收通过</span>', v.id, 'btn btn-ok') +
      btn('toggleRevise', iconHtml('rotateCcw') + '<span>退回修改</span>', v.id, 'btn') +
      btn('handoff', iconHtml('arrowRight') + '<span>交给下一棒</span>', v.id, 'btn') +
      downloadLinkHtml(primaryFile);
  } else if (isReviseReady) {
    primaryActions =
      btn('run', iconHtml('play') + '<span>按返工意见重跑</span>', t.id, 'btn btn-primary') +
      btn('handoff', iconHtml('arrowRight') + '<span>指定 V' + v.number + ' 交给下一棒</span>', v.id, 'btn') +
      downloadLinkHtml(primaryFile);
  } else if (!decMeta.isLatest) {
    primaryActions =
      btn('handoff', iconHtml('arrowRight') + '<span>指定 V' + v.number + ' 交给下一棒</span>', v.id, 'btn btn-primary') +
      downloadLinkHtml(primaryFile);
  } else {
    primaryActions =
      btn('handoff', iconHtml('arrowRight') + '<span>交给下一棒 · V' + v.number + '</span>', v.id, 'btn btn-primary') +
      downloadLinkHtml(primaryFile);
  }

  const versionStrip = taskVersions.length > 1
    ? '<div class="version-strip" role="group" aria-label="切换成果版本">' +
        [...taskVersions].reverse().map(ver => {
          const m = versionDecisionMeta(ver);
          const tag = m.isLatest ? '最新 · ' + (ver.decision === 'accept' ? '已验收' : ver.decision === 'revise' ? '已退回' : '待验收') : (ver.decision === 'accept' ? '已验收' : ver.decision === 'revise' ? '已退回' : '历史');
          return (
            '<button type="button" class="version-pill tnum" aria-pressed="' + (ver.id === v.id ? 'true' : 'false') + '" data-act="version" data-value="' + e(ver.id) + '">' +
              '<span>V' + ver.number + '</span>' +
              '<span>' + tag + '</span>' +
            '</button>'
          );
        }).join('') +
      '</div>'
    : '';

  const runningRun = t.state === 'running' ? rFor(t) : null;
  const runningBanner = t.state === 'running'
    ? '<div class="stage-banner running">' +
        '<span>正在生成新版本（' + e(runnerLabel(t.runner)) + '）… 完成后将自动切到最新版。</span>' +
        (runningRun ? btn('cancel', iconHtml('square') + '<span>取消执行</span>', runningRun.id, 'btn btn-sm') : '') +
      '</div>'
    : '';

  const historicalBanner = !decMeta.isLatest && latest
    ? '<div class="stage-banner historical">' +
        '<span>正在查看历史版本 <strong>V' + v.number + '</strong>（状态：' + e(decMeta.label) + '）— 仍可下载原件或指定此版交给下一棒。</span>' +
        btn('version', '回到最新 V' + latest.number, latest.id, 'btn btn-sm') +
      '</div>'
    : '';

  const noteBanner = v.note
    ? '<div class="stage-banner note"><span><strong>退回修改意见：</strong>' + e(v.note) + '</span></div>'
    : '';

  const reviseForm = reviseOpenFor === v.id && isReviewable
    ? '<form class="revise-bar" data-form="decision" data-id="' + e(v.id) + '">' +
        '<label>退回修改意见<textarea name="note" required maxlength="1200" placeholder="用一句话说明哪一处需要改（例如：顶部留白再增加一些，突出书店秋季氛围）"></textarea></label>' +
        '<div class="revise-bar-actions">' +
          '<button type="submit" value="revise" class="btn btn-primary btn-sm">确认退回</button>' +
          btn('cancelRevise', '取消', '', 'btn btn-ghost btn-sm') +
        '</div>' +
      '</form>'
    : '';

  const runnerText = runnerIsDemo(t.runner) ? '本地示例（固定内容，不调用模型）' : runnerLabel(t.runner);

  return (
    '<div class="stage-ribbon">' +
      '<div class="stage-ribbon-title">' +
        '<div class="stage-ribbon-badges">' +
          '<span class="version-tag ' + (decMeta.isLatest ? 'current' : '') + ' tnum">V' + v.number + (decMeta.isLatest ? ' · 当前版' : ' · 历史版') + '</span>' +
          '<span class="pill ' + decMeta.pill + '">' + e(decMeta.label) + '</span>' +
          (runnerIsDemo(t.runner) ? '<span class="pill">本地示例</span>' : '') +
        '</div>' +
        '<h2>' + e(t.title) + '</h2>' +
      '</div>' +
      '<div class="stage-ribbon-actions">' + primaryActions + '</div>' +
    '</div>' +
    runningBanner +
    historicalBanner +
    versionStrip +
    noteBanner +
    reviseForm +
    '<div class="stage-meta-bar">' +
      '<div class="stage-meta-items">' +
        '<span>执行方：' + e(runnerText) + '</span>' +
        (srcVersion
          ? '<span>· 接续来源：<button type="button" class="link-inline" data-act="jumpVersion" data-value="' + e(srcVersion.id) + '">「' + e(srcTask?.title || '上游任务') + '」V' + srcVersion.number + '</button></span>'
          : '') +
        (t.attachments?.length ? '<span>· 附带参考 ' + t.attachments.length + ' 份</span>' : '') +
      '</div>' +
    '</div>' +
    renderDeliverableCanvas(v, state.viewers) +
    '<details class="brief-disclosure">' +
      '<summary>查看本单任务要求</summary>' +
      '<div class="brief-disclosure-body">' + e(t.brief) + '</div>' +
    '</details>'
  );
}

function renderTaskWithoutVersionStage(t) {
  const meta = taskStatusMeta(t);
  const run = rFor(t);
  const srcVersion = t.sourceVersionId ? state.versions.find(x => x.id === t.sourceVersionId) : null;
  const srcTask = srcVersion ? taskBy(srcVersion.taskId) : null;

  let actionArea = '';
  let stateBanner = '';

  if (t.state === 'running') {
    stateBanner =
      '<div class="progress-track" aria-label="任务运行中"><div class="progress-bar"></div></div>' +
      '<p class="conn-next">任务正在后台执行（' + e(runnerLabel(t.runner)) + '），收到成果后会自动呈现于此。</p>';
    actionArea = run ? btn('cancel', iconHtml('square') + '<span>取消执行</span>', run.id, 'btn btn-danger-ghost') : '';
  } else if (t.state === 'blocked') {
    const isInt = run?.state === 'interrupted';
    stateBanner =
      '<div class="stage-banner error">' +
        '<span><strong>' + (isInt ? '上次执行中断' : '执行未跑通') + '：</strong>' + e(run?.error || '未收到可收取的成果，不会自动重跑。') + '</span>' +
      '</div>';
    actionArea =
      btn('run', iconHtml('refresh') + '<span>确认后重试</span>', t.id, 'btn btn-primary') +
      btn('tab', '检查连接状态', 'connections', 'btn');
  } else {
    actionArea = btn('run', iconHtml('play') + '<span>运行任务</span>', t.id, 'btn btn-primary');
  }

  return (
    '<div class="stage-state-card">' +
      '<div class="stage-ribbon-badges">' +
        '<span class="pill ' + meta.pill + '">' + e(meta.label) + '</span>' +
        '<span class="pill">' + e(runnerIsDemo(t.runner) ? '本地示例 · 不调用模型' : runnerLabel(t.runner)) + '</span>' +
      '</div>' +
      '<h3>' + e(t.title) + '</h3>' +
      stateBanner +
      (srcVersion
        ? '<div class="pinned-source-box"><span>已指定交接来源：<button type="button" class="link-inline" data-act="jumpVersion" data-value="' + e(srcVersion.id) + '">「' + e(srcTask?.title || '上游任务') + '」V' + srcVersion.number + '</button></span></div>'
        : '') +
      '<div class="brief-inline-plain">' + e(t.brief) + '</div>' +
      (t.attachments?.length
        ? '<div class="attachment-chips">' +
            t.attachments.map(a => '<span class="attachment-chip" title="' + e(a.name) + '">' + iconHtml('paperclip') + '<span>' + e(a.name) + '</span></span>').join('') +
          '</div>'
        : '') +
      '<div class="stage-state-actions">' + actionArea + '</div>' +
    '</div>'
  );
}

function renderRunLogsDrawer(p) {
  if (!logsOpen || !p) return '';
  const pTaskIds = new Set(state.tasks.filter(t => t.projectId === p.id).map(t => t.id));
  const pRuns = state.runs
    .map((r, idx) => ({ r, idx: idx + 1 }))
    .filter(item => pTaskIds.has(item.r.taskId))
    .reverse();

  return (
    '<section class="log-drawer" aria-label="运行记录">' +
      '<div class="log-drawer-head">' +
        '<h3>运行记录（当前项目 · ' + pRuns.length + ' 条）</h3>' +
        btn('toggleLogs', iconHtml('x') + '<span>收起</span>', '', 'btn btn-ghost btn-sm') +
      '</div>' +
      (pRuns.length
        ? '<div class="log-list">' +
            pRuns.map(({ r, idx }) => {
              const t = taskBy(r.taskId);
              const rm = runStateLabel(r);
              const ver = state.versions.find(v => v.runId === r.id);
              return (
                '<div class="log-row">' +
                  '<div class="log-row-main">' +
                    '<span class="version-tag tnum">#' + idx + '</span>' +
                    '<span class="pill ' + rm.pill + '">' + rm.label + '</span>' +
                    '<strong>' + e(t?.title || '任务') + '</strong>' +
                    '<span class="field-hint">' + e(runnerLabel(t?.runner)) + '</span>' +
                  '</div>' +
                  '<div>' +
                    (ver
                      ? btn('jumpVersion', '查看交付 V' + ver.number, ver.id, 'btn btn-ghost btn-sm')
                      : '<span class="field-hint">' + (r.state === 'running' ? '等待交件' : '未生成版本') + '</span>') +
                  '</div>' +
                  (r.error ? '<div class="log-row-error">' + e(r.error) + '</div>' : '') +
                '</div>'
              );
            }).join('') +
          '</div>'
        : '<p class="field-hint">当前项目还没有运行记录。</p>') +
    '</section>'
  );
}

function renderProjectsView() {
  const p = projectBy(project);
  if (!p) {
    return (
      '<div class="studio-start">' +
        '<section class="studio-start-card">' +
          '<h1>从一张工作单开始</h1>' +
          '<p>把调研简报、视觉稿、文档与返工意见留在同一个项目里。打开即可看清当前正在看哪一版、接下来该做什么。</p>' +
          '<div class="studio-start-note">免配置体验：点击「试一张示例单」将在本地生成固定样例，不调用外部模型，也不需要密钥。</div>' +
          '<div class="studio-start-actions">' +
            btn('demo', iconHtml('sparkles') + '<span>试一张示例单</span>', '', 'btn btn-primary') +
            btn('addProject', iconHtml('plus') + '<span>新建项目</span>', '', 'btn') +
          '</div>' +
        '</section>' +
      '</div>'
    );
  }

  const pTasks = state.tasks.filter(t => t.projectId === p.id);
  const reviewCount = pTasks.filter(t => t.state === 'review').length;
  const runCount = pTasks.filter(t => t.state === 'running').length;
  const projectRunCount = state.runs.filter(r => pTasks.some(t => t.id === r.taskId)).length;

  const summaryParts = [pTasks.length + ' 项任务'];
  if (reviewCount) summaryParts.push(reviewCount + ' 版待验收');
  if (runCount) summaryParts.push(runCount + ' 项运行中');

  const header =
    '<header class="view-header">' +
      '<div class="view-header-left">' +
        '<h1 class="view-title" title="' + e(p.name) + '">' + e(p.name) + '</h1>' +
        '<span class="view-summary tnum">' + summaryParts.join(' · ') + '</span>' +
      '</div>' +
      '<div class="view-header-actions">' +
        btn('toggleLogs', iconHtml('terminal') + '<span>运行日志' + (projectRunCount ? ' (' + projectRunCount + ')' : '') + '</span>', '', 'btn btn-ghost btn-sm', 'aria-expanded="' + (logsOpen ? 'true' : 'false') + '" title="展开或收起运行记录 (L)"') +
        btn('openCompose', iconHtml('plus') + '<span>新任务</span>', '', 'btn btn-primary btn-sm', 'title="发起新任务 (N)"') +
      '</div>' +
    '</header>';

  if (!pTasks.length) {
    return (
      header +
      '<div class="studio-start">' +
        '<section class="studio-start-card">' +
          '<h1>这个项目还没有任务</h1>' +
          '<p>写清想要产出的封面、简报或静态原型，指定本机执行工具或本地示例即可开始。</p>' +
          '<div class="studio-start-actions">' +
            btn('openCompose', iconHtml('plus') + '<span>发起第一个任务</span>', '', 'btn btn-primary') +
          '</div>' +
        '</section>' +
      '</div>' +
      renderRunLogsDrawer(p)
    );
  }

  const taskRows = pTasks.map(t => {
    const m = taskStatusMeta(t);
    const tVersions = versionsForTask(t.id);
    const latestV = tVersions.at(-1);
    const srcV = t.sourceVersionId ? state.versions.find(x => x.id === t.sourceVersionId) : null;
    const isSelected = t.id === selectedTaskId;
    return (
      '<button type="button" class="task-row' + (isSelected ? ' selected' : '') + '" data-act="selectTask" data-value="' + e(t.id) + '">' +
        '<div class="task-row-top">' +
          '<span class="status-dot ' + m.dot + '" aria-hidden="true"></span>' +
          '<span class="task-row-title">' + e(t.title) + '</span>' +
        '</div>' +
        '<div class="task-row-meta tnum">' +
          '<span class="task-row-status ' + m.textCls + '">' + e(m.label) + '</span>' +
          (latestV ? '<span>· V' + latestV.number + '</span>' : '') +
          '<span>· ' + e(runnerLabel(t.runner)) + '</span>' +
          (srcV ? '<span>· 接续 V' + srcV.number + '</span>' : '') +
        '</div>' +
      '</button>'
    );
  }).join('');

  const activeTask = taskBy(selectedTaskId) || pTasks[0];
  const activeVersion = (selectedVersion && versionsForTask(activeTask.id).find(v => v.id === selectedVersion)) || latestVersionForTask(activeTask.id);
  const stageContent = activeVersion ? renderVersionStage(activeVersion) : renderTaskWithoutVersionStage(activeTask);

  return (
    header +
    '<div class="studio-body">' +
      '<aside class="task-rail" aria-label="项目任务列表">' +
        '<div class="task-rail-head"><span>任务清单</span><span class="tnum">' + pTasks.length + '</span></div>' +
        '<div class="task-list">' + taskRows + '</div>' +
      '</aside>' +
      '<section class="stage" aria-label="当前成果工作台">' +
        stageContent +
      '</section>' +
    '</div>' +
    renderRunLogsDrawer(p)
  );
}

/* ---------- Inbox View ---------- */
function getInboxItems() {
  const pendingVersions = [...state.versions]
    .reverse()
    .filter(v => taskBy(v.taskId)?.state === 'review' && !v.decision);
  const blockedTasks = state.tasks.filter(t => t.state === 'blocked');
  return { pendingVersions, blockedTasks };
}

function renderInboxView() {
  const { pendingVersions, blockedTasks } = getInboxItems();
  const total = pendingVersions.length + blockedTasks.length;

  const showReviews = inboxFilter === 'all' || inboxFilter === 'review';
  const showBlocked = inboxFilter === 'all' || inboxFilter === 'blocked';

  const visibleEntries = [
    ...(showReviews ? pendingVersions.map(v => ({ key: 'v:' + v.id, kind: 'review', v })) : []),
    ...(showBlocked ? blockedTasks.map(t => ({ key: 't:' + t.id, kind: 'blocked', t })) : []),
  ];

  if (!visibleEntries.some(item => item.key === inboxSelectedKey)) {
    inboxSelectedKey = visibleEntries[0]?.key || '';
  }

  const header =
    '<header class="view-header">' +
      '<div class="view-header-left">' +
        '<h1 class="view-title">收件箱</h1>' +
        '<span class="view-summary tnum">' + (total ? total + ' 项待处理' : '全部清空') + '</span>' +
      '</div>' +
      '<div class="view-header-actions">' +
        '<div class="segmented" role="group" aria-label="筛选收件箱">' +
          '<button type="button" data-act="inboxFilter" data-value="all" aria-pressed="' + (inboxFilter === 'all' ? 'true' : 'false') + '">全部 (' + total + ')</button>' +
          '<button type="button" data-act="inboxFilter" data-value="review" aria-pressed="' + (inboxFilter === 'review' ? 'true' : 'false') + '">待验收 (' + pendingVersions.length + ')</button>' +
          '<button type="button" data-act="inboxFilter" data-value="blocked" aria-pressed="' + (inboxFilter === 'blocked' ? 'true' : 'false') + '">待处理 (' + blockedTasks.length + ')</button>' +
        '</div>' +
      '</div>' +
    '</header>';

  if (!total) {
    return (
      header +
      '<div class="studio-start">' +
        '<section class="studio-start-card">' +
          '<h1>没有等待你处理的事项</h1>' +
          '<p>当有新交付需要验收，或任务中断/未跑通需要你决定下一步时，会自动出现在这里。</p>' +
          '<div class="studio-start-actions">' +
            btn('tab', iconHtml('folder') + '<span>回到项目工作区</span>', 'projects', 'btn btn-primary') +
          '</div>' +
        '</section>' +
      '</div>'
    );
  }

  const renderQueueRow = entry => {
    const selected = entry.key === inboxSelectedKey;
    if (entry.kind === 'review') {
      const v = entry.v;
      const t = taskBy(v.taskId);
      const p = projectBy(t?.projectId);
      const primary = activeFileForVersion(v);
      return (
        '<button type="button" class="inbox-row' + (selected ? ' selected' : '') + '" data-act="selectInbox" data-value="' + e(entry.key) + '">' +
          '<div class="inbox-row-top">' +
            '<span class="inbox-row-project">' + e(p?.name || '项目') + '</span>' +
            '<span class="pill warn tnum">已交件 V' + v.number + ' · 待验收</span>' +
          '</div>' +
          '<div class="inbox-row-title">' + e(t?.title || '') + '</div>' +
          '<div class="inbox-row-sub">' + e(primary?.name || '无文件') + '</div>' +
        '</button>'
      );
    }
    const t = entry.t;
    const p = projectBy(t.projectId);
    const run = rFor(t);
    const isInt = run?.state === 'interrupted';
    return (
      '<button type="button" class="inbox-row' + (selected ? ' selected' : '') + '" data-act="selectInbox" data-value="' + e(entry.key) + '">' +
        '<div class="inbox-row-top">' +
          '<span class="inbox-row-project">' + e(p?.name || '项目') + '</span>' +
          '<span class="pill danger">' + (isInt ? '执行中断' : '执行失败') + '</span>' +
        '</div>' +
        '<div class="inbox-row-title">' + e(t.title) + '</div>' +
        '<div class="inbox-row-sub">' + e(run?.error || '需要人工确认后处理') + '</div>' +
      '</button>'
    );
  };

  const queueHtml =
    (showReviews && pendingVersions.length
      ? '<div><div class="inbox-group-title tnum">待你验收（已交件 ' + pendingVersions.length + '）</div>' +
          pendingVersions.map(v => renderQueueRow({ key: 'v:' + v.id, kind: 'review', v })).join('') +
        '</div>'
      : '') +
    (showBlocked && blockedTasks.length
      ? '<div><div class="inbox-group-title tnum">待处理（中断 / 失败 ' + blockedTasks.length + '）</div>' +
          blockedTasks.map(t => renderQueueRow({ key: 't:' + t.id, kind: 'blocked', t })).join('') +
        '</div>'
      : '');

  const current = visibleEntries.find(item => item.key === inboxSelectedKey);
  let detailHtml = '<div class="studio-start"><p class="inbox-empty-detail">从左侧选择一条待办即可直接预览和处置。</p></div>';

  if (current?.kind === 'review') {
    const v = current.v;
    const t = taskBy(v.taskId);
    const p = projectBy(t?.projectId);
    const primaryFile = activeFileForVersion(v);
    detailHtml =
      '<div class="stage-ribbon">' +
        '<div class="stage-ribbon-title">' +
          '<div class="stage-ribbon-badges">' +
            '<span class="version-tag current tnum">V' + v.number + '</span>' +
            '<span class="pill warn">待你验收</span>' +
            '<span class="field-hint">' + e(p?.name || '') + '</span>' +
          '</div>' +
          '<h2>' + e(t?.title || '') + '</h2>' +
        '</div>' +
        '<div class="stage-ribbon-actions">' +
          btn('acceptVersion', iconHtml('check') + '<span>验收通过</span>', v.id, 'btn btn-ok') +
          btn('toggleRevise', iconHtml('rotateCcw') + '<span>退回修改</span>', v.id, 'btn') +
          btn('jumpVersion', iconHtml('folder') + '<span>在项目中打开</span>', v.id, 'btn btn-ghost') +
          downloadLinkHtml(primaryFile) +
        '</div>' +
      '</div>' +
      '<div class="stage-lifecycle" aria-label="状态区分：运行结束、交件与验收">' +
        '<span class="life-step done">' + iconHtml('check') + '<span>1. 运行结束</span></span>' +
        '<span aria-hidden="true">' + iconHtml('chevronRight') + '</span>' +
        '<span class="life-step done">' + iconHtml('check') + '<span>2. 已交件（V' + v.number + '）</span></span>' +
        '<span aria-hidden="true">' + iconHtml('chevronRight') + '</span>' +
        '<span class="life-step current">' + iconHtml('clock') + '<span>3. 等待你验收</span></span>' +
      '</div>' +
      (reviseOpenFor === v.id
        ? '<form class="revise-bar" data-form="decision" data-id="' + e(v.id) + '">' +
            '<label>退回修改意见<textarea name="note" required maxlength="1200" placeholder="写一句清楚的修改意见，打回原任务待重跑"></textarea></label>' +
            '<div class="revise-bar-actions">' +
              '<button type="submit" value="revise" class="btn btn-primary btn-sm">确认退回</button>' +
              btn('cancelRevise', '取消', '', 'btn btn-ghost btn-sm') +
            '</div>' +
          '</form>'
        : '') +
      renderDeliverableCanvas(v, state.viewers);
  } else if (current?.kind === 'blocked') {
    const t = current.t;
    const p = projectBy(t.projectId);
    const run = rFor(t);
    const isInt = run?.state === 'interrupted';
    detailHtml =
      '<div class="stage-ribbon">' +
        '<div class="stage-ribbon-title">' +
          '<div class="stage-ribbon-badges">' +
            '<span class="pill danger">' + (isInt ? '执行中断' : '执行失败') + '</span>' +
            '<span class="field-hint">' + e(p?.name || '') + '</span>' +
          '</div>' +
          '<h2>' + e(t.title) + '</h2>' +
        '</div>' +
        '<div class="stage-ribbon-actions">' +
          btn('run', iconHtml('refresh') + '<span>确认后重试</span>', t.id, 'btn btn-primary') +
          btn('jumpTask', iconHtml('folder') + '<span>回到原任务</span>', t.id, 'btn') +
        '</div>' +
      '</div>' +
      '<div class="stage-lifecycle" aria-label="任务状态说明">' +
        '<span class="life-step danger">' + iconHtml('alert') + '<span>' + (isInt ? '运行中断（未自动重跑）' : '运行未跑通（未生成交付）') + '</span></span>' +
      '</div>' +
      '<div class="stage-banner error"><span>' + e(run?.error || '未收到可收取的成果，请检查连接或重试。') + '</span></div>' +
      '<div class="stage-state-card">' +
        '<div class="field-label">原任务要求</div>' +
        '<div class="brief-inline-plain">' + e(t.brief) + '</div>' +
      '</div>';
  }

  return (
    header +
    '<div class="inbox-layout">' +
      '<aside class="inbox-queue" aria-label="收件箱待办队列">' +
        (queueHtml || '<p class="field-hint inbox-empty-filter">当前筛选下暂无条目。</p>') +
      '</aside>' +
      '<section class="inbox-detail" aria-label="待办详情与快速处置">' + detailHtml + '</section>' +
    '</div>'
  );
}

/* ---------- Connections View ---------- */
function renderConnectionsView() {
  const demoConn = state.connections.filter(c => c.id === 'demo');
  const toolConns = state.connections.filter(c => c.id !== 'demo');

  return (
    '<header class="view-header">' +
      '<div class="view-header-left">' +
        '<h1 class="view-title">连接</h1>' +
        '<span class="view-summary">区分「检测到工具 / 已登录 / 实跑通过」· 不估算额度</span>' +
      '</div>' +
    '</header>' +
    '<div class="connections-scroll">' +
      '<div class="connections-wrap">' +
        '<div class="connections-grid">' +
          demoConn.map(c => renderConnectionCard(c, e, btn, iconHtml)).join('') +
          toolConns.map(c => renderConnectionCard(c, e, btn, iconHtml)).join('') +
        '</div>' +
        '<section class="viewer-setting-card" aria-label="内置成果预览开关">' +
          '<div>' +
            '<h3>工作台内置成果预览</h3>' +
            '<p>当前状态：<strong>' + (state.viewers ? '已开启' : '已关闭') + '</strong>。关闭后不再在台面直接显示图片与文档内容，但原件下载、验收与交接仍正常可用。</p>' +
          '</div>' +
          btn('viewer', iconHtml(state.viewers ? 'eyeOff' : 'eye') + '<span>' + (state.viewers ? '关闭内置预览' : '开启内置预览') + '</span>', '', 'btn') +
        '</section>' +
      '</div>' +
    '</div>'
  );
}

/* ---------- Left Rail & Pixel Office ---------- */
function drawPixelOfficeCanvas() {
  const canvas = q('#pixel-office-canvas');
  if (!canvas || !state) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const running = state.runs.filter(r => r.state === 'running').length;
  const review = state.tasks.filter(t => t.state === 'review').length;
  const blocked = state.tasks.filter(t => t.state === 'blocked').length;

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#E8ECF2';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#F7F8FA';
  ctx.fillRect(0, 0, W, 34);
  ctx.fillStyle = '#D5DCE6';
  ctx.fillRect(0, 34, W, 2);

  ctx.fillStyle = '#CFE0F5';
  ctx.fillRect(14, 8, 42, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(34, 8, 2, 18);

  ctx.fillStyle = '#DED8CE';
  ctx.fillRect(72, 10, 48, 18);
  ctx.fillStyle = review > 0 ? '#F59E0B' : '#94A3B8';
  ctx.fillRect(76, 13, 10, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(90, 14, 12, 10);
  ctx.fillStyle = '#60A5FA';
  ctx.fillRect(106, 13, 10, 9);

  const desks = [
    { x: 22, y: 46, active: running > 0 },
    { x: 108, y: 46, active: review > 0 || running > 1 },
  ];

  const bob = running > 0 ? (Math.floor(officeTick / 16) % 2) : 0;

  for (let i = 0; i < desks.length; i++) {
    const d = desks[i];
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(d.x, d.y + 12, 58, 12);
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(d.x + 4, d.y + 24, 4, 12);
    ctx.fillRect(d.x + 50, d.y + 24, 4, 12);

    ctx.fillStyle = '#1E293B';
    ctx.fillRect(d.x + 18, d.y, 22, 13);
    ctx.fillStyle = d.active ? (i === 0 ? '#60A5FA' : '#34D399') : '#475569';
    ctx.fillRect(d.x + 20, d.y + 2, 18, 9);
    ctx.fillStyle = '#64748B';
    ctx.fillRect(d.x + 27, d.y + 13, 4, 3);

    const ax = d.x + (i === 0 ? 6 : 44);
    const ay = d.y - 2 + (i === 0 ? bob : 0);
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(ax + 1, ay, 8, 4);
    ctx.fillStyle = '#FCD5B5';
    ctx.fillRect(ax + 1, ay + 4, 8, 5);
    ctx.fillStyle = i === 0 ? '#2563EB' : '#0F766E';
    ctx.fillRect(ax, ay + 9, 10, 9);
  }

  ctx.fillStyle = '#B45309';
  ctx.fillRect(174, 62, 10, 10);
  ctx.fillStyle = '#15803D';
  ctx.fillRect(172, 52, 14, 10);
  ctx.fillRect(175, 48, 8, 5);

  ctx.fillStyle = running > 0 ? '#2563EB' : blocked > 0 ? '#DC2626' : review > 0 ? '#D97706' : '#16A34A';
  ctx.fillRect(W - 12, 8, 5, 5);
}

function scheduleOfficeAnimation() {
  if (officeAnimFrame) {
    cancelAnimationFrame(officeAnimFrame);
    officeAnimFrame = null;
  }
  if (!officeOpen || !state) return;
  drawPixelOfficeCanvas();
  const running = state.runs.some(r => r.state === 'running');
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (running && !reduced) {
    const step = () => {
      officeTick += 1;
      drawPixelOfficeCanvas();
      officeAnimFrame = requestAnimationFrame(step);
    };
    officeAnimFrame = requestAnimationFrame(step);
  }
}

function renderRail() {
  const { pendingVersions, blockedTasks } = getInboxItems();
  const inboxCount = pendingVersions.length + blockedTasks.length;

  const toolReady = state.connections.some(c => c.id !== 'demo' && ['verified', 'connected'].includes(c.state));
  const toolWarn = state.connections.some(c => c.id !== 'demo' && ['auth_required', 'failed', 'incompatible', 'timeout'].includes(c.state));
  const connDotCls = toolReady ? 'ok' : toolWarn ? 'warn' : '';

  q('#rail-nav').innerHTML =
    '<button type="button" class="nav-item" data-act="tab" data-value="inbox" ' + (page === 'inbox' ? 'aria-current="page"' : '') + '>' +
      '<span class="nav-item-main">' + iconHtml('inbox') + '<span>收件箱</span></span>' +
      (inboxCount ? '<span class="nav-badge tnum">' + inboxCount + '</span>' : '') +
    '</button>' +
    '<button type="button" class="nav-item" data-act="tab" data-value="projects" ' + (page === 'projects' ? 'aria-current="page"' : '') + '>' +
      '<span class="nav-item-main">' + iconHtml('folder') + '<span>项目</span></span>' +
    '</button>' +
    '<button type="button" class="nav-item" data-act="tab" data-value="connections" ' + (page === 'connections' ? 'aria-current="page"' : '') + '>' +
      '<span class="nav-item-main">' + iconHtml('plug') + '<span>连接</span></span>' +
      '<span class="nav-dot ' + connDotCls + '" aria-hidden="true"></span>' +
    '</button>';

  const projectButtons = state.projects.map(p => {
    const pendingInP = state.tasks.filter(t => t.projectId === p.id && (t.state === 'review' || t.state === 'blocked')).length;
    const isSel = page === 'projects' && p.id === project;
    return (
      '<button type="button" class="project-item' + (isSel ? ' selected' : '') + '" data-act="project" data-value="' + e(p.id) + '" title="' + e(p.name) + '">' +
        iconHtml('layers') +
        '<span class="project-item-name">' + e(p.name) + '</span>' +
        (pendingInP ? '<span class="project-item-count tnum">' + pendingInP + '</span>' : '') +
      '</button>'
    );
  }).join('');

  q('#rail-projects').innerHTML =
    '<div class="rail-section-head">' +
      '<span>项目列表</span>' +
      btn('addProject', iconHtml('plus'), '', 'icon-btn', 'aria-label="新建项目"') +
    '</div>' +
    '<div class="rail-project-list">' +
      (projectButtons || '<p class="field-hint rail-empty-hint">暂无项目</p>') +
    '</div>' +
    (addingProject
      ? '<form class="rail-inline-form" data-form="project">' +
          '<input name="name" required maxlength="200" placeholder="输入项目名称">' +
          '<div class="rail-inline-actions">' +
            '<button type="submit" class="btn btn-primary btn-sm rail-inline-submit">创建</button>' +
            btn('cancelAddProject', '取消', '', 'btn btn-ghost btn-sm') +
          '</div>' +
        '</form>'
      : '');

  const runningCount = state.runs.filter(r => r.state === 'running').length;
  const reviewCount = pendingVersions.length;
  const officeLabel = runningCount ? runningCount + ' 项工作中' : reviewCount ? reviewCount + ' 版待验收' : '待命中';
  const officeCaption = runningCount
    ? '正在执行任务，交件后将自动显示在主台面。'
    : reviewCount
      ? '有待验收交付，可在收件箱处理。'
      : '工作台待命，可在项目页派发新任务。';

  q('#pixel-office').innerHTML =
    '<button type="button" class="pixel-office-toggle" data-act="toggleOffice" aria-expanded="' + (officeOpen ? 'true' : 'false') + '">' +
      '<span>像素办公室</span>' +
      '<span class="pixel-office-state tnum' + (runningCount ? ' running' : '') + '">' + officeLabel + '</span>' +
    '</button>' +
    (officeOpen
      ? '<div class="pixel-office-body">' +
          '<canvas id="pixel-office-canvas" class="pixel-office-canvas" width="196" height="84" aria-label="像素办公室实时状态小窗"></canvas>' +
          '<div class="pixel-office-caption">' + officeCaption + '</div>' +
        '</div>'
      : '');

  const closeBtn = q('.rail-close');
  if (closeBtn && !closeBtn.innerHTML) closeBtn.innerHTML = iconHtml('x');
  const cmdLabel = q('#cmd-trigger-label');
  if (cmdLabel) cmdLabel.innerHTML = iconHtml('search') + '<span>快捷操作</span>';
  const cmdKbd = q('#cmd-shortcut');
  if (cmdKbd) cmdKbd.textContent = isMac ? '⌘K' : 'Ctrl K';

  const rail = q('#rail');
  const backdrop = q('#rail-backdrop');
  if (rail) rail.classList.toggle('open', mobileNavOpen);
  if (backdrop) backdrop.hidden = !mobileNavOpen;

  const sectionLabel = page === 'inbox' ? '收件箱' : page === 'connections' ? '连接' : '项目工作区';
  q('#mobile-bar').innerHTML =
    '<div class="mobile-bar-left">' +
      btn('openNav', iconHtml('menu'), '', 'icon-btn', 'aria-label="打开导航"') +
      '<span class="mobile-bar-title">Agent Office · ' + e(sectionLabel) + '</span>' +
    '</div>' +
    btn('palette', iconHtml('search'), '', 'icon-btn', 'aria-label="快捷操作"');
}

/* ---------- Modals: Composer, Outbound Confirmation, Lightbox, Command Palette ---------- */
function getPaletteCommands(query) {
  const qLower = String(query || '').trim().toLowerCase();
  const items = [
    { id: 'tab:projects', label: '切换到「项目」工作区', hint: '工作台', act: () => { page = 'projects'; draw(); } },
    { id: 'tab:inbox', label: '切换到「收件箱」', hint: '验收与待处理', act: () => { page = 'inbox'; draw(); } },
    { id: 'tab:connections', label: '切换到「连接」', hint: '工具检查与预览开关', act: () => { page = 'connections'; draw(); } },
    ...(project ? [{ id: 'compose', label: '在当前项目发起「新任务」', hint: projectBy(project)?.name || '', act: () => openTaskModal('') }] : []),
    { id: 'demo', label: '试一张「本地示例单」', hint: '免登录 · 不调用模型', act: () => runDemoAction() },
    { id: 'office', label: (officeOpen ? '收起' : '展开') + '像素办公室小窗', hint: '左下角', act: () => { officeOpen = !officeOpen; draw(); } },
    ...(page === 'projects' && project ? [{ id: 'logs', label: (logsOpen ? '收起' : '查看') + '当前项目运行日志', hint: '按需展开', act: () => { logsOpen = !logsOpen; draw(); } }] : []),
    ...state.projects.map(p => ({
      id: 'proj:' + p.id,
      label: '打开项目：' + p.name,
      hint: '项目',
      act: () => {
        project = p.id;
        selectedTaskId = '';
        selectedVersion = '';
        page = 'projects';
        draw();
      },
    })),
  ];
  if (!qLower) return items;
  return items.filter(x => x.label.toLowerCase().includes(qLower) || x.hint.toLowerCase().includes(qLower));
}

function renderPaletteListHtml(cmds, activeIndex) {
  if (!cmds.length) {
    return '<p class="field-hint palette-empty">没有匹配的快捷操作</p>';
  }
  return cmds.map((c, idx) => (
    '<button type="button" class="palette-item' + (idx === activeIndex ? ' active' : '') + '" data-act="runPalette" data-value="' + e(c.id) + '">' +
      '<span>' + e(c.label) + '</span>' +
      '<small>' + e(c.hint) + '</small>' +
    '</button>'
  )).join('');
}

function syncPinnedSourceBanner(versionId) {
  const box = q('#pinned-source-banner');
  const titleEl = q('#compose-title');
  if (!box) return;
  const v = versionId ? state.versions.find(x => x.id === versionId) : null;
  const t = v ? taskBy(v.taskId) : null;
  if (v) {
    box.hidden = false;
    box.innerHTML = '<span>已指定交接来源：<strong>「' + e(t?.title || '任务') + '」V' + v.number + '</strong></span>';
    if (titleEl) titleEl.textContent = '基于选定版本创建下一棒';
  } else {
    box.hidden = true;
    box.replaceChildren();
    if (titleEl) titleEl.textContent = '发起新任务';
  }
}

function renderModal() {
  const root = q('#modal-root');
  if (!root) return;
  if (!modal) {
    root.hidden = true;
    root.replaceChildren();
    return;
  }
  root.hidden = false;

  if (modal.type === 'lightbox') {
    const safeUrl = isSafeFileUrl(modal.url) ? modal.url : '';
    root.innerHTML =
      '<div class="modal-card wide" role="dialog" aria-modal="true" aria-label="放大查看图片">' +
        '<div class="modal-head">' +
          '<h2 class="lightbox-title" title="' + e(modal.name) + '">' + e(modal.name) + '</h2>' +
          '<div class="lightbox-tools">' +
            (safeUrl ? '<a class="btn btn-sm" href="' + e(safeUrl) + '?download" download>' + iconHtml('download') + '<span>下载原件</span></a>' : '') +
            btn('closeModal', iconHtml('x'), '', 'icon-btn', 'aria-label="关闭大图"') +
          '</div>' +
        '</div>' +
        '<div class="lightbox-well">' + (safeUrl ? '<img src="' + e(safeUrl) + '" alt="' + e(modal.name) + '">' : '') + '</div>' +
      '</div>';
    return;
  }

  if (modal.type === 'palette') {
    const cmds = getPaletteCommands(modal.query);
    if (modal.activeIndex >= cmds.length) modal.activeIndex = 0;
    root.innerHTML =
      '<div class="palette-card" role="dialog" aria-modal="true" aria-label="快捷操作面板">' +
        '<div class="palette-input-wrap">' +
          iconHtml('search') +
          '<input id="palette-input" type="text" value="' + e(modal.query) + '" placeholder="输入命令或项目名跳转…（Esc 关闭）" autocomplete="off">' +
          '<kbd>Esc</kbd>' +
        '</div>' +
        '<div class="palette-list">' + renderPaletteListHtml(cmds, modal.activeIndex) + '</div>' +
      '</div>';
    return;
  }

  if (modal.type === 'approve') {
    const t = modal.taskId ? taskBy(modal.taskId) : null;
    const runner = t ? t.runner : modal.taskData.runner;
    const label = runnerLabel(runner);
    const attachments = t ? t.attachments : modal.taskData.attachments;
    const srcId = t ? t.sourceVersionId : modal.taskData.sourceVersionId;
    const selectedSrc = srcId ? state.versions.find(v => v.id === srcId) : null;
    const prior = t ? versionsForTask(t.id).at(-1) : null;
    const cancelLabel = modal.kind === 'create-and-run' ? '返回修改' : '取消';

    root.innerHTML =
      '<div class="modal-card" role="alertdialog" aria-modal="true" aria-labelledby="approve-title">' +
        '<div class="modal-head">' +
          '<h2 id="approve-title">确认外发资料并运行</h2>' +
          btn('cancelApprove', iconHtml('x'), '', 'icon-btn', 'aria-label="关闭"') +
        '</div>' +
        '<p class="conn-next">即将把本单任务标题、交付要求和以下选定资料发送给 <strong>' + e(label) + '</strong> 对应的模型服务：</p>' +
        '<div class="brief-disclosure">' +
          '<ul class="approve-list">' +
            '<li>接收工具：<strong>' + e(label) + '</strong></li>' +
            (attachments?.length ? '<li>参考文件：' + e(attachments.map(a => a.name).join('、')) + '</li>' : '<li>参考文件：无</li>') +
            (selectedSrc ? '<li>指定交接来源 V' + selectedSrc.number + '：' + e(selectedSrc.files.map(f => f.name).join('、')) + '</li>' : '') +
            (prior?.decision === 'revise' ? '<li>上次退回版本 V' + prior.number + ' 与返工备注：' + e(prior.note || '') + '</li>' : '') +
          '</ul>' +
        '</div>' +
        '<div class="modal-actions">' +
          btn('cancelApprove', cancelLabel, '', 'btn') +
          btn('confirmApprove', iconHtml('play') + '<span>确认外发并运行</span>', '', 'btn btn-primary') +
        '</div>' +
      '</div>';
    return;
  }

  if (modal.type === 'task') {
    const pVersions = [...state.versions].reverse().filter(v => taskBy(v.taskId)?.projectId === project);
    const pinnedV = modal.sourceVersionId ? state.versions.find(v => v.id === modal.sourceVersionId) : null;
    const pinnedTask = pinnedV ? taskBy(pinnedV.taskId) : null;
    const opts = state.connections.map(c => {
      const ready = ['verified', 'connected'].includes(c.state);
      const hint = c.id === 'demo' ? '免登录 · 本地固定样例' : ready ? '已就绪' : '未就绪（需在连接页检查）';
      return '<option value="' + e(c.id) + '" ' + (ready ? '' : 'disabled') + ' ' + (c.id === (modal.runner || 'demo') ? 'selected' : '') + '>' + e(c.label) + ' · ' + hint + '</option>';
    }).join('');
    const savedFiles = modal.savedAttachments || [];

    root.innerHTML =
      '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="compose-title">' +
        '<div class="modal-head">' +
          '<h2 id="compose-title">' + (pinnedV ? '基于选定版本创建下一棒' : '发起新任务') + '</h2>' +
          btn('closeModal', iconHtml('x'), '', 'icon-btn', 'aria-label="关闭"') +
        '</div>' +
        '<div id="pinned-source-banner" class="pinned-source-box"' + (pinnedV ? '' : ' hidden') + '>' +
          (pinnedV ? '<span>已指定交接来源：<strong>「' + e(pinnedTask?.title || '任务') + '」V' + pinnedV.number + '</strong></span>' : '') +
        '</div>' +
        '<form data-form="task" class="task-form-body">' +
          '<label class="field"><span class="field-label">任务标题</span><input name="title" required maxlength="200" value="' + e(modal.title || '') + '" placeholder="例如：基于参考简报制作活动海报结构"></label>' +
          '<label class="field"><span class="field-label">交付要求</span><textarea name="brief" required maxlength="20000" rows="4" placeholder="说明想要的成果类型、受众，以及不能改动的部分">' + e(modal.brief || '') + '</textarea></label>' +
          '<div class="form-grid-2">' +
            '<label class="field"><span class="field-label">执行工具</span><select name="runner">' + opts + '</select></label>' +
            '<label class="field"><span class="field-label">交接来源版本</span>' +
              '<select name="sourceVersionId">' +
                '<option value="">不关联上游版本</option>' +
                pVersions.map(v => {
                  const vt = taskBy(v.taskId);
                  const st = v.decision === 'accept' ? '已验收' : v.decision === 'revise' ? '已退回' : '待验收';
                  return '<option value="' + e(v.id) + '" ' + (v.id === modal.sourceVersionId ? 'selected' : '') + '>' + e(vt?.title || '') + ' · V' + v.number + '（' + st + '）</option>';
                }).join('') +
              '</select>' +
            '</label>' +
          '</div>' +
          (savedFiles.length
            ? '<div class="field"><span class="field-label">已保留的参考附件</span><div class="attachment-chips">' +
                savedFiles.map((a, idx) => '<button type="button" class="attachment-chip" data-act="removeSavedAttachment" data-value="' + idx + '" title="点击移除 ' + e(a.name) + '">' + iconHtml('paperclip') + '<span>' + e(a.name) + '</span>' + iconHtml('x') + '</button>').join('') +
              '</div></div>'
            : '') +
          '<label class="field">' +
            '<span class="field-label">参考附件（可选，最多 4 个，单个不超过 2 MB）</span>' +
            '<input name="attachments" type="file" multiple accept=".png,.jpg,.jpeg,.webp,.md,.txt,.pdf">' +
          '</label>' +
          '<span class="field-hint">真实 CLI 运行前会弹窗列出所有外发文件供您确认；「本地示例」仅本地生成样例，不外发数据。</span>' +
          '<div class="modal-actions">' +
            btn('closeModal', '取消', '', 'btn btn-ghost') +
            '<button type="submit" value="draft" class="btn">只保存草稿</button>' +
            '<button type="submit" value="run" class="btn btn-primary">保存并运行</button>' +
          '</div>' +
        '</form>' +
      '</div>';
  }
}

/* ---------- Render & Polling Loop ---------- */
function draw() {
  if (!state) return;
  dirty = false;
  ensureSelectionIntegrity();
  renderRail();

  let html = '';
  if (page === 'connections') html = renderConnectionsView();
  else if (page === 'inbox') html = renderInboxView();
  else html = renderProjectsView();

  q('#view').innerHTML = html;
  renderModal();
  hydrateDocuments();
  scheduleOfficeAnimation();

  if (focusSelector) {
    q(focusSelector)?.focus();
    focusSelector = '';
  }
}

function isEditingSafeGuard() {
  return Boolean(modal || reviseOpenFor || addingProject || dirty || q('form :focus, dialog :focus'));
}

async function update(mode = true) {
  const next = await api('state');
  const changed = JSON.stringify(next) !== JSON.stringify(state);
  state = next;

  for (const t of state.tasks) {
    const tVersions = state.versions.filter(v => v.taskId === t.id);
    const latestId = tVersions.at(-1)?.id || '';
    const prevLatestId = prevLatestByTask.get(t.id) || '';
    if (latestId && prevLatestId !== latestId && t.id === selectedTaskId && prevLatestByTask.size > 0) {
      selectedVersion = latestId;
    }
    prevLatestByTask.set(t.id, latestId);
  }

  ensureSelectionIntegrity();

  if (mode === true || (mode === 'poll' && changed && !isEditingSafeGuard())) {
    draw();
  }
  schedulePoll();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (!state?.runs?.some(r => r.state === 'running')) return;
  pollTimer = setTimeout(async () => {
    if (busy || isEditingSafeGuard()) return schedulePoll();
    try {
      await update('poll');
    } catch (err) {
      msg(err.message);
    }
  }, 850);
}

async function act(fn) {
  if (busy) return;
  busy = true;
  msg('正在处理…');
  try {
    await fn();
    await update(true);
    msg('');
  } catch (err) {
    msg(err.message);
  } finally {
    busy = false;
    schedulePoll();
  }
}

function openTaskModal(sourceVersionId = '') {
  lastFocusedBeforeModal = document.activeElement;
  modal = {
    type: 'task',
    sourceVersionId: sourceVersionId || '',
    title: '',
    brief: '',
    runner: 'demo',
    savedAttachments: [],
  };
  renderModal();
  q('form[data-form=task] input[name=title]')?.focus();
}

function restoreTaskDraftFromApprove() {
  if (modal?.type === 'approve' && modal.kind === 'create-and-run') {
    const d = modal.taskData;
    modal = {
      type: 'task',
      title: d.title,
      brief: d.brief,
      runner: d.runner,
      sourceVersionId: d.sourceVersionId || '',
      savedAttachments: d.attachments || [],
    };
    renderModal();
    q('form[data-form=task] input[name=title]')?.focus();
    return true;
  }
  return false;
}

function closeModal() {
  modal = null;
  dirty = false;
  renderModal();
  if (lastFocusedBeforeModal && lastFocusedBeforeModal !== document.body && lastFocusedBeforeModal.isConnected && typeof lastFocusedBeforeModal.focus === 'function') {
    lastFocusedBeforeModal.focus();
  } else {
    q('.nav-item[aria-current="page"]')?.focus();
  }
  lastFocusedBeforeModal = null;
}

async function runDemoAction() {
  await act(async () => {
    const d = await api('demo', {});
    project = d.id;
    selectedTaskId = '';
    selectedVersion = '';
    page = 'projects';
    modal = null;
  });
}

const to64 = f => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const lower = f.name.toLowerCase();
    const mime = lower.endsWith('.md')
      ? 'text/markdown'
      : lower.endsWith('.txt')
        ? 'text/plain'
        : lower.endsWith('.pdf')
          ? 'application/pdf'
          : (f.type || 'application/octet-stream');
    resolve({ name: f.name, mime, data: String(reader.result).split(',')[1] });
  };
  reader.onerror = reject;
  reader.readAsDataURL(f);
});

/* ---------- Event Listeners ---------- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]');
  if (!b || !state) return;
  const a = b.dataset.act;
  const v = b.dataset.value || '';

  if (a === 'clearNotice') { msg(''); return; }
  if (a === 'openNav') { mobileNavOpen = true; draw(); return; }
  if (a === 'closeNav') { mobileNavOpen = false; draw(); return; }
  if (a === 'closeModal') { closeModal(); return; }
  if (a === 'cancelApprove') {
    if (!restoreTaskDraftFromApprove()) closeModal();
    return;
  }

  if (a === 'removeSavedAttachment' && modal?.type === 'task') {
    const idx = Number(v);
    if (Array.isArray(modal.savedAttachments) && idx >= 0 && idx < modal.savedAttachments.length) {
      const formEl = q('form[data-form="task"]');
      if (formEl) {
        modal.title = formEl.elements.title?.value || '';
        modal.brief = formEl.elements.brief?.value || '';
        modal.runner = formEl.elements.runner?.value || 'demo';
        modal.sourceVersionId = formEl.elements.sourceVersionId?.value || '';
      }
      modal.savedAttachments.splice(idx, 1);
      renderModal();
    }
    return;
  }

  if (a === 'tab') {
    page = v;
    reviseOpenFor = '';
    mobileNavOpen = false;
    draw();
    return;
  }
  if (a === 'project') {
    project = v;
    selectedTaskId = '';
    selectedVersion = '';
    reviseOpenFor = '';
    page = 'projects';
    mobileNavOpen = false;
    draw();
    return;
  }
  if (a === 'selectTask') {
    selectedTaskId = v;
    selectedVersion = latestVersionForTask(v)?.id || '';
    reviseOpenFor = '';
    draw();
    return;
  }
  if (a === 'version') {
    selectedVersion = v;
    reviseOpenFor = '';
    draw();
    return;
  }
  if (a === 'jumpVersion') {
    const ver = state.versions.find(x => x.id === v);
    const t = ver ? taskBy(ver.taskId) : null;
    if (!ver || !t) return;
    project = t.projectId;
    selectedTaskId = t.id;
    selectedVersion = ver.id;
    page = 'projects';
    reviseOpenFor = '';
    draw();
    return;
  }
  if (a === 'jumpTask') {
    const t = taskBy(v);
    if (!t) return;
    project = t.projectId;
    selectedTaskId = t.id;
    selectedVersion = latestVersionForTask(t.id)?.id || '';
    page = 'projects';
    reviseOpenFor = '';
    draw();
    return;
  }
  if (a === 'selectFile') {
    const verId = b.dataset.version;
    if (verId) {
      selectedFileByVersion[verId] = Number(v);
      draw();
    }
    return;
  }
  if (a === 'toggleRaw') {
    if (rawSourceUrls.has(v)) rawSourceUrls.delete(v);
    else rawSourceUrls.add(v);
    draw();
    return;
  }
  if (a === 'lightbox') {
    const url = b.dataset.url || '';
    if (!isSafeFileUrl(url)) return;
    lastFocusedBeforeModal = document.activeElement;
    modal = { type: 'lightbox', url, name: b.dataset.name || '图片预览' };
    focusSelector = '#modal-root [data-act=closeModal]';
    renderModal();
    if (focusSelector) { q(focusSelector)?.focus(); focusSelector = ''; }
    return;
  }
  if (a === 'palette') {
    lastFocusedBeforeModal = document.activeElement;
    modal = { type: 'palette', query: '', activeIndex: 0 };
    focusSelector = '#palette-input';
    renderModal();
    if (focusSelector) { q(focusSelector)?.focus(); focusSelector = ''; }
    return;
  }
  if (a === 'runPalette') {
    const cmd = getPaletteCommands(modal?.query || '').find(c => c.id === v);
    closeModal();
    if (cmd) cmd.act();
    return;
  }
  if (a === 'addProject') {
    addingProject = !addingProject;
    focusSelector = addingProject ? 'form[data-form=project] input[name=name]' : '';
    draw();
    return;
  }
  if (a === 'cancelAddProject') {
    addingProject = false;
    draw();
    return;
  }
  if (a === 'toggleOffice') {
    officeOpen = !officeOpen;
    draw();
    return;
  }
  if (a === 'toggleLogs') {
    logsOpen = !logsOpen;
    draw();
    return;
  }
  if (a === 'inboxFilter') {
    inboxFilter = v;
    reviseOpenFor = '';
    draw();
    return;
  }
  if (a === 'selectInbox') {
    inboxSelectedKey = v;
    reviseOpenFor = '';
    draw();
    return;
  }
  if (a === 'openCompose') {
    openTaskModal('');
    return;
  }
  if (a === 'handoff') {
    const ver = state.versions.find(x => x.id === v);
    const t = ver ? taskBy(ver.taskId) : null;
    if (!ver || !t) return;
    project = t.projectId;
    selectedTaskId = t.id;
    selectedVersion = ver.id;
    page = 'projects';
    openTaskModal(ver.id);
    return;
  }
  if (a === 'toggleRevise') {
    reviseOpenFor = reviseOpenFor === v ? '' : v;
    focusSelector = reviseOpenFor ? 'form[data-form=decision] textarea[name=note]' : '';
    draw();
    return;
  }
  if (a === 'cancelRevise') {
    reviseOpenFor = '';
    dirty = false;
    draw();
    return;
  }
  if (a === 'acceptVersion') {
    act(async () => {
      await api('decision', { versionId: v, decision: 'accept', note: '' });
      reviseOpenFor = '';
    });
    return;
  }
  if (a === 'run') {
    const t = taskBy(v);
    if (!t) return;
    if (!runnerIsDemo(t.runner)) {
      lastFocusedBeforeModal = document.activeElement;
      modal = { type: 'approve', kind: 'run-existing', taskId: t.id };
      focusSelector = '#modal-root [data-act=confirmApprove]';
      renderModal();
      if (focusSelector) { q(focusSelector)?.focus(); focusSelector = ''; }
      return;
    }
    act(() => api('run', { taskId: t.id, approved: true }));
    return;
  }
  if (a === 'confirmApprove') {
    const currentModal = modal;
    if (!currentModal || currentModal.type !== 'approve') return;
    if (currentModal.kind === 'run-existing') {
      modal = null;
      act(() => api('run', { taskId: currentModal.taskId, approved: true }));
    } else if (currentModal.kind === 'create-and-run') {
      const payload = currentModal.taskData;
      modal = null;
      act(async () => {
        const created = await api('task', payload);
        selectedTaskId = created.id;
        selectedVersion = '';
        try {
          await api('run', { taskId: created.id, approved: true });
        } catch (err) {
          await update(true);
          throw Error('任务已保存。' + err.message);
        }
      });
    }
    return;
  }
  if (a === 'cancel') {
    act(() => api('cancel', { runId: v }));
    return;
  }
  if (a === 'demo') {
    runDemoAction();
    return;
  }
  if (a === 'probe') {
    act(() => api('probe', { id: v }));
    return;
  }
  if (a === 'viewer') {
    act(() => api('viewers', { enabled: !state.viewers }));
  }
});

document.addEventListener('click', ev => {
  if (ev.target.id === 'modal-root') {
    if (!restoreTaskDraftFromApprove()) closeModal();
  }
});

document.addEventListener('change', ev => {
  if (ev.target.name === 'sourceVersionId' && ev.target.closest('form[data-form="task"]')) {
    if (modal?.type === 'task') {
      modal.sourceVersionId = ev.target.value;
    }
    syncPinnedSourceBanner(ev.target.value);
  }
});

document.addEventListener('input', ev => {
  if (ev.target.id === 'palette-input' && modal?.type === 'palette') {
    modal.query = ev.target.value;
    modal.activeIndex = 0;
    const listEl = q('.palette-list');
    if (listEl) {
      listEl.innerHTML = renderPaletteListHtml(getPaletteCommands(modal.query), 0);
    }
    return;
  }
  if (ev.target.closest('form')) {
    dirty = true;
  }
});

document.addEventListener('submit', ev => {
  const form = ev.target;
  if (!form.dataset?.form) return;
  ev.preventDefault();
  const kind = form.dataset.form;
  const f = new FormData(form);
  const submitVal = ev.submitter?.value || '';

  if (kind === 'project') {
    act(async () => {
      const res = await api('project', { name: f.get('name') });
      project = res.id;
      selectedTaskId = '';
      selectedVersion = '';
      addingProject = false;
      page = 'projects';
    });
    return;
  }

  if (kind === 'decision') {
    act(async () => {
      await api('decision', { versionId: form.dataset.id, decision: submitVal || 'revise', note: f.get('note') });
      reviseOpenFor = '';
    });
    return;
  }

  if (kind === 'task') {
    const newFiles = f.getAll('attachments').filter(x => x && x.name);
    const saved = modal?.type === 'task' ? (modal.savedAttachments || []) : [];
    if (saved.length + newFiles.length > 4 || newFiles.some(x => x.size > 2 * 1024 * 1024)) {
      msg('最多附 4 个文件，每个不超过 2 MB');
      return;
    }
    const runner = String(f.get('runner') || 'demo');
    const sourceVersionId = String(f.get('sourceVersionId') || '');
    const title = String(f.get('title') || '');
    const brief = String(f.get('brief') || '');

    Promise.all(newFiles.map(to64)).then(encodedNew => {
      const attachments = [...saved, ...encodedNew];
      const payload = { projectId: project, title, brief, runner, attachments };
      if (sourceVersionId) payload.sourceVersionId = sourceVersionId;

      if (submitVal === 'run' && !runnerIsDemo(runner)) {
        modal = { type: 'approve', kind: 'create-and-run', taskData: payload };
        focusSelector = '#modal-root [data-act=confirmApprove]';
        renderModal();
        if (focusSelector) { q(focusSelector)?.focus(); focusSelector = ''; }
        return;
      }

      modal = null;
      act(async () => {
        const created = await api('task', payload);
        selectedTaskId = created.id;
        selectedVersion = '';
        if (submitVal === 'run') {
          try {
            await api('run', { taskId: created.id, approved: true });
          } catch (err) {
            await update(true);
            throw Error('任务已保存。' + err.message);
          }
        }
      });
    }).catch(err => msg(err.message || '附件读取失败'));
  }
});

document.addEventListener('keydown', ev => {
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
    ev.preventDefault();
    if (modal?.type === 'palette') {
      closeModal();
    } else {
      lastFocusedBeforeModal = document.activeElement;
      modal = { type: 'palette', query: '', activeIndex: 0 };
      focusSelector = '#palette-input';
      renderModal();
      if (focusSelector) { q(focusSelector)?.focus(); focusSelector = ''; }
    }
    return;
  }

  if (ev.key === 'Escape') {
    if (modal) {
      ev.preventDefault();
      if (!restoreTaskDraftFromApprove()) closeModal();
      return;
    }
    if (reviseOpenFor) {
      ev.preventDefault();
      reviseOpenFor = '';
      dirty = false;
      draw();
      return;
    }
    if (addingProject) {
      ev.preventDefault();
      addingProject = false;
      draw();
      return;
    }
    if (logsOpen) {
      ev.preventDefault();
      logsOpen = false;
      focusSelector = 'button[data-act="toggleLogs"]';
      draw();
      return;
    }
    if (mobileNavOpen) {
      ev.preventDefault();
      mobileNavOpen = false;
      draw();
    }
    return;
  }

  if (modal?.type === 'palette') {
    const cmds = getPaletteCommands(modal.query);
    if (!cmds.length) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      modal.activeIndex = (modal.activeIndex + 1) % cmds.length;
      const items = qa('.palette-item');
      items.forEach((el, idx) => el.classList.toggle('active', idx === modal.activeIndex));
      items[modal.activeIndex]?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      modal.activeIndex = (modal.activeIndex - 1 + cmds.length) % cmds.length;
      const items = qa('.palette-item');
      items.forEach((el, idx) => el.classList.toggle('active', idx === modal.activeIndex));
      items[modal.activeIndex]?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const chosen = cmds[modal.activeIndex];
      closeModal();
      if (chosen) chosen.act();
      return;
    }
  }

  const inField = ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName);
  if (inField || modal || ev.metaKey || ev.ctrlKey || ev.altKey) return;

  if (page === 'projects' && project) {
    if (ev.key.toLowerCase() === 'n') {
      ev.preventDefault();
      openTaskModal('');
      return;
    }
    if (ev.key.toLowerCase() === 'l') {
      ev.preventDefault();
      logsOpen = !logsOpen;
      draw();
      return;
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const rows = qa('.task-row');
      if (!rows.length) return;
      ev.preventDefault();
      const cur = rows.findIndex(r => r.dataset.value === selectedTaskId);
      const nextIdx = ev.key === 'ArrowDown'
        ? Math.min(rows.length - 1, cur + 1)
        : Math.max(0, cur - 1);
      const nextId = rows[nextIdx]?.dataset.value;
      if (nextId && nextId !== selectedTaskId) {
        selectedTaskId = nextId;
        selectedVersion = latestVersionForTask(nextId)?.id || '';
        reviseOpenFor = '';
        draw();
        const row = q('.task-row.selected');
        row?.focus();
        row?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
  }

  if (page === 'inbox' && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
    const rows = qa('.inbox-row');
    if (!rows.length) return;
    ev.preventDefault();
    const cur = rows.findIndex(r => r.dataset.value === inboxSelectedKey);
    const nextIdx = ev.key === 'ArrowDown'
      ? Math.min(rows.length - 1, cur + 1)
      : Math.max(0, cur - 1);
    inboxSelectedKey = rows[nextIdx]?.dataset.value || inboxSelectedKey;
    reviseOpenFor = '';
    draw();
    const row = q('.inbox-row.selected');
    row?.focus();
    row?.scrollIntoView({ block: 'nearest' });
  }
});

update(true).catch(err => msg(err.message));
