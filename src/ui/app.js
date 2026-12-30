'use strict';

const $ = (id) => document.getElementById(id);
const api = window.starbishAPI;

const tabsContainer = $('tabs-container');
const omnibox = $('omnibox');
const btnBack = $('btn-back');
const btnForward = $('btn-forward');
const btnReload = $('btn-reload');
const btnBookmark = $('btn-bookmark');
const securityBadge = $('security-badge');
const shieldBadge = $('shield-badge');
const downloadsBadge = $('downloads-badge');
const bookmarksBar = $('bookmarks-bar');
const findBar = $('find-bar');
const findInput = $('find-input');
const findCount = $('find-count');
const panel = $('panel');
const suggestBar = $('suggest-bar');
const chromeEl = $('browser-chrome');

function svgIcon(name, className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className || 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}
function setIcon(useId, name) {
  const use = $(useId);
  if (use) use.setAttribute('href', `#i-${name}`);
}

const tabsMap = new Map();
let activeTabId = null;
let activeTab = null;
let bookmarks = [];
let settings = { shieldEnabled: true, bookmarksBar: true, defaultZoom: 1, homePage: 'starbish://newtab' };
let shield = { totalBlocked: 0, trackersBlocked: 0, adsBlocked: 0, enabled: true, ready: false };
let downloads = [];
let meta = { version: '', electron: '', chrome: '' };
let openPanel = null; // 'shield' | 'downloads' | 'menu' | null

function reportChromeHeight() {
  requestAnimationFrame(() => api.setChromeHeight(chromeEl.offsetHeight));
}
new ResizeObserver(reportChromeHeight).observe(chromeEl);

// ---------------------------------------------------------------- tabs
function createTabElement(tab) {
  if (tabsMap.has(tab.id)) return;
  const el = document.createElement('div');
  el.className = 'tab';
  el.setAttribute('role', 'tab');
  el.setAttribute('aria-selected', 'false');
  el.title = tab.title || '';

  const fav = document.createElement('img');
  fav.className = 'tab-favicon';
  fav.alt = '';
  fav.src = '../../assets/icon-32.png';
  fav.addEventListener('error', () => { fav.src = '../../assets/icon-32.png'; });

  const spinner = document.createElement('span');
  spinner.className = 'tab-spinner hidden';

  const title = document.createElement('span');
  title.className = 'tab-title';
  title.textContent = tab.title || 'Nueva pestaña';

  const pin = document.createElement('span');
  pin.className = 'tab-pin hidden';
  pin.appendChild(svgIcon('pin'));
  pin.title = 'Pestaña fijada';
  const close = document.createElement('button');
  close.className = 'tab-close';
  close.appendChild(svgIcon('x'));
  close.title = 'Cerrar pestaña (Ctrl+W)';
  close.setAttribute('aria-label', 'Cerrar pestaña');
  close.addEventListener('click', (e) => { e.stopPropagation(); api.closeTab(tab.id); });

  el.append(pin, fav, spinner, title, close);
  el.addEventListener('click', () => api.switchTab(tab.id));
  el.addEventListener('auxclick', (e) => { if (e.button === 1) api.closeTab(tab.id); });
  el.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); api.tabContextMenu(tab.id); });
  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/starbish-tab', String(tab.id));
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    const dragId = Number(e.dataTransfer.getData('text/starbish-tab'));
    if (!dragId || dragId === tab.id) return;
    const dragEl = tabsMap.get(dragId)?.el;
    if (!dragEl) return;
    const rect = el.getBoundingClientRect();
    const after = e.clientX > rect.left + rect.width / 2;
    tabsContainer.insertBefore(dragEl, after ? el.nextSibling : el);
  });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    const ids = [...tabsContainer.children].map((child) => {
      for (const [id, item] of tabsMap) if (item.el === child) return id;
      return null;
    }).filter(Boolean);
    api.reorderTabs(ids);
  });

  tabsContainer.appendChild(el);
  tabsMap.set(tab.id, { el, fav, spinner, title, pin });
}

function updateTabElement(tab) {
  if (!tabsMap.has(tab.id)) createTabElement(tab);
  const item = tabsMap.get(tab.id);
  item.title.textContent = tab.title || 'Nueva pestaña';
  item.el.title = `${tab.title || ''}\n${tab.url || ''}`;
  if (tab.favicon) item.fav.src = tab.favicon;
  item.spinner.classList.toggle('hidden', !tab.isLoading);
  item.fav.classList.toggle('hidden', Boolean(tab.isLoading));
  item.el.classList.toggle('active', Boolean(tab.isActive));
  item.el.classList.toggle('pinned', Boolean(tab.pinned));
  item.pin.classList.toggle('hidden', !tab.pinned);
  item.el.setAttribute('aria-selected', String(Boolean(tab.isActive)));
  if (tab.isActive) item.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  if (tab.isActive) {
    activeTabId = tab.id;
    activeTab = tab;
    btnBack.disabled = !tab.canGoBack;
    btnForward.disabled = !tab.canGoForward;
    setIcon('reload-icon', tab.isLoading ? 'stop' : 'reload');
    btnReload.title = tab.isLoading ? 'Detener (Esc)' : 'Recargar (Ctrl+R)';
    if (!omnibox.matches(':focus')) {
      omnibox.value = tab.url === 'starbish://newtab' ? '' : (tab.url || '');
    }
    const states = {
      secure: ['lock', 'Conexión HTTPS segura', 'secure'],
      insecure: ['alert', 'Conexión HTTP no segura', 'insecure'],
      local: ['home', 'Servidor local (HTTP)', 'local'],
      internal: ['shield', 'Página interna de Starbish', 'internal'],
    };
    const [icon, label, cls] = states[tab.security] || states.internal;
    setIcon('security-icon', icon);
    securityBadge.title = label;
    securityBadge.className = cls;
    setIcon('bookmark-icon', tab.bookmarked ? 'star-filled' : 'star');
    btnBookmark.setAttribute('aria-pressed', String(Boolean(tab.bookmarked)));
    btnBookmark.title = tab.bookmarked ? 'Quitar marcador (Ctrl+D)' : 'Guardar marcador (Ctrl+D)';
    btnBookmark.classList.toggle('saved', Boolean(tab.bookmarked));
    btnBookmark.disabled = tab.url === 'starbish://newtab';
    if (openPanel === 'menu' || openPanel === 'shield') renderPanel();
  }
}

// ---------------------------------------------------------------- bookmarks
function renderBookmarks() {
  bookmarksBar.innerHTML = '';
  const show = settings.bookmarksBar && bookmarks.length > 0;
  bookmarksBar.classList.toggle('hidden', !show);
  if (!show) { reportChromeHeight(); return; }
  for (const bm of bookmarks) {
    const btn = document.createElement('button');
    btn.className = 'bookmark';
    btn.append(svgIcon('globe'), el('span', null, bm.title));
    btn.title = `${bm.url}\nClic: abrir · Clic medio: pestaña nueva · Clic derecho: eliminar`;
    btn.addEventListener('click', () => api.openBookmark(bm.url, false));
    btn.addEventListener('auxclick', (e) => { if (e.button === 1) api.openBookmark(bm.url, true); });
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (confirm(`¿Eliminar el marcador "${bm.title}"?`)) api.removeBookmark(bm.url);
    });
    bookmarksBar.appendChild(btn);
  }
  reportChromeHeight();
}

// ---------------------------------------------------------------- panel
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function actionButton(label, onClick, className, icon) {
  const btn = el('button', className || 'panel-btn');
  if (icon) btn.appendChild(svgIcon(icon));
  btn.appendChild(el('span', null, label));
  btn.addEventListener('click', onClick);
  return btn;
}
function panelHead(icon, title, statusText, statusOff) {
  const head = el('div', 'panel-head');
  const badge = el('span', 'panel-head-icon');
  badge.appendChild(svgIcon(icon));
  head.append(badge, el('h3', null, title));
  if (statusText) head.appendChild(el('span', `panel-status${statusOff ? ' off' : ''}`, statusText));
  const close = el('button', 'icon-btn icon-btn-sm');
  close.appendChild(svgIcon('x'));
  close.title = 'Cerrar panel (Esc)';
  close.setAttribute('aria-label', 'Cerrar panel');
  close.addEventListener('click', closePanel);
  head.appendChild(close);
  return head;
}
function menuItem(icon, label, shortcut, onClick, danger) {
  const btn = el('button', `menu-item${danger ? ' danger' : ''}`);
  btn.append(svgIcon(icon), el('span', 'menu-label', label));
  if (shortcut) btn.appendChild(el('kbd', null, shortcut));
  btn.addEventListener('click', onClick);
  return btn;
}
function toggleRow(label, checked, onChange) {
  const row = el('label', 'toggle-row');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.setAttribute('role', 'switch');
  input.addEventListener('change', () => onChange(input.checked));
  const sw = el('span', 'switch');
  sw.append(input, el('span', 'switch-track'));
  row.append(el('span', null, label), sw);
  return row;
}

function renderPanel() {
  syncPanelButtons();
  if (!openPanel) {
    panel.classList.add('hidden');
    panel.innerHTML = '';
    reportChromeHeight();
    return;
  }
  panel.classList.remove('hidden');
  panel.innerHTML = '';

  if (openPanel === 'shield') {
    const status = !shield.ready
      ? 'Cargando listas…'
      : shield.enabled ? 'Protección activa' : 'Protección apagada por ti';
    panel.appendChild(panelHead('shield', 'Escudo', status, !shield.enabled || !shield.ready));
    const stats = el('div', 'stat-row');
    for (const [num, label] of [
      [shield.totalBlocked, 'total'],
      [shield.adsBlocked, 'anuncios'],
      [shield.trackersBlocked, 'rastreo'],
    ]) {
      const card = el('div', 'stat-card');
      card.append(el('strong', null, String(num || 0)), el('span', null, label));
      stats.appendChild(card);
    }
    panel.appendChild(stats);
    panel.appendChild(el('p', 'panel-note',
      'Listas de anuncios y rastreo de Ghostery (EasyList/uBlock), DNS cifrado Mullvad + Quad9, ' +
      'WebRTC sin filtrar tu IP local, cabeceras DNT y Sec-GPC en cada petición.'));
    if (shield.domain) {
      const site = el('div', 'site-shield');
      site.append(
        el('span', 'site-domain', shield.domain),
        el('span', 'site-count', `${shield.siteBlocked || 0} bloqueados en este sitio · ${shield.totalBlocked || 0} en la sesión`),
      );
      panel.appendChild(site);
      panel.appendChild(toggleRow(
        shield.siteAllowed ? 'Escudo pausado en este sitio' : 'Escudo activo en este sitio',
        !shield.siteAllowed,
        async (value) => { shield = await api.shieldSite(!value); renderPanel(); },
      ));
    }
    panel.appendChild(toggleRow('Escudo encendido', shield.enabled, async (value) => {
      shield.enabled = await api.setSetting('shieldEnabled', value);
      settings.shieldEnabled = shield.enabled;
      renderPanel();
    }));
  }

  if (openPanel === 'downloads') {
    panel.appendChild(panelHead('download', 'Descargas'));
    if (!downloads.length) {
      const empty = el('div', 'empty-state');
      empty.append(svgIcon('download'), el('span', null, 'Nada descargado en esta sesión todavía.'));
      panel.appendChild(empty);
    }
    for (const d of downloads) {
      const row = el('div', 'download-row');
      const dIcon = el('span', 'download-icon');
      dIcon.appendChild(svgIcon('file'));
      row.appendChild(dIcon);
      const pct = d.total > 0 ? Math.min(100, Math.round((d.received / d.total) * 100)) : null;
      const info = el('div', 'download-info');
      info.appendChild(el('strong', null, d.filename));
      const stateLabel = {
        progressing: pct == null ? 'Descargando…' : `Descargando… ${pct}%`,
        completed: 'Completada',
        cancelled: 'Cancelada',
        interrupted: 'Interrumpida',
      }[d.state] || d.state;
      info.appendChild(el('span', null, `${stateLabel} · ${d.path}`));
      if (d.state === 'progressing' && pct != null) {
        const bar = el('div', 'progress');
        const fill = el('div', 'progress-fill');
        fill.style.width = `${pct}%`;
        bar.appendChild(fill);
        info.appendChild(bar);
      }
      row.appendChild(info);
      const actions = el('div', 'download-actions');
      if (d.state === 'completed') actions.appendChild(actionButton('Abrir', () => api.downloadAction(d.id, 'open'), null, 'external'));
      if (d.state !== 'progressing') actions.appendChild(actionButton('Carpeta', () => api.downloadAction(d.id, 'folder'), null, 'folder'));
      if (d.url) actions.appendChild(actionButton('Copiar enlace', () => api.downloadAction(d.id, 'copy-link'), null, 'copy'));
      if (d.state === 'interrupted' || d.state === 'cancelled') {
        actions.appendChild(actionButton('Reintentar', () => api.downloadAction(d.id, 'retry'), null, 'reload'));
      }
      if (d.state === 'progressing') actions.appendChild(actionButton('Cancelar', () => api.downloadAction(d.id, 'cancel'), null, 'x'));
      actions.appendChild(actionButton('Quitar', () => api.downloadAction(d.id, 'remove'), null, 'trash'));
      row.appendChild(actions);
      panel.appendChild(row);
    }
    if (downloads.some((d) => d.state !== 'progressing')) {
      panel.appendChild(actionButton('Limpiar lista', () => api.downloadAction(0, 'clear-finished'), 'panel-btn clear-downloads', 'trash'));
    }
  }

  if (openPanel === 'menu') {
    panel.appendChild(panelHead('sliders', 'Menú y ajustes'));
    const list = el('div', 'menu-list');
    list.append(
      menuItem('plus', 'Nueva pestaña', 'Ctrl+T', () => { api.newTab(); closePanel(); }),
      menuItem('search', 'Buscar en página', 'Ctrl+F', () => { closePanel(); openFind(); }),
      menuItem('download', 'Descargas', 'Ctrl+J', () => { openPanel = 'downloads'; renderPanel(); }),
      menuItem('shield', 'Escudo Starbish', null, () => { openPanel = 'shield'; renderPanel(); }),
      menuItem('star', 'Marcadores', 'Ctrl+B', () => { api.openInternal('bookmarks'); closePanel(); }),
      menuItem('sliders', 'Ajustes', 'Ctrl+,', () => { api.openInternal('settings'); closePanel(); }),
      menuItem('keyboard', 'Atajos de teclado', null, () => { api.openInternal('shortcuts'); closePanel(); }),
    );
    panel.appendChild(list);

    const zoomRow = el('div', 'zoom-row');
    zoomRow.append(svgIcon('zoom'), el('span', 'menu-label', 'Zoom'));
    const zoomControls = el('span', 'zoom-controls');
    const zoomBtn = (icon, label, dir) => {
      const btn = el('button', 'icon-btn icon-btn-sm');
      btn.appendChild(svgIcon(icon));
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.addEventListener('click', async () => { if (activeTab) activeTab.zoom = await api.zoom(dir); renderPanel(); });
      return btn;
    };
    const zoomReset = el('button', 'zoom-value');
    zoomReset.textContent = `${Math.round(((activeTab && activeTab.zoom) || 1) * 100)}%`;
    zoomReset.title = 'Restablecer zoom (Ctrl+0)';
    zoomReset.addEventListener('click', async () => { if (activeTab) activeTab.zoom = await api.zoom('reset'); renderPanel(); });
    zoomControls.append(
      zoomBtn('minus', 'Alejar (Ctrl+-)', 'out'),
      zoomReset,
      zoomBtn('plus', 'Acercar (Ctrl++)', 'in'),
    );
    zoomRow.appendChild(zoomControls);
    panel.appendChild(zoomRow);

    panel.appendChild(toggleRow('Escudo encendido', settings.shieldEnabled, async (value) => {
      settings.shieldEnabled = await api.setSetting('shieldEnabled', value);
      shield.enabled = settings.shieldEnabled;
      renderPanel();
    }));
    panel.appendChild(toggleRow('Barra de marcadores', settings.bookmarksBar, async (value) => {
      settings.bookmarksBar = await api.setSetting('bookmarksBar', value);
      renderBookmarks();
      renderPanel();
    }));

    panel.appendChild(el('div', 'panel-sep'));
    const dangerList = el('div', 'menu-list');
    dangerList.append(
      menuItem('trash', 'Borrar datos de la sesión', null, async () => { await api.clearData(); closePanel(); }),
      menuItem('identity', 'Nueva Identidad', null, async () => { await api.resetIdentity(); closePanel(); }, true),
    );
    panel.appendChild(dangerList);
    const about = el('p', 'panel-note panel-note-sm about-row');
    const brandMark = svgIcon('brand', 'brand-mark');
    about.append(brandMark,
      el('span', null, `Starbish ${meta.version} · Electron ${meta.electron} · GPL-3.0`));
    panel.appendChild(about);
  }
  reportChromeHeight();
}

function syncPanelButtons() {
  for (const [name, id] of [['shield', 'btn-shield'], ['downloads', 'btn-downloads'], ['menu', 'btn-menu']]) {
    const btn = $(id);
    btn.classList.toggle('active', openPanel === name);
    btn.setAttribute('aria-expanded', String(openPanel === name));
  }
}
function togglePanel(name) {
  openPanel = openPanel === name ? null : name;
  renderPanel();
}
function closePanel() { openPanel = null; renderPanel(); }

// ---------------------------------------------------------------- find
function openFind() {
  findBar.classList.remove('hidden');
  reportChromeHeight();
  findInput.focus();
  findInput.select();
  if (findInput.value) api.find(findInput.value, { forward: true, findNext: false });
}
function closeFind() {
  if (findBar.classList.contains('hidden')) return;
  findBar.classList.add('hidden');
  findCount.textContent = '';
  api.stopFind();
  reportChromeHeight();
}
findInput.addEventListener('input', () => {
  if (findInput.value) api.find(findInput.value, { forward: true, findNext: false });
  else { findCount.textContent = ''; api.stopFind(); }
});
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') api.find(findInput.value, { forward: !e.shiftKey, findNext: true });
  if (e.key === 'Escape') closeFind();
});
$('find-next').addEventListener('click', () => api.find(findInput.value, { forward: true, findNext: true }));
$('find-prev').addEventListener('click', () => api.find(findInput.value, { forward: false, findNext: true }));
$('find-close').addEventListener('click', closeFind);

// ---------------------------------------------------------------- wiring
// Sugerencias del buscador Starbish (vía proceso principal).
let suggestTimer = null;
let suggestItems = [];
let suggestIndex = -1;
function hideSuggestions() {
  suggestItems = [];
  suggestIndex = -1;
  suggestBar.classList.add('hidden');
  suggestBar.innerHTML = '';
  reportChromeHeight();
}
function renderSuggestions(list) {
  suggestItems = list;
  suggestIndex = -1;
  suggestBar.innerHTML = '';
  if (!list.length) { hideSuggestions(); return; }
  list.forEach((item, i) => {
    const btn = document.createElement('button');
    btn.className = 'suggest-item';
    btn.setAttribute('role', 'option');
    btn.append(svgIcon('search'), el('span', null, item));
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      hideSuggestions();
      api.navigate(`starbish://search?q=${encodeURIComponent(item)}`);
      omnibox.blur();
    });
    btn.dataset.index = i;
    suggestBar.appendChild(btn);
  });
  suggestBar.classList.remove('hidden');
  reportChromeHeight();
}
omnibox.addEventListener('input', () => {
  clearTimeout(suggestTimer);
  const value = omnibox.value.trim();
  // Sin sugerencias pa' URLs/hosts: solo cuando parece búsqueda.
  if (value.length < 2 || value.includes('://') || (!value.includes(' ') && value.includes('.'))) {
    hideSuggestions();
    return;
  }
  suggestTimer = setTimeout(async () => {
    try { renderSuggestions(await api.suggest(value)); }
    catch { hideSuggestions(); }
  }, 180);
});
omnibox.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!suggestItems.length) return;
    e.preventDefault();
    suggestIndex = e.key === 'ArrowDown'
      ? Math.min(suggestItems.length - 1, suggestIndex + 1)
      : Math.max(-1, suggestIndex - 1);
    [...suggestBar.children].forEach((child, i) =>
      child.classList.toggle('active', i === suggestIndex));
    if (suggestIndex >= 0) omnibox.value = suggestItems[suggestIndex];
    return;
  }
  if (e.key === 'Enter' && omnibox.value.trim()) {
    hideSuggestions();
    api.navigate(omnibox.value.trim());
    omnibox.blur();
  }
  if (e.key === 'Escape') { hideSuggestions(); omnibox.blur(); }
});
omnibox.addEventListener('focus', () => omnibox.select());
omnibox.addEventListener('blur', () => setTimeout(hideSuggestions, 120));

$('btn-new-tab').addEventListener('click', () => api.newTab());
btnBack.addEventListener('click', () => api.goBack());
btnForward.addEventListener('click', () => api.goForward());
btnReload.addEventListener('click', () => api.reloadOrStop());
$('btn-home').addEventListener('click', () => api.goHome());
btnBookmark.addEventListener('click', () => api.toggleBookmark());
$('btn-shield').addEventListener('click', (e) => { e.stopPropagation(); togglePanel('shield'); });
$('btn-downloads').addEventListener('click', (e) => { e.stopPropagation(); togglePanel('downloads'); });
$('btn-menu').addEventListener('click', (e) => { e.stopPropagation(); togglePanel('menu'); });
$('btn-identity').addEventListener('click', () => api.resetIdentity());

document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && !e.shiftKey) {
    if (key === 't') { e.preventDefault(); api.newTab(); }
    else if (key === 'w') { e.preventDefault(); if (activeTabId) api.closeTab(activeTabId); }
    else if (key === 'l') { e.preventDefault(); omnibox.focus(); omnibox.select(); }
    else if (key === 'f') { e.preventDefault(); openFind(); }
    else if (key === 'd') { e.preventDefault(); api.toggleBookmark(); }
    else if (key === 'r') { e.preventDefault(); api.reloadOrStop(); }
    else if (key === '=' || key === '+') { e.preventDefault(); api.zoom('in'); }
    else if (key === '-') { e.preventDefault(); api.zoom('out'); }
    else if (key === '0') { e.preventDefault(); api.zoom('reset'); }
    else if (key === 'j') { e.preventDefault(); openPanel = 'downloads'; renderPanel(); }
    else if (key === 'b') { e.preventDefault(); api.openInternal('bookmarks'); }
    else if (key === ',') { e.preventDefault(); api.openInternal('settings'); }
    else if (key === 'h') { e.preventDefault(); api.openInternal('shortcuts'); }
  }
  if (mod && e.shiftKey) {
    if (key === 'n') { e.preventDefault(); api.resetIdentity(); }
    else if (key === 'b') {
      e.preventDefault();
      api.setSetting('bookmarksBar', !settings.bookmarksBar).then((v) => {
        settings.bookmarksBar = v; renderBookmarks();
      });
    } else if (key === 'delete') { e.preventDefault(); api.clearData(); }
    else if (key === 't') { e.preventDefault(); /* reabrir la maneja el proceso principal */ }
  }
  if (e.altKey && key === 'home') { e.preventDefault(); api.goHome(); }
  if (key === 'f6') { e.preventDefault(); omnibox.focus(); omnibox.select(); }
  if (e.key === 'Escape') { closeFind(); closePanel(); }
});

// ---------------------------------------------------------------- events
api.onInitState((data) => {
  bookmarks = data.bookmarks || [];
  settings = data.settings || settings;
  downloads = data.downloads || [];
  shield = data.shield || shield;
  meta = { version: data.version, electron: data.electron, chrome: data.chrome };
  shieldBadge.textContent = shield.totalBlocked || 0;
  renderBookmarks();
  renderPanel();
  reportChromeHeight();
});
api.onTabCreated(createTabElement);
api.onTabUpdated(updateTabElement);
api.onTabClosed((id) => {
  const item = tabsMap.get(id);
  if (item) item.el.remove();
  tabsMap.delete(id);
});
api.onShieldStatsUpdated((stats) => {
  shield = stats;
  shieldBadge.textContent = stats.totalBlocked || 0;
  $('btn-shield').classList.toggle('off', !stats.enabled);
  if (openPanel === 'shield' || openPanel === 'menu') renderPanel();
});
api.onBookmarksUpdated((list) => { bookmarks = list; renderBookmarks(); });
api.onDownloadsUpdated((list) => {
  downloads = list;
  const active = list.filter((d) => d.state === 'progressing').length;
  downloadsBadge.textContent = active;
  downloadsBadge.classList.toggle('hidden', active === 0);
  if (openPanel === 'downloads') renderPanel();
});
api.onFindResult((result) => {
  findCount.textContent = result.total ? `${result.active}/${result.total}` : '0/0';
});
api.onFocusOmnibox(() => { omnibox.focus(); omnibox.select(); });
api.onOpenFind(openFind);
api.onCloseFind(closeFind);
api.onOpenPanel((name) => { openPanel = name; renderPanel(); });
api.onSettingsUpdated((next) => {
  settings = next || settings;
  shield.enabled = settings.shieldEnabled;
  renderBookmarks();
  if (openPanel) renderPanel();
});
api.onTabsReordered((ids) => {
  for (const id of ids) {
    const item = tabsMap.get(id);
    if (item) tabsContainer.appendChild(item.el);
  }
});

reportChromeHeight();
