// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spatula layout: workspaces made of modular panels, like Adobe apps (the same system as Pan's).
// A workspace = a name + the editor in the middle (the Viewport, or the Mocap video) + where its panels are.
// Panels live in docks (left, right, bottom) as tab groups, or float. Drag a panel's tab to move it,
// Window ▾ shows/hides panels, Workspace ▾ creates and manages workspaces. Customize Theme is always the last tab.
import { $, $$, esc, SET, setSetting, menu, menuAt, ask, confirmBox, toast, download } from './ui.js';
import { ic } from './icons.js';

const ALL = null;
export const EDITORS = { stage: 'Viewport', mocap: 'Mocap video', tree: 'Animation Tree' };
// every panel: title, icon, the editors it works in (null = all), its manual section
export const PANELS = {
  scene: { title: 'Scene', icon: 'list-tree', editors: ALL, doc: 'scene-panel' },
  assets: { title: 'Assets', icon: 'package', editors: ALL, doc: 'assets-panel' },
  inspector: { title: 'Inspector', icon: 'sliders-horizontal', editors: ALL, doc: 'inspector' },
  animation: { title: 'Animation', icon: 'film', editors: ALL, doc: 'timeline' },
  history: { title: 'History', icon: 'history', editors: ALL, doc: 'history' },
  rig: { title: 'Rig', icon: 'person-standing', editors: ALL, doc: 'rigging' },
  kits: { title: 'Kits', icon: 'boxes', editors: ALL, doc: 'kits' },
  face: { title: 'Face', icon: 'smile', editors: ALL, doc: 'face-editor' },
};
const G = (...tabs) => ({ tabs, act: tabs[0], size: 1 });
const L = (l, r, b = [], o = {}) => ({ L: { w: 290, groups: l }, R: { w: 330, groups: r }, B: { h: 250, groups: b }, F: [], hide: {}, ...o });
// the built-in workspaces, in tab order (Customize Theme always comes after all of them)
export const BUILTIN = [
  { id: 'layout', name: 'Layout', editor: 'stage', doc: 'ws-layout', desc: 'Bring in models and pictures, place them, look around' },
  { id: 'rigging', name: 'Rigging', editor: 'stage', doc: 'rigging', desc: 'Auto-rig models, pose bones with IK, retarget Mixamo animations, fix loops and feet' },
  { id: 'animate', name: 'Animation', editor: 'stage', doc: 'ws-animation', desc: 'A big timeline under the viewport: keys, tracks and curves' },
  { id: 'tree', name: 'Animation Tree', editor: 'tree', doc: 'animation-tree', desc: 'Godot AnimationTree: states, transitions, blend spaces and a live preview' },
  { id: 'mocap', name: 'Mocap', editor: 'mocap', doc: 'mocap', gated: true, desc: 'Motion capture from a video, on this computer (needs the local model)' },
];
const DEFAULTS = {
  layout: () => L([G('scene', 'history'), G('assets')], [G('inspector')], [G('animation')]),
  rigging: () => L([G('scene', 'assets', 'history')], [{ ...G('rig', 'kits'), size: 1.1 }, G('inspector')], [G('animation')]),
  animate: () => L([G('scene', 'assets', 'history')], [G('inspector', 'rig', 'kits')], [G('animation')], { B: { h: 400, groups: [G('animation')] } }),
  mocap: () => L([G('scene', 'assets')], [G('inspector')], [G('animation')]),
  tree: () => L([G('scene', 'assets')], [G('inspector')], [G('animation')], { B: { h: 200, groups: [G('animation')] } }),
};
/** extension hook: another module adds a built-in workspace (its tab comes after the others) with its default layout */
export function registerWorkspace(def, layout) { if (BUILTIN.some(w => w.id === def.id)) return; BUILTIN.push(def); DEFAULTS[def.id] = layout; }
/** extension hook: another module adds a panel (Window ▾ lists it) */
export function registerPanel(id, def) { PANELS[id] ||= def; }
const clone = (o) => JSON.parse(JSON.stringify(o));
let cur = null, wsId = null, editor = null, hooks = {};
export const setLayoutHooks = (h) => Object.assign(hooks, h);

// ---------------------------------------------------------------- workspaces
export const customs = () => SET.workspaces || [];
export const allWorkspaces = () => [...BUILTIN.filter(w => !(SET.hidden_ws || []).includes(w.id)), ...customs()];
export const wsDef = (id) => BUILTIN.find(w => w.id === id) || customs().find(w => w.id === id);
export const currentWs = () => wsId;
export function defaultLayout(id) { const d = wsDef(id); const f = DEFAULTS[id] || DEFAULTS[d?.editor] || DEFAULTS.layout; return f(); }
function layoutOf(id) { const l = SET.layouts?.[id]; return l ? fix(clone(l), wsDef(id)?.editor) : defaultLayout(id); }
// tidy a stored layout: unknown or misplaced panels out, every panel once, empty groups dropped
function fix(l, ed) {
  const seen = new Set(), ok = (id) => PANELS[id] && !seen.has(id) && (seen.add(id), true);
  for (const k of ['L', 'R', 'B']) { l[k] ||= { groups: [] }; l[k].groups = (l[k].groups || []).map(g => ({ ...g, tabs: (g.tabs || []).filter(ok) })).filter(g => g.tabs.length); for (const g of l[k].groups) if (!g.tabs.includes(g.act)) g.act = g.tabs[0]; }
  l.F = (l.F || []).filter(f => ok(f.id)); l.hide ||= {}; return l;
}
let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => setSetting('layouts', { ...(SET.layouts || {}), [wsId]: clone(cur) }), 300); }

// ---------------------------------------------------------------- rendering
const store = () => $('#panelStore');
const pel = (id) => $(`#panelStore > [data-panel="${id}"], .dock [data-panel="${id}"], #floatLayer [data-panel="${id}"]`);
const fits = (id, ed = editor) => !PANELS[id]?.editors || PANELS[id].editors.includes(ed);
export const visiblePanels = () => cur ? [...['L', 'R', 'B'].flatMap(k => cur[k].groups.flatMap(g => g.tabs)), ...cur.F.map(f => f.id)].filter(id => fits(id)) : [];
export const isShown = (id) => { if (!cur) return false; if (cur.F.some(f => f.id === id)) return fits(id); for (const k of ['L', 'R', 'B']) for (const g of cur[k].groups) if (g.act === id && !cur.hide[k]) return fits(id); return false; };

/** Switch to a workspace's panels. Called by the app after it switched the editor. */
export function applyLayout(id, ed) { wsId = id; editor = ed; cur = layoutOf(id); render(); }
export function render() {
  if (!cur) return;
  for (const p of $$('.dock .pnl, #floatLayer .pnl')) store().appendChild(p);
  $('#floatLayer').innerHTML = '';
  const root = document.documentElement.style, body = document.body;
  root.setProperty('--leftW', (cur.L.w || 310) + 'px'); root.setProperty('--rightW', (cur.R.w || 340) + 'px'); root.setProperty('--bottomH', (cur.B.h || 190) + 'px');
  for (const k of ['L', 'R', 'B']) {
    const dock = $('#dock' + k), box = $('.dgroups', dock), groups = cur[k].groups.map(g => ({ ...g, tabs: g.tabs.filter(t => fits(t)) })).filter(g => g.tabs.length);
    box.innerHTML = '';
    groups.forEach((g, gi) => {
      const real = cur[k].groups.find(x => x.tabs.includes(g.tabs[0])), act = g.tabs.includes(real.act) ? real.act : g.tabs[0];
      const el = document.createElement('div'); el.className = 'grp'; el.dataset.dock = k; el.dataset.g = cur[k].groups.indexOf(real); el.style.flexGrow = real.size || 1;
      el.innerHTML = `<div class="gtabs">${g.tabs.map(t => `<button class="gtab ${t === act ? 'on' : ''}" data-p="${t}" data-doc="${PANELS[t].doc}" title="${esc(PANELS[t].title)}: click to show, drag to move it to another place (or out, to make it float)">${ic(PANELS[t].icon, 13)}<span>${esc(PANELS[t].title)}</span><i class="gx" title="Close this panel (Window ▾ brings it back)">${ic('x', 11)}</i></button>`).join('')}<span class="gsp"></span><button class="gmenu" title="Panel options: move, float, close">${ic('ellipsis', 14)}</button></div><div class="gbody"></div>`;
      const pe = pel(act); if (pe) $('.gbody', el).appendChild(pe);
      box.appendChild(el);
      if (gi < groups.length - 1) { const sp = document.createElement('div'); sp.className = k === 'B' ? 'gsplit v' : 'gsplit'; box.appendChild(sp); }
      if (pe) hooks.shown?.(act);
    });
    dock.classList.toggle('empty', !groups.length);
  }
  const lOff = cur.hide.L || !$('#dockL .grp'), rOff = cur.hide.R || !$('#dockR .grp'), bOff = cur.hide.B || !$('#dockB .grp');
  body.classList.toggle('noLeft', lOff); body.classList.toggle('noRight', rOff && !body.classList.contains('themews')); body.classList.toggle('noBottom', bOff);
  for (const f of cur.F) if (fits(f.id)) floatWin(f);
  wireDocks(); hooks.changed?.();
}
function floatWin(f) {
  const w = document.createElement('div'); w.className = 'fwin'; w.style.cssText = `left:${Math.max(0, Math.min(innerWidth - 120, f.x))}px;top:${Math.max(44, Math.min(innerHeight - 60, f.y))}px;width:${f.w || 320}px;height:${f.h || 360}px`;
  w.innerHTML = `<div class="fhead" title="Drag to move · drag the tab onto a dock to put it back">${ic(PANELS[f.id].icon, 13)}<b class="gtab fl" data-p="${f.id}">${esc(PANELS[f.id].title)}</b><span class="gsp"></span><button class="ghost" data-dockit title="Put it back in its usual place">${ic('arrow-down-to-line', 13)}</button><button class="ghost" data-close title="Close">${ic('x', 13)}</button></div><div class="gbody"></div>`;
  const pe = pel(f.id); if (pe) $('.gbody', w).appendChild(pe);
  $('#floatLayer').appendChild(w); hooks.shown?.(f.id);
  $('.fhead', w).onpointerdown = (e) => {
    if (e.target.closest('button') || e.target.closest('.gtab')) return; e.preventDefault(); const sx = e.clientX - w.offsetLeft, sy = e.clientY - w.offsetTop;
    const mv = (ev) => { w.style.left = Math.max(0, ev.clientX - sx) + 'px'; w.style.top = Math.max(44, ev.clientY - sy) + 'px'; };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); f.x = w.offsetLeft; f.y = w.offsetTop; save(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  new ResizeObserver(() => { if (!w.isConnected) return; const nw = w.offsetWidth, nh = w.offsetHeight; if (Math.abs(nw - (f.w || 0)) > 2 || Math.abs(nh - (f.h || 0)) > 2) { f.w = nw; f.h = nh; save(); hooks.resized?.(); } }).observe(w);
  $('[data-close]', w).onclick = () => closePanel(f.id); $('[data-dockit]', w).onclick = () => { removeFrom(f.id); placeDefault(f.id); render(); save(); };
}

// ---------------------------------------------------------------- editing the layout
function removeFrom(id) {
  cur.F = cur.F.filter(f => f.id !== id);
  for (const k of ['L', 'R', 'B']) { for (const g of cur[k].groups) { const i = g.tabs.indexOf(id); if (i >= 0) { g.tabs.splice(i, 1); if (g.act === id) g.act = g.tabs[Math.max(0, i - 1)]; } } cur[k].groups = cur[k].groups.filter(g => g.tabs.length); }
}
function placeDefault(id) {
  const d = defaultLayout(wsId); for (const k of ['L', 'R', 'B']) for (const [gi, g] of d[k].groups.entries()) if (g.tabs.includes(id)) { const tg = cur[k].groups[gi] || cur[k].groups[cur[k].groups.length - 1]; if (tg) { tg.tabs.push(id); tg.act = id; } else cur[k].groups.push(G(id)); cur.hide[k] = false; return; }
  // Face: a tab next to Rig (else next to the Inspector) on the right
  if (id === 'face') { const g = cur.R.groups.find(x => x.tabs.includes('rig')) || cur.R.groups.find(x => x.tabs.includes('inspector')); if (g) { g.tabs.push(id); g.act = id; return; } }
  const k = id === 'inspector' || id === 'rig' || id === 'face' ? 'R' : id === 'animation' ? 'B' : 'L';
  if (k === 'R' && cur.R.groups.length) cur.R.groups.push(G(id)); else if (cur[k].groups[0]) { cur[k].groups[0].tabs.push(id); cur[k].groups[0].act = id; } else cur[k].groups.push(G(id));
  cur.hide[k] = false;
}
export function togglePanel(id) { if (!cur) return; if (visiblePanels().includes(id)) removeFrom(id); else placeDefault(id); render(); save(); }
export function closePanel(id) { removeFrom(id); render(); save(); }
/** bring a panel to the front (showing its tab); false if it is not in this workspace */
export function showPanel(id, add = false) {
  if (!cur) return false;
  if (!visiblePanels().includes(id)) { if (!add || !fits(id)) return false; placeDefault(id); }
  for (const k of ['L', 'R', 'B']) for (const g of cur[k].groups) if (g.tabs.includes(id)) { g.act = id; cur.hide[k] = false; }
  render(); save(); return true;
}
function movePanel(id, k, gi = null, at = null, newGroup = false) {
  removeFrom(id); const D = cur[k];
  if (newGroup || gi === null || !D.groups[gi]) D.groups.splice(gi === null ? D.groups.length : Math.max(0, Math.min(gi, D.groups.length)), 0, G(id));
  else { const g = D.groups[gi]; g.tabs.splice(at === null ? g.tabs.length : at, 0, id); g.act = id; }
  cur.hide[k] = false; render(); save();
}
function floatPanel(id, x, y) { removeFrom(id); cur.F.push({ id, x: x - 60, y: y - 14, w: 330, h: 380 }); render(); save(); }

// ---------------------------------------------------------------- mouse: tabs, drag and drop, splitters
function wireDocks() {
  for (const t of $$('.gtab')) {
    t.onpointerdown = (e) => { if (e.button !== 0) return; if (e.target.closest('.gx')) return; startDrag(e, t.dataset.p); };
    const x = $('.gx', t); if (x) x.onclick = (e) => { e.stopPropagation(); closePanel(t.dataset.p); };
    t.oncontextmenu = (e) => { e.preventDefault(); panelMenu(e, t.dataset.p); };
  }
  for (const b of $$('.gmenu')) b.onclick = (e) => { const g = b.closest('.grp'), act = $('.gtab.on', g)?.dataset.p; if (act) panelMenu(e, act, b); };
  for (const sp of $$('.gsplit')) sp.onpointerdown = (e) => {
    e.preventDefault(); const a = sp.previousElementSibling, b = sp.nextElementSibling, v = sp.classList.contains('v'), ga = cur[a.dataset.dock].groups[+a.dataset.g], gb = cur[b.dataset.dock].groups[+b.dataset.g];
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), tot = (ga.size || 1) + (gb.size || 1), span = v ? ra.width + rb.width : ra.height + rb.height, start = v ? ra.left : ra.top;
    const mv = (ev) => { const f = Math.max(0.12, Math.min(0.88, ((v ? ev.clientX : ev.clientY) - start) / span)); ga.size = tot * f; gb.size = tot * (1 - f); a.style.flexGrow = ga.size; b.style.flexGrow = gb.size; hooks.resized?.(); };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
}
function startDrag(e, id) {
  const sx = e.clientX, sy = e.clientY; let drag = false, ghost = null, target = null; const hint = $('#dropHint');
  const tab = e.target.closest('.gtab');
  const mv = (ev) => {
    if (!drag) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 7 || SET.lock_panels) return; drag = true; document.body.classList.add('pdrag'); ghost = document.createElement('div'); ghost.className = 'pghost'; ghost.innerHTML = ic(PANELS[id].icon, 13) + ' ' + esc(PANELS[id].title); document.body.appendChild(ghost); }
    ghost.style.left = ev.clientX + 12 + 'px'; ghost.style.top = ev.clientY + 8 + 'px';
    target = findTarget(ev.clientX, ev.clientY, id); const r = target.rect;
    hint.style.cssText = r ? `display:block;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px` : 'display:none';
    hint.className = target.kind === 'float' ? 'float' : '';
  };
  const up = () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); hint.style.display = 'none'; ghost?.remove(); document.body.classList.remove('pdrag');
    if (!drag) { if (tab && !tab.classList.contains('fl')) showPanel(id); return; }
    const t = target; if (!t) return;
    if (t.kind === 'float') { if (!cur.F.some(f => f.id === id)) floatPanel(id, t.x, t.y); }
    else if (t.kind === 'join') movePanel(id, t.dock, t.g, t.at);
    else movePanel(id, t.dock, t.g, null, true);
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
function findTarget(x, y, id) {
  const el = document.elementFromPoint(x, y); if (!el) return { kind: 'float', x, y };
  const tabs = el.closest('.gtabs'), grp = el.closest('.grp'), dock = el.closest('.dock');
  if (tabs && grp) {
    const btns = $$('.gtab', tabs); let at = btns.length; btns.forEach((b, i) => { const r = b.getBoundingClientRect(); if (x < r.left + r.width / 2 && at === btns.length) at = i; });
    const realTabs = cur[grp.dataset.dock].groups[+grp.dataset.g].tabs, before = btns[at]?.dataset.p; let rat = before ? realTabs.indexOf(before) : realTabs.length;
    return { kind: 'join', dock: grp.dataset.dock, g: +grp.dataset.g, at: rat, rect: tabs.getBoundingClientRect() };
  }
  if (grp) {
    const r = grp.getBoundingClientRect(), k = grp.dataset.dock, g = +grp.dataset.g, horiz = k === 'B', f = horiz ? (x - r.left) / r.width : (y - r.top) / r.height;
    if (f < 0.3) return { kind: 'new', dock: k, g, rect: horiz ? { left: r.left, top: r.top, width: r.width * 0.3, height: r.height } : { left: r.left, top: r.top, width: r.width, height: r.height * 0.3 } };
    if (f > 0.7) return { kind: 'new', dock: k, g: g + 1, rect: horiz ? { left: r.left + r.width * 0.7, top: r.top, width: r.width * 0.3, height: r.height } : { left: r.left, top: r.top + r.height * 0.7, width: r.width, height: r.height * 0.3 } };
    return { kind: 'join', dock: k, g, at: null, rect: r };
  }
  if (dock && dock.offsetParent !== null) return { kind: 'new', dock: dock.dataset.dock, g: null, rect: dock.getBoundingClientRect() };
  return { kind: 'float', x, y, rect: { left: x - 60, top: y - 14, width: 330, height: 380 } };
}
export function panelMenu(e, id, anchor = null) {
  const items = [
    ['Move to the left', () => movePanel(id, 'L', null, null, true), '', false, false, 'arrow-left-to-line'],
    ['Move to the right', () => movePanel(id, 'R', null, null, true), '', false, false, 'arrow-right-to-line'],
    ['Move to the bottom', () => movePanel(id, 'B', null, null, true), '', false, false, 'arrow-down-to-line'],
    ['Float', () => floatPanel(id, innerWidth / 2, innerHeight / 3), '', false, cur.F.some(f => f.id === id), 'picture-in-picture-2'], null,
    [`Close ${PANELS[id].title}`, () => closePanel(id), '', false, false, 'x'],
    [`What is ${PANELS[id].title}?`, () => hooks.docs?.(PANELS[id].doc), '', false, false, 'circle-help']];
  anchor ? menuAt(anchor, items) : menu(e, items);
}
export function setupSplitters() {
  const hook = (sel, k, axis) => {
    const sp = $(sel); sp.onmousedown = (e) => {
      e.preventDefault(); sp.classList.add('drag'); document.body.classList.add(axis === 'y' ? 'resizingY' : 'resizing');
      const top = $('#center').getBoundingClientRect();
      const mv = (ev) => { if (!cur) return; if (k === 'L') cur.L.w = Math.max(200, Math.min(620, ev.clientX)); else if (k === 'R') cur.R.w = Math.max(220, Math.min(620, innerWidth - ev.clientX)); else cur.B.h = Math.max(90, Math.min(top.height - 120, top.bottom - ev.clientY));
        const r = document.documentElement.style; r.setProperty('--leftW', cur.L.w + 'px'); r.setProperty('--rightW', cur.R.w + 'px'); r.setProperty('--bottomH', cur.B.h + 'px'); hooks.resized?.(); };
      const up = () => { sp.classList.remove('drag'); document.body.classList.remove('resizing', 'resizingY'); removeEventListener('mousemove', mv); removeEventListener('mouseup', up); save(); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up);
    };
    sp.ondblclick = () => toggleDock(k);
  };
  hook('#splitL', 'L'); hook('#splitR', 'R'); hook('#splitB', 'B', 'y');
}
export function toggleDock(k) {
  if (!cur) return;
  if (!cur[k].groups.some(g => g.tabs.some(t => fits(t)))) { toast(k === 'B' ? 'The bottom dock is empty: drag a panel there, or use Window ▾' : 'This side has no panels: use Window ▾ to add some'); return; }
  cur.hide[k] = !cur.hide[k]; render(); save();
}
export const dockShown = (k) => !!cur && !cur.hide[k] && cur[k].groups.some(g => g.tabs.some(t => fits(t)));

// ---------------------------------------------------------------- menus
export function windowMenu(btn) {
  const vis = new Set(visiblePanels()), entries = Object.entries(PANELS);
  const here = entries.filter(([id]) => fits(id)), not = entries.filter(([id]) => !fits(id));
  menuAt(btn, [
    ...here.map(([id, p]) => [p.title, () => togglePanel(id), '', false, vis.has(id), p.icon]),
    ...(not.length ? [null, ...not.map(([id, p]) => [`${p.title}  (only in ${p.editors.map(e => EDITORS[e]).join(', ')})`, () => { }, '', true, false, p.icon])] : []), null,
    ['Left dock', () => toggleDock('L'), 'Ctrl+[', false, dockShown('L'), 'panel-left'], ['Right dock', () => toggleDock('R'), 'Ctrl+]', false, dockShown('R'), 'panel-right'], ['Bottom dock', () => toggleDock('B'), '', false, dockShown('B'), 'panel-bottom'],
    ['Lock panels (no dragging)', () => setSetting('lock_panels', !SET.lock_panels), '', false, !!SET.lock_panels, SET.lock_panels ? 'lock' : 'lock-open'], null,
    [`Reset “${wsDef(wsId)?.name}” panels`, () => resetLayout(), '', false, false, 'rotate-ccw']]);
}
export async function resetLayout(id = wsId) { const l = { ...(SET.layouts || {}) }; delete l[id]; await setSetting('layouts', l); if (id === wsId) { cur = defaultLayout(id); render(); } toast('Panels reset'); }

export function workspaceMenu(btn) {
  const d = wsDef(wsId), custom = !!customs().find(w => w.id === wsId);
  menuAt(btn, [
    ...allWorkspaces().map((w, i) => [w.name + (w.gated && !hooks.gateOk?.() ? '  (needs the model)' : ''), () => hooks.use?.(w.id), i < 9 ? 'Ctrl+' + (i + 1) : '', false, w.id === wsId && !document.body.classList.contains('themews'), w.gated && !hooks.gateOk?.() ? 'lock' : custom && w.id === wsId ? 'layout-dashboard' : 'app-window']),
    ['Customize Theme…', () => hooks.theme?.(), '', false, document.body.classList.contains('themews'), 'palette'], null,
    ['New workspace…', () => newWorkspace(), '', false, false, 'plus'],
    [`Duplicate “${d?.name}”…`, () => newWorkspace(true), '', false, false, 'copy'],
    [`Rename “${d?.name}”…`, () => renameWorkspace(wsId), '', !custom, false, 'pencil'],
    [`Delete “${d?.name}”`, () => deleteWorkspace(wsId), '', !custom, false, 'trash-2'],
    [`Reset “${d?.name}” panels`, () => resetLayout(), '', false, false, 'rotate-ccw'], null,
    ['Export workspace…', () => exportWorkspace(), '', false, false, 'download'], ['Import workspace…', () => importWorkspace(), '', false, false, 'upload'],
    ['Show built-in workspaces…', () => builtinChooser(), '', false, false, 'eye'], null,
    ['Take the tour', () => hooks.tour?.(), '', false, false, 'graduation-cap']]);
}
const slug = (n) => 'u-' + (n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ws') + '-' + Date.now().toString(36).slice(-4);
export async function newWorkspace(dup = false) {
  const d = wsDef(wsId);
  const r = await ask(dup ? `Duplicate “${d.name}”` : 'New workspace', [
    { label: 'Name', value: dup ? d.name + ' copy' : '' },
    { label: 'Editor in the middle', type: 'select', value: d.editor, options: Object.entries(EDITORS).map(([value, label]) => ({ value, label })) },
    ...(dup ? [] : [{ label: 'Panels', type: 'select', value: 'copy', options: [{ value: 'copy', label: 'Copy the panels I have now' }, { value: 'default', label: 'Start from that editor’s usual panels' }] }]),
    { type: 'note', label: 'A workspace remembers which panels you show and where. It appears as a tab at the top; Window ▾ adds or removes panels.' }], 'Create');
  if (!r || !r[0].trim()) return;
  const w = { id: slug(r[0]), name: r[0].trim().slice(0, 30), editor: r[1] };
  const lay = (dup || r[2] === 'copy') ? clone(cur) : (DEFAULTS[w.editor] || DEFAULTS.layout)();
  await setSetting('workspaces', [...customs(), w]); await setSetting('layouts', { ...(SET.layouts || {}), [w.id]: fix(lay, w.editor) });
  hooks.tabs?.(); hooks.use?.(w.id); toast(`Workspace “${w.name}” created`);
}
export async function renameWorkspace(id) {
  const w = customs().find(x => x.id === id); if (!w) return toast('Built-in workspaces keep their names: duplicate it to make your own', 'warn');
  const r = await ask('Rename workspace', [{ label: 'Name', value: w.name }], 'Rename'); if (!r || !r[0].trim()) return;
  await setSetting('workspaces', customs().map(x => x.id === id ? { ...x, name: r[0].trim().slice(0, 30) } : x)); hooks.tabs?.();
}
export async function deleteWorkspace(id) {
  const w = customs().find(x => x.id === id); if (!w || !(await confirmBox(`Delete the workspace “${w.name}”? Your projects are not touched.`, 'Delete'))) return;
  const l = { ...(SET.layouts || {}) }; delete l[id];
  await setSetting('workspaces', customs().filter(x => x.id !== id)); await setSetting('layouts', l); hooks.tabs?.(); if (wsId === id) hooks.use?.('layout');
}
async function exportWorkspace() {
  const d = wsDef(wsId), data = { format: 'spatula-workspace', version: 1, app: 'Spatula', name: d.name, editor: d.editor, layout: clone(cur) };
  const name = (d.name.replace(/[^\w -]/g, '') || 'workspace') + '.spatula-workspace.json', text = JSON.stringify(data, null, 2);
  if (window.spatula) { const p = await window.spatula.saveText(name, text, [{ name: 'Spatula workspace', extensions: ['json'] }]); if (p) toast('Workspace saved: ' + p); return; }
  download(new Blob([text], { type: 'application/json' }), name);
}
function importWorkspace() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
  inp.onchange = async () => {
    try { const d = JSON.parse(await inp.files[0].text()); if (d.format !== 'spatula-workspace' || !EDITORS[d.editor]) throw new Error('this is not a Spatula workspace file');
      const w = { id: slug(d.name || 'imported'), name: String(d.name || 'Imported').slice(0, 30), editor: d.editor };
      await setSetting('workspaces', [...customs(), w]); await setSetting('layouts', { ...(SET.layouts || {}), [w.id]: fix(d.layout || {}, w.editor) }); hooks.tabs?.(); hooks.use?.(w.id); toast(`Workspace “${w.name}” imported`);
    } catch (e) { toast('Could not import: ' + e.message, 'warn'); }
  }; inp.click();
}
async function builtinChooser() {
  const hidden = new Set(SET.hidden_ws || []), m = $('#askModal');
  m.innerHTML = `<div class="mini"><b>Built-in workspaces</b><div class="muted">Untick the ones you never use to hide their tabs (they come back here any time).</div>${BUILTIN.map(w => `<label class="chk"><input type="checkbox" data-w="${w.id}" ${hidden.has(w.id) ? '' : 'checked'}> ${esc(w.name)}${w.desc ? ` <span class="muted">· ${esc(w.desc)}</span>` : ''}</label>`).join('')}<div class="row end"><button class="primary" data-ok>Done</button></div></div>`;
  m.classList.add('open');
  $('[data-ok]', m).onclick = async () => { const h = $$('[data-w]', m).filter(c => !c.checked).map(c => c.dataset.w); m.classList.remove('open'); m.innerHTML = ''; if (h.length === BUILTIN.length) h.pop(); await setSetting('hidden_ws', h); hooks.tabs?.(); if (h.includes(wsId)) hooks.use?.(allWorkspaces()[0].id); };
}
/** the tab bar: every workspace, ＋, then Customize Theme (always last) */
export function renderTabs(active, themeOn) {
  const nav = $('#wsTabs'), list = allWorkspaces(), gate = hooks.gateOk?.() ?? true;
  nav.innerHTML = list.map((w, i) => { const mine = customs().includes(w), locked = (w.gated || w.editor === 'mocap') && !gate;
    return `<button data-wsid="${w.id}" data-ws="${w.editor}" data-doc="${mine ? 'workspaces' : w.doc || 'workspaces'}" class="${w.id === active && !themeOn ? 'on' : ''} ${mine ? 'mine' : ''} ${locked ? 'locked' : ''}" title="${esc(locked ? 'Mocap is disabled: the local motion-capture model is not installed. Install it in Preferences ▸ Motion capture (it runs on this computer, no API calls).' : w.desc || (mine ? `Your workspace (${EDITORS[w.editor]}). Right-click to rename, duplicate or delete.` : EDITORS[w.editor]))}${i < 9 ? ` (Ctrl+${i + 1})` : ''}">${locked ? ic('lock', 12) : ''}${esc(w.name)}</button>`; }).join('')
    + `<button class="wsadd" data-doc="workspaces" title="New workspace: your own layout of panels">${ic('plus', 13)}</button><button data-ws="theme" data-doc="theme" class="${themeOn ? 'on' : ''}" title="Colours, fonts and roundness of the whole interface">Customize Theme</button>`;
  $$('[data-wsid]', nav).forEach(b => { b.onclick = () => hooks.use?.(b.dataset.wsid); b.oncontextmenu = (e) => { e.preventDefault(); const custom = customs().some(w => w.id === b.dataset.wsid);
    menu(e, [['Rename…', () => renameWorkspace(b.dataset.wsid), '', !custom, false, 'pencil'], ['Duplicate…', async () => { await hooks.use?.(b.dataset.wsid); newWorkspace(true); }, '', false, false, 'copy'], ['Reset panels', () => resetLayout(b.dataset.wsid), '', false, false, 'rotate-ccw'], ['Delete', () => deleteWorkspace(b.dataset.wsid), '', !custom, false, 'trash-2']]); };
    b.ondblclick = () => { if (customs().some(w => w.id === b.dataset.wsid)) renameWorkspace(b.dataset.wsid); }; });
  $('.wsadd', nav).onclick = () => newWorkspace(); $('[data-ws=theme]', nav).onclick = () => hooks.theme?.();
}
