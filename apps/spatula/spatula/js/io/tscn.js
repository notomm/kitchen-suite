// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Import a Godot scene (.tscn) into the Director: the models it places (instanced .glb / .gltf / .fbx, also inside instanced
// .tscn scenes such as a character scene) come in at their places, and so do its Camera3D nodes. Lights, environments, meshes
// stored inside the scene (CSG, primitives) and 2D nodes are listed as not imported. Desktop only: it reads the files the scene
// points to (res:// paths, from the Godot project the .tscn is in).
import * as THREE from '../../vendor/three.module.js';
import { P, addObject, makeObject, checkpoint, markDirty, emit } from '../core/doc.js';
import { NATIVE } from '../ui.js';
import { importFiles } from './import.js';

const attrs = (s) => { const o = {}; for (const m of s.matchAll(/(\w+)=("([^"]*)"|[^\s\]]+)/g)) o[m[1]] = m[3] ?? m[2]; return o; };
const nums = (s) => (String(s).replace(/^[^(]*\(/, '').match(/-?[\d.]+(?:e[-+]?\d+)?/gi) || []).map(Number);   // the numbers inside the brackets (not the 3 of Vector3)
const dirOf = (p) => p.replace(/[\\/][^\\/]*$/, ''), join = (a, b) => a.replace(/[\\/]+$/, '') + '/' + b.replace(/^\.?\//, '');

/** the parts of a .tscn: ext resources (id -> path) and nodes ({ name, type, parent, instance, props }) */
export function parseTscn(text) {
  const ext = new Map(), nodes = []; let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^\[(\w+)\s*(.*)\]\s*$/);
    if (h) { cur = null; const a = attrs(h[2]); if (h[1] === 'ext_resource') ext.set(a.id, a.path); else if (h[1] === 'node') { cur = { name: a.name, type: a.type || null, parent: a.parent ?? null, instance: (h[2].match(/instance=ExtResource\(\s*"?([^")]+)"?\s*\)/) || [])[1] || null, props: {} }; nodes.push(cur); } continue; }
    const p = cur && line.match(/^([\w/]+)\s*=\s*(.+)$/); if (p) cur.props[p[1]] = p[2];
  }
  return { ext, nodes };
}
/** a node's own transform (Godot's Transform3D: the basis row by row, then the origin) */
function local(n) {
  const m = new THREE.Matrix4(), t = n.props.transform;
  if (t && /^Transform3D/.test(t)) { const v = nums(t); if (v.length >= 12) m.set(v[0], v[1], v[2], v[9], v[3], v[4], v[5], v[10], v[6], v[7], v[8], v[11], 0, 0, 0, 1);   /* rows, then the origin */ }
  else if (n.props.position && /^Vector3/.test(n.props.position)) m.setPosition(...nums(n.props.position));
  return m;
}

/** import the scene at `path`; returns { made: object ids, notes } */
export async function importTscn(path) {
  if (!NATIVE?.readFile) throw new Error('importing a Godot scene needs the desktop app (it reads the files the scene points to)');
  const root = await NATIVE.godotRoot(path), made = [], skipped = {}, cache = new Map(), notes = [];
  checkpoint('Import a Godot scene');
  const resolve = (p, here) => /^res:\/\//.test(p) ? (root ? join(root, p.slice(6)) : null) : join(dirOf(here), p);
  const scene = async (file, base, depth, prefix) => {
    const { ext, nodes } = parseTscn(new TextDecoder().decode(await NATIVE.readFile(file))), world = new Map();
    for (const n of nodes) { const key = n.parent === null ? '.' : n.parent === '.' ? n.name : n.parent + '/' + n.name, par = n.parent === null ? null : n.parent === '.' ? '.' : n.parent;
      const w = (par === null ? base.clone() : (world.get(par) || base).clone()).multiply(local(n)); world.set(key, w); const label = (prefix ? prefix + ' ' : '') + (n.parent === null && prefix ? '' : n.name);
      const inst = n.instance && ext.get(n.instance), abs = inst && resolve(inst, file);
      if (abs && /\.(glb|gltf|fbx)$/i.test(abs)) { await model(abs, (label || n.name).trim(), w); continue; }
      if (abs && /\.tscn$/i.test(abs)) { if (depth < 4) await scene(abs, w, depth + 1, (label || n.name).trim()); continue; }
      if (abs) { skipped[`instanced ${abs.split('.').pop()}`] = (skipped[`instanced ${abs.split('.').pop()}`] || 0) + 1; continue; }
      if (n.type === 'Camera3D') { const c = addObject(makeObject('camera3d', n.name)); put(c, w); const f = nums(n.props.fov || '')[0]; if (f) c.props.fov = f; c.props.current = /true/.test(n.props.current || ''); made.push(c.id); continue; }
      if (/Light3D$|^WorldEnvironment$|^MeshInstance3D$|^CSG|^GPUParticles|^Decal$|^ReflectionProbe$/.test(n.type || '') || /2D$/.test(n.type || '')) skipped[n.type] = (skipped[n.type] || 0) + 1;
    }
  };
  const put = (o, w) => { const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); w.decompose(p, q, s); o.props.position = p.toArray().map(v => +v.toFixed(5)); o.props.quaternion = q.toArray().map(v => +v.toFixed(6)); o.props.scale = s.toArray().map(v => +v.toFixed(5)); };
  const model = async (abs, name, w) => {
    let id = cache.get(abs), o = null;
    if (!id) { let bytes; try { bytes = await NATIVE.readFile(abs); } catch (e) { notes.push(`${abs.split(/[\\/]/).pop()}: could not be read`); return; }
      const r = await importFiles([{ name: abs.split(/[\\/]/).pop(), bytes, path: abs }]); for (const m of r.msgs || []) notes.push(typeof m === 'string' ? m : m.warn); o = P.doc.objects.find(x => x.id === r.made[0]); if (!o) return; cache.set(abs, o.asset); o.name = name; }
    else { o = addObject(makeObject('model', name, { asset: id })); }
    put(o, w); made.push(o.id);
  };
  await scene(path, new THREE.Matrix4(), 0, '');
  const a = P.doc.anims.find(x => x.name === P.doc.current && x.cutscene); if (a?.cast) a.cast.push(...made);   // what comes in is in the open cutscene
  const sk = Object.entries(skipped); if (sk.length) notes.push(`Not imported: ${sk.map(([k, n]) => `${n} ${k}`).join(', ')} (Spatula brings in the models and cameras).`);
  markDirty('objects'); markDirty('anim'); emit('change', 'objects'); return { made, notes, root };
}
