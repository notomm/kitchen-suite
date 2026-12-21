// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kits, like Whisk's .wsk but for characters and animations (a ZIP of kit.json + assets/, no DOM needed except for retargeting):
//   .skit   character kit: one or more characters (their node trees, models / pictures, rigs) + optionally their animations
//   .sanim  animation pack: animations with paths relative to the character root, the rig profile and bone names they were made
//           for, and optionally the source model (so a pack can be retargeted onto a differently built humanoid)
// Rig profiles (Humanoid, Quadruped, Insect, Prop, Custom) say which kind of body a character or a pack is: packs are matched to
// characters automatically, with a manual override (apply by bone name, or retarget humanoids).
import { zipSync, unzipSync, strToU8, strFromU8 } from '../vendor/jsm/libs/fflate.module.js';
import { P, BLOBS, objectPath, children, addObject, uniqueAnimName, is2D } from './core/doc.js';
import { newId, newAnimation } from './core/anim.js';
import { entryOf, innerIndex } from './viewport.js';
import { humanoidMap, retarget, applyRig, prepareImported } from './rig3d.js';
import { instance, clearModelCache } from './io/models.js';

export const PROFILES = ['Humanoid', 'Quadruped', 'Insect', 'Prop', 'Custom'];
export const KIT_EXT = 'skit', PACK_EXT = 'sanim';
const clone = (x) => JSON.parse(JSON.stringify(x));
const lastSeg = (k) => String(k).split('/').pop().split(':').pop();

// ---------------------------------------------------------------- characters and profiles
/** the characters of the project: top-level models, pictures / puppets, and groups that hold something */
export function characters() { return P.doc.objects.filter(o => !o.parent && (o.type === 'model' || o.type === 'sprite' || children(o.id).length)); }
/** bone names of a character (3D: its skeleton; 2D: its puppet bones, also inside groups) */
export function bonesOf(o) {
  const out = new Set(); const walk = (x) => { if (x.type === 'model') { const idx = innerIndex(x); if (idx) for (const [k, e] of idx) if (e.kind === 'bone') out.add(lastSeg(k)); }
    for (const b of x.rig?.bones || []) out.add(b.name); for (const c of children(x.id)) walk(c); };
  walk(o); return [...out];
}
/** a best guess of the body type from the bones; the user can change it (Inspector ▸ Rig profile) */
export function detectProfile(o) {
  const names = bonesOf(o); if (!names.length) return 'Prop';
  if (o.type === 'model') { const idx = innerIndex(o); if (idx && Object.keys(humanoidMap(idx)).length >= 12) return 'Humanoid'; }
  const n = names.join(' ').toLowerCase(), count = (re) => names.filter(b => re.test(b)).length;
  if (/antenna|mandible|thorax|abdomen|stinger|pincer/.test(n) || count(/(^|[^a-z])(leg|thigh|femur)/i) >= 6) return 'Insect';
  const legs = count(/thigh|upleg|upperleg|femur|(^|[^a-z])leg_?(1|a|upper)?$/i), hasArm = /arm|hand|forearm|shoulder|clavicle/.test(n);
  if (/(front|hind|back|fore|rear).?(leg|paw|foot)|paw|hoof/.test(n) || (legs >= 4 && !hasArm) || (/tail/.test(n) && legs >= 4)) return 'Quadruped';
  if (hasArm && /head|neck/.test(n) && (legs >= 2 || /leg|thigh|shin/.test(n))) return 'Humanoid';
  return 'Custom';
}
export const profileOf = (o) => (o?.profile && PROFILES.includes(o.profile) ? o.profile : detectProfile(o));

// ---------------------------------------------------------------- animations relative to a character
const under = (path, base) => path === base || path.startsWith(base + '/') || path.startsWith(base + ':');
/** the part of an animation that moves this character, with paths relative to its root ('.' = the root itself) */
export function relativeAnim(a, o) {
  const base = objectPath(o), tracks = a.tracks.filter(t => under(t.path, base)).map(t => ({ ...clone(t), path: t.path === base ? '.' : t.path.startsWith(base + ':') ? '.' + t.path.slice(base.length) : t.path.slice(base.length + 1) }));
  return tracks.length ? { name: a.name, length: a.length, loop: a.loop, step: a.step, tracks } : null;
}
/** a relative animation placed on a character (paths made absolute again) */
export function absoluteAnim(rel, o, name = rel.name) {
  const base = objectPath(o); const a = newAnimation(name, { length: rel.length, loop: rel.loop, step: rel.step });
  a.tracks = rel.tracks.map(t => ({ ...clone(t), id: newId('t'), path: t.path === '.' ? base : t.path.startsWith('.:') ? base + t.path.slice(1) : base + '/' + t.path })); return a;
}
/** the animations that move a character (relative to it) */
export const animsOf = (o) => P.doc.anims.filter(a => a.name !== 'RESET').map(a => relativeAnim(a, o)).filter(Boolean);
/** an animation made for one character, moved onto another with the same bones (for previews and renders; not added to the project) */
export function remapAnim(a, from, to) { const r = relativeAnim(a, from); return r ? absoluteAnim(r, to) : null; }
/**
 * add a character's animation to the project. Each character has its own clips (they used to be shared by name, so a second
 * character's Walk went into the first one's and both walked together): the same name of the same character gets these
 * tracks; a name another character already uses becomes "<character> <name>".
 */
export function mergeAnim(a, owner = null) {
  const o = owner && P.doc.objects.find(x => x.id === owner), same = P.doc.anims.find(x => x.name === a.name && !x.cutscene && (x.owner ? x.owner === owner : !owner));
  if (owner) a.owner = owner;
  if (!same) { a.name = uniqueAnimName(P.doc.anims.some(x => x.name === a.name) && o ? `${o.name} ${a.name}` : a.name); P.doc.anims.push(a); return a.name; }
  const paths = new Set(a.tracks.map(t => t.type + '|' + t.path)); same.tracks = same.tracks.filter(t => !paths.has(t.type + '|' + t.path)).concat(a.tracks); same.length = Math.max(same.length, a.length); return same.name;
}
/**
 * How well a pack fits a character. ok = same profile and (nearly) all of its bones; retarget = same kind of body but other bone
 * names (humanoids can be retargeted); other = a different profile (only by manual override).
 */
export function compat(pack, o) {
  const prof = profileOf(o), mine = new Set(bonesOf(o)), need = pack.bones || [], have = need.filter(b => mine.has(b)).length, coverage = need.length ? have / need.length : 1;
  if (pack.profile === prof && coverage >= 0.8) return { level: 'ok', coverage, profile: prof };
  if (pack.profile === prof) return { level: 'retarget', coverage, profile: prof };
  return { level: 'other', coverage, profile: prof };
}

// ---------------------------------------------------------------- files
function zipKit(json, assetIds) {
  const files = { 'kit.json': strToU8(JSON.stringify(json, null, 1)) }; const assets = {};
  for (const id of assetIds) { const a = P.doc.assets[id], b = BLOBS.get(id); if (a && b) { files[a.file] = b; assets[id] = { ...a }; } }
  json.assets = assets; files['kit.json'] = strToU8(JSON.stringify(json, null, 1)); return zipSync(files, { level: 0 });
}
export function readKit(bytes) {
  let files; try { files = unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); } catch { throw new Error('this is not a Spatula kit (it is not a ZIP)'); }
  if (!files['kit.json']) throw new Error('this is not a Spatula kit (no kit.json)'); let kit; try { kit = JSON.parse(strFromU8(files['kit.json'])); } catch { throw new Error('the kit is damaged (kit.json)'); }
  if (!['spatula-kit', 'spatula-anim-pack'].includes(kit.format)) throw new Error('this is not a Spatula kit'); kit.files = files; return kit;
}
const subtree = (o) => { const out = [o]; for (const c of children(o.id)) out.push(...subtree(c)); return out; };
/** .skit: characters (+ their animations when withAnims) */
export function makeCharacterKit(chars, { name, withAnims = true } = {}) {
  const assetIds = new Set(); const list = chars.map(o => { const objs = subtree(o).map(clone); for (const x of objs) { if (x.asset) assetIds.add(x.asset); for (const f of Object.values(x.faces || {})) for (const op of f.options) assetIds.add(op.asset); }
    return { name: o.name, profile: profileOf(o), root: o.id, bones: bonesOf(o), objects: objs, animations: withAnims ? animsOf(o) : [] }; });
  return zipKit({ format: 'spatula-kit', version: 1, app: 'Spatula', name: name || P.doc.name, saved: new Date().toISOString(), characters: list }, assetIds);
}
/** .sanim: a character's animations (all, or the named ones), + its model so the pack can be retargeted later */
export function makeAnimPack(o, { name, anims = null, withSource = true } = {}) {
  const list = animsOf(o).filter(a => !anims || anims.includes(a.name)); if (!list.length) throw new Error(`no animation moves ${o.name}`);
  const src = withSource && o.type === 'model' && o.asset ? { asset: o.asset, piece: o.piece || null, rig3d: o.rig3d ? clone(o.rig3d) : null, applied: o.applied || null, skel: o.skel ? clone(o.skel) : null } : null;
  return zipKit({ format: 'spatula-anim-pack', version: 1, app: 'Spatula', name: name || `${o.name} animations`, saved: new Date().toISOString(), profile: profileOf(o), bones: bonesOf(o), dim: is2D(o) ? '2d' : '3d', animations: list, source: src }, src ? [src.asset] : []);
}
/** put a kit's files into the project; returns old asset id -> new asset id */
function addAssets(kit) {
  const map = {}; for (const [id, a] of Object.entries(kit.assets || {})) { const b = kit.files[a.file]; if (!b) continue;
    const same = Object.entries(P.doc.assets).find(([k, x]) => x.name === a.name && x.size === a.size && BLOBS.get(k)?.length === b.length); if (same) { map[id] = same[0]; continue; }
    const nid = newId('a'), ext = a.file.split('.').pop(); P.doc.assets[nid] = { ...a, file: `assets/${nid}.${ext}` }; BLOBS.set(nid, b); map[id] = nid; }
  return map;
}
/** .skit into the project: new nodes (new ids), files, and the characters' animations. Returns the new root objects. */
export function importCharacterKit(kit, { withAnims = true } = {}) {
  if (kit.format !== 'spatula-kit') throw new Error('this file is an animation pack, not a character kit');
  const amap = addAssets(kit), roots = []; let anims = 0;
  for (const ch of kit.characters || []) {
    const ids = {}; for (const x of ch.objects) ids[x.id] = newId('o');
    let root = null;
    for (const x of ch.objects) { const n = { ...clone(x), id: ids[x.id] }; if (n.asset) n.asset = amap[n.asset] || n.asset; for (const f of Object.values(n.faces || {})) for (const op of f.options) op.asset = amap[op.asset] || op.asset; const par = x.id === ch.root ? null : ids[x.parent] || null; delete n.parent;
      const made = addObject(n, par); if (x.id === ch.root) root = made; }
    if (!root) continue; if (ch.profile && ch.profile !== detectProfileSafe(root)) root.profile = ch.profile; roots.push(root);
    if (withAnims) for (const a of ch.animations || []) { mergeAnim(absoluteAnim(a, root), root.id); anims++; }
  }
  return { roots, anims };
}
const detectProfileSafe = (o) => { try { return detectProfile(o); } catch { return null; } };
/**
 * .sanim onto a character. mode: 'auto' (bone names when they fit, otherwise retarget humanoids), 'names' (copy by bone name), 'retarget'.
 * Returns { names: [animation names], how }.
 */
export async function applyPack(kit, o, opts = {}) {
  const res = await applyPack0(kit, o, opts);   // the clips remember the pack they came from (to remove them all later)
  for (const n of res.names) { const a = P.doc.anims.find(x => x.name === n); if (a) a.pack = kit.name; } return res;
}
async function applyPack0(kit, o, { mode = 'auto', anims = null, fresh = false } = {}) {
  const add = (a) => { if (fresh) a.name = uniqueAnimName(a.name); return mergeAnim(a, o.id); };   // fresh: new names next to clips that already exist
  if (kit.format !== 'spatula-anim-pack') throw new Error('this file is a character kit, not an animation pack');
  const list = (kit.animations || []).filter(a => !anims || anims.includes(a.name)); if (!list.length) throw new Error('the pack has no animations');
  const dim = is2D(o) ? '2d' : '3d'; if (kit.dim && kit.dim !== dim) throw new Error(`this pack was made on a ${kit.dim.toUpperCase()} character: it goes on ${kit.dim.toUpperCase()} characters only (2D → 2D, 3D → 3D)`);
  const c = compat(kit, o), tgtHuman = o.type === 'model' && innerIndex(o) && humanoidMap(innerIndex(o)).Hips;
  // humanoids with the source skeleton always retarget: same bone names do not mean the same rest pose (copying local rotations
  // from a differently posed rig twisted arms backwards and lost the spine's shape)
  const how = mode === 'names' ? 'names' : mode === 'retarget' ? 'retarget' : (kit.profile === 'Humanoid' && tgtHuman && kit.source) ? 'retarget' : 'names';
  if (how === 'names') { const names = list.map(a => add(absoluteAnim(a, o))); for (const n of names) { const x = P.doc.anims.find(a => a.name === n); if (x) x.owner = o.id; } return { names, how, coverage: c.coverage }; }
  // retarget: load the pack's own model as a hidden source skeleton, pose it from the relative tracks
  const tgt = entryOf(o); if (!tgt?.inst || !tgtHuman) throw new Error(`${o.name} is not a rigged humanoid: retargeting needs one (or apply by bone names)`);
  if (!kit.source) throw new Error('this pack has no source model to retarget from: apply it by bone names instead');
  const sa = kit.assets?.[kit.source.asset], bytes = sa && kit.files[sa.file]; if (!bytes) throw new Error('the pack\'s source model is missing');
  const tmp = '__pack_' + newId('a'); P.doc.assets[tmp] = { ...sa, file: 'assets/' + tmp }; BLOBS.set(tmp, bytes);
  try {
    const inst = await instance(tmp, kit.source.piece, kit.source.applied); prepareImported(inst, kit.source); if (kit.source.rig3d?.bones?.length) applyRig(inst, kit.source.rig3d);
    if (!humanoidMap(inst.index).Hips) throw new Error('the pack\'s source model is not a humanoid');
    const src = { o: { id: tmp, nodes: {} }, inst, rel: true };
    return { names: list.map(a => add(retarget(src, tgt, a, { name: a.name, fps: P.doc.fps || 30 }))), how, coverage: c.coverage };
  } finally { delete P.doc.assets[tmp]; BLOBS.delete(tmp); clearModelCache(tmp); }
}
