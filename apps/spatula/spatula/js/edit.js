// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// What happens when a property changes (gizmo, Inspector, Claude): the After Effects rule.
//  - The property already has a track in the current animation, or Auto-key is on  ->  a key is written at the playhead.
//  - Otherwise                                                                     ->  the node's own (rest) value changes.
// It also maps animation tracks to the nodes and properties they move (parseTrack), for the viewport and the Inspector.
import { P, resolvePath, objectPath, currentAnim, animByName, emit, is2D, uniqueAnimName } from './core/doc.js';
import { newTrack, setKey, evalTrack, findKey, newAnimation, clone, coerce } from './core/anim.js';
import { SET } from './bridge.js';

// rest values of the nodes inside models (filled by the viewport, which loaded them)
export const REST = { get: (o, inner) => null, blendNames: (o, inner) => [] };

export const PROPS3D = {
  position: { vt: 'vec3', track: 'position_3d', label: 'Position', unit: 'm' },
  quaternion: { vt: 'quat', track: 'rotation_3d', label: 'Rotation', unit: '°' },
  scale: { vt: 'vec3', track: 'scale_3d', label: 'Scale' },
  visible: { vt: 'bool', label: 'Visible' },
  expression: { vt: 'string', label: 'Expression', swap: true },
  fov: { vt: 'float', label: 'Field of view', unit: '°', cam: true },
  current: { vt: 'bool', label: 'Current', cam: true },
};
export const PROPS2D = {
  position: { vt: 'vec2', label: 'Position', unit: 'px' },
  rotation: { vt: 'float', label: 'Rotation', unit: '°', deg: true },
  scale: { vt: 'vec2', label: 'Scale' },
  skew: { vt: 'float', label: 'Skew', unit: '°', deg: true, adv: true },
  modulate: { vt: 'color', label: 'Modulate' },
  visible: { vt: 'bool', label: 'Visible' },
  z_index: { vt: 'int', label: 'Z Index', adv: true },
  offset: { vt: 'vec2', label: 'Offset', unit: 'px', adv: true, sprite: true },
  zoom: { vt: 'vec2', label: 'Zoom', cam: true }, current: { vt: 'bool', label: 'Current', cam: true },
  flip_h: { vt: 'bool', label: 'Flip H', sprite: true }, flip_v: { vt: 'bool', label: 'Flip V', sprite: true },
  expression: { vt: 'string', label: 'Expression', swap: true },
};
// ---------------------------------------------------------------- facial elements (expression swaps)
//  2D  a node marked as a swap group (o.swap): its children are the expressions, one visible at a time; the value is the child's name
//  3D  a face plane (o.faces[inner] = { options: [{ name, asset }] }): a mesh inside a model whose picture is swapped; the value is the option's name
/** the expressions a node offers: [{ value, label }] (empty when it is neither a swap group nor a face plane) */
export function swapOptions(t) {
  const o = t.obj; if (!o) return [];
  if (t.inner) return (o.faces?.[t.inner]?.options || []).map(x => ({ value: x.name, label: x.name }));
  if (!o.swap || !is2D(o)) return [];
  const pre = o.name.toLowerCase() + '_';
  return P.doc.objects.filter(c => c.parent === o.id).map(c => ({ value: c.name, label: c.name.toLowerCase().startsWith(pre) && c.name.length > pre.length ? c.name.slice(pre.length) : c.name }));
}
export const swapDefault = (t) => swapOptions(t)[0]?.value ?? '';
export function propDef(t, prop) {
  if (prop.startsWith('blend:')) return { vt: 'float', track: 'blend_shape', label: prop.slice(6), min: 0, max: 1 };
  if (t.inner && REST.get(t.obj, t.inner)?.kind === 'bone2d') return PROPS2D[prop];
  if (t.inner || !is2D(t.obj)) return PROPS3D[prop]; return PROPS2D[prop];
}
export function propsOf(t) {
  if (!t.obj) return [];
  if (t.inner) { const r = REST.get(t.obj, t.inner); if (!r) return []; if (r.kind === 'bone2d') return ['position', 'rotation', 'scale']; const k = r.kind === 'bone' || r.kind === 'node' || r.kind === 'mesh' ? ['position', 'quaternion', 'scale'] : [];
    if (r.kind !== 'bone' && r.kind !== 'skeleton') k.push('visible'); if (t.obj.faces?.[t.inner]) k.push('expression'); return [...k, ...REST.blendNames(t.obj, t.inner).map(n => 'blend:' + n)]; }
  if (is2D(t.obj)) return Object.entries(PROPS2D).filter(([, d]) => (!d.sprite || t.obj.type === 'sprite') && (!d.swap || t.obj.swap) && (!d.cam || t.obj.type === 'camera2d')).map(([k]) => k);
  return Object.keys(PROPS3D).filter(k => !PROPS3D[k].swap && (!PROPS3D[k].cam || t.obj.type === 'camera3d'));
}
export const nodePathOf = (t) => objectPath(t.obj) + (t.inner ? '/' + t.inner : '');
/** the Godot track (type + path) that animates a property */
export function trackSpec(t, prop) {
  const base = nodePathOf(t), d = propDef(t, prop) || {};
  if (prop.startsWith('blend:')) return { type: 'blend_shape', path: base + ':' + prop.slice(6), vt: 'float' };
  if (d.track) return { type: d.track, path: base, vt: d.vt };
  return { type: 'value', path: base + ':' + prop, vt: d.vt };
}
export function findTrack(anim, t, prop) {
  if (!anim) return null; const s = trackSpec(t, prop);
  return anim.tracks.find(tr => tr.path === s.path && tr.type === s.type) || anim.tracks.find(tr => tr.type === 'value' && tr.path === nodePathOf(t) + ':' + (prop === 'quaternion' ? 'quaternion' : prop)) || null;
}

// ---------------------------------------------------------------- track -> what it moves
const parsed = new Map();
export const clearParseCache = () => parsed.clear();
/** { obj, inner, prop, comp } for a track (null when its node is not in the scene) */
export function parseTrack(tr) {
  const key = tr.type + '|' + tr.path; if (parsed.has(key)) return parsed.get(key);
  const r = resolvePath(tr.path); let out = null;
  if (r.obj) {
    if (tr.type === 'position_3d' || tr.type === 'rotation_3d' || tr.type === 'scale_3d') out = { obj: r.obj, inner: r.inner + (r.sub ? ':' + r.sub : ''), prop: { position_3d: 'position', rotation_3d: 'quaternion', scale_3d: 'scale' }[tr.type], comp: -1 };
    else if (tr.type === 'blend_shape') out = { obj: r.obj, inner: r.inner, prop: 'blend:' + r.sub, comp: -1 };
    else if (tr.type === 'value' || tr.type === 'bezier') { const [prop, c] = r.sub.split(':'); out = { obj: r.obj, inner: r.inner, prop, comp: c ? 'xyzw'.indexOf(c) >= 0 ? 'xyzw'.indexOf(c) : 'rgba'.indexOf(c) : -1 }; if (out.prop === 'rotation_degrees') { out.prop = 'rotation'; out.deg = true; } }
    if (out && out.inner && !REST.get(out.obj, out.inner)) { /* the node is not loaded yet: keep it, the viewport skips it */ }
  }
  parsed.set(key, out); return out;
}

// ---------------------------------------------------------------- values
export function baseValue(t, prop) {
  const o = t.obj; if (!o) return null;
  if (prop === 'expression') { const v = t.inner ? o.nodes?.[t.inner]?.expression : o.props.expression; return v ?? swapDefault(t); }
  if (t.inner) { const ov = o.nodes?.[t.inner] || {}; if (prop.startsWith('blend:')) return ov.blend?.[prop.slice(6)] ?? 0; if (prop in ov) return clone(ov[prop]); const r = REST.get(o, t.inner); return r?.rest ? clone(r.rest[prop] ?? (prop === 'visible' ? true : null)) : (prop === 'visible' ? true : null); }
  return clone(o.props[prop]);
}
export function effectiveValue(t, prop, anim = currentAnim(), time = P.time) {
  const tr = findTrack(anim, t, prop); if (tr && tr.keys.length && tr.enabled) { const v = evalTrack(tr, time, anim.length, anim.loop); if (v !== null) return v; }
  return baseValue(t, prop);
}
function setBase(t, prop, v) {
  const o = t.obj;
  if (t.inner) { o.nodes ||= {}; const ov = (o.nodes[t.inner] ||= {}); if (prop.startsWith('blend:')) (ov.blend ||= {})[prop.slice(6)] = v; else ov[prop] = v; }
  else o.props[prop] = v;
}
/** RESET animation (Godot): the rest value of every animated property, so the game can go back to it */
function ensureReset(t, prop) {
  if (SET.reset_tracks === false) return; const cur = currentAnim(); if (!cur || cur.name === 'RESET') return;
  let reset = animByName('RESET'); if (!reset) { reset = newAnimation('RESET', { length: 0.001 }); P.doc.anims.unshift(reset); }
  if (findTrack(reset, t, prop)) return; const s = trackSpec(t, prop); const tr = newTrack(s.type, s.path, s.vt); setKey(tr, 0, baseValue(t, prop)); reset.tracks.push(tr);
}
export function addTrackFor(anim, t, prop) {
  const s = trackSpec(t, prop); const tr = newTrack(s.type, s.path, s.vt, { interp: SET.default_interp || 'linear' }); anim.tracks.push(tr); ensureReset(t, prop); clearParseCache(); return tr;
}
/** change a property; the caller made a checkpoint first. Returns 'key' or 'base'. */
export const MIRROR = { fn: null };   // mirror posing (mirrorpose.js): told about every write so a bone's partner follows
export function writeValue(t, prop, value, { forceKey = false } = {}) {
  const how = writeValue0(t, prop, value, forceKey); MIRROR.fn?.(t, prop, value, how);
  // one current camera per space (3D / 2D): switching one on switches the others off (keyed too when this one was keyed)
  if (prop === 'current' && value && !t.inner && /^camera/.test(t.obj?.type)) for (const c of P.doc.objects.filter(o => o.type === t.obj.type && o !== t.obj)) writeValue0({ obj: c, inner: '' }, 'current', false, how === 'key');
  return how;
}
function writeValue0(t, prop, value, forceKey) {
  const d = propDef(t, prop); if (d) value = coerce(d.vt, value);
  const anim = currentAnim(); let tr = findTrack(anim, t, prop);
  if (anim && (tr || forceKey || SET.autokey)) {
    if (!tr) tr = addTrackFor(anim, t, prop);
    const time = +P.time.toFixed(4); setKey(tr, time, value); if (time > anim.length) anim.length = +time.toFixed(3);
    emit('keys'); return 'key';
  }
  setBase(t, prop, value); return 'base';
}
export function insertKey(t, prop) { return writeValue(t, prop, effectiveValue(t, prop), { forceKey: true }); }
/** keys for the usual properties of a node: transforms (3D), position/rotation/scale (2D) */
export function insertTransformKeys(t) { const b2 = t.inner && REST.get(t.obj, t.inner)?.kind === 'bone2d'; const ps = !b2 && (t.inner || !is2D(t.obj)) ? ['position', 'quaternion', 'scale'] : ['position', 'rotation', 'scale']; for (const p of ps) insertKey(t, p); return ps.length; }
export const hasKeyNow = (tr) => tr && findKey(tr, P.time, 1e-3) >= 0;
export { uniqueAnimName };
