'use strict';

// Atajos de teclado de Starbish Browser: datos puros, sin dependencias.
// El integrador (main.js / ui) implementa cada `action`; esta lista es la
// fuente única para la página starbish://shortcuts y para los tooltips.
// `keys` es la etiqueta visible; `action` es el identificador estable.

const HISTORY_NOTE =
  'Ctrl+H no abre ningún historial: Starbish es amnésico por diseño y no ' +
  'guarda historial de navegación. No hay nada que mostrar.';

const SHORTCUTS = Object.freeze([
  // Pestañas
  { keys: 'Ctrl+T', action: 'new-tab', description: 'Nueva pestaña', group: 'Pestañas' },
  { keys: 'Ctrl+W', action: 'close-tab', description: 'Cerrar pestaña', group: 'Pestañas' },
  { keys: 'Ctrl+Shift+T', action: 'reopen-closed-tab', description: 'Reabrir la última pestaña cerrada', group: 'Pestañas' },
  { keys: 'Ctrl+Tab', action: 'next-tab', description: 'Pestaña siguiente', group: 'Pestañas' },
  { keys: 'Ctrl+Shift+Tab', action: 'previous-tab', description: 'Pestaña anterior', group: 'Pestañas' },
  { keys: 'Ctrl+PageDown', action: 'next-tab-alt', description: 'Pestaña siguiente', group: 'Pestañas' },
  { keys: 'Ctrl+PageUp', action: 'previous-tab-alt', description: 'Pestaña anterior', group: 'Pestañas' },
  { keys: 'Ctrl+1…9', action: 'tab-by-index', description: 'Ir a la pestaña 1 a 9 (9 = última pestaña)', group: 'Pestañas' },

  // Navegación
  { keys: 'Alt+←', action: 'back', description: 'Atrás', group: 'Navegación' },
  { keys: 'Alt+→', action: 'forward', description: 'Adelante', group: 'Navegación' },
  { keys: 'Alt+Home', action: 'home', description: 'Ir a la página de inicio', group: 'Navegación' },
  { keys: 'Ctrl+L', action: 'focus-omnibox', description: 'Ir a la barra de direcciones', group: 'Navegación' },
  { keys: 'F6', action: 'focus-omnibox-alt', description: 'Ir a la barra de direcciones', group: 'Navegación' },
  { keys: 'Ctrl+R', action: 'reload', description: 'Recargar la página', group: 'Navegación' },
  { keys: 'F5', action: 'reload-alt', description: 'Recargar la página', group: 'Navegación' },
  { keys: 'Esc', action: 'escape', description: 'Detener la carga o cerrar el panel abierto', group: 'Navegación' },

  // Página
  { keys: 'Ctrl+F', action: 'find-in-page', description: 'Buscar en la página', group: 'Página' },
  { keys: 'Ctrl++', action: 'zoom-in', description: 'Acercar (zoom +)', group: 'Página' },
  { keys: 'Ctrl+-', action: 'zoom-out', description: 'Alejar (zoom −)', group: 'Página' },
  { keys: 'Ctrl+0', action: 'zoom-reset', description: 'Zoom al 100 %', group: 'Página' },

  // Marcadores y descargas
  { keys: 'Ctrl+D', action: 'bookmark-page', description: 'Guardar la página en marcadores', group: 'Marcadores y descargas' },
  { keys: 'Ctrl+B', action: 'open-bookmarks', description: 'Abrir marcadores', group: 'Marcadores y descargas' },
  { keys: 'Ctrl+Shift+B', action: 'toggle-bookmarks-bar', description: 'Mostrar u ocultar la barra de marcadores', group: 'Marcadores y descargas' },
  { keys: 'Ctrl+J', action: 'open-downloads', description: 'Abrir descargas', group: 'Marcadores y descargas' },

  // Privacidad y datos
  { keys: 'Ctrl+Shift+N', action: 'new-identity', description: 'Nueva Identidad: sesión limpia, sin cookies ni datos de sitios', group: 'Privacidad y datos' },
  { keys: 'Ctrl+Shift+Delete', action: 'clear-data', description: 'Borrar datos de navegación de la sesión', group: 'Privacidad y datos' },
  { keys: 'Ctrl+H', action: 'no-history', description: 'Sin historial: Starbish no guarda historial de navegación', group: 'Privacidad y datos' },

  // Interfaz
  { keys: 'Ctrl+,', action: 'open-settings', description: 'Abrir ajustes', group: 'Interfaz' },
].map((s) => Object.freeze(s)));

// Orden de presentación de los grupos (el de primera aparición en la lista).
function shortcutGroups() {
  const groups = [];
  for (const s of SHORTCUTS) {
    if (!groups.includes(s.group)) groups.push(s.group);
  }
  return groups;
}

// [{ group, shortcuts: [...] }] en orden de presentación.
function groupShortcuts() {
  return shortcutGroups().map((group) => ({
    group,
    shortcuts: SHORTCUTS.filter((s) => s.group === group),
  }));
}

function escHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// HTML agrupado listo para incrustar (sin estilos: los pone la página).
// internalPages.js renderiza su propia tabla con kbd por tecla; esto queda
// como render mínimo reutilizable para tooltips o resúmenes.
function renderShortcutsList() {
  const sections = groupShortcuts().map(({ group, shortcuts }) => {
    const rows = shortcuts.map((s) =>
      `    <tr><td><kbd>${escHtml(s.keys)}</kbd></td><td>${escHtml(s.description)}</td></tr>`,
    ).join('\n');
    return `  <section class="shortcut-group">\n    <h3>${escHtml(group)}</h3>\n    <table>\n${rows}\n    </table>\n  </section>`;
  }).join('\n');
  return `<div class="shortcuts-list">\n${sections}\n  <p class="shortcuts-note">${escHtml(HISTORY_NOTE)}</p>\n</div>`;
}

module.exports = { SHORTCUTS, HISTORY_NOTE, shortcutGroups, groupShortcuts, renderShortcutsList };
