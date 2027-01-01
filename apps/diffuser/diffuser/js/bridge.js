// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The one door to the desktop: window.diffuser (from preload.js) when Diffuser runs
// in its Electron window, or browser fallbacks so the page also runs in a plain
// browser (used for the automatic screenshots and the headless tests).
const N = window.diffuser || null;
export const native = !!N;

function pickFiles(accept, multiple = true) {
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.multiple = multiple; if (accept) i.accept = accept;
    i.onchange = async () => res(await Promise.all([...i.files].map(async (f) => ({ path: f.name, name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
    i.click();
  });
}

export const bridge = {
  native,
  version: N ? N.version : '1.0.0-beta.12',
  platform: N ? N.platform : 'web',
  // dialogs: filters = [{name, extensions:[...]}]
  async openFiles({ title = 'Open', filters = [], multiple = true } = {}) {
    if (N) {
      const paths = await N.openDialog({ title, filters, multiple });
      if (!paths) return [];
      return Promise.all(paths.map(async (p) => ({ path: p, name: p.split(/[\\/]/).pop(), data: new Uint8Array(await N.readFile(p)) })));
    }
    return pickFiles(filters.flatMap((f) => f.extensions.map((e) => '.' + e)).join(','), multiple);
  },
  async saveDialog({ title = 'Save', defaultPath = '', filters = [] } = {}) {
    if (N) return N.saveDialog({ title, defaultPath, filters });
    return defaultPath || 'untitled';
  },
  async pickPath({ title = 'Choose a file', filters = [] } = {}) { if (!N) return null; const r = await N.openDialog({ title, filters, multiple: false }); return r && r[0]; },
  pathForFile: (file) => (N && N.pathForFile ? N.pathForFile(file) : file.name),
  async chooseFolder(title = 'Choose a folder') { return N ? N.folderDialog({ title }) : null; },
  async readFile(path) { if (!N) throw new Error('Files can only be read in the desktop app.'); return new Uint8Array(await N.readFile(path)); },
  async exists(path) { return N ? N.exists(path) : false; },
  async writeFile(path, data) {
    if (N) return N.writeFile(path, data);
    // browser: download instead
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = path.split(/[\\/]/).pop(); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); return true;
  },
  // My library (PBR Maker): DiffuserData/materials; in a browser, kept in localStorage
  async matList() { if (N) return N.matList(); return Object.keys(localStorage).filter((k) => k.startsWith('dmat:')).map((k) => ({ name: k.slice(5), mtime: 0 })); },
  async matRead(n) { if (N) { const r = await N.matRead(n); return r && new Uint8Array(r); } const s = localStorage.getItem('dmat:' + n); return s && Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); },
  async matWrite(n, d) { if (N) return N.matWrite(n, d); let s = ''; for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode(...d.subarray(i, i + 0x8000)); try { localStorage.setItem('dmat:' + n, btoa(s)); return true; } catch { throw new Error('The browser has no room for this material.'); } },
  async matDelete(n) { if (N) return N.matDelete(n); localStorage.removeItem('dmat:' + n); return true; },
  matFolder: () => N && N.matFolder(),
  showInFolder: (p) => N && N.showInFolder(p),
  openPath: (p) => (N?.openPath ? N.openPath(p) : null),
  openExternal: (u) => (N ? N.openExternal(u) : window.open(u, '_blank')),
  openDataFolder: () => N && N.openDataFolder(),
  openManualPdf: () => N && N.openManualPdf(),
  dataDir: () => (N ? N.dataDir() : '(browser storage)'),
  // settings and small JSON files in DiffuserData
  async readJSON(name, fallback) {
    if (N) { try { const t = await N.readData(name); return t ? JSON.parse(t) : fallback; } catch { return fallback; } }
    try { const t = localStorage.getItem('diffuser:' + name); return t ? JSON.parse(t) : fallback; } catch { return fallback; }
  },
  async writeJSON(name, obj) {
    const t = JSON.stringify(obj, null, 1);
    if (N) return N.writeData(name, t);
    try { localStorage.setItem('diffuser:' + name, t); } catch {}
  },
  // binary data files (recovery copy)
  async writeDataBin(name, data) { if (N) return N.writeDataBin(name, data); try { localStorage.setItem('diffuser-bin:' + name, toB64(data)); } catch {} },
  async readDataBin(name) { if (N) { const d = await N.readDataBin(name); return d ? new Uint8Array(d) : null; } const s = localStorage.getItem('diffuser-bin:' + name); return s ? fromB64(s) : null; },
  async removeData(name) { if (N) return N.removeData(name); localStorage.removeItem('diffuser-bin:' + name); localStorage.removeItem('diffuser:' + name); },
  // Windows integration
  desktopShortcut: (on) => N && N.desktopShortcut(on),
  fileAssociation: (on) => N && N.fileAssociation(on),
  hasDesktopShortcut: () => (N ? N.hasDesktopShortcut() : false),
  // Blender
  findBlender: () => (N ? N.findBlender() : null),
  setBlender: (p) => N && N.setBlender(p),
  blenderConvert: (path, opts) => { if (!N) throw new Error('Opening Blender files needs the desktop app and Blender installed.'); return N.blenderConvert(path, opts); },
  blenderRun: (script, files, opts) => { if (!N) throw new Error('This needs the desktop app and Blender installed.'); return N.blenderRun(script, files, opts); },
  blenderStop: () => (N ? N.blenderStop() : false),
  blenderCheck: () => (N?.blenderCheck ? N.blenderCheck() : Promise.resolve({ ok: true })),
  onBlenderProgress: (fn) => N && N.onBlenderProgress(fn),
  // LuxCoreRender (0.10): bundled with the desktop app
  luxInfo: (force) => (N?.luxInfo ? N.luxInfo(force) : Promise.resolve({ ok: false, error: 'LuxCoreRender needs the desktop app.' })),
  luxRender: (job, frame) => { if (!N?.luxRender) throw new Error('LuxCoreRender needs the desktop app.'); return N.luxRender(job, frame); },
  luxStop: (job) => N?.luxStop?.(job), luxEnd: (job) => N?.luxEnd?.(job),
  onLuxProgress: (fn) => N && N.onLuxProgress?.(fn),
  // FFmpeg (0.12): Ogg Theora (Godot) and HAP (Unreal) videos, bundled with the desktop app
  ffInfo: (force) => (N?.ffInfo ? N.ffInfo(force) : Promise.resolve({ ok: false, error: 'These video formats need the desktop app.' })),
  ffStart: (job, spec) => { if (!N?.ffStart) throw new Error('These video formats need the desktop app.'); return N.ffStart(job, spec); },
  ffFrame: (job, data) => N.ffFrame(job, data), ffFinish: (job) => N.ffFinish(job), ffAbort: (job) => N?.ffAbort?.(job),
  // godotshaders.com pages for the shader browser (0.13): the desktop app fetches them; the browser version can't (CORS)
  gsFetch: (url) => { if (!N?.gsFetch) throw new Error('Browsing godotshaders.com needs the desktop app: in the browser, open the shader\'s page and paste its code.'); return N.gsFetch(url).catch((e) => { throw new Error(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^net::ERR_(TUNNEL_CONNECTION_FAILED|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CONNECTION_REFUSED|PROXY_CONNECTION_FAILED)$/, (m) => `no connection to the site (${m})`)); }); },
  mkdir: (p) => (N ? N.mkdir(p) : true),
  // window
  onCloseRequest: (fn) => N && N.onCloseRequest(fn),
  closeNow: () => (N ? N.closeNow() : null),
  onOpenPaths: (fn) => N && N.onOpenPaths(fn),
  startupFiles: () => (N ? N.startupFiles() : []),
  setTitle: (t) => { document.title = t; N && N.setTitle(t); },
  // MCP
  mcpInfo: () => (N ? N.mcpInfo() : null),
  mcpEnable: (on) => N && N.mcpEnable(on),
  onMcpCall: (fn) => N && N.onMcpCall(fn),
  mcpReply: (id, result) => N && N.mcpReply(id, result),
  // plug-ins
  listPlugins: () => (N ? N.listPlugins() : []),
  installPlugin: () => N && N.installPlugin(),
  openPluginsFolder: () => N && N.openPluginsFolder(),
  reload: () => location.reload(),
  toggleDevTools: () => N && N.toggleDevTools(),
};

export function toB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
export function fromB64(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
