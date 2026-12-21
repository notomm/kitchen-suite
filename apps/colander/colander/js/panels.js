// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Modular panels, like Adobe's: every panel is a tab in a dock (top, centre, right, bottom).
// Tabs can be dragged to another dock, dock edges resized, panels hidden from Window ▾. The layout is remembered.
import { $, $$, esc, SET, setSetting } from './ui.js';
import { ic } from './icons.js';

export const DEFAULT_LAYOUT = {
  docks: { top: ['build'], center: ['options', 'preview'], right: ['run'], bottom: ['console', 'events', 'report', 'bundles'] },
  active: { top: 'build', center: 'options', right: 'run', bottom: 'console' },
  hidden: [], size: { top: 126, right: 320, bottom: 190 },
};
const DOCKS = ['top', 'center', 'right', 'bottom'];
const PANELS = new Map();              // id -> {id, title, icon, doc, tip, render(body)}
let L = null, onLayout = () => { };

export const registerPanel = (p) => PANELS.set(p.id, p);
export const panelTitle = (id) => PANELS.get(id)?.title || id;
export const panelIds = () => [...PANELS.keys()];
export const isShown = (id) => !L.hidden.includes(id);
export const onLayoutChange = (f) => { onLayout = f; };

// a layout from settings may come from an older version: keep known panels, add missing ones where they belong by default
function sanitize(l) {
  const out = JSON.parse(JSON.stringify(DEFAULT_LAYOUT)); if (!l || typeof l !== 'object') return out;
  const seen = new Set();
  for (const d of DOCKS) out.docks[d] = (Array.isArray(l.docks?.[d]) ? l.docks[d] : []).filter(id => PANELS.has(id) && !seen.has(id) && seen.add(id));
  for (const [d, ids] of Object.entries(DEFAULT_LAYOUT.docks)) for (const id of ids) if (!seen.has(id)) { out.docks[d].push(id); seen.add(id); }
  for (const d of DOCKS) out.active[d] = out.docks[d].includes(l.active?.[d]) ? l.active[d] : out.docks[d][0] || null;
  out.hidden = (l.hidden || []).filter(id => PANELS.has(id));
  for (const k of ['top', 'right', 'bottom']) if (Number.isFinite(+l.size?.[k])) out.size[k] = +l.size[k];
  return out;
}
const save = () => { setSetting('layout', L); onLayout(); };

export function initPanels() { L = sanitize(SET.layout); renderDocks(); wireResizers(); }
export function resetLayout() { L = sanitize(null); save(); renderDocks(); }
export function togglePanel(id, show) {
  const on = show ?? !isShown(id);
  L.hidden = L.hidden.filter(x => x !== id); if (!on) L.hidden.push(id);
  if (on) { const d = dockOf(id); if (d) L.active[d] = id; }
  save(); renderDocks();
}
export function showPanel(id) { if (!isShown(id)) return togglePanel(id, true); const d = dockOf(id); if (d && L.active[d] !== id) { L.active[d] = id; save(); renderDocks(); } }
const dockOf = (id) => DOCKS.find(d => L.docks[d].includes(id));
const visible = (d) => L.docks[d].filter(isShown);

// re-render one panel's body without touching the rest (called when its data changes)
export function refreshPanel(id) { const body = $(`.pbody[data-panel="${id}"]`); if (body) PANELS.get(id).render(body); }

export function renderDocks() {
  const root = $('#mainWS');
  root.style.setProperty('--top-h', L.size.top + 'px'); root.style.setProperty('--right-w', L.size.right + 'px'); root.style.setProperty('--bottom-h', L.size.bottom + 'px');
  for (const d of DOCKS) {
    const el = $(`#dock-${d}`), ids = visible(d);
    root.classList.toggle('no-' + d, !ids.length);
    if (!ids.length) { el.innerHTML = `<div class="dockempty" data-dock="${d}">Drop a panel tab here</div>`; continue; }
    if (!ids.includes(L.active[d])) L.active[d] = ids[0];
    el.innerHTML = `<div class="ptabs" data-dock="${d}">${ids.map(id => { const p = PANELS.get(id);
      return `<button class="ptab ${id === L.active[d] ? 'on' : ''}" draggable="true" data-ptab="${id}" title="${esc(p.tip || p.title)}" data-doc="${esc(p.doc || '')}">${ic(p.icon, 14)}<span>${esc(p.title)}</span></button>`; }).join('')}
      <span class="grow"></span><span class="pextra" data-extra="${L.active[d]}"></span></div>
      <div class="pbody" data-panel="${L.active[d]}" data-doc="${esc(PANELS.get(L.active[d]).doc || '')}"></div>`;
    PANELS.get(L.active[d]).render($('.pbody', el), $('.pextra', el));
  }
  wireTabs();
}

function wireTabs() {
  $$('.ptab').forEach(t => {
    t.onclick = () => { const d = dockOf(t.dataset.ptab); L.active[d] = t.dataset.ptab; save(); renderDocks(); };
    t.ondragstart = (e) => { e.dataTransfer.setData('text/x-colander-panel', t.dataset.ptab); e.dataTransfer.effectAllowed = 'move'; document.body.classList.add('dragging-panel'); };
    t.ondragend = () => { document.body.classList.remove('dragging-panel'); $$('.droptarget').forEach(x => x.classList.remove('droptarget')); };
  });
  $$('#mainWS .dock').forEach(dock => {
    const d = dock.id.replace('dock-', '');
    dock.ondragover = (e) => { if (!e.dataTransfer.types.includes('text/x-colander-panel')) return; e.preventDefault(); e.stopPropagation(); dock.classList.add('droptarget'); };
    dock.ondragleave = (e) => { if (!dock.contains(e.relatedTarget)) dock.classList.remove('droptarget'); };
    dock.ondrop = (e) => {
      const id = e.dataTransfer.getData('text/x-colander-panel'); if (!id) return;
      e.preventDefault(); e.stopPropagation(); dock.classList.remove('droptarget');
      const from = dockOf(id); L.docks[from] = L.docks[from].filter(x => x !== id);
      // dropped on a tab: insert before it; else at the end
      const before = e.target.closest('.ptab')?.dataset.ptab, list = L.docks[d], i = before ? list.indexOf(before) : -1;
      if (i >= 0) list.splice(i, 0, id); else list.push(id);
      L.active[d] = id; if (L.active[from] === id) L.active[from] = L.docks[from][0] || null;
      save(); renderDocks();
    };
  });
}

function wireResizers() {
  $$('#mainWS .resizer').forEach(r => {
    r.onmousedown = (e) => {
      e.preventDefault(); const k = r.dataset.size, start = { x: e.clientX, y: e.clientY, v: L.size[k] };
      const lim = { top: [90, innerHeight * 0.5], right: [220, innerWidth * 0.5], bottom: [110, innerHeight * 0.6] }[k];
      document.body.classList.add(k === 'right' ? 'resizing-x' : 'resizing-y');
      const move = (ev) => {
        const delta = k === 'right' ? start.x - ev.clientX : k === 'bottom' ? start.y - ev.clientY : ev.clientY - start.y;
        L.size[k] = Math.round(Math.min(lim[1], Math.max(lim[0], start.v + delta)));
        $('#mainWS').style.setProperty({ top: '--top-h', right: '--right-w', bottom: '--bottom-h' }[k], L.size[k] + 'px');
      };
      const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); document.body.classList.remove('resizing-x', 'resizing-y'); save(); };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
    };
    r.ondblclick = () => { L.size[r.dataset.size] = DEFAULT_LAYOUT.size[r.dataset.size]; save(); renderDocks(); };
  });
}
