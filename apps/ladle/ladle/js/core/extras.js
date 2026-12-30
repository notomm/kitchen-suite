// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// What layers can have beyond their look (no DOM):
//   clipping mask    a group whose child has mask: true. That child is not drawn: it says where the others can be seen
//   shadow, glow     n.shadow = { x, y, blur, c: [r,g,b,a] } · n.glow = { blur, strength, c }: behind the layer and everything inside it
//   text on a path   n.along = { path, start: 0…1, flip }: path in the layer's own space
//   repeat           a group with rep: the first child is the original, the others are made again from it (applyRepeat)
//   stretchable      n.slice = { m: [left, top, right, bottom], k: [x, y] }: the corners keep their size; k = layer pixels for one pixel of the picture
//   swatches         doc.swatches = [{ id, name, c: [r,g,b] }]: style.sw = { fill, stroke }, stop.sw and piece.sw hold the id of the swatch a colour follows
import { P, walk, find, piece, cloneNode, removeNodes, track } from './doc.js';
import { parts, segments, rounded, apply } from './geom.js';

export const maskOf = (n) => (n.type === 'group' && n.children.find((k) => k.mask && k.visible)) || null;
export const hasLook = (n) => !!(n.shadow || n.glow);
export const SHADOW = { x: 0, y: 8, blur: 16, c: [0, 0, 0, 0.5] }, GLOW = { blur: 24, strength: 1.5, c: [0.58, 0.455, 0.84, 1] };
/** how far shadow and glow reach outside a box, on each side */
export function lookPad(n) { const p = [0, 0, 0, 0], up = (i, v) => { p[i] = Math.max(p[i], v); }; if (n.shadow) { const s = n.shadow, r = s.blur * 1.5; up(0, r - s.x); up(1, r - s.y); up(2, r + s.x); up(3, r + s.y); } if (n.glow) for (let i = 0; i < 4; i++) up(i, n.glow.blur * 1.5); return p; }

// ---------------------------------------------------------------- text on a path
/** a path as points with the distance walked: [{ x, y, d }], only its first outline */
export function walkPath(path) { const o = parts(rounded(path))[0], L = [{ x: o.pts[0].x, y: o.pts[0].y, d: 0 }]; for (const [a, b] of segments(o)) { const line = !a.o[0] && !a.o[1] && !b.i[0] && !b.i[1], N = line ? 1 : 24; for (let i = 1; i <= N; i++) { const t = i / N, u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t], x = line ? b.x : k[0] * a.x + k[1] * (a.x + a.o[0]) + k[2] * (b.x + b.i[0]) + k[3] * b.x, y = line ? b.y : k[0] * a.y + k[1] * (a.y + a.o[1]) + k[2] * (b.y + b.i[1]) + k[3] * b.y, q = L.at(-1); L.push({ x, y, d: q.d + Math.hypot(x - q.x, y - q.y) }); } } return L; }
/** letters on the path. widths = how far each letter begins from the start of the text, plus the total → [{ i, x, y, turn }]; letters without room are left out */
export function placeLetters(along, starts, total, align = 0) {
  const L = walkPath(along.path), len = L.at(-1).d, closed = along.path.closed, out = []; if (!len) return out; const from = (along.start || 0) * len - total * align / 2;
  const at = (d) => { if (closed) d = ((d % len) + len) % len; else if (d < 0 || d > len) return null; if (along.flip) d = len - d; let i = 1; while (i < L.length - 1 && L[i].d < d) i++; const a = L[i - 1], b = L[i], t = (d - a.d) / (b.d - a.d || 1); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; };
  for (let i = 0; i + 1 < starts.length; i++) { const w = starts[i + 1] - starts[i], a = at(from + starts[i] + w * 0.05), b = at(from + starts[i] + w * 0.95), m = at(from + starts[i] + w / 2); if (!a || !b || !m) continue; out.push({ i, x: m.x, y: m.y, w, turn: Math.atan2(b.y - a.y, b.x - a.x) }); } return out;
}

// ---------------------------------------------------------------- stretchable (9-slice)
const mapAxis = (v, a, b, l, r) => { const k = Math.min(1, b / Math.max(1e-6, l + r)), kl = l * k, kr = r * k; if (v <= l) return v * (l ? k : 1); if (v >= a - r) return b - (a - v) * (r ? k : 1); return kl + (v - l) / Math.max(1e-6, a - l - r) * (b - kl - kr); };
/** a path made for w × h, at w2 × h2: its corners keep their size and shape */
export function slicePath(path, [l, t, r, b], w, h, w2, h2) { const p = structuredClone(path), X = (v) => mapAxis(v, w, w2, l, r), Y = (v) => mapAxis(v, h, h2, t, b); for (const o of parts(p)) for (const q of o.pts) { const x = X(q.x), y = Y(q.y); q.i = [X(q.x + q.i[0]) - x, Y(q.y + q.i[1]) - y]; q.o = [X(q.x + q.o[0]) - x, Y(q.y + q.o[1]) - y]; q.x = x; q.y = y; } return p; }
/** the nine parts of a picture W × H drawn at w × h → [[sx, sy, sw, sh, dx, dy, dw, dh]] */
export function nine(slice, W, H, w, h) { const [l, t, r, b] = slice.m, [kx, ky] = slice.k, sx = [0, l / kx, W - r / kx, W], sy = [0, t / ky, H - b / ky, H], qx = Math.min(1, w / Math.max(1e-6, l + r)), qy = Math.min(1, h / Math.max(1e-6, t + b)), dx = [0, l * qx, w - r * qx, w], dy = [0, t * qy, h - b * qy, h], out = []; for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const c = [sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i], dy[j], dx[i + 1] - dx[i], dy[j + 1] - dy[j]]; if (c[2] > 0 && c[3] > 0 && c[6] > 0 && c[7] > 0) out.push(c); } return out; }
/** margins that fit inside the layer */
export const goodMargins = (m, w, h) => { const [l, t, r, b] = m.map((v) => Math.max(0, +v || 0)), x = Math.min(1, (w - 1) / Math.max(1, l + r)), y = Math.min(1, (h - 1) / Math.max(1, t + b)); return [l * x, t * y, r * x, b * y].map((v) => +v.toFixed(2)); };

// ---------------------------------------------------------------- repeat
export const REPEAT = { circle: { kind: 'circle', count: 8, radius: 200, from: -90, arc: 360, turn: true, delay: 0 }, grid: { kind: 'grid', columns: 4, rows: 3, gapX: 20, gapY: 20, delay: 0 } };
export const REP_MAX = 400;
/** where every copy goes: [{ x, y (its middle, from the middle of the group), turn }] */
export function spots(r, w, h) {
  if (r.kind === 'grid') { const c = Math.max(1, Math.min(100, Math.round(r.columns))), n = Math.max(1, Math.min(100, Math.round(r.rows))), out = []; for (let j = 0; j < n; j++) for (let i = 0; i < c && out.length < REP_MAX; i++) out.push({ x: (i - (c - 1) / 2) * (w + r.gapX), y: (j - (n - 1) / 2) * (h + r.gapY), turn: 0 }); return out; }
  const n = Math.max(1, Math.min(200, Math.round(r.count))), full = Math.abs(r.arc) >= 360, step = r.arc / (full ? n : Math.max(1, n - 1)); return Array.from({ length: n }, (_, i) => { const a = (r.from + step * i) * Math.PI / 180; return { x: Math.cos(a) * r.radius, y: Math.sin(a) * r.radius, turn: r.turn ? a + Math.PI / 2 : 0 }; });
}
const moveBy = (p, n, dx, dy, dr) => { n.x += dx; n.y += dy; n.rot += dr; for (const a of p.anims) { for (const k of track(n, 'position', a)?.keys || []) k.v = [k.v[0] + dx, k.v[1] + dy]; for (const k of track(n, 'rotation', a)?.keys || []) k.v = [k.v[0] + dr]; } };
/** makes the copies again from the first one. The middle of the group stays where it is */
export function applyRepeat(g, p = piece()) {
  const r = g.rep, src = g.children[0]; if (!r || !src) return; removeNodes(g.children.slice(1)); const S = spots(r, src.w, src.h), hw = src.w / 2, hh = src.h / 2, X = S.map((s) => s.x), Y = S.map((s) => s.y), ring = r.kind === 'circle' && Math.abs(r.arc) >= 360, x0 = ring ? -r.radius - hw : Math.min(...X) - hw, x1 = ring ? r.radius + hw : Math.max(...X) + hw, y0 = ring ? -r.radius - hh : Math.min(...Y) - hh, y1 = ring ? r.radius + hh : Math.max(...Y) + hh, w = +(x1 - x0).toFixed(3), h = +(y1 - y0).toFixed(3);
  moveBy(p, g, (g.w - w) * g.pivot[0], (g.h - h) * g.pivot[1], 0); g.w = w; g.h = h; const at = (s) => [s.x - x0 - hw, s.y - y0 - hh], base = r.base || 0; { const [x, y] = at(S[0]); moveBy(p, src, x - src.x, y - src.y, base + S[0].turn - src.rot); }
  const from = structuredClone({ anims: p.anims }), name = src.name.replace(/ \d+$/, ''), end = new Map(); S.slice(1).forEach((s, i) => { const c = cloneNode(src, from, p), [x, y] = at(s); c.name = `${name} ${i + 2}`; g.children.push(c); moveBy(p, c, x - src.x, y - src.y, base + s.turn - src.rot); if (r.delay > 0) { const ids = new Set(); walk([c], (q) => { ids.add(q.id); }); for (const a of p.anims) for (const t of a.tracks) if (ids.has(t.node)) for (const k of t.keys) { k.t = +(k.t + r.delay * (i + 1)).toFixed(4); end.set(a, Math.max(end.get(a) || 0, k.t)); } } }); for (const [a, t] of end) if (t > a.length) a.length = t;
}

// ---------------------------------------------------------------- swatches
export const swatch = (id, doc = P.doc) => doc.swatches?.find((s) => s.id === id) || null;
/** every colour that follows a swatch takes its colour (id = only that one) */
export function useSwatches(id = null, doc = P.doc) {
  const put = (c, sid) => { const s = (!id || id === sid) && swatch(sid, doc); return s && c ? [...s.c, c[3] ?? 1] : c; };
  for (const p of doc.pieces) { if (p.sw && p.bg) p.bg = put(p.bg, p.sw); walk(p.nodes, (n) => { const s = n.style; for (const k of ['fill', 'stroke']) if (s?.sw?.[k] && s[k]) s[k] = put(s[k], s.sw[k]); for (const q of s?.grad?.stops || []) if (q.sw) q.c = put(q.c, q.sw); for (const k of ['shadow', 'glow']) if (n[k]?.sw) n[k].c = put(n[k].c, n[k].sw); }); }
}
/** how many layers follow a swatch */
export function swatchUsers(id, doc = P.doc) { const out = []; for (const p of doc.pieces) walk(p.nodes, (n) => { const s = n.style || {}; if (s.sw?.fill === id || s.sw?.stroke === id || s.grad?.stops.some((q) => q.sw === id) || n.shadow?.sw === id || n.glow?.sw === id) out.push({ p, n }); }); return out; }
/** a colour chosen by hand follows no swatch any more */
export function letGo(n, k) { const s = n.style?.sw; if (!s?.[k]) return; delete s[k]; if (!Object.keys(s).length) delete n.style.sw; }
