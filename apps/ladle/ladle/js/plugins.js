// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Ladle plug-ins (like Spatula's): ES modules in LadleData/plugins/<id>/ (plugin.json + main.js), switched on in
// Preferences ▸ Plug-ins. A plug-in exports  activate(ladle). What it keeps in a project goes in ladle.data(), which is
// P.doc.plugins[id]: saved in the .ladl and part of undo; the files it needs are listed in its `assets`, as ids of P.doc.assets.
import { toast, ask, choose, menu, $ } from './ui.js';
import { P, ASSETS, on, emit, checkpoint, changed } from './core/doc.js';
import * as LY from './layout.js';

export const PLUGINS = { menu: [], loaded: {}, errors: {} };
export const PLUGIN_API_VERSION = 1;
function api(meta) {
  return {
    version: PLUGIN_API_VERSION, plugin: meta, toast, ask, choose, menu, on, emit,
    project: () => P.doc, assets: ASSETS, pushUndo: checkpoint, changed,
    /** this plug-in's part of the project, or null; data(value) sets it (call pushUndo() first) */
    data: (v) => { if (v !== undefined) (P.doc.plugins ||= {})[meta.id] = v; return P.doc.plugins?.[meta.id] || null; },
    /** a command in the File menu */
    addMenuItem: (label, run, icon = 'puzzle') => PLUGINS.menu.push([label, () => { try { run(); } catch (e) { toast(`${meta.name}: ${e.message}`, 'warn'); } }, '', false, false, icon]),
    /** a workspace with an editor of its own: def = { id, name, doc, desc }, layout = { L, R, B: lists of panel ids }. ladle.on('workspace') says when it is entered or left. */
    addWorkspace: (def, { L = [], R = [], B = [] }) => { LY.EDITORS[def.id] ||= def.name; const g = (ids) => ids.map((t) => ({ tabs: [].concat(t), act: [].concat(t)[0], size: 1 }));
      LY.registerWorkspace({ editor: def.id, doc: 'workspaces', ...def }, () => ({ L: { w: 240, groups: g(L) }, R: { w: 300, groups: g(R) }, B: { h: 250, groups: g(B) }, F: [], hide: {} })); },
    /** a panel; returns its empty box */
    addPanel: (id, { title, icon = 'puzzle', editors = null, doc = 'panels' }) => { LY.registerPanel(id, { title, icon, editors, doc }); const el = document.createElement('div'); el.className = 'pnl'; el.dataset.panel = id; el.dataset.doc = doc; el.innerHTML = '<div class="pb"></div>'; $('#panelStore').appendChild(el); return el.firstChild; },
    workspace: LY.currentWs,
  };
}
export async function loadPlugins() {
  let list = []; try { list = (await window.kitchen?.plugins.list()) || []; } catch { return; }
  for (const pl of list) {
    if (!pl.enabled || PLUGINS.loaded[pl.id] || pl.error) continue;
    try { const mod = await import(`../plugins/${encodeURIComponent(pl.id)}/${(pl.main || 'main.js').split('/').map(encodeURIComponent).join('/')}`), act = mod.activate || mod.default;
      if (typeof act !== 'function') throw new Error('it has no activate(ladle) function'); await act(api(pl)); PLUGINS.loaded[pl.id] = true; }
    catch (e) { PLUGINS.errors[pl.id] = e.message; toast(`Plug-in “${pl.name}” failed: ${e.message}`, 'warn'); console.error(e); }
  }
}
