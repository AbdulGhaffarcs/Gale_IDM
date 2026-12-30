'use strict';

const state = {
  downloads: [],
  category: '__all',
  search: '',
  selected: new Set(),
  sortKey: 'addedAt',
  sortDir: 'desc',
};

const el = (id) => document.getElementById(id);
const tableBody = el('table-body');
const emptyState = el('empty-state');
const popupState = {
  dismissed: true,
  minimized: false,

};

function fmtBytes(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i += 1; } while (n >= 1024 && i < units.length - 1);
  return `${n.toFixed(n < 10 ? 1 : 0)} ${units[i]}`;
}

function fmtSpeed(bps) {
  if (!bps || bps <= 0) return '—';
  return `${fmtBytes(bps)}/s`;
}

function timeLeftSeconds(d) {
  if (d.status !== 'downloading' || !d.speed || !d.totalSize) return null;
  const remaining = d.totalSize - d.bytesDownloaded;
  const secs = remaining / d.speed;
  return Number.isFinite(secs) && secs >= 0 ? secs : null;
}

function fmtTimeLeft(d) {
  if (d.isStreaming && d._etaStr && d.status === 'downloading') return d._etaStr;
  const secs = timeLeftSeconds(d);
  if (secs == null) return '—';
  if (secs < 60) return `${Math.ceil(secs)}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ${Math.ceil(secs % 60)}s`;
  return `${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m`;
}

function fmtRelative(ts) {
  if (!ts) return '—';
  const diffMs = Date.now() - ts;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

const CATEGORY_META = {
  Images: { label: 'Image', color: '#5eb2d1', icon: '<path fill="currentColor" d="M5 5h14a1 1 0 011 1v12a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zm2 12l4-5 3 3.5L17 10l3 7H7z"/>' },
  Music: { label: 'Music', color: '#f28cb0', icon: '<path fill="currentColor" d="M9 18a3 3 0 11-2-2.83V4l10-2v11.17A3 3 0 1115 16V6l-6 1.2z"/>' },
  Video: { label: 'Video', color: '#b48af0', icon: '<path fill="currentColor" d="M4 6a1 1 0 011-1h9a1 1 0 011 1v12a1 1 0 01-1 1H5a1 1 0 01-1-1V6zm12 3.5l5-3v11l-5-3v-5z"/>' },
  Programs: { label: 'Program', color: '#7fd88f', icon: '<path fill="currentColor" d="M5 5h5v5H5V5zm9 0h5v5h-5V5zM5 14h5v5H5v-5zm9 0h5v5h-5v-5z"/>' },
  Documents: { label: 'Document', color: '#eec168', icon: '<path fill="currentColor" d="M6 2h8l4 4v16H6V2zm7 1.5V7h3.5L13 3.5z"/>' },
  Compressed: { label: 'Archive', color: '#d1a5f0', icon: '<path fill="currentColor" d="M12 2a2 2 0 012 2v1h-4V4a2 2 0 012-2zm-2 5h4v2h-4V7zm0 4h4v2h-4v-2zM6 13h12v7a2 2 0 01-2 2H8a2 2 0 01-2-2v-7z"/>' },
  Other: { label: 'Other', color: '#8a8f9c', icon: '<path fill="currentColor" d="M12 2l9 5v10l-9 5-9-5V7l9-5zm0 2.3L5 8v8l7 3.7 7-3.7V8l-7-3.7z"/>' },
};

function categoryMeta(cat) {
  return CATEGORY_META[cat] || CATEGORY_META.Other;
}

function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function matchesCategory(d, cat) {
  if (cat === '__all') return true;
  if (cat === '__finished') return d.status === 'completed';
  if (cat === '__error') return d.status === 'error';
  if (cat === '__unfinished') return !['completed','error'].includes(d.status);
  return d.category === cat;
}

function updateCounts() {
  const counts = { __all: state.downloads.length, __finished: 0, __unfinished: 0, __error: 0 };
  for (const d of state.downloads) {
    if (d.status === 'completed') counts.__finished += 1;
    else if (d.status === 'error') counts.__error += 1;
    else counts.__unfinished += 1;
    counts[d.category] = (counts[d.category] || 0) + 1;
  }
  document.querySelectorAll('.nav-count').forEach((elm) => {
    const key = elm.dataset.count;
    elm.textContent = counts[key] || 0;
  });

  el('dash-finished').textContent = counts.__finished;
}

function updateStatusBar() {
  const active = state.downloads.filter((d) => d.status === 'downloading').length;
  const queued = state.downloads.filter((d) => d.status === 'queued').length;
  const totalSpeed = state.downloads.reduce((s, d) => s + (d.status === 'downloading' ? d.speed : 0), 0);
  const speedText = fmtSpeed(totalSpeed) === '—' ? '0 KB/s' : fmtSpeed(totalSpeed);
  el('summary').textContent = `${tableBody.rows.length} of ${state.downloads.length} downloads · ${state.selected.size} selected`;
  currentSpeed = totalSpeed;
  el('dash-active').textContent = active;
  el('dash-queued').textContent = queued;
  el('dash-speed').textContent = speedText;
}

function sortValue(d, key) {
  if (key === 'totalSize' && d.isStreaming) return d.fileSize || 0;
  if (key === 'eta') return timeLeftSeconds(d) ?? Infinity;
  if (key === 'speed') return d.status === 'downloading' ? d.speed || 0 : -1;
  if (key === 'filename') return (d.filename || '').toLowerCase();
  if (key === 'status') return d.status || '';
  return d[key] ?? 0;
}

function sortDownloads(list) {
  const { sortKey, sortDir } = state;
  const mult = sortDir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    const av = sortValue(a, sortKey);
    const bv = sortValue(b, sortKey);
    if (av < bv) return -1 * mult;
    if (av > bv) return 1 * mult;
    return 0;
  });
}

function statusText(status, pct) {
  if (status === 'downloading') return `Downloading ${pct}%`;
  if (status === 'paused') return `Paused ${pct}%`;
  if (status === 'probing') return 'Resolving…';
  if (status === 'queued') return 'Queued';
  if (status === 'completed') return 'Completed';
  if (status === 'error') return 'Error';
  return status;
}

function progressPercent(d) {
  return d.totalSize
    ? Math.min(100, Math.round((d.bytesDownloaded / d.totalSize) * 100))
    : (d.status === 'completed' ? 100 : 0);
}

function statusLabel(d, pct = progressPercent(d)) {
  return d._merging && d.status === 'downloading' ? 'Merging…' : statusText(d.status, pct);
}

function errorSummary(error) {
  if (/macos OAuth token|only works when logged-in|sign in|login required/i.test(error)) return 'Sign in and add again with browser cookies';
  return String(error || '')
    .replace(/^yt-dlp error:\s*/i, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)[0] || 'Download failed';
}

function isPopupActiveStatus(status) {
  return ['probing', 'queued', 'downloading', 'paused', 'error'].includes(status);
}

function shouldShowInPopup(d) {
  if (isPopupActiveStatus(d.status)) return true;
  return d.status === 'completed' && d.completedAt && Date.now() - d.completedAt < 12000;
}

function popupActionButtons(d) {
  if (d.status === 'downloading' || d.status === 'queued') {
    return `<button class="popup-icon-btn" data-popup-action="pause" data-id="${d.id}" title="Pause">
      <svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>
    </button>`;
  }
  if (d.status === 'paused' || d.status === 'error') {
    return `<button class="popup-icon-btn" data-popup-action="resume" data-id="${d.id}" title="Resume">
      <svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>
    </button>`;
  }
  if (d.status === 'completed') {
    return `<button class="popup-icon-btn" data-popup-action="show" data-id="${d.id}" title="Show in folder">
      <svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M3 6a2 2 0 012-2h5l2 2h7a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V6z"/></svg>
    </button>`;
  }
  return '';
}

function rowActionButtons(d) {
  if (d.status === 'downloading' || d.status === 'queued') {
    return `<button class="row-action-btn" data-row-action="pause" data-id="${d.id}" title="Pause">
      <svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>
    </button>`;
  }
  if (d.status === 'paused' || d.status === 'error') {
    return `<button class="row-action-btn" data-row-action="resume" data-id="${d.id}" title="Resume">
      <svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>
    </button>`;
  }
  if (d.status === 'completed') {
    return `
      <button class="row-action-btn" data-row-action="open" data-id="${d.id}" title="Open">
        <svg viewBox="0 0 24 24" width="13" height="13"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M8 5h8l3 3v11H8V5zm7 0v4h4"/></svg>
      </button>
      <button class="row-action-btn" data-row-action="show" data-id="${d.id}" title="Show in folder">
        <svg viewBox="0 0 24 24" width="13" height="13"><path fill="currentColor" d="M3 6a2 2 0 012-2h5l2 2h7a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V6z"/></svg>
      </button>
    `;
  }
  return '<span class="row-action-empty">—</span>';
}

async function runDownloadAction(action, id) {
  if (action === 'details') {
    const d = state.downloads.find(item => item.id === id);
    if (!d) return;
    const fields = { File: d.filename, Status: statusLabel(d), Error: d.error, Source: d.url,
      Folder: d.dir, Added: new Date(d.addedAt).toLocaleString() };
    const list = el('details').querySelector('dl');
    list.replaceChildren();
    for (const [label, value] of Object.entries(fields)) {
      if (!value) continue;
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      description.textContent = value;
      list.append(term, description);
    }
    el('details').showModal();
    return;
  }
  if (action === 'pause') await window.gale.pause(id);
  if (action === 'resume') await window.gale.resume(id);
  if (action === 'show') await window.gale.showInFolder(id);
  if (action === 'open') await window.gale.openFile(id);
  refresh();
}

function renderDownloadPopup() {
  const popup = el('download-popup');
  const body = el('download-popup-body');
  if (!popup || !body) return;


  const items = state.downloads
    .filter(shouldShowInPopup)
    .sort((a, b) => {
      const aActive = a.status === 'downloading' ? 1 : 0;
      const bActive = b.status === 'downloading' ? 1 : 0;
      return bActive - aActive || (b.addedAt || 0) - (a.addedAt || 0);
    })
    .slice(0, 4);
  const activeCount = state.downloads.filter((d) => d.status === 'downloading').length;

  el('activity').disabled = !items.length;
  popup.classList.toggle('hidden', popupState.dismissed || items.length === 0);
  popup.classList.toggle('is-minimized', popupState.minimized);
  el('download-popup-count').textContent = activeCount === 1 ? '1 active' : `${activeCount} active`;
  if (popupState.minimized) return;

  body.innerHTML = items.map((d) => {
    const pct = progressPercent(d);
    const speedText = d.isStreaming && d._speedStr ? d._speedStr : fmtSpeed(d.speed);
    const detail = d.status === 'downloading'
      ? `${speedText} · ${fmtTimeLeft(d)}`
      : statusLabel(d, pct);
    return `
      <div class="download-popup-item">
        <div class="download-popup-item-main">
          <div class="download-popup-name" title="${escapeHtml(d.filename || '')}">${escapeHtml(d.filename || d.title || d.url)}</div>
          <div class="download-popup-detail">${escapeHtml(detail)}</div>
          <div class="download-popup-track"><div class="download-popup-fill status-${d.status}" style="width:${pct}%"></div></div>
        </div>
        <div class="download-popup-item-actions">${popupActionButtons(d)}</div>
      </div>
    `;
  }).join('');

  body.querySelectorAll('[data-popup-action]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const id = e.currentTarget.dataset.id;
      const action = e.currentTarget.dataset.popupAction;
      await runDownloadAction(action, id);
    });
  });
}

let currentSpeed = 0;
const samples = Array(42).fill(0);
function drawSpeed() {
  samples.shift();
  samples.push(currentSpeed);
  const peak = Math.max(1, ...samples);
  const points = samples.map((v, i) => `${i * 168 / 41},${42 - 39 * v / peak}`).join(' L');
  el('graph').setAttribute('d', 'M' + points);
  el('area').setAttribute('d', 'M' + points + ' L168,45 L0,45 Z');
}
drawSpeed();
setInterval(drawSpeed, 1000);

function visibleDownloads() {
  const query = state.search.trim().toLowerCase();
  const status = el('filter').value;
  return state.downloads.filter(d => matchesCategory(d, state.category)
    && (!status || d.status === status)
    && [d.filename, d.title, d.url].some(v => v?.toLowerCase().includes(query)));
}

function render() {
  const filtered = sortDownloads(visibleDownloads());
  const visibleIds = new Set(filtered.map(d => d.id));
  for (const id of state.selected) if (!visibleIds.has(id)) state.selected.delete(id);
  const master = el('select-all');
  master.checked = filtered.length > 0 && state.selected.size === filtered.length;
  master.indeterminate = state.selected.size > 0 && !master.checked;
  master.disabled = !filtered.length;
  const hasDownloads = state.downloads.length > 0;
  emptyState.querySelector('h2').textContent = hasDownloads ? 'No matching downloads' : 'No downloads yet';
  el('empty-action').textContent = hasDownloads ? 'Reset filters' : 'Add a download';
  emptyState.classList.toggle('hidden', filtered.length > 0);
  const focus = document.activeElement;
  const focusedRow = focus.closest('tr')?.dataset.id;
  const action = focus.dataset.rowAction;
  tableBody.innerHTML = '';

  for (const d of filtered) {
    const tr = document.createElement('tr');
    tr.dataset.id = d.id;
    if (state.selected.has(d.id)) tr.classList.add('selected');

    const pct = progressPercent(d);
    const barClass = d.status === 'paused' ? 'paused' : d.status === 'error' ? 'error' : '';
    const showBar = d.status === 'downloading' || d.status === 'paused';
    const statusLabelText = statusLabel(d, pct);
    const speedText = d.isStreaming && d._speedStr ? d._speedStr : fmtSpeed(d.speed);
    const meta = categoryMeta(d.category);
    const statusDetail = d.status === 'error' && d.error
      ? `<div class="status-error-detail" title="${escapeHtml(d.error)}">${escapeHtml(errorSummary(d.error))}</div>`
      : '';

    tr.innerHTML = `
      <td><div class="accent-strip" style="background:${meta.color}"></div><input type="checkbox" class="row-check" ${state.selected.has(d.id) ? 'checked' : ''}/></td>
      <td>
        <div class="file-cell">
          <div class="file-icon-swatch" style="background:${hexToRgba(meta.color, 0.16)};color:${meta.color}"><svg width="19" height="19" viewBox="0 0 24 24">${meta.icon}</svg></div>
          <div style="min-width:0">
            <div class="file-name" title="${escapeHtml(d.filename || '')}">${escapeHtml(d.filename || d.title || d.url)}</div>
            <div class="file-category">${meta.label} · ${escapeHtml(URL.canParse(d.url) ? new URL(d.url).hostname : '')}</div>
          </div>
        </div>
      </td>
      <td class="mono">${fmtBytes(d.isStreaming ? d.fileSize : d.totalSize)}</td>
      <td>
        <div class="status-cell">
          <span class="status-badge status-${d.status}">${statusLabelText}</span>
          ${statusDetail}
          ${showBar ? `<div class="status-bar-track"><div class="status-bar-fill ${barClass}" style="width:${pct}%"></div></div>` : ''}
        </div>
      </td>
      <td class="mono">${d.status === 'downloading' ? speedText : '—'}</td>
      <td class="mono">${fmtTimeLeft(d)}</td>
      <td class="mono">${fmtRelative(d.addedAt)}</td>
      <td><div class="row-actions">${rowActionButtons(d)}<button class="row-action-btn info" title="Download details" data-row-action="details" data-id="${d.id}">ⓘ</button></div></td>
    `;

    tr.addEventListener('click', (e) => {
      if (e.target.classList.contains('row-check')) return;
      toggleSelect(d.id, e.shiftKey || e.metaKey || e.ctrlKey);
    });
    tr.querySelectorAll('[data-row-action]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await runDownloadAction(e.currentTarget.dataset.rowAction, e.currentTarget.dataset.id);
      });
    });
    tr.querySelector('.row-check').addEventListener('change', () => toggleSelect(d.id, true));
    if (d.status === 'error' && d.error) tr.title = d.error;
    if (d.status === 'completed') {
      tr.addEventListener('dblclick', () => window.gale.openFile(d.id));
    }

    tableBody.appendChild(tr);
    if (focusedRow === d.id) {
      tr.querySelector(action ? `[data-row-action="${action}"]` : '.row-check')?.focus({ preventScroll: true });
    }
  }

  updateCounts();
  updateStatusBar();
  updateToolbarState();
  updateSortIndicators();
  renderDownloadPopup();
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML.replaceAll('"', '&quot;');
}

function toggleSelect(id, additive) {
  if (!additive) state.selected.clear();
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  render();
}

function updateToolbarState() {
  const any = state.selected.size > 0;
  const actionable = (...statuses) => state.downloads.some(d =>
    (!any || state.selected.has(d.id)) && statuses.includes(d.status));
  el('btn-resume').disabled = el('btn-start-queue').disabled = !actionable('paused', 'error');
  el('btn-pause').disabled = el('btn-stop-queue').disabled = !actionable('queued', 'downloading');
  el('btn-clear-finished').disabled = !state.downloads.some(d => d.status === 'completed');
  document.querySelector('.control-cluster').classList.toggle('selection', any);
  el('btn-remove').disabled = !any;
}

function updateSortIndicators() {
  document.querySelectorAll('th.sortable').forEach((th) => {
    th.classList.remove('sort-asc', 'sort-desc');
    if (th.dataset.sort === state.sortKey) th.classList.add(state.sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
  });
}

document.querySelectorAll('th.sortable').forEach((th) => {
  th.addEventListener('click', () => {
    const key = th.dataset.sort;
    if (state.sortKey === key) {
      state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.sortKey = key;
      state.sortDir = 'asc';
    }
    render();
  });
});

// ---------- data refresh ----------

async function refresh() {
  state.downloads = await window.gale.listDownloads();
  render();
}

window.gale.onUpdate(() => refresh());
window.gale.onBulkUpdate(() => refresh());
window.gale.onTick((list) => {
  state.downloads = list;
  render();
});

// ---------- sidebar nav ----------

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => setCategory(btn.dataset.cat));
});

document.querySelectorAll('[data-dashboard-cat]').forEach((btn) => {
  btn.addEventListener('click', () => {
    setCategory('__all');
    el('filter').value = btn.dataset.dashboardCat === '__finished' ? 'completed' : btn.dataset.dashboardCat;
    render();
  });
});

el('search').addEventListener('input', (e) => {
  state.search = e.target.value;
  render();
});

function setCategory(cat) {
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.cat === cat));
  document.querySelectorAll('[data-dashboard-cat]').forEach((b) => b.classList.toggle('is-active', b.dataset.dashboardCat === cat));
  el('heading').textContent = document.querySelector('.nav-item.active .nav-label').textContent;
  el('filter').value = '';
  state.category = cat;
  render();
}

// ---------- toolbar actions ----------

el('btn-resume').addEventListener('click', () => {
  for (const id of state.selected) window.gale.resume(id);
});
el('btn-pause').addEventListener('click', () => {
  for (const id of state.selected) window.gale.pause(id);
});
el('btn-remove').addEventListener('click', () => {
  for (const id of state.selected) window.gale.remove(id, false);
  state.selected.clear();
});
el('btn-clear-finished').addEventListener('click', () => window.gale.clearCompleted());

el('btn-start-queue').addEventListener('click', async () => {
  const list = await window.gale.listDownloads();
  for (const d of list) {
    if (d.status === 'paused' || d.status === 'error') window.gale.resume(d.id);
  }
});
el('btn-stop-queue').addEventListener('click', async () => {
  const list = await window.gale.listDownloads();
  for (const d of list) {
    if (d.status === 'downloading' || d.status === 'queued' || d.status === 'probing') window.gale.pause(d.id);
  }
});

// ---------- Add Download modal ----------

let defaultDir = '';
let isStreamingUrlDetected = false;
let isYouTubePlaylistDetected = false;
let detectUrlRequest = 0;
let addRequestInFlight = false;

function isYouTubePlaylistUrl(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    const host = parsed.hostname.toLowerCase();
    const isYouTube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com');
    return isYouTube && Boolean(parsed.searchParams.get('list'));
  } catch (_) {
    return false;
  }
}

async function openAddModal(prefillUrl) {
  const settings = await window.gale.getSettings();
  defaultDir = settings.downloadDir;
  el('add-url').value = prefillUrl || (await window.gale.readClipboard()) || '';
  el('add-browser').value = '';
  el('add-dir').value = defaultDir;
  el('add-segments').value = settings.maxSegments;
  el('add-error').classList.add('hidden');
  el('add-modal').classList.remove('hidden');
  el('add-url').focus();
  await detectUrlType(el('add-url').value);
}

async function detectUrlType(url) {
  const requestId = ++detectUrlRequest;
  const playlistUrl = isYouTubePlaylistUrl(url);
  el('add-login').classList.add('hidden');
  if (!url) {
    isStreamingUrlDetected = false;
    isYouTubePlaylistDetected = false;
    el('add-quality-row').classList.add('hidden');
    el('add-segments-row').classList.remove('hidden');
    el('add-playlist-row').classList.add('hidden');
    return;
  }
  try {
    const streaming = await window.gale.isStreamingUrl(url);
    if (requestId !== detectUrlRequest) return streaming;
    isYouTubePlaylistDetected = playlistUrl;
    isStreamingUrlDetected = streaming || playlistUrl;
    if (isStreamingUrlDetected) {
      el('add-login').classList.remove('hidden');
      el('add-quality-row').classList.remove('hidden');
      el('add-segments-row').classList.add('hidden');
    } else {
      el('add-quality-row').classList.add('hidden');
      el('add-segments-row').classList.remove('hidden');
    }
    el('add-playlist-row').classList.toggle('hidden', !isYouTubePlaylistDetected);
  } catch (_) {
    if (requestId !== detectUrlRequest) return false;
    isStreamingUrlDetected = false;
    isYouTubePlaylistDetected = playlistUrl;
    el('add-quality-row').classList.add('hidden');
    el('add-segments-row').classList.remove('hidden');
    el('add-playlist-row').classList.toggle('hidden', !playlistUrl);
  }
}

function closeAddModal() { el('add-modal').classList.add('hidden'); }

el('btn-add').addEventListener('click', () => openAddModal());
el('add-url').addEventListener('input', (e) => { el('add-browser').value = ''; detectUrlType(e.target.value); });
el('add-cancel').addEventListener('click', closeAddModal);
el('add-browse').addEventListener('click', async () => {
  const dir = await window.gale.chooseDir();
  if (dir) el('add-dir').value = dir;
});
el('add-confirm').addEventListener('click', async () => {
  if (addRequestInFlight) return;
  const url = el('add-url').value.trim();
  const dir = el('add-dir').value.trim() || defaultDir;
  const segments = parseInt(el('add-segments').value, 10) || 8;
  const quality = el('add-quality').value;
  if (!url) {
    el('add-error').textContent = 'Enter a URL first.';
    el('add-error').classList.remove('hidden');
    return;
  }
  addRequestInFlight = true;
  el('add-confirm').disabled = true;
  el('add-error').classList.add('hidden');
  try {
    await detectUrlType(url);
    const opts = { dir, segments };
    if (isStreamingUrlDetected) {
      opts.quality = quality;
      opts.browser = el('add-browser').value;
    }
    await (isYouTubePlaylistDetected && el('add-playlist').checked
      ? await window.gale.addPlaylist(url, opts)
      : await window.gale.addDownload(url, opts));
    closeAddModal();
    refresh();
  } catch (err) {
    el('add-error').textContent = err.message || 'Could not add that URL.';
    el('add-error').classList.remove('hidden');
  } finally {
    addRequestInFlight = false;
    el('add-confirm').disabled = false;
  }
});

// ---------- Settings modal ----------

function renderUpdateStatus(status) {
  if (!status) return;
  el('update-current-version').textContent = status.currentVersion || '';
  el('update-status').textContent = status.message || 'Updates are checked automatically.';
  const checking = status.state === 'checking' || status.state === 'downloading';
  el('check-for-updates').disabled = checking || status.state === 'unavailable';
}

function showPanel(name) {
  document.querySelectorAll('[data-panel]').forEach(button => {
    const current = button.dataset.panel === name;
    button.setAttribute('aria-pressed', String(current));
    el(button.dataset.panel).classList.toggle('hidden', !current);
  });
}
document.querySelectorAll('[data-panel]').forEach(button => {
  button.onclick = () => showPanel(button.dataset.panel);
});

async function openSettingsModal() {
  showPanel('general');
  const s = await window.gale.getSettings();
  el('set-dir').value = s.downloadDir;
  el('set-maxconc').value = s.maxConcurrent;
  el('set-maxseg').value = s.maxSegments;
  el('set-speed').value = s.speedLimitKBs;
  el('set-clipboard').checked = s.clipboardMonitor;
  el('set-token-warning').classList.add('hidden');
  el('set-token').value = await window.gale.getBrowserToken();
  renderUpdateStatus(await window.gale.getUpdateStatus());
  el('settings-modal').classList.remove('hidden');
}
function closeSettingsModal() { el('settings-modal').classList.add('hidden'); }

el('open-settings').addEventListener('click', openSettingsModal);
el('set-cancel').addEventListener('click', closeSettingsModal);
el('open-browser-extension').addEventListener('click', () => window.gale.openBrowserExtensionFolder());
el('set-browse').addEventListener('click', async () => {
  const dir = await window.gale.chooseDir();
  if (dir) el('set-dir').value = dir;
});
el('set-token-copy').addEventListener('click', async () => {
  const tokenInput = el('set-token');
  try {
    await navigator.clipboard.writeText(tokenInput.value);
  } catch (_) {
    tokenInput.select();
    document.execCommand('copy');
  }
  el('set-token-copy').textContent = 'Copied';
  setTimeout(() => { el('set-token-copy').textContent = 'Copy'; }, 1600);
});
el('set-token-regen').addEventListener('click', async () => {
  const ok = window.confirm('This invalidates the current pairing code. Any browser extension paired with the old code will need to be re-paired. Continue?');
  if (!ok) return;
  el('set-token').value = await window.gale.regenerateBrowserToken();
  el('set-token-warning').classList.remove('hidden');
});
el('check-for-updates').addEventListener('click', async () => {
  renderUpdateStatus({ state: 'checking', message: 'Checking for updates…' });
  renderUpdateStatus(await window.gale.checkForUpdates());
});
window.gale.onAppUpdateStatus(renderUpdateStatus);
el('set-save').addEventListener('click', async () => {
  for (const input of document.querySelectorAll('#settings-modal input[type=number]')) {
    input.required = true;
    if (!input.checkValidity()) {
      showPanel('general');
      input.reportValidity();
      return;
    }
  }
  await window.gale.saveSettings({
    downloadDir: el('set-dir').value.trim(),
    maxConcurrent: parseInt(el('set-maxconc').value, 10) || 3,
    maxSegments: parseInt(el('set-maxseg').value, 10) || 8,
    speedLimitKBs: parseInt(el('set-speed').value, 10) || 0,
    clipboardMonitor: el('set-clipboard').checked,
  });
  closeSettingsModal();
});

// ---------- Clipboard detection toast ----------

let lastToastUrl = null;
window.gale.onClipboardDetected((url) => {
  if (url === lastToastUrl) return;
  lastToastUrl = url;
  el('toast-text').textContent = url;
  el('clipboard-toast').classList.remove('hidden');
  el('add-badge').classList.remove('hidden');
});
el('toast-add').addEventListener('click', () => {
  el('clipboard-toast').classList.add('hidden');
  el('add-badge').classList.add('hidden');
  openAddModal(lastToastUrl);
});
el('toast-dismiss').addEventListener('click', () => {
  el('clipboard-toast').classList.add('hidden');
});

// ---------- Update toast listener ----------

window.gale.onAppUpdateToast((data) => {
  if (data.type === 'ready') {
    showUpdateToast('Update ready', data.version, () => {
      // Trigger the quit and install
      window.gale.checkForUpdates().then(() => {
        // The quitAndInstall is handled by main.js
      });
    });
  }
});

// ---------- Update toast ----------

let updateToastAction = null;
function showUpdateToast(message, version, onInstall) {
  el('update-toast-text').textContent = `Gale ${version} is ready — click Install to restart and update.`;
  updateToastAction = onInstall;
  el('update-toast').classList.remove('hidden');
}
function hideUpdateToast() {
  el('update-toast').classList.add('hidden');
  updateToastAction = null;
}
el('update-toast-install').addEventListener('click', () => {
  if (updateToastAction) updateToastAction();
  hideUpdateToast();
});
el('update-toast-dismiss').addEventListener('click', hideUpdateToast);

// ---------- select-all ----------

el('select-all').addEventListener('change', (e) => {
  if (e.target.checked) {
    visibleDownloads()
      .forEach((d) => state.selected.add(d.id));
  } else {
    state.selected.clear();
  }
  render();
});

el('download-popup-close').addEventListener('click', () => {
  popupState.dismissed = true;
  renderDownloadPopup();
});
el('download-popup-minimize').addEventListener('click', () => {
  popupState.minimized = !popupState.minimized;
  el('download-popup-minimize').title = popupState.minimized ? 'Expand' : 'Minimize';
  renderDownloadPopup();
});

el('filter').onchange = render;
el('empty-action').onclick = () => {
  if (!state.downloads.length) return openAddModal();
  el('search').value = state.search = '';
  setCategory('__all');
};
el('activity').onclick = () => {
  popupState.dismissed = !popupState.dismissed;
  popupState.minimized = false;
  renderDownloadPopup();
};
el('integration').onclick = async () => {
  await openSettingsModal();
  showPanel('browser');
};
async function updateReceiver() {
  const listening = await window.gale.receiverReady();
  el('indicator').classList.toggle('ready', listening);
  const message = listening ? 'Receiver ready. Test pairing in your extension settings.' :
    'Receiver unavailable. Quit other Gale instances and restart Gale.';
  el('integration').title = el('receiver-status').textContent = message;
}
updateReceiver();
setInterval(updateReceiver, 5000);
document.addEventListener('keydown', e => {
  if (el('details').open) return;
  if (e.key === 'Escape') {
    closeSettingsModal();
    closeAddModal();
  }
  if (document.querySelector('.modal:not(.hidden)')) return;
  if (e.ctrlKey && e.key === 'f') { e.preventDefault(); el('search').focus(); }
  if (e.ctrlKey && e.key === 'n') { e.preventDefault(); openAddModal(); }
});
setCategory(state.category);
refresh();
setInterval(refresh, 4000); // safety-net poll in case an event was missed
