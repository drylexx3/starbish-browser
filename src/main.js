'use strict';

const {
  app, BrowserWindow, WebContentsView, ipcMain, session, protocol,
  Menu, dialog, shell, clipboard, nativeTheme,
} = require('electron');
const path = require('path');
const fs = require('fs');
const fetch = require('cross-fetch');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const { NEWTAB_URL, isSafeUrl, isSearchUrl, normalizeInput, securityState, nextZoom } = require('./lib/url');
const searchLib = require('./lib/search');
const rewardsLib = require('./lib/rewards');
const { renderSearchPage } = require('./lib/searchPage');
const store = require('./lib/store');

// ---------------------------------------------------------------------------
// Privacy switches (before app ready)
// ---------------------------------------------------------------------------
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'default_public_interface_only');
app.commandLine.appendSwitch('enable-features', 'DnsOverHttps');
app.commandLine.appendSwitch('disable-breakpad');
app.commandLine.appendSwitch('no-default-browser-check');
app.commandLine.appendSwitch('disable-background-networking');
nativeTheme.themeSource = 'dark';

// Páginas internas Starbish (inicio y buscador) como origen propio.
protocol.registerSchemesAsPrivileged([{
  scheme: 'starbish',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

const SMOKE = process.env.STARBISH_SMOKE === '1';

// ---------------------------------------------------------------------------
// Persistent data: ONLY explicit bookmarks + settings. No history, ever.
// Browsing session is in-memory (partition without "persist:") = amnesic.
// ---------------------------------------------------------------------------
function dataFile(name) {
  return path.join(app.getPath('userData'), name);
}
function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(dataFile(name), 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJson(name, value) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(dataFile(name), JSON.stringify(value, null, 2));
  } catch (err) {
    console.error('[Starbish] No se pudo guardar', name, err.message);
  }
}

let bookmarks = [];
let settings = { ...store.DEFAULT_SETTINGS };

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let mainWindow = null;
let browseSession = null; // in-memory, amnesic
let rewardsSession = null; // persist:starbish-rewards, solo modo Rewards
let rewardsState = {
  signedIn: false, points: null, dailyEarned: null, dailyGoal: null, checkedAt: 0,
};
let adBlocker = null;
let shieldReady = false;
let blockedStats = { totalBlocked: 0, trackersBlocked: 0, adsBlocked: 0 };
const blockedByDomain = new Map(); // dominio -> bloqueados en la sesión
const shieldAllowlist = new Set(); // dominios con escudo pausado (solo sesión)
const tabOrder = []; // ids en orden visual (fijadas primero)
const tabs = new Map();
let activeTabId = null;
let nextTabId = 1;
let chromeHeight = 88;
const closedTabUrls = [];
const downloads = new Map(); // id -> {id, filename, path, state, received, total, item}
let nextDownloadId = 1;
const permissionMemory = new Map(); // "origin|permission" -> boolean (session only)

function send(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data);
}

function domainOfUrl(value) {
  try { return new URL(value).hostname.replace(/^www\./, ''); } catch { return ''; }
}
function shieldPayload() {
  const tab = activeTab();
  const domain = tab ? domainOfUrl(tab.displayUrl) : '';
  return {
    ...blockedStats,
    enabled: settings.shieldEnabled,
    ready: shieldReady,
    domain,
    siteBlocked: domain ? (blockedByDomain.get(domain) || 0) : 0,
    tabBlocked: tab ? (tab.blocked || 0) : 0,
    siteAllowed: domain ? shieldAllowlist.has(domain) : false,
  };
}
function sendShield() { send('shield-stats-updated', shieldPayload()); }

// Escudo por sitio: interceptamos onBeforeRequest tras habilitar Ghostery
// y dejamos pasar las peticiones de pestañas cuyo dominio está permitido.
function installShieldWrapper() {
  if (!adBlocker || !browseSession) return;
  browseSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    if (!settings.shieldEnabled) return callback({});
    const tab = [...tabs.values()].find((x) => x.view.webContents.id === details.webContentsId);
    const domain = domainOfUrl((tab && tab.displayUrl) || details.referrer || '');
    // Páginas internas Starbish (resultados con miniaturas) no se bloquean.
    if (!domain || (tab && String(tab.displayUrl).startsWith('starbish://'))) return callback({});
    if (shieldAllowlist.has(domain)) return callback({});
    return adBlocker.onBeforeRequest(details, callback);
  });
}

// ---------------------------------------------------------------------------
// Shield (Ghostery ad/tracker blocker)
// ---------------------------------------------------------------------------
async function initAdBlocker() {
  try {
    adBlocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
    adBlocker.on('request-blocked', (request) => {
      blockedStats.totalBlocked++;
      const url = String(request.url || '');
      if (request.type === 'script' || /track|analytics|telemetry/i.test(url)) {
        blockedStats.trackersBlocked++;
      } else {
        blockedStats.adsBlocked++;
      }
      const details = request._originalRequestDetails || {};
      const tab = [...tabs.values()].find((x) => x.view.webContents.id === details.webContentsId);
      const domain = domainOfUrl((tab && tab.displayUrl) || details.referrer || '');
      if (tab) tab.blocked = (tab.blocked || 0) + 1;
      if (domain) blockedByDomain.set(domain, (blockedByDomain.get(domain) || 0) + 1);
      sendShield();
    });
    shieldReady = true;
    if (settings.shieldEnabled) {
      adBlocker.enableBlockingInSession(browseSession);
      installShieldWrapper();
    }
    console.log('[Starbish Shield] Bloqueador listo.');
  } catch (err) {
    shieldReady = false;
    console.error('[Starbish Shield] No se pudo iniciar el bloqueador:', err.message);
  }
  sendShield();
}

function setShieldEnabled(enabled) {
  settings.shieldEnabled = Boolean(enabled);
  writeJson('settings.json', settings);
  if (adBlocker && shieldReady) {
    try {
      if (settings.shieldEnabled) {
        adBlocker.enableBlockingInSession(browseSession);
        installShieldWrapper();
      } else adBlocker.disableBlockingInSession(browseSession);
    } catch (err) {
      console.error('[Starbish Shield]', err.message);
    }
  }
  sendShield();
  return settings.shieldEnabled;
}

// ---------------------------------------------------------------------------
// Session: amnesic, DoH, DNT/GPC, permissions, downloads
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Modo Rewards (opt-in): sesión Microsoft en partición persistente aislada.
// Apagado por defecto; sin activarlo no se crea la partición ni cambia
// nada. Starbish nunca ve la contraseña: el login es la página real de
// Microsoft dentro de esa partición. Ver src/lib/rewards.js.
// ---------------------------------------------------------------------------
function getRewardsSession() {
  if (!rewardsSession) {
    rewardsSession = session.fromPartition(rewardsLib.REWARDS_PARTITION);
    // La partición Rewards no concede permisos sensibles en silencio.
    rewardsSession.setPermissionRequestHandler((webContents, permission, callback) => {
      callback(permission === 'fullscreen' || permission === 'pointerLock');
    });
    rewardsSession.setPermissionCheckHandler((webContents, permission) =>
      permission === 'fullscreen' || permission === 'pointerLock');
  }
  return rewardsSession;
}

async function rewardsCookies() {
  try {
    return await getRewardsSession().cookies.get({});
  } catch {
    return [];
  }
}

// Fetch a través de la sesión Rewards: Chromium adjunta las cookies de
// Microsoft y guarda las que Bing devuelva, igual que en una pestaña.
// Respaldo: cabecera Cookie construida a mano si session.fetch faltara.
async function rewardsFetch(url, options = {}) {
  const ses = getRewardsSession();
  if (typeof ses.fetch === 'function') return ses.fetch(url, options);
  const cookieHeader = rewardsLib.cookieHeaderForUrl(await rewardsCookies(), url);
  const headers = { ...(options.headers || {}) };
  if (cookieHeader) headers.Cookie = cookieHeader;
  return fetch(url, { ...options, headers });
}

async function refreshRewardsState(force = false) {
  if (!settings.rewardsEnabled && !rewardsSession) {
    rewardsState = { signedIn: false, points: null, dailyEarned: null, dailyGoal: null, checkedAt: Date.now() };
    return rewardsState;
  }
  const fresh = Date.now() - rewardsState.checkedAt < 60000;
  if (fresh && !force) return rewardsState;
  const signedIn = rewardsLib.isSignedIn(await rewardsCookies());
  let status = { points: null, dailyEarned: null, dailyGoal: null };
  if (signedIn) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await rewardsFetch(rewardsLib.REWARDS_HOME_URL, {
          headers: { 'User-Agent': searchLib.BING_UA, 'Accept-Language': 'es-DO,es;q=0.9' },
          signal: controller.signal,
        });
        if (res.ok) status = rewardsLib.parseRewardsStatus(await res.text());
      } finally {
        clearTimeout(timer);
      }
    } catch { /* sin lectura fiable: solo "sesión iniciada" */ }
  }
  rewardsState = { signedIn, ...status, checkedAt: Date.now() };
  return rewardsState;
}

function rewardsPayload() {
  const enabled = settings.rewardsEnabled === true;
  return {
    enabled,
    signedIn: rewardsState.signedIn,
    points: enabled ? rewardsState.points : null,
    dailyEarned: enabled ? rewardsState.dailyEarned : null,
    dailyGoal: enabled ? rewardsState.dailyGoal : null,
  };
}

// Decide cómo sale una búsqueda: anónima como siempre, o con la sesión
// Rewards si el modo está activo y hay sesión Microsoft iniciada.
async function searchTransport() {
  if (settings.rewardsEnabled) {
    const state = await refreshRewardsState();
    if (rewardsLib.shouldUseRewards(settings, state.signedIn)) {
      return { fetchImpl: rewardsFetch, options: { rewards: true } };
    }
  }
  return { fetchImpl: fetch, options: { rewards: false } };
}

async function clearRewardsSession() {
  const ses = getRewardsSession();
  await ses.clearStorageData();
  await ses.clearCache();
  await ses.clearAuthCache();
  rewardsState = { signedIn: false, points: null, dailyEarned: null, dailyGoal: null, checkedAt: Date.now() };
  if (searchLib.clearSearchCache) searchLib.clearSearchCache();
}

// starbish://newtab, starbish://search?q=… y starbish://api/suggest?q=…
// La búsqueda nunca navega a bing.com: el proceso principal consulta el
// motor (Bing) por detrás y sirve la página de resultados Starbish.
function internalState() {
  return {
    settings,
    bookmarks,
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    shield: shieldPayload(),
    rewards: rewardsPayload(),
  };
}

function applySetting(key, value) {
  if (key === 'shieldEnabled') return setShieldEnabled(value);
  const next = store.cleanSettings({ ...settings, [key]: value });
  if (!(key in next)) return null;
  settings = next;
  writeJson('settings.json', settings);
  if (key === 'defaultZoom') {
    for (const tab of tabs.values()) setZoom(tab, settings.defaultZoom);
  }
  if (key === 'rewardsEnabled') {
    // Al encender/apagar, la caché de búsqueda se limpia pa' no mezclar
    // resultados anónimos con resultados que acreditan puntos.
    if (searchLib.clearSearchCache) searchLib.clearSearchCache();
    if (settings.rewardsEnabled) refreshRewardsState(true).catch(() => {});
  }
  send('settings-updated', settings);
  return settings[key];
}

function setupInternalProtocol() {
  browseSession.protocol.handle('starbish', async (request) => {
    const url = new URL(request.url);
    if (process.env.STARBISH_DEBUG) console.log('[PROTO]', request.method, request.url);
    const html = (body, status = 200) => new Response(body, {
      status, headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const json = (body, status = 200) => new Response(JSON.stringify(body), {
      status, headers: { 'content-type': 'application/json; charset=utf-8' },
    });
    const readBody = async () => {
      try { return JSON.parse(await request.text()); } catch { return {}; }
    };

    if (url.hostname === 'newtab') {
      return html(fs.readFileSync(path.join(__dirname, 'ui', 'start.html'), 'utf8'));
    }
    if (['settings', 'bookmarks', 'shortcuts'].includes(url.hostname)) {
      const pages = require('./lib/internalPages');
      const state = internalState();
      if (url.hostname === 'settings') return html(pages.renderSettingsPage(state));
      if (url.hostname === 'bookmarks') return html(pages.renderBookmarksPage(state));
      return html(pages.renderShortcutsPage(state));
    }
    if (url.hostname === 'api') {
      if (url.pathname === '/suggest') {
        let list = [];
        try {
          const transport = await searchTransport();
          list = await searchLib.fetchSuggestions(
            transport.fetchImpl, url.searchParams.get('q') || '', transport.options);
        } catch { list = []; }
        return json(list);
      }
      if (url.pathname === '/state') {
        if (settings.rewardsEnabled) await refreshRewardsState();
        return json(internalState());
      }
      if (url.pathname === '/search') {
        const query = (url.searchParams.get('q') || '').trim();
        const page = Math.max(1, Math.min(20, Math.floor(Number(url.searchParams.get('page')) || 1)));
        const type = ['all', 'images', 'news', 'videos'].includes(url.searchParams.get('type'))
          ? url.searchParams.get('type') : 'all';
        const freshness = url.searchParams.get('fresh') || '';
        if (!query) return json({ type, results: [] });
        try {
          let data;
          const fixtureDir = process.env.STARBISH_SEARCH_FIXTURE_DIR;
          const fixtureFile = process.env.STARBISH_SEARCH_FIXTURE;
          if (fixtureDir || fixtureFile) {
            const file = fixtureDir
              ? path.join(fixtureDir, type === 'all' ? 'bing-search.html' : `bing-${type}.html`)
              : fixtureFile;
            const raw = fs.readFileSync(file, 'utf8');
            const parsers = {
              all: searchLib.parseBingHtml,
              images: searchLib.parseBingImages,
              news: searchLib.parseBingNews,
              videos: searchLib.parseBingVideos,
            };
            const parsed = parsers[type](raw);
            data = Array.isArray(parsed)
              ? { results: [], images: [], news: [], videos: [], [type]: parsed }
              : parsed;
          } else {
            const transport = await searchTransport();
            data = await searchLib.fetchSearch(transport.fetchImpl, query, {
              page, type, freshness, ...transport.options,
            });
          }
          if (process.env.STARBISH_DEBUG) console.log('[SEARCH]', type, data.results?.length, data.images?.length, data.news?.length, data.videos?.length);
          return json({ type, page, ...data });
        } catch (err) {
          console.error('[Starbish Search]', err.message);
          return json({ type, page, results: [], error: err.message }, 502);
        }
      }
      if (request.method === 'POST' && url.pathname === '/settings') {
        const body = await readBody();
        const value = applySetting(body.key, body.value);
        return json({ ok: value !== null, settings });
      }
      if (request.method === 'POST' && url.pathname === '/bookmarks/rename') {
        const body = await readBody();
        const r = store.renameBookmark(bookmarks, body.url, body.title);
        bookmarks = r.list;
        if (r.renamed) {
          writeJson('bookmarks.json', bookmarks);
          send('bookmarks-updated', bookmarks);
        }
        return json({ ok: r.renamed, bookmarks });
      }
      if (request.method === 'POST' && url.pathname === '/bookmarks/delete') {
        const body = await readBody();
        const r = store.removeBookmark(bookmarks, body.url);
        bookmarks = r.list;
        if (r.removed) {
          writeJson('bookmarks.json', bookmarks);
          send('bookmarks-updated', bookmarks);
          const tab = activeTab(); if (tab) notifyTab(tab);
        }
        return json({ ok: r.removed, bookmarks });
      }
      if (request.method === 'POST' && url.pathname === '/clear-data') {
        await clearBrowsingData();
        if (searchLib.clearSearchCache) searchLib.clearSearchCache();
        return json({ ok: true });
      }
      if (request.method === 'POST' && url.pathname === '/new-identity') {
        await resetIdentity();
        return json({ ok: true });
      }
      if (request.method === 'POST' && url.pathname === '/rewards/login') {
        // Iniciar sesión implica activar el modo: consentimiento explícito
        // en el botón. El login ocurre en la página real de Microsoft,
        // dentro de la partición Rewards aislada.
        if (!settings.rewardsEnabled) applySetting('rewardsEnabled', true);
        createTab(rewardsLib.REWARDS_LOGIN_URL, { sessionKind: 'rewards' });
        return json({ ok: true, rewards: rewardsPayload(), settings });
      }
      if (request.method === 'POST' && url.pathname === '/rewards/open') {
        createTab(rewardsLib.REWARDS_HOME_URL, { sessionKind: 'rewards' });
        return json({ ok: true, rewards: rewardsPayload() });
      }
      if (request.method === 'POST' && url.pathname === '/rewards/logout') {
        await clearRewardsSession();
        if (settings.rewardsEnabled) applySetting('rewardsEnabled', false);
        return json({ ok: true, rewards: rewardsPayload(), settings });
      }
      if (request.method === 'POST' && url.pathname === '/rewards/status') {
        await refreshRewardsState(true);
        return json({ ok: true, rewards: rewardsPayload() });
      }
      return json({ ok: false, error: 'api no encontrada' }, 404);
    }
    if (url.hostname === 'search') {
      const query = (url.searchParams.get('q') || '').trim();
      const page = Math.max(1, Math.min(20, Math.floor(Number(url.searchParams.get('page')) || 1)));
      const type = ['all', 'images', 'news', 'videos'].includes(url.searchParams.get('type'))
        ? url.searchParams.get('type') : 'all';
      const freshness = url.searchParams.get('fresh') || '';
      if (!query) {
        return html(fs.readFileSync(path.join(__dirname, 'ui', 'start.html'), 'utf8'));
      }
      return html(renderSearchPage({ query, page, type, freshness }));
    }
    return html('<h1>Página interna no encontrada</h1>', 404);
  });
}

function setupSession() {
  // No "persist:" prefix => in-memory partition. Cookies/storage/cache die
  // with the process; nothing browsing-related is written to disk.
  browseSession = session.fromPartition('starbish-amnesic');
  setupInternalProtocol();

  try {
    app.configureHostResolver({
      enableBuiltInResolver: true,
      secureDnsMode: 'secure',
      secureDnsServers: [
        'https://adblock.dns.mullvad.net/dns-query',
        'https://dns.quad9.net/dns-query',
      ],
    });
  } catch (e) {
    console.warn('[Starbish Privacy] DoH:', e.message);
  }

  browseSession.webRequest.onBeforeSendHeaders((details, callback) => {
    details.requestHeaders['DNT'] = '1';
    details.requestHeaders['Sec-GPC'] = '1';
    callback({ requestHeaders: details.requestHeaders });
  });

  // Permissions: sensitive ones are NEVER granted silently.
  const ASK = new Set(['media', 'geolocation', 'notifications', 'midi', 'midiSysex', 'clipboard-read', 'display-capture']);
  const LABELS = {
    media: 'usar tu cámara y/o micrófono',
    geolocation: 'conocer tu ubicación',
    notifications: 'enviarte notificaciones',
    midi: 'usar dispositivos MIDI',
    midiSysex: 'usar dispositivos MIDI (SysEx)',
    'clipboard-read': 'leer tu portapapeles',
    'display-capture': 'capturar tu pantalla',
  };
  browseSession.setPermissionRequestHandler(async (webContents, permission, callback, details) => {
    if (permission === 'fullscreen' || permission === 'pointerLock') return callback(true);
    if (!ASK.has(permission)) return callback(false);
    const origin = (() => {
      try { return new URL(details.requestingUrl || webContents.getURL()).origin; } catch { return 'este sitio'; }
    })();
    const key = `${origin}|${permission}`;
    if (permissionMemory.has(key)) return callback(permissionMemory.get(key));
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Denegar', 'Permitir'],
      defaultId: 0,
      cancelId: 0,
      title: 'Permiso del sitio',
      message: `${origin} quiere ${LABELS[permission] || permission}.`,
      detail: 'Tu respuesta se recuerda solo durante esta sesión amnésica.',
    });
    const granted = response === 1;
    permissionMemory.set(key, granted);
    callback(granted);
  });
  browseSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (permission === 'fullscreen' || permission === 'pointerLock') return true;
    return permissionMemory.get(`${requestingOrigin}|${permission}`) === true;
  });

  // Downloads
  browseSession.on('will-download', (event, item) => {
    const id = nextDownloadId++;
    const downloadsDir = app.getPath('downloads');
    let filename = item.getFilename() || 'descarga';
    let savePath = path.join(downloadsDir, filename);
    let n = 1;
    while (fs.existsSync(savePath)) {
      const ext = path.extname(filename);
      savePath = path.join(downloadsDir, `${path.basename(filename, ext)} (${n++})${ext}`);
    }
    item.setSavePath(savePath);
    const record = {
      id, filename: path.basename(savePath), path: savePath, url: item.getURL(),
      state: 'progressing', received: 0, total: item.getTotalBytes(), item,
    };
    downloads.set(id, record);
    const emit = () => send('downloads-updated', publicDownloads());
    emit();
    item.on('updated', (e, state) => {
      record.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      record.received = item.getReceivedBytes();
      record.total = item.getTotalBytes();
      emit();
    });
    item.once('done', (e, state) => {
      record.state = state; // completed | cancelled | interrupted
      record.received = item.getReceivedBytes();
      emit();
    });
  });
}

function publicDownloads() {
  return [...downloads.values()].map(({ item, ...rest }) => rest).reverse();
}

// Borrar datos SÍ incluye la sesión Rewards (decisión documentada en UI).
// Nueva Identidad NO la toca: solo descarta la sesión amnésica.
async function clearBrowsingData({ includeRewards = true } = {}) {
  await browseSession.clearStorageData();
  await browseSession.clearCache();
  await browseSession.clearAuthCache();
  try { await browseSession.clearHostResolverCache(); } catch { /* older Electron */ }
  permissionMemory.clear();
  if (includeRewards && (settings.rewardsEnabled || rewardsSession)) {
    await clearRewardsSession();
  }
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
function tabPayload(tab) {
  return {
    id: tab.id,
    url: tab.displayUrl,
    title: tab.title,
    favicon: tab.favicon,
    canGoBack: tab.canGoBack,
    canGoForward: tab.canGoForward,
    isLoading: tab.isLoading,
    isActive: tab.id === activeTabId,
    security: securityState(tab.displayUrl),
    zoom: tab.zoom,
    pinned: Boolean(tab.pinned),
    blocked: tab.blocked || 0,
    bookmarked: store.isBookmarked(bookmarks, tab.displayUrl),
  };
}
function notifyTab(tab) { send('tab-updated', tabPayload(tab)); }

function updateBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const tab = tabs.get(activeTabId);
  if (!tab) return;
  const [width, height] = mainWindow.getContentSize();
  tab.view.setBounds({ x: 0, y: chromeHeight, width, height: Math.max(0, height - chromeHeight) });
}

function loadInTab(tab, target) {
  const url = target === NEWTAB_URL ? NEWTAB_URL : normalizeInput(target);
  tab.errorUrl = null;
  tab.displayUrl = url;
  if (url === NEWTAB_URL) {
    tab.title = 'Nueva pestaña';
    tab.favicon = null;
  } else if (isSearchUrl(url)) {
    const q = new URL(url).searchParams.get('q') || '';
    tab.title = q ? `${q} — Buscar en Starbish` : 'Buscar en Starbish';
    tab.favicon = null;
  } else if (/^starbish:\/\/(settings|bookmarks|shortcuts)(#[a-z0-9-]+)?$/.test(url)) {
    tab.title = { settings: 'Ajustes — Starbish', bookmarks: 'Marcadores — Starbish', shortcuts: 'Atajos — Starbish' }[url.split('/')[2].split('#')[0]];
    tab.favicon = null;
  }
  tab.blocked = 0;
  tab.view.webContents.loadURL(url);
  notifyTab(tab);
}

function createTab(target = NEWTAB_URL, { activate = true, pinned = false, sessionKind = 'browse' } = {}) {
  const id = nextTabId++;
  const view = new WebContentsView({
    webPreferences: {
      // Solo la pestaña de login/Rewards usa la partición persistente
      // aislada; toda la navegación normal sigue amnésica.
      session: sessionKind === 'rewards' ? getRewardsSession() : browseSession,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  const tab = {
    id, view, title: 'Nueva pestaña', displayUrl: NEWTAB_URL, favicon: null,
    canGoBack: false, canGoForward: false, isLoading: false,
    zoom: settings.defaultZoom || 1, errorUrl: null, pinned: Boolean(pinned), blocked: 0,
    sessionKind,
  };
  tabs.set(id, tab);
  tabOrder.push(id);
  sortTabOrder();
  const wc = view.webContents;

  const syncNav = () => {
    tab.canGoBack = wc.navigationHistory.canGoBack();
    tab.canGoForward = wc.navigationHistory.canGoForward();
    const current = wc.getURL();
    if (current && !current.startsWith('file://')) {
      tab.displayUrl = current === 'starbish://newtab/' ? NEWTAB_URL
        : current.replace('starbish://search/?', 'starbish://search?');
    }
    notifyTab(tab);
  };

  wc.on('did-start-loading', () => { tab.isLoading = true; notifyTab(tab); });
  wc.once('dom-ready', () => { try { wc.setZoomFactor(tab.zoom); } catch { /* noop */ } });
  wc.on('did-stop-loading', () => { tab.isLoading = false; syncNav(); });
  wc.on('page-title-updated', (e, title) => {
    if (tab.displayUrl === NEWTAB_URL) tab.title = 'Nueva pestaña';
    else if (!tab.errorUrl) tab.title = title || tab.displayUrl;
    notifyTab(tab);
  });
  wc.on('page-favicon-updated', (e, favicons) => {
    tab.favicon = Array.isArray(favicons) && favicons.length ? favicons[0] : null;
    notifyTab(tab);
  });
  wc.on('did-navigate', syncNav);
  wc.on('did-navigate-in-page', syncNav);
  if (sessionKind === 'rewards') {
    // Tras el login, el estado de Rewards se refresca pa' que ajustes
    // muestre "sesión iniciada" y los puntos si se pueden leer.
    wc.on('did-finish-load', () => { refreshRewardsState(true).catch(() => {}); });
  }

  wc.on('did-fail-load', (e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 = aborted (user stopped)
    tab.isLoading = false;
    tab.errorUrl = validatedURL;
    tab.displayUrl = validatedURL;
    tab.title = 'No se pudo cargar';
    const errorPage = path.join(__dirname, 'ui', 'error.html');
    wc.loadFile(errorPage, {
      query: { code: String(errorCode), desc: errorDescription || '', url: validatedURL || '' },
    });
    notifyTab(tab);
  });

  // Certificate errors are never bypassed: reject explicitly so the
  // navigation fails fast into the error page instead of hanging.
  wc.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
    callback(false);
  });

  wc.setWindowOpenHandler(({ url }) => {
    // Las ventanas que abra el login de Microsoft se quedan en su
    // partición; el resto navega amnésico como siempre.
    if (isSafeUrl(url)) createTab(url, { sessionKind: tab.sessionKind });
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (!isSafeUrl(url) && !url.startsWith('file://')) event.preventDefault();
  });

  wc.on('context-menu', (event, params) => {
    const items = [];
    if (params.linkURL && isSafeUrl(params.linkURL)) {
      items.push(
        { label: 'Abrir enlace en pestaña nueva', click: () => createTab(params.linkURL) },
        { label: 'Copiar enlace', click: () => clipboard.writeText(params.linkURL) },
        { type: 'separator' },
      );
    }
    if (params.mediaType === 'image' && params.srcURL && isSafeUrl(params.srcURL)) {
      items.push(
        { label: 'Guardar imagen', click: () => wc.downloadURL(params.srcURL) },
        { label: 'Abrir imagen en pestaña nueva', click: () => createTab(params.srcURL) },
        { type: 'separator' },
      );
    }
    if (params.selectionText) {
      items.push(
        { label: 'Copiar', click: () => wc.copy() },
        { label: `Buscar en Starbish: "${params.selectionText.slice(0, 40)}"`, click: () => createTab(params.selectionText) },
        { type: 'separator' },
      );
    }
    if (params.isEditable) {
      items.push(
        { label: 'Cortar', click: () => wc.cut(), enabled: params.editFlags.canCut },
        { label: 'Copiar', click: () => wc.copy(), enabled: params.editFlags.canCopy },
        { label: 'Pegar', click: () => wc.paste(), enabled: params.editFlags.canPaste },
        { label: 'Seleccionar todo', click: () => wc.selectAll() },
        { type: 'separator' },
      );
    }
    items.push(
      { label: 'Atrás', click: () => wc.navigationHistory.goBack(), enabled: wc.navigationHistory.canGoBack() },
      { label: 'Adelante', click: () => wc.navigationHistory.goForward(), enabled: wc.navigationHistory.canGoForward() },
      { label: 'Recargar', click: () => wc.reload() },
    );
    Menu.buildFromTemplate(items).popup({ window: mainWindow });
  });

  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (handleShortcut(input, tab)) event.preventDefault();
  });

  wc.on('found-in-page', (event, result) => {
    send('find-result', {
      active: result.activeMatchOrdinal || 0,
      total: result.matches || 0,
      final: Boolean(result.finalUpdate),
    });
  });

  send('tab-created', tabPayload(tab));
  loadInTab(tab, target);
  if (activate) switchTab(id);
  else notifyTab(tab);
  return tab;
}

function switchTab(id) {
  const next = tabs.get(id);
  if (!next || !mainWindow) return;
  const prev = tabs.get(activeTabId);
  if (prev && prev !== next && mainWindow.contentView.children.includes(prev.view)) {
    mainWindow.contentView.removeChildView(prev.view);
  }
  activeTabId = id;
  if (!mainWindow.contentView.children.includes(next.view)) {
    mainWindow.contentView.addChildView(next.view);
  }
  updateBounds();
  for (const tab of tabs.values()) notifyTab(tab);
  next.view.webContents.focus();
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  if (tab.displayUrl && tab.displayUrl !== NEWTAB_URL) {
    closedTabUrls.push(tab.displayUrl);
    if (closedTabUrls.length > 25) closedTabUrls.shift();
  }
  if (mainWindow && mainWindow.contentView.children.includes(tab.view)) {
    mainWindow.contentView.removeChildView(tab.view);
  }
  tabs.delete(id);
  const oi = tabOrder.indexOf(id);
  if (oi >= 0) tabOrder.splice(oi, 1);
  send('tab-closed', id);
  try { tab.view.webContents.close(); } catch { /* already gone */ }
  if (activeTabId === id) {
    activeTabId = null;
    const remaining = orderedTabIds();
    if (remaining.length) switchTab(remaining[remaining.length - 1]);
    else createTab(NEWTAB_URL);
  }
}

function activeTab() { return tabs.get(activeTabId) || null; }

function orderedTabIds() {
  return tabOrder.filter((id) => tabs.has(id));
}
function sortTabOrder() {
  tabOrder.sort((a, b) => Number(Boolean(tabs.get(b)?.pinned)) - Number(Boolean(tabs.get(a)?.pinned)));
}
function notifyTabOrder() { send('tabs-reordered', orderedTabIds()); }
function tabAction(id, action) {
  const tab = tabs.get(id);
  if (!tab) return;
  if (action === 'duplicate') createTab(tab.displayUrl, { pinned: tab.pinned });
  else if (action === 'pin') {
    tab.pinned = !tab.pinned;
    sortTabOrder();
    notifyTab(tab);
    notifyTabOrder();
  } else if (action === 'close-others') {
    for (const otherId of orderedTabIds()) {
      const other = tabs.get(otherId);
      if (otherId !== id && other && !other.pinned) closeTab(otherId);
    }
    switchTab(id);
  } else if (action === 'close-right') {
    const ids = orderedTabIds();
    for (const otherId of ids.slice(ids.indexOf(id) + 1)) {
      const other = tabs.get(otherId);
      if (other && !other.pinned) closeTab(otherId);
    }
  } else if (action === 'reload') tab.view.webContents.reload();
  else if (action === 'copy-url') clipboard.writeText(tab.displayUrl);
}
function showTabContextMenu(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  Menu.buildFromTemplate([
    { label: 'Duplicar pestaña', click: () => tabAction(id, 'duplicate') },
    { label: tab.pinned ? 'Desfijar pestaña' : 'Fijar pestaña', click: () => tabAction(id, 'pin') },
    { label: 'Recargar', click: () => tabAction(id, 'reload') },
    { label: 'Copiar dirección', click: () => tabAction(id, 'copy-url') },
    { type: 'separator' },
    { label: 'Cerrar otras pestañas', click: () => tabAction(id, 'close-others') },
    { label: 'Cerrar pestañas a la derecha', click: () => tabAction(id, 'close-right') },
    { label: 'Cerrar pestaña', click: () => closeTab(id) },
  ]).popup({ window: mainWindow });
}

function setZoom(tab, zoom) {
  tab.zoom = Math.min(5, Math.max(0.25, zoom));
  tab.view.webContents.setZoomFactor(tab.zoom);
  notifyTab(tab);
}

// Returns true if the shortcut was handled.
function handleShortcut(input, tab) {
  const mod = input.control || input.meta;
  const key = String(input.key || '').toLowerCase();
  if (mod && !input.shift) {
    if (key === 't') { createTab(NEWTAB_URL); return true; }
    if (key === 'w') { closeTab(activeTabId); return true; }
    if (key === 'l') { send('focus-omnibox'); return true; }
    if (key === 'f') { send('open-find'); return true; }
    if (key === 'd') { toggleBookmarkForActive(); return true; }
    if (key === 'r') { tab.view.webContents.reload(); return true; }
    if (key === '=' || key === '+') { setZoom(tab, nextZoom(tab.zoom, 1)); return true; }
    if (key === '-') { setZoom(tab, nextZoom(tab.zoom, -1)); return true; }
    if (key === '0') { setZoom(tab, 1); return true; }
    if (key === 'tab') {
      const ids = orderedTabIds();
      const idx = ids.indexOf(activeTabId);
      switchTab(ids[(idx + 1) % ids.length]);
      return true;
    }
    if (/^[1-9]$/.test(key)) {
      const ids = orderedTabIds();
      const target = key === '9' ? ids[ids.length - 1] : ids[Number(key) - 1];
      if (target) switchTab(target);
      return true;
    }
  }
  if (mod && !input.shift) {
    if (key === 'j') { send('open-panel', 'downloads'); return true; }
    if (key === 'b') { createTab('starbish://bookmarks'); return true; }
    if (key === ',') { createTab('starbish://settings'); return true; }
    if (key === 'h') { createTab('starbish://shortcuts'); return true; }
    if (key === 'pagedown' || key === 'pageup') {
      const ids = orderedTabIds();
      const idx = ids.indexOf(activeTabId);
      const next = key === 'pagedown'
        ? ids[(idx + 1) % ids.length]
        : ids[(idx - 1 + ids.length) % ids.length];
      if (next) switchTab(next);
      return true;
    }
  }
  if (mod && input.shift) {
    if (key === 'n') { confirmResetIdentity(); return true; }
    if (key === 'b') {
      settings.bookmarksBar = !settings.bookmarksBar;
      writeJson('settings.json', settings);
      send('settings-updated', settings);
      return true;
    }
    if (key === 'delete') { confirmClearData(); return true; }
    if (key === 't') {
      const url = closedTabUrls.pop();
      if (url) createTab(url);
      return true;
    }
    if (key === 'tab') {
      const ids = orderedTabIds();
      const idx = ids.indexOf(activeTabId);
      switchTab(ids[(idx - 1 + ids.length) % ids.length]);
      return true;
    }
  }
  if (input.alt && key === 'home') { loadInTab(tab, settings.homePage || NEWTAB_URL); return true; }
  if (key === 'f6') { send('focus-omnibox'); return true; }
  if (input.alt && key === 'arrowleft') { tab.view.webContents.navigationHistory.goBack(); return true; }
  if (input.alt && key === 'arrowright') { tab.view.webContents.navigationHistory.goForward(); return true; }
  if (key === 'f5') { tab.view.webContents.reload(); return true; }
  if (key === 'escape') {
    if (tab.isLoading) tab.view.webContents.stop();
    send('close-find');
    return true;
  }
  return false;
}

async function confirmClearData() {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['Cancelar', 'Borrar datos'],
    defaultId: 0, cancelId: 0,
    title: 'Borrar datos de navegación',
    message: 'Se borrarán cookies, caché y almacenamiento de esta sesión.',
    detail: 'También se cierra y borra la sesión de Microsoft Rewards si el modo está activo. Tus marcadores explícitos no se tocan. No hay historial que borrar: Starbish no guarda ninguno.',
  });
  if (response !== 1) return false;
  await clearBrowsingData();
  if (searchLib.clearSearchCache) searchLib.clearSearchCache();
  const tab = activeTab(); if (tab) tab.view.webContents.reload();
  return true;
}
async function confirmResetIdentity() {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['Cancelar', 'Nueva Identidad'],
    defaultId: 0, cancelId: 0,
    title: 'Nueva Identidad',
    message: 'Se cerrarán todas las pestañas y se borrará toda la sesión amnésica.',
    detail: 'Cookies, caché, almacenamiento y permisos de sitios vuelven a cero, estilo Mullvad. Tus marcadores explícitos se quedan. La sesión de Microsoft Rewards no se toca; pa’ borrarla usa Borrar datos o Cerrar sesión en ajustes.',
  });
  if (response !== 1) return false;
  await resetIdentity();
  return true;
}
function toggleBookmarkForActive() {
  const tab = activeTab();
  if (!tab || tab.displayUrl === NEWTAB_URL) return;
  if (store.isBookmarked(bookmarks, tab.displayUrl)) {
    bookmarks = store.removeBookmark(bookmarks, tab.displayUrl).list;
  } else {
    bookmarks = store.addBookmark(bookmarks, { title: tab.title, url: tab.displayUrl }).list;
  }
  writeJson('bookmarks.json', bookmarks);
  send('bookmarks-updated', bookmarks);
  notifyTab(tab);
}

async function resetIdentity() {
  for (const id of [...tabs.keys()]) {
    const tab = tabs.get(id);
    if (mainWindow && mainWindow.contentView.children.includes(tab.view)) {
      mainWindow.contentView.removeChildView(tab.view);
    }
    tabs.delete(id);
    send('tab-closed', id);
    try { tab.view.webContents.close(); } catch { /* noop */ }
  }
  tabOrder.length = 0;
  activeTabId = null;
  closedTabUrls.length = 0;
  shieldAllowlist.clear();
  blockedByDomain.clear();
  // Nueva Identidad no toca la sesión Rewards (documentado en UI).
  await clearBrowsingData({ includeRewards: false });
  if (searchLib.clearSearchCache) searchLib.clearSearchCache();
  blockedStats = { totalBlocked: 0, trackersBlocked: 0, adsBlocked: 0 };
  sendShield();
  createTab(NEWTAB_URL);
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 820,
    minHeight: 560,
    backgroundColor: '#080d17',
    title: 'Starbish Browser',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'ui', 'index.html'));
  mainWindow.on('resize', updateBounds);
  mainWindow.webContents.on('did-finish-load', () => {
    send('init-state', {
      bookmarks,
      settings,
      downloads: publicDownloads(),
      shield: shieldPayload(),
      rewards: rewardsPayload(),
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
    });
    if (tabs.size === 0) {
      createTab(process.env.STARBISH_SMOKE_URL || NEWTAB_URL);
    } else {
      for (const tab of tabs.values()) { send('tab-created', tabPayload(tab)); notifyTab(tab); }
    }
  });
  mainWindow.on('closed', () => {
    for (const tab of tabs.values()) {
      try { tab.view.webContents.close(); } catch { /* noop */ }
    }
    tabs.clear();
    mainWindow = null;
  });
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function registerIpc() {
  ipcMain.handle('suggest', async (e, query) => {
    try {
      const transport = await searchTransport();
      return await searchLib.fetchSuggestions(transport.fetchImpl, query, transport.options);
    } catch { return []; }
  });
  ipcMain.handle('navigate', (e, input) => { const t = activeTab(); if (t) loadInTab(t, input); });
  ipcMain.handle('new-tab', (e, url) => createTab(url || NEWTAB_URL).id);
  ipcMain.handle('switch-tab', (e, id) => switchTab(id));
  ipcMain.handle('close-tab', (e, id) => closeTab(id));
  ipcMain.handle('go-back', () => { const t = activeTab(); if (t) t.view.webContents.navigationHistory.goBack(); });
  ipcMain.handle('go-forward', () => { const t = activeTab(); if (t) t.view.webContents.navigationHistory.goForward(); });
  ipcMain.handle('reload-or-stop', () => {
    const t = activeTab();
    if (!t) return;
    if (t.isLoading) t.view.webContents.stop();
    else t.view.webContents.reload();
  });
  ipcMain.handle('go-home', () => { const t = activeTab(); if (t) loadInTab(t, settings.homePage || NEWTAB_URL); });
  ipcMain.handle('tab-action', (e, id, action) => tabAction(id, action));
  ipcMain.handle('tab-context-menu', (e, id) => showTabContextMenu(id));
  ipcMain.handle('reorder-tabs', (e, ids) => {
    const valid = (Array.isArray(ids) ? ids : []).filter((id) => tabs.has(id));
    for (const id of orderedTabIds()) if (!valid.includes(id)) valid.push(id);
    tabOrder.length = 0;
    tabOrder.push(...valid);
    sortTabOrder();
    notifyTabOrder();
  });
  ipcMain.handle('open-internal', (e, page) => {
    if (['settings', 'bookmarks', 'shortcuts', 'newtab'].includes(page)) {
      createTab(`starbish://${page}`);
    }
  });
  ipcMain.handle('shield-site', (e, allowed) => {
    const tab = activeTab();
    const domain = tab ? domainOfUrl(tab.displayUrl) : '';
    if (!domain) return shieldPayload();
    if (allowed) shieldAllowlist.add(domain);
    else shieldAllowlist.delete(domain);
    sendShield();
    if (tab) tab.view.webContents.reload();
    return shieldPayload();
  });
  ipcMain.handle('set-chrome-height', (e, height) => {
    chromeHeight = Math.max(60, Math.min(600, Math.round(Number(height) || chromeHeight)));
    updateBounds();
  });
  ipcMain.handle('find', (e, text, options) => {
    const t = activeTab();
    if (!t || !text) return;
    t.view.webContents.findInPage(String(text), {
      forward: !options || options.forward !== false,
      findNext: Boolean(options && options.findNext),
    });
  });
  ipcMain.handle('stop-find', () => {
    const t = activeTab();
    if (t) t.view.webContents.stopFindInPage('clearSelection');
  });
  ipcMain.handle('zoom', (e, action) => {
    const t = activeTab();
    if (!t) return 1;
    if (action === 'in') setZoom(t, nextZoom(t.zoom, 1));
    else if (action === 'out') setZoom(t, nextZoom(t.zoom, -1));
    else setZoom(t, 1);
    return t.zoom;
  });
  ipcMain.handle('toggle-bookmark', () => toggleBookmarkForActive());
  ipcMain.handle('open-bookmark', (e, url, newTab) => {
    if (!isSafeUrl(url)) return;
    if (newTab) createTab(url);
    else { const t = activeTab(); if (t) loadInTab(t, url); }
  });
  ipcMain.handle('remove-bookmark', (e, url) => {
    bookmarks = store.removeBookmark(bookmarks, url).list;
    writeJson('bookmarks.json', bookmarks);
    send('bookmarks-updated', bookmarks);
    const t = activeTab(); if (t) notifyTab(t);
  });
  ipcMain.handle('set-setting', (e, key, value) => applySetting(key, value));
  ipcMain.handle('get-shield-stats', () => shieldPayload());
  ipcMain.handle('clear-data', () => confirmClearData());
  ipcMain.handle('reset-identity', () => confirmResetIdentity());
  ipcMain.handle('download-action', async (e, id, action) => {
    if (action === 'clear-finished') {
      for (const [did, record] of downloads) {
        if (record.state !== 'progressing') downloads.delete(did);
      }
      send('downloads-updated', publicDownloads());
      return;
    }
    const record = downloads.get(id);
    if (!record) return;
    if (action === 'open' && record.state === 'completed') await shell.openPath(record.path);
    else if (action === 'folder') shell.showItemInFolder(record.path);
    else if (action === 'copy-link' && record.url) clipboard.writeText(record.url);
    else if (action === 'retry' && record.url && record.state !== 'progressing') {
      browseSession.downloadURL(record.url);
    }
    else if (action === 'cancel' && record.state === 'progressing') record.item.cancel();
    else if (action === 'remove') {
      downloads.delete(id);
      send('downloads-updated', publicDownloads());
    }
  });
  ipcMain.handle('open-external', (e, url) => {
    if (isSafeUrl(url)) shell.openExternal(url);
  });
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    bookmarks = (readJson('bookmarks.json', []) || [])
      .map((b) => store.cleanBookmark(b))
      .filter(Boolean);
    settings = store.cleanSettings(readJson('settings.json', {}));
    setupSession();
    registerIpc();
    if (settings.rewardsEnabled) refreshRewardsState(true).catch(() => {});
    createWindow();
    initAdBlocker(); // async: window must not wait on filter lists

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });

    if (SMOKE) {
      const smokeUi = process.env.STARBISH_SMOKE_UI;
      if (smokeUi && mainWindow) {
        setTimeout(() => {
          const clicks = { shield: 'btn-shield', menu: 'btn-menu', downloads: 'btn-downloads' };
          if (clicks[smokeUi]) {
            mainWindow.webContents.executeJavaScript(
              `document.getElementById('${clicks[smokeUi]}').click()`).catch(() => {});
          } else if (smokeUi === 'find') {
            mainWindow.webContents.executeJavaScript(
              `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
               const fi = document.getElementById('find-input');
               fi.value = 'orca'; fi.dispatchEvent(new Event('input', { bubbles: true }));`).catch(() => {});
          }
        }, 2500);
      }
      const waitMs = Number(process.env.STARBISH_SMOKE_WAIT_MS || 9000);
      setTimeout(async () => {
        try {
          const t = activeTab();
          console.log('[SMOKE] title=', t ? t.title : null, 'url=', t ? t.displayUrl : null,
            'shieldReady=', shieldReady, 'blocked=', blockedStats.totalBlocked);
          const shot = process.env.STARBISH_SCREENSHOT;
          if (shot && mainWindow) {
            const withTimeout = (promise, ms) => Promise.race([
              promise,
              new Promise((resolve) => setTimeout(() => resolve(null), ms)),
            ]);
            const chromeImg = await withTimeout(mainWindow.webContents.capturePage(), 8000);
            const pageImg = t ? await withTimeout(t.view.webContents.capturePage(), 8000) : null;
            if (chromeImg) fs.writeFileSync(shot.replace(/\.png$/, '-chrome.png'), chromeImg.toPNG());
            if (pageImg) fs.writeFileSync(shot.replace(/\.png$/, '-page.png'), pageImg.toPNG());
            console.log('[SMOKE] captures chrome=', Boolean(chromeImg), 'page=', Boolean(pageImg));
          }
        } catch (err) {
          console.error('[SMOKE] error', err);
        } finally {
          app.exit(0);
        }
      }, waitMs);
    }
  });

  app.on('window-all-closed', () => {
    // Session is in-memory: closing the app destroys it. Nothing to clean on disk.
    if (process.platform !== 'darwin') app.quit();
  });
}
