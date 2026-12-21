// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Particle sprites: the built-in pixel-art library (grey, so colour ramps tint them; some animated
// as sprite sheets) and the project's own sprites (uploaded or drawn in the sprite editor), saved
// inside the .dfsr as PNG (doc.sprites). A particle material names one with 'px:<name>' (built in)
// or 'sprite:<id>' (the project's); the old soft sprites ('soft', 'spark'…) still work.
import * as THREE from 'three';
import { P } from './doc.js';
import { bus } from './state.js';

// ---------- built-in pixel sprites ----------
// grids: '.' transparent, 1-9 grey levels (9 = white), one string per row; frames side by side
const G = (rows) => rows.trim().split('\n').map((r) => r.trim());
const HAND = {
  pixel: { label: 'Pixel', frames: [['9']] },
  dot: { label: 'Dot', frames: [G(`.99.
9999
9999
.99.`)] },
  heart: { label: 'Heart', frames: [G(`.99...99.
9999.9999
999999999
999999999
.9999999.
..99999..
...999...
....9....`)] },
  cross: { label: 'Health cross', frames: [G(`..999..
..999..
9999999
9999999
9999999
..999..
..999..`)] },
  skull: { label: 'Skull', frames: [G(`.999999.
99999999
9..99..9
9..99..9
99999999
.999999.
.9.99.9.
.9.99.9.`)] },
  drop: { label: 'Drop', frames: [G(`..99..
..99..
.9999.
.9969.
999969
999999
999999
.9999.`)] },
  spark: { label: 'Spark streak', frames: [G(`.9.
.9.
.9.
.8.
.7.
.6.
.4.
.3.`)] },
  // weather (Quick FX › Weather, pixel style)
  rainstreak: { label: 'Rain streak', frames: [G(`9
9
8
7
6
5
3`)] },
  flake: { label: 'Snowflake', frames: [G(`...9...
.9.9.9.
..999..
9999999
..999..
.9.9.9.
...9...`)] },
  hail: { label: 'Hailstone', frames: [G(`.666.
69966
69666
66665
.665.`)] },
  splash: { label: 'Splash (3 frames)', frames: [G(`.......
.......
.......
..9.9..
.99999.`), G(`.......
.9...9.
..9.9..
.9...9.
9.....9`), G(`9.....9
.......
.......
.......
.......`)] },
  shard: { label: 'Shard', frames: [G(`99....
9999..
.9999.
..999.
...99.
....9.`)] },
  hex: { label: 'Shield hex', frames: [G(`...999...
..9...9..
.9.....9.
9.......9
9.......9
9.......9
.9.....9.
..9...9..
...999...`)] },
  twinkle: { label: 'Twinkle (4 frames)', frames: [G(`.......
.......
.......
...9...
.......
.......
.......`), G(`.......
.......
...6...
..696..
...6...
.......
.......`), G(`.......
...6...
...9...
.69996.
...9...
...6...
.......`), G(`...6...
...9...
..696..
9999999
..696..
...9...
...6...`)] },
};
// procedural ones, pixel-quantised
function disc(n, inner = 0.55, ring = false) {
  const rows = []; const c = (n - 1) / 2, r = n / 2;
  for (let y = 0; y < n; y++) { let s = ''; for (let x = 0; x < n; x++) { const d = Math.hypot(x - c, y - c) / r;
    s += ring ? (d <= 1 && d > 1 - 2.2 / n ? '9' : '.') : d <= 1 ? (d < inner ? '9' : '6') : '.'; } rows.push(s); }
  return rows;
}
function flame(n, f) {
  const W = 8, H = 12, rows = [];
  for (let y = 0; y < H; y++) { let s = ''; for (let x = 0; x < W; x++) {
    const u = (x - 3.5 + Math.sin(y * 0.9 + f * 1.7) * 0.7 * (1 - y / H)) / 4, v = y / (H - 1);   // v: 0 top … 1 bottom
    const w = Math.pow(v, 0.7) * (1 - 0.35 * v); const d = Math.abs(u) / Math.max(0.05, w);
    s += d > 1 ? '.' : d < 0.45 && v > 0.45 ? '9' : d < 0.8 ? '7' : '4'; } rows.push(s); }
  void n; return rows;
}
function puff(f) {
  const N = 16, rows = []; const r0 = 3 + f * 1.6; const blobs = [[0, 0, 1], [-0.55, 0.25, 0.7], [0.55, 0.2, 0.75], [0.1, -0.5, 0.65]];
  for (let y = 0; y < N; y++) { let s = ''; for (let x = 0; x < N; x++) {
    let v = 0; for (const [bx, by, br] of blobs) { const d = Math.hypot(x - 7.5 - bx * r0, y - 7.5 - by * r0) / (r0 * br); v = Math.max(v, 1 - d); }
    const fade = 1 - f * 0.22; const k = v * fade; const dither = (x + y + f) % 2 === 0;
    s += k <= 0 ? '.' : k < 0.18 ? (dither ? '4' : '.') : k < 0.45 ? '6' : '8'; } rows.push(s); }
  return rows;
}
function coin(f) {
  const N = 8, rows = []; const w = [1, 0.7, 0.2, 0.7][f];
  for (let y = 0; y < N; y++) { let s = ''; for (let x = 0; x < N; x++) { const d = Math.hypot((x - 3.5) / (4 * Math.max(0.15, w)), (y - 3.5) / 4);
    s += d > 1 ? '.' : d > 0.7 ? '6' : (f === 2 ? '6' : '9'); } rows.push(s); }
  return rows;
}
const PROC = {
  disc: { label: 'Disc', frames: [disc(8)] },
  ring: { label: 'Ring', frames: [disc(9, 0, true)] },
  bubble: { label: 'Bubble', frames: [disc(9, 0, true).map((r, y) => (y === 2 ? r.slice(0, 2) + '9' + r.slice(3) : r))] },
  flame: { label: 'Flame (4 frames)', frames: [0, 1, 2, 3].map((f) => flame(0, f)) },
  puff: { label: 'Smoke puff (4 frames)', frames: [0, 1, 2, 3].map(puff) },
  coin: { label: 'Coin spin (4 frames)', frames: [0, 1, 2, 3].map(coin) },
};
export const PIXEL_SPRITES = { ...HAND, ...PROC };
export const PIXEL_LIST = Object.entries(PIXEL_SPRITES).map(([k, v]) => ['px:' + k, v.label]);
// the soft (hi-bit) sprites drawn by particles.js
export const SOFT_LIST = [['soft', 'Soft dot'], ['spark', 'Spark streak'], ['star', 'Star'], ['smoke', 'Smoke puff'], ['ring', 'Ring'], ['flare', 'Flare'], ['square', 'Square']];

// pixels of a built-in sprite: frames side by side
function pixelImage(def) {
  const fw = Math.max(...def.frames.map((f) => Math.max(...f.map((r) => r.length)))), fh = Math.max(...def.frames.map((f) => f.length)); const n = def.frames.length;
  const W = fw * n, H = fh; const d = new Uint8ClampedArray(W * H * 4);
  def.frames.forEach((fr, i) => { const oy = Math.floor((fh - fr.length) / 2);
    fr.forEach((row, y) => { const ox = Math.floor((fw - row.length) / 2); for (let x = 0; x < row.length; x++) { const ch = row[x]; if (ch === '.' || ch === ' ') continue; const g = Math.round(255 * (0.3 + 0.7 * (+ch) / 9)); const o = ((oy + y) * W + i * fw + ox + x) * 4; d[o] = d[o + 1] = d[o + 2] = g; d[o + 3] = 255; } }); });
  return { w: W, h: H, hframes: n, vframes: 1, data: d };
}

// ---------- the project's sprites ----------
// doc.sprites[id] = { name, w, h, hframes, vframes, png (base64), v (version) }
export const projectSprites = () => (P.doc.sprites ||= {});
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export async function pngBytes(w, h, rgba) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0); return new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer()); }
// stores (or replaces) a project sprite from RGBA pixels; returns its key 'sprite:<id>'
export async function saveSprite({ id = null, name = 'sprite', w, h, hframes = 1, vframes = 1, rgba }) {
  const S = projectSprites(); id ||= 's' + Math.random().toString(36).slice(2, 9);
  // the pixels and version change at once (the PNG for the file follows): a save while another is encoding stays in order
  const prev = S[id]; const v = (prev?.v || 0) + 1; S[id] = { name, w, h, hframes, vframes, png: prev?.png || '', v };
  pixelsCache.set(id, { w, h, data: new Uint8ClampedArray(rgba) }); for (const k of [...texCache.keys()]) if (k.startsWith('sprite:' + id + ':')) texCache.delete(k);
  const png = b64(await pngBytes(w, h, rgba)); if (S[id]?.v === v) S[id].png = png;
  bus.emit('sprites', id); return 'sprite:' + id;
}
export function deleteSprite(id) { delete projectSprites()[id]; for (const k of [...texCache.keys()]) if (k.startsWith('sprite:' + id + ':')) texCache.delete(k); pixelsCache.delete(id); bus.emit('sprites', id); }
const pixelsCache = new Map();
// RGBA pixels of any sprite key (project sprites are decoded once)
export async function spritePixels(key) {
  if (key.startsWith('px:')) { const def = PIXEL_SPRITES[key.slice(3)]; return def ? pixelImage(def) : null; }
  if (key.startsWith('sprite:')) {
    const id = key.slice(7); const s = projectSprites()[id]; if (!s) return null;
    let px = pixelsCache.get(id);
    if (!px) { const bmp = await createImageBitmap(new Blob([unb64(s.png)], { type: 'image/png' })); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); px = { w: bmp.width, h: bmp.height, data: g.getImageData(0, 0, bmp.width, bmp.height).data }; pixelsCache.set(id, px); }
    return { w: px.w, h: px.h, hframes: s.hframes || 1, vframes: s.vframes || 1, data: px.data };
  }
  return null;
}
export function spriteInfo(key) {
  if (!key) return null;
  if (key.startsWith('px:')) { const def = PIXEL_SPRITES[key.slice(3)]; if (!def) return null; const im = pixelImage(def); return { label: def.label, w: im.w, h: im.h, hframes: im.hframes, vframes: 1, pixel: true, builtin: true }; }
  if (key.startsWith('sprite:')) { const s = projectSprites()[key.slice(7)]; return s ? { label: s.name, w: s.w, h: s.h, hframes: s.hframes || 1, vframes: s.vframes || 1, pixel: s.w <= 128 && s.h <= 128, builtin: false, v: s.v } : null; }
  return { label: SOFT_LIST.find((x) => x[0] === key)?.[1] || key, w: 64, h: 64, hframes: 1, vframes: 1, pixel: false, builtin: true };
}
export const spriteVersion = (key) => (key?.startsWith('sprite:') ? projectSprites()[key.slice(7)]?.v || 0 : 0);
// PNG bytes of a sprite key (for exports)
export async function spritePNG(key) {
  if (key.startsWith('sprite:')) { const s = projectSprites()[key.slice(7)]; if (!s) return null; if (s.png) return unb64(s.png); }
  const px = await spritePixels(key); return px ? pngBytes(px.w, px.h, px.data) : null;
}
// textures: pixel sprites sample with nearest filtering
const texCache = new Map();
export function pixelSpriteTexture(key) {
  const k = key + ':' + spriteVersion(key); if (texCache.has(k)) return texCache.get(k);
  const c = document.createElement('canvas'); c.width = c.height = 1; const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  const fill = (px) => { if (!px) return; c.width = px.w; c.height = px.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.data), px.w, px.h), 0, 0); };
  // built-in sprites are ready at once; project sprites decode first (the GPU copy is re-made at the new size)
  if (key.startsWith('px:')) { const def = PIXEL_SPRITES[key.slice(3)]; if (def) fill(pixelImage(def)); }
  else spritePixels(key).then((px) => { if (!px) return; fill(px); t.dispose(); t.needsUpdate = true; bus.emit('sprite-ready', key); });
  texCache.set(k, t); return t;
}
// a small preview canvas of a sprite's first frame (galleries, Inspector)
export async function spriteThumb(key, size = 48, soft, frame = 0) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  if (key.startsWith('px:') || key.startsWith('sprite:')) {
    const px = await spritePixels(key); if (!px) return c; const fw = px.w / px.hframes, fh = px.h / px.vframes;
    const tmp = document.createElement('canvas'); tmp.width = px.w; tmp.height = px.h; tmp.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.data), px.w, px.h), 0, 0);
    const s = Math.max(1, Math.floor(size / Math.max(fw, fh))); const fi = Math.min(frame, px.hframes * px.vframes - 1); g.drawImage(tmp, (fi % px.hframes) * fw, Math.floor(fi / px.hframes) * fh, fw, fh, (size - fw * s) / 2, (size - fh * s) / 2, fw * s, fh * s);
  } else if (soft) g.drawImage(soft(key).image, 0, 0, size, size);
  return c;
}
bus.on('project-loaded', () => { pixelsCache.clear(); texCache.clear(); });
