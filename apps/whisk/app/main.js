// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - Electron main process
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, protocol, net, session } = require('electron');
const { execFile } = require('child_process'); const os = require('os');
const path = require('path'); const fs = require('fs'); const { pathToFileURL } = require('url'); const http = require('http'); const crypto = require('crypto');
// serve the app from app://whisk/ so fetch() of the bundled texture library works (fetch cannot read file:// URLs)
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

const ROOT = require('./suite').exportjob.jobDataDir('WhiskData') || path.join(app.getPath('userData'), 'WhiskData');   // export jobs: a throw-away library
const safe = (rel) => { const p = path.normalize(path.join(ROOT, rel)); if (!p.startsWith(ROOT)) throw new Error('bad path'); return p; };
// first start of Whisk: bring over the data of the earlier "Mattone" build, if any
try { const old = path.join(app.getPath('appData'), 'Mattone', 'MattoneData'); if (!fs.existsSync(ROOT) && fs.existsSync(old)) fs.cpSync(old, ROOT, { recursive: true }); } catch (e) { }
fs.mkdirSync(path.join(ROOT, 'collections'), { recursive: true });
// suite-core (packages/suite-core): the behaviour every Kitchen Suite program shares on Windows, macOS and Linux
// (shortcuts, file types, the hub registry, Blender lookup, the macOS menu). Edit it there, not here.
const kitchen = require('./suite').install({ electron: require('electron'), id: 'whisk', name: 'Whisk', version: app.getVersion(), appUserModelId: 'io.github.notomm.whisk',
  description: 'Whisk - low-poly pixel-art kit builder', categories: ['Graphics', '3DGraphics', 'Development'],
  fileTypes: [{ ext: '.wsk', progId: 'Whisk.Kit', description: 'Whisk kit' }, { ext: '.uitheme', progId: 'Whisk.UITheme', description: 'Kitchen Suite theme' }],
  onOpenFiles: (files) => { const f = files.filter((p) => OPEN_EXT.test(p) && fs.existsSync(p));
    if (mainWin) mainWin.webContents.send('open-paths', f); else startupFiles.push(...f); } });

let mainWin = null; let allowClose = !!process.env.MATTONE_SMOKE;
ipcMain.handle('closeNow', () => { allowClose = true; if (mainWin && !mainWin.isDestroyed()) mainWin.close(); });
// the system shutting down / killing Whisk must not be blocked by the "save changes?" question (unsaved work stays in the autosave)
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { allowClose = true; app.quit(); });
app.on('before-quit', () => { allowClose = true; }); // app.quit() (signals, logout) - the window's X goes through 'close' first
app.on('ready', () => { if (mainWin) mainWin.on('session-end', () => { allowClose = true; }); });
function createWindow() {
  const win = mainWin = new BrowserWindow({ width: 1600, height: 960, minWidth: 1100, minHeight: 700, backgroundColor: '#1d1d1d', title: 'Whisk',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  if (process.env.WHISK_TEST_CLOSE) setTimeout(() => win.close(), +process.env.WHISK_TEST_CLOSE); // test hook: simulates clicking the window's X
  Menu.setApplicationMenu(null); kitchen.applyPlatformMenu(); win.loadURL('app://whisk/index.html');
  if (process.env.MATTONE_SMOKE) win.webContents.on('did-finish-load', () => setTimeout(async () => { const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.MATTONE_SMOKE, img.toPNG()); app.quit(); }, 9000));
  win.webContents.on('before-input-event', (e, input) => { if (input.key === 'F12') win.webContents.toggleDevTools(); });
  // closing: ask the window first (it shows "save changes?" when there is unsaved work). If the page is dead, close anyway.
  win.on('session-end', () => { allowClose = true; });
  win.on('close', (e) => { if (allowClose || win.webContents.isCrashed() || !win.webContents.getURL()) return; e.preventDefault(); win.webContents.send('close-request'); });
}
ipcMain.handle('userDir', () => ROOT);
ipcMain.handle('list', (e, rel) => { const d = safe(rel); if (!fs.existsSync(d)) return []; return fs.readdirSync(d).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)); });
ipcMain.handle('readJSON', (e, rel) => { const p = safe(rel); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; });
ipcMain.handle('writeJSON', (e, rel, obj) => { const p = safe(rel); fs.mkdirSync(path.dirname(p), { recursive: true }); const tmp = p + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(obj)); fs.renameSync(tmp, p); return true; });
ipcMain.handle('remove', (e, rel) => { const p = safe(rel); if (fs.existsSync(p)) fs.unlinkSync(p); return true; });
ipcMain.handle('saveFile', async (e, name, b64, filters) => {
  const r = await dialog.showSaveDialog({ defaultPath: name, filters: filters.length ? filters : undefined }); if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, Buffer.from(b64, 'base64')); return r.filePath; });
ipcMain.handle('pickFolder', async (e, suggest) => { const r = await dialog.showOpenDialog({ title: 'Choose export folder (' + suggest + ')', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0]; });
ipcMain.handle('openUrl', (e, u) => { if (/^https:\/\/(www\.)?godotshaders\.com\//i.test(String(u))) shell.openExternal(String(u)); return true; });
// godotshaders.com bridge: only that site, text pages or images (returned as data URLs)
ipcMain.handle('netGet', async (e, url, as = 'text') => { const u = new URL(String(url)); if (u.protocol !== 'https:' || !/(^|\.)godotshaders\.com$/i.test(u.hostname)) throw new Error('Whisk only downloads from godotshaders.com');
  const r = await net.fetch(u.href, { headers: { 'User-Agent': 'Whisk/' + app.getVersion() + ' (pixel-art kit builder; shader import)' } }); if (!r.ok) throw new Error('godotshaders.com answered ' + r.status);
  if (as === 'image') { const b = Buffer.from(await r.arrayBuffer()); if (b.length > 4e6) throw new Error('image too big'); return 'data:' + (r.headers.get('content-type') || 'image/png').split(';')[0] + ';base64,' + b.toString('base64'); }
  const t = await r.text(); return t.length > 3e6 ? t.slice(0, 3e6) : t; });
ipcMain.handle('writeAbs', (e, dir, name, b64) => { // name may contain one level of sub-folders (shaders/x.gdshader), never '..'
  const rel = String(name).replace(/\\/g, '/').split('/').filter(x => x && x !== '.' && x !== '..').slice(-3).join('/'); if (BAD_EXT.test(rel)) throw new Error('Whisk does not write program files');
  const p = path.join(dir, rel); if (!p.startsWith(path.resolve(dir))) throw new Error('bad path'); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.from(b64, 'base64')); return p; });
// ---------- opening files ----------
// every opened file comes back as {name, path, ext, text|dataURL}; 3D formats that reference other files (.gltf, .obj, .fbx)
// also carry `extras` = the textures / .mtl / .bin found next to them, so the loaders can resolve them.
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', tga: 'image/x-tga' };
const SIDE = /\.(png|jpe?g|bmp|gif|webp|tga|mtl|bin)$/i;
function loadOne(p) {
  const ext = path.extname(p).slice(1).toLowerCase(); const buf = fs.readFileSync(p); const r = { name: path.basename(p), path: p, ext };
  if (ext === 'json' || ext === 'uitheme') r.text = buf.toString('utf8'); else r.dataURL = 'data:' + (MIME[ext] || 'application/octet-stream') + ';base64,' + buf.toString('base64');
  if (['gltf', 'obj', 'fbx'].includes(ext)) { r.extras = {}; let total = 0; const dir = path.dirname(p);
    const walk = (d, depth) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const fp = path.join(d, f.name);
      if (f.isDirectory()) { if (depth < 2) walk(fp, depth + 1); continue; } if (!SIDE.test(f.name)) continue; const st = fs.statSync(fp); if (total + st.size > 96e6) continue; total += st.size;
      const e = path.extname(f.name).slice(1).toLowerCase(); r.extras[path.relative(dir, fp).split(path.sep).join('/')] = 'data:' + (MIME[e] || 'application/octet-stream') + ';base64,' + fs.readFileSync(fp).toString('base64'); } };
    try { walk(dir, 0); } catch (e) { } }
  return r;
}
const filt = (accept) => [{ name: 'Supported files', extensions: accept }];
ipcMain.handle('openFile', async (e, accept) => { const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile'], filters: filt(accept) }); return r.canceled ? null : loadOne(r.filePaths[0]); });
ipcMain.handle('openFiles', async (e, accept) => { const r = await dialog.showOpenDialog(mainWin, { properties: ['openFile', 'multiSelections'], filters: filt(accept) }); return r.canceled ? [] : r.filePaths.map(loadOne); });
ipcMain.handle('loadPath', (e, p) => { if (!OPEN_EXT.test(p)) throw new Error('unsupported file'); return loadOne(p); });
ipcMain.handle('savePath', async (e, name, filters, dir) => { const r = await dialog.showSaveDialog(mainWin, { defaultPath: dir ? path.join(dir, name) : name, filters }); return r.canceled ? null : r.filePath; });
ipcMain.handle('showItem', (e, p) => shell.showItemInFolder(p));
// files given on the command line / "Open with Whisk" / double-click on a .wsk
const OPEN_EXT = /\.(wsk|json|uitheme|glb|gltf|obj|fbx|blend|dae|stl|ply)$/i;
const argFiles = (argv) => argv.slice(1).filter(a => !a.startsWith('-') && OPEN_EXT.test(a) && fs.existsSync(a));
let startupFiles = argFiles(process.argv);
ipcMain.handle('startupFiles', () => { const f = startupFiles; startupFiles = []; return f; });
// ---------- Blender bridge (.blend / .fbx export, .blend / .dae / .stl / .ply import) ----------
const BL_FILE = path.join(ROOT, 'blender.json');
const blScript = () => app.isPackaged ? path.join(process.resourcesPath, 'whisk_blender.py') : path.join(__dirname, '..', 'tools', 'whisk_blender.py');
function findBlender() {
  try { const c = JSON.parse(fs.readFileSync(BL_FILE, 'utf8')); if (c.path && fs.existsSync(c.path)) return { path: c.path, how: 'chosen by you' }; } catch (e) { }
  if (process.env.WHISK_BLENDER && fs.existsSync(process.env.WHISK_BLENDER)) return { path: process.env.WHISK_BLENDER, how: 'WHISK_BLENDER' };
  const found = kitchen.findBlender();   // the usual places on Windows, macOS and Linux (suite-core)
  return found ? { path: found, how: 'found automatically' } : null;
}
ipcMain.handle('blenderInfo', () => findBlender());
ipcMain.handle('blenderPick', async () => {
  const r = await dialog.showOpenDialog(mainWin, { title: 'Where is blender' + (process.platform === 'win32' ? '.exe' : '') + '?', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Blender', extensions: ['exe'] }] : [] });
  if (r.canceled) return findBlender(); fs.writeFileSync(BL_FILE, JSON.stringify({ path: r.filePaths[0] })); return findBlender(); });
function runBlender(mode, src, dst) {
  const bl = findBlender(); if (!bl) return Promise.reject(new Error('Blender not found - install Blender or set its path in Export > Blender location'));
  return new Promise((res, rej) => execFile(bl.path, ['-b', '--factory-startup', '--python', blScript(), '--', mode, src, dst], { timeout: 300000, maxBuffer: 64e6, windowsHide: true }, (err, out, errOut) => {
    const txt = String(out || '') + String(errOut || ''); if (txt.includes('WHISK_OK') && fs.existsSync(dst)) return res(dst);
    const why = (txt.match(/(SystemExit: .*|Error: .*|unsupported.*|no Collada.*)/g) || []).slice(-2).join(' / '); rej(new Error('Blender could not convert the file' + (why ? ': ' + why : (err ? ': ' + err.message : '')))); }));
}
const tmpFile = (ext) => path.join(os.tmpdir(), 'whisk_' + crypto.randomBytes(5).toString('hex') + ext);
// export: GLB bytes from the renderer -> .blend / .fbx at dst
ipcMain.handle('blenderExport', async (e, glbB64, dst, mode) => { const t = tmpFile('.glb'); fs.writeFileSync(t, Buffer.from(glbB64, 'base64'));
  try { return await runBlender(mode, t, dst); } finally { try { fs.unlinkSync(t); } catch (e) { } } });
// import: any Blender-readable file -> GLB bytes for the renderer
ipcMain.handle('blenderImport', async (e, src) => { if (!OPEN_EXT.test(src)) throw new Error('unsupported file'); const t = tmpFile('.glb');
  try { await runBlender('to_glb', src, t); return 'data:model/gltf-binary;base64,' + fs.readFileSync(t).toString('base64'); } finally { try { fs.unlinkSync(t); } catch (e) { } } });
// ---------- Claude Code bridge (MCP) ----------
// Whisk listens on 127.0.0.1 only; resources/whisk-mcp.js (launched by Claude Code) reads port+token from WhiskData/mcp.json and forwards tool calls here.
const MCP_FILE = path.join(ROOT, 'mcp.json'); const pending = new Map(); let bridge = null;
function mcpConfig() { let c = {}; try { c = JSON.parse(fs.readFileSync(MCP_FILE, 'utf8')); } catch (e) { }
  if (!c.token) c.token = crypto.randomBytes(18).toString('hex'); if (!c.port) c.port = 47811; if (c.enabled === undefined) c.enabled = false; fs.writeFileSync(MCP_FILE, JSON.stringify(c, null, 1)); return c; }
const mcpScript = () => (app.isPackaged ? path.join(process.resourcesPath, 'whisk-mcp.js') : path.join(__dirname, '..', 'mcp', 'whisk-mcp.js'));
/** MCP over HTTP at /mcp, like the other programs (the Claude Desktop extension uses it). Null = a tool call for the window. */
function mcpRpc(m) {
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result }), { TOOLS, INSTRUCTIONS } = require(mcpScript());
  if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'whisk', version: app.getVersion() }, instructions: INSTRUCTIONS });
  if (m.method === 'ping' || String(m.method).startsWith('notifications/')) return ok({}); if (m.method === 'tools/list') return ok({ tools: TOOLS });
  return m.method === 'tools/call' ? null : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found: ' + m.method } };
}
function mcpResult(id, r) {
  if (!r.ok) return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Error: ' + (r.error || 'tool failed') }], isError: true } };
  const { image, ...rest } = r.result && typeof r.result === 'object' && !Array.isArray(r.result) ? r.result : { value: r.result };
  return { jsonrpc: '2.0', id, result: { content: [...(image ? [{ type: 'image', data: image, mimeType: 'image/png' }] : []), { type: 'text', text: typeof r.result === 'string' ? r.result : JSON.stringify(image ? rest : r.result, null, 1) }] } };
}
function startBridge() {
  const c = mcpConfig(); if (bridge) { bridge.close(); bridge = null; } if (!c.enabled) return c;
  bridge = http.createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== 'Bearer ' + c.token) return send(401, { error: 'bad token - restart Whisk and Claude Code' });
    if (req.method !== 'POST' || !['/tool', '/mcp'].includes(req.url)) return send(404, { error: 'not found' });
    let body = ''; req.on('data', d => { body += d; if (body.length > 64e6) req.destroy(); });
    req.on('end', () => { let msg; try { msg = JSON.parse(body); } catch { return send(400, { error: 'bad json' }); }
      const rpc = req.url === '/mcp' ? msg : null; if (rpc) { const r = mcpRpc(rpc); if (r) return send(200, r); msg = { name: rpc.params && rpc.params.name, args: rpc.params && rpc.params.arguments }; }
      if (!mainWin || mainWin.isDestroyed()) return send(503, { error: 'Whisk window is closed' });
      const id = crypto.randomBytes(6).toString('hex'); const t = setTimeout(() => { pending.delete(id); send(504, { error: 'timeout' }); }, 300000);
      pending.set(id, (r) => { clearTimeout(t); send(200, rpc ? mcpResult(rpc.id, r) : r); }); mainWin.webContents.send('mcp-call', { id, name: msg.name, args: msg.args || {} }); });
  });
  bridge.on('error', (e) => console.error('bridge', e.message)); bridge.listen(c.port, '127.0.0.1'); return c;
}
ipcMain.on('mcp-result', (e, r) => { const f = pending.get(r.id); if (f) { pending.delete(r.id); f(r); } });
ipcMain.handle('mcpInfo', () => { const c = mcpConfig(); const exe = process.execPath; const script = app.isPackaged ? path.join(process.resourcesPath, 'whisk-mcp.js') : path.join(__dirname, '..', 'mcp', 'whisk-mcp.js');
  return { ...c, running: !!bridge && c.enabled, exe, script, platform: process.platform }; });
ipcMain.handle('mcpSet', (e, enabled) => { const c = mcpConfig(); c.enabled = !!enabled; fs.writeFileSync(MCP_FILE, JSON.stringify(c, null, 1)); startBridge(); return c; });
// file access for MCP tools (absolute paths given by the user in Claude Code); limited to model / texture / text formats
const OK_EXT = /\.(glb|gltf|json|png|gd|txt|md|wsk|obj|mtl|fbx|blend|dae|stl|ply)$/i;
const BAD_EXT = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|dll|scr|lnk|reg|hta|cpl|jar|sh)$/i;
ipcMain.handle('writeFileAbs', (e, p, b64) => { if (BAD_EXT.test(p)) throw new Error('Whisk does not write program files'); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.from(b64, 'base64')); return p; });
ipcMain.handle('readFileAbs', (e, p) => { if (!OK_EXT.test(p)) throw new Error('unsupported file type'); return loadOne(p); });
ipcMain.handle('openUserDir', () => shell.openPath(ROOT));
// ---------- plugins: WhiskData/plugins/<id>/plugin.json + main.js, served to the window as app://whisk/plugins/<id>/... ----------
const PLUG = path.join(ROOT, 'plugins'); fs.mkdirSync(PLUG, { recursive: true }); const PLUG_STATE = path.join(ROOT, 'plugins.json');
const plugState = () => { try { return JSON.parse(fs.readFileSync(PLUG_STATE, 'utf8')); } catch (e) { return {}; } };
const plugId = (s) => String(s).toLowerCase().replace(/[^a-z0-9_\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'plugin';
ipcMain.handle('pluginsList', () => { const st = plugState(); const out = [];
  for (const d of fs.readdirSync(PLUG, { withFileTypes: true })) { if (!d.isDirectory()) continue; const dir = path.join(PLUG, d.name); let meta = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8')); } catch (e) { }
    const main = path.basename(meta.main || 'main.js'); if (!fs.existsSync(path.join(dir, main))) continue;
    out.push({ id: d.name, name: meta.name || d.name, version: meta.version || '', description: meta.description || '', author: meta.author || '', main, enabled: st[d.name] !== false, mtime: Math.round(fs.statSync(path.join(dir, main)).mtimeMs) }); }
  return out; });
ipcMain.handle('pluginInstall', async (e, kind) => {
  if (kind === 'file') { const r = await dialog.showOpenDialog(mainWin, { title: 'Install a Whisk plugin (.js)', properties: ['openFile'], filters: [{ name: 'Whisk plugin', extensions: ['js', 'mjs'] }] }); if (r.canceled) return null;
    const src = r.filePaths[0]; const code = fs.readFileSync(src, 'utf8'); let meta = {}; const m = /@whisk-plugin\s*(\{[\s\S]*?\})\s*\*\//.exec(code); if (m) { try { meta = JSON.parse(m[1]); } catch (err) { } }
    const id = plugId(meta.id || path.basename(src).replace(/\.m?js$/i, '')); const dir = path.join(PLUG, id); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'main.js'), code);
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ name: meta.name || id, version: meta.version || '1.0.0', description: meta.description || '', author: meta.author || '', main: 'main.js' }, null, 1)); return id; }
  const r = await dialog.showOpenDialog(mainWin, { title: 'Install a Whisk plugin folder (with plugin.json)', properties: ['openDirectory'] }); if (r.canceled) return null;
  const src = r.filePaths[0]; if (!fs.existsSync(path.join(src, 'plugin.json'))) throw new Error('That folder has no plugin.json');
  let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(src, 'plugin.json'), 'utf8')); } catch (err) { throw new Error('plugin.json is not valid JSON'); }
  const id = plugId(meta.id || path.basename(src)); const dir = path.join(PLUG, id); fs.rmSync(dir, { recursive: true, force: true }); fs.cpSync(src, dir, { recursive: true }); return id; });
ipcMain.handle('pluginRemove', (e, id) => { const dir = path.join(PLUG, plugId(id)); if (dir.startsWith(PLUG + path.sep)) fs.rmSync(dir, { recursive: true, force: true }); return true; });
ipcMain.handle('pluginEnable', (e, id, on) => { const st = plugState(); st[id] = !!on; fs.writeFileSync(PLUG_STATE, JSON.stringify(st, null, 1)); return true; });
ipcMain.handle('pluginsFolder', () => shell.openPath(PLUG));
// the PDF manual ships next to Whisk.exe (packaged) or in docs/ (source)
ipcMain.handle('openManual', () => { const c = [path.join(path.dirname(process.execPath), 'Whisk Manual.pdf'), path.join(process.resourcesPath || '', 'Whisk Manual.pdf'), path.join(__dirname, '..', 'docs', 'Whisk Manual.pdf')].find(p => fs.existsSync(p)); return c ? shell.openPath(c) : 'not found'; });

// one Whisk window: double-clicking another .wsk sends it to the running app
if (!process.env.MATTONE_SMOKE && !kitchen.exportJob && !app.requestSingleInstanceLock()) app.quit();   // an export job runs next to an open Whisk
app.on('second-instance', (e, argv) => { if (!mainWin) return; if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); const f = argFiles(argv); if (f.length) mainWin.webContents.send('open-paths', f); });
ipcMain.handle('setTitle', (e, t) => { if (mainWin) mainWin.setTitle(t); });
// Windows: show up as "Whisk" (not "Whisk.exe") in Start search and the taskbar - a Start Menu shortcut named Whisk that always points at the exe you last ran
const APP_ID = 'io.github.notomm.whisk';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
// Start Menu (Windows) / app menu (Linux) entry and the desktop shortcut come from suite-core, the same in every program.
function ensureStartMenuShortcut() { if (process.env.MATTONE_SMOKE) return; kitchen.ensureLauncherEntry(); }
// desktop shortcut: {make:false} only tells whether it exists; {make:true} creates it
ipcMain.handle('desktopShortcut', (e, o = {}) => kitchen.desktopShortcut(!!(o && o.make)));
// "Open .wsk files with Whisk": per-user file association under HKCU\Software\Classes (no administrator rights needed).
// .uitheme (themes shared by the suite) becomes Whisk's only when no program opens it yet.
ipcMain.handle('registerFileTypes', async () => { const r = await kitchen.associateFiles(true, [{ ext: '.wsk', progId: 'Whisk.Kit', description: 'Whisk kit' }]); return r.ok ? kitchen.ensureFileTypes() : r; });
// first start: the welcome dialog (desktop shortcut, .wsk files) is shown until WhiskData/desktop.json says {"asked": true}
const FIRST = path.join(ROOT, 'desktop.json');
function firstRun() { try { return !JSON.parse(fs.readFileSync(FIRST, 'utf8')).asked; } catch (e) { return true; } }
ipcMain.handle('firstRunDone', () => { fs.writeFileSync(FIRST, JSON.stringify({ asked: true })); return true; });
ipcMain.handle('info', () => ({ version: app.getVersion(), platform: process.platform, packaged: app.isPackaged, exe: process.execPath, data: ROOT, firstRun: firstRun() }));
ipcMain.handle('openDataDir', () => shell.openPath(ROOT));
// permissions for Whisk's own page only: installed fonts (Customize Theme, Text tool), clipboard, … ; nothing for other origins
function permissions() {
  const ours = (u) => /^app:\/\/whisk(\/|$)/i.test(String(u || ''));
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(ours(details?.requestingUrl || wc?.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => ours(origin) || ours(wc?.getURL()));
}
app.whenReady().then(() => {
  protocol.handle('app', (req) => { const u = new URL(req.url); const rel = decodeURIComponent(u.pathname);
    const shared = kitchen.serveUi(rel.replace(/^\/+/, '')); if (shared) return shared;   // /kitchen-ui/: suite-core's shared interface kit
    if (rel.startsWith('/plugins/')) { const p = path.normalize(path.join(PLUG, rel.slice(9))); if (!p.startsWith(PLUG + path.sep)) return new Response('forbidden', { status: 403 });
      return net.fetch(pathToFileURL(p).toString()).then(r => new Response(r.body, { status: r.status, headers: { 'content-type': /\.m?js$/.test(p) ? 'text/javascript' : (r.headers.get('content-type') || 'application/octet-stream') } })); }
    const p = path.normalize(path.join(__dirname, rel)); if (!p.startsWith(__dirname)) return new Response('forbidden', { status: 403 }); return net.fetch(pathToFileURL(p).toString()); });
  permissions(); createWindow(); startBridge(); ensureStartMenuShortcut();
  // the Kitchen hub registry (guide §10), now written by Whisk too
  if (app.isPackaged) kitchen.writeHubRegistry({ dataDir: ROOT, fileTypes: ['.wsk', '.uitheme'], projectExt: '.wsk',
    mcp: { transport: 'stdio', port: 47811, tokenFile: path.join(ROOT, 'mcp.json') } });
});
app.on('window-all-closed', () => app.quit());
