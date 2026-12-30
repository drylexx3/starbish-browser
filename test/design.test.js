'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8');
const start = fs.readFileSync(path.join(root, 'src/ui/start.html'), 'utf8');
const error = fs.readFileSync(path.join(root, 'src/ui/error.html'), 'utf8');

function token(name) {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  assert.ok(m, `token --${name} existe`);
  return m[1].trim();
}
function luminance(hex) {
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test('tokens de color por rol existen', () => {
  for (const name of ['bg', 'chrome', 'toolbar', 'surface', 'surface-elevated',
    'border', 'border-strong', 'text', 'text-secondary', 'text-muted',
    'accent', 'accent-text', 'danger', 'warn', 'success']) token(name);
});

test('contraste AA de texto sobre superficies', () => {
  const surfaces = ['bg', 'toolbar', 'surface', 'surface-elevated'].map(token);
  for (const fgName of ['text', 'text-secondary', 'text-muted', 'accent-text']) {
    const fg = token(fgName);
    for (const bg of surfaces) {
      assert.ok(contrast(fg, bg) >= 4.5, `--${fgName} ${fg} sobre ${bg}: ${contrast(fg, bg).toFixed(2)}`);
    }
  }
});

test('escala de espaciado 4/8 y radios por nivel', () => {
  assert.deepEqual(
    ['space-1', 'space-2', 'space-3', 'space-4', 'space-5', 'space-6'].map(token),
    ['4px', '8px', '12px', '16px', '24px', '32px']);
  assert.equal(token('radius-sm'), '8px');
  assert.equal(token('radius-md'), '11px');
  assert.equal(token('radius-lg'), '14px');
  assert.equal(token('radius-pill'), '999px');
});

test('movimiento corto y reduced-motion', () => {
  assert.equal(token('motion-fast'), '120ms');
  assert.equal(token('motion-base'), '160ms');
  assert.match(css, /prefers-reduced-motion/);
  assert.match(start, /prefers-reduced-motion/);
});

test('sin degradados ni glows en el chrome', () => {
  assert.doesNotMatch(css, /linear-gradient|radial-gradient/);
});

test('start y error en sync con tokens clave', () => {
  for (const value of [token('text'), token('accent-text')]) {
    assert.ok(start.toLowerCase().includes(value.toLowerCase()), `start usa ${value}`);
    assert.ok(error.toLowerCase().includes(value.toLowerCase()), `error usa ${value}`);
  }
});

test('marca integrada: SVG transparente con tokens, sin caja ni glow', () => {
  const mark = fs.readFileSync(path.join(root, 'assets/starbish-mark.svg'), 'utf8');
  const small = fs.readFileSync(path.join(root, 'assets/starbish-mark-small.svg'), 'utf8');
  for (const svg of [mark, small]) {
    assert.doesNotMatch(svg, /<rect|Gradient|filter|box-shadow/);
    for (const hex of [token('accent'), token('accent-text'), token('text')]) {
      assert.ok(svg.toLowerCase().includes(hex.toLowerCase()), `marca usa ${hex}`);
    }
  }
});

test('inicio, error y chrome usan la marca en línea, no el tile raster', () => {
  for (const html of [start, error]) {
    assert.doesNotMatch(html, /logo-ring|icon-\d+\.png/);
    assert.match(html, /<svg class="logo" viewBox="0 0 96 96"/);
  }
  const index = fs.readFileSync(path.join(root, 'src/ui/index.html'), 'utf8');
  assert.match(index, /id="i-brand"/);
  assert.match(index, /<svg id="brand-logo"/);
});
