// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// What the importers have in common. An importer returns a draft:
//   { name, w, h, bg?, nodes, tracks: [{ node (id), prop, keys }] per animation: anims: [{ name, length, loop, tracks }], assets: [{ id, name, ext, bytes, w, h }], notes: Set }
// Nothing touches the project until the user has seen the notes.
import { newNode } from '../core/doc.js';
import { newId, LINEAR } from '../core/anim.js';
import { trs, boundsOf, corners } from '../core/geom.js';

export const draft = (name, w, h) => ({ name, w, h, bg: null, nodes: [], anims: [], assets: [], notes: new Set() });
/** Godot's Node2D: children sit around its origin. `box` = where its own content is, seen from the origin (null: only a pivot) */
export function node2D(type, { name, pos = [0, 0], rot = 0, scale = [1, 1], mod = [1, 1, 1, 1], visible = true, box = null, ...o }) { const n = newNode(type, { name, x: pos[0], y: pos[1], rot, sx: scale[0], sy: scale[1], mod: [...mod], visible, ...o }); n.origin = { pos, box }; return n; }
/** gives every node2D its box, once the whole tree is there: returns how far each node's position moved, for its keys */
export function settle(nodes, shift = new Map(), base = [0, 0]) {
  for (const n of nodes) {
    if (!n.origin) { n.x -= base[0]; n.y -= base[1]; if (base[0] || base[1]) shift.set(n.id, [-base[0], -base[1]]); settle(n.children, shift); continue; }
    let { pos, box } = n.origin; delete n.origin; const kids = n.children; if (!box) { settle(kids, shift); const pts = kids.flatMap((k) => corners(trs(k.x, k.y, k.rot, k.sx, k.sy, k.pivot[0] * k.w, k.pivot[1] * k.h), k.w, k.h)); box = pts.length ? boundsOf(pts) : { x: -10, y: -10, w: 20, h: 20 }; box = { x: box.x, y: box.y, w: Math.max(1, box.w), h: Math.max(1, box.h) };
      for (const k of kids) { k.x -= box.x; k.y -= box.y; const s = shift.get(k.id) || [0, 0]; shift.set(k.id, [s[0] - box.x, s[1] - box.y]); } } else settle(kids, shift, [box.x, box.y]);
    n.w = box.w; n.h = box.h; n.pivot = [-box.x / box.w, -box.y / box.h]; n.x = pos[0] + box.x - base[0]; n.y = pos[1] + box.y - base[1]; shift.set(n.id, [box.x - base[0], box.y - base[1]]);
  } return shift;
}
export function shiftKeys(anims, shift) { for (const a of anims) for (const t of a.tracks) { const s = t.prop === 'position' && shift.get(t.node); if (s) for (const k of t.keys) k.v = [k.v[0] + s[0], k.v[1] + s[1]]; } }
/** Godot's transition number (ease()) as a curve */
export function fromTransition(e) {
  if (e === 1 || e === undefined) return [...LINEAR]; if (e === 0) return 'hold'; if (e > 1) return [1 / 3, 0, 2 / 3, Math.max(0, 1 - e / 3)]; if (e > 0) return [1 / 3, Math.min(1, 1 / e / 3), 2 / 3, 1]; return e <= -1 ? [0.45, 0.03, 0.55, 0.97] : [0.1, 0.45, 0.9, 0.55];
}
/** Bezier tracks of one property (x and y…) as one Ladle track, or sampled when the parts don't share their keys */
export function joinBezier(list, rest) {   // list[c] = [{ t, v, in: [dt, dv], out: [dt, dv] }] or null (that part is not animated)
  const have = list.filter(Boolean), A = have[0], same = have.every((L) => L.length === A.length && L.every((k, i) => Math.abs(k.t - A[i].t) < 1e-4)), at = (i) => list.map((L, c) => (L ? L[i].v : rest[c]));
  if (same) { const out = []; let ok = true;
    for (let i = 0; i < A.length; i++) { const n = A[i + 1]; let e = [...LINEAR]; if (n) { const seg = have.map((L) => ({ a: L[i], b: L[i + 1] })).sort((p, q) => Math.abs(q.b.v - q.a.v) - Math.abs(p.b.v - p.a.v)), dt = n.t - A[i].t, eq = ({ a, b }) => { const dv = b.v - a.v; return Math.abs(dv) < 1e-6 ? null : [a.out[0] / dt, a.out[1] / dv, 1 + b.in[0] / dt, 1 + b.in[1] / dv]; }; const E = seg.map(eq).filter(Boolean); if (E.length) { e = E[0].map((v) => +v.toFixed(4)); if (E.some((q) => q.some((v, k) => Math.abs(v - e[k]) > 0.02))) ok = false; } else if (seg.some(({ a, b }) => a.out[1] || b.in[1])) ok = false; } out.push({ t: +A[i].t.toFixed(5), v: at(i), e }); }
    if (ok) { for (let i = 0; i < out.length - 1; i++) if (out[i + 1] && out[i + 2] !== undefined && out[i + 2].t - out[i + 1].t < 2.5e-4 && out[i + 1].v.every((v, c) => Math.abs(v - out[i].v[c]) < 1e-5)) { out[i].e = 'hold'; out.splice(i + 1, 1); } return out; } }
  const ts = have.flatMap((L) => L.map((k) => k.t)), t0 = Math.min(...ts), t1 = Math.max(...ts), n = Math.max(1, Math.ceil((t1 - t0) * 30)); return Array.from({ length: n + 1 }, (_, i) => { const t = t0 + (t1 - t0) * i / n; return { t: +t.toFixed(5), v: list.map((L, c) => (L ? bezierAt(L, t) : rest[c])), e: [...LINEAR] }; });
}
function bezierAt(K, t) { if (t <= K[0].t) return K[0].v; if (t >= K.at(-1).t) return K.at(-1).v; const i = K.findIndex((k, j) => K[j + 1].t > t), a = K[i], b = K[i + 1], P = [[a.t, a.v], [a.t + a.out[0], a.v + a.out[1]], [b.t + b.in[0], b.v + b.in[1]], [b.t, b.v]], f = (c, s) => { const u = 1 - s; return u * u * u * P[0][c] + 3 * u * u * s * P[1][c] + 3 * u * s * s * P[2][c] + s * s * s * P[3][c]; }; let lo = 0, hi = 1; for (let k = 0; k < 24; k++) { const s = (lo + hi) / 2; if (f(0, s) < t) lo = s; else hi = s; } return f(1, lo); }
/** Godot value tracks → Ladle tracks. T = [{ node (Ladle id), prop: Godot's name, keys: [{ t, v, e }], step (jumps), cubic, bezier: component keys }], rest(id, prop) = values without animation */
export function convertTracks(T, rest, notes, note) {
  const out = [], byNode = new Map(); for (const t of T) { if (!byNode.has(t.node)) byNode.set(t.node, {}); byNode.get(t.node)[t.prop] = t; }
  const val = (t, map = (v) => v) => t.keys.map((k) => ({ t: +k.t.toFixed(5), v: map(k.v), e: t.step ? 'hold' : fromTransition(k.e) })), COMP = { position: ['position:x', 'position:y'], scale: ['scale:x', 'scale:y'], rotation: ['rotation'], opacity: ['modulate:a'], tint: ['modulate:r', 'modulate:g', 'modulate:b'] };
  for (const [node, P] of byNode) { const put = (prop, keys) => { if (keys.length) out.push({ id: newId('t'), node, prop, keys }); };
    for (const k of Object.values(P)) if (k.cubic) { note('imp.cubic'); }
    for (const [prop, names] of Object.entries(COMP)) { if (!names.some((n) => P[n]) || (prop === 'rotation' && !P.rotation.bezier)) continue; const L = names.map((n) => P[n] && (P[n].bezier || P[n].keys.map((k, i, K) => { const e = fromTransition(k.e), nx = K[i + 1], pv = K[i - 1], pe = pv && fromTransition(pv.e); return { t: k.t, v: k.v, out: nx && Array.isArray(e) ? [e[0] * (nx.t - k.t), e[1] * (nx.v - k.v)] : [0, 0], in: pv && Array.isArray(pe) ? [(pe[2] - 1) * (k.t - pv.t), (pe[3] - 1) * (k.v - pv.v)] : [0, 0] }; }))); put(prop, joinBezier(L, rest(node, prop))); }
    if (P.position) put('position', val(P.position)); if (P.scale) put('scale', val(P.scale)); if (P.rotation && !P.rotation.bezier) put('rotation', val(P.rotation, (v) => [v])); if (P.modulate) { const K = P.modulate.keys, dif = (a, b) => K.some((k) => k.v.slice(a, b).some((v, i) => Math.abs(v - K[0].v[a + i]) > 1e-4)); if (dif(3, 4)) put('opacity', val(P.modulate, (v) => [v[3] ?? 1])); if (dif(0, 3)) put('tint', val(P.modulate, (v) => v.slice(0, 3))); }
    if (P.visible) { if (P.modulate || P['modulate:a']) note('imp.visible'); else put('opacity', val({ ...P.visible, step: true }, (v) => [v ? 1 : 0])); } }
  return out;
}
export const animOf = (name, length, loop, tracks) => ({ id: newId('a'), name, length: Math.max(0.05, length || 1), loop: loop || 'none', step: 1 / 60, tracks });

