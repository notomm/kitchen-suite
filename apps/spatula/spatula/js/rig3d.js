// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// 3D rigging: a Mixamo-style auto-rig (markers -> humanoid skeleton -> automatic skin weights), limb IK,
// Floor Snapping / Foot Lock, and retargeting animations between skeletons (Mixamo animations onto any humanoid rig).
// Bones use Mixamo's names (Hips, Spine, LeftArm, LeftForeArm…), so Mixamo animations map without any work.
//
// o.rig3d = { markers: { chin:[x,y], … } (front view, model space), sym, fingers, smooth, ver,
//             bones: [{ name, parent, head:[x,y,z], tail:[x,y,z] }] }   (model space = the model's own space)
import * as THREE from '../vendor/three.module.js';
import { buildIndex } from './io/models.js';
import { evalTrack, newTrack, setKey, optimizeTrack, newAnimation } from './core/anim.js';
import { objectPath } from './core/doc.js';
import { parseTrack } from './edit.js';

// ---------------------------------------------------------------- markers (Mixamo's auto-rigger asks for the same ones)
export const MARKERS = [
  ['chin', 'Chin'], ['lwrist', 'Left wrist'], ['lelbow', 'Left elbow'], ['lshoulder', 'Left shoulder'], ['rwrist', 'Right wrist'], ['relbow', 'Right elbow'], ['rshoulder', 'Right shoulder'],
  ['groin', 'Groin (hips)'], ['lknee', 'Left knee'], ['lankle', 'Left ankle'], ['rknee', 'Right knee'], ['rankle', 'Right ankle']];
// "left" is the character's left, which is on the right of the screen in the front view (like Mixamo)
export const MIRROR = { lwrist: 'rwrist', lelbow: 'relbow', lshoulder: 'rshoulder', lknee: 'rknee', lankle: 'rankle', rwrist: 'lwrist', relbow: 'lelbow', rshoulder: 'lshoulder', rknee: 'lknee', rankle: 'lankle' };
/** first guess of the markers from the model's size (T-pose when it is wide, A-pose otherwise) */
export function guessMarkers(box, root = null) { const m = guessMarkers0(box, root); return root ? fitLegs(m, box, root) : m; }
// the knees and ankles at the middle of each leg's slice of skin at their height (legs apart, a wide stance, a narrow one)
function fitLegs(m, box, root) {
  const H = box.max.y - box.min.y, y0 = box.min.y, cx = (box.min.x + box.max.x) / 2; root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), v = new THREE.Vector3();
  const at = { knee: y0 + 0.27 * H, ankle: y0 + 0.055 * H }, S = { l: { knee: [], ankle: [] }, r: { knee: [], ankle: [] } };
  for (const mm of meshesOf(root, true)) { const pos = mm.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, mm.matrixWorld);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); const dx = v.x - cx; if (Math.abs(dx) > 0.2 * H || Math.abs(dx) < 0.004 * H) continue;
      for (const k of ['knee', 'ankle']) if (Math.abs(v.y - at[k]) < 0.008 * H) S[dx > 0 ? 'l' : 'r'][k].push(v.x); } }
  for (const s of ['l', 'r']) for (const k of ['knee', 'ankle']) { const xs = S[s][k]; if (xs.length < 6) continue; const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
    if (Math.max(...xs) - Math.min(...xs) < 0.15 * H) m[s + k] = [+mid.toFixed(4), +at[k].toFixed(4)]; }
  return m;
}
function guessMarkers0(box, root = null) {
  const H = box.max.y - box.min.y, y0 = box.min.y, cx = (box.min.x + box.max.x) / 2, W = box.max.x - box.min.x, tpose = W > 0.7 * H;
  const P = (x, y) => [+(cx + x).toFixed(4), +(y0 + y * H).toFixed(4)];
  // an A-pose (or arms lower still): the outermost skin above the hips on each side is a fingertip; the elbow and the wrist lie on
  // the line from the shoulder to it (upper arm, forearm, hand about 40 %, 35 % and 25 % of that line)
  if (!tpose && root) { root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), v = new THREE.Vector3(); let L = null, R = null;
    for (const m of meshesOf(root, true)) { const pos = m.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); if (v.y < y0 + 0.4 * H) continue; if (!L || v.x > L[0]) L = [v.x, v.y]; if (!R || v.x < R[0]) R = [v.x, v.y]; } }
    if (L && R && L[0] - cx > 0.2 * H && cx - R[0] > 0.2 * H) { const out = guessMarkers0(box), sy = y0 + 0.815 * H;
      for (const [s, tip, k] of [['l', L, 1], ['r', R, -1]]) { const sh = [cx + k * 0.105 * H, sy], at = (f) => [+(sh[0] + (tip[0] - sh[0]) * f).toFixed(4), +(sh[1] + (tip[1] - sh[1]) * f).toFixed(4)];
        out[s + 'shoulder'] = [+sh[0].toFixed(4), +sh[1].toFixed(4)]; out[s + 'elbow'] = at(0.4); out[s + 'wrist'] = at(0.75); }
      return out; } }
  // a T-pose: the arms' span measures them (shoulder, elbow and wrist at about 19 %, 51 % and 75 % of half the span: fingertips at the
  // ends); otherwise a share of the height
  const arm = tpose ? [0.19, 0.51, 0.75].map(f => f * W / 2) : [0.19, 0.24, 0.27].map(f => f * H), ay = tpose ? [0.82, 0.815, 0.815] : [0.81, 0.66, 0.52];
  return { chin: P(0, 0.87), lshoulder: P(arm[0], ay[0]), lelbow: P(arm[1], ay[1]), lwrist: P(arm[2], ay[2]), rshoulder: P(-arm[0] * (tpose ? 0.85 : 1), ay[0]), relbow: P(-arm[1], ay[1]), rwrist: P(-arm[2], ay[2]),
    groin: P(0, 0.5), lknee: P(0.07 * H, 0.27), lankle: P(0.08 * H, 0.05), rknee: P(-0.07 * H, 0.27), rankle: P(-0.08 * H, 0.05) };
}
// ---------------------------------------------------------------- markers -> skeleton
const meshesOf = (root, all = false) => { const m = []; root.traverse(n => { if (n.isMesh && (all || !n.isSkinnedMesh)) m.push(n); }); return m; };
/** the model's bounding box in its own space */
// a skinned mesh keeps the bounding box and sphere of the pose it had when they were first asked for (say, sitting): measuring a
// model that already has a skeleton (re-rigging) must refresh them at rest, or heights and the depth rays (which test the sphere
// first) come out wrong
export function freshBounds(root) { root.updateMatrixWorld(true); root.traverse(n => { if (n.isSkinnedMesh) { n.computeBoundingBox(); n.computeBoundingSphere(); } }); }
export function localBox(root) { freshBounds(root); return new THREE.Box3().setFromObject(root).applyMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert()); }
/** depth (z) of a front-view point: the middle between where a ray enters and leaves the body there */
function depthAt(root, x, y, box) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, box.max.z + 1), new THREE.Vector3(0, 0, -1)); ray.firstHitOnly = false;
  const toLocal = new THREE.Matrix4().copy(root.matrixWorld).invert(), hits = ray.intersectObjects(meshesOf(root, true), false).map(h => h.point.clone().applyMatrix4(toLocal).z);
  return hits.length ? (Math.max(...hits) + Math.min(...hits)) / 2 : (box.min.z + box.max.z) / 2;
}
/**
 * The wrist from the skin: going from the elbow towards the hand the forearm narrows, then the palm widens. The narrowest place right
 * before the palm widens is the wrist (a fingertip is narrow too, but nothing widens after it). The marker only says where to look and breaks ties:
 * a wrist marker a few centimetres off (or a guessed one) would put the hand, and every finger, in the wrong place. null: not found.
 */
export function findWrist(verts, el, wr0, H) {
  const a = wr0.clone().sub(el); const L = a.length(); if (L < 1e-6) return null; a.normalize(); const v = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), a); if (v.lengthSq() < 1e-6) return null; v.normalize(); const w = new THREE.Vector3().crossVectors(a, v);
  const step = 0.004 * H, near = verts.filter(p => { const d = p.clone().sub(el), t = d.dot(a); return t > 0.25 * L && t < L + 0.2 * H && d.clone().sub(a.clone().multiplyScalar(t)).length() < 0.07 * H; });
  const rows = []; for (let t = 0.3 * L; t < L + 0.18 * H; t += step) { let lo = Infinity, hi = -Infinity, h0 = Infinity, h1 = -Infinity, n = 0;
    for (const p of near) { const d = p.clone().sub(el); if (Math.abs(d.dot(a) - t) > step) continue; const x = d.dot(v), y = d.dot(w); if (x < lo) lo = x; if (x > hi) hi = x; if (y < h0) h0 = y; if (y > h1) h1 = y; n++; }
    rows.push(n >= 8 ? { t, wd: hi - lo, mid: el.clone().add(a.clone().multiplyScalar(t)).add(v.clone().multiplyScalar((lo + hi) / 2)).add(w.clone().multiplyScalar((h0 + h1) / 2)) } : null); }
  // smooth the widths over three slices (a single slice is noisy where the mesh is coarse)
  const raw = rows.map(r => r?.wd); rows.forEach((r, i) => { if (!r) return; const q = [raw[i - 1], raw[i], raw[i + 1]].filter(x => x != null); r.wd = q.reduce((a, b) => a + b, 0) / q.length; });
  let best = null; const ahead = Math.round(0.06 * H / step);
  rows.forEach((r, i) => { if (!r) return; const prev = rows[i - 1], next = rows[i + 1]; if ((prev && prev.wd < r.wd) || (next && next.wd < r.wd)) return;   // a local narrowest
    const wider = rows.slice(i + 1, i + 1 + ahead).some(x => x && x.wd >= 1.25 * r.wd); if (!wider) return;   // the palm widens right after it
    const off = Math.abs(r.t - L); if (off < 0.15 * H && (!best || r.wd < best.wd - 0.002 * H || (Math.abs(r.wd - best.wd) <= 0.002 * H && off < best.off))) best = { off, wd: r.wd, p: r.mid }; });   // the narrowest such place (the forearm is flat-ish there: the marker only breaks ties)
  return best ? best.p : null;
}
/**
 * Fingers from the skin of one hand (like Mixamo's auto-rigger): the hand's own axes (u along the hand, v across the palm, w through
 * it), the four fingers = the four groups of skin past the knuckles (split at the gaps between them), the thumb = the skin that
 * sticks out past one edge of the palm. Returns { Thumb, Index, Middle, Ring, Pinky: [4 points] } or null (mittens, a fist, a
 * low-poly hand: then the hand keeps one bone).
 */
export function detectFingers(verts, wr, el, H) {
  const why = (r) => { detectFingers.why = r; return null; }; detectFingers.why = '';
  const fa = wr.clone().sub(el).normalize(), R = 0.12 * H, near = verts.filter(p => p.distanceTo(wr) < R && p.clone().sub(wr).dot(fa) > -0.004 * H); if (near.length < 120) return why('1');
  const mean = (a) => a.reduce((c, p) => c.add(p), new THREE.Vector3()).divideScalar(Math.max(1, a.length));
  let u = mean(near).sub(wr).normalize(); { const t0 = near.map(p => p.clone().sub(wr).dot(u)).sort((a, b) => a - b), q = t0[Math.floor(t0.length * 0.9)]; u = mean(near.filter(p => p.clone().sub(wr).dot(u) >= q)).sub(wr).normalize(); }
  const v = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), u); if (v.lengthSq() < 1e-6) return why('2'); v.normalize(); const w = new THREE.Vector3().crossVectors(u, v);
  const P = near.map(p => { const d = p.clone().sub(wr); return { p, t: d.dot(u), s: d.dot(v), h: d.dot(w) }; }), pc = (arr, q) => { const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.floor(q * (a.length - 1))))]; };
  const tmax = pc(P.map(x => x.t), 0.985); if (tmax < 0.04 * H) return why('3');
  // the palm: its two edges halfway to the knuckles; the thumb is the side with skin sticking out past its edge
  const palm = P.filter(x => x.t > 0.2 * tmax && x.t < 0.45 * tmax); if (palm.length < 20) return why('4'); const lo = pc(palm.map(x => x.s), 0.1), hi = pc(palm.map(x => x.s), 0.9), m = 0.006 * H;
  const outLo = P.filter(x => x.t > 0.25 * tmax && x.t < 0.8 * tmax && x.s < lo - m), outHi = P.filter(x => x.t > 0.25 * tmax && x.t < 0.8 * tmax && x.s > hi + m);
  // the thumb side: where skin sticks out past the palm; in a palms-down T- or A-pose the thumb points forward (+Z), which decides
  // unless the shape clearly says otherwise (three times as much skin on the other side)
  const front = v.z >= 0 ? 1 : -1, nF = front > 0 ? outHi.length : outLo.length, nB = front > 0 ? outLo.length : outHi.length, side = nB > 3 * Math.max(nF, 5) ? -front : front, thumbSet = new Set((side < 0 ? P.filter(x => x.t < 0.85 * tmax && x.s < lo - 0.003 * H) : P.filter(x => x.t < 0.85 * tmax && x.s > hi + 0.003 * H)).map(x => x.p));
  if (thumbSet.size < 15) return why('5');
  // the four fingers: past the knuckles, split where the skin has gaps across the palm
  const zone = P.filter(x => x.t > 0.72 * tmax && !thumbSet.has(x.p)); if (zone.length < 40) return why('6');
  const ss = zone.map(x => x.s).sort((a, b) => a - b), gaps = []; for (let i = 1; i < ss.length; i++) gaps.push([ss[i] - ss[i - 1], (ss[i] + ss[i - 1]) / 2]);
  let cuts = gaps.filter(g => g[0] > 0.0015 * H).sort((a, b) => b[0] - a[0]).slice(0, 3).map(g => g[1]).sort((a, b) => a - b);
  if (cuts.length < 3) { const a = ss[0], b = ss[ss.length - 1]; cuts = [1, 2, 3].map(k => a + (b - a) * k / 4); }   // touching fingers: four equal strips
  const band = (k) => [k ? cuts[k - 1] : -Infinity, k < 3 ? cuts[k] : Infinity];
  const centre = (pt, r, inBand) => { const loc = P.filter(x => x.p.distanceTo(pt) < r && (!inBand || (x.s >= inBand[0] && x.s <= inBand[1]))); if (loc.length < 3) return pt; const hs = loc.map(x => x.h); const hm = (Math.min(...hs) + Math.max(...hs)) / 2, d = pt.clone().sub(wr); return pt.clone().add(w.clone().multiplyScalar(hm - d.dot(w))); };
  const fingers = [0, 1, 2, 3].map(k => { const [a, b] = band(k), F = P.filter(x => x.s >= a && x.s <= b && x.t > 0.5 * tmax && !thumbSet.has(x.p)); if (F.length < 10) return why('7');
    const tt = pc(F.map(x => x.t), 0.97), tipV = F.filter(x => x.t >= tt), tip = mean(tipV.map(x => x.p)), base = F.filter(x => x.t > 0.72 * tmax && x.t < 0.82 * tmax), sk = (base.length ? base : F).reduce((c, x) => c + x.s, 0) / (base.length || F.length);   // the outer strips are open-ended: never their midpoint
    return { band: [a, b], tip, tipT: tip.clone().sub(wr).dot(u), sk }; });
  if (fingers.some(f => !f)) return why('8');
  // order from the thumb outwards: index, middle, ring, pinky; the knuckles sit on one line about halfway along the hand
  const ord = side < 0 ? fingers : [...fingers].reverse(), names = ['Index', 'Middle', 'Ring', 'Pinky'], tk = 0.5 * ord[1].tipT, out = {};
  // each finger along its own axis (the pinky splays out at an angle): the line through the centres of its skin, followed back to the knuckles
  const axisOf = (pts) => { const c = mean(pts); let d = pts.reduce((m, p) => { const x = p.clone().sub(c); return x.lengthSq() > m.lengthSq() ? x : m; }, new THREE.Vector3()); if (d.dot(u) < 0) d.negate();
    for (let it = 0; it < 8; it++) { const n = new THREE.Vector3(); for (const p of pts) { const x = p.clone().sub(c); n.addScaledVector(x, x.dot(d)); } if (n.lengthSq() < 1e-12) break; d = n.normalize(); if (d.dot(u) < 0) d.negate(); } return { c, d }; };
  const inside = (pt, dir, r, set) => { const loc = set.filter(p => p.distanceTo(pt) < r && Math.abs(p.clone().sub(pt).dot(dir)) < 0.35 * r); if (loc.length < 4) return pt;   // the middle of the finger's cross-section there
    const a1 = new THREE.Vector3().crossVectors(dir, w).normalize(), a2 = new THREE.Vector3().crossVectors(dir, a1).normalize(), mid = (ax) => { const xs = loc.map(p => p.clone().sub(pt).dot(ax)); return (Math.min(...xs) + Math.max(...xs)) / 2; };
    return pt.clone().addScaledVector(a1, mid(a1)).addScaledVector(a2, mid(a2)); };
  ord.forEach((f, k) => { const FS = P.filter(x => x.s >= f.band[0] && x.s <= f.band[1] && x.t > 0.62 * tmax && !thumbSet.has(x.p)).map(x => x.p); const { c, d } = axisOf(FS.length > 10 ? FS : [f.tip, wr]);
    const kt = tk - (k === 3 ? 0.04 : k === 0 ? 0.01 : 0) * tmax, du = d.dot(u) || 1, kn0 = c.clone().addScaledVector(d, (kt - c.clone().sub(wr).dot(u)) / du), kn = centre(kn0, 0.012 * H), L = f.tip.clone().sub(kn), dir = L.clone().normalize();
    const at = (q) => inside(kn.clone().addScaledVector(L, q), dir, 0.012 * H, FS); out[names[k]] = [kn, at(0.46), at(0.75), at(0.96)]; });
  // the thumb: from its base near the wrist to its tip (the thumb skin farthest from that base)
  const TS = P.filter(x => thumbSet.has(x.p)), edge = side < 0 ? lo : hi, tb = centre(wr.clone().add(u.clone().multiplyScalar(0.12 * tmax)).add(v.clone().multiplyScalar(edge * 0.75)), 0.014 * H);
  const far = TS.map(x => [x, x.p.distanceTo(tb)]).sort((a, b) => b[1] - a[1]), ttip = mean(far.slice(0, Math.max(3, Math.floor(far.length * 0.04))).map(a => a[0].p)), TL = ttip.clone().sub(tb);
  if (TL.length() < 0.02 * H) return why('9');
  const TP = TS.map(x => x.p), tdir = TL.clone().normalize(), tin = (q) => inside(tb.clone().addScaledVector(TL, q), tdir, 0.016 * H, TP);   // the thumb's joints in the middle of the thumb, not on a straight line through the air
  out.Thumb = [tb, tin(0.4), tin(0.7), tin(0.93)];
  const res = { Thumb: out.Thumb, Index: out.Index, Middle: out.Middle, Ring: out.Ring, Pinky: out.Pinky };
  if (Object.values(res).some(pts => pts.some(p => !Number.isFinite(p.x + p.y + p.z)))) return why('not finite');   // a broken hand: one bone, never NaN bones
  return res;
}
/**
 * The fingers read from the mesh's surface (needs fingers modelled apart, as on most base meshes): the distance from the wrist
 * measured over the skin (not through the air) has a peak at every fingertip; walking down from the peaks, each finger stays a
 * separate piece of skin until it meets the palm at its webbing. That piece is the visible finger: its middle line (the middle
 * of each slice of it) gives the bones' line, its length the joints (phalanges about 1 : 0.6 : 0.45, the knuckle half a
 * phalanx before the webbing; the thumb's base joint near the wrist). The thumb is the finger whose webbing is deepest.
 * Returns { Thumb, Index, Middle, Ring, Pinky } (4 points each, model space) or null when the hand has no 5 clear fingertips.
 */
export function surfaceFingers(root, inv, wr, el, H) {
  const why = (r) => { surfaceFingers.why = r; return null; }; surfaceFingers.why = '';
  const fa = wr.clone().sub(el).normalize(), R = 0.16 * H, g = 2e-4 * H, P = [], ids = new Map(), adj = [], v = new THREE.Vector3();
  for (const m of meshesOf(root, true)) {
    const pos = m.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld), map = new Int32Array(pos.count).fill(-1);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); if (v.distanceTo(wr) > R || v.clone().sub(wr).dot(fa) < -0.03 * H) continue;
      const k = Math.round(v.x / g) + ',' + Math.round(v.y / g) + ',' + Math.round(v.z / g); let id = ids.get(k); if (id === undefined) { id = P.length; ids.set(k, id); P.push(v.clone()); adj.push(new Set()); } map[i] = id; }
    const ix = m.geometry.index, n = ix ? ix.count : pos.count, at = (j) => map[ix ? ix.getX(j) : j];
    for (let j = 0; j + 2 < n; j += 3) { const t = [at(j), at(j + 1), at(j + 2)]; for (let q = 0; q < 3; q++) { const a = t[q], b = t[(q + 1) % 3]; if (a >= 0 && b >= 0 && a !== b) { adj[a].add(b); adj[b].add(a); } } }
  }
  if (P.length < 150) return why('few points');
  // distance over the skin from the wrist ring (a small binary heap)
  const N = P.length, d = new Float64Array(N).fill(Infinity), T = P.map(p => p.clone().sub(wr).dot(fa)), heap = [], push = (i) => { heap.push(i); let c = heap.length - 1; while (c) { const p = (c - 1) >> 1; if (d[heap[p]] <= d[heap[c]]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } },
    pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && d[heap[l]] < d[heap[m]]) m = l; if (r < heap.length && d[heap[r]] < d[heap[m]]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  for (let i = 0; i < N; i++) if (T[i] < 0.004 * H && P[i].distanceTo(wr) < 0.06 * H) { d[i] = 0; push(i); }
  if (!heap.length) return why('no wrist ring');
  const done = new Uint8Array(N); while (heap.length) { const i = pop(); if (done[i]) continue; done[i] = 1; for (const j of adj[i]) { const nd = d[i] + P[i].distanceTo(P[j]); if (nd < d[j]) { d[j] = nd; push(j); } } }
  // walking down from the peaks: every piece of skin above a level is a component; a finger is one that lives long before it meets another
  const order = [...Array(N).keys()].filter(i => Number.isFinite(d[i]) && T[i] > 0).sort((a, b) => d[b] - d[a]), par = new Int32Array(N).fill(-1), find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const birth = new Map(), first = new Map(), death = new Map(), absorbed = new Map(), free = new Int32Array(N).fill(-1);
  for (const i of order) { const roots = [...new Set([...adj[i]].filter(j => par[j] >= 0).map(find))];
    if (!roots.length) { par[i] = i; birth.set(i, d[i]); continue; }
    roots.sort((a, b) => birth.get(b) - birth.get(a)); const old = roots[0]; par[i] = old;
    if (roots.length === 1) { if (!first.has(old)) free[i] = old; continue; }
    // a bump (a knuckle, a nail) dying into a finger is not the finger meeting another one: its skin becomes the finger's
    const big = roots.filter(r => birth.get(r) - d[i] > 0.012 * H); if (big.length < 2) { if (!first.has(old)) free[i] = old; }
    for (const r of roots) { if (big.length >= 2 && !first.has(r)) first.set(r, d[i]); if (r !== old) { death.set(r, d[i]); par[r] = old; if (!big.includes(r)) absorbed.set(r, old); } } }
  for (let i = 0; i < N; i++) { let l = free[i]; if (l < 0) continue; let n = 0; while (absorbed.has(l) && n++ < 64) l = absorbed.get(l); free[i] = l; }
  const life = (r) => birth.get(r) - (death.has(r) ? death.get(r) : 0), tips = [...birth.keys()].filter(r => life(r) > 0.012 * H).sort((a, b) => life(b) - life(a)).slice(0, 5);
  if (tips.length < 5) return why(`${tips.length} fingertips`);
  // each finger's middle line: slices of its free skin by distance from the wrist, from the webbing up to the tip
  const fing = tips.map(r => { const vs = []; for (let i = 0; i < N; i++) if (free[i] === r) vs.push(i); if (vs.length < 12) return null;
    let lo = Infinity, hi = -Infinity; for (const i of vs) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } const K = 8, bins = Array.from({ length: K }, () => [new THREE.Vector3(), 0]);
    for (const i of vs) { const k = Math.min(K - 1, Math.floor((d[i] - lo) / (hi - lo + 1e-9) * K)); bins[k][0].add(P[i]); bins[k][1]++; }
    const line = bins.filter(b => b[1]).map(b => b[0].divideScalar(b[1])); const tip = P[r].clone(); line.push(tip); return { r, line, tip, web: first.get(r) ?? 0 }; });
  if (fing.some(f => !f || f.line.length < 4)) return why('thin finger');
  const len = (L) => L.reduce((s, p, k) => k ? s + p.distanceTo(L[k - 1]) : 0, 0), along = (L, s) => { for (let k = 1; k < L.length; k++) { const q = L[k - 1].distanceTo(L[k]); if (s <= q || k === L.length - 1) return L[k - 1].clone().lerp(L[k], Math.min(1, s / (q || 1))); s -= q; } return L[L.length - 1].clone(); };
  const thumb = fing.reduce((a, f) => f.web < a.web ? f : a), rest = fing.filter(f => f !== thumb);
  // knuckles sit in the middle of the hand's thickness: the palm's normal from the fingers' direction and the knuckle line
  const fdir = rest.reduce((s, f) => s.add(f.tip.clone().sub(f.line[0]).normalize()), new THREE.Vector3()).normalize();
  const lat0 = rest.map(f => f.line[0]), side = thumb.line[0].clone().sub(wr), lat = side.sub(fdir.clone().multiplyScalar(side.dot(fdir))).normalize(), w = new THREE.Vector3().crossVectors(fdir, lat).normalize();
  const thick = (p) => { const near = P.filter(q => { const o = q.clone().sub(p); return o.length() < 0.03 * H && o.sub(w.clone().multiplyScalar(o.dot(w))).length() < 0.008 * H; }); if (near.length < 4) return p;
    const ws = near.map(q => q.clone().sub(p).dot(w)); return p.clone().addScaledVector(w, (Math.min(...ws) + Math.max(...ws)) / 2); };
  rest.sort((a, b) => b.line[0].clone().sub(wr).dot(lat) - a.line[0].clone().sub(wr).dot(lat));   // from the thumb's side: index, middle, ring, pinky
  const out = {};
  rest.forEach((f, k) => { const Lf = len(f.line), u = Lf / 1.55, base = f.line[0], bd = along(f.line, Math.min(Lf * 0.4, 0.5 * u)).sub(base).normalize();
    const mcp = thick(base.clone().addScaledVector(bd, -0.5 * u)); out[['Index', 'Middle', 'Ring', 'Pinky'][k]] = [mcp, along(f.line, 0.5 * u), along(f.line, 1.1 * u), along(f.line, 1.1 * u).lerp(f.tip, 0.7)]; });
  { const L = len(thumb.line), mcp = thumb.line[0].clone(), cmc = thick(wr.clone().lerp(mcp, 0.3).lerp(wr.clone().lerp(out.Index[0], 0.3), 0.35)); out.Thumb = [cmc, mcp, along(thumb.line, 0.57 * L), along(thumb.line, 0.57 * L).lerp(thumb.tip, 0.72)]; }
  const res = { Thumb: out.Thumb, Index: out.Index, Middle: out.Middle, Ring: out.Ring, Pinky: out.Pinky };
  if (Object.values(res).some(pts => pts.some(p => !Number.isFinite(p.x + p.y + p.z)))) return why('not finite');
  return res;
}
/** build the humanoid bones (Mixamo names) from the markers. root = the model at rest, in its own space. */
export function skeletonFromMarkers(root, mk, { fingers = false } = {}) {
  freshBounds(root); const box = new THREE.Box3(); const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  for (const m of meshesOf(root, true)) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld))); }
  // raycasts need the world: move the front-view points into it
  const W = (p) => { const v = new THREE.Vector3(p[0], p[1], 0).applyMatrix4(root.matrixWorld); const z = depthAt(root, v.x, v.y, new THREE.Box3().setFromObject(root)); return new THREE.Vector3(v.x, v.y, z).applyMatrix4(inv); };
  const P = {}; for (const [k] of MARKERS) P[k] = W(mk[k]);
  const H = box.max.y - box.min.y, top = new THREE.Vector3(P.chin.x, box.max.y, P.chin.z);
  const verts = []; for (const m of meshesOf(root, true)) { const pos = m.geometry.attributes.position, M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld), v = new THREE.Vector3(); for (let i = 0; i < pos.count; i++) verts.push(v.fromBufferAttribute(pos, i).applyMatrix4(M).clone()); }
  // the depth of the trunk is measured on a slice of the body at each joint's own height (not one ray through a marker:
  // the groin marker sits in the gap between the legs, where a ray only grazes the back of the pelvis). f = how far from the back
  // (min z, the model faces +Z) to the front: the spine lies a little behind the middle of the body, the neck and thighs in the middle.
  const slab = (x0, y0, rx, f, fallback) => { let lo = Infinity, hi = -Infinity, n = 0; const ry = 0.012 * H;
    for (const p of verts) if (Math.abs(p.y - y0) < ry && Math.abs(p.x - x0) < rx) { if (p.z < lo) lo = p.z; if (p.z > hi) hi = p.z; n++; }
    return n >= 6 && hi - lo > 0.01 * H ? lo + f * (hi - lo) : fallback; };
  const hips = P.groin.clone().add(new THREE.Vector3(0, 0.04 * H, 0)), neck = P.chin.clone().add(new THREE.Vector3(0, -0.06 * H, 0)), chestY = (P.lshoulder.y + P.rshoulder.y) / 2;
  hips.z = slab(hips.x, hips.y, 0.05 * H, 0.45, hips.z); neck.z = slab(neck.x, neck.y, 0.03 * H, 0.45, neck.z);
  const mid = (a, b, t) => a.clone().lerp(b, t), sp0 = (t) => mid(hips, new THREE.Vector3(neck.x, chestY - 0.02 * H, neck.z), t), sp = (t) => { const q = sp0(t); q.z = slab(q.x, q.y, 0.04 * H, 0.42, q.z); return q; };
  const B = []; const add = (name, parent, head, tail) => { B.push({ name, parent, head: head.toArray().map(v => +v.toFixed(4)), tail: tail.toArray().map(v => +v.toFixed(4)) }); };
  add('Hips', null, hips, sp(0.3)); add('Spine', 'Hips', sp(0.3), sp(0.6)); add('Spine1', 'Spine', sp(0.6), sp(0.85)); add('Spine2', 'Spine1', sp(0.85), neck);
  // the head bone runs through the middle of the skull (measured half-way up the head), not at the neck's depth behind the face
  const hz = W([mk.chin[0], P.chin.y + 0.45 * (box.max.y - P.chin.y)]).z, top2 = top.clone().setZ(hz), hm = mid(P.chin, top2, 0.6), chin2 = P.chin.clone().setZ((P.chin.z + hz) / 2);
  add('Neck', 'Spine2', neck, chin2); add('Head', 'Neck', chin2, hm); add('HeadTop_End', 'Head', hm, top2);
  // the hand points where the hand is, not straight on from the forearm: the middle of the skin just around and past the
  // wrist gives its direction (a hand bent back or turned gets a bone that follows it); with too little skin there, straight on
  const handDir = (wr, el) => { const d = wr.clone().sub(el), L2 = d.lengthSq(), R = 0.1 * H, c = new THREE.Vector3(); let n = 0;
    for (const p of verts) { if (p.distanceTo(wr) > R) continue; const t = p.clone().sub(el).dot(d) / L2; if (t < 0.9) continue; c.add(p); n++; }
    if (n < 6) return d.normalize(); const dir = c.divideScalar(n).sub(wr); if (dir.length() < 0.015 * H) return d.normalize(); dir.normalize();
    return dir.dot(d.clone().normalize()) < -0.2 ? d.normalize() : dir; };
  // the hip joint across: the middle of the thigh's slice of skin just under the crotch (the leg cluster nearest the middle, so a
  // hand hanging beside the hip is not counted)
  const thighX = (s) => { const k = s === 'l' ? 1 : -1, cx = P.groin.x, yy = P.groin.y - 0.025 * H, xs = verts.filter(v => Math.abs(v.y - yy) < 0.006 * H && (v.x - cx) * k > 0.002 * H && (v.x - cx) * k < 0.16 * H).map(v => (v.x - cx) * k).sort((a, b) => a - b);
    if (xs.length < 8) return null; let e = 0; while (e + 1 < xs.length && xs[e + 1] - xs[e] < 0.02 * H) e++; const w = xs[e] - xs[0]; if (w < 0.03 * H || w > 0.14 * H) return null; return cx + k * (xs[0] + xs[e]) / 2; };
    for (const [S, s] of [['Left', 'l'], ['Right', 'r']]) {
    const sh = P[s + 'shoulder'], el = P[s + 'elbow'], wr = (fingers && findWrist(verts, el, P[s + 'wrist'], H)) || P[s + 'wrist'], clav = mid(neck, sh, 0.25).setY(sh.y - 0.01 * H), F = fingers ? ((() => { try { return surfaceFingers(root, inv, wr, el, H); } catch { return null; } })() || detectFingers(verts, wr, el, H)) : null,
      hand = F ? F.Middle[0].clone() : wr.clone().add(handDir(wr, el).setLength(0.08 * H));   // with fingers the hand bone ends at the middle knuckle (like Mixamo)
    add(S + 'Shoulder', 'Spine2', clav, sh); add(S + 'Arm', S + 'Shoulder', sh, el); add(S + 'ForeArm', S + 'Arm', el, wr); add(S + 'Hand', S + 'ForeArm', wr, hand);
    if (F) {   // Mixamo's finger bones: 1 at the knuckle, 2 and 3 the next joints, 4 the tip (end)
      for (const [fn, pts] of Object.entries(F)) { let par = S + 'Hand'; pts.forEach((p, k) => { const nm = `${S}Hand${fn}${k + 1}`, tail = k < pts.length - 1 ? pts[k + 1] : p.clone().add(p.clone().sub(pts[k - 1]).setLength(0.005 * H)); add(nm, par, p, tail); par = nm; }); } }
    const up = new THREE.Vector3(thighX(s) ?? P[s + 'knee'].x, hips.y - 0.03 * H, 0); up.z = slab(up.x, up.y, 0.03 * H, 0.5, hips.z); const kn = P[s + 'knee'], an = P[s + 'ankle'], toe = an.clone().add(new THREE.Vector3(0, -an.y + box.min.y + 0.02 * H, 0.1 * H));
    add(S + 'UpLeg', 'Hips', up, kn); add(S + 'Leg', S + 'UpLeg', kn, an); add(S + 'Foot', S + 'Leg', an, toe); add(S + 'ToeBase', S + 'Foot', toe, toe.clone().add(new THREE.Vector3(0, 0, 0.06 * H)));
  }
  return B;
}
// ---------------------------------------------------------------- bones + automatic skin weights on a loaded instance
/**
 * Turn the meshes of an instance into skinned meshes driven by the rig's bones. Weights: inverse distance to each bone's
 * segment (bones much farther than the nearest one are ignored, so legs don't pull each other), smoothed over the welded mesh, 4 per vertex.
 */
const sat = (x) => Math.max(0, Math.min(1, x)), smooth = (t) => { t = sat(t); return t * t * (3 - 2 * t); };
/** a face bone (Rigging ▸ Face ▸ Add face bones): the patch of skin a face bone takes from the head (rig3d.applyRig): 0–1 at a point v (model space) */
export function faceFalloff(b) {
  const c = new THREE.Vector3(...b.head), F = b.face, h = F.h || 0.25, r = F.r || 0.08 * h;
  const ball = (v, k, front) => { const d = v.distanceTo(c); if (v.z < c.z - front * r) return 0; return k * (d < 0.55 * r ? 1 : smooth(1 - (d - 0.55 * r) / (0.45 * r))); };
  // an eye takes a wide oval (the lids and their corners move with it, so a blink closes the whole opening)
  if (F.kind === 'eye') return (v) => { if (v.z < c.z - 0.6 * r) return 0; const d = Math.hypot((v.x - c.x) / 1.6, v.y - c.y, v.z - c.z); return d < 0.55 * r ? 1 : smooth(1 - (d - 0.55 * r) / (0.45 * r)); };
  // a lip corner: a soft oval along the lips on its own side only (not across the middle of the mouth, not the inside of
  // the mouth), with no flat full-weight core, so a smile bends the lips instead of creasing them
  if (F.kind === 'lip') { const L = /^Left/.test(b.name) ? 1 : -1, mx = F.cx ?? c.x - L * 0.09 * h, half = Math.max(1e-4, Math.abs(c.x - mx));
    return (v) => { const side = (v.x - mx) * L / half, back = smooth((v.z - (c.z - 0.9 * r)) / (0.7 * r)); if (side <= 0.2 || !back) return 0;
      const d = Math.hypot((v.x - c.x) / 1.5, (v.y - c.y) / 0.9, (v.z - c.z) / 1.2) / (1.6 * r); return 0.75 * smooth(1 - d) * smooth((side - 0.2) / 0.5) * back; }; }
  if (F.kind === 'brow') return (v) => ball(v, 0.85, 0.6) * sat((v.y - F.eyeY) / Math.max(1e-4, 0.6 * (c.y - F.eyeY)));
  // the jaw: below the lip line. At the lips (low = how near a point is to the lower lip along the skin, 0–1, from applyRig)
  // the skin path decides: the lower lip's top and the upper lip's underside each stay with their own lip, and the corners blend
  if (F.kind === 'jaw') { const cw = F.cw || 0.09 * h;
    return (v, low) => { const dx = Math.abs(v.x - c.x); let a;
      // on the lips the skin path splits them; towards each corner both lips ease into the corner's half share, so the opening
      // is rounded there (an oval), neither pinched shut nor cut square
      if (low !== undefined) { const u = sat((dx - 0.45 * cw) / (0.55 * cw)), q = Math.sqrt(Math.max(0, 1 - u * u)); a = 0.5 + (smooth((low - 0.5) / 0.5 + 0.5) - 0.5) * q; }
      else { a = sat((F.mouth - v.y) / (0.008 * h) + 0.5); const pv = Math.max(dx < cw ? 1 : sat((dx - cw) / cw), sat((Math.abs(v.y - F.mouth) - 0.035 * h) / (0.045 * h))); a = 0.35 + (a - 0.35) * pv; }   // the cheeks beside the corners share it
      return a * sat((v.y - (F.chin - 0.07 * h)) / (0.05 * h)) * sat((v.z - (c.z + 0.05 * h)) / (0.12 * h)) * sat((0.42 * h - dx) / (0.08 * h)); }; }
  return () => 0;
}
/** a small separate mesh inside the mouth (teeth, tongue): 1 = it moves with the jaw as one piece, 0 = with the head, undefined = not one */
function mouthPart(rig, pos, M) {
  const jaw = rig.bones.find(b => b.face?.kind === 'jaw'); if (!jaw) return undefined; const F = jaw.face, h = F.h || 0.25, v = new THREE.Vector3(), box = new THREE.Box3(); let my = 0;
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); box.expandByPoint(v); my += v.y; } my /= Math.max(1, pos.count);
  if (box.max.y > F.mouth + 0.08 * h || box.min.y < F.mouth - 0.1 * h || Math.max(Math.abs(box.min.x - jaw.head[0]), Math.abs(box.max.x - jaw.head[0])) > 0.2 * h) return undefined;
  return my < F.mouth ? 1 : 0;
}
/** the lips of a model with a Jaw face bone: for each skin point near the lip line, how near it is to the lower lip (0–1), measured
 *  along the skin from the middle of each lip (a Dijkstra walk), so the inside of each lip stays with its own lip. Map weld id → 0–1 */
function lipSides(rig, pos, M, wid, nb, NW) {
  const jaw = rig.bones.find(b => b.face?.kind === 'jaw'); if (!jaw) return null; const F = jaw.face, h = F.h || 0.25, cx = jaw.head[0], P = new Array(NW), v = new THREE.Vector3();
  for (let i = 0; i < wid.length; i++) if (!P[wid[i]]) P[wid[i]] = v.fromBufferAttribute(pos, i).applyMatrix4(M).clone();
  const band = (k) => Math.abs(P[k].y - F.mouth) < 0.035 * h && Math.abs(P[k].x - cx) < 0.15 * h && P[k].z > jaw.head[2] + 0.05 * h;
  const seed = (lo, hi) => { let best = -1; for (let k = 0; k < NW; k++) { const p = P[k], dy = p.y - F.mouth; if (dy > lo * h && dy < hi * h && Math.abs(p.x - cx) < 0.02 * h && band(k) && (best < 0 || p.z > P[best].z)) best = k; } return best; };
  const U = seed(0.004, 0.03), L = seed(-0.03, -0.004); if (U < 0 || L < 0) return null;
  const walk = (s0) => { const d = new Map([[s0, 0]]), q = [[0, s0]];
    while (q.length) { let m = 0; for (let i = 1; i < q.length; i++) if (q[i][0] < q[m][0]) m = i; const [dk, k] = q[m]; q[m] = q[q.length - 1]; q.pop(); if (dk > d.get(k)) continue;
      for (const j of nb[k]) { if (!band(j)) continue; const nd = dk + P[k].distanceTo(P[j]); if (nd < (d.get(j) ?? Infinity)) { d.set(j, nd); q.push([nd, j]); } } }
    return d; };
  const dU = walk(U), dL = walk(L), out = new Map();
  for (const [k, a] of dU) { const b = dL.get(k); if (b !== undefined) out.set(k, a / (a + b + 1e-9)); }
  return out;
}
export function applyRig(inst, rig) {
  const root = inst.root; root.updateMatrixWorld(true); const arm = new THREE.Group(); arm.name = 'Armature'; root.add(arm);
  const bones = new Map(), byName = Object.fromEntries(rig.bones.map(b => [b.name, b]));
  const world = (b) => new THREE.Vector3(...b.head);
  for (const b of rig.bones) { const bone = new THREE.Bone(); bone.name = b.name; bones.set(b.name, bone); }
  for (const b of rig.bones) { const bone = bones.get(b.name), par = b.parent && bones.get(b.parent); (par || arm).add(bone); bone.position.copy(world(b)).sub(b.parent ? world(byName[b.parent]) : new THREE.Vector3()); }
  arm.updateMatrixWorld(true); const list = rig.bones.map(b => bones.get(b.name)); const skeleton = new THREE.Skeleton(list);
  const segs = rig.bones.map(b => [new THREE.Vector3(...b.head), new THREE.Vector3(...b.tail)]), toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  let mi = -1; const boneIdx = new Map(rig.bones.map((b, i) => [b.name, i]));
  const GROUPS = rig.bones.some(b => /^Left(Arm|UpLeg)$/.test(b.name)) ? rig.bones.map(b => limbOf(b.name)) : null;
  // face bones take no skin from the distance rules: each one takes its own patch from the head afterwards (jaw first, lips last)
  const FACE0 = rig.bones.map(b => !!b.face), KO = { jaw: 0, eye: 1, brow: 2, lip: 3 }, FACEB = FACE0.some(Boolean) ? rig.bones.map((b, bi) => b.face ? [bi, faceFalloff(b), KO[b.face.kind] ?? 4] : null).filter(Boolean).sort((x, y) => x[2] - y[2]) : null;
  // height bands (auto-rig): the head and neck move only the head and neck, the collarbones only near the shoulder line (not
  // the chest below or the face above), and nothing below the neck reaches into the head
  const BB = Object.fromEntries(rig.bones.map(b => [b.name, b])), Hh = BB.Head && BB.Hips ? Math.max(1e-3, BB.Head.tail[1] - BB.Hips.head[1]) : 0;
  const BANDS = GROUPS && Hh && BB.Neck ? rig.bones.map((b, bi) => { const n = b.name, neckY = BB.Neck.head[1], baseY = neckY - 0.03 * Hh, chinY = BB.Neck.tail[1];
    if (/^(Head|HeadTop_End)$/.test(n)) return (y) => y > (neckY + chinY) / 2 - 0.02 * Hh;
    if (n === 'Neck') return (y) => y > baseY;
    if (/Shoulder$/.test(n)) return (y) => y > b.head[1] - 0.035 * Hh && y < chinY;   // the top of the shoulder and the trapezius, not the pec
    // a forearm or a hand only takes skin around itself (a hanging elbow sits right beside the chest)
    if (/^(Left|Right)(ForeArm|Hand)$/.test(n)) { const lim = (/Hand$/.test(n) ? 0.09 : 0.07) * Hh; return (y, x, dist) => dist < lim; }
    // the upper arm stays out of the neck and the collar: only points out past most of the collarbone
    // below the shoulder joint (the armpit, the side of the chest and the breast) only points out past the shoulder line
    // (measured along the arm's own direction, so it holds for a T-pose and for arms hanging in an A-pose alike: the plane through
    // the shoulder joint across the arm; the armpit and the inner arm are on the arm's side of it, the side of the chest is not)
    if (/^(Left|Right)Arm$/.test(n) && BB[n.replace('Arm', 'Shoulder')]) { const sh = BB[n.replace('Arm', 'Shoulder')], cx = BB.Spine2?.head[0] ?? 0, edge = Math.abs(sh.tail[0] - cx) * 0.7, low = sh.tail[1] - 0.03 * Hh;
      const h = b.head, dir = new THREE.Vector3(b.tail[0] - h[0], b.tail[1] - h[1], 0).normalize(), off = 0.012 * Hh, sy = BB.Spine?.head[1] ?? h[1] - 0.3 * Hh;
      // ... and within an arm's thickness of the arm's line on the body's side (the side of the chest next to a hanging arm is not the arm)
      let pin = new THREE.Vector2(-dir.y, dir.x); if (pin.x * (cx - h[0]) + pin.y * (sy - h[1]) < 0) pin.negate(); const R = 0.1 * Hh;
      return (y, x) => { const dx = x - h[0], dy = y - h[1], t = dx * dir.x + dy * dir.y; return Math.abs(x - cx) > edge * (y < low ? 0.9 : 1) && t > -off && (t < 0.02 * Hh || dx * pin.x + dy * pin.y < R); }; }
    if (/UpLeg$/.test(n) && BB.Spine) return (y) => y < BB.Spine.head[1];   // a thigh never reaches up into the belly or the chest
    return GROUPS[bi] === 'C' ? (y) => y < chinY - 0.01 * Hh : () => true; }) : null;   // arms and legs may reach anywhere (raised arms)
  // visibility (like Blender's bone heat): a bone moves a point only if the straight line from the point to the bone stays inside
  // the body (crosses no other surface). The torso skin in the armpit cannot see the upper arm, an inner thigh the other leg.
  const SEE = GROUPS ? surfaceGrid(meshesOf(root).map(x => [x, new THREE.Matrix4().multiplyMatrices(toRoot, x.matrixWorld)]), Hh || 1) : null;
  const jawZ = BB.Neck ? Math.max(BB.Neck.head[2], BB.Neck.tail[2]) : 0;
  // limb joints are hinges (like Mixamo's weights): which side of the joint a point lies on decides between the two bones, by the
  // plane that halves the angle between them, with a narrow blend at the joint. A heel belongs to the foot (not half to the shin),
  // fingertips past a short hand bone to the hand (not partly to the forearm), the back of a knee or an elbow does not smear.
  const HINGES = GROUPS ? [['LeftShoulder', 'LeftArm'], ['RightShoulder', 'RightArm'], ['LeftArm', 'LeftForeArm'], ['LeftForeArm', 'LeftHand'], ['RightArm', 'RightForeArm'], ['RightForeArm', 'RightHand'], ['LeftUpLeg', 'LeftLeg'], ['LeftLeg', 'LeftFoot'], ['LeftFoot', 'LeftToeBase'],
    ['RightUpLeg', 'RightLeg'], ['RightLeg', 'RightFoot'], ['RightFoot', 'RightToeBase'], ['Hips', 'LeftUpLeg'], ['Hips', 'RightUpLeg'],
    ...rig.bones.filter(b => /Hand(Thumb|Index|Middle|Ring|Pinky)\d$/.test(b.name) && b.parent).map(b => [b.parent, b.name])].filter(([a, b]) => BB[a] && BB[b]).map(([a, b]) => {   // every finger joint is a hinge too
      const A = BB[a], C = BB[b], J = new THREE.Vector3(...C.head), dc = new THREE.Vector3(...C.tail).sub(J), lc = dc.length(); dc.normalize();
      // the hips "continue" downwards into the leg (the hip joint), tilted like the fold under the buttocks (more hips behind, more thigh
      // in front); every other parent along its own direction
      const dp = a === 'Hips' ? new THREE.Vector3(0, -1, 1.2).normalize() : J.clone().sub(new THREE.Vector3(...A.head)).normalize(), nrm = dp.clone().add(dc); if (nrm.lengthSq() < 1e-6) nrm.copy(dc); nrm.normalize();
      // the shoulder: everything out past the joint along the collarbone is the arm's (the deltoid caps the joint from above, whether
      // the arm is out in a T or hangs in an A), blending over a few centimetres just inside the joint
      if (/Shoulder$/.test(a)) { const hz = new THREE.Vector3(dp.x, dp.y * 0.3, 0).normalize(); return { p: boneIdx.get(a), c: boneIdx.get(b), J: J.clone().addScaledVector(hz, -0.01 * Hh), n: hz, r: 0.07 * Hh }; }
      return { p: boneIdx.get(a), c: boneIdx.get(b), J, n: nrm, r: Math.max(0.006 * Hh, (a === 'Hips' ? 0.16 : 0.12) * lc) }; }) : null;
  // the trunk bends along its height: what the spine bones (and the hips) share of a point is decided by the point's height along the
  // spine, not by 3D distance (a breast or a belly sits far in front of the spine, about as far from every spine bone)
  const TRUNK = GROUPS && Hh ? ['Hips', 'Spine', 'Spine1', 'Spine2'].filter(n => BB[n]).map((n, j, all) => ({ i: boneIdx.get(n), y0: j === 0 ? -Infinity : Math.min(BB[n].head[1], BB[n].tail[1]), y1: j === all.length - 1 ? Infinity : Math.max(BB[n].head[1], BB[n].tail[1]) })) : null;
  const trunk = (v, w) => { let T = 0; for (const t of TRUNK) T += w[t.i]; if (T <= 0) return; const e = (rig.trunkSoft ?? 0.09) * Hh;
    const k = TRUNK.map(t => { const dy = v.y < t.y0 ? t.y0 - v.y : v.y > t.y1 ? v.y - t.y1 : 0; return 1 / Math.pow(dy + e, 3); }), s = k.reduce((p, q) => p + q, 0);
    TRUNK.forEach((t, j) => { w[t.i] = T * k[j] / s; }); };
  // the skin on the body's middle line between the legs (the crease between the buttocks, the crotch) belongs to both legs and the
  // pelvis: without this, neighbouring points there flip between "mostly left thigh" and "mostly right thigh" and the crease tears
  // open when one leg moves more than the other (a kneel, a crouch, a long stride)
  const MIDLINE = GROUPS && BB.LeftUpLeg && BB.RightUpLeg && BB.Hips && BB.LeftLeg ? (() => { const L = boneIdx.get('LeftUpLeg'), R = boneIdx.get('RightUpLeg'), Hp = boneIdx.get('Hips'),
      cx = (BB.LeftUpLeg.head[0] + BB.RightUpLeg.head[0]) / 2, hx = Math.abs(BB.LeftUpLeg.head[0] - BB.RightUpLeg.head[0]) / 2, y0 = BB.LeftLeg.head[1] + 0.35 * (BB.LeftUpLeg.head[1] - BB.LeftLeg.head[1]), y1 = BB.Hips.tail[1];
      return { L, R, Hp, cx, hx, y0, y1 }; })() : null;
  const midline = (v, w) => { const M = MIDLINE; if (v.y < M.y0 || v.y > M.y1) return; const T = w[M.L] + w[M.R]; if (T <= 0) return;
    const x = Math.abs(v.x - M.cx) / (0.45 * M.hx); if (x >= 1) return; const m = 1 - x * x * (3 - 2 * x);   // 1 on the middle line, 0 at 45 % of the way to a hip joint
    const up = Math.max(0, Math.min(1, (v.y - M.y0) / Math.max(1e-6, M.y1 - M.y0))), toHips = T * m * 0.45 * up, rest = T - toHips, half = rest / 2;
    w[M.L] = w[M.L] / T * rest * (1 - m) + half * m; w[M.R] = w[M.R] / T * rest * (1 - m) + half * m; w[M.Hp] += toHips; };
  // the side of the torso under the armpit (the lats) shares a little of the upper arm, fading out about a hand's width down, so a
  // raised arm stretches that skin up instead of folding it sharply at the armpit
  const LATS = GROUPS && Hh && BB.LeftArm && BB.RightArm && BB.Spine2 ? ['Left', 'Right'].map(S => { const A = BB[S + 'Arm'], cx = BB.Spine2.head[0], half = Math.abs(A.head[0] - cx);
    return { i: boneIdx.get(S + 'Arm'), sgn: Math.sign(A.head[0] - cx) || 1, cx, half, top: A.head[1] - 0.02 * Hh, len: 0.24 * Hh, z: A.head[2] }; }) : null;
  const lats = (v, w) => { for (const L of LATS) { const sx = (v.x - L.cx) * L.sgn; if (sx < 0.55 * L.half || v.y > L.top || v.y < L.top - L.len) continue;
    const down = (L.top - v.y) / L.len, f = 1 - down * down * (3 - 2 * down), side = Math.min(1, (sx - 0.55 * L.half) / (0.35 * L.half)), k = 0.5 * f * side * side * Math.max(0, 1 - Math.abs(v.z - L.z) / (0.12 * Hh)); if (k <= w[L.i]) continue;
    const rest = 1 - w[L.i]; if (rest <= 1e-6) continue; for (let j = 0; j < w.length; j++) if (j !== L.i) w[j] *= (1 - k) / rest; w[L.i] = k; } };
  const hinge = (v, w, near) => {   // the joint nearest to the point among those of its nearest bone
    let best = null, bd = Infinity; for (const h of HINGES) { if (h.p !== near && h.c !== near) continue; if (h.p === boneIdx.get('Hips') && near !== h.c && !(near === h.p && v.y < BB.Hips.tail[1])) continue; /* below the hips' top a point nearest to the hips also takes the hip hinge */ const dd = v.distanceTo(h.J); if (dd < bd) { bd = dd; best = h; } }
    if (!best) return; const T = w[best.p] + w[best.c]; if (T <= 0) return; const sd = v.clone().sub(best.J).dot(best.n), x = Math.max(0, Math.min(1, (sd + best.r) / (2 * best.r))), f = x * x * (3 - 2 * x);
    w[best.c] = T * f; w[best.p] = T * (1 - f); };
  for (const m of meshesOf(root)) {
    mi++; const g = m.geometry, pos = g.attributes.position, n = pos.count, M = new THREE.Matrix4().multiplyMatrices(toRoot, m.matrixWorld), v = new THREE.Vector3(), c = new THREE.Vector3();
    let W = new Array(n); const DMIN = new Float32Array(n); const ck = GROUPS ? JSON.stringify([rig.markers, rig.bones.length, rig.smooth, rig.smoothReach, rig.heat, rig.heatHold, rig.heatReach, rig.trunkSoft, FACEB && rig.bones.filter(b => b.face).map(b => [b.head, b.face]), mi, n, pos.getX(0), pos.getY(n >> 1), M.elements]) : null, hit = ck && WCACHE.get(ck);
    // a mesh may name the only bones it follows (glTF extras "spatula_bones", e.g. a separate arm or a face part): others are ignored
    const allow = Array.isArray(m.userData?.spatula_bones) ? rig.bones.map(b => m.userData.spatula_bones.includes(b.name)) : null, use = allow && allow.some(Boolean) ? allow : null;
    if (!hit) for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(M); let d = segs.map(([a, b], bi) => (use ? !use[bi] : FACE0[bi]) ? Infinity : new THREE.Line3(a, b).closestPointToPoint(v, true, c).distanceTo(v)); const dmin = Math.min(...d), eps = 0.01;
      // body regions: a point follows only its own limb (and where the limb joins the body), so an inner thigh never follows the
      // other leg and an arm resting on the side never follows the spine or the hips
      if (!use && GROUPS) { const gn = GROUPS[d.indexOf(dmin)], high = BANDS && gn === 'C' && v.y > BB.Neck.head[1]; d = d.map((x, bi) => okGroup(gn, GROUPS[bi], rig.bones[bi].name) && !(high && GROUPS[bi] !== 'C') ? x : Infinity); }   // above the neck: no arm
      if (!use && BANDS) { const d2 = d.map((x, bi) => BANDS[bi](v.y, v.x, x) ? x : Infinity); if (d2.some(x => x < Infinity)) d = d2; }
      // the jaw and chin (above the chin line, in front of the neck) follow the head alone: no squashed chin when the head nods
      if (!use && BANDS && BB.Head && v.y > BB.Neck.tail[1] - 0.025 * Hh && v.z > jawZ + 0.02 * Hh) d = d.map((x, bi) => /^(Head|HeadTop_End)$/.test(rig.bones[bi].name) ? x : Infinity);
      if (!use && SEE && !hit) { const dm0 = Math.min(...d), cand = d.map((x, bi) => x < Infinity && x <= dm0 * 2.2 + eps * 4 ? bi : -1).filter(bi => bi >= 0);
        if (cand.length > 1) { const p0 = v.clone(), seen = cand.filter(bi => GROUPS[bi] === 'C' || SEE(p0, new THREE.Line3(segs[bi][0], segs[bi][1]).closestPointToPoint(p0, true, new THREE.Vector3()))); if (seen.length) d = d.map((x, bi) => seen.includes(bi) ? x : Infinity); } }
      const dm = Math.min(...d), w = d.map(x => x === Infinity || x > dm * 2.2 + eps * 4 ? 0 : 1 / Math.pow(x + eps, 4)); DMIN[i] = dm; const s = w.reduce((p, q) => p + q, 0) || 1; W[i] = w.map(x => x / s);
      // a finger's skin follows only its own finger (and the hand): never the finger next to it, even where they touch
      if (!use && GROUPS) { const nb = rig.bones[d.indexOf(dm)]?.name, fm = nb && /^(.*Hand)(Thumb|Index|Middle|Ring|Pinky)\d$/.exec(nb);
        if (fm) { let t = 0; W[i] = W[i].map((x, j) => { const bn = rig.bones[j].name, f2 = /^(.*Hand)(Thumb|Index|Middle|Ring|Pinky)\d$/.exec(bn); const keep = !f2 || f2[2] === fm[2]; const y = keep ? x : 0; t += y; return y; }); if (t > 0) W[i] = W[i].map(x => x / t); } }
      if (!use && TRUNK) trunk(v, W[i]);
      if (!use && HINGES) hinge(v, W[i], d.indexOf(dm));
      if (!use && MIDLINE) midline(v, W[i]);
      if (!use && LATS && GROUPS[d.indexOf(dm)] === 'C') lats(v, W[i]); }
    // welded neighbours (vertices split at UV seams count as one) for smoothing
    const key = (i) => { v.fromBufferAttribute(pos, i); return v.x.toFixed(4) + ',' + v.y.toFixed(4) + ',' + v.z.toFixed(4); }, weld = new Map(), wid = new Int32Array(n);
    for (let i = 0; i < n; i++) { const k = key(i); if (!weld.has(k)) weld.set(k, weld.size); wid[i] = weld.get(k); }
    const nb = Array.from({ length: weld.size }, () => new Set()), idx = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
    for (let t = 0; t < idx.length; t += 3) { const a = wid[idx[t]], b = wid[idx[t + 1]], d2 = wid[idx[t + 2]]; nb[a].add(b).add(d2); nb[b].add(a).add(d2); nb[d2].add(a).add(b); }
    // optional reach (rig.smoothReach, model units): only neighbours that close blend, so a long edge (a low-poly arm's
    // single upper-arm segment) doesn't smear the elbow's weights along the whole limb
    if (rig.smoothReach > 0) { const wp = new Array(weld.size); for (let i = 0; i < n; i++) if (!wp[wid[i]]) wp[wid[i]] = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(M);
      for (let i = 0; i < nb.length; i++) for (const j of [...nb[i]]) if (wp[i].distanceTo(wp[j]) > rig.smoothReach) nb[i].delete(j); }
    let Wn = Array.from({ length: weld.size }, () => null); if (!hit) for (let i = 0; i < n; i++) Wn[wid[i]] ||= W[i];
    // bone heat (like Blender's automatic weights, after Baran & Popović): the weights spread over the skin like heat, held to the
    // rules above where the skin is close to its bone and free where it is far from every bone (armpits, the side of the chest,
    // the buttocks, a belly), so those places blend smoothly and widely instead of along a hard line. Solved on the welded mesh
    // (screened Laplace equation, edge weights 1/length², hold c/d² with d = distance to the nearest bone), finger bones as their hand.
    if (!hit && GROUPS && Hh && rig.heat !== false) {
      const NW = weld.size, B = rig.bones.length, TI = new Set((TRUNK || []).map(t => t.i)), T0 = TRUNK?.length ? TRUNK[TRUNK.length - 1].i : -1;
      // fingers solve as their hand, the spine bones as one trunk (their split by height is the rules', put back afterwards)
      const grp = rig.bones.map((b, bi) => { if (TI.has(bi)) return T0; const mm = /^(.*Hand)(Thumb|Index|Middle|Ring|Pinky)\d$/.exec(b.name); return mm && boneIdx.has(mm[1]) ? boneIdx.get(mm[1]) : bi; });
      const cols = [...new Set(grp)], colOf = grp.map(g => cols.indexOf(g)), C = cols.length, P0 = new Float32Array(NW * C), X = new Float32Array(NW * C), Hd = new Float32Array(NW), wp = new Array(NW), dW = new Float32Array(NW).fill(Infinity);
      for (let i = 0; i < n; i++) { const k = wid[i]; if (!wp[k]) wp[k] = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(M); dW[k] = Math.min(dW[k], DMIN[i]); }
      const hc = rig.heatHold ?? 1, dmin0 = 0.01 * Hh;
      for (let i = 0; i < NW; i++) { const ws = Wn[i]; for (let bi = 0; bi < B; bi++) if (ws[bi]) P0[i * C + colOf[bi]] += ws[bi]; const dd = Math.max(dmin0, Number.isFinite(dW[i]) ? dW[i] : dmin0); Hd[i] = hc / (dd * dd); }
      // the heat moves only near the rules' boundaries (where neighbouring skin goes to different bones: the armpit, the crotch, a
      // knee, the neck's base): elsewhere (the middle of the chest, a thigh) the skin keeps the rules' weights, so a chest does not
      // drift toward the collarbone or the arm. Free up to about a bone's distance from the boundary, held harder and harder away.
      { let el = 0, ec = 0; for (let i = 0; i < NW; i += 7) for (const j of nb[i]) { el += wp[i].distanceTo(wp[j]); ec++; } el = ec ? el / ec : 0.01 * Hh;
        const hop = new Int32Array(NW).fill(-1), Q = []; for (let i = 0; i < NW; i++) for (const j of nb[i]) { let df = 0; for (let c = 0; c < C; c++) df += Math.abs(P0[i * C + c] - P0[j * C + c]); if (df > 0.6) { hop[i] = 0; Q.push(i); break; } }
        for (let q = 0; q < Q.length; q++) { const i = Q[q]; for (const j of nb[i]) if (hop[j] < 0) { hop[j] = hop[i] + 1; Q.push(j); } }
        for (let i = 0; i < NW; i++) { const dd = Math.max(dmin0, Number.isFinite(dW[i]) ? dW[i] : dmin0), R = Math.max(0.03 * Hh, Math.min(0.055 * Hh, (rig.heatReach ?? 0.9) * dd)), g = hop[i] < 0 ? Infinity : hop[i] * el;
          Hd[i] = g >= R ? 1e9 : Hd[i] * (1 + 40 * (g / R) ** 2); } }
      X.set(P0); const off = new Int32Array(NW + 1), nbrs = [], aw = []; for (let i = 0; i < NW; i++) { off[i] = nbrs.length; for (const j of nb[i]) { const l2 = Math.max(wp[i].distanceToSquared(wp[j]), (0.002 * Hh) ** 2); nbrs.push(j); aw.push(1 / l2); } } off[NW] = nbrs.length;
      const NB = Int32Array.from(nbrs), AW = Float32Array.from(aw), acc = new Float32Array(C), om = 1.6, iters = rig.heatIters ?? 80;
      for (let it = 0; it < iters; it++) for (let i = 0; i < NW; i++) { let sa = Hd[i]; for (let c = 0; c < C; c++) acc[c] = Hd[i] * P0[i * C + c];
        for (let q = off[i]; q < off[i + 1]; q++) { const j = NB[q] * C, a = AW[q]; sa += a; for (let c = 0; c < C; c++) acc[c] += a * X[j + c]; }
        for (let c = 0; c < C; c++) { const o = X[i * C + c]; X[i * C + c] = Math.max(0, o + om * (acc[c] / sa - o)); } }
      // back to bones: a hand's share goes to the hand and its fingers as the rules had split it (to the hand where they had none)
      for (let i = 0; i < NW; i++) { const ws = Wn[i], out = new Array(B).fill(0), gs = new Float32Array(C); for (let bi = 0; bi < B; bi++) gs[colOf[bi]] += ws[bi];
        let tot = 0; for (let bi = 0; bi < B; bi++) { const c = colOf[bi], x = X[i * C + c]; if (!x) continue; out[bi] = gs[c] > 1e-6 ? x * ws[bi] / gs[c] : (grp[bi] === bi ? x : 0); tot += out[bi]; }
        if (T0 >= 0 && gs[colOf[T0]] <= 1e-6 && X[i * C + colOf[T0]] > 0) { const tw = new Array(B).fill(0); for (const t of TRUNK) tw[t.i] = 1; trunk(wp[i], tw); for (const t of TRUNK) { out[t.i] = X[i * C + colOf[T0]] * tw[t.i] / TRUNK.length * TRUNK.length / (TRUNK.reduce((q, u) => q + tw[u.i], 0) || 1); tot += out[t.i]; } tot -= X[i * C + colOf[T0]]; }
        Wn[i] = tot > 0 ? out.map(x => x / tot) : ws; } }
    // smoothing reaches about the same distance on any mesh: a dense mesh needs more passes than a light one for the same blend
    let passes = rig.smooth ?? 2; if (!hit && GROUPS && Hh && passes > 0) { let L = 0, cnt = 0; const wp0 = new THREE.Vector3(), wp1 = new THREE.Vector3(); for (let t = 0; t < idx.length && cnt < 4000; t += 3 * Math.max(1, Math.floor(idx.length / 12000))) { wp0.fromBufferAttribute(pos, idx[t]); wp1.fromBufferAttribute(pos, idx[t + 1]); L += wp0.distanceTo(wp1); cnt++; }
      const edgeLen = cnt ? L / cnt * M.getMaxScaleOnAxis() : 0, reach = passes * 0.008 * Hh; if (edgeLen > 0) passes = Math.max(passes, Math.min(40, Math.round((reach / edgeLen) ** 2))); }
    if (!hit) for (let it = 0; it < passes; it++) Wn = Wn.map((ws, i) => { const acc = ws.map(x => x * 2); let k = 2; for (const j of nb[i]) { Wn[j].forEach((x, bi) => acc[bi] += x); k++; } return acc.map(x => x / k); });
    // the shoulders turn the most of any joint (an arm raised overhead): their blend spreads much wider than elsewhere, so no point
    // sits halfway between a still chest and an arm turned 150° (linear skinning folds such points in towards the joint)
    if (rig.shoulderSmooth && !hit && GROUPS && Hh && BB.LeftArm && BB.RightArm) { const jp = ['LeftArm', 'RightArm'].map(nm => new THREE.Vector3(...BB[nm].head)), R = 0.16 * Hh, wpos = new Array(weld.size);
      for (let i = 0; i < n; i++) if (!wpos[wid[i]]) wpos[wid[i]] = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(M);
      const zone = []; for (let i = 0; i < weld.size; i++) { const dd = Math.min(...jp.map(j => wpos[i].distanceTo(j))); if (dd < R) zone.push([i, 1 - dd / R]); }
      for (let it = 0; it < passes * 3; it++) { const upd = zone.map(([i, f]) => { const acc = Wn[i].map(x => x * 2); let k = 2; for (const j of nb[i]) { Wn[j].forEach((x, bi) => acc[bi] += x); k++; } return [i, acc.map((x, bi) => Wn[i][bi] + (x / k - Wn[i][bi]) * f)]; }); for (const [i, w] of upd) Wn[i] = w; } }
    if (!hit && FACEB && !use) { const RIG = mouthPart(rig, pos, M), LOW = RIG === undefined ? lipSides(rig, pos, M, wid, nb, weld.size) : null, src = rig.bones.map(b => /^(Head|HeadTop_End)$/.test(b.name)), done = new Uint8Array(weld.size);
      for (let i = 0; i < n; i++) { const k = wid[i]; if (done[k]) continue; done[k] = 1; v.fromBufferAttribute(pos, i).applyMatrix4(M); const ws = Wn[k] = Wn[k].slice(), on = src.slice();
        for (const [bi, f, ord] of FACEB) { const a = RIG === undefined ? f(v, LOW?.get(k)) : ord === 0 ? RIG : 0; if (a > 0) { let t = 0; for (let j = 0; j < ws.length; j++) if (on[j]) { t += ws[j] * a; ws[j] *= 1 - a; } ws[bi] += t; } on[bi] = true; } } }
    let si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    if (hit) { si = hit.si.slice(); sw = hit.sw.slice(); } else for (let i = 0; i < n; i++) { const top = Wn[wid[i]].map((x, bi) => [bi, x]).sort((p, q) => q[1] - p[1]).slice(0, 4), s = top.reduce((p, q) => p + q[1], 0) || 1; top.forEach(([bi, x], k) => { si[i * 4 + k] = bi; sw[i * 4 + k] = x / s; }); }
    if (ck && !hit) { WCACHE.set(ck, { si: si.slice(), sw: sw.slice() }); if (WCACHE.size > 24) WCACHE.delete(WCACHE.keys().next().value); }
    // weights painted by hand (rig.paint[mesh number][vertex] = [[bone, weight] …]) replace the computed ones
    for (const [vi, row] of Object.entries(rig.paint?.[mi] || {})) { if (+vi >= n) continue; for (let k = 0; k < 4; k++) { si[vi * 4 + k] = 0; sw[vi * 4 + k] = 0; } row.filter(([b]) => boneIdx.has(b)).slice(0, 4).forEach(([b, w], k) => { si[vi * 4 + k] = boneIdx.get(b); sw[vi * 4 + k] = w; }); }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    // blend shapes (morph targets) keep their names and values: glTF names them on the mesh only, so they go on the geometry too (copies keep them)
    if (m.morphTargetDictionary) for (const [nm, k] of Object.entries(m.morphTargetDictionary)) for (const att of Object.values(g.morphAttributes || {})) if (att[k]) att[k].name = nm;
    const sk = new THREE.SkinnedMesh(g, m.material); sk.name = m.name; sk.position.copy(m.position); sk.quaternion.copy(m.quaternion); sk.scale.copy(m.scale); sk.userData = { ...m.userData, paintIdx: mi }; if (m.morphTargetInfluences && sk.morphTargetInfluences) sk.morphTargetInfluences.splice(0, Infinity, ...m.morphTargetInfluences);
    const par = m.parent; par.add(sk); par.remove(m); sk.updateMatrixWorld(true); sk.bind(skeleton, sk.matrixWorld);
  }
  root.updateMatrixWorld(true); inst.index = buildIndex(root); return inst;
}
/** weight colours of one bone on the skinned meshes (null = back to the normal materials) */
export function showWeights(inst, boneName, heat) {
  inst.root.traverse(m => { if (!m.isSkinnedMesh) return;
    if (!boneName) { if (m.userData.mat0) { m.material = m.userData.mat0; delete m.userData.mat0; } return; }
    const bi = m.skeleton.bones.findIndex(b => b.name === boneName), g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = si.count, col = new Float32Array(n * 3);
    // '*' = the whole skeleton: every bone its own colour, mixed by weight (where colours blend, bones share the skin)
    if (boneName === '*') { const pal = m.skeleton.bones.map((_, j) => new THREE.Color().setHSL((j * 0.618034) % 1, 0.75, 0.55));
      for (let i = 0; i < n; i++) { let r = 0, gg = 0, b = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k), c = pal[si.getComponent(i, k)]; if (w > 0 && c) { r += c.r * w; gg += c.g * w; b += c.b * w; } } col.set([r, gg, b], i * 3); } }
    else for (let i = 0; i < n; i++) { let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k); const [r, gg, b] = heat(w); col.set([r, gg, b], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); m.userData.mat0 ||= m.material; m.material = new THREE.MeshBasicMaterial({ vertexColors: true }); });
}
// ---------------------------------------------------------------- humanoid bone names (for retargeting and foot lock)
const WCACHE = new Map();   // computed auto-weights per mesh (the visibility test is not free), keyed by markers, mesh and settings
/** a grid of the surfaces' triangles (root space) and a test: does the straight line a → b cross no surface? */
function surfaceGrid(list, H) {
  const cell = H / 48, tris = [], grid = new Map(), K = (x, y, z) => x + ',' + y + ',' + z, v = new THREE.Vector3();
  for (const [m, M] of list) { const pos = m.geometry.attributes.position, idx = m.geometry.index ? m.geometry.index.array : null, n = idx ? idx.length : pos.count;
    for (let t = 0; t + 2 < n; t += 3) { const P = [0, 1, 2].map(k => v.fromBufferAttribute(pos, idx ? idx[t + k] : t + k).applyMatrix4(M).toArray()); const id = tris.length; tris.push(P);
      const lo = [0, 1, 2].map(a => Math.floor(Math.min(P[0][a], P[1][a], P[2][a]) / cell)), hi = [0, 1, 2].map(a => Math.floor(Math.max(P[0][a], P[1][a], P[2][a]) / cell));
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = K(x, y, z); (grid.get(k) || grid.set(k, []).get(k)).push(id); } } }
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), pv = new THREE.Vector3(), tv = new THREE.Vector3(), qv = new THREE.Vector3(), dir = new THREE.Vector3(), A = new THREE.Vector3();
  return (a, b) => { dir.subVectors(b, a); const L = dir.length(); if (L < 1e-6) return true; const tmin = Math.min(0.45, (0.004 * H) / L), steps = Math.ceil(L / (cell * 0.5)), seen = new Set();
    for (let s = 0; s <= steps; s++) { const p = a.clone().addScaledVector(dir, s / steps); for (const id of grid.get(K(Math.floor(p.x / cell), Math.floor(p.y / cell), Math.floor(p.z / cell))) || []) { if (seen.has(id)) continue; seen.add(id);
      const T = tris[id]; A.fromArray(T[0]); e1.fromArray(T[1]).sub(A); e2.fromArray(T[2]).sub(A); pv.crossVectors(dir, e2); const det = e1.dot(pv); if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det; tv.subVectors(a, A); const u = tv.dot(pv) * inv; if (u < 0 || u > 1) continue; qv.crossVectors(tv, e1); const w = dir.dot(qv) * inv; if (w < 0 || u + w > 1) continue;
      const t = e2.dot(qv) * inv; if (t > tmin && t < 1 - 1e-3) return false; } }
    return true; };
}
// body regions of an auto-rig (Mixamo names): LA / RA arms, LL / RL legs, C the core (hips, spine, neck, head)
const limbOf = (n) => { const m = /^(Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot|Toe)/.exec(n); return m ? (m[1][0] + (/Leg|Foot|Toe/.test(m[2]) ? 'L' : 'A')) : 'C'; };
const okGroup = (gn, gb, name) => gn === gb || (gn[1] === 'A' && /^Spine2$|^Neck$/.test(name)) || (gn[1] === 'L' && name === 'Hips') || (gn === 'C' && /^(Left|Right)(Shoulder|Arm|UpLeg)$/.test(name));
export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
// the main bones, then the fingers (three per finger, Mixamo names; parents always come before their children)
export const CANON = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
  ...['Left', 'Right'].flatMap(sd => FINGERS.flatMap(f => [1, 2, 3].map(k => `${sd}Hand${f}${k}`)))];
export const MAIN = CANON.slice(0, 22);
/** "LeftHandIndex1", "index_01_l", "LeftIndexProximal", "f_index.01.L", "thumb.02.R", "Left Thumb Distal", "Bip01 L Finger1" -> "LeftHandIndex1" (or null) */
function fingerCanon(raw) {
  let n = String(raw).split(':').pop().replace(/^mixamorig_?/i, '').replace(/^(def|org|j_|jnt_|bn_)[ _.-]?/i, ''); const low = n.toLowerCase();
  const fm = /(thumb|index|middle|ring|pinky|little)/.exec(low); if (!fm) { const b = /^bip0?1[ _]([lr])[ _]finger([0-4])(\d?)$/i.exec(n); if (!b) return null; const f = FINGERS[+b[2]], k = b[3] === '' ? 1 : +b[3] + 1; return k <= 3 ? `${b[1].toLowerCase() === 'l' ? 'Left' : 'Right'}Hand${f}${k}` : null; }
  let side = /(^|[^a-z])(left|l)([^a-z]|$)|^left|left/.test(low.replace(fm[1], '')) ? 'Left' : /(^|[^a-z])(right|r)([^a-z]|$)|^right|right/.test(low.replace(fm[1], '')) ? 'Right' : '';
  if (!side) { const e = /[ _.-]([lr])$/i.exec(n) || /^([lr])[ _.-]/i.exec(n); if (e) side = e[1].toLowerCase() === 'l' ? 'Left' : 'Right'; }
  if (!side) return null; const f = fm[1] === 'little' ? 'Pinky' : fm[1][0].toUpperCase() + fm[1].slice(1);
  let k = null; const word = /(metacarpal|proximal|intermediate|distal)/.exec(low);
  if (word) k = f === 'Thumb' ? { metacarpal: 1, proximal: 2, distal: 3 }[word[1]] ?? null : { proximal: 1, intermediate: 2, distal: 3 }[word[1]] ?? null;
  else { const d = /(\d+)(?!.*\d)/.exec(low.replace(/^.*?(thumb|index|middle|ring|pinky|little)/, '')); if (d) k = +d[1]; if (/meta/.test(low)) k = null; }
  return k >= 1 && k <= 3 ? `${side}Hand${f}${k}` : null;
}
const SYN = { hips: ['pelvis', 'root', 'hip'], spine: ['abdomen', 'spine0', 'spine01', 'torso'], spine1: ['chest', 'spine02', 'spine2x'], spine2: ['upperchest', 'spine03', 'spine3'], neck: ['neck1', 'neck01'], head: [],
  shoulder: ['clavicle', 'collar', 'collarbone'], arm: ['upperarm', 'uparm', 'shoulderjoint'], forearm: ['lowerarm', 'elbow', 'lowarm'], hand: ['wrist', 'palm'],
  upleg: ['thigh', 'upperleg', 'hipjoint'], leg: ['calf', 'shin', 'lowerleg', 'knee', 'lowleg'], foot: ['ankle'], toebase: ['toe', 'toes', 'ball', 'toe0', 'toe01'] };
/** "mixamorig:LeftForeArm", "forearm_l", "LowerArm.L", "Bip01 L Forearm" -> "LeftForeArm" (or null) */
export function canonical(raw) {
  const fc = fingerCanon(raw); if (fc) return fc;
  let n = String(raw).split(':').pop().replace(/^mixamorig_?/i, '').replace(/^(bip0?1|def|org|j_|jnt_|bn_)[ _.-]?/i, '');
  let side = '';
  const m = /^(left|right)[ _.-]?(.*)$/i.exec(n) || /^(l|r)[ _.](.*)$/i.exec(n); if (m) { side = m[1][0].toLowerCase() === 'l' ? 'Left' : 'Right'; n = m[2]; }
  else { const e = /^(.*?)[ _.-]?(left|right|l|r)$/i.exec(n); if (e && e[1]) { side = e[2][0].toLowerCase() === 'l' ? 'Left' : 'Right'; n = e[1]; } }
  const k = n.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [c, syn] of Object.entries(SYN)) if (k === c || syn.includes(k)) { const name = (side + ({ hips: 'Hips', spine: 'Spine', spine1: 'Spine1', spine2: 'Spine2', neck: 'Neck', head: 'Head', shoulder: 'Shoulder', arm: 'Arm', forearm: 'ForeArm', hand: 'Hand', upleg: 'UpLeg', leg: 'Leg', foot: 'Foot', toebase: 'ToeBase' })[c]);
    if (CANON.includes(name)) return name; }
  return null;
}
/** canonical name -> inner key of the bone in a model's node index */
export function humanoidMap(index) {
  const out = {}; if (!index) return out; for (const [k, e] of index) if (e.kind === 'bone') { const c = canonical(e.node?.name || e.label); if (c && !out[c]) out[c] = k; }
  // the names do not always say it (spine.001, spine_04, "root" above the pelvis, Chest / UpperChest…): the skeleton does.
  // Hips = the joint both legs hang from; the spine = the bones from there up to the joint the shoulders (or arms) hang from.
  const keyOf = new Map([...index].filter(([, e]) => e.kind === 'bone' && e.node).map(([k, e]) => [e.node, k])), nodeOf = (c) => out[c] && index.get(out[c])?.node;
  const up = (n) => { const a = []; for (let p = n?.parent; p && keyOf.has(p); p = p.parent) a.push(p); return a; }, lca = (a, b) => { const A = new Set([a, ...up(a)]); for (const p of [b, ...up(b)]) if (A.has(p)) return p; return null; };
  const legL = nodeOf('LeftUpLeg'), legR = nodeOf('RightUpLeg'), hips = legL && legR ? lca(legL.parent, legR.parent) : null; if (hips && keyOf.get(hips) !== out.Hips) out.Hips = keyOf.get(hips);
  const armL = nodeOf('LeftShoulder') || nodeOf('LeftArm'), armR = nodeOf('RightShoulder') || nodeOf('RightArm'), chest = armL && armR ? lca(armL.parent, armR.parent) : null;
  if (hips && chest && chest !== hips) { const chain = [chest, ...up(chest)]; const i = chain.indexOf(hips); if (i > 0) { const sp = chain.slice(0, i).reverse();   // from the hips up to the chest
      const pick = sp.length >= 3 ? [sp[0], sp[Math.floor((sp.length - 1) / 2)], sp[sp.length - 1]] : sp.length === 2 ? [sp[0], null, sp[1]] : [null, null, sp[0]];
      ['Spine', 'Spine1', 'Spine2'].forEach((c, j) => { const nd = pick[j]; if (nd) out[c] = keyOf.get(nd); else if (!sp.includes(nodeOf(c))) delete out[c]; });   // by structure: the chest is always Spine2
      if (!out.Neck) { const head = nodeOf('Head'); const nk = head && up(head).find(p => p.parent === chest); if (nk) out.Neck = keyOf.get(nk); } } }
  if (index.boneMap) for (const [c, k] of Object.entries(index.boneMap)) { if (k && index.has(k)) out[c] = k; else if (k === '') delete out[c]; }   // the bone map set by hand (Rigging ▸ Bone map…)
  return out;
}

// ---------------------------------------------------------------- posing an instance at a time of an animation (for baking)
/** put the instance's nodes in the pose of `anim` at `t` (rest + the node's own values + the tracks that move this model) */
export function poseAt(entry, anim, t) {
  const o = entry.o; for (const [k, e] of entry.inst.index) { if (!e.node) continue; const ov = o.nodes?.[k] || {}; e.node.position.fromArray(ov.position || e.rest.position); e.node.quaternion.fromArray(ov.quaternion || e.rest.quaternion); e.node.scale.fromArray(ov.scale || e.rest.scale); }
  if (anim) for (const tr of anim.tracks) { const pt = entry.rel ? relTrack(tr) : parseTrack(tr); if (!pt || (!entry.rel && pt.obj.id !== o.id) || !pt.inner) continue; const e = entry.inst.index.get(pt.inner); if (!e?.node) continue; const v = evalTrack(tr, t, anim.length, anim.loop); if (v === null) continue;
    if (pt.prop === 'position') e.node.position.fromArray(v); else if (pt.prop === 'quaternion') e.node.quaternion.fromArray(v); else if (pt.prop === 'scale') e.node.scale.fromArray(v); }
  entry.inst.root.updateMatrixWorld(true);
}
/** a track of an animation pack (path relative to the character: 'Armature/Skeleton3D:Hips') as poseAt needs it */
const relTrack = (tr) => { const prop = { position_3d: 'position', rotation_3d: 'quaternion', scale_3d: 'scale' }[tr.type]; return prop && tr.path !== '.' ? { inner: tr.path, prop } : null; };
function trackFor(anim, path, type) { let tr = anim.tracks.find(x => x.path === path && x.type === type); if (!tr) { tr = newTrack(type, path); anim.tracks.push(tr); } return tr; }
/**
 * Floor-safe clips: one constant height change for a whole clip, so its lowest point (feet, knees, hips or hands: a seated or
 * kneeling clip rests on them) sits where the character's feet stand at rest. Nothing floats or sinks into the floor, and every
 * other bone keeps its pose relative to the hips. Writes the Hips position track; returns the change (model units).
 */
export function groundClip(entry, anim, { fps = 15 } = {}) {
  const map = humanoidMap(entry.inst.index); if (!map.Hips) return 0; const node = (c) => map[c] && entry.inst.index.get(map[c])?.node;
  const parts = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftLeg', 'RightLeg', 'Hips', 'LeftHand', 'RightHand'].map(node).filter(Boolean), y = (n) => n.getWorldPosition(new THREE.Vector3()).y;
  const low = () => Math.min(...parts.map(y)); poseAt(entry, null, 0); const rest = Math.min(...['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'].map(node).filter(Boolean).map(y));
  let m = Infinity; for (const t of frameTimes(anim.length, fps)) { poseAt(entry, anim, t); m = Math.min(m, low()); } poseAt(entry, null, 0);
  const dy = rest - m; if (!isFinite(dy) || Math.abs(dy) < 1e-4) return 0;
  const hips = node('Hips'), o = hips.parent, a = o.worldToLocal(new THREE.Vector3(0, 0, 0)), b = o.worldToLocal(new THREE.Vector3(0, dy, 0)), d = b.sub(a);
  const path = objectPath(entry.o) + '/' + map.Hips; let tr = anim.tracks.find(x => x.type === 'position_3d' && x.path === path);
  if (!tr) { tr = newTrack('position_3d', path); setKey(tr, 0, hips.position.toArray()); anim.tracks.push(tr); }
  for (const k of tr.keys) k.v = k.v.map((v, i) => +(v + d.getComponent(i)).toFixed(5)); return dy;
}
const frameTimes = (L, fps) => { const n = Math.max(1, Math.round(L * fps)); return Array.from({ length: n + 1 }, (_, i) => +(i * L / n).toFixed(5)); };
// ---------------------------------------------------------------- limb IK (CCD in 3D)
/** rotate the chain (the bone's parents, `n` of them) so the bone's head reaches `target` (world). Changes the nodes' quaternions. */
export function solveIK3(bone, target, n = 2, iters = 30) {
  const chain = []; let c = bone.parent; while (c && c.isBone && chain.length < n) { chain.push(c); c = c.parent; }
  if (chain.length === 2 && twoBone(bone, chain[0], chain[1], target)) return chain;
  const eff = new THREE.Vector3(), jp = new THREE.Vector3(), q = new THREE.Quaternion(), pq = new THREE.Quaternion();
  for (let it = 0; it < iters; it++) {
    for (const j of chain) { bone.getWorldPosition(eff); j.getWorldPosition(jp); const a = eff.clone().sub(jp).normalize(), b = target.clone().sub(jp).normalize(); if (a.lengthSq() < 1e-9 || b.lengthSq() < 1e-9) continue;
      q.setFromUnitVectors(a, b); j.parent.getWorldQuaternion(pq); const jw = j.getWorldQuaternion(new THREE.Quaternion()); jw.premultiply(q); j.quaternion.copy(pq.invert().multiply(jw)); j.updateMatrixWorld(true); }
    bone.getWorldPosition(eff); if (eff.distanceTo(target) < 1e-4) break;
  }
  return chain;
}
/**
 * Two-bone IK (an arm or a leg) with a pole, so a limb bends like a limb: knees forward, elbows backward (humanoid names),
 * otherwise the way the joint already bends. The reach is clamped (never fully straight, never folded into itself), so the
 * mesh does not snap or flip. Returns false when the chain is degenerate (the CCD solver then takes over).
 */
function twoBone(end, mid, top, target) {
  const A = top.getWorldPosition(new THREE.Vector3()), B = mid.getWorldPosition(new THREE.Vector3()), C = end.getWorldPosition(new THREE.Vector3());
  const l1 = A.distanceTo(B), l2 = B.distanceTo(C); if (l1 < 1e-6 || l2 < 1e-6) return false;
  const T = target.clone(), d0 = T.distanceTo(A), d = Math.min(Math.max(d0, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.999), dir = T.clone().sub(A).normalize(); if (d0 < 1e-6) return false;
  // the pole: where the middle joint should point
  let root = top.parent; while (root?.isBone) root = root.parent; const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(root ? root.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion());
  const nm = mid.name.toLowerCase(); let pole = /(^|[^a-z])leg$|knee|shin|calf/.test(nm) && !/upleg|thigh/.test(nm) ? fwd.clone() : /forearm|elbow|lowerarm/.test(nm) ? fwd.clone().negate().add(new THREE.Vector3(0, -0.3, 0)) : null;
  if (!pole) { const ac = C.clone().sub(A).normalize(); pole = B.clone().sub(A); pole.sub(ac.multiplyScalar(pole.dot(ac))); if (pole.lengthSq() < 1e-8) pole = fwd.clone(); }
  const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))); if (perp.lengthSq() < 1e-8) return false; perp.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), B2 = A.clone().add(dir.clone().multiplyScalar(a)).add(perp.multiplyScalar(h)), C2 = A.clone().add(dir.clone().multiplyScalar(d));
  const turn = (j, from, to) => { const q = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize()), pq = j.parent.getWorldQuaternion(new THREE.Quaternion()), jw = j.getWorldQuaternion(new THREE.Quaternion()).premultiply(q); j.quaternion.copy(pq.invert().multiply(jw)); j.updateMatrixWorld(true); };
  turn(top, B.clone().sub(A), B2.clone().sub(A));
  const Bn = mid.getWorldPosition(new THREE.Vector3()), Cn = end.getWorldPosition(new THREE.Vector3()); turn(mid, Cn.sub(Bn), C2.sub(Bn));
  return true;
}
// ---------------------------------------------------------------- Floor Snapping / Foot Lock (baked into keys)
/**
 * For each frame: lift or lower the Hips so the lowest foot touches Y = 0 (floor snap), and while a foot is planted
 * (near the floor and hardly moving) keep it exactly where it landed with leg IK (foot lock, no sliding). Bakes keys on the
 * current animation: Hips position, UpLeg/Leg rotations.
 */
/**
 * Arm space (Mixamo's Character Arm-Space): turn both upper arms away from the body (deg > 0) or towards it, over the whole clip.
 * The turn is about the character's forward axis, written in each upper arm's parent space, so it works for any skeleton's rest frames.
 */
export function armSpace(entry, anim, deg) {
  const map = humanoidMap(entry.inst.index); poseAt(entry, null, 0); const rootQ = entry.inst.root.getWorldQuaternion(new THREE.Quaternion());
  for (const [c, sgn] of [['LeftArm', 1], ['RightArm', -1]]) { const k = map[c]; if (!k) continue; const n = entry.inst.index.get(k).node, pq = n.parent.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rootQ).applyQuaternion(pq.clone().invert()).normalize(), turn = new THREE.Quaternion().setFromAxisAngle(fwd, sgn * deg * Math.PI / 180);
    const tr = anim.tracks.find(t => t.type === 'rotation_3d' && t.path.endsWith(':' + k.split(':').pop())) || anim.tracks.find(t => t.type === 'rotation_3d' && resolvePathEnds(t.path, n.name));
    if (tr) for (const key of tr.keys) key.v = turn.clone().multiply(new THREE.Quaternion(...key.v)).normalize().toArray().map(x => +x.toFixed(6)); }
}
const resolvePathEnds = (p, name) => p.split(/[:/]/).pop() === name;
export function floorLock(entry, anim, { fps = 30, snap = true, lock = true, height = 0.06, speed = 0.6 } = {}) {
  const map = humanoidMap(entry.inst.index), need = ['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
  const miss = need.filter(k => !map[k]); if (miss.length) throw new Error('these bones were not found: ' + miss.join(', '));
  const N = (k) => entry.inst.index.get(map[k]).node, base = objectPath(entry.o) + '/', root = entry.inst.root, T = frameTimes(anim.length, fps);
  const box = new THREE.Box3().setFromObject(root), H = Math.max(0.1, box.max.y - box.min.y), toRoot = () => new THREE.Matrix4().copy(root.matrixWorld).invert();
  const footPt = (s) => { const f = N(s + 'Foot'), p = f.getWorldPosition(new THREE.Vector3()); const toe = map[s + 'ToeBase'] && N(s + 'ToeBase').getWorldPosition(new THREE.Vector3()); return toe && toe.y < p.y ? [p, toe] : [p, p]; };
  // pass 1: floor offset per frame and foot positions after the offset
  const frames = T.map(t => { poseAt(entry, anim, t); const L = footPt('Left'), R = footPt('Right'), low = Math.min(L[0].y, L[1].y, R[0].y, R[1].y), groundY = root.getWorldPosition(new THREE.Vector3()).y;
    const off = snap ? groundY - low : 0; return { t, off, L: L[0].clone().setY(L[0].y + off), R: R[0].clone().setY(R[0].y + off), lowL: Math.min(L[0].y, L[1].y) + off - groundY, lowR: Math.min(R[0].y, R[1].y) + off - groundY }; });
  // pass 2: contact phases -> locked positions
  for (const s of ['L', 'R']) { let lockAt = null; frames.forEach((f, i) => { const prev = frames[i - 1]; const v = prev ? f[s].clone().setY(0).distanceTo(prev[s].clone().setY(0)) * fps : 0; const planted = lock && f['low' + s] < height * H && v < speed * H;
    if (planted) { lockAt ||= f[s].clone(); f['lock' + s] = lockAt; } else lockAt = null; }); }
  const hipsT = trackFor(anim, base + map.Hips, 'position_3d'); const tracks = {}; for (const k of ['LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg']) tracks[k] = trackFor(anim, base + map[k], 'rotation_3d');
  let locked = 0;
  for (const f of frames) {
    poseAt(entry, anim, f.t); const hips = N('Hips'), hw = hips.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, f.off, 0)); hips.position.copy(hw.applyMatrix4(new THREE.Matrix4().copy(hips.parent.matrixWorld).invert())); root.updateMatrixWorld(true);
    for (const [s, S] of [['L', 'Left'], ['R', 'Right']]) if (f['lock' + s]) { solveIK3(N(S + 'Foot'), f['lock' + s], 2); locked++; }
    setKey(hipsT, f.t, hips.position.toArray()); for (const k of Object.keys(tracks)) setKey(tracks[k], f.t, N(k).quaternion.toArray());
  }
  for (const tr of [hipsT, ...Object.values(tracks)]) optimizeTrack(tr, 1e-5); void toRoot;
  return { frames: frames.length, locked };
}
// ---------------------------------------------------------------- retargeting (source skeleton animation -> target skeleton)
/**
 * Bake `srcAnim` (animating the source model) onto the target model, bone by bone through the humanoid map.
 * Each target bone follows the source bone's world rotation change, corrected for the difference between the two rest poses
 * (so a T-pose Mixamo animation drives an A-pose character properly). The Hips travel is scaled by the hips heights.
 */
const LIMB = /^(Left|Right)(Arm|ForeArm|UpLeg|Leg|Hand|Hand(Thumb|Index|Middle|Ring|Pinky)[12])$/;
export function retarget(src, tgt, srcAnim, { map, name, fps = 30, inPlace = false } = {}) {
  map ||= Object.fromEntries(CANON.map(c => [c, [humanoidMap(src.inst.index)[c], humanoidMap(tgt.inst.index)[c]]]).filter(([, [a, b]]) => a && b));
  const S = (c) => src.inst.index.get(map[c][0]).node, Tn = (c) => tgt.inst.index.get(map[c][1]).node;
  const order = CANON.filter(c => map[c]); if (!order.includes('Hips')) throw new Error('both skeletons need hips to retarget');
  poseAt(src, null, 0); poseAt(tgt, null, 0);
  const wq0 = (n) => n.getWorldQuaternion(new THREE.Quaternion()), wp0 = (n) => n.getWorldPosition(new THREE.Vector3());
  // the two characters may face different ways in the world: the source is turned (about the vertical) to face like the target,
  // so "forward" stays forward (otherwise arms swing backwards and knees bend the wrong way). Facing = (left - right) x up.
  const facing = (N) => { const pair = [['LeftUpLeg', 'RightUpLeg'], ['LeftArm', 'RightArm'], ['LeftShoulder', 'RightShoulder']].find(([l, r]) => map[l] && map[r]); if (!pair) return null;
    const f = wp0(N(pair[0])).sub(wp0(N(pair[1]))).cross(new THREE.Vector3(0, 1, 0)); f.y = 0; return f.lengthSq() > 1e-10 ? f.normalize() : null; };
  const fs = facing(S), ft = facing(Tn), F = fs && ft ? new THREE.Quaternion().setFromUnitVectors(fs, ft) : new THREE.Quaternion();
  const isSrc = new Set(order.map(c => S(c))), wq = (n) => isSrc.has(n) ? F.clone().multiply(wq0(n)) : wq0(n), wp = (n) => isSrc.has(n) ? wp0(n).applyQuaternion(F) : wp0(n);
  // rest data: world rotations, and the alignment of each source bone's direction onto the target's
  const childOf = (c) => { const f = /^(.*Hand(?:Thumb|Index|Middle|Ring|Pinky))([12])$/.exec(c); if (f) return f[1] + (+f[2] + 1);   // finger joint -> the next one
    if (/^(Left|Right)Hand$/.test(c)) return c + 'Middle1';   // the hand points at the middle knuckle (when both have fingers)
    return ({ Hips: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head', LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand',
    LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase', RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase' })[c]; };
  // a hand with fingers on both sides copies the whole orientation (where it points and how the palm is turned): the frame of the
  // wrist -> middle knuckle line and the line across the knuckles (pinky -> index)
  const handFrame = (N, sd) => { const d = wp(N(sd + 'HandMiddle1')).sub(wp(N(sd + 'Hand'))).normalize(), a = wp(N(sd + 'HandIndex1')).sub(wp(N(sd + 'HandPinky1'))); a.sub(d.clone().multiplyScalar(a.dot(d))).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(d, a, new THREE.Vector3().crossVectors(d, a))); };
  const rest = {}; for (const c of order) { const ch = childOf(c); let align = new THREE.Quaternion();
    const sd = /^(Left|Right)Hand$/.exec(c)?.[1];
    if (sd && ['Middle1', 'Index1', 'Pinky1'].every(f => map[sd + 'Hand' + f])) align.copy(handFrame(Tn, sd)).multiply(handFrame(S, sd).invert());
    else if (ch && map[ch]) { const ds = wp(S(ch)).sub(wp(S(c))).normalize(), dt = wp(Tn(ch)).sub(wp(Tn(c))).normalize(); if (ds.lengthSq() > 0 && dt.lengthSq() > 0 && LIMB.test(c)) align.setFromUnitVectors(ds, dt); }   // limbs copy where they point (A-pose vs T-pose); the body keeps its own posture and takes the motion
    rest[c] = { s: wq(S(c)), t: wq(Tn(c)), align, tParentW: Tn(c).parent.getWorldQuaternion(new THREE.Quaternion()) }; }
  for (const c of order) if ((!childOf(c) || !map[childOf(c)]) && !(/Hand$/.test(c) && ['Middle1', 'Index1', 'Pinky1'].every(f => map[c + f]))) { const fp = /^(.*Hand(?:Thumb|Index|Middle|Ring|Pinky))3$/.exec(c);
    const p = fp ? [c, fp[1] + '2'] : Object.entries({ LeftHand: 'LeftForeArm', RightHand: 'RightForeArm', Head: 'Neck', LeftToeBase: 'LeftFoot', RightToeBase: 'RightFoot' }).find(([k]) => k === c); if (p && rest[p[1]]) rest[c].align = rest[p[1]].align.clone(); }
  const sH = wp(S('Hips')), tH = wp(Tn('Hips')), sGround = src.inst.root.getWorldPosition(new THREE.Vector3()).y, tGround = tgt.inst.root.getWorldPosition(new THREE.Vector3()).y;
  const ratio = Math.max(1e-3, tH.y - tGround) / Math.max(1e-3, sH.y - sGround);
  // spine bones of the target between the hips and the chest: their share of the bend (by the height of each bone's start)
  const chestC = ['Spine2', 'Spine1'].find(c => map[c]), spineF = {};
  if (chestC) { const y0 = wp(Tn('Hips')).y, y1 = wp(Tn(chestC)).y; for (const c of ['Spine', 'Spine1', 'Spine2']) if (map[c] && c !== chestC && CANON.indexOf(c) < CANON.indexOf(chestC)) spineF[c] = y1 - y0 > 1e-6 ? Math.max(0, Math.min(1, (wp(Tn(c)).y - y0) / (y1 - y0))) : 0.5; spineF[chestC] = 1; }
  const out = newAnimation(name || srcAnim.name, { length: srcAnim.length, loop: srcAnim.loop, step: 1 / fps }); const base = objectPath(tgt.o) + '/';
  const rotT = Object.fromEntries(order.map(c => [c, newTrack('rotation_3d', base + map[c][1])])), posT = newTrack('position_3d', base + map.Hips[1]);
  for (const t of frameTimes(srcAnim.length, fps)) {
    poseAt(src, srcAnim, t); poseAt(tgt, null, 0);
    const delta = wp(S('Hips')).sub(sH).multiplyScalar(ratio); if (inPlace) { delta.x = 0; delta.z = 0; }
    const hipsNode = Tn('Hips'); setKey(posT, t, tH.clone().add(delta).applyMatrix4(new THREE.Matrix4().copy(hipsNode.parent.matrixWorld).invert()).toArray());
    // the back bends as one smooth curve: the hips and the chest keep the source's orientation exactly, the spine bones between
    // them share the turn by height. Libraries often put the whole bend (and some twist) into one chest bone; on a character whose
    // chest bone is short that one joint would kink or screw the torso.
    const dHips = wq(S('Hips')).multiply(rest.Hips.s.clone().invert()), dChest = chestC ? wq(S(chestC)).multiply(rest[chestC].s.clone().invert()) : null;
    for (const c of order) {    // parents come first in CANON, so each parent is already posed
      // the source bone's world rotation change from its rest, applied to the target's rest (with the rest-pose alignment)
      const w = dChest && spineF[c] != null ? dHips.clone().slerp(dChest, spineF[c]).multiply(rest[c].t)
        : wq(S(c)).multiply(rest[c].s.clone().invert()).multiply(rest[c].align.clone().invert()).multiply(rest[c].t);
      const n = Tn(c), local = n.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(w).normalize(); n.quaternion.copy(local); n.updateMatrixWorld(true); setKey(rotT[c], t, local.toArray());
    }
  }
  out.tracks = [posT, ...Object.values(rotT)]; for (const tr of out.tracks) optimizeTrack(tr, 1e-6); poseAt(src, null, 0); poseAt(tgt, null, 0);
  return out;
}

// ---------------------------------------------------------------- a skeleton that came with the file (o.skel)
// { rest: { boneKey: { position, quaternion, scale } } }: the rest pose chosen in Spatula (the pose shown when it was set, or the
// bind pose the mesh was modelled in); the skins are bound again to it, so Rest view, retargeting, packs and every export use it.
// { removed: true }: the skeleton is taken away and the meshes keep the rest pose as plain meshes, ready for Auto-rig.
const _m = new THREE.Matrix4(), _mm = new THREE.Matrix4(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();
/** the skinned meshes' positions and normals baked in the pose the bones are in now (new geometry, the cached one untouched) */
function bakeSkin(m) {
  const g = m.geometry.clone(), pos = g.attributes.position, nor = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, sk = m.skeleton;
  sk.update(); const bm = sk.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, sk.boneInverses[i]));
  for (let i = 0; i < pos.count; i++) { _m.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (!w) continue; const e = bm[si.getComponent(i, k)].elements, d = _m.elements; for (let j = 0; j < 16; j++) d[j] += e[j] * w; }
    _mm.multiplyMatrices(m.bindMatrixInverse, _m).multiply(m.bindMatrix); _v.fromBufferAttribute(pos, i).applyMatrix4(_mm); pos.setXYZ(i, _v.x, _v.y, _v.z);
    if (nor) { _nm.getNormalMatrix(_mm); _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize(); nor.setXYZ(i, _n.x, _n.y, _n.z); } }
  pos.needsUpdate = true; if (nor) nor.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}
const skinned = (inst) => { const out = []; inst.root.traverse(n => { if (n.isSkinnedMesh) out.push(n); }); return out; };
/** the bones' local poses as the meshes were bound (modelled): usually the T- or A-pose of the file */
export function bindPose(inst) {
  inst.root.updateMatrixWorld(true); const world = new Map();
  for (const m of skinned(inst)) m.skeleton.bones.forEach((b, i) => { if (!world.has(b)) world.set(b, m.skeleton.boneInverses[i].clone().invert()); });   // at bind: bone world × its inverse = identity
  // some files carry no usable bind data (every inverse the identity: all bones at one point): no bind pose to go back to
  const pts = [...world.values()].map(m => new THREE.Vector3().setFromMatrixPosition(m)); if (pts.length > 2 && pts.every(p => p.distanceTo(pts[0]) < 1e-5)) return null;
  const out = {};
  for (const [k, e] of inst.index) { if (e.kind !== 'bone' || !world.has(e.node)) continue; const p = e.node.parent, pw = p && world.has(p) ? world.get(p) : p ? p.matrixWorld : new THREE.Matrix4();
    const l = new THREE.Matrix4().copy(pw).invert().multiply(world.get(e.node)), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(); l.decompose(P, Q, S);
    out[k] = { position: P.toArray().map(v => +v.toFixed(6)), quaternion: Q.toArray().map(v => +v.toFixed(6)), scale: S.toArray().map(v => +v.toFixed(6)) }; }
  return out;
}
/** apply o.skel to a fresh instance of an imported model (no Spatula rig): its chosen rest pose, or no skeleton at all */
export function prepareImported(inst, o) {
  // removed: always first, so a model rigged again in Spatula (o.rig3d) never keeps the file's old bones beside the new ones;
  // a chosen rest pose only matters while the file's own skeleton is the one in use
  const s = o?.skel; if (!s || (!s.removed && o.rig3d?.bones?.length)) return inst; const ms = skinned(inst); if (!ms.length) return inst;
  if (s.rest) for (const [k, v] of Object.entries(s.rest)) { const e = inst.index.get(k); if (e?.kind !== 'bone') continue; e.node.position.fromArray(v.position); e.node.quaternion.fromArray(v.quaternion); e.node.scale.fromArray(v.scale); e.rest = JSON.parse(JSON.stringify(v)); }
  inst.root.updateMatrixWorld(true);
  if (s.removed) { for (const m of ms) { const plain = new THREE.Mesh(bakeSkin(m), m.material); plain.name = m.name; plain.userData = { ...m.userData }; plain.morphTargetInfluences = m.morphTargetInfluences; plain.morphTargetDictionary = m.morphTargetDictionary;
      plain.geometry.deleteAttribute('skinIndex'); plain.geometry.deleteAttribute('skinWeight'); plain.position.copy(m.position); plain.quaternion.copy(m.quaternion); plain.scale.copy(m.scale);   /* the baked vertices are in the mesh's own space: it keeps its place and size (a 0.01 armature stays 0.01) */
      m.parent.add(plain); m.removeFromParent(); }
    const bones = []; inst.root.traverse(n => { if (n.isBone) bones.push(n); }); for (const b of bones) { if (b.parent?.isBone) continue; const keep = b.children.filter(c => !c.isBone); for (const c of keep) b.parent.attach(c); b.removeFromParent(); }
    inst.index = buildIndex(inst.root); return inst; }
  if (s.rest) { for (const m of ms) { const g = bakeSkin(m); m.geometry = g; } const done = new Set(); for (const m of ms) { if (!done.has(m.skeleton)) { m.skeleton.calculateInverses(); done.add(m.skeleton); } m.bind(m.skeleton, m.matrixWorld.clone().premultiply(new THREE.Matrix4().copy(inst.root.matrixWorld).invert())); } }
  return inst;
}
