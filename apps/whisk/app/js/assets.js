// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - imported mesh assets (.glb/.gltf). A 'mesh' part points to an asset: triangles + uv + its own texture.
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/addons/GLTFLoader.js';
import { MESH_SOURCE } from './geom.js';
import { texOrDefault } from './textures.js';

export const ASSETS = new Map();
// models that come with a style kit (its cars): shared by every project and never written into a .wsk. They wear the part's texture like a Whisk shape
export const KIT_ASSETS = new Map(), SKINS = new Map();
export const isKitAsset = (part) => !!part && part.shape === 'mesh' && KIT_ASSETS.has(part.p.asset);
export function addKitAsset(id, rec) { KIT_ASSETS.set(id, { id, kit: true, ...rec }); }
MESH_SOURCE.get = (id) => ASSETS.get(id) || KIT_ASSETS.get(id);
// the asset of a mesh part with the picture it shows now: { pos, uv, idx, w, h, canvas, data, tex }
export function assetOf(part) { const own = ASSETS.get(part.p.asset); if (own) return own; const a = KIT_ASSETS.get(part.p.asset); if (!a) return null; const te = texOrDefault(part.mat.tex), low = a.role === 'low', key = a.id + '|' + te.id, old = SKINS.get(key); if (old && old.src === te.data) return old;
  const n = a.look || a.tone || a.role === 'bark' ? 512 : a.role === 'plate' ? 128 : 16, c = document.createElement('canvas'); c.width = n; c.height = a.role === 'plate' ? 48 : n; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(te.img, 0, 0, c.width, c.height);
  if (a.look) { const D = g.getImageData(0, 0, 512, 512), d = D.data, { color, mask } = a.look; for (let i = 0; i < d.length; i += 4) { const m = mask[i] / 255, s = m > 0.6 ? (color[i] / 255) ** 1.15 : 0.7, grey = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; for (let k = 0; k < 3; k++) d[i + k] = low ? color[i + k] * (1 - m) + (grey + (d[i + k] - grey) * 0.8) * [0.95, 0.94, 0.9][k] * s * m : d[i + k] * s; } g.putImageData(D, 0, 0);
    if (low) { const E = g.getImageData(0, 0, 512, 512), e = E.data; for (let i = 0; i < e.length; i++) if (i % 4 < 3) { const p = i >> 2, o = ([0, 2, 3, 1][(p & 1) + 2 * ((p >> 9) & 1)] + 0.5) / 4 - 0.5; e[i] = Math.round(e[i] / 5 + o) * 5; } g.putImageData(E, 0, 0); } }
  let uv = a.uv; if (a.tone) { const D = g.getImageData(0, 0, 512, 512).data, o = g.createImageData(1024, 512); [0.65, 0.85, 1.05, 1.25].forEach((s, q) => { for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = (y * 2 * 512 + x * 2) * 4, j = (y * 1024 + x + q * 256) * 4; for (let k = 0; k < 3; k++) o.data[j + k] = D[i + k] * s; o.data[j + 3] = D[i + 3] < 128 ? 0 : 255; } }); // four tones side by side
    c.width = 1024; c.height = 256; g.putImageData(o, 0, 0); uv = Float32Array.from(a.uv, (v, i) => i % 2 ? v : (a.tone[i >> 1] + 0.002 + v * 0.996) / 4); }
  const data = g.getImageData(0, 0, c.width, c.height), tex = texFromCanvas(c); if (a.look || a.tone || a.role === 'bark') { tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; } const r = { ...a, uv, uvLit: a.uv, hasAlpha: !!a.tone, w: c.width, h: c.height, canvas: c, data, tex, te, src: te.data, low }; SKINS.set(key, r); return r; }
const rnd = (a, k = 4) => Array.from(a, v => +v.toFixed(k));
function texFromCanvas(c) { const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
function register(id, rec, canvas) {
  const data = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
  const a = { id, name: rec.name, pos: Float32Array.from(rec.pos), uv: Float32Array.from(rec.uv), idx: Uint32Array.from(rec.idx), w: canvas.width, h: canvas.height, png: rec.png, canvas, data, tex: texFromCanvas(canvas) };
  ASSETS.set(id, a); return a;
}
export async function loadAssets(col) {
  ASSETS.clear();
  for (const [id, rec] of Object.entries(col.assets || {})) { const im = await loadImg(rec.png); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); register(id, rec, c); }
}
// parse a .glb/.gltf (ArrayBuffer) -> [{name, assetIds:[...]}] one entry per top-level object, assets stored in col.assets
export async function importGLB(col, buffer, fileName) {
  const loader = new GLTFLoader(); const gltf = await new Promise((res, rej) => loader.parse(buffer, '', res, rej));
  return importObject(col, gltf.scene, fileName);
}
function imageToCanvas(img) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const ctx = c.getContext('2d');
  if (img.data) { const d = new ImageData(img.width, img.height); const src = img.data; for (let i = 0; i < d.data.length; i++) d.data[i] = src.length === d.data.length ? src[i] : (i % 4 === 3 ? 255 : src[Math.floor(i / 4) * 3 + i % 4]); ctx.putImageData(d, 0, 0); }
  else ctx.drawImage(img, 0, 0); return c; }
// any three.js object (from glTF, OBJ, FBX or Blender) -> mesh assets. UVs are stored in glTF convention (v down); textures loaded with flipY get their v flipped.
export function importObject(col, root, fileName) {
  col.assets = col.assets || {}; const out = []; root.updateMatrixWorld(true);
  let tops = root.children.length ? root.children : [root]; if (tops.length === 1 && !tops[0].isMesh && tops[0].children.length) tops = tops[0].children; // skip a single wrapper node
  for (const top of tops) {
    const ids = [];
    top.traverse((o) => { if (!o.isMesh || o.visible === false) return; const mats = Array.isArray(o.material) ? o.material : [o.material];
      let g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
      const pos = g.attributes.position.array, uv = g.attributes.uv ? Float32Array.from(g.attributes.uv.array) : new Float32Array(g.attributes.position.count * 2);
      const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index.count, materialIndex: 0 }];
      for (const gr of groups) { const m = mats[gr.materialIndex || 0] || mats[0]; const idx = Array.from(g.index.array.slice(gr.start, gr.start + gr.count));
        const img = m && m.map && m.map.image; let c; let uvs = uv;
        if (img && img.width) { c = imageToCanvas(img); if (m.map.flipY) { uvs = Float32Array.from(uv); for (let i = 1; i < uvs.length; i += 2) uvs[i] = 1 - uvs[i]; } }
        else { c = document.createElement('canvas'); c.width = c.height = 4; const ctx = c.getContext('2d'); ctx.fillStyle = '#' + (m && m.color ? m.color.getHexString() : 'cccccc'); ctx.fillRect(0, 0, 4, 4); }
        const id = 'a_' + Math.random().toString(36).slice(2, 10); const rec = { name: (o.name || top.name || fileName), pos: rnd(pos), uv: rnd(uvs, 5), idx, png: c.toDataURL('image/png') };
        col.assets[id] = rec; register(id, rec, c); ids.push(id); } });
    if (ids.length) out.push({ name: (top.name || fileName).replace(/\.[^.]+$/, ''), assetIds: ids });
  }
  return out;
}
export function pruneAssets(col) { const used = new Set(); for (const p of col.pieces) for (const part of p.parts) if (part.shape === 'mesh') used.add(part.p.asset);
  for (const id of Object.keys(col.assets || {})) if (!used.has(id)) { delete col.assets[id]; ASSETS.delete(id); } }
// a mesh asset made inside Whisk (voxelize): rec = { name, pos, uv, idx } in metres, canvas = its texture
export function addAsset(col, name, { pos, uv, idx }, canvas) { col.assets = col.assets || {}; const id = 'a_' + Math.random().toString(36).slice(2, 10);
  const rec = { name, pos: rnd(pos, 5), uv: rnd(uv, 6), idx: Array.from(idx), png: canvas.toDataURL('image/png'), made: 'voxel' }; col.assets[id] = rec; register(id, rec, canvas); return id; }
