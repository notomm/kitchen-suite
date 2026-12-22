// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spatula - desktop app (Electron), built like Whisk and Pan: one window, no browser menus, its own "save changes?" question,
// a Start-menu shortcut so Windows search finds "Spatula", everything else in the renderer (no separate engine).
// The page is served from the app:// scheme (app://spatula/...) so ES modules and plug-ins load like files of a real program.
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, session, screen, protocol, net } = require('electron');
const { execFile } = require('child_process');
const path = require('path'); const fs = require('fs'); const http = require('http'); const crypto = require('crypto'); const { pathToFileURL } = require('url');

const VERSION = require('./package.json').version;
// --version: print the version and quit (used by the Kitchen hub)
if (process.argv.includes('--version')) { try { process.stdout.write('Spatula ' + VERSION + '\n'); } catch (e) { } process.exit(0); }

app.setName('Spatula');
const APP_ID = 'io.github.notomm.spatula';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
// suite-core (packages/suite-core): the behaviour every Kitchen Suite program shares on Windows, macOS and Linux
// (shortcuts, file types, the hub registry, Blender lookup, the macOS menu). Edit it there, not here.
const kitchen = require('./suite').install({ electron: require('electron'), id: 'spatula', name: 'Spatula', version: VERSION, appUserModelId: APP_ID,
  description: 'Spatula - 2D and 3D rigging and animation for games', categories: ['Graphics', '3DGraphics', 'Development'],
  fileTypes: [{ ext: '.spat', progId: 'Spatula.Project', description: 'Spatula project' }, { ext: '.uitheme', progId: 'UI.Theme', description: 'Kitchen Suite theme' }],
  onOpenFiles: (files) => { const f = files.filter((p) => OPENABLE.test(p) && fs.existsSync(p)).map((p) => path.resolve(p));
    if (mainWin) mainWin.webContents.send('open-paths', f); else startupFiles.push(...f); } });
const DATA = path.join(app.getPath('userData'), 'SpatulaData');      // Windows: %APPDATA%\Spatula\SpatulaData
const ICON = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'spatula') : path.join(__dirname, '..', 'spatula');
const OPENABLE = /\.(spat|uitheme|wsk|glb|gltf|fbx|png|ora)$/i;
const MCP_PORT = 47812;
fs.mkdirSync(DATA, { recursive: true });

// files given on the command line (double-click in Explorer) and the planned hub flag --theme <file.uitheme>
function argFiles(argv) {
  const out = []; for (let i = 1; i < argv.length; i++) { const a = argv[i];
    if (a === '--theme' && argv[i + 1]) { out.push(argv[++i]); continue; }
    if (a.startsWith('-')) continue; if (OPENABLE.test(a) && fs.existsSync(a)) out.push(path.resolve(a)); }
  return out;
}

// ---------------- settings (SpatulaData/settings.json) ----------------
const SETF = path.join(DATA, 'settings.json');
let SETTINGS = {}; try { SETTINGS = JSON.parse(fs.readFileSync(SETF, 'utf8')); } catch (e) { SETTINGS = {}; }
let setT = null;
function saveSettingsSoon() { clearTimeout(setT); setT = setTimeout(() => { try { fs.writeFileSync(SETF + '.tmp', JSON.stringify(SETTINGS, null, 1)); fs.renameSync(SETF + '.tmp', SETF); } catch (e) { console.warn('settings:', e.message); } }, 250); }
ipcMain.handle('getSettings', () => SETTINGS);
ipcMain.handle('setSettings', (e, patch) => { if (patch && typeof patch === 'object') { Object.assign(SETTINGS, patch); saveSettingsSoon(); if ('recent' in patch) writeRegistry(); } return true; });

// ---------------- the app:// scheme: the program itself and the user's plug-ins ----------------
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
    if (u.host === 'spatula') return kitchen.serveUi(rel) || serveFile(ROOT, rel || 'index.html');   // /kitchen-ui/: suite-core's shared interface kit
    if (u.host === 'plugins') return serveFile(path.join(DATA, 'plugins'), rel);
    if (u.host === 'lipsync') return serveFile(LIP_DIR, rel);   // the optional lip-sync model (installed from Preferences)
    return new Response('not found', { status: 404 });
  });
}

// ---------------- the window ----------------
let mainWin = null, allowClose = false, startupFiles = argFiles(process.argv);
const BASE = 'app://spatula/';
ipcMain.handle('closeNow', () => { allowClose = true; if (mainWin && !mainWin.isDestroyed()) mainWin.close(); });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { allowClose = true; app.quit(); });
app.on('before-quit', () => { allowClose = true; });
async function createWindow() {
  const wa = screen.getPrimaryDisplay().workAreaSize, small = wa.width < 1680 || wa.height < 1000;
  const bg = (SETTINGS.theme && /^#[0-9a-f]{6}$/i.test(SETTINGS.theme.bg || '')) ? SETTINGS.theme.bg : '#1d1d1d';
  const win = mainWin = new BrowserWindow({ width: Math.min(1600, wa.width), height: Math.min(960, wa.height), minWidth: 1100, minHeight: 680, backgroundColor: bg, title: 'Spatula', icon: ICON, show: false,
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
  await win.loadURL(BASE + 'index.html').catch((err) => { if (err.code !== 'ERR_ABORTED') dialog.showErrorBox('Spatula could not start', String(err.message || err)); });
  // developer self-test: SPATULA_SELFTEST=out.png captures the window once it has settled, then quits
  if (process.env.SPATULA_SELFTEST) setTimeout(async () => { try { if (process.env.SPATULA_SELFTEST_JS) await win.webContents.executeJavaScript(fs.readFileSync(process.env.SPATULA_SELFTEST_JS, 'utf8')); const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.SPATULA_SELFTEST, img.toPNG());
    const r = await win.webContents.executeJavaScript('JSON.stringify({ok: !!window.SPATULA_READY, err: window.SPATULA_ERR || null, native: !!window.spatula})'); fs.writeFileSync(process.env.SPATULA_SELFTEST + '.json', r); } catch (e) { fs.writeFileSync(process.env.SPATULA_SELFTEST + '.json', JSON.stringify({ err: e.message })); } allowClose = true; app.quit(); }, +(process.env.SPATULA_SELFTEST_WAIT || 6000));
}
// only what the page needs: clipboard, installed fonts, full screen
function permissions() {
  const ok = new Set(['clipboard-read', 'clipboard-sanitized-write', 'local-fonts', 'fullscreen', 'fileSystem']);
  // the webcam (Mocap ▸ Record) and, only when Record sound is ticked there (off by default), the microphone
  const camOnly = (d) => { const t = d?.mediaTypes || (d?.mediaType ? [d.mediaType] : []); return t.length > 0 && t.every(x => x === 'video' || x === 'audio'); };
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(ok.has(perm) || (perm === 'media' && camOnly(d))));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin, d) => ok.has(perm) || (perm === 'media' && (d?.mediaType === 'video' || d?.mediaType === 'audio' || !d?.mediaType)));
}

// ---------------- native file dialogs, files, links ----------------
ipcMain.handle('dialog', async (e, o = {}) => {
  const filters = (o.filters || []).map(f => ({ name: f.name || 'Files', extensions: (f.ext || f.extensions || []).map(x => String(x).replace(/^\*?\./, '')) }));
  if (o.mode === 'save') { const r = await dialog.showSaveDialog(mainWin, { title: o.title, defaultPath: o.defaultPath || path.join(app.getPath('documents'), o.name || ''), filters }); return r.canceled ? null : r.filePath; }
  const props = o.mode === 'folder' ? ['openDirectory', 'createDirectory'] : ['openFile', ...(o.multi ? ['multiSelections'] : [])];
  const r = await dialog.showOpenDialog(mainWin, { title: o.title, defaultPath: o.defaultPath, properties: props, filters: o.mode === 'folder' ? undefined : filters });
  return r.canceled ? null : (o.multi ? r.filePaths : r.filePaths[0]);
});
const READABLE = /\.(spat|uitheme|json|wsk|glb|gltf|bin|fbx|tscn|png|jpg|jpeg|webp|ora|psd|psb|procreate|ai|skit|sanim|mp4|mov|m4v|webm|wav|ogg|mp3|task|zip)$/i;
// ---------------------------------------------------------------- Godot projects (export relinking, .tscn import)
/** the Godot project a folder is in: the nearest folder above with a project.godot, or null */
function godotRoot(p) { let d = path.resolve(String(p)); try { if (fs.statSync(d).isFile()) d = path.dirname(d); } catch (e) { d = path.dirname(d); }
  for (let i = 0; i < 40; i++) { if (fs.existsSync(path.join(d, 'project.godot'))) return d; const up = path.dirname(d); if (up === d) return null; d = up; } return null; }
ipcMain.handle('godotRoot', (e, p) => godotRoot(p));
/**
 * Files of a Godot project that are byte-for-byte the files an export is about to write (or the original model it came from):
 * items [{ path, size, sha256 }] -> { root, found: { path: 'res://…' } }. Hidden folders (.godot, .git…) and `skip` are not looked in.
 */
ipcMain.handle('godotFind', (e, dir, items, skip) => {
  const root = godotRoot(dir); if (!root) return { root: null, found: {} }; const want = new Map(); for (const it of items || []) { if (!want.has(it.size)) want.set(it.size, []); want.get(it.size).push(it); }
  const exts = new Set((items || []).map(it => path.extname(it.path).toLowerCase())), skipAbs = skip ? path.resolve(skip) : null, found = {}; let seen = 0;
  const walk = (d, depth) => { if (depth > 12 || seen > 200000) return; let list = []; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (err) { return; }
    for (const de of list) { const p = path.join(d, de.name); if (de.name.startsWith('.')) continue;
      if (de.isDirectory()) { if (skipAbs && path.resolve(p) === skipAbs) continue; walk(p, depth + 1); continue; }
      if (!exts.has(path.extname(de.name).toLowerCase())) continue; seen++; let st; try { st = fs.statSync(p); } catch (err) { continue; } const c = want.get(st.size); if (!c) continue;
      let h = null; for (const it of c) { if (found[it.path]) continue; h ||= crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); if (h === it.sha256) found[it.path] = 'res://' + path.relative(root, p).split(path.sep).join('/'); } } };
  walk(root, 0); return { root, found };
});
ipcMain.handle('readFile', (e, p) => { p = String(p); if (!READABLE.test(p)) throw new Error('Spatula does not open this kind of file'); const st = fs.statSync(p); if (st.size > 1024 * 1024 * 1024) throw new Error('the file is larger than 1 GB'); return new Uint8Array(fs.readFileSync(p)); });
ipcMain.handle('statFile', (e, p) => { try { const st = fs.statSync(String(p)); return { exists: true, size: st.size, mtime: st.mtimeMs }; } catch (err) { return { exists: false }; } });
ipcMain.handle('writeFile', (e, p, bytes) => { p = String(p); fs.mkdirSync(path.dirname(p), { recursive: true }); const tmp = p + '.saving'; fs.writeFileSync(tmp, Buffer.from(bytes)); fs.renameSync(tmp, p); return true; });
// ---------------- Blender bridge (Export ▸ .fbx / .blend, run headless with the user's own Blender, like Whisk) ----------------
const BL_FILE = path.join(DATA, 'blender.json');
function findBlender() {
  try { const c = JSON.parse(fs.readFileSync(BL_FILE, 'utf8')); if (c.path && fs.existsSync(c.path)) return { path: c.path, how: 'chosen by you' }; } catch (e) { }
  if (process.env.SPATULA_BLENDER && fs.existsSync(process.env.SPATULA_BLENDER)) return { path: process.env.SPATULA_BLENDER, how: 'SPATULA_BLENDER' };
  const found = kitchen.findBlender();   // the usual places on Windows, macOS and Linux (suite-core)
  return found ? { path: found, how: 'found automatically' } : null;
}
ipcMain.handle('blenderInfo', () => findBlender());
ipcMain.handle('blenderPick', async () => {
  const r = await dialog.showOpenDialog(mainWin, { title: 'Where is blender' + (process.platform === 'win32' ? '.exe' : '') + '?', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Blender', extensions: ['exe'] }] : [] });
  if (!r.canceled) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(BL_FILE, JSON.stringify({ path: r.filePaths[0] })); } return findBlender(); });
// src: a .glb Spatula has just written; dst: the .fbx or .blend to make next to it; mode: to_fbx | to_blend
ipcMain.handle('blenderConvert', (e, src, dst, mode) => {
  src = String(src); dst = String(dst); if (!/\.glb$/i.test(src) || !/\.(fbx|blend)$/i.test(dst) || !['to_fbx', 'to_blend'].includes(mode)) throw new Error('bad conversion');
  const bl = findBlender(); if (!bl) throw new Error('Blender was not found: install Blender, or show Spatula where it is (Export dialog ▸ Blender…)');
  const script = path.join(__dirname, 'blender', 'spatula_blender.py');
  return new Promise((res, rej) => execFile(bl.path, ['-b', '--factory-startup', '--python', script, '--', mode, src, dst], { timeout: 300000, maxBuffer: 64e6, windowsHide: true }, (err, out, errOut) => {
    const txt = String(out || '') + String(errOut || ''); if (txt.includes('SPATULA_OK') && fs.existsSync(dst)) return res(dst);
    const why = (txt.match(/(SystemExit: .*|Error: .*)/g) || []).slice(-2).join(' / '); rej(new Error('Blender could not convert the file' + (why ? ': ' + why : err ? ': ' + err.message : ''))); }));
});
ipcMain.handle('saveText', async (e, name, text, filters = []) => {
  const r = await dialog.showSaveDialog(mainWin, { defaultPath: path.join(app.getPath('documents'), String(name)), filters: filters.map(f => ({ name: f.name, extensions: f.extensions })) });
  if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, String(text), 'utf8'); return r.filePath;
});
ipcMain.handle('listDir', (e, p) => { try { return fs.readdirSync(String(p)).filter(n => /\.(png|ora|skit|sanim)$/i.test(n)).map(n => path.join(String(p), n)); } catch (err) { return []; } });
ipcMain.handle('setTitle', (e, t) => { if (mainWin) mainWin.setTitle(String(t)); });
ipcMain.handle('showItem', (e, p) => shell.showItemInFolder(String(p)));
ipcMain.handle('openPath', (e, p) => shell.openPath(String(p)));
ipcMain.handle('openExternal', (e, u) => { if (/^https?:\/\//i.test(String(u))) shell.openExternal(String(u)); return true; });
ipcMain.handle('openDataDir', (e, sub) => { const p = sub ? path.join(DATA, String(sub).replace(/[\\/.]/g, '')) : DATA; fs.mkdirSync(p, { recursive: true }); return shell.openPath(p); });
ipcMain.handle('openManual', () => { const c = [path.join(path.dirname(process.execPath), 'Spatula Manual.pdf'), path.join(process.resourcesPath || '', 'Spatula Manual.pdf'), path.join(__dirname, '..', 'docs', 'Spatula Manual.pdf')].find(p => fs.existsSync(p)); return c ? shell.openPath(c) : 'not found'; });
ipcMain.handle('info', () => ({ version: VERSION, platform: process.platform, packaged: app.isPackaged, exe: process.execPath, data: DATA, firstRun: firstRun(), mcp: mcpInfo() }));
ipcMain.handle('startupFiles', () => { const f = startupFiles; startupFiles = []; return f; });

// ---------------- recovery copy of unsaved work ----------------
const RECF = path.join(DATA, 'recovery.spat'), RECM = path.join(DATA, 'recovery.json');
ipcMain.handle('recoveryWrite', (e, bytes, meta) => { fs.writeFileSync(RECF + '.tmp', Buffer.from(bytes)); fs.renameSync(RECF + '.tmp', RECF); fs.writeFileSync(RECM, JSON.stringify({ ...meta, time: Date.now() })); return true; });
ipcMain.handle('recoveryInfo', () => { try { return fs.existsSync(RECF) ? JSON.parse(fs.readFileSync(RECM, 'utf8')) : null; } catch (e) { return null; } });
ipcMain.handle('recoveryRead', () => fs.existsSync(RECF) ? new Uint8Array(fs.readFileSync(RECF)) : null);
ipcMain.handle('recoveryClear', () => { for (const f of [RECF, RECM]) try { fs.unlinkSync(f); } catch (e) { } return true; });

// ---------------- OS integration (suite-core: Start Menu / Linux app menu, desktop shortcut, file types) ----------------
// Windows: .lnk files and HKCU keys as before; macOS: link to the .app, types declared in the bundle; Linux: .desktop + xdg-mime.
function ensureStartMenuShortcut() { kitchen.ensureLauncherEntry(); }
ipcMain.handle('desktopShortcut', (e, make) => kitchen.desktopShortcut(make));
// "Open .spat files with Spatula": per-user file association (no admin rights). .uitheme is shared by the whole suite.
ipcMain.handle('registerFiles', () => kitchen.associateFiles(true));
const FIRST = () => path.join(DATA, 'desktop.json');
function firstRun() { try { return !JSON.parse(fs.readFileSync(FIRST(), 'utf8')).asked; } catch (e) { return true; } }
ipcMain.handle('firstRunDone', (e, choices = {}) => { fs.writeFileSync(FIRST(), JSON.stringify({ asked: true, ...choices, time: new Date().toISOString() })); return true; });

// ---------------- the local motion-capture model (Spatula is the only suite program with a local AI model) ----------------
// Downloaded ONCE from the official MediaPipe model storage when the user agrees, then it runs on this computer only:
// no API calls, no video ever leaves the PC. Without it the Mocap workspace stays disabled.
const MODELS = path.join(DATA, 'models');
const MODEL = { id: 'pose_landmarker_full', name: 'MediaPipe Pose Landmarker (full)', file: 'pose_landmarker_full.task', version: '1', license: 'Apache-2.0',
  url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task', approxMB: 9 };
// the same official file under its "latest" name, tried when the versioned address does not answer
const MODEL_URLS = [MODEL.url, MODEL.url.replace('/float16/1/', '/float16/latest/')];
const MANIFEST = path.join(MODELS, 'manifest.json');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
// a .task model is a zip container with the network weights inside: check that before accepting a file
/** the zip's own table of contents (a MediaPipe .task is a zip of .tflite models): { names, start } or null. start = where the archive
 *  really begins (some downloads put a few bytes in front: the offsets inside the zip then show it) */
function zipInfo(buf) {
  for (let e = buf.length - 22; e >= Math.max(0, buf.length - 66000); e--) { if (buf.readUInt32LE(e) !== 0x06054b50) continue;
    const count = buf.readUInt16LE(e + 10), size = buf.readUInt32LE(e + 12), off = buf.readUInt32LE(e + 16), start = e - size - off; if (start < 0) continue;
    const names = []; let p = start + off; for (let k = 0; k < count && p + 46 <= buf.length; k++) { if (buf.readUInt32LE(p) !== 0x02014b50) return null; const n = buf.readUInt16LE(p + 28), x = buf.readUInt16LE(p + 30), c = buf.readUInt16LE(p + 32); names.push(buf.toString('utf8', p + 46, p + 46 + n)); p += 46 + n + x + c; }
    return { names, start }; }
  return null;
}
function checkTask(buf) {
  if (buf.length < 1e6) return `the file is too small to be the model (${buf.length} bytes)`;
  if (buf[0] === 0x3c) return `the server sent a web page instead of the model (a proxy, firewall or login page in between?) (${buf.length} bytes)`;
  const z = zipInfo(buf); if (!z) return `this is not a MediaPipe .task model file: no zip inside (${buf.length} bytes, starts ${buf.subarray(0, 4).toString('hex')})`;
  if (!z.names.some(n => /\.tflite$/i.test(n))) return `the .task file has no .tflite model inside (it holds: ${z.names.slice(0, 5).join(', ') || 'nothing'})`;
  return null;
}
/** what a download gave, made usable: a gzip body is unpacked, and bytes in front of the zip (seen as 00 00 50 4b…) are cut off */
function unwrapTask(buf) { if (buf[0] === 0x1f && buf[1] === 0x8b) { try { buf = require('zlib').gunzipSync(buf); } catch { } } const z = zipInfo(buf); return z && z.start > 0 ? buf.subarray(z.start) : buf; }
let modelCache = null;
function modelStatus(deep = false) {
  if (modelCache && !deep) return modelCache;
  let st = { installed: false, model: MODEL };
  try { const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')), p = path.join(MODELS, m.file);
    if (fs.existsSync(p)) { const size = fs.statSync(p).size; st = { installed: size === m.size, model: MODEL, ...m, path: p, damaged: size !== m.size };
      if (deep && st.installed) { const ok = sha256(fs.readFileSync(p)) === m.sha256; st.installed = ok; st.damaged = !ok; } } } catch (e) { }
  return modelCache = st;
}
async function installModelBuffer(buf, source) {
  buf = unwrapTask(buf); const bad = checkTask(buf); if (bad) throw new Error(bad);
  fs.mkdirSync(MODELS, { recursive: true }); const p = path.join(MODELS, MODEL.file);
  fs.writeFileSync(p + '.part', buf); await moveInto(p + '.part', p);
  fs.writeFileSync(MANIFEST, JSON.stringify({ id: MODEL.id, file: MODEL.file, version: MODEL.version, size: buf.length, sha256: sha256(buf), source, installed: new Date().toISOString() }, null, 1));
  modelCache = null; const st = modelStatus(true); writeRegistry(); return st;
}
// Windows: an antivirus scan holds a file that was just written, so renaming it fails for a moment (EPERM / EBUSY / EACCES):
// try again for a few seconds, then copy it instead
async function moveInto(from, to) {
  for (let i = 0; i < 12; i++) { try { fs.renameSync(from, to); return; } catch (err) { if (!/EPERM|EBUSY|EACCES|EEXIST/.test(err.code || '')) throw err; await new Promise(r => setTimeout(r, 250 * (i + 1))); } }
  fs.copyFileSync(from, to); try { fs.unlinkSync(from); } catch (e) { }
}
// one download, with progress; a download that sends nothing for 30 s stops instead of waiting forever
async function fetchModel(url, signal, send) {
  const res = await net.fetch(url, { signal, cache: 'no-store' }); if (!res.ok) throw new Error('the download server answered ' + res.status);
  const total = +res.headers.get('content-length') || MODEL.approxMB * 1e6, chunks = []; let got = 0; const reader = res.body.getReader();
  for (;;) { let stall; const r = await Promise.race([reader.read(), new Promise((_, rej) => { stall = setTimeout(() => rej(new Error('the download stopped (no data for 30 s)')), 30000); })]).finally(() => clearTimeout(stall));
    if (r.done) break; chunks.push(Buffer.from(r.value)); got += r.value.length; send({ got, total }); }
  return Buffer.concat(chunks);
}
// the same with Node's own HTTPS client: used when Chromium's network layer fails (a broken system proxy setting, for example)
function fetchModelNode(url, signal, send, hops = 0) {
  return new Promise((resolve, reject) => {
    const req = require('https').get(url, { signal }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) { res.resume(); return resolve(fetchModelNode(new URL(res.headers.location, url).href, signal, send, hops + 1)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('the download server answered ' + res.statusCode)); }
      const total = +res.headers['content-length'] || MODEL.approxMB * 1e6, chunks = []; let got = 0;
      res.on('data', (c) => { chunks.push(c); got += c.length; send({ got, total }); }); res.on('end', () => resolve(Buffer.concat(chunks))); res.on('error', reject);
    }); req.setTimeout(30000, () => req.destroy(new Error('the download stopped (no data for 30 s)'))); req.on('error', reject);
  });
}
let dl = null;
ipcMain.handle('modelStatus', (e, deep) => modelStatus(!!deep));
// ---------------------------------------------------------------- animation and character packs (Preferences ▸ Libraries)
// Only free packs whose license allows it (CC0), from their official pages on OpenGameArt; the zip is downloaded here, unpacked by
// the window, and kept in SpatulaData\Library\Packs\<id>. Nothing is downloaded unless the user asks.
const PACKS = path.join(DATA, 'Library', 'Packs');
let packDl = null;
ipcMain.handle('packDownload', async (e, page, file) => {
  if (packDl) throw new Error('another pack is downloading');
  const send = (o) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('pack-progress', o); };
  packDl = new AbortController(); const signal = packDl.signal;
  try {
    const u = new URL(String(page)); if (!/^(www\.)?opengameart\.org$/.test(u.host)) throw new Error('packs come from opengameart.org only');
    let url = file ? `https://opengameart.org/sites/default/files/${encodeURIComponent(file)}` : null, res = null;
    if (url) { send({ status: 'Connecting to opengameart.org…' }); res = await net.fetch(url, { signal, cache: 'no-store' }); if (!res.ok) { res = null; } }
    if (!res) { send({ status: 'Reading the pack\'s page…' }); const html = await (await net.fetch(u.href, { signal })).text(); const all = [...html.matchAll(/href="([^"]+\.zip)"/gi)].map(m => new URL(m[1].replace(/&amp;/g, '&'), u.href).href);
      url = all.find(h => file && h.endsWith('/' + file)) || all[0]; if (!url) throw new Error('the page has no zip to download'); res = await net.fetch(url, { signal, cache: 'no-store' }); if (!res.ok) throw new Error('the server answered ' + res.status); }
    const total = +res.headers.get('content-length') || 0, chunks = []; let got = 0; const reader = res.body.getReader();
    for (;;) { const r = await reader.read(); if (r.done) break; chunks.push(Buffer.from(r.value)); got += r.value.length; send({ got, total }); }
    return { bytes: Buffer.concat(chunks), url };
  } finally { packDl = null; }
});
ipcMain.handle('packCancel', () => { packDl?.abort(); return true; });
ipcMain.handle('packList', () => { try { return fs.readdirSync(PACKS).map(id => { try { return { ...JSON.parse(fs.readFileSync(path.join(PACKS, id, 'pack.json'), 'utf8')), dir: path.join(PACKS, id) }; } catch { return null; } }).filter(Boolean); } catch { return []; } });
ipcMain.handle('packRemove', (e, id) => { id = String(id); if (!/^[\w-]+$/.test(id)) throw new Error('bad pack id'); fs.rmSync(path.join(PACKS, id), { recursive: true, force: true }); return true; });
ipcMain.handle('packDir', () => PACKS);
// a kit or pack out of the library (to the Recycle Bin): only .skit / .sanim files inside SpatulaData/Library
ipcMain.handle('libRemove', async (_e, p) => { const lib = path.join(DATA, 'Library'), abs = path.resolve(String(p || ''));
  if (!abs.startsWith(lib + path.sep) || !/\.(sanim|skit)$/i.test(abs) || !fs.existsSync(abs)) throw new Error('not a file of the kit library');
  try { await shell.trashItem(abs); } catch (e) { fs.unlinkSync(abs); } return true; });
// starter packs shipped with the program (resources\starter\<id>.zip): unpacked into the library on first use
ipcMain.handle('starterPacks', () => { const d = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '..'), 'starter'); try { return fs.readdirSync(d).filter(n => /\.(zip|sanim|skit)$/i.test(n)).map(n => ({ id: n.replace(/\.(zip|sanim|skit)$/i, ''), file: n, path: path.join(d, n) })); } catch { return []; } });
ipcMain.handle('modelInstall', async () => {
  if (dl) return { ok: false, why: 'already downloading' };
  const send = (o) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('model-progress', o); };
  dl = { abort: new AbortController() };
  try {
    let buf = null, url = null; const tries = [];
    let n = 0; const all = MODEL_URLS.length * 2;
    for (const u of MODEL_URLS) for (const how of [fetchModel, fetchModelNode]) { if (buf) break; n++;
      send({ got: 0, total: 0, status: `Connecting to ${new URL(u).host}${n > 1 ? ` (try ${n} of ${all}${tries.length ? ': the last one said ' + tries[tries.length - 1].slice(0, 80) : ''})` : ''}…` });
      try { const got = unwrapTask(await how(u, dl.abort.signal, send)); const bad = checkTask(got); if (bad) throw new Error(bad); buf = got; url = u; } /* each try is checked: a wrong file goes on to the next way */ catch (err) { if (err.name === 'AbortError' || dl.abort.signal.aborted) throw err; tries.push((err.code ? err.code + ': ' : '') + err.message); console.warn('model download:', u, err.message); } }
    if (!buf) throw new Error(tries[0] || 'no answer from the download server');
    send({ got: buf.length, total: buf.length, status: 'Checking and installing the model…' }); const st = await installModelBuffer(buf, url); send({ done: true, status: 'Installed' }); return { ok: true, status: st };
  } catch (err) { const why = err.name === 'AbortError' ? 'cancelled' : (err.code ? err.code + ': ' : '') + err.message; send({ error: why }); return { ok: false, why }; }
  finally { dl = null; }
});
ipcMain.handle('modelCancel', () => { if (dl) dl.abort.abort(); return true; });
ipcMain.handle('modelInstallFile', async (e, p) => { try { return { ok: true, status: await installModelBuffer(fs.readFileSync(String(p)), 'file: ' + path.basename(String(p))) }; } catch (err) { return { ok: false, why: err.message }; } });
ipcMain.handle('modelRemove', () => { try { fs.rmSync(MODELS, { recursive: true, force: true }); } catch (e) { } modelCache = null; const st = modelStatus(); writeRegistry(); return st; });
// the optional face model (Face tracking in the Mocap window): the same rules, its own folder (models-face) and manifest
const FACE_DIR = path.join(DATA, 'models-face'), FACE_MAN = path.join(FACE_DIR, 'manifest.json');
const FACE = { id: 'face_landmarker', name: 'MediaPipe Face Landmarker (52 blendshapes)', file: 'face_landmarker.task', version: '1', license: 'Apache-2.0',
  url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', approxMB: 3.7 };
function faceStatus(deep = false) {
  try { const m = JSON.parse(fs.readFileSync(FACE_MAN, 'utf8')), p = path.join(FACE_DIR, m.file); if (!fs.existsSync(p)) return { installed: false, model: FACE };
    let ok = fs.statSync(p).size === m.size; if (deep && ok) ok = sha256(fs.readFileSync(p)) === m.sha256; return { ...m, installed: ok, damaged: !ok, model: FACE, path: p }; } catch (e) { return { installed: false, model: FACE }; }
}
async function installFaceBuffer(buf, source) {
  buf = unwrapTask(buf); const bad = checkTask(buf); if (bad) throw new Error(bad); if (!zipInfo(buf).names.some(n => /blendshape/i.test(n))) throw new Error('this .task file is not the Face Landmarker (no blendshape model inside)');
  fs.mkdirSync(FACE_DIR, { recursive: true }); const p = path.join(FACE_DIR, FACE.file); fs.writeFileSync(p + '.part', buf); await moveInto(p + '.part', p);
  fs.writeFileSync(FACE_MAN, JSON.stringify({ id: FACE.id, file: FACE.file, version: FACE.version, size: buf.length, sha256: sha256(buf), source, installed: new Date().toISOString() }, null, 1)); return faceStatus(true);
}
ipcMain.handle('faceModelStatus', (e, deep) => faceStatus(!!deep));
ipcMain.handle('faceModelInstall', async () => {
  if (dl) return { ok: false, why: 'another model is downloading' };
  const send = (o) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('model-progress', { ...o, face: true }); }; dl = { abort: new AbortController() };
  try { let buf = null, last = ''; for (const u of [FACE.url, FACE.url.replace('/float16/1/', '/float16/latest/')]) for (const how of [fetchModel, fetchModelNode]) { if (buf) break;
      send({ got: 0, total: 0, status: `Connecting to ${new URL(u).host}…` }); try { const got = unwrapTask(await how(u, dl.abort.signal, send)); const bad = checkTask(got); if (bad) throw new Error(bad); buf = got; } catch (err) { if (dl.abort.signal.aborted) throw err; last = err.message; } }
    if (!buf) throw new Error(last || 'no answer from the download server'); const st = await installFaceBuffer(buf, FACE.url); send({ done: true, status: 'Installed' }); return { ok: true, status: st };
  } catch (err) { const why = err.name === 'AbortError' || dl?.abort.signal.aborted ? 'cancelled' : err.message; send({ error: why }); return { ok: false, why }; } finally { dl = null; }
});
ipcMain.handle('faceModelInstallFile', async (e, p) => { try { return { ok: true, status: await installFaceBuffer(fs.readFileSync(String(p)), 'file: ' + path.basename(String(p))) }; } catch (err) { return { ok: false, why: err.message }; } });
ipcMain.handle('faceModelRemove', () => { try { fs.rmSync(FACE_DIR, { recursive: true, force: true }); } catch (e) { } return faceStatus(); });

// the optional lip-sync model (Director ▸ Lip-sync, AI): HeadAudio by met4citizen (MIT), downloaded from the npm registry only when
// the user installs it; the package file is checked against its known SHA-256 and only the 3 runtime files and the license are kept
const LIP_DIR = path.join(DATA, 'models-lipsync'), LIP_MAN = path.join(LIP_DIR, 'manifest.json');
const LIP = { id: 'headaudio', name: 'HeadAudio viseme detector (met4citizen)', version: '1.1.0', license: 'MIT', approxMB: 0.14, url: 'https://registry.npmjs.org/@met4citizen/headaudio/-/headaudio-1.1.0.tgz',
  sha256: '44e1b4e17ab86e92b5eef0fc2f6fac723ea641e2a72da08c335079c604ea2453', files: ['dist/headaudio.min.mjs', 'dist/headworklet.min.mjs', 'dist/model-en-mixed.bin', 'LICENSE'] };
function lipStatus() { try { const m = JSON.parse(fs.readFileSync(LIP_MAN, 'utf8')); const ok = LIP.files.every(f => fs.existsSync(path.join(LIP_DIR, path.basename(f)))); return { ...m, installed: ok, damaged: !ok, model: LIP, url: ok ? 'app://lipsync/' : null }; } catch (e) { return { installed: false, model: LIP }; } }
function untar(buf) { const out = new Map(); for (let o = 0; o + 512 <= buf.length;) { const name = buf.toString('utf8', o, o + 100).replace(/\0.*$/s, ''); if (!name) break; const size = parseInt(buf.toString('utf8', o + 124, o + 136).replace(/\0.*$/s, '').trim() || '0', 8), type = String.fromCharCode(buf[o + 156] || 48);
  const pre = buf.toString('utf8', o + 345, o + 500).replace(/\0.*$/s, ''), full = (pre ? pre + '/' : '') + name; if (type === '0' || type === '\0') out.set(full.replace(/^package\//, ''), buf.subarray(o + 512, o + 512 + size)); o += 512 + Math.ceil(size / 512) * 512; } return out; }
async function installLipBuffer(tgz, source) {
  if (sha256(tgz) !== LIP.sha256) throw new Error('this is not the expected HeadAudio 1.1.0 package (checksum differs)');
  const files = untar(require('zlib').gunzipSync(tgz)); fs.mkdirSync(LIP_DIR, { recursive: true });
  for (const f of LIP.files) { const b = files.get(f); if (!b) throw new Error('the package has no ' + f); fs.writeFileSync(path.join(LIP_DIR, path.basename(f)), b); }
  fs.writeFileSync(LIP_MAN, JSON.stringify({ id: LIP.id, version: LIP.version, license: LIP.license, sha256: LIP.sha256, source, installed: new Date().toISOString() }, null, 1)); return lipStatus();
}
ipcMain.handle('lipModelStatus', () => lipStatus());
ipcMain.handle('lipModelInstall', async () => {
  if (dl) return { ok: false, why: 'another model is downloading' };
  const send = (o) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('model-progress', { ...o, lip: true }); }; dl = { abort: new AbortController() };
  try { let buf = null, last = ''; for (const how of [fetchModel, fetchModelNode]) { if (buf) break; send({ got: 0, total: 0, status: 'Connecting to registry.npmjs.org…' }); try { buf = Buffer.from(await how(LIP.url, dl.abort.signal, send)); } catch (err) { if (dl.abort.signal.aborted) throw err; last = err.message; } }
    if (!buf) throw new Error(last || 'no answer from the download server'); const st = await installLipBuffer(buf, LIP.url); send({ done: true, status: 'Installed' }); return { ok: true, status: st };
  } catch (err) { const why = err.name === 'AbortError' || dl?.abort.signal.aborted ? 'cancelled' : err.message; send({ error: why }); return { ok: false, why }; } finally { dl = null; }
});
ipcMain.handle('lipModelInstallFile', async (e, p) => { try { return { ok: true, status: await installLipBuffer(fs.readFileSync(String(p)), 'file: ' + path.basename(String(p))) }; } catch (err) { return { ok: false, why: err.message }; } });
ipcMain.handle('lipModelRemove', () => { try { fs.rmSync(LIP_DIR, { recursive: true, force: true }); } catch (e) { } return lipStatus(); });

// ---------------- plug-ins: SpatulaData/plugins/<id>/ (plugin.json + main.js) ----------------
const PLUG = path.join(DATA, 'plugins');
ipcMain.handle('pluginsList', () => {
  fs.mkdirSync(PLUG, { recursive: true }); const on = SETTINGS.plugins_on || {};
  return fs.readdirSync(PLUG, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => {
    let m = {}; try { m = JSON.parse(fs.readFileSync(path.join(PLUG, d.name, 'plugin.json'), 'utf8')); } catch (e) { m = { error: 'plugin.json is missing or broken' }; }
    return { id: d.name, name: m.name || d.name, version: m.version || '', description: m.description || '', author: m.author || '', main: m.main || 'main.js', error: m.error || null, enabled: !!on[d.name] };
  });
});
ipcMain.handle('pluginInstall', (e, src) => {
  src = String(src); const st = fs.statSync(src); fs.mkdirSync(PLUG, { recursive: true });
  if (st.isDirectory()) { const id = path.basename(src).replace(/[^\w.-]+/g, '-'); fs.cpSync(src, path.join(PLUG, id), { recursive: true }); return id; }
  if (!/\.m?js$/i.test(src)) throw new Error('choose a plug-in folder or a .js file');
  const id = path.basename(src).replace(/\.m?js$/i, '').replace(/[^\w.-]+/g, '-'); const dir = path.join(PLUG, id); fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(src, path.join(dir, 'main.js')); const head = fs.readFileSync(src, 'utf8').slice(0, 800); const m = /@spatula-plugin\s*(\{[^}]*\})/.exec(head);
  let meta = { name: id, version: '1.0.0', main: 'main.js' }; try { if (m) meta = { ...meta, ...JSON.parse(m[1]), main: 'main.js' }; } catch (er) { }
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify(meta, null, 1)); return id;
});
ipcMain.handle('pluginRemove', (e, id) => { fs.rmSync(path.join(PLUG, String(id).replace(/[\\/]/g, '')), { recursive: true, force: true }); return true; });

// ---------------- Claude connection (MCP over HTTP, 127.0.0.1 only, with a token) ----------------
// The tools run in the page (where the project lives); this server only checks the token and forwards the call.
const MCPF = path.join(DATA, 'mcp.json');
let mcp = { enabled: false, token: crypto.randomBytes(24).toString('hex'), port: MCP_PORT };
try { mcp = { ...mcp, ...JSON.parse(fs.readFileSync(MCPF, 'utf8')) }; } catch (e) { }
let mcpServer = null, mcpPort = 0; const pending = new Map(); let callId = 0;
const mcpUrl = () => `http://127.0.0.1:${mcpPort || mcp.port}/mcp`;
function mcpInfo() { return { enabled: mcp.enabled, running: !!mcpServer, url: mcpUrl(), token: mcp.token, command: `claude mcp add --transport http --scope user spatula ${mcpUrl()} --header "Authorization: Bearer ${mcp.token}"` }; }
function writeMcp() { fs.writeFileSync(MCPF, JSON.stringify({ url: mcpUrl(), port: mcpPort || mcp.port, token: mcp.token, enabled: mcp.enabled }, null, 1)); }
ipcMain.handle('mcpTools', () => MCP_TOOLS);
ipcMain.handle('mcpReply', (e, id, result) => { const p = pending.get(id); if (p) { pending.delete(id); p(result); } return true; });
ipcMain.handle('mcpSet', async (e, on) => { mcp.enabled = !!on; if (on) await startMcp(); else stopMcp(); writeMcp(); writeRegistry(); return mcpInfo(); });
ipcMain.handle('mcpNewToken', async () => { mcp.token = crypto.randomBytes(24).toString('hex'); writeMcp(); return mcpInfo(); });
let MCP_TOOLS = [];
try { MCP_TOOLS = JSON.parse(fs.readFileSync(path.join(ROOT, 'js', 'mcp-tools.json'), 'utf8')); } catch (e) { console.warn('mcp tools:', e.message); }
function callPage(name, args) {
  return new Promise((resolve) => {
    if (!mainWin || mainWin.isDestroyed()) return resolve({ error: 'Spatula has no open window' });
    const id = ++callId; const t = setTimeout(() => { pending.delete(id); resolve({ error: 'Spatula did not answer in time' }); }, 120000);
    pending.set(id, (r) => { clearTimeout(t); resolve(r); }); mainWin.webContents.send('mcp-call', id, name, args || {});
  });
}
async function handleRpc(msg) {
  const { id, method, params } = msg; const ok = (result) => ({ jsonrpc: '2.0', id, result }); const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (method === 'initialize') return ok({ protocolVersion: params?.protocolVersion || '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'spatula', version: VERSION },
    instructions: 'Spatula is a 2D/3D rigging and animation program. Its animations work like Godot AnimationPlayer: tracks (property, position_3d, rotation_3d, scale_3d, blend_shape, bezier, method, audio, animation) with keys. Times are seconds. Call spatula_status first.' });
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: MCP_TOOLS });
  if (method === 'tools/call') {
    const r = await callPage(params?.name, params?.arguments);
    if (r && r.error) return ok({ content: [{ type: 'text', text: 'Error: ' + r.error }], isError: true });
    const content = []; if (r && r.image) content.push({ type: 'image', data: r.image, mimeType: 'image/png' });
    content.push({ type: 'text', text: typeof r?.text === 'string' ? r.text : JSON.stringify(r?.data ?? r ?? null, null, 1) }); return ok({ content });
  }
  if (id === undefined) return null; return fail(-32601, 'unknown method ' + method);
}
function startMcp() {
  return new Promise((resolve) => {
    if (mcpServer || !mcp.enabled) return resolve();
    const srv = http.createServer((req, res) => {
      const auth = req.headers.authorization || '';
      if (req.socket.remoteAddress && !/^(::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress)) { res.writeHead(403).end(); return; }
      if (auth !== 'Bearer ' + mcp.token) { res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"error":"missing or wrong token: copy the command again from Spatula (Claude button)"}'); return; }
      if (req.url.split('?')[0] !== '/mcp') { res.writeHead(404).end(); return; }
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
      let body = ''; req.on('data', d => { body += d; if (body.length > 20e6) req.destroy(); });
      req.on('end', async () => {
        let msg; try { msg = JSON.parse(body); } catch (e) { res.writeHead(400).end(); return; }
        const list = Array.isArray(msg) ? msg : [msg]; const out = (await Promise.all(list.map(handleRpc))).filter(Boolean);
        if (!out.length) { res.writeHead(202).end(); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(Array.isArray(msg) ? out : out[0]));
      });
    });
    let port = mcp.port;
    srv.on('error', (err) => { if (err.code === 'EADDRINUSE' && port < mcp.port + 20) { port++; srv.listen(port, '127.0.0.1'); } else { console.warn('MCP:', err.message); resolve(); } });
    srv.listen(port, '127.0.0.1', () => { mcpServer = srv; mcpPort = port; writeMcp(); resolve(); });
  });
}
function stopMcp() { if (mcpServer) { mcpServer.close(); mcpServer = null; } }

// ---------------- the Kitchen hub registry: %APPDATA%\Kitchen\apps\spatula.json ----------------
function writeRegistry() {
  if (!app.isPackaged && !process.env.SPATULA_REGISTRY) return;
  kitchen.writeHubRegistry({ dataDir: DATA, fileTypes: ['.spat', '.uitheme'], projectExt: '.spat',
    recent: (SETTINGS.recent || []).slice(0, 10).map(r => ({ path: r.path, name: r.name, time: Math.round((r.time || 0) / 1000) })),
    mcp: { transport: 'http', url: mcpUrl(), tokenFile: MCPF, enabled: mcp.enabled }, extra: { mocapModel: modelStatus().installed } });
}

// ---------------- one Spatula window: double-clicking a .spat sends it to the running app ----------------
if (!kitchen.exportJob && !app.requestSingleInstanceLock()) app.quit();   // an export job runs next to an open Spatula
else app.on('second-instance', (e, argv) => { if (!mainWin) return; if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); const f = argFiles(argv); if (f.length) mainWin.webContents.send('open-paths', f); });
app.whenReady().then(async () => { registerProtocol(); permissions(); await startMcp(); createWindow(); ensureStartMenuShortcut(); writeRegistry(); });
app.on('window-all-closed', () => { stopMcp(); app.quit(); });
