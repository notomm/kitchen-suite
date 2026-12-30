// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Gradient fills of rectangles, circles and paths (no DOM). style.grad = { kind: 'linear'|'radial', a, b, c?, stops: [{ t: 0…1, c: [r, g, b, a] }] }
//   a, b = start and end (radial: centre and edge), c = the edge the other way (radial only), as parts of the layer's box, so they follow its size.
//   style.fill stays as the plain colour underneath: null still means “no fill”.
import { apply, mul } from './geom.js';
const r4 = (v) => +(+v).toFixed(4), px = (n, p) => [p[0] * n.w, p[1] * n.h];
export const newGrad = (kind, fill) => { const c = fill || [0.58, 0.455, 0.84, 1]; return { kind, ...(kind === 'linear' ? { a: [0.5, 0], b: [0.5, 1] } : { a: [0.5, 0.5], b: [1, 0.5], c: [0.5, 1] }), stops: [{ t: 0, c: [...c.slice(0, 3).map((v) => r4(v + (1 - v) * 0.35)), c[3] ?? 1] }, { t: 1, c: [...c.slice(0, 3).map((v) => r4(v * 0.65)), c[3] ?? 1] }] }; };
export const sorted = (g) => [...g.stops].sort((x, y) => x.t - y.t);
/** in the layer's pixels: { a, b } for a linear one, { m } for a radial one (m: a circle of radius 1 around 0, 0 → the layer) */
export function geometry(n, g) { const a = px(n, g.a), b = px(n, g.b); if (g.kind === 'linear') return { a, b }; const c = g.c ? px(n, g.c) : [a[0] - (b[1] - a[1]), a[1] + b[0] - a[0]]; return { m: [b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1]] }; }
/** the colour at t */
export function colourAt(g, t) { const S = sorted(g); if (t <= S[0].t) return [...S[0].c]; for (let i = 1; i < S.length; i++) if (t <= S[i].t) { const p = S[i - 1], q = S[i], k = q.t > p.t ? (t - p.t) / (q.t - p.t) : 1; return p.c.map((v, j) => v + (q.c[j] - v) * k); } return [...S.at(-1).c]; }
const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
export function svgDef(n, g, id) { const G = geometry(n, g), f = (v) => +v.toFixed(3), S = sorted(g).map((s) => `<stop offset="${r4(s.t)}" stop-color="${hex(s.c)}" stop-opacity="${r4(s.c[3] ?? 1)}"/>`).join(''); return g.kind === 'linear' ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(G.a[0])}" y1="${f(G.a[1])}" x2="${f(G.b[0])}" y2="${f(G.b[1])}">${S}</linearGradient>` : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="matrix(${G.m.map(f).join(' ')})">${S}</radialGradient>`; }
/** from another program: m = the gradient's space → pixels, p0/p1/r1 in that space, box = the layer's box in the same pixels */
export function fromSpace(kind, m, p0, p1, r1, stops, box) {
  const rel = (p) => [r4((p[0] - box.x) / (box.w || 1)), r4((p[1] - box.y) / (box.h || 1))]; if (kind === 'radial') { const o = apply(m, ...p1); return { kind, a: rel(o), b: rel(apply(m, p1[0] + r1, p1[1])), c: rel(apply(m, p1[0], p1[1] + r1)), stops }; }
  const A = apply(m, ...p0), B = apply(m, ...p1), dx = p1[0] - p0[0], dy = p1[1] - p0[1], d = [-dy * m[0] + dx * m[2], -dy * m[1] + dx * m[3]], L = Math.hypot(...d) || 1, nx = -d[1] / L, ny = d[0] / L, k = (B[0] - A[0]) * nx + (B[1] - A[1]) * ny; return { kind, a: rel(A), b: rel([A[0] + nx * k, A[1] + ny * k]), stops };   // lines of one colour stay where they are, also in a stretched gradient
}
/** many samples → few stops that give the same colours */
export function fewer(S, tol = 0.006) { const out = [S[0]], go = (lo, hi) => { let far = 0, at = -1; for (let i = lo + 1; i < hi; i++) { const k = (S[i].t - S[lo].t) / (S[hi].t - S[lo].t || 1), e = Math.max(...S[i].c.map((v, j) => Math.abs(v - (S[lo].c[j] + (S[hi].c[j] - S[lo].c[j]) * k)))); if (e > far) { far = e; at = i; } } if (far > tol) { go(lo, at); out.push(S[at]); go(at, hi); } }; if (S.length > 1) { go(0, S.length - 1); out.push(S.at(-1)); } return out.map((s) => ({ t: r4(s.t), c: s.c.map(r4) })); }
/** the same gradient for a box that changed inside the same picture (from, to: boxes in the same pixels) */
export function rebox(g, from, to) { const k = (p) => p && [r4((p[0] * from.w + from.x - to.x) / (to.w || 1)), r4((p[1] * from.h + from.y - to.y) / (to.h || 1))]; return { ...structuredClone(g), a: k(g.a), b: k(g.b), ...(g.c ? { c: k(g.c) } : {}) }; }
/** turned with the layer: m = old pixels → new pixels */
export function through(g, n, m, to) { const G = geometry(n, g); return g.kind === 'linear' ? fromSpace('linear', m, G.a, G.b, 0, structuredClone(g.stops), to) : fromSpace('radial', mul(m, G.m), [0, 0], [0, 0], 1, structuredClone(g.stops), to); }
