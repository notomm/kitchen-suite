// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Perspective, free distortion and skew of outlines (no DOM): a box becomes any four-cornered shape, as if it were turned in space.
import { parts, segments } from './geom.js';
import { fitCurve } from './tidy.js';
/** (u, v) in the unit square → the four corners Q (top left, top right, bottom right, bottom left) */
export function quad(Q) { const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = Q, dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, d = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / d, h = (dx1 * sy - sx * dy1) / d, a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, e = y1 - y0 + g * y1, f = y3 - y0 + h * y3; return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + x0) / w, (e * u + f * v + y0) / w]; }; }
/** no corner may cross the opposite side: the picture would turn inside out */
export const convex = (Q) => { let s = 0; for (let i = 0; i < 4; i++) { const a = Q[i], b = Q[(i + 1) % 4], c = Q[(i + 2) % 4], k = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(k) < 1) return false; if (s && Math.sign(k) !== s) return false; s = Math.sign(k); } return true; };
/** every point of a path through f; straight lines stay straight, curves are fitted again */
export function warpPath(path, f, tol = 0.12) {
  const one = (p) => { const S = [], add = (g, lo, hi, deep) => { const Q = Array.from({ length: 17 }, (_, i) => f(...g(lo + (hi - lo) * i / 16))), e = (hi - lo) * 1e-3, dir = (t) => { const a = f(...g(t)), b = f(...g(t + e)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }, r = fitCurve(Q, dir(lo), dir(hi - e)); if (r.err <= tol || deep > 3) return void S.push(r.c); const m = (lo + hi) / 2; add(g, lo, m, deep + 1); add(g, m, hi, deep + 1); };
    for (const [a, b] of segments(p)) { if (!a.o[0] && !a.o[1] && !b.i[0] && !b.i[1]) { const u = f(a.x, a.y), v = f(b.x, b.y); S.push([...u, ...u, ...v, ...v]); continue; } const x = [a.x, a.x + a.o[0], b.x + b.i[0], b.x], y = [a.y, a.y + a.o[1], b.y + b.i[1], b.y], B = (P, t) => { const w = 1 - t; return w * w * w * P[0] + 3 * w * w * t * P[1] + 3 * w * t * t * P[2] + t * t * t * P[3]; }; add((t) => [B(x, t), B(y, t)], 0, 1, 0); }
    const r = (v) => +v.toFixed(3), n = S.length, pts = S.map((s, i) => { const v = i || p.closed ? S[(i + n - 1) % n] : null; return { x: r(s[0]), y: r(s[1]), i: v ? [r(v[4] - v[6]), r(v[5] - v[7])] : [0, 0], o: [r(s[2] - s[0]), r(s[3] - s[1])] }; }); if (!p.closed && n) { const s = S[n - 1]; pts.push({ x: r(s[6]), y: r(s[7]), i: [r(s[4] - s[6]), r(s[5] - s[7])], o: [0, 0] }); } return { closed: p.closed, pts }; };
  const [a, ...b] = parts(path).map(one); return { ...path, ...a, ...(b.length ? { subs: b } : {}) };
}
