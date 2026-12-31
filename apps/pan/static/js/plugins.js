// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pan plug-ins (like Whisk's): JavaScript modules in PanData/plugins, switched on in Preferences ▸ Plug-ins.
// A plug-in exports  activate(pan)  and can add effects, instruments, looks (effect presets) and menu items.
import { toast, ask, jget, SET } from './ui.js';
import { registerEffect, PRESETS, FX, fxItem } from './audio/fx.js';
import { P } from './project.js';
import { engine } from './audio/shared.js';

window.panPlugins = { instruments: {}, menu: [], loaded: {} };
export const PLUGIN_API_VERSION = 1;
function api(meta) {
  return {
    version: PLUGIN_API_VERSION, plugin: meta, toast, ask,
    /** Add an effect: {type, label, icon, desc, params: [[key, label, min, max, step, default, unit, help, 'log'|'sel', options]], build(ctx, item) -> {input, output, set(item)}} */
    addEffect: (def) => registerEffect({ ...def, type: def.type.startsWith(meta.id + ':') ? def.type : meta.id + ':' + def.type }),
    /** Add an instrument: {id, name, create(ctx, out, params) -> {noteOn(p, vel, t), noteOff(p, t), note(p, vel, t, dur) -> endTime, allOff()}} */
    addInstrument: (def) => { window.panPlugins.instruments[meta.id + ':' + def.id] = { name: def.name, icon: def.icon, color: def.color, create: def.create }; },
    /** Add a look (an effect chain preset): chain = [{type, p:{...}}] */
    addLook: (name, icon, desc, chain, group = 'Plug-ins') => { PRESETS[name] = { icon, desc, group, chain: chain.map(c => ({ ...fxItem(c.type, c.p), on: c.on !== false })) }; },
    addMenuItem: (label, run) => window.panPlugins.menu.push([label, () => { try { run(); } catch (e) { toast(e.message, 'warn'); } }]),
    project: () => P.doc, audioContext: () => engine.ctx, fxItem,
  };
}
export async function loadPlugins() {
  let list = []; try { list = (await jget('/api/plugins')).plugins; } catch { return; }
  for (const pl of list) {
    if (!pl.enabled || window.panPlugins.loaded[pl.id]) continue;
    try { const mod = await import(`/api/plugins/file?id=${encodeURIComponent(pl.id)}`); const act = mod.activate || mod.default; if (typeof act !== 'function') throw new Error('it has no activate(pan) function');
      await act(api(pl)); window.panPlugins.loaded[pl.id] = true; }
    catch (e) { toast(`Plug-in “${pl.name}” failed: ${e.message}`, 'warn'); }
  }
}
/** After opening a project: names the plug-ins it uses that aren't running here. Its instruments play the default synth and its effects do nothing until they are. */
export async function warnMissing() {
  const uses = {}, add = (id, what) => (uses[id.split(':')[0]] ||= new Set()).add(what || id.split(':')[1]);
  const walk = (o) => { if (!o || typeof o !== 'object') return; if (o.type === 'plugin' && o.id && !window.panPlugins.instruments[o.id]) add(String(o.id), o.name); else if (typeof o.type === 'string' && o.type.includes(':') && !FX[o.type]) add(o.type); Object.values(o).forEach(walk); };
  walk({ ...P.doc, plugins: null }); if (!Object.keys(uses).length) return;
  let list = []; try { list = (await jget('/api/plugins')).plugins; } catch { }
  for (const [id, what] of Object.entries(uses)) { const pl = list.find(x => x.id === id);
    toast(`This project uses the plug-in “${pl?.name || id}” (${[...what].slice(0, 4).join(', ')}${what.size > 4 ? '…' : ''}), which ${!pl ? 'isn’t installed' : pl.enabled ? 'didn’t load' : 'is switched off'}. Its instruments play the default synth and its effects are skipped.`, 'warn'); }
}
