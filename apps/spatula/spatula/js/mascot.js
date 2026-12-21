// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spat, the Spatula mascot, built in: a hand-made character (tools/mascot/mascot.ai and mascot.glb, prepared by tools/make_mascot.py
// into assets/mascot/). Both versions have two faces, Happy and Smiley, set up as facial elements (js/faces.js):
//  2D  the .ai's parts as pictures, cut-out style: the body is the character (a Sprite2D), each arm and leg is its own puppet
//      behind it (mesh, two Bone2D bones, weights), and a swap group "Face" on it: Face_Happy and Face_Smiley, one at a time
//  3D  the .glb (a low-poly body and a face plane in front of the head) -> a model auto-rigged with Mixamo bone names,
//      its FacePlane a face plane with two pictures (Smiley, Happy)
// Each comes with Spat Idle, Spat Wave (the face turns happy while waving), Spat Walk and Spat Run, and a ready-made
// Animation Tree (Idle -> Walk -> Run, Wave as a one-shot) to learn the state machine with.
import * as THREE from '../vendor/three.module.js';
import { P, checkpoint, markDirty, select, objectPath, addAnim, emit, addObject, makeObject, useCharacter } from './core/doc.js';
import { newTrack, setKey } from './core/anim.js';
import { importFiles, addAsset } from './io/import.js';
import { instance } from './io/models.js';
import { makePuppet, addBone, bonePath } from './rig2d.js';
import { skeletonFromMarkers, applyRig } from './rig3d.js';
import { makeSwapGroup } from './faces.js';
import { parseTrack, baseValue } from './edit.js';
import { compileEasy, newTree } from './core/tree.js';

const asset = (f) => new URL('../assets/mascot/' + f, import.meta.url).href;
const load = async (f) => { const r = await fetch(asset(f)); if (!r.ok) throw new Error('the mascot file ' + f + ' is missing'); return r; };

// ---------------------------------------------------------------- 2D: the picture and its parts (Illustrator points, y down)
const PX = 1.5;                                   // picture pixels per point at scale 1 (the mascot is about 550 px tall)
const PARTS = ['right_arm', 'left_arm', 'right_leg', 'left_leg', 'body'];   // the .ai's named groups (drawn in this order)
const FACES = [['Face_Happy', 'happy_face'], ['Face_Smiley', 'normal_face']];
const MID = 317.05;                               // the body's middle line; joints of the character's left are mirrored over it
// joints of the character's right side (viewer's left), on the limbs' centre lines measured from the drawing: the arm curves
// about 27° from shoulder to wrist, so it gets three bones (upper arm, forearm, hand) that keep each piece nearly straight
const JR = { shoulder: [305.1, 512], elbow: [284.1, 538], wrist: [275.6, 561], tip: [272.1, 583], hip: [303.7, 625], knee: [303.7, 655], foot: [301.5, 684] };
const HINGE = { elbow: 3.5, knee: 3.5, wrist: 1.5 };   // half-width of the blend at each joint, in points
const joint = (side, k) => side === 'R' ? JR[k] : [2 * MID - JR[k][0], JR[k][1]];

/** the SVG with only the given groups shown, cut to a box (x, y, w, h in points; default the whole drawing) */
function partSVG(svg, keep, box = null) {
  let s = svg; for (const g of [...PARTS, ...FACES.map(f => f[1])]) if (!keep.includes(g)) s = s.replace(`<g id="${g}">`, `<g id="${g}" display="none">`);
  if (box) s = s.replace(/viewBox="[^"]*" width="[^"]*" height="[^"]*"/, `viewBox="${box.join(' ')}" width="${box[2]}" height="${box[3]}"`);
  return s;
}
async function draw(svg, w, h) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try { const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('the mascot picture could not be drawn')); img.src = url; });
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h); return c; }
  finally { URL.revokeObjectURL(url); }
}
const pngOf = async (c) => new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer());

const groupBox = (svg, gid) => {    // the box of a group (its paths use absolute coordinates), with room for its 3 pt round lines
  const i = svg.indexOf(`<g id="${gid}"`), j = svg.indexOf('\n  </g>', i), nums = [...svg.slice(i, j).matchAll(/ d="([^"]+)"/g)].flatMap(m => m[1].match(/-?\d+(?:\.\d+)?/g).map(Number));
  const xs = nums.filter((_, k) => k % 2 === 0), ys = nums.filter((_, k) => k % 2 === 1), x0 = Math.min(...xs) - 1.5, y0 = Math.min(...ys) - 1.5;
  return [x0, y0, Math.max(...xs) + 1.5 - x0, Math.max(...ys) + 1.5 - y0];
};
const mid = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2];
/** a picture of some groups, cut to a box, as a new Sprite2D under parent (null = a top-level node, at the canvas centre) */
async function partSprite(svg, keep, box, k, name, parent) {
  const w = Math.round(box[2] * k), h = Math.round(box[3] * k), c = await draw(partSVG(svg, keep, box), w, h), bytes = await pngOf(c);
  if (!parent) { const r = await importFiles([{ name: name + '.png', bytes }], { flat: true }); return { o: P.doc.objects.find(x => x.id === r.made[r.made.length - 1]), c }; }
  const id = addAsset(name + '.png', 'png', bytes, { w, h, pixel: false }); return { o: addObject(makeObject('sprite', name, { asset: id }), parent), c };
}
/** a limb: its own puppet (two bones, weights blended at the elbow / knee), drawn behind the body like in the drawing */
async function limbPuppet(svg, gid, name, side, bones, joints, k, scale, body, bodyBox) {
  const box = groupBox(svg, gid), { o, c } = await partSprite(svg, [gid], box, k, name, body.id), m0 = mid(box), b0 = mid(bodyBox);
  o.props.position = [+((m0[0] - b0[0]) * k).toFixed(2), +((m0[1] - b0[1]) * k).toFixed(2)]; o.props.z_index = -1;
  const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = c.toDataURL('image/png'); });
  makePuppet(o, img, Math.max(3, Math.round((bones.length > 2 ? 3 : 5) * scale)), 2); o.rig.auto = false;   // arms: a finer mesh for the hand turn
  const L = (p) => [+((p[0] - m0[0]) * k).toFixed(2), +((p[1] - m0[1]) * k).toFixed(2)], J = joints.map(j => joint(side, j));
  let par = null; for (let i = 0; i < bones.length; i++) par = addBone(o, L(J[i]), L(J[i + 1]), par?.id ?? null, bones[i] + side);
  // weights: hinges. Each vertex is placed along the limb (on its nearest bone); only a narrow band around each joint
  // blends, so the limb bends at the joint like an L (a wide distance blend curves the whole noodle limb into an S)
  const proj = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q)); return { t, d: Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) }; };
  const len = bones.map((_, i) => Math.hypot(J[i + 1][0] - J[i][0], J[i + 1][1] - J[i][1])), at = len.map((_, i) => len.slice(0, i).reduce((x, y) => x + y, 0));
  const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const v = o.rig.mesh.verts; o.rig.smooth = 0;
  o.rig.weights = Array.from({ length: v.length / 2 }, (_, i) => {
    const p = [box[0] + v[i * 2] / k, box[1] + v[i * 2 + 1] / k], pr = bones.map((_, j) => proj(p, J[j], J[j + 1])); let near = 0; pr.forEach((x, j) => { if (x.d < pr[near].d) near = j; });
    const s = at[near] + pr[near].t * len[near];
    for (let j = 1; j < bones.length; j++) { const band = HINGE[joints[j]] ?? 3.5; if (band > 0 && Math.abs(s - at[j]) < band) { const w = +ease((s - at[j] + band) / (2 * band)).toFixed(4); return w <= 0 ? [j - 1, 1] : w >= 1 ? [j, 1] : [j - 1, +(1 - w).toFixed(4), j, w]; } }
    let b = 0; for (let j = 1; j < bones.length; j++) if (s >= at[j]) b = j; return [b, 1];
  });
  return o;
}
const NECK = 476;           // where the blade meets the handle (points): above it the Head bone, below it the Body bone
/** the body as a puppet too: a Body bone (the handle, from the hips) and a Head bone (the blade), blended at the neck */
async function bodyPuppet(o, c, box, k, scale) {
  const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = c.toDataURL('image/png'); });
  makePuppet(o, img, Math.max(4, Math.round(6 * scale)), 2); o.rig.auto = false;
  const m0 = mid(box), S = (p) => [+((p[0] - m0[0]) * k).toFixed(2), +((p[1] - m0[1]) * k).toFixed(2)], top = box[1] + 6;
  const body = addBone(o, S([MID, 632]), S([MID, NECK]), null, 'Body'); addBone(o, S([MID, NECK]), S([MID, top]), body.id, 'Head');
  const v = o.rig.mesh.verts, band = 8; o.rig.smooth = 0;
  o.rig.weights = Array.from({ length: v.length / 2 }, (_, i) => { const y = box[1] + v[i * 2 + 1] / k, t = Math.max(0, Math.min(1, (NECK + band - y) / (2 * band))), w = +(t * t * (3 - 2 * t)).toFixed(4);
    return w <= 0 ? [0, 1] : w >= 1 ? [1, 1] : [0, +(1 - w).toFixed(4), 1, w]; });
}
async function addMascot2D(scale) {
  const svg = await (await load('spatula-2d.svg')).text(), k = PX * scale, bodyBox = groupBox(svg, 'body');
  const { o, c: bodyPic } = await partSprite(svg, ['body'], bodyBox, k, NAME, null);      // the body (blade and handle) is the character's root
  await bodyPuppet(o, bodyPic, bodyBox, k, scale);
  for (const [gid, side] of [['right_arm', 'R'], ['left_arm', 'L']]) await limbPuppet(svg, gid, 'Arm' + side, side, ['UpperArm', 'ForeArm', 'Hand'], ['shoulder', 'elbow', 'wrist', 'tip'], k, scale, o, bodyBox);
  for (const [gid, side] of [['right_leg', 'R'], ['left_leg', 'L']]) await limbPuppet(svg, gid, 'Leg' + side, side, ['Thigh', 'Shin'], ['hip', 'knee', 'foot'], k, scale, o, bodyBox);
  // the face: a swap group with both expressions, cut to the same box so they sit in the same place
  const fb = groupBox(svg, 'happy_face'), fn = groupBox(svg, 'normal_face'), box = [Math.min(fb[0], fn[0]), Math.min(fb[1], fn[1]), 0, 0];
  box[2] = Math.max(fb[0] + fb[2], fn[0] + fn[2]) - box[0]; box[3] = Math.max(fb[1] + fb[3], fn[1] + fn[3]) - box[1];
  const face = addObject(makeObject('node2d', 'Face'), o.id), m0 = mid(box), b0 = mid(bodyBox); face.props.position = [+((m0[0] - b0[0]) * k).toFixed(2), +((m0[1] - b0[1]) * k).toFixed(2)];
  for (const [name, gid] of FACES) await partSprite(svg, [gid], box, k, name, face.id);
  makeSwapGroup(face); face.props.expression = 'Face_Happy';
  // Godot-style attachments: the limbs move with the Body bone, the face with the Head bone
  for (const c of P.doc.objects.filter(c => c.parent === o.id)) c.follow = c === face ? 'Head' : 'Body';
  const soles = Math.max(...['left_leg', 'right_leg'].map(g => { const b = groupBox(svg, g); return b[1] + b[3] - 1.5; }));
  return { o, feet: (soles - mid(bodyBox)[1]) * k };     // from the body's middle (its pivot) down to the soles, in pixels
}

// ---------------------------------------------------------------- 3D: the model, its auto-rig markers and its face plane
/** auto-rig markers (front view, model space, metres; "l" = the character's left = +X), on the model's own edge loops:
 *  the shoulder where the arm leaves the body, the elbow in the middle of its four loops, the wrist at the hand's ring, the knee loops */
export const MARKERS_3D = { chin: [0, 0.98], groin: [0, 0.25], lshoulder: [0.05, 0.856], lelbow: [0.172, 0.771], lwrist: [0.237, 0.703], lknee: [0.076, 0.162], lankle: [0.084, 0.078] };
export function mascotMarkers() { const m = { ...MARKERS_3D }; for (const k of Object.keys(MARKERS_3D)) if (k[0] === 'l') m['r' + k.slice(1)] = [-MARKERS_3D[k][0], MARKERS_3D[k][1]]; return m; }
async function addMascot3D() {
  const bytes = new Uint8Array(await (await load('spatula-3d.glb')).arrayBuffer());
  const r = await importFiles([{ name: NAME + '.glb', bytes }]); const o = P.doc.objects.find(x => x.id === r.made[0]);
  const inst = await instance(o.asset); const markers = mascotMarkers();
  o.rig3d = { markers, sym: true, fingers: false, smooth: 2, smoothReach: 0.035, bones: skeletonFromMarkers(inst.root, markers), ver: 1 };
  applyRig(inst, o.rig3d); const key = [...inst.index].find(([, e]) => e.kind === 'mesh' && e.label === 'FacePlane')?.[0];
  if (!key) throw new Error('the mascot model has no FacePlane');
  const pics = []; for (const [name, f] of [['Smiley', 'face-smiley.png'], ['Happy', 'face-happy.png']]) { const b = new Uint8Array(await (await load(f)).arrayBuffer()); pics.push({ name, asset: addAsset(`Spat - ${name}.png`, 'png', b, { w: 1024, h: 1024, pixel: false }) }); }
  (o.faces ||= {})[key] = { options: pics }; (o.nodes ||= {})[key] = { ...(o.nodes[key] || {}), expression: 'Smiley' };
  return { o, face: key };
}

// ---------------------------------------------------------------- sample animations
const q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * Math.PI / 180, y * Math.PI / 180, z * Math.PI / 180)).toArray().map(v => +v.toFixed(5));
function keyTrack(a, type, path, vt, keys, interp = 'cubic') { const tr = newTrack(type, path, vt, { interp }); for (const [t, v] of keys) setKey(tr, t, v); a.tracks.push(tr); return tr; }
const swapKeys = (a, path, keys) => keyTrack(a, 'value', path, 'string', keys, 'nearest');
function anims3D(o, face) {
  const base = objectPath(o) + '/Armature/Skeleton3D:', expr = objectPath(o) + '/' + face + ':expression', idle = addAnim(NAME + ' Idle', { length: 2, loop: 'linear', step: 0.05 });
  // a clearly visible idle: breathing (the hips sink and rise), a slow sway of the body, the head tilting, the arms swinging
  const hip0 = o.rig3d.bones.find(b => b.name === 'Hips').head, hipAt = (dy) => hip0.map((v, i) => +(i === 1 ? v + dy : v).toFixed(4));
  keyTrack(idle, 'position_3d', base + 'Hips', 'vec3', [[0, hipAt(0)], [0.5, hipAt(-0.012)], [1, hipAt(0)], [1.5, hipAt(-0.012)], [2, hipAt(0)]]);
  keyTrack(idle, 'rotation_3d', base + 'Spine', 'quat', [[0, q(0, 0, -3)], [1, q(2, 0, 3)], [2, q(0, 0, -3)]]);
  keyTrack(idle, 'rotation_3d', base + 'Head', 'quat', [[0, q(0, 0, 0)], [0.5, q(0, 0, 7)], [1, q(0, 0, 0)], [1.5, q(0, 0, -7)], [2, q(0, 0, 0)]]);
  keyTrack(idle, 'rotation_3d', base + 'Spine1', 'quat', [[0, q(0, 0, 0)], [1, q(4, 0, 0)], [2, q(0, 0, 0)]]);
  keyTrack(idle, 'rotation_3d', base + 'LeftArm', 'quat', [[0, q(0, 0, 0)], [1, q(0, 0, 10)], [2, q(0, 0, 0)]]);
  keyTrack(idle, 'rotation_3d', base + 'RightArm', 'quat', [[0, q(0, 0, 0)], [1, q(0, 0, -10)], [2, q(0, 0, 0)]]);
  swapKeys(idle, expr, [[0, 'Smiley']]);
  const wave = addAnim(NAME + ' Wave', { length: 1.6, loop: 'linear', step: 0.05 });
  // an L: the upper arm out to the side (rest -35° + 45° = 10° up), the forearm up, waving 70°-100° at the elbow
  keyTrack(wave, 'rotation_3d', base + 'LeftArm', 'quat', [[0, q(0, 0, 45)], [1.6, q(0, 0, 45)]]);
  keyTrack(wave, 'rotation_3d', base + 'LeftForeArm', 'quat', [[0, q(0, 0, 100)], [0.4, q(0, 0, 70)], [0.8, q(0, 0, 100)], [1.2, q(0, 0, 70)], [1.6, q(0, 0, 100)]]);
  keyTrack(wave, 'rotation_3d', base + 'Head', 'quat', [[0, q(0, 0, -5)], [0.8, q(0, 0, -8)], [1.6, q(0, 0, -5)]]);
  keyTrack(wave, 'rotation_3d', base + 'RightArm', 'quat', [[0, q(0, 0, -8)], [1.6, q(0, 0, -8)]]);
  swapKeys(wave, expr, [[0, 'Smiley'], [0.3, 'Happy'], [1.3, 'Smiley']]);
  // walk and run in place (Godot moves the character): legs swing about X (- = forward, Spat faces +Z), knees bend back (+),
  // arms swing against the legs, the hips bob twice per cycle and the spine leans into the move
  const hips = o.rig3d.bones.find(b => b.name === 'Hips').head, bob = (dy) => hips.map((v, i) => +(i === 1 ? v + dy : v).toFixed(4));
  const cycle = (name, T, A) => { const a = addAnim(name, { length: T, loop: 'linear', step: 0.05 }), t = (f) => +(f * T).toFixed(4);
    // one leg's four poses over the cycle (contact in front, under the body, contact behind, passing with the knee up),
    // shifted by its phase; the keys at 0 and at the end close the loop
    const leg = (side, ph) => { const ks = [[0, -A.thigh, A.knee0], [0.25, A.thigh * 0.1, A.knee0 * 2], [0.5, A.thigh * 0.85, A.knee0 * 2], [0.75, -A.thigh * 0.35, A.kneeLift]]
        .map(([f, th, kn]) => [t((f + ph) % 1), th, kn]).sort((x, y) => x[0] - y[0]);
      ks.unshift([0, ...interpAt(ks, 0, T)]); ks.push([T, ks[0][1], ks[0][2]]);
      keyTrack(a, 'rotation_3d', base + side + 'UpLeg', 'quat', ks.map(([tt, th]) => [tt, q(th, 0, 0)])); keyTrack(a, 'rotation_3d', base + side + 'Leg', 'quat', ks.map(([tt, , kn]) => [tt, q(kn, 0, 0)])); };
    leg('Left', 0); leg('Right', 0.5);
    keyTrack(a, 'rotation_3d', base + 'LeftArm', 'quat', [[0, q(A.arm, 0, A.armOut)], [t(0.5), q(-A.arm, 0, A.armOut)], [T, q(A.arm, 0, A.armOut)]]);
    keyTrack(a, 'rotation_3d', base + 'RightArm', 'quat', [[0, q(-A.arm, 0, -A.armOut)], [t(0.5), q(A.arm, 0, -A.armOut)], [T, q(-A.arm, 0, -A.armOut)]]);
    if (A.elbow) for (const s of ['Left', 'Right']) keyTrack(a, 'rotation_3d', base + s + 'ForeArm', 'quat', [[0, q(-A.elbow, 0, 0)], [T, q(-A.elbow, 0, 0)]]);
    keyTrack(a, 'position_3d', base + 'Hips', 'vec3', [[0, bob(-A.bob)], [t(0.25), bob(A.bob)], [t(0.5), bob(-A.bob)], [t(0.75), bob(A.bob)], [T, bob(-A.bob)]]);
    keyTrack(a, 'rotation_3d', base + 'Spine', 'quat', [[0, q(A.lean, 3, 0)], [t(0.5), q(A.lean, -3, 0)], [T, q(A.lean, 3, 0)]]);
    keyTrack(a, 'rotation_3d', base + 'Head', 'quat', [[0, q(-A.lean * 0.5, 0, 0)], [T, q(-A.lean * 0.5, 0, 0)]]);
    swapKeys(a, expr, [[0, A.face]]); return a; };
  const walk = cycle(NAME + ' Walk', 1.0, { thigh: 24, knee0: 4, kneeLift: 38, arm: 18, armOut: 8, elbow: 10, bob: 0.012, lean: 4, face: 'Smiley' });
  const run = cycle(NAME + ' Run', 0.6, { thigh: 38, knee0: 10, kneeLift: 85, arm: 32, armOut: 14, elbow: 70, bob: 0.03, lean: 12, face: 'Happy' });
  return [idle, wave, walk, run];
}
/** the values at time 0 of a sorted, looping (time, a, b) key list: between its last key and its first one (wrapping over T) */
function interpAt(ks, t, T) {
  const a = ks[ks.length - 1], b = ks[0]; if (b[0] === 0) return [b[1], b[2]];
  const f = (t + T - a[0]) / (b[0] + T - a[0]); return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
function anims2D(o, face, feet, extra = false) {
  const limb = (n) => P.doc.objects.find(c => c.parent === o.id && c.name === n), deg = Math.PI / 180;
  const bone = (n, b) => { const x = limb(n), bb = x.rig.bones.find(y => y.name === b); return { base: objectPath(x) + '/' + bonePath(x.rig, bb), r0: bb.rotation }; };
  const turn = (a, n, b, keys) => { const { base, r0 } = bone(n, b); keyTrack(a, 'value', base + ':rotation', 'float', keys.map(([t, d]) => [t, +(r0 + d * deg).toFixed(5)])); };
  const expr = objectPath(face) + ':expression', [x0, y0] = o.props.position;
  // the body leans around the feet, not around its middle: position follows the rotation (Godot: + = clockwise)
  const lean = (a, keys) => { keyTrack(a, 'value', objectPath(o) + ':rotation', 'float', keys.map(([t, d]) => [t, +(d * deg).toFixed(5)]));
    keyTrack(a, 'value', objectPath(o) + ':position', 'vec2', keys.map(([t, d, dy = 0]) => [t, [+(x0 + feet * Math.sin(d * deg)).toFixed(2), +(y0 + feet - feet * Math.cos(d * deg) + dy).toFixed(2)]])); };
  const idle = addAnim(NAME + ' Idle', { length: 2, loop: 'linear', step: 0.05 });
  keyTrack(idle, 'value', objectPath(o) + ':position', 'vec2', [[0, [x0, y0]], [0.5, [x0, y0 - 6]], [1, [x0, y0]], [1.5, [x0, y0 - 6]], [2, [x0, y0]]]);
  turn(idle, 'ArmL', 'UpperArmL', [[0, 0], [1, -9], [2, 0]]); turn(idle, 'ArmR', 'UpperArmR', [[0, 0], [1, 9], [2, 0]]);
  const bodyBone = (b) => { const bb = o.rig.bones.find(y => y.name === b); return { base: objectPath(o) + '/' + bonePath(o.rig, bb), r0: bb.rotation }; };
  for (const [b, amp] of [['Body', 1.5], ['Head', -4]]) { const { base, r0 } = bodyBone(b); keyTrack(idle, 'value', base + ':rotation', 'float', [[0, r0 - amp * deg], [1, r0 + amp * deg], [2, r0 - amp * deg]]); }
  turn(idle, 'ArmL', 'HandL', [[0, 0], [1.2, 5], [2, 0]]); turn(idle, 'ArmR', 'HandR', [[0, 0], [1.2, -5], [2, 0]]);
  swapKeys(idle, expr, [[0, 'Face_Smiley']]);
  // a greeting: raise (with a small anticipation dip), two waves, lower again, so it loops from the rest pose.
  // The upper arm goes out to the side, the forearm up (an L) and the shoulder joins each swing; the hand trails the forearm
  // and overshoots when it stops (follow-through). The palm turns to camera with no second drawing: while rising, the arm is
  // held straight and its upper-arm bone's scale.y goes 1 -> -1, so the whole arm (one puppet, its root hidden behind the body)
  // narrows to its edge and opens mirrored, thumb toward the head. A mirrored bone turns its children's rotations the other
  // way, so after the turn the elbow and wrist angles are written mirrored (local = -bend) to keep the same pose.
  const wave = addAnim(NAME + ' Wave', { length: 2.4, loop: 'linear', step: 0.05 });
  const F0 = bone('ArmL', 'ForeArmL').r0 / deg, H0 = bone('ArmL', 'HandL').r0 / deg, flipped = (r0, d) => -(r0 + d);
  const local = (a, n, b, keys) => keyTrack(a, 'value', bone(n, b).base + ':rotation', 'float', keys.map(([t, v]) => [t, +(v * deg).toFixed(5)]));
  turn(wave, 'ArmL', 'UpperArmL', [[0, 0], [0.08, 5], [0.2, -22], [0.45, -66], [0.7, -61], [0.95, -69], [1.2, -61], [1.45, -69], [1.7, -64], [1.86, -48], [2.0, -25], [2.25, 3], [2.4, 0]]);
  local(wave, 'ArmL', 'ForeArmL', [[0, F0], [0.12, 0], [0.31, 0], [0.45, flipped(F0, -80)], [0.7, flipped(F0, -98)], [0.95, flipped(F0, -70)], [1.2, flipped(F0, -98)], [1.45, flipped(F0, -70)], [1.7, flipped(F0, -86)], [1.86, 0], [2.05, 0], [2.25, F0 + 2], [2.4, F0]]);
  local(wave, 'ArmL', 'HandL', [[0, H0], [0.12, 0], [0.31, 0], [0.45, flipped(H0, 0)], [0.58, flipped(H0, 12)], [0.76, flipped(H0, -8)], [0.83, flipped(H0, -12)], [1.0, flipped(H0, 8)], [1.08, flipped(H0, 12)], [1.26, flipped(H0, -8)], [1.33, flipped(H0, -12)], [1.5, flipped(H0, 8)], [1.62, flipped(H0, 0)], [1.86, 0], [2.05, 0], [2.4, H0]]);
  // the turn: the arm narrows to its edge (never to nothing), flips, and opens again. Linear: a cubic curve overshoots the hold
  const flip = (t, from, to) => [[t, [1, from]], [t + 0.09, [1, 0.3 * from]], [t + 0.1, [1, 0.3 * to]], [t + 0.19, [1, to]]];
  keyTrack(wave, 'value', bone('ArmL', 'UpperArmL').base + ':scale', 'vec2', [[0, [1, 1]], ...flip(0.12, 1, -1), ...flip(1.86, -1, 1), [2.4, [1, 1]]], 'linear');
  // the waving arm eases in and out of every key (Godot's key transition -2 on linear tracks): smooth, and unlike a cubic
  // curve it never swings past a key, so the arm is exactly straight while it turns
  for (const tr of wave.tracks) if (tr.path.includes('/ArmL/') && tr.path.endsWith(':rotation')) { tr.interp = 'linear'; for (const k of tr.keys) k.e = -2; }
  turn(wave, 'ArmR', 'UpperArmR', [[0, 0], [0.45, 4], [1.2, 7], [1.95, 4], [2.4, 0]]);
  turn(wave, 'ArmR', 'HandR', [[0, 0], [0.5, -4], [1.3, 3], [2.1, -2], [2.4, 0]]);
  lean(wave, [[0, 0], [0.45, 3, -3], [0.95, 2, -2], [1.45, 3.5, -3], [2.0, 2, -1], [2.4, 0]]);
  swapKeys(wave, expr, [[0, 'Face_Smiley'], [0.4, 'Face_Happy'], [2.05, 'Face_Smiley']]);
  // walk and run for a side-scroller, heading right. The body stays the front view; the viewer-left leg is mirrored (its
  // Thigh bone's scale.y = -1, the same one-drawing trick as the wave's palm turn), so both feet point the way Spat walks
  // and the legs swing in the picture's plane (- = forward). A mirrored bone turns its child the other way: that shin's
  // bends are written negated. The Body bone leans forward, the Head nods, the arms swing against the legs.
  const own = (b) => { const bb = o.rig.bones.find(y => y.name === b); return { base: objectPath(o) + '/' + bonePath(o.rig, bb), r0: bb.rotation }; };
  const turnOwn = (a, b, keys) => { const { base, r0 } = own(b); keyTrack(a, 'value', base + ':rotation', 'float', keys.map(([t, d]) => [t, +(r0 + d * deg).toFixed(5)])); };
  const SR0 = bone('LegR', 'ShinR').r0 / deg;
  const cycle = (name, T, A) => { const a = addAnim(name, { length: T, loop: 'linear', step: 0.05 }), t = (f) => +(f * T).toFixed(4);
    const poses = [[0, -A.thigh, A.knee0], [0.25, A.thigh * 0.1, A.knee0 * 2], [0.5, A.thigh * 0.85, A.knee0 * 2], [0.75, -A.thigh * 0.35, A.kneeLift]];
    const leg = (n, side, ph, flipped) => { const ks = poses.map(([f, th, kn]) => [t((f + ph) % 1), th, kn]).sort((x, y) => x[0] - y[0]); ks.unshift([0, ...interpAt(ks, 0, T)]); ks.push([T, ks[0][1], ks[0][2]]);
      turn(a, n, 'Thigh' + side, ks.map(([tt, th]) => [tt, th]));
      if (flipped) local(a, n, 'Shin' + side, ks.map(([tt, , kn]) => [tt, -(SR0 + kn)])); else turn(a, n, 'Shin' + side, ks.map(([tt, , kn]) => [tt, kn])); };
    leg('LegL', 'L', 0, false); leg('LegR', 'R', 0.5, true);
    // the legs swap depth as they pass each other: the one stepping forward is drawn over the other (both stay behind the body)
    const zl = P.doc.objects.find(x => x.parent === o.id && x.name === 'LegL'), zr = P.doc.objects.find(x => x.parent === o.id && x.name === 'LegR');
    if (zl && zr) { keyTrack(a, 'value', objectPath(zl) + ':z_index', 'int', [[0, -1], [t(0.2), -2], [t(0.7), -1]], 'nearest'); keyTrack(a, 'value', objectPath(zr) + ':z_index', 'int', [[0, -2], [t(0.2), -1], [t(0.7), -2]], 'nearest'); }
    keyTrack(a, 'value', bone('LegR', 'ThighR').base + ':scale', 'vec2', [[0, [1, -1]], [T, [1, -1]]], 'linear');
    turn(a, 'ArmL', 'UpperArmL', [[0, A.arm], [t(0.5), -A.arm], [T, A.arm]]); turn(a, 'ArmR', 'UpperArmR', [[0, -A.arm], [t(0.5), A.arm], [T, -A.arm]]);
    if (A.elbow) { turn(a, 'ArmL', 'ForeArmL', [[0, -A.elbow], [T, -A.elbow]]); turn(a, 'ArmR', 'ForeArmR', [[0, -A.elbow], [T, -A.elbow]]); }
    keyTrack(a, 'value', objectPath(o) + ':position', 'vec2', [0, 0.25, 0.5, 0.75, 1].map((f, i) => [t(f), [x0, +(y0 + (i % 2 ? -A.bob : A.bob * 0.4)).toFixed(2)]]));
    turnOwn(a, 'Body', [[0, A.lean], [t(0.25), A.lean + 1.5], [t(0.5), A.lean], [t(0.75), A.lean + 1.5], [T, A.lean]]);
    turnOwn(a, 'Head', [[0, -1], [t(0.25), 1.5], [t(0.5), -1], [t(0.75), 1.5], [T, -1]]);
    swapKeys(a, expr, [[0, A.face]]); return a; };
  const walk = cycle(NAME + ' Walk', 1.0, { thigh: 24, knee0: 4, kneeLift: 40, arm: 16, elbow: 0, bob: 4, lean: 4, face: 'Face_Smiley' });
  const run = cycle(NAME + ' Run', 0.6, { thigh: 36, knee0: 8, kneeLift: 80, arm: 28, elbow: 55, bob: 9, lean: 11, face: 'Face_Happy' });
  if (!extra) return [idle, wave, walk, run];
  // side-scroller extras (the 2D starter pack; the upper arms stay within about 50°: further, their top end behind the narrow handle would
  // stick out on the other side, so the elbows do the rest; Spat's own four clips above stay as they are). Same conventions as the walk:
  // heading right, the viewer-left leg mirrored, - = forward for thighs and arms, + = down for the body's position
  const legs = (a, keys) => { keyTrack(a, 'value', bone('LegR', 'ThighR').base + ':scale', 'vec2', [[0, [1, -1]], [a.length, [1, -1]]], 'linear');
    turn(a, 'LegL', 'ThighL', keys.map(([t, th]) => [t, th])); turn(a, 'LegL', 'ShinL', keys.map(([t, , kn]) => [t, kn]));
    turn(a, 'LegR', 'ThighR', keys.map(([t, th, , th2 = th]) => [t, th2])); local(a, 'LegR', 'ShinR', keys.map(([t, , kn, , kn2 = kn]) => [t, -(SR0 + kn2)])); };
  const arms = (a, keys) => { turn(a, 'ArmL', 'UpperArmL', keys.map(([t, l]) => [t, l])); turn(a, 'ArmR', 'UpperArmR', keys.map(([t, , r]) => [t, r]));
    turn(a, 'ArmL', 'ForeArmL', keys.map(([t, , , e = 0]) => [t, -e])); turn(a, 'ArmR', 'ForeArmR', keys.map(([t, , , e = 0, e2 = e]) => [t, -e2])); };
  const pos = (a, keys) => keyTrack(a, 'value', objectPath(o) + ':position', 'vec2', keys.map(([t, dy]) => [t, [x0, +(y0 + dy).toFixed(2)]]));
  const clip = (n, T, loop) => addAnim(NAME + ' ' + n, { length: T, loop: loop ? 'linear' : 'none', step: 0.05 });
  // Jump: a crouch to load (anticipation), the push, then rising with the arms thrown up and the knees tucked
  const jump = clip('Jump', 0.6, false); pos(jump, [[0, 0], [0.12, 12], [0.22, -30], [0.4, -62], [0.6, -70]]);
  legs(jump, [[0, 0, 4], [0.12, -28, 60, -22, 52], [0.22, 8, 6, 12, 4], [0.4, -34, 70, -16, 40], [0.6, -38, 76, -20, 44]]);
  arms(jump, [[0, 0, 0], [0.12, 28, 30, 10], [0.22, -50, -45, 60], [0.6, -52, -48, 85, 80]]); turnOwn(jump, 'Body', [[0, 0], [0.12, 10], [0.25, -3], [0.6, 2]]); swapKeys(jump, expr, [[0, 'Face_Happy']]);
  // Fall: in the air, a loop: the legs reach down for the ground, the arms paddle a little
  const fall = clip('Fall', 0.6, true); legs(fall, [[0, -12, 18, 8, 12], [0.3, -16, 24, 4, 16], [0.6, -12, 18, 8, 12]]);
  arms(fall, [[0, -48, -42, 55], [0.3, -52, -46, 70], [0.6, -48, -42, 55]]); turnOwn(fall, 'Body', [[0, -2], [0.3, -4], [0.6, -2]]); turnOwn(fall, 'Head', [[0, -4], [0.6, -4]]); swapKeys(fall, expr, [[0, 'Face_Smiley']]);
  // Land: the squash on touchdown, then back up to standing
  const land = clip('Land', 0.4, false); pos(land, [[0, -6], [0.06, 16], [0.18, 8], [0.4, 0]]);
  legs(land, [[0, -10, 14, 6, 10], [0.06, -36, 72, -30, 64], [0.18, -20, 40, -16, 34], [0.4, 0, 4]]);
  arms(land, [[0, -48, -42, 50], [0.06, 24, 28, 30], [0.2, 10, 12, 10], [0.4, 0, 0]]); turnOwn(land, 'Body', [[0, 0], [0.06, 12], [0.4, 0]]); swapKeys(land, expr, [[0, 'Face_Smiley']]);
  // Crouch: low and ready, a loop with a little breathing
  const crouch = clip('Crouch', 1.2, true); pos(crouch, [[0, 22], [0.6, 24], [1.2, 22]]);
  legs(crouch, [[0, -46, 86, -40, 80], [0.6, -47, 88, -41, 82], [1.2, -46, 86, -40, 80]]);
  arms(crouch, [[0, -30, -20, 30], [0.6, -32, -22, 32], [1.2, -30, -20, 30]]); turnOwn(crouch, 'Body', [[0, 10], [0.6, 11], [1.2, 10]]); turnOwn(crouch, 'Head', [[0, -8], [1.2, -8]]); swapKeys(crouch, expr, [[0, 'Face_Smiley']]);
  // Attack: a spatula swing: wind back, a fast swing through, follow-through, recover
  const atk = clip('Attack', 0.55, false); turn(atk, 'ArmR', 'UpperArmR', [[0, 0], [0.12, 30], [0.2, -48], [0.3, -52], [0.55, 0]]); turn(atk, 'ArmR', 'ForeArmR', [[0, 0], [0.12, -70], [0.2, -35], [0.3, -38], [0.55, 0]]);
  turn(atk, 'ArmL', 'UpperArmL', [[0, 0], [0.12, -20], [0.25, 25], [0.55, 0]]); turnOwn(atk, 'Body', [[0, 0], [0.12, -6], [0.22, 12], [0.55, 0]]); legs(atk, [[0, 0, 4], [0.12, -8, 14, 10, 8], [0.22, -18, 20, 14, 6], [0.55, 0, 4]]); swapKeys(atk, expr, [[0, 'Face_Happy']]);
  // Hurt: knocked back, then straighten up
  const hurt = clip('Hurt', 0.5, false); lean(hurt, [[0, 0], [0.08, -14, -4], [0.25, -8, -2], [0.5, 0]]); arms(hurt, [[0, 0, 0], [0.08, -42, -46, 40], [0.5, 0, 0]]);
  turnOwn(hurt, 'Head', [[0, 0], [0.08, 10], [0.5, 0]]); legs(hurt, [[0, 0, 4], [0.08, 10, 20, -6, 10], [0.5, 0, 4]]); swapKeys(hurt, expr, [[0, 'Face_Smiley']]);
  return [idle, wave, walk, run, jump, fall, land, crouch, atk, hurt];
}
/** every clip keys every property any of them moves (at its rest value when it doesn't move it): switching or blending
 *  clips (here, in Godot's AnimationTree and in other programs) never leaves a pose behind */
function restFill(anims) {
  const all = new Map(); for (const a of anims) for (const tr of a.tracks) if (!all.has(tr.path)) all.set(tr.path, tr);
  for (const a of anims) for (const [path, tr] of all) { if (a.tracks.some(x => x.path === path)) continue; const t = parseTrack(tr); if (!t?.obj) continue;
    keyTrack(a, tr.type, path, tr.vt, [[0, baseValue(t, t.prop)]], tr.interp); }
}

/** the tutorial Animation Tree: Idle -> Walk -> Run with the conditions moving / running / walking / stopped, Wave as a
 *  one-shot (condition "wave", back to Idle at its end). Built with Easy Mode, so it stays editable there and in Graph view;
 *  a project that already has a tree keeps it. */
function tutorialTree(made) {
  const d = P.doc, o = made.owner; if (d.tree?.states?.length && d.tree.owner === o) return;
  if (d.tree?.states?.length) { d.trees ||= {}; d.trees[d.tree.owner && d.objects.some(x => x.id === d.tree.owner) ? d.tree.owner : '_project'] = d.tree; }   // another character's (or the project's) tree waits
  const T = d.tree = Object.assign(newTree(), { owner: o });   // this character's own tree
  const [idle, wave, walk, run] = made.map(a => a.name);
  compileEasy(T, { mode: 'states', idle, walk, run, walkPos: 0.5, param: 'speed', sync: true, xfade: 0.2, oneshots: [{ anim: wave, cond: 'wave', back: true }] });
}
/** the same kind of tree for another character (extra characters): Idle / Walk / Run by speed, one-shots by condition */
export function easyTree(o, { idle, walk, run, oneshots = [] }) {
  const d = P.doc; if (d.tree?.states?.length && d.tree.owner === o) return;
  if (d.tree?.states?.length) { d.trees ||= {}; d.trees[d.tree.owner && d.objects.some(x => x.id === d.tree.owner) ? d.tree.owner : '_project'] = d.tree; }
  const T = d.tree = Object.assign(newTree(), { owner: o }); compileEasy(T, { mode: 'states', idle, walk, run, walkPos: 0.5, param: 'speed', sync: true, xfade: 0.2, oneshots });
}
// ---------------------------------------------------------------- add to the project
/**
 * Add Spat, the mascot, to the current project. dim '2d': the body (a puppet with Body and Head bones) with four limb puppets
 * behind it that follow the Body bone, and a "Face" swap group that follows the Head bone;
 * '3d': a model, auto-rigged with Mixamo bone names, with a face plane. With animations (default) it also gets Spat Idle,
 * Spat Wave, Spat Walk and Spat Run, and (if the project has none yet) the tutorial Animation Tree. Returns the new object.
 */
// the character's name: Spat, or "Spat 2D" / "Spat 3D" when the project already has a Spat (never "Spat2" with "Spat Idle_2" clips)
let NAME = 'Spat';
export async function addMascot(dim = '3d', { animations = true, scale = 1, sideScroller = false } = {}) {
  checkpoint('Add the Spatula mascot'); let o, face;
  const taken = (n) => P.doc.objects.some(x => !x.parent && x.name === n) || P.doc.anims.some(a => a.name.startsWith(n + ' ') && /(Idle|Wave|Walk|Run)$/.test(a.name));
  NAME = !taken('Spat') ? 'Spat' : !taken('Spat ' + dim.toUpperCase()) ? 'Spat ' + dim.toUpperCase() : 'Spat ' + dim.toUpperCase() + ' ' + (P.doc.objects.filter(x => !x.parent && x.name.startsWith('Spat')).length + 1);
  let feet = 0; if (dim === '2d') { ({ o, feet } = await addMascot2D(scale)); face = P.doc.objects.find(c => c.parent === o.id && c.swap); }
  else ({ o, face } = await addMascot3D());
  if (animations) { const made = dim === '2d' ? anims2D(o, face, feet, !!sideScroller) : anims3D(o, face); restFill(made); for (const a of made) a.owner = o.id; useCharacter(o.id);
    // the stray empty "idle" of a new project's template goes: Spat's own clips replace it
    const stray = P.doc.anims.find(a => a.name === 'idle' && !a.tracks.length); if (stray) { P.doc.anims = P.doc.anims.filter(a => a !== stray); if (P.doc.autoplay === 'idle') P.doc.autoplay = null; }
    made.owner = o.id; tutorialTree(made); P.doc.current = made[0].name; if (!P.doc.autoplay) P.doc.autoplay = made[0].name; }
  markDirty('objects'); markDirty('rig'); markDirty('anim'); select(o.id); emit('dim-for', o); return o;
}
