// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spatula plug-ins (like Whisk's and Pan's): ES modules in SpatulaData/plugins/<id>/ (plugin.json + main.js),
// switched on in Preferences ▸ Plug-ins. A plug-in exports  activate(spatula)  and can add menu items and Inspector panels,
// listen to events and read or change the project (with undo).
import { toast, ask, NATIVE } from './ui.js';
import { P, on, checkpoint, markDirty, emit, select, objectPath } from './core/doc.js';
import { writeValue, effectiveValue } from './edit.js';
import * as anim from './core/anim.js';

export const PLUGINS = { menu: [], panels: [], loaded: {}, errors: {} };
export const PLUGIN_API_VERSION = 1;
function api(meta) {
  return {
    version: PLUGIN_API_VERSION, plugin: meta, toast, ask,
    /** a command in the File ▾ › Plug-ins menu */
    addMenuItem: (label, run) => PLUGINS.menu.push([label, () => { try { run(); } catch (e) { toast(`${meta.name}: ${e.message}`, 'warn'); } }]),
    /** a section at the bottom of the Inspector: render(el, selection) is called when the selection or the project changes */
    addPanel: ({ title, render }) => { PLUGINS.panels.push({ title, render, plugin: meta.name }); emit('props'); },
    /** events: change, select, time, keys, playing */
    on: (ev, fn) => on(ev, fn),
    project: () => P.doc, selection: () => P.sel, select, objectPath, anim,
    /** change a property with Spatula's rules (a key if animated): call pushUndo() first */
    setProperty: (target, prop, value) => { const r = writeValue(target, prop, value); markDirty('props'); emit('props'); return r; },
    getProperty: (target, prop) => effectiveValue(target, prop),
    pushUndo: (label = meta.name) => checkpoint(label), changed: (what = 'all') => markDirty(what),
  };
}
export async function loadPlugins() {
  if (!NATIVE) return; let list = []; try { list = await NATIVE.pluginsList(); } catch { return; }
  for (const pl of list) {
    if (!pl.enabled || PLUGINS.loaded[pl.id] || pl.error) continue;
    try { const mod = await import(`app://plugins/${encodeURIComponent(pl.id)}/${pl.main.split('/').map(encodeURIComponent).join('/')}`); const act = mod.activate || mod.default;
      if (typeof act !== 'function') throw new Error('it has no activate(spatula) function'); await act(api(pl)); PLUGINS.loaded[pl.id] = true; }
    catch (e) { PLUGINS.errors[pl.id] = e.message; toast(`Plug-in “${pl.name}” failed: ${e.message}`, 'warn'); console.error(e); }
  }
}
