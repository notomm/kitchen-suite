// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The scene as one glTF file for Blender, Unreal and Houdini: the node tree with each node's
// meshes, lights and cameras, light-map UVs (UV2), one animation that holds the Diffuser animation
// (sampled per frame, so Godot's easing and cubic curves come out exact), the imported models'
// own clips, and particle systems as mesh caches. Also a manifest of what glTF can't carry.
import { furNodes, exportShells, exportStrands } from '../fur.js';
import { UNREAL_LAYERS, furSlot } from './furexport.js';
import { sceneScatter, hasScatter } from './scatterexport.js';
import * as THREE from 'three';
import { P, node, nodes, currentAnim } from '../doc.js';
import { instantiate, clipsOf } from '../importers.js';
import { contentOf, settleShapes, lightmapTargets, currentLightmap, bakeSettings, forcesNow } from '../viewport.js';
import { isCutter } from '../text3d.js';
import { exportNames, localTRS, evalAt, particleCache, particleCacheMesh, worldMatrix, exportAnim } from './common.js';
import { exportable, glb } from './gltf.js';
import { applyOverrides, TEX_SLOTS, imageBytes, applySpec, newThreeMaterial } from '../pbr.js';
import { liquidFrames } from '../bake.js';
import { frameMesh } from '../liquid.js';
import { softNodes, softFrames, softCacheMesh, clothOn } from '../softbody.js';
export const shaderSlots = new Map();   // node id -> material slot name of its Godot shader (the Unreal export builds those materials)

// the material a liquid gets in glTF (transmission, IOR and volume extensions)
export function liquidMaterial(p) {
  const sm = p.surface_material && P.doc.materials?.[p.surface_material]; if (sm) { const m = applySpec(newThreeMaterial(), sm.spec); m.name = sm.name; return m; }   // library Surface material
  const m = new THREE.MeshPhysicalMaterial({ color: p.color || '#ffffff', transmission: p.transmission ?? 1, ior: p.ior ?? 1.333, roughness: p.roughness ?? 0.02, thickness: 0.5, attenuationColor: new THREE.Color(p.absorption_color || '#ffffff'), attenuationDistance: Math.max(0.01, p.absorption_distance ?? 1), emissive: new THREE.Color(p.emission_color || '#000000'), emissiveIntensity: p.emission_strength || 0 });
  m.name = 'Liquid'; return m;
}
// a liquid as one mesh per frame, shown one at a time by a stepped scale animation (what glTF can do
// with a surface whose topology changes every frame)
export function liquidFrameGroup(name, meta, frames, props, fps) {
  const grp = new THREE.Group(); grp.name = name + '_frames'; const mat = liquidMaterial(props); const tracks = []; const n = frames.length;
  frames.forEach((fr, i) => {
    const m = frameMesh(meta, fr); const g = new THREE.BufferGeometry();
    if (m && m.idx.length) { g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3)); g.setIndex(new THREE.BufferAttribute(m.idx, 1)); }
    else { g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); }
    const mesh = new THREE.Mesh(g, mat); mesh.name = `${name}_f${String(i).padStart(4, '0')}`; mesh.scale.setScalar(i === 0 ? 1 : 0); grp.add(mesh);
    const t = [0], v = [i === 0 ? 1 : 0, i === 0 ? 1 : 0, i === 0 ? 1 : 0];
    if (i > 0) { t.push(i / fps); v.push(1, 1, 1); }
    if (i < n - 1) { t.push((i + 1) / fps); v.push(0, 0, 0); }
    tracks.push(new THREE.VectorKeyframeTrack(`${mesh.uuid}.scale`, t, v, THREE.InterpolateDiscrete));
  });
  return { group: grp, tracks };
}
// frames for Blender: world-space vertices (Y up) and triangles, every frame, in one binary file
export function liquidBin(meta, frames, world) {
  const parts = []; const head = { frames: [] }; const v = new THREE.Vector3();
  for (const fr of frames) {
    const m = frameMesh(meta, fr); if (!m || !m.idx.length) { head.frames.push({ nv: 0, nt: 0 }); continue; }
    const pos = new Float32Array(m.pos.length); for (let i = 0; i < pos.length; i += 3) { v.set(m.pos[i], m.pos[i + 1], m.pos[i + 2]).applyMatrix4(world); pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z; }
    parts.push(pos, m.idx); head.frames.push({ nv: pos.length / 3, nt: m.idx.length / 3 });
  }
  const hj = new TextEncoder().encode(JSON.stringify(head)); const total = 4 + hj.length + parts.reduce((s, p) => s + p.byteLength, 0);
  const out = new Uint8Array(total); new DataView(out.buffer).setUint32(0, hj.length, true); out.set(hj, 4); let o = 4 + hj.length;
  for (const p of parts) { out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), o); o += p.byteLength; }
  return out;
}

const D2R = Math.PI / 180;
// which nodes the Diffuser animation moves
function animatedNodes(anim) { const s = new Set(); for (const t of anim?.tracks || []) if (t.enabled !== false && ['position_3d', 'rotation_3d', 'scale_3d', 'bezier'].includes(t.type) || (t.type === 'value' && t.prop === 'visible')) s.add(t.node); return s; }

export async function buildExportScene({ particlesAsCache = true, liquidsAsFrames = true, report = [], onProgress, furAs = 'ribbons', scatterAs = 'nodes' } = {}) {
  await settleShapes();
  const names = exportNames(); const sc = new THREE.Scene(); sc.name = names.get(P.doc.scene.root);
  const groups = new Map(); const lm = currentLightmap(); const lmT = new Map();
  if (lm) for (const t of lightmapTargets()) if (lm.uvs[t.key]) lmT.set(t.mesh, t.key);
  const { fps, length } = bakeSettings(); const anim = exportAnim(); const frames = Math.max(2, Math.round(length * fps) + 1);
  const manifest = { app: 'Diffuser', name: P.doc.name, fps, frames, length, target: P.doc.target, world: P.doc.world, render: P.doc.render, lights: [], cameras: [], particles: [], gas: [], emissive: [], lightmap: lm ? 'lightmap.exr' : null, animation: anim?.name || null };
  const clips = []; const tracks = []; const liquidBins = []; manifest.liquids = []; manifest.softbodies = [];
  // nodes
  shaderSlots.clear();
  const build = async (id, parent) => {
    const n = node(id); const g = new THREE.Group(); g.name = names.get(id);
    const { pos, rot, scl } = localTRS(n, null);
    g.position.fromArray(pos); g.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R, 'YXZ'); g.scale.fromArray(scl); g.visible = n.visible;
    parent.add(g); groups.set(id, g);
    const c = contentOf(id);
    if (n.type === 'MeshInstance3D' && c && !clothOn(n)) {   // a cloth comes below, as its simulated mesh
      c.traverse((o) => {
        if (!o.isMesh || o.userData.pick || o.userData.glyph || o.userData.helper || o.material?.visible === false) return;
        const m = exportable(o); m.children.length = 0; m.name = g.name + '_mesh'; if (m.material && !Array.isArray(m.material)) { const lk = n.props.material?.link && P.doc.materials?.[n.props.material.link]; m.material.name = lk ? lk.name : (m.material.name || g.name + '_mat'); if (n.props.material?.shader) shaderSlots.set(id, m.material.name); }   // library materials keep their name (Blender, Unreal slots)
        m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale);
        const key = lmT.get(o); if (key) { m.geometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); m.geometry.setAttribute('uv1', new THREE.BufferAttribute(lm.uvs[key], 2)); }
        g.add(m);
        const mat = n.props.material || {}; if (mat.emission && mat.emission !== '#000000') manifest.emissive.push({ name: g.name, color: mat.emission, energy: mat.emission_energy ?? 1 });
      });
    } else if (n.type === 'Instance' && !isCutter(n)) {
      const a = P.doc.assets[n.props.asset];
      if (a) {
        const raw = await instantiate(a, n.props.piece); applyOverrides(raw, n);   // library materials over the file's own
        const obj = exportable(raw); obj.name = g.name + '_model';
        // light-map UVs, matched to the viewport's meshes in the same order
        if (c) { const src = []; c.traverse((o) => { if (o.isMesh) src.push(o); }); const dst = []; obj.traverse((o) => { if (o.isMesh) dst.push(o); });
          dst.forEach((m, i) => { const key = src[i] && lmT.get(src[i]); if (key) { m.geometry = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); if (m.geometry.attributes.position.count * 2 === lm.uvs[key].length) m.geometry.setAttribute('uv1', new THREE.BufferAttribute(lm.uvs[key], 2)); } }); }
        g.add(obj);
        // its own clip, playing from 0 (looped over the export length if it loops)
        const clip = n.props.clip && clipsOf(a.id, n.props.piece).find((x) => x.name === n.props.clip);
        if (clip) {
          const speed = n.props.clip_speed ?? 1; const dur = clip.duration / Math.abs(speed || 1); const loops = n.props.clip_loop !== false ? Math.max(1, Math.ceil(length / Math.max(0.01, dur))) : 1;
          for (const t of clip.tracks) {
            const [nodeName, ...prop] = t.name.split('.'); const target = obj.getObjectByName(nodeName) || (obj.name === nodeName ? obj : null); if (!target) continue;
            const times = [], vals = [];
            for (let l = 0; l < loops; l++) for (let i = 0; i < t.times.length; i++) { const tt = l * dur + t.times[i] / Math.abs(speed || 1); if (tt > length + 1e-4) break; times.push(tt); for (let k = 0; k < t.getValueSize(); k++) vals.push(t.values[i * t.getValueSize() + k]); }
            if (times.length) tracks.push(new t.constructor(`${target.uuid}.${prop.join('.')}`, times, vals));
          }
        }
      }
    } else if (/Light3D$/.test(n.type)) {
      const p = n.props; const L = n.type === 'DirectionalLight3D' ? new THREE.DirectionalLight() : n.type === 'OmniLight3D' ? new THREE.PointLight() : new THREE.SpotLight();
      // AreaLight3D: glTF has no area lights, so the file gets a hemisphere spot; the manifest keeps the rectangle (Blender and Unreal rebuild it)
      const area = n.type === 'AreaLight3D';
      L.name = g.name + '_light'; L.color.set(p.color); L.intensity = p.energy; if (L.isSpotLight) L.angle = Math.min(89, area ? 89 : p.angle) * D2R; if (!L.isDirectionalLight) L.distance = area ? 0 : p.range;
      if (L.target) { L.add(L.target); L.target.position.set(0, 0, -1); L.target.name = g.name + '_target'; }
      g.add(L); manifest.lights.push({ name: g.name, light: L.name, type: n.type, color: p.color, energy: p.energy, range: p.range, angle: p.angle, shadow: !!p.shadow, ...(area ? { area: { width: p.width ?? 1, height: p.height ?? 1 } } : {}) });
    } else if (n.type === 'Camera3D') {
      const p = n.props; const cam = new THREE.PerspectiveCamera(p.fov, P.doc.render.width / P.doc.render.height, p.near, p.far); cam.name = g.name + '_camera'; g.add(cam);
      manifest.cameras.push({ name: g.name, camera: cam.name, fov: p.fov, near: p.near, far: p.far, current: !!p.current, dof: !!p.dof, focus_distance: p.focus_distance, f_stop: p.f_stop });
    } else if (n.type === 'FluidDomain3D') {
      onProgress?.(`Liquid ${n.name}: getting its frames`);
      const lf = await liquidFrames(id);
      if (lf?.frames?.length) {
        const p = n.props; const entry = { name: g.name, node: id, frames: lf.frames.length, fps: lf.fps, baked: lf.baked, density: p.density, viscosity_pas: p.mu, surface_tension_nm: p.sigma, unit_scale: p.unit_scale ?? 1, look: { color: p.color, ior: p.ior, roughness: p.roughness, transmission: p.transmission, absorption_color: p.absorption_color, absorption_distance: p.absorption_distance, emission_color: p.emission_color, emission_strength: p.emission_strength } };
        if (liquidsAsFrames) { const { group, tracks: lt } = liquidFrameGroup(g.name, lf.meta, lf.frames, p, lf.fps); g.add(group); tracks.push(...lt); }
        else { entry.file = `liquid/${g.name}.bin`; liquidBins.push({ path: entry.file, data: liquidBin(lf.meta, lf.frames, worldMatrix(id, evalAt(0, anim))) }); }
        manifest.liquids.push(entry);
        report.push(['bake', n.name, `${lf.frames.length} liquid surface frames${lf.baked ? '' : ' from the live preview (bake it for the smooth surface)'}.`]);
      }
    } else if (n.type === 'GasVolume3D') {
      manifest.gas.push({ name: g.name, node: id, mode: n.props.mode, smoke_color: n.props.smoke_color, smoke_density: n.props.smoke_density, fire_color: n.props.fire_color, fire_intensity: n.props.fire_intensity });
    }
    for (const cid of n.children) if (node(cid)) await build(cid, g);
  };
  for (const cid of node(P.doc.scene.root).children) await build(cid, sc);
  // the Diffuser animation, one key per frame
  const moving = animatedNodes(anim);
  if (anim && moving.size) {
    const T = Array.from({ length: frames }, (_, i) => i / fps);
    const evs = T.map((t) => evalAt(t, anim));
    for (const id of moving) {
      const g = groups.get(id); if (!g) continue; const n = node(id);
      const pv = [], qv = [], sv = []; const q = new THREE.Quaternion();
      for (const ev of evs) { const v = localTRS(n, ev); pv.push(...v.pos); q.setFromEuler(new THREE.Euler(v.rot[0] * D2R, v.rot[1] * D2R, v.rot[2] * D2R, 'YXZ')); qv.push(q.x, q.y, q.z, q.w); sv.push(...(v.visible === false ? [0, 0, 0] : v.scl)); }
      tracks.push(new THREE.VectorKeyframeTrack(`${g.uuid}.position`, T, pv), new THREE.QuaternionKeyframeTrack(`${g.uuid}.quaternion`, T, qv), new THREE.VectorKeyframeTrack(`${g.uuid}.scale`, T, sv));
    }
  }
  // particles: an exact replay baked into a mesh cache (shape keys)
  const parts = Object.values(nodes()).filter((n) => n.type === 'GPUParticles3D');
  for (const n of parts) {
    if (!particlesAsCache) continue;
    onProgress?.(`Particles ${n.name}: baking ${frames} frames`);
    const { att, col } = forcesNow();
    const cache = particleCache(n.id, { fps, length, attractors: att, colliders: col });
    const name = names.get(n.id) + '_cache'; const { mesh, clip } = particleCacheMesh(cache, name);
    sc.add(mesh);   // world space
    for (const t of clip.tracks) tracks.push(new THREE.NumberKeyframeTrack(`${mesh.uuid}.morphTargetInfluences`, t.times, t.values, THREE.InterpolateDiscrete));
    manifest.particles.push({ name, node: n.name, sprite: n.props.draw?.mesh === 'QuadMesh' || !n.props.draw?.mesh ? (n.props.material?.texture || 'soft').replace(/[^\w.-]+/g, '_') : null, sprite_key: n.props.material?.texture || 'soft', count: cache.n, frames: cache.frames.length, blend: n.props.material?.blend, emission: n.props.material?.emission_energy ?? 1, unshaded: n.props.material?.unshaded !== false, ...averageColor(mesh.geometry.getAttribute('color')) });
    report.push(['bake', n.name, `Baked into a mesh cache: ${cache.n} particles × ${cache.frames.length} frames (positions and sizes; colour is each particle's average).`]);
  }
  // cloth and hair (softbody.js): every simulated frame as a morph target (Blender: shape keys), in world space
  for (const n of softNodes()) {
    onProgress?.(`${n.name}: simulating`);
    const e = await softFrames(n.id); if (!e) continue; const kind = e.sim.kind; const name = names.get(n.id) + '_' + kind;
    let mat;
    if (kind === 'cloth') { let src = null; contentOf(n.id)?.traverse((o) => { if (!src && o.isMesh && !o.userData.pick && !o.userData.glyph && !o.userData.helper) src = o; }); mat = src ? exportable(src).material : new THREE.MeshStandardMaterial(); if (mat && !Array.isArray(mat)) { mat.side = THREE.DoubleSide; const lk = n.props.material?.link && P.doc.materials?.[n.props.material.link]; mat.name = lk ? lk.name : name + '_mat'; } }
    else mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(e.sim.p.root_color).lerp(new THREE.Color(e.sim.p.tip_color), 0.5), roughness: 0.55, side: THREE.DoubleSide, name: name + '_mat' });
    const cm = softCacheMesh(e, name, mat); sc.add(cm.mesh);
    tracks.push(new THREE.NumberKeyframeTrack(`${cm.mesh.uuid}.morphTargetInfluences`, cm.times, cm.vals));
    manifest.softbodies.push({ name, node: n.name, kind, frames: e.frames.length, targets: cm.targets, ...(kind === 'hair' ? { strands: e.sim.H.strands, segments: e.sim.H.S, width: e.sim.p.width, root_color: e.sim.p.root_color, tip_color: e.sim.p.tip_color } : { vertices: e.sim.solver.n }) });
    report.push(['bake', n.name, `${kind === 'cloth' ? 'Cloth' : `Hair (${e.sim.H.strands} strands as ribbons)`}: ${e.frames.length} simulated frames as ${cm.targets} morph targets (shape keys in Blender).`]);
  }
  // fur (fur.js): ribbons for whoever can't run its shader, its layers as one mesh for Unreal, nothing where the target grows its own
  if (furAs !== 'none') for (const n of furNodes()) {
    if (!n.visible) continue; onProgress?.(`${n.name}: fur`); const g = furAs === 'shells' ? exportShells(n, contentOf(n.id), UNREAL_LAYERS) : exportStrands(n, contentOf(n.id)); if (!g) continue;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: furAs !== 'shells', roughness: 0.7, side: THREE.DoubleSide, name: furSlot(n) }); const m = new THREE.Mesh(g, mat); m.name = names.get(n.id) + '_fur'; sc.add(m);
    report.push(furAs === 'shells' ? ['convert', `${n.name}: fur`, `${UNREAL_LAYERS} layers in one mesh (${Math.round(g.index.count / 3).toLocaleString('en')} triangles) with a masked material that bends it in the wind. It stands where the object is at the start.`] : ['bake', `${n.name}: fur`, `${g.userData.strands.toLocaleString('en')} strands as ribbons, still, standing where the object is at the start.`]);
  }
  if (hasScatter()) { onProgress?.('Placing the scattered plants'); await sceneScatter(sc, names, manifest, report, scatterAs); }
  // "Show in renders" off: every object the node becomes, by name. The mesh is still in the file (it may be a collider there);
  // the Blender and Unreal scripts hide it from renders and from the game
  manifest.hidden_in_renders = Object.values(nodes()).filter((n) => n.render === false && names.has(n.id)).flatMap((n) => ['', '_mesh', '_model', '_light', '_cache', '_cloth', '_hair', '_fur', '_frames', '_liquid', '_liquid_cache', '_scatter'].map((x) => names.get(n.id) + x));
  for (const n of Object.values(nodes())) if (n.type === 'MeshInstance3D' && n.props.inflate?.enabled) report.push(['bake', n.name, 'Inflated shape: baked into the mesh. Nothing inflates or deflates at run time.']);
  if (tracks.length) clips.push(new THREE.AnimationClip(anim?.name || 'diffuser', length, tracks));
  // PBR materials: their values and maps beside the glTF, for what glTF can't carry (height, AO strength,
  // Unreal materials built from the maps); one entry per material name
  const materialFiles = {}; manifest.materials = []; const seenM = new Set();
  sc.traverse((o) => { for (const m of [].concat(o.material || [])) {
    const sp = m?.userData?.spec; if (!sp || seenM.has(m.name)) continue; seenM.add(m.name);
    const nm = m.name.replace(/[^\w\-]/g, '_'); const tex = {};
    for (const [k] of TEX_SLOTS) { const b = sp[k] && imageBytes(sp[k]); if (b?.bytes) { const f = `materials/${nm}_${k.replace('_texture', '')}.${(b.name.split('.').pop() || 'png').toLowerCase()}`; materialFiles[f] = b.bytes; tex[k] = f; } }
    const values = {}; for (const [k, v] of Object.entries(sp)) if (!TEX_SLOTS.some(([t]) => t === k) && k !== 'name' && k !== 'id') values[k] = v;
    manifest.materials.push({ name: m.name, values, textures: tex });
  } });
  return { scene: sc, clips, manifest, names, liquidBins, materialFiles };
}
/** the middle colour (linear, with alpha) of a particle cache and how far its particles are from it, for programs that don't read vertex colours from a cache */
function averageColor(at) {
  if (!at?.count) return {};
  const color = [0, 0, 0, 0]; let spread = 0;
  for (let i = 0; i < at.count; i++) for (let k = 0; k < 4; k++) color[k] += (k < at.itemSize ? at.getComponent(i, k) : 1) / at.count;
  for (let i = 0; i < at.count; i++) for (let k = 0; k < Math.min(3, at.itemSize); k++) spread = Math.max(spread, Math.abs(at.getComponent(i, k) - color[k]));
  return { color: color.map((v) => +v.toFixed(4)), color_spread: +spread.toFixed(3) };
}
export async function sceneGLB(opts = {}) {
  const r = await buildExportScene(opts);
  const data = await glb(r.scene, { animations: r.clips });
  return { ...r, data };
}
