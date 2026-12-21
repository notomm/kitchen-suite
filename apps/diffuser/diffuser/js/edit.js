// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// One place that changes node properties, so the Inspector, the gizmo, G/R/S,
// keyboard keying and Claude (MCP) all follow the same Auto-key rules.
import { S, SET, bus } from './state.js';
import { P, node, currentAnim, checkpoint, markDirty } from './doc.js';
import { findTrack, addTrack, setKey, setRest, keyStoreValue, currentValueFor, newAnimation, PROPS } from './anim.js';
import { PL, setAnim } from './player.js';
import { toast, esc } from './ui.js';

const TRACK_FOR = { position: 'position_3d', rotation: 'rotation_3d', scale: 'scale_3d' };
export const trackTypeFor = (prop) => TRACK_FOR[prop] || 'value';

// the track (if any) of the current animation that drives this property
export function trackOf(nodeId, prop) {
  const a = currentAnim(); if (!a) return null;
  return findTrack(a, nodeId, trackTypeFor(prop), prop) || (TRACK_FOR[prop] ? findTrack(a, nodeId, 'value', prop) : null);
}
export function keyAtPlayhead(track) { return track ? track.keys.find((k) => Math.abs(k.t - S.time) < 1e-4) : null; }

// Make sure there is an animation to key into (Godot needs one too).
export function ensureAnim() {
  let a = currentAnim();
  if (!a) { a = newAnimation('idle'); setAnim(a.id); toast(`Created the animation <b>idle</b> to hold your keys.`); }
  return a;
}
// Insert a key for one property at the playhead, creating the track when needed.
export function insertKey(nodeId, prop, value, easing) {
  const a = ensureAnim();
  const type = trackTypeFor(prop);
  let tr = findTrack(a, nodeId, type, prop) || (TRACK_FOR[prop] ? findTrack(a, nodeId, 'value', prop) : null);
  if (!tr) tr = addTrack(a, nodeId, type, prop);
  const v = value !== undefined ? keyStoreValue(tr, value) : currentValueFor(tr, PL.ev);
  const t = SET.snapAnim && a.step > 0 ? Math.round(S.time / a.step) * a.step : S.time;
  const k = setKey(tr, t, v);
  if (easing !== undefined && tr.type !== 'bezier') k.e = +easing;
  if (t > a.length) a.length = Math.ceil(t * 10) / 10;
  return tr;
}

// value is in display units (rotation in degrees). Returns 'rest' | 'keyed' | 'animated'.
// The caller makes the checkpoint (once per gesture) and calls markDirty.
export function setProp(nodeId, prop, value) {
  const n = node(nodeId); if (!n) return 'rest';
  const a = currentAnim();
  const tr = trackOf(nodeId, prop);
  if (SET.autoKey) { insertKey(nodeId, prop, value); return 'keyed'; }
  if (tr) {
    const k = keyAtPlayhead(tr);
    if (k) { k.v = keyStoreValue(tr, value); return 'keyed'; }
    // already animated: by default the change becomes a key (Blender's "only available" auto-key)
    if (SET.keyAnimated) { insertKey(nodeId, prop, value); return 'keyed'; }
    setRest(n, prop, value);
    return 'animated';
  }
  setRest(n, prop, value);
  return 'rest';
}
let warnedAt = 0;
export function warnAnimated(prop) {
  if (Date.now() - warnedAt < 4000) return; warnedAt = Date.now();
  toast(`<b>${esc(PROPS[prop]?.label || prop)}</b> is animated, so the timeline sets it again. Turn on <b>Auto-key</b>, press the key icon (<kbd>I</kbd>), or turn on Preferences ▸ Animation ▸ <i>Changing a property that is already animated writes a key</i>.`, 'warn');
}
// one-call helper: checkpoint, set, mark dirty, warn
export function changeProp(ids, prop, valueFn) {
  checkpoint();
  let animated = false;
  for (const id of ids) { const r = setProp(id, prop, valueFn(node(id))); if (r === 'animated') animated = true; }
  markDirty();
  if (animated) warnAnimated(prop);
}
// I in the viewport: key position, rotation and scale of the selection (Blender's "Insert keyframe")
export function keyTransforms(ids = S.sel) {
  if (!ids.length) { toast('Select a node first, then press <kbd>I</kbd> to insert keys.'); return; }
  checkpoint();
  for (const id of ids) for (const p of ['position', 'rotation', 'scale']) insertKey(id, p);
  markDirty();
  toast(`Inserted position, rotation and scale keys at ${S.time.toFixed(2)} s.`);
}
