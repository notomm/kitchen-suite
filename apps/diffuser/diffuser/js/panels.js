// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Modular panels (like Adobe) inside Blender-style workspaces (guide §2.6-2.7).
// Every panel is a tab in a dock; tabs can be dragged between docks, dock edges
// resized, and the whole arrangement saved as a workspace.
import { $, $$, h, esc, icon, menu, ask, toast, confirmBox, uid } from './ui.js';
import { bus, S, SET, setSetting, APP } from './state.js';
import { bridge } from './bridge.js';

export const PANELS = {};   // id -> {id, title, icon, dock, doc, tip, create, el, inst}
export function registerPanel(p) { PANELS[p.id] = p; }

const DOCKS = ['left', 'centre', 'right', 'bottom'];
export const BUILTIN = {
  layout: { id: 'layout', name: 'Layout', builtin: true, tip: 'Build the scene: import models, place nodes, light it and set keys.', layout: {
    left: { tabs: ['scene', 'assets'], active: 'scene', size: 260 }, centre: { tabs: ['viewport'], active: 'viewport' },
    right: { tabs: ['inspector', 'world'], active: 'inspector', size: 310 }, bottom: { tabs: ['animation'], active: 'animation', size: 230 } } },
  animation: { id: 'animation', name: 'Animation', builtin: true, tip: 'A big timeline for keys, easing and Bezier curves, like Godot\'s AnimationPlayer.', layout: {
    left: { tabs: ['scene'], active: 'scene', size: 220 }, centre: { tabs: ['viewport'], active: 'viewport' },
    right: { tabs: ['inspector'], active: 'inspector', size: 300 }, bottom: { tabs: ['animation'], active: 'animation', size: 380 } } },
  effects: { id: 'effects', name: 'Effects', builtin: true, tip: 'Build particle effects: the node graph below, the effect in the viewport, its settings on the right.', layout: {
    left: { tabs: ['scene', 'assets'], active: 'scene', size: 230 }, centre: { tabs: ['viewport'], active: 'viewport' },
    right: { tabs: ['inspector', 'bake', 'world'], active: 'inspector', size: 330 }, bottom: { tabs: ['nodes', 'animation'], active: 'nodes', size: 330 } } },
  quickfx: { id: 'quickfx', name: 'Quick FX', builtin: true, tip: 'One-click game effects for Godot: pick an effect, tweak it, draw its sprite, export.', layout: {
    left: { tabs: ['fxgallery', 'scene'], active: 'fxgallery', size: 250 }, centre: { tabs: ['viewport'], active: 'viewport' },
    right: { tabs: ['quickfx', 'inspector'], active: 'quickfx', size: 330 }, bottom: { tabs: ['sprites', 'animation'], active: 'sprites', size: 320 } } },
  world: { id: 'world', name: 'World', builtin: true, tip: 'Light the scene and set its world in one place: lights and global illumination, sky, HDRI, ambient occlusion, fog, screen shaders, materials and render settings.', layout: {
    left: { tabs: ['lighting', 'scene', 'kits'], active: 'lighting', size: 300 }, centre: { tabs: ['viewport'], active: 'viewport' },
    right: { tabs: ['world', 'render', 'bake', 'inspector'], active: 'world', size: 340 }, bottom: { tabs: ['matlib', 'animation'], active: 'matlib', size: 230 } } },
  rendering: { id: 'rendering', name: 'Rendering', builtin: true, tip: 'Path-traced preview and final renders, like Blender\'s Rendering workspace.', layout: {
    left: { tabs: ['scene', 'kits'], active: 'scene', size: 240 }, centre: { tabs: ['viewport', 'result'], active: 'viewport' },
    right: { tabs: ['render', 'bake', 'world', 'inspector'], active: 'render', size: 330 }, bottom: { tabs: ['animation'], active: 'animation', size: 190 } } },
};
const clone = (o) => JSON.parse(JSON.stringify(o));
let W = { list: [], active: 'layout' };   // workspaces
let L = null;                               // the live layout
let themeReturn = null;

export function initWorkspaces() {
  const saved = SET.reopenLayout && SET.workspaces;
  W.list = Object.values(BUILTIN).map(clone);
  if (saved?.list) {
    for (const w of saved.list) {
      const b = W.list.find((x) => x.id === w.id);
      if (b) b.layout = sanitizeLayout(w.layout) || b.layout; else W.list.push({ ...w, builtin: false, layout: sanitizeLayout(w.layout) || clone(BUILTIN.layout.layout) });
    }
  }
  W.active = saved?.active && W.list.find((w) => w.id === saved.active) ? saved.active : 'layout';
  L = clone(W.list.find((w) => w.id === W.active).layout);
  renderTabs(); renderDocks();
}
function sanitizeLayout(l) {
  if (!l || typeof l !== 'object') return null;
  const out = {}; const seen = new Set();
  for (const d of DOCKS) {
    const s = l[d] || {}; const tabs = (s.tabs || []).filter((t) => PANELS[t] && t !== 'theme' && !seen.has(t) && seen.add(t));
    out[d] = { tabs, active: tabs.includes(s.active) ? s.active : tabs[0] || null, size: Math.max(120, Math.min(900, +s.size || 260)) };
  }
  if (!seen.has('viewport')) { out.centre.tabs.unshift('viewport'); out.centre.active ||= 'viewport'; }
  return out;
}
function persist() {
  if (W.active !== 'theme') { const cur = W.list.find((w) => w.id === W.active); if (cur) cur.layout = clone(L); }
  setSetting('workspaces', { active: W.active === 'theme' ? (themeReturn || 'layout') : W.active, list: W.list.map((w) => ({ id: w.id, name: w.name, layout: w.layout })) });
}
export const activeWorkspace = () => W.active;
export const workspaces = () => W.list;

// ---------- rendering ----------
export function renderTabs() {
  const host = $('#ws-tabs'); if (!host) return;
  host.innerHTML = '';
  const edge = () => { host.classList.toggle('ovf-l', host.scrollLeft > 2); host.classList.toggle('ovf-r', host.scrollLeft + host.clientWidth < host.scrollWidth - 2); };   // faded edges show there are more tabs
  if (!host.__wheel) { host.__wheel = true; host.addEventListener('wheel', (e) => { if (host.scrollWidth > host.clientWidth) { host.scrollLeft += e.deltaY || e.deltaX; e.preventDefault(); } }, { passive: false }); host.addEventListener('scroll', edge); window.addEventListener('resize', edge); }
  requestAnimationFrame(() => { host.querySelector('.ws-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); edge(); });
  for (const w of W.list) {
    const t = h(`<div class="ws-tab ${W.active === w.id ? 'active' : ''}" data-tip="${esc(w.tip || 'Your own workspace. Right-click for rename, update, export and delete.')}" data-doc="workspaces">${esc(w.name)}</div>`);
    t.onclick = () => switchWorkspace(w.id);
    t.oncontextmenu = (e) => wsMenu(e, w);
    host.appendChild(t);
  }
  const add = h(`<button id="ws-add" class="flat icon" data-tip="Save the current layout as a new workspace." data-doc="workspaces">${icon('plus')}</button>`);
  add.onclick = saveWorkspaceAs; host.appendChild(add);
  const th = h(`<div class="ws-tab theme ${W.active === 'theme' ? 'active' : ''}" data-tip="Colours, font, roundness and wallpaper of the whole interface." data-doc="theme">Customize Theme</div>`);
  th.onclick = () => (W.active === 'theme' ? leaveTheme() : switchWorkspace('theme'));
  host.appendChild(th);
}
function wsMenu(e, w) {
  menu(e, [
    ['Switch to "' + w.name + '"', () => switchWorkspace(w.id), '', W.active === w.id, 0, 'layout-dashboard'],
    ['Update "' + w.name + '" with this layout', () => { w.layout = clone(L); persist(); toast(`Workspace "${esc(w.name)}" updated.`); }, '', W.active === 'theme', 0, 'save'],
    ['Rename…', async () => { const r = await ask('Rename workspace', [{ key: 'n', label: 'Name', value: w.name }]); if (r?.n) { w.name = r.n; renderTabs(); persist(); } }, '', 0, 0, 'pencil'],
    ['Duplicate', () => { const c = { ...clone(w), id: uid('ws'), name: w.name + ' copy', builtin: false }; W.list.push(c); persist(); switchWorkspace(c.id); }, '', 0, 0, 'copy'],
    ['Export workspace…', () => exportWorkspace(w), '', 0, 0, 'upload'],
    null,
    ['Reset to default', () => resetWorkspace(w), '', !w.builtin, 0, 'rotate-ccw'],
    ['Delete', async () => { if (await confirmBox(`Delete the workspace "${w.name}"?`, 'Only the layout is deleted. Your project is not touched.', 'Delete')) { W.list = W.list.filter((x) => x !== w); if (W.active === w.id) switchWorkspace('layout'); renderTabs(); persist(); } }, 'Del', w.builtin, 0, 'trash-2'],
  ]);
}
function ensurePanel(id) {
  const p = PANELS[id]; if (!p) return null;
  if (!p.el) { p.el = h(`<div class="panel" data-panel="${id}" ${p.doc ? `data-doc="${p.doc}"` : ''}></div>`); p.inst = p.create(p.el) || {}; }
  return p;
}
export function renderDocks() {
  const app = $('#app'), main = $('#main');
  for (const d of DOCKS) {
    const dock = $('#dock-' + d); const s = L[d];
    dock.classList.toggle('empty', !s.tabs.length);
    let tabsEl = $('.dock-tabs', dock), body = $('.dock-body', dock);
    if (!tabsEl) { tabsEl = h('<div class="dock-tabs"></div>'); body = h('<div class="dock-body"></div>'); dock.append(tabsEl, body); bindDockDrop(dock, d); }
    tabsEl.innerHTML = '';
    for (const id of s.tabs) {
      const p = ensurePanel(id); if (!p) continue;
      const t = h(`<div class="dock-tab ${s.active === id ? 'active' : ''}" draggable="true" data-tab="${id}" data-tip="${esc(p.tip || p.title)} Drag the tab to another dock to move the panel." ${p.doc ? `data-doc="${p.doc}"` : ''}>${icon(p.icon)}${esc(p.title)}${id !== 'viewport' && id !== 'theme' ? `<span class="x" data-tip="Hide this panel (Window ▾ shows it again).">${icon('x')}</span>` : ''}</div>`);
      t.onclick = (e) => { if (e.target.closest('.x')) { hidePanel(id); return; } s.active = id; renderDocks(); persist(); };
      t.oncontextmenu = (e) => menu(e, [
        ...DOCKS.filter((x) => x !== d).map((x) => ['Move to ' + x + ' dock', () => movePanel(id, x), '', 0, 0, x === 'centre' ? 'app-window' : 'panel-' + x]),
        null, ['Hide panel', () => hidePanel(id), '', id === 'viewport', 0, 'eye-off'],
      ]);
      t.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-panel', id); e.dataTransfer.effectAllowed = 'move'; document.body.classList.add('dragging-tab'); });
      t.addEventListener('dragend', () => document.body.classList.remove('dragging-tab'));
      tabsEl.appendChild(t);
    }
    if (s.tabs.length) {   // the "⋯" panel menu, like Pan
      const more = h(`<button class="dock-more" data-tip="Panel options: move this panel to another dock or hide it." data-doc="panels">${icon('ellipsis')}</button>`);
      more.onclick = (e) => { const id = s.active; menu(e, [...DOCKS.filter((x) => x !== d).map((x) => ['Move "' + (PANELS[id]?.title || id) + '" to the ' + x + ' dock', () => movePanel(id, x), '', 0, 0, x === 'centre' ? 'app-window' : 'panel-' + x]), null, ['Hide "' + (PANELS[id]?.title || id) + '"', () => hidePanel(id), '', id === 'viewport', 0, 'eye-off']], { below: more }); };
      tabsEl.appendChild(more);
    }
    for (const id of s.tabs) { const p = ensurePanel(id); if (p && p.el.parentElement !== body) body.appendChild(p.el); }
    for (const pel of $$('.panel', body)) { const id = pel.dataset.panel; const shown = id === s.active && s.tabs.includes(id); pel.classList.toggle('shown', shown); if (!s.tabs.includes(id)) pel.remove(); }
    const ap = PANELS[s.active]; if (ap?.inst?.onShow) ap.inst.onShow();
  }
  main.classList.toggle('no-left', !L.left.tabs.length); main.classList.toggle('no-right', !L.right.tabs.length);
  app.classList.toggle('no-bottom', !L.bottom.tabs.length);
  document.documentElement.style.setProperty('--left-w', L.left.size + 'px');
  document.documentElement.style.setProperty('--right-w', L.right.size + 'px');
  document.documentElement.style.setProperty('--bottom-h', L.bottom.size + 'px');
  bus.emit('layout');
}
function bindDockDrop(dock, d) {
  dock.addEventListener('dragover', (e) => { if (![...e.dataTransfer.types].includes('text/x-panel')) return; e.preventDefault(); dock.classList.add('drop-hl'); });
  dock.addEventListener('dragleave', (e) => { if (!dock.contains(e.relatedTarget)) dock.classList.remove('drop-hl'); });
  dock.addEventListener('drop', (e) => {
    const id = e.dataTransfer.getData('text/x-panel'); dock.classList.remove('drop-hl'); document.body.classList.remove('dragging-tab');
    if (!id) return; e.preventDefault(); e.stopPropagation();
    const before = e.target.closest('.dock-tab')?.dataset.tab;
    movePanel(id, d, before);
  });
}
export function movePanel(id, to, before) {
  for (const d of DOCKS) { const s = L[d]; s.tabs = s.tabs.filter((t) => t !== id); if (s.active === id) s.active = s.tabs[0] || null; }
  const s = L[to]; const i = before ? s.tabs.indexOf(before) : -1;
  if (i >= 0) s.tabs.splice(i, 0, id); else s.tabs.push(id);
  s.active = id; renderDocks(); persist();
}
export function hidePanel(id) {
  if (id === 'viewport') return;
  for (const d of DOCKS) { const s = L[d]; if (s.tabs.includes(id)) { s.tabs = s.tabs.filter((t) => t !== id); if (s.active === id) s.active = s.tabs[0] || null; } }
  renderDocks(); persist();
}
export function showPanel(id, focus = true) {
  const where = DOCKS.find((d) => L[d].tabs.includes(id));
  if (where) { if (focus) { L[where].active = id; renderDocks(); } return; }
  const d = PANELS[id].dock || 'right'; L[d].tabs.push(id); L[d].active = id; renderDocks(); persist();
}
export const isPanelShown = (id) => DOCKS.some((d) => L[d].tabs.includes(id));
export function togglePanel(id) { isPanelShown(id) ? hidePanel(id) : showPanel(id); }

// ---------- splitters ----------
export function initSplitters() {
  for (const sp of $$('.splitter')) {
    sp.addEventListener('mousedown', (e) => {
      e.preventDefault(); const which = sp.dataset.split; sp.classList.add('drag');
      const sx = e.clientX, sy = e.clientY, start = L[which].size;
      const mv = (ev) => {
        const v = which === 'left' ? start + ev.clientX - sx : which === 'right' ? start - (ev.clientX - sx) : start - (ev.clientY - sy);
        L[which].size = Math.max(140, Math.min(which === 'bottom' ? innerHeight - 200 : innerWidth * 0.45, v));
        document.documentElement.style.setProperty(`--${which === 'bottom' ? 'bottom-h' : which + '-w'}`, L[which].size + 'px');
      };
      const up = () => { sp.classList.remove('drag'); removeEventListener('mousemove', mv); removeEventListener('mouseup', up); persist(); bus.emit('layout'); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up);
    });
    sp.addEventListener('dblclick', () => { const w = sp.dataset.split; const id = L[w].active; if (id) hidePanelsOf(w); });
  }
}
function hidePanelsOf(d) { L[d].tabs = L[d].tabs.filter((t) => t === 'viewport'); renderDocks(); persist(); toast('Panels hidden. Window ▾ shows them again.'); }

// ---------- switching ----------
export function switchWorkspace(id) {
  if (id === 'theme') {
    if (W.active !== 'theme') { persist(); themeReturn = W.active; }
    W.active = 'theme';
    L = clone(W.list.find((w) => w.id === themeReturn)?.layout || BUILTIN.layout.layout);
    for (const d of DOCKS) L[d].tabs = L[d].tabs.filter((t) => t !== 'theme');
    L.right.tabs.unshift('theme'); L.right.active = 'theme'; L.right.size = Math.max(L.right.size, 330);
    renderTabs(); renderDocks(); bus.emit('workspace', 'theme'); return;
  }
  const w = W.list.find((x) => x.id === id); if (!w) return;
  if (W.active !== 'theme') persist();
  W.active = id; S.workspace = id; L = sanitizeLayout(clone(w.layout)) || clone(w.layout);   // panels of add-ons that are off drop out
  renderTabs(); renderDocks(); persist(); bus.emit('workspace', id);
}
export function leaveTheme() { switchWorkspace(themeReturn || 'layout'); }
export async function saveWorkspaceAs() {
  const r = await ask('Save workspace as', [{ key: 'n', label: 'Name', value: 'My workspace' }], { expl: 'Keeps the panels, their docks and sizes as a new tab. Right-click the tab later to update, export or delete it.' });
  if (!r?.n) return;
  const w = { id: uid('ws'), name: r.n, builtin: false, layout: clone(L) };
  for (const d of DOCKS) w.layout[d].tabs = w.layout[d].tabs.filter((t) => t !== 'theme');
  W.list.push(w); W.active = w.id; renderTabs(); persist(); toast(`Workspace "${esc(r.n)}" saved.`);
}
export function updateWorkspace() { const w = W.list.find((x) => x.id === W.active); if (!w) return; w.layout = clone(L); persist(); toast(`Workspace "${esc(w.name)}" updated.`); }
export function resetWorkspace(w = W.list.find((x) => x.id === W.active)) {
  if (!w) return;
  if (w.builtin) w.layout = clone(BUILTIN[w.id].layout);
  if (W.active === w.id) { L = clone(w.layout); renderDocks(); }
  persist(); toast(`Workspace "${esc(w.name)}" reset.`);
}
export function resetAllLayouts() { W.list = Object.values(BUILTIN).map(clone); W.active = 'layout'; L = clone(BUILTIN.layout.layout); renderTabs(); renderDocks(); persist(); }
export async function exportWorkspace(w = W.list.find((x) => x.id === W.active)) {
  if (!w) return;
  const data = JSON.stringify({ format: 'diffuser-workspace', version: 1, app: APP.name, name: w.name, layout: W.active === w.id ? L : w.layout }, null, 1);
  const p = await bridge.saveDialog({ title: 'Export workspace', defaultPath: w.name.replace(/[^\w .-]/g, '') + '.diffuser-workspace.json', filters: [{ name: 'Diffuser workspace', extensions: ['json'] }] });
  if (p) { await bridge.writeFile(p, new TextEncoder().encode(data)); toast('Workspace exported.'); }
}
export function importWorkspaceBytes(u8, name) {
  let o; try { o = JSON.parse(new TextDecoder().decode(u8)); } catch { throw new Error(`"${name}" could not be read.`); }
  if (o.format !== 'diffuser-workspace') throw new Error('This is not a Diffuser workspace file (.diffuser-workspace.json).');
  const lay = sanitizeLayout(o.layout); if (!lay) throw new Error('This workspace file has no layout.');
  const w = { id: uid('ws'), name: String(o.name || 'Imported').slice(0, 40), builtin: false, layout: lay };
  W.list.push(w); switchWorkspace(w.id); toast(`Workspace "${esc(w.name)}" imported.`);
}
export async function importWorkspace() {
  const [f] = await bridge.openFiles({ title: 'Import workspace', filters: [{ name: 'Diffuser workspace', extensions: ['json'] }], multiple: false });
  if (f) try { importWorkspaceBytes(f.data, f.name); } catch (e) { toast(esc(e.message), 'warn'); }
}
export function workspaceMenuItems() {
  const cur = W.list.find((x) => x.id === W.active);
  return [
    { head: 'Workspaces' },
    ...W.list.map((w) => [w.name, () => switchWorkspace(w.id), '', 0, W.active === w.id, 0]),
    null,
    ['Save workspace as…', saveWorkspaceAs, '', 0, 0, 'plus'],
    ['Update "' + (cur?.name || '') + '"', updateWorkspace, '', !cur, 0, 'save'],
    ['Reset this workspace', () => resetWorkspace(), '', !cur?.builtin, 0, 'rotate-ccw'],
    ['Reset all layouts', resetAllLayouts, '', 0, 0, 'history'],
    null,
    ['Export workspace…', () => exportWorkspace(), '', !cur, 0, 'upload'],
    ['Import workspace…', importWorkspace, '', 0, 0, 'download'],
  ];
}
export function windowMenuItems() {
  return [{ head: 'Panels' }, ...Object.values(PANELS).filter((p) => p.id !== 'theme').map((p) => [p.title, () => togglePanel(p.id), p.sc || '', p.id === 'viewport', isPanelShown(p.id), p.icon])];
}
