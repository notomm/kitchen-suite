// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pan - desktop app (Electron), built like Whisk: one window, no browser menus, its own "save changes?" question,
// a Start-menu shortcut so Windows search finds "Pan", and the Python sound engine bundled inside (resources/python).
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, session, screen } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path'); const fs = require('fs');

app.setName('Pan');
const APP_ID = 'io.github.notomm.pan';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const DATA = path.join(app.getPath('userData'), 'PanData');      // Windows: %APPDATA%\Pan\PanData
const ICON = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const PANFILE = /\.(pan|uitheme)$/i;
const argFiles = (argv) => argv.slice(1).filter(a => !a.startsWith('-') && PANFILE.test(a) && fs.existsSync(a));
// suite-core (packages/suite-core): the behaviour every Kitchen Suite program shares on Windows, macOS and Linux
// (shortcuts, file types, the hub registry, the macOS menu). Edit it there, not here.
const kitchen = require('./suite').install({ electron: require('electron'), id: 'pan', name: 'Pan', version: app.getVersion(), appUserModelId: APP_ID,
  description: 'Pan - sound effects, voices, music and mixing for games', categories: ['AudioVideo', 'Audio', 'Development'],
  fileTypes: [{ ext: '.pan', progId: 'Pan.Project', description: 'Pan project' }, { ext: '.uitheme', progId: 'UI.Theme', description: 'Pan / Whisk theme' }],
  plugins: { layout: 'flat' },   // Pan's engine reads plug-ins as PanData/plugins/<id>.js
  onOpenFiles: (files) => { const f = files.filter((p) => PANFILE.test(p) && fs.existsSync(p));
    if (mainWin) mainWin.webContents.send('open-paths', f); else startupFiles.push(...f); } });

// ---------------- the sound engine (Python, stdlib only) ----------------
function engineCmd() {
  if (app.isPackaged) {
    const res = process.resourcesPath, py = process.platform === 'win32' ? path.join(res, 'python', 'python.exe') : path.join(res, 'python', 'bin', 'python3');
    return { py: fs.existsSync(py) ? py : (process.platform === 'win32' ? 'python' : 'python3'), script: path.join(res, 'pan', 'pan.py') };
  }
  return { py: process.env.PAN_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), script: path.join(__dirname, '..', 'pan.py') };
}
let engine = null, engineLog = '';
function startEngine() {
  return new Promise((resolve, reject) => {
    const { py, script } = engineCmd(); fs.mkdirSync(DATA, { recursive: true });
    engine = spawn(py, ['-u', script, 'serve', '--electron', '--port', '8765'], { cwd: path.dirname(script), windowsHide: true,
      env: { ...process.env, PAN_DATA: DATA, PAN_KITCHEN_UI: kitchen.uiDir, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PAN_APP_EXE: process.execPath } });
    let done = false; const t = setTimeout(() => { if (!done) { done = true; reject(new Error('the sound engine did not start in time')); } }, 30000);
    engine.stdout.on('data', (d) => { const s = String(d); engineLog = (engineLog + s).slice(-8000); const m = /PAN_READY (\S+)/.exec(s); if (m && !done) { done = true; clearTimeout(t); resolve(m[1]); } });
    engine.stderr.on('data', (d) => { engineLog = (engineLog + String(d)).slice(-8000); });
    engine.on('exit', (code) => { if (!done) { done = true; clearTimeout(t); reject(new Error('the sound engine stopped (code ' + code + ')')); } else if (!quitting) dialog.showErrorBox('Pan', 'The Pan sound engine stopped unexpectedly. Your last work is in the recovery copy (start window › Recover last session).\n\n' + engineLog.slice(-1500)); });
    engine.on('error', (e) => { if (!done) { done = true; clearTimeout(t); reject(e); } });
  });
}
let quitting = false;
function stopEngine() { quitting = true; if (!engine) return; try { engine.stdin.end(); } catch (e) { } setTimeout(() => { try { engine.kill(); } catch (e) { } }, 1500); }

// ---------------- the window ----------------
let mainWin = null, allowClose = false, startupFiles = argFiles(process.argv), baseUrl = '';
ipcMain.handle('closeNow', () => { allowClose = true; if (mainWin && !mainWin.isDestroyed()) mainWin.close(); });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { allowClose = true; app.quit(); });
app.on('before-quit', () => { allowClose = true; });
async function createWindow() {
  const wa = screen.getPrimaryDisplay().workAreaSize, small = wa.width < 1680 || wa.height < 1000;
  const win = mainWin = new BrowserWindow({ width: Math.min(1600, wa.width), height: Math.min(960, wa.height), minWidth: 1100, minHeight: 680, backgroundColor: '#1d1d1d', title: 'Pan', icon: ICON, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  Menu.setApplicationMenu(null); kitchen.applyPlatformMenu();   // macOS keeps a minimal menu bar (Cmd+C/V, Quit)
  win.once('ready-to-show', () => { if (small) win.maximize(); win.show(); });
  const loading = win.loadFile(path.join(__dirname, 'loading.html')).catch(() => { });
  win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools(); });
  // it is a program, not a web page: no navigating away, links open in the normal browser
  win.webContents.on('will-navigate', (e, url) => { if (!baseUrl || !url.startsWith(baseUrl)) { e.preventDefault(); if (/^https?:/i.test(url) && !url.startsWith('http://127.0.0.1')) shell.openExternal(url); } });
  win.webContents.on('will-frame-navigate', (e) => { const url = e.url; if (baseUrl && !url.startsWith(baseUrl) && /^https?:/i.test(url)) { e.preventDefault(); shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url) && !url.startsWith('http://127.0.0.1')) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-finish-load', () => win.webContents.setVisualZoomLevelLimits(1, 1));
  win.on('session-end', () => { allowClose = true; });
  win.on('close', (e) => { if (allowClose || win.webContents.isCrashed() || !baseUrl) return; e.preventDefault(); win.webContents.send('close-request'); });
  win.on('page-title-updated', (e, t) => { e.preventDefault(); win.setTitle(t.replace(/^Pan — /, 'Pan — ')); });
  try {
    baseUrl = await startEngine(); await loading;          // .pan / .uitheme files from the command line are fetched by the page (startupFiles)
    try { await win.loadURL(baseUrl); } catch (err) { if (err.errno !== -3 && err.code !== 'ERR_ABORTED') throw err; }
  } catch (e) {
    dialog.showErrorBox('Pan could not start', e.message + '\n\n' + engineLog.slice(-2000)); allowClose = true; app.quit();
  }
}
// microphone / audio interface, MIDI keyboards, clipboard and fonts are fine for our own page
function permissions() {
  const ok = new Set(['media', 'midi', 'midiSysex', 'clipboard-read', 'clipboard-sanitized-write', 'local-fonts', 'fullscreen', 'fileSystem']);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(ok.has(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => ok.has(perm));
}

// ---------------- native file dialogs, files, links ----------------
ipcMain.handle('dialog', async (e, o = {}) => {
  const filters = (o.filters || []).map(f => ({ name: f.name || 'Files', extensions: (f.ext || f.extensions || []).map(x => String(x).replace(/^\*?\./, '')) }));
  if (o.mode === 'save') { const r = await dialog.showSaveDialog(mainWin, { title: o.title, defaultPath: o.defaultPath || o.name, filters }); return r.canceled ? null : r.filePath; }
  const props = o.mode === 'folder' ? ['openDirectory', 'createDirectory'] : ['openFile', ...(o.multi ? ['multiSelections'] : [])];
  const r = await dialog.showOpenDialog(mainWin, { title: o.title, defaultPath: o.defaultPath, properties: props, filters: o.mode === 'folder' ? undefined : filters });
  return r.canceled ? null : (o.multi ? r.filePaths : r.filePaths[0]);
});
ipcMain.handle('saveText', async (e, name, text, filters = []) => {
  const r = await dialog.showSaveDialog(mainWin, { defaultPath: path.join(app.getPath('documents'), String(name)), filters: filters.map(f => ({ name: f.name, extensions: f.extensions })) });
  if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, String(text), 'utf8'); return r.filePath;
});
ipcMain.handle('readText', (e, p) => { p = String(p); if (!/\.(uitheme|json)$/i.test(p) || fs.statSync(p).size > 20e6) return null; return fs.readFileSync(p, 'utf8'); });
ipcMain.handle('setTitle', (e, t) => { if (mainWin) mainWin.setTitle(String(t)); });
ipcMain.handle('showItem', (e, p) => shell.showItemInFolder(String(p)));
ipcMain.handle('openPath', (e, p) => shell.openPath(String(p)));
ipcMain.handle('openExternal', (e, u) => { if (/^https?:\/\//i.test(String(u))) shell.openExternal(String(u)); return true; });
ipcMain.handle('openDataDir', () => shell.openPath(DATA));
ipcMain.handle('openManual', () => { const c = [path.join(path.dirname(process.execPath), 'Pan Manual.pdf'), path.join(process.resourcesPath || '', 'Pan Manual.pdf'), path.join(__dirname, '..', 'docs', 'Pan Manual.pdf')].find(p => fs.existsSync(p)); return c ? shell.openPath(c) : 'not found'; });
ipcMain.handle('info', () => ({ version: app.getVersion(), platform: process.platform, packaged: app.isPackaged, exe: process.execPath, data: DATA, firstRun: firstRun() }));
ipcMain.handle('startupFiles', () => { const f = startupFiles; startupFiles = []; return f; });

// ---------------- OS integration (suite-core: Start Menu / Linux app menu, desktop shortcut, file types) ----------------
// Windows: .lnk files and HKCU keys as before; macOS: link to the .app, types declared in the bundle; Linux: .desktop + xdg-mime.
// The desktop shortcut is the safe way to start Pan from the desktop: Pan.exe needs the files next to it, so don't copy the exe itself.
function ensureStartMenuShortcut() { kitchen.ensureLauncherEntry(); }
ipcMain.handle('desktopShortcut', (e, make) => kitchen.desktopShortcut(make));
// "Open .pan files with Pan": per-user file association (no admin rights needed)
ipcMain.handle('registerPanFiles', () => kitchen.associateFiles(true));
const FIRST = () => path.join(DATA, 'desktop.json');
function firstRun() { try { return !JSON.parse(fs.readFileSync(FIRST(), 'utf8')).asked; } catch (e) { return true; } }
ipcMain.handle('firstRunDone', () => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(FIRST(), JSON.stringify({ asked: true })); return true; });

// ---------------- one Pan window: double-clicking a .pan sends it to the running app ----------------
if (!app.requestSingleInstanceLock()) app.quit();
else app.on('second-instance', (e, argv) => { if (!mainWin) return; if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); const f = argFiles(argv); if (f.length) mainWin.webContents.send('open-paths', f); });
app.whenReady().then(() => {
  permissions(); createWindow(); ensureStartMenuShortcut();
  // the Kitchen hub registry (guide §10), now written by Pan too
  if (app.isPackaged) kitchen.writeHubRegistry({ dataDir: DATA, fileTypes: ['.pan', '.uitheme'], projectExt: '.pan',
    mcp: { transport: 'http', url: 'http://127.0.0.1:8765/mcp', tokenFile: path.join(DATA, 'mcp.json') } });
});
app.on('window-all-closed', () => { stopEngine(); app.quit(); });
app.on('will-quit', stopEngine);
