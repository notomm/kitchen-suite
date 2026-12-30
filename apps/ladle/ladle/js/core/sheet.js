// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Sheets (no DOM): one picture with many inside. A picture layer has crop: [x, y, w, h] when it shows only a part of its picture (a piece of a trim sheet), and
// sheet: { cols, rows, n: how many frames, gap, fps, play: 'loop' (by itself) | 'keys' (the value 'frame' has keys), frame } when that part is a grid of frames, read left to right.
import { value } from './doc.js';
export const cropOf = (n, a) => n.crop || [0, 0, a?.w || 1, a?.h || 1];
export const isSheet = (n) => n.type === 'image' && !n.live && n.sheet?.n > 1;
export const loops = (n) => isSheet(n) && n.sheet.play === 'loop';
/** does it show different frames in the game? */
export const plays = (n, p) => loops(n) || (isSheet(n) && p.anims.some((a) => a.tracks.some((t) => t.node === n.id && t.prop === 'frame' && t.keys.length)));
export function frameSize(n, a) { const [, , w, h] = cropOf(n, a), s = n.sheet, g = s.gap || 0; return [(w - g * (s.cols - 1)) / s.cols, (h - g * (s.rows - 1)) / s.rows]; }
/** the part of the picture with frame i */
export function cell(n, a, i) { const [x, y] = cropOf(n, a), [w, h] = frameSize(n, a), s = n.sheet, g = s.gap || 0; return [x + (i % s.cols) * (w + g), y + Math.floor(i / s.cols) * (h + g), w, h]; }
export const hold = (n, v) => Math.max(0, Math.min(n.sheet.n - 1, Math.floor(v + 1e-4)));
/** the frame at a time. clock = seconds, for what plays by itself */
export const frameAt = (n, an, t, clock = t) => (loops(n) ? Math.floor(Math.max(0, clock) * n.sheet.fps + 1e-4) % n.sheet.n : hold(n, value(n, 'frame', an, t)[0]));
/** what the layer shows: [x, y, w, h] of its picture, or null = all of it */
export const partOf = (n, a, an, t, clock) => (isSheet(n) ? cell(n, a, frameAt(n, an, t, clock)) : n.crop || null);
/** separate drawings on a transparent picture: d = RGBA, join = how far apart two parts of the same one may be → [[x, y, w, h]], from the top */
export function islands(d, w, h, join = 2, least = 12) {
  const c = Math.max(1, Math.round(join)), W = Math.ceil(w / c), H = Math.ceil(h / c), on = new Uint8Array(W * H), box = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) on[Math.floor(y / c) * W + Math.floor(x / c)] = 1;
  for (let i = 0; i < on.length; i++) { if (on[i] !== 1) continue; const q = [i]; on[i] = 2; let x0 = W, y0 = H, x1 = 0, y1 = 0; while (q.length) { const k = q.pop(), x = k % W, y = (k - x) / W; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const u = x + a, v = y + b; if (u >= 0 && v >= 0 && u < W && v < H && on[v * W + u] === 1) { on[v * W + u] = 2; q.push(v * W + u); } } }
    let a = w, b = h, e = -1, f = -1; for (let y = y0 * c; y < Math.min(h, (y1 + 1) * c); y++) for (let x = x0 * c; x < Math.min(w, (x1 + 1) * c); x++) if (d[(y * w + x) * 4 + 3] > 8) { a = Math.min(a, x); b = Math.min(b, y); e = Math.max(e, x); f = Math.max(f, y); } if ((e - a + 1) * (f - b + 1) >= least) box.push([a, b, e - a + 1, f - b + 1]); }
  return box.sort((p, q) => (Math.abs(p[1] - q[1]) > Math.min(p[3], q[3]) / 2 ? p[1] - q[1] : p[0] - q[0]));
}
