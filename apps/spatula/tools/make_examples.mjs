// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Makes the example files in examples/ (a skinned arm with a Wave animation, a small Whisk kit). Run: node tools/make_examples.mjs (needs the three npm package)
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import fs from 'fs'; import zlib from 'zlib';
globalThis.FileReader = class { readAsArrayBuffer(b) { b.arrayBuffer().then(a => { this.result = a; this.onloadend?.(); this.onload?.(); }); } readAsDataURL(b) { b.arrayBuffer().then(a => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(a).toString('base64'); this.onloadend?.(); this.onload?.(); }); } };
// a little skinned "arm": 3 bones, a cylinder, a wave animation and a blend shape
const geo = new THREE.CylinderGeometry(0.15, 0.15, 2, 8, 8, false); geo.translate(0, 1, 0);
const pos = geo.attributes.position, si = [], sw = [];
for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); const b = Math.min(1, Math.floor(y / 1)); const t = y % 1; si.push(b, Math.min(2, b + 1), 0, 0); sw.push(1 - t, t, 0, 0); }
geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
const morph = pos.clone(); for (let i = 0; i < morph.count; i++) morph.setX(i, morph.getX(i) * 2); geo.morphAttributes.position = [morph];
const b0 = new THREE.Bone(); b0.name = 'Root'; const b1 = new THREE.Bone(); b1.name = 'Elbow'; b1.position.y = 1; const b2 = new THREE.Bone(); b2.name = 'Hand'; b2.position.y = 1; b0.add(b1); b1.add(b2);
const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xbfa226 })); mesh.name = 'ArmMesh'; mesh.morphTargetDictionary = { Fat: 0 }; mesh.morphTargetInfluences = [0];
const arm = new THREE.Group(); arm.name = 'Armature'; arm.add(b0); arm.add(mesh); mesh.bind(new THREE.Skeleton([b0, b1, b2]));
const scene = new THREE.Scene(); scene.add(arm);
const q = (deg) => new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, deg * Math.PI / 180)).toArray();
const clip = new THREE.AnimationClip('Wave', 2, [ new THREE.QuaternionKeyframeTrack('Elbow.quaternion', [0, 1, 2], [...q(0), ...q(60), ...q(0)]), new THREE.VectorKeyframeTrack('Root.position', [0, 2], [0, 0, 0, 0, 0.5, 0]) ]);
const ex = new GLTFExporter();
const glb = await ex.parseAsync(scene, { binary: true, animations: [clip] });
fs.writeFileSync('examples/arm.glb', Buffer.from(glb)); console.log('glb', glb.byteLength);
const col = { name: 'Test kit', pieces: [
  { id: 'p1', name: 'Lamp', parts: [
    { id: 'a1', shape: 'box', p: { w: 1, h: 0.2, d: 1, bevel: 0, top: 0 }, pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1], mat: { tex: 'stone_l' }, name: 'base' },
    { id: 'a2', shape: 'cyl', p: { sides: 8, r: 0.1, rTop: 0.1, h: 2 }, pos: [0, 0.2, 0], rot: [0, 0, 0], mat: { tex: 'steel' }, name: 'pole' },
    { id: 'a3', shape: 'sphere', p: { r: 0.3, segments: 8, rings: 6 }, pos: [0, 2.0, 0], rot: [0, 0, 0], mat: { tex: 'neon_cyan' }, name: 'bulb' } ] },
  { id: 'p2', name: 'Crate', parts: [ { id: 'b1', shape: 'box', p: { w: 1, h: 1, d: 1, bevel: 0.1, top: 0 }, pos: [0, 0, 0], rot: [0, 45, 0], mat: { tex: 'stone_l', h: 40 }, name: 'crate' } ] } ] };
fs.writeFileSync('examples/kit.wsk', zlib.gzipSync(JSON.stringify({ format: 'whisk', version: 1, app: 'Whisk', saved: new Date().toISOString(), collection: col })));
