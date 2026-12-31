// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Turns stored asset files into three.js objects. Knows nothing about the UI:
// files.js decides what to import, viewport.js decides where it goes.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { P } from './doc.js';
import { buildWsk, parseWsk } from './wsk.js';
import { buildSpat } from './spat.js';

export const MODEL_EXTS = ['glb', 'gltf', 'obj', 'fbx', 'stl', 'ply'];
export const BLENDER_EXTS = ['blend', 'abc', 'dae', '3ds', 'x3d', 'usd', 'usda', 'usdc', 'usdz'];
export const LATER_EXTS = ['vdb', 'bgeo', 'geo', 'bgeo.sc'];

const cache = new Map();       // assetId -> Promise<Object3D template>
export function forgetAsset(id) { cache.delete(id); }

function manager(files, onUrls) {
  const urls = new Map();
  for (const [name, data] of files) urls.set(name.toLowerCase(), URL.createObjectURL(new Blob([data])));
  const m = new THREE.LoadingManager();
  m.setURLModifier((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const base = decodeURIComponent(url).split(/[\\/]/).pop().toLowerCase();
    return urls.get(base) || url;
  });
  onUrls && onUrls(urls);
  return { m, done: () => setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 30000) };
}
const buf = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

async function loadTemplate(asset) {
  const files = P.blobs.get(asset.id);
  if (!files) throw new Error(`The file data of "${asset.name}" is missing from the project.`);
  const main = files.get(asset.main);
  const ext = asset.kind;
  const { m, done } = manager(files);
  try {
    if (ext === 'glb' || ext === 'gltf') {
      const gltf = await new GLTFLoader(m).parseAsync(ext === 'glb' ? buf(main) : new TextDecoder().decode(main), '');
      const root = gltf.scene || gltf.scenes[0];
      root.userData.clips = gltf.animations || [];
      // a .blend's whole timeline (exported by Blender per object) becomes one clip that plays everything together
      const tl = ext === 'glb' && files.get(asset.main.replace(/\.glb$/i, '_timeline.glb'));
      if (tl) {
        try {
          const t = await new GLTFLoader(m).parseAsync(buf(tl), '');
          const tracks = t.animations.flatMap((a) => a.tracks.map((k) => k.clone()));
          if (tracks.length) { const clip = new THREE.AnimationClip('Scene timeline', -1, tracks); clip.userData = { autoplay: true, timeline: true }; root.userData.clips = [clip, ...root.userData.clips]; }
        } catch (e) { console.warn('timeline clip', e); }
      }
      return root;
    }
    if (ext === 'obj') {
      const loader = new OBJLoader(m);
      const mtlName = [...files.keys()].find((n) => n.toLowerCase().endsWith('.mtl'));
      if (mtlName) { const mtl = new MTLLoader(m).parse(new TextDecoder().decode(files.get(mtlName)), ''); mtl.preload(); loader.setMaterials(mtl); }
      return loader.parse(new TextDecoder().decode(main));
    }
    if (ext === 'fbx') { const o = new FBXLoader(m).parse(buf(main), ''); o.userData.clips = o.animations || []; return o; }
    if (ext === 'stl' || ext === 'ply') {
      const g = ext === 'stl' ? new STLLoader().parse(buf(main)) : new PLYLoader().parse(buf(main));
      if (!g.attributes.normal) g.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.8, vertexColors: !!g.attributes.color });
      const grp = new THREE.Group(); grp.add(new THREE.Mesh(g, mat)); return grp;
    }
    if (ext === 'wsk') return await buildWsk(await parseWsk(main));
    if (ext === 'spat') return await buildSpat(main);   // Spatula project: characters + clips (js/spat.js)
    throw new Error(`Diffuser can't read .${ext} files yet.`);
  } finally { done(); }
}

// Clips and import notes are kept beside the objects: Object3D.clone() deep-copies userData
// through JSON, which would break AnimationClips.
const clipStore = new Map();   // assetId|piece -> AnimationClip[]
const reportStore = new Map(); // assetId -> notes about the import
function harvest(asset, tpl) {
  if (tpl.userData.__harvested) return;
  clipStore.set(asset.id + '|', tpl.userData.clips || []); delete tpl.userData.clips;
  if (tpl.userData.report) { reportStore.set(asset.id, tpl.userData.report); delete tpl.userData.report; }
  for (const c of tpl.children) if (c.userData.pieceId != null) { clipStore.set(asset.id + '|' + c.userData.pieceId, c.userData.clips || []); delete c.userData.clips; }
  tpl.userData.__harvested = true;
}
export const clipsOf = (assetId, piece = null) => clipStore.get(assetId + '|' + (piece ?? '')) || [];
export function takeReport(assetId) { const r = reportStore.get(assetId); if (r && !r.__shown) { r.__shown = true; return r; } return null; }

// A fresh object for one scene node (several nodes can share one asset).
export async function instantiate(asset, piece = null) {
  if (!cache.has(asset.id)) cache.set(asset.id, loadTemplate(asset).then((t) => { harvest(asset, t); return t; }).catch((e) => { cache.delete(asset.id); throw e; }));
  const tpl = await cache.get(asset.id);
  let src = tpl;
  if (asset.kind === 'wsk' && piece != null) src = tpl.children.find((c) => c.userData.pieceId === piece) || tpl;
  const o = SkeletonUtils.clone(src);
  o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
  return o;
}
// numbers shown in the Assets panel
export function statsOf(obj) {
  let tris = 0, meshes = 0;
  obj.traverse((o) => { if (o.isMesh) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); } });
  return { meshes, tris: Math.round(tris) };
}
