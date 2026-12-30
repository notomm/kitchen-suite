// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Snapping (no DOM): outlines touch outlines, points sit on outlines and on other points, sides and middles line up, guides, grid.
// Every rule is a line the movement d must end on: eval(d) → { n: direction, r: how far still }. Two rules together are solved with Newton's steps, so a corner can sit on a circle AND on a guide.
import { parts, segments, pathBounds } from './geom.js';
import { B, D, near } from './combine.js';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1], crs = (a, b) => a[0] * b[1] - a[1] * b[0], len = (a) => Math.hypot(a[0], a[1]), unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const mid = (b) => [b.x + b.w / 2, b.y + b.h / 2];
/** a path as cubic pieces [x0, y0, … x3, y3]; straight ones too */
export const cubics = (p) => parts(p).flatMap(segments).map(([a, b]) => { const s = [a.x, a.y, a.x + a.o[0], a.y + a.o[1], b.x + b.i[0], b.y + b.i[1], b.x, b.y]; if (!a.o[0] && !a.o[1] && !b.i[0] && !b.i[1]) for (const c of [0, 1]) { s[2 + c] = s[c] + (s[6 + c] - s[c]) / 3; s[4 + c] = s[c] + (s[6 + c] - s[c]) * 2 / 3; } return s; });
const boxS = (s) => [Math.min(s[0], s[2], s[4], s[6]), Math.min(s[1], s[3], s[5], s[7]), Math.max(s[0], s[2], s[4], s[6]), Math.max(s[1], s[3], s[5], s[7])];
/** one shape, ready for snapping: path in the artboard's space */
export function shape(path) { const b = pathBounds(path), segs = cubics(path).filter((s) => Math.abs(s[6] - s[0]) + Math.abs(s[7] - s[1]) + Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1]) > 1e-6).map((s) => ({ s, b: boxS(s) })); return { b, segs, nodes: parts(path).flatMap((o) => o.pts.map((q) => [q.x, q.y])) }; }
/** a single point that moves (a corner that is being dragged, the pen) */
export const dotShape = (p) => ({ b: { x: p[0], y: p[1], w: 0, h: 0 }, segs: [], nodes: [p] });
/** what the moving part can snap to. shapes = shape()s, board = { w, h }, guides = { v: [x], h: [y] } */
export function targets(shapes, board, guides) {
  const ax = (c) => { const L = []; const put = (v, at, k) => L.push({ v, at, k }); for (const s of shapes) { const o = [s.b.x, s.b.y][c], z = [s.b.w, s.b.h][c], m = mid(s.b); for (const v of [o, o + z]) put(v, c ? [m[0], v] : [v, m[1]], 'side'); put(o + z / 2, m, 'mid'); if (s.nodes.length < 60) for (const n of s.nodes) put(n[c], n, 'side'); } if (board) { const z = [board.w, board.h][c], q = [board.h, board.w][c] / 2; for (const [v, k] of [[0, 'side'], [z, 'side'], [z / 2, 'mid']]) put(v, c ? [q, v] : [v, q], k); } return L.sort((a, b) => a.v - b.v); };
  return { shapes, X: ax(0), Y: ax(1), nodes: shapes.flatMap((s) => s.nodes).sort((a, b) => a[0] - b[0]), guides: guides || { v: [], h: [] } };
}
const first = (L, v, get) => { let a = 0, b = L.length; while (a < b) { const m = (a + b) >> 1; if (get(L[m]) < v) a = m + 1; else b = m; } return a; };
/** the nearest place on some outlines within tol → { p, t: direction of the outline there, d, inner: not at the end of a piece } */
function nearest(segs, p, tol) { let r = null; for (const { s, b } of segs) { const lim = r ? r.d : tol; if (p[0] < b[0] - lim || p[0] > b[2] + lim || p[1] < b[1] - lim || p[1] > b[3] + lim) continue; const [t, d] = near(s, p); if (d < lim) r = { p: B(s, t), t: unit(D(s, Math.max(1e-4, Math.min(1 - 1e-4, t)))), d, inner: t > 1e-3 && t < 1 - 1e-3 }; } return r; }

/** d = the movement the mouse asks for. M = the moving shape()s, T = targets(). o = { tol, guides, grid: size | 0, shapes, hold: 'x'|'y' (only along that axis), at: the mouse }
 *  → { d, x, y: that axis is set by a rule, marks: [{ k: 'v'|'h', v, a, b } | { k: 'touch'|'on'|'point', p, t }] } */
export function snap(d, M, T, o) {
  const tol = o.tol, R = [], hold = o.hold && (o.hold === 'x' ? [0, 1] : [1, 0]), all = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; for (const { b } of M) { all.x0 = Math.min(all.x0, b.x); all.y0 = Math.min(all.y0, b.y); all.x1 = Math.max(all.x1, b.x + b.w); all.y1 = Math.max(all.y1, b.y + b.h); }
  const size = Math.max(1, all.x1 - all.x0, all.y1 - all.y0), close = (p) => (o.at ? 1 + 0.4 * Math.min(1, Math.hypot(p[0] - o.at[0], p[1] - o.at[1]) / size) : 1), add = (w, p, ev, mark) => { const e = ev(d); if (e && Math.abs(e.r) < tol && (!hold || Math.abs(crs(e.n, hold)) > 0.2)) R.push({ s: Math.abs(e.r) * w * close(p) + w * tol * 0.12, ev, mark }); };
  const lineRule = (c, from, v, w, k) => add(w, from, (q) => ({ n: c ? [0, 1] : [1, 0], r: v - from[c] - q[c] }), { k, c, v });
  const lineRuleGap = (c, from, v, w, near_) => add(w, from, (q) => ({ n: c ? [0, 1] : [1, 0], r: v - from[c] - q[c] }), { k: 'gap', c, v, near: near_ });
  const all2 = { x: all.x0, y: all.y0, w: all.x1 - all.x0, h: all.y1 - all.y0 }, few = M.reduce((n, s) => n + s.nodes.length, 0) <= 40, whole = mid(all2), P = [[[all.x0, whole[1]], 'side', 0], [[all.x1, whole[1]], 'side', 0], [whole, 'mid', 0], [[whole[0], all.y0], 'side', 1], [[whole[0], all.y1], 'side', 1], [whole, 'mid', 1]];
  if (few) for (const s of M) for (const n of s.nodes) P.push([n, 'side', 0], [n, 'side', 1]);
  for (const [p, k, c] of P) { const v = p[c] + d[c];
    if (o.guides) for (const g of c ? T.guides.h : T.guides.v) if (Math.abs(g - v) < tol) lineRule(c, p, g, 0.8, 'guide');
    if (o.shapes) { const L = c ? T.Y : T.X; let best = null; for (let i = first(L, v - tol, (q) => q.v); i < L.length && L[i].v <= v + tol; i++) if ((L[i].k === k || M[0].segs.length === 0) && (!best || Math.abs(L[i].v - v) < Math.abs(best.v - v))) best = L[i]; if (best) lineRule(c, p, best.v, k === 'mid' ? 1 : 1.05, 'line'); } }
  // exactly in the middle between two neighbours (the same gap on both sides), or as far from one as it is from the next
  if (o.shapes && M[0].segs.length) for (const c of [0, 1]) { const S = (b) => (c ? [b.y, b.y + b.h, b.x, b.x + b.w] : [b.x, b.x + b.w, b.y, b.y + b.h]), me = S(all2), a0 = me[0] + d[c], a1 = me[1] + d[c], p0 = me[2] + d[1 - c], p1 = me[3] + d[1 - c], W = a1 - a0, N = T.shapes.map((s) => S(s.b)).filter((q) => q[3] > p0 && q[2] < p1), L = N.filter((q) => q[1] <= a0 + W / 2 + tol && (q[0] + q[1]) / 2 < (a0 + a1) / 2).sort((a, b) => b[1] - a[1]), R_ = N.filter((q) => q[0] >= a1 - W / 2 - tol && (q[0] + q[1]) / 2 > (a0 + a1) / 2).sort((a, b) => a[0] - b[0]), from = whole;
    if (L[0] && R_[0] && R_[0][0] - L[0][1] >= W) lineRuleGap(c, from, (L[0][1] + R_[0][0]) / 2, 0.7, [L[0], R_[0]]);
    const next = (A, q, dir) => A.filter((r) => r !== q && (dir > 0 ? r[0] >= q[1] : r[1] <= q[0]))[0]; if (L[0]) { const q = next(L, L[0], -1); if (q) lineRuleGap(c, from, L[0][1] + (L[0][0] - q[1]) + W / 2, 0.95, [L[0], null, q]); } if (R_[0]) { const q = next(R_, R_[0], 1); if (q) lineRuleGap(c, from, R_[0][0] - (q[0] - R_[0][1]) - W / 2, 0.95, [null, R_[0], q]); } }
  if (o.shapes) {
    const hit = o.touch === false ? [] : T.shapes.filter(({ b }) => b.x < all.x1 + d[0] + tol && b.x + b.w > all.x0 + d[0] - tol && b.y < all.y1 + d[1] + tol && b.y + b.h > all.y0 + d[1] - tol), segs = hit.flatMap((s) => s.segs), mine = M.flatMap((s) => s.segs), moving = M.flatMap((s) => s.nodes);
    // a point on a point: both directions at once
    if (o.touch !== false) for (const n of moving) { const x = n[0] + d[0], y = n[1] + d[1]; let c = null; for (let i = first(T.nodes, x - tol, (q) => q[0]); i < T.nodes.length && T.nodes[i][0] <= x + tol; i++) { const l = Math.hypot(T.nodes[i][0] - x, T.nodes[i][1] - y); if (l < tol && (!c || l < c.l)) c = { l, p: T.nodes[i] }; } if (c && !hold) R.push({ s: c.l * 0.6 * close(n), fix: [c.p[0] - n[0], c.p[1] - n[1]], mark: { k: 'point', p: c.p } }); }
    if (segs.length) {
      const toward = (a, r, far) => { const v = [r.p[0] - a[0], r.p[1] - a[1]]; let n = [-r.t[1], r.t[0]]; if (!r.inner && len(v) > 1e-6) n = unit(v); return { n, r: dot(v, n), far, at: r.p, t: r.t }; };
      // a point of the moving shape on an outline
      if (moving.length <= 60) for (const n of moving) add(0.72, n, (q) => { const a = [n[0] + q[0], n[1] + q[1]], r = nearest(segs, a, tol * 2); return r && toward(a, r); }, { k: 'on' });
      // a point of another shape on the outline of the moving one
      if (mine.length) { const other = hit.flatMap((s) => s.nodes); if (other.length <= 200) for (const n of other) add(0.76, [n[0] - d[0], n[1] - d[1]], (q) => { const a = [n[0] - q[0], n[1] - q[1]], r = nearest(mine, a, tol * 2); if (!r) return null; const e = toward(a, r); return { ...e, n: [-e.n[0], -e.n[1]], at: n }; }, { k: 'on' }); }
      // two outlines that touch: they run the same way where they are nearest
      const K = mine.length > 80 ? 4 : 10; for (const { s, b } of mine) { if (b[2] + d[0] < Math.min(...segs.map((q) => q.b[0])) - tol) continue; const f = (t, q) => { const p = B(s, t), a = [p[0] + q[0], p[1] + q[1]], r = nearest(segs, a, tol * 2); return r && r.inner ? { a, r, c: crs(unit(D(s, Math.max(1e-4, Math.min(1 - 1e-4, t)))), r.t), t } : null; };
        const S = Array.from({ length: K + 1 }, (_, i) => f(i / K, d)), flat = S.filter((q) => q && Math.abs(q.c) < 1e-3).sort((x, y) => x.r.d * close([x.a[0] - d[0], x.a[1] - d[1]]) - y.r.d * close([y.a[0] - d[0], y.a[1] - d[1]]))[0];
        const touch = (get) => add(0.62, [get(d).a[0] - d[0], get(d).a[1] - d[1]], (q) => { const g = get(q); if (!g) return null; const e = toward(g.a, g.r); return { ...e, touch: true }; }, { k: 'touch' });
        if (flat) { touch((q) => f(flat.t, q)); continue; }
        for (let i = 0; i < K; i++) { if (!S[i] || !S[i + 1] || S[i].c * S[i + 1].c > 0 || Math.abs(S[i].c - S[i + 1].c) > 0.9) continue; const get = (q) => { let lo = Math.max(0, (i - 0.5) / K), hi = Math.min(1, (i + 1.5) / K), a = f(lo, q), z = f(hi, q); if (!a || !z || a.c * z.c > 0) return null; for (let j = 0; j < 14; j++) { const m = (lo + hi) / 2, g = f(m, q); if (!g) return null; if (g.c * a.c > 0) { lo = m; a = g; } else { hi = m; z = g; } } return Math.abs(a.c) < 0.02 ? a : null; }; if (get(d)) touch(get); } }
    } }
  R.sort((a, b) => a.s - b.s); let out = [...d], used = []; const A = hold ? { ev: (q) => ({ n: hold, r: dot([d[0] - q[0], d[1] - q[1]], hold) }), hold: true } : R[0];
  if (A?.fix) { out = A.fix; used = [A]; } else if (A) {
    const go = (L) => { let q = [...d]; for (let i = 0; i < 12; i++) { const E = L.map((r) => r.ev(q)); if (E.some((e) => !e)) return null; let v; if (E.length === 1) v = [E[0].n[0] * E[0].r, E[0].n[1] * E[0].r]; else { const k = crs(E[0].n, E[1].n); if (Math.abs(k) < 0.25) return null; v = [(E[0].r * E[1].n[1] - E[1].r * E[0].n[1]) / k, (E[0].n[0] * E[1].r - E[1].n[0] * E[0].r) / k]; } q = [q[0] + v[0], q[1] + v[1]]; if (len(v) < 1e-7) return q; if (Math.hypot(q[0] - d[0], q[1] - d[1]) > tol * 2) return null; } return L.every((r) => { const e = r.ev(q); return e && Math.abs(e.r) < 1e-3; }) ? q : null; };
    const one = A.hold ? null : go([A]); let two = null; for (const r of R.slice(A.hold ? 0 : 1, 14)) { if (r.fix) continue; const q = go([A, r]); if (q) { const l = Math.hypot(q[0] - d[0], q[1] - d[1]); if (l < tol * 1.6 && (!two || l + r.s < two.l)) two = { q, l: l + r.s, r }; } }
    if (two) { out = two.q; used = [A, two.r]; } else if (one) { out = one; used = [A]; }
  }
  used = used.filter((r) => !r.hold); const N = used.filter((r) => !r.fix).map((r) => r.ev(out)?.n || [0, 0]), done = used.some((r) => r.fix) || N.length > 1, x = done || (N.length === 1 && Math.abs(N[0][0]) > 1e-6), y = done || (N.length === 1 && Math.abs(N[0][1]) > 1e-6), res = { d: out, x, y, marks: [] };
  if (o.grid) { if (!x && o.hold !== 'y') { out[0] = Math.round((all.x0 + out[0]) / o.grid) * o.grid - all.x0; res.x = true; } if (!y && o.hold !== 'x') { out[1] = Math.round((all.y0 + out[1]) / o.grid) * o.grid - all.y0; res.y = true; } }
  // what to draw: everything that is true now, not only the rules that won
  for (const r of used) { if (r.fix) res.marks.push(r.mark); else if (r.mark.k === 'gap') { const { c, near: [L, R_, q] } = r.mark, a = (c ? all.y0 : all.x0) + out[c], b = (c ? all.y1 : all.x1) + out[c], g = L && R_ ? [[L[1], a], [b, R_[0]]] : L ? [[q[1], L[0]], [L[1], a]] : [[b, R_[0]], [R_[1], q[0]]], at = (c ? (all.x0 + all.x1) / 2 + out[0] : (all.y0 + all.y1) / 2 + out[1]); if (g.every(([x, y]) => y - x > 0.01)) res.marks.push({ k: 'gap', c, g, at, mid: !!(L && R_) }); }
    else if (r.mark.k === 'on' || r.mark.k === 'touch') { const e = r.ev(out); res.marks.push({ k: r.mark.k, p: e.at, t: e.t }); } }
  if (o.shapes) for (const c of [0, 1]) { const seen = new Set(); for (const [p, k, c2] of P) { if (c2 !== c || !used.some((r) => r.fix || (r.mark.c === c && r.mark.k === 'line'))) continue; const v = p[c] + out[c]; if (seen.has(Math.round(v * 100))) continue; const L = c ? T.Y : T.X, S = []; for (let i = first(L, v - 0.02, (q) => q.v); i < L.length && L[i].v <= v + 0.02; i++) if (L[i].k === k || M[0].segs.length === 0) S.push(L[i].at[1 - c]); if (!S.length) continue; seen.add(Math.round(v * 100)); S.push(p[1 - c] + out[1 - c]); res.marks.push({ k: c ? 'h' : 'v', v, a: Math.min(...S), b: Math.max(...S) }); } }
  return res;
}
