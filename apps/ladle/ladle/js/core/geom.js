// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// 2D matrices [a, b, c, d, e, f] (as in Canvas and Godot's Transform2D) and vector shapes (no DOM).
export const ID = [1, 0, 0, 1, 0, 0];
export const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const inv = (m) => { const d = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** Godot's Control transform: position, then rotation and scale around the pivot (px, py in pixels) */
export function trs(x, y, rot, sx, sy, px, py) {
  const c = Math.cos(rot), s = Math.sin(rot), a = c * sx, b = s * sx, d = -s * sy, e = c * sy;
  return [a, b, d, e, x + px - a * px - d * py, y + py - b * px - e * py];
}
export function boundsOf(points) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of points) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; }
export const corners = (m, w, h) => [apply(m, 0, 0), apply(m, w, 0), apply(m, w, h), apply(m, 0, h)];

// ---- paths: { closed, pts: [{ x, y, i: [dx, dy], o: [dx, dy] }], subs?: [more outlines, for holes], rule?: 'evenodd' }
export const parts = (p) => (p.subs ? [p, ...p.subs] : [p]);
export const segments = (p) => p.pts.slice(0, p.closed ? undefined : -1).map((a, k) => [a, p.pts[(k + 1) % p.pts.length]]);
const flat = (a, b) => !a.o[0] && !a.o[1] && !b.i[0] && !b.i[1];
const n = (v) => +v.toFixed(3);
/** rounded corners: a point with r is drawn as an arc of that radius (shorter when there is no room). The point itself stays, so the corner can be made sharp again */
export function rounded(p) { if (!parts(p).some((o) => o.pts.some((q) => q.r > 0))) return p; const [a, ...b] = parts(p).map(roundOne); return { ...p, ...a, ...(b.length ? { subs: b } : {}) }; }
function roundOne(p) {
  const n = p.pts.length; if (n < 3 || !p.pts.some((q) => q.r > 0)) return p; const S = segments(p).map(([a, b]) => { const line = flat(a, b), s = [a.x, a.y, a.x + a.o[0], a.y + a.o[1], b.x + b.i[0], b.y + b.i[1], b.x, b.y]; if (line) for (const c of [0, 1]) { s[2 + c] = s[c] + (s[6 + c] - s[c]) / 3; s[4 + c] = s[c] + (s[6 + c] - s[c]) * 2 / 3; } return { s, line, L: line ? Math.hypot(b.x - a.x, b.y - a.y) : lengthTo(s, 1), lo: 0, hi: 1 }; }), unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; }, has = (i) => p.pts[(i + n) % n].r > 0 && (p.closed || (i > 0 && i < n - 1)), cut = new Map();
  p.pts.forEach((q, i) => { if (!has(i)) return; const A = S[(i - 1 + n) % n], B = S[i], u = A.line ? unit(A.s[6] - A.s[0], A.s[7] - A.s[1]) : unit(A.s[6] - A.s[4] || A.s[6] - A.s[2], A.s[7] - A.s[5] || A.s[7] - A.s[3]), v = B.line ? unit(B.s[6] - B.s[0], B.s[7] - B.s[1]) : unit(B.s[2] - B.s[0] || B.s[4] - B.s[0], B.s[3] - B.s[1] || B.s[5] - B.s[1]), turn = Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])); if (turn < 0.03) return;
    const t = Math.min(q.r * Math.tan(Math.min(turn, 3.1) / 2), A.L * (has(i - 1) ? 0.5 : 1) - 1e-3, B.L * (has(i + 1) ? 0.5 : 1) - 1e-3); if (t < 0.01) return; A.hi = A.line ? 1 - t / A.L : timeAt(A.s, A.L - t); B.lo = B.line ? t / B.L : timeAt(B.s, t); cut.set(i, { turn, t }); });
  const C = S.map((g) => (g.lo > 0 || g.hi < 1 ? piece(g.s, g.lo, g.hi) : g.s)), pts = [], z = (g, x, y) => (g.line ? [0, 0] : [x, y]);
  p.pts.forEach((q, i) => { const A = p.closed || i ? C[(i - 1 + n) % n] : null, B = p.closed || i < n - 1 ? C[i] : null, gA = S[(i - 1 + n) % n], gB = S[i], c = cut.get(i); if (!c) { const { r, ...o } = q; pts.push({ ...o, i: A ? z(gA, A[4] - A[6], A[5] - A[7]) : [0, 0], o: B ? z(gB, B[2] - B[0], B[3] - B[1]) : [0, 0] }); return; }
    const u = gA.line ? unit(gA.s[6] - gA.s[0], gA.s[7] - gA.s[1]) : unit(A[6] - A[4], A[7] - A[5]), v = gB.line ? unit(gB.s[6] - gB.s[0], gB.s[7] - gB.s[1]) : unit(B[2] - B[0], B[3] - B[1]), k = 4 / 3 * Math.tan(c.turn / 4) * c.t / Math.tan(c.turn / 2); pts.push({ x: A[6], y: A[7], i: z(gA, A[4] - A[6], A[5] - A[7]), o: [u[0] * k, u[1] * k] }, { x: B[0], y: B[1], i: [-v[0] * k, -v[1] * k], o: z(gB, B[2] - B[0], B[3] - B[1]) }); });
  return { closed: p.closed, pts };
}
const pt = (s, t) => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [a * s[0] + b * s[2] + c * s[4] + d * s[6], a * s[1] + b * s[3] + c * s[5] + d * s[7]]; };
const lengthTo = (s, t) => { let L = 0, a = [s[0], s[1]]; for (let i = 1; i <= 32; i++) { const b = pt(s, t * i / 32); L += Math.hypot(b[0] - a[0], b[1] - a[1]); a = b; } return L; }, timeAt = (s, L) => { let a = 0, b = 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (lengthTo(s, m) < L) a = m; else b = m; } return (a + b) / 2; };
const piece = (s, a, b) => { const l = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], split = (P, t) => { const x = l(P[0], P[1], t), y = l(P[1], P[2], t), z = l(P[2], P[3], t), u = l(x, y, t), v = l(y, z, t), m = l(u, v, t); return [[P[0], x, u, m], [m, v, z, P[3]]]; }; let P = [[s[0], s[1]], [s[2], s[3]], [s[4], s[5]], [s[6], s[7]]]; P = split(P, b)[0]; P = split(P, b ? a / b : 0)[1]; return P.flat(); };
/** arcs that were drawn between two straight sides become a sharp point with that radius again → how many */
export function sharpen(p, only = null) {
  let count = 0; for (const o of parts(p)) { for (let i = 0; i < o.pts.length && o.pts.length > 2; i++) { const n = o.pts.length, a = o.pts[i], b = o.pts[(i + 1) % n], w = o.pts[(i - 1 + n) % n], y = o.pts[(i + 2) % n]; if ((!o.closed && (i === 0 || i >= n - 2)) || flat(a, b) || !flat(w, a) || !flat(b, y) || (only && !only.has(a) && !only.has(b))) continue; const u = [a.x - w.x, a.y - w.y], v = [y.x - b.x, y.y - b.y], lu = Math.hypot(...u), lv = Math.hypot(...v), k = u[0] * v[1] - u[1] * v[0]; if (!lu || !lv || Math.abs(k) < 0.02 * lu * lv) continue; if (Math.abs(u[0] * a.o[1] - u[1] * a.o[0]) > 0.05 * lu * Math.hypot(...a.o) || Math.abs(v[0] * b.i[1] - v[1] * b.i[0]) > 0.05 * lv * Math.hypot(...b.i)) continue;
    const t = ((b.x - a.x) * v[1] - (b.y - a.y) * v[0]) / k, x = a.x + u[0] * t, z = a.y + u[1] * t, d = Math.hypot(x - a.x, z - a.y), e = Math.hypot(x - b.x, z - b.y); if (t <= 0 || Math.abs(d - e) > 0.15 * Math.max(d, e)) continue; const turn = Math.abs(Math.atan2(k, u[0] * v[0] + u[1] * v[1])); Object.assign(a, { x, y: z, i: [0, 0], o: [0, 0], r: +((d + e) / 2 / Math.tan(turn / 2)).toFixed(3) }); o.pts.splice((i + 1) % n, 1); count++; } } return count;
}
export const pathD = (p) => parts(rounded(p)).map(oneD).join('');
function oneD(p) {
  if (!p.pts.length) return ''; let d = `M${n(p.pts[0].x)} ${n(p.pts[0].y)}`;
  for (const [a, b] of segments(p)) d += flat(a, b) ? `L${n(b.x)} ${n(b.y)}` : `C${n(a.x + a.o[0])} ${n(a.y + a.o[1])} ${n(b.x + b.i[0])} ${n(b.y + b.i[1])} ${n(b.x)} ${n(b.y)}`;
  return d + (p.closed ? 'Z' : '');
}
/** exact bounds: the points plus every curve's turning points */
export function pathBounds(p) {
  const out = parts(p).flatMap((s) => s.pts.map((q) => [q.x, q.y]));
  for (const [a, b] of parts(p).flatMap(segments)) { if (flat(a, b)) continue;
    const P = [[a.x, a.y], [a.x + a.o[0], a.y + a.o[1]], [b.x + b.i[0], b.y + b.i[1]], [b.x, b.y]];
    const at = (c, s) => { const u = 1 - s; return u * u * u * P[0][c] + 3 * u * u * s * P[1][c] + 3 * u * s * s * P[2][c] + s * s * s * P[3][c]; };
    for (const c of [0, 1]) { const A = -P[0][c] + 3 * P[1][c] - 3 * P[2][c] + P[3][c], B = 2 * (P[0][c] - 2 * P[1][c] + P[2][c]), C = P[1][c] - P[0][c]; let r = [];
      if (Math.abs(A) < 1e-9) { if (Math.abs(B) > 1e-9) r = [-C / B]; } else { const D = B * B - 4 * A * C; if (D >= 0) r = [(-B + Math.sqrt(D)) / (2 * A), (-B - Math.sqrt(D)) / (2 * A)]; }
      for (const s of r) if (s > 0 && s < 1) out.push([at(0, s), at(1, s)]); } }
  return boundsOf(out);
}
export function scalePath(p, sx, sy, radii = true) { for (const q of parts(p).flatMap((s) => s.pts)) { if (q.r && radii) q.r *= Math.sqrt(Math.abs(sx * sy)); q.x *= sx; q.y *= sy; q.i = [q.i[0] * sx, q.i[1] * sy]; q.o = [q.o[0] * sx, q.o[1] * sy]; } }
/** rounded rectangle [tl, tr, br, bl], radii limited to the box like Godot's StyleBoxFlat */
/** a rectangle with round corners as points of a path */
export function roundPts(w, h, rad) { const m = Math.min(1, w / Math.max(1e-6, rad[0] + rad[1], rad[3] + rad[2]), h / Math.max(1e-6, rad[0] + rad[3], rad[1] + rad[2])), [a, b, c, d] = rad.map((v) => v * m), K = 0.5523, out = [], at = (x, y, i, o) => out.push({ x, y, i, o }), Z = [0, 0]; if (a) { at(0, a, Z, [0, -a * K]); at(a, 0, [-a * K, 0], Z); } else at(0, 0, Z, Z); if (b) { at(w - b, 0, Z, [b * K, 0]); at(w, b, [0, -b * K], Z); } else at(w, 0, Z, Z); if (c) { at(w, h - c, Z, [0, c * K]); at(w - c, h, [c * K, 0], Z); } else at(w, h, Z, Z); if (d) { at(d, h, Z, [-d * K, 0]); at(0, h - d, [0, d * K], Z); } else at(0, h, Z, Z); return out.map((p) => ({ ...p, i: [...p.i], o: [...p.o] })); }
export function roundRectD(x, y, w, h, r) {
  const k = Math.min(1, w / Math.max(1e-6, r[0] + r[1], r[3] + r[2]), h / Math.max(1e-6, r[0] + r[3], r[1] + r[2])), [a, b, c, d] = r.map((v) => Math.max(0, v * k));
  return `M${x + a} ${y}H${x + w - b}A${b} ${b} 0 0 1 ${x + w} ${y + b}V${y + h - c}A${c} ${c} 0 0 1 ${x + w - c} ${y + h}H${x + d}A${d} ${d} 0 0 1 ${x} ${y + h - d}V${y + a}A${a} ${a} 0 0 1 ${x + a} ${y}Z`;
}
export const ellipseD = (x, y, w, h) => `M${x} ${y + h / 2}A${w / 2} ${h / 2} 0 1 1 ${x + w} ${y + h / 2}A${w / 2} ${h / 2} 0 1 1 ${x} ${y + h / 2}Z`;
