<div align="center">
  <img src="assets/icon-256.png" width="160" height="160" alt="Starbish Browser Logo" />
  <h1>Starbish Browser</h1>
  <p><strong>Navegador de escritorio de privacidad radical: alma Mullvad, escudo estilo Brave y buscador Starbish.</strong></p>
</div>

Starbish es una cáscara de navegador propia sobre Electron/Chromium — no es un fork de
Chromium, Brave ni Mullvad. Identidad orca navy propia (v1.8.0, acabado premium sobrio): marca SVG integrada sin caja (ver docs/DESIGN.md), botones con presencia e iconos SVG, paneles
compactos y sombras cortas, sin adornos de landing. Pensado pa' uso diario en Linux.

## Los 3 pilares

1. **Alma Mullvad**
   - Sesión **amnésica en memoria**: cookies, caché y almacenamiento viven en una partición
     sin persistencia y mueren al cerrar la app. No hay historial.
   - **Nueva Identidad**: cierra todas las pestañas y borra la sesión completa.
   - Cero telemetría propia, sin crash reporting.
   - DNS cifrado (DoH) con Mullvad (adblock) + Quad9.
   - WebRTC sin filtrar tu IP local; cabeceras `DNT: 1` y `Sec-GPC: 1` en cada petición.
   - Permisos de sitios (cámara, micrófono, ubicación, notificaciones…) nunca en silencio:
     se pregunta y la respuesta vive solo en la sesión.
   - Errores de certificado nunca se saltan.

2. **Escudo estilo Brave**
   - Bloqueo de anuncios y rastreadores con listas Ghostery (EasyList/uBlock) y contador
     en vivo de total / anuncios / rastreadores.
   - Panel por sitio: dominio actual, bloqueados en este sitio vs. sesión, y pausa
     del escudo solo pa' ese sitio durante la sesión. Escudo global encendible/apagable.

3. **Buscador Starbish**
   - Buscar nunca te lleva a bing.com: la página de resultados es interna
     (`starbish://search?q=…`) con identidad Starbish, desde la barra de direcciones,
     la página de inicio y el clic derecho. Sugerencias al escribir con teclado,
     secciones Todo / Imágenes / Noticias / Videos, filtro por tiempo, destacado,
     sitelinks, búsquedas relacionadas, resaltado de términos y paginación.
     Caché corta de sesión, timeout y reintento con backoff.
   - Bing es solo el motor por detrás: el proceso principal le pide los resultados
     y Starbish los presenta; los enlaces van directo a cada sitio, sin pasar por Bing.
   - **Privacidad honesta:** Bing recibe tu búsqueda pa' poder responder (con tu IP),
     aunque la página sea Starbish. Starbish no guarda historial de búsquedas.
   - Sin API key: si Bing bloquea la petición o cambia su HTML, la página de
     resultados lo dice y ofrece reintentar; nunca inventa resultados ni te manda
     a bing.com en silencio.
   - Entradas peligrosas (`file:`, `javascript:`, `data:`…) nunca navegan: se buscan en Starbish.
   - **Microsoft Rewards (opcional, apagado por defecto):** Microsoft da puntos por
     buscar en Bing con tu cuenta iniciada; buscando anónimo no se acredita nada.
     Si activas el modo en ajustes e inicias sesión (en la página real de Microsoft,
     dentro de una partición persistente separada y aislada), las búsquedas de
     Starbish llevan tu sesión pa' sumar puntos y la página de resultados sigue
     siendo Starbish. El intercambio es claro: **recompensa o anonimato**, las dos
     no van juntas. El resto de la navegación sigue amnésica, Starbish nunca ve tu
     contraseña, y Cerrar sesión y borrar elimina esa partición completa. Borrar
     datos también la incluye; Nueva Identidad no la toca.

## Uso diario

- Pestañas con favicon, título y spinner; clic medio cierra; `Ctrl+Tab`, `Ctrl+1…9`,
  `Ctrl+Shift+T` reabre la última cerrada. Clic derecho en pestaña: duplicar, fijar,
  cerrar otras/a la derecha; arrastrar pa' reordenar (fijadas primero).
- Atrás/adelante/recargar-detener/inicio, indicador HTTPS, estrella de marcador.
- **Marcadores explícitos** (`Ctrl+D`) con barra y gestor interno
  (`starbish://bookmarks`, `Ctrl+B`): buscar, abrir, renombrar, borrar. Es lo único
  de navegación que persiste, junto a tus ajustes. Nada más.
- **Ajustes internos** (`starbish://settings`, `Ctrl+,`): página de inicio, zoom por
  defecto, barra de marcadores, escudo, buscador explicado, Microsoft Rewards
  opcional, privacidad y acerca de.
  Atajos completos en `starbish://shortcuts` (`Ctrl+H` explica por qué no hay historial).
- Buscar en página (`Ctrl+F`), zoom (`Ctrl +/-/0`), descargas (`Ctrl+J`) con progreso,
  abrir archivo/carpeta, copiar enlace, reintentar fallidas y limpiar lista; menú
  contextual, página de error con reintento y menú funcional completo.

### Atajos

| Atajo | Acción |
| :--- | :--- |
| `Ctrl+T` / `Ctrl+W` | Nueva pestaña / cerrar pestaña |
| `Ctrl+Shift+T` | Reabrir pestaña cerrada |
| `Ctrl+L` | Barra de direcciones |
| `Ctrl+F` | Buscar en página |
| `Ctrl+D` | Guardar/quitar marcador |
| `Ctrl+R` / `F5` | Recargar |
| `Ctrl +/-/0` | Zoom |
| `Alt+←/→` | Atrás / adelante |
| `Ctrl+J` / `Ctrl+B` / `Ctrl+,` | Descargas / marcadores / ajustes |
| `Ctrl+Shift+N` | Nueva Identidad |
| `Ctrl+Shift+B` / `Ctrl+Shift+Delete` | Barra de marcadores / borrar datos |
| `Ctrl+PageUp/PageDown`, `F6`, `Alt+Home` | Cambiar pestaña / omnibox / inicio |
| `Esc` | Detener carga / cerrar buscar |

## Instalación y ejecución

Requisitos: Node.js 22.12+ y npm.

```bash
git clone https://github.com/drylexx3/starbish-browser.git
cd starbish-browser
npm ci
npm start
```

Tests unitarios de la lógica pura (omnibox, marcadores, ajustes, zoom):

```bash
npm test
```

## Empaquetado Linux (.deb y .AppImage)

```bash
npm run dist
```

Los paquetes quedan en `dist/`. En Debian/Ubuntu:

```bash
sudo apt install ./dist/starbish-browser_*.deb
```

O ejecuta el AppImage directamente: `chmod +x dist/*.AppImage && ./dist/*.AppImage`.

## Límites honestos

- El modo Rewards depende de que Microsoft acredite las búsquedas hechas desde
  Starbish con tu sesión; Starbish adjunta las cookies de tu cuenta a cada
  búsqueda, pero el saldo y los topes los manda Microsoft Rewards y pueden
  cambiar. Sin iniciar sesión no se acredita ningún punto.
- Es un navegador Electron: hereda el motor Chromium de Electron, no el endurecimiento
  completo de Mullvad Browser/Tor ni las defensas anti-fingerprinting de Brave.
- Las listas del escudo se descargan al arrancar; sin red, el escudo arranca vacío
  y el panel lo dice.
- Solo Linux está empaquetado y probado; Windows/macOS no están verificados.

## Licencia

GPL-3.0-only. Ver [LICENSE](LICENSE).

## Diseño

Sistema de tokens, referencias de GitHub consultadas y principios adoptados: [docs/DESIGN.md](docs/DESIGN.md).
