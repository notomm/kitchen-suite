// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Liquify's field (no DOM): for every spot of the result, where its picture comes from: source = spot + D(spot). D lives on a grid of G pixels.
const G = 4;
export class Field {
  constructor(w, h) { this.w = Math.ceil(w / G) + 2; this.h = Math.ceil(h / G) + 2; this.d = new Float32Array(this.w * this.h * 2); }
  at(x, y, d = this.d) { const { w, h } = this; x = Math.max(0, Math.min(w - 1.001, x / G)); y = Math.max(0, Math.min(h - 1.001, y / G)); const i = x | 0, j = y | 0, u = x - i, v = y - j, a = (j * w + i) * 2, b = a + w * 2, q = (k) => (d[a + k] * (1 - u) + d[a + 2 + k] * u) * (1 - v) + (d[b + k] * (1 - u) + d[b + 2 + k] * u) * v; return [q(0), q(1)]; }
  /** one touch of the brush at (cx, cy): kind push (by dx, dy), twirl, grow, shrink, restore */
  touch(kind, cx, cy, r, k, dx = 0, dy = 0, soft = 1) {
    const { w, h } = this, old = this.d, d = old.slice(), m = kind === 'push' ? 1 : 0; for (let j = Math.max(0, Math.floor((cy - r) / G) - m); j <= Math.min(h - 1, Math.ceil((cy + r) / G) + m); j++) for (let i = Math.max(0, Math.floor((cx - r) / G) - m); i <= Math.min(w - 1, Math.ceil((cx + r) / G) + m); i++) { const x = i * G, y = j * G, X = x - cx, Y = y - cy, s = (X * X + Y * Y) / (r * r); if (s >= 1) continue; const q_ = soft >= 1 ? s : Math.max(0, (Math.sqrt(s) - 1 + Math.max(0.15, soft)) / Math.max(0.15, soft)) ** 2, f = (1 - Math.min(1, q_)) ** 2 * k, o = (j * w + i) * 2; if (kind === 'restore') { d[o] = old[o] * (1 - f); d[o + 1] = old[o + 1] * (1 - f); continue; } let qx = x, qy = y; if (kind === 'push') { qx -= dx * f; qy -= dy * f; } else if (kind === 'twirl') { const a = f * dx, c = Math.cos(a), n = Math.sin(a); qx = cx + X * c + Y * n; qy = cy - X * n + Y * c; } else { const z = 1 + (kind === 'grow' ? -f : f) * 0.12; qx = cx + X * z; qy = cy + Y * z; } const e = this.at(qx, qy, old); d[o] = qx - x + e[0]; d[o + 1] = qy - y + e[1]; } this.d = d;
  }
  /** the bend of another field, whose corner is at (dx, dy) in this one */
  take(o, dx = 0, dy = 0) { const d = new Float32Array(this.d.length), W = (o.w - 1) * G, H = (o.h - 1) * G; for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) { const x = i * G - dx, y = j * G - dy; if (x < 0 || y < 0 || x > W || y > H) continue; const e = o.at(x, y), q = (j * this.w + i) * 2; d[q] = e[0]; d[q + 1] = e[1]; } this.d = d; return this; }
  /** the part that is bent: { x, y, r, b }, or null */
  get box() { const { w, h, d } = this; let x = w, y = h, r = -1, b = -1; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = (j * w + i) * 2; if (Math.abs(d[o]) < 0.02 && Math.abs(d[o + 1]) < 0.02) continue; if (i < x) x = i; if (i > r) r = i; if (j < y) y = j; if (j > b) b = j; } return r < 0 ? null : { x: (x - 1) * G, y: (y - 1) * G, r: (r + 1) * G, b: (b + 1) * G }; }
  /** how far the farthest spot comes from */
  get reach() { let m = 0; const d = this.d; for (let i = 0; i < d.length; i += 2) m = Math.max(m, Math.hypot(d[i], d[i + 1])); return m; }
  get moved() { return this.d.some((v) => Math.abs(v) > 0.05); }
  /** where a point of the original ends up */
  carry(x, y, near = null) {
    // Newton's steps, each kept only when it comes nearer: a strong bend has no other way back
    let [px, py] = near || [x, y]; const miss = (a, b) => { const e = this.at(a, b); return [a + e[0] - x, b + e[1] - y]; }; let [ex, ey] = miss(px, py), e = Math.hypot(ex, ey);
    for (let i = 0; i < 40 && e > 0.005; i++) { const a = miss(px + 1, py), b = miss(px, py + 1), xx = a[0] - ex, xy = a[1] - ey, yx = b[0] - ex, yy = b[1] - ey, det = xx * yy - yx * xy; let dx = -ex, dy = -ey; if (Math.abs(det) > 1e-4) { dx = (yx * ey - yy * ex) / det; dy = (xy * ex - xx * ey) / det; } let t = 1, done = true; for (; t > 0.01; t /= 2) { const m = miss(px + dx * t, py + dy * t), q = Math.hypot(...m); if (q < e) { px += dx * t; py += dy * t; [ex, ey] = m; e = q; done = false; break; } } if (done) break; }
    if (e > 0.1 && !near) { let m = e, at = null; const { w, h, d } = this; for (let j = 0, o = 0; j < h; j++) for (let i = 0; i < w; i++, o += 2) { const q = Math.hypot(i * G + d[o] - x, j * G + d[o + 1] - y); if (q < m) { m = q; at = [i * G, j * G]; } } if (at) return this.carry(x, y, at); }
    return [px, py]; }
}
/**
 * A picture through a field. s = its pixels { width, height, data }; M = [a, b, c, d, e, f] takes its pixels to the field.
 * Only the bent part is made, also outside the picture when grow is on → { x, y, width, height, data } in the picture's pixels, or null when nothing of it is bent
 */
export function bendPixels(s, F, M = [1, 0, 0, 1, 0, 0], grow = false) {
  const B = F.box, det = M[0] * M[3] - M[1] * M[2]; if (!B || Math.abs(det) < 1e-9) return null; const I = [M[3] / det, -M[1] / det, -M[2] / det, M[0] / det], w = s.width, h = s.height, S = s.data, g = grow ? Math.ceil(F.reach * Math.max(Math.hypot(I[0], I[1]), Math.hypot(I[2], I[3]))) + 2 : 0, X = [], Y = [];
  for (const [x, y] of [[B.x, B.y], [B.r, B.y], [B.r, B.b], [B.x, B.b]]) { const u = x - M[4], v = y - M[5]; X.push(I[0] * u + I[2] * v); Y.push(I[1] * u + I[3] * v); }
  const x0 = Math.max(-g, Math.floor(Math.min(...X))), y0 = Math.max(-g, Math.floor(Math.min(...Y))), x1 = Math.min(w + g, Math.ceil(Math.max(...X))), y1 = Math.min(h + g, Math.ceil(Math.max(...Y))), W = x1 - x0, H = y1 - y0; if (W <= 0 || H <= 0) return null;
  const o = new Uint8ClampedArray(W * H * 4), d = F.d, fw = F.w, fh = F.h, LX = (fw - 1) * G, LY = (fh - 1) * G; let hit = false;
  for (let y = y0; y < y1; y++) for (let x = x0, q = (y - y0) * W * 4; x < x1; x++, q += 4) {
    const fx = M[0] * (x + 0.5) + M[2] * (y + 0.5) + M[4], fy = M[1] * (x + 0.5) + M[3] * (y + 0.5) + M[5]; let ex = 0, ey = 0;
    if (fx >= 0 && fy >= 0 && fx <= LX && fy <= LY) { const gx = Math.min(fw - 1.001, fx / G), gy = Math.min(fh - 1.001, fy / G), i = gx | 0, j = gy | 0, u = gx - i, v = gy - j, a = (j * fw + i) * 2, b = a + fw * 2, k0 = (1 - u) * (1 - v), k1 = u * (1 - v), k2 = (1 - u) * v, k3 = u * v; ex = d[a] * k0 + d[a + 2] * k1 + d[b] * k2 + d[b + 2] * k3; ey = d[a + 1] * k0 + d[a + 3] * k1 + d[b + 1] * k2 + d[b + 3] * k3; }
    if (ex > -1e-4 && ex < 1e-4 && ey > -1e-4 && ey < 1e-4) { if (x >= 0 && y >= 0 && x < w && y < h) { const p = (y * w + x) * 4; o[q] = S[p]; o[q + 1] = S[p + 1]; o[q + 2] = S[p + 2]; o[q + 3] = S[p + 3]; } continue; }
    hit = true; const px = x + I[0] * ex + I[2] * ey, py = y + I[1] * ex + I[3] * ey, i = Math.floor(px), j = Math.floor(py), u = px - i, v = py - j; let A = 0, r = 0, gr = 0, l = 0;
    for (let c = 0; c < 4; c++) { const a = i + (c & 1), b = j + (c >> 1), t = (c & 1 ? u : 1 - u) * (c >> 1 ? v : 1 - v); if (a < 0 || b < 0 || a >= w || b >= h || !t) continue; const p = (b * w + a) * 4, z = S[p + 3] * t; A += z; r += S[p] * z; gr += S[p + 1] * z; l += S[p + 2] * z; }
    o[q + 3] = A; if (A) { o[q] = r / A; o[q + 1] = gr / A; o[q + 2] = l / A; }
  }
  return hit ? { x: x0, y: y0, width: W, height: H, data: o } : null;
}
