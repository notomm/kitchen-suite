// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Builds Spatula's bundled starter animation packs (CC0, our own work), in the browser version of Spatula (http, spatulaDebug):
//  - spatula-starter-humanoid.sanim: a neutral adult-proportioned mannequin (1.8 m, T-pose, Mixamo bone names via the auto-rig)
//    with Idle, Walk, Run, Wave and Sit on the Floor, all floor-safe; it retargets onto any rigged humanoid.
//  - spatula-starter-spat.sanim: Spat 3D's cartoon clips (Idle, Wave, Walk, Run).
// Run it from the browser version served from spatula/ with tools/ linked as /_tools (see make_starter.txt): it writes both files into starter/.
import * as THREE from '/vendor/three.module.js';
import { GLTFExporter } from '/vendor/jsm/exporters/GLTFExporter.js';

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return 'data:application/octet-stream;base64,' + btoa(s); };

/** the mannequin: capsules and boxes in a T-pose, facing +Z, 1.8 m. Its proportions (where the joints sit) follow a reference adult body
 *  measured with the auto-rig markers; only those joint positions are used, no part of any third-party mesh. */
function mannequin() {
  const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: 0xb9b1a4, roughness: 0.8 });
  const limb = (a, b, r) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B), m = new THREE.Mesh(new THREE.CapsuleGeometry(r, L, 6, 12), mat);
    m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); g.add(m); };
  const box = (c, s) => { const m = new THREE.Mesh(new THREE.BoxGeometry(...s, 2, 2, 2), mat); m.position.set(...c); g.add(m); };
  box([0, 1.0, 0], [0.3, 0.16, 0.18]); limb([0, 1.05, 0], [0, 1.24, 0], 0.11); box([0, 1.35, 0.01], [0.29, 0.22, 0.19]); limb([-0.13, 1.46, 0], [0.13, 1.46, 0], 0.05);
  limb([0, 1.48, 0], [0, 1.58, 0.005], 0.045); const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), mat); head.scale.set(0.85, 1.12, 1); head.position.set(0, 1.68, 0.01); g.add(head);
  for (const s of [1, -1]) { limb([0.16 * s, 1.475, 0], [0.38 * s, 1.457, 0], 0.042); limb([0.39 * s, 1.457, 0], [0.6 * s, 1.458, 0], 0.034); box([0.665 * s, 1.457, 0.005], [0.11, 0.035, 0.075]);
    limb([0.093 * s, 0.95, 0], [0.093 * s, 0.55, 0], 0.068); limb([0.092 * s, 0.53, 0], [0.084 * s, 0.11, 0], 0.046); box([0.084 * s, 0.035, 0.05], [0.08, 0.07, 0.22]); }
  return g;
}
const MARKERS = { chin: [0, 1.565], lshoulder: [0.16, 1.478], rshoulder: [-0.16, 1.478], lelbow: [0.381, 1.455], relbow: [-0.381, 1.455], lwrist: [0.603, 1.458], rwrist: [-0.603, 1.458],
  groin: [0, 0.988], lknee: [0.093, 0.539], rknee: [-0.093, 0.539], lankle: [0.084, 0.099], rankle: [-0.084, 0.099] };

// rotations: auto-rig bones are not turned at rest, so a bone's local rotation is written with the parent's axes; ops apply in order
const D = Math.PI / 180, R = (...ops) => { const q = new THREE.Quaternion(); for (const [ax, deg] of ops) q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(ax === 'x' ? 1 : 0, ax === 'y' ? 1 : 0, ax === 'z' ? 1 : 0), deg * D)); return q.toArray().map(v => +v.toFixed(5)); };
const C = (p, k = 1) => Math.cos(2 * Math.PI * p * k), S = (p, k = 1) => Math.sin(2 * Math.PI * p * k), pos = (x) => Math.max(0, x);
// arms hanging (from the T-pose), side s = 1 left / -1 right; swing + = backwards; elbow bend + = forearm forwards.
// A relaxed adult arm hangs about 10° out from straight down (80° from the T-pose), a little forward, the elbow softly bent: the hands clear the hips.
const arm = (s, down, swing = 0, out = 0) => R(['z', -s * (down - out)], ['x', swing]), fore = (s, bend) => R(['y', -s * bend]);
// aim a bone of the arm (rest: along ±X) in a world direction, given its parent's world rotation (a quaternion): returns the local rotation
const V3 = (x, y, z) => new THREE.Vector3(x, y, z), qx = (deg) => new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), deg * D);
const aim = (s, dir, parentQ) => new THREE.Quaternion().setFromUnitVectors(V3(s, 0, 0), V3(...dir).normalize().applyQuaternion(parentQ.clone().invert()));
const qa = (q) => q.toArray().map(v => +v.toFixed(5));
const HANG = 80;
// the waving forearm rolls so the palm faces forward (the T-pose palm faces down); the hand then waves side to side
const TWIST = -90, HANDW = -1;
// overlap makes it look alive: every part follows a little after the part that moves it (lag in cycles), timing eases in and out,
// the hips sway and drop over the standing leg, the shoulders turn against the hips and the head stays level
const ease = (x) => x * x * (3 - 2 * x), sm = (x) => ease(Math.max(0, Math.min(1, x)));
const LEG = 0.85, asd = (x) => Math.asin(Math.max(-1, Math.min(1, x))) / D;   // the mannequin's leg length (hip to ankle)
// the hips moved sideways by dx and rolled by roll°: the thighs turn back so the feet stay where they are and flat on the floor
const legs = (dx, roll) => { const z = -roll - asd(dx / LEG); return { z, foot: asd(dx / LEG) }; };
const CLIPS = {
  // feet planted: a slow weight shift from foot to foot (the hips sway, the legs take it, the feet do not move), breathing in the
  // chest and shoulders, a head that looks around a little, arms that hang and follow the body a moment late
  'Starter Idle': { length: 6, loop: true, pose: (p) => { const sh = S(p), br = S(p, 2), dx = 0.012 * sh, roll = 0.8 * S(p - 0.03), L = legs(dx, roll);
    const look = 4 * S(p + 0.1) + 1.5 * S(p, 3), tilt = 1.2 * S(p - 0.08); return {
    Hips: R(['z', roll]), Spine: R(['z', -0.7 * roll]), Spine1: R(['x', 0.9 * br], ['z', -0.4 * roll]), Spine2: R(['x', -0.6 * br], ['y', 0.8 * S(p - 0.05)]),
    Neck: R(['x', 1.5 + 0.4 * br]), Head: R(['y', look], ['x', -1 + 0.8 * S(p, 2) - 0.5 * S(p + 0.2, 3)], ['z', tilt]),
    LeftShoulder: R(['z', 0.9 * br + 0.4 * sh]), RightShoulder: R(['z', -0.9 * br + 0.4 * sh]),
    LeftArm: arm(1, HANG + 0.6 * br, -5 + 1.2 * S(p - 0.1), 1.2 * S(p - 0.08)), RightArm: arm(-1, HANG + 0.6 * br, -5 + 1.2 * S(p - 0.1), -1.2 * S(p - 0.08)),
    LeftForeArm: fore(1, 18 + 2 * S(p - 0.15)), RightForeArm: fore(-1, 17 + 2 * S(p - 0.2)), LeftHand: R(['x', -6], ['z', 2]), RightHand: R(['x', -5], ['z', -2]),
    LeftUpLeg: R(['z', L.z]), RightUpLeg: R(['z', L.z]), LeftFoot: R(['z', L.foot]), RightFoot: R(['z', L.foot]),
    hipsX: dx, hipsY: 0 }; } },
  'Starter Walk': { length: 1.0, loop: true, pose: (p) => { const leg = (ph) => { const th = -22 * C(p + ph), kn = 6 + 52 * Math.pow(pos(S(p + ph - 0.5)), 1.4); return { th, kn, ft: -(th + kn) * 0.75 + 12 * pos(-S(p + ph - 0.1)) }; };
    const Lg = leg(0), Rg = leg(0.5), roll = 3 * S(p), dx = 0.018 * S(p - 0.05), yaw = -5 * C(p), cmp = legs(dx, roll);
    const swing = (lag) => 16 * C(p - lag), bendL = 14 + 18 * Math.pow((1 - C(p - 0.1)) / 2, 1.5), bendR = 14 + 18 * Math.pow((1 + C(p - 0.1)) / 2, 1.5); return {
    Hips: R(['y', yaw], ['z', roll]), Spine: R(['x', 2], ['y', 2.5 * C(p - 0.02)], ['z', -0.6 * roll]), Spine1: R(['x', 2], ['y', 3 * C(p - 0.04)], ['z', -0.3 * roll]), Spine2: R(['x', 1], ['y', 2.5 * C(p - 0.06)]),
    Neck: R(['y', -1 * C(p - 0.06)]), Head: R(['y', -1.5 * C(p - 0.08)], ['x', -1 + 1.2 * C(p, 2)], ['z', -0.3 * roll]),
    LeftShoulder: R(['y', 4 * C(p - 0.04)], ['z', 1 * S(p, 2)]), RightShoulder: R(['y', 4 * C(p - 0.04)], ['z', -1 * S(p, 2)]),
    LeftUpLeg: R(['z', cmp.z], ['x', Lg.th]), LeftLeg: R(['x', Lg.kn]), LeftFoot: R(['z', cmp.foot], ['x', Lg.ft]), RightUpLeg: R(['z', cmp.z], ['x', Rg.th]), RightLeg: R(['x', Rg.kn]), RightFoot: R(['z', cmp.foot], ['x', Rg.ft]),
    // the arms swing against the legs a moment late; the forearm and the hand follow later still (the elbow bends as the arm comes forward)
    LeftArm: arm(1, HANG + 1 + 1.5 * C(p - 0.05), -4 + swing(0.04)), RightArm: arm(-1, HANG + 1 - 1.5 * C(p - 0.05), -4 - swing(0.04)),
    LeftForeArm: fore(1, bendL), RightForeArm: fore(-1, bendR), LeftHand: R(['x', -6 + 6 * C(p - 0.14)]), RightHand: R(['x', -6 - 6 * C(p - 0.14)]),
    hipsX: dx, hipsY: -0.022 * C(p, 2) - 0.01 }; } },
  'Starter Run': { length: 0.68, loop: true, pose: (p) => { const leg = (ph) => { const th = -42 * C(p + ph) - 6, kn = 18 + 92 * Math.pow(pos(S(p + ph - 0.45)), 1.1); return { th, kn, ft: -(th + kn) * 0.6 }; };
    const Lg = leg(0), Rg = leg(0.5), roll = 4 * S(p - 0.02), dx = 0.01 * S(p - 0.05), cmp = legs(dx, roll), bendL = 74 + 22 * Math.pow((1 - C(p - 0.08)) / 2, 1.2), bendR = 74 + 22 * Math.pow((1 + C(p - 0.08)) / 2, 1.2); return {
    Hips: R(['y', -9 * C(p)], ['z', roll]), Spine: R(['x', 7], ['y', 4 * C(p - 0.02)], ['z', -0.6 * roll]), Spine1: R(['x', 4], ['y', 5 * C(p - 0.04)], ['z', -0.3 * roll]), Spine2: R(['x', 2], ['y', 4 * C(p - 0.06)]),
    Neck: R(['x', -6], ['y', -2 * C(p - 0.06)]), Head: R(['x', -4 + 1.5 * C(p, 2)], ['y', -2 * C(p - 0.08)]),
    LeftShoulder: R(['y', 5 * C(p - 0.04)], ['z', 2 + 2 * pos(-C(p - 0.04))]), RightShoulder: R(['y', 5 * C(p - 0.04)], ['z', -2 - 2 * pos(C(p - 0.04))]),
    LeftUpLeg: R(['z', cmp.z], ['x', Lg.th]), LeftLeg: R(['x', Lg.kn]), LeftFoot: R(['z', cmp.foot], ['x', Lg.ft]), RightUpLeg: R(['z', cmp.z], ['x', Rg.th]), RightLeg: R(['x', Rg.kn]), RightFoot: R(['z', cmp.foot], ['x', Rg.ft]),
    // elbows near 90°, the arms pumping beside the ribs a moment after the legs; relaxed hands that trail
    LeftArm: arm(1, HANG - 3, -2 + 30 * C(p - 0.04)), RightArm: arm(-1, HANG - 3, -2 - 30 * C(p - 0.04)), LeftForeArm: fore(1, bendL), RightForeArm: fore(-1, bendR),
    LeftHand: R(['x', -10 + 8 * C(p - 0.14)]), RightHand: R(['x', -10 - 8 * C(p - 0.14)]),
    hipsX: dx, hipsY: -0.05 * C(p, 2) - 0.05 }; } },
  // feet planted: the weight goes onto the left leg, the body and head lean into the wave, the forearm waves and the hand follows late
  'Starter Wave': { length: 2.8, loop: true, pose: (p) => { const t = p * 2.8, e = sm(t / 0.5) * (1 - sm((t - 2.2) / 0.55)), ef = sm(t / 0.38) * (1 - sm((t - 2.28) / 0.47)), on = sm((t - 0.35) / 0.3) * (1 - sm((t - 2.05) / 0.3));
    const wv = 16 * Math.sin(2 * Math.PI * 1.5 * (t - 0.35)) * on, wh = 10 * Math.sin(2 * Math.PI * 1.5 * (t - 0.47)) * on, dx = 0.01 * e, roll = 0.8 * e, L = legs(dx, roll); return {
    Hips: R(['z', roll]), Spine: R(['z', -0.8 * roll]), Spine1: R(['z', -1.5 * e], ['x', 0.8 * S(p, 2)]), Spine2: R(['y', -4 * e], ['z', -0.8 * e]),
    Neck: R(['z', 2 * e]), Head: R(['z', 5 * e + 0.8 * wv / 16 * e], ['y', -7 * e], ['x', -2 * e]),
    // the collarbone rises with an arm raised overhead (in real shoulders it and the shoulder blade make about a third of the lift)
    RightShoulder: R(['z', -10 * e], ['y', -3 * e]), LeftShoulder: R(['z', 0.5 * S(p, 2)]),
    // the elbow leads: on the way up (and down) the arm passes a little in front of the body and the forearm is already bent
    RightArm: R(['z', HANG - (HANG + 16) * e + 2 * wv / 16], ['x', -14 * e], ['y', 30 * Math.sin(Math.PI * e)]), RightForeArm: R(['x', TWIST * ef], ['z', -72 * ef + wv], ['y', 16 * (1 - ef) + 30 * Math.sin(Math.PI * ef)]), RightHand: R(['x', -4 * (1 - e)], ['y', HANDW * wh * e]),
    LeftArm: arm(1, HANG, -5 + S(p, 2)), LeftForeArm: fore(1, 18), LeftHand: R(['x', -6]),
    LeftUpLeg: R(['z', L.z]), RightUpLeg: R(['z', L.z]), LeftFoot: R(['z', L.foot]), RightFoot: R(['z', L.foot]),
    hipsX: dx, hipsY: 0 }; } },
  // sitting on the floor leaning back on both hands (planted behind, a little out to the sides), one leg out straight, the other knee up
  // with the foot flat; the head stays level and looks straight ahead; breathing
  'Starter Sit Floor': { length: 6, loop: true, pose: (p) => { const br = S(p, 2), lean = -46; return {
    Hips: R(['x', lean]), Spine: R(['x', 3]), Spine1: R(['x', 3 + 1.2 * br]), Spine2: R(['x', 2 - 0.6 * br]), Neck: R(['x', 16]), Head: R(['x', 22 + 0.5 * S(p, 2)], ['y', 1.5 * S(p + 0.1)]),
    // right leg out straight, the foot relaxed (toes up and a little out); left knee up, the foot flat on the floor
    RightUpLeg: R(['x', -40], ['z', -6]), RightLeg: R(['x', 4]), RightFoot: R(['x', 30], ['z', -6]),
    LeftUpLeg: R(['x', -78], ['z', 5]), LeftLeg: R(['x', 80]), LeftFoot: R(['x', 44]),
    LeftShoulder: R(['z', -8 + 0.8 * br]), RightShoulder: R(['z', 8 - 0.8 * br]),
    // the arms go down and back to the floor behind the hips, elbows almost straight, palms flat with the fingers pointing back and out
    ...(() => { const body = qx(lean + 8 + 0.6 * br), o = {};
      for (const [s, sd] of [[1, 'Left'], [-1, 'Right']]) { const aq = aim(s, [0.22 * s, -0.92, -0.33], body), fq = aim(s, [0.16 * s, -0.96, -0.22], body.clone().multiply(aq)), hq = aim(s, [0.45 * s, -0.25, -0.86], body.clone().multiply(aq).multiply(fq));
        o[sd + 'Arm'] = qa(aq); o[sd + 'ForeArm'] = qa(fq); o[sd + 'Hand'] = qa(hq); }
      return o; })(),
    hipsY: -0.6 }; } },
};

export async function makeStarters({ debug = false } = {}) {
  const D_ = window.spatulaDebug, K = await import('/js/kits.js'), V = await import('/js/viewport.js'), R3 = await import('/js/rig3d.js'), A = await import('/js/core/anim.js'), Doc = await import('/js/core/doc.js');
  document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open')); D_.P.dirty = false; await D_.A.newProject('3d'); D_.P.doc.objects.splice(0); D_.P.doc.anims = D_.P.doc.anims.filter(a => a.name === 'RESET');
  const glb = await new Promise((res, rej) => new GLTFExporter().parse(mannequin(), (r) => res(new Uint8Array(r)), rej, { binary: true }));
  await D_.importBytes([{ name: 'Starter Mannequin.glb', bytes: glb }]); await wait(1500); document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open'));
  let o = D_.P.doc.objects.find(x => x.type === 'model'); await D_.MCP.auto_rig({ path: o.name, markers: MARKERS, fingers: false }); await wait(1500);
  o = D_.P.doc.objects.find(x => x.type === 'model'); const e = V.entryOf(o), key = {}; for (const [k, x] of e.inst.index) if (x.kind === 'bone') key[x.node.name] = k;
  const hipsRest = e.inst.index.get(key.Hips).node.position.toArray(), base = Doc.objectPath(o) + '/', made = [];
  for (const [name, c] of Object.entries(CLIPS)) {
    const a = A.newAnimation(name, { length: c.length, loop: c.loop ? 'linear' : 'none', step: 1 / 30 }); a.owner = o.id; const tr = {}, n = Math.round(c.length * 20);
    for (let i = 0; i <= n; i++) { const t = +(i * c.length / n).toFixed(4), P_ = c.pose(i / n);
      for (const [b, q] of Object.entries(P_)) { if (b === 'hipsX') continue; if (b === 'hipsY') { (tr.hips ||= A.newTrack('position_3d', base + key.Hips)); A.setKey(tr.hips, t, [+(hipsRest[0] + (P_.hipsX || 0)).toFixed(5), +(hipsRest[1] + q).toFixed(5), hipsRest[2]]); continue; }
        if (!key[b]) continue; (tr[b] ||= A.newTrack('rotation_3d', base + key[b])); A.setKey(tr[b], t, q); } }
    a.tracks = Object.values(tr); for (const t of a.tracks) t.interp = 'linear'; D_.P.doc.anims.push(a); R3.groundClip(e, a); made.push(name); }
  if (debug) return { made, o: o.id };
  const human = K.makeAnimPack(o, { name: 'Starter: Realistic Humanoid (CC0)', anims: made });
  // the cartoon set, from Spat
  D_.P.dirty = false; await D_.A.newProject('3d'); D_.P.doc.objects.splice(0); await D_.MCP.add_mascot({ dim: '3d' }); await wait(2500);
  for (const a of D_.P.doc.anims) a.name = a.name.replace(/^Spat /, 'Spat Starter ');
  const s = D_.P.doc.objects.find(x => x.type === 'model'), spat = K.makeAnimPack(s, { name: 'Starter: Spat Cartoon (CC0)', anims: ['Spat Starter Idle', 'Spat Starter Wave', 'Spat Starter Walk', 'Spat Starter Run'] });
  // the 2D side-scroller pack: Spat 2D's extra clips (Jump, Fall, Land, Crouch, Attack, Hurt), for Spat-like 2D puppets
  D_.P.dirty = false; await D_.A.newProject('2d'); D_.P.doc.objects.splice(0); const { addMascot } = await import('/js/mascot.js'); const s2 = await addMascot('2d', { sideScroller: true }); await wait(1500);
  const side = K.makeAnimPack(s2, { name: 'Starter: 2D Side-scroller (Spat, CC0)', anims: ['Jump', 'Fall', 'Land', 'Crouch', 'Attack', 'Hurt'].map(n => 'Spat ' + n) });
  // the side-view humanoid pack and its test character Ratchet (Auto-rig 2D, side, chibi): see make_side.js
  D_.P.dirty = false; await D_.A.newProject('2d'); D_.P.doc.objects.splice(0); const SV = await import('/_tools/starter/make_side.js'), rs = await SV.makeSide(D_); await wait(800);
  const sideh = K.makeAnimPack(rs.o, { name: 'Starter: 2D Side-view Humanoid (Ratchet, CC0)', anims: rs.made }), ratchet = K.makeCharacterKit([rs.o], { name: 'Ratchet (2D side-scroller test character, CC0)' });
  window.__human = b64(human); window.__spat = b64(spat); window.__side = b64(side); window.__sideh = b64(sideh); window.__ratchet = b64(ratchet);
  return { human: human.length, spat: spat.length, side: side.length, sideh: sideh.length, ratchet: ratchet.length, clips: made };
}
