// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Body-Mask blend: one state plays a Lower/Base clip on the whole body and an Upper/Overlay clip on the split bone and
// everything below it (3D: the bone's descendants; 2D: the puppet's bones under it and the parts that follow them).
// Godot: an AnimationNodeBlendTree with Blend2 (filters on, amount 1). Elsewhere it is baked into one clip.
import { P, on, obj } from './core/doc.js';
import { parseTrack } from './edit.js';
const parseTrackSafe = (tr) => { try { return parseTrack(tr); } catch { return null; } };
import { entryOf } from './viewport.js';
import { bonePath } from './rig2d.js';

const CACHE = new Map(); on('change', (k) => { if (k !== 'time') CACHE.clear(); });
const subtree = (o) => { const out = [o]; for (let i = 0; i < out.length; i++) out.push(...P.doc.objects.filter(c => c.parent === out[i].id)); return out; };
/** the parts the overlay moves: { has({ obj, inner }), size } */
export function maskOf(ownerId, bone0) {
  const key = (ownerId || '') + '|' + bone0; if (CACHE.has(key)) return CACHE.get(key);
  if (bone0 === '@face') return faceMask(ownerId, key);
  const inner = new Set(), whole = new Set(), own = ownerId && obj(ownerId), objs = own ? subtree(own) : P.doc.objects;
  for (const bone of String(bone0 || '').split(',').map(x => x.trim()).filter(Boolean)) for (const o of objs) {   // several split bones: "UpperArmL, UpperArmR"
    if (o.type === 'model') { const e = entryOf(o); if (!e?.inst) continue; let top = null; for (const [, x] of e.inst.index) if (x.kind === 'bone' && x.node.name === bone) top = x.node; if (!top) continue;
      for (const [k, x] of e.inst.index) if (x.kind === 'bone') { let n = x.node; while (n && n !== top) n = n.parent; if (n) inner.add(o.id + '|' + k); } }
    const bones = o.rig?.bones || []; const top = bones.find(b => b.name === bone); if (!top) continue;
    const under = new Set([top.id]); for (let grew = true; grew;) { grew = false; for (const b of bones) if (b.parent && under.has(b.parent) && !under.has(b.id)) { under.add(b.id); grew = true; } }
    const names = new Set(); for (const b of bones) if (under.has(b.id)) { inner.add(o.id + '|' + bonePath(o.rig, b)); names.add(b.name); }
    // parts that follow those bones come along, except the legs (they belong to the lower body: a split at Spat 2D's Body bone
    // makes the arms, head and face the upper half while the legs keep walking)
    for (const c of subtree(o).slice(1)) if (c.follow && names.has(c.follow) && !/leg|foot|feet|thigh|shin|calf/i.test(c.name)) for (const d of subtree(c)) whole.add(d.id);
  }
  const m = { has: (pt) => !!pt?.obj && (inner.has(pt.obj.id + '|' + pt.inner) || whole.has(pt.obj.id)), size: inner.size + whole.size };
  CACHE.set(key, m); return m;
}
// the Face mask: what a face clip drives (blend shapes, face bones, face planes, 2D swap groups), so it can play on top of the body
const FACE_BONE = /^(jaw|tongue|teeth)|eye(?!brow)|brow|lipcorner|lip_|cheek|nose/i;
function faceMask(ownerId, key) {
  const inner = new Set(), whole = new Set(), own = ownerId && obj(ownerId), objs = own ? subtree(own) : P.doc.objects;
  for (const o of objs) {
    if (o.type === 'model') { const e = entryOf(o); if (!e?.inst) continue; const fb = new Set((o.rig3d?.bones || []).filter(b => b.face).map(b => b.name));
      for (const [k, x] of e.inst.index) { if (x.kind === 'bone' && (fb.has(x.node.name) || FACE_BONE.test(x.node.name))) inner.add(o.id + '|' + k);
        if (x.node?.isMesh && x.node.morphTargetDictionary && Object.keys(x.node.morphTargetDictionary).length) inner.add(o.id + '|' + k); }
      for (const k of Object.keys(o.faces || {})) inner.add(o.id + '|' + k); }
    if (o.swap) for (const d of subtree(o)) whole.add(d.id);
  }
  const m = { has: (pt) => !!pt?.obj && (inner.has(pt.obj.id + '|' + pt.inner) || whole.has(pt.obj.id)), size: inner.size + whole.size, face: true };
  CACHE.set(key, m); return m;
}
/** the tracks (paths) of a mask state's clips that the face layer drives (Godot: the FaceMask Blend2's filters) */
export function faceFilters(ownerId, s, animOf) { const m = maskOf(ownerId, '@face'), out = new Set(); for (const n of [s.mask.base, s.mask.overlay, s.mask.face]) for (const tr of animOf(n)?.tracks || []) if (m.has(parseTrackSafe(tr))) out.add(tr.path); return [...out]; }
/** the tracks (paths) of a mask state's clips that the overlay drives: Godot's Blend2 filters */
export function maskFilters(ownerId, s, animOf) {
  const m = maskOf(ownerId, s.mask.bone), out = new Set();
  for (const n of [s.mask.base, s.mask.overlay]) for (const tr of animOf(n)?.tracks || []) if (m.has(parseTrackSafe(tr))) out.add(tr.path);
  return [...out];
}
/** a mask state baked into one clip (for programs without blend masks): base everywhere, overlay on the masked parts */
export function bakeMask(ownerId, s, animOf, name) {
  const base = animOf(s.mask.base), over = animOf(s.mask.overlay) || { tracks: [], length: 0 }; if (!base) return null; const m = maskOf(ownerId, s.mask.bone || '');
  const ov = over.tracks.filter(tr => m.has(parseTrackSafe(tr))), taken = new Set(ov.map(t => t.path));
  let tracks = [...base.tracks.filter(t => !taken.has(t.path)), ...ov];
  const face = s.mask.face && animOf(s.mask.face); if (face) { const fm = maskOf(ownerId, '@face'), ft = face.tracks.filter(tr => fm.has(parseTrackSafe(tr))), fp = new Set(ft.map(t => t.path)); tracks = [...tracks.filter(t => !fp.has(t.path)), ...ft]; }   // the Face layer on top
  return { ...base, name, length: Math.max(base.length, over.length, face?.length || 0), tracks: tracks.map(t => ({ ...t })), owner: ownerId || base.owner };
}
/** two clips blended at weight w (0 = a, 1 = b), sampled at fps (a blend-space position, for programs without blend spaces) */
export function bakeBlend(a, b, w, name, fps = 30, evalTrack) {
  const L = Math.max(a.length, b.length), n = Math.max(2, Math.round(L * fps) + 1), tracks = [];
  const mix = (x, y, q) => { if (y == null) return x; if (x == null) return y; if (typeof x === 'number') return x * (1 - w) + y * w; if (!Array.isArray(x)) return w < 0.5 ? x : y;
    if (q) { const d = x.reduce((s, v, i) => s + v * y[i], 0) < 0 ? -1 : 1; const r = x.map((v, i) => v * (1 - w) + y[i] * d * w), l = Math.hypot(...r) || 1; return r.map(v => v / l); } return x.map((v, i) => v * (1 - w) + y[i] * w); };
  const paths = new Map(); for (const t of a.tracks) paths.set(t.path + '|' + t.type, [t, null]); for (const t of b.tracks) { const k = t.path + '|' + t.type; paths.set(k, [paths.get(k)?.[0] || null, t]); }
  for (const [, [ta, tb]] of paths) { const base = ta || tb, keys = [], q = base.type === 'rotation_3d' || /quaternion$/.test(base.path);
    if (base.vt === 'string' || ['method', 'audio', 'bezier', 'animation'].includes(base.type)) { tracks.push({ ...(w < 0.5 && ta ? ta : tb || ta) }); continue; }
    for (let i = 0; i < n; i++) { const t = Math.min(L, i / fps), va = ta && ta.keys.length ? evalTrack(ta, Math.min(t, a.length), a.length, a.loop) : null, vb = tb && tb.keys.length ? evalTrack(tb, Math.min(t, b.length), b.length, b.loop) : null;
      keys.push({ t: +t.toFixed(4), v: mix(va, vb, q), e: 1 }); }
    tracks.push({ ...base, interp: 'linear', keys }); }
  return { ...a, name, length: L, tracks };
}
/** the bone names of a character (3D skeleton or 2D puppets), for the split-bone list */
export function bonesFor(ownerId) {
  const own = ownerId && obj(ownerId), out = new Set();
  for (const o of own ? subtree(own) : P.doc.objects) { if (o.type === 'model') { const e = entryOf(o); if (e?.inst) for (const [, x] of e.inst.index) if (x.kind === 'bone') out.add(x.node.name); } for (const b of o.rig?.bones || []) out.add(b.name); }
  return [...out];
}
/** a good first split: the chest of a humanoid, otherwise the arms and head of a 2D puppet */
export function guessSplit(ownerId) { const b = bonesFor(ownerId); return b.includes('Spine1') ? 'Spine1' : b.includes('Spine') ? 'Spine' : b.find(n => /^(body|torso|chest)$/i.test(n)) || b.filter(n => /^(UpperArm[LR]|Head)$/.test(n)).join(', ') || b[0] || ''; }
