// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Facial elements: faces made of swappable pictures instead of blend shapes, keyed like any other property.
//  2D  a swap group: a Node2D (or Sprite2D) whose children are the expressions (Face_Happy, Face_Smiley…); one shows at a
//      time. Its "expression" property holds the visible child's name: a dropdown in the Inspector and a discrete track.
//  3D  a face plane: a mesh inside a model (a decal plane in front of the head) with a list of pictures; its "expression"
//      property picks the picture.
// Exports turn expression tracks into what each target understands, always as stepped (discrete) keys:
//  Godot 2D  one "visible" track per child of the group          Godot 3D  a surface_material_override/0 track (materials)
//  glTF (Blender / Unreal)  one plane per picture with a "hidden" shape key, switched on and off with STEP keys
//  spritesheets             drawn from the viewport, so they show the swaps as they are
import * as THREE from '../vendor/three.module.js';
import { P, obj, is2D, objectPath, resolvePath } from './core/doc.js';
import { newTrack, setKey, evalTrack } from './core/anim.js';
import { swapOptions, swapDefault, writeValue, REST } from './edit.js';
import { addAsset, imageSize } from './io/import.js';
import { imageTexture } from './io/models.js';

const kids = (o) => P.doc.objects.filter(c => c.parent === o.id);
const stem = (n) => String(n).split(/[\\/]/).pop().replace(/\.[^.]+$/, '');

// ---------------------------------------------------------------- 2D swap groups
/** make (or stop making) a 2D node a swap group. Its children all become visible: the group decides which one shows. */
export function makeSwapGroup(o, on = true) {
  if (!o || !is2D(o)) throw new Error('only a 2D node can be a swap group');
  if (!on) { delete o.swap; delete o.props.expression; return o; }
  const ks = kids(o); if (ks.length < 2) throw new Error(`${o.name} needs at least two children (the expressions) to be a swap group`);
  const shown = ks.find(c => c.props.visible !== false) || ks[0];
  o.swap = true; o.props.expression = shown.name; for (const c of ks) c.props.visible = true; return o;
}
/** is this node hidden in the rest pose because its swap group shows another child? */
export function hiddenBySwap(o) {
  const par = o.parent ? obj(o.parent) : null; if (!par?.swap || !is2D(par)) return false;
  return (par.props.expression ?? swapDefault({ obj: par })) !== o.name;
}

// ---------------------------------------------------------------- 3D face planes
/** the picture a mesh shows now (its base colour texture), as PNG bytes, or null */
async function meshPicture(node) {
  let img = null; node?.traverse(n => { if (!img && n.isMesh && !Array.isArray(n.material) && n.material?.map?.image) img = n.material.map.image; }); if (!img) return null;
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
  const blob = await new Promise(r => c.toBlob(r, 'image/png')); return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
async function pictureAsset(name, bytes) { const [w, h] = await imageSize(bytes); return addAsset(name, 'png', bytes, { w, h, pixel: false }); }
/**
 * Make a mesh inside a model a face plane. Its current picture (if it has one) becomes the first expression, named `first`
 * (or after the picture). pictures: [{ name, bytes }] are added after it. Returns the slot.
 */
export async function makeFacePlane(o, inner, { first = null, pictures = [] } = {}) {
  if (o?.type !== 'model') throw new Error('a face plane is a mesh inside a 3D model');
  const ent = REST.get(o, inner); if (!ent || ent.kind !== 'mesh') throw new Error(`${inner || 'that node'} is not a mesh of ${o.name}`);
  const slot = (o.faces ||= {})[inner] ||= { options: [] };
  if (!slot.options.length) { const bytes = await meshPicture(ent.node); if (bytes) slot.options.push({ name: uniqueOption(slot, first || 'Default'), asset: await pictureAsset(`${o.name} - ${first || 'face'}.png`, bytes) }); }
  for (const p of pictures) await addFaceOption(o, inner, p.name, p.bytes);
  if (!slot.options.length) { delete o.faces[inner]; throw new Error('this mesh has no picture: add the expressions as pictures'); }
  return slot;
}
const uniqueOption = (slot, name) => { name = String(name || 'Face').replace(/[:/"]/g, '_').trim() || 'Face'; const taken = new Set(slot.options.map(x => x.name)); if (!taken.has(name)) return name; let n = 2; while (taken.has(name + ' ' + n)) n++; return name + ' ' + n; };
export async function addFaceOption(o, inner, name, bytes) {
  const slot = o.faces?.[inner]; if (!slot) throw new Error('make it a face plane first');
  const opt = { name: uniqueOption(slot, name || 'Face'), asset: await pictureAsset(`${o.name} - ${name || 'face'}.png`, bytes) }; slot.options.push(opt); return opt;
}
const exprPath = (o, inner) => objectPath(o) + (inner ? '/' + inner : '') + ':expression';
/** rename an expression of a face plane; its keys follow */
export function renameFaceOption(o, inner, from, to) {
  const slot = o.faces?.[inner], opt = slot?.options.find(x => x.name === from); if (!opt) throw new Error(`no expression "${from}"`);
  to = uniqueOption({ options: slot.options.filter(x => x !== opt) }, to); opt.name = to;
  const ov = o.nodes?.[inner]; if (ov?.expression === from) ov.expression = to;
  for (const a of P.doc.anims) for (const tr of a.tracks) if (tr.path === exprPath(o, inner)) for (const k of tr.keys) if (k.v === from) k.v = to;
  return to;
}
/** remove an expression of a face plane (the last one removes the face plane, and its tracks) */
export function removeFaceOption(o, inner, name) {
  const slot = o.faces?.[inner]; if (!slot) return; slot.options = slot.options.filter(x => x.name !== name);
  if (!slot.options.length) { delete o.faces[inner]; if (o.nodes?.[inner]) delete o.nodes[inner].expression; for (const a of P.doc.anims) a.tracks = a.tracks.filter(tr => tr.path !== exprPath(o, inner)); }
}
/** set the expression of a swap group / face plane (a key at the playhead when it is animated, or with key: true): { how: 'key' | 'base', value } */
export function setExpression(t, value, { key = false } = {}) {
  const opts = swapOptions(t); if (!opts.length) throw new Error(`${objectPath(t.obj)}${t.inner ? '/' + t.inner : ''} is not a swap group or a face plane`);
  const m = opts.find(x => x.value === value) || opts.find(x => x.label.toLowerCase() === String(value).toLowerCase());
  if (!m) throw new Error(`no expression "${value}": ${opts.map(x => x.label).join(', ')}`);
  return { how: writeValue(t, 'expression', m.value, { forceKey: key }), value: m.value };
}
/** every swap group and face plane of the project (for Claude and the exporters) */
export function faceSlots() {
  const out = [];
  for (const o of P.doc.objects) {
    if (o.swap && is2D(o)) out.push({ path: objectPath(o), kind: 'swap_group', expressions: swapOptions({ obj: o }).map(x => x.value), value: o.props.expression ?? swapDefault({ obj: o }) });
    for (const [inner, slot] of Object.entries(o.faces || {})) out.push({ path: objectPath(o) + '/' + inner, kind: 'face_plane', expressions: slot.options.map(x => x.name), value: o.nodes?.[inner]?.expression ?? slot.options[0]?.name });
  }
  return out;
}

// ---------------------------------------------------------------- exports
/** what an expression track drives: { obj, inner, group?, slot? } or null */
function target(tr) {
  if (tr.type !== 'value' || !tr.path.endsWith(':expression')) return null;
  const r = resolvePath(tr.path); if (!r.obj || r.sub !== 'expression') return null;
  if (!r.inner && r.obj.swap && is2D(r.obj)) return { obj: r.obj, group: kids(r.obj) };
  const slot = r.inner && r.obj.faces?.[r.inner]; return slot ? { obj: r.obj, inner: r.inner, slot } : null;
}
const stepped = (type, path, vt, keys) => { const tr = newTrack(type, path, vt, { interp: 'nearest', update: 'discrete' }); for (const [t, v] of keys) setKey(tr, t, v); return tr; };
/**
 * Godot: the animations with their expression tracks turned into Godot properties, as discrete keys.
 * mats(obj, inner) -> { transparent, double, ... } describes the face plane's material (from the exported model).
 * Returns new animation objects (the project is not changed).
 */
export function expressionsForGodot(anims, mats = () => ({})) {
  return anims.map(a => {
    if (!a.tracks.some(target)) return a; const b = { ...a, tracks: [] };
    for (const tr of a.tracks) { const g = target(tr); if (!g) { b.tracks.push(tr); continue; }
      if (g.group) { for (const c of g.group) { const t = stepped('value', objectPath(c) + ':visible', 'bool', tr.keys.map(k => [k.t, k.v === c.name])); t.enabled = tr.enabled; b.tracks = b.tracks.filter(x => x.path !== t.path); b.tracks.push(t); } continue; }
      const t = stepped('value', objectPath(g.obj) + '/' + g.inner + ':surface_material_override/0', 'material', tr.keys.map(k => [k.t, (g.slot.options.find(x => x.name === k.v) || g.slot.options[0]).asset]));
      t.enabled = tr.enabled; t.mat = mats(g.obj, g.inner); b.tracks.push(t); }
    return b;
  });
}
/** the material of a face plane on the exported model, for Godot's StandardMaterial3D */
export function materialInfo(node) {
  let m = null; node?.traverse(n => { if (!m && n.isMesh && !Array.isArray(n.material)) m = n.material; }); if (!m) return {};
  return { transparent: !!m.transparent || m.alphaTest > 0, alpha_scissor: m.alphaTest || 0, double: m.side === THREE.DoubleSide, roughness: m.roughness ?? 1, metallic: m.metalness ?? 0 };
}
const glbTexture = async (id) => { const t = (await imageTexture(id)).clone(); t.flipY = false; t.needsUpdate = true; return t; };
/** show each face plane's own (rest) expression on an exported model copy (byKey: inner key -> node of the copy) */
export async function bakeRestFaces(o, byKey) {
  for (const [inner, slot] of Object.entries(o.faces || {})) {
    const node = byKey.get(inner), name = o.nodes?.[inner]?.expression ?? slot.options[0]?.name, opt = slot.options.find(x => x.name === name) || slot.options[0]; if (!node || !opt) continue;
    const tex = await glbTexture(opt.asset); node.traverse(n => { if (n.isMesh && !Array.isArray(n.material) && n.material) { n.material = n.material.clone(); n.material.map = tex; n.material.needsUpdate = true; } });
  }
}
/**
 * glTF (Blender / Unreal): every expression of a face plane becomes its own copy of the plane, with a shape key "hidden"
 * that folds it to nothing; animations switch the shape keys with STEP keys. Returns plane info for clipTracks().
 */
export async function splitFacePlanes(o, byKey) {
  const out = [];
  for (const [inner, slot] of Object.entries(o.faces || {})) {
    const node = byKey.get(inner); if (!node?.isMesh || Array.isArray(node.material)) continue;
    const rest = o.nodes?.[inner]?.expression ?? slot.options[0].name, planes = new Map();
    for (const opt of slot.options) {
      const m = opt.name === rest ? node : node.clone(); const g = node.geometry.clone(), pos = g.attributes.position, c = new THREE.Vector3();
      g.computeBoundingBox(); g.boundingBox.getCenter(c); const d = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) { d[i * 3] = c.x - pos.getX(i); d[i * 3 + 1] = c.y - pos.getY(i); d[i * 3 + 2] = c.z - pos.getZ(i); }
      g.morphAttributes = { position: [new THREE.BufferAttribute(d, 3)] }; g.morphTargetsRelative = true; m.geometry = g; m.updateMorphTargets();
      m.morphTargetDictionary = { hidden: 0 }; m.morphTargetInfluences = [opt.name === rest ? 0 : 1];
      m.material = node.material.clone(); m.material.map = await glbTexture(opt.asset); m.material.needsUpdate = true;
      if (m !== node) { m.name = `${node.name}_${opt.name.replace(/[^\w-]+/g, '_')}`; node.parent.add(m); }
      planes.set(opt.name, m);
    }
    out.push({ path: objectPath(o) + '/' + inner + ':expression', planes, slot });
  }
  return out;
}
/** the STEP shape-key tracks of one animation for the split face planes */
export function clipTracks(a, split) {
  const tracks = [];
  for (const f of split) { const tr = a.tracks.find(t => t.enabled !== false && t.path === f.path); if (!tr?.keys.length) continue;
    const times = [...new Set([0, ...tr.keys.map(k => Math.min(a.length, Math.max(0, k.t)))])].sort((x, y) => x - y);
    for (const [name, m] of f.planes) tracks.push(new THREE.NumberKeyframeTrack(`${m.uuid}.morphTargetInfluences[hidden]`, times, times.map(t => evalTrack(tr, t, a.length, a.loop) === name ? 0 : 1), THREE.InterpolateDiscrete)); }
  return tracks;
}
/** a picture file the user picked, added as an expression of a face plane (helper for the Inspector) */
export async function addFacePictures(o, inner, files) { const made = []; for (const f of files) made.push(await addFaceOption(o, inner, stem(f.name), f.bytes)); return made; }
