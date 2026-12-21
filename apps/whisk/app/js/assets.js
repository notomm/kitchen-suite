// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - imported mesh assets (.glb/.gltf). A 'mesh' part points to an asset: triangles + uv + its own texture.
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/addons/GLTFLoader.js';
import { MESH_SOURCE } from './geom.js';

export const ASSETS = new Map();
MESH_SOURCE.get = (id) => ASSETS.get(id);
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
