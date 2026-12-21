// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Spatula document: one plain JSON object (P.doc), the only source of truth. The UI re-renders from it.
// checkpoint() before every change, then markDirty(). Undo/redo keep ~80 snapshots. Binary files (models, pictures)
// live outside the JSON in BLOBS (asset id -> bytes) so snapshots stay small; they are saved inside the .spat zip.
import { newAnimation, clone, newId } from './anim.js';
import { newTree } from './tree.js';

export const DOC_FORMAT = 'spatula-project', DOC_VERSION = 1;
export const BLOBS = new Map();
export const P = { doc: null, path: null, dirty: false, undo: [], redo: [], sel: null, selKeys: [], time: 0, char: null };
const L = {};
export const on = (ev, f) => { (L[ev] ||= new Set()).add(f); return () => L[ev].delete(f); };
export const emit = (ev, ...a) => { for (const f of L[ev] || []) { try { f(...a); } catch (e) { console.error(ev, e); } } };

// ---------------------------------------------------------------- new documents
export function newDoc(template = 'empty', name = 'Untitled') {
  const d = { format: DOC_FORMAT, version: DOC_VERSION, app: 'Spatula', name, saved: null, dim: template === '2d' ? '2d' : '3d', fps: 30,
    objects: [], assets: {}, anims: [], current: null, autoplay: null, view: {} };
  if (template === '2d') { d.objects.push(makeObject('node2d', 'Puppet')); d.view = { zoom: 1 }; }
  if (template === '3d') d.objects.push(makeObject('node3d', 'Character'));
  if (template !== 'empty') { d.anims.push(newAnimation('RESET', { length: 0.001 })); d.anims.push(newAnimation('idle', { length: 1, loop: 'linear' })); d.current = 'idle'; d.autoplay = 'idle'; }
  return d;
}
/** the Sprite3D flags of a 2D actor placed in the 3D scene (o.in3d), Godot's defaults where it has them */
export const FLAGS3D = { billboard: 'off', shaded: false, double_sided: true, no_depth_test: false, fixed_size: false, alpha_cut: 'discard', texture_filter: 'linear', render_priority: 0, cast_shadow: false, pixel_size: 0.01 };
export const IS2D = new Set(['node2d', 'sprite', 'camera2d']);
export const is2D = (o) => IS2D.has(o.type);
/** a scene node with Godot's own property names */
export function makeObject(type, name, extra = {}) {
  const o = { id: newId('o'), name, type, parent: null, props: {}, ...extra };
  if (IS2D.has(type)) Object.assign(o.props, { position: [0, 0], rotation: 0, scale: [1, 1], skew: 0, modulate: [1, 1, 1, 1], visible: true, z_index: 0 },
    type === 'sprite' ? { offset: [0, 0], centered: true, flip_h: false, flip_v: false } : {});
  else Object.assign(o.props, { position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1], visible: true });
  if (type === 'camera3d') o.props.fov = 50; if (type === 'camera2d') o.props.zoom = [1, 1]; if (/^camera/.test(type)) o.props.current = !(P.doc?.objects || []).some(x => x.type === type);   /* the first camera of its space is the current one */   // Director cameras (Godot's defaults: fov 75 is wide, 50 is a calmer lens)
  Object.assign(o.props, extra.props || {}); return o;
}
// the Godot type each Spatula node becomes (shown in the Scene panel, used by the exporters)
export const GODOT_TYPE = { node3d: 'Node3D', model: 'Node3D (model)', node2d: 'Node2D', sprite: 'Sprite2D', camera3d: 'Camera3D', camera2d: 'Camera2D', gridmap: 'GridMap', audio: 'AudioStreamPlayer' };

// ---------------------------------------------------------------- undo / redo / dirty
const MAX_UNDO = 80;
export function checkpoint(label = 'Edit') {
  if (!P.doc) return; P.undo.push({ label, json: JSON.stringify(P.doc) }); if (P.undo.length > MAX_UNDO) P.undo.shift(); P.redo.length = 0; emit('history');
}
export function markDirty(what = 'doc') { P.dirty = true; emit('dirty', true); emit('change', what); }
function restore(json) { P.restoring = true; setTimeout(() => { P.restoring = false; }, 0); P.doc = JSON.parse(json); fixSelection(); emit('change', 'all'); emit('history'); }
export function undo() { const s = P.undo.pop(); if (!s) return false; P.redo.push({ label: s.label, json: JSON.stringify(P.doc) }); restore(s.json); markDirty('all'); return s.label; }
export function redo() { const s = P.redo.pop(); if (!s) return false; P.undo.push({ label: s.label, json: JSON.stringify(P.doc) }); restore(s.json); markDirty('all'); return s.label; }
export function jumpHistory(i) { while (P.undo.length > i) undo(); }
export function setDoc(doc, path = null) { P.doc = doc; P.path = path; P.dirty = false; P.undo = []; P.redo = []; P.sel = null; P.selKeys = []; P.time = 0; emit('dirty', false); emit('change', 'all'); emit('history'); emit('select'); }
export function markSaved(path) { P.path = path; P.dirty = false; emit('dirty', false); }
function fixSelection() { if (P.sel && !obj(P.sel.id)) P.sel = null; P.selKeys = P.selKeys.filter(k => trackById(k.track)); }

// ---------------------------------------------------------------- scene helpers
export const obj = (id) => P.doc?.objects.find(o => o.id === id) || null;
export const children = (id) => P.doc.objects.filter(o => o.parent === id);
export const roots = () => P.doc.objects.filter(o => !o.parent);
export function objectPath(o) { const parts = []; let c = o; while (c) { parts.unshift(c.name); c = c.parent ? obj(c.parent) : null; } return parts.join('/'); }
export function byPath(path) { return P.doc.objects.find(o => objectPath(o) === path) || null; }
/** resolve a track's NodePath: the deepest Spatula object it names, and the rest inside it (a model's own nodes and bones) */
export function resolvePath(path) {
  const i = path.indexOf(':'), node = i < 0 ? path : path.slice(0, i), sub = i < 0 ? '' : path.slice(i + 1); const segs = node.split('/');
  for (let k = segs.length; k > 0; k--) { const o = byPath(segs.slice(0, k).join('/')); if (o) return { obj: o, inner: segs.slice(k).join('/'), sub }; }
  return { obj: null, inner: node, sub };
}
export function uniqueName(name, parent, except = null) {
  const taken = new Set(P.doc.objects.filter(o => o.parent === parent && o.id !== except).map(o => o.name)); name = String(name || 'Node').replace(/[/:@%".]/g, '_').trim() || 'Node';
  if (!taken.has(name)) return name; const base = name.replace(/\d+$/, ''); let n = 2; while (taken.has(base + n)) n++; return base + n;
}
export function addObject(o, parent = null) { o.parent = parent; o.name = uniqueName(o.name, parent); P.doc.objects.push(o); return o; }
/** rename an object and keep every track that points at it (or inside it) working */
export function renameObject(o, name) {
  const was = o.name, old = objectPath(o); o.name = uniqueName(name, o.parent, o.id); const now = objectPath(o); if (old === now) return;
  for (const a of P.doc.anims) for (const tr of a.tracks) if (tr.path === old || tr.path.startsWith(old + '/') || tr.path.startsWith(old + ':')) tr.path = now + tr.path.slice(old.length);
  // a child of a swap group is one of its expressions, by name: the group's value and keys follow the new name
  const par = o.parent ? obj(o.parent) : null;
  if (par?.swap) { if (par.props.expression === was) par.props.expression = o.name; const gp = objectPath(par) + ':expression';
    for (const a of P.doc.anims) for (const tr of a.tracks) if (tr.path === gp) for (const k of tr.keys) if (k.v === was) k.v = o.name; }
}
export function deleteObject(o) {
  // a 2D actor placed in the 3D scene takes its anchor along (the anchor is its 3D side); deleting the anchor sends it back to 2D only
  const an = o.in3d && P.doc.objects.find(x => x.id === o.in3d.anchor && !P.doc.objects.some(y => y !== o && y.in3d?.anchor === x.id) && !P.doc.objects.some(y => y.parent === x.id));
  for (const x of P.doc.objects) if (x.in3d?.anchor === o.id) delete x.in3d;
  const kill = new Set([o.id, ...(an ? [an.id] : [])]); let grow = true; while (grow) { grow = false; for (const c of P.doc.objects) if (c.parent && kill.has(c.parent) && !kill.has(c.id)) { kill.add(c.id); grow = true; } }
  const paths = [...kill].map(id => objectPath(obj(id)));
  P.doc.objects = P.doc.objects.filter(x => !kill.has(x.id));
  // the animations of what was deleted go with it: a clip that only moved it would be left empty (a "ghost" in the clip list)
  const emptied = new Set();
  for (const a of P.doc.anims) { const n = a.tracks.length; a.tracks = a.tracks.filter(tr => !paths.some(p => tr.path === p || tr.path.startsWith(p + '/') || tr.path.startsWith(p + ':'))); if (n && !a.tracks.length) emptied.add(a); else if (!n && a.owner && kill.has(a.owner)) emptied.add(a); }
  if (emptied.size) { P.doc.anims = P.doc.anims.filter(a => !emptied.has(a)); if (P.doc.autoplay && !P.doc.anims.some(a => a.name === P.doc.autoplay)) P.doc.autoplay = null;
    if (!P.doc.anims.some(a => a.name === P.doc.current)) P.doc.current = (P.doc.anims.find(a => a.name !== 'RESET') || P.doc.anims[0])?.name || null; }
  if (P.sel && kill.has(P.sel.id)) P.sel = null;
  return emptied.size;
}
export function reparent(o, parent) {
  if (parent && (parent === o.id || ancestors(obj(parent)).includes(o.id))) return false;
  if (parent && is2D(obj(parent)) !== is2D(o)) return false;          // 2D nodes stay under 2D nodes, 3D under 3D (as in Godot)
  const old = objectPath(o); o.parent = parent || null; o.name = uniqueName(o.name, o.parent, o.id); const now = objectPath(o);
  for (const a of P.doc.anims) for (const tr of a.tracks) if (tr.path === old || tr.path.startsWith(old + '/') || tr.path.startsWith(old + ':')) tr.path = now + tr.path.slice(old.length);
  return true;
}
export function ancestors(o) { const out = []; let c = o && o.parent ? obj(o.parent) : null; while (c) { out.push(c.id); c = c.parent ? obj(c.parent) : null; } return out; }

// ---------------------------------------------------------------- animations
export const anims = () => P.doc?.anims || [];
export const currentAnim = () => anims().find(a => a.name === P.doc.current) || null;
export const animByName = (n) => anims().find(a => a.name === n) || null;
export function trackById(id) { for (const a of anims()) { const t = a.tracks.find(x => x.id === id); if (t) return t; } return null; }
export function uniqueAnimName(n) { n = String(n || 'animation').replace(/[/:,[\]]/g, '_').trim() || 'animation'; if (!animByName(n)) return n; let i = 2; while (animByName(n + '_' + i)) i++; return n + '_' + i; }
export function addAnim(name, o) { const a = newAnimation(uniqueAnimName(name), o); if (P.char && obj(P.char)) a.owner = P.char; P.doc.anims.push(a); P.doc.current = a.name; return a; }
export function duplicateAnim(a) { const c = clone(a); c.name = uniqueAnimName(a.name + '_copy'); c.tracks.forEach(t => t.id = newId('tr')); P.doc.anims.push(c); P.doc.current = c.name; return c; }

// ---------------------------------------------------------------- selection
/** P.sel = { id, inner? } : an object, or a node inside a model (inner = 'Armature/Skeleton3D:Hips' style path) */
export function select(id, inner = '') { P.sel = id ? { id, inner } : null; emit('select'); }
export const selected = () => P.sel ? obj(P.sel.id) : null;
export function setTime(t) { P.time = Math.max(0, t); emit('time', P.time); }

// ---------------------------------------------------------------- characters own their clips and their Animation Tree
// a.owner = the root object (character) a clip belongs to; a clip without an owner belongs to the character its tracks move
// (none or several: shared, listed for everyone). P.char = the character being worked on (the root of the selection). Each
// character keeps its own tree: P.doc.tree is the working character's, the others wait in P.doc.trees[ownerId]
// ('_project' = an older project-wide tree, used by characters that have none of their own).
export const rootOf = (o) => { while (o?.parent) o = obj(o.parent); return o || null; };
export function ownerOf(a) {
  let r = null;   // the tracks decide; a clip with no tracks yet goes by its owner field (set when it was made)
  for (const t of a.tracks || []) { const o = resolvePath(t.path).obj; if (!o) continue; const id = rootOf(o).id; if (r && r !== id) return null; r = id; }
  return r || (a.owner && obj(a.owner) ? a.owner : null);
}
/** the clips of a character (its own and the shared ones); everything when no character is given */
/** the clips listed for the working character; cutscenes only in the Director (they are not a character's animation) */
export const clipsFor = (charId = P.char) => anims().filter(a => { if (a.cutscene) return P.ws === 'director'; const w = charId && obj(charId) ? ownerOf(a) : null; return !w || w === charId; });
/** the working character's tree, made if needed (owned by it) */
export const charTree = () => (P.doc.tree ||= Object.assign(newTree(), P.char && obj(P.char) ? { owner: P.char } : {}));
/** switch the working character: its own tree comes in, and the current clip becomes one of its own if it was another's */
export function useCharacter(id) {
  const d = P.doc; if (!d || !id || !obj(id) || P.char === id) return false; P.char = id; d.trees ||= {};
  const cur = d.tree, curOwner = cur ? (cur.owner && obj(cur.owner) ? cur.owner : '_project') : null, next = d.trees[id] ? id : null;
  if (cur && curOwner !== id && (next || curOwner !== '_project')) { d.trees[curOwner] = cur; d.tree = null; }
  if (!d.tree) { const k = next || (d.trees._project ? '_project' : null); if (k) { d.tree = d.trees[k]; delete d.trees[k]; } }
  const a = currentAnim(), w = a && ownerOf(a);
  if (!a || (w && w !== id)) { const mine = clipsFor(id).filter(x => x.name !== 'RESET'); if (mine.length) d.current = (mine.find(x => x.name === d.autoplay && ownerOf(x) === id) || mine.find(x => ownerOf(x) === id) || mine[0]).name; }
  return true;
}
/** every tree of the project with its owner (null = project-wide) */
export const allTrees = () => { const d = P.doc, out = []; if (d?.tree) out.push(d.tree); for (const t of Object.values(d?.trees || {})) out.push(t); return out.filter(t => t?.states?.length); };

