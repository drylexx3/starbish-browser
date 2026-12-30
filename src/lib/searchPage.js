'use strict';

// Página interna de resultados Starbish (starbish://search).
// Shell sobrio que carga datos de starbish://api/search y renderiza con
// DOM seguro (textContent, nunca innerHTML con datos). Bing es solo el
// motor por detrás; todo enlace sale directo al sitio.

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const MARK = '<svg viewBox="0 0 96 96" aria-hidden="true"><path d="M34 16 Q30 4 17 2 Q25 11 27 24 Q30 19 34 16Z" fill="#2f7bff"/><path d="M67 19 A34 34 0 1 0 70 73" fill="none" stroke="#2f7bff" stroke-width="10" stroke-linecap="round"/><path d="M24 62 A27 27 0 0 0 58 74" fill="none" stroke="#7db3ec" stroke-width="3.5" stroke-linecap="round"/><ellipse cx="57" cy="16" rx="6" ry="3" transform="rotate(-22 57 16)" fill="#f2f6ff"/><path d="M29 54 Q19 61 21 73 Q30 69 34 59 Q31 55 29 54Z" fill="#f2f6ff"/><path d="M70 67 Q82 62 88 51 Q81 66 75 70 Q85 74 89 85 Q78 84 69 74Z" fill="#7db3ec"/><path d="M48 32 L52.4 43.6 L64 48 L52.4 52.4 L48 64 L43.6 52.4 L32 48 L43.6 43.6 Z" fill="#f2f6ff"/></svg>';

const TABS = [
  ['all', 'Todo'], ['images', 'Imágenes'], ['news', 'Noticias'], ['videos', 'Videos'],
];
const FRESH_CHIPS = [
  ['', 'Cualquier momento'], ['day', 'Últimas 24 horas'],
  ['week', 'Última semana'], ['month', 'Último mes'],
];

function searchHref(query, page = 1, type = 'all', freshness = '') {
  const params = new URLSearchParams({ q: String(query) });
  if (type && type !== 'all') params.set('type', type);
  if (freshness) params.set('fresh', freshness);
  if (page > 1) params.set('page', String(page));
  return `starbish://search?${params.toString()}`;
}

function renderSearchPage({ query, page = 1, type = 'all', freshness = '' } = {}) {
  const q = String(query || '');
  const activeType = TABS.some(([t]) => t === type) ? type : 'all';
  const activeFresh = FRESH_CHIPS.some(([f]) => f === freshness) ? freshness : '';
  const showFresh = activeType === 'all' || activeType === 'news';
  const wide = activeType === 'images' || activeType === 'videos';

  const tabs = TABS.map(([t, label]) => {
    const active = t === activeType;
    return `<a class="tab${active ? ' active' : ''}" href="${esc(searchHref(q, 1, t, showFresh || t === 'all' || t === 'news' ? activeFresh : ''))}"${active ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('');

  const chips = showFresh ? `<nav class="chips" aria-label="Filtrar por tiempo">${FRESH_CHIPS.map(([f, label]) => {
    const active = f === activeFresh;
    return `<a class="chip${active ? ' active' : ''}" href="${esc(searchHref(q, 1, activeType, f))}"${active ? ' aria-current="true"' : ''}>${label}</a>`;
  }).join('')}</nav>` : '';

  const state = JSON.stringify({ query: q, page, type: activeType, freshness: activeFresh })
    .replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action starbish:; connect-src starbish:">
<title>${esc(q)} — Buscar en Starbish</title>
<style>
  :root {
    --bg: #070b14; --panel: #0c1322; --panel-2: #101a2e;
    --line: rgba(148,184,255,.13); --line-strong: rgba(148,184,255,.24);
    --text: #eef4ff; --muted: #93a7c4; --faint: #6d82a3;
    --accent: #2f7bff; --accent-soft: #8fc0f2; --mark: rgba(47,123,255,.28);
  }
  * { box-sizing: border-box; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
  body { margin: 0; background: var(--bg); color: var(--text); min-height: 100vh;
    -webkit-font-smoothing: antialiased; }
  header { position: sticky; top: 0; z-index: 10; background: rgba(7,11,20,.92);
    backdrop-filter: blur(14px); border-bottom: 1px solid var(--line); }
  .head-row { display: flex; align-items: center; gap: 22px; padding: 15px 32px 0; }
  .brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--text); flex: none; }
  .brand svg { width: 36px; height: 36px; }
  .brand strong { font-size: 18px; font-weight: 650; letter-spacing: -.2px; }
  form { display: flex; align-items: center; flex: 1; max-width: 660px; position: relative;
    background: var(--panel); border: 1px solid var(--line-strong); border-radius: 999px;
    padding: 4px 4px 4px 20px; gap: 10px; transition: border-color .16s ease, box-shadow .16s ease; }
  form:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(47,123,255,.18); }
  form input { flex: 1; min-width: 0; background: transparent; border: none; outline: none;
    color: var(--text); font-size: 16px; caret-color: var(--accent-soft); }
  form button { flex: none; background: #2f6fd6; color: #fff; border: none; border-radius: 999px;
    padding: 10px 24px; font-size: 14px; font-weight: 650; cursor: pointer; transition: background .15s ease; }
  form button:hover { background: #3579e0; }
  .suggest { position: absolute; top: calc(100% + 8px); left: 0; right: 0; background: var(--panel-2);
    border: 1px solid var(--line-strong); border-radius: 16px; padding: 6px; display: none;
    box-shadow: 0 24px 56px rgba(0,0,0,.5); }
  .suggest.open { display: block; }
  .suggest a { display: flex; align-items: center; gap: 10px; padding: 9px 14px; border-radius: 10px;
    color: #dbeafe; text-decoration: none; font-size: 14.5px; }
  .suggest a:hover, .suggest a.active { background: rgba(47,123,255,.15); }
  .tabs { display: flex; gap: 4px; padding: 12px 32px 0; margin-left: 58px; }
  .tab { color: var(--muted); text-decoration: none; font-size: 14px; font-weight: 550;
    padding: 8px 14px 11px; border-bottom: 2px solid transparent; transition: color .15s ease; }
  .tab:hover { color: var(--text); }
  .tab.active { color: var(--accent-soft); border-bottom-color: var(--accent); }
  .wrap { max-width: 760px; margin: 0 auto; padding: 22px 32px 60px; }
  .wrap.wide { max-width: 1180px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 2px 0 20px; }
  .chip { color: var(--muted); text-decoration: none; font-size: 13px; padding: 6px 14px;
    border: 1px solid var(--line); border-radius: 999px; background: var(--panel);
    transition: color .15s ease, border-color .15s ease; }
  .chip:hover { color: var(--text); border-color: var(--line-strong); }
  .chip.active { color: #fff; background: #2f6fd6; border-color: #2f6fd6; }
  .count { color: var(--faint); font-size: 13px; margin: 0 0 18px; }
  .dym { color: var(--muted); font-size: 14.5px; margin: 0 0 18px; }
  .dym a { color: var(--accent-soft); font-weight: 650; text-decoration: none; }
  .dym a:hover { text-decoration: underline; }
  .featured { background: var(--panel); border: 1px solid var(--line);
    border-left: 3px solid var(--accent); border-radius: 14px; padding: 18px 22px; margin-bottom: 26px; }
  .featured h2 { margin: 0 0 8px; font-size: 18px; font-weight: 650; }
  .featured p { margin: 0; line-height: 1.65; color: #c9d9f2; font-size: 15px; }
  .featured a { color: var(--accent-soft); }
  .result { padding: 17px 0 19px; border-bottom: 1px solid rgba(148,184,255,.08); }
  .result-head { display: flex; align-items: center; gap: 10px; text-decoration: none; margin-bottom: 7px; }
  .favicon { width: 28px; height: 28px; flex: none; display: inline-flex; align-items: center;
    justify-content: center; background: var(--panel-2); border: 1px solid var(--line);
    border-radius: 50%; color: var(--accent-soft); font-size: 13px; font-weight: 700; }
  .result-meta { display: flex; flex-direction: column; min-width: 0; }
  .result-domain { color: var(--text); font-size: 13.5px; }
  .result-display { color: var(--faint); font-size: 12px; white-space: nowrap; overflow: hidden;
    text-overflow: ellipsis; max-width: 560px; }
  .result h2 { margin: 0 0 5px; font-size: 20px; font-weight: 600; line-height: 1.32; letter-spacing: -.1px; }
  .result h2 a { color: var(--accent-soft); text-decoration: none; }
  .result h2 a:hover { text-decoration: underline; text-underline-offset: 3px; }
  .result p { margin: 0; color: #b9c9de; font-size: 14.5px; line-height: 1.58; }
  .result .date { color: var(--faint); }
  mark { background: var(--mark); color: inherit; border-radius: 3px; padding: 0 1px; }
  .sitelinks { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 10px; }
  .sitelinks a { color: var(--accent-soft); text-decoration: none; font-size: 13.5px; }
  .sitelinks a:hover { text-decoration: underline; text-underline-offset: 3px; }
  .related { margin-top: 34px; }
  .related h3 { font-size: 15px; font-weight: 650; margin: 0 0 13px; }
  .related-list { display: flex; flex-wrap: wrap; gap: 8px; }
  .related-list a { color: #dbeafe; text-decoration: none; background: var(--panel);
    border: 1px solid var(--line); border-radius: 999px; padding: 8px 16px; font-size: 13.5px;
    transition: border-color .15s ease, transform .15s ease; }
  .related-list a:hover { border-color: var(--line-strong); transform: translateY(-1px); }
  .grid-images { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 18px; }
  .img-card { background: var(--panel); border: 1px solid var(--line); border-radius: 14px;
    overflow: hidden; transition: border-color .16s ease, transform .16s ease; }
  .img-card:hover { border-color: var(--line-strong); transform: translateY(-2px); }
  .img-card .thumb { display: block; aspect-ratio: 4 / 3; background: var(--panel-2); }
  .img-card img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .img-meta { padding: 11px 13px 13px; }
  .img-title { font-size: 13.5px; line-height: 1.4; color: var(--text); text-decoration: none;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .img-title:hover { color: var(--accent-soft); }
  .img-sub { display: flex; justify-content: space-between; gap: 8px; margin-top: 7px;
    font-size: 12px; color: var(--faint); }
  .img-sub a { color: var(--accent-soft); text-decoration: none; flex: none; }
  .img-sub a:hover { text-decoration: underline; }
  .news-card { display: flex; gap: 18px; padding: 18px 0; border-bottom: 1px solid rgba(148,184,255,.08); }
  .news-body { flex: 1; min-width: 0; }
  .news-source { color: var(--accent-soft); font-size: 12.5px; font-weight: 650;
    letter-spacing: .4px; text-transform: uppercase; margin: 0 0 6px; }
  .news-source .when { color: var(--faint); font-weight: 500; text-transform: none; letter-spacing: 0; }
  .news-card h2 { margin: 0 0 6px; font-size: 18.5px; font-weight: 600; line-height: 1.35; }
  .news-card h2 a { color: var(--text); text-decoration: none; }
  .news-card h2 a:hover { color: var(--accent-soft); }
  .news-card p { margin: 0; color: #b9c9de; font-size: 14px; line-height: 1.55; }
  .news-thumb { flex: none; width: 168px; height: 104px; border-radius: 12px; overflow: hidden;
    background: var(--panel-2); border: 1px solid var(--line); }
  .news-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .grid-videos { display: grid; grid-template-columns: repeat(auto-fill, minmax(264px, 1fr)); gap: 20px; }
  .vid-card { text-decoration: none; color: var(--text); display: block;
    transition: transform .16s ease; }
  .vid-card:hover { transform: translateY(-2px); }
  .vid-thumb { position: relative; aspect-ratio: 16 / 9; border-radius: 14px; overflow: hidden;
    background: var(--panel-2); border: 1px solid var(--line); }
  .vid-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .vid-dur { position: absolute; right: 8px; bottom: 8px; background: rgba(4,8,16,.85); color: #fff;
    font-size: 12px; font-weight: 650; padding: 2px 7px; border-radius: 6px; }
  .vid-title { font-size: 15px; font-weight: 600; line-height: 1.4; margin: 11px 0 5px;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .vid-card:hover .vid-title { color: var(--accent-soft); }
  .vid-meta { color: var(--faint); font-size: 12.5px; line-height: 1.5; }
  .pager { display: flex; align-items: center; justify-content: space-between; margin-top: 38px; }
  .pager-page { color: var(--faint); font-size: 13px; }
  .btn { display: inline-block; background: #2f6fd6; color: #fff; text-decoration: none; border: none;
    border-radius: 999px; padding: 10px 22px; font-size: 14px; font-weight: 650; cursor: pointer; }
  .btn:hover { background: #3579e0; }
  .btn-ghost { background: var(--panel); color: #dbeafe; border: 1px solid var(--line-strong); }
  .btn-ghost:hover { border-color: rgba(125,179,236,.55); background: var(--panel); }
  .empty { padding: 44px 0; max-width: 560px; }
  .empty h2 { font-size: 24px; font-weight: 650; margin: 0 0 12px; letter-spacing: -.3px; }
  .empty p { color: #b9c9de; line-height: 1.65; }
  .empty-actions { display: flex; gap: 10px; margin-top: 22px; }
  .skel { padding: 8px 0; }
  .skel-bar { height: 13px; border-radius: 7px; background: var(--panel-2); margin: 12px 0;
    animation: pulse 1.5s ease-in-out infinite; }
  .skel-bar.w40 { width: 40%; } .skel-bar.w70 { width: 70%; height: 19px; } .skel-bar.w90 { width: 90%; }
  .skel-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 18px; }
  .skel-card { aspect-ratio: 4 / 3; border-radius: 14px; background: var(--panel-2);
    animation: pulse 1.5s ease-in-out infinite; }
  @keyframes pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
  footer { color: var(--faint); font-size: 12px; margin-top: 46px; line-height: 1.65; }
  a:focus-visible, button:focus-visible { outline: 2px solid var(--accent-soft); outline-offset: 3px; }
  ::selection { background: rgba(47,123,255,.38); color: #fff; }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
  @media (max-width: 700px) {
    .head-row { padding: 13px 16px 0; gap: 12px; } .brand strong { display: none; }
    .tabs { padding: 10px 16px 0; margin-left: 0; overflow-x: auto; }
    .wrap { padding: 20px 16px 50px; }
    .news-thumb { width: 112px; height: 80px; }
  }
</style>
</head>
<body>
  <header>
    <div class="head-row">
      <a class="brand" href="starbish://newtab" aria-label="Starbish, ir al inicio">${MARK}<strong>Starbish</strong></a>
      <form action="starbish://search" method="get" role="search" id="search-form">
        <input id="q" name="q" type="text" value="${esc(q)}" autocomplete="off" spellcheck="false"
          aria-label="Buscar en Starbish" role="combobox" aria-expanded="false"
          aria-controls="suggest" aria-autocomplete="list">
        ${activeType !== 'all' ? `<input type="hidden" name="type" value="${esc(activeType)}">` : ''}
        ${activeFresh ? `<input type="hidden" name="fresh" value="${esc(activeFresh)}">` : ''}
        <button type="submit">Buscar</button>
        <div class="suggest" id="suggest" role="listbox" aria-label="Sugerencias"></div>
      </form>
    </div>
    <nav class="tabs" aria-label="Tipo de resultados">${tabs}</nav>
  </header>
  <div class="wrap${wide ? ' wide' : ''}">
    ${chips}
    <div id="content" aria-live="polite"></div>
    <footer>Buscador Starbish · resultados de Bing · sin historial: tu búsqueda no se guarda en Starbish, pero el motor la recibe pa' responder.</footer>
  </div>
<script>
  const STATE = ${state};
  const content = document.getElementById('content');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function safeUrl(url) {
    return /^https?:\\/\\//i.test(String(url || '')) ? String(url) : '';
  }
  function searchUrl(query, page, type, freshness) {
    const p = new URLSearchParams({ q: query });
    if (type && type !== 'all') p.set('type', type);
    if (freshness) p.set('fresh', freshness);
    if (page > 1) p.set('page', String(page));
    return 'starbish://search?' + p.toString();
  }
  function fold(s) {
    return String(s).normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase();
  }
  // Texto con términos de la consulta resaltados en <mark>, vía DOM.
  function highlighted(text) {
    const frag = document.createDocumentFragment();
    const value = String(text || '');
    const terms = [...new Set(fold(STATE.query).split(/[^a-z0-9ñ]+/i).filter((t) => t.length >= 2))]
      .sort((a, b) => b.length - a.length);
    if (!terms.length) { frag.appendChild(document.createTextNode(value)); return frag; }
    const pattern = new RegExp(terms.map((t) => t.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&')).join('|'), 'g');
    const folded = fold(value);
    let last = 0; let m;
    while ((m = pattern.exec(folded)) !== null) {
      if (m.index > last) frag.appendChild(document.createTextNode(value.slice(last, m.index)));
      frag.appendChild(el('mark', null, value.slice(m.index, m.index + m[0].length)));
      last = m.index + m[0].length;
      if (!m[0].length) pattern.lastIndex += 1;
    }
    if (last < value.length) frag.appendChild(document.createTextNode(value.slice(last)));
    return frag;
  }

  function skeleton() {
    content.replaceChildren();
    const box = el('div', 'skel');
    box.setAttribute('aria-label', 'Buscando…');
    if (STATE.type === 'images' || STATE.type === 'videos') {
      const grid = el('div', 'skel-grid');
      for (let i = 0; i < 8; i += 1) grid.appendChild(el('div', 'skel-card'));
      box.appendChild(grid);
    } else {
      for (let i = 0; i < 5; i += 1) {
        box.appendChild(el('div', 'skel-bar w40'));
        box.appendChild(el('div', 'skel-bar w70'));
        box.appendChild(el('div', 'skel-bar w90'));
      }
    }
    content.appendChild(box);
  }

  function showError() {
    content.replaceChildren();
    const box = el('section', 'empty');
    box.setAttribute('role', 'alert');
    box.appendChild(el('h2', null, 'No pudimos traer resultados'));
    box.appendChild(el('p', null,
      'El motor de búsqueda no respondió o bloqueó la petición. Tu búsqueda no se guardó en ningún historial.'));
    const actions = el('p', 'empty-actions');
    const retry = el('button', 'btn', 'Reintentar');
    retry.type = 'button';
    retry.addEventListener('click', load);
    const home = el('a', 'btn btn-ghost', 'Ir al inicio');
    home.href = 'starbish://newtab';
    actions.append(retry, home);
    box.appendChild(actions);
    content.appendChild(box);
  }

  function showEmpty() {
    content.replaceChildren();
    const box = el('section', 'empty');
    box.appendChild(el('h2', null, 'Sin resultados'));
    box.appendChild(el('p', null,
      'El motor no devolvió resultados legibles para esta búsqueda. Prueba con otras palabras o quita el filtro de tiempo.'));
    const actions = el('p', 'empty-actions');
    const retry = el('button', 'btn', 'Reintentar');
    retry.type = 'button';
    retry.addEventListener('click', load);
    actions.appendChild(retry);
    box.appendChild(actions);
    content.appendChild(box);
  }

  function pager(hasItems) {
    if (!hasItems && STATE.page <= 1) return null;
    const nav = el('nav', 'pager');
    nav.setAttribute('aria-label', 'Paginación');
    if (STATE.page > 1) {
      const prev = el('a', 'btn btn-ghost', '← Anterior');
      prev.href = searchUrl(STATE.query, STATE.page - 1, STATE.type, STATE.freshness);
      nav.appendChild(prev);
    } else nav.appendChild(el('span'));
    nav.appendChild(el('span', 'pager-page', 'Página ' + STATE.page));
    if (hasItems) {
      const next = el('a', 'btn btn-ghost', 'Siguiente →');
      next.href = searchUrl(STATE.query, STATE.page + 1, STATE.type, STATE.freshness);
      nav.appendChild(next);
    } else nav.appendChild(el('span'));
    return nav;
  }

  function renderAll(data) {
    const frag = document.createDocumentFragment();
    if (data.didYouMean && fold(data.didYouMean) !== fold(STATE.query)) {
      const dym = el('p', 'dym', 'Quisiste decir: ');
      const a = el('a', null, data.didYouMean);
      a.href = searchUrl(data.didYouMean, 1, STATE.type, STATE.freshness);
      dym.appendChild(a);
      frag.appendChild(dym);
    }
    if (data.count) frag.appendChild(el('p', 'count', data.count + ' · página ' + STATE.page));
    if (data.featured && data.featured.text) {
      const box = el('section', 'featured');
      box.setAttribute('aria-label', 'Respuesta destacada');
      if (data.featured.title) box.appendChild(el('h2', null, data.featured.title));
      const p = el('p');
      p.appendChild(highlighted(data.featured.text));
      box.appendChild(p);
      const url = safeUrl(data.featured.url);
      if (url) {
        const a = el('a', null, 'Ver fuente');
        a.href = url;
        const line = el('p');
        line.appendChild(a);
        box.appendChild(line);
      }
      frag.appendChild(box);
    }
    const main = el('main');
    for (const r of data.results || []) {
      const url = safeUrl(r.url);
      if (!url) continue;
      const art = el('article', 'result');
      const head = el('a', 'result-head');
      head.href = url;
      head.appendChild(el('span', 'favicon', (r.domain || '?').charAt(0).toUpperCase()));
      const meta = el('span', 'result-meta');
      meta.appendChild(el('span', 'result-domain', r.domain || ''));
      meta.appendChild(el('span', 'result-display', r.display || url));
      head.appendChild(meta);
      art.appendChild(head);
      const h2 = el('h2');
      const titleLink = el('a');
      titleLink.href = url;
      titleLink.appendChild(highlighted(r.title));
      h2.appendChild(titleLink);
      art.appendChild(h2);
      if (r.snippet || r.date) {
        const p = el('p');
        if (r.date) p.appendChild(el('span', 'date', r.date + ' · '));
        p.appendChild(highlighted(r.snippet || ''));
        art.appendChild(p);
      }
      if (Array.isArray(r.sitelinks) && r.sitelinks.length) {
        const links = el('div', 'sitelinks');
        for (const s of r.sitelinks) {
          const href = safeUrl(s.url);
          if (!href) continue;
          const a = el('a', null, s.title);
          a.href = href;
          links.appendChild(a);
        }
        if (links.childNodes.length) art.appendChild(links);
      }
      main.appendChild(art);
    }
    frag.appendChild(main);
    if (Array.isArray(data.related) && data.related.length) {
      const sec = el('section', 'related');
      sec.setAttribute('aria-label', 'Búsquedas relacionadas');
      sec.appendChild(el('h3', null, 'Búsquedas relacionadas'));
      const list = el('div', 'related-list');
      for (const term of data.related) {
        const a = el('a', null, term);
        a.href = searchUrl(term, 1, 'all', '');
        list.appendChild(a);
      }
      sec.appendChild(list);
      frag.appendChild(sec);
    }
    return frag;
  }

  function renderImages(data) {
    const grid = el('div', 'grid-images');
    for (const img of data.images || []) {
      const source = safeUrl(img.sourceUrl);
      const thumb = safeUrl(img.thumb);
      const full = safeUrl(img.imageUrl);
      if (!source || !thumb) continue;
      const card = el('article', 'img-card');
      const a = el('a', 'thumb');
      a.href = source;
      const im = document.createElement('img');
      im.src = thumb;
      im.alt = img.title || '';
      im.loading = 'lazy';
      im.referrerPolicy = 'no-referrer';
      a.appendChild(im);
      card.appendChild(a);
      const meta = el('div', 'img-meta');
      const title = el('a', 'img-title', img.title || img.domain || 'Imagen');
      title.href = source;
      meta.appendChild(title);
      const sub = el('div', 'img-sub');
      sub.appendChild(el('span', null, img.domain || ''));
      if (full) {
        const view = el('a', null, 'Ver imagen');
        view.href = full;
        sub.appendChild(view);
      }
      meta.appendChild(sub);
      card.appendChild(meta);
      grid.appendChild(card);
    }
    return grid;
  }

  function renderNews(data) {
    const main = el('main');
    for (const n of data.news || []) {
      const url = safeUrl(n.url);
      if (!url) continue;
      const art = el('article', 'news-card');
      const body = el('div', 'news-body');
      const src = el('p', 'news-source', n.source || n.domain || '');
      if (n.date) src.appendChild(el('span', 'when', ' · ' + n.date));
      body.appendChild(src);
      const h2 = el('h2');
      const a = el('a');
      a.href = url;
      a.appendChild(highlighted(n.title));
      h2.appendChild(a);
      body.appendChild(h2);
      if (n.snippet) {
        const p = el('p');
        p.appendChild(highlighted(n.snippet));
        body.appendChild(p);
      }
      art.appendChild(body);
      const thumb = safeUrl(n.thumb);
      if (thumb) {
        const t = el('a', 'news-thumb');
        t.href = url;
        t.setAttribute('aria-hidden', 'true');
        t.tabIndex = -1;
        const im = document.createElement('img');
        im.src = thumb;
        im.alt = '';
        im.loading = 'lazy';
        im.referrerPolicy = 'no-referrer';
        t.appendChild(im);
        art.appendChild(t);
      }
      main.appendChild(art);
    }
    return main;
  }

  function renderVideos(data) {
    const grid = el('div', 'grid-videos');
    for (const v of data.videos || []) {
      const url = safeUrl(v.url);
      if (!url) continue;
      const card = el('a', 'vid-card');
      card.href = url;
      const thumbBox = el('div', 'vid-thumb');
      const thumb = safeUrl(v.thumb);
      if (thumb) {
        const im = document.createElement('img');
        im.src = thumb;
        im.alt = '';
        im.loading = 'lazy';
        im.referrerPolicy = 'no-referrer';
        thumbBox.appendChild(im);
      }
      if (v.duration) thumbBox.appendChild(el('span', 'vid-dur', v.duration));
      card.appendChild(thumbBox);
      const title = el('div', 'vid-title');
      title.appendChild(highlighted(v.title));
      card.appendChild(title);
      const metaBits = [v.source, v.channel, v.views, v.date].filter(Boolean);
      card.appendChild(el('div', 'vid-meta', metaBits.join(' · ')));
      grid.appendChild(card);
    }
    return grid;
  }

  const RENDERERS = { all: renderAll, images: renderImages, news: renderNews, videos: renderVideos };
  const COUNTS = {
    all: (d) => (d.results || []).length,
    images: (d) => (d.images || []).length,
    news: (d) => (d.news || []).length,
    videos: (d) => (d.videos || []).length,
  };

  async function load() {
    skeleton();
    try {
      const params = new URLSearchParams({
        q: STATE.query, type: STATE.type, page: String(STATE.page), fresh: STATE.freshness,
      });
      const res = await fetch('starbish://api/search?' + params.toString());
      if (!res.ok) throw new Error('api ' + res.status);
      const data = await res.json();
      const count = (COUNTS[STATE.type] || COUNTS.all)(data);
      if (!count) { showEmpty(); return; }
      content.replaceChildren();
      content.appendChild((RENDERERS[STATE.type] || renderAll)(data));
      const nav = pager(count > 0);
      if (nav) content.appendChild(nav);
    } catch {
      showError();
    }
  }
  load();

  // Sugerencias con teclado completo: flechas, Enter, Esc.
  const input = document.getElementById('q');
  const box = document.getElementById('suggest');
  let timer = null;
  let items = [];
  let activeIndex = -1;

  function closeSuggest() {
    box.classList.remove('open');
    box.replaceChildren();
    items = [];
    activeIndex = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function setActive(index) {
    activeIndex = index;
    [...box.children].forEach((node, i) => {
      node.classList.toggle('active', i === index);
      node.setAttribute('aria-selected', i === index ? 'true' : 'false');
    });
    if (index >= 0 && box.children[index]) {
      input.setAttribute('aria-activedescendant', box.children[index].id);
    } else input.removeAttribute('aria-activedescendant');
  }
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const value = input.value.trim();
    if (value.length < 2) { closeSuggest(); return; }
    timer = setTimeout(async () => {
      try {
        const res = await fetch('starbish://api/suggest?q=' + encodeURIComponent(value));
        const list = await res.json();
        if (!Array.isArray(list) || !list.length || input.value.trim() !== value) {
          closeSuggest();
          return;
        }
        items = list;
        box.replaceChildren();
        list.forEach((item, i) => {
          const a = el('a', null, item);
          a.id = 'suggest-' + i;
          a.href = searchUrl(item, 1, STATE.type, STATE.freshness);
          a.setAttribute('role', 'option');
          a.setAttribute('aria-selected', 'false');
          box.appendChild(a);
        });
        activeIndex = -1;
        box.classList.add('open');
        input.setAttribute('aria-expanded', 'true');
      } catch { closeSuggest(); }
    }, 180);
  });
  input.addEventListener('keydown', (event) => {
    if (!box.classList.contains('open') || !items.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((activeIndex + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((activeIndex - 1 + items.length) % items.length);
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      window.location.href = searchUrl(items[activeIndex], 1, STATE.type, STATE.freshness);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeSuggest();
    }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('form')) closeSuggest();
  });
</script>
</body>
</html>`;
}

module.exports = { renderSearchPage, searchHref };
