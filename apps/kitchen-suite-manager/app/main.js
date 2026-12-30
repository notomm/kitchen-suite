// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kitchen Suite Manager - desktop shell (Electron 33.4.11, like every Kitchen Suite program).
// Installs, updates, repairs and removes the programs, switches release channels, manages plug-ins, applies one theme
// to the whole suite, lists recent projects and backs up preferences. It is optional: every program can be downloaded,
// installed and updated on its own. Works offline with what it saw last.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, protocol, net, Tray, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const NAME = 'Kitchen Suite Manager', ID = 'kitchen-suite-manager';
const VERSION = require('./package.json').version;
const PAGE = path.join(__dirname);
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const core = require('./suite');   // packages/suite-core (bundled copy in a packaged build)
const kitchen = core.install({ electron: require('electron'), id: ID, name: NAME, version: VERSION, description: 'Install, update and manage the Kitchen Suite programs',
  categories: ['Utility', 'Development'], fileTypes: [{ ext: '.uitheme', progId: 'KitchenSuite.Theme', description: 'Kitchen Suite theme' }] });
const { paths, hub, plugins, updates, themes, zip, savefile, branding } = core;
const catalogMod = require('./core/catalog');
const installerMod = require('./core/installer');
const backupMod = require('./core/backup');

const fetchNet = (u, x) => net.fetch(u, x);
const HUB = () => paths.hubDir({ electronApp: app });
const DATA = () => kitchen.dataDir();
const SETTINGS_FILE = () => path.join(DATA(), 'settings.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, j) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(j, null, 2)); fs.renameSync(f + '.tmp', f); };

// ---- settings: the Manager's own (window, folder, tray) and the suite's (channels, update checks, theme) ----
const DEFAULTS = { installFolder: installerMod.defaultFolder(), tray: process.platform !== 'linux', backgroundCheck: true, openAtLogin: false };
const mySettings = () => ({ ...DEFAULTS, ...readJson(SETTINGS_FILE(), {}) });
const suiteSettings = () => readJson(path.join(HUB(), 'settings.json'), {});
function setSuite(patch) { const s = { ...suiteSettings(), ...patch }; writeJson(path.join(HUB(), 'settings.json'), s); return s; }

let CAT = null;
function cat() { if (!CAT) CAT = catalogMod.create({ cacheFile: path.join(DATA(), 'catalog.json'), fetchImpl: fetchNet, updates }); return CAT; }
let installer = null;
// The portable .zip has no installer that registers .wsk, .dfsr… with Windows, so the Manager does it (packages/suite-core/src/fileassoc).
const FT = core.fileAssociations, typesFor = (a, exe) => ({ id: a.id, name: a.name, target: exe, platform: process.platform, fileTypes: FT.types[a.id] || [], fileIconsDir: path.join(path.dirname(exe), 'resources', 'file-icons') });
const fileTypes = process.platform !== 'win32' ? null : { forget: (a, exe) => FT.forget(typesFor(a, exe)),
  ensure: async (a, exe) => (readJson(path.join(HUB(), 'filetypes-off.json'), {})[a.id] ? null : FT.ensure(typesFor(a, exe))) };
const inst = () => installer || (installer = installerMod.create({ hubDir: HUB(), tempDir: app.getPath('temp'), shell, fileTypes, download: (a, d, o) => updates.download(a, d, { fetchImpl: fetchNet, ...o }) }));
const KEY = updates.platformKey();

/** Until a channel is chosen, the Manager follows its own: a beta Manager offers betas (there may be no stable release yet). */
const DEFAULT_CHANNEL = core.updates.channelOfVersion(VERSION) || 'stable';
/** The channel for one program: its own choice, else the suite's, else the Manager's own channel. */
function channelOf(id) { const s = suiteSettings(); return (s.apps && s.apps[id] && s.apps[id].channel) || (s.updates && s.updates.channel) || DEFAULT_CHANNEL; }

/** Where a program is: what the Manager installed, else what the program wrote in the hub registry when it last ran. */
function installedEntries() {
  const reg = Object.fromEntries(hub.readAll({ electronApp: app }).map((e) => [e.id, e])), mine = inst().read(), out = {};
  for (const id of new Set([...Object.keys(reg), ...Object.keys(mine)])) {
    if (id === ID) continue;
    const r = reg[id], m = mine[id];
    const exe = (m && fs.existsSync(m.exe) && m.exe) || (r && r.exe && fs.existsSync(r.exe) && r.exe) || null;
    if (!exe) continue;   // removed by hand: no longer installed
    out[id] = { id, version: (r && m ? (updates.cmp(r.version, m.version) >= 0 ? r.version : m.version) : (r || m).version), exe, by: m && m.exe === exe ? 'manager' : 'self', path: m && m.exe === exe ? m.path : (r && r.folder), dataDir: r && r.dataDir, recent: (r && r.recent) || [], registry: r || null };
  }
  return out;
}

async function state({ force = false } = {}) {
  const c = await cat().load({ force }), installed = installedEntries(), s = mySettings(), suite = suiteSettings();
  const apps = c.apps.map((a) => {
    const ch = channelOf(a.id), i = installed[a.id] || null, latest = cat().latest(c, a, ch, KEY);
    return { ...a, icon: `assets/${a.id}.png`, channel: ch, ownChannel: !!(suite.apps && suite.apps[a.id] && suite.apps[a.id].channel), installed: i,
      latest: latest && { version: latest.version, channel: latest.channel, url: latest.url, size: latest.asset.size, notes: latest.notes },
      update: !!(i && latest && updates.cmp(latest.version, i.version) > 0) };
  });
  return { version: VERSION, key: KEY, platform: process.platform, online: c.online !== false, why: c.why || null, checked: c.at, apps, recipe: c.recipe || null, settings: s, selfUpdate: selfUpdate(c),
    suite: { channel: (suite.updates && suite.updates.channel) || DEFAULT_CHANNEL, check: !(suite.updates && suite.updates.check === false), theme: suite.theme || null } };
}

// ---- window ----
let win = null, tray = null, quitting = false;
function createWindow() {
  win = new BrowserWindow({ width: 1180, height: 760, minWidth: 900, minHeight: 600, backgroundColor: '#1d1d1d', title: NAME, show: false,
    icon: branding.iconPath(ID, 256) || undefined, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false } });
  Menu.setApplicationMenu(null); kitchen.applyPlatformMenu();
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  win.loadURL(`app://${ID}/index.html`);
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => { if (!quitting && tray && mySettings().tray) { e.preventDefault(); win.hide(); } });
}
function show() { if (!win) createWindow(); else { win.show(); win.focus(); } }
function setupTray() {
  const want = mySettings().tray;
  if (!want) { if (tray) { tray.destroy(); tray = null; } return; }
  if (tray) return;
  const img = nativeImage.createFromPath(branding.iconPath(ID, 256) || '').resize({ width: 18, height: 18 });
  tray = new Tray(img); tray.setToolTip(NAME);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: `Open ${NAME}`, click: show }, { label: 'Check for updates', click: () => backgroundCheck(true) }, { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }]));
  tray.on('click', show);
}
function setOpenAtLogin(on) {
  if (process.platform === 'linux') {   // freedesktop autostart entry
    const f = path.join(process.env.XDG_CONFIG_HOME || path.join(require('os').homedir(), '.config'), 'autostart', 'kitchen-suite-manager.desktop');
    if (!on) { fs.rmSync(f, { force: true }); return; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=${NAME}\nExec="${process.env.APPIMAGE || process.execPath}" --hidden\nX-GNOME-Autostart-enabled=true\n`);
  } else app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
}

// ---- background update checks (never more than one request per 30 minutes; nothing offline) ----
let bgTimer = null;
async function backgroundCheck(manual = false) {
  try {
    const s = await state({ force: manual }); const n = s.apps.filter((a) => a.update);
    if (tray) tray.setToolTip(n.length ? `${NAME}: ${n.length} update${n.length > 1 ? 's' : ''} available` : NAME);
    if (n.length && (manual || !win || !win.isVisible()) && Notification.isSupported()) new Notification({ title: 'Kitchen Suite updates', body: `${n.map((a) => `${a.name} ${a.latest.version}`).join(', ')}`, silent: true }).on('click', show).show();
    if (win) win.webContents.send('mgr:state-changed');
  } catch { /* offline */ }
}
function scheduleChecks() { clearInterval(bgTimer); if (mySettings().backgroundCheck) bgTimer = setInterval(backgroundCheck, 6 * 3600 * 1000); }

// ---- the page ----
app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url); if (u.host !== ID) return new Response('not found', { status: 404 });
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const shared = kitchen.serveUi(rel); if (shared) return shared;
    const file = path.normalize(path.join(PAGE, rel)); if (!file.startsWith(PAGE + path.sep)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow(); setupTray(); scheduleChecks();
  if (app.isPackaged) { kitchen.ensureLauncherEntry(); kitchen.writeHubRegistry({ dataDir: DATA(), fileTypes: ['.uitheme'], projectExt: null }); }
  if (mySettings().backgroundCheck) setTimeout(backgroundCheck, 4000);
});
app.on('second-instance', show);
app.on('activate', show);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (!tray) app.quit(); });

// ---- IPC (window.manager, see preload.js) ----
const H = (ch, fn) => ipcMain.handle(ch, (_e, ...a) => fn(...a));
const send = (ch, ...a) => { try { win && win.webContents.send(ch, ...a); } catch { /* closed */ } };
const appById = async (id) => (await cat().load()).apps.find((a) => a.id === id);

H('mgr:state', (o) => state(o || {}));
H('mgr:settings', (patch) => {
  if (patch && typeof patch === 'object') {
    writeJson(SETTINGS_FILE(), { ...readJson(SETTINGS_FILE(), {}), ...patch });
    if ('tray' in patch) setupTray(); if ('openAtLogin' in patch) setOpenAtLogin(patch.openAtLogin); if ('backgroundCheck' in patch) scheduleChecks();
  }
  return mySettings();
});
H('mgr:chooseFolder', async () => { const r = await dialog.showOpenDialog(win, { title: 'Install Kitchen Suite programs in…', defaultPath: mySettings().installFolder, properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
H('mgr:setChannel', (id, ch) => {
  const s = suiteSettings();
  if (!id) setSuite({ updates: { ...(s.updates || {}), channel: ch } });
  else { const apps = { ...(s.apps || {}) }; if (!ch) delete apps[id]; else apps[id] = { ...(apps[id] || {}), channel: ch }; setSuite({ apps }); }
  return true;
});
H('mgr:setSuiteChecks', (on) => { const s = suiteSettings(); setSuite({ updates: { ...(s.updates || {}), check: !!on } }); return true; });
H('mgr:diskUsage', async (id) => { const e = installedEntries()[id]; return e ? installerMod.diskUsage(e.by === 'manager' ? e.path : (process.platform === 'darwin' ? e.exe : path.dirname(e.exe))) : 0; });
/** A newer Manager in the suite's channel, or null. Programs are installed by the newest Manager only: older ones can pick files a newer release no longer has. */
function selfUpdate(c) {
  const ch = (suiteSettings().updates && suiteSettings().updates.channel) || DEFAULT_CHANNEL;
  const r = updates.pick(c.releases || [], { name: NAME, version: VERSION, channel: ch, key: KEY, appImage: KEY.startsWith('linux') });
  return r ? { version: r.version } : null;
}
H('mgr:install', async (id, { repair = false } = {}) => {
  try {
    const a = await appById(id), c = await cat().load(), cur = installedEntries()[id];
    const mine = selfUpdate(c); if (mine) return { ok: false, selfUpdate: mine, why: `Update the Kitchen Suite Manager to ${mine.version} first.` };
    const rel = repair && cur ? cat().exact(c, a, cur.version, KEY) : cat().latest(c, a, channelOf(id), KEY);
    if (!rel) return { ok: false, why: c.online === false ? 'Offline, and no download is known for this program yet.' : `No ${channelOf(id)} release of ${a.name} for this computer yet.` };
    const folder = cur && cur.by === 'manager' ? path.dirname(cur.path) : mySettings().installFolder;
    const r = await inst().install(a, rel, folder, (p, phase) => send('mgr:progress', { id, p, phase }));
    return { ok: true, version: r.version };
  } catch (e) { return { ok: false, why: e.message }; }
});
H('mgr:uninstall', async (id) => { try { const a = await appById(id); return await inst().uninstall(a, installedEntries()[id]); } catch (e) { return { ok: false, why: e.message }; } });
H('mgr:verify', (id) => inst().verify(installedEntries()[id]));
H('mgr:launch', (id, file) => {
  const e = installedEntries()[id]; if (!e) return { ok: false, why: 'not installed' };
  const args = file ? [file] : [];
  if (process.platform === 'darwin') spawn('open', ['-a', e.exe, ...args], { detached: true, stdio: 'ignore' }).unref();
  else spawn(e.exe, args, { detached: true, stdio: 'ignore', cwd: path.dirname(e.exe) }).unref();
  return { ok: true };
});
H('mgr:showFolder', (id) => { const e = installedEntries()[id]; if (e) shell.showItemInFolder(e.exe); return !!e; });
H('mgr:openRelease', (url) => { if (/^https:\/\/github\.com\/notomm\/kitchen-suite\//.test(String(url))) shell.openExternal(url); });

// ---- plug-ins of every program (same store as each program's Preferences ▸ Plug-ins) ----
const pluginOpts = (id) => {
  const e = installedEntries()[id], a = catalogMod.BUILTIN.find((x) => x.id === id);
  const dir = path.join((e && e.dataDir) || paths.dataDir(a ? a.name : id, { electronApp: app }), 'plugins');
  return { dir, layout: id === 'pan' ? 'flat' : 'folder', app: id, stateFile: path.join(path.dirname(dir), 'plugins.json') };
};
H('mgr:plugins:list', (id) => { try { return plugins.list(pluginOpts(id)); } catch { return []; } });
H('mgr:plugins:setEnabled', (id, pid, on) => plugins.setEnabled(pluginOpts(id), pid, on));
H('mgr:plugins:remove', (id, pid) => plugins.remove(pluginOpts(id), pid));
H('mgr:plugins:openFolder', (id) => { const d = pluginOpts(id).dir; fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
H('mgr:plugins:installFile', async (id) => {
  const r = await dialog.showOpenDialog(win, { title: 'Install a plug-in', properties: ['openFile'], filters: [{ name: 'Plug-in (.zip, .js)', extensions: ['zip', 'js', 'mjs'] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  try { const m = plugins.installSource(pluginOpts(id), plugins.readSource(r.filePaths[0], id)); return { ok: true, id: m.id, name: m.name }; } catch (e) { return { ok: false, why: e.message }; }
});
let REG = null;
H('mgr:plugins:official', async () => { REG = await plugins.official({ app: null, fetchImpl: fetchNet }); return REG; });
H('mgr:plugins:installOfficial', async (pid) => {
  const entry = (REG && REG.plugins || []).find((p) => p.id === pid); if (!entry) return { ok: false, why: 'Refresh the list first.' };
  try { const m = await plugins.installOfficial(pluginOpts(entry.app), entry, fetchNet); return { ok: true, id: m.id, name: m.name }; } catch (e) { return { ok: false, why: e.message }; }
});

// ---- themes ----
H('mgr:themes:presets', () => themes.presets(ID));
H('mgr:themes:apply', (t) => { const r = themes.writeSuiteTheme({ hubDir: HUB() }, t.uitheme ? { name: t.name || t.uitheme.name, uitheme: t.uitheme } : { name: t.name }); return r; });
H('mgr:themes:export', async (theme) => {
  const r = await dialog.showSaveDialog(win, { title: 'Export theme', defaultPath: `${(theme.name || 'theme').replace(/[^\w\- ]+/g, '')}.uitheme`, filters: [{ name: 'Kitchen Suite theme', extensions: ['uitheme'] }] });
  if (r.canceled || !r.filePath) return null; fs.writeFileSync(r.filePath, JSON.stringify(theme, null, 1)); return r.filePath;
});
H('mgr:themes:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Import a theme', properties: ['openFile'], filters: [{ name: 'Kitchen Suite theme', extensions: ['uitheme', 'json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try { const m = await themes.load(); return { ok: true, theme: m.validate(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))) }; } catch (e) { return { ok: false, why: e.message }; }
});

// ---- recent projects of every program ----
H('mgr:recent', async () => {
  const out = [];
  for (const e of Object.values(installedEntries())) for (const r of e.recent || []) {
    const p = r.path; if (!p || !fs.existsSync(p)) continue;
    let st; try { st = fs.statSync(p); } catch { continue; }
    const item = { app: e.id, path: p, name: r.name || path.basename(p), time: st.mtimeMs, size: st.size, preview: null, title: null };
    if (st.size < 512 * 1024 * 1024) try {
      const buf = fs.readFileSync(p);
      if (savefile.isPackage(buf)) { const u = savefile.unpack(buf); item.title = u.manifest.title || null; if (u.preview) item.preview = `data:image/${u.manifest.preview.path.endsWith('.png') ? 'png' : 'jpeg'};base64,${u.preview.toString('base64')}`; }
    } catch { /* an older project file without preview */ }
    out.push(item);
  }
  return out.sort((a, b) => b.time - a.time).slice(0, 60);
});
H('mgr:showFile', (p) => shell.showItemInFolder(String(p)));

// ---- backup / restore ----
const dataDirs = () => { const out = {}; for (const a of catalogMod.BUILTIN) { const e = installedEntries()[a.id]; out[a.id] = (e && e.dataDir) || paths.dataDir(a.name, { electronApp: app }); } out[ID] = DATA(); return out; };
H('mgr:backup', async () => {
  const r = await dialog.showSaveDialog(win, { title: 'Back up preferences', defaultPath: `Kitchen Suite preferences ${new Date().toISOString().slice(0, 10)}.kitchen-backup`, filters: [{ name: 'Kitchen Suite backup', extensions: ['kitchen-backup'] }] });
  if (r.canceled || !r.filePath) return null;
  const b = backupMod.backup({ hubDir: HUB(), dataDirs: dataDirs(), zip, version: VERSION }); fs.writeFileSync(r.filePath, b.data); return { path: r.filePath, count: b.count };
});
H('mgr:restorePick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Restore preferences', properties: ['openFile'], filters: [{ name: 'Kitchen Suite backup', extensions: ['kitchen-backup', 'zip'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try { const { manifest } = backupMod.inspect(fs.readFileSync(r.filePaths[0]), zip); return { ok: true, file: r.filePaths[0], made: manifest.made, by: manifest.by, files: manifest.files }; } catch (e) { return { ok: false, why: e.message }; }
});
H('mgr:restore', (file) => { try { return { ok: true, count: backupMod.restore(fs.readFileSync(file), { hubDir: HUB(), dataDirs: dataDirs(), zip }) }; } catch (e) { return { ok: false, why: e.message }; } });
H('mgr:openExternal', (u) => { if (/^https:\/\//.test(String(u))) shell.openExternal(String(u)); });
