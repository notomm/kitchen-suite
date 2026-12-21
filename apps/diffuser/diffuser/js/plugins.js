// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// JavaScript plug-ins from DiffuserData\plugins\<id>\ (plugin.json + main module).
// A plug-in exports activate(diffuser) and adds items to the registries below.
import * as THREE from 'three';
import { h, toast, ask, confirmBox, esc } from './ui.js';
import { SET, setSetting, bus, APP } from './state.js';
import { bridge } from './bridge.js';
import { P, node, addNode, checkpoint, markDirty } from './doc.js';
import { registerPanel, renderDocks } from './panels.js';
import { select } from './viewport.js';
import { S } from './state.js';

export const REG = { menuItems: [] };
let loaded = [];
export async function pluginList() {
  const list = (await bridge.listPlugins()) || [];
  return list.map((p) => ({ ...p, enabled: !!SET.plugins?.[p.id], error: loaded.find((l) => l.id === p.id)?.error }));
}
export function setPluginEnabled(id, on) { setSetting('plugins', { ...(SET.plugins || {}), [id]: on }); }

function api(p) {
  return {
    version: APP.version, plugin: { id: p.id, name: p.name }, THREE,
    get doc() { return P.doc; }, node, selected: () => S.sel.slice(), select,
    addNode: (type, opts) => { const n = addNode(type, opts || {}); markDirty(); return n; },
    pushUndo: checkpoint, changed: () => markDirty(),
    on: (ev, fn) => bus.on(ev, fn),
    addMenuItem: (label, run, shortcutText = '') => REG.menuItems.push({ label, run, sc: shortcutText, plugin: p.name }),
    addPanel: ({ id, title, icon = 'puzzle', dock = 'right', render }) => {
      registerPanel({ id: 'plugin-' + p.id + '-' + id, title, icon, dock, tip: `${title} (plug-in ${p.name}).`, create: (el) => { const body = h('<div class="pane-scroll"></div>'); el.appendChild(body); render(body); return { onShow: () => render(body) }; } });
    },
    toast, ask, confirm: (msg) => confirmBox(p.name, esc(msg)),
  };
}
export async function loadPlugins() {
  if (!bridge.native) return;
  const list = await pluginList();
  for (const p of list) {
    if (!p.enabled) continue;
    try {
      const mod = await import(/* @vite-ignore */ p.url);
      if (typeof mod.activate !== 'function') throw new Error('no activate() export');
      await mod.activate(api(p));
      loaded.push({ id: p.id });
    } catch (e) { loaded.push({ id: p.id, error: e.message }); toast(`Plug-in "${esc(p.name)}" did not start: ${esc(e.message)}`, 'warn'); console.error(e); }
  }
  if (loaded.length) renderDocks();
}
