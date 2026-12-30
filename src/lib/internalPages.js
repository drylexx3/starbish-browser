'use strict';

// Páginas internas de Starbish: starbish://settings, starbish://bookmarks,
// starbish://shortcuts. HTML completo con CSP propia y tokens navy/orca de
// docs/DESIGN.md (sin degradados ni glows). El estado inicial llega ya
// renderizado desde el proceso principal; cada control habla con la API
// interna same-scheme y la página se refresca con GET starbish://api/state:
//
//   GET  starbish://api/state                 -> state (misma forma que aquí)
//   POST starbish://api/settings              { key, value }
//   POST starbish://api/bookmarks/rename      { url, title }
//   POST starbish://api/bookmarks/delete      { url }
//   POST starbish://api/clear-data            {}
//   POST starbish://api/new-identity          {}
//   POST starbish://api/rewards/login|open|logout|status {}
//
// Semántica que la copia promete y el integrador debe cumplir: borrar datos
// descarta la sesión amnésica Y la sesión Rewards; Nueva Identidad solo
// descarta la amnésica y no toca Rewards. Marcadores y ajustes se
// conservan. Todo dato dinámico se escapa al renderizar (esc) y en el
// cliente se pinta con textContent, nunca innerHTML.

const { SHORTCUTS, HISTORY_NOTE, groupShortcuts } = require('./shortcuts');

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Marca orca inline (misma construcción que assets/starbish-mark.svg).
const MARK = '<svg viewBox="0 0 96 96" aria-hidden="true" focusable="false"><path d="M34 16 Q30 4 17 2 Q25 11 27 24 Q30 19 34 16Z" fill="#2f7bff"/><path d="M67 19 A34 34 0 1 0 70 73" fill="none" stroke="#2f7bff" stroke-width="10" stroke-linecap="round"/><path d="M24 62 A27 27 0 0 0 58 74" fill="none" stroke="#7db3ec" stroke-width="3.5" stroke-linecap="round"/><ellipse cx="57" cy="16" rx="6" ry="3" transform="rotate(-22 57 16)" fill="#f2f6ff"/><path d="M29 54 Q19 61 21 73 Q30 69 34 59 Q31 55 29 54Z" fill="#f2f6ff"/><path d="M70 67 Q82 62 88 51 Q81 66 75 70 Q85 74 89 85 Q78 84 69 74Z" fill="#7db3ec"/><path d="M48 32 L52.4 43.6 L64 48 L52.4 52.4 L48 64 L43.6 52.4 L32 48 L43.6 43.6 Z" fill="#f2f6ff"/></svg>';

const ZOOM_OPTIONS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

function normalizeZoom(value) {
  let zoom = Number(value);
  if (!Number.isFinite(zoom) || zoom <= 0) return 1;
  if (zoom > 3) zoom /= 100; // acepta factor (1.25) o porcentaje (125)
  zoom = Math.min(2, Math.max(0.5, zoom));
  return ZOOM_OPTIONS.reduce((best, opt) =>
    (Math.abs(opt - zoom) < Math.abs(best - zoom) ? opt : best), 1);
}

function normalizeState(state) {
  const s = state && typeof state === 'object' ? state : {};
  const settings = s.settings && typeof s.settings === 'object' ? s.settings : {};
  const shield = s.shield && typeof s.shield === 'object' ? s.shield : {};
  const rewards = s.rewards && typeof s.rewards === 'object' ? s.rewards : {};
  const cleanPoints = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
  };
  const bookmarks = (Array.isArray(s.bookmarks) ? s.bookmarks : [])
    .filter((b) => b && typeof b.url === 'string' && b.url)
    .map((b) => ({
      title: String(b.title || b.url).slice(0, 300),
      url: b.url,
      addedAt: Number(b.addedAt) || 0,
    }));
  return {
    settings: {
      shieldEnabled: settings.shieldEnabled !== false,
      bookmarksBar: settings.bookmarksBar !== false,
      defaultZoom: normalizeZoom(settings.defaultZoom),
      homePage: typeof settings.homePage === 'string' && settings.homePage
        ? settings.homePage : 'starbish://newtab',
      rewardsEnabled: settings.rewardsEnabled === true,
    },
    rewards: {
      enabled: rewards.enabled === true || settings.rewardsEnabled === true,
      signedIn: rewards.signedIn === true,
      points: cleanPoints(rewards.points),
      dailyEarned: cleanPoints(rewards.dailyEarned),
      dailyGoal: cleanPoints(rewards.dailyGoal),
    },
    bookmarks,
    version: s.version ? String(s.version) : '',
    electron: s.electron ? String(s.electron) : '',
    chrome: s.chrome ? String(s.chrome) : '',
    shield: {
      enabled: typeof shield.enabled === 'boolean'
        ? shield.enabled : settings.shieldEnabled !== false,
      ready: shield.ready === true,
      totalBlocked: Math.max(0, Math.floor(Number(shield.totalBlocked) || 0)),
    },
  };
}

function domainOf(url) {
  try { return new URL(url).hostname || url; } catch { return url; }
}

function isSafeBookmarkUrl(url) {
  return /^https?:\/\//i.test(String(url || ''));
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
function formatDate(addedAt) {
  const d = new Date(addedAt);
  if (!addedAt || Number.isNaN(d.getTime())) return 'Sin fecha';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function formatNumber(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

// "Ctrl+Shift+T" -> chips por tecla; "Ctrl++" y "Ctrl+," conservan su tecla.
function kbdHtml(keys) {
  const parts = keys === 'Ctrl++' ? ['Ctrl', '+']
    : keys === 'Ctrl+,' ? ['Ctrl', ',']
    : keys.split('+');
  return parts.map((p) => `<kbd>${esc(p)}</kbd>`)
    .join('<span class="kbd-plus" aria-hidden="true">+</span>');
}

const CSS = `
  :root {
    --bg: #070b14; --surface: #101827; --surface-2: #141f33;
    --border: rgba(148,184,255,.13); --border-strong: rgba(148,184,255,.26);
    --text: #f2f6ff; --text-2: #a9bcd8; --text-3: #8499b8;
    --accent: #2f7bff; --accent-text: #7db3ec; --accent-soft: rgba(47,123,255,.14);
    --danger: #fb7185; --danger-soft: rgba(251,113,133,.12);
    --success: #34d399; --warn: #fbbf24;
    --shadow: 0 1px 2px rgba(0,0,0,.35), 0 10px 28px rgba(0,0,0,.28);
    --ease: cubic-bezier(.2,.7,.3,1);
  }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html { color-scheme: dark; }
  body {
    margin: 0; background: var(--bg); color: var(--text); min-height: 100vh;
    font: 14px/1.55 -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  a { color: var(--accent-text); }
  :focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; border-radius: 6px; }
  .skip-link {
    position: absolute; left: 16px; top: -48px; z-index: 40; padding: 8px 14px;
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border-strong);
    border-radius: 8px; text-decoration: none; transition: top 140ms var(--ease);
  }
  .skip-link:focus { top: 12px; }
  .layout { display: grid; grid-template-columns: 248px minmax(0, 1fr); min-height: 100vh; }

  /* Sidebar de navegación interna */
  .sidebar {
    position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column;
    padding: 28px 20px 20px; background: #0a101d; border-right: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 11px; text-decoration: none; color: var(--text); padding: 2px 6px 22px; }
  .brand svg { width: 34px; height: 34px; flex: none; }
  .brand-name { font-size: 17px; font-weight: 750; letter-spacing: -.2px; line-height: 1.15; }
  .brand-name span { color: var(--accent-text); }
  .brand-sub { font-size: 11.5px; color: var(--text-3); letter-spacing: .04em; }
  .side-nav { display: flex; flex-direction: column; gap: 4px; }
  .side-nav a {
    display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 10px;
    color: var(--text-2); text-decoration: none; font-weight: 550; font-size: 13.5px;
    border: 1px solid transparent; transition: background 140ms var(--ease), color 140ms var(--ease), border-color 140ms var(--ease);
  }
  .side-nav a svg { width: 18px; height: 18px; flex: none; }
  .side-nav a:hover { background: var(--surface); color: var(--text); }
  .side-nav a[aria-current="page"] {
    background: var(--accent-soft); border-color: rgba(47,123,255,.35); color: var(--text);
  }
  .side-nav a[aria-current="page"] svg { color: var(--accent-text); }
  .sidebar-foot { margin-top: auto; padding: 16px 12px 2px; border-top: 1px solid var(--border); color: var(--text-3); font-size: 12px; }
  .sidebar-foot strong { color: var(--text-2); font-weight: 600; font-variant-numeric: tabular-nums; }

  /* Contenido */
  .main { padding: 44px 48px 72px; }
  .page { max-width: 860px; margin: 0 auto; }
  .eyebrow { font-size: 11.5px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--accent-text); margin: 0 0 8px; }
  h1 { font-size: 30px; font-weight: 750; letter-spacing: -.5px; margin: 0 0 8px; }
  .lede { color: var(--text-2); font-size: 15px; margin: 0 0 32px; max-width: 62ch; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    box-shadow: var(--shadow), inset 0 1px 0 rgba(255,255,255,.03);
    padding: 24px 26px; margin: 0 0 18px;
  }
  .card > h2 { font-size: 16px; font-weight: 700; letter-spacing: -.2px; margin: 0 0 4px; display: flex; align-items: center; gap: 9px; }
  .card > h2 svg { width: 19px; height: 19px; color: var(--accent-text); flex: none; }
  .card-intro { color: var(--text-2); margin: 0 0 18px; font-size: 13.5px; max-width: 68ch; }
  .row {
    display: flex; align-items: center; justify-content: space-between; gap: 24px;
    padding: 15px 0; border-top: 1px solid var(--border);
  }
  .row:first-of-type { border-top: 0; }
  .row-text { min-width: 0; }
  .row-label { font-weight: 600; font-size: 14px; margin: 0; }
  .row-help { color: var(--text-3); font-size: 12.5px; margin: 2px 0 0; max-width: 52ch; }
  .row-control { flex: none; display: flex; align-items: center; gap: 10px; }

  select, input[type="url"], input[type="search"], input[type="text"] {
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border-strong);
    border-radius: 10px; padding: 9px 12px; font: inherit; font-size: 13.5px;
    transition: border-color 140ms var(--ease), background 140ms var(--ease);
  }
  select:hover, input[type="url"]:hover, input[type="search"]:hover, input[type="text"]:hover { border-color: rgba(148,184,255,.42); }
  select:focus, input:focus { border-color: var(--accent); outline: 2px solid rgba(125,179,236,.45); outline-offset: 1px; }
  input[aria-invalid="true"] { border-color: var(--danger); }
  ::placeholder { color: var(--text-3); }
  .field-error { color: var(--danger); font-size: 12.5px; margin: 8px 0 0; }

  .btn {
    display: inline-flex; align-items: center; gap: 8px; padding: 9px 16px; border-radius: 10px;
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border-strong);
    font: inherit; font-size: 13.5px; font-weight: 600; text-decoration: none; cursor: pointer;
    transition: background 140ms var(--ease), border-color 140ms var(--ease), transform 80ms var(--ease), opacity 140ms var(--ease);
  }
  .btn:hover { background: #1a2947; border-color: rgba(148,184,255,.42); }
  .btn:active { transform: translateY(1px); }
  .btn[disabled] { opacity: .45; cursor: default; transform: none; }
  .btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .btn-primary:hover { background: #4a8bff; border-color: #4a8bff; }
  .btn-danger { background: var(--danger-soft); border-color: rgba(251,113,133,.4); color: #fda4af; }
  .btn-danger:hover { background: rgba(251,113,133,.2); border-color: rgba(251,113,133,.6); }
  .btn-small { padding: 6px 12px; font-size: 12.5px; border-radius: 8px; }

  /* Interruptor */
  .switch { position: relative; display: inline-block; width: 46px; height: 27px; flex: none; }
  .switch input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
  .switch-track {
    position: absolute; inset: 0; border-radius: 999px; background: #22314f;
    border: 1px solid var(--border-strong); transition: background 160ms var(--ease), border-color 160ms var(--ease);
    pointer-events: none;
  }
  .switch-track::after {
    content: ""; position: absolute; top: 2px; left: 2px; width: 21px; height: 21px; border-radius: 50%;
    background: #c7d6ee; box-shadow: 0 1px 3px rgba(0,0,0,.45);
    transition: transform 160ms var(--ease), background 160ms var(--ease);
  }
  .switch input:checked + .switch-track { background: var(--accent); border-color: var(--accent); }
  .switch input:checked + .switch-track::after { transform: translateX(19px); background: #fff; }
  .switch input:focus-visible + .switch-track { outline: 2px solid var(--accent-text); outline-offset: 2px; }
  .switch input[disabled] { cursor: default; }
  .switch input[disabled] + .switch-track { opacity: .45; }

  .pill {
    display: inline-flex; align-items: center; gap: 7px; padding: 4px 11px; border-radius: 999px;
    font-size: 12px; font-weight: 650; background: rgba(52,211,153,.12); color: #6ee7b7;
    border: 1px solid rgba(52,211,153,.32); white-space: nowrap;
  }
  .pill::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--success); }
  .pill.is-loading { background: rgba(251,191,36,.1); color: #fcd34d; border-color: rgba(251,191,36,.32); }
  .pill.is-loading::before { background: var(--warn); }
  .pill.is-off { background: rgba(132,153,184,.12); color: var(--text-2); border-color: var(--border-strong); }
  .pill.is-off::before { background: var(--text-3); }

  .stat { text-align: right; }
  .stat-num { font-size: 28px; font-weight: 750; letter-spacing: -.5px; font-variant-numeric: tabular-nums; line-height: 1.1; }
  .stat-label { color: var(--text-3); font-size: 12px; margin: 0; }

  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 4px 0 6px; }
  .col-box { background: var(--surface-2); border: 1px solid var(--border); border-radius: 11px; padding: 16px 18px; }
  .col-box h3 { font-size: 13px; font-weight: 700; margin: 0 0 10px; display: flex; align-items: center; gap: 8px; }
  .col-box h3 svg { width: 16px; height: 16px; flex: none; }
  .col-box.keep h3 svg { color: var(--success); }
  .col-box.drop h3 svg { color: var(--danger); }
  .col-box ul { margin: 0; padding-left: 18px; color: var(--text-2); font-size: 13px; }
  .col-box li { margin: 5px 0; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }

  kbd {
    display: inline-block; min-width: 26px; text-align: center; padding: 3px 8px;
    background: var(--surface-2); border: 1px solid var(--border-strong); border-bottom-width: 2px;
    border-radius: 7px; font: 600 12.5px/1.4 ui-monospace, "SF Mono", Consolas, monospace; color: var(--text);
    white-space: nowrap;
  }
  .kbd-plus { color: var(--text-3); margin: 0 4px; font-size: 12px; }
  .keys { white-space: nowrap; }

  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 11px 8px; border-top: 1px solid var(--border); vertical-align: middle; }
  thead th { border-top: 0; color: var(--text-3); font-size: 11.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; padding-top: 2px; }
  tbody tr { transition: background 120ms var(--ease); }
  tbody tr:hover { background: rgba(20,31,51,.55); }
  td.desc { color: var(--text-2); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  .note {
    display: flex; gap: 12px; background: var(--accent-soft); border: 1px solid rgba(47,123,255,.32);
    border-radius: 11px; padding: 15px 18px; margin: 0 0 18px; color: var(--text-2); font-size: 13.5px;
  }
  .note svg { width: 19px; height: 19px; flex: none; color: var(--accent-text); margin-top: 1px; }
  .note strong { color: var(--text); }
  .note p { margin: 0; }

  /* Marcadores */
  .toolbar { display: flex; align-items: center; gap: 14px; margin: 0 0 18px; }
  .toolbar input[type="search"] { flex: 1; padding: 11px 14px; font-size: 14px; border-radius: 11px; }
  .count { color: var(--text-3); font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; margin: 0; }
  .bm-list { display: flex; flex-direction: column; gap: 10px; }
  .bm-row {
    display: flex; align-items: center; gap: 15px; background: var(--surface);
    border: 1px solid var(--border); border-radius: 12px; padding: 14px 18px;
    box-shadow: inset 0 1px 0 rgba(255,255,255,.03);
    transition: border-color 140ms var(--ease), background 140ms var(--ease);
  }
  .bm-row:hover { border-color: var(--border-strong); background: #121e31; }
  .bm-tile {
    width: 40px; height: 40px; flex: none; display: grid; place-items: center; border-radius: 10px;
    background: var(--surface-2); border: 1px solid var(--border-strong);
    color: var(--accent-text); font-weight: 750; font-size: 16px;
  }
  .bm-main { flex: 1; min-width: 0; }
  .bm-title { display: block; font-weight: 650; color: var(--text); text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  a.bm-title:hover { color: var(--accent-text); }
  .bm-meta { margin: 2px 0 0; color: var(--text-3); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bm-meta .bm-domain { color: var(--text-2); }
  .bm-actions { display: flex; gap: 8px; flex: none; }
  .rename-row { display: flex; gap: 8px; margin-top: 10px; }
  .rename-row input { flex: 1; min-width: 0; }
  .empty {
    text-align: center; padding: 52px 28px; border: 1px dashed var(--border-strong);
    border-radius: 14px; background: rgba(16,24,39,.5); color: var(--text-2);
  }
  .empty svg { width: 40px; height: 40px; color: var(--text-3); margin-bottom: 12px; }
  .empty h2 { font-size: 16px; color: var(--text); margin: 0 0 6px; }
  .empty p { margin: 0 auto 18px; max-width: 46ch; font-size: 13.5px; }

  /* Acerca de */
  .about-head { display: flex; align-items: center; gap: 20px; margin-bottom: 18px; }
  .about-head svg { width: 64px; height: 64px; flex: none; }
  .about-name { font-size: 21px; font-weight: 750; letter-spacing: -.3px; margin: 0; }
  .about-name span { color: var(--accent-text); }
  .about-tag { color: var(--text-2); margin: 3px 0 0; font-size: 13.5px; }
  .spec { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .spec-item { background: var(--surface-2); border: 1px solid var(--border); border-radius: 11px; padding: 13px 15px; }
  .spec-label { color: var(--text-3); font-size: 11.5px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; margin: 0 0 4px; }
  .spec-value { font-weight: 650; font-variant-numeric: tabular-nums; margin: 0; word-break: break-word; }

  .search-form { display: flex; gap: 10px; margin-top: 16px; }
  .search-form input { flex: 1; min-width: 0; padding: 11px 14px; border-radius: 11px; }

  /* Toast y confirmación */
  .toast {
    position: fixed; left: 50%; bottom: 28px; transform: translate(-50%, 12px); z-index: 60;
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border-strong);
    border-radius: 11px; padding: 11px 18px; font-size: 13.5px; font-weight: 600;
    box-shadow: var(--shadow); opacity: 0; pointer-events: none;
    transition: opacity 180ms var(--ease), transform 180ms var(--ease); max-width: min(92vw, 520px); text-align: center;
  }
  .toast.show { opacity: 1; transform: translate(-50%, 0); }
  .toast.is-error { border-color: rgba(251,113,133,.55); color: #fda4af; }
  .confirm-backdrop {
    position: fixed; inset: 0; z-index: 50; background: rgba(3,6,12,.68);
    display: grid; place-items: center; padding: 20px;
  }
  .confirm-backdrop[hidden] { display: none; }
  .confirm {
    width: min(440px, 100%); background: var(--surface); border: 1px solid var(--border-strong);
    border-radius: 14px; box-shadow: var(--shadow); padding: 24px 26px;
  }
  .confirm h2 { font-size: 17px; margin: 0 0 8px; letter-spacing: -.2px; }
  .confirm p { color: var(--text-2); font-size: 13.5px; margin: 0 0 20px; }
  .confirm-actions { display: flex; justify-content: flex-end; gap: 10px; }

  @media (max-width: 820px) {
    .layout { grid-template-columns: 1fr; }
    .sidebar { position: static; height: auto; padding: 18px 16px 12px; border-right: 0; border-bottom: 1px solid var(--border); }
    .brand { padding-bottom: 12px; }
    .side-nav { flex-direction: row; overflow-x: auto; padding-bottom: 4px; }
    .side-nav a { white-space: nowrap; }
    .sidebar-foot { display: none; }
    .main { padding: 28px 18px 56px; }
    .row { flex-direction: column; align-items: flex-start; gap: 12px; }
    .cols, .spec { grid-template-columns: 1fr 1fr; }
    .bm-row { flex-wrap: wrap; }
    .bm-actions { width: 100%; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition: none !important; animation: none !important; }
  }
`;

const ICON_PATHS = {
  home: '<path d="M4 11 12 4l8 7"/><path d="M6.5 9.5V20h11V9.5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  bookmark: '<path d="M7 4h10v16l-5-4.2L7 20z"/>',
  keyboard: '<rect x="3" y="7" width="18" height="11" rx="2"/><path d="M7 11h.01M11 11h.01M15 11h.01M17.5 11h.01M7 14.5h10"/>',
  shield: '<path d="M12 3.5 19 6v6c0 4.4-2.9 7.3-7 8.8C7.9 19.3 5 16.4 5 12V6z"/><path d="m9 11.8 2.1 2.1L15.4 9.6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m15.8 15.8 4.7 4.7"/>',
  lock: '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8a3 3 0 0 1 6 0v3"/>',
  check: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.3 2.4 2.4 4.6-5"/>',
  cross: '<circle cx="12" cy="12" r="8.5"/><path d="m9.5 9.5 5 5M14.5 9.5l-5 5"/>',
  star: '<path d="m12 4 2.3 4.9 5.4.7-4 3.7 1.1 5.3L12 16l-4.8 2.6L8.3 13.3l-4-3.7 5.4-.7z"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  gift: '<rect x="4" y="10" width="16" height="4" rx="1"/><path d="M6 14v6h12v-6M12 10v10"/><path d="M12 10a2.5 2.5 0 1 1 2.5-2.5c0 1.7-2.5 2.5-2.5 2.5Zm0 0a2.5 2.5 0 1 0-2.5-2.5c0 1.7 2.5 2.5 2.5 2.5Z"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[name] || ''}</svg>`;
}

const NAV = [
  { id: 'home', label: 'Inicio', href: 'starbish://newtab', icon: 'home' },
  { id: 'settings', label: 'Ajustes', href: 'starbish://settings', icon: 'settings' },
  { id: 'bookmarks', label: 'Marcadores', href: 'starbish://bookmarks', icon: 'bookmark' },
  { id: 'shortcuts', label: 'Atajos', href: 'starbish://shortcuts', icon: 'keyboard' },
];

// JS común de las tres páginas: API interna, toast sobrio y confirmación
// en página (nunca window.confirm). Sin template literals a propósito:
// este bloque se incrusta tal cual dentro de un template del módulo.
const CLIENT_COMMON = `
'use strict';
var applyStateExtra = null;
var toastTimer = null;
function $(id) { return document.getElementById(id); }
function showToast(message, isError) {
  var toast = $('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = 'toast show' + (isError ? ' is-error' : '');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toast.className = 'toast'; }, 3400);
}
function apiPost(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  }).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json().catch(function () { return {}; });
  });
}
function shieldPillState(enabled, ready) {
  if (!enabled) return { text: 'Desactivado', cls: 'pill is-off' };
  if (!ready) return { text: 'Activo · cargando listas', cls: 'pill is-loading' };
  return { text: 'Activo · listas listas', cls: 'pill' };
}
function applyState(state) {
  if (!state || typeof state !== 'object') return;
  var settings = state.settings || {};
  var shield = state.shield || {};
  var i, nodes;
  if (state.version) {
    nodes = document.querySelectorAll('[data-version]');
    for (i = 0; i < nodes.length; i++) nodes[i].textContent = state.version;
  }
  if (state.electron) {
    nodes = document.querySelectorAll('[data-electron]');
    for (i = 0; i < nodes.length; i++) nodes[i].textContent = state.electron;
  }
  if (state.chrome) {
    nodes = document.querySelectorAll('[data-chrome]');
    for (i = 0; i < nodes.length; i++) nodes[i].textContent = state.chrome;
  }
  var count = document.querySelector('[data-shield-count]');
  if (count && typeof shield.totalBlocked === 'number') {
    count.textContent = shield.totalBlocked.toLocaleString('es');
  }
  var pill = document.querySelector('[data-shield-pill]');
  if (pill && typeof shield.enabled === 'boolean') {
    var p = shieldPillState(shield.enabled, shield.ready === true);
    pill.textContent = p.text;
    pill.className = p.cls;
  }
  var active = document.activeElement;
  var shieldToggle = $('shield-toggle');
  if (shieldToggle && active !== shieldToggle && typeof settings.shieldEnabled === 'boolean') {
    shieldToggle.checked = settings.shieldEnabled;
  }
  var barToggle = $('bookmarks-bar-toggle');
  if (barToggle && active !== barToggle && typeof settings.bookmarksBar === 'boolean') {
    barToggle.checked = settings.bookmarksBar;
  }
  var zoom = $('zoom-select');
  if (zoom && active !== zoom && typeof settings.defaultZoom === 'number') {
    var z = settings.defaultZoom > 3 ? settings.defaultZoom / 100 : settings.defaultZoom;
    for (i = 0; i < zoom.options.length; i++) {
      if (Math.abs(Number(zoom.options[i].value) - z) < 0.005) { zoom.value = zoom.options[i].value; break; }
    }
  }
  var homeSelect = $('home-page-select');
  var homeInput = $('home-page-custom');
  if (homeSelect && typeof settings.homePage === 'string' &&
      active !== homeSelect && active !== homeInput) {
    if (settings.homePage === 'starbish://newtab' || settings.homePage === 'starbish://search') {
      homeSelect.value = settings.homePage;
      $('home-custom-row').hidden = true;
    } else {
      homeSelect.value = 'custom';
      if (homeInput) homeInput.value = settings.homePage;
      $('home-custom-row').hidden = false;
    }
  }
  if (typeof applyStateExtra === 'function') applyStateExtra(state);
}
function refreshState() {
  return fetch('starbish://api/state')
    .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
    .then(applyState)
    .catch(function () { /* sin API (vista previa): queda lo renderizado */ });
}
var confirmCallback = null;
var confirmReturnFocus = null;
function openConfirm(opts) {
  confirmCallback = opts.onConfirm;
  confirmReturnFocus = document.activeElement;
  $('confirm-title').textContent = opts.title;
  $('confirm-body').textContent = opts.body;
  $('confirm-accept').textContent = opts.confirmLabel || 'Confirmar';
  $('confirm-backdrop').hidden = false;
  $('confirm-cancel').focus();
}
function closeConfirm() {
  $('confirm-backdrop').hidden = true;
  confirmCallback = null;
  if (confirmReturnFocus && confirmReturnFocus.focus) confirmReturnFocus.focus();
  confirmReturnFocus = null;
}
function initInternalPage() {
  $('confirm-cancel').addEventListener('click', closeConfirm);
  $('confirm-accept').addEventListener('click', function () {
    var cb = confirmCallback;
    closeConfirm();
    if (cb) cb();
  });
  $('confirm-backdrop').addEventListener('click', function (event) {
    if (event.target === this) closeConfirm();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !$('confirm-backdrop').hidden) closeConfirm();
  });
  refreshState();
}
`;

function pageShell({ active, title, eyebrow, lede, content, script, version }) {
  const nav = NAV.map((item) => `
        <a href="${item.href}"${item.id === active ? ' aria-current="page"' : ''}>${icon(item.icon)}${item.label}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src starbish:; img-src data: https:; form-action starbish:; base-uri 'none'">
<title>${esc(title)} — Starbish</title>
<style>${CSS}</style>
</head>
<body>
<a class="skip-link" href="#main">Saltar al contenido</a>
<div class="layout">
  <aside class="sidebar">
    <a class="brand" href="starbish://newtab" aria-label="Starbish, ir al inicio">
      ${MARK}
      <span><span class="brand-name">Star<span>bish</span></span><br><span class="brand-sub">NAVEGADOR PRIVADO</span></span>
    </a>
    <nav class="side-nav" aria-label="Páginas internas">${nav}
    </nav>
    <div class="sidebar-foot">
      Sesión amnésica · sin historial<br>
      Versión <strong data-version>${esc(version || '—')}</strong>
    </div>
  </aside>
  <main class="main" id="main">
    <div class="page">
      <p class="eyebrow">${esc(eyebrow)}</p>
      <h1>${esc(title)}</h1>
      <p class="lede">${esc(lede)}</p>
${content}
    </div>
  </main>
</div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<div class="confirm-backdrop" id="confirm-backdrop" hidden>
  <div class="confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
    <h2 id="confirm-title">Confirmar</h2>
    <p id="confirm-body"></p>
    <div class="confirm-actions">
      <button type="button" class="btn" id="confirm-cancel">Cancelar</button>
      <button type="button" class="btn btn-danger" id="confirm-accept">Confirmar</button>
    </div>
  </div>
</div>
<script>${CLIENT_COMMON}
${script || ''}
initInternalPage();
</script>
</body>
</html>`;
}

function switchHtml(id, label, checked) {
  return `<span class="switch"><input type="checkbox" id="${id}" role="switch" aria-label="${esc(label)}"${checked ? ' checked' : ''}><span class="switch-track" aria-hidden="true"></span></span>`;
}

const SETTINGS_SCRIPT = `
function saveSetting(key, value) {
  return apiPost('starbish://api/settings', { key: key, value: value })
    .then(function () { showToast('Guardado'); })
    .catch(function () {
      showToast('No se pudo guardar. Inténtalo otra vez.', true);
      refreshState();
    });
}
$('shield-toggle').addEventListener('change', function () {
  saveSetting('shieldEnabled', this.checked);
});
$('bookmarks-bar-toggle').addEventListener('change', function () {
  saveSetting('bookmarksBar', this.checked);
});
$('zoom-select').addEventListener('change', function () {
  saveSetting('defaultZoom', Number(this.value));
});
$('home-page-select').addEventListener('change', function () {
  var row = $('home-custom-row');
  if (this.value === 'custom') {
    row.hidden = false;
    $('home-page-custom').focus();
  } else {
    row.hidden = true;
    saveSetting('homePage', this.value);
  }
});
function saveCustomHome() {
  var input = $('home-page-custom');
  var error = $('home-custom-error');
  var value = input.value.trim();
  var valid = false;
  try { valid = new URL(value).protocol === 'https:'; } catch (e) { valid = false; }
  if (!valid) {
    input.setAttribute('aria-invalid', 'true');
    error.textContent = 'Escribe una dirección HTTPS válida, por ejemplo https://ejemplo.com';
    error.hidden = false;
    input.focus();
    return;
  }
  input.removeAttribute('aria-invalid');
  error.hidden = true;
  saveSetting('homePage', value);
}
$('home-custom-save').addEventListener('click', saveCustomHome);
$('home-page-custom').addEventListener('keydown', function (event) {
  if (event.key === 'Enter') { event.preventDefault(); saveCustomHome(); }
});
$('search-form').addEventListener('submit', function (event) {
  event.preventDefault();
  var q = $('search-input').value.trim();
  if (q) window.location.href = 'starbish://search?q=' + encodeURIComponent(q);
});
function runSessionAction(button, url, opts, successMessage) {
  openConfirm({
    title: opts.title,
    body: opts.body,
    confirmLabel: opts.confirmLabel,
    onConfirm: function () {
      button.disabled = true;
      apiPost(url, {})
        .then(function () { showToast(successMessage); refreshState(); })
        .catch(function () { showToast('No se pudo completar. Inténtalo otra vez.', true); })
        .then(function () { button.disabled = false; });
    }
  });
}
function rewardsStatusText(rewards) {
  if (!rewards || !rewards.enabled) return { text: 'Apagado · búsqueda anónima', cls: 'pill is-off' };
  if (!rewards.signedIn) return { text: 'Activo · sin sesión Microsoft', cls: 'pill is-loading' };
  return { text: 'Sesión Microsoft iniciada', cls: 'pill' };
}
applyStateExtra = function (state) {
  var rewards = state.rewards || {};
  var settings = state.settings || {};
  var toggle = $('rewards-toggle');
  if (toggle && document.activeElement !== toggle &&
      typeof settings.rewardsEnabled === 'boolean') {
    toggle.checked = settings.rewardsEnabled;
  }
  var pill = document.querySelector('[data-rewards-pill]');
  if (pill) {
    var p = rewardsStatusText({
      enabled: settings.rewardsEnabled === true || rewards.enabled === true,
      signedIn: rewards.signedIn === true
    });
    pill.textContent = p.text;
    pill.className = p.cls;
  }
  var pointsRow = $('rewards-points-row');
  if (pointsRow) {
    var hasPoints = typeof rewards.points === 'number' &&
      settings.rewardsEnabled === true && rewards.signedIn === true;
    pointsRow.hidden = !hasPoints;
    if (hasPoints) {
      $('rewards-points').textContent = rewards.points.toLocaleString('es');
      var daily = $('rewards-daily');
      if (typeof rewards.dailyEarned === 'number' && typeof rewards.dailyGoal === 'number') {
        daily.textContent = rewards.dailyEarned.toLocaleString('es') + ' de ' +
          rewards.dailyGoal.toLocaleString('es') + ' puntos hoy';
      } else {
        daily.textContent = 'puntos Microsoft Rewards';
      }
    }
  }
  var loginBtn = $('rewards-login-btn');
  if (loginBtn) loginBtn.hidden = rewards.signedIn === true;
  var openBtn = $('rewards-open-btn');
  if (openBtn) openBtn.hidden = rewards.signedIn !== true;
  var logoutBtn = $('rewards-logout-btn');
  if (logoutBtn) logoutBtn.hidden = rewards.signedIn !== true &&
    settings.rewardsEnabled !== true;
};
$('rewards-toggle').addEventListener('change', function () {
  saveSetting('rewardsEnabled', this.checked).then(refreshState);
});
$('rewards-login-btn').addEventListener('click', function () {
  var button = this;
  button.disabled = true;
  apiPost('starbish://api/rewards/login', {})
    .then(function () {
      showToast('Inicia sesión en la pestaña de Microsoft que se abrió');
      refreshState();
    })
    .catch(function () { showToast('No se pudo abrir el inicio de sesión.', true); })
    .then(function () { button.disabled = false; });
});
$('rewards-open-btn').addEventListener('click', function () {
  apiPost('starbish://api/rewards/open', {})
    .catch(function () { showToast('No se pudo abrir Microsoft Rewards.', true); });
});
$('rewards-logout-btn').addEventListener('click', function () {
  var button = this;
  openConfirm({
    title: '¿Cerrar sesión y borrar Rewards?',
    body: 'Se borra por completo la partición de Microsoft Rewards (cookies y datos de esa sesión) y el modo se apaga. Tus puntos ya ganados quedan en tu cuenta Microsoft.',
    confirmLabel: 'Cerrar sesión y borrar',
    onConfirm: function () {
      button.disabled = true;
      apiPost('starbish://api/rewards/logout', {})
        .then(function () { showToast('Sesión Rewards borrada'); refreshState(); })
        .catch(function () { showToast('No se pudo borrar la sesión Rewards.', true); })
        .then(function () { button.disabled = false; });
    }
  });
});
$('clear-data-btn').addEventListener('click', function () {
  runSessionAction(this, 'starbish://api/clear-data', {
    title: '¿Borrar los datos de la sesión?',
    body: 'Se descartan cookies, caché y datos de sitios de esta sesión. También se cierra y borra la sesión de Microsoft Rewards si el modo está activo. Tus marcadores y ajustes se conservan.',
    confirmLabel: 'Borrar datos'
  }, 'Datos de la sesión borrados');
});
$('new-identity-btn').addEventListener('click', function () {
  runSessionAction(this, 'starbish://api/new-identity', {
    title: '¿Empezar una Nueva Identidad?',
    body: 'La sesión amnésica se descarta por completo (cookies y datos de sitios) y empiezas limpio, como si acabaras de abrir Starbish. Tus marcadores y ajustes se conservan. La sesión de Microsoft Rewards no se toca; pa’ borrarla usa Borrar datos o Cerrar sesión y borrar en la tarjeta Rewards.',
    confirmLabel: 'Nueva Identidad'
  }, 'Identidad nueva lista: sesión limpia');
});
`;

function renderSettingsPage(state) {
  const s = normalizeState(state);
  const { settings, shield, rewards } = s;
  const rewardsPill = !settings.rewardsEnabled
    ? { text: 'Apagado · búsqueda anónima', cls: 'pill is-off' }
    : !rewards.signedIn
      ? { text: 'Activo · sin sesión Microsoft', cls: 'pill is-loading' }
      : { text: 'Sesión Microsoft iniciada', cls: 'pill' };
  const isCustomHome = settings.homePage !== 'starbish://newtab'
    && settings.homePage !== 'starbish://search';
  const pill = !shield.enabled
    ? { text: 'Desactivado', cls: 'pill is-off' }
    : !shield.ready
      ? { text: 'Activo · cargando listas', cls: 'pill is-loading' }
      : { text: 'Activo · listas listas', cls: 'pill' };
  const zoomOptions = ZOOM_OPTIONS.map((z) =>
    `<option value="${z}"${z === settings.defaultZoom ? ' selected' : ''}>${Math.round(z * 100)} %</option>`,
  ).join('');
  const summaryKeys = ['Ctrl+T', 'Ctrl+L', 'Ctrl+Shift+N', 'Ctrl+,'];
  const summaryRows = summaryKeys
    .map((keys) => SHORTCUTS.find((x) => x.keys === keys))
    .filter(Boolean)
    .map((x) => `          <tr><td class="keys">${kbdHtml(x.keys)}</td><td class="desc">${esc(x.description)}</td></tr>`)
    .join('\n');

  const content = `
      <section class="card" id="general" aria-labelledby="general-title">
        <h2 id="general-title">${icon('settings')}General</h2>
        <p class="card-intro">Lo básico de cada sesión. Todo se guarda al momento, solo en este equipo.</p>
        <div class="row">
          <div class="row-text">
            <p class="row-label"><label for="home-page-select">Página de inicio</label></p>
            <p class="row-help">Lo que se abre con Alt+Home y en cada pestaña nueva.</p>
          </div>
          <div class="row-control">
            <select id="home-page-select">
              <option value="starbish://newtab"${settings.homePage === 'starbish://newtab' ? ' selected' : ''}>Inicio Starbish</option>
              <option value="starbish://search"${settings.homePage === 'starbish://search' ? ' selected' : ''}>Buscador Starbish</option>
              <option value="custom"${isCustomHome ? ' selected' : ''}>Página personalizada</option>
            </select>
          </div>
        </div>
        <div class="row" id="home-custom-row"${isCustomHome ? '' : ' hidden'}>
          <div class="row-text">
            <p class="row-label"><label for="home-page-custom">Dirección personalizada</label></p>
            <p class="row-help">Solo HTTPS. Se guarda cuando pulses Guardar.</p>
            <p class="field-error" id="home-custom-error" role="alert" hidden></p>
          </div>
          <div class="row-control">
            <input type="url" id="home-page-custom" placeholder="https://ejemplo.com" autocomplete="off" spellcheck="false" value="${isCustomHome ? esc(settings.homePage) : ''}">
            <button type="button" class="btn btn-primary" id="home-custom-save">Guardar</button>
          </div>
        </div>
        <div class="row">
          <div class="row-text">
            <p class="row-label"><label for="zoom-select">Zoom por defecto</label></p>
            <p class="row-help">Tamaño inicial de las páginas. Ctrl++ y Ctrl+- ajustan la pestaña actual.</p>
          </div>
          <div class="row-control"><select id="zoom-select">${zoomOptions}</select></div>
        </div>
        <div class="row">
          <div class="row-text">
            <p class="row-label">Barra de marcadores</p>
            <p class="row-help">Muestra tus marcadores bajo la barra de direcciones. También con Ctrl+Shift+B.</p>
          </div>
          <div class="row-control">${switchHtml('bookmarks-bar-toggle', 'Barra de marcadores', settings.bookmarksBar)}</div>
        </div>
      </section>

      <section class="card" id="escudo" aria-labelledby="escudo-title">
        <h2 id="escudo-title">${icon('shield')}Escudo</h2>
        <p class="card-intro">Bloquea anuncios y rastreadores antes de que carguen. Sin excepciones pagadas: nadie paga por pasar el escudo.</p>
        <div class="row">
          <div class="row-text">
            <p class="row-label">Escudo anti-rastreo</p>
            <p class="row-help">Si lo apagas, las páginas cargan con sus anuncios y rastreadores.</p>
          </div>
          <div class="row-control">
            <span class="${pill.cls}" data-shield-pill>${pill.text}</span>
            ${switchHtml('shield-toggle', 'Escudo anti-rastreo', settings.shieldEnabled)}
          </div>
        </div>
        <div class="row">
          <div class="row-text">
            <p class="row-label">Bloqueados</p>
            <p class="row-help">Anuncios y rastreadores detenidos por el escudo.</p>
          </div>
          <div class="row-control stat">
            <div>
              <div class="stat-num" data-shield-count>${formatNumber(shield.totalBlocked)}</div>
              <p class="stat-label">en total</p>
            </div>
          </div>
        </div>
      </section>

      <section class="card" id="buscador" aria-labelledby="buscador-title">
        <h2 id="buscador-title">${icon('search')}Buscador</h2>
        <p class="card-intro"><strong>Starbish</strong> es el buscador fijo del navegador: no hay otro que elegir ni se puede cambiar por uno que te rastree. Bing trabaja solo como motor por detrás; los resultados se muestran con identidad Starbish, los enlaces van directos a cada sitio sin pasar por bing.com y tus búsquedas no quedan en ningún historial.</p>
        <form class="search-form" id="search-form" action="starbish://search" method="get">
          <label class="sr-only" for="search-input">Buscar en Starbish</label>
          <input type="search" id="search-input" name="q" placeholder="Buscar en Starbish…" autocomplete="off">
          <button type="submit" class="btn btn-primary">Buscar</button>
          <a class="btn" href="starbish://search">Abrir buscador</a>
        </form>
      </section>

      <section class="card" id="rewards" aria-labelledby="rewards-title">
        <h2 id="rewards-title">${icon('gift')}Microsoft Rewards</h2>
        <p class="card-intro">Opcional y <strong>apagado por defecto</strong>. Microsoft da puntos por buscar en Bing con tu cuenta iniciada. Si activas este modo e inicias sesión, tus búsquedas en Starbish van asociadas a tu cuenta Microsoft pa’ sumar puntos, y la página de resultados sigue siendo Starbish. El intercambio es claro: <strong>recompensa o anonimato</strong>, las dos no van juntas. El resto de tu navegación sigue amnésica y la sesión de Microsoft vive aislada en su propia partición; Starbish nunca ve tu contraseña, el login ocurre en la página real de Microsoft.</p>
        <div class="row">
          <div class="row-text">
            <p class="row-label">Modo Rewards</p>
            <p class="row-help">Sin activarlo, cero cambios: búsqueda anónima como siempre y ningún punto se acredita.</p>
          </div>
          <div class="row-control">
            <span class="${rewardsPill.cls}" data-rewards-pill>${rewardsPill.text}</span>
            ${switchHtml('rewards-toggle', 'Modo Rewards', settings.rewardsEnabled)}
          </div>
        </div>
        <div class="row" id="rewards-points-row"${rewards.points === null ? ' hidden' : ''}>
          <div class="row-text">
            <p class="row-label">Tus puntos</p>
            <p class="row-help" id="rewards-daily">${rewards.dailyEarned !== null && rewards.dailyGoal !== null ? `${formatNumber(rewards.dailyEarned)} de ${formatNumber(rewards.dailyGoal)} puntos hoy` : 'puntos Microsoft Rewards'}</p>
          </div>
          <div class="row-control stat">
            <div>
              <div class="stat-num" id="rewards-points">${rewards.points === null ? '—' : formatNumber(rewards.points)}</div>
              <p class="stat-label">puntos</p>
            </div>
          </div>
        </div>
        <div class="actions">
          <button type="button" class="btn btn-primary" id="rewards-login-btn"${rewards.signedIn ? ' hidden' : ''}>Iniciar sesión en Microsoft</button>
          <button type="button" class="btn" id="rewards-open-btn"${rewards.signedIn ? '' : ' hidden'}>Abrir Microsoft Rewards</button>
          <button type="button" class="btn btn-danger" id="rewards-logout-btn"${rewards.signedIn || settings.rewardsEnabled ? '' : ' hidden'}>Cerrar sesión y borrar</button>
        </div>
        <p class="row-help" style="margin-top:12px">Borrar datos de la sesión también cierra y borra esta sesión Rewards. Nueva Identidad no la toca. Cerrar sesión y borrar elimina su partición completa y apaga el modo; los puntos ya ganados quedan en tu cuenta.</p>
      </section>

      <section class="card" id="privacidad" aria-labelledby="privacidad-title">
        <h2 id="privacidad-title">${icon('lock')}Privacidad</h2>
        <p class="card-intro">Starbish es amnésico: la sesión se olvida al cerrar. Esto es exactamente lo que queda y lo que no.</p>
        <div class="cols">
          <div class="col-box keep">
            <h3>${icon('check')}Se guarda</h3>
            <ul>
              <li>Tus marcadores</li>
              <li>Tus ajustes de esta página</li>
              <li>Tu sesión Microsoft Rewards, solo si activas el modo (partición separada y aislada)</li>
            </ul>
          </div>
          <div class="col-box drop">
            <h3>${icon('cross')}No se guarda</h3>
            <ul>
              <li>Historial de navegación (no existe)</li>
              <li>Cookies y datos de sitios al cerrar (excepto la sesión Rewards si activas el modo)</li>
              <li>Búsquedas ni telemetría</li>
            </ul>
          </div>
        </div>
        <div class="actions">
          <button type="button" class="btn btn-danger" id="clear-data-btn">Borrar datos de la sesión</button>
          <button type="button" class="btn btn-danger" id="new-identity-btn">Nueva Identidad</button>
        </div>
        <p class="row-help" style="margin-top:12px">Borrar datos limpia cookies, caché y datos de sitios ahora mismo, y también cierra y borra la sesión Rewards. Nueva Identidad (Ctrl+Shift+N) descarta la sesión amnésica entera y empiezas limpio, sin tocar Rewards. En ambos casos marcadores y ajustes se conservan.</p>
      </section>

      <section class="card" id="atajos" aria-labelledby="atajos-title">
        <h2 id="atajos-title">${icon('keyboard')}Atajos</h2>
        <p class="card-intro">Los de todos los días. La lista completa, por grupos, está en su página.</p>
        <table>
          <caption class="sr-only">Resumen de atajos de teclado</caption>
          <tbody>
${summaryRows}
          </tbody>
        </table>
        <div class="actions"><a class="btn" href="starbish://shortcuts">Ver todos los atajos</a></div>
      </section>

      <section class="card" id="acerca" aria-labelledby="acerca-title">
        <h2 id="acerca-title" class="sr-only">Acerca de Starbish</h2>
        <div class="about-head">
          ${MARK}
          <div>
            <p class="about-name">Star<span>bish</span> Browser</p>
            <p class="about-tag">Navegador privado con sesión amnésica, escudo anti-rastreo y buscador propio.</p>
          </div>
        </div>
        <div class="spec">
          <div class="spec-item"><p class="spec-label">Versión</p><p class="spec-value" data-version>${esc(s.version || '—')}</p></div>
          <div class="spec-item"><p class="spec-label">Electron</p><p class="spec-value" data-electron>${esc(s.electron || '—')}</p></div>
          <div class="spec-item"><p class="spec-label">Chromium</p><p class="spec-value" data-chrome>${esc(s.chrome || '—')}</p></div>
          <div class="spec-item"><p class="spec-label">Licencia</p><p class="spec-value">GPL-3.0</p></div>
        </div>
      </section>`;

  return pageShell({
    active: 'settings',
    title: 'Ajustes',
    eyebrow: 'Starbish · Configuración',
    lede: 'Todo lo que Starbish guarda de ti cabe en esta página: tus marcadores y estos ajustes. El resto se olvida al cerrar.',
    content,
    script: SETTINGS_SCRIPT,
    version: s.version,
  });
}

function bookmarkRowHtml(b) {
  const domain = domainOf(b.url);
  const safe = isSafeBookmarkUrl(b.url);
  const letter = (domain.replace(/^www\./, '').charAt(0) || '?').toUpperCase();
  const title = safe
    ? `<a class="bm-title" href="${esc(b.url)}">${esc(b.title)}</a>`
    : `<span class="bm-title">${esc(b.title)}</span>`;
  const open = safe
    ? `<a class="btn btn-small" href="${esc(b.url)}">Abrir</a>`
    : '<span class="btn btn-small" aria-disabled="true">Abrir</span>';
  return `        <article class="bm-row" data-url="${esc(b.url)}">
          <span class="bm-tile" aria-hidden="true">${esc(letter)}</span>
          <div class="bm-main">
            ${title}
            <p class="bm-meta"><span class="bm-domain">${esc(domain)}</span> · ${esc(formatDate(b.addedAt))} · ${esc(b.url)}</p>
          </div>
          <div class="bm-actions">
            ${open}
            <button type="button" class="btn btn-small" data-action="rename">Renombrar</button>
            <button type="button" class="btn btn-small btn-danger" data-action="delete">Borrar</button>
          </div>
        </article>`;
}

function bookmarksScript(initialJson) {
  return `
var bookmarks = ${initialJson};
var bookmarkFilter = '';
function el(tag, className, text) {
  var node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function domainOfClient(url) {
  try { return new URL(url).hostname || url; } catch (e) { return url; }
}
function fold(text) {
  return String(text).toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '');
}
function emptyState(title, body, withHomeLink) {
  var box = el('div', 'empty');
  var iconWrap = el('div');
  iconWrap.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v16l-5-4.2L7 20z"/></svg>';
  box.appendChild(iconWrap);
  box.appendChild(el('h2', null, title));
  box.appendChild(el('p', null, body));
  if (withHomeLink) {
    var link = el('a', 'btn btn-primary', 'Ir al inicio');
    link.href = 'starbish://newtab';
    box.appendChild(link);
  }
  return box;
}
function startRename(row, bookmark) {
  if (row.querySelector('.rename-row')) return;
  var main = row.querySelector('.bm-main');
  var wrap = el('div', 'rename-row');
  var input = el('input');
  input.type = 'text';
  input.value = bookmark.title;
  input.maxLength = 200;
  input.setAttribute('aria-label', 'Nuevo nombre del marcador');
  var save = el('button', 'btn btn-small btn-primary', 'Guardar');
  save.type = 'button';
  var cancel = el('button', 'btn btn-small', 'Cancelar');
  cancel.type = 'button';
  wrap.appendChild(input);
  wrap.appendChild(save);
  wrap.appendChild(cancel);
  main.appendChild(wrap);
  input.focus();
  input.select();
  cancel.addEventListener('click', renderBookmarks);
  input.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') { event.preventDefault(); save.click(); }
    if (event.key === 'Escape') renderBookmarks();
  });
  save.addEventListener('click', function () {
    var title = input.value.trim();
    if (!title) { showToast('El nombre no puede quedar vacío.', true); input.focus(); return; }
    save.disabled = true;
    apiPost('starbish://api/bookmarks/rename', { url: bookmark.url, title: title })
      .then(function () {
        bookmark.title = title;
        renderBookmarks();
        showToast('Marcador renombrado');
      })
      .catch(function () {
        save.disabled = false;
        showToast('No se pudo renombrar. Inténtalo otra vez.', true);
      });
  });
}
function askDelete(bookmark) {
  openConfirm({
    title: '¿Borrar este marcador?',
    body: 'Se borrará «' + bookmark.title + '» (' + domainOfClient(bookmark.url) + '). Esta acción no se puede deshacer.',
    confirmLabel: 'Borrar marcador',
    onConfirm: function () {
      apiPost('starbish://api/bookmarks/delete', { url: bookmark.url })
        .then(function () {
          bookmarks = bookmarks.filter(function (b) { return b.url !== bookmark.url; });
          renderBookmarks();
          showToast('Marcador borrado');
        })
        .catch(function () { showToast('No se pudo borrar. Inténtalo otra vez.', true); });
    }
  });
}
function bookmarkRow(bookmark) {
  var domain = domainOfClient(bookmark.url);
  var safe = /^https?:\\/\\//i.test(bookmark.url);
  var row = el('article', 'bm-row');
  var letter = (domain.replace(/^www\\./, '').charAt(0) || '?').toUpperCase();
  var tile = el('span', 'bm-tile', letter);
  tile.setAttribute('aria-hidden', 'true');
  row.appendChild(tile);
  var main = el('div', 'bm-main');
  var title = el(safe ? 'a' : 'span', 'bm-title', bookmark.title);
  if (safe) title.href = bookmark.url;
  main.appendChild(title);
  var date = bookmark.addedAt ? new Date(bookmark.addedAt) : null;
  var dateText = date && !isNaN(date.getTime())
    ? date.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Sin fecha';
  var meta = el('p', 'bm-meta');
  meta.appendChild(el('span', 'bm-domain', domain));
  meta.appendChild(document.createTextNode(' · ' + dateText + ' · ' + bookmark.url));
  main.appendChild(meta);
  row.appendChild(main);
  var actions = el('div', 'bm-actions');
  var open = el(safe ? 'a' : 'span', 'btn btn-small', 'Abrir');
  if (safe) open.href = bookmark.url;
  else open.setAttribute('aria-disabled', 'true');
  var rename = el('button', 'btn btn-small', 'Renombrar');
  rename.type = 'button';
  rename.addEventListener('click', function () { startRename(row, bookmark); });
  var del = el('button', 'btn btn-small btn-danger', 'Borrar');
  del.type = 'button';
  del.addEventListener('click', function () { askDelete(bookmark); });
  actions.appendChild(open);
  actions.appendChild(rename);
  actions.appendChild(del);
  row.appendChild(actions);
  return row;
}
function renderBookmarks() {
  var list = $('bm-list');
  var count = $('bm-count');
  var needle = fold(bookmarkFilter.trim());
  var visible = bookmarks.filter(function (b) {
    if (!needle) return true;
    return fold(b.title).indexOf(needle) !== -1 ||
      fold(b.url).indexOf(needle) !== -1 ||
      fold(domainOfClient(b.url)).indexOf(needle) !== -1;
  });
  list.textContent = '';
  if (bookmarks.length === 0) {
    list.appendChild(emptyState('Todavía no hay marcadores',
      'Guarda una página con Ctrl+D y aparecerá aquí. Es de lo poco que Starbish conserva entre sesiones.', true));
  } else if (visible.length === 0) {
    list.appendChild(emptyState('Sin resultados',
      'Ningún marcador coincide con tu búsqueda. Prueba con otra palabra o con el dominio.', false));
  } else {
    visible.forEach(function (b) { list.appendChild(bookmarkRow(b)); });
  }
  if (needle && bookmarks.length > 0) {
    count.textContent = visible.length + ' de ' + bookmarks.length + (bookmarks.length === 1 ? ' marcador' : ' marcadores');
  } else {
    count.textContent = bookmarks.length + (bookmarks.length === 1 ? ' marcador' : ' marcadores');
  }
}
$('bm-search').addEventListener('input', function () {
  bookmarkFilter = this.value;
  renderBookmarks();
});
applyStateExtra = function (state) {
  if (Array.isArray(state.bookmarks)) {
    bookmarks = state.bookmarks
      .filter(function (b) { return b && typeof b.url === 'string' && b.url; })
      .map(function (b) {
        return { title: String(b.title || b.url), url: b.url, addedAt: Number(b.addedAt) || 0 };
      });
    renderBookmarks();
  }
};
renderBookmarks();
`;
}

function renderBookmarksPage(state) {
  const s = normalizeState(state);
  const initialJson = JSON.stringify(s.bookmarks)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const list = s.bookmarks.length
    ? s.bookmarks.map(bookmarkRowHtml).join('\n')
    : `        <div class="empty">
          ${icon('bookmark')}
          <h2>Todavía no hay marcadores</h2>
          <p>Guarda una página con Ctrl+D y aparecerá aquí. Es de lo poco que Starbish conserva entre sesiones.</p>
          <a class="btn btn-primary" href="starbish://newtab">Ir al inicio</a>
        </div>`;
  const count = `${s.bookmarks.length} ${s.bookmarks.length === 1 ? 'marcador' : 'marcadores'}`;

  const content = `
      <div class="toolbar">
        <label class="sr-only" for="bm-search">Buscar en marcadores</label>
        <input type="search" id="bm-search" placeholder="Buscar por título o dominio…" autocomplete="off">
        <p class="count" id="bm-count" aria-live="polite">${count}</p>
      </div>
      <div class="bm-list" id="bm-list">
${list}
      </div>`;

  return pageShell({
    active: 'bookmarks',
    title: 'Marcadores',
    eyebrow: 'Starbish · Guardados',
    lede: 'Lo que tú decides guardar, y nada más. Sin historial detrás: si no lo marcaste, Starbish no lo recuerda.',
    content,
    script: bookmarksScript(initialJson),
    version: s.version,
  });
}

const SHORTCUTS_SCRIPT = `
$('shortcut-search').addEventListener('input', function () {
  var needle = this.value.trim().toLowerCase();
  var groups = document.querySelectorAll('[data-shortcut-group]');
  var shown = 0;
  groups.forEach(function (group) {
    var visibleInGroup = 0;
    group.querySelectorAll('tbody tr').forEach(function (row) {
      var match = !needle || row.getAttribute('data-search').indexOf(needle) !== -1;
      row.hidden = !match;
      if (match) visibleInGroup++;
    });
    group.hidden = visibleInGroup === 0;
    shown += visibleInGroup;
  });
  $('shortcut-count').textContent = needle
    ? shown + (shown === 1 ? ' atajo' : ' atajos')
    : '';
  $('shortcut-empty').hidden = shown !== 0;
});
`;

function renderShortcutsPage(state) {
  const s = normalizeState(state);
  const groups = groupShortcuts().map(({ group, shortcuts }) => {
    const rows = shortcuts.map((x) => `          <tr data-search="${esc(`${x.keys} ${x.description} ${group}`.toLowerCase())}"><td class="keys">${kbdHtml(x.keys)}</td><td class="desc">${esc(x.description)}</td></tr>`).join('\n');
    return `      <section class="card" data-shortcut-group aria-label="Atajos de ${esc(group)}">
        <h2>${esc(group)}</h2>
        <table>
          <caption class="sr-only">Atajos de ${esc(group)}</caption>
          <thead><tr><th scope="col">Atajo</th><th scope="col">Acción</th></tr></thead>
          <tbody>
${rows}
          </tbody>
        </table>
      </section>`;
  }).join('\n');

  const content = `
      <div class="note" role="note">
        ${icon('info')}
        <p><strong>Ctrl+H no abre ningún historial.</strong> ${esc(HISTORY_NOTE.replace(/^Ctrl\+H no abre ningún historial: /, ''))}</p>
      </div>
      <div class="toolbar">
        <label class="sr-only" for="shortcut-search">Filtrar atajos</label>
        <input type="search" id="shortcut-search" placeholder="Filtrar atajos… (p. ej. pestaña, zoom, identidad)" autocomplete="off">
        <p class="count" id="shortcut-count" aria-live="polite"></p>
      </div>
${groups}
      <div class="empty" id="shortcut-empty" hidden>
        ${icon('keyboard')}
        <h2>Sin atajos para ese filtro</h2>
        <p>Prueba con otra palabra: pestaña, zoom, marcadores, identidad…</p>
      </div>`;

  return pageShell({
    active: 'shortcuts',
    title: 'Atajos de teclado',
    eyebrow: 'Starbish · Teclado',
    lede: 'Todo Starbish se puede manejar sin soltar el teclado, incluida la salida de emergencia: Ctrl+Shift+N y sesión limpia.',
    content,
    script: SHORTCUTS_SCRIPT,
    version: s.version,
  });
}

module.exports = { renderSettingsPage, renderBookmarksPage, renderShortcutsPage, esc };
