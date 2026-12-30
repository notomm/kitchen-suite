// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Low poly (no DOM): curves become straight edges, like Blender's Un-Subdivide and Decimate for a mesh, but for an outline.
import { parts, rounded } from './geom.js';
import { cubics } from './snap.js';
const at = (s, t) => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [a * s[0] + b * s[2] + c * s[4] + d * s[6], a * s[1] + b * s[3] + c * s[5] + d * s[7]]; };
const area = (Q) => { let s = 0; for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const turn = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]]; return Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])); };
/** the outline as close points: { x, y, s: how far along, c: a corner of the drawing } */
function sample(p) {
  const S = cubics(p).filter((g) => g.some((v, i) => Math.abs(v - g[i % 2]) > 1e-6)), Q = []; let s = 0; if (!S.length) return { Q: p.pts.map((q) => ({ x: q.x, y: q.y, s: 0, c: true })), L: 0 };
  S.forEach((g) => { const n = 48; for (let i = 0; i < n; i++) { const [x, y] = at(g, i / n), l = Q.at(-1); if (l) s += Math.hypot(x - l.x, y - l.y); if (!l || i || Math.hypot(x - l.x, y - l.y) > 1e-6) Q.push({ x, y, s, c: false, k: !i }); } }); const [ex, ey] = at(S.at(-1), 1); let L = s + Math.hypot(ex - Q.at(-1).x, ey - Q.at(-1).y); if (!p.closed) Q.push({ x: ex, y: ey, s: L, c: true, k: true });
  Q.forEach((q, i) => { if (!q.k) return; const a = Q[(i + Q.length - 1) % Q.length], b = Q[(i + 1) % Q.length]; q.c = (!p.closed && (!i || i === Q.length - 1)) || turn([a.x, a.y], [q.x, q.y], [b.x, b.y]) > 0.44; }); return { Q, L };
}
/** N points at the same distance from each other; corners stay where they are and share the rest */
function even(Q, L, N, closed, corners, start) {
  const P = (s) => { if (closed) s = ((s % L) + L) % L; let a = 0, b = Q.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (Q[m].s <= s) a = m; else b = m - 1; } const p = Q[a], q = Q[a + 1] || (closed ? { ...Q[0], s: L } : p), t = q.s > p.s ? (s - p.s) / (q.s - p.s) : 0; return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, s }; };
  const C = corners ? Q.filter((q) => q.c) : closed ? [] : [Q[0], Q.at(-1)]; if (!C.length) { const s0 = Q.reduce((b, q) => (q.x > b.x + 1e-6 ? q : b)).s; return Array.from({ length: N }, (_, i) => P(s0 + (i + start) * L / N)); }
  const E = C.slice(0, closed ? undefined : -1).map((c, i) => ({ a: c.s, l: i + 1 < C.length ? C[i + 1].s - c.s : L - c.s + C[0].s, n: 1 })); for (let k = C.length; k < N; k++) { const e = E.reduce((b, q) => (q.l / q.n > b.l / b.n ? q : b)); e.n++; }
  const out = E.flatMap((e, i) => Array.from({ length: e.n }, (_, k) => (k ? P(e.a + e.l * k / e.n) : { ...C[i], fix: true }))); if (!closed) out.push({ ...C.at(-1), fix: true }); return out;
}
/** the N points that say most about the shape: the one that changes it least goes, again and again */
function decimate(Q, N, closed, corners) {
  const R = Q.map((q) => ({ ...q, fix: q.c && (corners || !closed) })), n = R.length, prev = R.map((_, i) => i - 1), next = R.map((_, i) => i + 1); if (closed) { prev[0] = n - 1; next[n - 1] = 0; } let left = n; const gone = new Uint8Array(n), cost = (i) => { const a = R[prev[i]], b = R[i], c = R[next[i]]; if (!a || !c) return Infinity; return Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) + (b.fix ? 1e9 : 0); }, W = R.map((_, i) => cost(i));
  while (left > N) { let b = -1; for (let i = 0; i < n; i++) if (!gone[i] && (b < 0 || W[i] < W[b])) b = i; if (!Number.isFinite(W[b])) break; gone[b] = 1; left--; const p = prev[b], q = next[b], w = W[b]; next[p] = q; prev[q] = p; for (const i of [p, q]) W[i] = Math.max(cost(i), R[i].fix ? 0 : Math.min(w, 1e8)); } return R.filter((_, i) => !gone[i]);
}
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const LOW = { points: 6, how: 'even', corners: true, size: true, start: 0, rough: 0, seed: 1 };
/** o = { points: of the longest outline (shorter ones get fewer), how: 'even' | 'shape', corners: keep them, size: keep the area, start: 0…1 of a step, rough: 0…1, seed } */
export function lowPoly(path, o = {}) {
  o = { ...LOW, ...o }; const S = parts(rounded(path)).map(({ closed, pts }) => ({ closed, pts })).map((p) => ({ p, ...sample(p) })), far = Math.max(...S.map((q) => q.L)) || 1, r = rng(o.seed * 7919), n = (v) => +v.toFixed(3) || 0;
  const out = S.map(({ p, Q, L }) => { const low = p.closed ? 3 : 2, /* a small part keeps its corners as long as the number allows, or a kite would become a triangle */ N = Math.max(low, Math.min(Q.length, Math.max(Math.round(o.points * L / far), o.corners ? Math.min(o.points, Q.filter((q) => q.c).length) : 0))); if (Q.length <= low) return { closed: p.closed, pts: Q.map((q) => ({ x: n(q.x), y: n(q.y), i: [0, 0], o: [0, 0] })) };
    const sharp = o.corners && Q.filter((q) => q.c).length > N, R = o.how === 'shape' || sharp ? decimate(Q, N, p.closed, o.corners && !sharp) : even(Q, L, N, p.closed, o.corners, o.start);
    const full = area(Q.map((q) => [q.x, q.y])), step = L / Math.max(1, R.length), out_ = (V) => V.map((q, i) => { const a = V[(i + V.length - 1) % V.length], b = V[(i + 1) % V.length], x = b.y - a.y, y = a.x - b.x, l = Math.hypot(x, y) || 1, s = Math.sign(full) || 1; return [x / l * s, y / l * s]; });
    // straight edges cut the bulges off, so the points go out until the area is the one of the drawing
    if (o.size && p.closed && R.length > 2 && R.some((q) => !q.fix)) { const D = out_(R), put = (d) => R.map((q, i) => (q.fix ? [q.x, q.y] : [q.x + D[i][0] * d, q.y + D[i][1] * d])), miss = (d) => Math.abs(full) - Math.abs(area(put(d))); let a = -step * 0.6, b = step * 0.6; if (miss(a) * miss(b) < 0) { for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (miss(a) * miss(m) <= 0) b = m; else a = m; } } else b = a = 0; put((a + b) / 2).forEach(([x, y], i) => { R[i].x = x; R[i].y = y; }); }
    if (o.rough > 0) { const D = out_(R); R.forEach((q, i) => { const e = (!p.closed && (!i || i === R.length - 1)) || q.fix, u = (r() - 0.5) * step * 0.7 * o.rough, v = (r() - 0.5) * step * 0.8 * o.rough; if (e) return; q.x += D[i][0] * u - D[i][1] * v; q.y += D[i][1] * u + D[i][0] * v; }); }
    return { closed: p.closed, pts: R.map((q) => ({ x: n(q.x), y: n(q.y), i: [0, 0], o: [0, 0] })) }; });
  const { subs, ...rest } = path; return { ...rest, ...out[0], ...(out.length > 1 ? { subs: out.slice(1) } : {}) };
}
