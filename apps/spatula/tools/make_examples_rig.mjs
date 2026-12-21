// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Makes examples/figure.glb (a static T-pose figure to auto-rig) and examples/Walking.glb (a skeleton with Mixamo bone names and a test walk, to try retargeting). Run: node tools/make_examples_rig.mjs
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import fs from 'fs';
globalThis.FileReader = class { readAsArrayBuffer(b) { b.arrayBuffer().then(a => { this.result = a; this.onloadend?.(); this.onload?.(); }); } readAsDataURL(b) { b.arrayBuffer().then(a => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(a).toString('base64'); this.onloadend?.(); this.onload?.(); }); } };
const box = (w, h, d, x, y, z, seg = 4) => { const g = new THREE.BoxGeometry(w, h, d, seg, seg * 2, seg); g.translate(x, y, z); g.deleteAttribute('uv'); return g; };
// a static T-pose figure, 1.8 m (no skeleton): for the auto-rig
const parts = [box(0.36, 0.6, 0.2, 0, 1.2, 0), box(0.3, 0.2, 0.18, 0, 0.85, 0), box(0.22, 0.26, 0.22, 0, 1.65, 0), box(0.08, 0.1, 0.08, 0, 1.5, 0),
  box(0.7, 0.1, 0.1, 0.52, 1.43, 0, 8), box(0.7, 0.1, 0.1, -0.52, 1.43, 0, 8), box(0.13, 0.82, 0.14, 0.1, 0.4, 0, 8), box(0.13, 0.82, 0.14, -0.1, 0.4, 0, 8), box(0.12, 0.06, 0.24, 0.1, 0.03, 0.06), box(0.12, 0.06, 0.24, -0.1, 0.03, 0.06)];
const g = mergeGeometries(parts.map(p => p.toNonIndexed())); g.computeVertexNormals();
const statue = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x9a8a7a })); statue.name = 'Body'; const s1 = new THREE.Scene(); s1.add(statue);
const ex = new GLTFExporter(); fs.writeFileSync('examples/figure.glb', Buffer.from(await ex.parseAsync(s1, { binary: true })));
// a Mixamo-style skeleton (T-pose, mixamorig names) with a walk-ish animation
const J = {}; const mk = (name, parent, pos) => { const b = new THREE.Bone(); b.name = 'mixamorig' + name; b.position.set(...pos); if (parent) J[parent].add(b); J[name] = b; return b; };
mk('Hips', null, [0, 1.0, 0]); mk('Spine', 'Hips', [0, 0.1, 0]); mk('Spine1', 'Spine', [0, 0.12, 0]); mk('Spine2', 'Spine1', [0, 0.14, 0]); mk('Neck', 'Spine2', [0, 0.16, 0]); mk('Head', 'Neck', [0, 0.1, 0]);
for (const [S, x] of [['Left', 1], ['Right', -1]]) { mk(S + 'Shoulder', 'Spine2', [0.06 * x, 0.12, 0]); mk(S + 'Arm', S + 'Shoulder', [0.12 * x, 0, 0]); mk(S + 'ForeArm', S + 'Arm', [0.27 * x, 0, 0]); mk(S + 'Hand', S + 'ForeArm', [0.25 * x, 0, 0]);
  mk(S + 'UpLeg', 'Hips', [0.09 * x, -0.05, 0]); mk(S + 'Leg', S + 'UpLeg', [0, -0.43, 0]); mk(S + 'Foot', S + 'Leg', [0, -0.42, 0]); mk(S + 'ToeBase', S + 'Foot', [0, -0.08, 0.12]); }
const bones = Object.values(J); const sg = new THREE.BoxGeometry(0.1, 0.1, 0.1); const n = sg.attributes.position.count; sg.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4)); sg.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
const sm = new THREE.SkinnedMesh(sg, new THREE.MeshStandardMaterial()); sm.name = 'Beta_Joints'; const root = new THREE.Group(); root.name = 'Armature'; root.add(J.Hips); root.add(sm); sm.bind(new THREE.Skeleton(bones));
const s2 = new THREE.Scene(); s2.add(root);
const Q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)).toArray(); const T = [0, 0.5, 1];
const tracks = [ new THREE.QuaternionKeyframeTrack('mixamorigLeftArm.quaternion', T, [...Q(0, 0, -1.2), ...Q(0, 0, -1.0), ...Q(0, 0, -1.2)]), new THREE.QuaternionKeyframeTrack('mixamorigRightArm.quaternion', T, [...Q(0, 0, 1.2), ...Q(0, 0, 1.0), ...Q(0, 0, 1.2)]),
  new THREE.QuaternionKeyframeTrack('mixamorigLeftUpLeg.quaternion', T, [...Q(0.5, 0, 0), ...Q(-0.5, 0, 0), ...Q(0.5, 0, 0)]), new THREE.QuaternionKeyframeTrack('mixamorigRightUpLeg.quaternion', T, [...Q(-0.5, 0, 0), ...Q(0.5, 0, 0), ...Q(-0.5, 0, 0)]),
  new THREE.VectorKeyframeTrack('mixamorigHips.position', T, [0, 1.0, 0, 0, 0.95, 0.4, 0, 1.0, 0.8]) ];
fs.writeFileSync('examples/Walking.glb', Buffer.from(await ex.parseAsync(s2, { binary: true, animations: [new THREE.AnimationClip('mixamo.com', 1, tracks)] })));
console.log('ok');
