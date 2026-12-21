// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// From tracked points to bone keys: MediaPipe's 33 body points (per video frame) drive a humanoid skeleton
// (Mixamo bone names, e.g. made by Auto-rig). Hips, chest and head follow the body's orientation; arms, legs and feet
// follow the direction between joints (swing). Points are smoothed over time first; unsure points keep their last value,
// and a limb that is out of the picture stays in its rest pose.
import * as THREE from '../vendor/three.module.js';
import { newAnimation, newTrack, setKey, optimizeTrack } from './core/anim.js';
import { objectPath } from './core/doc.js';
import { humanoidMap, poseAt } from './rig3d.js';

// MediaPipe Pose landmark numbers ("left" = the person's left)
export const LM = { nose: 0, lear: 7, rear: 8, lsh: 11, rsh: 12, lel: 13, rel: 14, lwr: 15, rwr: 16, lpi: 17, rpi: 18, lix: 19, rix: 20, lhip: 23, rhip: 24, lkn: 25, rkn: 26, lan: 27, ran: 28, lhe: 29, rhe: 30, lft: 31, rft: 32 };
/** smooth every point over ±k frames; points seen with low visibility, or frames without a person, keep the last good value */
export function smoothFrames(frames, k = 3, minVis = 0.35) {
  const n = frames.length; const filled = []; let last = null;
  for (let i = 0; i < n; i++) { const f = frames[i]; if (f) { const w = f.world.map((p, j) => (p[3] < minVis && last ? last.world[j] : p)); last = { ...f, world: w }; } filled.push(last ? { ...last, t: f ? f.t : (frames[i - 1]?.t ?? 0) } : null); }
  let first = filled.find(Boolean); if (!first) return filled; for (let i = 0; i < n && !filled[i]; i++) filled[i] = first;
  if (k <= 0) return filled;
  return filled.map((f, i) => { const lo = Math.max(0, i - k), hi = Math.min(n - 1, i + k), cnt = hi - lo + 1;
    const avg = (key, dim) => f[key].map((_, j) => Array.from({ length: dim }, (_, d) => { let s = 0; for (let q = lo; q <= hi; q++) s += filled[q][key][j][d]; return s / cnt; }));
    return { ...f, world: avg('world', 3).map((p, j) => [...p, f.world[j][3]]), image: avg('image', 2).map((p, j) => [...p, f.image[j][2]]) }; });
}
// MediaPipe world space (x right in the image = the person's left, y down, z away from the camera) -> ours (facing +Z, Y up)
const V = (p) => new THREE.Vector3(p[0], -p[1], -p[2]);
const mid = (a, b) => a.clone().add(b).multiplyScalar(0.5);
/** a rotation from two axes: x (left) and y (up), made orthogonal */
function frameQ(x, y) { const X = x.clone().normalize(), Z = new THREE.Vector3().crossVectors(X, y).normalize(), Y = new THREE.Vector3().crossVectors(Z, X).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); }

/**
 * Bake tracked frames into a new animation on a humanoid model. entry = the model in the viewport (with its skeleton).
 * opts: { name, fps, rootMotion, smoothing }. Returns the animation (not added to the project yet).
 */
export function solveMocap(entry, frames, { name = 'mocap', fps = 30, rootMotion = true, smoothing = 3 } = {}) {
  const map = humanoidMap(entry.inst.index), need = ['Hips', 'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg'];
  const miss = need.filter(k => !map[k]); if (miss.length) throw new Error('the model needs a humanoid skeleton (Auto-rig makes one). Missing: ' + miss.join(', '));
  const F = smoothFrames(frames, smoothing); if (!F.find(Boolean)) throw new Error('no person was found in the video');
  // how surely each point is in the picture (MediaPipe's visibility, averaged over a few frames so a limb does not flicker):
  // a body part out of the frame (legs below the edge, a hand behind the back) stays in the character's rest pose instead of a guess
  const RAW = frames.map(f => f ? f.world.map(p => p[3] ?? 1) : null), VW = 4;
  const seen = (i, js) => { let m = 1; for (const j of js) { let sum = 0, cnt = 0; for (let q = Math.max(0, i - VW); q <= Math.min(RAW.length - 1, i + VW); q++) { sum += RAW[q] ? RAW[q][j] : 0; cnt++; } m = Math.min(m, cnt ? sum / cnt : 0); }
    return Math.max(0, Math.min(1, (m - 0.3) / 0.25)); };
  const N = (c) => map[c] && entry.inst.index.get(map[c]).node, wq = (n) => n.getWorldQuaternion(new THREE.Quaternion()), wp = (n) => n.getWorldPosition(new THREE.Vector3());
  // the rest pose: world rotations, directions and the body axes of the character
  poseAt(entry, null, 0);
  const restQ = {}, restDir = {}; for (const c of Object.keys(map)) restQ[c] = wq(N(c));
  const child = { LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', RightArm: 'RightForeArm', RightForeArm: 'RightHand', LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', LeftFoot: 'LeftToeBase', RightFoot: 'RightToeBase' };
  for (const [c, ch] of Object.entries(child)) if (N(c) && N(ch)) restDir[c] = wp(N(ch)).sub(wp(N(c))).normalize();
  for (const s of ['Left', 'Right']) { if (N(s + 'Hand') && restDir[s + 'ForeArm']) restDir[s + 'Hand'] = restDir[s + 'ForeArm'].clone(); if (N(s + 'Foot') && !restDir[s + 'Foot']) restDir[s + 'Foot'] = new THREE.Vector3(0, -0.3, 1).normalize(); }
  const upper = N('Neck') || N('Spine2') || N('Spine1') || N('Spine');
  const restHipsF = frameQ(wp(N('LeftUpLeg')).sub(wp(N('RightUpLeg'))), wp(upper).sub(wp(N('Hips'))));
  const restChestF = frameQ(wp(N('LeftArm')).sub(wp(N('RightArm'))), wp(upper).sub(wp(N('Hips'))));
  const restHeadF = N('Head') ? frameQ(wp(N('LeftArm')).sub(wp(N('RightArm'))), wp(N('Head')).sub(wp(N('Neck') || N('Spine2')))) : null;
  const restHips = wp(N('Hips')), legLen = wp(N('LeftUpLeg')).distanceTo(wp(N('LeftLeg'))) + wp(N('LeftLeg')).distanceTo(wp(N('LeftFoot') || N('LeftLeg')));
  // root motion: metres per image unit, from the tracked leg length (world) against its length in the picture
  const P0 = F.find(Boolean); let scaleImg = 0, trackedLeg = 0;
  { const ratios = [], legs = []; for (const f of F) { if (!f) continue; const w = (i) => V(f.world[i]), im = (i) => new THREE.Vector2(f.image[i][0], f.image[i][1]);
      const lw = w(LM.lhip).distanceTo(w(LM.lkn)) + w(LM.lkn).distanceTo(w(LM.lan)), li = im(LM.lhip).distanceTo(im(LM.lkn)) + im(LM.lkn).distanceTo(im(LM.lan)); if (li > 1e-3) ratios.push(lw / li); legs.push(lw); }
    ratios.sort((a, b) => a - b); legs.sort((a, b) => a - b); scaleImg = ratios[ratios.length >> 1] || 0; trackedLeg = legs[legs.length >> 1] || legLen; }
  const charScale = legLen / Math.max(1e-3, trackedLeg), c0 = new THREE.Vector2((P0.image[LM.lhip][0] + P0.image[LM.rhip][0]) / 2, (P0.image[LM.lhip][1] + P0.image[LM.rhip][1]) / 2),
    off0 = c0.clone().sub(new THREE.Vector2((P0.image[LM.lsh][0] + P0.image[LM.rsh][0]) / 2, (P0.image[LM.lsh][1] + P0.image[LM.rsh][1]) / 2));   // first frame: hips relative to the shoulders
  const L = F.length > 1 ? F[F.length - 1].t : 0.001, anim = newAnimation(name, { length: +Math.max(0.001, L).toFixed(4), loop: 'none', step: 1 / fps }); const base = objectPath(entry.o) + '/';
  const order = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'].filter(c => map[c]);
  const tracks = Object.fromEntries(order.map(c => [c, newTrack('rotation_3d', base + map[c])])), posT = newTrack('position_3d', base + map.Hips);
  const setWorld = (c, W) => { const n = N(c); n.quaternion.copy(n.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(W).normalize()); n.updateMatrixWorld(true); };
  const spread = (chain, desired) => {   // share a rotation over a chain of bones (spine, neck), the last one lands exactly
    const bones = chain.filter(c => N(c)); if (!bones.length) return; const last = bones[bones.length - 1];
    for (let i = 0; i < bones.length - 1; i++) { const D = desired.clone().multiply(wq(N(last)).invert()); const part = new THREE.Quaternion().slerp(D, 1 / (bones.length - i)); setWorld(bones[i], part.multiply(wq(N(bones[i])))); }
    setWorld(last, desired);
  };
  for (const [fi, f] of F.entries()) {
    poseAt(entry, null, 0); const w = (i) => V(f.world[i]);
    const hips = mid(w(LM.lhip), w(LM.rhip)), sh = mid(w(LM.lsh), w(LM.rsh));
    // hips, chest and head: whole orientations
    // hips out of the picture (a webcam that shows only the upper body): their points are guesses at the edge of the frame and would
    // tip the whole body over; the body then stands upright (camera up), turned the way the shoulders face
    const kh = seen(fi, [LM.lhip, LM.rhip]), UP = new THREE.Vector3(0, 1, 0), shX = w(LM.lsh).sub(w(LM.rsh)), flat = shX.clone().setY(0);
    const upv = UP.clone().multiplyScalar(sh.distanceTo(hips)).lerp(sh.clone().sub(hips), kh), hipX = (flat.lengthSq() > 1e-8 ? flat : shX).normalize().lerp(w(LM.lhip).sub(w(LM.rhip)).normalize(), kh);
    const hipsF = frameQ(hipX, upv); setWorld('Hips', hipsF.clone().multiply(restHipsF.clone().invert()).multiply(restQ.Hips));
    const chestF = frameQ(shX, upv); const chestBone = ['Spine2', 'Spine1', 'Spine'].find(c => N(c));
    if (chestBone) spread(['Spine', 'Spine1', 'Spine2'], chestF.clone().multiply(restChestF.clone().invert()).multiply(restQ[chestBone]));
    if (restHeadF && N('Head') && seen(fi, [LM.lear, LM.rear]) > 0) { const k = seen(fi, [LM.lear, LM.rear]), headF = frameQ(w(LM.lear).sub(w(LM.rear)), mid(w(LM.lear), w(LM.rear)).sub(sh)); spread(['Neck', 'Head'], wq(N('Head')).slerp(headF.clone().multiply(restHeadF.clone().invert()).multiply(restQ.Head), k)); }
    // limbs: swing each bone toward the tracked direction
    const dirs = { LeftArm: [LM.lsh, LM.lel], LeftForeArm: [LM.lel, LM.lwr], RightArm: [LM.rsh, LM.rel], RightForeArm: [LM.rel, LM.rwr], LeftUpLeg: [LM.lhip, LM.lkn], LeftLeg: [LM.lkn, LM.lan], RightUpLeg: [LM.rhip, LM.rkn], RightLeg: [LM.rkn, LM.ran], LeftFoot: [LM.lhe, LM.lft], RightFoot: [LM.rhe, LM.rft] };
    const handTo = { LeftHand: [LM.lwr, LM.lix, LM.lpi], RightHand: [LM.rwr, LM.rix, LM.rpi] };
    for (const c of order.slice(order.indexOf('LeftArm'))) {
      if (!restDir[c]) continue; let d;
      if (dirs[c]) d = w(dirs[c][1]).sub(w(dirs[c][0])); else if (handTo[c]) d = mid(w(handTo[c][1]), w(handTo[c][2])).sub(w(handTo[c][0])); else continue;
      if (d.lengthSq() < 1e-8) continue; d.normalize();
      const k = seen(fi, dirs[c] || handTo[c]); if (k <= 0) continue;   // not in the picture: the bone keeps its rest pose (under its parent)
      const cur = wq(N(c)), curDir = restDir[c].clone().applyQuaternion(cur.clone().multiply(restQ[c].clone().invert()));
      setWorld(c, cur.clone().slerp(new THREE.Quaternion().setFromUnitVectors(curDir.normalize(), d).multiply(cur), k));
    }
    for (const c of order) setKey(tracks[c], f.t, N(c).quaternion.toArray());
    // root motion: where the hips move in the picture, scaled to the character
    const hipsNode = N('Hips'); const pos = restHips.clone();
    if (rootMotion && scaleImg) { const hi = new THREE.Vector2((f.image[LM.lhip][0] + f.image[LM.rhip][0]) / 2, (f.image[LM.lhip][1] + f.image[LM.rhip][1]) / 2), si = new THREE.Vector2((f.image[LM.lsh][0] + f.image[LM.rsh][0]) / 2, (f.image[LM.lsh][1] + f.image[LM.rsh][1]) / 2);
      const ci = si.add(off0).lerp(hi, kh).sub(c0); /* unseen hips: follow the shoulders instead */ pos.add(new THREE.Vector3(ci.x * scaleImg, -ci.y * scaleImg, 0).multiplyScalar(charScale)); }
    setKey(posT, f.t, pos.applyMatrix4(new THREE.Matrix4().copy(hipsNode.parent.matrixWorld).invert()).toArray());
  }
  anim.tracks = [posT, ...Object.values(tracks)]; for (const tr of anim.tracks) optimizeTrack(tr, 1e-6); poseAt(entry, null, 0);
  return anim;
}
