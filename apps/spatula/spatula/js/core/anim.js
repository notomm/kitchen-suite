// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spatula animation data: a 1:1 model of Godot 4's Animation resource (no DOM, no three.js here).
// An animation = { name, length, loop: 'none'|'linear'|'pingpong', step, tracks: [] }.
// A track     = { id, type, path, enabled, interp, update, wrap, vt, keys: [] }
//   type   : 'value' (Property), 'position_3d', 'rotation_3d', 'scale_3d', 'blend_shape', 'bezier', 'method', 'audio', 'animation'
//   path   : a Godot NodePath, "Node/Child:property" ('Robot/Skeleton3D:Hips' for a bone, 'Robot' for a 3D transform track)
//   interp : 'nearest' | 'linear' | 'cubic' | 'linear_angle' | 'cubic_angle'   (Godot's InterpolationType)
//   update : 'continuous' | 'discrete' | 'capture'                              (value tracks only, Godot's UpdateMode)
//   wrap   : true = loop wrap interpolation (between the last and the first key when the animation loops)
//   vt     : value type: 'float' | 'int' | 'bool' | 'vec2' | 'vec3' | 'quat' | 'color' | 'string'
// A key       = { t, v, e } with e = Godot "transition" (easing exponent, 1 = linear). Bezier keys: { t, v, in:[dt,dv], out:[dt,dv], mode }.
// Method keys = { t, method, args:[] }; audio keys = { t, stream, start, end }; animation keys = { t, anim } ('[stop]' stops).

export const TRACK_TYPES = {
  value: { label: 'Property Track', icon: 'key-round', short: 'Property' },
  position_3d: { label: '3D Position Track', icon: 'move-3d', short: 'Position 3D', vt: 'vec3', prop: 'position' },
  rotation_3d: { label: '3D Rotation Track', icon: 'rotate-3d', short: 'Rotation 3D', vt: 'quat', prop: 'quaternion' },
  scale_3d: { label: '3D Scale Track', icon: 'scale-3d', short: 'Scale 3D', vt: 'vec3', prop: 'scale' },
  blend_shape: { label: 'Blend Shape Track', icon: 'blend', short: 'Blend Shape', vt: 'float' },
  bezier: { label: 'Bezier Curve Track', icon: 'spline', short: 'Bezier', vt: 'float' },
  method: { label: 'Call Method Track', icon: 'square-function', short: 'Method' },
  audio: { label: 'Audio Playback Track', icon: 'audio-lines', short: 'Audio' },
  animation: { label: 'Animation Playback Track', icon: 'clapperboard', short: 'Animation' },
};
export const INTERPS = [['nearest', 'Nearest'], ['linear', 'Linear'], ['cubic', 'Cubic'], ['linear_angle', 'Linear Angle'], ['cubic_angle', 'Cubic Angle']];
export const UPDATES = [['continuous', 'Continuous'], ['discrete', 'Discrete'], ['capture', 'Capture']];
export const LOOPS = [['none', 'No loop'], ['linear', 'Loop'], ['pingpong', 'Ping-pong loop']];
// Godot's easing presets (the same numbers as the inspector's easing curve presets)
export const EASES = [[1, 'Linear'], [2, 'Ease in'], [0.5, 'Ease out'], [-2, 'Ease in-out'], [-0.5, 'Ease out-in'], [0, 'Zero (hold)']];

let uid = 0;
export const newId = (p = 't') => p + Date.now().toString(36).slice(-5) + (uid++).toString(36);
export const clone = (o) => JSON.parse(JSON.stringify(o));

export function newAnimation(name, o = {}) { return { name, length: o.length ?? 1, loop: o.loop ?? 'none', step: o.step ?? 0.05, tracks: [] }; }
export function newTrack(type, path, vt, o = {}) {
  const T = TRACK_TYPES[type]; const t = { id: newId('tr'), type, path, enabled: true, keys: [] };
  if (['value', 'position_3d', 'rotation_3d', 'scale_3d', 'blend_shape'].includes(type)) { t.interp = o.interp || 'linear'; t.wrap = o.wrap ?? true; t.vt = vt || T.vt || 'float'; }
  if (type === 'value') t.update = o.update || (['bool', 'string', 'int'].includes(t.vt) ? 'discrete' : 'continuous');
  if (type === 'bezier') t.vt = 'float';
  return t;
}
/** Godot's track name split: "Robot/Skeleton3D:Hips" -> { node: 'Robot/Skeleton3D', sub: 'Hips' } */
export function splitPath(p) { const i = String(p).indexOf(':'); return i < 0 ? { node: p, sub: '' } : { node: p.slice(0, i), sub: p.slice(i + 1) }; }

// ---------------------------------------------------------------- maths (Godot's own formulas)
const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
/** Godot's ease(x, c): c > 0 ease in/out curve, c < 0 in-out, 0 = no change until the next key */
export function ease(x, c) {
  x = clamp01(x);
  if (c > 0) return c < 1 ? 1 - Math.pow(1 - x, 1 / c) : Math.pow(x, c);
  if (c < 0) return x < 0.5 ? Math.pow(x * 2, -c) * 0.5 : (1 - Math.pow(1 - (x - 0.5) * 2, -c)) * 0.5 + 0.5;
  return 0;
}
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
export function lerpAngle(a, b, t) { const d = ((b - a) % TAU + TAU * 1.5) % TAU - TAU / 2; return a + d * t; }
/** Godot's cubic_interpolate_in_time (Barry-Goldman), times relative to the "from" key */
export function cubicInTime(from, to, pre, post, w, toT, preT, postT) {
  const t = lerp(0, toT, w);
  const a1 = lerp(pre, from, preT === 0 ? 0 : (t - preT) / -preT);
  const a2 = lerp(from, to, toT === 0 ? 0.5 : t / toT);
  const a3 = lerp(to, post, postT - toT === 0 ? 1 : (t - toT) / (postT - toT));
  const b1 = lerp(a1, a2, toT - preT === 0 ? 0 : (t - preT) / (toT - preT));
  const b2 = lerp(a2, a3, postT === 0 ? 1 : t / postT);
  return lerp(b1, b2, toT === 0 ? 0.5 : t / toT);
}
function quatNorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map(v => v / l); }
const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
export function slerp(a, b, t) {
  let d = qdot(a, b); let bb = b; if (d < 0) { d = -d; bb = b.map(v => -v); }
  if (d > 0.9995) return quatNorm(a.map((v, i) => lerp(v, bb[i], t)));
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((v, i) => v * wa + bb[i] * wb);
}
const alignQ = (ref, q) => qdot(ref, q) < 0 ? q.map(v => -v) : q;

// value helpers per value type
const isVec = (vt) => vt === 'vec2' || vt === 'vec3' || vt === 'color';
function mix(vt, a, b, t, angle) {
  if (vt === 'quat') return slerp(a, b, t);
  if (isVec(vt)) return a.map((v, i) => lerp(v, b[i], t));
  if (vt === 'float') return angle ? lerpAngle(a, b, t) : lerp(a, b, t);
  if (vt === 'int') return Math.round(lerp(a, b, t));
  return t < 1 ? a : b;                                          // bool / string: no in-between values
}
function cubic(vt, from, to, pre, post, w, toT, preT, postT, angle) {
  if (vt === 'quat') { const p0 = alignQ(from, pre), p2 = alignQ(from, to), p3 = alignQ(p2, post); return quatNorm(from.map((v, i) => cubicInTime(v, p2[i], p0[i], p3[i], w, toT, preT, postT))); }
  if (isVec(vt)) return from.map((v, i) => cubicInTime(v, to[i], pre[i], post[i], w, toT, preT, postT));
  if (vt === 'float') {
    if (angle) { const f = from, tt = f + (((to - f) % TAU + TAU * 1.5) % TAU - TAU / 2), pr = f + (((pre - f) % TAU + TAU * 1.5) % TAU - TAU / 2), po = tt + (((post - tt) % TAU + TAU * 1.5) % TAU - TAU / 2); return cubicInTime(f, tt, pr, po, w, toT, preT, postT); }
    return cubicInTime(from, to, pre, post, w, toT, preT, postT);
  }
  return mix(vt, from, to, w, false);
}

// ---------------------------------------------------------------- keys
export const sortKeys = (tr) => tr.keys.sort((a, b) => a.t - b.t);
/** index of the last key at or before time t (-1 if none) */
export function keyBefore(tr, t) { let lo = 0, hi = tr.keys.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (tr.keys[m].t <= t + 1e-9) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
export function findKey(tr, t, eps = 1e-4) { return tr.keys.findIndex(k => Math.abs(k.t - t) < eps); }
/** insert or replace a key at t (keeps the old key's easing when replacing) */
export function setKey(tr, t, v, extra = {}) {
  t = Math.max(0, +t.toFixed(6)); const i = findKey(tr, t);
  if (i >= 0) { Object.assign(tr.keys[i], tr.type === 'bezier' ? { v } : { v }, extra); return tr.keys[i]; }
  const k = tr.type === 'bezier' ? { t, v, in: [-0.25, 0], out: [0.25, 0], mode: 'balanced', ...extra } : ['method', 'audio', 'animation'].includes(tr.type) ? { t, ...extra } : { t, v, e: 1, ...extra };
  tr.keys.push(k); sortKeys(tr); return k;
}

// ---------------------------------------------------------------- evaluation
function bezierAt(k0, k1, t) {
  // the curve from k0 to k1 with handles; solve its time for t by bisection (Godot does the same), then read the value
  const p0 = [k0.t, k0.v], p1 = [k0.t + k0.out[0], k0.v + k0.out[1]], p2 = [k1.t + k1.in[0], k1.v + k1.in[1]], p3 = [k1.t, k1.v];
  const bz = (a, b, c, d, s) => { const u = 1 - s; return u * u * u * a + 3 * u * u * s * b + 3 * u * s * s * c + s * s * s * d; };
  let lo = 0, hi = 1, s = 0.5;
  for (let i = 0; i < 30; i++) { s = (lo + hi) / 2; const x = bz(p0[0], Math.min(p1[0], p3[0]), Math.max(p2[0], p0[0]), p3[0], s); if (x < t) lo = s; else hi = s; }
  return bz(p0[1], p1[1], p2[1], p3[1], s);
}
/**
 * Value of a track at time t (null when the track has no value there). length/loop come from the animation
 * so loop wrap can interpolate between the last and the first key, as in Godot.
 */
export function evalTrack(tr, t, length, loop) {
  const K = tr.keys, n = K.length; if (!n || !tr.enabled) return null;
  if (tr.type === 'bezier') {
    if (t <= K[0].t || n === 1) return K[0].v; if (t >= K[n - 1].t) return K[n - 1].v;
    const i = keyBefore(tr, t); return bezierAt(K[i], K[i + 1], t);
  }
  if (!('vt' in tr)) return null;
  const vt = tr.vt, discrete = tr.update === 'discrete' || tr.interp === 'nearest' || vt === 'bool' || vt === 'string';
  const looping = loop !== 'none' && tr.wrap !== false && n > 1;
  let i = keyBefore(tr, t);
  if (discrete) { if (i < 0) return looping ? K[n - 1].v : K[0].v; return K[i].v; }
  if (n === 1) return K[0].v;
  let a, b, span, x;
  if (i < 0) { if (!looping) return K[0].v; a = n - 1; b = 0; span = (length - K[n - 1].t) + K[0].t; x = (length - K[n - 1].t) + t; }
  else if (i >= n - 1) { if (!looping) return K[n - 1].v; a = n - 1; b = 0; span = (length - K[n - 1].t) + K[0].t; x = t - K[n - 1].t; }
  else { a = i; b = i + 1; span = K[b].t - K[a].t; x = t - K[a].t; }
  if (span <= 1e-9) return K[b].v;
  const w = ease(x / span, K[a].e ?? 1);
  const angle = tr.interp === 'linear_angle' || tr.interp === 'cubic_angle';
  if (tr.interp === 'cubic' || tr.interp === 'cubic_angle') {
    // neighbours for the cubic: the keys around a and b (wrapping when the track loops, otherwise repeating the end keys)
    const pa = a > 0 ? a - 1 : looping ? n - 1 : a, nb = b < n - 1 ? b + 1 : looping ? 0 : b;
    const fwd = (i, j) => { const d = K[j].t - K[i].t; return d > 0 ? d : d + length; };     // time from key i forward to key j (wrapping)
    const preT = pa === a ? -span : -fwd(pa, a), postT = nb === b ? span * 2 : span + fwd(b, nb);
    return cubic(vt, K[a].v, K[b].v, K[pa].v, K[nb].v, w, span, preT, postT, angle);
  }
  return mix(vt, K[a].v, K[b].v, w, angle);
}
/** All values of an animation at time t: Map(trackId -> value). Method/audio/animation tracks are events (see crossedKeys). */
export function evaluate(anim, t) {
  const out = new Map(); if (!anim) return out;
  for (const tr of anim.tracks) { if (!tr.enabled || ['method', 'audio', 'animation'].includes(tr.type)) continue; const v = evalTrack(tr, t, anim.length, anim.loop); if (v !== null) out.set(tr.id, v); }
  return out;
}
/** keys of event tracks passed while playing from t0 to t1 (forward or backward, within one frame) */
export function crossedKeys(anim, t0, t1) {
  const out = []; if (!anim || t0 === t1) return out; const lo = Math.min(t0, t1), hi = Math.max(t0, t1), fwd = t1 > t0;
  for (const tr of anim.tracks) { if (!tr.enabled || !['method', 'audio', 'animation'].includes(tr.type)) continue;
    for (const k of tr.keys) if (fwd ? (k.t > lo && k.t <= hi) || (t0 === 0 && k.t === 0) : (k.t >= lo && k.t < hi)) out.push({ track: tr, key: k }); }
  return out;
}

// ---------------------------------------------------------------- the player (Godot AnimationPlayer playback rules)
/** advance time by dt (speed sign = direction); returns { t, ended, flipped } following the loop mode */
export function advance(anim, t, dt, dir) {
  const L = Math.max(1e-6, anim.length); let nt = t + dt * dir, ended = false, flipped = false;
  if (anim.loop === 'linear') { nt = ((nt % L) + L) % L; }
  else if (anim.loop === 'pingpong') { if (nt > L) { nt = L - (nt - L); flipped = true; } else if (nt < 0) { nt = -nt; flipped = true; } nt = Math.max(0, Math.min(L, nt)); }
  else if (nt >= L) { nt = L; ended = true; } else if (nt <= 0) { nt = 0; ended = dir < 0; }
  return { t: nt, ended, flipped };
}

// ---------------------------------------------------------------- editing helpers
export function snapTime(t, step) { return step > 0 ? Math.round(t / step) * step : t; }
export function trackLabel(tr) { const { node, sub } = splitPath(tr.path); return { node, sub: sub || TRACK_TYPES[tr.type].short }; }
/** remove keys that are not needed (same value as both neighbours on linear tracks), like Godot's Clean Up > Optimize */
export function optimizeTrack(tr, eps = 1e-4) {
  if (!('vt' in tr) || tr.keys.length < 3) return 0; const same = (a, b) => Array.isArray(a) ? a.every((v, i) => Math.abs(v - b[i]) < eps) : typeof a === 'number' ? Math.abs(a - b) < eps : a === b;
  let removed = 0; for (let i = tr.keys.length - 2; i > 0; i--) if (same(tr.keys[i].v, tr.keys[i - 1].v) && same(tr.keys[i].v, tr.keys[i + 1].v)) { tr.keys.splice(i, 1); removed++; }
  return removed;
}
/** a value that fits a value type (used when reading keys from files and MCP calls) */
export function coerce(vt, v) {
  const n = (x) => Number.isFinite(+x) ? +x : 0;
  switch (vt) {
    case 'float': return n(v); case 'int': return Math.round(n(v)); case 'bool': return !!v && v !== 'false' && v !== '0'; case 'string': return String(v ?? '');
    case 'vec2': return [0, 1].map(i => n(Array.isArray(v) ? v[i] : v?.[['x', 'y'][i]]));
    case 'vec3': return [0, 1, 2].map(i => n(Array.isArray(v) ? v[i] : v?.[['x', 'y', 'z'][i]]));
    case 'quat': return quatNorm([0, 1, 2, 3].map(i => n(Array.isArray(v) ? v[i] : v?.[['x', 'y', 'z', 'w'][i]]) || (i === 3 && !Array.isArray(v) && !v ? 1 : 0)));
    case 'color': return [0, 1, 2, 3].map(i => { const x = Array.isArray(v) ? v[i] : v?.[['r', 'g', 'b', 'a'][i]]; return x === undefined ? 1 : n(x); });
  }
  return v;
}
// Euler (degrees, Godot's YXZ order) <-> quaternion [x, y, z, w], for showing rotation tracks in degrees
export function eulerToQuat([x, y, z]) {
  const r = Math.PI / 180, cx = Math.cos(x * r / 2), sx = Math.sin(x * r / 2), cy = Math.cos(y * r / 2), sy = Math.sin(y * r / 2), cz = Math.cos(z * r / 2), sz = Math.sin(z * r / 2);
  return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
}
export function quatToEuler([x, y, z, w]) {
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - w * z), m13 = 2 * (x * z + w * y), m21 = 2 * (x * y + w * z), m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - w * x), m31 = 2 * (x * z - w * y), m33 = 1 - 2 * (x * x + y * y);
  const ex = Math.asin(Math.max(-1, Math.min(1, -m23))); let ey, ez;
  if (Math.abs(m23) < 0.9999999) { ey = Math.atan2(m13, m33); ez = Math.atan2(m21, m22); } else { ey = Math.atan2(-m31, m11); ez = 0; }
  const d = 180 / Math.PI; return [ex * d, ey * d, ez * d];
}

// ---------------------------------------------------------------- Auto-Loop: make the end of an animation flow into its start
const smooth = (x) => x * x * (3 - 2 * x);
/**
 * For every value track: the last `blend` seconds ease into the first key's value and a key at the end equals the start,
 * so idle / walk / run cycles loop without a jump. inPlace = paths of position_3d tracks whose forward travel (X/Z) is removed.
 * Sets the loop mode to Loop. Returns how many tracks changed.
 */
export function autoLoop(anim, { blend = 0.25, inPlace = [] } = {}) {
  const L = anim.length; let n = 0; blend = Math.max(0, Math.min(blend, L * 0.5));
  for (const tr of anim.tracks) {
    if (!(('vt' in tr) || tr.type === 'bezier') || !tr.keys.length || ['bool', 'string'].includes(tr.vt)) continue;
    const at = (t) => evalTrack({ ...tr, enabled: true }, t, L, 'none'); const vt = tr.type === 'bezier' ? 'float' : tr.vt;
    if (inPlace.includes(tr.path) && tr.type === 'position_3d') { const s0 = at(0), e0 = at(L), dx = e0[0] - s0[0], dz = e0[2] - s0[2]; for (const k of tr.keys) { const f = k.t / L; k.v = [k.v[0] - dx * f, k.v[1], k.v[2] - dz * f]; } }
    const start = at(0); if (findKey(tr, 0) < 0) setKey(tr, 0, start);
    if (blend > 0 && L - blend > 0) { if (findKey(tr, L - blend, 1e-3) < 0 && tr.keys.some(k => k.t > L - blend)) setKey(tr, +(L - blend).toFixed(4), at(L - blend));
      for (const k of tr.keys) if (k.t > L - blend + 1e-6) { const w = smooth(Math.min(1, (k.t - (L - blend)) / blend)); k.v = vt === 'quat' ? slerp(k.v, start, w) : Array.isArray(k.v) ? k.v.map((v, i) => v + (start[i] - v) * w) : vt === 'int' ? Math.round(k.v + (start - k.v) * w) : k.v + (start - k.v) * w; } }
    const k = setKey(tr, L, clone(start)); if ('e' in k) k.e = 1; tr.keys = tr.keys.filter(x => x.t <= L + 1e-6); n++;
  }
  anim.loop = 'linear'; return n;
}
