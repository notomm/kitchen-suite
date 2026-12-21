// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - persistence. In the desktop app (Electron) everything lives in %APPDATA%/Whisk (collections, user textures, user prefabs).
// In a plain browser (testing) it falls back to localStorage + downloads.
const E = window.whisk || null;
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem('whisk:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('whisk:' + k, JSON.stringify(v)); } catch (e) { console.warn('storage full', e); } },
};
function download(name, data, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'application/octet-stream' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const toB64 = async (data) => { const buf = data instanceof Blob ? await data.arrayBuffer() : (typeof data === 'string' ? new TextEncoder().encode(data).buffer : data);
  let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };

export const store = {
  desktop: !!E,
  async userDir() { return E ? E.userDir() : '(browser storage)'; },
  async listCollections() { return E ? E.list('collections') : Object.keys(LS.get('collections', {})); },
  async loadCollection(name) { return E ? E.readJSON('collections/' + name + '.json') : LS.get('collections', {})[name]; },
  async saveCollection(col) { if (E) return E.writeJSON('collections/' + col.name + '.json', col); const all = LS.get('collections', {}); all[col.name] = col; LS.set('collections', all); },
  async deleteCollection(name) { if (E) return E.remove('collections/' + name + '.json'); const all = LS.get('collections', {}); delete all[name]; LS.set('collections', all); },
  async listUserTextures() { return E ? ((await E.readJSON('textures.json')) || []) : LS.get('textures', []); },
  async saveUserTexture(rec) { const all = (await this.listUserTextures()).filter(t => t.id !== rec.id); all.push(rec); return E ? E.writeJSON('textures.json', all) : LS.set('textures', all); },
  async deleteUserTexture(id) { const all = (await this.listUserTextures()).filter(t => t.id !== id); return E ? E.writeJSON('textures.json', all) : LS.set('textures', all); },
  async listUserPrefabs() { return E ? ((await E.readJSON('prefabs.json')) || []) : LS.get('prefabs', []); },
  async saveUserPrefabs(list) { return E ? E.writeJSON('prefabs.json', list) : LS.set('prefabs', list); },
  async getSettings() { return E ? ((await E.readJSON('settings.json')) || {}) : LS.get('settings', {}); },
  async setSettings(s) { return E ? E.writeJSON('settings.json', s) : LS.set('settings', s); },
  // save one file; returns the path (desktop) or the name (browser)
  async saveFile(name, data, filters) { if (!E) { download(name, data); return name; } return E.saveFile(name, await toB64(data), filters || []); },
  // pick a folder and write several files into it: files = [{name, data}]
  async saveFiles(suggest, files) { if (!E) { for (const f of files) download(f.name, f.data); return '(downloads)'; }
    const dir = await E.pickFolder(suggest); if (!dir) return null; for (const f of files) await E.writeAbs(dir, f.name, await toB64(f.data)); return dir; },
  // pick a file to open -> {name, dataURL, text}
  async openFile(accept) { if (E) return E.openFile(accept);
    return new Promise((res) => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept.map(a => '.' + a).join(',');
      inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); const r = new FileReader(); const isText = /json$/i.test(f.name);
        r.onload = () => res({ name: f.name, ext: f.name.split('.').pop().toLowerCase(), dataURL: isText ? null : r.result, text: isText ? r.result : null }); isText ? r.readAsText(f) : r.readAsDataURL(f); };
      inp.click(); }); },
  async openFiles(accept) { if (E) return E.openFiles(accept);
    return new Promise((res) => { const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = accept.map(a => '.' + a).join(',');
      inp.onchange = async () => { const out = []; for (const f of inp.files) out.push(await new Promise(r => { const fr = new FileReader(); const t = /json$/i.test(f.name);
        fr.onload = () => r({ name: f.name, ext: f.name.split('.').pop().toLowerCase(), dataURL: t ? null : fr.result, text: t ? fr.result : null }); t ? fr.readAsText(f) : fr.readAsDataURL(f); })); res(out); };
      inp.click(); }); },
  // write bytes/text to an absolute path (desktop) or download it (browser)
  async writeAbs(p, data) { if (!E) { download(p.split(/[\\/]/).pop(), data); return p; } return E.writeFileAbs(p, await toB64(data)); },
  // crash / session recovery snapshot (WhiskData/autosave/session.json)
  async saveRecovery(o) { return E ? E.writeJSON('autosave/session.json', o) : LS.set('recovery', o); },
  async loadRecovery() { return E ? E.readJSON('autosave/session.json') : LS.get('recovery', null); },
  async clearRecovery() { if (E) return E.remove('autosave/session.json'); try { localStorage.removeItem('whisk:recovery'); } catch (e) { } },
  async openFolder() { if (E) E.openUserDir(); },
};
