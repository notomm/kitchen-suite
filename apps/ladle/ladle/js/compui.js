// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Components and the Pathfinder: their commands and their part of the Inspector.
import { $, $$, esc, toast } from './ui.js';
import { ic } from './icons.js';
import { P, on, piece, find, walk, selected, topSelected, select, setPiece, newNode, uniqueName, nodeNames, checkpoint, dropCheckpoint, changed, groupNodes, local, reparent, removeNodes } from './core/doc.js';
import { parts } from './core/geom.js';
import { compOf, comps, holds, makeComponent, detach, touched, resizeCopies } from './core/comp.js';
import { allButtons } from './core/act.js';
import { outline, setShape, leaves, pathfind, toParent, space } from './core/outline.js';
import * as A from './actui.js';
import { divide } from './builderui.js';
import * as C from './canvas.js';
import { T } from './text.js';
on('change open', () => { touched(); resizeCopies(); }); on('value', () => { if (piece()?.comp) touched(); });

// ---------------------------------------------------------------- components
export function toComponent() { let L = topSelected().filter((n) => !n.locked); if (!L.length) return toast(T('mv.select'), 'warn'); if (L.length === 1 && L[0].type === 'use') return editComponent(L[0]); A.endState(); checkpoint(); if (L.length > 1) L = [groupNodes(L, T('type.use'))]; const n = makeComponent(L[0]); select([n.id]); changed(); toast(T('comp.made', { name: compOf(n).name })); }
export const canPlace = (c) => !!piece() && !holds(c, piece());
export function place(c) { const p = piece(); if (!p || !canPlace(c)) return toast(T('comp.inside_itself'), 'warn'); checkpoint(); const n = newNode('use', { name: uniqueName(c.name, nodeNames()), ref: c.id, w: c.w, h: c.h, x: Math.round((p.w - c.w) / 2), y: Math.round((p.h - c.h) / 2) }); p.nodes.push(n); select([n.id]); changed(); }
export function editComponent(n = selected()[0]) { const c = n && compOf(n); if (!c) return; setPiece(c.id); select(c.nodes.map((q) => q.id)); C.fit(true); select([]); }
export function detachSel() { const L = topSelected().filter((n) => n.type === 'use' && !n.locked); if (!L.length) return false; checkpoint(); select(L.map((n) => detach(n).id)); changed(); return true; }
/** before a component is deleted, its copies become ordinary layers */
export function detachAll(c) { const cur = P.cur; for (const p of P.doc.pieces) { P.cur = p.id; const L = []; walk(p.nodes, (n) => { if (n.ref === c.id) L.push(n); }); L.forEach(detach); } P.cur = cur; }
export const copies = (c) => { let r = 0; for (const p of P.doc.pieces) walk(p.nodes, (n) => { if (n.ref === c.id) r++; }); return r; };
export const placeItems = () => comps().map((c) => [c.name, () => place(c), '', !canPlace(c), false, 'component']);
const parts_ = (c) => { const t = [], i = []; walk(c.nodes, (n) => { if (n.type === 'text') t.push(n); if (n.type === 'image') i.push(n); }); return { t, i, b: allButtons(c) }; };
/** a button of a copy, as the list of actions sees it */
const proxy = (n, b) => ({ kind: b.ui.kind, acts: n.over?.[b.id]?.acts || structuredClone(b.ui.acts.filter((a) => !/play|show|hide|flip/.test(a.do))) });
export function useHtml(n, row) {
  const c = compOf(n); if (n.type !== 'use') return ''; if (!c) return `<div class="hint">${esc(T('comp.gone'))}</div>`; const { t, i, b } = parts_(c), pics = Object.entries(P.doc.assets);
  return `<div class="sect sm" data-doc="components">${esc(T('type.use'))}</div><div class="row uib" data-doc="components"><button data-cedit>${ic('component', 14)} ${esc(T('comp.edit'))}</button><button data-cdet>${ic('ungroup', 14)} ${esc(T('comp.detach'))}</button></div>${t.map((q) => row(q.name, `<input data-ct="${q.id}" value="${esc(n.over?.[q.id]?.text ?? q.text)}" title="${esc(q.name)}">`)).join('')}${pics.length > 1 ? i.map((q) => row(q.name, `<select data-ci="${q.id}">${pics.map(([id, a]) => `<option value="${id}" ${id === (n.over?.[q.id]?.asset || q.asset) ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>`)).join('') : ''}${b.map((q) => `<div class="sect sm" data-doc="actions">${esc(b.length > 1 ? T('comp.actions_of', { name: q.name }) : T('ui.actions'))}</div><div data-cb="${q.id}">${A.actsHtml(proxy(n, q))}</div>`).join('')}${n.over && Object.keys(n.over).length ? `<button class="wide" data-creset style="margin-top:6px">${ic('rotate-ccw', 13)} ${esc(T('comp.reset'))}</button>` : ''}`;
}
export function wire(el, n, S) {
  const c = compOf(n); if (!c) return; const put = (id, k, v, base) => { checkpoint(); for (const q of S) if (q.ref === n.ref) { const o = ((q.over ||= {})[id] ||= {}); if (v === base) delete o[k]; else o[k] = v; if (!Object.keys(o).length) delete q.over[id]; if (!Object.keys(q.over).length) delete q.over; } changed(); }, by = (id) => { let r; walk(c.nodes, (q) => { if (q.id === id) r = q; }); return r; };
  $('[data-cedit]', el).onclick = () => editComponent(n); $('[data-cdet]', el).onclick = detachSel; $$('[data-ct]', el).forEach((i) => { i.onchange = () => put(i.dataset.ct, 'text', i.value, by(i.dataset.ct).text); }); $$('[data-ci]', el).forEach((i) => { i.onchange = () => put(i.dataset.ci, 'asset', i.value, by(i.dataset.ci).asset); }); const r = $('[data-creset]', el); if (r) r.onclick = () => { checkpoint(); delete n.over; changed(); };
  $$('[data-cb]', el).forEach((d) => { const b = by(d.dataset.cb), u = proxy(n, b); A.wireActs(d, u, n, (f) => { checkpoint(); f(); ((n.over ||= {})[b.id] ||= {}).acts = u.acts; changed(); }); });
}

// ---------------------------------------------------------------- pathfinder
export const OPS = [['unite', 'squares-unite'], ['subtract', 'squares-subtract'], ['intersect', 'squares-intersect'], ['exclude', 'squares-exclude'], ['divide', 'pf-divide'], ['trim', 'pf-trim'], ['merge', 'pf-merge'], ['crop', 'crop'], ['minus_back', 'pf-minus-back']];
const shapes = () => leaves(topSelected().filter((n) => !n.locked));
export const canCombine = () => shapes().length > 1;
export const combineItems = () => OPS.map(([k, i]) => [T('comb.' + k), () => combineSel(k), '', !canCombine(), false, i]);
/** the Pathfinder. One result keeps its layer and animations; Divide makes a group with the pieces */
export function combineSel(op) { if (op === 'divide') return divide();
  const L = shapes(); if (L.length < 2) return toast(T('comb.need_two'), 'warn'); A.endState(); const key = (i) => { const s = L[i].style; return s.grad ? 'g' + i : JSON.stringify(s.fill); }, R = pathfind(L.map((n) => { const p = outline(n, space(n)); for (const o of parts(p)) o.closed = true; return p; }), op, key); if (!R.length) return toast(T('comb.empty'), 'warn'); checkpoint();
  const tops = topSelected(); for (const n of L) for (const k of [...n.children]) reparent(k, find(n.id).parent, find(n.id).index + 1); const keep = new Set(), made = [];
  if (op === 'divide') { for (const n of L) { const mine = R.filter((r) => L[r.from] === n), at = find(n.id), m = local(n); const nm = n.name; n.name = ''; mine.forEach((r, i) => { const c = structuredClone(n); c.id = newNode('path').id; c.children = []; delete c.ui; c.name = uniqueName(nm, nodeNames()); at.list.splice(at.list.indexOf(n) + 1 + i, 0, c); setShape(c, toParent(n, r.path), m); made.push(c); }); } removeNodes(L); }
  else { for (const r of R) { const n = L[r.from]; keep.add(n); setShape(n, toParent(n, r.path), local(n)); made.push(n); } if (/unite|intersect|exclude/.test(op)) { const n = made[0], top = L.at(-1); if (n !== top && find(n.id).parent === find(top.id).parent) reparent(n, find(top.id).parent, find(top.id).index + 1); } removeNodes(L.filter((n) => !keep.has(n))); }
  for (const g of tops) if (g.type === 'group' && find(g.id) && !leaves([g], /./).some((n) => n.type !== 'group')) removeNodes([g]);
  select(op === 'divide' && made.length > 1 ? [groupNodes(made, T('type.group')).id] : made.map((n) => n.id)); changed(); if (R.gap > 0.5) toast(T('comb.check'), 'warn');
}
