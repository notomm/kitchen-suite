// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Motion capture onto 2D characters: the tracked body (MediaPipe points, like the 3D mocap) turns the 2D bones so each one
// points the way the matching body part points in the picture. Works on any 2D character whose bones have the usual names:
// Auto-rig 2D front (UpperArmL, ForeArmR, ThighL… + Torso, Head), Auto-rig 2D side (…F / …B: F = the person's left limbs) and
// Spat 2D (Body, Head, and the limb puppets that follow the Body bone). Side characters from a video shot from the front use the
// depth of the tracked body (forward = the character's facing, to the right); from a video shot from the side, the picture itself.
// Every bone's angle is solved in its parent's space with the 2D transforms (bone chains, mirrored bones, parts that follow a
// bone), so it works on any layout. A limb out of the picture stays at rest. Keys: one per frame on each bone's rotation.
import { P, objectPath, children } from './core/doc.js';
import { newAnimation, newTrack, setKey, optimizeTrack, evalTrack } from './core/anim.js';
import { M2, worldMats, bonePath } from './rig2d.js';
import { LM, smoothFrames } from './mocapsolve.js';

const ROLE = [[/^(?:torso|body|spine|chest)$/i, 'torso'], [/^head$/i, 'head'], [/^upperarm([lrfb])$/i, 'uarm'], [/^forearm([lrfb])$/i, 'farm'], [/^hand([lrfb])$/i, 'hand'], [/^thigh([lrfb])$/i, 'thigh'], [/^shin([lrfb])$/i, 'shin'], [/^foot([lrfb])$/i, 'foot']];
const roleOf = (name) => { for (const [re, r] of ROLE) { const m = re.exec(name); if (m) return { r, s: m[1] ? (/[lf]/i.test(m[1]) ? 'l' : 'r') : '', side: m[1] ? /[fb]/i.test(m[1]) : false }; } return null; };
const rigsOf = (o) => { const out = [], walk = (x) => { if (x.type === 'sprite' && x.rig?.bones?.length) out.push(x); children(x.id).forEach(walk); }; walk(o); return out; };
/** can this 2D character take motion capture? (at least the torso, both upper arms and both thighs by name) */
export function mocap2DReady(o) { const roles = new Set(); for (const s of rigsOf(o)) for (const b of s.rig.bones) { const r = roleOf(b.name); if (r) roles.add(r.r + r.s); } return ['torso', 'uarml', 'uarmr', 'thighl', 'thighr'].every(k => roles.has(k)); }

/** the end points of each body part, from MediaPipe's numbers (l = the person's left) */
const SEG = { torso: () => [['lhip', 'rhip'], ['lsh', 'rsh']], head: () => [['lsh', 'rsh'], ['lear', 'rear']], uarm: (s) => [[s + 'sh'], [s + 'el']], farm: (s) => [[s + 'el'], [s + 'wr']], hand: (s) => [[s + 'wr'], [s + 'ix', s + 'pi']],
  thigh: (s) => [[s + 'hip'], [s + 'kn']], shin: (s) => [[s + 'kn'], [s + 'an']], foot: (s) => [[s + 'he'], [s + 'ft']] };

/**
 * Bake tracked frames into a new animation on a 2D character o (its top node). aspect = the video's width / height.
 * Returns { anim, mode } (the animation is not added to the project yet).
 */
export function solveMocap2D(o, frames, { name = 'mocap', fps = 30, smoothing = 3, rootMotion = true, aspect = 16 / 9 } = {}) {
  if (!mocap2DReady(o)) throw new Error(`${o.name} needs 2D bones with the usual names (Torso or Body, UpperArmL/R or F/B, ThighL/R or F/B…): Rig ▸ Auto-rig 2D makes them`);
  const F = smoothFrames(frames, smoothing); if (!F.find(Boolean)) throw new Error('no person was found in the video');
  const rigs = rigsOf(o), sideChar = rigs.some(s => s.rig.bones.some(b => roleOf(b.name)?.side));
  // which picture: a side character from a front video uses depth (forward = -z, MediaPipe z points away from the camera)
  const im = (f, k) => [f.image[LM[k]][0] * aspect, f.image[LM[k]][1]], wd = (f, k) => [-f.world[LM[k]][2], f.world[LM[k]][1]];
  let mode = 'front', face = 1;
  if (sideChar) { const r = F.filter(Boolean).map(f => Math.abs(im(f, 'lsh')[0] - im(f, 'rsh')[0]) / (Math.abs((im(f, 'lsh')[1] + im(f, 'rsh')[1]) / 2 - (im(f, 'lhip')[1] + im(f, 'rhip')[1]) / 2) || 1)).sort((a, b) => a - b);
    if (r[r.length >> 1] < 0.35) { mode = 'side-video'; const nx = F.filter(Boolean).map(f => im(f, 'nose')[0] - (im(f, 'lear')[0] + im(f, 'rear')[0]) / 2).reduce((a, b) => a + b, 0); face = nx >= 0 ? 1 : -1; }
    else mode = 'depth'; }
  const pt = (f, k) => { if (mode === 'depth') return wd(f, k); const p = im(f, k); return [p[0] * face, p[1]]; };
  const avg = (f, ks) => { const ps = ks.map(k => pt(f, k)); return [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length]; };
  // visibility like the 3D mocap: a part out of the picture fades to the rest pose
  const RAW = frames.map(f => f ? f.world.map(p => p[3] ?? 1) : null), VW = 4;
  const seen = (i, ks) => { let m = 1; for (const k of ks) { let s = 0, c = 0; for (let q = Math.max(0, i - VW); q <= Math.min(RAW.length - 1, i + VW); q++) { s += RAW[q] ? RAW[q][LM[k]] : 0; c++; } m = Math.min(m, c ? s / c : 0); } return Math.max(0, Math.min(1, (m - 0.3) / 0.25)); };
  const local = (x) => M2.trs(x.props.position || [0, 0], x.props.rotation || 0, x.props.scale || [1, 1]);
  const L = F.length > 1 ? F[F.length - 1].t : 0.001, anim = newAnimation(name, { length: +Math.max(0.001, L).toFixed(4), loop: 'none', step: 1 / fps });
  const tracks = new Map(), prev = new Map(), key = (s, b, t, v) => { const id = s.id + '/' + b.id; let tr = tracks.get(id); if (!tr) { tr = newTrack('value', objectPath(s) + '/' + bonePath(s.rig, b) + ':rotation', 'float', { interp: 'linear' }); tracks.set(id, tr); }
    const p = prev.get(id); if (p !== undefined) v = p + Math.atan2(Math.sin(v - p), Math.cos(v - p)); prev.set(id, v); setKey(tr, t, +v.toFixed(5)); };
  // root motion: the hips' movement in the picture, in the character's pixels (leg length against the tracked leg)
  const root = o.type === 'sprite' ? o : null, rp = root?.props.position || [0, 0];
  let px = 0; if (rootMotion && root && mode !== 'depth') { const legPx = rigs.flatMap(s => s.rig.bones.filter(b => /^(thigh|shin)[lf]$/i.test(b.name)).map(b => (b.length || 0) * Math.hypot(...(s.props.scale || [1, 1])) / Math.SQRT2)).reduce((a, b) => a + b, 0);
    const legs = F.filter(Boolean).map(f => Math.hypot(...[0, 1].map(d => pt(f, 'lhip')[d] - pt(f, 'lkn')[d])) + Math.hypot(...[0, 1].map(d => pt(f, 'lkn')[d] - pt(f, 'lan')[d]))).sort((a, b) => a - b); px = legPx / (legs[legs.length >> 1] || 1); }
  const posT = px ? newTrack('value', objectPath(root) + ':position', 'vec2', { interp: 'linear' }) : null; let h0 = null;
  F.forEach((f, i) => { if (!f) return;
    const W = new Map();   // sprite id -> its world matrix this frame
    const solveSprite = (s, parentW, followD) => {
      const Ws = M2.mul(followD ? M2.mul(parentW, followD) : parentW, local(s)); W.set(s.id, Ws);
      const rig = s.rig, rest = worldMats(rig), cur = new Map(), rot = new Map();
      const visit = (b, parM) => {
        let r = b.rotation; const ro = roleOf(b.name), seg = ro && SEG[ro.r]?.(ro.s);
        if (seg) { const a = avg(f, seg[0]), c = avg(f, seg[1]), d = [c[0] - a[0], c[1] - a[1]], w = seen(i, [...seg[0], ...seg[1]]);
          if (Math.hypot(...d) > 1e-4 && w > 0) { const A = M2.mul(Ws, parM), inv = M2.inv([A[0], A[1], A[2], A[3], 0, 0]), v = M2.pt(inv, d[0], d[1]);
            let rt = Math.atan2(v[1], v[0]) + ((b.scale?.[0] ?? 1) < 0 ? Math.PI : 0); rt = b.rotation + Math.atan2(Math.sin(rt - b.rotation), Math.cos(rt - b.rotation));
            r = b.rotation + (rt - b.rotation) * w; key(s, b, f.t, r); } }
        rot.set(b.id, r); const m = M2.mul(parM, M2.trs(b.position, r, b.scale || [1, 1])); cur.set(b.id, m);
        for (const c of rig.bones.filter(x => x.parent === b.id)) visit(c, m); };
      for (const b of rig.bones.filter(x => !x.parent)) visit(b, [1, 0, 0, 1, 0, 0]);
      // parts that follow one of these bones: moved by that bone's change from its rest pose
      for (const c of children(s.id)) { if (c.type !== 'sprite' && c.type !== 'node2d') continue; const fb = c.follow && rig.bones.find(x => x.name === c.follow);
        const D = fb ? M2.mul(cur.get(fb.id), M2.inv(rest.get(fb.id))) : null; walkNode(c, Ws, D); } };
    const walkNode = (x, parentW, D) => { if (x.type === 'sprite' && x.rig?.bones?.length) return solveSprite(x, parentW, D); const Wx = M2.mul(D ? M2.mul(parentW, D) : parentW, local(x)); for (const c of children(x.id)) walkNode(c, Wx, null); };
    walkNode(o, [1, 0, 0, 1, 0, 0], null);
    if (posT) { const h = avg(f, ['lhip', 'rhip']); h0 ||= h; setKey(posT, f.t, [+(rp[0] + (h[0] - h0[0]) * px).toFixed(2), +(rp[1] + (h[1] - h0[1]) * px).toFixed(2)]); }
  });
  anim.tracks = [...(posT ? [posT] : []), ...tracks.values()]; for (const tr of anim.tracks) optimizeTrack(tr, 1e-5);
  return { anim, mode };
}

// ---------------------------------------------------------------- feet on the floor (2D)
/** a 2D character with foot or shin bones can be kept on the floor */
export const floorable2D = (o) => rigsOf(o).some(s => s.rig.bones.some(b => /^(foot|shin)/i.test(b.name)));
/**
 * Floor snapping for a 2D animation: every frame the character's lowest foot (the shins' and feet's ends) is put back on the
 * floor line, which is where it stands at rest. Moves the top node with keys on its position (any keys it has are kept and
 * shifted). Returns the number of frames keyed.
 */
export function floor2D(o, anim, { fps = 30 } = {}) {
  if (!floorable2D(o)) throw new Error(`${o.name} has no foot or shin bones`);
  const byPath = new Map(anim.tracks.filter(t => t.enabled !== false).map(t => [t.path, t]));
  const val = (path, def, t) => { const tr = byPath.get(path); return tr ? evalTrack(tr, t, anim.length, anim.loop) : def; };
  const local = (x, t) => M2.trs(val(objectPath(x) + ':position', x.props.position || [0, 0], t), val(objectPath(x) + ':rotation', x.props.rotation || 0, t), val(objectPath(x) + ':scale', x.props.scale || [1, 1], t));
  // the lowest point of the feet at time t (null = rest pose), in the top node's parent space (y down: the largest y)
  const lowest = (t) => { let low = -Infinity;
    const sprite = (s, parentW, D) => { const Ws = M2.mul(D ? M2.mul(parentW, D) : parentW, t === null ? M2.trs(s.props.position || [0, 0], s.props.rotation || 0, s.props.scale || [1, 1]) : local(s, t)), rig = s.rig, rest = worldMats(rig);
      const pose = worldMats(rig, (b) => { if (t === null) return b; const p = objectPath(s) + '/' + bonePath(rig, b); return { position: val(p + ':position', b.position, t), rotation: val(p + ':rotation', b.rotation, t), scale: val(p + ':scale', b.scale || [1, 1], t) }; });
      for (const b of rig.bones) if (/^(foot|shin)/i.test(b.name)) { const m = M2.mul(Ws, pose.get(b.id)); for (const q of [M2.pt(m, 0, 0), M2.pt(m, b.length || 0, 0)]) low = Math.max(low, q[1]); }
      for (const c of children(s.id)) { const fb = c.follow && rig.bones.find(x => x.name === c.follow); walk(c, Ws, fb ? M2.mul(pose.get(fb.id), M2.inv(rest.get(fb.id))) : null); } };
    const walk = (x, parentW, D) => { if (x.type === 'sprite' && x.rig?.bones?.length) return sprite(x, parentW, D); const Wx = M2.mul(D ? M2.mul(parentW, D) : parentW, t === null ? M2.trs(x.props.position || [0, 0], x.props.rotation || 0, x.props.scale || [1, 1]) : local(x, t)); for (const c of children(x.id)) walk(c, Wx, null); };
    walk(o, [1, 0, 0, 1, 0, 0], null); return low; };
  const ground = lowest(null), path = objectPath(o) + ':position', old = byPath.get(path), base = o.props.position || [0, 0];
  const T = Array.from({ length: Math.round(anim.length * fps) + 1 }, (_, i) => Math.min(anim.length, i / fps));
  const keys = T.map(t => { const p = val(path, base, t), d = ground - lowest(t); return [t, [+p[0].toFixed(2), +(p[1] + d).toFixed(2)]]; });
  let tr = old; if (!tr) { tr = newTrack('value', path, 'vec2', { interp: 'linear' }); anim.tracks.push(tr); } tr.keys = []; for (const [t, v] of keys) setKey(tr, t, v); optimizeTrack(tr, 1e-3);
  return keys.length;
}
