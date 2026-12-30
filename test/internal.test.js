'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  renderSettingsPage, renderBookmarksPage, renderShortcutsPage, esc,
} = require('../src/lib/internalPages');
const {
  SHORTCUTS, HISTORY_NOTE, groupShortcuts, renderShortcutsList,
} = require('../src/lib/shortcuts');

const STATE = {
  settings: {
    shieldEnabled: true, bookmarksBar: false, defaultZoom: 1.25,
    homePage: 'starbish://newtab',
  },
  bookmarks: [
    { title: 'Ejemplo', url: 'https://www.example.com/pagina', addedAt: Date.UTC(2026, 0, 15, 12) },
    { title: 'Otro sitio', url: 'https://otro.example.org/', addedAt: Date.UTC(2026, 5, 2, 12) },
  ],
  version: '1.6.0',
  electron: '45.8.2',
  chrome: '140.0.0.0',
  shield: { enabled: true, ready: true, totalBlocked: 12345 },
};

function clientScript(html) {
  const match = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(match, 'la página lleva script inline');
  return match[1];
}

test('esc escapa HTML y comillas', () => {
  assert.equal(esc('<a href="x">\'&\'</a>'),
    '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(42), '42');
});

test('shortcuts: sin duplicados y con forma completa', () => {
  const keys = SHORTCUTS.map((s) => s.keys);
  assert.equal(new Set(keys).size, keys.length, 'keys duplicadas');
  const actions = SHORTCUTS.map((s) => s.action);
  assert.equal(new Set(actions).size, actions.length, 'actions duplicadas');
  for (const s of SHORTCUTS) {
    for (const field of ['keys', 'action', 'description', 'group']) {
      assert.equal(typeof s[field], 'string', `${s.keys}.${field}`);
      assert.ok(s[field].length > 0, `${s.keys}.${field} vacío`);
    }
  }
});

test('shortcuts: están todos los atajos pedidos', () => {
  const keys = new Set(SHORTCUTS.map((s) => s.keys));
  for (const required of [
    'Ctrl+T', 'Ctrl+W', 'Ctrl+L', 'Ctrl+F', 'Ctrl+D', 'Ctrl+R',
    'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+1…9', 'Ctrl+Shift+T',
    'Ctrl+Shift+N', 'Ctrl+J', 'Ctrl+B', 'Ctrl+,', 'Ctrl+Shift+B',
    'Ctrl+Shift+Delete', 'Alt+←', 'Alt+→', 'Alt+Home',
    'Ctrl+PageUp', 'Ctrl+PageDown', 'F5', 'F6',
    'Ctrl++', 'Ctrl+-', 'Ctrl+0', 'Esc', 'Ctrl+H',
  ]) {
    assert.ok(keys.has(required), `falta ${required}`);
  }
  const byKeys = Object.fromEntries(SHORTCUTS.map((s) => [s.keys, s]));
  assert.equal(byKeys['Ctrl+J'].action, 'open-downloads');
  assert.equal(byKeys['Ctrl+Shift+N'].action, 'new-identity');
  assert.equal(byKeys['Ctrl+Shift+Delete'].action, 'clear-data');
  assert.equal(byKeys['Ctrl+,'].action, 'open-settings');
});

test('shortcuts: nota Ctrl+H, sin historial por diseño amnésico', () => {
  assert.match(HISTORY_NOTE, /Ctrl\+H/);
  assert.match(HISTORY_NOTE, /no guarda historial/i);
  const entry = SHORTCUTS.find((s) => s.keys === 'Ctrl+H');
  assert.match(entry.description, /sin historial/i);
  const html = renderShortcutsList();
  assert.match(html, /Ctrl\+H/);
  assert.match(html, /amnésico/);
  for (const { group, shortcuts } of groupShortcuts()) {
    assert.ok(shortcuts.length > 0, group);
    assert.ok(html.includes(group), `render sin grupo ${group}`);
  }
});

test('ajustes: secciones, controles y estado renderizado', () => {
  const html = renderSettingsPage(STATE);
  for (const section of ['General', 'Escudo', 'Buscador', 'Privacidad', 'Atajos', 'Acerca de Starbish']) {
    assert.ok(html.includes(section), `falta sección ${section}`);
  }
  // Página de inicio: tres opciones, newtab seleccionada.
  assert.match(html, /id="home-page-select"/);
  assert.match(html, /<option value="starbish:\/\/newtab" selected>/);
  assert.match(html, /<option value="starbish:\/\/search">/);
  assert.match(html, /<option value="custom">/);
  assert.match(html, /id="home-page-custom"[^>]*placeholder="https:\/\//);
  assert.match(html, /id="home-custom-save"/);
  // Zoom 50–200 % con 125 % seleccionado.
  assert.match(html, /<option value="0\.5">50 %<\/option>/);
  assert.match(html, /<option value="1\.25" selected>125 %<\/option>/);
  assert.match(html, /<option value="2">200 %<\/option>/);
  // Toggles según estado: escudo on, barra de marcadores off.
  assert.match(html, /id="shield-toggle"[^>]*checked/);
  assert.doesNotMatch(html, /id="bookmarks-bar-toggle"[^>]*checked/);
  // Escudo: estado y total con separador de miles.
  assert.match(html, /data-shield-pill>Activo · listas listas</);
  assert.match(html, /data-shield-count>12\.345</);
  // Buscador fijo explicado, Bing detrás, enlace a buscar.
  assert.match(html, /Bing trabaja solo como motor por detrás/);
  assert.match(html, /sin pasar por bing\.com/);
  assert.match(html, /href="starbish:\/\/search"/);
  // Privacidad: qué se guarda / qué no, botones con confirmación en página.
  assert.match(html, /Se guarda/);
  assert.match(html, /No se guarda/);
  assert.match(html, /Historial de navegación \(no existe\)/);
  assert.match(html, /id="clear-data-btn"/);
  assert.match(html, /id="new-identity-btn"/);
  assert.match(html, /role="alertdialog"/);
  assert.doesNotMatch(html, /window\.confirm|[^a-z]confirm\(/);
  // Atajos: resumen + enlace. Acerca: marca SVG, versiones, GPL-3.0.
  assert.match(html, /href="starbish:\/\/shortcuts"/);
  assert.match(html, /<svg viewBox="0 0 96 96"/);
  assert.match(html, /data-version>1\.6\.0</);
  assert.match(html, /data-electron>45\.8\.2</);
  assert.match(html, /data-chrome>140\.0\.0\.0</);
  assert.match(html, /GPL-3\.0/);
});

test('ajustes: habla con la API interna y da feedback', () => {
  const html = renderSettingsPage(STATE);
  for (const endpoint of [
    'starbish://api/state',
    'starbish://api/settings',
    'starbish://api/clear-data',
    'starbish://api/new-identity',
  ]) {
    assert.ok(html.includes(endpoint), `falta ${endpoint}`);
  }
  assert.match(html, /apiPost\('starbish:\/\/api\/settings', \{ key: key, value: value \}\)/);
  assert.match(html, /saveSetting\('shieldEnabled'/);
  assert.match(html, /saveSetting\('bookmarksBar'/);
  assert.match(html, /saveSetting\('defaultZoom', Number\(this\.value\)\)/);
  assert.match(html, /saveSetting\('homePage'/);
  assert.match(html, /id="toast" role="status" aria-live="polite"/);
  assert.match(html, /showToast\('Guardado'\)/);
});

test('ajustes: inicio personalizado y escudo apagado se reflejan', () => {
  const html = renderSettingsPage({
    ...STATE,
    settings: {
      shieldEnabled: false, bookmarksBar: true, defaultZoom: 100,
      homePage: 'https://inicio.example.com/?a=1&b="2"',
    },
    shield: { enabled: false, ready: false, totalBlocked: 0 },
  });
  assert.match(html, /<option value="custom" selected>/);
  assert.ok(html.includes('value="https://inicio.example.com/?a=1&amp;b=&quot;2&quot;"'));
  assert.doesNotMatch(html, /id="home-custom-row" hidden/);
  assert.match(html, /data-shield-pill>Desactivado</);
  assert.match(html, /<option value="1" selected>100 %<\/option>/);
  assert.match(html, /id="bookmarks-bar-toggle"[^>]*checked/);
});

test('marcadores: lista con dominio, fecha, contador y acciones', () => {
  const html = renderBookmarksPage(STATE);
  assert.match(html, /id="bm-search"/);
  assert.match(html, /id="bm-count"[^>]*>2 marcadores</);
  assert.match(html, /href="https:\/\/www\.example\.com\/pagina"[^>]*>Ejemplo</);
  assert.match(html, /bm-domain">www\.example\.com</);
  assert.match(html, /15 ene 2026/);
  assert.match(html, /data-action="rename"/);
  assert.match(html, /data-action="delete"/);
  assert.match(html, />Abrir</);
  // API de renombrar/borrar y filtro en vivo.
  assert.ok(html.includes('starbish://api/bookmarks/rename'));
  assert.ok(html.includes('starbish://api/bookmarks/delete'));
  assert.match(html, /\{ url: bookmark\.url, title: title \}/);
  assert.match(html, /\{ url: bookmark\.url \}/);
  assert.match(html, /addEventListener\('input'/);
  // Datos dinámicos del cliente con textContent, no innerHTML.
  assert.match(html, /textContent = text/);
});

test('marcadores: estado vacío elegante', () => {
  const html = renderBookmarksPage({ ...STATE, bookmarks: [] });
  assert.match(html, /Todavía no hay marcadores/);
  assert.match(html, /Ctrl\+D/);
  assert.match(html, /id="bm-count"[^>]*>0 marcadores</);
  assert.match(html, /href="starbish:\/\/newtab"/);
});

test('marcadores: datos peligrosos escapados, sin href javascript:', () => {
  const html = renderBookmarksPage({
    ...STATE,
    bookmarks: [
      { title: '<script>alert(1)</script>', url: 'https://example.com/"><svg onload=x>', addedAt: 0 },
      { title: 'Trampa', url: 'javascript:alert(1)', addedAt: 0 },
    ],
  });
  assert.ok(!html.includes('<script>alert(1)</script>'), 'título sin escapar');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('"><svg onload'), 'url sin escapar en atributo');
  assert.ok(!html.includes('href="javascript:'), 'href javascript:');
  // El JSON incrustado tampoco puede cerrar el script.
  assert.equal((html.match(/<\/script>/g) || []).length, 1);
});

test('atajos: tabla por grupos, nota Ctrl+H y filtro', () => {
  const html = renderShortcutsPage(STATE);
  for (const { group } of groupShortcuts()) {
    assert.ok(html.includes(`Atajos de ${group}`), `falta grupo ${group}`);
  }
  assert.match(html, /<kbd>Ctrl<\/kbd>/);
  assert.match(html, /Ctrl\+H no abre ningún historial/);
  assert.match(html, /amnésico por diseño/);
  assert.match(html, /id="shortcut-search"/);
  assert.ok(html.includes('data-search="ctrl+j'));
  assert.ok(html.includes('data-search="ctrl+shift+n'));
});

test('las tres páginas: shell, CSP, tokens y JS válido', () => {
  const pages = {
    settings: renderSettingsPage(STATE),
    bookmarks: renderBookmarksPage(STATE),
    shortcuts: renderShortcutsPage(STATE),
  };
  for (const [name, html] of Object.entries(pages)) {
    assert.match(html, /^<!DOCTYPE html>/, name);
    assert.match(html, /<html lang="es">/, name);
    // CSP pedida.
    assert.ok(html.includes("default-src 'none'"), name);
    assert.ok(html.includes("style-src 'unsafe-inline'"), name);
    assert.ok(html.includes("script-src 'unsafe-inline'"), name);
    assert.ok(html.includes('connect-src starbish:'), name);
    assert.ok(html.includes('img-src data: https:'), name);
    // Sidebar interna completa con página activa marcada.
    for (const href of ['starbish://newtab', 'starbish://settings', 'starbish://bookmarks', 'starbish://shortcuts']) {
      assert.ok(html.includes(`href="${href}"`), `${name} sin ${href}`);
    }
    assert.match(html, /aria-current="page"/, name);
    // Tokens navy/orca, foco visible y reduced-motion; nada de degradados.
    for (const token of ['#070b14', '#101827', '#141f33', '#2f7bff', '#7db3ec', '#f2f6ff', '#a9bcd8', '#8499b8']) {
      assert.ok(html.includes(token), `${name} sin token ${token}`);
    }
    assert.match(html, /:focus-visible/, name);
    assert.match(html, /prefers-reduced-motion: reduce/, name);
    assert.doesNotMatch(html, /linear-gradient|radial-gradient/, name);
    // El JS del cliente compila (no se ejecuta).
    assert.doesNotThrow(() => new Function(clientScript(html)), name);
    // GET de estado para refrescar desde la API.
    assert.ok(html.includes("fetch('starbish://api/state')"), name);
  }
  assert.match(pages.settings, /<title>Ajustes — Starbish<\/title>/);
  assert.match(pages.bookmarks, /<title>Marcadores — Starbish<\/title>/);
  assert.match(pages.shortcuts, /<title>Atajos de teclado — Starbish<\/title>/);
});

test('estado vacío o parcial no rompe ningún render', () => {
  for (const state of [undefined, null, {}, { settings: null, bookmarks: 'x', shield: 7 }]) {
    assert.match(renderSettingsPage(state), /Ajustes/);
    assert.match(renderBookmarksPage(state), /Todavía no hay marcadores/);
    assert.match(renderShortcutsPage(state), /Atajos de teclado/);
  }
  // Defaults sensatos: escudo y barra activos, zoom 100 %, inicio newtab.
  const html = renderSettingsPage();
  assert.match(html, /id="shield-toggle"[^>]*checked/);
  assert.match(html, /<option value="starbish:\/\/newtab" selected>/);
  assert.match(html, /data-version>—</);
});
