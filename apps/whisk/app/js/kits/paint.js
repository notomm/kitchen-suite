// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - texture painters shared by the kit add-ons. Everything tiles, is drawn in code and always comes out the same (seeded).
import { hexToRgb } from '../textures.js';

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const wrap = (a, n) => ((a % n) + n) % n;
// tileable value noise: fx, fy = whole cells per tile
function noise(u, v, fx, fy, s) { const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y); let a = x - i, b = y - j; a *= a * (3 - 2 * a); b *= b * (3 - 2 * b);
  const H = (p, q) => hash(wrap(p, fx), wrap(q, fy), s); return mix(mix(H(i, j), H(i + 1, j), a), mix(H(i, j + 1), H(i + 1, j + 1), a), b); }
export function fbm(u, v, f, oct, s, fy = f) { let t = 0, w = 0.5, n = 0; for (let o = 0; o < oct; o++) { t += noise(u, v, f << o, fy << o, s + o) * w; n += w; w /= 2; } return t / n; }
// colour ramp: list of hex colours, t in 0..1
export const ramp = (hex) => { const C = hex.map(hexToRgb); return (t) => { const x = clamp(t) * (C.length - 1), i = Math.min(C.length - 2, Math.floor(x)); return C[i].map((c, k) => mix(c, C[i + 1][k], x - i)); }; };
export const shade = (c, k) => c.map(x => x * k);
export function draw(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), D = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = fn((x + 0.5) / w, (y + 0.5) / h, x, y), i = (y * w + x) * 4; D.data[i] = p[0]; D.data[i + 1] = p[1]; D.data[i + 2] = p[2]; D.data[i + 3] = p[3] ?? 255; }
  g.putImageData(D, 0, 0); return c; }
// staggered blocks: cols x rows per tile, gap in tile units. Returns { edge: 0 in the joint .. 1 inside, tone: random per block, u, v inside the block }
export function blocks(u, v, cols, rows, gap, stagger, s) { const r = Math.floor(v * rows), x = u * cols + (r % 2 ? stagger : 0), c = Math.floor(x), a = x - c, b = v * rows - r;
  const d = Math.min(Math.min(a, 1 - a) / cols, Math.min(b, 1 - b) / rows); return { edge: clamp((d - gap / 2) / (gap * 0.6) + 0.5), tone: hash(wrap(c, cols), r, s), u: a, v: b }; }
// few colours + ordered dither, like textures stored with a small palette
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const palette = (step) => (c, x, y) => { const o = (BAYER[(y % 4) * 4 + x % 4] + 0.5) / 16 - 0.5; return [0, 1, 2].map(k => clamp(Math.round(c[k] / step + o) * step, 0, 255)).concat(c[3] ?? 255); };
// CC0 photo library shared by the kits (assets/kits, see CREDITS.txt there): the high-poly kit uses the photos at 512 px, the retro kit shrinks
// them to 64-128 px with a small palette. tone = average colour wanted, con = contrast, sat = saturation (before the tone), turn = rotate 90 degrees
const IMG = new Map();
const image = (f) => { if (!IMG.has(f)) IMG.set(f, new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Missing kit photo ' + f)); i.src = 'assets/kits/' + f + '.jpg'; })); return IMG.get(f); };
export const photo = (file, w, h, { tone, con = 1, sat = 1, turn = false } = {}, post = null) => async () => { const im = await image(file);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; if (turn) { g.translate(w, 0); g.rotate(Math.PI / 2); g.drawImage(im, 0, 0, h, w); } else g.drawImage(im, 0, 0, w, h);
  const G = g.getImageData(0, 0, w, h), D = G.data, m = [0, 0, 0], n = w * h; for (let i = 0; i < D.length; i += 4) { const l = D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11; for (let k = 0; k < 3; k++) { const x = l + (D[i + k] - l) * sat; D[i + k] = x; m[k] += x / n; } }
  const to = tone ? hexToRgb(tone) : m; if (!post) { const k = [0, 1, 2].map(c => to[c] / m[c] * con); for (let i = 0; i < D.length; i += 4) for (let c = 0; c < 3; c++) D[i + c] = to[c] * (1 - con) + D[i + c] * k[c]; g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(G, 0, 0); return c; }
  return draw(w, h, (u, v, x, y) => { const i = (y * w + x) * 4; return post([0, 1, 2].map(k => clamp(to[k] + (D[i + k] * to[k] / m[k] - to[k]) * con, 0, 255)), u, v, x, y); }); };
// decals drawn as vectors at 4x and shrunk: fn(ctx) in units of W x H; post = last pass on the pixels; lit = [x0, y0, x1, y1] parts that glow
export const art = (w, h, W, H, fn, { post = (c) => c, lit = null } = {}) => () => { const b = document.createElement('canvas'); b.width = w * 4; b.height = h * 4; const g = b.getContext('2d'); g.scale(w * 4 / W, h * 4 / H); fn(g);
  const s = document.createElement('canvas'); s.width = w; s.height = h; const q = s.getContext('2d', { willReadFrequently: true }); q.imageSmoothingQuality = 'high'; q.drawImage(b, 0, 0, w, h); const D = q.getImageData(0, 0, w, h).data;
  const px = (u, v, x, y) => { const i = (y * w + x) * 4; return post([D[i], D[i + 1], D[i + 2], D[i + 3] < 128 ? 0 : 255], x, y); }; const c = draw(w, h, px);
  return lit ? [c, draw(w, h, (u, v, x, y) => lit.some(r => inside(u * W, v * H, ...r)) ? px(u, v, x, y) : [0, 0, 0])] : c; };
// rectangle test for decals (u to the right, v down)
export const inside = (u, v, x0, y0, x1, y1) => u >= x0 && u < x1 && v >= y0 && v < y1;
