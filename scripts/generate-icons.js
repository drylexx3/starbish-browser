// Regenera los PNG de la marca desde los SVG oficiales.
// Uso: xvfb-run -a ./node_modules/.bin/electron --no-sandbox scripts/generate-icons.js
// Marca completa >=64px; variante simplificada a 16/32px (favicon).
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const assets = path.join(__dirname, '..', 'assets');
const jobs = [
  ['starbish-mark.svg', 'icon.png', 512],
  ['starbish-mark.svg', 'starbish-logo.png', 512],
  ['starbish-mark.svg', 'icon-256.png', 256],
  ['starbish-mark.svg', 'icon-128.png', 128],
  ['starbish-mark.svg', 'icon-64.png', 64],
  ['starbish-mark-small.svg', 'icon-32.png', 32],
  ['starbish-mark-small.svg', 'icon-16.png', 16],
];

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 512, height: 512, show: false, transparent: true,
    backgroundColor: '#00000000', webPreferences: { offscreen: true },
  });
  for (const [src, out, size] of jobs) {
    const svg = fs.readFileSync(path.join(assets, src), 'utf8');
    const html = `<!doctype html><style>html,body{margin:0;background:transparent}
      svg{display:block;width:${size}px;height:${size}px}</style>${svg}`;
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((r) => setTimeout(r, 120));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    fs.writeFileSync(path.join(assets, out), img.toPNG());
    console.log(out, size + 'x' + size);
  }
  app.exit(0);
});
