// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Puppet warp (no DOM): pins on a layer bend it like rubber. A layer has puppet: { detail, pins: [{ id, name, u, v: where it is (0…1 of the layer), x, y: how far it was moved (px), r: its turn, held: the turn was set by hand }] }.
// The picture of the layer becomes a mesh; every corner of it follows at most four pins, with weights that add up to 1. That is what Godot's Polygon2D does
// with Bone2D nodes, so the export is the same picture. A pin's value 'pin:<id>' = [x, y, r] can have keys like any property.
import { value } from './doc.js';
export const hasPins = (n) => !!n.puppet?.pins.length;
export const pinOf = (n, prop) => n.puppet?.pins.find((p) => p.id === prop.slice(4)) || null;
export const poseOf = (n, an, t) => n.puppet.pins.map((p) => value(n, 'pin:' + p.id, an, t));
export const pinAt = (n, p) => [p.u * n.w, p.v * n.h];
/** set by render.js: what the layer looks like → { box, w, h, a: Uint8Array, 1 = something is there } */
export const LOOK = { of: (n) => ({ box: { x: 0, y: 0, w: n.w, h: n.h }, w: 1, h: 1, a: new Uint8Array([1]) }) };
/** a grid over what is drawn. As in Spatula: only the squares with something in them, with diagonals that alternate */
export function grid({ box, w, h, a }, detail) {
  const c = Math.max(1, Math.max(box.w, box.h) / Math.max(4, Math.min(48, detail))), gw = Math.max(1, Math.round(box.w / c)), gh = Math.max(1, Math.round(box.h / c)), cw = box.w / gw, ch = box.h / gh, used = new Uint8Array(gw * gh), verts = [], tris = [], id = new Map();
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const x0 = Math.max(0, Math.floor(x * w / gw) - 1), x1 = Math.min(w, Math.ceil((x + 1) * w / gw) + 1), y1 = Math.min(h, Math.ceil((y + 1) * h / gh) + 1); find: for (let j = Math.max(0, Math.floor(y * h / gh) - 1); j < y1; j++) for (let i = x0; i < x1; i++) if (a[j * w + i]) { used[y * gw + x] = 1; break find; } }
  const V = (x, y) => { const k = y * (gw + 1) + x; if (!id.has(k)) { id.set(k, verts.length); verts.push([box.x + x * cw, box.y + y * ch]); } return id.get(k); }, near = [];
  for (let y = 0; y <= gh; y++) for (let x = 0; x <= gw; x++) if ([[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([i, j]) => x + i >= 0 && y + j >= 0 && x + i < gw && y + j < gh && used[(y + j) * gw + x + i])) V(x, y);   // row by row: the equations below stay narrow
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { if (!used[y * gw + x]) continue; const p = V(x, y), q = V(x + 1, y), r = V(x + 1, y + 1), s = V(x, y + 1); if ((x + y) % 2) tris.push([p, q, r], [p, r, s]); else tris.push([p, q, s], [q, r, s]); near.push([p, q], [q, r], [s, r], [p, s]); }
  return { box, verts, tris, near };
}
const bary = (p, a, b, c) => { const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-12) return null; const u = ((b[1] - c[1]) * (p[0] - c[0]) + (c[0] - b[0]) * (p[1] - c[1])) / d, v = ((c[1] - a[1]) * (p[0] - c[0]) + (a[0] - c[0]) * (p[1] - c[1])) / d; return [u, v, 1 - u - v]; };
/** the triangle of the points V that p is in (or the nearest one) → { t, w: [3], far } ; the last triangle is the one in front */
export function hit(V, tris, p, any = false) { let best = null; for (let i = tris.length - 1; i >= 0; i--) { const t = tris[i], w = bary(p, V[t[0]], V[t[1]], V[t[2]]); if (!w) continue; const m = Math.min(...w); if (m >= -1e-6) return { t, w, far: false }; if (any && (!best || m > best.m)) best = { t, w, m, far: true }; } return best; }
/** how much every corner follows every pin: the smoothest way to go from 1 at a pin to 0 at the others */
export function weigh(mesh, pins) {
  const N = mesh.verts.length, K = pins.length, cell = Math.hypot(mesh.verts[mesh.tris[0]?.[1]]?.[0] - mesh.verts[mesh.tris[0]?.[0]]?.[0] || 1, 0) || 1; if (K === 1) return mesh.verts.map(() => [[0, 1]]);
  const near = mesh.verts.map((v) => { const w = pins.map((p) => 1 / ((Math.hypot(v[0] - p[0], v[1] - p[1]) + cell * 0.5) ** 4)), s = w.reduce((a, b) => a + b, 0); return w.map((q) => q / s); });   // for pieces of the drawing without a pin
  const nb = mesh.verts.map(() => new Set()); for (const [a, b] of mesh.near) { nb[a].add(b); nb[b].add(a); } const A = mesh.verts.map(() => new Map()), B = mesh.verts.map((_, i) => near[i].map((w) => w * 1e-6)), add = (i, j, v) => { if (j <= i) A[i].set(j, (A[i].get(j) || 0) + v); };
  for (let i = 0; i < N; i++) { add(i, i, 1e-6); const row = [[i, nb[i].size], ...[...nb[i]].map((j) => [j, -1])]; for (const [p, u] of row) for (const [q, v] of row) add(p, q, u * v); }
  pins.forEach((p, k) => { const h = hit(mesh.verts, mesh.tris, p, true); if (!h) return; const w = h.far ? h.w.map((v) => Math.max(0, v)) : h.w, s = w[0] + w[1] + w[2]; h.t.forEach((i, x) => { h.t.forEach((j, y) => add(i, j, 1e3 * w[x] * w[y] / s / s)); B[i][k] += 1e3 * w[x] / s; }); });
  const lo = A.map((m) => Math.min(...m.keys())), G = A.map((m, i) => { const r = new Float64Array(i - lo[i] + 1); for (const [j, v] of m) r[j - lo[i]] = v; return r; });   // Cholesky, only inside the band
  for (let i = 0; i < N; i++) { const r = G[i], a = lo[i]; for (let j = a; j <= i; j++) { const q = G[j], b = lo[j]; let s = r[j - a]; for (let k = Math.max(a, b); k < j; k++) s -= r[k - a] * q[k - b]; r[j - a] = j === i ? Math.sqrt(Math.max(1e-12, s)) : s / q[j - b]; } }
  for (let c = 0; c < K; c++) { for (let i = 0; i < N; i++) { let s = B[i][c]; for (let k = lo[i]; k < i; k++) s -= G[i][k - lo[i]] * B[k][c]; B[i][c] = s / G[i][i - lo[i]]; } for (let i = N - 1; i >= 0; i--) { const v = (B[i][c] /= G[i][i - lo[i]]); for (let k = lo[i]; k < i; k++) B[k][c] -= G[i][k - lo[i]] * v; } }
  return B.map((w) => { const L = w.map((v, i) => [i, Math.max(0, v)]).sort((a, b) => b[1] - a[1]).slice(0, 4).filter((q) => q[1] > 2e-3), s = L.reduce((a, q) => a + q[1], 0) || 1; return L.map(([i, v]) => [i, +(v / s).toFixed(5)]); });
}
const cache = new WeakMap(), bare = (k, v) => (k === 'puppet' ? undefined : v);
/** the mesh of a layer and its weights; made again only when the drawing or the pins' places change */
export function meshOf(n) {
  const c = cache.get(n), look = JSON.stringify([n.type, n.w, n.h, n.path, n.text, n.style, n.asset, n.crop, n.sheet, n.src, n.along, n.slice, n.ref, n.children, LOOK.ver?.(n)], bare), key = look + n.puppet.detail; let m = c?.key === key ? c.m : null; if (!m) m = grid(LOOK.of(n), n.puppet.detail || 20); const at = n.puppet.pins.map((p) => pinAt(n, p)), pk = JSON.stringify(at); if (c?.key === key && c.pk === pk) return m; m = { ...m, pins: at, weights: weigh(m, at) }; cache.set(n, { key, pk, m }); return m;
}
/** where the corners go: pose = [[x, y, r]] for each pin */
export function bend(m, pose, V = m.verts, W = m.weights) { const T = pose.map(([x, y, r], i) => { const [px, py] = m.pins[i], c = Math.cos(r), s = Math.sin(r); return [c, s, px + x - c * px + s * py, py + y - s * px - c * py]; }); return V.map(([x, y], i) => { let a = 0, b = 0; for (const [k, w] of W[i]) { const [c, s, e, f] = T[k]; a += w * (c * x - s * y + e); b += w * (s * x + c * y + f); } return [a, b]; }); }
/** the weights at any point of the drawing */
export function weightsAt(m, p) { const h = hit(m.verts, m.tris, p, true), S = new Map(); h?.t.forEach((v, i) => { for (const [k, w] of m.weights[v]) S.set(k, (S.get(k) || 0) + w * Math.max(0, h.w[i])); }); const s = [...S.values()].reduce((a, b) => a + b, 0) || 1; return [...S].map(([k, w]) => [k, w / s]); }
/** a point of the drawing → where it is now */
export const carry = (m, pose, p) => bend(m, pose, [p], [weightsAt(m, p)])[0];
/** a point on the screen → the point of the drawing that is there, or null */
export function under(m, pose, p, any = false) { const V = bend(m, pose), h = hit(V, m.tris, p, any); if (!h) return null; const o = [0, 0]; h.t.forEach((v, i) => { o[0] += m.verts[v][0] * h.w[i]; o[1] += m.verts[v][1] * h.w[i]; }); return o; }
/** the turn that every pin gets from the others around it, so an arm swings instead of getting longer. hold = [true: leave it] */
export function turns(pins, pose, hold = []) { return pose.map((o, j) => { if (hold[j] || pins.length < 2) return o[2]; let c = 0, s = 0; pins.forEach((p, i) => { if (i === j) return; const ax = p[0] - pins[j][0], ay = p[1] - pins[j][1], d = ax * ax + ay * ay || 1, bx = ax + pose[i][0] - o[0], by = ay + pose[i][1] - o[1]; c += (ax * bx + ay * by) / d / d; s += (ax * by - ay * bx) / d / d; }); const r = Math.atan2(s, c), was = o[2]; return +(r + Math.round((was - r) / (2 * Math.PI)) * 2 * Math.PI).toFixed(5); }); }
/** does the puppet move in the game (keys, or a button's state)? */
export const moving = (n, p, buttons = []) => hasPins(n) && (p.anims.some((a) => a.tracks.some((t) => t.node === n.id && t.prop.startsWith('pin:') && t.keys.length)) || buttons.some((b) => Object.values(b.ui.states).some((s) => Object.keys(s[n.id] || {}).some((k) => k.startsWith('pin:')))));
