// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Turning the project's asset files into three.js objects: glTF/GLB, FBX, Whisk .wsk pieces and pictures.
// Every model instance gets an index of its own nodes using Godot's names for them, so animation tracks
// read like Godot's: "Robot/Armature/Skeleton3D:Hips" for a bone, "Robot/Armature/Skeleton3D/Body:smile" for a blend shape.
import * as THREE from '../../vendor/three.module.js';
import { GLTFLoader } from '../../vendor/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from '../../vendor/jsm/loaders/FBXLoader.js';
import * as SkeletonUtils from '../../vendor/jsm/utils/SkeletonUtils.js';
import { BLOBS, P } from '../core/doc.js';
import { buildWskPiece, decodeWsk } from './wsk.js';

const cache = new Map();      // asset id -> Promise<{ scene, clips, pieces? }>
export const clearModelCache = (id) => { if (id) cache.delete(id); else cache.clear(); };
/** Godot's node-name rules: no . : @ / " % */
export const godotName = (s) => String(s || 'Node').replace(/[.:@/"%]/g, '_') || 'Node';
const ab = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

async function parse(id) {
  const a = P.doc.assets[id], bytes = BLOBS.get(id); if (!a || !bytes) throw new Error('missing file for ' + (a?.name || id));
  if (a.kind === 'glb' || a.kind === 'gltf') {
    const gltf = await new Promise((res, rej) => new GLTFLoader().parse(a.kind === 'glb' ? ab(bytes) : new TextDecoder().decode(bytes), '', res, rej));
    return { scene: gltf.scene, clips: gltf.animations || [] };
  }
  if (a.kind === 'fbx') {
    const g = new FBXLoader().parse(ab(bytes), ''); fixUnits(g); return { scene: g, clips: g.animations || [] };
  }
  if (a.kind === 'wsk') { const col = await decodeWsk(bytes); return { col, clips: [] }; }
  throw new Error('not a model: ' + a.name);
}
// FBX files (Mixamo, most DCC tools) are in centimetres: bring them to metres like Godot's importer does
function fixUnits(g) { const b = new THREE.Box3().setFromObject(g), h = b.max.y - b.min.y; if (h > 20) g.scale.multiplyScalar(0.01); }
export function loadAsset(id) { if (!cache.has(id)) cache.set(id, parse(id).catch(e => { cache.delete(id); throw e; })); return cache.get(id); }

/** a new copy of a model asset + its node index. piece = the Whisk piece id for .wsk assets */
export async function instance(id, piece, applied) {
  const src = await loadAsset(id); let root;
  if (src.col) root = await buildWskPiece(src.col, piece);
  else root = SkeletonUtils.clone(src.scene);
  // Apply Transform: a rotation / scale baked into the model (its top nodes), so it is its own front and size from now on
  if (applied) { const M = new THREE.Matrix4().fromArray(applied); for (const c of [...root.children]) c.applyMatrix4(M); }
  root.updateMatrixWorld(true); return { root, index: buildIndex(root), clips: src.clips };
}

/** is this model turned or scaled (so Apply Transform has something to do)? */
export const transformed = (o) => { const q = o.props.quaternion || [0, 0, 0, 1], s = o.props.scale || [1, 1, 1]; return Math.abs(Math.abs(q[3]) - 1) > 1e-6 || s.some(v => Math.abs(v - 1) > 1e-6); };
/**
 * Apply Transform (Blender's Ctrl+A ▸ Rotation & Scale): the model's rotation and scale go into the model itself and its own
 * rotation becomes 0 and scale 1, so it faces and measures that way from now on: the auto-rig, retargeting and exports see
 * it like that. Its position stays. A rigged model cannot apply (its bones were placed in the old space).
 */
export function applyTransform(o) {
  if (o.type !== 'model') throw new Error('Apply Transform works on 3D models');
  if (o.rig3d?.bones?.length) throw new Error(`${o.name} is rigged: remove its auto-rig first (Rig panel), apply, then rig it again`);
  if (!transformed(o)) return false;
  const M = new THREE.Matrix4().compose(new THREE.Vector3(), new THREE.Quaternion(...(o.props.quaternion || [0, 0, 0, 1])), new THREE.Vector3(...(o.props.scale || [1, 1, 1])));
  if (o.applied) M.multiply(new THREE.Matrix4().fromArray(o.applied));
  o.applied = M.toArray().map(v => +v.toFixed(7)); o.props.quaternion = [0, 0, 0, 1]; o.props.scale = [1, 1, 1]; return true;
}
/** turn a model inside itself by 90° steps (Mixamo's rotate buttons): the turn goes into o.applied, so it faces that way for the auto-rig */
export function rotateApplied(o, axis, deg) {
  if (o.rig3d?.bones?.length) throw new Error(`${o.name} is rigged: remove its auto-rig first`);
  const R = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...{ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis]), deg * Math.PI / 180);
  if (o.applied) R.multiply(new THREE.Matrix4().fromArray(o.applied)); o.applied = R.toArray().map(v => Math.abs(v) < 1e-9 ? 0 : +v.toFixed(7));
}
/**
 * The node index of one instance: key (Godot path inside the model) -> { node, kind, rest, label, parent, depth }.
 * kind: 'node' | 'mesh' | 'skeleton' | 'bone'. rest = the node's own position/quaternion/scale when loaded.
 */
export function buildIndex(root) {
  const idx = new Map(), path = new Map(); const bones = new Set(); root.traverse(n => { if (n.isBone) bones.add(n); });
  // one Skeleton3D per armature (the parent of the root bones), as Godot's glTF importer makes it
  const skelOf = new Map();       // armature object -> skeleton key
  const rest = (n) => ({ position: n.position.toArray(), quaternion: n.quaternion.toArray(), scale: n.scale.toArray() });
  const add = (key, e) => { let k = key, i = 2; while (idx.has(k)) k = key + i++; idx.set(k, e); return k; };
  const walk = (n, parentKey, depth) => {
    for (const c of n.children) {
      if (c.isBone && !c.parent.isBone) {
        // a root bone: its parent is the armature; make the Skeleton3D entry once
        const arm = c.parent; let sk = skelOf.get(arm);
        if (!sk) { sk = add((parentKey ? parentKey + '/' : '') + 'Skeleton3D', { node: null, kind: 'skeleton', label: 'Skeleton3D', parent: parentKey || null, depth, rest: null }); skelOf.set(arm, sk); }
        walkBones(c, sk, null, depth + 1); continue;
      }
      if (c.isBone) continue;
      const sk = skelOf.get(n); const base = sk || parentKey;
      const key = add((base ? base + '/' : '') + godotName(c.name || (c.isMesh ? 'Mesh' : 'Node')), { node: c, kind: c.isMesh || c.isSkinnedMesh ? 'mesh' : 'node', label: godotName(c.name || 'Node'), parent: base || null, depth: sk ? depth + 1 : depth, rest: rest(c) });
      path.set(c, key); walk(c, key, (sk ? depth + 1 : depth) + 1);
    }
  };
  const walkBones = (b, skKey, parentBone, depth) => {
    const key = add(skKey + ':' + godotName(b.name || 'Bone'), { node: b, kind: 'bone', label: godotName(b.name || 'Bone'), parent: parentBone || skKey, depth, rest: rest(b), skeleton: skKey });
    path.set(b, key);
    for (const c of b.children) { if (c.isBone) walkBones(c, skKey, key, depth + 1); else { const k = add(skKey + '/' + godotName(c.name || 'Node'), { node: c, kind: c.isMesh ? 'mesh' : 'node', label: godotName(c.name || 'Node'), parent: key, depth: depth + 1, rest: rest(c) }); path.set(c, k); walk(c, k, depth + 2); } }
  };
  // skinned meshes whose bones sit elsewhere in the tree: make sure every bone is found once
  walk(root, '', 0);
  for (const b of bones) if (!path.has(b)) { const k = add('Skeleton3D:' + godotName(b.name), { node: b, kind: 'bone', label: godotName(b.name), parent: null, depth: 0, rest: rest(b), skeleton: 'Skeleton3D' }); path.set(b, k); }
  idx.byNode = path; return idx;
}
/** morph targets of a mesh entry: name -> index */
export function blendShapes(node) { const d = node?.morphTargetDictionary; return d ? Object.keys(d) : []; }

// ---------------------------------------------------------------- pictures (2D)
const texCache = new Map();
export function imageTexture(id) {
  const rev = P.doc.assets[id]?.rev || 0; if (texCache.has(id) && texCache.get(id).rev === rev) return texCache.get(id);
  const bytes = BLOBS.get(id); const a = P.doc.assets[id];
  const p = new Promise((res, rej) => { const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' })); const img = new Image();
    img.onload = () => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; t.userData.w = img.width; t.userData.h = img.height;
      if (a?.meta?.pixel) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; } res(t); URL.revokeObjectURL(url); };
    img.onerror = () => { rej(new Error('cannot read the picture ' + (a?.name || id))); URL.revokeObjectURL(url); }; img.src = url; });
  p.rev = rev; texCache.set(id, p); return p;
}
export const clearTextureCache = () => texCache.clear();
