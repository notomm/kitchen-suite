// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Shapes as outlines (no DOM), giving a layer another outline, and the Pathfinder.
import { piece, local, parentWorld, walk } from './doc.js';
import { inv, apply, mul, parts, pathBounds, rounded, roundRectD, ellipseD } from './geom.js';
import { through } from './gradient.js';
import { combine } from './combine.js';
import { cubics } from './snap.js';
import { parsePath } from '../io/svg.js';
export const SHAPE = /^(rect|ellipse|path)$/;
/** a path moved by matrix m */
export function mapPath(p, m) { p = structuredClone(p); const v = (h) => [m[0] * h[0] + m[2] * h[1], m[1] * h[0] + m[3] * h[1]]; for (const o of parts(p)) for (const q of o.pts) { [q.x, q.y] = apply(m, q.x, q.y); q.i = v(q.i); q.o = v(q.o); if (q.r) q.r *= Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); } return p; }
/** a layer's outline as a path in the space of matrix m. edge = the outer edge of a rectangle or circle with a line around it; otherwise that line counts from its middle, like a path's */
export function outline(n, m, edge = false) {
  const s = !edge && SHAPE.test(n.type) && n.type !== 'path' && n.style.stroke ? n.style.strokeW / 2 : 0, w = n.w - 2 * s, h = n.h - 2 * s;
  return mapPath(n.type === 'path' ? rounded(n.path) : { ...parsePath(n.type === 'ellipse' ? ellipseD(s, s, w, h) : roundRectD(s, s, w, h, (n.type === 'rect' ? n.style.radius : [0, 0, 0, 0]).map((r) => Math.max(0, r - s))))[0], closed: true }, m);
}
/** makes layer n a path with this outline (given in its parent's space); its colours, gradient and animations stay. evenodd: how holes count */
export function setShape(n, r, m = local(n, null), anims = true) {
  const b = pathBounds(r), size = { w: Math.max(1, b.w), h: Math.max(1, b.h) }, dx = b.x - n.x, dy = b.y - n.y, st = n.style; r = mapPath(r, [1, 0, 0, 1, -b.x, -b.y]); if (st.pat) { const o = apply(m, st.pat.x || 0, st.pat.y || 0), k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); st.pat = { ...st.pat, x: +(o[0] - b.x).toFixed(2), y: +(o[1] - b.y).toFixed(2), r: +((st.pat.r || 0) + Math.atan2(m[1], m[0]) * 180 / Math.PI).toFixed(2), s: +((st.pat.s || 1) * k).toFixed(4) }; } if (st.grad) st.grad = through(st.grad, n, m, { ...b, ...size }); delete st.radius;
  Object.assign(n, { type: 'path', path: r, x: b.x, y: b.y, ...size, rot: 0, sx: 1, sy: 1 }); delete n.shape; if (anims) for (const a of piece().anims) for (const t of a.tracks) if (t.node === n.id && t.prop === 'position') for (const k of t.keys) k.v = [k.v[0] + dx, k.v[1] + dy];
}
/** a rectangle or circle becomes a path that looks the same and turns and moves the same */
export function toPath(n) { if (n.type === 'path' || !SHAPE.test(n.type)) return; const p = n.type === 'rect' ? { closed: true, pts: [[0, 0], [n.w, 0], [n.w, n.h], [0, n.h]].map(([x, y], i) => ({ x, y, i: [0, 0], o: [0, 0], ...(n.style.radius[i] ? { r: Math.min(n.style.radius[i], n.w / 2, n.h / 2) } : {}) })) } : outline(n, [1, 0, 0, 1, 0, 0]); n.path = p; n.type = 'path'; delete n.style.radius; }
/** the shapes in some layers, also those in groups, the one at the back first */
export function leaves(list, ok = SHAPE) { const S = new Set(), out = []; walk(list, (n) => { if (!n.locked && n.visible && ok.test(n.type)) S.add(n); }); walk(piece()?.nodes || [], (n) => { if (S.has(n)) out.push(n); }); return out; }

// ---------------------------------------------------------------- pathfinder
const area = (o) => { let a = 0; for (const s of cubics(o)) { let x = s[0], y = s[1]; for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t], X = k[0] * s[0] + k[1] * s[2] + k[2] * s[4] + k[3] * s[6], Y = k[0] * s[1] + k[1] * s[3] + k[2] * s[5] + k[3] * s[7]; a += x * Y - X * y; x = X; y = Y; } } return Math.abs(a) / 2; };
const poly = (o) => cubics(o).flatMap((s) => Array.from({ length: 8 }, (_, i) => { const t = i / 8, u = 1 - t; return [u * u * u * s[0] + 3 * u * u * t * s[2] + 3 * u * t * t * s[4] + t * t * t * s[6], u * u * u * s[1] + 3 * u * u * t * s[3] + 3 * u * t * t * s[5] + t * t * t * s[7]]; }));
const inPoly = (P, [x, y]) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) r = !r; return r; };
/** separate pieces of a path, each one with its own holes */
export function islands(path) { const L = parts(path).map(({ pts }) => ({ closed: true, pts })).map((o) => ({ o, P: poly(o), a: area(o) })).filter((q) => q.a > 0.02), inside = (q, r) => r !== q && r.a > q.a && inPoly(r.P, q.P[3]); for (const q of L) q.in = L.filter((r) => inside(q, r)); const outer = L.filter((q) => q.in.length % 2 === 0); return outer.map((q) => { const h = L.filter((r) => r.in.length === q.in.length + 1 && r.in.includes(q)).map((r) => r.o); return { ...q.o, ...(h.length ? { subs: h } : {}), rule: 'evenodd' }; }); }
/** shapes = outlines in one space, the one at the back first; key(i) = its colour, for merge → [{ path, from: which shape it looks like }] */
export function pathfind(shapes, op, key = () => '') {
  let gap = 0; const c = (L, how) => { if (L.length < 2) return L[0]; const r = combine(L, how); gap = Math.max(gap, combine.gap); return r && { ...r, rule: 'evenodd' }; }, n = shapes.length, out = [], put = (path, from) => { if (path && islands(path).length) out.push({ path, from }); };
  if (/^(unite|subtract|intersect|exclude)$/.test(op)) put(c(shapes, op), op === 'subtract' ? 0 : n - 1);
  else if (op === 'minus_back') put(c([shapes[n - 1], ...shapes.slice(0, -1)], 'subtract'), n - 1);
  else if (op === 'crop') for (let i = 0; i < n - 1; i++) { const a = c([shapes[i], shapes[n - 1]], 'intersect'); put(a && c([a, ...shapes.slice(i + 1, n - 1)], 'subtract'), i); }
  else if (op === 'divide') { let R = []; shapes.forEach((s, i) => { const N = []; for (const r of R) { const a = c([r.path, s], 'intersect'), b = c([r.path, s], 'subtract'); if (b) N.push({ path: b, from: r.from }); if (a) N.push({ path: a, from: i }); } const rest = c([s, ...shapes.slice(0, i)], 'subtract'); if (rest) N.push({ path: rest, from: i }); R = N; }); for (const r of R) for (const q of islands(r.path)) out.push({ path: q, from: r.from }); out.sort((a, b) => a.from - b.from); }
  else { const T = shapes.map((s, i) => ({ path: c([s, ...shapes.slice(i + 1)], 'subtract'), from: i })).filter((t) => t.path); if (op === 'trim') T.forEach((t) => put(t.path, t.from)); else { const G = new Map(); for (const t of T) { const k = key(t.from); G.set(k, [...(G.get(k) || []), t]); } for (const L of G.values()) put(c(L.map((t) => t.path), 'unite'), L.at(-1).from); out.sort((a, b) => a.from - b.from); } }
  out.gap = gap; return out;
}
export const toParent = (n, path) => mapPath(path, inv(parentWorld(n)));
export const space = (n) => mul(parentWorld(n), local(n));
