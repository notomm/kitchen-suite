// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - texture library: built-in kit textures + user textures (program library) + project-only textures.
import * as THREE from '../vendor/three.module.js';
import { store } from './store.js';

export const TEX = {};          // id -> {id,name,category,tile,mode,builtin,scope, img(canvas), emis(canvas|null), data(ImageData), edata, tex(THREE.Texture), etex}
export const CATEGORIES = ['Walls', 'Brick', 'Stone', 'Roofs', 'Ground', 'Wood', 'Metal & paint', 'Car paint', 'Nature', 'Water', 'Windows & glass', 'Details', 'Signs & decals', 'Neon & glow', 'Masks', 'Misc', 'My textures'];
const listeners = new Set(); export const onTexturesChanged = (f) => listeners.add(f); const changed = () => listeners.forEach(f => f()); export { changed as notifyTextures };

function loadImage(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; }); }
function toCanvas(im) { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(im, 0, 0); return c; }
function makeTex(canvas, kit) { const t = new THREE.CanvasTexture(canvas); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  if (kit) { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; }   // style kits are not pixel art
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }   // raw bytes (NoColorSpace) -> viewport pixels == baked pixels
const small = (c) => { const s = document.createElement('canvas'); s.width = s.height = 96; s.getContext('2d').drawImage(c, 0, 0, 96, 96); return s; };
export function register(meta, canvas, ecanvas = null) {
  const old = TEX[meta.id];
  const e = { ...meta, img: canvas, emis: ecanvas, data: canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height),
    edata: ecanvas ? ecanvas.getContext('2d').getImageData(0, 0, ecanvas.width, ecanvas.height) : null, w: canvas.width, h: canvas.height };
  if (old && old.tex) { old.tex.image = canvas; old.tex.needsUpdate = true; e.tex = old.tex; } else e.tex = makeTex(canvas, meta.kit);
  e.etex = ecanvas ? makeTex(ecanvas) : null; e.thumb = (meta.kit ? small(canvas) : canvas).toDataURL(); { const A = e.data.data; let t = false; for (let i = 3; i < A.length; i += 4) if (A[i] < 128) { t = true; break; } e.hasAlpha = t; } TEX[meta.id] = e; return e;
}
export async function loadBuiltins() {
  const meta = await (await fetch('assets/textures.json')).json();
  await Promise.all(meta.map(async m => { const im = await loadImage('assets/textures/' + m.file); const em = m.emis ? await loadImage('assets/textures/' + m.emis) : null;
    register({ ...m, scope: 'builtin' }, toCanvas(im), em ? toCanvas(em) : null); }));
  for (const u of await store.listUserTextures()) await addFromDataURL(u, 'library', false);
  changed();
}
export async function addFromDataURL(m, scope, notify = true) {
  const im = await loadImage(m.png); const em = m.emisPng ? await loadImage(m.emisPng) : null;
  const e = register({ id: m.id, name: m.name, category: m.category || 'My textures', tile: m.tile || 2, mode: m.mode || 'tile', builtin: false, scope }, toCanvas(im), em ? toCanvas(em) : null);
  if (notify) changed(); return e;
}
// save a canvas as a texture. scope: 'library' (program library, every project) or 'project' (only this collection)
export async function saveTexture({ id, name, category, tile, mode, canvas, emisCanvas, scope }, project) {
  id = id || ('u_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + Date.now().toString(36));
  const rec = { id, name, category, tile, mode, png: canvas.toDataURL('image/png'), emisPng: emisCanvas ? emisCanvas.toDataURL('image/png') : null };
  if (scope === 'library') await store.saveUserTexture(rec); else if (project) { project.textures = (project.textures || []).filter(t => t.id !== id); project.textures.push(rec); }
  register({ id, name, category, tile, mode, builtin: false, scope }, canvas, emisCanvas || null); changed(); return id;
}
export async function deleteTexture(id, project) {
  const e = TEX[id]; if (!e || e.builtin) return false;
  if (e.scope === 'library') await store.deleteUserTexture(id); if (project) project.textures = (project.textures || []).filter(t => t.id !== id);
  delete TEX[id]; changed(); return true;
}
export async function loadProjectTextures(project) {
  for (const k of Object.keys(TEX)) if (TEX[k].scope === 'project') delete TEX[k];
  for (const t of project.textures || []) await addFromDataURL(t, 'project', false); changed();
}
export function texOrDefault(id) { return TEX[id] || TEX['stone_l'] || Object.values(TEX)[0]; }

// ---------- colour helpers (identical maths in the viewport shader and in the bake) ----------
export function rgb2hsv(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d > 1e-6) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h /= 6; if (h < 0) h += 1; }
  return [h, mx > 0 ? d / mx : 0, mx]; }
export function hsv2rgb(h, s, v) { const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6]; }
// mat.h in degrees (-180..180), mat.s and mat.v in -100..100 (%)
export function adjust(r, g, b, mat) {
  if (!mat || (!mat.h && !mat.s && !mat.v)) return [r, g, b];
  let [h, s, v] = rgb2hsv(r / 255, g / 255, b / 255); h = ((h + (mat.h || 0) / 360) % 1 + 1) % 1;
  s = Math.min(1, Math.max(0, s * (1 + (mat.s || 0) / 100))); v = Math.min(1, Math.max(0, v * (1 + (mat.v || 0) / 100)));
  const o = hsv2rgb(h, s, v); return [o[0] * 255, o[1] * 255, o[2] * 255];
}
export const hexToRgb = (h) => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map(x => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');

// ---------- the kit's tile generator: flat rounded tiles + organic "camo" gutters ----------
export function mulberry(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function genTiles({ size = 32, bw = 16, bh = 8, stagger = true, fills, gaps, seed = 31, round = true }) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); const img = g.createImageData(size, size); const D = img.data;
  const F = fills.map(hexToRgb), Gp = gaps.map(hexToRgb); const mask = new Uint8Array(size * size); const nx = Math.max(1, Math.floor(size / bw)), ny = Math.max(1, Math.floor(size / bh));
  const set = (x, y, col) => { const i = (y * size + x) * 4; D[i] = col[0]; D[i + 1] = col[1]; D[i + 2] = col[2]; D[i + 3] = 255; };
  for (let j = 0; j < ny; j++) { const off = stagger ? Math.floor(bw / 2) * (j % 2) : 0, y0 = j * bh;
    for (let k = -1; k <= nx; k++) { const x0 = k * bw + off; const col = F[(((k % nx) + nx) % nx * 2 + j + Math.floor(j / 2)) % F.length];
      for (let y = y0; y < y0 + bh - 1; y++) for (let x = x0; x < x0 + bw - 1; x++) {
        if (x < 0 || x >= size || y < 0 || y >= size) continue;
        const corner = round && (x === x0 || x === x0 + bw - 2) && (y === y0 || y === y0 + bh - 2); if (corner) continue;
        set(x, y, col); mask[y * size + x] = 1; } } }
  const rnd = mulberry(seed); const waves = [[1, 1, 0], [2, 1, 1.3], [1, 3, 2.1], [3, 2, 4.0], [2, 3, 5.2]]; for (let i = waves.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [waves[i], waves[j]] = [waves[j], waves[i]]; }
  const wt = [1.0, 0.9, 0.7, 0.5, 0.4];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { if (mask[y * size + x]) continue;
    let v = 0; waves.forEach(([a, b, ph], i) => { v += Math.sin(2 * Math.PI * (a * x + b * y) / size + ph) * wt[i]; });
    const t = (v + 2.2) / 4.4; set(x, y, Gp[Math.min(Gp.length - 1, Math.max(0, Math.floor(t * Gp.length)))]); }
  g.putImageData(img, 0, 0); return c;
}
