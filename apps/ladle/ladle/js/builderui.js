// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Shape builder: overlapping shapes and lines are areas; drag across areas to make them one shape, Alt to take them away. core/faces.js finds the areas.
import { toast } from './ui.js';
import { on, piece, find, local, topSelected, select, newNode, uniqueName, nodeNames, checkpoint, changed, removeNodes, groupNodes } from './core/doc.js';
import { parts, pathD } from './core/geom.js';
import { SHAPE, leaves, outline, setShape, toParent, space } from './core/outline.js';
import { arrange, inFace } from './core/faces.js';
import { T } from './text.js';
/** an open line without a colour inside only cuts; anything else counts as a closed shape */
export const cuts = (n) => n.type === 'path' && !n.style.fill && !n.style.grad && parts(n.path).every((o) => !o.closed);
export const pathOf = (n) => { const p = outline(n, space(n)), open = cuts(n); for (const o of parts(p)) o.closed = !open; return p; };
let A = null, L = [], hot = -1, drag = null, D2 = [], told = false; const forget = () => { A = null; hot = -1; D2 = []; }; on('change select open piece tool', () => { if (!drag) forget(); });
/** the shapes in play: the selected ones, or all of the artboard when none is selected */
const shapes = () => { const S = leaves(topSelected().filter((n) => !n.locked)); return S.length ? S : leaves(piece()?.nodes.filter((n) => !n.locked) || []).filter((n) => SHAPE.test(n.type)); };
function ready() { if (A) return A; L = shapes(); if (!L.length) return null; A = arrange(L.map(pathOf)) || { faces: [], big: true }; if (A.big && !told) { told = true; toast(T('build.big'), 'warn'); } D2 = A.faces.map((f) => new Path2D(pathD(f.path))); return A; }
const at = (x, y) => { const a = ready(); if (!a) return -1; let r = -1; a.faces.forEach((f, i) => { if (inFace(f, x, y) && (r < 0 || f.area < a.faces[r].area)) r = i; }); return r; };
/** the mouse, in the artboard's own units */
export function hover(x, y) { const f = at(x, y); if (f === hot) return false; hot = f; return true; }
export function down(e, x, y) { const f = at(x, y); if (!ready() || (!A.faces.length && !A.big)) { toast(T('build.need'), 'warn'); return false; } drag = { set: new Set(f < 0 ? [] : [f]), first: f, away: e.altKey, line: [[x, y]], box: e.shiftKey ? [x, y] : null }; return true; }
export function move(e, x, y) { if (!drag) return; drag.away = e.altKey; const [a, b] = drag.line.at(-1), n = Math.max(1, Math.min(400, Math.ceil(Math.hypot(x - a, y - b) / 2))); if (drag.box) { const [u, v] = drag.box, x0 = Math.min(u, x), x1 = Math.max(u, x), y0 = Math.min(v, y), y1 = Math.max(v, y); drag.set = new Set(A.faces.flatMap((f, i) => (f.poly.some(([p, q]) => p >= x0 && p <= x1 && q >= y0 && q <= y1) || inFace(f, (x0 + x1) / 2, (y0 + y1) / 2) ? [i] : []))); if (!drag.set.has(drag.first)) drag.first = [...drag.set][0] ?? -1; } else for (let i = 1; i <= n; i++) { const f = at(a + (x - a) * i / n, b + (y - b) * i / n); if (f >= 0) { drag.set.add(f); if (drag.first < 0) drag.first = f; } } drag.line.push([x, y]); hot = -1; }
export function cancel() { drag = null; }
export function up() {
  const d = drag; drag = null; if (!d || !d.set.size) return; build(d.set, d.first, d.away);
}
/** areas → one shape, or gone. first = the area the drag began in: its colour stays */
export function build(set, first, away) {
  const a = ready(); if (!a) return; const F = [...set].map((i) => a.faces[i]), hit = L.map((n, k) => F.some((f) => f.in.includes(k))), lead = a.faces[first]?.top ?? -1, base = lead >= 0 ? lead : Math.max(-1, ...F.map((f) => f.top)); if (away && !hit.some(Boolean)) return toast(T('build.empty'), 'warn');
  if (!away && F.length === 1 && F[0].in.length === 1 && a.faces.filter((f) => f.in.includes(F[0].in[0])).length === 1) return; const path = away ? null : a.join(set); if (!away && !path) return; checkpoint(); const keep = [], gone = []; let made = null;
  const own = L.map((n, k) => (hit[k] ? a.faces.flatMap((f, i) => (f.in.includes(k) && !set.has(i) ? [i] : [])) : null)), src = base >= 0 ? L[base] : L.at(-1), m0 = local(src);
  if (path) { made = structuredClone(src); made.id = newNode('path').id; made.children = []; delete made.ui; if (!made.style.fill && !made.style.grad) made.style.fill = src.style.stroke ? [...src.style.stroke] : [0.58, 0.455, 0.84, 1]; made.name = uniqueName(base >= 0 && !own[base]?.length ? src.name : T('build.name'), nodeNames()); const topmost = L.filter((_, k) => hit[k]).at(-1) || src, f = find(topmost.id); f.list.splice(f.index + 1, 0, made); }
  L.forEach((n, k) => { if (cuts(n)) { if (away) { keep.push(n); return; } const r = a.rest(k, set); if (!r) gone.push(n); else { setShape(n, toParent(n, r), local(n)); keep.push(n); } return; } if (!hit[k]) { keep.push(n); return; } const r = own[k].length ? a.join(new Set(own[k])) : null; if (r) { setShape(n, toParent(n, r), local(n)); keep.push(n); } else gone.push(n); });
  if (made) { setShape(made, toParent(made, path), m0, false); keep.push(made); } for (const n of gone) if (n.children.length) { const f = find(n.id); f.list.splice(f.index, 0, ...n.children.splice(0)); } removeNodes(gone); forget(); select(keep.map((n) => n.id)); changed();
}
/** Divide: every area becomes a layer of its own; lines cut and go away */
export function divide() {
  const S = leaves(topSelected().filter((n) => !n.locked)), a = S.length && arrange(S.map(pathOf)); if (!a) return toast(T(S.length ? 'build.big' : 'comb.need_two'), 'warn'); const R = a.faces.filter((f) => f.top >= 0); if (R.length < 2) return toast(T('comb.whole'), 'warn');
  checkpoint(); const made = []; S.forEach((n, k) => { const mine = R.filter((f) => f.top === k); if (!mine.length) return; const m = local(n), nm = n.name; n.name = ''; mine.forEach((f, i) => { const c = structuredClone(n), w = find(n.id); c.id = newNode('path').id; c.children = []; delete c.ui; c.name = uniqueName(mine.length > 1 ? `${nm} ${i + 1}` : nm, nodeNames()); w.list.splice(w.index + 1 + i, 0, c); setShape(c, toParent(n, f.path), m); made.push(c); }); });
  for (const n of S) if (n.children.length) { const f = find(n.id); f.list.splice(f.index, 0, ...n.children.splice(0)); } removeNodes(S); if (made.length > 40) select([groupNodes(made, T('type.group')).id]); else select(made.map((n) => n.id)); changed(); toast(T('comb.divided', { n: made.length }));
}
/** on the canvas: ctx in screen pixels, m = the artboard's matrix */
export function draw(ctx, m, acc) {
  const a = ready(); if (!a) return; const z = Math.hypot(m[0], m[1]) || 1; ctx.save(); ctx.transform(...m); ctx.lineWidth = 1 / z; ctx.strokeStyle = acc; ctx.globalAlpha = 0.75; for (const p of D2) ctx.stroke(p); ctx.globalAlpha = 1; const on_ = drag ? [...drag.set] : hot >= 0 ? [hot] : [], away = drag ? drag.away : false; for (const i of on_) { if (!D2[i]) continue; ctx.fillStyle = mesh(ctx, away, z); ctx.fill(D2[i], 'evenodd'); ctx.lineWidth = 2.5 / z; ctx.strokeStyle = away ? '#ff4f6d' : drag ? '#ffe14d' : acc; ctx.stroke(D2[i]); }
  if (drag?.line.length > 1) { ctx.lineJoin = ctx.lineCap = 'round'; if (drag.box) { const [u, v] = drag.box, [x, y] = drag.line.at(-1); ctx.lineWidth = 1.5 / z; ctx.strokeStyle = '#fff'; ctx.strokeRect(Math.min(u, x), Math.min(v, y), Math.abs(x - u), Math.abs(y - v)); } else for (const [c, w] of [['#000a', 5], [away ? '#ff4f6d' : '#fff', 2.5]]) { ctx.strokeStyle = c; ctx.lineWidth = w / z; ctx.beginPath(); drag.line.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...p)); ctx.stroke(); } } ctx.restore();
}
const dots = {}; function mesh(ctx, away, z) { const k = away ? 'r' : 'g'; let c = dots[k]; if (!c) { c = dots[k] = document.createElement('canvas'); c.width = c.height = 6; const x = c.getContext('2d'); x.fillStyle = away ? '#ff305588' : '#ffffff55'; x.fillRect(0, 0, 6, 6); x.fillStyle = away ? '#fff' : '#000b'; x.fillRect(0, 0, 2, 2); x.fillRect(3, 3, 2, 2); } const p = ctx.createPattern(c, 'repeat'); p.setTransform(new DOMMatrix([1 / z, 0, 0, 1 / z, 0, 0])); return p; }
