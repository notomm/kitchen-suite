// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Cutscenes (Director workspace): an animation with `cutscene: true` that keys several actors, cameras and sounds at once. It
// lives in the Director only: the actors keep their own clips, the cutscene calls them. Its animation tracks (path = an actor)
// play the actor's clips: the body lane ("Walk" from 2.0 s, blending `blend` s from the clip before) and, with lane 'face', a
// face clip on top (lip-sync, face capture). Cameras: each camera's keyable `current` (one current per space, 3D / 2D).
// Godot gets a Cutscene AnimationPlayer that calls play() on each actor's AnimationPlayer / FaceAnimationPlayer; flatten()
// (Unreal) writes everything as plain keys in one animation. No DOM here.
import { P, obj, animByName, objectPath } from './doc.js';
import { newTrack, setKey, evalTrack } from './anim.js';

const loops = (c) => !!c.loop && c.loop !== 'none';
export const cutscenes = () => (P.doc?.anims || []).filter(a => a.cutscene);
const CAM = /^camera(2d|3d)$/;
/**
 * The camera (object id) shown at time t: per space (want = 'camera3d' | 'camera2d', else 3D first), the camera whose `current`
 * is on there - the last key at or before t (else its first key), else its own value. Two on at once: the one switched on last.
 */
export function camAt(a, t, want = null) {
  const types = want ? [want] : ['camera3d', 'camera2d'];
  for (const type of types) { const cams = (P.doc?.objects || []).filter(o => o.type === type); if (!cams.length) continue; let best = null;
    for (const c of cams) { const tr = a?.tracks.find(x => x.type === 'value' && x.path === objectPath(c) + ':current' && x.enabled !== false && x.keys.length);
      let on = !!c.props.current, since = -1; if (tr) { const K = [...tr.keys].sort((x, y) => x.t - y.t); let k = K[0]; for (const x of K) if (x.t <= t + 1e-6) k = x; on = !!k.v; since = k.t; }
      if (on && (!best || since > best.since)) best = { id: c.id, since }; }
    if (best) return best.id; if (want) return cams[0].id; }
  return null;
}
/** "Cut here": camera `cam` becomes current at t, the others of its space are keyed off */
export function cutTo(a, cam, t) { const c = obj(cam); if (!c || !CAM.test(c.type)) return;
  for (const x of P.doc.objects.filter(o => o.type === c.type)) { const path = objectPath(x) + ':current'; let tr = a.tracks.find(y => y.type === 'value' && y.path === path);
    if (!tr) { tr = newTrack('value', path, 'bool', { update: 'discrete' }); a.tracks.push(tr); if (t > 1e-6) setKey(tr, 0, !!x.props.current); } setKey(tr, +t.toFixed(4), x.id === cam); } }
/** the cuts of a cutscene, for lists: [{ t, cam }] where the camera shown changes */
export function cutList(a, want) { const ts = new Set([0]); for (const tr of a?.tracks || []) if (tr.type === 'value' && /:current$/.test(tr.path)) for (const k of tr.keys) ts.add(+k.t.toFixed(4));
  const out = []; for (const t of [...ts].sort((x, y) => x - y)) { const cam = camAt(a, t, want); if (cam && out.at(-1)?.cam !== cam) out.push({ t, cam }); } return out; }
const clipT = (clip, u) => { const L = Math.max(1e-3, clip.length || 1); return loops(clip) ? u % L : Math.min(u, L); };
/**
 * The clips the cutscene's animation tracks play at time t: [{ anim, t: time inside the clip, w: weight, lane }]. A key with
 * `blend` cross-fades from the clip before it over that many seconds; face-lane clips come after the body ones (they win).
 */
export function clipLayers(a, t) {
  const out = []; if (!a?.cutscene) return out;
  for (const tr of a.tracks) { if (tr.type !== 'animation' || tr.enabled === false) continue; const K = [...tr.keys].sort((x, y) => x.t - y.t); let i = -1; for (let j = 0; j < K.length; j++) if (K[j].t <= t + 1e-6) i = j;
    const k = K[i], clip = k?.anim && k.anim !== '[stop]' && animByName(k.anim), lane = tr.lane || 'body'; if (!clip || clip === a) continue; const u = t - k.t, b = +k.blend || 0;
    const pk = K[i - 1], prev = b > 0 && u < b && pk?.anim && pk.anim !== '[stop]' && animByName(pk.anim);
    if (prev && prev !== a) { const w = u / b; out.push({ anim: prev, t: clipT(prev, t - pk.t), w: 1 - w, lane }, { anim: clip, t: clipT(clip, u), w, lane }); }
    else out.push({ anim: clip, t: clipT(clip, u), w: 1, lane }); }
  return out.sort((x, y) => (x.lane === 'face') - (y.lane === 'face'));
}
export const isFaceTrack = (tr) => tr.type === 'animation' && tr.lane === 'face';
/** one plain animation: each clip's keys copied in at the time it plays (looping clips repeat until the next key), the cutscene's
 *  own tracks kept (they win over a clip on the same property), and the camera cuts as "current" / "enabled" keys on the cameras */
export function flatten(a, fps = 30) {
  const out = JSON.parse(JSON.stringify(a)); out.tracks = out.tracks.filter(t => t.type !== 'animation'); const own = new Set(out.tracks.map(t => t.type + '|' + t.path)), made = new Map();
  for (const tr of [...a.tracks].sort((x, y) => (x.lane === 'face') - (y.lane === 'face'))) { if (tr.type !== 'animation' || tr.enabled === false) continue; const K = [...tr.keys].sort((x, y) => x.t - y.t);
    if (tr.lane === 'face') for (const k of K) { const clip = animByName(k.anim); if (!clip) continue; const t1 = Math.min(K[K.indexOf(k) + 1]?.t ?? a.length, a.length);
      for (const ct of clip.tracks) { const d = made.get(ct.type + '|' + ct.path); if (d) d.keys = d.keys.filter(x => x.t < k.t - 1e-6 || x.t >= t1 - 1e-6); } }   // a face clip replaces the body clip's face keys while it plays
    K.forEach((k, i) => { const clip = k.anim && k.anim !== '[stop]' && animByName(k.anim); if (!clip || clip === a) return; const t0 = k.t, t1 = Math.min(K[i + 1]?.t ?? a.length, a.length); if (t1 <= t0) return; const L = Math.max(1e-3, clip.length || 1);
      for (const ct of clip.tracks) { if (ct.type === 'animation' || ct.enabled === false || own.has(ct.type + '|' + ct.path)) continue; const id = ct.type + '|' + ct.path;
        let dst = made.get(id); if (!dst) { dst = newTrack(ct.type, ct.path, ct.vt, { interp: ct.interp, update: ct.update }); made.set(id, dst); }
        const discrete = ['method', 'audio'].includes(ct.type); if (!discrete && !ct.keys.some(k => k.v != null)) continue;   // a track with no values (a placeholder) adds nothing
        if (!discrete) { const v0 = evalTrack(ct, 0, clip.length, clip.loop); if (v0 != null) setKey(dst, t0, v0); }
        for (let base = t0; base < t1 - 1e-6; base += L) { for (const ck of ct.keys) { const T = +(base + ck.t).toFixed(5); if (T < t0 - 1e-6 || T >= t1 - 1e-6) continue; if (!discrete && ck.v == null) continue; const { t: _, ...rest } = ck; dst.keys.push({ t: T, ...rest }); } if (!loops(clip)) break; }
        if (!discrete) { const u = t1 - t0, v1 = evalTrack(ct, loops(clip) ? u % L : Math.min(u, L), clip.length, clip.loop); if (v1 != null) setKey(dst, +(t1 - 1 / (fps * 4)).toFixed(5), v1); } } }); }
  for (const t of made.values()) { t.keys.sort((x, y) => x.t - y.t); out.tracks.push(t); }
  delete out.cutscene; out.flattened = true; return out;
}

// ---------------------------------------------------------------- linked keys: a sound and the keys made from it move together
// anim.links = [{ id, track: audio track id, t0: key time - its start offset, span: [a, b], tracks: [track ids] }]; the audio key
// carries lid = id (other keys with the same lid, e.g. the clip a cutscene plays with that sound, move too). Moving the sound
// or trimming its start moves the linked keys that lie in the span by the same amount.
let lid = 0;
export function linkToSound(anim, track, key, trackIds, span) { const id = 'ln' + Date.now().toString(36).slice(-5) + (lid++).toString(36); key.lid = id; (anim.links ||= []).push({ id, track: track.id, t0: +(key.t - (key.start || 0)).toFixed(5), span: [...span], tracks: [...trackIds] }); return id; }
/** after keys moved: shift what is linked to a sound that moved. Returns true when something moved. */
export function syncLinks(anim, skip = null) {
  if (!anim?.links?.length) return false; let moved = false;
  anim.links = anim.links.filter(L => { const tr = anim.tracks.find(t => t.id === L.track), k = tr?.keys.find(x => x.lid === L.id); if (!k) return false;
    const cur = k.t - (k.start || 0), d = cur - L.t0; if (Math.abs(d) < 1e-5) return true;
    for (const t of anim.tracks) { if (t === tr) continue; const all = L.tracks.includes(t.id); let any = false;
      for (const x of t.keys) { if (skip?.(t, x)) continue; if ((all && x.t >= L.span[0] - 1e-4 && x.t <= L.span[1] + 1e-4) || x.lid === L.id) { x.t = +Math.max(0, x.t + d).toFixed(5); any = true; } }
      if (any) t.keys.sort((a, b) => a.t - b.t); }
    L.span = [L.span[0] + d, L.span[1] + d]; L.t0 = +cur.toFixed(5); moved = true; return true; });
  return moved;
}

// ---------------------------------------------------------------- older projects
/**
 * A project from before 1.32, made fit (pure data, before it opens):
 *  - clips shared by several characters (one name used to be one clip for everyone, so adding a second character with a Walk
 *    made both walk together) are split: each character gets its own, "<character> <name>", and its tree and cutscene keys follow;
 *  - camera cuts (a.cuts) become keys of the cameras' `current`;
 *  - Director modes 3D+3D / 2D+3D / 2D+2D / 3D+2D become 3D or 2D; 2D actors on the old shared board get their own place in 3D.
 */
export function upgradeDoc(doc, FLAGS3D = {}) {
  const byId = new Map(doc.objects.map(o => [o.id, o])), path = (o) => { const n = []; for (let x = o; x; x = x.parent && byId.get(x.parent)) n.unshift(x.name); return n.join('/'); };
  const tops = doc.objects.filter(o => !o.parent), topOf = (p) => { const h = p.split(/[/:]/)[0]; return tops.find(o => o.name === h) || null; };
  const names = new Set(doc.anims.map(a => a.name)), uniq = (n) => { let m = n, i = 2; while (names.has(m)) m = `${n} ${i++}`; names.add(m); return m; };
  const rename = new Map();   // owner id -> Map(old name -> new)
  for (const a of [...doc.anims]) { if (a.cutscene || a.name === 'RESET') continue; const groups = new Map();
    for (const t of a.tracks) { const o = topOf(t.path); const k = o?.id || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
    const owned = [...groups.keys()].filter(Boolean); if (owned.length < 2) continue;
    const keep = a.owner && groups.has(a.owner) ? a.owner : owned[0]; a.owner = keep;
    for (const id of owned) { if (id === keep) continue; const o = byId.get(id), n = uniq(`${o.name} ${a.name}`), b = { ...JSON.parse(JSON.stringify({ ...a, tracks: [] })), name: n, owner: id, tracks: groups.get(id) };
      a.tracks = a.tracks.filter(t => !groups.get(id).includes(t)); doc.anims.splice(doc.anims.indexOf(a) + 1, 0, b); if (!rename.has(id)) rename.set(id, new Map()); rename.get(id).set(a.name, n); } }
  if (rename.size) { const fix = (x, m) => { if (Array.isArray(x)) return x.map(v => fix(v, m)); if (x && typeof x === 'object') { for (const k of Object.keys(x)) x[k] = fix(x[k], m); return x; } return typeof x === 'string' && m.has(x) ? m.get(x) : x; };
    for (const T of [doc.tree, ...Object.values(doc.trees || {})].filter(Boolean)) { const m = rename.get(T.owner); if (m) for (const st of T.states || []) { for (const k of ['anim']) if (m.has(st[k])) st[k] = m.get(st[k]); if (st.mask) for (const k of ['base', 'overlay', 'face']) if (m.has(st.mask[k])) st.mask[k] = m.get(st.mask[k]); if (st.points) fix(st.points, m); if (st.blend) fix(st.blend, m); } }
    for (const a of doc.anims) if (a.cutscene) for (const t of a.tracks) { const m = t.type === 'animation' && rename.get(topOf(t.path)?.id); if (m) for (const k of t.keys) if (m.has(k.anim)) k.anim = m.get(k.anim); } }
  for (const a of doc.anims) { if (!a.cuts) continue; const cuts = [...a.cuts].filter(c => byId.get(c.cam)).sort((x, y) => x.t - y.t);
    for (const type of ['camera3d', 'camera2d']) { const mine = cuts.filter(c => byId.get(c.cam).type === type); if (!mine.length) continue;
      for (const c of doc.objects.filter(o => o.type === type)) { const p = path(c) + ':current'; if (a.tracks.some(t => t.path === p)) continue; const keys = [];
        if (mine[0].t > 1e-6) keys.push({ t: 0, v: mine[0].cam === c.id }); for (const x of mine) keys.push({ t: x.t, v: x.cam === c.id });
        a.tracks.push({ id: 'tr' + Math.random().toString(36).slice(2, 9), type: 'value', path: p, enabled: true, keys, interp: 'nearest', wrap: true, vt: 'bool', update: 'discrete' }); } }
    delete a.cuts; }
  for (const type of ['camera3d', 'camera2d']) { const cams = doc.objects.filter(o => o.type === type); if (cams.length && !cams.some(c => c.props.current)) cams[0].props.current = true; }
  const d = doc.director; if (d?.mode && d.mode.length > 2) { const old = d.mode; d.mode = old.startsWith('2d') && old !== '2d3d' ? '2d' : old === '2d3d' || old === '3d3d' ? '3d' : '2d';
    const board = d.board && byId.get(d.board), cw = doc.view?.canvas || [1152, 648];
    if (old === '2d3d' && board) for (const o of tops) if (o.type === 'sprite' || o.type === 'node2d') { if (!o.in3d) o.in3d = { anchor: board.id, origin: [cw[0] / 2, cw[1] / 2], ...FLAGS3D }; }
    delete d.board; }
  return doc;
}
