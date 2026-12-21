// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk layout: modular panels in docks, like Adobe apps (shared design with Pan's static/js/layout.js).
// A workspace (Layout, Modeling, … or your own) keeps `panels`: where each panel sits - left / right / bottom docks
// as tab groups, or floating. Drag a panel's tab to move it, Window ▾ shows/hides panels.
// Panels are never destroyed: their DOM nodes move between #panelStore, the docks and #floatLayer (appendChild),
// so listeners, scroll positions and canvases survive.
// (Whisk already uses the class .dock for the Shading / Animation overlays, so panel docks are .pdock here.)
import { ic } from './icons.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// what a workspace does in the middle (Whisk's `space`) and its name in menus
export const SPACES = { layout: 'Layout', modeling: 'Modeling', paint: 'Texture Paint', texture: 'Texture Editor', shading: 'Shading', anim: 'Animation', level: 'Level Tester' };
const VIEW3D = ['layout', 'modeling', 'paint', 'shading', 'anim'];
// every panel: title, icon, the spaces it works in (null = all), its manual section
export const PANELS = {
  library: { title: 'Library', icon: 'library', spaces: null, doc: 'library' },
  prefabs: { title: 'Prefabs', icon: 'boxes', spaces: VIEW3D, doc: 'prefabs' },
  textures: { title: 'Textures', icon: 'grid-2x2', spaces: [...VIEW3D, 'texture'], doc: 'textures' },
  inspector: { title: 'Inspector', icon: 'sliders-vertical', spaces: null, doc: 'inspector' },
};
// future panels (outliner, stats, references, palette…) just need an entry above and a <div class="pnl" data-panel="id"> in #panelStore
const DEFAULT_DOCK = { inspector: 'R' };
export const G = (...tabs) => ({ tabs, act: tabs[0], size: 1 });
export const mkLayout = (l, r, b = [], o = {}) => ({ L: { w: 290, groups: l }, R: { w: 300, groups: r }, B: { h: 200, groups: b }, F: [], hide: { L: false, R: false, B: false }, ...o });
const LEFT = (act = 'library') => ({ ...G('library', 'prefabs', 'textures'), act });
// default panels of the built-in workspaces (by name), and of each space for workspaces of your own
export const DEFAULTS = {
  Layout: () => mkLayout([LEFT()], [G('inspector')]),
  Modeling: () => ({ ...mkLayout([LEFT('prefabs')], [G('inspector')]), L: { w: 250, groups: [LEFT('prefabs')] }, R: { w: 330, groups: [G('inspector')] } }),
  'Texture Paint': () => ({ ...mkLayout([], [G('inspector')]), L: { w: 330, groups: [LEFT('textures')] } }),
  'Texture Editor': () => ({ ...mkLayout([], [G('inspector')]), L: { w: 330, groups: [LEFT('textures')] }, hide: { L: false, R: true, B: false } }),
  Shading: () => ({ ...mkLayout([], [G('inspector')]), L: { w: 300, groups: [LEFT('textures')] } }),
  Animation: () => ({ ...mkLayout([], [G('inspector')]), L: { w: 250, groups: [LEFT('library')] } }),
  'Level Tester': () => ({ ...mkLayout([LEFT()], []), R: { w: 340, groups: [G('inspector')] }, hide: { L: true, R: false, B: false } }),
  'Customize Theme': () => ({ ...mkLayout([LEFT()], []), R: { w: 340, groups: [G('inspector')] } }),
  Focus: () => ({ ...mkLayout([LEFT()], [G('inspector')]), hide: { L: true, R: true, B: false } }),
};
const SPACE_DEFAULT = { layout: 'Layout', modeling: 'Modeling', paint: 'Texture Paint', texture: 'Texture Editor', shading: 'Shading', anim: 'Animation', level: 'Level Tester', theme: 'Customize Theme' };
export const clone = (o) => JSON.parse(JSON.stringify(o));
export function defaultLayout(name, space = 'layout') { const f = DEFAULTS[name] || DEFAULTS[SPACE_DEFAULT[space]] || DEFAULTS.Layout; return f(); }
/** old workspaces (Whisk ≤ 2.0: leftW / rightW / left / right / tab) → panel layout, keeping their sizes and open tab */
export function migrate(w, name) {
  const l = defaultLayout(name, w.space);
  if (+w.leftW) l.L.w = +w.leftW; if (+w.rightW) l.R.w = +w.rightW;
  l.hide = { L: w.left === false, R: w.right === false, B: false };
  if (w.tab && PANELS[w.tab]) for (const g of l.L.groups) if (g.tabs.includes(w.tab)) g.act = w.tab;
  return l;
}
/** tidy a stored layout: unknown panels out, every panel once, empty groups dropped, sizes in range */
export function fix(l) {
  l = l && typeof l === 'object' ? l : {};
  const seen = new Set(), ok = (id) => PANELS[id] && !seen.has(id) && (seen.add(id), true), num = (v, d, a, b) => Math.max(a, Math.min(b, +v || d));
  for (const k of ['L', 'R', 'B']) {
    l[k] = l[k] && typeof l[k] === 'object' ? l[k] : { groups: [] };
    l[k].groups = (Array.isArray(l[k].groups) ? l[k].groups : []).map(g => ({ tabs: (g.tabs || []).filter(ok), act: g.act, size: num(g.size, 1, 0.05, 20) })).filter(g => g.tabs.length);
    for (const g of l[k].groups) if (!g.tabs.includes(g.act)) g.act = g.tabs[0];
  }
  l.L.w = num(l.L.w, 290, 160, 900); l.R.w = num(l.R.w, 300, 160, 900); l.B.h = num(l.B.h, 200, 60, 1200);
  l.F = (Array.isArray(l.F) ? l.F : []).filter(f => f && ok(f.id)).map(f => ({ id: f.id, x: +f.x || 100, y: +f.y || 100, w: num(f.w, 330, 180, 3000), h: num(f.h, 380, 100, 3000) }));
  l.hide = { L: !!l.hide?.L, R: !!l.hide?.R, B: !!l.hide?.B };
  return l;
}

let cur = null, space = 'layout', hooks = {};
export const setLayoutHooks = (h) => Object.assign(hooks, h);
const locked = () => !!hooks.locked?.();
function save() { hooks.changed?.(cur); }

// ---------------------------------------------------------------- rendering
const store = () => $('#panelStore');
const pel = (id) => $(`#panelStore > [data-panel="${id}"], .pdock [data-panel="${id}"], #floatLayer [data-panel="${id}"]`);
export const fits = (id, sp = space) => !!PANELS[id] && (!PANELS[id].spaces || sp === 'theme' || PANELS[id].spaces.includes(sp));
export const spacesText = (id) => PANELS[id].spaces ? PANELS[id].spaces.map(s => SPACES[s]).join(', ') : 'every workspace';
export const visiblePanels = () => cur ? [...['L', 'R', 'B'].flatMap(k => cur[k].groups.flatMap(g => g.tabs)), ...cur.F.map(f => f.id)].filter(id => fits(id)) : [];
/** is the panel on screen now (its tab is the active one of a shown dock, or it floats)? */
export const isShown = (id) => { if (!cur || !fits(id)) return false; if (cur.F.some(f => f.id === id)) return true; for (const k of ['L', 'R', 'B']) for (const g of cur[k].groups) if (g.act === id && !cur.hide[k]) return true; return false; };
/** the box a panel is shown in (its group or floating window), for the tour */
export const panelBox = (id) => pel(id)?.closest('.grp, .fwin') || null;
export const current = () => cur;

/** Switch to a workspace's panels (the object is kept and edited in place: it is the workspace's `panels`). */
export function applyLayout(l, sp) { cur = l; space = sp || 'layout'; render(); }
export function setSpace(sp) { if (sp === space) return; space = sp; render(); }
export function render() {
  if (!cur) return;
  for (const p of $$('.pdock .pnl, #floatLayer .pnl')) store().appendChild(p);
  $('#floatLayer').innerHTML = '';
  const root = document.documentElement.style, body = document.body, themeOn = space === 'theme';
  root.setProperty('--leftW', (cur.L.w || 290) + 'px'); root.setProperty('--rightW', (cur.R.w || 300) + 'px'); root.setProperty('--bottomH', (cur.B.h || 200) + 'px');
  const shown = [];
  for (const k of ['L', 'R', 'B']) {
    const dock = $('#dock' + k), box = $('.dgroups', dock), groups = cur[k].groups.map(g => ({ ...g, tabs: g.tabs.filter(t => fits(t)) })).filter(g => g.tabs.length);
    box.innerHTML = '';
    groups.forEach((g, gi) => {
      const real = cur[k].groups.find(x => x.tabs.includes(g.tabs[0])), act = g.tabs.includes(real.act) ? real.act : g.tabs[0];
      const el = document.createElement('div'); el.className = 'grp'; el.dataset.dock = k; el.dataset.g = cur[k].groups.indexOf(real); el.style.flexGrow = real.size || 1;
      el.innerHTML = `<div class="gtabs">${g.tabs.map(t => `<button class="gtab ${t === act ? 'on' : ''}" data-p="${t}" data-doc="${PANELS[t].doc}" title="${esc(PANELS[t].title)}: click to show it, drag the tab to move it (onto another panel, a dock edge, or out to make it float)">${ic(PANELS[t].icon, 13)}<span>${esc(PANELS[t].title)}</span><i class="gx" title="Close this panel (Window ▾ brings it back)">${ic('x', 11)}</i></button>`).join('')}<span class="gsp"></span><button class="gmenu" title="Panel options: move, float, close">${ic('ellipsis', 14)}</button></div><div class="gbody"></div>`;
      const pe = pel(act); if (pe) $('.gbody', el).appendChild(pe);
      box.appendChild(el);
      if (gi < groups.length - 1) { const sp = document.createElement('div'); sp.className = k === 'B' ? 'gsplit v' : 'gsplit'; sp.title = 'Drag to share the space between these panels'; box.appendChild(sp); }
      if (pe && !(k === 'R' && themeOn) && !cur.hide[k]) shown.push(act);
    });
    dock.classList.toggle('empty', !groups.length);
  }
  const lOff = cur.hide.L || !$('#dockL .grp'), rOff = cur.hide.R || !$('#dockR .grp'), bOff = cur.hide.B || !$('#dockB .grp');
  body.classList.toggle('noLeft', lOff); body.classList.toggle('noRight', rOff && !themeOn); body.classList.toggle('noBottom', bOff);
  for (const f of cur.F) if (fits(f.id)) { floatWin(f); shown.push(f.id); }
  wireDocks();
  for (const id of shown) hooks.shown?.(id);
  hooks.resized?.(); hooks.rendered?.();
}
function floatWin(f) {
  const w = document.createElement('div'); w.className = 'fwin'; w.dataset.float = f.id;
  w.style.cssText = `left:${Math.max(0, Math.min(innerWidth - 120, f.x))}px;top:${Math.max(44, Math.min(innerHeight - 60, f.y))}px;width:${f.w || 330}px;height:${f.h || 380}px`;
  w.innerHTML = `<div class="fhead" title="Drag to move · drag the title onto a dock to put the panel back">${ic(PANELS[f.id].icon, 13)}<b class="gtab fl" data-p="${f.id}" title="Drag onto a dock or a panel group to dock it">${esc(PANELS[f.id].title)}</b><span class="gsp"></span><button class="ghost" data-dockit title="Dock it back in its usual place">${ic('arrow-down-to-line', 13)}</button><button class="ghost" data-close title="Close">${ic('x', 13)}</button></div><div class="gbody"></div>`;
  const pe = pel(f.id); if (pe) $('.gbody', w).appendChild(pe);
  $('#floatLayer').appendChild(w);
  $('.fhead', w).onpointerdown = (e) => {
    if (e.button !== 0 || e.target.closest('button') || e.target.closest('.gtab')) return; e.preventDefault(); const sx = e.clientX - w.offsetLeft, sy = e.clientY - w.offsetTop;
    const mv = (ev) => { w.style.left = Math.max(0, Math.min(innerWidth - 60, ev.clientX - sx)) + 'px'; w.style.top = Math.max(44, Math.min(innerHeight - 30, ev.clientY - sy)) + 'px'; };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); f.x = w.offsetLeft; f.y = w.offsetTop; save(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  // CSS resize: both - ResizeObserver keeps the size in the workspace
  new ResizeObserver(() => { if (!w.isConnected) return; const nw = w.offsetWidth, nh = w.offsetHeight; if (Math.abs(nw - (f.w || 0)) > 2 || Math.abs(nh - (f.h || 0)) > 2) { f.w = nw; f.h = nh; save(); } }).observe(w);
  $('[data-close]', w).onclick = () => closePanel(f.id); $('[data-dockit]', w).onclick = () => { removeFrom(f.id); placeDefault(f.id); render(); save(); };
}

// ---------------------------------------------------------------- editing the layout
function removeFrom(id) {
  cur.F = cur.F.filter(f => f.id !== id);
  for (const k of ['L', 'R', 'B']) { for (const g of cur[k].groups) { const i = g.tabs.indexOf(id); if (i >= 0) { g.tabs.splice(i, 1); if (g.act === id) g.act = g.tabs[Math.max(0, i - 1)]; } } cur[k].groups = cur[k].groups.filter(g => g.tabs.length); }
}
function placeDefault(id) {
  const d = hooks.defaults?.() || defaultLayout('Layout');
  for (const k of ['L', 'R', 'B']) for (const [gi, g] of d[k].groups.entries()) if (g.tabs.includes(id)) { const tg = cur[k].groups[gi] || cur[k].groups[cur[k].groups.length - 1]; if (tg) { tg.tabs.push(id); tg.act = id; } else cur[k].groups.push(G(id)); cur.hide[k] = false; return; }
  const k = DEFAULT_DOCK[id] || 'L';
  if (cur[k].groups[0]) { cur[k].groups[0].tabs.push(id); cur[k].groups[0].act = id; } else cur[k].groups.push(G(id));
  cur.hide[k] = false;
}
export function togglePanel(id) { if (!cur || !fits(id)) return; if (visiblePanels().includes(id)) removeFrom(id); else placeDefault(id); render(); save(); }
export function closePanel(id) { removeFrom(id); render(); save(); }
/** bring a panel to the front (activates its tab; adds it to its usual dock if it is not in this workspace). false if it can't be shown here */
export function showPanel(id, add = true) {
  if (!cur || !fits(id)) return false;
  if (!visiblePanels().includes(id)) { if (!add) return false; placeDefault(id); }
  let changed = false;
  for (const k of ['L', 'R', 'B']) for (const g of cur[k].groups) if (g.tabs.includes(id)) { if (g.act !== id || cur.hide[k]) changed = true; g.act = id; cur.hide[k] = false; }
  if (!changed && isShown(id)) { hooks.shown?.(id); return true; }
  render(); save(); return true;
}
function movePanel(id, k, gi = null, at = null, newGroup = false) {
  removeFrom(id); const D = cur[k];
  if (newGroup || gi === null || !D.groups[gi]) D.groups.splice(gi === null ? D.groups.length : Math.max(0, Math.min(gi, D.groups.length)), 0, G(id));
  else { const g = D.groups[gi]; g.tabs.splice(at === null ? g.tabs.length : Math.min(at, g.tabs.length), 0, id); g.act = id; }
  cur.hide[k] = false; render(); save();
}
function floatPanel(id, x, y) { removeFrom(id); cur.F.push({ id, x: Math.round(x - 60), y: Math.round(y - 14), w: 330, h: 380 }); render(); save(); }
export const _test = { movePanel, floatPanel };

// ---------------------------------------------------------------- mouse: tabs, drag and drop (pointer events, not HTML5 drag: textures and prefabs use that), splitters
function wireDocks() {
  for (const t of $$('.pdock .gtab, #floatLayer .gtab')) {
    t.onpointerdown = (e) => { if (e.button !== 0 || e.target.closest('.gx')) return; startDrag(e, t.dataset.p); };
    const x = $('.gx', t); if (x) x.onclick = (e) => { e.stopPropagation(); closePanel(t.dataset.p); };
    t.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); panelMenu(e, t.dataset.p); };
  }
  for (const b of $$('.pdock .gmenu')) b.onclick = (e) => { e.stopPropagation(); const act = $('.gtab.on', b.closest('.grp'))?.dataset.p; if (act) panelMenu(e, act, b); };
  for (const sp of $$('.pdock .gsplit')) sp.onpointerdown = (e) => {
    e.preventDefault(); const a = sp.previousElementSibling, b = sp.nextElementSibling, v = sp.classList.contains('v'), ga = cur[a.dataset.dock].groups[+a.dataset.g], gb = cur[b.dataset.dock].groups[+b.dataset.g];
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), tot = (ga.size || 1) + (gb.size || 1), span = v ? ra.width + rb.width : ra.height + rb.height, start = v ? ra.left : ra.top;
    document.body.classList.add(v ? 'resizing' : 'resizingY');
    const mv = (ev) => { const f = Math.max(0.12, Math.min(0.88, ((v ? ev.clientX : ev.clientY) - start) / span)); ga.size = +(tot * f).toFixed(3); gb.size = +(tot * (1 - f)).toFixed(3); a.style.flexGrow = ga.size; b.style.flexGrow = gb.size; hooks.resized?.(); };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.classList.remove('resizing', 'resizingY'); save(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
}
function startDrag(e, id) {
  const sx = e.clientX, sy = e.clientY; let drag = false, ghost = null, target = null; const hint = $('#dropHint');
  const tab = e.target.closest('.gtab');
  const mv = (ev) => {
    if (!drag) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 7) return; if (locked()) { hooks.toast?.('Panels are locked (Window ▾ › Lock panels)'); return up(null, true); } drag = true; document.body.classList.add('pdrag'); ghost = document.createElement('div'); ghost.className = 'pghost'; ghost.innerHTML = ic(PANELS[id].icon, 13) + ' ' + esc(PANELS[id].title); document.body.appendChild(ghost); }
    ghost.style.left = ev.clientX + 12 + 'px'; ghost.style.top = ev.clientY + 8 + 'px';
    target = findTarget(ev.clientX, ev.clientY); const r = target.rect;
    hint.style.cssText = r ? `display:block;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px` : 'display:none';
    hint.className = target.kind === 'float' ? 'float' : '';
  };
  const up = (ev, silent = false) => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); hint.style.display = 'none'; ghost?.remove(); document.body.classList.remove('pdrag');
    if (silent) return;
    if (!drag) { if (tab && !tab.classList.contains('fl')) showPanel(id); return; }
    const t = target; if (!t) return;
    if (t.kind === 'float') { const f = cur.F.find(x => x.id === id); if (!f) floatPanel(id, t.x, t.y); }
    else if (t.kind === 'join') movePanel(id, t.dock, t.g, t.at);
    else movePanel(id, t.dock, t.g, null, true);
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
export function findTarget(x, y) {
  const el = document.elementFromPoint(x, y); if (!el) return { kind: 'float', x, y };
  const tabs = el.closest('.pdock .gtabs'), grp = el.closest('.pdock .grp'), dock = el.closest('.pdock');
  if (tabs && grp) {
    const btns = $$('.gtab', tabs); let at = btns.length; btns.forEach((b, i) => { const r = b.getBoundingClientRect(); if (x < r.left + r.width / 2 && at === btns.length) at = i; });
    const realTabs = cur[grp.dataset.dock].groups[+grp.dataset.g].tabs, before = btns[at]?.dataset.p; const rat = before ? realTabs.indexOf(before) : realTabs.length;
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
  const fl = cur.F.some(f => f.id === id);
  const items = [
    ['Move to the left', () => movePanel(id, 'L', null, null, true), '', false, false, 'arrow-left-to-line'],
    ['Move to the right', () => movePanel(id, 'R', null, null, true), '', false, false, 'arrow-right-to-line'],
    ['Move to the bottom', () => movePanel(id, 'B', null, null, true), '', false, false, 'arrow-down-to-line'],
    ['Float', () => floatPanel(id, innerWidth / 2, innerHeight / 3), '', fl, fl, 'picture-in-picture-2'], null,
    [`Close ${PANELS[id].title}`, () => closePanel(id), '', false, false, 'x'],
    [`What is ${PANELS[id].title}?`, () => hooks.docs?.(PANELS[id].doc), '', false, false, 'circle-help']];
  hooks.menu(anchor ? below(anchor) : e, items);
}
const below = (b) => { const r = b.getBoundingClientRect(); return { clientX: r.left, clientY: r.bottom + 2 }; };
export function setupSplitters() {
  const hook = (sel, k) => {
    const sp = $(sel); if (!sp) return;
    sp.onpointerdown = (e) => {
      if (e.button !== 0) return; e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('drag'); document.body.classList.add(k === 'B' ? 'resizingY' : 'resizing');
      const main = $('main').getBoundingClientRect(), center = $('#center').getBoundingClientRect();
      if (cur && cur.hide[k] && cur[k].groups.some(g => g.tabs.some(t => fits(t)))) { cur.hide[k] = false; render(); }
      sp.onpointermove = (ev) => { if (!cur) return;
        if (k === 'L') cur.L.w = Math.round(Math.max(200, Math.min(main.width * 0.42, ev.clientX - main.left)));
        else if (k === 'R') cur.R.w = Math.round(Math.max(200, Math.min(main.width * 0.42, main.right - ev.clientX)));
        else cur.B.h = Math.round(Math.max(90, Math.min(center.height - 140, center.bottom - ev.clientY)));
        const r = document.documentElement.style; r.setProperty('--leftW', cur.L.w + 'px'); r.setProperty('--rightW', cur.R.w + 'px'); r.setProperty('--bottomH', cur.B.h + 'px'); hooks.resized?.(); };
      sp.onpointerup = () => { sp.onpointermove = sp.onpointerup = null; sp.classList.remove('drag'); document.body.classList.remove('resizing', 'resizingY'); save(); hooks.resized?.(); };
    };
    sp.ondblclick = () => toggleDock(k);
  };
  hook('#splitL', 'L'); hook('#splitR', 'R'); hook('#splitB', 'B');
}
export const dockHasPanels = (k) => !!cur && cur[k].groups.some(g => g.tabs.some(t => fits(t)));
export function toggleDock(k) {
  if (!cur) return;
  if (!dockHasPanels(k)) { hooks.toast?.(k === 'B' ? 'The bottom dock is empty: drag a panel tab there, or use Window ▾ › Move to the bottom' : 'This side has no panels: use Window ▾ to add some'); return; }
  cur.hide[k] = !cur.hide[k]; render(); save();
}
export function setDockHidden(k, hidden) { if (!cur || cur.hide[k] === !!hidden) return; cur.hide[k] = !!hidden; render(); save(); }
export const dockShown = (k) => !!cur && !cur.hide[k] && dockHasPanels(k);

// ---------------------------------------------------------------- Window ▾
export function windowMenu(e) {
  const vis = new Set(visiblePanels()), entries = Object.entries(PANELS);
  const here = entries.filter(([id]) => fits(id)), not = entries.filter(([id]) => !fits(id)), lock = locked();
  hooks.menu(e, [
    ...here.map(([id, p]) => [p.title, () => togglePanel(id), '', false, vis.has(id), p.icon]),
    ...(not.length ? [null, ...not.map(([id, p]) => [`${p.title}  (only in ${spacesText(id)})`, () => { }, '', true, false, p.icon])] : []), null,
    ['Left dock', () => toggleDock('L'), 'T', false, dockShown('L'), 'panel-left'], ['Right dock', () => toggleDock('R'), 'N', false, dockShown('R'), 'panel-right'], ['Bottom dock', () => toggleDock('B'), '', false, dockShown('B'), 'panel-bottom'],
    ['Lock panels (no dragging)', () => hooks.setLocked?.(!lock), '', false, lock, lock ? 'lock' : 'lock-open'], null,
    [`Reset “${hooks.wsName?.() || 'workspace'}” panels`, () => hooks.reset?.(), '', false, false, 'rotate-ccw']]);
}
