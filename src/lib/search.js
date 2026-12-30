'use strict';

// Motor de búsqueda Starbish: la página de resultados es interna
// (starbish://search) y Bing solo actúa como motor por detrás.
// El proceso principal pide el HTML a Bing y aquí se parsea.
// Sin API key: si Bing bloquea o cambia su HTML, el parser devuelve
// cero resultados y la página lo dice, sin inventar nada.
//
// Tipos: all | images | news | videos. Freshness: '' | day | week | month.
// Freshness verificado en vivo (2026-12-29, UA Chrome, es):
//   web:  qft=+filterui:age-lt1440 (día) / lt10080 (semana) / lt43200 (mes)
//   news: qft=interval="7" (24 h) / "8" (7 días) / "9" (30 días),
//         tal como enlaza el propio filtro de Bing Noticias.
//         (filterui:age en /news/search NO filtra: se comprobó en vivo.)

const BING_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TYPES = ['all', 'images', 'news', 'videos'];
const FRESHNESS = ['', 'day', 'week', 'month'];
const WEB_AGE = { day: 'lt1440', week: 'lt10080', month: 'lt43200' };
const NEWS_INTERVAL = { day: '7', week: '8', month: '9' };

function normalizeType(type) {
  return TYPES.includes(type) ? type : 'all';
}
function normalizeFreshness(freshness) {
  return FRESHNESS.includes(freshness) ? freshness : '';
}
function clampPage(page) {
  return Math.max(1, Math.min(20, Math.floor(Number(page) || 1)));
}

// bingSearchUrl(query, page) sigue funcionando (compatibilidad v1.6);
// también bingSearchUrl(query, { page, type, freshness }).
function bingSearchUrl(query, pageOrOptions = 1) {
  const opts = (pageOrOptions && typeof pageOrOptions === 'object')
    ? pageOrOptions : { page: pageOrOptions };
  const page = clampPage(opts.page);
  const type = normalizeType(opts.type);
  const freshness = normalizeFreshness(opts.freshness);
  const params = new URLSearchParams({ q: String(query), setlang: 'es' });

  if (type === 'images') {
    params.set('first', String((page - 1) * 35));
    params.set('count', '35');
    return `https://www.bing.com/images/async?${params.toString()}`;
  }
  if (page > 1) params.set('first', String((page - 1) * 10 + 1));
  if (type === 'news') {
    if (freshness) params.set('qft', `interval="${NEWS_INTERVAL[freshness]}"`);
    return `https://www.bing.com/news/search?${params.toString()}`;
  }
  if (type === 'videos') {
    return `https://www.bing.com/videos/search?${params.toString()}`;
  }
  if (freshness) params.set('qft', `+filterui:age-${WEB_AGE[freshness]}`);
  return `https://www.bing.com/search?${params.toString()}`;
}

function bingSuggestUrl(query) {
  return `https://api.bing.com/qsonhs.aspx?q=${encodeURIComponent(String(query))}`;
}

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  ntilde: 'ñ', Ntilde: 'Ñ', uuml: 'ü', iexcl: '¡', iquest: '¿',
  hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', middot: '·',
};

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (m, name) => (name in ENTITIES ? ENTITIES[name] : m));
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

// Sin scripts/estilos: su texto trae nombres de clases (b_rs, sp_requery…)
// que no son resultados.
function cleanHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<link[^>]*>/gi, ' ');
}

function attr(tag, name) {
  const m = String(tag || '').match(new RegExp(`\\b${name}="([^"]*)"`));
  return m ? decodeEntities(m[1]) : '';
}

// Bing envuelve los enlaces en /ck/a?...&u=a1<base64url del destino>.
// Decodificamos pa' enlazar directo al sitio, sin pasar por Bing.
function decodeBingRedirect(href) {
  const raw = decodeEntities(href || '');
  try {
    const u = new URL(raw, 'https://www.bing.com');
    if (!/(^|\.)bing\.com$/.test(u.hostname)) return raw;
    const param = u.searchParams.get('u') || '';
    if (param.startsWith('a1')) {
      const b64 = param.slice(2).replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const decoded = Buffer.from(padded, 'base64').toString('utf8');
      if (/^https?:\/\//i.test(decoded)) return decoded;
      return null; // verticales internos de Bing (/images, /videos…)
    }
    return null;
  } catch {
    return null;
  }
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isBingUrl(url) {
  return /(^|\.)bing\.com$/i.test(domainOf(url) ? new URL(url).hostname : '');
}

function absoluteHttps(url) {
  const raw = decodeEntities(url || '').trim();
  if (raw.startsWith('//')) return `https:${raw}`;
  return raw;
}

// Fecha al inicio del snippet ("28 dic 2026 · …", "Hace 3 horas · …").
const DATE_PREFIX = /^\s*((?:hace\s+[^·\-—]{2,30})|(?:\d+\s+(?:minutes?|hours?|days?|weeks?|months?|years?)\s+ago)|(?:\d{1,2}\s+(?:de\s+)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|sept|oct|nov|dic)[a-z]*\.?\s+(?:de\s+)?\d{4})|(?:\d{1,2}\/\d{1,2}\/\d{4}))\s*[·\-—]\s*/i;

function parseBingHtml(html) {
  const source = cleanHtml(html);
  const results = [];
  const seen = new Set();

  const blockRe = /<li class="b_algo"[^>]*>([\s\S]*?)<\/li>/g;
  let block;
  while ((block = blockRe.exec(source)) !== null) {
    const inner = block[1];
    const link = inner.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    const url = decodeBingRedirect(link[1]);
    if (!url || seen.has(url)) continue;
    const title = stripTags(link[2]);
    if (!title) continue;
    const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    const citeMatch = inner.match(/<cite[^>]*>([\s\S]*?)<\/cite>/);
    let snippet = snippetMatch ? stripTags(snippetMatch[1]) : '';

    let date = '';
    const dateEl = inner.match(/class="[^"]*(?:news_dt|b_dt)[^"]*"[^>]*>([\s\S]*?)<\//);
    if (dateEl) date = stripTags(dateEl[1]);
    if (date && snippet.toLowerCase().startsWith(date.toLowerCase())) {
      snippet = snippet.slice(date.length).replace(/^\s*[·\-—]\s*/, '').trim();
    }
    const dm = snippet.match(DATE_PREFIX);
    if (dm) {
      if (!date) date = dm[1].trim();
      snippet = snippet.slice(dm[0].length).trim();
    }

    // Sitelinks / deep links: enlaces extra únicos dentro del bloque.
    const sitelinks = [];
    const seenLinks = new Set([url]);
    const aRe = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let a;
    while ((a = aRe.exec(inner)) !== null && sitelinks.length < 6) {
      const href = decodeBingRedirect(a[1]);
      if (!href || seenLinks.has(href) || isBingUrl(href)) continue;
      const text = stripTags(a[2]);
      if (text.length < 2 || text.length > 80) continue;
      if (text === title || text.includes('http')) continue;
      seenLinks.add(href);
      sitelinks.push({ title: text, url: href });
    }

    seen.add(url);
    results.push({
      title,
      url,
      domain: domainOf(url),
      display: citeMatch ? stripTags(citeMatch[1]) : domainOf(url),
      snippet,
      date,
      sitelinks,
    });
  }

  const countMatch = source.match(/class="sb_count"[^>]*>([^<]+)</);
  const count = countMatch ? stripTags(countMatch[1]) : '';

  // Destacado (respuesta/entidad) si Bing lo trae en un b_ans.
  let featured = null;
  const ansMatch = source.match(/<li class="[^"]*b_ans[^"]*"[^>]*>([\s\S]*?)<\/li>/)
    || source.match(/<div class="[^"]*b_ans[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/li>/);
  if (ansMatch) {
    const inner = ansMatch[1];
    const h = inner.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    const firstLink = inner.match(/<a[^>]+href="([^"]+)"/);
    const url = firstLink ? decodeBingRedirect(firstLink[1]) : null;
    const text = stripTags(inner);
    if (text.length > 30) {
      featured = {
        title: h ? stripTags(h[1]) : '',
        text: text.slice(0, 600),
        url: url && !isBingUrl(url) ? url : '',
      };
    }
  }

  // "Quisiste decir": bloque sp_requery o patrones de texto reales.
  let didYouMean = '';
  const rq = source.match(/class="[^"]*sp_requery[^"]*"[\s\S]{0,1200}?<a[^>]+href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/);
  if (rq) {
    didYouMean = stripTags(rq[2]);
    if (!didYouMean) {
      try { didYouMean = new URL(decodeEntities(rq[1]), 'https://www.bing.com').searchParams.get('q') || ''; } catch { /* sin corrección */ }
    }
  }
  if (!didYouMean) {
    const pat = source.match(/(?:Quisiste decir|Mostrando resultados para|Did you mean)[:\s]*<a[^>]*>([\s\S]*?)<\/a>/i);
    if (pat) didYouMean = stripTags(pat[1]);
  }

  const related = [];
  const rsIdx = source.search(/class="[^"]*\bb_rs\b/);
  if (rsIdx >= 0) {
    const chunk = source.slice(rsIdx, rsIdx + 6000);
    const relRe = /<a[^>]*>([\s\S]*?)<\/a>/g;
    let rel;
    while ((rel = relRe.exec(chunk)) !== null && related.length < 8) {
      const text = stripTags(rel[1]);
      if (text && text.length > 2 && !related.includes(text)) related.push(text);
    }
  }

  return { results, count, featured, related, didYouMean };
}

function parseBingImages(html) {
  const source = cleanHtml(html);
  const images = [];
  const seen = new Set();
  const re = /<a[^>]*class="iusc"[^>]*>/g;
  let m;
  while ((m = re.exec(source)) !== null && images.length < 60) {
    let data = null;
    try { data = JSON.parse(attr(m[0], 'm')); } catch { continue; }
    if (!data) continue;
    const sourceUrl = absoluteHttps(data.purl || '');
    const imageUrl = absoluteHttps(data.murl || '');
    const thumb = absoluteHttps(data.turl || '');
    if (!/^https?:\/\//i.test(sourceUrl) || isBingUrl(sourceUrl)) continue;
    if (!/^https?:\/\//i.test(imageUrl) || seen.has(imageUrl)) continue;
    seen.add(imageUrl);
    images.push({
      title: stripTags(data.t || data.desc || ''),
      desc: stripTags(data.desc || ''),
      sourceUrl,
      imageUrl,
      thumb: /^https?:\/\//i.test(thumb) ? thumb : imageUrl,
      domain: domainOf(sourceUrl),
    });
  }
  return images;
}

function parseBingNews(html) {
  const source = cleanHtml(html);
  const news = [];
  const seen = new Set();
  const starts = [...source.matchAll(/<div class="news-card(?:\s[^"]*)?"[^>]*>/g)];
  for (let i = 0; i < starts.length && news.length < 30; i += 1) {
    const start = starts[i].index;
    const end = i + 1 < starts.length ? starts[i + 1].index : start + 8000;
    const card = source.slice(start, Math.min(end, start + 8000));
    const openTag = starts[i][0];
    const url = absoluteHttps(attr(openTag, 'data-url') || attr(openTag, 'url'));
    if (!/^https?:\/\//i.test(url) || isBingUrl(url) || seen.has(url)) continue;
    const title = stripTags(attr(openTag, 'data-title') || attr(openTag, 'title'));
    if (!title) continue;
    const author = stripTags(attr(openTag, 'data-author'));
    const snip = card.match(/<div class="snippet"([^>]*)>([\s\S]*?)<\/div>/);
    const snippet = snip ? stripTags(attr(snip[1], 'title') || snip[2]) : '';
    const dateM = card.match(/<span[^>]*aria-label="([^"]*)"[^>]*>([^<]*)<\/span>/);
    const thumbM = card.match(/data-src-hq="([^"]+)"/) || card.match(/<img[^>]+src="(https?:[^"]+)"/);
    seen.add(url);
    news.push({
      title,
      url,
      source: author || domainOf(url),
      domain: domainOf(url),
      snippet,
      date: dateM ? stripTags(dateM[2]) : '',
      dateLabel: dateM ? decodeEntities(dateM[1]) : '',
      thumb: thumbM ? absoluteHttps(thumbM[1]) : '',
    });
  }
  return news;
}

function parseBingVideos(html) {
  const source = cleanHtml(html);
  const videos = [];
  const seen = new Set();
  // Tarjeta real actual: <a class="mc_vtvc_link"><div class="mc_vtvc_con_rc"
  // ourl="…">…<div class="vrhdata" vrhm="{json murl/vt/du}">. Se acepta
  // también el formato viejo con mmeta="{json murl/turl}".
  const starts = [...source.matchAll(/mc_vtvc(?:_con_rc|_link)?["\s>]/g)]
    .map((m) => source.lastIndexOf('<a ', m.index))
    .filter((idx, i, arr) => idx >= 0 && arr.indexOf(idx) === i);
  for (let i = 0; i < starts.length && videos.length < 40; i += 1) {
    const start = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1] : start + 9000;
    const card = source.slice(start, Math.min(end, start + 9000));
    if (!card.includes('mc_vtvc')) continue;

    let meta = {};
    const vrhm = card.match(/vrhm="([^"]+)"/) || card.match(/mmeta="([^"]+)"/);
    if (vrhm) { try { meta = JSON.parse(decodeEntities(vrhm[1])); } catch { meta = {}; } }
    const ourl = card.match(/ourl="([^"]+)"/);
    const url = absoluteHttps(meta.murl || (ourl ? decodeEntities(ourl[1]) : ''));
    if (!/^https?:\/\//i.test(url) || isBingUrl(url) || seen.has(url)) continue;

    const titleM = card.match(/class="mc_vtvc_title[^"]*"[^>]*title="([^"]*)"/)
      || card.match(/class="mc_vtvc_title[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const title = stripTags(meta.vt || (titleM ? titleM[1] : ''));
    if (!title) continue;

    const durM = card.match(/class="mc_bc_rc items"[^>]*>([^<]+)</);
    const viewsM = card.match(/class="meta_vc_content"[^>]*>([^<]+)</);
    const dateM = card.match(/class="meta_pd_content"[^>]*>([^<]+)</);
    const rows = [...card.matchAll(/class="mc_vtvc_meta_row"[^>]*>([\s\S]*?)<\/div>/g)]
      .map((r) => [...r[1].matchAll(/<span[^>]*>([^<]+)<\/span>/g)].map((s) => stripTags(s[1])).filter(Boolean));
    const sourceRow = rows.find((r) => r.length && !/visualizaciones|views/i.test(r.join(' '))) || [];
    const thumbM = card.match(/data-src="(https?:[^"]+)"/) || card.match(/<img[^>]+src="(https?:[^"]+)"/);

    seen.add(url);
    videos.push({
      title,
      url,
      domain: domainOf(url),
      thumb: absoluteHttps(meta.turl || (thumbM ? thumbM[1] : '')),
      duration: stripTags(durM ? durM[1] : (meta.du || '')),
      views: viewsM ? stripTags(viewsM[1]) : '',
      date: dateM ? stripTags(dateM[1]) : '',
      source: sourceRow[0] || domainOf(url),
      channel: sourceRow[1] || '',
    });
  }
  return videos;
}

function parseSuggestions(jsonText) {
  try {
    const data = JSON.parse(String(jsonText || ''));
    const groups = (data && data.AS && data.AS.Results) || [];
    const out = [];
    for (const group of groups) {
      for (const s of group.Suggests || []) {
        if (s && s.Txt && !out.includes(s.Txt)) out.push(s.Txt);
      }
    }
    return out.slice(0, 8);
  } catch {
    return [];
  }
}

// Resaltado: parte el texto en [{text, match}] según términos de la
// consulta (sin acentos ni mayúsculas). La página crea <mark> con DOM.
function fold(text) {
  return String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function highlightParts(query, text) {
  const value = String(text || '');
  if (!value) return [];
  const terms = [...new Set(fold(query).split(/[^a-z0-9ñ]+/i).filter((t) => t.length >= 2))]
    .sort((a, b) => b.length - a.length);
  if (!terms.length) return [{ text: value, match: false }];
  const folded = fold(value);
  const pattern = new RegExp(terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const parts = [];
  let last = 0;
  let m;
  while ((m = pattern.exec(folded)) !== null) {
    if (m.index > last) parts.push({ text: value.slice(last, m.index), match: false });
    parts.push({ text: value.slice(m.index, m.index + m[0].length), match: true });
    last = m.index + m[0].length;
    if (m[0].length === 0) pattern.lastIndex += 1;
  }
  if (last < value.length) parts.push({ text: value.slice(last), match: false });
  return parts.length ? parts : [{ text: value, match: false }];
}

// --- Fetch con timeout, reintentos y caché de sesión en memoria ---
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 50;
const cache = new Map();

function clearSearchCache() { cache.clear(); }

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) { cache.delete(key); return null; }
  cache.delete(key); cache.set(key, hit); // LRU simple
  return hit.data;
}
function cacheSet(key, data) {
  cache.delete(key);
  cache.set(key, { at: Date.now(), data });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function fetchWithTimeout(fetchImpl, url, timeoutMs, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = {
    'User-Agent': BING_UA,
    'Accept-Language': 'es-DO,es;q=0.9,en;q=0.7',
    Accept: 'text/html',
  };
  // Solo con modo Rewards activo y sesión iniciada (lo decide main.js):
  // las cookies de Microsoft viajan pa' que los puntos se acrediten.
  // Sin cookieHeader la petición es anónima, como siempre.
  if (options.cookieHeader) headers.Cookie = options.cookieHeader;
  try {
    return await fetchImpl(url, {
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSearch(fetchImpl, query, pageOrOptions = 1) {
  const opts = (pageOrOptions && typeof pageOrOptions === 'object')
    ? pageOrOptions : { page: pageOrOptions };
  const page = clampPage(opts.page);
  const type = normalizeType(opts.type);
  const freshness = normalizeFreshness(opts.freshness);
  const timeoutMs = opts.timeoutMs || 12000;
  const delays = opts.retryDelays || [400, 1200];

  // La caché separa anónimo de Rewards: un resultado cacheado sin sesión
  // no debe tapar una búsqueda que con Rewards sí acreditaría puntos,
  // ni al revés.
  const key = `${opts.rewards ? 'rewards' : 'anon'}|${type}|${freshness}|${page}|${String(query).trim().toLowerCase()}`;
  const cached = cacheGet(key);
  if (cached) return { ...cached, fromCache: true };

  const url = bingSearchUrl(query, { page, type, freshness });
  let lastError = null;
  for (let attempt = 0; attempt <= Math.max(delays.length, 5); attempt += 1) {
    try {
      const res = await fetchWithTimeout(fetchImpl, url, timeoutMs, opts);
      if (!res.ok) {
        const err = new Error(`Bing respondió ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const html = await res.text();
      const base = {
        type, results: [], images: [], news: [], videos: [],
        count: '', featured: null, related: [], didYouMean: '', fromCache: false,
      };
      let data = base;
      if (type === 'images') data = { ...base, images: parseBingImages(html) };
      else if (type === 'news') data = { ...base, news: parseBingNews(html) };
      else if (type === 'videos') data = { ...base, videos: parseBingVideos(html) };
      else data = { ...base, ...parseBingHtml(html) };
      const total = data.results.length + data.images.length
        + data.news.length + data.videos.length;
      if (total === 0 && attempt < 5) {
        // Bing a veces responde 200 con página vacía/bloqueo suave: reintenta.
        await sleep(delays[Math.min(attempt, delays.length - 1)] + attempt * 500);
        continue;
      }
      if (total > 0) cacheSet(key, data);
      return data;
    } catch (err) {
      lastError = err;
      const retryable = !err.status || err.status >= 500;
      if (!retryable || attempt >= delays.length) throw err;
      await sleep(delays[attempt]);
    }
  }
  throw lastError;
}

async function fetchSuggestions(fetchImpl, query, options = {}) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  try {
    const res = await fetchWithTimeout(fetchImpl, bingSuggestUrl(q), 2500, options);
    if (!res.ok) return [];
    return parseSuggestions(await res.text());
  } catch {
    return [];
  }
}

module.exports = {
  BING_UA, TYPES, FRESHNESS,
  normalizeType, normalizeFreshness,
  bingSearchUrl, bingSuggestUrl, decodeBingRedirect,
  parseBingHtml, parseBingImages, parseBingNews, parseBingVideos,
  parseSuggestions, highlightParts,
  fetchSearch, fetchSuggestions, clearSearchCache, stripTags,
};
