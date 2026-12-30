# Starbish Browser — sistema de diseño

Ajuste fino sobre la v1.4.0: identidad orca navy con botones con presencia,
sin volver al gris genérico de la 1.3 ni a la landing de la 1.2. Este
documento registra qué se consultó en GitHub, qué principio se tomó de cada
repo y el sistema de tokens resultante. Los tokens viven en
`src/ui/style.css` (`:root`); `start.html` y `error.html` duplican los
valores clave porque son páginas internas con CSP propia, y
`test/design.test.js` verifica que no se desincronicen y que el contraste
de texto cumpla AA.

## Referencias consultadas en GitHub

Inspiración y principios sí; código y assets de terceros no se copiaron.
Los iconos de Starbish son SVG propios dibujados sobre la misma retícula
24×24 que usan estas librerías. Si algún día se adopta un asset externo,
su licencia y atribución van en el README/NOTICE antes de mergear.

| Repo | Licencia | Principio adoptado | Qué no se copió |
| --- | --- | --- | --- |
| [lucide-icons/lucide](https://github.com/lucide-icons/lucide) | ISC | Iconos consistentes: retícula 24×24, trazo uniforme, esquinas redondas, tamaño óptico parejo entre iconos distintos. | Ningún path de icono; los símbolos de `index.html` son propios. |
| [tabler/tabler-icons](https://github.com/tabler/tabler-icons) | MIT | Densidad de detalle baja: un icono debe leerse a 16–20px sin ruido; trazo pensado para ese tamaño. | Ningún icono de la librería. |
| [primer/react](https://github.com/primer/react) | MIT | Tokens con rol semántico (fg/muted/border/accent/danger) en vez de colores sueltos; estados hover/active/focus definidos por componente. | Componentes React ni la paleta de GitHub. |
| [radix-ui/primitives](https://github.com/radix-ui/primitives) | MIT | Accesibilidad como base: roles ARIA correctos (`tablist`/`tab` con `aria-selected`, `switch`, `aria-expanded`), foco visible siempre, teclado primero. | Primitivas ni código; la UI es DOM vanilla. |
| [carbon-design-system/carbon](https://github.com/carbon-design-system/carbon) | Apache-2.0 | Escala de espaciado 4/8px y tipografía con escala cerrada; densidad cómoda y consistente entre superficies. | Tokens, Sass ni componentes de IBM. |
| [microsoft/fluentui](https://github.com/microsoft/fluentui) | MIT | Elevación por capas con sombras cortas y realistas; superficies que se distinguen por nivel, no por brillo. | Material acrílico ni la paleta Fluent. |
| [amzn/style-dictionary](https://github.com/amzn/style-dictionary) | Apache-2.0 | Una sola fuente de verdad para tokens y nombres por rol (`--surface-elevated`, `--text-muted`), verificables por test. | La herramienta; con un solo destino CSS basta `:root`. |
| [minbrowser/min](https://github.com/minbrowser/min) | (ver repo) | Navegador de privacidad sin distracciones: chrome mínimo, nada decorativo, cada control hace algo. | Su UI, su código y su identidad. |

## Tokens

### Color (roles)

| Token | Valor | Rol |
| --- | --- | --- |
| `--bg` | `#070b14` | Fondo de ventana/página interna |
| `--chrome` | `#0b1120` | Franja de pestañas |
| `--toolbar` | `#101827` | Toolbar y pestaña activa |
| `--surface` | `#162136` | Tarjetas y filas |
| `--surface-elevated` | `#1b2942` | Hover y superficies levantadas |
| `--border` / `--border-strong` | azul al 13% / 24% | Bordes finos / bordes de control |
| `--text` | `#f2f6ff` | Texto principal (AA: >14:1) |
| `--text-secondary` | `#a9bcd8` | Texto secundario (AA: >8:1) |
| `--text-muted` | `#8499b8` | Texto terciario (AA: ≥5:1 sobre superficies) |
| `--accent` | `#2f7bff` | Acción primaria, foco, switch |
| `--accent-text` | `#7db3ec` | Iconos y texto de acento (AA: >7:1) |
| `--danger` / `--warn` / `--success` | `#fb7185` / `#fbbf24` / `#34d399` | Nueva Identidad / HTTP / HTTPS y escudo activo |

Regla: el azul orca es acento, no fondo. Nada de neón, degradados ni
glows en ninguna superficie, incluida la marca.

### Espaciado, radios, elevación, movimiento

- Espaciado en escala 4/8: `--space-1: 4px` … `--space-6: 32px`. Gaps y
  paddings salen de la escala; nada de valores sueltos tipo 9px/13px/15px
  salvo alturas de control (38px botón, 42px omnibox, 44px franja).
- Radios por nivel: `--radius-sm: 8px` (controles pequeños),
  `--radius-md: 11px` (botones/tarjetas), `--radius-lg: 14px` (paneles),
  `--radius-pill: 999px` (omnibox, chips, switches).
- Elevación: `--elevation-1` (find bar, tarjetas) y `--elevation-2`
  (paneles), sombras cortas con borde, sin blur exagerado.
- Movimiento: `--motion-fast: 120ms`, `--motion-base: 160ms`, easing
  `--ease`. Todo respeta `prefers-reduced-motion`.

### Tipografía

Sistema (`-apple-system, "Segoe UI", Roboto…`), escala cerrada:
11.5px notas, 12.5px pestañas/marcadores, 13px UI, 13.5px omnibox/menú,
14px títulos de panel, 34px wordmark de inicio. Pesos 550/650/750 según
jerarquía. Números tabulares en contadores, zoom y find.

### Iconos

SVG propios, retícula 24×24, trazo 1.8 uniforme, esquinas redondas.
Tamaños ópticos: 20px toolbar, 18px paneles/menú, 16px badges/find,
14px cerrar pestaña. Un icono nuevo entra solo si se lee a 16px.

### Estados

Cada control define hover, active, focus-visible (anillo
`--accent-text` 2px con offset 2px), disabled (opacidad .32, sin hover) y
selected/active (fondo `--accent-soft` + borde). El foco nunca se quita
sin reemplazo.

## Superficies

- **Pestañas:** activa elevada con acento superior de 2px, favicon 17px o
  spinner, cerrar al hover/activa, `aria-selected`, la activa se desplaza
  a la vista con overflow; ancho flexible 120–248px antes de hacer scroll.
- **Omnibox:** pill de 42px, badge de seguridad con rol de color
  (verde HTTPS, ámbar HTTP, neutro local, acento interno), estrella que se
  rellena, chip Starbish, foco con anillo de 3px, selección de texto en acento.
- **Toolbar:** botones de 38px con fondo/borde sutil, tooltip con atajo,
  badge de escudo/descargas con número tabular.
- **Marcadores:** chips pill; barra oculta si está vacía o apagada.
- **Paneles:** 340px, tarjeta `--radius-lg`, misma gramática en escudo,
  descargas, menú, find, permisos y error; entrada con fade/slide corto.
- **Inicio:** marca SVG 96px transparente sobre el fondo, sin caja ni
  glow, buscador pill, accesos y pilares como tarjetas planas de borde
  fino, aire en escala 4/8.
- **Vacíos:** estado vacío con icono, texto muted y borde discontinuo;
  nunca un hueco en blanco sin explicación.

## Marca (v1.5.1)

La marca es parte del sistema, no un icono de app pegado encima: orca en
arco alrededor de la estrella de 4 puntas, dibujada como SVG propio
(`assets/starbish-mark.svg`, retícula 96×96) con los tokens de la UI —
`#2f7bff` accent para el cuerpo, `#7db3ec` accent-text para cola y panza,
`#f2f6ff` text para estrella, mancha ocular y aleta pectoral. Fondo
transparente siempre: sin cajita redondeada, sin borde, sin glow, sin
degradados. El arco usa el mismo lenguaje de trazo redondo que los iconos
de la toolbar, escalado a la marca.

- **Construcción:** cuerpo = arco circular abierto a la derecha (cabeza
  arriba, cola abajo), aleta dorsal integrada al arco, estrella centrada
  en el hueco del arco. Aire mínimo alrededor: 1/4 del ancho de la marca.
- **Tamaños:** marca completa a 64px o más (inicio 96px, error 72px,
  franja de pestañas y menú 18–24px en línea). A 16–32px se usa la
  variante simplificada `assets/starbish-mark-small.svg` (arco más grueso,
  estrella más grande, sin detalles finos) para favicon de pestaña nueva.
  Nunca por debajo de 16px.
- **Aplicación:** inicio y error en línea como SVG; franja de pestañas y
  pie del menú vía símbolo `#i-brand`; favicon e icono de ventana/app
  desde los PNG regenerados con `scripts/generate-icons.js`
  (`icon.png` 512, `icon-256/128/64` marca completa, `icon-32/16`
  simplificada, todos con alfa). El icono de app también va sin caja:
  la marca flota sobre el escritorio como flota sobre el fondo navy.
- **Qué no hacer:** no meterla en un tile/squircle, no añadir sombra ni
  resplandor, no recolorearla fuera de los tokens, no estirarla ni
  rotarla, no usar el raster viejo con degradados (quedan conceptos
  históricos en `assets/`, no son la marca).

## Buscador Starbish (v1.6.0)

- La búsqueda es una superficie interna más: `starbish://search?q=…`, con la marca,
  el buscador editable en el header y resultados como lista limpia sobre los mismos
  tokens (fondo, superficies, acento, radios, foco).
- Nunca se navega a bing.com: Bing es el motor por detrás y solo se menciona en
  letra pequeña honesta al pie de resultados ("resultados de Bing").
- Sin pestañas decorativas: solo "Todo" hasta que otra vertical se pueda parsear
  de forma fiable. Paginación Anterior/Siguiente funcional.
- Error o bloqueo del motor = página Starbish con reintento, nunca redirección
  silenciosa ni resultados inventados.
- Privacidad: la consulta llega al motor (Bing) desde el proceso principal; eso se
  documenta en README y al pie de la página. Sin historial de búsquedas.


## v1.7 — bello y premium, sin cantar a IA

Acabado de producto caro con materiales sobrios: superficies navy en capas,
hairlines de luz, highlight interno de 1px, sombras cortas por elevación,
micro-interacciones de 120–160ms (hover que levanta medio pixel, active que
asienta), tipografía del sistema con jerarquía cerrada y aire medido en
escala 4/8. Nada de glows, degradados cantosos, estrellas ni tarjetas de
landing. El premium se nota en resultados, ajustes, marcadores, chrome e
inicio por consistencia: mismos tokens, mismos estados, mismo foco.

Páginas internas (`starbish://settings`, `starbish://bookmarks`,
`starbish://shortcuts`) comparten sidebar, tarjetas y controles con el
buscador. Secciones de búsqueda (Todo/Imágenes/Noticias/Videos) solo existen
si el parser las trae fiables; ningún control decorativo.

## v1.8 — Modo Rewards opcional

Microsoft Rewards paga puntos por buscar en Bing con la cuenta iniciada;
buscando anónimo no se acredita nada. El modo Rewards es opt-in, apagado
por defecto, y se explica en ajustes sin letra pequeña: recompensa o
anonimato, las dos no van juntas.

- La sesión Microsoft vive en una partición persistente separada y
  aislada (`persist:starbish-rewards`); la navegación normal sigue en la
  partición amnésica en memoria. Sin activar el modo, la partición ni se
  crea y el comportamiento es idéntico al de siempre.
- El login ocurre en la página real de Microsoft dentro de esa
  partición; Starbish nunca ve ni guarda la contraseña.
- Con el modo activo y sesión iniciada, las peticiones de
  búsqueda/sugerencias a Bing salen por `session.fetch` de la partición
  Rewards: Chromium adjunta las cookies de la cuenta y guarda las que
  Bing devuelva, igual que en una pestaña. La página de resultados sigue
  siendo Starbish; nunca se navega a bing.com.
- Estado visible en ajustes: apagado / activo sin sesión / sesión
  iniciada, y puntos solo si se leen de forma inequívoca de
  rewards.bing.com. Nada de números inventados.
- Borrar datos incluye la sesión Rewards; Nueva Identidad no la toca.
  Cerrar sesión y borrar elimina la partición completa y apaga el modo.
