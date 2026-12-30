'use strict';

// Pure helpers for bookmarks/settings. Persistence (fs) lives in main.js;
// nothing here touches browsing history — Starbish keeps none.

function cleanBookmark(input) {
  if (!input || typeof input.url !== 'string') return null;
  let url;
  try {
    url = new URL(input.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const title = String(input.title || url.hostname).trim().slice(0, 200) || url.hostname;
  return { title, url: url.href, addedAt: Number(input.addedAt) || Date.now() };
}

function addBookmark(list, input) {
  const bm = cleanBookmark(input);
  if (!bm) return { list: Array.isArray(list) ? list : [], added: false };
  const current = Array.isArray(list) ? list : [];
  if (current.some((b) => b.url === bm.url)) return { list: current, added: false };
  return { list: [...current, bm], added: true };
}

function removeBookmark(list, url) {
  const current = Array.isArray(list) ? list : [];
  const next = current.filter((b) => b.url !== url);
  return { list: next, removed: next.length !== current.length };
}

function renameBookmark(list, url, title) {
  const current = Array.isArray(list) ? list : [];
  const clean = String(title == null ? '' : title).trim().slice(0, 200);
  if (!clean) return { list: current, renamed: false };
  let renamed = false;
  const next = current.map((b) => {
    if (b.url !== url) return b;
    renamed = true;
    return { ...b, title: clean };
  });
  return { list: renamed ? next : current, renamed };
}

function searchBookmarks(list, query) {
  const current = Array.isArray(list) ? list : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return current.slice();
  return current.filter((b) =>
    b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q));
}

function isBookmarked(list, url) {
  return Array.isArray(list) && list.some((b) => b.url === url);
}

const DEFAULT_SETTINGS = {
  shieldEnabled: true,
  bookmarksBar: true,
  defaultZoom: 1,
  homePage: 'starbish://newtab',
  // Modo Rewards: APAGADO por defecto. Activarlo asocia las búsquedas a
  // la cuenta Microsoft pa' sumar puntos; ver src/lib/rewards.js.
  rewardsEnabled: false,
};

function cleanHomePage(value) {
  const v = String(value || '').trim();
  if (v === 'starbish://newtab' || v === 'starbish://search') return v;
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch { /* fall through */ }
  return DEFAULT_SETTINGS.homePage;
}

function cleanSettings(input) {
  const s = input && typeof input === 'object' ? input : {};
  const zoom = Number(s.defaultZoom);
  return {
    shieldEnabled: s.shieldEnabled !== false,
    bookmarksBar: s.bookmarksBar !== false,
    defaultZoom: Number.isFinite(zoom) && zoom >= 0.5 && zoom <= 2 ? zoom : 1,
    homePage: cleanHomePage(s.homePage),
    rewardsEnabled: s.rewardsEnabled === true,
  };
}

module.exports = {
  cleanBookmark, addBookmark, removeBookmark, renameBookmark, searchBookmarks,
  isBookmarked, DEFAULT_SETTINGS, cleanSettings, cleanHomePage,
};
