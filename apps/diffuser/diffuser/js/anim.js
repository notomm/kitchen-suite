// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// AnimationPlayer core: the same data and maths as Godot 4's Animation resource,
// so a Diffuser animation means exactly what it would mean in Godot.
// No UI here: the timeline panel and the viewport both call into this module.
import { uid } from './ui.js';
import { P, node, animById } from './doc.js';

// Animatable properties. `godot` is the property path Godot uses (for display and export).
export const PROPS = {
  position: { label: 'Position', kind: 'vec3', godot: 'position' },
  rotation: { label: 'Rotation', kind: 'vec3', godot: 'rotation_degrees', unit: '°' },
  scale: { label: 'Scale', kind: 'vec3', godot: 'scale' },
  visible: { label: 'Visible', kind: 'bool', godot: 'visible' },
  'material:albedo': { label: 'Albedo colour', kind: 'color', godot: 'surface_material_override/0:albedo_color', types: ['MeshInstance3D'] },
  'material:metallic': { label: 'Metallic', kind: 'float', godot: 'surface_material_override/0:metallic', types: ['MeshInstance3D'], min: 0, max: 1 },
  'material:roughness': { label: 'Roughness', kind: 'float', godot: 'surface_material_override/0:roughness', types: ['MeshInstance3D'], min: 0, max: 1 },
  'material:emission': { label: 'Emission colour', kind: 'color', godot: 'surface_material_override/0:emission', types: ['MeshInstance3D'] },
  'material:emission_energy': { label: 'Emission energy', kind: 'float', godot: 'surface_material_override/0:emission_energy_multiplier', types: ['MeshInstance3D'], min: 0 },
  'light:color': { label: 'Light colour', kind: 'color', godot: 'light_color', types: ['DirectionalLight3D', 'OmniLight3D', 'SpotLight3D', 'AreaLight3D'] },
  'light:energy': { label: 'Light energy', kind: 'float', godot: 'light_energy', types: ['DirectionalLight3D', 'OmniLight3D', 'SpotLight3D', 'AreaLight3D'], min: 0 },
  'light:range': { label: 'Light range', kind: 'float', godot: 'omni_range', types: ['OmniLight3D', 'SpotLight3D'], min: 0 },
  'light:angle': { label: 'Spot angle', kind: 'float', godot: 'spot_angle', types: ['SpotLight3D'], min: 0, max: 180 },
  'camera:fov': { label: 'Field of view', kind: 'float', godot: 'fov', types: ['Camera3D'], min: 1, max: 179 },
  'camera:focus_distance': { label: 'Focus distance', kind: 'float', godot: 'attributes:dof_blur_far_distance', types: ['Camera3D'], min: 0.01 },
  'particles:emitting': { label: 'Emitting', kind: 'bool', godot: 'emitting', types: ['GPUParticles3D'] },
  'particles:amount_ratio': { label: 'Amount ratio', kind: 'float', godot: 'amount_ratio', types: ['GPUParticles3D'], min: 0, max: 1 },
  'particles:speed_scale': { label: 'Speed scale', kind: 'float', godot: 'speed_scale', types: ['GPUParticles3D'], min: 0 },
  'gas:emitting': { label: 'Emitting', kind: 'bool', godot: 'emitting', types: ['GasVolume3D'] },
  'fluid:emitting': { label: 'Emitting', kind: 'bool', godot: 'emitting', types: ['FluidInflow3D', 'FluidOutflow3D'] },
  'attractor:strength': { label: 'Strength', kind: 'float', godot: 'strength', types: ['GPUParticlesAttractorSphere3D', 'GPUParticlesAttractorBox3D'] },
  'attractor:attenuation': { label: 'Attenuation', kind: 'float', godot: 'attenuation', types: ['GPUParticlesAttractorSphere3D', 'GPUParticlesAttractorBox3D'], min: 0 },
};
export const TRACK_TYPES = {
  position_3d: { label: '3D Position Track', short: 'Position', icon: 'move-3d', cls: 'trk-pos', colour: '#e06c75', prop: 'position' },
  rotation_3d: { label: '3D Rotation Track', short: 'Rotation', icon: 'rotate-3d', cls: 'trk-rot', colour: '#61afef', prop: 'rotation' },
  scale_3d: { label: '3D Scale Track', short: 'Scale', icon: 'scale-3d', cls: 'trk-scl', colour: '#98c379', prop: 'scale' },
  value: { label: 'Property Track', short: 'Property', icon: 'key-round', cls: 'trk-val', colour: '#e5c07b' },
  bezier: { label: 'Bezier Curve Track', short: 'Bezier', icon: 'spline', cls: 'trk-bez', colour: '#c678dd' },
  animation: { label: 'Animation Playback Track', short: 'Animation', icon: 'clapperboard', cls: 'trk-anim', colour: '#56b6c2', prop: 'animation' },
};
export const INTERP = { nearest: 'Nearest', linear: 'Linear', cubic: 'Cubic', linear_angle: 'Linear angle', cubic_angle: 'Cubic angle' };
export const UPDATE = { continuous: 'Continuous', discrete: 'Discrete', capture: 'Capture' };
export const LOOP = { none: 'No loop', linear: 'Loop', pingpong: 'Ping-pong loop' };
// Easing presets for the key "transition" (Godot's easing curve value).
export const EASES = [[1, 'Linear'], [2, 'Ease in'], [0.5, 'Ease out'], [-2, 'Ease in-out'], [-0.5, 'Ease out-in'], [4, 'Strong ease in'], [0.25, 'Strong ease out'], [0, 'Constant (hold)']];

export const propsFor = (n) => Object.entries(PROPS).filter(([, d]) => !d.types || d.types.includes(n.type));
const COMP = { x: 0, y: 1, z: 2 };
// bezier tracks animate one number: 'position:x', 'material:metallic'…
export function bezierTargets(n) {
  const out = [];
  for (const [k, d] of propsFor(n)) {
    if (d.kind === 'vec3') for (const c of ['x', 'y', 'z']) out.push([k + ':' + c, `${d.label} ${c.toUpperCase()}`]);
    else if (d.kind === 'float') out.push([k, d.label]);
  }
  return out;
}
export function splitBezierProp(p) { const m = /^(position|rotation|scale):([xyz])$/.exec(p); return m ? [m[1], COMP[m[2]]] : [p, -1]; }
export function trackLabel(t) {
  if (t.type === 'bezier') { const [p, c] = splitBezierProp(t.prop); return (PROPS[p]?.label || p) + (c >= 0 ? ' ' + 'XYZ'[c] : ''); }
  if (t.type !== 'value') return TRACK_TYPES[t.type].short;
  return PROPS[t.prop]?.label || t.prop;
}
export function godotPath(t) {
  const n = node(t.node); const path = n ? pathFor(n) : '?';
  if (t.type === 'bezier') { const [p, c] = splitBezierProp(t.prop); return `${path}:${PROPS[p]?.godot || p}${c >= 0 ? ':' + 'xyz'[c] : ''}`; }
  if (t.type === 'value') return `${path}:${PROPS[t.prop]?.godot || t.prop}`;
  return path;
}
function pathFor(n) { const parts = []; for (let x = n; x && x.id !== P.doc.scene.root; x = node(x.parent)) parts.unshift(x.name); return parts.join('/') || '.'; }

// ---------- rest values (what the node has without animation) ----------
export function getRest(n, prop) {
  switch (prop) {
    case 'position': return n.pos.slice();
    case 'rotation': return n.rot.slice();
    case 'scale': return n.scl.slice();
    case 'visible': return n.visible;
  }
  const [grp, key] = prop.split(':');
  if (grp === 'material') return n.props.material?.[key];
  if (grp === 'pm') { const v = n.props.process?.[key]; return Array.isArray(v) ? v.slice() : v; }   // ParticleProcessMaterial
  return n.props[key];
}
export function setRest(n, prop, v) {
  switch (prop) {
    case 'position': n.pos = v.slice(); return;
    case 'rotation': n.rot = v.slice(); return;
    case 'scale': n.scl = v.slice(); return;
    case 'visible': n.visible = !!v; return;
  }
  const [grp, key] = prop.split(':');
  if (grp === 'material') { n.props.material ||= {}; n.props.material[key] = v; } else if (grp === 'pm') { n.props.process ||= {}; n.props.process[key] = Array.isArray(v) ? v.slice() : v; } else n.props[key] = v;
}

// ---------- maths (ported from Godot's core/math) ----------
export function ease(x, c) {
  x = Math.min(1, Math.max(0, x));
  if (c > 0) return c < 1 ? 1 - Math.pow(1 - x, 1 / c) : Math.pow(x, c);
  if (c < 0) return x < 0.5 ? Math.pow(x * 2, -c) * 0.5 : (1 - Math.pow(1 - (x - 0.5) * 2, -c)) * 0.5 + 0.5;
  return 0;
}
const lerp = (a, b, t) => a + (b - a) * t;
// Barry-Goldman cubic interpolation in time (Godot's cubic_interpolate_in_time)
function cubicInTime(from, to, pre, post, w, toT, preT, postT) {
  const t = lerp(0, toT, w);
  const a1 = lerp(pre, from, preT === 0 ? 0 : (t - preT) / -preT);
  const a2 = lerp(from, to, toT === 0 ? 0.5 : t / toT);
  const a3 = lerp(to, post, postT - toT === 0 ? 1 : (t - toT) / (postT - toT));
  const b1 = lerp(a1, a2, toT - preT === 0 ? 0 : (t - preT) / (toT - preT));
  const b2 = lerp(a2, a3, postT === 0 ? 1 : t / postT);
  return lerp(b1, b2, toT === 0 ? 0.5 : t / toT);
}
const angleLerp = (a, b, t) => { let d = ((b - a) % 360 + 540) % 360 - 180; return a + d * t; };
export const hexToRgb = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
export const rgbToHex = (c) => '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');

// quaternions as [x,y,z,w]; Euler degrees in Godot's default YXZ order
const D2R = Math.PI / 180;
export function eulerDegToQuat([x, y, z]) {
  const [cx, sx] = [Math.cos(x * D2R / 2), Math.sin(x * D2R / 2)], [cy, sy] = [Math.cos(y * D2R / 2), Math.sin(y * D2R / 2)], [cz, sz] = [Math.cos(z * D2R / 2), Math.sin(z * D2R / 2)];
  // order YXZ (same as three.js Euler 'YXZ')
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}
export function quatToEulerDeg([x, y, z, w]) {
  // rotation matrix elements needed for YXZ
  const m11 = 1 - 2 * (y * y + z * z), m13 = 2 * (x * z + y * w);
  const m21 = 2 * (x * y + z * w), m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w);
  const m31 = 2 * (x * z - y * w), m33 = 1 - 2 * (x * x + y * y), m12 = 2 * (x * y - z * w);
  const ex = Math.asin(-Math.min(1, Math.max(-1, m23)));
  let ey, ez;
  if (Math.abs(m23) < 0.9999999) { ey = Math.atan2(m13, m33); ez = Math.atan2(m21, m22); } else { ey = Math.atan2(-m31, m11); ez = 0; }
  return [ex / D2R, ey / D2R, ez / D2R].map((v) => Math.round(v * 1e5) / 1e5);
}
function slerp(a, b, t) {
  let [ax, ay, az, aw] = a; let [bx, by, bz, bw] = b;
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let k0 = 1 - t, k1 = t;
  if (cos < 0.9999) { const om = Math.acos(cos), so = Math.sin(om); k0 = Math.sin((1 - t) * om) / so; k1 = Math.sin(t * om) / so; }
  const r = [ax * k0 + bx * k1, ay * k0 + by * k1, az * k0 + bz * k1, aw * k0 + bw * k1];
  const l = Math.hypot(...r) || 1; return r.map((v) => v / l);
}

function kindOf(track) {
  if (track.type === 'animation') return 'clip';
  if (track.type === 'rotation_3d') return 'quat';
  if (track.type === 'position_3d' || track.type === 'scale_3d') return 'vec3';
  if (track.type === 'bezier') return 'float';
  return PROPS[track.prop]?.kind || 'float';
}
function mix(kind, a, b, c, angle) {
  switch (kind) {
    case 'vec3': return a.map((v, i) => (angle ? angleLerp(v, b[i], c) : lerp(v, b[i], c)));
    case 'quat': return slerp(a, b, c);
    case 'color': return rgbToHex(hexToRgb(a).map((v, i) => lerp(v, hexToRgb(b)[i], c)));
    case 'bool': return c < 1 ? a : b;
    default: return angle ? angleLerp(a, b, c) : lerp(a, b, c);
  }
}
function cubic(kind, pre, a, b, post, w, toT, preT, postT) {
  if (kind === 'vec3') return a.map((v, i) => cubicInTime(v, b[i], pre[i], post[i], w, toT, preT, postT));
  if (kind === 'float') return cubicInTime(a, b, pre, post, w, toT, preT, postT);
  if (kind === 'quat') { // componentwise in time, then normalised: close to Godot's spherical cubic for small steps
    const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
    const r = a.map((v, i) => cubicInTime(v, b[i] * s, pre[i], post[i] * s, w, toT, preT, postT)); const l = Math.hypot(...r) || 1; return r.map((v) => v / l);
  }
  return mix(kind, a, b, w);
}

// Bezier segment (Godot's bezier track): solve x(s) = t, return y(s).
function bezierValue(k0, k1, t) {
  const x0 = k0.t, y0 = k0.v, x1 = k0.t + k0.out[0], y1 = k0.v + k0.out[1], x2 = k1.t + k1.in[0], y2 = k1.v + k1.in[1], x3 = k1.t, y3 = k1.v;
  const bz = (a, b, c, d, s) => { const u = 1 - s; return u * u * u * a + 3 * u * u * s * b + 3 * u * s * s * c + s * s * s * d; };
  let lo = 0, hi = 1, s = 0.5;
  for (let i = 0; i < 30; i++) { s = (lo + hi) / 2; if (bz(x0, x1, x2, x3, s) < t) lo = s; else hi = s; }
  return bz(y0, y1, y2, y3, s);
}

// value of one track at time t (undefined when the track has no keys)
export function sampleTrack(track, t, anim) {
  const K = track.keys; if (!K.length) return undefined;
  if (track.type === 'bezier') {
    if (t <= K[0].t) return K[0].v; if (t >= K[K.length - 1].t) return K[K.length - 1].v;
    for (let i = 0; i < K.length - 1; i++) if (t < K[i + 1].t) return bezierValue(K[i], K[i + 1], t);
    return K[K.length - 1].v;
  }
  const kind = kindOf(track);
  if (kind === 'clip') { // Godot's Animation Playback Track: the clip of the last key, playing since that key
    let k = null; for (const x of K) if (x.t <= t + 1e-6) k = x; return k ? { name: k.v, start: k.t } : undefined;
  }
  const L = anim.length, wrap = anim.loop !== 'none' && track.wrap !== false && K.length > 1;
  let a, b, at, bt, ia, ib;
  if (t < K[0].t || t >= K[K.length - 1].t) {
    if (!wrap) return t < K[0].t ? K[0].v : K[K.length - 1].v;
    ia = K.length - 1; ib = 0; at = K[ia].t - (t < K[0].t ? L : 0); bt = K[0].t + (t < K[0].t ? 0 : L);
  } else {
    ia = 0; while (ia < K.length - 1 && K[ia + 1].t <= t) ia++;
    ib = ia + 1; at = K[ia].t; bt = K[ib].t;
  }
  a = K[ia].v; b = K[ib].v;
  if (track.update === 'discrete' || track.interp === 'nearest' || kind === 'bool') return a;
  let c = bt - at > 0 ? (t - at) / (bt - at) : 0;
  c = ease(c, K[ia].e ?? 1);
  const angle = track.interp === 'linear_angle' || track.interp === 'cubic_angle';
  if ((track.interp === 'cubic' || track.interp === 'cubic_angle') && (kind === 'vec3' || kind === 'float' || kind === 'quat')) {
    const ipre = ia > 0 ? ia - 1 : wrap ? K.length - 1 : ia, ipost = ib < K.length - 1 ? ib + 1 : wrap ? 0 : ib;
    let preT = K[ipre].t - at, postT = K[ipost].t - at; const toT = bt - at;
    if (ipre === ia) preT = -toT; else if (preT > 0) preT -= L;
    if (ipost === ib) postT = toT * 2; else if (postT < toT) postT += L;
    return cubic(kind, K[ipre].v, a, b, K[ipost].v, c, toT, preT, postT);
  }
  return mix(kind, a, b, c, angle);
}

// Keyed ParticleProcessMaterial values ('pm:<field>', Godot: process_material:<field>) for the particle simulation:
// a function of the simulation's own time (track time × speed scale) giving the process settings at that moment.
export function processTracks(anim, nodeId) { return anim ? anim.tracks.filter((t) => t.node === nodeId && t.enabled !== false && (t.type === 'value' || t.type === 'bezier') && /^pm:/.test(t.prop)) : []; }
export function processAtFn(base, tracks, anim, speed) {
  if (!tracks.length) return null;
  return (st) => { const M = { ...base }; for (const tr of tracks) { const v = sampleTrack(tr, st / Math.max(1e-4, speed), anim); if (v !== undefined) M[tr.prop.slice(3)] = v; } return M; };
}
// the same from already evaluated values (one moment, e.g. live particles not following the timeline)
export function processFromEv(base, ev) { let M = null; for (const k in ev) if (k.startsWith('pm:')) { M ||= { ...base }; M[k.slice(3)] = ev[k]; } return M; }

// Evaluate an animation: Map(nodeId -> {prop: value}) with values ready to apply
// (rotation as Euler degrees). Rest values fill in components a bezier track leaves alone.
export function evaluate(anim, t) {
  const out = new Map();
  if (!anim) return out;
  for (const tr of anim.tracks) {
    if (tr.enabled === false) continue;
    const n = node(tr.node); if (!n) continue;
    const v = sampleTrack(tr, t, anim); if (v === undefined) continue;
    let o = out.get(tr.node); if (!o) { o = {}; out.set(tr.node, o); }
    if (tr.type === 'animation') o.__clip = v;
    else if (tr.type === 'rotation_3d') o.rotation = quatToEulerDeg(v);
    else if (tr.type === 'position_3d') o.position = v.slice();
    else if (tr.type === 'scale_3d') o.scale = v.slice();
    else if (tr.type === 'bezier') {
      const [p, c] = splitBezierProp(tr.prop);
      if (c >= 0) { const base = o[p] || getRest(n, p); base[c] = v; o[p] = base; } else o[p] = v;
    } else o[tr.prop] = Array.isArray(v) ? v.slice() : v;
  }
  return out;
}

// ---------- editing ----------
export function newAnimation(name = 'new_animation') {
  const names = new Set(P.doc.animations.map((a) => a.name));
  let nm = name, i = 2; while (names.has(nm)) nm = name + '_' + i++;
  const a = { id: uid('anim'), name: nm, length: 1, loop: 'none', step: 0.1, tracks: [] };
  P.doc.animations.push(a);
  return a;
}
export function findTrack(anim, nodeId, type, prop) { return anim.tracks.find((t) => t.node === nodeId && t.type === type && (type === 'value' || type === 'bezier' ? t.prop === prop : true)); }
export function addTrack(anim, nodeId, type, prop) {
  const n = node(nodeId);
  const kind = type === 'value' ? PROPS[prop]?.kind : null;
  const t = { id: uid('t'), type, node: nodeId, prop: type === 'value' || type === 'bezier' ? prop : TRACK_TYPES[type].prop, interp: type === 'animation' ? 'nearest' : 'linear', update: kind === 'bool' || type === 'animation' ? 'discrete' : 'continuous', wrap: true, enabled: true, keys: [] };
  // keep tracks of one node together, in a stable order
  const last = anim.tracks.map((x) => x.node).lastIndexOf(nodeId);
  if (last >= 0) anim.tracks.splice(last + 1, 0, t); else anim.tracks.push(t);
  return t;
}
// the value a new key should get, from the node as it looks right now (evaluated or rest)
export function currentValueFor(track, evaluated) {
  const n = node(track.node); const ev = evaluated?.get(track.node) || {};
  if (track.type === 'animation') return (n.props.clip && n.props.clip !== '__auto') ? n.props.clip : (clipNames(n)[0] || '[stop]');
  if (track.type === 'rotation_3d') return eulerDegToQuat(ev.rotation || n.rot);
  if (track.type === 'position_3d') return (ev.position || n.pos).slice();
  if (track.type === 'scale_3d') return (ev.scale || n.scl).slice();
  if (track.type === 'bezier') { const [p, c] = splitBezierProp(track.prop); const v = ev[p] ?? getRest(n, p); return c >= 0 ? v[c] : v; }
  const v = ev[track.prop] ?? getRest(n, track.prop); return Array.isArray(v) ? v.slice() : v;
}
export function setKey(track, t, v, extra = {}) {
  t = Math.round(t * 10000) / 10000;
  let k = track.keys.find((k) => Math.abs(k.t - t) < 1e-4);
  if (k) { k.v = v; Object.assign(k, extra); }
  else {
    k = { t, v, e: 1, ...extra };
    if (track.type === 'bezier') { k.in ||= [-0.25, 0]; k.out ||= [0.25, 0]; k.mode ||= 'balanced'; delete k.e; }
    track.keys.push(k); track.keys.sort((a, b) => a.t - b.t);
  }
  return k;
}
export function sortKeys(track) { track.keys.sort((a, b) => a.t - b.t); }
// key value shown to people: quaternions become Euler degrees
export const keyDisplayValue = (track, v) => (track.type === 'rotation_3d' ? quatToEulerDeg(v) : v);
export const keyStoreValue = (track, v) => (track.type === 'rotation_3d' ? eulerDegToQuat(v) : v);
// the clips an Instance node can play (filled by the viewport once the file is loaded)
export const CLIPS = new Map();   // nodeId -> [names]
export const clipNames = (n) => CLIPS.get(n.id) || [];
export function valueKind(track) { return track.type === 'rotation_3d' ? 'vec3' : kindOf(track); }

// playback time mapping
export function advance(anim, t, dt, dir) {
  const L = Math.max(0.001, anim.length);
  let nt = t + dt * dir, ndir = dir, stop = false;
  if (anim.loop === 'linear') { nt = ((nt % L) + L) % L; }
  else if (anim.loop === 'pingpong') {
    if (nt > L) { nt = 2 * L - nt; ndir = -dir; } else if (nt < 0) { nt = -nt; ndir = -dir; }
  } else if (nt >= L) { nt = L; stop = true; } else if (nt <= 0) { nt = 0; stop = true; }
  return { t: nt, dir: ndir, stop };
}
export const animOf = (id) => animById(id);
