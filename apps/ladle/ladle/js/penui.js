// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The tools behind the pen, as in Illustrator: add a point, remove a point, corner ↔ curve. They work on the outline under the mouse, first of what is selected, then of any other shape.
import { toast } from './ui.js';
import { P, selected, select, checkpoint, dropCheckpoint, changed, removeNodes } from './core/doc.js';
import { parts, segments, apply, inv } from './core/geom.js';
import { toPath, SHAPE } from './core/outline.js';
import { nodeM, normalize, ptAll } from './canvas.js';
import { T } from './text.js';
export const PENS = [['pen', 'pen-tool', 'P'], ['addpt', 'pen-plus', '+'], ['delpt', 'pen-minus', '-'], ['curvept', 'pen-curve', 'Shift+C']];
export const isPen = (t) => /^(addpt|delpt|curvept)$/.test(t);
const NEAR = 8; let hot = null, d = null;
const raw = (n) => { if (n.type === 'path') return n.path; const q = { ...n, style: { ...n.style } }; toPath(q); return q.path; }, straight = (a, b) => !a.o[0] && !a.o[1] && !b.i[0] && !b.i[1];
const cubic = (a, b) => (straight(a, b) ? [[a.x, a.y], [a.x + (b.x - a.x) / 3, a.y + (b.y - a.y) / 3], [b.x - (b.x - a.x) / 3, b.y - (b.y - a.y) / 3], [b.x, b.y]] : [[a.x, a.y], [a.x + a.o[0], a.y + a.o[1]], [b.x + b.i[0], b.y + b.i[1]], [b.x, b.y]]);
const at = (C, t) => { const u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; return [0, 1].map((c) => C.reduce((s, p, i) => s + k[i] * p[c], 0)); }, mid = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
/** a new point on side a → b of a path; the outline stays the same */
export function splitAt(part, k, t) {
  const a = part.pts[k], b = part.pts[(k + 1) % part.pts.length], C = cubic(a, b), x = mid(C[0], C[1], t), y = mid(C[1], C[2], t), z = mid(C[2], C[3], t), u = mid(x, y, t), v = mid(y, z, t), m = mid(u, v, t), q = { x: m[0], y: m[1], i: [0, 0], o: [0, 0] };
  if (straight(a, b)) [q.x, q.y] = mid(C[0], C[3], t); else { q.i = [u[0] - m[0], u[1] - m[1]]; q.o = [v[0] - m[0], v[1] - m[1]]; a.o = [x[0] - a.x, x[1] - a.y]; b.i = [z[0] - b.x, z[1] - b.y]; } part.pts.splice(k + 1, 0, q); return q;
}
/** corner → curve: handles along the line between its neighbours, a third of the way to each; a curve → corner */
export function bendPoint(part, k) { const N = part.pts.length, q = part.pts[k]; delete q.r; if (q.i[0] || q.i[1] || q.o[0] || q.o[1]) { q.i = [0, 0]; q.o = [0, 0]; return; } const a = part.closed || k ? part.pts[(k + N - 1) % N] : null, b = part.closed || k < N - 1 ? part.pts[(k + 1) % N] : null, p = a || q, r = b || q, l = Math.hypot(r.x - p.x, r.y - p.y) || 1, u = [(r.x - p.x) / l, (r.y - p.y) / l]; if (a) { const s = Math.hypot(q.x - a.x, q.y - a.y) / 3; q.i = [-u[0] * s, -u[1] * s]; } if (b) { const s = Math.hypot(b.x - q.x, b.y - q.y) / 3; q.o = [u[0] * s, u[1] * s]; } }
/** what is under the mouse: a point, a handle or a place on the outline. x, y = on the screen */
function find(tool, x, y) {
  const S = selected(), all = ptAll(), L = [...all.filter((n) => S.includes(n)).reverse(), ...all.filter((n) => !S.includes(n)).reverse()]; let best = null;
  for (const n of L) { const m = nodeM(n), path = raw(n), mine = S.includes(n), far = (px, py) => { const c = apply(m, px, py); return Math.hypot(c[0] - x, c[1] - y); }; if (best && best.mine && !mine) break;
    parts(path).forEach((o, pi) => {
      if (tool !== 'addpt') o.pts.forEach((q, k) => { if (tool === 'curvept' && mine) for (const h of ['i', 'o']) if (q[h][0] || q[h][1]) { const e = far(q.x + q[h][0], q.y + q[h][1]); if (e < NEAR && (!best || e < best.e)) best = { n, mine, pi, k, h, e, at: apply(m, q.x + q[h][0], q.y + q[h][1]) }; } const e = far(q.x, q.y); if (e < NEAR + 2 && (!best || e <= best.e + (best.h ? 0 : 2) && (!best.mine || mine) && e < best.e)) best = { n, mine, pi, k, e, at: apply(m, q.x, q.y) }; });
      else { const k0 = o.pts.findIndex((q) => far(q.x, q.y) < 7); if (k0 >= 0) { if (mine) best = { n, mine, pi, k: k0, pt: true, e: -1, at: apply(m, o.pts[k0].x, o.pts[k0].y) }; return; } segments(o).forEach(([a, b], k) => { const C = cubic(a, b).map(([u, v]) => apply(m, u, v)); let t = 0, e = Infinity; for (let i = 0; i <= 24; i++) { const c = at(C, i / 24), w = Math.hypot(c[0] - x, c[1] - y); if (w < e) { e = w; t = i / 24; } } for (let s = 1 / 48; s > 1e-4; s /= 2) for (const r of [t - s, t + s]) if (r > 0 && r < 1) { const c = at(C, r), w = Math.hypot(c[0] - x, c[1] - y); if (w < e) { e = w; t = r; } } if (e < NEAR && t > 0.001 && t < 0.999 && (!best || e < best.e)) best = { n, mine, pi, k, t, e, at: at(C, t) }; }); }
    }); }
  return best;
}
export function hover(tool, x, y) { const h = find(tool, x, y), was = hot; hot = h; return !!h || !!was; }
export const leave = () => { hot = null; d = null; };
/** → true while something is dragged; for Add points { n, id, fresh }: the point that now follows the mouse */
export function down(tool, x, y, under) {
  const h = find(tool, x, y); if (!h) { const n = under && SHAPE.test(under.type) ? under : null; select(n ? [n.id] : []); if (n && tool === 'addpt') toast(T('pen.on_line')); return false; } const { n } = h; if (n.locked) return false;
  if (!P.sel.includes(n.id)) select([n.id]); checkpoint(); toPath(n); const L = parts(n.path), o = L[h.pi];
  if (tool === 'addpt') { const id = L.slice(0, h.pi).reduce((s, p) => s + p.pts.length, 0) + h.k; hot = null; if (h.pt) return { n, id, fresh: false }; splitAt(o, h.k, h.t); return { n, id: id + 1, fresh: true }; }
  if (tool === 'delpt') { const ids = P.sel; o.pts.splice(h.k, 1); const left = L.filter((p) => p.pts.length > (p.closed ? 2 : 1)); if (!left.length) { removeNodes([n]); select(ids.filter((i) => i !== n.id)); } else { const [f, ...r] = left; n.path = { ...(n.path.rule ? { rule: n.path.rule } : {}), closed: f.closed, pts: f.pts, ...(r.length ? { subs: r } : {}) }; normalize(n); } changed(); hot = null; return false; }
  d = { n, o, k: h.k, q: o.pts[h.k], h: h.h, x, y, m: nodeM(n), moved: false }; return true;
}
export function move(e, x, y) { if (!d || (!d.moved && Math.hypot(x - d.x, y - d.y) < 4)) return; d.moved = true; hot = null; const { q } = d; let [u, v] = apply(inv(d.m), x, y); u -= q.x; v -= q.y; if (e.shiftKey) { const a = Math.round(Math.atan2(v, u) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(u, v); u = Math.cos(a) * l; v = Math.sin(a) * l; } delete q.r; if (d.h) q[d.h] = [u, v]; else { q.o = [u, v]; q.i = [-u, -v]; } }
export function up() { const g = d; d = null; if (!g) return; if (!g.moved) { if (g.h) return dropCheckpoint(); bendPoint(g.o, g.k); } normalize(g.n); changed(); }
export function draw(ctx, tool, acc) { if (!hot || d || hot.pt) return; const [x, y] = hot.at, s = 5; ctx.save(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.fillStyle = tool === 'delpt' ? '#ff4f6d' : acc; ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 7); ctx.fill(); ctx.stroke(); ctx.lineWidth = 3.5; for (const [c, w] of [['#000b', 4], ['#fff', 2]]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); const u = x + 15, v = y - 13; if (tool === 'curvept') { ctx.moveTo(u - s, v + s); ctx.quadraticCurveTo(u - s, v - s, u + s, v - s); } else { ctx.moveTo(u - s, v); ctx.lineTo(u + s, v); if (tool === 'addpt') { ctx.moveTo(u, v - s); ctx.lineTo(u, v + s); } } ctx.stroke(); } ctx.restore(); }
