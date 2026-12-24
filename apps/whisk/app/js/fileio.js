// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - file formats: native .wsk work files, model import (glb/gltf/obj/fbx + Blender formats), multi-format export
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/addons/GLTFLoader.js';
import { OBJLoader } from '../vendor/addons/OBJLoader.js';
import { MTLLoader } from '../vendor/addons/MTLLoader.js';
import { FBXLoader } from '../vendor/addons/FBXLoader.js';
import { TGALoader } from '../vendor/addons/TGALoader.js';
import { GLTFExporter } from '../vendor/addons/GLTFExporter.js';
import { OBJExporter } from '../vendor/addons/OBJExporter.js';
import { exportMesh, safeName, bakeForExport } from './export.js';
import { TEX } from './textures.js';
import { kitOf } from './bake.js';

// ---------------- .wsk (gzip-compressed JSON: the whole collection incl. its textures and imported meshes) ----------------
export const WSK_VERSION = 1;
async function gzip(bytes, dir) { const s = new Blob([bytes]).stream().pipeThrough(dir === 'c' ? new CompressionStream('gzip') : new DecompressionStream('gzip')); return new Uint8Array(await new Response(s).arrayBuffer()); }
// the style kits' textures a project uses travel inside the file, so the other programs of the suite can show them (kits.js drops the copies on opening)
export function withKitTextures(col) { const ids = new Set((col.pieces || []).flatMap(p => p.parts).flatMap(p => [p.mat && p.mat.tex, p.cap]).filter(id => kitOf(id) && TEX[id])); if (!ids.size) return col;
  return { ...col, textures: [...(col.textures || []), ...[...ids].map(id => { const t = TEX[id]; return { id, name: t.name, category: t.category, tile: t.tile, mode: t.mode, png: t.img.toDataURL('image/png'), emisPng: t.emis ? t.emis.toDataURL('image/png') : null }; })] }; }
export async function encodeWsk(col) {
  const c = { ...withKitTextures(col) }; delete c.wskPath;
  const doc = { format: 'whisk', version: WSK_VERSION, app: 'Whisk', saved: new Date().toISOString(), collection: c };
  return gzip(new TextEncoder().encode(JSON.stringify(doc)), 'c');
}
export async function decodeWsk(buf) {
  let b = new Uint8Array(buf); if (b[0] === 0x1f && b[1] === 0x8b) b = await gzip(b, 'd');
  let doc; try { doc = JSON.parse(new TextDecoder().decode(b)); } catch { throw new Error('This is not a Whisk file'); }
  const col = doc && doc.format === 'whisk' ? doc.collection : doc; // plain collection .json works too
  if (!col || !Array.isArray(col.pieces)) throw new Error('This is not a Whisk file');
  if (doc.version > WSK_VERSION) console.warn('file made with a newer Whisk');
  return col;
}

// ---------------- model import ----------------
export const THREE_FORMATS = ['glb', 'gltf', 'obj', 'fbx'];          // read directly
export const BLENDER_FORMATS = ['blend', 'dae', 'stl', 'ply'];      // converted by the user's Blender
const dataBuf = async (url) => (await fetch(url)).arrayBuffer();
const dataText = async (url) => new TextDecoder().decode(await dataBuf(url));
// file = {name, ext, dataURL, extras:{relpath: dataURL}} -> THREE.Object3D with textures loaded
export async function loadModel(file) {
  const ext = (file.ext || file.name.split('.').pop()).toLowerCase(); const extras = file.extras || {};
  const byBase = {}; for (const [k, v] of Object.entries(extras)) { byBase[k.toLowerCase()] = v; byBase[k.split('/').pop().toLowerCase()] = v; }
  const mgr = new THREE.LoadingManager(); let pending = 0;
  mgr.setURLModifier((url) => { if (/^(data|blob):/.test(url)) return url; const clean = decodeURIComponent(url).replace(/\\/g, '/').replace(/^\.\//, '').replace(/^.*app:\/\/whisk\//, '');
    return byBase[clean.toLowerCase()] || byBase[clean.split('/').pop().toLowerCase()] || url; });
  mgr.addHandler(/\.tga$/i, new TGALoader(mgr));
  const done = new Promise((res) => { mgr.onLoad = res; mgr.onError = (u) => console.warn('missing', u); });
  mgr.onStart = () => pending++;
  let root;
  if (ext === 'glb' || ext === 'gltf') { const buf = await dataBuf(file.dataURL); root = (await new Promise((res, rej) => new GLTFLoader(mgr).parse(buf, '', res, rej))).scene; }
  else if (ext === 'obj') {
    const text = await dataText(file.dataURL); const loader = new OBJLoader(mgr); const lib = /^mtllib\s+(.+)$/m.exec(text);
    const mtlURL = lib && (byBase[lib[1].trim().toLowerCase()] || byBase[lib[1].trim().split(/[\\/]/).pop().toLowerCase()]);
    if (mtlURL) { const mats = new MTLLoader(mgr).parse(await dataText(mtlURL), ''); mats.preload(); loader.setMaterials(mats); }
    root = loader.parse(text);
  } else if (ext === 'fbx') { root = new FBXLoader(mgr).parse(await dataBuf(file.dataURL), ''); }
  else throw new Error('Unsupported format .' + ext);
  if (pending) await Promise.race([done, new Promise(r => setTimeout(r, 8000))]);
  await new Promise(r => setTimeout(r, 0));
  // FBX from most tools is in centimetres: bring huge models back to metres
  const box = new THREE.Box3().setFromObject(root); const size = box.getSize(new THREE.Vector3()); const big = Math.max(size.x, size.y, size.z);
  if (ext === 'fbx' && big > 60) { root.scale.multiplyScalar(0.01); root.updateMatrixWorld(true); }
  return root;
}

// ---------------- export ----------------
export const EXPORT_FORMATS = [
  { id: 'glb', label: 'glTF binary (.glb) - Godot, web', ext: 'glb' },
  { id: 'gltf', label: 'glTF text (.gltf, textures embedded)', ext: 'gltf' },
  { id: 'obj', label: 'Wavefront (.obj + .mtl + .png)', ext: 'obj' },
  { id: 'fbx', label: 'FBX (.fbx, textures embedded) - via Blender', ext: 'fbx', blender: true },
  { id: 'blend', label: 'Blender file (.blend) - via Blender', ext: 'blend', blender: true },
  { id: 'unreal', label: 'Unreal Engine 5 (.glb + textures + material script)', ext: 'glb', unreal: true },
];
// bake pieces -> THREE.Scene. spread = lay pieces out on a grid (nice in Blender) instead of all at the origin (MeshLibrary)
export async function buildExportScene(pieces, col, opts, progress = () => {}) {
  const sc = new THREE.Scene(); const used = new Set(); const items = [];
  for (let i = 0; i < pieces.length; i++) { const p = pieces[i]; let nm = safeName(p.name); while (used.has(nm)) nm += '_'; used.add(nm);
    const res = await bakeForExport(p, { ...col.bake, ...(p.bake || {}) }, (f) => progress((i + f) / pieces.length, p.name), opts.target || 'gltf');
    const m = exportMesh(res, nm, { ...opts, mode: (opts.target || 'gltf') === 'gltf' ? 'nodes' : 'single' }); sc.add(m); items.push({ name: nm, mesh: m, res, clip: m.whisk && m.whisk.clip }); }
  sc.whiskClips = items.map(it => it.clip).filter(Boolean);
  if (opts.spread && items.length > 1) { const per = Math.ceil(Math.sqrt(items.length)); let cell = 0;
    for (const it of items) { it.res.geometry.computeBoundingBox(); const s = it.res.geometry.boundingBox.getSize(new THREE.Vector3()); cell = Math.max(cell, s.x, s.z); }
    cell = Math.ceil(cell + 2); items.forEach((it, i) => it.mesh.position.set((i % per) * cell, 0, Math.floor(i / per) * cell)); }
  return { scene: sc, items };
}
const pngBlob = (canvas) => new Promise(r => canvas.toBlob(r, 'image/png'));
// -> [{name, data}] files for one format. blender formats return the GLB + a `blender` mode; main converts it.
export async function exportFiles(scene, items, baseName, format) {
  const n = safeName(baseName); const plug = EXPORT_FORMATS.find(f => f.id === format && f.run);
  if (plug) return plug.run({ scene, items, baseName: n, THREE });
  if (format === 'glb' || format === 'fbx' || format === 'blend') { const glb = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, animations: scene.whiskClips || [] });
    return format === 'glb' ? [{ name: n + '.glb', data: glb }] : [{ name: n + '.' + format, glb, blender: format === 'fbx' ? 'to_fbx' : 'to_blend' }]; }
  if (format === 'gltf') { const json = await new GLTFExporter().parseAsync(scene, { binary: false, onlyVisible: true, embedImages: true, animations: scene.whiskClips || [] }); return [{ name: n + '.gltf', data: JSON.stringify(json) }]; }
  if (format === 'obj') {
    scene.updateMatrixWorld(true); const files = []; let mtl = '# Whisk\n'; let obj = `# Whisk export\nmtllib ${n}.mtl\n`;
    for (const it of items) { const one = new OBJExporter().parse(it.mesh); const mat = it.name + '_mat'; const png = it.name + '.png';
      obj += one.replace(/^o (.*)$/m, (l) => l + '\nusemtl ' + mat) + '\n';
      mtl += `\nnewmtl ${mat}\nKa 1 1 1\nKd 1 1 1\nKs 0 0 0\nillum 1\nmap_Kd ${png}\n`; files.push({ name: png, data: await pngBlob(it.res.atlas) });
      if (it.res.emis) { files.push({ name: it.name + '_emission.png', data: await pngBlob(it.res.emis) }); mtl += `map_Ke ${it.name}_emission.png\nKe 1 1 1\n`; } }
    // OBJExporter numbers every object's vertices globally already (it keeps running offsets inside one parse call) - we parse one mesh at a time, so fix the indices
    return [{ name: n + '.obj', data: fixObjIndices(obj) }, { name: n + '.mtl', data: mtl }, ...files];
  }
  throw new Error('Unknown format ' + format);
}
// one file (set) per piece, each at the origin - reuses the already baked meshes
export async function exportEach(items, format) { const out = [];
  for (const it of items) { const sc = new THREE.Scene(); const m = it.mesh.clone(); m.position.set(0, 0, 0); sc.add(m); if (it.clip) sc.whiskClips = [it.clip]; out.push(...await exportFiles(sc, [{ ...it, mesh: m }], it.name, format)); }
  const seen = new Set(); return out.filter(f => !seen.has(f.name) && seen.add(f.name)); }
// renumber face indices of concatenated per-object OBJ chunks (each chunk starts again at 1)
function fixObjIndices(text) {
  let ov = 0, ot = 0, on = 0, cv = 0, ct = 0, cn = 0; const out = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('o ')) { ov += cv; ot += ct; on += cn; cv = ct = cn = 0; out.push(line); continue; }
    if (line.startsWith('v ')) cv++; else if (line.startsWith('vt ')) ct++; else if (line.startsWith('vn ')) cn++;
    if (line.startsWith('f ')) { out.push('f ' + line.slice(2).trim().split(/\s+/).map(c => c.split('/').map((x, k) => x === '' ? '' : String(+x + [ov, ot, on][k])).join('/')).join(' ')); continue; }
    out.push(line);
  }
  return out.join('\n');
}
