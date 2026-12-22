// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Facial rigging (Rigging ▸ Face): a model's blend shapes (glTF morph targets) are matched to ONE list of face controls,
// the 52 ARKit names, whatever naming the model uses (ARKit, VRM 0/1, VRoid "Fcl_", Character Creator, MetaHuman
// "CTRL_expressions_", Oculus visemes, plain "blink" / "jawOpen"). Presets, sliders and face mocap all speak ARKit.
// A model without blend shapes can get a small bone face rig instead (jaw, eyes, brows, lip corners); morph targets are
// never touched by it. Document data: o.face = { remap: { shape name: control or '' } } (the manual remap); face bones are
// ordinary rig3d bones with a "face" field (rig3d.applyRig gives them their patch of skin).
import * as THREE from '../vendor/three.module.js';
import { $, $$, esc, toast } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, checkpoint, markDirty, currentAnim } from './core/doc.js';
import { newTrack, setKey, optimizeTrack } from './core/anim.js';
import { REST, writeValue, effectiveValue, trackSpec } from './edit.js';
import { entryOf, invalidate } from './viewport.js';
import { faceFalloff } from './rig3d.js';
export { faceFalloff };

const S = (b) => [b + 'Left', b + 'Right'];
export const ARKIT = [...S('eyeBlink'), ...S('eyeLookDown'), ...S('eyeLookIn'), ...S('eyeLookOut'), ...S('eyeLookUp'), ...S('eyeSquint'), ...S('eyeWide'),
  'jawForward', 'jawLeft', 'jawRight', 'jawOpen', 'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthLeft', 'mouthRight', ...S('mouthSmile'), ...S('mouthFrown'),
  ...S('mouthDimple'), ...S('mouthStretch'), 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', ...S('mouthPress'), ...S('mouthLowerDown'),
  ...S('mouthUpperUp'), ...S('browDown'), 'browInnerUp', ...S('browOuterUp'), 'cheekPuff', ...S('cheekSquint'), ...S('noseSneer'), 'tongueOut'];
// whole-face shapes some models have instead of (or besides) the ARKit set: VRM presets and visemes
export const EXTRA = ['blink', 'aa', 'ih', 'ou', 'ee', 'oh', 'happy', 'angry', 'sad', 'surprised'];
export const SLOTS = [...ARKIT, ...EXTRA];
export const REGIONS = { eyes: 'Eyes', brows: 'Brows', mouth: 'Mouth / Jaw' };
export const regionOf = (s) => /^eye|^blink$/.test(s) ? 'eyes' : /^brow/.test(s) ? 'brows' : /^(happy|angry|sad|surprised)$/.test(s) ? 'all' : 'mouth';
const XL = { blink: 'Blink (both eyes)', aa: 'Viseme A', ih: 'Viseme I', ou: 'Viseme U', ee: 'Viseme E', oh: 'Viseme O' };
const label = (s) => XL[s] || s.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()).replace(/ Left$/, ' L').replace(/ Right$/, ' R');

// ---------------------------------------------------------------- naming standards → ARKit
const SYN = { eyeclose: 'eyeBlink', eyesclosed: 'eyeBlink', eyeblink: 'eyeBlink', blink: 'eyeBlink', browraiseinner: 'browInnerUp', browinnerup: 'browInnerUp',
  browraiseouter: 'browOuterUp', browouterup: 'browOuterUp', browdrop: 'browDown', browlower: 'browDown', browdown: 'browDown', smile: 'mouthSmile', mouthsmile: 'mouthSmile',
  frown: 'mouthFrown', mouthfrown: 'mouthFrown', mouthopen: 'jawOpen', jawdrop: 'jawOpen', jawopen: 'jawOpen', cheekraise: 'cheekSquint', cheeksquint: 'cheekSquint',
  cheekpuff: 'cheekPuff', nosewrinkle: 'noseSneer', nosesneer: 'noseSneer', pucker: 'mouthPucker', funnel: 'mouthFunnel', tongueextend: 'tongueOut', tongueout: 'tongueOut' };
const ONE = { a: 'aa', aa: 'aa', i: 'ih', ih: 'ih', u: 'ou', ou: 'ou', e: 'ee', ee: 'ee', o: 'oh', oh: 'oh', blink: 'blink', eyeclose: 'blink', joy: 'happy', happy: 'happy',
  fun: 'happy', relaxed: 'happy', smile: ['mouthSmileLeft', 'mouthSmileRight'], frown: ['mouthFrownLeft', 'mouthFrownRight'], angry: 'angry', sorrow: 'sad', sad: 'sad',
  surprised: 'surprised', surprise: 'surprised', lookup: S('eyeLookUp'), lookdown: S('eyeLookDown'), lookleft: ['eyeLookOutLeft', 'eyeLookInRight'], lookright: ['eyeLookInLeft', 'eyeLookOutRight'] };
const ARK = new Map(); for (const a of ARKIT) { const m = /^(.*?)(Left|Right)$/.exec(a); if (m && !/^(jaw|mouth)$/.test(m[1])) ARK.set(m[1].toLowerCase(), m[1]); else ARK.set(a.toLowerCase(), a); }
/** the face control(s) a blend shape name stands for: [] when it is not recognised */
export function canonFace(name) {
  let s = String(name).replace(/^.*[|:]/, '').trim(); const dot = s.split('.'); if (dot.length > 1) s = /^(L|R|l|r)$/.test(dot[dot.length - 1]) ? dot.slice(-2).join('.') : dot[dot.length - 1];
  const fcl = /^Fcl_(EYE|MTH|ALL|BRW|HA)_(.+)$/i.exec(s); if (fcl) s = (/eye/i.test(fcl[1]) ? 'eye_' : /brw/i.test(fcl[1]) ? 'brow_' : '') + fcl[2];
  s = s.replace(/^(A\d\d_|BS_|ARKit_|CTRL_expressions_|blendShape\d*_|viseme_|v_|shape_)/i, '');
  if (/^look(up|down|left|right)$/i.test(s.replace(/[^A-Za-z]/g, ''))) return [].concat(ONE[s.replace(/[^A-Za-z]/g, '').toLowerCase()]);
  const exact = ARKIT.find(a => a.toLowerCase() === s.replace(/[^A-Za-z]/g, '').toLowerCase()); if (exact) return [exact];
  let side = '', m;
  if ((m = /^(.+?)[\s._-]*(Left|Right)$/.exec(s)) || (m = /^(.+?)[\s._-]*([LR])$/.exec(s)) || (m = /^(.+?)[._-]([lr])$/.exec(s))) { s = m[1]; side = m[2][0].toUpperCase() === 'L' ? 'Left' : 'Right'; }
  else if ((m = /^(Left|Right|L|R)[\s._-]+(.+)$/.exec(s)) || (m = /^(left|right)(?=[A-Z])(.+)$/.exec(s))) { side = m[1][0].toUpperCase() === 'L' ? 'Left' : 'Right'; s = m[2]; }
  const k = s.replace(/[^A-Za-z0-9]/g, '').toLowerCase(); if (!k) return [];
  if (side) { const b = SYN[k] || ARK.get(k); if (!b) return []; if (ARKIT.includes(b + side)) return [b + side]; return ARKIT.includes(b) ? [b] : []; }
  if (ONE[k]) return [].concat(ONE[k]);
  const b = SYN[k] || ARK.get(k); if (!b) return []; if (ARKIT.includes(b)) return [b]; return ARKIT.includes(b + 'Left') ? [b + 'Left', b + 'Right'] : [];
}

// ---------------------------------------------------------------- a model's face controls
/** { mode: 'blend' | 'bones' | 'none', map: control → [{ inner, shape }], shapes: [{ inner, shape, slot }], bones: rig3d face bones, why } */
export function faceInfo(o) {
  const e = o?.type === 'model' && entryOf(o); if (!e?.inst) return { mode: 'none', map: {}, shapes: [], bones: [], why: 'loading' };
  const remap = o.face?.remap || {}, map = {}, shapes = [];
  for (const [inner, ent] of e.inst.index) { const n = ent.node; if (!n?.isMesh || !n.morphTargetDictionary) continue;
    for (const shape of Object.keys(n.morphTargetDictionary)) { const slots = shape in remap ? (remap[shape] ? [remap[shape]] : []) : canonFace(shape);
      shapes.push({ inner, shape, slot: slots.join(' + ') }); for (const s of slots) (map[s] ||= []).push({ inner, shape }); } }
  const bones = (o.rig3d?.bones || []).filter(b => b.face);
  return { mode: shapes.length ? 'blend' : bones.length ? 'bones' : 'none', map, shapes, bones, e };
}
export const faceReady = (o) => { const f = faceInfo(o); return f.mode === 'bones' || Object.keys(f.map).length > 0; };
/** what a control is worth in a face state (control → 0–1): whole-face shapes follow their ARKit parts when the model lacks those */
function valueFor(slot, st, map) {
  if (slot in st) return st[slot]; if (!EXTRA.includes(slot)) return 0;
  const avg = (a, b) => ((st[a] || 0) + (st[b] || 0)) / 2, has = (s) => !!map[s];
  switch (slot) {
    case 'blink': return has('eyeBlinkLeft') ? 0 : avg('eyeBlinkLeft', 'eyeBlinkRight');
    case 'aa': return has('jawOpen') ? 0 : st.jawOpen || 0;
    case 'oh': return has('mouthFunnel') ? 0 : st.mouthFunnel || 0;
    case 'ou': return has('mouthPucker') ? 0 : st.mouthPucker || 0;
    case 'ee': return has('mouthStretchLeft') ? 0 : avg('mouthStretchLeft', 'mouthStretchRight');
    case 'happy': return has('mouthSmileLeft') ? 0 : avg('mouthSmileLeft', 'mouthSmileRight');
    case 'sad': return has('mouthFrownLeft') ? 0 : avg('mouthFrownLeft', 'mouthFrownRight');
    case 'angry': return has('browDownLeft') ? 0 : avg('browDownLeft', 'browDownRight');
    case 'surprised': return has('eyeWideLeft') || has('browInnerUp') ? 0 : ((st.browInnerUp || 0) + avg('eyeWideLeft', 'eyeWideRight')) / 2;
    default: return 0;
  }
}
// the controls a bone face rig answers to
export const BONE_SLOTS = ['jawOpen', 'jawLeft', 'jawRight', 'jawForward', ...S('eyeBlink'), ...S('eyeWide'), ...S('eyeSquint'), ...S('eyeLookUp'), ...S('eyeLookDown'), ...S('eyeLookIn'), ...S('eyeLookOut'),
  'browInnerUp', ...S('browOuterUp'), ...S('browDown'), ...S('mouthSmile'), ...S('mouthFrown'), ...S('mouthStretch'), 'mouthPucker', 'mouthFunnel', ...S('mouthUpperUp'), ...S('mouthLowerDown')];
const BONE_REGION = { jaw: 'mouth', lip: 'mouth', eye: 'eyes', brow: 'brows' };
const D = THREE.MathUtils.degToRad;
/** a face state → the face bones' transforms: [{ name, region, position, quaternion, scale }] (rest values plus the expression) */
export function boneFace(o, st) {
  const f = faceInfo(o), out = [], g = (s) => st[s] || 0;
  const jo = Math.max(0, g('jawOpen') * (1 - g('mouthClose')) - 0.5 * g('mouthPucker'));   // a kiss (pucker) or closed lips keep the jaw nearly shut
  for (const b of f.bones) { const ent = boneEntry(f.e, b.name); if (!ent) continue; const r = ent.rest, h = b.face.h || 0.25, L = /^Left/.test(b.name) ? 1 : -1;
    const pos = new THREE.Vector3().fromArray(r.position), q = new THREE.Quaternion().fromArray(r.quaternion), sc = new THREE.Vector3().fromArray(r.scale), e = new THREE.Euler(0, 0, 0, 'YXZ'), side = L > 0 ? 'Left' : 'Right';
    if (b.face.kind === 'jaw') { e.set(D(22) * jo, D(8) * (g('jawLeft') - g('jawRight')), 0, 'YXZ'); pos.z += 0.03 * h * g('jawForward'); }
    else if (b.face.kind === 'eye') { const out_ = g('eyeLookOut' + side) - g('eyeLookIn' + side); e.set(-D(20) * (g('eyeLookUp' + side) - g('eyeLookDown' + side)), D(25) * out_ * L, 0, 'YXZ');
      sc.y *= Math.max(0.08, 1 - 0.9 * g('eyeBlink' + side) + 0.15 * g('eyeWide' + side) - 0.2 * g('eyeSquint' + side)); }
    else if (b.face.kind === 'brow') { pos.y += 0.03 * h * (0.5 * g('browInnerUp') + 0.6 * g('browOuterUp' + side) - 0.8 * g('browDown' + side)); e.set(0, 0, L * D(10 * g('browDown' + side) - 8 * g('browInnerUp')), 'YXZ'); }
    else if (b.face.kind === 'lip') { const up = g('mouthSmile' + side) - 0.8 * g('mouthFrown' + side) + 0.3 * g('mouthUpperUp' + side) - 0.3 * g('mouthLowerDown' + side), wide = 0.6 * g('mouthStretch' + side) + 0.3 * g('mouthSmile' + side) - 0.6 * g('mouthPucker') - 0.4 * g('mouthFunnel');
      pos.x += 0.03 * h * wide * L; pos.y += 0.04 * h * up;   // offsets scale with the head (h): a full smile lifts a corner about 1 cm on an adult head pos.z += 0.012 * h * g('mouthPucker');
      // a lip corner goes a third of the way the jaw takes the chin and a little outwards (an open mouth widens)
      const jaw = f.bones.find(x => x.face.kind === 'jaw'); if (jaw && b.parent !== jaw.name) { const pv = new THREE.Vector3(...jaw.head), rel = new THREE.Vector3(...b.head).sub(pv);
        pos.add(rel.clone().applyEuler(new THREE.Euler(D(22) * jo, D(8) * (g('jawLeft') - g('jawRight')), 0, 'YXZ')).sub(rel).multiplyScalar(0.35)); pos.x += 0.01 * h * jo * L; } }
    q.multiply(new THREE.Quaternion().setFromEuler(e));
    out.push({ name: b.name, region: BONE_REGION[b.face.kind] || 'mouth', position: pos.toArray().map(x => +x.toFixed(6)), quaternion: q.toArray().map(x => +x.toFixed(6)), scale: sc.toArray().map(x => +x.toFixed(6)) }); }
  return out;
}
const boneEntry = (e, name) => { for (const [key, ent] of e?.inst?.index || []) if (ent.kind === 'bone' && ent.node?.name === name) return { ...ent, key }; return null; };
/** write a face state on the model (the caller made a checkpoint): blend shapes or face bones; key = key it at the current time */
export function setFace(o, st, { key = false, regions = null, only = null } = {}) {
  const f = faceInfo(o), ok = (r) => !regions || r === 'all' || regions.includes(r); let keyed = false;
  if (f.mode === 'blend') { for (const [slot, list] of Object.entries(f.map)) { if (!ok(regionOf(slot)) || (only && !only.includes(slot))) continue; const v = +valueFor(slot, st, f.map).toFixed(4);
    for (const { inner, shape } of list) keyed = writeValue({ obj: o, inner }, 'blend:' + shape, v, { forceKey: key }) === 'key' || keyed; } }
  else if (f.mode === 'bones') for (const b of boneFace(o, st)) { if (!ok(b.region)) continue; const t = { obj: o, inner: boneEntry(f.e, b.name).key };
    for (const p of ['position', 'quaternion', 'scale']) keyed = writeValue(t, p, b[p], { forceKey: key }) === 'key' || keyed; }
  (o.face ||= {}).state = { ...st }; if (keyed) emit('keys'); markDirty('props'); emit('props'); invalidate(); return keyed;
}
/** the face's current state: read back from the blend shapes (at the current time), else the last state set on the face bones */
export function faceState(o) {
  const f = faceInfo(o); if (f.mode !== 'blend') return { ...(o.face?.state || {}) }; const st = {};
  for (const [slot, list] of Object.entries(f.map)) st[slot] = +effectiveValue({ obj: o, inner: list[0].inner }, 'blend:' + list[0].shape) || 0;
  return st;
}

// ---------------------------------------------------------------- expression presets (ARKit weights; alt = whole-face shapes)
const B2 = (b, v) => ({ [b + 'Left']: v, [b + 'Right']: v });
export const PRESETS = [
  { name: 'Neutral', k: {}, alt: {} },
  { name: 'Smile', k: { ...B2('mouthSmile', 0.8), ...B2('cheekSquint', 0.4), ...B2('eyeSquint', 0.2) }, alt: { happy: 1 } },
  { name: 'Frown', k: { ...B2('mouthFrown', 0.8), ...B2('browDown', 0.3), mouthShrugLower: 0.3 }, alt: { sad: 0.6 } },
  { name: 'Blink', k: B2('eyeBlink', 1), alt: { blink: 1 } },
  { name: 'Surprised', k: { browInnerUp: 0.9, ...B2('browOuterUp', 0.8), ...B2('eyeWide', 0.7), jawOpen: 0.35 }, alt: { surprised: 1 } },
  { name: 'Angry', k: { ...B2('browDown', 0.9), ...B2('eyeSquint', 0.4), ...B2('noseSneer', 0.5), ...B2('mouthPress', 0.4), ...B2('mouthFrown', 0.3) }, alt: { angry: 1 } },
  { name: 'Sad', k: { browInnerUp: 0.7, ...B2('mouthFrown', 0.6), ...B2('eyeSquint', 0.1), mouthShrugLower: 0.2 }, alt: { sad: 1 } },
  { name: 'A', k: { jawOpen: 0.6 }, alt: { aa: 1 }, viseme: true },
  { name: 'E', k: { jawOpen: 0.25, ...B2('mouthStretch', 0.55) }, alt: { ee: 1 }, viseme: true },
  { name: 'I', k: { jawOpen: 0.12, ...B2('mouthSmile', 0.3), ...B2('mouthStretch', 0.4) }, alt: { ih: 1 }, viseme: true },
  { name: 'O', k: { jawOpen: 0.35, mouthFunnel: 0.7 }, alt: { oh: 1 }, viseme: true },
  { name: 'U', k: { jawOpen: 0.1, mouthPucker: 0.9 }, alt: { ou: 1 }, viseme: true }];
/** the state a preset gives this model: its ARKit weights, or its whole-face shape when the model has none of those */
export function presetState(o, p) { const f = faceInfo(o); return f.mode === 'blend' && !Object.keys(p.k).some(s => f.map[s]) && Object.keys(p.alt).some(s => f.map[s]) ? { ...p.alt } : { ...p.k }; }
export function applyPreset(o, name) {
  const p = PRESETS.find(x => x.name === name); if (!p) return false; checkpoint('Face: ' + name);
  const keyed = setFace(o, presetState(o, p), { key: !!currentAnim() });
  toast(keyed ? `“${name}” keyed at ${P.time.toFixed(2)} s` : `“${name}” set${currentAnim() ? '' : ' (no animation open: it is the rest face; open or make an animation to key it)'}`); return true;
}

// ---------------------------------------------------------------- bone face rig (models without blend shapes)
const FACE_BONES = ['Jaw', 'LeftEye', 'RightEye', 'LeftBrow', 'RightBrow', 'LeftLipCorner', 'RightLipCorner'];
/** add the bone face rig to a model rigged in Spatula (its Head bone), or make a head-only rig for a lone head.
 *  Returns null when done, else why not. Blend shapes are never touched. */
export function addFaceBones(o) {
  const e = entryOf(o); if (!e?.inst) return 'the model is still loading';
  if (faceInfo(o).shapes.length) return 'this model has blend shapes: its face uses them';
  const own = [...e.inst.index.values()].some(x => x.kind === 'bone');
  if (own && !o.rig3d) return 'this model came with its own skeleton: add a jaw and eye bones (or blend shapes) in your 3D program';
  const root = e.inst.root; root.updateMatrixWorld(true); const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert(), pts = [], v = new THREE.Vector3();
  root.traverse(m => { if (!m.isMesh) return; const M = new THREE.Matrix4().multiplyMatrices(toRoot, m.matrixWorld), p = m.geometry.attributes.position, st = Math.max(1, Math.floor(p.count / 60000));
    for (let i = 0; i < p.count; i += st) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(M).toArray()); });
  if (!pts.length) return 'the model has no mesh';
  let bones = o.rig3d?.bones ? JSON.parse(JSON.stringify(o.rig3d.bones)) : [];
  let head = bones.find(b => b.name === 'Head');
  if (!head) { if (bones.length) return 'the skeleton has no bone named “Head” (rename the head bone in Edit skeleton, then try again)';
    const lo = pts.reduce((a, p) => Math.min(a, p[1]), Infinity), hi = pts.reduce((a, p) => Math.max(a, p[1]), -Infinity), cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[2], 0) / pts.length;
    head = { name: 'Head', parent: null, head: [cx, lo, cz], tail: [cx, hi, cz] }; bones = [head]; }
  const top = (bones.find(b => b.name === 'HeadTop_End') || head).tail[1], chin = head.head[1], h = Math.max(1e-3, top - chin), cx = head.head[0];
  const near = (x, y, w) => { let z = -Infinity; for (const p of pts) if (Math.abs(p[0] - x) < w && Math.abs(p[1] - y) < w && p[2] > z) z = p[2]; return z; };
  let nose = { y: chin + 0.3 * h, z: -Infinity }; for (const p of pts) if (p[1] > chin + 0.2 * h && p[1] < chin + 0.55 * h && Math.abs(p[0] - cx) < 0.06 * h && p[2] > nose.z) nose = { y: p[1], z: p[2] };
  if (!isFinite(nose.z)) nose.z = head.head[2] + 0.4 * h; const off = Math.max(-0.08 * h, Math.min(0.08 * h, nose.y - (chin + 0.3 * h)));
  const Y = (k) => chin + k * h + off, front = (x, y) => { const z = near(x, y, 0.035 * h); return isFinite(z) ? z : nose.z - 0.05 * h; };
  // the line between the lips: in the middle of the face, the deepest point between the two lip bulges (else a guess)
  let seam = Y(0.17); { const bins = new Map(), st = 0.005 * h, C = pts.filter(p => Math.abs(p[0] - cx) < 0.012 * h && p[1] > Y(0.06) && p[1] < Y(0.28));
    // only the front surface (points inside the mouth, behind a lip at the same height, would make false dips)
    const front = C.filter(p => !C.some(q => Math.abs(q[1] - p[1]) < 0.003 * h && q[2] > p[2] + 0.012 * h));
    for (const p of front) { const k = Math.round(p[1] / st); bins.set(k, Math.max(bins.get(k) ?? -Infinity, p[2])); }
    const ks = [...bins.keys()].sort((a, b) => a - b); let best = null;
    for (let i = 1; i + 1 < ks.length; i++) { const z = bins.get(ks[i]), up = Math.max(...ks.slice(i + 1).map(k => bins.get(k))), dn = Math.max(...ks.slice(0, i).map(k => bins.get(k))), depth = Math.min(up, dn) - z;
      if (depth > 0.004 * h) { const y = ks[i] * st, far = Math.abs(y - Y(0.17)); if (!best || far < best.far) best = { far, y }; } }   // the dip nearest the usual mouth height (not the philtrum's or the one under the nose)
    if (best) seam = best.y;
    // closed lips meet in a crease a little behind the front: the deepest middle point near the dip is where they part
    let cr = null; for (const p of pts) if (Math.abs(p[0] - cx) < 0.006 * h && Math.abs(p[1] - seam) < 0.008 * h && p[2] > nose.z - 0.1 * h && (!cr || p[2] < cr[2])) cr = p;
    if (cr) seam = cr[1] + 0.0008 * h; }
  const eyeY = Y(0.47), browY = Y(0.58), mouthY = seam, pivot = [cx, Y(0.36), nose.z - 0.45 * h];   // the jaw hinge sits in front of the ears, well behind the lips
  let added = 0; const add = (name, parent, hd, tl, face) => { if (bones.some(b => b.name === name)) return; added++; bones.push({ name, parent, head: hd.map(x => +x.toFixed(5)), tail: tl.map(x => +x.toFixed(5)), face: { ...face, h: +h.toFixed(5) } }); };
  add('Jaw', 'Head', pivot, [cx, chin + 0.02 * h, front(cx, chin + 0.05 * h)], { kind: 'jaw', mouth: +mouthY.toFixed(5), chin: +chin.toFixed(5), cw: +(0.09 * h).toFixed(5) });
  for (const L of [1, -1]) { const s = L > 0 ? 'Left' : 'Right';
    const ex = cx + 0.135 * h * L, ez = front(ex, eyeY) - 0.06 * h; add(s + 'Eye', 'Head', [ex, eyeY, ez], [ex, eyeY, ez + 0.06 * h], { kind: 'eye', r: +(0.07 * h).toFixed(5) });
    const bx = cx + 0.13 * h * L, bz = front(bx, browY) - 0.015 * h; add(s + 'Brow', 'Head', [bx, browY, bz], [bx, browY, bz + 0.04 * h], { kind: 'brow', r: +(0.1 * h).toFixed(5), eyeY: +eyeY.toFixed(5) });
    const lx = cx + 0.09 * h * L, lz = front(lx, mouthY) - 0.015 * h; add(s + 'LipCorner', 'Head', [lx, mouthY, lz], [lx, mouthY, lz + 0.04 * h], { kind: 'lip', r: +(0.05 * h).toFixed(5), cx: +cx.toFixed(5) }); }
  if (!added) return `${o.name} already has its face bones (Jaw, eyes, brows, lip corners): remove them first to make them again`;
  checkpoint('Add face bones'); o.rig3d = { ...(o.rig3d || { smooth: 2, manual: true }), bones, ver: (o.rig3d?.ver || 0) + 1 }; markDirty('rig'); markDirty('objects'); return null;
}
export const removeFaceBones = (o) => { if (!o.rig3d?.bones?.some(b => b.face)) return; checkpoint('Remove face bones'); const keep = o.rig3d.bones.filter(b => !b.face);
  if (!keep.length || (keep.length === 1 && o.rig3d.manual && !o.rig3d.markers)) delete o.rig3d; else o.rig3d = { ...o.rig3d, bones: keep, ver: (o.rig3d.ver || 0) + 1 }; delete o.face?.state; markDirty('rig'); markDirty('objects'); };

// ---------------------------------------------------------------- face mocap: MediaPipe blendshape frames → keys
/**
 * frames: [{ t, bs: { ARKit name: 0–1 } | null }] (facetrack.js; a frame without a face holds the one before). opt = { fps, smooth (frames), dead (0–0.3), neutral (bs of a
 * neutral face), gain (strength: the tracker's values are multiplied, so strong expressions reach full), regions: ['eyes', 'brows', 'mouth'] }. Writes keys into `anim`, replacing only the tracks of the face controls
 * of those regions: body keys and other regions stay. Returns the number of tracks written.
 */
export function faceBake(o, anim, frames, { smooth: sm = 2, dead = 0.04, gain = 1, neutral = null, regions = ['eyes', 'brows', 'mouth'], merge = false } = {}) {
  const f = faceInfo(o); if (f.mode === 'none') throw new Error(`${o.name} has no face controls (Rigging ▸ Face: blend shapes or face bones)`);
  const n = frames.length, cur = {}; const series = Object.fromEntries(ARKIT.map(s => [s, new Float32Array(n)]));
  frames.forEach((fr, i) => { for (const s of ARKIT) { let x = fr?.bs?.[s]; if (x === undefined) x = cur[s] || 0; cur[s] = x; const z = neutral?.[s] || 0;
    x = z < 0.95 ? Math.max(0, (x - z) / (1 - z)) : 0; x = x < dead ? 0 : Math.min(1, (x - dead) / (1 - dead) * gain); series[s][i] = x; } });
  if (sm > 0) for (const s of ARKIT) { const a = series[s], b = new Float32Array(n); for (let i = 0; i < n; i++) { let t = 0, k = 0; for (let j = Math.max(0, i - sm); j <= Math.min(n - 1, i + sm); j++) { t += a[j]; k++; } b[i] = t / k; } series[s] = b; }
  const ok = (r) => r === 'all' ? regions.length === 3 : regions.includes(r), times = frames.map((fr, i) => +(fr?.t ?? i / 30).toFixed(4)), stAt = (i) => Object.fromEntries(ARKIT.map(s => [s, series[s][i]]));
  const out = new Map(), put = (t, prop, i, v) => { const sp = trackSpec(t, prop), id = sp.type + '|' + sp.path; let tr = out.get(id); if (!tr) out.set(id, tr = newTrack(sp.type, sp.path, sp.vt, { interp: 'linear' })); setKey(tr, times[i], v); };
  for (let i = 0; i < n; i++) { const st = stAt(i);
    if (f.mode === 'blend') { for (const [slot, list] of Object.entries(f.map)) if (ok(regionOf(slot))) for (const { inner, shape } of list) put({ obj: o, inner }, 'blend:' + shape, i, +valueFor(slot, st, f.map).toFixed(4)); }
    else for (const b of boneFace(o, st)) if (ok(b.region)) { const t = { obj: o, inner: boneEntry(f.e, b.name).key }; for (const p of ['position', 'quaternion', 'scale']) put(t, p, i, b[p]); } }
  // merge: only the time span of these frames is replaced (lip-sync into a cutscene keeps the keys before and after)
  const t0 = times[0] ?? 0, t1 = times[n - 1] ?? 0, ids = [];
  if (merge) for (const [id, tr] of out) { optimizeTrack(tr, 1e-4); const old = anim.tracks.find(x => x.type + '|' + x.path === id);
    if (old) { old.keys = old.keys.filter(k => k.t < t0 - 1e-6 || k.t > t1 + 1e-6).concat(tr.keys).sort((a, b) => a.t - b.t); ids.push(old.id); } else { anim.tracks.push(tr); ids.push(tr.id); } }
  else { anim.tracks = anim.tracks.filter(tr => !out.has(tr.type + '|' + tr.path)); for (const tr of out.values()) { optimizeTrack(tr, 1e-4); anim.tracks.push(tr); ids.push(tr.id); } }
  faceBake.ids = ids;
  anim.length = Math.max(anim.length || 0, times[n - 1] || 0); return out.size;
}

// ---------------------------------------------------------------- the Face section of the Rigging panel
// one element kept across the panel's redraws, so a slider being dragged is never replaced under the pointer
let EL = null, CUR = null, FILTER = '', OPEN = false, REMAP = false;
export function faceSection(o) {
  if (!EL) { EL = document.createElement('div'); EL.className = 'facesec'; for (const ev of ['time', 'keys', 'props']) on(ev, () => refreshSliders()); }
  const f = faceInfo(o), sig = [o.id, f.mode, f.shapes.length, f.bones.length, JSON.stringify(o.face?.remap || {}), REMAP, OPEN].join('|');
  if (sig !== CUR) { CUR = sig; draw(o, f); } else refreshSliders(); return EL;
}
function draw(o, f) {
  const known = Object.keys(f.map), unk = f.shapes.filter(s => !s.slot), slots = f.mode === 'blend' ? SLOTS.filter(s => f.map[s]) : f.mode === 'bones' ? BONE_SLOTS : [];
  const pill = f.mode === 'blend' ? `<span class="chip live">${ic('smile', 11)} ${f.shapes.length} blend shapes · ${known.length} face controls</span>`
    : f.mode === 'bones' ? `<span class="chip">${ic('bone', 11)} No blend shapes detected — using Bone Rig fallback (${f.bones.length} face bones)</span>`
    : `<span class="chip warn">${ic('circle-slash', 11)} No blend shapes detected</span>`;
  let h = `<div class="sect sm" data-doc="face-rig">${ic('smile', 13)} Face</div><div class="row wrap">${pill}</div>`;
  if (f.mode === 'none') h += `<div class="hint">This model has no blend shapes (morph targets). Add a small <b>bone face rig</b>: a jaw, two eyes, two brows and two lip corners, weighted to the head's skin, driven by the same presets, sliders and face mocap. Its body rig is not changed.</div>
    <div class="row"><button data-fbones>${ic('bone', 14)} Add face bones</button></div>`;
  else {
    if (f.mode === 'blend' && unk.length) h += `<div class="xwarn">${ic('triangle-alert', 14)} <span>${unk.length} blend shape${unk.length > 1 ? 's' : ''} not recognised (${esc(unk.slice(0, 4).map(s => s.shape).join(', '))}${unk.length > 4 ? '…' : ''}): <b>Remap</b> tells Spatula which face control each one is.</span></div>`;
    h += `<input type="search" class="ffilter" data-ffilter placeholder="Filter presets and controls" value="${esc(FILTER)}" aria-label="Filter face presets and controls">
      <div class="fpresets" role="toolbar" aria-label="Expression presets">${PRESETS.map(p => `<button class="${p.viseme ? 'vis' : ''}" data-fpre="${p.name}" title="${p.viseme ? 'Viseme ' + p.name : p.name}: ${currentAnim() ? 'keys every face control at the current time' : 'sets the face (open an animation to key it)'}">${p.name}</button>`).join('')}</div>
      <div class="row wrap"><button data-fwin title="The Face panel: big sliders for the whole face: mood, mouth open, each eye, each brow (left and right linked or apart), Key pose">${ic('smile', 13)} Face panel</button><button class="ghost" data-fopen aria-expanded="${OPEN}">${ic(OPEN ? 'chevron-down' : 'chevron-right', 13)} Controls (${slots.length})</button>${f.mode === 'blend' ? `<button class="ghost ${REMAP ? 'on' : ''}" data-fremap>${ic('git-compare-arrows', 13)} Remap…</button>` : `<button class="ghost danger" data-fdel>${ic('trash-2', 13)} Remove face bones</button>`}</div>`;
    if (OPEN) { h += '<div class="fsliders">'; for (const [r, name] of Object.entries({ ...REGIONS, all: 'Whole face' })) { const list = slots.filter(s => regionOf(s) === r); if (!list.length) continue;
      h += `<div class="sect xs">${name}</div>` + list.map(s => `<label class="prop fsl" data-fs="${s}" title="${esc(s)}${f.mode === 'blend' ? ' → ' + esc(f.map[s].map(x => x.shape).join(', ')) : ''} · arrows step 0.01, Shift+arrows 0.1, double-click resets to 0"><span>${label(s)}</span><span class="vec"><input type="range" min="0" max="1" step="0.01" data-fr="${s}" aria-label="${label(s)}"><input type="number" min="0" max="1" step="0.05" data-fn="${s}" aria-label="${label(s)} value"><button class="ghost icb" data-f0="${s}" title="Reset to 0">${ic('rotate-ccw', 12)}</button></span></label>`).join(''); }
      h += '</div>'; }
    if (REMAP && f.mode === 'blend') h += `<div class="fremap"><div class="hint">Each blend shape and the face control it drives. Pick “—” to leave a shape out of presets and mocap.</div>${f.shapes.filter((s, i, a) => a.findIndex(x => x.shape === s.shape) === i).map(s => `<label class="prop"><span title="${esc(s.shape)}">${esc(s.shape)}</span><select data-fmap="${esc(s.shape)}"><option value="">—</option>${SLOTS.map(x => `<option value="${x}" ${s.slot.split(' + ')[0] === x ? 'selected' : ''}>${label(x)}</option>`).join('')}</select></label>`).join('')}</div>`;
  }
  EL.innerHTML = h; wire(o); refreshSliders(); applyFilter();
}
function applyFilter() { const q = FILTER.trim().toLowerCase(); $$('[data-fpre]', EL).forEach(b => b.hidden = !!q && !b.dataset.fpre.toLowerCase().includes(q)); $$('[data-fs]', EL).forEach(l => l.hidden = !!q && !(l.dataset.fs.toLowerCase().includes(q) || label(l.dataset.fs).toLowerCase().includes(q))); }
function refreshSliders() { if (!EL?.isConnected || !CUR) return; const o = P.doc?.objects.find(x => x.id === CUR.split('|')[0]); if (!o) return; const st = faceState(o);
  $$('[data-fr]', EL).forEach(i => { if (document.activeElement === i && i.matches(':active')) return; i.value = st[i.dataset.fr] || 0; }); $$('[data-fn]', EL).forEach(i => { if (document.activeElement !== i) i.value = +(st[i.dataset.fn] || 0).toFixed(3); }); }
function wire(o) {
  const b = (q, fn) => { const x = $(q, EL); if (x) x.onclick = fn; };
  b('[data-fbones]', () => { const why = addFaceBones(o); toast(why ? 'No face bones: ' + why : 'Face bones added (jaw, eyes, brows, lip corners) and weighted to the head. Move them in Edit skeleton if they sit off the face.', why ? 'warn' : ''); });
  b('[data-fdel]', () => removeFaceBones(o)); b('[data-fwin]', async () => (await import('./facewin.js')).showFacePanel()); b('[data-fopen]', () => { OPEN = !OPEN; CUR = null; faceSection(o); }); b('[data-fremap]', () => { REMAP = !REMAP; CUR = null; faceSection(o); });
  $$('[data-fpre]', EL).forEach(x => x.onclick = () => applyPreset(o, x.dataset.fpre));
  const f = $('[data-ffilter]', EL); if (f) { f.oninput = () => { FILTER = f.value; applyFilter(); }; f.onkeydown = (e) => e.stopPropagation(); }
  let drag = false; const set = (slot, v) => { const st = faceState(o); st[slot] = Math.max(0, Math.min(1, +v || 0)); setFace(o, st, { only: [slot] }); };
  $$('[data-fr]', EL).forEach(i => { i.onpointerdown = () => { drag = true; checkpoint('Face: ' + label(i.dataset.fr)); }; i.oninput = () => { if (!drag) checkpoint('Face: ' + label(i.dataset.fr)); set(i.dataset.fr, i.value); };
    i.onchange = () => { drag = false; }; i.ondblclick = () => { checkpoint('Face: reset'); set(i.dataset.fr, 0); }; i.onkeydown = (e) => { e.stopPropagation(); if (e.shiftKey && /^Arrow/.test(e.key)) { e.preventDefault(); checkpoint('Face'); set(i.dataset.fr, +i.value + (/Right|Up/.test(e.key) ? 0.1 : -0.1)); } }; });
  $$('[data-fn]', EL).forEach(i => { i.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); }; i.onchange = () => { checkpoint('Face: ' + label(i.dataset.fn)); set(i.dataset.fn, i.value); }; });
  $$('[data-f0]', EL).forEach(x => x.onclick = () => { checkpoint('Face: reset'); set(x.dataset.f0, 0); });
  $$('[data-fmap]', EL).forEach(s => s.onchange = () => { checkpoint('Remap blend shape'); ((o.face ||= {}).remap ||= {})[s.dataset.fmap] = s.value; markDirty('objects'); CUR = null; faceSection(o); });
}
