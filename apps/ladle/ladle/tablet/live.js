// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Strokes on the tablet, fast. The same brush as in Ladle (core/raster.js), but nothing here is as large as the picture: a browser copies a whole canvas every time that it is drawn from
// after a change, which on a tablet takes longer than there is time between two movements of the pen. So the paint goes into small tiles, and only the tiles under the pen are put together and shown.
import * as R from './core/raster.js';
export const T = 256, M = 2, FULL = T + 2 * M;   // M = pixels that neighbours share, so that no line shows between them
const pool = []; const take = () => { const c = pool.pop() || R.makeCanvas(FULL, FULL), x = c.x ||= c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, FULL, FULL); return c; };
export const give = (tiles) => { for (const t of tiles.values()) for (const k of ['s', 'o']) if (t[k] && pool.length < 160) pool.push(t[k]); tiles.clear(); };
/** the tiles that a box touches */
const over = (x, y, r, b, w, h, f) => { const x0 = Math.max(0, Math.floor((x - M) / T)), y0 = Math.max(0, Math.floor((y - M) / T)), x1 = Math.min(Math.ceil(w / T) - 1, Math.floor((r + M) / T)), y1 = Math.min(Math.ceil(h / T) - 1, Math.floor((b + M) / T)); for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) f(i, j); };
const tileOf = (me, i, j) => { const k = j * 4096 + i; let t = me.tiles.get(k); if (!t) me.tiles.set(k, t = { x: i * T, y: j * T, s: null, o: null }); return t; };
/** what is below: the picture, or a stroke that Ladle has not sent back yet. under(x, k, X0, Y0) draws it in a tile */
export class LiveStroke extends R.Stroke {
  constructor(l, b, o, under) { super(l, b, o); this.under = under; }
  open() { this.tiles = new Map(); this.fresh = new Set(); }
  at_(x, y, r, b, f) { over(x, y, r, b, this.w, this.h, (i, j) => { const t = tileOf(this, i, j); if (!t.s) { t.s = take(); t.s.x.setTransform(1, 0, 0, 1, M - t.x, M - t.y); } f(t.s.x); this.fresh.add(t); }); }
  put(c, x, y, W, a, turn, Q) { this.at_(x - Q, y - Q, x + Q, y + Q, (X) => R.stampOn(X, c, x, y, W, a, turn, this.b.round)); }
  fill(x, y, w, h) { this.at_(x, y, x + w, y + h, (X) => { X.globalAlpha = 1; X.fillStyle = this.b.color; X.fillRect(x, y, w, h); }); }
  poly(Q, x0, y0, x1, y1) { this.at_(x0, y0, x1, y1, (X) => R.polyOn(X, Q, this.b.color)); }
  hole(x, y) { this.at_(x, y, x + 1, y + 1, (X) => X.clearRect(x, y, 1, 1)); }
  empty() { for (const t of this.tiles.values()) if (t.s) { t.s.x.clearRect(t.x - M, t.y - M, FULL, FULL); this.fresh.add(t); } }
  show() { /* once for every picture on the screen, not for every point: compose() */ }
  /** the tiles that changed, put together → the list of them */
  compose() {
    const L = [...this.fresh], b = this.b; this.fresh.clear(); for (const t of L) { t.o ||= take(); const x = t.o.x, r = { x: t.x - M, y: t.y - M, w: FULL, h: FULL }; let s = t.s; if (b.grain && !b.pixel) { const g = LiveStroke.g ||= take(), q = g.x; q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, FULL, FULL); q.drawImage(s, 0, 0); q.setTransform(1, 0, 0, 1, M - t.x, M - t.y); R.grainOn(q, b, r); s = g; }
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, FULL, FULL); this.under(x, t); x.save(); x.setTransform(1, 0, 0, 1, M - t.x, M - t.y); if (this.sel) R.clipTo(x, this.sel); x.globalAlpha = b.opacity; x.globalCompositeOperation = this.erase ? 'destination-out' : 'source-over'; x.drawImage(s, t.x - M, t.y - M); x.restore(); } return L;
  }
}
/** the smudge reads what it has just painted, so it works on one small canvas that follows the pen, and leaves the result in the tiles */
export class LiveSmudge {
  constructor(l, b, { sel = null, w, h }, under) { Object.assign(this, { b: { ...R.BRUSH, ...b, color: 'rgb(0,0,0)' }, sel, w, h, under, tiles: new Map(), fresh: new Set(), at: null, box: null }); }
  /** the small canvas around (x, y) */
  window(x, y, s) { const W = this.W, n = Math.max(192, Math.ceil(s * 3)); if (W && W.n >= n && x - s > W.x && y - s > W.y && x + s < W.x + W.n && y + s < W.y + W.n) return W; this.keep(); const c = W?.n >= n ? W.c : R.makeCanvas(n, n), q = this.W = { c, n: c.width, x: Math.round(x - c.width / 2), y: Math.round(y - c.width / 2), X: c.getContext('2d') }; q.X.setTransform(1, 0, 0, 1, 0, 0); q.X.globalAlpha = 1; q.X.globalCompositeOperation = 'source-over'; q.X.clearRect(0, 0, q.n, q.n); over(q.x, q.y, q.x + q.n, q.y + q.n, this.w, this.h, (i, j) => { const t = tileOf(this, i, j); if (!t.o) { t.o = take(); this.under(t.o.x, t); } q.X.drawImage(t.o, M, M, T, T, t.x - q.x, t.y - q.y, T, T); }); return q; }
  /** the part that changed → the tiles */
  keep() { const W = this.W, d = this.dirty; this.dirty = null; if (!W || !d) return; over(d[0], d[1], d[2], d[3], this.w, this.h, (i, j) => { const t = tileOf(this, i, j); if (!t.o) return; const x0 = Math.max(Math.floor(d[0]), W.x, t.x - M), y0 = Math.max(Math.floor(d[1]), W.y, t.y - M), x1 = Math.min(Math.ceil(d[2]), W.x + W.n, t.x + T + M), y1 = Math.min(Math.ceil(d[3]), W.y + W.n, t.y + T + M); if (x1 <= x0 || y1 <= y0) return; const x = t.o.x; x.save(); if (this.sel) { x.setTransform(1, 0, 0, 1, M - t.x, M - t.y); R.clipTo(x, this.sel); x.setTransform(1, 0, 0, 1, 0, 0); } x.clearRect(x0 - t.x + M, y0 - t.y + M, x1 - x0, y1 - y0); x.drawImage(W.c, x0 - W.x, y0 - W.y, x1 - x0, y1 - y0, x0 - t.x + M, y0 - t.y + M, x1 - x0, y1 - y0); x.restore(); this.fresh.add(t); }); }
  add(x, y, p = 1) {
    const b = this.b; if (!this.at) { this.at = [x, y]; return; } const a = this.at, d = Math.hypot(x - a[0], y - a[1]), size = Math.max(1, b.size * (b.pressSize ? b.least + (1 - b.least) * p : 1)), step = Math.max(1, size * 0.08); if (d < step) return; const n = Math.floor(d / step), k = R.tip(size, Math.min(b.hard, 0.8), b.color, b.tip, b.pic), s = k.width, t = this.t ||= R.makeCanvas(1, 1); if (t.width !== s) { t.width = s; t.height = s; } const G = t.getContext('2d'), str = Math.min(0.97, 0.35 + 0.62 * b.opacity * (b.pressFlow || b.pressOpacity ? p : 1)); let [u, v] = a;
    for (let i = 1; i <= n; i++) { const nx = a[0] + (x - a[0]) * i * step / d, ny = a[1] + (y - a[1]) * i * step / d, W = this.window(nx, ny, s), X = W.X; G.globalCompositeOperation = 'copy'; G.drawImage(W.c, u - s / 2 - W.x, v - s / 2 - W.y, s, s, 0, 0, s, s); G.globalCompositeOperation = 'destination-in'; G.drawImage(k, 0, 0); const px = nx - s / 2 - W.x, py = ny - s / 2 - W.y; X.globalAlpha = str; X.globalCompositeOperation = 'destination-out'; X.drawImage(k, px, py); X.globalCompositeOperation = 'lighter'; X.drawImage(t, px, py); u = nx; v = ny; const q = [nx - s / 2, ny - s / 2, nx + s / 2, ny + s / 2], o = this.dirty; this.dirty = o ? [Math.min(o[0], q[0]), Math.min(o[1], q[1]), Math.max(o[2], q[2]), Math.max(o[3], q[3])] : q; } this.at = [u, v];
  }
  finish() { }
  compose() { this.keep(); const L = [...this.fresh]; this.fresh.clear(); return L; }
}
