// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// install(): wires suite-core into an app's Electron main process in one call.
//
//   const kitchen = require('./suite').install({
//     electron: require('electron'),            // { app, ipcMain, shell, Menu }
//     id: 'pan', name: 'Pan', version: VERSION,
//     description: 'Sound effects, voices, music and mixing for games',
//     fileTypes: [{ ext: '.pan', progId: 'Pan.Project', description: 'Pan project' }],
//     onOpenFiles: (files) => { ... },          // macOS Finder "Open with" / double-click (Windows and Linux use argv)
//   });
//
// It gives the app one object with the cross-platform calls (shortcuts, associations, hub registry, Blender,
// Kitchen Packages, the macOS menu) and registers `kitchen:*` IPC handlers the page can reach through the
// `window.kitchen` bridge (see preload-bridge.js).
'use strict';
const fs = require('fs');
const path = require('path');
const platform = require('./platform');
const paths = require('./paths');
const shortcuts = require('./shortcuts');
const fileAssociations = require('./fileassoc');
const hub = require('./hub');
const blender = require('./blender');
const savefile = require('./savefile');
const branding = require('./branding');
const plugins = require('./plugins');
const claudeDesktop = require('./claude-desktop');
const updates = require('./updates');
const themes = require('./themes');
const i18n = require('./i18n');
const exportjob = require('./exportjob');
const { pathToFileURL } = require('url');
const osm = require('os');

/** packages/suite-core/ui: the shared interface kit every page loads from /kitchen-ui/. */
const UI_DIR = path.join(__dirname, '..', 'ui');
const REPO = 'notomm/kitchen-suite';

function install(o) {
  const { app, ipcMain, shell, Menu, net, dialog, BrowserWindow } = o.electron || require('electron');
  if (!o.id || !o.name) throw new Error('suite-core install() needs id and name.');
  const id = o.id, name = o.name, version = o.version || app.getVersion();
  const appUserModelId = o.appUserModelId || branding.appUserModelId(id);
  // PCs with two GPUs (a CPU with built-in graphics plus a graphics card): Windows gives an app the power-saving one
  // unless told otherwise, and then WebGL, the viewport and the path tracer all run on the integrated chip. Ask for the
  // fast one before the GPU process starts.
  if (!o.lowPowerGpu && !process.env.KITCHEN_LOW_POWER_GPU) app.commandLine.appendSwitch('force_high_performance_gpu');
  // started by another tool to export a project (docs/EXPORT_JOBS.md): hidden windows, own profile, kitchen:job:* IPC
  const exportJob = o.exportJobs === false ? null : exportjob.setup({ app, ipcMain, id, version });
  const P = () => paths.all(name, { electronApp: app });
  const sc = () => ({
    id, name, description: o.description || name, appUserModelId, shell,
    desktopDir: app.getPath('desktop'), launcherDir: paths.launcherEntriesDir({ electronApp: app }),
    categories: o.categories, icon: branding.iconPath(id, 256),
  });

  // ---- macOS: files opened from Finder arrive as events, not as command-line arguments ----
  const pendingOpen = [];
  app.on('open-file', (e, file) => {
    e.preventDefault();
    if (o.onOpenFiles && app.isReady()) o.onOpenFiles([file]); else pendingOpen.push(file);
  });
  const takePendingOpen = () => pendingOpen.splice(0);
  if (o.onOpenFiles) app.whenReady().then(() => { if (pendingOpen.length) setTimeout(() => o.onOpenFiles(takePendingOpen()), 0); });

  // Strings the main process shows itself (file dialogs, the macOS menu): same files and fallback as the pages.
  const hubDir = () => paths.hubDir({ electronApp: app });
  const offFile = () => path.join(hubDir(), 'filetypes-off.json'), readOff = () => { try { return JSON.parse(fs.readFileSync(offFile(), 'utf8')) || {}; } catch { return {}; } };
  let L = null;
  const tr = (key, vars = {}) => {
    if (!L) { try { L = i18n.strings({ hubDir: hubDir(), id }); } catch { L = { en: {}, tr: {} }; } }
    const [ns, k] = key.includes(':') ? key.split(':') : ['common', key];
    let s = (L.tr[ns] && L.tr[ns][k]) || (L.en[ns] && L.en[ns][k]) || k;
    return String(s).replace(/\{(\w+)\}/g, (m, v) => (v in vars ? String(vars[v]) : m));
  };

  const api = {
    id, name, version, appUserModelId,
    /** The export job this run was started for (docs/EXPORT_JOBS.md), or null. Skip the single-instance lock, MCP and
     *  start-up questions when it is set. */
    exportJob,
    /** Translate a key ("menu.edit" or "<app>:key") in the program's language. */
    t: tr,
    /** The language this program shows: { locale, dir, native, missing }. */
    language: () => { const s = i18n.strings({ hubDir: hubDir(), id }); return { locale: s.locale, dir: s.dir, native: s.native, missing: s.missing }; },
    platform: platform.current(),
    paths: P,
    dataDir: () => paths.dataDir(name, { electronApp: app }),
    launchTarget: () => platform.launchTarget(),
    installFolder: () => platform.installFolder(),
    takePendingOpen,

    /** Start Menu shortcut (Windows) / app-menu entry (Linux). Only for the packaged app, refreshed every start. */
    ensureLauncherEntry() {
      if (!app.isPackaged || process.platform === 'darwin') return { ok: true, skipped: true };
      setTimeout(() => api.ensureFileTypes(), 3000);   // after the window is up: it only reads the registry unless something is missing
      try { return shortcuts.ensureLauncherEntry({ ...sc(), mimeTypes: (o.fileTypes || []).map(fileAssociations.mimeOf) }); }
      catch (e) { console.warn(`[${id}] launcher entry:`, e.message); return { ok: false, why: e.message }; }
    },

    /** make === undefined/false → report; true → create; 'remove' → delete. Same reply shape the apps used before. */
    desktopShortcut(make) {
      try {
        if (make === 'remove') return shortcuts.removeDesktopShortcut(sc());
        if (!make) return shortcuts.hasDesktopShortcut(sc());
        if (!app.isPackaged) return { ok: false, why: `Only the installed ${name} makes shortcuts, not the development version.` };
        return shortcuts.createDesktopShortcut(sc());
      } catch (e) { return { ok: false, why: e.message }; }
    },

    /** Register (on = true) or unregister the app's file types for the current user. */
    associateFiles(on = true, types = o.fileTypes) {
      if (!app.isPackaged && process.platform !== 'darwin') return Promise.resolve({ ok: false, why: `Only the installed ${name} can register its file types.` });
      try { const s = readOff(); if (on) delete s[id]; else s[id] = true; fs.mkdirSync(hubDir(), { recursive: true }); fs.writeFileSync(offFile(), JSON.stringify(s)); } catch { /* only a preference */ }
      return fileAssociations.associate({ id, name, fileTypes: types || [], on, platform: process.platform, ...(process.platform === 'linux' ? sc() : {}) });
    },

    /** Every start: registers the file types when nothing opens them (the Manager and the portable .zip have no installer that
     *  does it, and a moved program leaves a dead path). Respects "Remove" in Preferences and other programs' choices. */
    ensureFileTypes() {
      if (!app.isPackaged || exportJob || readOff()[id]) return Promise.resolve({ ok: true, skipped: true });
      return fileAssociations.ensure({ id, name, fileTypes: o.fileTypes || [], platform: process.platform, ...(process.platform === 'linux' ? sc() : {}) });
    },

    /** Writes <appData>/Kitchen/apps/<id>.json for the hub. Pass what only the app knows (recent files, mcp, extras). */
    writeHubRegistry(fields = {}) {
      if (exportJob) return null;   // a job has a throw-away data folder: the entry of the real program stays
      try {
        const manualName = `${name} Manual.pdf`;
        const manual = [path.join(platform.installFolder(), manualName), path.join(process.resourcesPath || '', 'docs', manualName)].find((p) => fs.existsSync(p)) || null;
        return hub.writeEntry(hub.makeEntry({
          id, name, version, accent: branding.accent(id), dataDir: api.dataDir(), manual,
          icon: branding.iconPath(id, 256), fileTypes: (o.fileTypes || []).map((t) => t.ext), ...fields,
        }), { electronApp: app });
      } catch (e) { console.warn(`[${id}] hub registry:`, e.message); return null; }
    },

    findBlender: (remembered) => blender.find({ remembered }),
    blenderCandidates: () => blender.candidates(),
    blenderPickerFilters: () => blender.pickerFilters(),

    /**
     * The apps hide Electron's menu bar on Windows and Linux (they draw their own). On macOS the menu bar
     * always exists and without Edit items Cmd+C / Cmd+V stop working in text fields, so we put back a
     * minimal one: the app menu (About, Hide, Quit), Edit (cut/copy/paste/select all; undo stays with the
     * app's own history) and Window.
     */
    applyPlatformMenu() {
      if (process.platform !== 'darwin' || !Menu) return;
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { role: 'appMenu' },
        { label: tr('menu.edit'), submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
        { role: 'windowMenu' },
      ]));
    },

    savefile,

    /** Folder of the shared interface kit (also handed to Pan's Python engine). */
    uiDir: UI_DIR,
    /** For the app's protocol handler: a Response for /kitchen-ui/<file>, or null when the path is not ours. */
    serveUi(rel) {
      const m = /^\/?kitchen-ui\/(.+)$/.exec(String(rel || '')); if (!m) return null;
      const file = path.normalize(path.join(UI_DIR, m[1]));
      if (!file.startsWith(UI_DIR + path.sep) || !fs.existsSync(file)) return new Response('not found', { status: 404 });
      return (net || require('electron').net).fetch(pathToFileURL(file).toString());
    },
    /** For apps whose own loader has no plug-in route yet (Colander): serves <Data>/plugins/<rel>. */
    servePlugin(rel) {
      const dir = pluginOpts().dir, file = path.normalize(path.join(dir, decodeURIComponent(rel)));
      if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) return new Response('not found', { status: 404 });
      return (net || require('electron').net).fetch(pathToFileURL(file).toString()).then((r) => new Response(r.body, { status: r.status, headers: { 'content-type': /\.m?js$/.test(file) ? 'text/javascript' : (r.headers.get('content-type') || 'application/octet-stream') } }));
    },
  };
  function pluginOpts() {
    const p = o.plugins || {};
    const dir = p.dir || path.join(api.dataDir(), 'plugins');
    return { dir, layout: p.layout || 'folder', app: id, stateFile: p.stateFile || path.join(path.dirname(dir), 'plugins.json') };
  }

  // ---- IPC for the page (window.kitchen, see preload-bridge.js) ----
  if (ipcMain && o.ipc !== false) {
    const H = (ch, fn) => { try { ipcMain.removeHandler(ch); } catch { /* first time */ } ipcMain.handle(ch, (_e, ...a) => fn(...a)); };
    H('kitchen:info', () => ({ id, name, version, platform: api.platform, arch: process.arch, packaged: app.isPackaged, paths: P(), launchTarget: api.launchTarget(),
      osRelease: osm.release(), osVersion: typeof osm.version === 'function' ? osm.version() : '', electron: process.versions.electron, repo: REPO }));
    // Bug reports: only this repository's "new issue" page may be opened from here.
    H('kitchen:openIssue', (url) => {
      if (!String(url).startsWith(`https://github.com/${REPO}/issues/new`)) return { ok: false, why: 'Not a Kitchen Suite issue link.' };
      return shell.openExternal(String(url)).then(() => ({ ok: true }), (e) => ({ ok: false, why: e.message }));
    });
    H('kitchen:openRepo', (sub = '') => shell.openExternal(`https://github.com/${REPO}/${String(sub).replace(/^\/+/, '')}`));
    // Claude Desktop: the extension file is opened with it. Without Claude Desktop, the file is shown in its folder.
    H('kitchen:claude:desktop', async () => {
      try {
        const file = claudeDesktop.pack(path.join(paths.hubDir({ electronApp: app }), 'claude')), why = process.platform === 'linux' ? 'no Claude Desktop on Linux' : await shell.openPath(file);
        if (why) { shell.showItemInFolder(file); return { ok: false, file, why }; } return { ok: true, file };
      } catch (e) { return { ok: false, why: e.message }; }
    });
    // Plug-ins (external, not bundled): install / remove / official list. Each app keeps its own on/off state.
    const win = () => (BrowserWindow && BrowserWindow.getFocusedWindow()) || undefined;
    H('kitchen:plugins:install', async (mode = 'file') => {
      try {
        const r = await dialog.showOpenDialog(win(), mode === 'folder'
          ? { title: tr('plugins.install_folder_title', { app: name }), properties: ['openDirectory'] }
          : { title: tr('plugins.install_file_title', { app: name }), properties: ['openFile'], filters: [{ name: tr('plugins.file_filter'), extensions: ['zip', 'js', 'mjs'] }] });
        if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
        const meta = plugins.installSource(pluginOpts(), plugins.readSource(r.filePaths[0], id));
        return { ok: true, id: meta.id, name: meta.name };
      } catch (e) { return { ok: false, why: e.message }; }
    });
    H('kitchen:plugins:remove', (pid) => plugins.remove(pluginOpts(), pid));
    H('kitchen:plugins:openFolder', () => { const d = pluginOpts().dir; fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });
    H('kitchen:plugins:list', () => plugins.list(pluginOpts()));
    H('kitchen:plugins:setEnabled', (pid, on) => plugins.setEnabled(pluginOpts(), pid, on));
    let reg = null;
    H('kitchen:plugins:official', async () => { reg = await plugins.official({ app: id, fetchImpl: (u, x) => (net || require('electron').net).fetch(u, x) }); return reg; });
    H('kitchen:plugins:installOfficial', async (pid) => {
      try {
        const entry = (reg && reg.plugins || []).find((p) => p.id === pid);
        if (!entry) return { ok: false, why: 'Refresh the official list first.' };
        const meta = await plugins.installOfficial(pluginOpts(), entry, (u, x) => (net || require('electron').net).fetch(u, x));
        return { ok: true, id: meta.id, name: meta.name };
      } catch (e) { return { ok: false, why: e.message }; }
    });
    // ---- updates (Godot-style: the program checks GitHub Releases itself; the Manager is never required) ----
    const fetchNet = (u, x) => (net || require('electron').net).fetch(u, x);
    const U = () => ({ id, name, version, dataDir: api.dataDir(), hubDir: paths.hubDir({ electronApp: app }), fetchImpl: fetchNet });
    let offered = null;
    H('kitchen:updates:check', async (force) => {
      if (!app.isPackaged && !force && !process.env.KITCHEN_UPDATE_TEST) return { status: 'disabled', why: 'development version' };
      const r = await updates.check({ ...U(), force: !!force }); if (r.status === 'available') offered = r; return r;
    });
    H('kitchen:updates:settings', (patch) => { if (patch && typeof patch === 'object') updates.setOwn(api.dataDir(), patch); return updates.settings(U()); });
    H('kitchen:updates:skip', (v) => { updates.skip(api.dataDir(), v || (offered && offered.version)); return { ok: true }; });
    H('kitchen:updates:open', () => shell.openExternal((offered && offered.url) || `https://github.com/${REPO}/releases`));
    H('kitchen:updates:install', async () => {
      if (!offered) return { ok: false, why: 'Check for updates first.' };
      const w = win() || (BrowserWindow && BrowserWindow.getAllWindows()[0]);
      const send = (p) => { try { w && w.webContents.send('kitchen:updates:progress', p); } catch { /* window closed */ } };
      try {
        const dest = path.join(app.getPath('temp'), 'kitchen-suite-updates', offered.asset.name);
        await updates.download(offered.asset, dest, { fetchImpl: fetchNet, onProgress: send });
        const n = offered.asset.name;
        if (process.platform === 'win32' && n.endsWith('-setup.exe')) {
          // the per-user installer replaces this version; it starts the program again when it finishes
          require('child_process').spawn(dest, ['--updated'], { detached: true, stdio: 'ignore' }).unref();
          setTimeout(() => app.quit(), 400); return { ok: true, how: 'installer' };
        }
        if (process.platform === 'linux' && n.endsWith('.AppImage') && process.env.APPIMAGE) {
          // an AppImage updates by swapping the file and starting the new one
          const target = process.env.APPIMAGE; fs.chmodSync(dest, 0o755); fs.copyFileSync(dest, target + '.new'); fs.renameSync(target + '.new', target);
          require('child_process').spawn(target, [], { detached: true, stdio: 'ignore' }).unref();
          setTimeout(() => app.quit(), 400); return { ok: true, how: 'appimage' };
        }
        // .dmg, .deb, .zip: open it with the system (Finder mounts the disk image, the software centre installs the .deb)
        const err = await shell.openPath(dest); if (err) throw new Error(err);
        shell.showItemInFolder(dest); return { ok: true, how: 'opened', path: dest };
      } catch (e) { return { ok: false, why: e.message, url: offered.url }; }
    });
    // ---- themes (one format for the whole suite; the Manager can apply one theme to every program) ----
    H('kitchen:themes:presets', () => themes.presets(id));
    H('kitchen:themes:suite', () => themes.suiteTheme({ hubDir: paths.hubDir({ electronApp: app }), id }));
    // recent files for the Manager's Recent projects (the programs that don't pass them to writeHubRegistry report them here)
    H('kitchen:hub:recent', (list) => {
      if (exportJob) return { ok: false, why: 'an export job' };
      try {
        const f = path.join(hub.registryDir({ electronApp: app }), `${id}.json`); if (!fs.existsSync(f)) return { ok: false, why: 'not registered (development version)' };
        const e = JSON.parse(fs.readFileSync(f, 'utf8'));
        e.recent = (Array.isArray(list) ? list : []).slice(0, 10).map((r) => (typeof r === 'string' ? { path: r } : { path: String(r.path || ''), name: r.name ? String(r.name) : undefined, time: r.time })).filter((r) => r.path);
        hub.writeEntry({ ...e, updated: new Date().toISOString() }, { electronApp: app }); return { ok: true };
      } catch (e) { return { ok: false, why: e.message }; }
    });
    // ---- languages (one choice for the suite or per program; packs shared in <appData>/Kitchen/languages) ----
    const fetchAny = (u, x) => (net || require('electron').net).fetch(u, x);
    H('kitchen:i18n:strings', () => i18n.strings({ hubDir: hubDir(), id }));
    H('kitchen:i18n:manual', (appId) => i18n.manual({ hubDir: hubDir(), id: appId || id }));
    H('kitchen:i18n:state', () => {
      const c = i18n.chosen({ hubDir: hubDir(), id }), sys = i18n.match(app.getLocale && app.getLocale());
      return { ...c, system: sys, locales: i18n.locales(), installed: i18n.installed({ hubDir: hubDir() }), inUse: i18n.inUse({ hubDir: hubDir() }), app: id };
    });
    H('kitchen:i18n:available', (force) => i18n.available({ hubDir: hubDir(), fetchImpl: fetchAny, force: !!force }));
    H('kitchen:i18n:install', async (locale) => {
      const w = win() || (BrowserWindow && BrowserWindow.getAllWindows()[0]);
      try { return await i18n.install({ hubDir: hubDir(), locale, fetchImpl: fetchAny, onProgress: (p) => { try { w && w.webContents.send('kitchen:i18n:progress', { locale, p }); } catch { /* closed */ } } }); }
      catch (e) { return { ok: false, why: e.message }; }
    });
    H('kitchen:i18n:installFile', async () => {
      const r = await dialog.showOpenDialog(win(), { title: tr('lang.install_file_title'), properties: ['openFile'], filters: [{ name: tr('lang.pack_filter'), extensions: ['zip', 'klang'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      try { return i18n.installFile({ hubDir: hubDir(), file: r.filePaths[0] }); } catch (e) { return { ok: false, why: e.message }; }
    });
    H('kitchen:i18n:uninstall', (locale) => { try { return i18n.uninstall({ hubDir: hubDir(), locale, inUse: i18n.inUse({ hubDir: hubDir() }) }); } catch (e) { return { ok: false, why: e.message }; } });
    H('kitchen:i18n:choose', (locale, scope, clearApps) => { try { const r = i18n.choose({ hubDir: hubDir(), id, locale, scope, clearApps }); L = null; api.applyPlatformMenu(); return { ok: true, ...r }; } catch (e) { return { ok: false, why: e.message }; } });
    // a language change needs a fresh start; quitting goes through the program's own "save your work?" questions
    H('kitchen:i18n:restart', () => { app.relaunch(); app.quit(); return { ok: true }; });
    H('kitchen:desktopShortcut', (make) => api.desktopShortcut(make));
    H('kitchen:associateFiles', (on) => api.associateFiles(on !== false));
    H('kitchen:findBlender', (remembered) => api.findBlender(remembered));
    // Kitchen Packages. The page sends the project bytes it would normally save, plus an optional preview.
    H('kitchen:package:pack', ({ filePath, project, projectName, projectInfo, preview, title, extra }) => {
      const buf = savefile.pack({ app: { id, name, version }, project: Buffer.from(project), projectName, projectInfo, preview, title, extra });
      if (filePath) { fs.writeFileSync(filePath, buf); return { ok: true, path: filePath, bytes: buf.length }; }
      return { ok: true, data: new Uint8Array(buf) };
    });
    H('kitchen:package:unpack', ({ filePath, data, anyApp }) => {
      try {
        const r = savefile.unpack(filePath ? fs.readFileSync(filePath) : Buffer.from(data), { expectApp: anyApp ? undefined : id });
        return { ok: true, manifest: r.manifest, projectName: r.projectName, project: new Uint8Array(r.project),
          preview: r.preview ? `data:image/${r.manifest.preview.path.endsWith('.png') ? 'png' : 'jpeg'};base64,${r.preview.toString('base64')}` : null };
      } catch (e) { return { ok: false, why: e.message }; }
    });
    H('kitchen:package:info', ({ filePath }) => { try { return { ok: true, ...savefile.info(fs.readFileSync(filePath)) }; } catch (e) { return { ok: false, why: e.message }; } });
  }

  return api;
}

module.exports = { install };
