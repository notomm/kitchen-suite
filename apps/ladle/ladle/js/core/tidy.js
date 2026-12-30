// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Cleaner outlines (no DOM): Simplify removes the points a shape does not need, Smooth evens out a stretch of an outline.
import { parts, segments, rounded } from './geom.js';
import { B, D, sub } from './combine.js';
import { cubics } from './snap.js';
const len = (a) => Math.hypot(a[0], a[1]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; }, minus = (a, b) => [a[0] - b[0], a[1] - b[1]], angle = (a, b) => Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]));
const isLine = (a, b) => !a.o[0] && !a.o[1] && !b.i[0] && !b.i[1];
const dir = (s, end) => { for (const [i, j] of end ? [[6, 4], [6, 2], [6, 0]] : [[2, 0], [4, 0], [6, 0]]) { const v = [s[i] - s[j], s[i + 1] - s[j + 1]]; if (len(v) > 1e-6) return unit(v); } return [1, 0]; };
/** one curve through the samples Q (first and last exactly), leaving along u and arriving along v → { c, err } */
export function fitCurve(Q, u, v) {
  const p = Q[0], q = Q.at(-1), T = [0]; for (let i = 1; i < Q.length; i++) T.push(T[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1])); const L = T.at(-1) || 1, S = T.map((t) => t / L), chord = Math.hypot(q[0] - p[0], q[1] - p[1]); let c, err = Infinity, best = null;
  for (let it = 0; it < 3; it++) { let a = 0, b = 0, d = 0, x = 0, y = 0; for (let i = 0; i < Q.length; i++) { const t = S[i], w = 1 - t, b0 = w * w * w, b1 = 3 * w * w * t, b2 = 3 * w * t * t, b3 = t * t * t, A = [u[0] * b1, u[1] * b1], C = [-v[0] * b2, -v[1] * b2], r = [Q[i][0] - p[0] * (b0 + b1) - q[0] * (b2 + b3), Q[i][1] - p[1] * (b0 + b1) - q[1] * (b2 + b3)]; a += A[0] * A[0] + A[1] * A[1]; b += A[0] * C[0] + A[1] * C[1]; d += C[0] * C[0] + C[1] * C[1]; x += A[0] * r[0] + A[1] * r[1]; y += C[0] * r[0] + C[1] * r[1]; }
    const k = a * d - b * b; let m = k > 1e-9 * a * d ? (x * d - b * y) / k : 0, n = k > 1e-9 * a * d ? (a * y - b * x) / k : 0; if (!(m > L * 1e-3) || !(n > L * 1e-3) || m > L * 1.5 || n > L * 1.5) m = n = (chord || L) / 3; c = [p[0], p[1], p[0] + u[0] * m, p[1] + u[1] * m, q[0] - v[0] * n, q[1] - v[1] * n, q[0], q[1]];
    err = 0; for (let i = 1; i < Q.length - 1; i++) { let t = S[i]; for (let j = 0; j < 2; j++) { const w = B(c, t), g = D(c, t), e = minus(w, Q[i]), h = g[0] * g[0] + g[1] * g[1]; if (h < 1e-9) break; t = Math.max(0, Math.min(1, t - (e[0] * g[0] + e[1] * g[1]) / h)); } S[i] = t; const w = B(c, t); err = Math.max(err, Math.hypot(w[0] - Q[i][0], w[1] - Q[i][1])); } if (!best || err < best.err) best = { c, err }; }
  return best;
}
const flatEnough = (Q, tol) => { const p = Q[0], q = Q.at(-1), v = minus(q, p), L = len(v); if (L < 1e-6) return false; return Q.every((r) => { const w = minus(r, p), k = (w[0] * v[0] + w[1] * v[1]) / L; return Math.abs(w[0] * v[1] - w[1] * v[0]) / L <= tol && k >= -tol && k <= L + tol; }); };
/** removes points. o = { angle: a point that turns more than this (degrees) is a corner and stays, tol: how far the outline may move } */
export function simplify(path, o) {
  const one = (p) => { let pts = p.pts.filter((q, i, L) => { const n = L[(i + 1) % L.length]; return L.length < 2 || (!p.closed && i === L.length - 1) || Math.hypot(n.x - q.x, n.y - q.y) > 1e-4 || q.o[0] || q.o[1] || n.i[0] || n.i[1]; }); if (pts.length < 3) return structuredClone({ closed: p.closed, pts: p.pts });
    const n = pts.length, P = { closed: p.closed, pts }, C = cubics(P), lines = segments(P).map(([a, b]) => isLine(a, b)), lim = o.angle * Math.PI / 180, wrap = (i) => (i + n) % n, m = C.length;
    // at every point: how much the outline turns, and its direction there
    const N = pts.map((q, i) => { const a = p.closed ? C[wrap(i - 1)] : C[i - 1], b = p.closed || i < m ? C[i] : null; if (!a || !b) return { corner: true, u: b ? dir(b, 0) : null, v: a ? dir(a, 1) : null }; const v = dir(a, 1), u = dir(b, 0), corner = angle(v, u) > lim + 1e-6; if (corner || !(lines[p.closed ? wrap(i - 1) : i - 1] || lines[i])) return { corner, u, v }; const l = (s) => 1 / (Math.hypot(s[6] - s[0], s[7] - s[1]) || 1), la = l(a), lb = l(b), t = lines[p.closed ? wrap(i - 1) : i - 1] && lines[i] ? unit([v[0] * la + u[0] * lb, v[1] * la + u[1] * lb]) : lines[i] ? v : u; return { corner, u: t, v: t }; });
    // traced edges are a little uneven: their direction comes from a longer stretch around the point
    if (o.wide) for (let i = 0; i < n; i++) { if (N[i].corner) continue; const far = (d) => { let j = i; for (let k = 0; k < o.wide; k++) { const t = p.closed ? wrap(j + d) : j + d; if (t < 0 || t >= n) break; j = t; if (N[j].corner) break; } return pts[j]; }, x = far(-1), y = far(1), t = unit([y.x - x.x, y.y - x.y]); N[i].u = N[i].v = t; }
    const extreme = (i) => Math.min(Math.abs(N[i].u?.[0] ?? 1), Math.abs(N[i].u?.[1] ?? 1)) < 0.02; let s0 = 0; if (p.closed) { s0 = N.findIndex((q) => q.corner); if (s0 < 0) s0 = pts.findIndex((_, i) => extreme(i)); if (s0 < 0) s0 = 0; }
    const at = (i) => (p.closed ? wrap(s0 + i) : i), end = p.closed ? n : n - 1, SAM = C.map((s, i) => (lines[i] ? [0, 0.25, 0.5, 0.75] : [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875]).map((t) => B(s, t))), out = [{ x: pts[at(0)].x, y: pts[at(0)].y, i: [0, 0], o: [0, 0] }];
    const attempt = (a, b) => { const Q = []; let turn = 0; for (let i = a; i < b; i++) { Q.push(...SAM[at(i)]); if (i > a) { if (N[at(i)].corner) return null; turn += angle(dir(C[at(i - 1)], 1), dir(C[at(i)], 0)); } if (!lines[at(i)]) turn += angle(dir(C[at(i)], 0), D(C[at(i)], 0.5)) + angle(D(C[at(i)], 0.5), dir(C[at(i)], 1)); } const z = pts[at(b)]; Q.push([z.x, z.y]); if (flatEnough(Q, o.wide ? Math.min(o.tol, 0.45) : o.tol)) { const v = minus(Q.at(-1), Q[0]), off = (k, u) => !N[k].corner && angle(u, v) > 0.09; if (!o.wide || (!off(at(a), N[at(a)].u) && !off(at(b), N[at(b)].v))) return { line: true, err: 0 }; } if (turn > 1.75) return null; const f = fitCurve(Q, N[at(a)].u, N[at(b)].v); return f.err <= o.tol ? f : null; };
    // as far as one curve can go, again and again; then move or remove the points in between until they sit well
    const memo = new Map(), get = (i, j) => { const key = i * 1e6 + j; if (!memo.has(key)) memo.set(key, j - i === 1 ? { own: true, err: 0 } : attempt(i, j)); return memo.get(key); }, K = [0];
    for (let i = 0; i < end;) { let j = i + 1, bad = 0; for (let k = i + 2; k <= end; k++) { if (get(i, k)) { j = k; bad = 0; } else if (N[at(k - 1)].corner || ++bad > 2) break; } K.push(j); i = j; }
    const cost = (i, j, k) => { const l = get(i, j), r = get(j, k); return l && r ? (Math.max(l.err || 0, r.err || 0) + o.tol * (0.25 * Math.abs(2 * j - i - k) / (k - i) + 0.05)) * (extreme(at(j)) && Math.abs(2 * j - i - k) < 0.6 * (k - i) ? 0.35 : 1) : Infinity; };   // points at the top, bottom, left and right are the best ones to keep
    for (let pass = 0; pass < 4; pass++) { let moved = false; for (let q = 1; q < K.length - 1; q++) { const [i, j, k] = [K[q - 1], K[q], K[q + 1]]; if (N[at(j)].corner) continue; if (get(i, k)) { K.splice(q--, 1); moved = true; continue; } let best = j, c = cost(i, j, k); const st = Math.max(1, Math.floor((k - i) / 24)); for (let x = i + 1; x < k; x += st) { const v = cost(i, x, k); if (v < c - 1e-9) { c = v; best = x; } } if (best !== j) { K[q] = best; moved = true; } } if (!moved) break; }
    for (let e = 1; e < K.length; e++) { const i = K[e - 1], j = K[e], r = get(i, j), s = C[at(i)], z = pts[at(j)], L = out.at(-1), q = { x: z.x, y: z.y, i: [0, 0], o: [0, 0] }; if (r.own) { if (!lines[at(i)]) { L.o = [s[2] - s[0], s[3] - s[1]]; q.i = [s[4] - s[6], s[5] - s[7]]; } } else if (!r.line) { L.o = [r.c[2] - r.c[0], r.c[3] - r.c[1]]; q.i = [r.c[4] - r.c[6], r.c[5] - r.c[7]]; } out.push(q); }
    if (p.closed) { const l = out.pop(); out[0].i = l.i; } if (p.closed && out.length < 2) return structuredClone({ closed: true, pts: p.pts }); return { closed: p.closed, pts: out }; };
  path = rounded(path); const [a, ...r] = parts(path).map(one); return { ...path, ...a, ...(r.length ? { subs: r } : {}) };
}
export const countPoints = (p) => parts(p).reduce((n, o) => n + o.pts.length, 0);

// ---------------------------------------------------------------- smooth
/** an outline as many small steps, ready for the brush. step = their length */
export function relax(path, step) { return parts(rounded(path)).map((p) => { const C = cubics({ closed: p.closed, pts: p.pts }), S = []; C.forEach((s, k) => { let L = 0, a = B(s, 0); for (let i = 1; i <= 16; i++) { const b = B(s, i / 16); L += Math.hypot(b[0] - a[0], b[1] - a[1]); a = b; } const n = Math.max(2, Math.min(400, Math.ceil(L / step))); for (let i = 0; i < n; i++) { const [x, y] = B(s, i / n); S.push({ x, y, k, t: i / n, m: 0 }); } }); if (!p.closed && C.length) { const s = C.at(-1); S.push({ x: s[6], y: s[7], k: C.length - 1, t: 1, m: 0 }); } return { p, C, S, step }; }); }
const even = (L, step) => { const T = [0]; for (let i = 1; i < L.length; i++) T.push(T[i - 1] + Math.hypot(L[i].x - L[i - 1].x, L[i].y - L[i - 1].y)); const n = Math.max(2, Math.round(T.at(-1) / step)), out = [L[0]]; let j = 1; for (let i = 1; i < n; i++) { const v = T.at(-1) * i / n; while (T[j] < v) j++; const k = (v - T[j - 1]) / (T[j] - T[j - 1] || 1); out.push({ x: L[j - 1].x + (L[j].x - L[j - 1].x) * k, y: L[j - 1].y + (L[j].y - L[j - 1].y) * k, k: L[0].k, t: 0, m: 1 }); } out.push(L.at(-1)); return out; };
/** one touch of the brush at (x, y) with radius r; strength 0…1 → did anything move */
export function brush(R, x, y, r, strength) {
  let any = false; for (const o of R) { const { p, S, step } = o, n = S.length, w = Math.max(3, Math.min(24, Math.round(r / step * 0.45))); if (n < 5) continue; const W = S.map((q) => { const d = Math.hypot(q.x - x, q.y - y) / r; return d < 1 ? (1 - d * d) ** 2 * strength : 0; }); if (!W.some(Boolean)) continue; any = true;
    for (let it = 0; it < 3; it++) { const X = S.map((q) => [q.x, q.y]); for (let i = 0; i < n; i++) { if (!W[i] || (!p.closed && (i === 0 || i === n - 1))) continue; const a = [0, 0]; let c = 0; for (let j = -w; j <= w; j++) { const k = p.closed ? (i + j + n) % n : i + j; if (k < 0 || k >= n) continue; const g = p.closed || (i + w < n && i - w >= 0) ? 1 : Math.abs(j) <= Math.min(i, n - 1 - i) ? 1 : 0; a[0] += X[k][0] * g; a[1] += X[k][1] * g; c += g; } S[i].x += (a[0] / c - X[i][0]) * W[i]; S[i].y += (a[1] / c - X[i][1]) * W[i]; S[i].m = 1; } }
    // the touched stretches keep an even spacing, or spikes would stay behind
    const Q = [], k0 = p.closed ? Math.max(0, S.findIndex((q) => !q.m)) : 0, G = [...S.slice(k0), ...S.slice(0, k0)]; if (p.closed && !S.some((q) => !q.m)) { o.S = even([...S, S[0]], step).slice(0, -1); continue; }
    for (let i = 0; i < n;) { if (!G[i].m) { Q.push(G[i++]); continue; } let j = i; while (j < n && G[j].m) j++; const a = Q.at(-1) || G[0], b = j < n ? G[j] : p.closed ? G[0] : G[n - 1]; Q.push(...even([a, ...G.slice(i, j), b], step).slice(1, -1)); i = j; } o.S = Q; }
  return any;
}
/** back to curves: what the brush did not touch keeps its points exactly */
export function unrelax(R, tol) {
  const one = ({ p, C, S }) => { const n = S.length; if (!S.some((q) => q.m)) return structuredClone({ closed: p.closed, pts: p.pts }); const T = S.map((q) => !!q.m), segs = []; let i0 = 0; if (p.closed) { i0 = T.findIndex((v, i) => !v && T[(i + n - 1) % n]); if (i0 < 0) i0 = 0; }
    const at = (i) => S[(i0 + i) % n], N = p.closed ? n : n - 1, free = p.closed && T.every(Boolean); const run = (a, b) => { const Q = []; for (let i = a; i <= b; i++) { const q = at(i); Q.push([q.x, q.y]); } const tan = (i) => { const k = (j) => (p.closed ? [at(((j % n) + n) % n).x, at(((j % n) + n) % n).y] : [at(Math.max(0, Math.min(n - 1, j))).x, at(Math.max(0, Math.min(n - 1, j))).y]); return unit(minus(k(i + 1), k(i - 1))); };
      const edge = (i, e) => { const q = at(i % n); if (q.m || free) return tan(i); const s = C[q.k]; return q.t > 1e-6 && q.t < 1 - 1e-6 ? unit(D(s, q.t)) : e ? dir(C[q.k], 0) : tan(i); }, go = (i, j, u, v) => { const f = fitCurve(Q.slice(i, j + 1), u, v); if (f.err <= tol || j - i < 4) { segs.push(f.c); return; } const m = (i + j) >> 1, t = tan(a + m); go(i, m, u, t); go(m, j, t, v); }; go(0, Q.length - 1, edge(a, 0), edge(b, 1)); };
    for (let i = 0; i < N;) { let j = i; const m = at(i).m || at(i + 1).m || free; while (j < N && !!(at(j).m || at(j + 1).m || free) === !!m) j++; if (m) { run(i, j); i = j; continue; }
      for (let a = i; a < j;) { const q = at(a); let b = a; while (b < j && at(b).k === q.k && (b === a || at(b).t > at(b - 1).t)) b++; const e = at(b), t1 = b < j || e.k !== q.k || e.t <= q.t ? (e.k === q.k && e.t > q.t ? e.t : 1) : e.t; segs.push(q.t < 1e-9 && t1 > 1 - 1e-9 ? C[q.k] : sub(C[q.k], q.t, t1)); a = b; } i = j; }
    const line = (s) => { const d = [s[6] - s[0], s[7] - s[1]], L = len(d) || 1; return Math.max(Math.abs((s[2] - s[0]) * d[1] - (s[3] - s[1]) * d[0]), Math.abs((s[4] - s[0]) * d[1] - (s[5] - s[1]) * d[0])) / L < 1e-4; }, r = (v) => +v.toFixed(4), pts = segs.map((s, i) => { const v = i || p.closed ? segs[(i + segs.length - 1) % segs.length] : null; return { x: r(s[0]), y: r(s[1]), i: !v || line(v) ? [0, 0] : [r(v[4] - v[6]), r(v[5] - v[7])], o: line(s) ? [0, 0] : [r(s[2] - s[0]), r(s[3] - s[1])] }; }); if (!p.closed) { const s = segs.at(-1); pts.push({ x: r(s[6]), y: r(s[7]), i: line(s) ? [0, 0] : [r(s[4] - s[6]), r(s[5] - s[7])], o: [0, 0] }); } return { closed: p.closed, pts }; };
  return R.map(one);
}

// ---------------------------------------------------------------- whole shapes: smooth, scramble
const areaOf = (S) => S.reduce((s, q, i) => { const b = S[(i + 1) % S.length]; return s + q.x * b.y - b.x * q.y; }, 0) / 2;
/** smooths a whole outline. amount 0…1; a closed shape keeps its area, an open line keeps its ends */
export function smoothAll(path, amount) {
  if (!(amount > 0)) return structuredClone(path); const L = parts(rounded(path)).map((p) => cubics({ closed: p.closed, pts: p.pts }).reduce((s, c) => s + Math.hypot(c[2] - c[0], c[3] - c[1]) + Math.hypot(c[4] - c[2], c[5] - c[3]) + Math.hypot(c[6] - c[4], c[7] - c[5]), 0)), far = Math.max(...L) || 1, step = far / 260;
  const R = relax(path, step); for (const o of R) { const { p } = o; if (o.S.length < 5) continue; o.S = p.closed ? even([...o.S, o.S[0]], step).slice(0, -1) : even(o.S, step); const n = o.S.length, a0 = p.closed ? areaOf(o.S) : 0, w = Math.max(1, Math.round(amount ** 1.6 * n * 0.11)); let X = o.S.map((q) => [q.x, q.y]);
    for (let it = 0; it < 3; it++) { const Y = X.map((q, i) => { const r = p.closed ? w : Math.min(w, i, n - 1 - i); let a = 0, b = 0; for (let j = -r; j <= r; j++) { const k = X[(i + j + n) % n]; a += k[0]; b += k[1]; } return [a / (2 * r + 1), b / (2 * r + 1)]; }); X = Y; }
    let S = X.map(([x, y], i) => ({ ...o.S[i], x, y, k: 0, t: 0, m: 1 })); if (p.closed) { const a1 = areaOf(S), k = Math.abs(a1) > 1e-6 && a0 / a1 > 0 ? Math.min(4, Math.sqrt(a0 / a1)) : 1, cx = S.reduce((s, q) => s + q.x, 0) / n, cy = S.reduce((s, q) => s + q.y, 0) / n; S = S.map((q) => ({ ...q, x: cx + (q.x - cx) * k, y: cy + (q.y - cy) * k })); } o.S = S; }
  const [a, ...r] = unrelax(R, step * 0.2), { subs, ...rest } = path; return { ...rest, ...a, ...(r.length ? { subs: r } : {}) };
}
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Pucker and bloat. amount -2…2: below 0 the points go out and the sides bend in (a square becomes a sparkle), above 0 the points go in and the sides bulge (petals) */
export function pucker(path, amount) {
  const c = structuredClone(rounded(path)), L = parts(c).flatMap((p) => p.pts); if (!amount || !L.length) return c; const mx = L.reduce((s, q) => s + q.x, 0) / L.length, my = L.reduce((s, q) => s + q.y, 0) / L.length, r = (v) => +v.toFixed(3);
  for (const q of L) { const at = [q.x + (mx - q.x) * amount, q.y + (my - q.y) * amount], h = ([x, y]) => { const u = q.x + x, v = q.y + y; return [r(u - (mx - u) * amount - at[0]), r(v - (my - v) * amount - at[1])]; }; q.i = h(q.i); q.o = h(q.o); q.x = r(at[0]); q.y = r(at[1]); }
  for (const p of parts(c)) if (!p.closed && p.pts.length) { p.pts[0].i = [0, 0]; p.pts.at(-1).o = [0, 0]; }
  return c;
}
/** moves the points at random. o = { amount: at most this far, handles: 0…1 how much the curves change too, seed }, only = the points that may move (numbers over all outlines) or null */
export function scramble(path, o, only = null) {
  const c = structuredClone(rounded(path)), r = rng(o.seed * 7919), L = only ? structuredClone(path) : c; let i = 0;
  for (const p of parts(L)) for (const q of p.pts) { const a = r() * 2 * Math.PI, d = Math.sqrt(r()) * o.amount, t = (r() - 0.5) * 2 * o.handles, k = 1 + (r() - 0.5) * 1.2 * o.handles, k2 = 1 + (r() - 0.5) * 1.2 * o.handles; if (only && !only.has(i++)) continue; q.x = +(q.x + Math.cos(a) * d).toFixed(3); q.y = +(q.y + Math.sin(a) * d).toFixed(3); const C = Math.cos(t), S = Math.sin(t), rot = ([x, y], m) => [+((x * C - y * S) * m).toFixed(3), +((x * S + y * C) * m).toFixed(3)]; q.i = rot(q.i, k); q.o = rot(q.o, k2); }
  return L;
}
