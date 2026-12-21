// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// HDRI environments (World › Background › HDRI): a picture of a whole place that lights the scene
// (image-based lighting and reflections) and can show behind it. The built-in library is 15 CC0
// HDRIs from Poly Haven at 1K (vendor/hdri, with library.json and thumbnails); the user's own .hdr
// and .exr files are project assets (kind 'hdri') saved inside the .dfsr.
// Settings: doc.world.hdri = { key: 'lib:<id>' | 'asset:<id>', energy, rotation (°), blur 0-1, visible, bg_energy }.
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { P, addAsset } from './doc.js';
import { bus } from './state.js';

export const HDRI_DEFAULTS = { key: 'lib:studio', energy: 1, rotation: 0, blur: 0, visible: true, bg_energy: 1 };
export const hdriSettings = () => ({ ...HDRI_DEFAULTS, ...(P.doc.world.hdri || {}) });
export const usesHdri = () => P.doc.world.background === 'hdri';
export const HDRI_CATEGORIES = ['Studio', 'Indoor', 'Daylight', 'Overcast', 'Sunset', 'Night'];

let LIB = [];
const libReady = fetch('vendor/hdri/library.json').then((r) => r.json()).then((j) => { LIB = j; bus.emit('hdri-library'); return j; }).catch(() => []);
export const hdriLibrary = () => LIB;
export const loadLibrary = () => libReady;

// name, thumbnail URL, file name, where it is
export function hdriInfo(key) {
  if (key?.startsWith('lib:')) { const e = LIB.find((x) => x.id === key.slice(4)); return e ? { label: e.label, thumb: 'vendor/hdri/' + e.thumb, file: e.file, category: e.category, source: e.source, license: e.license, builtin: true } : null; }
  if (key?.startsWith('asset:')) { const a = P.doc.assets[key.slice(6)]; return a ? { label: a.name, thumb: a.meta?.thumb || null, file: a.main, builtin: false } : null; }
  return null;
}
// the file's bytes and extension (exports copy the original file)
export async function hdriBytes(key) {
  if (key?.startsWith('lib:')) { const e = LIB.find((x) => x.id === key.slice(4)) || (await libReady).find((x) => x.id === key.slice(4)); if (!e) return null; return { bytes: new Uint8Array(await (await fetch('vendor/hdri/' + e.file)).arrayBuffer()), ext: 'hdr', name: e.file.replace(/\.hdr$/, '') }; }
  if (key?.startsWith('asset:')) { const id = key.slice(6); const a = P.doc.assets[id]; const f = P.blobs.get(id); if (!a || !f) return null; return { bytes: f.get(a.main), ext: a.main.split('.').pop().toLowerCase(), name: a.main.replace(/\.\w+$/, '') }; }
  return null;
}

// textures: equirectangular, linear, half float; loaded once per key
const cache = new Map(); const loaded = new Map();
function parse(bytes, ext) {
  const L = ext === 'exr' ? new EXRLoader() : new RGBELoader(); L.setDataType(THREE.HalfFloatType);
  const d = L.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  if (!d || !d.data) throw new Error('This is not a readable HDR image.');
  const t = new THREE.DataTexture(d.data, d.width, d.height, d.format ?? THREE.RGBAFormat, d.type ?? THREE.HalfFloatType);
  t.colorSpace = THREE.LinearSRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
  // RGBELoader gives rows top first (uploaded flipped), EXRLoader bottom first
  t.flipY = ext !== 'exr'; t.userData.topFirst = ext !== 'exr'; t.needsUpdate = true;
  return t;
}
export function hdriTexture(key) {
  if (!cache.has(key)) cache.set(key, (async () => { const b = await hdriBytes(key); if (!b) throw new Error('HDRI not found: ' + key); return parse(b.bytes, b.ext); })().then((t) => { loaded.set(key, t); bus.emit('hdri-ready', key); return t; }));
  return cache.get(key);
}
// the texture if it is already loaded (and starts loading it if not)
export function hdriNow(key) {
  if (loaded.has(key)) return loaded.get(key);
  hdriTexture(key).catch((e) => { console.warn(e); loaded.set(key, null); bus.emit('hdri-ready', key); });
  return null;
}
// average colour of the upper and lower half (linear): the light-map baker's sky
export function hdriHemispheres(tex) {
  const { data, width: W, height: H } = tex.image; const half = tex.type === THREE.HalfFloatType; const f = (i) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  const top = [0, 0, 0], bot = [0, 0, 0]; let nt = 0, nb = 0; const step = Math.max(1, Math.floor(W / 128));
  for (let y = 0; y < H; y += step) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI; const w = Math.cos(lat);   // rows near the poles cover less
    for (let x = 0; x < W; x += step) { const i = (y * W + x) * 4; const s = y < H / 2 ? top : bot; s[0] += f(i) * w; s[1] += f(i + 1) * w; s[2] += f(i + 2) * w; if (y < H / 2) nt += w; else nb += w; }
  }
  const a = new THREE.Color(top[0] / nt, top[1] / nt, top[2] / nt), b = new THREE.Color(bot[0] / nb, bot[1] / nb, bot[2] / nb);
  return tex.userData.topFirst !== false ? { top: a, bottom: b } : { top: b, bottom: a };
}

// a user's .hdr / .exr becomes a project asset (with a small tone-mapped thumbnail)
export async function addHdriFile(name, bytes) {
  const ext = name.split('.').pop().toLowerCase(); if (!['hdr', 'exr'].includes(ext)) throw new Error('HDRIs are .hdr or .exr files.');
  const t = parse(bytes, ext); const thumb = thumbnail(t);
  const a = addAsset({ name: name.replace(/\.\w+$/, ''), kind: 'hdri', files: new Map([[name, bytes]]), main: name, meta: { width: t.image.width, height: t.image.height, thumb } });
  const key = 'asset:' + a.id; cache.set(key, Promise.resolve(t)); loaded.set(key, t);
  if (t.image.width !== t.image.height * 2) a.meta.warn = 'Not a 2:1 panorama: it may look stretched.';
  return key;
}
function thumbnail(t) {
  const { data, width: W, height: H } = t.image; const half = t.type === THREE.HalfFloatType; const f = (i) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  const w = 128, h = 64; const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const img = g.createImageData(w, h);
  let lsum = 0; const px = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const row = t.userData.topFirst !== false ? Math.floor(y * H / h) : H - 1 - Math.floor(y * H / h); const i = (row * W + Math.floor(x * W / w)) * 4; const r = f(i), gg = f(i + 1), b = f(i + 2); px.push(r, gg, b); lsum += Math.log(1e-4 + (r + gg + b) / 3); }
  const k = 0.18 / Math.exp(lsum / (w * h));
  for (let p = 0; p < w * h; p++) for (let ch = 0; ch < 3; ch++) { let v = px[p * 3 + ch] * k; v = v / (1 + v); img.data[p * 4 + ch] = Math.round(255 * Math.pow(v, 1 / 2.2)); img.data[p * 4 + 3] = 255; }
  g.putImageData(img, 0, 0); return c.toDataURL('image/jpeg', 0.8);
}
bus.on('project-loaded', () => { for (const k of [...cache.keys()]) if (k.startsWith('asset:')) { cache.delete(k); loaded.delete(k); } });
