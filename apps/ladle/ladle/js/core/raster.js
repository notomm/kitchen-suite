// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Painting: the pixels of the Raster workspace's layers. A layer's `ver` names a version of its pixels; every change stores only
// the rectangle it touched (before and after), so undo works by snapshot like everywhere else and stays light on memory.
import { newId } from './anim.js';
import { BLENDS } from './blend.js';
export { BLENDS };
export const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
const LIVE = new Map(), VER = new Map();   // layer id → { c, ver } · version → { layer, parent, x, y, before, after }
export const newLayer = (cv, name) => { const l = { id: newId('l'), name, visible: true, locked: false, opacity: 1, blend: 'normal', lockAlpha: false, ver: newId('v') }; LIVE.set(l.id, { c: makeCanvas(cv.w, cv.h), ver: l.ver }); return l; };
export const newPainting = (name, w, h) => ({ id: newId('c'), name, w, h, bg: null, layers: [] });

/** the layer's pixels as they are in the document now */
export function pixels(l) { const s = LIVE.get(l.id); if (s.ver !== l.ver) travel(s, l.ver); return s.c; }
function travel(s, to) {
  const down = [], x = s.c.getContext('2d'), chain = new Set(); for (let v = to; v; v = VER.get(v)?.parent) chain.add(v);
  while (!chain.has(s.ver)) { const v = VER.get(s.ver); if (!v) throw new Error('lost version'); x.putImageData(v.before, v.x, v.y); s.ver = v.parent; }
  for (let v = to; v !== s.ver; v = VER.get(v).parent) down.push(VER.get(v)); for (const v of down.reverse()) x.putImageData(v.after, v.x, v.y); s.ver = to;
}
const clip = (r, c) => { const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)); return { x, y, w: Math.min(c.width, Math.ceil(r.x + r.w)) - x, h: Math.min(c.height, Math.ceil(r.y + r.h)) - y }; };
/** makes `work` the layer's new pixels inside the rectangle r */
export function commit(l, work, r) {
  const c = pixels(l); r = clip(r, c); if (r.w <= 0 || r.h <= 0) return false; const x = c.getContext('2d'), before = x.getImageData(r.x, r.y, r.w, r.h); x.clearRect(r.x, r.y, r.w, r.h); x.drawImage(work, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
  const id = newId('v'); VER.set(id, { layer: l.id, parent: l.ver, x: r.x, y: r.y, before, after: x.getImageData(r.x, r.y, r.w, r.h) }); l.ver = id; LIVE.get(l.id).ver = id; if (VER.size % 25 === 0) tidy(); return true;
}
let snapshots = () => []; export const useSnapshots = (f) => { snapshots = f; };
/** forgets the versions that no undo step can reach any more */
function tidy() {
  const refs = new Map(); for (const s of snapshots()) for (const m of s.matchAll(/"id":"(l[^"]+)"[^{}]*?"ver":"(v[^"]+)"/g)) { if (!refs.has(m[1])) refs.set(m[1], new Set()); refs.get(m[1]).add(m[2]); }
  const n = new Map(); for (const set of refs.values()) for (const r of set) for (let v = r; v; v = VER.get(v)?.parent) n.set(v, (n.get(v) || 0) + 1);
  for (const [id, v] of VER) { const all = refs.get(v.layer)?.size || 0, k = n.get(id) || 0; if (!k || k === all) VER.delete(id); }   // needed only when some step is before it and some after
  for (const id of LIVE.keys()) if (!refs.has(id)) { LIVE.delete(id); }
}
export const forgetAll = () => { LIVE.clear(); VER.clear(); PNG.clear(); };
export function setPixels(l, cv, img, x = 0, y = 0) { l.ver ||= newId('v'); const c = makeCanvas(cv.w, cv.h); if (img) c.getContext('2d').drawImage(img, x, y); LIVE.set(l.id, { c, ver: l.ver }); return l; }
export function copyLayer(l, cv, name) { return setPixels({ ...structuredClone(l), id: newId('l'), name, ver: newId('v') }, cv, pixels(l)); }

/** the box of what is painted, or null */
export function paintedBox(c) {
  const { width: w, height: h } = c, d = new Uint32Array(c.getContext('2d').getImageData(0, 0, w, h).data.buffer), A = 0xff000000; let x0 = w, x1 = -1, y0 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) if (d[i] & A) { if (y0 < 0) y0 = y; y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x; } return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const PNG = new Map();
/** the layer cut to what is painted, as a PNG: { x, y, w, h, bytes } or null when it is empty */
export async function layerPng(l) {
  const k = PNG.get(l.id); if (k?.ver === l.ver) return k.r; const c = pixels(l), b = paintedBox(c); let r = null, ver = l.ver;
  if (b) { const o = makeCanvas(b.w, b.h); o.getContext('2d').drawImage(c, -b.x, -b.y); r = { ...b, bytes: new Uint8Array(await (await new Promise((f) => o.toBlob(f, 'image/png'))).arrayBuffer()) }; } PNG.set(l.id, { ver, r }); return r;
}
/** the pixels a layer shows while you work: swap = { id, c }, or { get(layer) } for several layers */
export const shownPixels = (l, swap) => (swap?.get ? swap.get(l) : swap?.id === l.id ? swap.c : null) || pixels(l);
/** draws a painting; `swap`: other pixels for some layers (while you draw) */
export function drawPainting(ctx, cv, swap = null, only = null) {
  ctx.save(); if (cv.bg && !only) { ctx.fillStyle = `rgb(${cv.bg.slice(0, 3).map((v) => Math.round(v * 255)).join(',')})`; ctx.fillRect(0, 0, cv.w, cv.h); }
  for (const l of cv.layers) { if (only ? l !== only : !l.visible) continue; ctx.globalAlpha = l.opacity; ctx.globalCompositeOperation = BLENDS[l.blend] || 'source-over'; ctx.drawImage(shownPixels(l, swap), 0, 0); } ctx.restore();
}
export function flatten(cv) { const c = makeCanvas(cv.w, cv.h), x = c.getContext('2d'); drawPainting(x, cv); return c; }

// ---------------------------------------------------------------- brush strokes
const tips = new Map();
/** pictures of brushes from other programs, by id: a canvas whose opacity is the mark (or the paper). io/brushes.js fills it */
export const PICS = new Map();
/** the mark of a brush that has a picture, as large as asked: halved step by step, so that small ones stay smooth */
function picture(size, color, id) { size = size < 20 ? Math.round(size * 4) / 4 : Math.round(size); const k = `${size}|${color}|${id}`; let c = tips.get(k); if (c) return c; let p = PICS.get(id), m = Math.max(p.width, p.height), w = p.width * size / m, h = p.height * size / m; while (p.width > w * 2 && p.width > 4 && p.height > 4) { const q = makeCanvas(p.width >> 1, p.height >> 1); q.getContext('2d').drawImage(p, 0, 0, q.width, q.height); p = q; } const s = Math.ceil(size) + 2; c = makeCanvas(s, s); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(p, (s - w) / 2, (s - h) / 2, w, h); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, s, s); if (tips.size > 400) tips.clear(); tips.set(k, c); return c; }
const papers = new Map(); const sheet = (id) => { if (!PICS.has(id)) return grainTile(); let c = papers.get(id); if (!c) { const p = PICS.get(id); c = makeCanvas(p.width, p.height); const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = 'destination-out'; x.drawImage(p, 0, 0); papers.set(id, c); } return c; };   // what the paper takes away is where the picture has no paint
/** repeatable random numbers, so a brush always has the same bristles and grain */
const dice = (n) => () => { n = (n * 1664525 + 1013904223) >>> 0; return n / 4294967296; };
/** the mark of a brush: round, square, bristle (many hairs) or spray (droplets) */
/** the size that a mark's picture is made in: the next of 8 steps per doubling; it is drawn a little smaller */
const stepOf = (size) => (size < 1.5 ? 1.5 : 2 ** (Math.ceil(Math.log2(size) * 8 - 1e-6) / 8));
function tip(size, hard, color, kind = 'round', pic = '') { if (pic && PICS.has(pic)) return picture(size, color, pic); size = size < 20 ? Math.round(size * 10) / 10 : Math.round(size); const k = `${size}|${hard}|${color}|${kind}`; let c = tips.get(k); if (c) return c; const R = size / 2, s = Math.ceil(size) + 2; c = makeCanvas(s, s); const x = c.getContext('2d'), m = s / 2;
  if (kind === 'bristle' || kind === 'spray') { const r = dice(kind === 'spray' ? 7 : 3), n = kind === 'spray' ? 26 : 34; x.fillStyle = color; for (let i = 0; i < n; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * R * 0.94, q = Math.max(0.35, R * (kind === 'spray' ? 0.03 + r() * 0.07 : 0.05 + r() * 0.11)); x.globalAlpha = 0.35 + 0.65 * r(); x.beginPath(); x.arc(m + Math.cos(a) * d, m + Math.sin(a) * d, q, 0, 7); x.fill(); } }
  else if (kind === 'square') { x.fillStyle = color; x.fillRect(m - R, m - R, size, size); }
  else if (hard >= 1) { x.fillStyle = color; x.beginPath(); x.arc(m, m, R, 0, 7); x.fill(); } else { const g = x.createRadialGradient(m, m, R * hard, m, m, R), t = color.replace('rgb(', 'rgba(').replace(')', ''); for (let i = 0; i <= 8; i++) { const a = i / 8; g.addColorStop(a, `${t},${(0.5 + 0.5 * Math.cos(Math.PI * a)).toFixed(3)})`); } x.fillStyle = g; x.beginPath(); x.arc(m, m, R, 0, 7); x.fill(); }
  if (tips.size > 400) tips.clear(); tips.set(k, c); return c; }
let paper = null;
/** the paper: what grain takes away. It stays where it is, so strokes over each other show the same texture */
function grainTile() { if (paper) return paper; const N = 256, r = dice(11), v = [32, 64, 128, 256].map((n) => ({ n, g: Float32Array.from({ length: n * n }, r) })), at = ({ n, g }, x, y) => { x = x / N * n; y = y / N * n; const i = Math.floor(x), j = Math.floor(y), u = x - i, w = y - j, q = (a, b) => g[(b % n) * n + a % n]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - w) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * w; }; paper = makeCanvas(N, N); const x = paper.getContext('2d'), d = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const t = at(v[0], i, j) * 0.15 + at(v[1], i, j) * 0.25 + at(v[2], i, j) * 0.35 + at(v[3], i, j) * 0.25; d.data[(j * N + i) * 4 + 3] = 255 * Math.max(0, Math.min(1, (t - 0.34) / 0.3)); } x.putImageData(d, 0, 0); return paper; }
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const clipTo = (x, sel) => { x.beginPath(); sel.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.clip(); };
/** what a brush has when it does not say otherwise */
export const BRUSH = { size: 8, hard: 1, opacity: 1, flow: 1, smooth: 0.3, tip: 'round', round: 1, angle: 0, follow: false, spacing: 0, grain: 0, grainSize: 1, scatter: 0, jitter: 0, taperIn: 0, taperOut: 0, pixel: false, perfect: false, dither: 0, pressSize: false, pressOpacity: false, pressFlow: false, least: 0.15, feel: 0, speed: false, pic: '', paper: '', turn: 0, steady: 0, ends: 0 };
/** two brushes with the same settings. A brush saved by an older version has fewer of them */
export const sameBrush = (a, b) => Object.keys(BRUSH).every((k) => (a[k] ?? BRUSH[k]) === (b[k] ?? BRUSH[k]));
/** one mark on a canvas */
export function stampOn(X, c, x, y, W, a, turn, round) { X.globalAlpha = a; const H = W * c.height / c.width; if (round < 1 || turn) { X.save(); X.translate(x, y); X.rotate(turn); X.scale(1, Math.max(0.04, round)); X.drawImage(c, -W / 2, -H / 2, W, H); X.restore(); } else X.drawImage(c, x - W / 2, y - H / 2, W, H); }
/** takes the paper's texture out of the paint in r */
export function grainOn(x, b, r) { x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip(); x.globalCompositeOperation = 'destination-out'; x.globalAlpha = b.grain; const q = Math.max(0.1, b.grainSize); x.scale(q, q); x.fillStyle = x.createPattern(sheet(b.paper), 'repeat'); x.fillRect(r.x / q, r.y / q, r.w / q, r.h / q); x.restore(); }
export { tip };
export function polyOn(X, Q, color, dx = 0, dy = 0) { X.globalAlpha = 1; X.fillStyle = color; X.beginPath(); Q.forEach(([x, y], i) => X[i ? 'lineTo' : 'moveTo'](x + dx, y + dy)); X.closePath(); X.fill(); }
/**
 * One stroke on layer l. b = { ...BRUSH, color 'rgb(…)', mirror }: hard, opacity, flow, smooth, round, grain, scatter, jitter, dither, least go from 0 to 1; angle in degrees; spacing = part of the size (0 = by itself);
 * taperIn, taperOut = pixels; ends = the size left at the tips of a taper (0…1); steady = the pen pulls the line on a string, longer with higher values; feel -1 (soft pen) … 1 (hard pen); speed = fast strokes get thinner, for a mouse; pic, paper = pictures (PICS) for the mark and the grain; turn = how much every mark turns by chance.
 * add(x, y, pressure) while drawing (show it with drawPainting's swap = this), end() keeps it.
 */
/** the places of a mark in a tile: x and, near an edge, once more on the other side */
const around = (x, r, w) => { x = ((x % w) + w) % w; const L = [x]; for (let k = 1; x - r + 0.01 < (1 - k) * w && k < 4; k++) L.push(x + k * w); for (let k = 1; x + r - 0.01 > w * k && k < 4; k++) L.push(x - k * w); return L; };
export class Stroke {
  constructor(l, b, { erase = false, sel = null, base = null, seed = 1 + Math.floor(Math.random() * 1e9), wrap = false } = {}) {
    const c = base || pixels(l); Object.assign(this, { wrap, l, b: { ...BRUSH, ...b }, erase, sel, id: l.id, base: c, w: c.width, h: c.height, box: null, at: null, rest: 0, far: 0, marks: [], cells: new Map(), px: [], seed, rnd: dice(seed), v: 0 }); this.open(c);
  }
  open(c) { this.c = makeCanvas(c.width, c.height); this.x = this.c.getContext('2d'); this.x.drawImage(c, 0, 0); this.s = makeCanvas(c.width, c.height); this.sx = this.s.getContext('2d'); }
  add(x, y, p = 1) {
    const b = this.b; if (b.feel) p = Math.pow(Math.max(0, p), Math.pow(3, b.feel)); if (b.speed && this.at) { const v = Math.min(1, Math.hypot(x - this.goalAt[0], y - this.goalAt[1]) / Math.max(12, b.size * 2.5)); this.v += (v - this.v) * 0.25; p *= 1 - 0.75 * this.v; } this.goalAt = [x, y];
    if (b.steady && this.at) { this.goal = [x, y, p]; const r = this.rope || this.at, dx = x - r[0], dy = y - r[1], d = Math.hypot(dx, dy), L = 150 * b.steady * b.steady; if (d <= L) return; const k = (d - L) / d; this.rope = [x = r[0] + dx * k, y = r[1] + dy * k]; }
    let q = [x, y, p]; if (this.at) { const k = 1 - Math.min(0.95, b.smooth || 0); q = this.at.map((v, i) => v + (q[i] - v) * k); } else { this.at = q; this.stamp(...q, b.angle * Math.PI / 180); this.show(); return; } if (!b.steady) this.goal = [x, y, p]; this.line(q); this.show();
  }
  /** as new, with nothing painted: a shape that follows the pointer is painted again and again */
  restart() { this.empty(); if (this.box) this.dirty = { ...this.box }; this.lift(); Object.assign(this, { box: null, far: 0, marks: [], px: [], rnd: dice(this.seed), v: 0 }); this.cells.clear(); }
  /** the next point starts a new line of the same stroke */
  lift() { this.at = this.goal = this.rope = null; this.rest = 0; }
  /** fills the area inside the points */
  area(P) {
    const b = this.b; for (const Q of b.mirror ? [P, P.map(([x, y]) => [this.w - x, y])] : [P]) { const X = Q.map((q) => q[0]), Y = Q.map((q) => q[1]), x0 = Math.floor(Math.min(...X)), y0 = Math.floor(Math.min(...Y)), x1 = Math.ceil(Math.max(...X)), y1 = Math.ceil(Math.max(...Y));
      if (!b.pixel) this.poly(Q, x0, y0, x1, y1); else for (let y = this.wrap ? y0 : Math.max(0, y0); y < (this.wrap ? y1 : Math.min(this.h, y1)); y++) { const c = []; Q.forEach(([ax, ay], i) => { const [bx, by] = Q[(i + 1) % Q.length]; if (ay <= y + 0.5 !== by <= y + 0.5) c.push(ax + (y + 0.5 - ay) / (by - ay) * (bx - ax)); }); c.sort((u, v) => u - v); for (let i = 0; i + 1 < c.length; i += 2) { const u = Math.ceil(c[i] - 0.5), v = Math.ceil(c[i + 1] - 0.5); if (v <= u) continue; if (!b.dither) this.fill(u, y, v - u, 1); else for (let x = u; x < v; x++) if (BAYER[(y & 3) * 4 + (x & 3)] / 16 >= b.dither) this.fill(x, y, 1, 1); } }
      this.grow(x0, y0, x1 - x0, y1 - y0); }
  }
  poly(Q, x0, y0, x1, y1) { const go = (dx, dy) => polyOn(this.sx, Q, this.b.color, dx, dy); if (!this.wrap) return go(0, 0); const w = (x1 - x0) / 2, h = (y1 - y0) / 2, cx = x0 + w, cy = y0 + h; for (const u of around(cx, w, this.w)) for (const v of around(cy, h, this.h)) go(u - cx, v - cy); }
  line(q) {
    const b = this.b, a = this.at, d = Math.hypot(q[0] - a[0], q[1] - a[1]), dir = d > 0.01 ? Math.atan2(q[1] - a[1], q[0] - a[0]) : this.dir || 0, step = this.step = b.pixel ? 0.5 : Math.max(0.5, b.size * (b.spacing || (b.scatter ? 0.25 : b.hard >= 1 && b.tip === 'round' && !b.pic ? 0.06 : 0.1)) * Math.min(1, b.round * 1.5)); this.dir = dir; let t = step - this.rest;
    for (; t <= d; t += step) { const k = t / d; this.stamp(a[0] + (q[0] - a[0]) * k, a[1] + (q[1] - a[1]) * k, a[2] + (q[2] - a[2]) * k, (b.follow ? dir : 0) + b.angle * Math.PI / 180, step); } this.rest = d - (t - step); this.at = q;
  }
  stamp(x, y, p, turn = 0, go = 0) {
    const b = this.b; this.far += go; if (b.pixel) return this.pixel(x, y, p); const m = { x, y, p, turn, d: this.far, r: b.scatter || b.jitter || b.turn ? [this.rnd(), this.rnd(), this.rnd()] : null }; if (b.turn) m.turn += (this.rnd() - 0.5) * 2 * Math.PI * b.turn; if (b.taperOut) this.marks.push(m); this.draw(m, 1);
  }
  /** one mark; k = how much of it the taper leaves */
  draw(m, k) {
    const b = this.b, { p, r } = m; if (b.taperIn) k *= Math.min(1, (m.d + 0.5) / b.taperIn); if (b.ends) k = b.ends + (1 - b.ends) * k; let size = b.size * (b.pressSize ? b.least + (1 - b.least) * p : 1) * k * (r ? 1 - b.jitter * r[2] : 1); if (size < 0.25) return; size = Math.max(0.6, size); let { x, y } = m; if (r && b.scatter) { const a = r[0] * 6.283, d = Math.sqrt(r[1]) * b.scatter * b.size; x += Math.cos(a) * d; y += Math.sin(a) * d; }
    let a = b.flow * (b.pressFlow ? p : 1); if (b.pressOpacity) a *= p >= 0.99 ? 1 : 1 - Math.pow(1 - p, Math.max(0.02, (this.step || size * 0.1) / size) * 1.6);   // marks lie on each other: together they reach the pressure's opacity
    const even = b.pressSize || b.taperIn || b.taperOut || b.jitter || b.speed ? stepOf(size) : size, c = tip(even, b.hard, b.color, b.tip, b.pic), W = c.width * size / even, R = (b.round < 1 || b.tip === 'square' || b.pic ? 1.45 : 1) * W / 2 + 1; for (const side of b.mirror ? [1, -1] : [1]) { const mx = side > 0 ? x : this.w - x; this.put(c, mx, y, W, a, m.turn * side, R); this.grow(mx - R, y - R, 2 * R, 2 * R); }
  }
  /** where the paint goes: the tablet has its own (tablet/live.js). W = how wide the mark's picture c is drawn, R = how far it reaches */
  put(c, x, y, W, a, turn, R = W) { if (!this.wrap) return stampOn(this.sx, c, x, y, W, a, turn, this.b.round); /* the tile of a pattern: what leaves on one side comes back on the other */ for (const u of around(x, R, this.w)) for (const v of around(y, R, this.h)) stampOn(this.sx, c, u, v, W, a, turn, this.b.round); }
  fill(x, y, w, h) { this.sx.globalAlpha = 1; this.sx.fillStyle = this.b.color; if (!this.wrap) return this.sx.fillRect(x, y, w, h); for (const u of around(x + w / 2, w / 2, this.w)) for (const v of around(y + h / 2, h / 2, this.h)) this.sx.fillRect(u - w / 2, v - h / 2, w, h); }
  hole(x, y) { if (this.wrap) { x = ((x % this.w) + this.w) % this.w; y = ((y % this.h) + this.h) % this.h; } this.sx.clearRect(x, y, 1, 1); }
  empty() { this.sx.clearRect(0, 0, this.w, this.h); }
  // ---- pixel art: whole pixels, no soft edges
  pixel(x, y, p) {
    const b = this.b, s = Math.max(1, Math.round(b.size * (b.pressSize ? b.least + (1 - b.least) * p : 1))), px = Math.floor(x - (s - 1) / 2 + (s % 2 ? 0 : 0.5)), py = Math.floor(y - (s - 1) / 2 + (s % 2 ? 0 : 0.5)), L = this.px, q = L.at(-1); if (q && q[0] === px && q[1] === py && q[2] === s) return;
    this.dot(px, py, s, 1); L.push([px, py, s]); if (b.perfect && s === 1 && L.length > 2) { const [u, v, w] = L.slice(-3); if ((u[0] === v[0] || u[1] === v[1]) && (w[0] === v[0] || w[1] === v[1]) && u[0] !== w[0] && u[1] !== w[1]) { this.dot(v[0], v[1], 1, -1); L.splice(-2, 1); } }   // no doubled corners in a one-pixel line
    }
  dot(px, py, s, add) {
    const r = s / 2, D = this.b.dither, on = (x, y) => !D || BAYER[(y & 3) * 4 + (x & 3)] / 16 >= D; 
    for (const x0 of this.b.mirror ? [px, this.w - px - s] : [px]) { if (s === 1) { const k = x0 + ',' + py, n = (this.cells.get(k) || 0) + add; this.cells.set(k, n); if (n <= 0) this.hole(x0, py); else if (on(x0, py)) this.fill(x0, py, 1, 1); } else for (let j = 0; j < s; j++) { const dy = j + 0.5 - r, half = s < 4 || this.b.tip === 'square' ? r : Math.sqrt(Math.max(0, r * r - dy * dy)), a = Math.round(r - half), w = s - 2 * a; if (w <= 0) continue; if (!D) this.fill(x0 + a, py + j, w, 1); else for (let i = 0; i < w; i++) if (on(x0 + a + i, py + j)) this.fill(x0 + a + i, py + j, 1, 1); } this.grow(x0, py, s, s); }
  }
  grow(x, y, w, h) { if (this.wrap && (x < 0 || y < 0 || x + w > this.w || y + h > this.h)) { x = y = 0; w = this.w; h = this.h; } const f = (o) => (o ? { x: Math.min(o.x, x), y: Math.min(o.y, y), r: Math.max(o.r, x + w), b: Math.max(o.b, y + h) } : { x, y, r: x + w, b: y + h }); this.box = f(this.box); this.dirty = f(this.dirty); }
  show() {
    const d = this.dirty; if (!d) return; this.dirty = null; const r = clip({ x: d.x, y: d.y, w: d.r - d.x, h: d.b - d.y }, this.c); if (r.w <= 0 || r.h <= 0) return; let s = this.s; const b = this.b;
    if (b.grain && !b.pixel) { this.g ||= makeCanvas(this.w, this.h); const x = this.g.getContext('2d'); s = this.g; x.clearRect(r.x, r.y, r.w, r.h); x.drawImage(this.s, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h); grainOn(x, b, r); }
    mix(this.x, this.base, s, r, b.opacity, this.erase, this.l.lockAlpha, this.sel);
  }
  /** the end of the line is known only now: with a taper it is drawn again */
  finish() { const b = this.b; if (this.goal && ((b.smooth || 0) > 0 || b.steady)) this.line(this.goal); if (b.taperOut && this.far > 1) { const D = this.far, k = Math.min(1, D / (b.taperIn + b.taperOut)), out = b.taperOut * k, tin = b.taperIn; if (k < 1) b.taperIn = tin * k; this.empty(); this.dirty = { ...this.box }; for (const m of this.marks) this.draw(m, Math.min(1, (D - m.d) / out)); b.taperIn = tin; } this.show(); }
  end() { this.finish(); const o = this.box; return !!o && commit(this.l, this.c, { x: o.x, y: o.y, w: o.r - o.x, h: o.b - o.y }); }
}
/** The smudge: every mark takes the paint from where it was a moment ago and lays it down here. b as for a stroke; opacity = how far it pulls */
export class Smudge {
  constructor(l, b, { sel = null, base = null } = {}) { const c = base || pixels(l); Object.assign(this, { l, b: { ...BRUSH, ...b, color: 'rgb(0,0,0)' }, sel, id: l.id, base: c, box: null, at: null, rest: 0 }); this.c = makeCanvas(c.width, c.height); this.x = this.c.getContext('2d', { willReadFrequently: false }); this.x.drawImage(c, 0, 0); if (sel) { this.x.save(); clipTo(this.x, sel); } }
  add(x, y, p = 1) {
    const b = this.b; this.goalAt = [x, y]; if (!this.at) { this.at = [x, y, p]; return; } const a = this.at, d = Math.hypot(x - a[0], y - a[1]), size = Math.max(1, b.size * (b.pressSize ? b.least + (1 - b.least) * p : 1)), step = Math.max(1, size * 0.08); if (d < step) return; const n = Math.floor(d / step), k = tip(size, Math.min(b.hard, 0.8), b.color, b.tip, b.pic), s = k.width, t = this.t ||= makeCanvas(1, 1), X = this.x; if (t.width !== s) { t.width = s; t.height = s; } const T = t.getContext('2d'), str = Math.min(0.97, 0.35 + 0.62 * b.opacity * (b.pressFlow || b.pressOpacity ? p : 1)); let [u, v] = a;
    for (let i = 1; i <= n; i++) { const nx = a[0] + (x - a[0]) * i * step / d, ny = a[1] + (y - a[1]) * i * step / d; T.globalCompositeOperation = 'copy'; T.globalAlpha = 1; T.drawImage(this.c, u - s / 2, v - s / 2, s, s, 0, 0, s, s); T.globalCompositeOperation = 'destination-in'; T.drawImage(k, 0, 0); X.globalAlpha = str; X.globalCompositeOperation = 'destination-out'; X.drawImage(k, nx - s / 2, ny - s / 2); X.globalCompositeOperation = 'lighter'; X.drawImage(t, nx - s / 2, ny - s / 2); u = nx; v = ny; const o = this.box, x0 = nx - s / 2, y0 = ny - s / 2; this.box = o ? { x: Math.min(o.x, x0), y: Math.min(o.y, y0), r: Math.max(o.r, x0 + s), b: Math.max(o.b, y0 + s) } : { x: x0, y: y0, r: x0 + s, b: y0 + s }; }
    this.at = [u, v, p];
  }
  finish() { X_reset(this); if (this.l.lockAlpha) { this.x.globalCompositeOperation = 'destination-in'; this.x.drawImage(this.base, 0, 0); this.x.globalCompositeOperation = 'source-over'; } }
  end() { this.finish(); const o = this.box; return !!o && commit(this.l, this.c, { x: o.x, y: o.y, w: o.r - o.x, h: o.b - o.y }); }
}
const X_reset = (s) => { if (s.sel) s.x.restore(); s.sel = null; s.x.globalAlpha = 1; s.x.globalCompositeOperation = 'source-over'; };
/** the ready-made brushes */
const pr = (o) => ({ ...BRUSH, ...o });
export const PRESETS = {
  ink: pr({ size: 8, smooth: 0.5, pressSize: true }), inker: pr({ size: 14, smooth: 0.6, pressSize: true, least: 0.05, taperIn: 60, taperOut: 90, speed: true }), pen: pr({ size: 3, smooth: 0.4 }), calligraphy: pr({ size: 26, round: 0.18, angle: -45, smooth: 0.5, pressSize: true, least: 0.5 }),
  pencil: pr({ size: 5, hard: 0.6, flow: 0.7, grain: 0.85, grainSize: 0.7, smooth: 0.2, pressOpacity: true, pressSize: true, least: 0.6 }), charcoal: pr({ size: 34, hard: 0.5, flow: 0.55, grain: 1, grainSize: 1.6, tip: 'bristle', jitter: 0.3, smooth: 0.1, pressOpacity: true }), chalk: pr({ size: 26, tip: 'square', round: 0.6, grain: 0.95, grainSize: 1.1, follow: true, flow: 0.8, smooth: 0.2, jitter: 0.15 }), marker: pr({ size: 30, tip: 'square', round: 0.4, angle: -30, opacity: 0.55, smooth: 0.3 }),
  paint: pr({ size: 28, hard: 0.7, opacity: 0.9, flow: 0.6, pressSize: true, pressFlow: true }), dry: pr({ size: 46, tip: 'bristle', follow: true, flow: 0.35, grain: 0.35, grainSize: 2, spacing: 0.04, smooth: 0.3, pressSize: true, least: 0.5 }), water: pr({ size: 70, hard: 0.55, opacity: 0.45, flow: 0.3, grain: 0.3, grainSize: 3, smooth: 0.4, pressSize: true, pressFlow: true, least: 0.4 }), soft: pr({ size: 60, hard: 0, opacity: 0.6, flow: 0.25, smooth: 0.2, pressFlow: true }),
  spray: pr({ size: 60, tip: 'spray', scatter: 0.3, jitter: 0.5, flow: 0.4, spacing: 0.12, smooth: 0, pressFlow: true }), stars: pr({ size: 16, hard: 0.4, scatter: 3.2, jitter: 0.9, spacing: 1.1, smooth: 0.2 }),
  pixel: pr({ size: 1, pixel: true, perfect: true, smooth: 0 }), block: pr({ size: 4, pixel: true, tip: 'square', smooth: 0 }), dither: pr({ size: 12, pixel: true, dither: 0.5, smooth: 0 }),
};
/** a sample stroke of brush b on canvas c */
export function sample(c, b, color) {
  const w = c.width, h = c.height, k = b.pixel ? Math.max(1, Math.round(h / 22)) : 1, W = Math.floor(w / k), H = Math.floor(h / k), s = Math.min(1, H * (b.scatter > 1 ? 0.18 : 0.5) / b.size), o = new Stroke({ lockAlpha: false }, { ...b, color, opacity: Math.max(0.5, b.opacity), size: Math.max(1, b.pixel ? Math.min(b.size, H / 2) : b.size * s), taperIn: b.taperIn * s * 0.7, taperOut: b.taperOut * s * 0.7, smooth: 0, steady: 0, speed: false, grainSize: Math.max(0.4, b.grainSize * Math.sqrt(s)) }, { base: makeCanvas(W, H) }); o.rnd = dice(5);
  for (let i = 0; i <= 40; i++) { const t = i / 40; o.add(W * (0.1 + 0.8 * t), H * (0.5 - 0.22 * Math.sin(t * 6.283)), 0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, t * 1.1))); } o.finish(); const x = c.getContext('2d'); x.clearRect(0, 0, w, h); x.imageSmoothingEnabled = false; x.drawImage(o.c, 0, 0, W * k, H * k); return c;
}
/** work = base + paint, inside r (respecting the selection and Lock transparency) */
function mix(x, base, paint, r, alpha, erase, lock, sel) {
  x.save(); x.clearRect(r.x, r.y, r.w, r.h); x.drawImage(base, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h); if (sel) clipTo(x, sel);
  x.globalAlpha = alpha; x.globalCompositeOperation = erase ? 'destination-out' : lock ? 'source-atop' : 'source-over'; x.drawImage(paint, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h); x.restore();
}
/** fills the area of similar colour around (x, y). from = the canvas to look at (the layer, or everything); grow = pixels to add at the edge */
export function fill(l, from, x, y, color, { tolerance = 0.1, grow = 0, opacity = 1, sel = null, all = false } = {}) {
  const w = from.width, h = from.height; x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= w || y >= h) return false; const m = new Uint8Array(w * h), d = from.getContext('2d').getImageData(0, 0, w, h).data;
  if (all) m.fill(1); else { const o = (y * w + x) * 4, [r0, g0, b0, a0] = d.slice(o, o + 4), T = tolerance * 255, near = (i) => { const k = i * 4, a = d[k + 3]; return Math.abs(a - a0) <= T && (a0 === 0 && a <= T || Math.max(Math.abs(d[k] - r0), Math.abs(d[k + 1] - g0), Math.abs(d[k + 2] - b0)) <= T); }, st = [y * w + x];
    while (st.length) { let i = st.pop(); if (m[i] || !near(i)) continue; const row = Math.floor(i / w) * w; let a = i; while (a > row && !m[a - 1] && near(a - 1)) a--; let up = false, dn = false; for (let k = a; k < row + w && !m[k] && near(k); k++) { m[k] = 1; if (k >= w) { const q = !m[k - w] && near(k - w); if (q && !up) st.push(k - w); up = q; } if (k < w * (h - 1)) { const q = !m[k + w] && near(k + w); if (q && !dn) st.push(k + w); dn = q; } } } }
  for (let g = 0; g < grow; g++) { const c = m.slice(); for (let i = 0; i < c.length; i++) if (!c[i] && ((i % w && c[i - 1]) || (i % w < w - 1 && c[i + 1]) || c[i - w] || c[i + w])) m[i] = 1; }
  const [r, g, b] = color.match(/\d+/g).map(Number), out = new ImageData(w, h); for (let i = 0; i < m.length; i++) if (m[i]) { const k = i * 4; out.data[k] = r; out.data[k + 1] = g; out.data[k + 2] = b; out.data[k + 3] = 255; }
  const paint = makeCanvas(w, h), work = makeCanvas(w, h); paint.getContext('2d').putImageData(out, 0, 0); const box = paintedBox(paint); if (!box) return false; const wx = work.getContext('2d'); mix(wx, pixels(l), paint, box, opacity, false, l.lockAlpha, sel); return commit(l, work, box);
}
/** the layer with the selected part (or everything) moved by dx, dy: { c, box } */
export function moved(l, sel, dx, dy) {
  const base = pixels(l), c = makeCanvas(base.width, base.height), x = c.getContext('2d'); if (!sel) { x.drawImage(base, dx, dy); return c; }
  x.drawImage(base, 0, 0); x.save(); clipTo(x, sel); x.clearRect(0, 0, c.width, c.height); x.restore(); x.save(); x.translate(dx, dy); clipTo(x, sel); x.drawImage(base, 0, 0); x.restore(); return c;
}
export function clearPixels(l, sel) { const c = makeCanvas(pixels(l).width, pixels(l).height), x = c.getContext('2d'), b = paintedBox(pixels(l)); if (!b) return false; if (sel) { x.drawImage(pixels(l), 0, 0); clipTo(x, sel); x.clearRect(0, 0, c.width, c.height); } return commit(l, c, b); }
