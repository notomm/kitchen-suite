// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spatula projects (.spat, Kitchen Suite guide §6): 3D characters, their skeletons and animations come in as one
// Instance whose clips are the project's animations. Read-only: Diffuser never writes .spat.
//   - models (glb / gltf / fbx / Whisk pieces) are rebuilt the way Spatula's viewport does it: the file, its Apply Transform
//     matrix, its chosen rest pose or removed skeleton (prepareImported) and its auto-rig with Spatula's own skin weights
//     (applyRig, vendor/spatula/rig3d.js), then the per-node overrides (o.nodes) and the face planes' expressions;
//   - animations are Godot Animations (paths like "Spat/Armature/Skeleton3D:Hips"): each track is sampled with Spatula's
//     own evaluator (easing, cubic, slerp) at the project's frame rate into linear keys, one three.js clip per animation,
//     as Spatula's own Blender / Unreal export does, so the same clips export to Godot, Blender and Unreal;
//   - face planes (swappable pictures) become one plane per expression switched by a "hidden" shape key with step keys,
//     Spatula's glTF approach, so they survive every export.
// 2D puppets and sprites, cameras, Whisk levels, sounds, method calls and the Animation Tree are listed as not imported.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { zipRead, text } from './zip.js';
import { parseWsk, buildWsk } from './wsk.js';
import { buildIndex, godotName } from '../vendor/spatula/models.js';
import { applyRig, prepareImported } from '../vendor/spatula/rig3d.js';
import { evalTrack } from '../vendor/spatula/anim.js';

const ab = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
const TYPES_2D = new Set(['node2d', 'sprite', 'camera2d']);

/** project.json and its asset files */
export async function readSpat(u8) {
  let files; try { files = await zipRead(u8); } catch { throw new Error('This is not a Spatula project (.spat).'); }
  const pj = files.get('project.json'); if (!pj) throw new Error('This is not a Spatula project (.spat).');
  let doc; try { doc = JSON.parse(text(pj)); } catch { throw new Error('The Spatula project is damaged (project.json cannot be read).'); }
  if (doc.format !== 'spatula-project') throw new Error('This is not a Spatula project.');
  doc.objects ||= []; doc.anims ||= []; doc.assets ||= {}; doc.fps ||= 30;
  return { doc, files };
}

/** what the import will bring in and what it leaves out (shown after the import, kept with the asset) */
export function spatSummary(doc) {
  const o3 = doc.objects.filter((o) => o.type === 'model' || o.type === 'node3d');
  const models = doc.objects.filter((o) => o.type === 'model' && o.asset);
  const anims = doc.anims.filter((a) => a.name !== 'RESET' && a.tracks?.length);
  const notes = [];
  const n2 = doc.objects.filter((o) => TYPES_2D.has(o.type)).length; if (n2) notes.push(`${n2} 2D node(s) (sprites and puppets) are not imported: Diffuser is 3D.`);
  const cams = doc.objects.filter((o) => o.type === 'camera3d').length; if (cams) notes.push(`${cams} camera(s) are not imported (add a Camera3D in Diffuser).`);
  const grids = doc.objects.filter((o) => o.type === 'gridmap').length; if (grids) notes.push(`${grids} Whisk level(s) are not imported (import the .wsk itself).`);
  const ev = anims.reduce((s, a) => s + a.tracks.filter((t) => ['method', 'audio', 'animation'].includes(t.type)).length, 0); if (ev) notes.push(`${ev} method, sound or nested-animation track(s) are left out (events have no keyframe equivalent).`);
  if (doc.tree?.states?.length) notes.push('The Animation Tree (state machine) is not imported: each animation is a clip.');
  return { name: doc.name || 'Spatula project', models: models.length, nodes: o3.length, animations: anims.map((a) => a.name), fps: doc.fps, rigged: models.filter((o) => o.rig3d?.bones?.length).length, notes };
}

async function modelInstance(o, doc, files) {
  const a = doc.assets[o.asset]; const bytes = a && files.get(a.file);
  if (!bytes) throw new Error(`the file of "${o.name}" is missing from the .spat`);
  let root;
  if (a.kind === 'glb' || a.kind === 'gltf') {
    const g = await new GLTFLoader().parseAsync(a.kind === 'glb' || bytes[0] === 0x67 ? ab(bytes) : text(bytes), ''); root = SkeletonUtils.clone(g.scene);
  } else if (a.kind === 'fbx') {
    root = new FBXLoader().parse(ab(bytes), ''); const b = new THREE.Box3().setFromObject(root); if (b.max.y - b.min.y > 20) root.scale.multiplyScalar(0.01);   // centimetres, as Spatula reads them
  } else if (a.kind === 'wsk') {
    const kit = await buildWsk(await parseWsk(bytes)); root = (o.piece != null && kit.children.find((c) => c.userData.pieceId === o.piece)) || kit;
    root = SkeletonUtils.clone(root); root.position.set(0, 0, 0);
  } else throw new Error(`"${o.name}" uses a .${a.kind} file`);
  if (o.applied) { const M = new THREE.Matrix4().fromArray(o.applied); for (const c of [...root.children]) c.applyMatrix4(M); }
  root.updateMatrixWorld(true);
  const inst = { root, index: buildIndex(root), clips: [] };
  prepareImported(inst, o);
  if (o.rig3d?.bones?.length) applyRig(inst, o.rig3d);
  return inst;
}

function setTRS(node, v) {
  if (!node || !v) return;
  if (v.position) node.position.fromArray(v.position);
  if (v.quaternion) node.quaternion.fromArray(v.quaternion); else if (v.rotation?.length === 3) node.quaternion.setFromEuler(new THREE.Euler(...v.rotation, 'YXZ'));
  if (v.scale) node.scale.fromArray(v.scale);
  if (v.visible != null) node.visible = v.visible !== false;
}

/** the pictures of the face planes, as glTF textures (flipY off, like the file's own) */
async function texture(bytes, name) {
  const blob = new Blob([bytes], { type: /\.jpe?g$/i.test(name) ? 'image/jpeg' : /\.webp$/i.test(name) ? 'image/webp' : 'image/png' });
  const img = await createImageBitmap(blob, { imageOrientation: 'none' });
  const t = new THREE.Texture(img); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
// one copy of the plane per expression; a "hidden" shape key folds a copy to its centre (Spatula's splitFacePlanes)
async function splitFaces(o, inst, doc, files) {
  const out = [];
  for (const [inner, slot] of Object.entries(o.faces || {})) {
    const node = inst.index.get(inner)?.node; if (!node?.isMesh || Array.isArray(node.material) || !slot.options?.length) continue;
    const rest = o.nodes?.[inner]?.expression ?? slot.options[0].name, planes = new Map();
    for (const opt of slot.options) {
      const a = doc.assets[opt.asset]; const bytes = a && files.get(a.file); if (!bytes) continue;
      const m = opt.name === rest ? node : node.clone(); const g = node.geometry.clone(), pos = g.attributes.position, c = new THREE.Vector3();
      g.computeBoundingBox(); g.boundingBox.getCenter(c); const d = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) { d[i * 3] = c.x - pos.getX(i); d[i * 3 + 1] = c.y - pos.getY(i); d[i * 3 + 2] = c.z - pos.getZ(i); }
      g.morphAttributes = { position: [new THREE.BufferAttribute(d, 3)] }; g.morphTargetsRelative = true; m.geometry = g; m.updateMorphTargets();
      m.morphTargetDictionary = { hidden: 0 }; m.morphTargetInfluences = [opt.name === rest ? 0 : 1];
      m.material = node.material.clone(); m.material.map = await texture(bytes, a.name); m.material.needsUpdate = true;
      if (m !== node) { m.name = `${node.name}_${String(opt.name).replace(/[^\w-]+/g, '_')}`; node.parent.add(m); }
      planes.set(opt.name, m);
    }
    if (planes.size) out.push({ path: o.__path + '/' + inner + ':expression', planes });
  }
  return out;
}

/** the three.js scene of a .spat: one group per 3D object, named and nested like Spatula's tree; clips in userData.clips */
export async function buildSpat(u8) {
  const { doc, files } = await readSpat(u8);
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  const pathOf = (o) => { const p = []; let c = o; while (c) { p.unshift(c.name); c = c.parent ? byId.get(c.parent) : null; } return p.join('/'); };
  const root = new THREE.Group(); root.name = godotName(doc.name || 'Spatula');
  const E = new Map();   // object id -> { o, group, inst }
  const faces = [];
  const problems = [];
  for (const o of doc.objects) {
    if (o.type !== 'model' && o.type !== 'node3d') continue;
    o.__path = pathOf(o);
    const g = new THREE.Group(); g.name = godotName(o.name); setTRS(g, o.props || {}); const e = { o, group: g, inst: null }; E.set(o.id, e);
    if (o.type === 'model' && o.asset) {
      try {
        e.inst = await modelInstance(o, doc, files); g.add(e.inst.root);
        for (const [inner, v] of Object.entries(o.nodes || {})) setTRS(e.inst.index.get(inner)?.node, v);
        faces.push(...await splitFaces(o, e.inst, doc, files));
      } catch (err) { problems.push(`${o.name}: ${err.message}`); }
    }
  }
  for (const e of E.values()) (E.get(e.o.parent)?.group || root).add(e.group);
  if (!E.size) throw new Error('This Spatula project has no 3D models or nodes (Diffuser imports 3D characters, not 2D puppets).');
  // track names bind by node name (instances are cloned, so uuids change): make every name unique and binding-safe
  const seen = new Set();
  root.traverse((n) => { if (n === root) return; let b = String(n.name || (n.isBone ? 'Bone' : 'Node')).replace(/[[\].:/\s]/g, '_'), k = b, i = 2; while (seen.has(k)) k = `${b}_${i++}`; seen.add(k); n.name = k; });
  // resolve a Godot NodePath: the deepest object it names, then the inner node or bone of its model
  const objByPath = new Map([...E.values()].map((e) => [e.o.__path, e]));
  const resolve = (path) => {
    const i = path.indexOf(':'), node = i < 0 ? path : path.slice(0, i), sub = i < 0 ? '' : path.slice(i + 1), segs = node.split('/');
    for (let k = segs.length; k > 0; k--) {
      const e = objByPath.get(segs.slice(0, k).join('/')); if (!e) continue; const inner = segs.slice(k).join('/');
      if (!inner) return { e, entry: null, node: e.group, sub, rest: e.o.props || {} };
      const bone = sub && e.inst?.index.get(inner + ':' + sub); if (bone) return { e, entry: bone, node: bone.node, sub: '', rest: bone.rest || {} };
      const en = e.inst?.index.get(inner); if (en) return { e, entry: en, node: en.node, sub, rest: en.rest || {} };
      return null;
    }
    return null;
  };
  const clips = []; let skipped = 0;
  for (const a of doc.anims) {
    if (a.name === 'RESET' || !a.tracks?.length) continue;
    const L = Math.max(1e-3, +a.length || 1), dt = 1 / Math.max(1, doc.fps), tracks = [];
    const frames = []; for (let t = 0; t < L - 1e-6; t += dt) frames.push(+t.toFixed(6)); frames.push(L);
    const sample = (tr, rest) => {
      const t2 = { ...tr, keys: tr.keys.map((k) => ({ ...k, v: k.v ?? rest })) }; if (t2.keys.some((k) => k.v == null)) return null;
      return frames.map((t) => evalTrack(t2, t, L, a.loop || 'none'));
    };
    for (const tr of a.tracks) {
      if (tr.enabled === false) continue;
      if (faces.some((f) => f.path === tr.path)) continue;
      if (['method', 'audio', 'animation', 'bezier'].includes(tr.type)) { skipped++; continue; }
      const r = resolve(tr.path); if (!r || !r.node) { skipped++; continue; }
      const N = r.node.name;
      const prop = tr.type === 'position_3d' ? 'position' : tr.type === 'rotation_3d' ? 'quaternion' : tr.type === 'scale_3d' ? 'scale' : tr.type === 'value' ? r.sub : null;
      if (tr.type === 'blend_shape') {
        const meshes = []; r.node.traverse((m) => { if (m.isMesh && m.morphTargetDictionary && r.sub in m.morphTargetDictionary) meshes.push(m); });
        const v = sample(tr, 0); if (!v || !meshes.length) { skipped++; continue; }
        for (const m of meshes) tracks.push(new THREE.NumberKeyframeTrack(`${m.name}.morphTargetInfluences[${r.sub}]`, frames, v.map(Number)));
        continue;
      }
      if (prop === 'position' || prop === 'scale') { const v = sample(tr, r.rest[prop]); if (v) tracks.push(new THREE.VectorKeyframeTrack(`${N}.${prop}`, frames, v.flat())); else skipped++; continue; }
      if (prop === 'quaternion') { const v = sample(tr, r.rest.quaternion); if (v) tracks.push(new THREE.QuaternionKeyframeTrack(`${N}.quaternion`, frames, v.flat())); else skipped++; continue; }
      if (prop === 'rotation') {   // Godot Euler radians (YXZ)
        const v = sample(tr, r.rest.rotation || [0, 0, 0]); if (!v) { skipped++; continue; } const q = new THREE.Quaternion(), out = [];
        for (const e of v) { q.setFromEuler(new THREE.Euler(e[0], e[1], e[2], 'YXZ')); out.push(q.x, q.y, q.z, q.w); }
        tracks.push(new THREE.QuaternionKeyframeTrack(`${N}.quaternion`, frames, out)); continue;
      }
      if (prop === 'visible') { const v = sample(tr, true); if (v) tracks.push(new THREE.BooleanKeyframeTrack(`${N}.visible`, frames, v.map(Boolean))); else skipped++; continue; }
      skipped++;
    }
    // expressions: the planes' "hidden" shape keys, stepped
    for (const f of faces) {
      const tr = a.tracks.find((t) => t.enabled !== false && t.path === f.path); if (!tr?.keys?.length) continue;
      const times = [...new Set([0, ...tr.keys.map((k) => Math.min(L, Math.max(0, k.t)))])].sort((x, y) => x - y);
      for (const [name, m] of f.planes) tracks.push(new THREE.NumberKeyframeTrack(`${m.name}.morphTargetInfluences[hidden]`, times, times.map((t) => (evalTrack(tr, t, L, a.loop || 'none') === name ? 0 : 1)), THREE.InterpolateDiscrete));
    }
    if (tracks.length) { const c = new THREE.AnimationClip(a.name, L, tracks); c.userData = { loop: a.loop || 'none', spatula: true }; clips.push(c); }
  }
  root.userData.clips = clips;
  root.userData.spat = { problems, skippedTracks: skipped };
  return root;
}
