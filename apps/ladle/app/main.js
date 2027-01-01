// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Ladle - desktop app (Electron), built like Spatula: one window, no browser menus, its own "save changes?" question.
// Everything else runs in the page, served from the app:// scheme (app://ladle/...).
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, session, screen, protocol, net } = require('electron');
const path = require('path'); const fs = require('fs');

const VERSION = require('./package.json').version;
// --version: print the version and quit (used by the Kitchen Suite Manager)
if (process.argv.includes('--version')) { try { process.stdout.write('Ladle ' + VERSION + '\n'); } catch (e) { } process.exit(0); }

app.setName('Ladle');
const APP_ID = 'io.github.notomm.ladle';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const OPENABLE = /\.(ladl|uitheme|png|jpe?g|webp|svg|psd|psb|procreate|spat|tscn|ai)$/i;
const kitchen = require('./suite').install({ electron: require('electron'), id: 'ladle', name: 'Ladle', version: VERSION, appUserModelId: APP_ID,
  description: 'Ladle - UI, HUD and motion design for games', categories: ['Graphics', '2DGraphics', 'Development'],
  fileTypes: [{ ext: '.ladl', progId: 'Ladle.Project', description: 'Ladle project' }, { ext: '.uitheme', progId: 'UI.Theme', description: 'Kitchen Suite theme' }],
  onOpenFiles: (files) => { const f = files.filter((p) => OPENABLE.test(p) && fs.existsSync(p)).map((p) => path.resolve(p));
    if (mainWin) mainWin.webContents.send('open-paths', f); else startupFiles.push(...f); } });
const DATA = process.env.LADLE_DATA || path.join(app.getPath('userData'), 'LadleData');      // Windows: %APPDATA%\\Ladle\\LadleData
const ICON = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'ladle') : path.join(__dirname, '..', 'ladle');
fs.mkdirSync(DATA, { recursive: true });

// files given on the command line (double-click in Explorer) and the planned hub flag --theme <file.uitheme>
function argFiles(argv) {
  const out = []; for (let i = 1; i < argv.length; i++) { const a = argv[i];
    if (a === '--theme' && argv[i + 1]) { out.push(argv[++i]); continue; }
    if (a.startsWith('-')) continue; if (OPENABLE.test(a) && fs.existsSync(a)) out.push(path.resolve(a)); }
  return out;
}

// ---------------- settings (LadleData/settings.json) ----------------
const SETF = path.join(DATA, 'settings.json');
let SETTINGS = {}; try { SETTINGS = JSON.parse(fs.readFileSync(SETF, 'utf8')); } catch (e) { SETTINGS = {}; }
let setT = null;
function saveSettingsSoon() { clearTimeout(setT); setT = setTimeout(() => { try { fs.writeFileSync(SETF + '.tmp', JSON.stringify(SETTINGS, null, 1)); fs.renameSync(SETF + '.tmp', SETF); } catch (e) { console.warn('settings:', e.message); } }, 250); }
ipcMain.handle('getSettings', () => SETTINGS);
ipcMain.handle('setSettings', (e, patch) => { if (patch && typeof patch === 'object') { Object.assign(SETTINGS, patch); saveSettingsSoon(); if ('recent' in patch) writeRegistry(); } return true; });

// ---------------- the app:// scheme ----------------
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.pdf': 'application/pdf', '.txt': 'text/plain' };
function serveFile(base, rel) {
  const p = path.normalize(path.join(base, rel)); if (!p.startsWith(path.normalize(base))) return new Response('no', { status: 403 });
  try { const buf = fs.readFileSync(p); return new Response(buf, { headers: { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' } }); }
  catch (e) { return new Response('not found', { status: 404 }); }
}
function registerProtocol() {
  protocol.handle('app', (req) => {
    const u = new URL(req.url), rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    if (u.host === 'ladle' && rel.startsWith('ai-cutout/')) return cutout.serve(rel, serveFile);   // the optional AI add-on, when it is installed
    if (u.host === 'ladle' && rel.startsWith('plugins/')) return kitchen.servePlugin(rel.slice(8));   // LadleData/plugins/<id>/…
    if (u.host === 'ladle') return kitchen.serveUi(rel) || serveFile(ROOT, rel || 'index.html');   // /kitchen-ui/: suite-core's shared interface kit
    return new Response('not found', { status: 404 });
  });
}

// ---------------- the window ----------------
let mainWin = null, allowClose = false, startupFiles = argFiles(process.argv);
const BASE = 'app://ladle/';
ipcMain.handle('closeNow', () => { allowClose = true; if (mainWin && !mainWin.isDestroyed()) mainWin.close(); });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { allowClose = true; app.quit(); });
app.on('before-quit', () => { allowClose = true; });
async function createWindow() {
  const wa = screen.getPrimaryDisplay().workAreaSize, small = wa.width < 1680 || wa.height < 1000;
  const bg = (SETTINGS.theme && /^#[0-9a-f]{6}$/i.test(SETTINGS.theme.bg || '')) ? SETTINGS.theme.bg : '#1d1d1d';
  const win = mainWin = new BrowserWindow({ width: Math.min(1600, wa.width), height: Math.min(960, wa.height), minWidth: 1100, minHeight: 680, backgroundColor: bg, title: 'Ladle', icon: ICON, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  Menu.setApplicationMenu(null); kitchen.applyPlatformMenu();   // macOS keeps a minimal menu bar (Cmd+C/V, Quit)
  win.once('ready-to-show', () => { if (small) win.maximize(); win.show(); });
  win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools(); });
  // it is a program, not a web page: no navigating away, links open in the normal browser
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(BASE)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.on('will-frame-navigate', (e) => { const url = e.url; if (!url.startsWith(BASE) && !url.startsWith('about:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-finish-load', () => win.webContents.setVisualZoomLevelLimits(1, 1));
  win.on('session-end', () => { allowClose = true; });
  win.on('close', (e) => { if (allowClose || win.webContents.isCrashed()) return; e.preventDefault(); win.webContents.send('close-request'); });
  await win.loadFile(path.join(__dirname, 'loading.html')).catch(() => { });
  await win.loadURL(BASE + 'index.html').catch((err) => { if (err.code !== 'ERR_ABORTED') dialog.showErrorBox('Ladle could not start', String(err.message || err)); });
}
// only what the page needs: clipboard, installed fonts, full screen
function permissions() {
  const ok = new Set(['clipboard-read', 'clipboard-sanitized-write', 'local-fonts', 'fullscreen', 'fileSystem']);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(ok.has(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin, d) => ok.has(perm));
}

// ---------------- native file dialogs, files, links ----------------
ipcMain.handle('dialog', async (e, o = {}) => {
  const filters = (o.filters || []).map(f => ({ name: f.name || 'Files', extensions: (f.ext || f.extensions || []).map(x => String(x).replace(/^\*?\./, '')) }));
  if (o.mode === 'save') { const r = await dialog.showSaveDialog(mainWin, { title: o.title, defaultPath: o.defaultPath || path.join(app.getPath('documents'), o.name || ''), filters }); return r.canceled ? null : r.filePath; }
  const props = o.mode === 'folder' ? ['openDirectory', 'createDirectory'] : ['openFile', ...(o.multi ? ['multiSelections'] : [])];
  const r = await dialog.showOpenDialog(mainWin, { title: o.title, defaultPath: o.defaultPath, properties: props, filters: o.mode === 'folder' ? undefined : filters });
  return r.canceled ? null : (o.multi ? r.filePaths : r.filePaths[0]);
});
const READABLE = /\.(ladl|uitheme|json|png|jpe?g|webp|svg|psd|psb|procreate|spat|tscn|tres|godot|ai|recp|glb|gltf|bin|fbx|obj|gdshader|import|ladlepen|gd|brush|brushset|brushlibrary|abr|ttf|otf|woff2?)$/i;
ipcMain.handle('readFile', (e, p) => { p = String(p); if (!READABLE.test(p)) throw new Error('Ladle does not open this kind of file'); return new Uint8Array(fs.readFileSync(p)); });
// the Godot project a scene belongs to: res:// paths start there
ipcMain.handle('godotRoot', (e, p) => { for (let d = path.dirname(String(p)); ; d = path.dirname(d)) { if (fs.existsSync(path.join(d, 'project.godot'))) return d; if (path.dirname(d) === d) return null; } });
ipcMain.handle('unrealRoot', (e, p) => { for (let d = String(p); ; d = path.dirname(d)) { try { if (fs.readdirSync(d).some((f) => /\.uproject$/i.test(f))) return d; } catch { /* not a folder */ } if (path.dirname(d) === d) return null; } });
// the old file is only replaced when the new one is complete. On Windows an engine or the antivirus can hold it for a moment: try again, then say so
async function writeSafe(p, bytes) {
  fs.mkdirSync(path.dirname(p), { recursive: true }); const tmp = p + '.saving'; fs.writeFileSync(tmp, Buffer.from(bytes));
  for (let i = 0; ; i++) { try { fs.renameSync(tmp, p); return true; } catch (e) { if (!/^(EPERM|EBUSY|EACCES)$/.test(e.code) || i > 11) { try { fs.unlinkSync(tmp); } catch { /* nothing to clean */ } throw e; } await new Promise((r) => setTimeout(r, 60 + i * 40)); } }
}
ipcMain.handle('writeFile', (e, p, bytes) => writeSafe(String(p), bytes));
ipcMain.handle('saveText', async (e, name, text, filters = []) => {
  const r = await dialog.showSaveDialog(mainWin, { defaultPath: path.join(app.getPath('documents'), String(name)), filters: filters.map(f => ({ name: f.name, extensions: f.extensions })) });
  if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, String(text), 'utf8'); return r.filePath;
});
ipcMain.handle('setTitle', (e, t) => { if (mainWin) mainWin.setTitle(String(t)); });
ipcMain.handle('showItem', (e, p) => shell.showItemInFolder(path.normalize(String(p))));
ipcMain.handle('openPath', (e, p) => shell.openPath(path.normalize(String(p))));
ipcMain.handle('openExternal', (e, u) => { if (/^https?:\/\//i.test(String(u))) shell.openExternal(String(u)); return true; });
ipcMain.handle('openDataDir', (e, sub) => { const p = sub ? path.join(DATA, String(sub).replace(/[\\/.]/g, '')) : DATA; fs.mkdirSync(p, { recursive: true }); return shell.openPath(p); });
ipcMain.handle('openManual', () => { const c = [path.join(path.dirname(process.execPath), 'Ladle Manual.pdf'), path.join(process.resourcesPath || '', 'docs', 'Ladle Manual.pdf'), path.join(__dirname, '..', 'docs', 'Ladle Manual.pdf')].find(p => fs.existsSync(p)); return c ? shell.openPath(c) : 'not found'; });
ipcMain.handle('info', () => ({ version: VERSION, platform: process.platform, packaged: app.isPackaged, data: DATA, firstRun: firstRun() }));
ipcMain.handle('startupFiles', () => { const f = startupFiles; startupFiles = []; return f; });

// ---------------- recovery copy of unsaved work ----------------
const RECF = path.join(DATA, 'recovery.ladl'), RECM = path.join(DATA, 'recovery.json');
ipcMain.handle('recoveryWrite', (e, bytes, meta) => { fs.writeFileSync(RECF + '.tmp', Buffer.from(bytes)); fs.renameSync(RECF + '.tmp', RECF); fs.writeFileSync(RECM, JSON.stringify({ ...meta, time: Date.now() })); return true; });
ipcMain.handle('recoveryInfo', () => { try { return fs.existsSync(RECF) ? JSON.parse(fs.readFileSync(RECM, 'utf8')) : null; } catch (e) { return null; } });
ipcMain.handle('recoveryRead', () => fs.existsSync(RECF) ? new Uint8Array(fs.readFileSync(RECF)) : null);
ipcMain.handle('recoveryClear', () => { for (const f of [RECF, RECM]) try { fs.unlinkSync(f); } catch (e) { } return true; });

// ---------------- OS integration (suite-core: Start Menu / Linux app menu, desktop shortcut, file types) ----------------
// Windows: .lnk files and HKCU keys as before; macOS: link to the .app, types declared in the bundle; Linux: .desktop + xdg-mime.
function ensureStartMenuShortcut() { kitchen.ensureLauncherEntry(); }
ipcMain.handle('desktopShortcut', (e, make) => kitchen.desktopShortcut(make));
// "Open .ladl files with Ladle": per-user file association (no admin rights). .uitheme is shared by the whole suite.
ipcMain.handle('registerFiles', () => kitchen.associateFiles(true));
const FIRST = () => path.join(DATA, 'desktop.json');
function firstRun() { try { return !JSON.parse(fs.readFileSync(FIRST(), 'utf8')).asked; } catch (e) { return true; } }
ipcMain.handle('firstRunDone', (e, choices = {}) => { fs.writeFileSync(FIRST(), JSON.stringify({ asked: true, ...choices, time: new Date().toISOString() })); return true; });

// ---------------- drawing on a tablet (the add-on), only while its window is open: app/tablet.js ----------------
const tablet = require('./tablet'), toPage = (ch, m) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, m); };
// the optional AI add-on of Remove background (cutout.js): nothing of it is in Ladle until it is installed
const cutout = require('./cutout')({ data: DATA, net, send: (o) => toPage('cutout-progress', o) });
ipcMain.handle('cutoutStatus', () => cutout.status()); ipcMain.handle('cutoutInstall', () => cutout.install()); ipcMain.handle('cutoutCancel', () => cutout.cancel()); ipcMain.handle('cutoutFile', (e, p) => cutout.fromFile(String(p))); ipcMain.handle('cutoutRemove', () => cutout.remove());
ipcMain.handle('tabletStart', () => tablet.start({ root: ROOT, message: (m) => toPage('tablet-msg', m), state: (i) => toPage('tablet-state', i) }));
ipcMain.handle('tabletStop', () => tablet.stop()); ipcMain.handle('tabletSend', (e, m) => tablet.send(m)); app.on('will-quit', () => tablet.stop());

// ---------------- Claude connection (MCP over HTTP, 127.0.0.1 only, with a token): app/mcp.js ----------------
const mcp = require('./mcp');
const mcpReady = mcp.setup(DATA, path.join(ROOT, 'js', 'mcp-tools.json'), { version: VERSION, send: (id, name, args) => { if (!mainWin || mainWin.isDestroyed()) return false; mainWin.webContents.send('mcp-call', id, name, args); return true; },
  changed: () => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('mcp-state', mcp.info()); } });
ipcMain.handle('mcpInfo', async () => { await mcpReady; return mcp.info(); });
ipcMain.handle('mcpTools', () => mcp.tools());
ipcMain.handle('mcpSet', async (e, on) => { const r = await mcp.set(on); writeRegistry(); return r; });
ipcMain.handle('mcpNewToken', () => mcp.newToken());
ipcMain.handle('mcpReply', (e, id, r) => { mcp.reply(id, r); return true; });
// godotshaders.com, only when the user looks there: the page itself cannot reach other sites. The same limits as Diffuser's shader browser
const GS_HOSTS = /^(godotshaders\.com|i[0-3]\.wp\.com)$/;
ipcMain.handle('gsFetch', async (e, url) => { try { const u = new URL(String(url)); if (u.protocol !== 'https:' || !GS_HOSTS.test(u.hostname)) throw new Error('Ladle only opens godotshaders.com here.'); const r = await net.fetch(u.toString(), { headers: { 'User-Agent': `Ladle/${VERSION} (Godot shader browser; one page per click)`, Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' } }); if (!r.ok) throw new Error(`godotshaders.com answered ${r.status}`); const type = (r.headers.get('content-type') || '').split(';')[0].trim(), b = Buffer.from(await r.arrayBuffer()); if (/^image\//.test(type)) { if (b.length > 3e6) throw new Error('The picture is too large.'); return { image: `data:${type};base64,${b.toString('base64')}` }; } if (b.length > 6e6) throw new Error('The page is too large.'); return { html: b.toString('utf8'), url: r.url }; } catch (err) { return { error: err.message }; } });
ipcMain.handle('exists', (e, p) => fs.existsSync(String(p)));
ipcMain.handle('times', (e, L) => (Array.isArray(L) ? L.slice(0, 5000) : []).map((p) => { try { return fs.statSync(String(p)).mtimeMs; } catch { return 0; } }));

// ---------------- the Kitchen hub registry: %APPDATA%\Kitchen\apps\ladle.json ----------------
function writeRegistry() {
  if (!app.isPackaged) return;
  kitchen.writeHubRegistry({ dataDir: DATA, fileTypes: ['.ladl', '.uitheme'], projectExt: '.ladl', mcp: (() => { const i = mcp.info(); return { transport: 'http', url: i.url, tokenFile: mcp.file(), enabled: i.enabled }; })(),
    recent: (SETTINGS.recent || []).slice(0, 10).map(r => ({ path: r.path, name: r.name, time: Math.round((r.time || 0) / 1000) })) });
}

// ---------------- one Ladle window: double-clicking a .ladl sends it to the running app ----------------
if (!kitchen.exportJob && !app.requestSingleInstanceLock()) app.quit();   // an export job runs next to an open Ladle
else app.on('second-instance', (e, argv) => { if (!mainWin) return; if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); const f = argFiles(argv); if (f.length) mainWin.webContents.send('open-paths', f); });
app.whenReady().then(() => { registerProtocol(); permissions(); createWindow(); ensureStartMenuShortcut(); writeRegistry(); });
app.on('window-all-closed', () => app.quit());
