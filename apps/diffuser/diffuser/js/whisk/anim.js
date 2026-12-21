// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Whisk (app/js/anim.js): idle animations of Whisk pieces, turned into clips by threeClip().
// Whisk - idle animations of a piece (like Godot's AnimationPlayer): piece.anims = [{ id, name, length, loop, autoplay, tracks }]
// track = { id, part: partId, prop: 'pos'|'rot'|'scl', keys: [{ t, v: [x,y,z], ease: 'linear'|'smooth'|'step' }] }
// Values are OFFSETS from the part's own transform: pos = metres added, rot = degrees around the part's own axes, scl = multiplier.
// So moving the part later keeps its animation.
import * as THREE from 'three';
import { partMatrix } from './geom.js';

export const PROPS = { pos: { name: 'Position', unit: 'm', rest: [0, 0, 0], step: 0.0625 }, rot: { name: 'Rotation', unit: '°', rest: [0, 0, 0], step: 15 }, scl: { name: 'Scale', unit: '×', rest: [1, 1, 1], step: 0.1 } };
export const EASES = [['linear', 'Linear'], ['smooth', 'Smooth (ease in-out)'], ['step', 'Step (no blend)']];
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const rad = THREE.MathUtils.degToRad;

export function newAnim(name = 'idle') { return { id: uid('an_'), name, length: 2, loop: true, autoplay: true, tracks: [] }; }
export const animsOf = (piece) => (piece && piece.anims) || [];
// the animation exported / previewed for a piece: the autoplay one, else the first
export const mainAnim = (piece) => { const a = animsOf(piece); return a.find(x => x.autoplay) || a[0] || null; };
export const animatedParts = (anim) => new Set((anim?.tracks || []).filter(t => t.keys.length).map(t => t.part));
export function trackOf(anim, part, prop, create = false) { let t = anim.tracks.find(x => x.part === part && x.prop === prop);
  if (!t && create) { t = { id: uid('tr_'), part, prop, keys: [] }; anim.tracks.push(t); } return t || null; }
const easeF = (e, f) => e === 'step' ? 0 : e === 'smooth' ? f * f * (3 - 2 * f) : f;
export function localTime(anim, t) { const L = Math.max(0.01, anim.length || 1); return anim.loop ? ((t % L) + L) % L : Math.min(Math.max(0, t), L); }
// value of a track at time t (t already local)
export function evalTrack(tr, t) { const K = tr.keys; const rest = PROPS[tr.prop].rest; if (!K.length) return rest.slice();
  if (t <= K[0].t) return K[0].v.slice(); for (let i = 0; i < K.length - 1; i++) { const a = K[i], b = K[i + 1]; if (t < b.t) { const f = easeF(a.ease || 'linear', (t - a.t) / Math.max(1e-6, b.t - a.t)); return a.v.map((x, k) => x + (b.v[k] - x) * f); } }
  return K[K.length - 1].v.slice(); }
// offsets of one part at time t
export function offsets(anim, partId, t) { const lt = localTime(anim, t); const o = { pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] };
  for (const tr of anim.tracks) if (tr.part === partId && tr.keys.length) o[tr.prop] = evalTrack(tr, lt); return o; }
// posed matrix = T(pos + dp) · R(rest) · R(delta) · S(scl · ds)
export function poseMatrix(part, o) { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...part.rot.map(rad), 'YXZ'));
  const qd = new THREE.Quaternion().setFromEuler(new THREE.Euler(...o.rot.map(rad), 'YXZ')); const s = part.scl || [1, 1, 1];
  return new THREE.Matrix4().compose(new THREE.Vector3(part.pos[0] + o.pos[0], part.pos[1] + o.pos[1], part.pos[2] + o.pos[2]), q.multiply(qd), new THREE.Vector3(s[0] * o.scl[0], s[1] * o.scl[1], s[2] * o.scl[2])); }
// world matrix N of a part -> offsets relative to its rest transform (rot chosen close to `near` so spins keep their turns)
export function offsetsFromMatrix(part, N, near = null) { const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); N.decompose(p, q, s);
  const qr = new THREE.Quaternion().setFromEuler(new THREE.Euler(...part.rot.map(rad), 'YXZ')); const qd = qr.invert().multiply(q); const e = new THREE.Euler().setFromQuaternion(qd, 'YXZ');
  let rot = [e.x, e.y, e.z].map(THREE.MathUtils.radToDeg); if (near) rot = rot.map((v, k) => v + 360 * Math.round((near[k] - v) / 360)); const rs = part.scl || [1, 1, 1];
  return { pos: [p.x - part.pos[0], p.y - part.pos[1], p.z - part.pos[2]].map(v => +v.toFixed(4)), rot: rot.map(v => +v.toFixed(3)), scl: [s.x / rs[0], s.y / rs[1], s.z / rs[2]].map(v => +v.toFixed(4)) }; }
export function setKey(anim, partId, prop, t, v, ease = null) { const tr = trackOf(anim, partId, prop, true); t = +Math.max(0, Math.min(anim.length, t)).toFixed(3);
  let k = tr.keys.find(x => Math.abs(x.t - t) < 1e-3); if (k) { k.v = v.slice(); if (ease) k.ease = ease; } else { k = { t, v: v.slice(), ease: ease || 'smooth' }; tr.keys.push(k); tr.keys.sort((a, b) => a.t - b.t); } return k; }
export function sortKeys(tr) { tr.keys.sort((a, b) => a.t - b.t); }

// ---------------- presets (one click idle animations) ----------------
export const ANIM_PRESETS = {
  bob: { name: 'Bob up and down', params: { height: 0.12, period: 2 }, make: (p) => [['pos', [[0, [0, 0, 0]], [p.period / 2, [0, p.height, 0]], [p.period, [0, 0, 0]]], 'smooth']] },
  spin: { name: 'Spin around Y', params: { period: 4 }, make: (p) => [['rot', [[0, [0, 0, 0]], [p.period, [0, 360, 0]]], 'linear']] },
  sway: { name: 'Sway (rock left-right)', params: { angle: 8, period: 3 }, make: (p) => [['rot', [[0, [0, 0, -p.angle]], [p.period / 2, [0, 0, p.angle]], [p.period, [0, 0, -p.angle]]], 'smooth']] },
  pulse: { name: 'Pulse (grow and shrink)', params: { amount: 0.08, period: 1.5 }, make: (p) => [['scl', [[0, [1, 1, 1]], [p.period / 2, [1 + p.amount, 1 + p.amount, 1 + p.amount]], [p.period, [1, 1, 1]]], 'smooth']] },
  hover: { name: 'Hover + slow spin (hologram)', params: { height: 0.08, period: 4 }, make: (p) => [['pos', [[0, [0, 0, 0]], [p.period / 2, [0, p.height, 0]], [p.period, [0, 0, 0]]], 'smooth'], ['rot', [[0, [0, 0, 0]], [p.period, [0, 360, 0]]], 'linear']] },
  blink: { name: 'Blink (pop on / off)', params: { period: 1 }, make: (p) => [['scl', [[0, [1, 1, 1]], [p.period * 0.5, [0.001, 0.001, 0.001]], [p.period, [1, 1, 1]]], 'step']] },
};
export function applyPreset(anim, partIds, id, params = {}) { const pr = ANIM_PRESETS[id]; const p = { ...pr.params, ...params };
  let len = 0; for (const [, keys] of pr.make(p)) len = Math.max(len, keys[keys.length - 1][0]); if (len > anim.length) anim.length = +len.toFixed(3);
  for (const pid of partIds) for (const [prop, keys, ease] of pr.make(p)) { const tr = trackOf(anim, pid, prop, true); tr.keys = keys.map(([t, v]) => ({ t: +t.toFixed(3), v, ease })); } }

// ---------------- export: Godot vertex shader (keeps the animation inside a MeshLibrary item) ----------------
const g = (x) => { const s = (+(+x).toFixed(5)).toString(); return /[.eE]/.test(s) ? s : s + '.0'; };
const gv = (a) => `vec3(${a.map(g).join(', ')})`;
function trackGlsl(name, tr) { const K = tr.keys; const L = [`vec3 ${name}(float t) {`, `\tif (t <= ${g(K[0].t)}) { return ${gv(K[0].v)}; }`];
  for (let i = 0; i < K.length - 1; i++) { const a = K[i], b = K[i + 1]; const span = Math.max(1e-5, b.t - a.t); const f = `clamp((t - ${g(a.t)}) / ${g(span)}, 0.0, 1.0)`;
    const e = a.ease === 'step' ? '0.0' : a.ease === 'smooth' ? `whisk_smooth(${f})` : f; L.push(`\tif (t < ${g(b.t)}) { return mix(${gv(a.v)}, ${gv(b.v)}, ${e}); }`); }
  L.push(`\treturn ${gv(K[K.length - 1].v)};`, '}'); return L.join('\n'); }
// GLSL (gdshader) functions that animate the vertices of one part. vertex() calls them first (through local copies of VERTEX / NORMAL).
export function animGdshader(anim, part) {
  const trs = anim.tracks.filter(t => t.part === part.id && t.keys.length); const has = (p) => trs.find(t => t.prop === p);
  const R = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...part.rot.map(rad), 'YXZ')); const e = R.elements; const s = part.scl || [1, 1, 1];
  const m3 = `mat3(vec3(${g(e[0])}, ${g(e[1])}, ${g(e[2])}), vec3(${g(e[4])}, ${g(e[5])}, ${g(e[6])}), vec3(${g(e[8])}, ${g(e[9])}, ${g(e[10])}))`;
  return `// ---- Whisk idle animation "${anim.name}" (${g(anim.length)} s${anim.loop ? ', loops' : ''}) of part "${part.name || part.id}" ----
float whisk_smooth(float f) { return f * f * (3.0 - 2.0 * f); }
mat3 whisk_euler(vec3 d) { // degrees, Y * X * Z like Whisk / Godot's YXZ
	vec3 r = radians(d);
	float cx = cos(r.x); float sx = sin(r.x); float cy = cos(r.y); float sy = sin(r.y); float cz = cos(r.z); float sz = sin(r.z);
	mat3 rx = mat3(vec3(1.0, 0.0, 0.0), vec3(0.0, cx, sx), vec3(0.0, -sx, cx));
	mat3 ry = mat3(vec3(cy, 0.0, -sy), vec3(0.0, 1.0, 0.0), vec3(sy, 0.0, cy));
	mat3 rz = mat3(vec3(cz, sz, 0.0), vec3(-sz, cz, 0.0), vec3(0.0, 0.0, 1.0));
	return ry * rx * rz;
}
${['pos', 'rot', 'scl'].map(p => has(p) ? trackGlsl('whisk_' + p, has(p)) : `vec3 whisk_${p}(float t) { return ${gv(PROPS[p].rest)}; }`).join('\n')}
void whisk_animate(inout vec3 v, inout vec3 n, float time) {
	float t = ${anim.loop ? `mod(time, ${g(anim.length)})` : `min(time, ${g(anim.length)})`};
	vec3 rest_pos = ${gv(part.pos)};
	mat3 rest_rot = ${m3};
	vec3 rest_scl = ${gv(s)};
	vec3 local_v = (transpose(rest_rot) * (v - rest_pos)) / rest_scl;
	mat3 d = whisk_euler(whisk_rot(t));
	v = rest_pos + whisk_pos(t) + rest_rot * (d * (local_v * rest_scl * whisk_scl(t)));
	n = normalize(rest_rot * (d * (transpose(rest_rot) * n)));
}
// ---- end of Whisk animation ----
`; }
// put the animation into any spatial gdshader: helper functions before vertex(), and the call as its first line (adds vertex() if missing)
export function injectAnim(code, animCode) {
  const m = /\bvoid\s+vertex\s*\(\s*\)\s*\{/.exec(code);
  if (m) return code.slice(0, m.index) + animCode + '\n' + code.slice(m.index, m.index + m[0].length) + '\n\tvec3 whisk_v = VERTEX;\n\tvec3 whisk_n = NORMAL;\n\twhisk_animate(whisk_v, whisk_n, TIME);\n\tVERTEX = whisk_v;\n\tNORMAL = whisk_n;' + code.slice(m.index + m[0].length);
  const f = /\bvoid\s+fragment\s*\(/.exec(code); const at = f ? f.index : code.length;
  return code.slice(0, at) + animCode + '\nvoid vertex() {\n\tvec3 whisk_v = VERTEX;\n\tvec3 whisk_n = NORMAL;\n\twhisk_animate(whisk_v, whisk_n, TIME);\n\tVERTEX = whisk_v;\n\tNORMAL = whisk_n;\n}\n\n' + code.slice(at); }
// the gdshader for an animated part that otherwise uses the baked atlas (albedo + glow maps come from the imported material)
export function atlasAnimShader(anim, part, unlit) { return `shader_type spatial;
render_mode ${unlit ? 'unshaded, ' : ''}cull_back;
// Whisk: baked atlas + idle animation (made so a GridMap / MeshLibrary item keeps moving)
uniform sampler2D albedo_tex : source_color, filter_nearest;
uniform sampler2D emission_tex : source_color, filter_nearest, hint_default_black;

${animGdshader(anim, part)}
void vertex() {
	vec3 whisk_v = VERTEX;
	vec3 whisk_n = NORMAL;
	whisk_animate(whisk_v, whisk_n, TIME);
	VERTEX = whisk_v;
	NORMAL = whisk_n;
}

void fragment() {
	ALBEDO = texture(albedo_tex, UV).rgb;
	EMISSION = texture(emission_tex, UV).rgb;
}
`; }

// ---------------- export: glTF animation clip (Blender, Unreal, Godot scenes) ----------------
// nodes: Map partId -> Object3D (positioned at the part's rest transform). Sampled at 30 fps so every engine plays the same easing.
export function threeClip(anim, parts, nodes, fps = 30) {
  const tracks = []; const n = Math.max(2, Math.round(anim.length * fps) + 1);
  for (const part of parts) { const node = nodes.get(part.id); if (!node) continue; const times = [], P = [], Q = [], S = [];
    for (let i = 0; i < n; i++) { const t = Math.min(anim.length, i / fps); times.push(t); const M = poseMatrix(part, offsets(anim, part.id, t)); const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); M.decompose(p, q, s);
      if (Q.length >= 4) { const pq = new THREE.Quaternion(...Q.slice(-4)); if (pq.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); }
      P.push(p.x, p.y, p.z); Q.push(q.x, q.y, q.z, q.w); S.push(s.x, s.y, s.z); }
    tracks.push(new THREE.VectorKeyframeTrack(node.name + '.position', times, P), new THREE.QuaternionKeyframeTrack(node.name + '.quaternion', times, Q), new THREE.VectorKeyframeTrack(node.name + '.scale', times, S)); }
  return new THREE.AnimationClip(anim.loop ? anim.name + '_loop' : anim.name, anim.length, tracks); }
export const restMatrix = (part) => partMatrix(part);
