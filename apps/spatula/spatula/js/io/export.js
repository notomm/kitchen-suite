// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Export (File ▸ Export…): the project as files for Godot (first), Blender and Unreal. Reads only the document (P.doc + BLOBS);
// the UI decides where the files go (a folder on disk, or a .zip download in the browser).
//  Godot   <Name>.tscn            the scene: models (instanced .glb), Sprite2D / Node2D, puppets as Polygon2D + Skeleton2D + Bone2D,
//                                 AnimationPlayer (autoplay, the library) and AnimationTree (the state machine, its parameters)
//          animations.tres        AnimationLibrary with every animation, track by track, 1:1 (the same paths, keys, easing, interpolation)
//          animation_tree.tres    AnimationNodeStateMachine (states, BlendSpace1D, transitions, Start)
//          models/*.glb           one per model, no animations inside (Godot's importer names its nodes the way the tracks expect)
//          models/*_bone_map.tres BoneMap for Godot's humanoid retargeting (SkeletonProfileHumanoid) when the model is a humanoid
//          textures/, audio/      the pictures and sounds the scene uses
//  Blender / Unreal  <model>.glb  one per model with every animation baked to linear keys (a clip per animation), then
//                                 .fbx (Unreal) or .blend (Blender) made by the user's own Blender, when it is installed
//  every target      spatula_export.json  the state machine and the humanoid bone map as data (for any engine), README.txt
import * as THREE from '../../vendor/three.module.js';
import { GLTFExporter } from '../../vendor/jsm/exporters/GLTFExporter.js';
import * as SkeletonUtils from '../../vendor/jsm/utils/SkeletonUtils.js';
import { P, BLOBS, objectPath, children, is2D, resolvePath, allTrees, obj, FLAGS3D } from '../core/doc.js';
import { evalTrack, newTrack, setKey } from '../core/anim.js';
import { flatten, camAt, cutList } from '../core/cutscene.js';
import { mergeGeometries } from '../../vendor/jsm/utils/BufferGeometryUtils.js';
import { instance, godotName } from './models.js';
import { decodeWsk } from './wsk.js';
import { applyRig, humanoidMap, prepareImported } from '../rig3d.js';
import { bonePath, SKEL, imageToSkel, M2, worldMats } from '../rig2d.js';
import * as K from '../kits.js';
import { maskFilters, faceFilters, bakeMask, bakeBlend } from '../bodymask.js';
import { expressionsForGodot, materialInfo, bakeRestFaces, splitFacePlanes, clipTracks, hiddenBySwap, faceSlots } from '../faces.js';

export const TARGETS = { godot: 'Godot 4', blender: 'Blender', unreal: 'Unreal Engine 5' };
const enc = new TextEncoder();
const fileName = (s, fb = 'file') => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, '_').replace(/^\.+/, '').slice(0, 80) || fb;
const uniq = (used, n) => { let k = n, i = 2; const dot = n.lastIndexOf('.'); while (used.has(k.toLowerCase())) k = dot > 0 ? n.slice(0, dot) + '_' + i++ + n.slice(dot) : n + '_' + i++; used.add(k.toLowerCase()); return k; };

// ---------------------------------------------------------------- Godot text format (.tscn / .tres)
const num = (n) => { n = Number(n) || 0; const s = String(Number(n.toFixed(6))); return s === '-0' ? '0' : s; };
const str = (s) => JSON.stringify(String(s ?? ''));
const sname = (s) => '&' + str(s);
const npath = (s) => `NodePath(${str(s)})`;
const arr = (a) => Array.from(a || [], num).join(', ');
const COLORISH = /modulate|color/i;
/** a Spatula value -> a Godot Variant literal */
export function gv(v, vt, prop = '') {
  if (vt === 'bool' || typeof v === 'boolean') return v ? 'true' : 'false';
  if (vt === 'int') return String(Math.round(+v || 0));
  if (vt === 'string' || typeof v === 'string') return str(v);
  if (Array.isArray(v)) {
    if (vt === 'vec2' || v.length === 2) return `Vector2(${arr(v)})`;
    if (vt === 'vec3' || v.length === 3) return `Vector3(${arr(v)})`;
    if (vt === 'color' || (v.length === 4 && vt !== 'quat' && COLORISH.test(prop))) return `Color(${arr(v)})`;
    if (v.length === 4) return `Quaternion(${arr(v)})`;
  }
  return num(v);
}
const INTERP = { nearest: 0, linear: 1, cubic: 2, linear_angle: 3, cubic_angle: 4 }, UPDATE = { continuous: 0, discrete: 1, capture: 2 }, LOOP = { none: 0, linear: 1, pingpong: 2 };
const HANDLE = { free: 0, linear: 1, balanced: 2, mirrored: 3 };
const SWITCH = { immediate: 0, sync: 1, at_end: 2 }, ADV = { disabled: 0, enabled: 1, auto: 2 };
// Godot writes a Transform3D's basis row by row (rows[0] = x.x, y.x, z.x), then the origin; three.js keeps columns
const t3 = (m) => { const e = m.elements; return `Transform3D(${arr([e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10], e[12], e[13], e[14]])})`; };
const t2 = (p, r, s = [1, 1]) => { const c = Math.cos(r), n = Math.sin(r); return `Transform2D(${arr([c * s[0], n * s[0], -n * s[1], c * s[1], p[0], p[1]])})`; };
const mat3 = (p) => new THREE.Matrix4().compose(new THREE.Vector3(...(p.position || [0, 0, 0])), new THREE.Quaternion(...(p.quaternion || [0, 0, 0, 1])), new THREE.Vector3(...(p.scale || [1, 1, 1])));

/** a Godot text resource writer: ext resources, sub resources, then the main part */
class GodotText {
  constructor(head) { this.head = head; this.ext = []; this.sub = []; this.n = 0; }
  extRes(type, path) { const f = this.ext.find(e => e.path === path); if (f) return `ExtResource(${str(f.id)})`; const id = `${this.ext.length + 1}_${type.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)}`; this.ext.push({ type, path, id }); return `ExtResource(${str(id)})`; }
  subRes(type, body, prefix = type) { const id = `${prefix}_${++this.n}`; this.sub.push({ type, id, body }); return `SubResource(${str(id)})`; }
  text(main) {
    const steps = this.ext.length + this.sub.length + 1;
    return `[${this.head} load_steps=${steps} format=3]\n\n` + this.ext.map(e => `[ext_resource type=${str(e.type)} path=${str(e.path)} id=${str(e.id)}]\n`).join('') + (this.ext.length ? '\n' : '')
      + this.sub.map(s => `[sub_resource type=${str(s.type)} id=${str(s.id)}]\n${s.body}`).join('\n') + (this.sub.length ? '\n' : '') + main;
  }
}

// ---------------------------------------------------------------- animations -> AnimationLibrary
/** the body of one Animation sub-resource (Godot's own property layout) */
function animationBody(a, ctx, R) {
  const L = [`resource_name = ${str(a.name)}`, `length = ${num(a.length)}`]; if (a.loop && a.loop !== 'none') L.push(`loop_mode = ${LOOP[a.loop] || 0}`); L.push(`step = ${num(a.step || 0.05)}`);
  let i = 0;
  for (const tr0 of a.tracks) {
    const tr = ctx.fold ? ctx.fold(tr0) : tr0; const K = tr.keys || []; const p = `tracks/${i}/`; const out = [];
    out.push(`${p}type = ${str(tr.type)}`, `${p}imported = false`, `${p}enabled = ${tr.enabled !== false}`, `${p}path = ${npath(tr.path)}`);
    if (['value', 'position_3d', 'rotation_3d', 'scale_3d', 'blend_shape'].includes(tr.type)) out.push(`${p}interp = ${INTERP[tr.interp] ?? 1}`, `${p}loop_wrap = ${tr.wrap !== false}`);
    if (['position_3d', 'scale_3d'].includes(tr.type)) out.push(`${p}keys = PackedFloat32Array(${K.map(k => arr([k.t, k.e ?? 1, ...(k.v || [0, 0, 0])])).join(', ')})`);
    else if (tr.type === 'rotation_3d') out.push(`${p}keys = PackedFloat32Array(${K.map(k => arr([k.t, k.e ?? 1, ...(k.v || [0, 0, 0, 1])])).join(', ')})`);
    else if (tr.type === 'blend_shape') out.push(`${p}keys = PackedFloat32Array(${K.map(k => arr([k.t, k.e ?? 1, k.v])).join(', ')})`);
    else if (tr.type === 'value') { const prop = String(tr.path).split(':').slice(1).join(':');
      out.push(`${p}update = ${UPDATE[tr.update] ?? 0}`, `${p}keys = {\n"times": PackedFloat32Array(${arr(K.map(k => k.t))}),\n"transitions": PackedFloat32Array(${arr(K.map(k => k.e ?? 1))}),\n"update": ${UPDATE[tr.update] ?? 0},\n"values": [${K.map(k => tr.vt === 'material' ? ctx.material(k.v, tr.mat) : gv(k.v, tr.vt, prop)).join(', ')}]\n}`); }
    else if (tr.type === 'bezier') out.push(`${p}interp = 1`, `${p}loop_wrap = true`, `${p}keys = {\n"handle_modes": PackedInt32Array(${K.map(k => HANDLE[k.mode] ?? 2).join(', ')}),\n"points": PackedFloat32Array(${K.map(k => arr([k.v, ...(k.in || [-0.25, 0]), ...(k.out || [0.25, 0])])).join(', ')}),\n"times": PackedFloat32Array(${arr(K.map(k => k.t))})\n}`);
    else if (tr.type === 'method') out.push(`${p}interp = 1`, `${p}loop_wrap = true`, `${p}keys = {\n"times": PackedFloat32Array(${arr(K.map(k => k.t))}),\n"transitions": PackedFloat32Array(${K.map(() => 1).join(', ')}),\n"values": [${K.map(k => `{\n"args": [${(k.args || []).map(x => gv(x)).join(', ')}],\n"method": ${sname(k.method || 'method_name')}\n}`).join(', ')}]\n}`);
    else if (tr.type === 'audio') out.push(`${p}interp = 1`, `${p}loop_wrap = true`, `${p}keys = {\n"clips": [${K.map(k => `{\n"end_offset": ${num(k.end || 0)},\n"start_offset": ${num(k.start || 0)},\n"stream": ${ctx.stream(k.stream) || 'null'}\n}`).join(', ')}],\n"times": PackedFloat32Array(${arr(K.map(k => k.t))})\n}`, `${p}use_blend = true`);
    else if (tr.type === 'animation') out.push(`${p}interp = 1`, `${p}loop_wrap = true`, `${p}keys = {\n"clips": PackedStringArray(${K.map(k => str(k.anim || '[stop]')).join(', ')}),\n"times": PackedFloat32Array(${arr(K.map(k => k.t))})\n}`);
    else continue;
    L.push(...out); i++;
  }
  return L.join('\n') + '\n';
}
export function animationLibrary(anims, ctx) {
  const R = new GodotText('gd_resource type="AnimationLibrary"'); ctx = { stream: () => null, texture: () => null, ...ctx }; const stream = ctx.stream; ctx.stream = (id) => { const p = stream(id); return p ? R.extRes('AudioStream', p) : null; };
  // face planes: one StandardMaterial3D per picture (a discrete surface_material_override track switches them)
  const mats = new Map(); ctx.material = (id, m = {}) => { const k = id + JSON.stringify(m); if (mats.has(k)) return mats.get(k); const p = ctx.texture(id);
    const body = [p ? `albedo_texture = ${R.extRes('Texture2D', p)}` : '', m.transparent ? (m.alpha_scissor ? `transparency = 2\nalpha_scissor_threshold = ${num(m.alpha_scissor)}` : 'transparency = 1') : '', m.double ? 'cull_mode = 2' : '', `roughness = ${num(m.roughness ?? 1)}`, m.metallic ? `metallic = ${num(m.metallic)}` : ''].filter(Boolean);
    const r = R.subRes('StandardMaterial3D', body.join('\n') + '\n', 'StandardMaterial3D'); mats.set(k, r); return r; };
  const refs = anims.map(a => [a.name, R.subRes('Animation', animationBody(a, ctx, R), 'Animation')]);
  return R.text(`[resource]\n_data = {\n${refs.map(([n, r]) => `${sname(n)}: ${r}`).join(',\n')}\n}\n`);
}

// ---------------------------------------------------------------- Animation Tree -> AnimationNodeStateMachine
export function stateMachine(tree, anims = [], notes = [], prefix = '', relPath = (p) => p) {   // prefix: the AnimationLibrary's name ('' = the default library); relPath: filter paths as the tree's root node sees them
  const an = (n) => sname(prefix ? prefix + '/' + n : n);
  const R = new GodotText('gd_resource type="AnimationNodeStateMachine"'); const st = (id) => tree.states.find(s => s.id === id); const L = [];
  for (const s of tree.states) {
    let node;
    if (s.type === 'blend1d') { const pts = s.blend.points.filter(p => p.anim); const body = [];
      pts.forEach((p, i) => { const an2 = R.subRes('AnimationNodeAnimation', `animation = ${an(p.anim)}\n`, 'AnimationNodeAnimation'); body.push(`blend_point_${i}/node = ${an2}`, `blend_point_${i}/pos = ${num(p.pos)}`); });
      body.push(`min_space = ${num(s.blend.min)}`, `max_space = ${num(s.blend.max)}`, `value_label = ${str(s.blend.param)}`);
      node = R.subRes('AnimationNodeBlendSpace1D', body.join('\n') + '\n', 'AnimationNodeBlendSpace1D'); }
    else if (s.type === 'mask') { const m = s.mask || {}, animOf = (n) => anims.find(a => a.name === n) || P.doc.anims.find(a => a.name === n), f = m.bone ? maskFilters(tree.owner, s, animOf) : [];
      if (m.bone && !f.length) notes.push(`Body-Mask “${s.name}”: no track of its clips is under “${m.bone || '(no bone)'}”, so it plays the base clip only.`);
      const nb = R.subRes('AnimationNodeAnimation', m.base ? `animation = ${an(m.base)}\n` : '', 'AnimationNodeAnimation'), two = !!(m.bone && m.overlay) || !m.face, no = two ? R.subRes('AnimationNodeAnimation', m.overlay ? `animation = ${an(m.overlay)}\n` : '', 'AnimationNodeAnimation') : null;
      const bl = two ? R.subRes('AnimationNodeBlend2', `filter_enabled = true\nfilters = [${f.map(x => npath(relPath(x))).join(', ')}]\n`, 'AnimationNodeBlend2') : null;
      // the Face layer (mask.face): one more Blend2 on top whose filters are the face tracks
      const fc = m.face ? R.subRes('AnimationNodeAnimation', `animation = ${an(m.face)}\n`, 'AnimationNodeAnimation') : null, ff = fc ? faceFilters(tree.owner, s, animOf) : [], fb = fc ? R.subRes('AnimationNodeBlend2', `filter_enabled = true\nfilters = [${ff.map(x => npath(relPath(x))).join(', ')}]\n`, 'AnimationNodeBlend2') : null;
      const under = two ? '&"Mask"' : '&"Base"', G = [`graph_offset = Vector2(-200, 0)`, `nodes/Base/node = ${nb}`, `nodes/Base/position = Vector2(-160, 40)`];
      if (two) G.push(`nodes/Overlay/node = ${no}`, `nodes/Overlay/position = Vector2(-160, 180)`, `nodes/Mask/node = ${bl}`, `nodes/Mask/position = Vector2(60, 80)`);
      if (fc) G.push(`nodes/Face/node = ${fc}`, `nodes/Face/position = Vector2(60, 240)`, `nodes/FaceMask/node = ${fb}`, `nodes/FaceMask/position = Vector2(260, 120)`);
      G.push(`nodes/output/position = Vector2(460, 80)`, `node_connections = [&"output", 0, ${fc ? '&"FaceMask"' : under}${two ? ', &"Mask", 0, &"Base", &"Mask", 1, &"Overlay"' : ''}${fc ? `, &"FaceMask", 0, ${under}, &"FaceMask", 1, &"Face"` : ''}]`);
      node = R.subRes('AnimationNodeBlendTree', G.join('\n') + '\n', 'AnimationNodeBlendTree'); }
    else node = R.subRes('AnimationNodeAnimation', s.anim ? `animation = ${an(s.anim)}\n` : '', 'AnimationNodeAnimation');
    L.push(`states/${s.name}/node = ${node}`, `states/${s.name}/position = Vector2(${num(s.x + 75)}, ${num(s.y + 23)})`);
  }
  const s0 = st(tree.start); if (s0) L.push(`states/Start/position = Vector2(${num(s0.x - 90)}, ${num(s0.y + 23)})`);
  const tl = [];
  if (s0) tl.push(str('Start'), str(s0.name), R.subRes('AnimationNodeStateMachineTransition', 'advance_mode = 2\n', 'AnimationNodeStateMachineTransition'));
  for (const t of tree.transitions) { const a = st(t.from), b = st(t.to); if (!a || !b) continue;
    const body = [`xfade_time = ${num(t.xfade)}`]; if (SWITCH[t.switch]) body.push(`switch_mode = ${SWITCH[t.switch]}`); if (ADV[t.advance] !== 1) body.push(`advance_mode = ${ADV[t.advance] ?? 1}`);
    if (t.condition) body.push(`advance_condition = ${sname(t.condition)}`); if ((t.priority ?? 1) !== 1) body.push(`priority = ${Math.round(t.priority)}`);
    tl.push(str(a.name), str(b.name), R.subRes('AnimationNodeStateMachineTransition', body.join('\n') + '\n', 'AnimationNodeStateMachineTransition')); }
  L.push(`transitions = [${tl.join(', ')}]`); L.push(`graph_offset = Vector2(-60, -40)`);
  return R.text(`[resource]\n${L.join('\n')}\n`);
}
/** the AnimationTree node's parameters (conditions and blend positions) with their current values */
export function treeParams(tree) {
  const out = []; for (const [k, p] of Object.entries(tree.params || {})) if (p.type === 'bool') out.push([`parameters/conditions/${k}`, p.value ? 'true' : 'false']);
  for (const s of tree.states) if (s.type === 'blend1d') out.push([`parameters/${s.name}/blend_position`, num(tree.params?.[s.blend.param]?.value ?? 0)]);
  for (const s of tree.states) if (s.type === 'mask') { if ((s.mask?.bone && s.mask?.overlay) || !s.mask?.face) out.push([`parameters/${s.name}/Mask/blend_amount`, '1.0']); if (s.mask?.face) out.push([`parameters/${s.name}/FaceMask/blend_amount`, '1.0']); }
  return out;
}
/** the state machine as plain data (spatula_export.json) */
export function treeData(tree) {
  const st = (id) => tree.states.find(s => s.id === id)?.name || null;
  return { start: st(tree.start), parameters: tree.params, easy_mode: tree.easy ? { ...tree.easy, made_by_easy_mode: tree.states.filter(s => s.easy).map(s => s.name) } : null,
    states: tree.states.map(s => s.type === 'mask' ? { name: s.name, type: 'body_mask', base: s.mask?.base || null, overlay: s.mask?.overlay || null, split_bone: s.mask?.bone || null } : s.type === 'blend1d' ? { name: s.name, type: 'blend_space_1d', parameter: s.blend.param, min: s.blend.min, max: s.blend.max, points: s.blend.points.filter(p => p.anim).map(p => ({ animation: p.anim, position: p.pos })) } : { name: s.name, type: 'animation', animation: s.anim }),
    transitions: tree.transitions.map(t => ({ from: st(t.from), to: st(t.to), switch_mode: t.switch, xfade_time: t.xfade, advance_mode: t.advance, condition: t.condition || null, priority: t.priority ?? 1 })) };
}

// ---------------------------------------------------------------- models -> .glb
const GODOT_HUMANOID = { Hips: 'Hips', Spine: 'Spine', Spine1: 'Chest', Spine2: 'UpperChest', Neck: 'Neck', Head: 'Head',
  LeftShoulder: 'LeftShoulder', LeftArm: 'LeftUpperArm', LeftForeArm: 'LeftLowerArm', LeftHand: 'LeftHand', RightShoulder: 'RightShoulder', RightArm: 'RightUpperArm', RightForeArm: 'RightLowerArm', RightHand: 'RightHand',
  LeftUpLeg: 'LeftUpperLeg', LeftLeg: 'LeftLowerLeg', LeftFoot: 'LeftFoot', LeftToeBase: 'LeftToes', RightUpLeg: 'RightUpperLeg', RightLeg: 'RightLowerLeg', RightFoot: 'RightFoot', RightToeBase: 'RightToes' };
const lastSeg = (k) => k.split('/').pop().split(':').pop();
/** a fresh copy of a model with its rig, the copy's nodes renamed to the names Godot's importer gives them (= the track paths) */
async function modelCopy(o) {
  const inst = await instance(o.asset, o.piece, o.applied); prepareImported(inst, o); if (o.rig3d?.bones?.length) applyRig(inst, o.rig3d); if (o.boneMap) inst.index.boneMap = o.boneMap; inst.root.updateMatrixWorld(true);
  const copy = SkeletonUtils.clone(inst.root); const byKey = new Map(), A = [], B = [];
  inst.root.traverse(n => A.push(n)); copy.traverse(n => B.push(n));
  A.forEach((n, i) => { const k = inst.index.byNode.get(n); if (k !== undefined) { B[i].name = lastSeg(k); byKey.set(k, B[i]); } else if (i) B[i].name = godotName(B[i].name); });
  await bakeRestFaces(o, byKey);    // face planes show their own expression
  const faceMats = new Map(Object.keys(o.faces || {}).map(k => [k, materialInfo(byKey.get(k))]));
  return { inst, copy, byKey, faceMats, humanoid: humanoidMap(inst.index) };
}
function glb(scene, animations = []) {
  return new Promise((res, rej) => new GLTFExporter().parse(scene, (r) => res(new Uint8Array(r)), rej, { binary: true, onlyVisible: false, animations, trs: true }));
}
/** the model's own top-level nodes in a scene of their own (the glb root = Godot's instance node), the copy's root transform folded in */
function godotGlbScene(m) {
  const scene = new THREE.Scene(); const R = m.copy.matrix.clone(); const ident = R.equals(new THREE.Matrix4());
  for (const c of [...m.copy.children]) { if (!ident) { c.updateMatrix(); c.matrix.premultiply(R); c.matrix.decompose(c.position, c.quaternion, c.scale); } scene.add(c); }
  // tracks on those top-level nodes need the same fold (FBX models are scaled from centimetres)
  const top = new Set(); for (const [k, n] of m.byKey) if (n.parent === scene) top.add(k);
  return { scene, fold: ident ? null : { R, top } };
}
function foldTrack(tr, fold, objPath) {
  if (!fold || !['position_3d', 'rotation_3d', 'scale_3d'].includes(tr.type) || !tr.path.startsWith(objPath + '/')) return tr;
  const inner = tr.path.slice(objPath.length + 1); if (!fold.top.has(inner)) return tr;
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); fold.R.decompose(p, q, s);
  const keys = tr.keys.map(k => { const v = k.v;
    if (tr.type === 'position_3d') return { ...k, v: new THREE.Vector3(...v).applyMatrix4(fold.R).toArray() };
    if (tr.type === 'rotation_3d') return { ...k, v: q.clone().multiply(new THREE.Quaternion(...v)).toArray() };
    return { ...k, v: [v[0] * s.x, v[1] * s.y, v[2] * s.z] }; });
  return { ...tr, keys };
}
/** every animation of the project baked (one key per frame, linear) onto a model copy: three.js clips for GLTFExporter */
function bakeClips(o, m, wrap, anims, fps, split = []) {
  const base = objectPath(o), clips = [];
  for (const a of anims) {
    const groups = new Map();
    for (const tr of a.tracks) {
      if (!tr.enabled || !['value', 'position_3d', 'rotation_3d', 'scale_3d', 'blend_shape', 'bezier'].includes(tr.type)) continue;
      const r = resolvePath(tr.path); if (r.obj !== o) continue;
      let node, prop, comp = -1, inner = r.inner;
      if (tr.type === 'blend_shape') { node = m.byKey.get(inner); prop = 'blend:' + r.sub; }
      else if (tr.type === 'value' || tr.type === 'bezier') { const [pp, c] = r.sub.split(':'); if (!['position', 'quaternion', 'scale'].includes(pp)) continue; prop = pp; comp = c ? 'xyzw'.indexOf(c) : -1; node = inner ? m.byKey.get(inner) : wrap; }
      else { inner = r.inner + (r.sub ? ':' + r.sub : ''); prop = { position_3d: 'position', rotation_3d: 'quaternion', scale_3d: 'scale' }[tr.type]; node = inner ? m.byKey.get(inner) : wrap; }
      if (!node) continue; const key = node.uuid + '|' + prop; let g = groups.get(key);
      if (!g) groups.set(key, g = { node, prop, list: [] }); g.list.push({ tr, comp });
    }
    const n = Math.max(2, Math.round(a.length * fps) + 1), times = Array.from({ length: n }, (_, i) => Math.min(a.length, i / fps)), tracks = [];
    for (const g of groups.values()) {
      // blend shapes: on the mesh itself, or on each part of a mesh three.js split in pieces (one glTF mesh, several materials)
      if (g.prop.startsWith('blend:')) { const nm = g.prop.slice(6), ms = []; g.node.traverse(x => { if (x.isMesh && x.morphTargetDictionary?.[nm] !== undefined) ms.push(x); }); if (!ms.length) continue;
        const vals = times.map(t => +evalTrack(g.list[0].tr, t, a.length, a.loop) || 0); for (const mm of ms) tracks.push(new THREE.NumberKeyframeTrack(`${mm.uuid}.morphTargetInfluences[${nm}]`, times, vals)); continue; }
      const rest = g.node[g.prop].toArray(), vals = [];
      for (const t of times) { let v = rest.slice(); for (const { tr, comp } of g.list) { const x = evalTrack(tr, t, a.length, a.loop); if (x === null) continue; if (comp >= 0) v[comp] = x; else v = x.slice(); } vals.push(...v); }
      tracks.push(g.prop === 'quaternion' ? new THREE.QuaternionKeyframeTrack(`${g.node.uuid}.quaternion`, times, vals) : new THREE.VectorKeyframeTrack(`${g.node.uuid}.${g.prop}`, times, vals));
    }
    tracks.push(...clipTracks(a, split));
    if (tracks.length) clips.push(new THREE.AnimationClip(a.name, a.length, tracks));
  }
  return clips;
}

/** a path as seen from the node at `base` (its AnimationPlayer / AnimationTree root): '.', '.:prop' or 'child/path' */
const relTo = (base) => (p) => p === base ? '.' : p.startsWith(base + ':') ? '.' + p.slice(base.length) : p.startsWith(base + '/') ? p.slice(base.length + 1) : p;
/**
 * A cutscene for Godot's Cutscene AnimationPlayer: it calls the actors instead of carrying their keys. Its animation tracks
 * become Call Method tracks on each actor's AnimationPlayer (body lane: play(clip, blend)) or FaceAnimationPlayer (face lane);
 * a Camera2D's `current` is Godot's `enabled`; the rest (moves through the scene, sounds, cameras) stays as keys.
 */
function cutsceneForGodot(a, gpath) {
  const out = JSON.parse(JSON.stringify(a)); out.tracks = []; delete out.cutscene; delete out.links;
  const faceOwn = new Set(a.tracks.filter(t => t.type === 'animation' && t.lane === 'face').flatMap(t => t.keys.flatMap(k => (P.doc.anims.find(x => x.name === k.anim)?.tracks || []).map(c => c.type + '|' + c.path))));   // the face clips' controls: the FaceAnimationPlayer drives them
  for (const tr of a.tracks) { if (tr.enabled === false) continue;
    if (tr.type === 'animation') { const o = P.doc.objects.find(x => objectPath(x) === tr.path); if (!o) continue; const m = newTrack('method', gpath(o) + '/' + (tr.lane === 'face' ? 'FaceAnimationPlayer' : 'AnimationPlayer'), null);
      for (const k of [...tr.keys].sort((x, y) => x.t - y.t)) m.keys.push(k.anim === '[stop]' ? { t: k.t, method: 'stop', args: [] } : { t: k.t, method: 'play', args: [k.anim, k.blend > 0 ? k.blend : -1] });
      out.tracks.push(m); continue; }
    if (faceOwn.has(tr.type + '|' + tr.path)) continue;
    const c = JSON.parse(JSON.stringify(tr)), cam = /:current$/.test(c.path) && P.doc.objects.find(x => objectPath(x) === c.path.slice(0, -8)); if (cam?.type === 'camera2d') c.path = c.path.slice(0, -8) + ':enabled';
    out.tracks.push(c); }
  return out;
}
/**
 * The cast: when every cutscene exported names its characters (Director ▸ Actors ▸ in it), the characters left out are not
 * exported (with what hangs on them, their 3D anchors, their clips, and the cutscene keys on them).
 */
function castDoc(doc, cs) {
  if (!cs.length || !cs.every(a => a.cast)) return doc; const keep = new Set(cs.flatMap(a => a.cast)), tops = doc.objects.filter(o => !o.parent);
  const isChar = (o) => o.type === 'model' || ((o.type === 'sprite' || o.type === 'node2d') && (doc.objects.some(c => c.parent === o.id) || doc.anims.some(a => a.owner === o.id)));
  const out = new Set(tops.filter(o => isChar(o) && !keep.has(o.id)).map(o => o.id)); if (!out.size) return doc;
  for (const o of doc.objects) if (out.has(o.id) && o.in3d) { const an = doc.objects.find(x => x.id === o.in3d.anchor); if (an && !doc.objects.some(x => x.in3d?.anchor === an.id && !out.has(x.id))) out.add(an.id); }
  let grow = true; while (grow) { grow = false; for (const o of doc.objects) if (o.parent && out.has(o.parent) && !out.has(o.id)) { out.add(o.id); grow = true; } }
  const names = new Set(tops.filter(o => out.has(o.id)).map(o => o.name)), mine = (p) => names.has(p.split(/[/:]/)[0]);
  return { ...doc, objects: doc.objects.filter(o => !out.has(o.id)), anims: doc.anims.filter(a => !out.has(a.owner)).map(a => a.cutscene ? { ...a, tracks: a.tracks.filter(t => !mine(t.path)) } : a) };
}
// ---------------------------------------------------------------- the export itself
/**
 * Build the files of an export. opt = { target: 'godot'|'blender'|'unreal', name, fps, include: { reset, tree } }.
 * Returns { files: [{ path, data (Uint8Array) }], convert: [{ glb, out, mode }] (made by Blender afterwards), notes: [] }.
 */
export async function buildExport(opt = {}) {
  const target = opt.target || 'godot', fps = opt.fps || P.doc.fps || 30; const origins = [];
  // cutscenes (Director) become plain animations: each actor's clips copied in at their times, camera cuts as current/enabled keys
  const cut0 = opt.cutscene ? P.doc.anims.find(a => a.name === opt.cutscene && a.cutscene) : null;
  const doc = castDoc(P.doc, cut0 ? [cut0] : P.doc.anims.filter(a => a.cutscene)), name = fileName(opt.name || doc.name || 'Spatula', 'Spatula'), cutA = cut0 && doc.anims.find(a => a.name === cut0.name);
  // Godot: each character's clips go to its own AnimationPlayer, cutscenes to a Cutscene player that calls them; other engines: cutscenes flattened
  // (Unreal gets the one cutscene being exported, flattened: its sequence plays it on the actors)
  const anims = doc.anims.filter(a => (opt.reset !== false || a.name !== 'RESET') && (!a.cutscene || (target === 'unreal' && a === cutA))).map(a => a.cutscene ? flatten(a, fps) : a), cuts = target === 'godot' ? doc.anims.filter(a => a.cutscene) : []; const trees = allTrees().filter(t => !t.owner || doc.objects.some(o => o.id === t.owner)), tree = trees[0] || null;   /* (a character left out of the cast takes its tree along) */   // one Animation Tree per character (each owns its own)
  const treeName = (t) => trees.length < 2 ? 'AnimationTree' : 'AnimationTree ' + godotName(obj(t.owner)?.name || 'Project');
  const files = [], notes = [], convert = [], used = new Set(); const add = (path, data) => files.push({ path, data: typeof data === 'string' ? enc.encode(data) : data });
  const models = doc.objects.filter(o => o.type === 'model' && o.asset), modelInfo = [];
  if (faceSlots().length) notes.push('Expressions (swap groups, face planes) ' + EXPRESSIONS[target] + '.');
  const assetFile = new Map(); const assetPath = (id, dir) => { if (assetFile.has(id)) return assetFile.get(id); const a = doc.assets[id], b = BLOBS.get(id); if (!a || !b) return null;
    const ext = (a.file || '').split('.').pop() || 'png'; const p = `${dir}/${uniq(used, fileName(a.name.replace(/\.[^.]+$/, ''), 'asset') + '.' + ext)}`; add(p, b); assetFile.set(id, p); return p; };
  onProgress(opt, 'Models', 0);
  if (target === 'godot') {
    const S = new GodotText('gd_scene'); const nodes = []; const folds = [];
    // 2D actors placed in the 3D scene one by one (o.in3d): each one a Sprite3D under its anchor showing its own SubViewport
    const own3 = new Set(doc.objects.filter(o => !o.parent && is2D(o) && o.in3d && doc.objects.some(x => x.id === o.in3d.anchor)));
    const rootType = !own3.size && (doc.dim === '2d' || (doc.objects.length && doc.objects.every(is2D))) ? 'Node2D' : 'Node3D'; const rootName = godotName(doc.name || 'Scene');
    nodes.push(`[node name=${str(rootName)} type="${rootType}"]\n`);
    const glbOf = new Map(), faceMats = new Map(); let mi = 0; origins.length = 0;
    for (const o of models) { onProgress(opt, `Model ${o.name}`, mi++ / Math.max(1, models.length));
      try { const m = await modelCopy(o); faceMats.set(o.id, m.faceMats); const g = godotGlbScene(m); const p = `models/${uniq(used, fileName(o.name, 'model') + '.glb')}`; add(p, await glb(g.scene)); glbOf.set(o.id, p);
        { const as = doc.assets[o.asset]; if (as?.kind === 'glb' && /\.glb$/i.test(as.name || '') && !o.rig3d && !o.skel && !o.applied && !o.piece && !o.faces && BLOBS.get(o.asset)) origins.push({ path: p, bytes: BLOBS.get(o.asset) }); }   // the file it came from, untouched: an export into its Godot project links to it
        if (g.fold) folds.push({ path: objectPath(o), fold: g.fold });
        const hm = Object.fromEntries(Object.entries(m.humanoid).map(([c, k]) => [c, lastSeg(k)]));
        if (Object.keys(hm).length >= 15) { const bm = new GodotText('gd_resource type="BoneMap"'); const prof = bm.subRes('SkeletonProfileHumanoid', '', 'SkeletonProfileHumanoid');
          add(p.replace(/\.glb$/, '_bone_map.tres'), bm.text(`[resource]\nprofile = ${prof}\n${Object.entries(hm).filter(([c]) => GODOT_HUMANOID[c]).map(([c, b]) => `bone_map/${GODOT_HUMANOID[c]} = ${sname(b)}`).join('\n')}\n`)); }
        modelInfo.push({ name: o.name, path: objectPath(o), file: p, humanoid: hm, bones: [...m.byKey.keys()].filter(k => k.includes(':')).map(lastSeg) }); }
      catch (e) { notes.push(`${o.name}: the model could not be exported (${e.message}); it is an empty Node3D in the scene.`); }
    }
    // the scene tree, parents before children
    const walk = (list, parentPath) => { for (const o of list) { nodes.push(nodeText(o, parentPath, S, glbOf, assetPath, notes, cutA)); walk(children(o.id), parentPath === '.' ? o.name : parentPath + '/' + o.name); } };
    walk(doc.objects.filter(o => !o.parent && !own3.has(o)), '.'); const anims0 = anims.slice();   // (before the 2D-in-3D paths: characters' own libraries are relative to them)
    const pre3 = new Map();
    if (own3.size) { const [cw, ch] = doc.view?.canvas || [1152, 648], VW = Math.round(cw * 2), VH = Math.round(ch * 2), BB = { off: 0, on: 1, y: 2 }, AC = { off: 0, discard: 1, prepass: 2, hash: 3 };
      for (const o of own3) { const f = { ...FLAGS3D, ...o.in3d }, an = objectPath(doc.objects.find(x => x.id === f.anchor)), sp = an + '/' + godotName(o.name + 'Sprite3D'), org = f.origin || [0, 0];
        const vt = S.subRes('ViewportTexture', `resource_local_to_scene = true\nviewport_path = ${npath(sp + '/SubViewport')}\n`, 'ViewportTexture');
        nodes.push([`[node name=${str(godotName(o.name + 'Sprite3D'))} type="Sprite3D" parent=${str(an)}]`, `pixel_size = ${num(f.pixel_size || 0.01)}`, `billboard = ${BB[f.billboard] ?? 0}`, `shaded = ${!!f.shaded}`, `double_sided = ${f.double_sided !== false}`,
          `no_depth_test = ${!!f.no_depth_test}`, `fixed_size = ${!!f.fixed_size}`, `alpha_cut = ${AC[f.alpha_cut] ?? 1}`, `texture_filter = ${f.texture_filter === 'nearest' ? 0 : 1}`, `render_priority = ${Math.round(f.render_priority || 0)}`, `cast_shadow = ${f.cast_shadow ? 1 : 0}`, `texture = ${vt}`].join('\n') + '\n',
          `[node name="SubViewport" type="SubViewport" parent=${str(sp)}]\ntransparent_bg = true\nsize = Vector2i(${VW}, ${VH})\nrender_target_update_mode = 4\n`,
          `[node name="Frame" type="Node2D" parent=${str(sp + '/SubViewport')}]\nposition = Vector2(${num(VW / 2 - org[0])}, ${num(VH / 2 - org[1])})\n`);   // the actor's point "origin" at the middle of the picture = the Sprite3D's origin
        pre3.set(o.name, sp + '/SubViewport/Frame'); walk([o], sp + '/SubViewport/Frame'); }
      const re3 = (p) => { const head = p.split(/[/:]/)[0]; return pre3.has(head) ? pre3.get(head) + '/' + p : p; };
      for (let i = 0; i < anims.length; i++) { anims[i] = JSON.parse(JSON.stringify(anims[i])); for (const tr of anims[i].tracks) tr.path = re3(tr.path); }
      notes.push(`2D actors in the 3D scene (${[...own3].map(o => o.name).join(', ')}): each one is a Sprite3D under its anchor showing a SubViewport with the actor, with its 3D flags (billboard, alpha cut…).`); }
    // Whisk levels (GridMap): one .glb of their pieces each; the GridMap's script turns it into its MeshLibrary when the scene opens
    for (const o of doc.objects.filter(o => o.type === 'gridmap')) { try { const r = await levelGlb(o); const gp = `levels/${uniq(used, fileName(o.name, 'level') + '_pieces.glb')}`; add(gp, r.glb); add('levels/spatula_gridmap.gd', GRIDMAP_GD);
        const par = o.parent ? objectPath(obj(o.parent)) : '.', i = nodes.findIndex(n => n.startsWith(`[node name=${str(o.name)} type="GridMap" parent=${str(par)}]`));
        const txt = `[node name=${str(o.name)} type="GridMap" parent=${str(par)}]
transform = ${t3(mat3(o.props))}
script = ${S.extRes('Script', 'levels/spatula_gridmap.gd')}
pieces = ${S.extRes('PackedScene', gp)}
metadata/whisk_meshlib = ${str(`res://whisk/${String(r.collection).replace(/[^A-Za-z0-9_\-]/g, '_')}.meshlib`)}
cell_size = Vector3(${arr(o.cell || [2, 1, 2])})
cell_center_y = false
data = {
"cells": PackedInt32Array(${gridCells(o, r.index).join(', ')})
}
`;
        if (i >= 0) nodes[i] = txt; else nodes.push(txt); } catch (e) { notes.push(`${o.name}: the level could not be exported (${e.message}).`); } }
    // sounds that come from an actor ("Hero/Voice"): AudioStreamPlayer3D / 2D under that actor
    { const done = new Set(); for (const a of [...anims, ...cuts]) for (const tr of a.tracks) { if (tr.type !== 'audio' || !tr.path.includes('/') || done.has(tr.path)) continue; const cut = tr.path.lastIndexOf('/'), par = tr.path.slice(0, cut), nm = tr.path.slice(cut + 1);
      const gp = (o) => { let t = o; while (t.parent) t = doc.objects.find(x => x.id === t.parent) || { parent: null, name: t.name }; return (pre3.has(t.name) ? pre3.get(t.name) + '/' : '') + objectPath(o); };
      const owner = doc.objects.find(o => gp(o) === par); if (!owner || doc.objects.some(o => gp(o) === tr.path)) continue; done.add(tr.path);
      nodes.push(`[node name=${str(nm)} type="${is2D(owner) ? 'AudioStreamPlayer2D' : 'AudioStreamPlayer3D'}" parent=${str(par)}]
`); } }
    // audio players that tracks name but the scene does not have
    const names = new Set(doc.objects.filter(o => !o.parent).map(o => o.name));
    for (const a of [...anims, ...cuts]) for (const tr of a.tracks) if (tr.type === 'audio' && !tr.path.includes('/') && tr.path && !names.has(tr.path) && tr.path !== '.') { names.add(tr.path); nodes.push(`[node name=${str(tr.path)} type="${rootType === 'Node2D' ? 'AudioStreamPlayer2D' : 'AudioStreamPlayer'}" parent="."]\n`); }
    onProgress(opt, 'Animations', 0.8);
    const fold = (tr) => { for (const f of folds) { const r = foldTrack(tr, f.fold, f.path); if (r !== tr) return r; } return tr; };
    const libOpt = { fold: folds.length ? fold : null, stream: (id) => { const p = assetPath(id, 'audio'); return p ? '../' + p : null; }, texture: (id) => { const p = assetPath(id, 'textures'); return p ? '../' + p : null; } };
    const gpathOf = (o) => { let t = o; while (t.parent) t = doc.objects.find(x => x.id === t.parent) || { parent: null, name: t.name }; return (pre3.has(t.name) ? pre3.get(t.name) + '/' : '') + objectPath(o); };
    // each character: its own AnimationPlayer with its clips (paths from the character), a FaceAnimationPlayer for its face
    // animations (lip-sync, face capture: they play on top of the body clip), and its Animation Tree
    const chars = doc.objects.filter(c => !c.parent && doc.anims.some(a => a.owner === c.id && !a.cutscene && a.name !== 'RESET')), mine = new Set(), withTree = new Set();
    for (const c of chars) { const base = objectPath(c), own = anims0.filter(a => a.owner === c.id && a.name !== 'RESET'); own.forEach(a => mine.add(a.name));
      const ga = flipToScale(expressionsForGodot(own, (o, inner) => faceMats.get(o.id)?.get(inner)), fps).map(a => ({ ...a, tracks: a.tracks.map(folds.length ? fold : (t) => t) })).map(a => K.relativeAnim(a, c) || { ...a, tracks: [] });
      const f = `animations/${uniq(used, fileName(c.name, 'character') + '_animations.tres')}`; add(f, animationLibrary(ga, { ...libOpt, fold: null })); const ref = S.extRes('AnimationLibrary', f), at = gpathOf(c);
      const t = trees.find(x => x.owner === c.id), auto = !t && doc.autoplay && own.some(a => a.name === doc.autoplay) ? `\nautoplay = ${str(doc.autoplay)}` : '';
      nodes.push(`[node name="AnimationPlayer" type="AnimationPlayer" parent=${str(at)}]\nroot_node = NodePath("..")\nlibraries = {\n${sname('')}: ${ref}\n}${auto}\n`);
      if (own.some(a => a.face)) nodes.push(`[node name="FaceAnimationPlayer" type="AnimationPlayer" parent=${str(at)}]\nroot_node = NodePath("..")\nlibraries = {\n${sname('')}: ${ref}\n}\n`);
      if (t) { withTree.add(c.id); const tf = `animations/${uniq(used, fileName(c.name, 'character') + '_animation_tree.tres')}`; add(tf, stateMachine(t, anims0, notes, '', relTo(base)));
        nodes.push(`[node name="AnimationTree" type="AnimationTree" parent=${str(at)}]\ntree_root = ${S.extRes('AnimationNodeStateMachine', tf)}\nanim_player = ${npath('../AnimationPlayer')}\n${treeParams(t).map(([k, v]) => `${k} = ${v}`).join('\n')}\n`); } }
    if (chars.length) notes.push(`Characters (${chars.map(c => c.name).join(', ')}): each has its own AnimationPlayer with its own clips${chars.some(c => doc.anims.some(a => a.owner === c.id && a.face)) ? ', a FaceAnimationPlayer for its face animations (they play over the body clip: lip-sync, face capture)' : ''} and its AnimationTree.`);
    // what belongs to no character (scene animations, RESET) stays on the scene's AnimationPlayer
    const rest = anims.filter(a => !mine.has(a.name)), trees0 = trees.filter(t => !chars.some(c => c.id === t.owner));
    if (rest.some(a => a.name !== 'RESET') || trees0.length) { const lib = animationLibrary(flipToScale(expressionsForGodot(rest, (o, inner) => faceMats.get(o.id)?.get(inner)), fps), libOpt);
      add(`animations/${name}_animations.tres`, lib); const libRef = S.extRes('AnimationLibrary', `animations/${name}_animations.tres`);
      const auto = doc.autoplay && rest.some(a => a.name === doc.autoplay) && !trees0.length ? `\nautoplay = ${str(doc.autoplay)}` : '';
      nodes.push(`[node name="AnimationPlayer" type="AnimationPlayer" parent="."]\nlibraries = {\n${sname('')}: ${libRef}\n}${auto}\n`);
      for (const t of trees0) { const f = `animations/${name}_${trees0.length < 2 ? 'animation_tree' : fileName(treeName(t).replace(/^AnimationTree /, ''), 'tree') + '_tree'}.tres`; add(f, stateMachine(t, anims, notes)); const tr = S.extRes('AnimationNodeStateMachine', f);
        nodes.push(`[node name=${str(treeName(t))} type="AnimationTree" parent="."]\ntree_root = ${tr}\nanim_player = ${npath('../AnimationPlayer')}\n${treeParams(t).map(([k, v]) => `${k} = ${v}`).join('\n')}\n`); } }
    // cutscenes: the Cutscene AnimationPlayer calls the actors' players (their AnimationTree is switched off while it runs: turn
    // it back on when the cutscene ends), moves them through the scene, switches cameras and plays the sounds
    if (cuts.length) { const re3 = (p) => { const head = p.split(/[/:]/)[0]; return pre3.has(head) ? pre3.get(head) + '/' + p : p; };
      const cs = cuts.map(a => { const g = cutsceneForGodot(a, gpathOf); for (const tr of g.tracks) if (tr.type !== 'method') tr.path = re3(tr.path);
        const actors = [...new Set(a.tracks.filter(t => t.type === 'animation').map(t => doc.objects.find(x => objectPath(x) === t.path)).filter(o => o && withTree.has(o.id)))];
        for (const o of actors) { const tr = newTrack('value', gpathOf(o) + '/AnimationTree:active', 'bool', { update: 'discrete' }); setKey(tr, 0, false); g.tracks.unshift(tr); } return g; });
      add(`animations/${name}_cutscenes.tres`, animationLibrary(cs, libOpt)); const cref = S.extRes('AnimationLibrary', `animations/${name}_cutscenes.tres`);
      nodes.push(`[node name="Cutscene" type="AnimationPlayer" parent="."]\nlibraries = {\n${sname('')}: ${cref}\n}${cutA ? `\nautoplay = ${str(cutA.name)}` : ''}\n`);
      notes.push(`Cutscenes (${cuts.map(a => a.name).join(', ')}): the “Cutscene” AnimationPlayer${cutA ? ` (autoplay: ${cutA.name})` : ''} calls play(clip, blend) on each actor's AnimationPlayer / FaceAnimationPlayer, moves the actors, switches the cameras (current) and plays the sounds. It switches the actors' AnimationTree off at its start: set it back on (AnimationTree.active = true) when the cutscene ends.`); }
    add(`${name}.tscn`, S.text(nodes.join('\n')));
    add('README.txt', readme('godot', name, notes));
  } else {
    // Body-Mask states: no file format of these programs holds a blend mask, so each one is also baked into a clip
    const baked = []; for (const t of trees) for (const st of t.states) if (st.type === 'mask' && st.mask?.base && (st.mask?.overlay || st.mask?.face)) { const b = bakeMask(t.owner, st, (n) => doc.anims.find(a => a.name === n), `${st.name} (baked mask)`); if (b) baked.push(b); }
    // blend spaces: the middle of every pair of neighbouring points is baked too ("Locomotion @ 0.50"), and unreal_reconnect.json says which clip(s) each state plays
    const reconnect = [];
    if (opt.bakeTree !== false) for (const t of trees) { const states = [];
      for (const st of t.states) { if (st.type === 'blend1d') { const pts = st.blend.points.filter(p => p.anim).sort((x, y) => x.pos - y.pos), clips = pts.map(p => ({ position: p.pos, clip: p.anim }));
          for (let i = 0; i + 1 < pts.length; i++) { const A = doc.anims.find(a => a.name === pts[i].anim), B = doc.anims.find(a => a.name === pts[i + 1].anim); if (!A || !B) continue; const pos = +((pts[i].pos + pts[i + 1].pos) / 2).toFixed(2), nm = `${st.name} @ ${pos.toFixed(2)}`;
            baked.push(bakeBlend(A, B, 0.5, nm, fps, evalTrack)); clips.push({ position: pos, clip: nm, baked: true }); }
          states.push({ state: st.name, type: 'blend_space_1d', parameter: st.blend.param, clips: clips.sort((x, y) => x.position - y.position) }); }
        else if (st.type === 'mask') states.push({ state: st.name, type: 'body_mask', clip: `${st.name} (baked mask)`, base: st.mask?.base, overlay: st.mask?.overlay, split_bone: st.mask?.bone });
        else states.push({ state: st.name, type: 'animation', clip: st.anim || null }); }
      reconnect.push({ character: obj(t.owner)?.name || doc.name, start: t.states.find(s => s.id === t.start)?.name || null, variables: t.params, states, transitions: treeData(t).transitions }); }
    if (reconnect.length) add('unreal_reconnect.json', JSON.stringify({ format: 'spatula-tree-reconnect', version: 1, note: 'Each state of each Animation Tree and the clip(s) to play in it; blends and masks are baked clips in the exported files.', trees: reconnect }, null, 1));
    if (baked.length) { anims.push(...baked); notes.push(`Animation Tree blends and Body-Masks: ${TARGETS[target]} files cannot hold them, so ${baked.map(b => '“' + b.name + '”').join(', ')} ${baked.length > 1 ? 'are' : 'is'} baked into clips (a mask: the lower clip with the upper clip on the split bone and below; a blend: the two clips half and half); unreal_reconnect.json lists which clip each state plays.${target === 'unreal' ? ' To blend them live, use Layered blend per bone in the Animation Blueprint (see UNREAL_STATE_MACHINE.txt).' : ''}`); }
    if (target === 'unreal' && trees.length) { add('UNREAL_STATE_MACHINE.txt', trees.map(t => unrealPlan(t, obj(t.owner)?.name || doc.name)).join('\n\n')); notes.push('Animation Tree: Unreal Animation Blueprints cannot be written as files, so UNREAL_STATE_MACHINE.txt lists the states, transitions, rules and blends to rebuild it (spatula_export.json has the same as data).'); }
    let mi = 0;
    for (const o of models) { onProgress(opt, `Model ${o.name}`, mi++ / Math.max(1, models.length));
      try { const m = await modelCopy(o); const wrap = new THREE.Group(); wrap.name = godotName(o.name); const p = o.props; wrap.position.fromArray(p.position || [0, 0, 0]); wrap.quaternion.fromArray(p.quaternion || [0, 0, 0, 1]); wrap.scale.fromArray(p.scale || [1, 1, 1]);
        wrap.add(m.copy); m.copy.name = wrap.name + '_model'; const scene = new THREE.Scene(); scene.add(wrap);
        const clips = bakeClips(o, m, wrap, anims, fps, await splitFacePlanes(o, m.byKey)); const f = uniq(used, fileName(o.name, 'model') + '.glb'); add(f, await glb(scene, clips));
        if (opt.fbx !== false) convert.push({ glb: f, out: f.replace(/\.glb$/, target === 'blender' ? '.blend' : '.fbx'), mode: target === 'blender' ? 'to_blend' : 'to_fbx' });
        modelInfo.push({ name: o.name, path: objectPath(o), file: f, humanoid: Object.fromEntries(Object.entries(m.humanoid).map(([c, k]) => [c, lastSeg(k)])), bones: [...m.byKey.keys()].filter(k => k.includes(':')).map(lastSeg), clips: clips.map(c => c.name) }); }
      catch (e) { notes.push(`${o.name}: the model could not be exported (${e.message}).`); }
    }
    if (doc.objects.some(o => o.type === 'sprite' && o.rig?.bones?.length)) notes.push('2D puppets (Polygon2D + Skeleton2D) are a Godot feature: export for Godot to keep them.');
    if (!models.length && !cutA) notes.push('There are no 3D models in this project, so there is nothing to export for ' + TARGETS[target] + '.');
    if (cutA && target === 'unreal') await unrealCutscene({ cutA, flat: anims.find(a => a.name === cutA.name), fps, add, used, assetPath, modelInfo, notes });
    add('README.txt', readme(target, name, notes));
  }
  onProgress(opt, 'Done', 1);
  const slots = faceSlots();
  add('spatula_export.json', JSON.stringify({ format: 'spatula-export', version: 1, app: 'Spatula', target, scene: doc.name, fps, expressions: slots.length ? { slots, written_as: EXPRESSIONS[target] } : null,
    animations: anims.map(a => ({ name: a.name, length: a.length, loop: a.loop, tracks: a.tracks.length })), autoplay: doc.autoplay || null,
    models: modelInfo, animation_tree: tree ? treeData(tree) : null, animation_trees: trees.map(t => ({ character: obj(t.owner)?.name || null, ...treeData(t) })), flips: target === 'godot' ? 'written as negative scale (scale.x / scale.y = -1)' : 'not applicable (2D is exported for Godot only)', humanoid_bone_names: 'Mixamo names (Hips, Spine, Spine1, Spine2, Neck, Head, LeftArm…) -> the bone in each model' }, null, 2));
  return { files, convert, notes, name, origins };
}
/** an Animation Tree as steps for an Unreal Animation Blueprint (Unreal stores them only as .uasset, which no other program can write) */
function unrealPlan(tree, who) {
  const st = (id) => tree.states.find(s => s.id === id), L = [`ANIMATION TREE OF ${who.toUpperCase()} → UNREAL ANIMATION BLUEPRINT`, '',
    'What carries over: states, transitions (rules from bool variables, priorities, blend times), Blend Space 1D, Body-Mask (Layered blend per bone).',
    'What does not: Unreal has no "travel()": call the states from the Event Graph with variables, as below. Sync / At End become "Automatic Rule Based on Sequence Player in State".', '',
    '1. Import the .fbx with its animations (Skeleton: the character\'s). Right-click the skeleton > Create > Anim Blueprint.',
    '2. Variables (My Blueprint > Variables): ' + (Object.entries(tree.params || {}).map(([k, p]) => `${k} (${p.type === 'bool' ? 'Boolean' : 'Float'})`).join(', ') || 'none'),
    '3. AnimGraph > right-click > State Machines > Add New State Machine, connect it to Output Pose, open it. States:'];
  for (const s of tree.states) L.push(`   - ${s.name}${s.id === tree.start ? '  (connect Entry to it)' : ''}: ` + (s.type === 'blend1d' ? `Blend Space 1D on "${s.blend.param}" (${s.blend.min}..${s.blend.max}): ${s.blend.points.filter(p => p.anim).map(p => `${p.anim} @ ${p.pos}`).join(', ')}` : s.type === 'mask' ? `Layered blend per bone: Base Pose = ${s.mask?.base}, Blend Poses 0 = ${s.mask?.overlay}, Layer Setup > Branch Filters > Bone Name = ${s.mask?.bone}, Blend Depth 0 (or play the baked clip "${s.name} (baked mask)")` : `play ${s.anim || '(nothing)'}`));
  L.push('4. Transitions (drag from one state to another), then open each rule:');
  for (const t of tree.transitions) { const a = st(t.from), b = st(t.to); if (!a || !b) continue; L.push(`   - ${a.name} → ${b.name}: ${t.advance === 'disabled' ? 'disabled in Spatula (leave it out)' : t.condition ? `rule = ${t.condition}` : t.switch === 'at_end' ? 'Automatic Rule Based on Sequence Player in State' : t.advance === 'auto' ? 'rule = true' : 'rule = a variable set when your game asks for it (Spatula: travel only)'}; Blend Duration ${t.xfade || 0} s; Priority Order ${t.priority ?? 1}`); }
  return L.join('\n');
}
const EXPRESSIONS = { godot: 'are discrete keys: a swap group switches its children\'s "visible", a face plane switches surface_material_override/0 between one material per picture',
  blender: 'are one copy of the face plane per picture, each with a "hidden" shape key switched by STEP keys (2D swap groups are a Godot feature)',
  unreal: 'are one copy of the face plane per picture, each with a "hidden" morph target switched by STEP keys (import with Morph Targets on; 2D swap groups are a Godot feature)' };
const onProgress = (opt, label, f) => { try { opt.progress?.(label, f); } catch { } };

/** one node of the Godot scene */
function nodeText(o, parent, S, glbOf, assetPath, notes, cutA = null) {
  const p = o.props, L = [];
  // Director: cameras (the one the cutscene starts on is current; its cut track switches them) and Whisk levels (filled in later)
  if (o.type === 'gridmap') return `[node name=${str(o.name)} type="GridMap" parent=${str(parent)}]\n`;
  if (o.type === 'audio') { const par = o.parent && P.doc.objects.find(x => x.id === o.parent); return `[node name=${str(o.name)} type="${!par ? 'AudioStreamPlayer' : is2D(par) ? 'AudioStreamPlayer2D' : 'AudioStreamPlayer3D'}" parent=${str(parent)}]\n`; }   // a sound node (Director)
  if (o.type === 'camera3d' || o.type === 'camera2d') { const first = (cutA && camAt(cutA, 0, o.type)) || P.doc.objects.find(x => x.type === o.type && x.props.current)?.id || P.doc.objects.find(x => x.type === o.type)?.id, on = first === o.id;
    if (o.type === 'camera3d') return [`[node name=${str(o.name)} type="Camera3D" parent=${str(parent)}]`, `transform = ${t3(mat3(p))}`, `fov = ${num(p.fov || 50)}`, `current = ${on}`].join('\n') + '\n';
    return [`[node name=${str(o.name)} type="Camera2D" parent=${str(parent)}]`, `position = Vector2(${arr(p.position || [0, 0])})`, `zoom = Vector2(${arr(p.zoom || [1, 1])})`, `enabled = ${on}`].join('\n') + '\n'; }
  if (o.type === 'model' && glbOf.has(o.id)) { L.push(`[node name=${str(o.name)} parent=${str(parent)} instance=${S.extRes('PackedScene', glbOf.get(o.id))}]`); L.push(`transform = ${t3(mat3(p))}`); if (p.visible === false) L.push('visible = false'); return L.join('\n') + '\n'; }
  if (!is2D(o)) { L.push(`[node name=${str(o.name)} type="Node3D" parent=${str(parent)}]`, `transform = ${t3(mat3(p))}`); if (p.visible === false) L.push('visible = false'); return L.join('\n') + '\n'; }
  const a = o.asset && P.doc.assets[o.asset]; const puppet = o.type === 'sprite' && o.rig?.mesh?.verts?.length && o.rig.bones?.length;
  const type = puppet ? 'Polygon2D' : o.type === 'sprite' && a ? 'Sprite2D' : 'Node2D';
  L.push(`[node name=${str(o.name)} type="${type}" parent=${str(parent)}]`);
  if (p.z_index) L.push(`z_index = ${Math.round(p.z_index)}`); if (p.visible === false || hiddenBySwap(o)) L.push('visible = false');
  if (p.modulate && p.modulate.some(v => v !== 1)) L.push(`modulate = Color(${arr(p.modulate)})`);
  if (a?.meta?.pixel && type !== 'Node2D') L.push('texture_filter = 1');
  L.push(`position = Vector2(${arr(p.position || [0, 0])})`); if (p.rotation) L.push(`rotation = ${num(p.rotation)}`);
  const sc2 = [(p.scale?.[0] ?? 1) * (p.flip_h ? -1 : 1), (p.scale?.[1] ?? 1) * (p.flip_v ? -1 : 1)]; if (sc2[0] !== 1 || sc2[1] !== 1) L.push(`scale = Vector2(${arr(sc2)})`); if (p.skew) L.push(`skew = ${num(p.skew)}`);
  const tex = a && assetPath(o.asset, 'textures');
  if (type === 'Sprite2D') { if (tex) L.push(`texture = ${S.extRes('Texture2D', tex)}`); if (p.centered === false) L.push('centered = false'); if (p.offset && (p.offset[0] || p.offset[1])) L.push(`offset = Vector2(${arr(p.offset)})`); }
  let extra = '';
  if (puppet) {
    const rig = o.rig, m = rig.mesh, n = m.verts.length / 2, [ox, oy] = imageToSkel({ props: { ...p, offset: [0, 0] } }, m.w, m.h); const poly = [], uv = [];
    for (let i = 0; i < n; i++) { poly.push(m.verts[i * 2] + ox, m.verts[i * 2 + 1] + oy); uv.push(m.verts[i * 2], m.verts[i * 2 + 1]); }
    if (tex) L.push(`texture = ${S.extRes('Texture2D', tex)}`); if (p.offset && (p.offset[0] || p.offset[1])) L.push(`offset = Vector2(${arr(p.offset)})`);
    L.push(`skeleton = ${npath(SKEL)}`, `polygon = PackedVector2Array(${arr(poly)})`, `uv = PackedVector2Array(${arr(uv)})`);
    const tris = []; for (let i = 0; i < m.tris.length; i += 3) tris.push(`PackedInt32Array(${m.tris[i]}, ${m.tris[i + 1]}, ${m.tris[i + 2]})`); L.push(`polygons = [${tris.join(', ')}]`);
    // weights: one PackedFloat32Array per bone (Godot's layout), normalised per vertex
    const W = rig.bones.map(() => new Float32Array(n));
    for (let i = 0; i < n; i++) { const ws = rig.weights?.[i] || []; let t = 0; for (let k = 0; k < ws.length; k += 2) t += ws[k + 1]; for (let k = 0; k < ws.length; k += 2) if (W[ws[k]] && t > 0) W[ws[k]][i] = ws[k + 1] / t; }
    L.push(`bones = [${rig.bones.map((b, i) => `${npath(bonePath(rig, b).slice(SKEL.length + 1))}, PackedFloat32Array(${arr(W[i])})`).join(', ')}]`, 'internal_vertex_count = 0');
    const here = parent === '.' ? o.name : parent + '/' + o.name;
    extra = `\n[node name="${SKEL}" type="Skeleton2D" parent=${str(here)}]\n`;
    const kids = (pid) => rig.bones.filter(b => (b.parent || null) === pid);
    const bw = (pid, at) => { for (const b of kids(pid)) { const s = b.scale || [1, 1];
      extra += `\n[node name=${str(b.name)} type="Bone2D" parent=${str(at)}]\nposition = Vector2(${arr(b.position)})\n${b.rotation ? `rotation = ${num(b.rotation)}\n` : ''}${s[0] !== 1 || s[1] !== 1 ? `scale = Vector2(${arr(s)})\n` : ''}rest = ${t2(b.position, b.rotation || 0, s)}\nauto_calculate_length_and_angle = false\nlength = ${num(b.length || 16)}\nbone_angle = 0.0\n`;
      // nodes that follow this bone: a RemoteTransform2D under it pushes its transform to them (their paths stay the same)
      const depth = (at + '/' + b.name).split('/').length - here.split('/').length + 1;
      for (const c of P.doc.objects.filter(c => c.parent === o.id && c.follow === b.name)) { const cp = c.props || {}, cs = cp.scale || [1, 1];
        const M = M2.mul(M2.inv(rest.get(b.id)), M2.trs(cp.position || [0, 0], cp.rotation || 0, [cs[0] * (cp.flip_h ? -1 : 1), cs[1] * (cp.flip_v ? -1 : 1)]));
        const sx = Math.hypot(M[0], M[1]), sy = (M[0] * M[3] - M[1] * M[2]) / (sx || 1);
        extra += `\n[node name=${str('Follow ' + c.name)} type="RemoteTransform2D" parent=${str(at + '/' + b.name)}]\nposition = Vector2(${arr([M[4], M[5]])})\nrotation = ${num(Math.atan2(M[1], M[0]))}\nscale = Vector2(${arr([sx, sy])})\nremote_path = NodePath(${str('../'.repeat(depth) + c.name)})\n`; }
      bw(b.id, at + '/' + b.name); } };
    const rest = worldMats(rig); bw(null, here + '/' + SKEL);
  } else if (o.type === 'sprite' && o.rig?.bones?.length) notes.push(`${o.name}: it has bones but no puppet mesh, so it is a plain Sprite2D.`);
  return L.join('\n') + '\n' + extra;
}

function readme(target, name, notes) {
  const head = { godot: `Spatula export for Godot 4 — ${name}

How to use it
1. Copy this whole folder into your Godot project (anywhere inside res://). Keep the folders together: the scene finds
   its models, textures, sounds and animations by relative paths.
2. Open ${name}.tscn. The AnimationPlayer has every animation in its library (the same tracks, keys, easing and
   interpolation you made in Spatula); the one marked autoplay starts by itself.
3. If you made an Animation Tree, the AnimationTree node plays it: drive it from a script with
     $AnimationTree.set("parameters/conditions/jump", true)
     $AnimationTree.set("parameters/Locomotion/blend_position", speed)
     $AnimationTree.get("parameters/playback").travel("Attack")
   (A tree made in Easy Mode uses the conditions moving / stopped / running / walking, a "speed" blend position, and
   one condition per one-shot: set them from your movement code; they are listed in spatula_export.json.)
4. Sprite flips are written as negative scale (scale.x = -1 for flip_h, scale.y = -1 for flip_v), on every 2D node and
   in every animation, so mirrored animations look exactly as in Spatula, puppets included. To flip from code, do the
   same: scale.x = -1.
5. Humanoid models come with models/<name>_bone_map.tres (Godot's SkeletonProfileHumanoid): in the glb's import
   dock choose Skeleton3D ▸ Retarget ▸ Bone Map and load it, to share animations between characters in Godot.

The models are glTF binaries (.glb); Godot imports them by itself. Their animations live in the AnimationLibrary, not
inside the .glb, so re-exporting from Spatula never fights Godot's importer.`,
  blender: `Spatula export for Blender — ${name}

Each model is a .glb with every animation as its own clip (baked, one key per frame). With Blender installed, Spatula
also writes a .blend next to it: open it, the armature's Actions hold the animations (Action Editor / NLA).
Without Blender: File ▸ Import ▸ glTF 2.0 and pick the .glb, the result is the same.`,
  unreal: `Spatula export for Unreal Engine 5 — ${name}

Each model is a .glb with every animation as its own clip (baked, one key per frame). With Blender installed, Spatula
also makes an .fbx (no leaf bones, every animation a take): drag it into the Content Browser and import it as a
Skeletal Mesh with "Import Animations" on. Without Blender: UE 5.2+ imports the .glb directly (Interchange).
Humanoid characters use Mixamo bone names; spatula_export.json lists which bone is which, for an IK Retargeter.` }[target];
  return head + `\n\nspatula_export.json has the animation list, the state machine (states, transitions, conditions, blend spaces)
and the humanoid bone map as plain data, for any engine or your own tools.` + (notes.length ? '\n\nNotes\n' + notes.map(n => '- ' + n).join('\n') : '') + '\n\nMade with Spatula (Kitchen Suite).\n';
}

// ---------------------------------------------------------------- flips -> negative scale (Godot)
// Godot has flip_h / flip_v only on Sprite2D (not on Polygon2D puppets, not on groups), and a flip there mirrors around the node,
// like a negative scale. So every flip (animated or not) is written as scale.x = -1 / scale.y = -1: mirrored animations look the
// same on every node type, and flips combine with scale animation instead of fighting it.
const isFlip = (sub) => sub === 'flip_h' || sub === 'flip_v';
export function flipToScale(anims, fps = 30) {
  const out = anims.map(a => ({ ...a, tracks: a.tracks.slice() }));
  for (const a of out) {
    const byObj = new Map();
    for (const tr of a.tracks) { const r = resolvePath(tr.path); if (!r.obj || r.inner || !is2D(r.obj)) continue;
      if (tr.type === 'value' && (isFlip(r.sub) || r.sub === 'scale' || r.sub === 'scale:x' || r.sub === 'scale:y')) { let e = byObj.get(r.obj.id); if (!e) byObj.set(r.obj.id, e = { o: r.obj, base: tr.path.slice(0, tr.path.lastIndexOf(':' + r.sub)), list: [] }); e.list.push([r.sub, tr]); } }
    for (const { o, base, list } of byObj.values()) {
      const p = o.props, flips = list.filter(([k]) => isFlip(k)), scales = list.filter(([k]) => !isFlip(k));
      if (!flips.length && !p.flip_h && !p.flip_v) continue;       // no flip at all: nothing to change
      const ev = (k) => { const e = list.find(([x]) => x === k); return e ? (t) => evalTrack(e[1], t, a.length, a.loop) : null; };
      const fh = ev('flip_h'), fv = ev('flip_v'), sc = ev('scale'), sx = ev('scale:x'), sy = ev('scale:y'), s0 = p.scale || [1, 1];
      const at = (t) => { const b = (sc && sc(t)) || s0.slice(); if (sx) b[0] = sx(t) ?? b[0]; if (sy) b[1] = sy(t) ?? b[1];
        const h = fh ? !!fh(t) : !!p.flip_h, v = fv ? !!fv(t) : !!p.flip_v; return [b[0] * (h ? -1 : 1), b[1] * (v ? -1 : 1)].map(x => +x.toFixed(6)); };
      const flipTimes = [...new Set(flips.flatMap(([, tr]) => tr.keys.map(k => k.t)))].sort((x, y) => x - y);
      let keys;
      if (!scales.length) keys = [...new Set([0, ...flipTimes])].sort((x, y) => x - y).map(t => ({ t, v: at(t), e: 1 }));   // flips only: a stepped track
      else { const ts = new Set([0, a.length]); for (let i = 0; i * (1 / fps) < a.length; i++) ts.add(+(i / fps).toFixed(6)); for (const [, tr] of scales) for (const k of tr.keys) ts.add(k.t);
        for (const t of flipTimes) { if (t > 1e-4) ts.add(+(t - 1e-4).toFixed(6)); ts.add(t); }
        keys = [...ts].filter(t => t >= 0 && t <= a.length).sort((x, y) => x - y).map(t => ({ t, v: at(t), e: 1 })); }
      const stepped = !scales.length, track = { id: 'flip_' + o.id, type: 'value', path: base + ':scale', enabled: true, interp: stepped ? 'nearest' : 'linear', update: stepped ? 'discrete' : 'continuous', wrap: true, vt: 'vec2', keys };
      const drop = new Set(list.map(([, tr]) => tr)); a.tracks = a.tracks.filter(tr => !drop.has(tr)); a.tracks.push(track);
    }
  }
  return out;
}

// ---------------------------------------------------------------- granular, deduplicated exports (characters, rig profiles, shared libraries)
// what: 'library' (animation libraries only) | 'character' (one, opt.character) | 'kit' (all characters); withAnims for the last two.
// Characters with the same rig profile and the same bones share ONE animation library: their animations are stored once
// (identical ones merged) and every character's AnimationPlayer (Godot) or skeleton (Unreal) uses that library.
const hashOf = (rel) => JSON.stringify(rel.tracks.map(t => [t.type, t.path, t.interp, t.update, t.keys]));
/** characters grouped by profile + bones (each group = one shared library) */
export function libraryGroups(chars) {
  const groups = [];
  for (const o of chars) { const prof = K.profileOf(o), bones = new Set(K.bonesOf(o));
    const g = groups.find(g => g.profile === prof && [...g.bones].filter(b => bones.has(b)).length >= 0.8 * Math.max(g.bones.size, bones.size));
    if (g) g.members.push(o); else groups.push({ profile: prof, bones, members: [o] }); }
  const count = {}; for (const g of groups) { count[g.profile] = (count[g.profile] || 0) + 1; g.name = count[g.profile] > 1 ? `${g.profile}_${count[g.profile]}` : g.profile; }
  return groups;
}
/** one library per group: animations relative to the character root, identical ones stored once; returns notes too */
function groupLibrary(g, folded, notes) {
  const lib = [], seen = new Map();
  for (const o of g.members) for (const a of folded) { const rel = K.relativeAnim(a, o); if (!rel) continue; const h = hashOf(rel);
    if ([...seen.values()].some(v => v.h === h && v.name === rel.name)) continue;
    let name = rel.name; if (seen.has(name)) { name = `${rel.name}_${o.name}`; notes.push(`“${rel.name}” differs between characters of the ${g.name} library: ${o.name}'s copy is “${name}”.`); }
    seen.set(name, { h, name: rel.name }); lib.push({ ...rel, name }); }
  return lib;
}
export async function buildKitExport(opt = {}) {
  const doc = P.doc, target = opt.target || 'godot', what = opt.what || 'kit', fps = opt.fps || doc.fps || 30, withAnims = what === 'library' || opt.withAnims !== false;
  const files = [], notes = [], convert = [], used = new Set(); const add = (path, data) => files.push({ path, data: typeof data === 'string' ? enc.encode(data) : data });
  let chars = K.characters(); if (what === 'character') { chars = chars.filter(o => o.id === opt.character); if (!chars.length) throw new Error('choose a character'); }
  if (!chars.length) throw new Error('the project has no characters');
  const anims = doc.anims.filter(a => a.name !== 'RESET'); const groups = libraryGroups(what === 'character' ? chars : K.characters()).map(g => ({ ...g, members: g.members.filter(m => chars.includes(m)) })).filter(g => g.members.length);
  const assetFile = new Map(); const assetPath = (id, dir) => { if (assetFile.has(id)) return assetFile.get(id); const a = doc.assets[id], b = BLOBS.get(id); if (!a || !b) return null;
    const ext = (a.file || '').split('.').pop() || 'png'; const p = `${dir}/${uniq(used, fileName(a.name.replace(/\.[^.]+$/, ''), 'asset') + '.' + ext)}`; add(p, b); assetFile.set(id, p); return p; };
  const info = { format: 'spatula-export', version: 2, app: 'Spatula', target, what, withAnimations: withAnims, scene: doc.name, fps, libraries: [], characters: [] };
  if (faceSlots().length) { info.expressions = { slots: faceSlots(), written_as: EXPRESSIONS[target] }; notes.push('Expressions (swap groups, face planes) ' + EXPRESSIONS[target] + '.'); }
  onProgress(opt, 'Characters', 0);
  if (target === 'godot') {
    // models first (their fold decides how root tracks are written), then libraries, then one scene per character
    const glbOf = new Map(), folds = [], faceMats = new Map();
    for (const o of chars.flatMap(c => [c, ...subtreeOf(c)]).filter(o => o.type === 'model' && o.asset)) {
      try { const m = await modelCopy(o); faceMats.set(o.id, m.faceMats); const g = godotGlbScene(m); const p = `models/${uniq(used, fileName(o.name, 'model') + '.glb')}`; if (what !== 'library') add(p, await glb(g.scene)); glbOf.set(o.id, p); if (g.fold) folds.push({ path: objectPath(o), fold: g.fold }); }
      catch (e) { notes.push(`${o.name}: the model could not be exported (${e.message}).`); }
    }
    const fold = (tr) => { for (const f of folds) { const r = foldTrack(tr, f.fold, f.path); if (r !== tr) return r; } return tr; };
    const folded = flipToScale(expressionsForGodot(anims, (o, inner) => faceMats.get(o.id)?.get(inner)), fps).map(a => ({ ...a, tracks: a.tracks.map(fold) }));
    const libOf = new Map();
    if (withAnims) for (const g of groups) { const lib = groupLibrary(g, folded, notes); if (!lib.length) continue; const p = `libraries/${uniq(used, fileName(g.name) + '.tres')}`;
      add(p, animationLibrary(lib, { stream: (id) => { const q = assetPath(id, 'audio'); return q ? '../' + q : null; }, texture: (id) => { const q = assetPath(id, 'textures'); return q ? '../' + q : null; } })); for (const m of g.members) libOf.set(m.id, { path: p, name: g.name });
      info.libraries.push({ name: g.name, profile: g.profile, file: p, animations: lib.map(a => a.name), characters: g.members.map(m => m.name) }); }
    if (what !== 'library') for (const c of chars) {
      const S = new GodotText('gd_scene'), nodes = []; const rel = (p) => '../' + p; const glbRel = new Map([...glbOf].map(([k, v]) => [k, rel(v)]));
      const rootText = nodeText(c, '.', S, glbRel, (id, dir) => { const q = assetPath(id, dir); return q ? rel(q) : null; }, notes)
        .replace(/ parent="\."/, '').replace(new RegExp(`parent="${escRe(c.name)}"`, 'g'), 'parent="."').replace(new RegExp(`parent="${escRe(c.name)}/`, 'g'), 'parent="');
      nodes.push(rootText);
      const walk = (list, parentPath) => { for (const o of list) { nodes.push(nodeText(o, parentPath, S, glbRel, (id, dir) => { const q = assetPath(id, dir); return q ? rel(q) : null; }, notes)); walk(children(o.id), parentPath === '.' ? o.name : parentPath + '/' + o.name); } };
      walk(children(c.id), '.');
      const L = libOf.get(c.id); if (L) nodes.push(`[node name="AnimationPlayer" type="AnimationPlayer" parent="."]\nroot_node = NodePath("..")\nlibraries = {\n${sname(L.name)}: ${S.extRes('AnimationLibrary', rel(L.path))}\n}\n`);
      // the character's own Animation Tree comes along (its states play from the shared library)
      const ct = L && allTrees().find(t => t.owner === c.id); if (ct) { const f = `characters/${uniq(used, fileName(c.name, 'character') + '_tree.tres')}`; add(f, stateMachine(ct, anims, notes, L.name, relTo(objectPath(c))));
        nodes.push(`[node name="AnimationTree" type="AnimationTree" parent="."]\ntree_root = ${S.extRes('AnimationNodeStateMachine', rel(f))}\nanim_player = NodePath("../AnimationPlayer")\n${treeParams(ct).map(([k, v]) => `${k} = ${v}`).join('\n')}\n`); }
      const p = `characters/${uniq(used, fileName(c.name, 'character') + '.tscn')}`; add(p, S.text(nodes.join('\n')));
      info.characters.push({ name: c.name, profile: K.profileOf(c), scene: p, model: glbOf.get(c.id) || null, library: L?.name || null, bones: K.bonesOf(c) });
    }
  } else {
    let i = 0;
    for (const c of chars) { onProgress(opt, `Model ${c.name}`, i++ / chars.length);
      if (c.type !== 'model' || !c.asset) { notes.push(`${c.name} is not a 3D model: only Godot gets 2D characters.`); continue; }
      const own = what === 'character' && withAnims ? anims : [];
      try { const m = await modelCopy(c); const wrap = wrapOf(c, m); const scene = new THREE.Scene(); scene.add(wrap); const clips = bakeClips(c, m, wrap, own, fps, await splitFacePlanes(c, m.byKey));
        if (what !== 'library') { const f = uniq(used, fileName(c.name, 'model') + '.glb'); add(f, await glb(scene, clips)); if (opt.fbx !== false) convert.push({ glb: f, out: f.replace(/\.glb$/, target === 'blender' ? '.blend' : '.fbx'), mode: target === 'blender' ? 'to_blend' : 'to_fbx' });
          info.characters.push({ name: c.name, profile: K.profileOf(c), file: f, clips: clips.map(x => x.name), humanoid: Object.fromEntries(Object.entries(m.humanoid).map(([k, v]) => [k, lastSeg(v)])) }); } }
      catch (e) { notes.push(`${c.name}: the model could not be exported (${e.message}).`); }
    }
    // shared animations: one file per library group, on the group's first character (Unreal: import it onto that skeleton)
    if (withAnims && what !== 'character') for (const g of groups) { const rep = g.members.find(o => o.type === 'model' && o.asset); if (!rep) continue;
      const lib = groupLibrary(g, anims, notes); if (!lib.length) continue;
      try { const m = await modelCopy(rep); const wrap = wrapOf(rep, m); const scene = new THREE.Scene(); scene.add(wrap); const clips = bakeClips(rep, m, wrap, lib.map(a => K.absoluteAnim(a, rep)), fps, await splitFacePlanes(rep, m.byKey));
        const f = uniq(used, fileName(g.name) + '_animations.glb'); add(f, await glb(scene, clips)); if (opt.fbx !== false) convert.push({ glb: f, out: f.replace(/\.glb$/, target === 'blender' ? '.blend' : '.fbx'), mode: target === 'blender' ? 'to_blend' : 'to_fbx' });
        info.libraries.push({ name: g.name, profile: g.profile, file: f, skeletonFrom: rep.name, animations: clips.map(x => x.name), characters: g.members.map(o => o.name) }); }
      catch (e) { notes.push(`${g.name} library: ${e.message}`); } }
  }
  add('README.txt', kitReadme(target, what, withAnims, info, notes)); add('spatula_export.json', JSON.stringify(info, null, 2)); onProgress(opt, 'Done', 1);
  return { files, convert, notes, name: fileName(doc.name || 'Spatula') };
}
const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const subtreeOf = (o) => children(o.id).flatMap(c => [c, ...subtreeOf(c)]);
function wrapOf(o, m) { const wrap = new THREE.Group(); wrap.name = godotName(o.name); const p = o.props; wrap.position.fromArray(p.position || [0, 0, 0]); wrap.quaternion.fromArray(p.quaternion || [0, 0, 0, 1]); wrap.scale.fromArray(p.scale || [1, 1, 1]); wrap.add(m.copy); m.copy.name = wrap.name + '_model'; return wrap; }
function kitReadme(target, what, withAnims, info, notes) {
  const libs = info.libraries.map(l => `  ${l.name} (${l.profile}): ${l.animations.length} animation${l.animations.length === 1 ? '' : 's'}, used by ${l.characters.join(', ')}`).join('\n');
  const head = target === 'godot'
    ? `Spatula export for Godot 4 — ${what === 'library' ? 'animation libraries' : what === 'character' ? 'one character' : 'all characters'}${what !== 'library' ? (withAnims ? ' with animations' : ', characters and rigs only') : ''}

characters/<name>.tscn   one scene per character (drag it into a level). With animations, it has an AnimationPlayer whose
                         library is shared: play "Humanoid/Walk" (library name / animation name).
libraries/<profile>.tres one AnimationLibrary per rig profile, with every animation once. Characters with the same
                         profile and bones all use the same file, so nothing is duplicated. Paths are relative to the
                         character's root, so a library works on any character built the same way.
models/, textures/       what the scenes use. Copy the whole folder into your Godot project.`
    : `Spatula export for ${target === 'unreal' ? 'Unreal Engine 5' : 'Blender'} — ${what}

<character>.glb / .fbx   each character with its rig${what === 'character' && withAnims ? ' and its animations' : ''}.
<profile>_animations     the animations of every character with that rig profile, once, on the first character's
                         skeleton.${target === 'unreal' ? ' Import the characters first (one Skeleton asset per profile: when importing the\n                         others, pick the same Skeleton), then import this file onto that Skeleton.' : ''}`;
  return head + (libs ? `\n\nLibraries\n${libs}` : '') + `\n\nspatula_export.json lists the characters, their rig profiles and which library each one uses.` + (notes.length ? '\n\nNotes\n' + notes.map(n => '- ' + n).join('\n') : '') + '\n\nMade with Spatula (Kitchen Suite).\n';
}

// ---------------------------------------------------------------- Whisk levels → Godot GridMap
/** the collection's pieces, one merged mesh each, in one .glb, in Whisk's MeshLibrary order (the pieces that have parts, as in
 *  the collection: Whisk's level.js gridMapCells), so a .meshlib made by Whisk fits the same GridMap → { glb, index: piece id → item } */
async function levelGlb(o) {
  const col = await decodeWsk(BLOBS.get(o.asset)), scene = new THREE.Scene(), index = new Map(), used = new Set(Object.values(o.cells || {}).map(c => c.p));
  const order = col.pieces.filter(p => p.parts?.length);
  for (const [i, pc] of order.entries()) { index.set(pc.id, i); let inst = null; if (used.has(pc.id)) { try { inst = await instance(o.asset, pc.id); } catch { } }
    const geos = [], mats = []; if (inst) { inst.root.updateMatrixWorld(true);
      inst.root.traverse(n => { if (!n.isMesh) return; const g = n.geometry.clone().applyMatrix4(n.matrixWorld); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.attributes.normal) g.computeVertexNormals(); geos.push(g.index ? g.toNonIndexed() : g); mats.push(Array.isArray(n.material) ? n.material[0] : n.material); }); }
    let geo = null; if (geos.length) { try { geo = mergeGeometries(geos, true); } catch { } if (!geo) { geo = geos[0]; mats.length = 1; } }
    else { geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)); mats.push(new THREE.MeshBasicMaterial()); }   // unused here: an empty slot keeps the numbering
    const m = new THREE.Mesh(geo, mats.length > 1 ? mats : mats[0]); m.name = String(i).padStart(3, '0') + '_' + godotName(pc.name || 'piece'); scene.add(m); }
  return { glb: await glb(scene), index, collection: col.name || 'collection' };
}
const GODOT_ROT = [0, 16, 10, 22];   // a turn of k × 90° around Y as a GridMap orthogonal index (Whisk's table)
/** GridMap "cells" data: per cell three int32: x | y << 16, z, item | orientation << 16 */
function gridCells(o, index) { const out = []; for (const [k, c] of Object.entries(o.cells || {})) { const it = index.get(c.p); if (it === undefined) continue; const [x, y, z] = k.split(',').map(Number);
  out.push(((x & 0xffff) | ((y & 0xffff) << 16)) | 0, (z & 0xffff) | 0, (it | (GODOT_ROT[(c.r || 0) & 3] << 16)) | 0); } return out; }
const GRIDMAP_GD = `@tool
extends GridMap
## Spatula: a Whisk level. Its MeshLibrary is made from the pieces .glb (item i = the i-th mesh) when the scene opens, in the
## editor and in the game. The item numbers are Whisk's (its MeshLibrary order), so the .meshlib Whisk's make_meshlibrary.gd makes
## (metadata/whisk_meshlib says where Whisk puts it) fits too: assign it to mesh_library and this script steps aside.
@export var pieces: PackedScene

func _ready() -> void:
	if mesh_library == null and pieces != null:
		var root := pieces.instantiate()
		var lib := MeshLibrary.new()
		var id := 0
		var found := root.find_children("*", "MeshInstance3D", true, false)
		found.sort_custom(func(a, b): return String(a.name) < String(b.name))
		for node in found:
			var mi := node as MeshInstance3D
			lib.create_item(id)
			lib.set_item_name(id, String(mi.name).substr(4))
			lib.set_item_mesh(id, mi.mesh)
			lib.set_item_shapes(id, [mi.mesh.create_trimesh_shape(), Transform3D.IDENTITY])
			id += 1
		root.free()
		mesh_library = lib
`;

// ---------------------------------------------------------------- Director → Unreal: Level Sequence adapter
const sampleOf = (anim, o, prop, t) => { const base = objectPath(o), d = o.props[prop];
  const tr = anim?.tracks.find(x => x.enabled !== false && ((prop === 'position' && (x.type === 'position_3d' && x.path === base || x.type === 'value' && x.path === base + ':position')) || (prop === 'quaternion' && x.type === 'rotation_3d' && x.path === base) || (x.type === 'value' && x.path === base + ':' + prop)));
  const v = tr ? evalTrack(tr, t, anim.length, anim.loop) : null; return v ?? d; };
/** glTF / Godot (metres, Y up, the front of a character +Z) → Unreal (centimetres, Z up, X forward, left-handed) */
const toUE = (v) => [v[2] * 100, -v[0] * 100, v[1] * 100];
async function unrealCutscene({ cutA, flat, fps, add, used, assetPath, modelInfo, notes }) {
  const doc = P.doc, n = Math.max(1, Math.round(cutA.length * fps)), frames = [...Array(n + 1).keys()].map(i => +(i / fps).toFixed(5)), q = new THREE.Quaternion();
  const pose3 = (o, t) => { const p = sampleOf(flat, o, 'position', t) || [0, 0, 0], r = sampleOf(flat, o, 'quaternion', t) || [0, 0, 0, 1]; q.fromArray(r);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q), u = new THREE.Vector3(0, 1, 0).applyQuaternion(q); return { p: toUE(p), f: toUE(f.toArray()).map(x => x / 100), u: toUE(u.toArray()).map(x => x / 100) }; };
  const cameras = doc.objects.filter(o => o.type === 'camera3d').map(o => ({ name: o.name, fov: frames.map(t => +(sampleOf(flat, o, 'fov', t) || 50).toFixed(3)), keys: frames.map(t => pose3(o, t)) }));
  const cuts = [...cutList(cutA, 'camera3d'), ...cutList(cutA, 'camera2d')].sort((a, b) => a.t - b.t).map(c => ({ t: c.t, camera: obj(c.cam)?.name, kind: obj(c.cam)?.type })).filter(c => c.camera);
  const sounds = []; for (const tr of flat.tracks) if (tr.type === 'audio' && tr.enabled !== false) for (const k of tr.keys) { const f = k.stream && assetPath(k.stream, 'audio'); if (f) sounds.push({ file: f, t: k.t, start: k.start || 0, end_offset: k.end || 0, from: tr.path.includes('/') ? tr.path.slice(0, tr.path.lastIndexOf('/')) : null }); }
  const actors = modelInfo.map(m => ({ name: m.name, file: m.file.replace(/\.glb$/, '.fbx'), glb: m.file, clip: cutA.name }));
  const sprites = doc.objects.filter(o => is2D(o) && o.type === 'sprite' && o.asset).map(o => ({ name: o.name, texture: assetPath(o.asset, 'textures'), rigged: !!o.rig?.bones?.length,
    keys: frames.map(t => { const p = sampleOf(flat, o, 'position', t) || [0, 0], sc = sampleOf(flat, o, 'scale', t) || [1, 1], r = sampleOf(flat, o, 'rotation', t) || 0; return { x: +p[0].toFixed(2), y: +p[1].toFixed(2), rot: +r.toFixed(4), sx: +sc[0].toFixed(3), sy: +sc[1].toFixed(3) }; }) }));
  const levels = []; for (const o of doc.objects.filter(o => o.type === 'gridmap')) { try { const r = await levelGlb(o), f = `levels/${uniq(used, fileName(o.name, 'level') + '_pieces.glb')}`; add(f, r.glb); const [cx, cy, cz] = o.cell || [2, 1, 2];
    levels.push({ name: o.name, pieces_file: f, pieces: [...r.index.entries()].map(([pid, i]) => ({ item: i, node: String(i).padStart(3, '0') + '_' + godotName(doc.assets[o.asset]?.meta?.pieces?.find(x => x.id === pid)?.name || 'piece') })),
      cells: Object.entries(o.cells || {}).filter(([, c]) => r.index.has(c.p)).map(([k, c]) => { const [x, y, z] = k.split(',').map(Number); return { item: r.index.get(c.p), at: toUE([(x + 0.5) * cx, y * cy, (z + 0.5) * cz]), yaw: (c.r || 0) * 90 }; }) }); }
    catch (e) { notes.push(`${o.name}: the level could not be exported (${e.message}).`); } }
  const data = { format: 'spatula-cutscene', version: 1, name: cutA.name, fps, length: cutA.length, mode: doc.director?.mode || '3d', units: 'Unreal (cm, Z up, X forward)', canvas: doc.view?.canvas || [1152, 648], board: doc.director?.board ? toUE(obj(doc.director.board)?.props.position || [0, 1.5, 0]) : toUE([0, 1.5, 0]),
    actors, cameras, cuts, sounds, sprites, levels };
  add(`cutscene_${fileName(cutA.name, 'cutscene')}.json`, JSON.stringify(data));
  add('spatula_unreal_cutscene.py', UNREAL_PY.replace('__JSON__', `cutscene_${fileName(cutA.name, 'cutscene')}.json`));
  notes.push(`Cutscene “${cutA.name}”: in Unreal run spatula_unreal_cutscene.py (Tools ▸ Execute Python Script, Python plug-in on). It imports the actors, sounds and level pieces, places the level, and builds a Level Sequence with a CineCameraActor per camera, the camera cuts, each actor's “${cutA.name}” clip and the sounds.`);
  if (cameras.some(() => true) && doc.objects.some(o => o.type === 'camera2d')) notes.push('Camera2D nodes have no Unreal counterpart: the 2D actors are placed as flat pictures (see below) and filmed by the 3D cameras.');
  if (doc.objects.some(o => o.in3d)) notes.push('2D actors in the 3D scene: their Sprite3D flags are a Godot feature. In Unreal they are pictures on flat planes; for Billboard / Y-Billboard rotate the actor to the camera each tick (or use a Material with a camera-facing World Position Offset), No depth test = a translucent material with Disable Depth Test.');
  if (sprites.length) notes.push(`2D actors in Unreal (not 1:1): each picture becomes a flat plane moved as a whole along the cutscene; ${sprites.some(s => s.rigged) ? 'a rigged 2D puppet loses its bone bends (a flat plane has no skeleton: render it with Director ▸ Render video and use a Media Plate, or export for Godot); ' : ''}${data.mode === '3d2d' ? 'in 3D + 2D they are attached in front of the camera (camera-facing), as an overlay would be; ' : 'they stand on the board (1 px = 1 cm); '}a UMG widget is the true screen overlay if you need one.`);
}
const UNREAL_PY = String.raw`# Spatula Director -> Unreal: builds the cutscene as a Level Sequence (Unreal 5.1+, Python Editor Script Plugin on).
# Tools > Execute Python Script... > this file. It reads the .json next to it, imports the files into /Game/Spatula/<name>,
# places the level pieces, the cameras and the actors, and keys everything in a new Level Sequence. Run it on an open level.
import json, os, math
import unreal

HERE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(os.path.join(HERE, "__JSON__"), encoding="utf-8"))
SAFE = "".join(c if c.isalnum() else "_" for c in D["name"])
DEST = globals().get("KITCHEN_DEST") or "/Game/Spatula/" + SAFE   # Kitchen Easy Import chooses the folder
FPS = D["fps"]
tools = unreal.AssetToolsHelpers.get_asset_tools()
actors_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)

def import_files(files, dest):
    tasks = []
    for f in files:
        p = os.path.join(HERE, f)
        if not os.path.exists(p):
            unreal.log_warning("Spatula: missing " + p); continue
        t = unreal.AssetImportTask(); t.filename = p; t.destination_path = dest; t.automated = True; t.save = True; t.replace_existing = True
        tasks.append(t)
    tools.import_asset_tasks(tasks)
    out = []
    for t in tasks:
        out += [unreal.load_asset(a) for a in t.imported_object_paths]
    return out

def plain(name):   # folder names have no spaces or signs
    return "".join(c if c.isalnum() else "_" for c in name)

def frame(t):
    return int(round(t * FPS))

def rot_from(f, u):
    return unreal.MathLibrary.make_rot_from_xz(unreal.Vector(*f), unreal.Vector(*u))

def add_track(target, cls):
    return target.add_track(cls) if hasattr(target, "add_track") else target.add_master_track(cls)

def key_transform(binding, keys):
    tr = binding.add_track(unreal.MovieScene3DTransformTrack); sec = tr.add_section(); sec.set_range(0, frame(D["length"]) + 1)
    ch = sec.get_all_channels()   # location x y z, rotation roll pitch yaw, scale x y z
    for i, k in enumerate(keys):
        fr = unreal.FrameNumber(i); r = rot_from(k["f"], k["u"])
        for c, v in zip(ch[0:3], k["p"]): c.add_key(fr, v)
        for c, v in zip(ch[3:6], (r.roll, r.pitch, r.yaw)): c.add_key(fr, v)
        for c, v in zip(ch[6:9], k.get("s", ())): c.add_key(fr, v)

if unreal.EditorAssetLibrary.does_asset_exist(DEST + "/" + SAFE):   # the same sequence, emptied and built again
    seq = unreal.load_asset(DEST + "/" + SAFE)
    for b in list(seq.get_bindings()): b.remove()
    for t in list(seq.get_tracks() if hasattr(seq, "get_tracks") else seq.get_master_tracks()): seq.remove_track(t) if hasattr(seq, "remove_track") else seq.remove_master_track(t)
else:
    seq = tools.create_asset(SAFE, DEST, unreal.LevelSequence, unreal.LevelSequenceFactoryNew())
seq.set_display_rate(unreal.FrameRate(FPS, 1)); seq.set_tick_resolution(unreal.FrameRate(FPS, 1))
seq.set_playback_start(0); seq.set_playback_end(frame(D["length"]) + 1)

# the level: one static mesh per piece, placed on its cells
# (Unreal's importer turns the front of a model towards +Y; here the front is +X, like everything in the .json: a quarter turn)
for lv in D["levels"]:
    meshes = [a for a in import_files([lv["pieces_file"]], DEST + "/Level") if isinstance(a, unreal.StaticMesh)]
    by_name = {m.get_name(): m for m in meshes}
    for c in lv["cells"]:
        node = next((p["node"] for p in lv["pieces"] if p["item"] == c["item"]), None)
        mesh = next((m for n, m in by_name.items() if node and node in n), None)
        if mesh is None: continue
        a = actors_sub.spawn_actor_from_object(mesh, unreal.Vector(*c["at"]), unreal.Rotator(0, 0, -90 - c["yaw"]))
        a.set_folder_path(lv["name"])

# cameras + camera cuts
cams = {}
for c in D["cameras"]:
    k0 = c["keys"][0]
    cam = actors_sub.spawn_actor_from_class(unreal.CineCameraActor, unreal.Vector(*k0["p"]), rot_from(k0["f"], k0["u"]))
    cam.set_actor_label(c["name"]); b = seq.add_possessable(cam); key_transform(b, c["keys"])
    comp = cam.get_cine_camera_component(); comp.set_field_of_view(c["fov"][0]); cams[c["name"]] = b
cuts = [x for x in D["cuts"] if x["camera"] in cams]
if cuts:
    ct = add_track(seq, unreal.MovieSceneCameraCutTrack)
    for i, x in enumerate(cuts):
        s = ct.add_section(); end = cuts[i + 1]["t"] if i + 1 < len(cuts) else D["length"]
        s.set_range(frame(x["t"]), frame(end) + (1 if i + 1 == len(cuts) else 0))
        bid = unreal.MovieSceneObjectBindingID(); bid.set_editor_property("guid", cams[x["camera"]].get_id())
        s.set_camera_binding_id(bid)

# actors: the model with its cutscene clip (the clip carries the actor's moves through the scene)
for a in D["actors"]:
    assets = import_files([a["file"] if os.path.exists(os.path.join(HERE, a["file"])) else a["glb"]], DEST + "/Actors/" + plain(a["name"]))
    want = "".join(c if c.isalnum() else "_" for c in a["clip"])
    clips = [x for x in (unreal.load_asset(p) for p in unreal.EditorAssetLibrary.list_assets(DEST + "/Actors/" + plain(a["name"]))) if isinstance(x, unreal.AnimSequence)]
    anim = next((x for x in clips if str(x.get_name()).endswith(want)), None)
    if anim is None: unreal.log_warning("Spatula: " + a["name"] + ": the clip " + a["clip"] + " was not imported")
    parts = [x for x in assets if isinstance(x, unreal.SkeletalMesh)]   # one, or more when Unreal keeps the parts of a character apart
    for i, skm in enumerate(parts):
        act = actors_sub.spawn_actor_from_object(skm, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, -90)); act.set_actor_label(a["name"] + (" " + str(skm.get_name()) if len(parts) > 1 else ""))
        b = seq.add_possessable(act)
        if anim:
            tr = b.add_track(unreal.MovieSceneSkeletalAnimationTrack); s = tr.add_section(); s.set_range(0, frame(D["length"]) + 1)
            params = s.get_editor_property("params"); params.set_editor_property("animation", anim); s.set_editor_property("params", params)

# sounds (music everywhere; sounds that come from an actor are noted in the log: attach them to that actor if you want them spatial)
if D["sounds"]:
    at = add_track(seq, unreal.MovieSceneAudioTrack)
    for snd in D["sounds"]:
        w = next((x for x in import_files([snd["file"]], DEST + "/Sounds") if isinstance(x, unreal.SoundWave)), None)
        if w is None: continue
        s = at.add_section(); s.set_sound(w); s.set_range(frame(snd["t"]), frame(snd["t"] + max(0.05, w.get_editor_property("duration") - snd["start"] - snd["end_offset"])))
        try: s.set_start_offset(unreal.FrameNumber(frame(snd["start"])))
        except Exception: pass
        if snd.get("from"): unreal.log("Spatula: sound " + snd["file"] + " comes from " + snd["from"])

# 2D actors: each picture on a flat plane, moved as a whole; on a board (2D + 3D) or in front of the first camera (3D + 2D).
# Not Paper2D: a sprite made from Python has no size in Unreal 5.9
def plane_axes(mesh):   # which way a picture lies on the plane: (x, y) of its right side and of its lower side
    try:
        v, _, _, uv = unreal.ProceduralMeshLibrary.get_section_from_static_mesh(mesh, 0, 0)[:4]; c = [0.0] * 4
        for p, t in zip(v, uv): c = [c[0] + p.x * (t.x - 0.5), c[1] + p.y * (t.x - 0.5), c[2] + p.x * (t.y - 0.5), c[3] + p.y * (t.y - 0.5)]
        side = lambda a, b: ((1 if a > 0 else -1), 0) if abs(a) > abs(b) else (0, (1 if b > 0 else -1))
        r, d = side(c[0], c[1]), side(c[2], c[3])
        if max(map(abs, c)) > 0 and abs(r[0]) != abs(d[0]): return r, d
    except Exception as e: unreal.log_warning("Spatula: the engine's plane could not be read (" + str(e) + "); turn the 2D actors if they lie on their side")
    return (1, 0), (0, 1)
def picture_material(nm, tex):
    at = DEST + "/Sprites/" + nm; MEL = unreal.MaterialEditingLibrary; MP = unreal.MaterialProperty
    if unreal.EditorAssetLibrary.does_asset_exist(at): m = unreal.load_asset(at); MEL.delete_all_material_expressions(m)
    else: m = tools.create_asset(nm, DEST + "/Sprites", unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT); m.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED); m.set_editor_property("two_sided", True)
    t = MEL.create_material_expression(m, unreal.MaterialExpressionTextureSample, -400, 0); t.set_editor_property("texture", tex)
    MEL.connect_material_property(t, "RGB", MP.MP_EMISSIVE_COLOR); MEL.connect_material_property(t, "A", MP.MP_OPACITY_MASK); MEL.recompile_material(m); unreal.EditorAssetLibrary.save_loaded_asset(m); return m
plane = unreal.load_asset("/Engine/BasicShapes/Plane") if D["sprites"] else None
for sp in D["sprites"]:
    tex = next((x for x in import_files([sp["texture"]], DEST + "/Sprites") if isinstance(x, unreal.Texture2D)), None)
    if tex is None: continue
    a = actors_sub.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0)); a.set_actor_label(sp["name"]); part = a.static_mesh_component
    part.set_mobility(unreal.ComponentMobility.MOVABLE); part.set_static_mesh(plane); part.set_material(0, picture_material("M_" + "".join(c if c.isalnum() else "_" for c in sp["name"]), tex))
    b = seq.add_possessable(a); cw, ch = D["canvas"]; bx, by, bz = D["board"]; (rx, ry), (dx, dy) = plane_axes(plane); w, h = tex.blueprint_get_size_x() / 100.0, tex.blueprint_get_size_y() / 100.0
    # the front is +X. 1 px = 1 cm, x to the right (-Y seen from there), y down (-Z); the plane is 1 m wide
    keys = []
    for k in sp["keys"]:
        R = [0, -math.cos(k["rot"]), -math.sin(k["rot"])]; L = [0, math.sin(k["rot"]), -math.cos(k["rot"])]   # the picture's right and lower side in the world
        X = [rx * p + dx * q for p, q in zip(R, L)]; Y = [ry * p + dy * q for p, q in zip(R, L)]; Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]]; sx, sy = k["sx"] * w, k["sy"] * h
        keys.append({"p": [bx, by - (k["x"] - cw / 2), bz - (k["y"] - ch / 2)], "f": X, "u": Z, "s": [sx if rx else sy, sx if ry else sy, 1]})
    if D["mode"] == "3d2d": unreal.log("Spatula: " + sp["name"] + " was an overlay in Spatula: attach it to the camera (or use a UMG widget) to keep it in front")
    key_transform(b, keys)

unreal.EditorAssetLibrary.save_loaded_asset(seq)
unreal.log("Spatula: Level Sequence " + DEST + "/" + SAFE + " is ready (open it in Sequencer).")
`;
