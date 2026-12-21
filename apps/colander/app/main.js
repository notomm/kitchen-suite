// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Colander - desktop shell (Electron 33.4.11, like Whisk, Pan and Spatula): one window, no browser behaviour,
// its own "a run is in progress, quit?" question, a Start-menu shortcut so Windows search finds "Colander",
// and the Kitchen hub registry entry. The page is served from app://colander/ (privileged scheme).
// The runner, fuzzer, recorder and VM detector stay out of this file (app/core/*); this file only wires them to the window.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, session, screen, protocol, net, safeStorage, globalShortcut, Notification } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const target = require('./core/target');
const { createStore } = require('./core/store');
const compat = require('./core/compat');
const engines = require('./core/engines');
const { Run } = require('./core/runner');
const overlay = require('./overlay');
const mcp = require('./mcp');
const critique = require('./core/critique');
const { CHECKS } = require('./core/checks');

const NAME = 'Colander', ID = 'colander', ACCENT = '#bc6f57';
const APP_ID = 'io.github.notomm.colander';
const VERSION = require('./package.json').version;
// suite-core (packages/suite-core): the behaviour every Kitchen Suite program shares on Windows, macOS and Linux
// (shortcuts, file types, the hub registry, the macOS menu). Edit it there, not here.
const kitchen = require('./suite').install({ electron: require('electron'), id: ID, name: NAME, version: VERSION, appUserModelId: APP_ID,
  description: 'Colander - monkey testing for game builds', categories: ['Development'],
  fileTypes: [{ ext: '.uitheme', progId: 'UI.Theme', description: 'Kitchen suite theme' }],
  onOpenFiles: (files) => { const f = files.filter(p => fs.existsSync(p)).map(p => ({ path: path.resolve(p), theme: /\.uitheme$/i.test(p) }));
    if (mainWin) mainWin.webContents.send('open-paths', f); else startupFiles.push(...f); } });

// --version: print and quit before anything else starts (the hub uses it)
if (process.argv.includes('--version')) { process.stdout.write(`${NAME} ${VERSION}\n`); app.exit(0); }

app.setName(NAME);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const DATA = path.join(app.getPath('userData'), 'ColanderData');   // Windows: %APPDATA%\Colander\ColanderData
const PAGE = app.isPackaged ? path.join(process.resourcesPath, 'colander') : path.join(__dirname, '..', 'colander');
const ICON = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
fs.mkdirSync(DATA, { recursive: true });
const store = createStore(DATA);

// command line: Colander.exe <build or .uitheme> [--theme file.uitheme]
function argFiles(argv) {
  const out = [], a = argv.slice(app.isPackaged ? 1 : 2);
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--theme') { if (a[i + 1] && fs.existsSync(a[i + 1])) out.push({ path: path.resolve(a[i + 1]), theme: true }); i++; continue; }
    if (a[i].startsWith('-')) continue;
    if (fs.existsSync(a[i])) out.push({ path: path.resolve(a[i]), theme: /\.uitheme$/i.test(a[i]) });
  }
  return out;
}
let startupFiles = argFiles(process.argv);

// ---------------- app:// scheme: the program folder, so ES modules and fetch work like files of a real program ----------------
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
function serveApp() {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    if (u.host !== ID) return new Response('not found', { status: 404 });
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const shared = kitchen.serveUi(rel); if (shared) return shared;   // /kitchen-ui/: suite-core's shared interface kit
    if (rel.startsWith('plugins/')) return kitchen.servePlugin(rel.slice(8));   // plug-ins: ColanderData/plugins/<id>/
    const file = path.normalize(path.join(PAGE, rel));
    if (!file.startsWith(PAGE)) return new Response('forbidden', { status: 403 });   // never serve outside the program folder
    return net.fetch(pathToFileURL(file).toString());
  });
}

// ---------------- the window ----------------
let mainWin = null, allowClose = false, runActive = false;
// closing for real: a run still going is ended first (the page has already asked the user)
ipcMain.handle('closeNow', async () => {
  allowClose = true; if (current) current.killNow();
  // a Run Bundle still being finished (video closed, screenshot, summary) gets up to 10 s
  if (finalising) await Promise.race([finalising, new Promise(r => setTimeout(r, 10000))]);
  if (mainWin && !mainWin.isDestroyed()) mainWin.close();
});
ipcMain.handle('setRunActive', (e, on) => { runActive = !!on || !!current; return runActive; });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { allowClose = true; if (current) current.killNow(); app.quit(); });

function createWindow() {
  const wa = screen.getPrimaryDisplay().workAreaSize, small = wa.width < 1500 || wa.height < 900;
  const st = store.getSettings(), bg = (st.theme && /^#[0-9a-f]{6}$/i.test(st.theme.bg || '')) ? st.theme.bg : '#1d1d1d';
  const win = mainWin = new BrowserWindow({ width: Math.min(1440, wa.width), height: Math.min(900, wa.height), minWidth: 980, minHeight: 640, backgroundColor: bg, title: NAME, icon: ICON, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  Menu.setApplicationMenu(null); kitchen.applyPlatformMenu();   // macOS keeps a minimal menu bar (Cmd+C/V, Quit)
  win.once('ready-to-show', () => { if (small) win.maximize(); win.show(); });
  win.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools(); });
  // a program, not a web page: no navigating away, https links open in the normal browser, no new windows
  const own = (url) => url.startsWith(`app://${ID}/`);
  win.webContents.on('will-navigate', (e, url) => { if (own(url)) return; e.preventDefault(); if (/^https:/i.test(url)) shell.openExternal(url); });
  win.webContents.on('will-frame-navigate', (e) => { if (own(e.url) || e.url === 'about:blank') return; e.preventDefault(); if (/^https:/i.test(e.url)) shell.openExternal(e.url); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('did-finish-load', () => win.webContents.setVisualZoomLevelLimits(1, 1));
  win.on('focus', () => win.flashFrame(false));
  win.on('session-end', () => { allowClose = true; if (current) current.killNow(); });
  // if the interface itself crashes, the game must not keep running unattended
  win.webContents.on('render-process-gone', () => { if (current) current.stop('quit'); });
  // closing: the page decides (it asks "A test run is still in progress…" when needed), then calls closeNow()
  win.on('close', (e) => { if (allowClose || win.webContents.isCrashed()) return; e.preventDefault(); win.webContents.send('close-request', { runActive }); });
  win.loadFile(path.join(__dirname, 'loading.html')).catch(() => { }).then(() => win.loadURL(`app://${ID}/index.html`)).catch((err) => {
    dialog.showErrorBox(`${NAME} could not start`, String(err && err.message || err)); allowClose = true; app.quit();
  });
  // automated check used by the build script: render, take a screenshot, quit (COLANDER_SMOKE=<png path>)
  if (process.env.COLANDER_SMOKE) win.webContents.once('did-finish-load', () => setTimeout(async () => {
    if (!win.webContents.getURL().startsWith('app://')) return;
    const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.COLANDER_SMOKE, img.toPNG()); allowClose = true; app.quit();
  }, 3500));
}
// only what the page needs: clipboard for the console, local fonts for Customize Theme, fullscreen
function permissions() {
  // no network use: Chromium's spell checker would otherwise download dictionaries on Linux
  session.defaultSession.setSpellCheckerEnabled(false);
  try { session.defaultSession.setSpellCheckerDictionaryDownloadURL('https://127.0.0.1/'); } catch { }
  const ok = new Set(['clipboard-read', 'clipboard-sanitized-write', 'local-fonts', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(ok.has(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => ok.has(perm));
}

// ---------------- settings, last run, builds ----------------
const info = () => ({ name: NAME, version: VERSION, platform: process.platform, host: target.HOST, hostName: target.PLATFORM_NAME[target.HOST], packaged: app.isPackaged,
  exe: process.execPath, data: DATA, firstRun: store.firstRun(), documents: app.getPath('documents'),
  screens: screen.getAllDisplays().map((d, i) => ({ i, w: Math.round(d.size.width * (d.scaleFactor || 1)), h: Math.round(d.size.height * (d.scaleFactor || 1)), primary: d.id === screen.getPrimaryDisplay().id })) });
ipcMain.handle('boot', () => { const { vmSecret, openrouterSecret, ...settings } = store.getSettings(); return { settings: { ...settings, vmHasSecret: !!vmSecret, aiHasKey: !!openrouterSecret }, lastRun: store.getLastRun(), info: info(), ai: aiStatus() }; });
ipcMain.handle('setSettings', (e, patch) => { if (!patch || typeof patch !== 'object') return false; for (const k of ['vmSecret', 'vmHasSecret', 'openrouterSecret', 'aiHasKey']) delete patch[k]; store.setSettings(patch); if ('recent' in patch) registry(); return true; });
ipcMain.handle('setLastRun', (e, r) => store.setLastRun(r && typeof r === 'object' ? r : null));
ipcMain.handle('inspect', (e, p) => {
  p = String(p || '');
  const r = target.inspect(p);
  if (r.ok && r.project) r.projectInfo = engines.projectInfo(r);
  if (r.folder) { const c = target.candidates(p); return c.length ? { ok: false, folder: true, candidates: c.map(q => ({ path: q, ...target.inspect(q) })) } : { ok: false, why: `No program was found in the folder “${path.basename(p)}”. Drop the game's .exe, .app or Linux program itself.` }; }
  return r;
});

// ---------------- runs: compatibility layers, the launcher, live output ----------------
let current = null, layersCache = null, finalising = null;
async function layers(refresh) { if (refresh || !layersCache || Date.now() - layersCache.t > 60000) layersCache = { t: Date.now(), list: await compat.detect() }; return layersCache.list; }
ipcMain.handle('compatDetect', () => layers(true));
// the VM password is encrypted with the operating system's key store (DPAPI, Keychain, libsecret) before it is written to settings.json
ipcMain.handle('setVmSecret', (e, pw) => {
  pw = String(pw || '');
  if (!pw) { store.setSettings({ vmSecret: null }); return { ok: true }; }
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, why: 'This computer has no secure key store for the password, so Colander will not save it.' };
  store.setSettings({ vmSecret: safeStorage.encryptString(pw).toString('base64') }); return { ok: true };
});
function vmPassword() { const s = store.getSettings().vmSecret; if (!s) return ''; try { return safeStorage.decryptString(Buffer.from(s, 'base64')); } catch { return ''; } }
const send = (ev) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('run-event', ev); };

/** run:start - the page sends the setup; the build is inspected again here (the page is never trusted with paths to run) */
ipcMain.handle('runStart', async (e, cfg = {}) => {
  if (current) return { ok: false, why: 'A run is already going.' };
  const t = target.inspect(String(cfg.path || ''));
  if (!t.ok) return { ok: false, why: t.why || 'The build cannot be run.' };
  const st = store.getSettings(), mode = ['auto', 'native', 'compat'].includes(cfg.platformMode) ? cfg.platformMode : 'auto';
  if (t.project) {
    const r = projectLaunch(t, st, cfg.projectMode); if (!r.ok) return r;
    // the project is newer than the editor (or another major version): never open it, the editor could damage it
    const ev = await engines.versionOf(t.project, t.launch), cmp = engines.compare(t.project, engines.projectInfo(t).version, ev.version);
    if (cmp.level === 'block') return { ok: false, versionBlock: true, why: cmp.text };
    if (cmp.level === 'warn' && !cfg.versionOk) return { ok: false, versionWarn: true, why: cmp.text };
  }
  // a program that is already open: one-copy programs hand over to it and quit at once, and the test would hit the user's open work
  else if (!cfg.force && t.native && t.kind !== 'dmg') { const open = await runningCopies(t); if (open) return { ok: false, alreadyRunning: true, name: t.name, why: `${t.name} is already open.` }; }
  const list = await layers(false), p = compat.plan(t, mode, list, st.vm);
  if (!p.ok) return { ok: false, why: p.why, missing: p.missing || [], layers: list };
  const env = {}; for (const [k, v] of Object.entries(cfg.env || {})) if (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(k)) env[k] = String(v);
  const run = current = new Run({ target: t, plan: p, args: (cfg.args || []).map(String), env, cwd: cfg.cwd ? String(cfg.cwd) : '',
    durationMs: Number.isFinite(+cfg.durationMs) && +cfg.durationMs > 0 ? +cfg.durationMs : null, resumeFrom: Math.max(0, +cfg.resumeFrom || 0), vm: st.vm, vmPassword: p.how === 'virtualbox' ? vmPassword() : '',
    fuzz: cleanFuzz(cfg.fuzz), screen: Number.isInteger(cfg.screen) ? cfg.screen : -1, seed: (+cfg.seed >>> 0), seedText: String(cfg.seedText || '').slice(0, 64), skip: Math.max(0, Math.floor(+cfg.skip || 0)), hangMs: Math.min(300, Math.max(3, +cfg.hangSeconds || 10)) * 1000,
    capture: cleanCapture(cfg.capture), bundleRoot: bundleRoot(cfg.capture), preview: cfg.preview !== false, displays: displays(), ffmpeg: ffmpegPath(), macScale: screen.getPrimaryDisplay().scaleFactor || 1,
    options: cfg.options && typeof cfg.options === 'object' ? JSON.parse(JSON.stringify(cfg.options).slice(0, 20000) || 'null') : null,
    check: CHECKS[cfg.check] ? cfg.check : '', queue: cfg.queue && typeof cfg.queue === 'object' ? { n: +cfg.queue.n || 1, of: +cfg.queue.of || 1, id: String(cfg.queue.id || '').slice(0, 40) } : null,
    leak: { mbPerMin: Math.max(1, +(cfg.leak?.mbPerMin) || 10), minGrowth: Math.max(5, +(cfg.leak?.minGrowth) || 50) }, notify: cfg.notify !== false });
  finalising = null;
  runActive = true; stopKey(true);
  const wantsFrame = run.cfg.fuzz.on && st.overlay !== false, frameText = (paused) => paused ? 'Colander is paused — Ctrl+Alt+P to resume, Ctrl+Alt+S to quit'
    : process.platform === 'win32' && run.cfg.fuzz.onUser === 'stop' ? 'Colander is using your computer — move your mouse or press Ctrl+Alt+S to quit'
      : process.platform === 'win32' && run.cfg.fuzz.onUser === 'pause' ? 'Colander is using your computer — move your mouse to pause, Ctrl+Alt+S to quit' : 'Colander is using your computer — Ctrl+Alt+S to quit, Ctrl+Alt+P to pause';
  run.on('event', (ev) => {
    send(ev);
    if (ev.type === 'state' && ev.state === 'running' && wantsFrame) overlay.show(frameText(false));
    if (ev.type === 'paused') overlay.update(frameText(ev.paused), ev.paused);
    if (ev.type === 'state' && ev.state === 'stopping') overlay.hide();
    if (ev.type === 'end') { current = null; runActive = false; finalising = run.finalised; stopKey(false); overlay.hide(); }
    if (ev.type === 'bundle') { registry(); if (run.cfg.notify) notifyEnd(ev, run); }
  });
  run.start();
  return { ok: true, how: p.how, layer: p.layer ? { name: p.layer.name, path: p.layer.path } : null, native: t.native, engine: t.engine, project: t.project || '', headless: !!t.headless };
});
// Is this program already running? (by executable path on Linux/macOS, by file name on Windows)
function runningCopies(t) {
  const exe = t.launch || t.path, name = path.basename(exe);
  return new Promise((res) => {
    if (process.platform === 'win32') return execFile('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/FO', 'CSV', '/NH'], { windowsHide: true }, (e, out) => res(!e && out.toLowerCase().includes(`"${name.toLowerCase()}"`)));
    if (process.platform === 'linux') { for (const d of fs.readdirSync('/proc')) { if (!/^\d+$/.test(d)) continue; try { if (fs.readlinkSync(`/proc/${d}/exe`) === fs.realpathSync(exe)) return res(true); } catch { } } return res(false); }
    execFile('ps', ['-A', '-o', 'comm='], (e, out) => res(!e && out.split('\n').some(l => l.trim() === exe)));
  });
}
// Stop at once from anywhere, even while the game has the keyboard: Ctrl+Alt+S (Cmd+Alt+S on a Mac). Colander's own
// random input never holds two modifiers, so it can't press this by itself.
// The Shift variant too: the random input may be holding Shift at the moment the person presses the keys.
const STOP_KEYS = ['CommandOrControl+Alt+S', 'CommandOrControl+Alt+Shift+S'], PAUSE_KEYS = ['CommandOrControl+Alt+P', 'CommandOrControl+Alt+Shift+P'];
function stopKey(on) {
  // Ctrl+Alt+P: pause / resume (same rules: registered only during a run)
  for (const k of PAUSE_KEYS) try {
    if (on && !globalShortcut.isRegistered(k)) globalShortcut.register(k, () => { if (current) current.pause(!current.pausedAt); });
    if (!on) globalShortcut.unregister(k);
  } catch { }
  for (const k of STOP_KEYS) try {
    if (on && !globalShortcut.isRegistered(k) && !globalShortcut.register(k, () => { if (current) { send({ type: 'info', text: 'Ctrl+Alt+S: stopping the run.' }); current.stop('user'); } }) && k === STOP_KEYS[0])
      send({ type: 'warn', text: `${k.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl')} is used by another program, so it can't stop the run: use Stop Run or move the mouse.` });
    if (!on) globalShortcut.unregister(k);
  } catch { }
}
// When a run ends while Colander is in the background: a system notification and a flashing taskbar button
function notifyEnd(ev, run) {
  const st = store.getSettings(); if (!mainWin || mainWin.isDestroyed()) return;
  if (st.notifyPopup === false || mainWin.isFocused()) return;
  mainWin.flashFrame(true);
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: `Colander: ${run.cfg.target.name} - ${String(ev.summary?.result || run.lastResult || 'run finished')}`, body: run.lastSummary || 'The run is finished. Click to see the report.', icon: ICON, silent: true });
    n.on('click', () => { mainWin.show(); mainWin.focus(); }); n.show();
  } catch { }
}
// Unpackaged projects (opt-in): the engine binary from Preferences, the project, and the mode's flags
const PROJECT_FLAGS = {
  godot: { window: [], lowgpu: ['--rendering-driver', 'opengl3'], headless: ['--headless'] },
  unreal: { window: ['-ResX=1280', '-ResY=720'], lowgpu: ['-ResX=960', '-ResY=540', '-ExecCmds=sg.ResolutionQuality 50, sg.ShadowQuality 0, sg.PostProcessQuality 0, sg.TextureQuality 0, sg.EffectsQuality 0, sg.ViewDistanceQuality 0'], headless: ['-nullrhi', '-unattended'] },
};
function projectLaunch(t, st, mode) {
  const name = t.project === 'godot' ? 'Godot' : 'Unreal';
  if (!st.projects) return { ok: false, why: `This is a ${name} project. Running projects without exporting them is off: turn it on in Preferences › Projects, or export the game and drop the export.` };
  const engine = (st.engines || {})[t.project] || '';
  if (!engine || !fs.existsSync(engine)) return { ok: false, why: `Choose your ${name} ${t.project === 'godot' ? 'editor (the Godot executable)' : 'editor (UnrealEditor)'} in Preferences › Projects to run ${name} projects.` };
  mode = ['window', 'lowgpu', 'headless'].includes(mode) ? mode : 'window';
  t.launch = engine;
  t.projectArgs = t.project === 'godot' ? ['--path', t.path, ...PROJECT_FLAGS.godot[mode]] : [t.path, '-game', '-windowed', '-log', '-stdout', '-FullStdOutLogOutput', ...PROJECT_FLAGS.unreal[mode]];
  t.headless = mode === 'headless';
  return { ok: true };
}
// Is a virtual gamepad possible here? (shown in Preferences and next to the Gamepad option)
ipcMain.handle('padStatus', () => new Promise((res) => {
  if (process.platform === 'win32') return execFile('sc', ['query', 'ViGEmBus'], { windowsHide: true }, (e, out) => res(/RUNNING/.test(out || '') ? { ok: true, text: 'ViGEmBus is installed: the virtual Xbox 360 pad is ready.' } : { ok: false, text: 'ViGEmBus is not installed. Install it from github.com/nefarius/ViGEmBus/releases to send gamepad input.' }));
  if (process.platform === 'linux') {
    if (!compat.which(['python3'])) return res({ ok: false, text: 'The Linux virtual gamepad needs python3.' });
    return fs.access('/dev/uinput', fs.constants.W_OK, (e) => res(e ? { ok: false, text: e.code === 'ENOENT' ? 'There is no /dev/uinput (run: sudo modprobe uinput).' : 'Colander may not write to /dev/uinput: add a udev rule or join the "input" group (see the manual).' } : { ok: true, text: '/dev/uinput is writable: the virtual Xbox 360 pad is ready.' }));
  }
  res({ ok: false, text: 'macOS has no built-in way to make a virtual gamepad: gamepad actions are skipped.' });
}));
// Godot / Unreal editors installed on this computer, best match for the project's version first (cached: the scan reads many folders)
let engineScan = null;
ipcMain.handle('findEngines', (e, kind, want, fresh) => { kind = kind === 'unreal' ? 'unreal' : 'godot'; if (fresh) engineScan = null; return engines.find(kind, String(want || '')); });
// scan both engines (startup and Preferences): with versions, and whether the favourite is still there
ipcMain.handle('scanEngines', async (e, fresh) => {
  if (engineScan && !fresh) return engineScan;
  const st = store.getSettings(), out = {};
  for (const kind of ['godot', 'unreal']) {
    const list = engines.find(kind, ''), fav = (st.engines || {})[kind] || '';
    for (const c of list) if (!c.version) c.version = (await engines.versionOf(kind, c.path)).version;
    out[kind] = { list, favourite: fav, favouriteOk: !!fav && fs.existsSync(fav) };
  }
  return (engineScan = out);
});
// ---------------- Feedback: what a bug report needs (nothing is sent anywhere: the page copies or saves it) ----------------
const MAIN_ERRORS = [];
const keepError = (what, err) => { MAIN_ERRORS.push(`${new Date().toTimeString().slice(0, 8)} main ${what}: ${String(err?.stack || err).split('\n').slice(0, 3).join(' | ').slice(0, 400)}`); if (MAIN_ERRORS.length > 20) MAIN_ERRORS.shift(); };
process.on('uncaughtException', (e) => { keepError('error', e); console.error(e); });
process.on('unhandledRejection', (e) => { keepError('promise', e); console.error(e); });
ipcMain.handle('feedbackInfo', () => {
  const os = require('os'), st = store.getSettings(), gpu = (() => { try { return Object.entries(app.getGPUFeatureStatus()).filter(([, v]) => !/enabled/.test(v)).map(([k, v]) => `${k}=${v}`).join(', ') || 'all enabled'; } catch { return '?'; } })();
  return { os: `${os.type()} ${os.release()}${os.version ? ' (' + os.version() + ')' : ''} ${os.arch()}`, cpu: `${os.cpus()[0]?.model || '?'} ×${os.cpus().length}`, ram: `${Math.round(os.totalmem() / 2 ** 30)} GB`,
    electron: process.versions.electron, chrome: process.versions.chrome, gpu, ffmpeg: ffmpegPath() ? 'found' : 'missing', data: DATA, packaged: app.isPackaged,
    displays: screen.getAllDisplays().map(d => `${d.size.width}×${d.size.height}@${d.scaleFactor}`).join(', '), mcp: (() => { const m = mcp.status(); return m.enabled ? (m.connected ? 'on, Claude connected' : m.listening ? 'on, waiting' : 'on, ' + (m.error || 'not listening')) : 'off'; })(),
    engines: Object.entries(st.engines || {}).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'none', errors: [...MAIN_ERRORS] };
});
// what the user picked or dropped (program, .lnk, Epic launcher .url, the UE_5.x folder, anything inside it) -> the editor program
ipcMain.handle('resolveEditor', (e, kind, p) => {
  kind = kind === 'unreal' ? 'unreal' : 'godot'; p = String(p || '');
  if (process.platform === 'win32' && /\.lnk$/i.test(p)) { try { p = shell.readShortcutLink(p).target || p; } catch { } }
  return engines.editorFrom(kind, p);
});
// the slow way: look through every drive (each one found is sent to the page as it turns up)
let diskSearch = null;
ipcMain.handle('searchEngines', async (e, kind) => {
  kind = kind === 'unreal' ? 'unreal' : 'godot';
  if (diskSearch) return diskSearch;
  diskSearch = engines.searchDisks(kind, (c) => send({ type: 'engine-found', kind, ...c })).finally(() => { diskSearch = null; engineScan = null; });
  return diskSearch;
});
ipcMain.handle('engineVersion', async (e, kind, exe, projectVersion) => {
  kind = kind === 'unreal' ? 'unreal' : 'godot'; const v = await engines.versionOf(kind, String(exe || ''));
  return { ...v, compare: v.missing ? { level: 'missing', text: 'The chosen editor is no longer there (moved or deleted).' } : engines.compare(kind, String(projectVersion || ''), v.version) };
});
ipcMain.handle('setPreview', (e, on) => { if (current) current.setPreview(!!on); return true; });
// the screens in the same coordinates the input helpers use (Windows: real pixels; macOS: points), for the fullscreen check
function displays() {
  const scale = process.platform === 'win32' || process.platform === 'linux';
  return screen.getAllDisplays().map(d => { const f = scale ? d.scaleFactor || 1 : 1; return { x: Math.round(d.bounds.x * f), y: Math.round(d.bounds.y * f), w: Math.round(d.bounds.width * f), h: Math.round(d.bounds.height * f) }; });
}
// Run Bundles go to the folder chosen in Debug Options, else Documents\Colander Runs
function bundleRoot(c) { const d = c && typeof c.outDir === 'string' && c.outDir.trim() ? c.outDir.trim() : path.join(app.getPath('documents'), 'Colander Runs'); return path.resolve(d); }
function cleanCapture(c) {
  c = c && typeof c === 'object' ? c : {}; const b = (v, d) => typeof v === 'boolean' ? v : d;
  return { video: b(c.video, true), fps: [15, 24, 30, 60].includes(+c.fps) ? +c.fps : 30, logs: b(c.logs, true), screenshot: b(c.screenshot, true),
    telemetry: b(c.telemetry, false), telemetryEvery: Math.min(60, Math.max(1, Math.round(+c.telemetryEvery || 5))), stillEnds: b(c.stillEnds, false) };
}
// ffmpeg: bundled next to the program on Windows (resources/ffmpeg), else the system's
function ffmpegPath() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  for (const p of [path.join(process.resourcesPath || '', 'ffmpeg', exe), path.join(__dirname, '..', 'ffmpeg', exe)]) if (fs.existsSync(p)) return p;
  return compat.which(['ffmpeg']);
}
// the page's options are checked again here: the fuzzer gets only known values in their ranges
function cleanFuzz(f) {
  f = f && typeof f === 'object' ? f : {}; const b = (v, d) => typeof v === 'boolean' ? v : d, n = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d;
  return { on: b(f.on, false), keyboard: b(f.keyboard, true), mouse: b(f.mouse, true), gamepad: b(f.gamepad, false), rate: Math.round(n(f.rate, 1, 60, 10)),
    keys: ['game', 'all', 'custom'].includes(f.keys) ? f.keys : 'game', customKeys: String(f.customKeys || '').slice(0, 600), safeZone: b(f.safeZone, true),
    margin: Math.round(n(f.margin, 0, 200, 8)), blockSystemKeys: b(f.blockSystemKeys, true), allowEsc: b(f.allowEsc, false), onUser: ['stop', 'pause', 'ignore'].includes(f.onUser) ? f.onUser : 'stop' };
}
// ---------------- optional AI critique (OpenRouter key or Claude over MCP) ----------------
function aiKey() { const s = store.getSettings().openrouterSecret; if (!s) return ''; try { return safeStorage.decryptString(Buffer.from(s, 'base64')); } catch { return ''; } }
function aiStatus() {
  const st = store.getSettings(), ai = st.ai || {}, m = mcp.status ? safe(() => mcp.status(), {}) : {};
  const hasKey = !!st.openrouterSecret;
  return { hasKey, model: ai.model || 'openrouter/auto', provider: ai.provider || (hasKey ? 'openrouter' : 'claude'), mcp: m, ready: hasKey || !!m.connected };
}
function safe(fn, d) { try { return fn(); } catch { return d; } }
const aiChanged = () => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('run-event', { type: 'ai-status', ...aiStatus() }); };
ipcMain.handle('aiStatus', () => aiStatus());
ipcMain.handle('setAiKey', (e, key) => {
  key = String(key || '').trim();
  if (!key) { store.setSettings({ openrouterSecret: null }); aiChanged(); return { ok: true }; }
  if (!/^sk-or-[\w-]{10,}$/.test(key) && !/^[\w-]{20,}$/.test(key)) return { ok: false, why: 'That doesn’t look like an OpenRouter key (they start with sk-or-).' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, why: 'This computer has no secure key store, so Colander will not save the key.' };
  store.setSettings({ openrouterSecret: safeStorage.encryptString(key).toString('base64') }); aiChanged(); return { ok: true };
});
const OR_BASE = process.env.COLANDER_OPENROUTER_URL || 'https://openrouter.ai/api/v1';
ipcMain.handle('aiModels', async () => { try { return { ok: true, list: await critique.models({ key: aiKey(), fetch: net.fetch, base: OR_BASE }) }; } catch (e) { return { ok: false, why: 'Could not load the model list: ' + e.message }; } });
ipcMain.handle('mcpEnable', async (e, on) => { const r = await mcp.enable(!!on); aiChanged(); return r; });
/** aiCritique(dir): OpenRouter answers now; Claude (MCP) gets a request file and answers through submit_critique */
ipcMain.handle('aiCritique', async (e, dir) => {
  dir = String(dir || ''); if (!critique.isBundle(dir)) return { ok: false, why: 'That folder is not a Run Bundle.' };
  const a = aiStatus();
  if (a.provider === 'openrouter') {
    if (!a.hasKey) return { ok: false, why: 'Add an OpenRouter API key in Preferences › AI testing first.' };
    try { return { ok: true, critique: await critique.openRouter({ dir, ffmpeg: ffmpegPath(), key: aiKey(), model: a.model, fetch: net.fetch, base: OR_BASE }) }; }
    catch (err) { return { ok: false, why: err.message }; }
  }
  if (!a.mcp.connected) return { ok: false, why: 'Claude is not connected: switch on the Claude connection in Preferences › AI testing and start Claude Code with it.' };
  fs.writeFileSync(path.join(dir, 'ai-request.json'), JSON.stringify({ format: 'colander-critique-request', requestedAt: new Date().toISOString() }, null, 2));
  return { ok: true, pending: true };
});
ipcMain.handle('readCritique', (e, dir) => critique.isBundle(String(dir || '')) ? critique.readJson(path.join(String(dir), 'ai-critique.json')) : null);

// ---------------- Run Bundles: list and clean up inside Colander ----------------
const ASSETS = { video: /^(video(-\d+)?\.mp4|\.screen(-\d+)?\.mp4)$/i, screenshot: /^screenshot\.png$/i, logs: /^(run\.log|inputs\.csv|telemetry\.csv)$/i };
function folderSize(d) { let n = 0; try { for (const f of fs.readdirSync(d)) { try { const st = fs.statSync(path.join(d, f)); if (st.isFile()) n += st.size; } catch { } } } catch { } return n; }
ipcMain.handle('bundleList', (e, root) => {
  root = String(root || '') || bundleRoot(store.getSettings().opts?.capture || {});
  return mcp.listRuns(root, 200).map(r => { const dir = path.join(root, r.run), s = critique.readJson(path.join(dir, 'summary.json')) || {}; return { ...r, dir, size: folderSize(dir), durationMs: s.durationMs || 0, files: s.files || {} }; });
});
ipcMain.handle('bundleDelete', async (e, dir, what, permanent) => {
  dir = String(dir || '');
  if (!critique.isBundle(dir)) return { ok: false, why: 'That folder is not a Run Bundle, so Colander won’t delete it.' };
  if (current?.bundle && path.resolve(current.bundle.dir) === path.resolve(dir)) return { ok: false, why: 'This run is still going: stop it first.' };
  const gone = async (p) => { if (!permanent) { try { await shell.trashItem(p); return true; } catch { return false; } } fs.rmSync(p, { recursive: true, force: true }); return true; };
  if (what === 'all') return (await gone(dir)) ? { ok: true, removed: 'all' } : { ok: false, trashFailed: true, why: 'The Recycle Bin / Trash is not available for this folder.' };
  const re = ASSETS[what]; if (!re) return { ok: false, why: 'Unknown item.' };
  const files = fs.readdirSync(dir).filter(f => re.test(f)); if (!files.length) return { ok: false, why: 'Nothing of that kind is left in this Run Bundle.' };
  for (const f of files) if (!(await gone(path.join(dir, f)))) return { ok: false, trashFailed: true, why: 'The Recycle Bin / Trash is not available for these files.' };
  // summary.json keeps a note of what was removed, and its file list stays true
  const sf = path.join(dir, 'summary.json'), s = critique.readJson(sf);
  if (s) { for (const [k, f] of Object.entries(s.files || {})) if (!fs.existsSync(path.join(dir, f))) delete s.files[k]; (s.deleted = s.deleted || []).push({ what, files, at: new Date().toISOString(), to: permanent ? 'deleted' : 'trash' }); fs.writeFileSync(sf, JSON.stringify(s, null, 2)); }
  return { ok: true, removed: files, files: s?.files || null };
});

ipcMain.handle('runPause', (e, on) => current ? current.pause(!!on) : false);
ipcMain.handle('runStop', (e, reason) => { if (!current) return false; current.stop(['user', 'timeout', 'quit'].includes(reason) ? reason : 'user'); return true; });

// ---------------- native dialogs, files, links ----------------
ipcMain.handle('dialog', async (e, o = {}) => {
  const filters = (o.filters || []).map(f => ({ name: f.name || 'Files', extensions: (f.ext || []).map(x => String(x).replace(/^\*?\./, '')) }));
  if (o.mode === 'save') { const r = await dialog.showSaveDialog(mainWin, { title: o.title, defaultPath: o.defaultPath, filters }); return r.canceled ? null : r.filePath; }
  const props = o.mode === 'folder' ? ['openDirectory', 'createDirectory'] : ['openFile', ...(process.platform === 'darwin' ? ['treatPackageAsDirectory'] : [])];
  const r = await dialog.showOpenDialog(mainWin, { title: o.title, defaultPath: o.defaultPath, properties: props, filters: o.mode === 'folder' ? undefined : filters });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('saveText', async (e, name, text, filters = []) => {
  const r = await dialog.showSaveDialog(mainWin, { defaultPath: path.join(app.getPath('documents'), String(name)), filters: filters.map(f => ({ name: f.name, extensions: f.extensions })) });
  if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, String(text), 'utf8'); return r.filePath;
});
ipcMain.handle('readText', (e, p) => { p = String(p); try { if (!/\.(uitheme|json)$/i.test(p) || fs.statSync(p).size > 20e6) return null; return fs.readFileSync(p, 'utf8'); } catch { return null; } });
ipcMain.handle('setTitle', (e, t) => { if (mainWin) mainWin.setTitle(String(t)); });
ipcMain.handle('showItem', (e, p) => { p = String(p); if (fs.existsSync(p)) shell.showItemInFolder(p); else return 'missing'; });
ipcMain.handle('openFile', async (e, dir, name) => { const p = path.join(String(dir), path.basename(String(name))); if (!fs.existsSync(p)) return 'missing'; return shell.openPath(p); });
ipcMain.handle('openPath', async (e, p) => { p = String(p); if (!fs.existsSync(p)) { try { fs.mkdirSync(p, { recursive: true }); } catch { return 'missing'; } } return shell.openPath(p); });
ipcMain.handle('openExternal', (e, u) => { if (/^https:\/\//i.test(String(u))) shell.openExternal(String(u)); return true; });
ipcMain.handle('openDataDir', () => shell.openPath(DATA));
ipcMain.handle('openManual', () => { const c = [path.join(path.dirname(process.execPath), `${NAME} Manual.pdf`), path.join(process.resourcesPath || '', `${NAME} Manual.pdf`), path.join(__dirname, '..', 'docs', `${NAME} Manual.pdf`)].find(p => fs.existsSync(p)); return c ? shell.openPath(c) : 'not found'; });
ipcMain.handle('info', info);
ipcMain.handle('startupFiles', () => { const f = startupFiles; startupFiles = []; return f; });

// ---------------- OS integration (suite-core: Start Menu / Linux app menu, desktop shortcut, file types) ----------------
// Windows: .lnk files and HKCU keys as before; macOS: link to the .app, types declared in the bundle; Linux: .desktop + xdg-mime.
function ensureStartMenuShortcut() { kitchen.ensureLauncherEntry(); }
ipcMain.handle('desktopShortcut', (e, make) => kitchen.desktopShortcut(make));
// Colander has no project files; it only claims the suite's shared .uitheme (per user)
ipcMain.handle('registerThemeFiles', () => kitchen.associateFiles(true));
ipcMain.handle('firstRunDone', (e, patch) => store.setDesktop(patch && typeof patch === 'object' ? patch : {}));

// ---------------- the Kitchen hub registry ----------------
function registry() {
  try {
    const st = store.getSettings();
    kitchen.writeHubRegistry({ dataDir: DATA, fileTypes: ['.uitheme'], projectExt: null,
      recent: (st.recent || []).slice(0, 10).map(r => ({ path: r.path, name: r.name, time: Math.round((r.time || 0) / 1000) })),
      mcp: null, extra: { lastRun: !!store.getLastRun() } });
  } catch (e) { console.warn('hub registry:', e.message); }
}

// ---------------- one Colander window: a second launch sends its files to this one ----------------
if (!app.requestSingleInstanceLock()) app.quit();
else app.on('second-instance', (e, argv) => {
  if (!mainWin) return; if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus();
  const f = argFiles(argv); if (f.length) mainWin.webContents.send('open-paths', f);
});
app.whenReady().then(() => {
  serveApp(); permissions(); createWindow(); ensureStartMenuShortcut(); registry();
  mcp.setup(DATA, { root: () => bundleRoot(store.getSettings().opts?.capture || {}), ffmpeg: ffmpegPath, version: () => VERSION, changed: aiChanged,
    status: () => ({ app: 'Colander', version: VERSION, build: store.getSettings().build || null, running: !!current, check: current?.check || '' }),
    critique: (dir, c) => send({ type: 'critique', dir, critique: c }) });
});
app.on('before-quit', () => { overlay.hide(); if (current) current.killNow(); try { globalShortcut.unregisterAll(); } catch { } store.flush(); });
app.on('window-all-closed', () => { if (current) current.killNow(); store.flush(); app.quit(); });
