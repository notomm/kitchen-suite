// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Prints every program's manual to apps/<app>/docs/<App> Manual.pdf (A4, "<App> manual · n / N" at the foot of each page)
// with the suite's own Electron, so it works the same on Windows, macOS and Linux. Run it after the manuals or their
// screenshots change:   npm run docs:pdf            (all six)
//                       npm run docs:pdf -- pan whisk
// On Linux without a screen: xvfb-run -a npm run docs:pdf
const { app, BrowserWindow } = require('electron');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..', '..'), UI = path.join(ROOT, 'packages', 'suite-core', 'ui');
const MANUALS = {   // program: [folder served, manual page inside it, PDF]
  whisk: ['apps/whisk/app', 'docs/index.html', 'apps/whisk/docs/Whisk Manual.pdf'],
  pan: ['apps/pan', 'static/docs.html', 'apps/pan/docs/Pan Manual.pdf'],
  spatula: ['apps/spatula/spatula', 'docs.html', 'apps/spatula/docs/Spatula Manual.pdf'],
  diffuser: ['apps/diffuser/diffuser', 'docs/manual.html', 'apps/diffuser/docs/Diffuser Manual.pdf'],
  colander: ['apps/colander/colander', 'docs/manual.html', 'apps/colander/docs/Colander Manual.pdf'],
  ladle: ['apps/ladle/ladle', 'docs/manual.html', 'apps/ladle/docs/Ladle Manual.pdf'],
  'kitchen-suite-manager': ['apps/kitchen-suite-manager/app', 'docs/index.html', 'apps/kitchen-suite-manager/docs/Kitchen Suite Manager Manual.pdf'],
};
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.gif': 'image/gif' };

function serve(folder) {   // the manual's folder, plus /kitchen-ui/ from suite-core as the programs serve it
  const base = path.join(ROOT, folder);
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    const [dir, rel] = u.startsWith('/kitchen-ui/') ? [UI, u.slice(12)] : [base, u.slice(1)];
    const f = path.resolve(dir, rel);
    if (!f.startsWith(dir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

app.whenReady().then(async () => {
  const names = process.argv.slice(2).filter((a) => MANUALS[a]);
  const bad = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.endsWith('main.js') && a !== '.' && !MANUALS[a] && !fs.existsSync(a));
  if (bad.length) { console.error(`unknown program: ${bad.join(', ')} (choose from ${Object.keys(MANUALS).join(', ')})`); app.exit(1); return; }
  const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: true } });
  for (const n of names.length ? names : Object.keys(MANUALS)) {
    const [folder, page, pdf] = MANUALS[n], srv = await serve(folder);
    await win.loadURL(`http://127.0.0.1:${srv.address().port}/${page}`);
    await win.webContents.executeJavaScript(`document.querySelectorAll('img[loading=lazy]').forEach(i => i.loading = 'eager');
      Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))).then(() => document.fonts.ready).then(() => 1)`);
    const title = n === 'kitchen-suite-manager' ? 'Kitchen Suite Manager' : n[0].toUpperCase() + n.slice(1);
    const data = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="font:8px Inter,Segoe UI,sans-serif;width:100%;text-align:center;color:#666">${title} manual · <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
      margins: { top: 0.63, bottom: 0.71, left: 0.63, right: 0.63 } });
    fs.mkdirSync(path.dirname(path.join(ROOT, pdf)), { recursive: true }); fs.writeFileSync(path.join(ROOT, pdf), data); srv.close();
    console.log('pdf:', pdf, `(${Math.round(data.length / 1024)} kB)`);
  }
  app.quit();
});
