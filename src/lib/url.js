'use strict';

const NEWTAB_URL = 'starbish://newtab';
const SEARCH_URL = 'starbish://search';
const INTERNAL_HOSTS = new Set(['newtab', 'search', 'settings', 'bookmarks', 'shortcuts']);

// Buscador Starbish: la búsqueda vive en starbish://search, nunca en bing.com.
// Bing es solo el motor por detrás (ver src/lib/search.js).
function searchUrl(query, page = 1, options = {}) {
  const params = new URLSearchParams({ q: String(query == null ? '' : query) });
  const p = Math.floor(Number(page) || 1);
  if (options.type && options.type !== 'all') params.set('type', options.type);
  if (options.freshness) params.set('fresh', options.freshness);
  if (p > 1) params.set('page', String(p));
  return `${SEARCH_URL}?${params.toString()}`;
}

function isSearchUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'starbish:' && u.hostname === 'search';
  } catch { return false; }
}

// Schemes the omnibox / window.open are allowed to navigate to.
// file:, javascript:, data:, chrome:, devtools: etc. are never accepted
// from typed input or from web content.
const SAFE_SCHEMES = new Set(['http:', 'https:', 'about:']);

function isSafeUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol === 'about:') return u.href === 'about:blank';
    if (u.protocol === 'starbish:') return INTERNAL_HOSTS.has(u.hostname);
    return SAFE_SCHEMES.has(u.protocol);
  } catch {
    return false;
  }
}

function looksLikeHost(input) {
  if (/\s/.test(input)) return false;
  // localhost[:port][/path]
  if (/^localhost(:\d{1,5})?([/?#].*)?$/i.test(input)) return true;
  // IPv4[:port][/path]
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?([/?#].*)?$/.test(input)) return true;
  // domain.tld[:port][/path] — TLD of 2+ letters, no spaces
  return /^([a-z0-9-]+\.)+[a-z]{2,}(:\d{1,5})?([/?#].*)?$/i.test(input);
}

/**
 * Turn omnibox input into a navigable URL.
 * - Explicit http(s) URLs pass through.
 * - Bare hosts get https:// (http:// only for localhost / private IPs).
 * - Anything else (including file:, javascript:, data:) becomes a Starbish search.
 */
function normalizeInput(raw) {
  const input = String(raw == null ? '' : raw).trim();
  if (!input) return NEWTAB_URL;
  if (input === NEWTAB_URL) return NEWTAB_URL;
  if (isSearchUrl(input)) return input;
  const internal = input.match(/^starbish:\/\/(settings|bookmarks|shortcuts)\/?(#[a-z0-9-]+)?$/i);
  if (internal) {
    return `starbish://${internal[1].toLowerCase()}${internal[2] ? internal[2].toLowerCase() : ''}`;
  }

  if (/^https?:\/\//i.test(input)) {
    try {
      return new URL(input).href;
    } catch {
      return searchUrl(input);
    }
  }

  if (looksLikeHost(input)) {
    const isLocal = /^localhost([:/?#]|$)/i.test(input) ||
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(input);
    try {
      return new URL((isLocal ? 'http://' : 'https://') + input).href;
    } catch {
      return searchUrl(input);
    }
  }

  return searchUrl(input);
}

function securityState(url) {
  if (!url || url === NEWTAB_URL || url.startsWith('file://')) return 'internal';
  try {
    const u = new URL(url);
    if (u.protocol === 'https:') return 'secure';
    if (u.protocol === 'http:') {
      return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)
        ? 'local'
        : 'insecure';
    }
    return 'internal';
  } catch {
    return 'internal';
  }
}

const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

function nextZoom(current, direction) {
  const cur = Number(current) || 1;
  if (direction > 0) {
    const next = ZOOM_STEPS.find((z) => z > cur + 0.001);
    return next == null ? ZOOM_STEPS[ZOOM_STEPS.length - 1] : next;
  }
  const prev = [...ZOOM_STEPS].reverse().find((z) => z < cur - 0.001);
  return prev == null ? ZOOM_STEPS[0] : prev;
}

module.exports = { NEWTAB_URL, SEARCH_URL, INTERNAL_HOSTS, searchUrl, isSearchUrl, isSafeUrl, looksLikeHost, normalizeInput, securityState, nextZoom, ZOOM_STEPS };
