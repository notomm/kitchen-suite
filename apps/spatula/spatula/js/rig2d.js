// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// 2D rigging: Blender-style bones driving an After Effects Puppet Warp-style mesh.
// A single picture is triangulated into a mesh (only where it has pixels), you draw bones straight on it,
// weights are bound automatically and smoothed, and moving or rotating a bone bends the picture in real time.
// It maps 1:1 to Godot: Polygon2D (polygon, uv, polygons, bone weights) + Skeleton2D + Bone2D nodes, so bone tracks are
// ordinary property tracks: "Arm/Skeleton2D/Upper:rotation". No DOM except the overlay drawing at the end.
//
// o.rig = { mesh: { cell, expand, w, h, verts:[x,y,…] (picture pixels, Y down), tris:[i,j,k,…], ver },
//           bones: [{ id, name, parent, position:[x,y], rotation, scale:[1,1], length, connected }],   // rest pose, Godot Bone2D
//           weights: [[boneIndex, weight, …] per vertex], smooth, auto }
// Skeleton space = the sprite node's own space in Godot coordinates (pixels, Y down, origin = the node).
import { newId } from './core/anim.js';

// ---------------------------------------------------------------- 2D affine matrices [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
export const M2 = {
  trs: (p, r, s = [1, 1]) => { const c = Math.cos(r), n = Math.sin(r); return [c * s[0], n * s[0], -n * s[1], c * s[1], p[0], p[1]]; },
  mul: (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]],
  inv: (A) => { const det = A[0] * A[3] - A[1] * A[2] || 1e-9, a = A[3] / det, b = -A[1] / det, c = -A[2] / det, d = A[0] / det; return [a, b, c, d, -(a * A[4] + c * A[5]), -(b * A[4] + d * A[5])]; },
  pt: (A, x, y) => [A[0] * x + A[2] * y + A[4], A[1] * x + A[3] * y + A[5]],
  angle: (A) => Math.atan2(A[1], A[0]),
};
export const SKEL = 'Skeleton2D';
export const hasMesh = (o) => !!o?.rig?.mesh?.verts?.length;
export const bonesOf = (o) => o?.rig?.bones || [];
/** inner path of a bone: Skeleton2D/Upper/Lower (Godot's node path of the Bone2D) */
export function bonePath(rig, b) { const names = []; let c = b; while (c) { names.unshift(c.name); c = c.parent ? rig.bones.find(x => x.id === c.parent) : null; } return SKEL + '/' + names.join('/'); }
export const boneByPath = (rig, key) => rig?.bones.find(b => bonePath(rig, b) === key) || null;
export function uniqueBoneName(rig, n = 'Bone') { n = String(n).replace(/[/:@%".]/g, '_') || 'Bone'; if (!rig.bones.some(b => b.name === n)) return n; const base = n.replace(/\d+$/, ''); let i = 2; while (rig.bones.some(b => b.name === base + i)) i++; return base + i; }

/** index entries for the Scene panel, the Inspector and the tracks (the same shape as a model's node index) */
export function rigIndex(rig) {
  const idx = new Map(); idx.byNode = new Map(); if (!rig?.bones?.length) return idx;
  idx.set(SKEL, { node: null, kind: 'skeleton', label: SKEL, parent: null, depth: 0, rest: null });
  const depth = (b) => { let d = 1, c = b; while (c.parent) { d++; c = rig.bones.find(x => x.id === c.parent); if (!c) break; } return d; };
  for (const b of rig.bones) { const p = b.parent ? rig.bones.find(x => x.id === b.parent) : null;
    idx.set(bonePath(rig, b), { node: null, kind: 'bone2d', label: b.name, parent: p ? bonePath(rig, p) : SKEL, depth: depth(b), boneId: b.id, rest: { position: b.position.slice(), rotation: b.rotation, scale: (b.scale || [1, 1]).slice() } }); }
  return idx;
}
/** world (skeleton space) matrices of every bone; pose(b) -> {position, rotation, scale} (the rest pose when omitted) */
export function worldMats(rig, pose) {
  const W = new Map(); const get = (b) => { if (W.has(b.id)) return W.get(b.id); const p = pose ? pose(b) : b;
    const L = M2.trs(p.position || b.position, p.rotation ?? b.rotation, p.scale || b.scale || [1, 1]); const par = b.parent && rig.bones.find(x => x.id === b.parent);
    const m = par ? M2.mul(get(par), L) : L; W.set(b.id, m); return m; };
  rig.bones.forEach(get); return W;
}
/** picture pixel -> skeleton space (where the sprite draws it: centered and offset like a Sprite2D) */
export function imageToSkel(o, w, h) { const off = o.props.offset || [0, 0], c = o.props.centered !== false; return [(c ? -w / 2 : 0) + off[0], (c ? -h / 2 : 0) + off[1]]; }

// ---------------------------------------------------------------- the mesh (After Effects' puppet mesh)
/** triangulate where the picture has pixels: a grid of `cell` px over the alpha, grown by `expand` px */
export function triangulate(data, w, h, cell = 0, expand = 2) {
  cell = Math.max(3, Math.round(cell || Math.max(6, Math.min(32, Math.max(w, h) / 22))));
  const A = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) A[i] = data[i * 4 + 3] > 8 ? 1 : 0;
  // grow the mask so soft edges stay inside the mesh
  let M = A; for (let k = 0; k < expand; k++) { const N = M.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!M[y * w + x] && ((x > 0 && M[y * w + x - 1]) || (x < w - 1 && M[y * w + x + 1]) || (y > 0 && M[(y - 1) * w + x]) || (y < h - 1 && M[(y + 1) * w + x]))) N[y * w + x] = 1; M = N; }
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), used = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (M[y * w + x]) used[Math.floor(y / cell) * gw + Math.floor(x / cell)] = 1;
  const vid = new Map(), verts = [], tris = [];
  const V = (gx, gy) => { const k = gy * (gw + 1) + gx; if (!vid.has(k)) { vid.set(k, verts.length / 2); verts.push(Math.min(w, gx * cell), Math.min(h, gy * cell)); } return vid.get(k); };
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { if (!used[gy * gw + gx]) continue;
    const a = V(gx, gy), b = V(gx + 1, gy), c = V(gx + 1, gy + 1), d = V(gx, gy + 1);
    if ((gx + gy) % 2) tris.push(a, b, c, a, c, d); else tris.push(a, b, d, b, c, d); }     // alternating diagonals bend evenly
  return { cell, expand, w, h, verts, tris };
}
/** automatic weights: each bone pulls the vertices near it (inverse distance to the bone's segment), then smoothed over the mesh */
export function bindWeights(o) {
  const rig = o.rig, m = rig.mesh; if (!m) return; const n = m.verts.length / 2; const B = rig.bones;
  if (!B.length) { rig.weights = []; return; }
  const W = worldMats(rig), [ox, oy] = imageToSkel(o, m.w, m.h);
  const seg = B.map(b => { const M = W.get(b.id); return [M2.pt(M, 0, 0), M2.pt(M, b.length || 1, 0)]; });
  const eps = Math.max(2, (m.cell || 8) * 0.5);
  let w = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = m.verts[i * 2] + ox, y = m.verts[i * 2 + 1] + oy; const ws = seg.map(([a, c]) => { const dx = c[0] - a[0], dy = c[1] - a[1], L = dx * dx + dy * dy || 1; const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)); const d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); return 1 / Math.pow(d + eps, 4); });
    const s = ws.reduce((p, q) => p + q, 0) || 1; w[i] = ws.map(v => v / s);
  }
  // smoothing over mesh neighbours: elbows bend like rubber instead of folding
  const nb = Array.from({ length: n }, () => new Set()); for (let t = 0; t < m.tris.length; t += 3) { const [a, b, c] = [m.tris[t], m.tris[t + 1], m.tris[t + 2]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  for (let it = 0; it < (rig.smooth ?? 3); it++) w = w.map((ws, i) => { const acc = ws.map(v => v * 2); let k = 2; for (const j of nb[i]) { w[j].forEach((v, bi) => acc[bi] += v); k++; } return acc.map(v => v / k); });
  // keep the 4 strongest bones per vertex (Godot and game engines skin with 4)
  rig.weights = w.map(ws => { const top = ws.map((v, bi) => [bi, v]).sort((p, q) => q[1] - p[1]).slice(0, 4).filter(p => p[1] > 1e-3); const s = top.reduce((p, q) => p + q[1], 0) || 1; return top.flatMap(([bi, v]) => [bi, +(v / s).toFixed(4)]); });
}
/** make (or remake) the puppet mesh of a sprite from its picture */
export function makePuppet(o, img, cell, expand) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  const t = triangulate(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, cell ?? o.rig?.mesh?.cell, expand ?? o.rig?.mesh?.expand ?? 2);
  o.rig ||= { bones: [], weights: [], smooth: 3, auto: true }; o.rig.mesh = { ...t, ver: (o.rig.mesh?.ver || 0) + 1 }; bindWeights(o); return o.rig.mesh;
}
/** skinned vertex positions in skeleton space (Godot coords) for the current pose */
export function skin(o, pose) {
  const rig = o.rig, m = rig.mesh, n = m.verts.length / 2, out = new Float32Array(n * 2), [ox, oy] = imageToSkel(o, m.w, m.h);
  if (!rig.bones.length || !rig.weights?.length) { for (let i = 0; i < n; i++) { out[i * 2] = m.verts[i * 2] + ox; out[i * 2 + 1] = m.verts[i * 2 + 1] + oy; } return out; }
  const R = worldMats(rig), P = worldMats(rig, pose); const S = rig.bones.map(b => M2.mul(P.get(b.id), M2.inv(R.get(b.id))));
  for (let i = 0; i < n; i++) { const x = m.verts[i * 2] + ox, y = m.verts[i * 2 + 1] + oy, ws = rig.weights[i] || []; let sx = 0, sy = 0, tw = 0;
    for (let k = 0; k < ws.length; k += 2) { const M = S[ws[k]]; if (!M) continue; const w = ws[k + 1]; sx += (M[0] * x + M[2] * y + M[4]) * w; sy += (M[1] * x + M[3] * y + M[5]) * w; tw += w; }
    if (tw < 1e-6) { out[i * 2] = x; out[i * 2 + 1] = y; } else { out[i * 2] = sx / tw; out[i * 2 + 1] = sy / tw; } }
  return out;
}

// ---------------------------------------------------------------- bones: add, edit, delete (rest pose), IK (posing)
/** add a bone from head to tail (skeleton space). parent: a bone id or null; connected children start at the parent's tail */
export function addBone(o, head, tail, parentId = null, name) {
  const rig = o.rig; const W = worldMats(rig); const par = parentId && rig.bones.find(b => b.id === parentId);
  const ang = Math.atan2(tail[1] - head[1], tail[0] - head[0]), len = Math.max(2, Math.hypot(tail[0] - head[0], tail[1] - head[1]));
  let position = head.slice(), rotation = ang, connected = false;
  if (par) { const PM = W.get(par.id), ptail = M2.pt(PM, par.length, 0); connected = Math.hypot(ptail[0] - head[0], ptail[1] - head[1]) < 0.5; const inv = M2.inv(PM); position = connected ? [par.length, 0] : M2.pt(inv, head[0], head[1]); rotation = ang - M2.angle(PM); }
  const b = { id: newId('b'), name: uniqueBoneName(rig, name || (par ? par.name.replace(/\d+$/, '') || 'Bone' : 'Bone')), parent: par ? par.id : null, position: position.map(v => +v.toFixed(3)), rotation: +rotation.toFixed(5), scale: [1, 1], length: +len.toFixed(2), connected };
  rig.bones.push(b); if (rig.auto !== false) bindWeights(o); return b;
}
/** move a bone's head and/or tail in the rest pose (skeleton space); connected children follow */
export function editBone(o, b, head, tail) {
  const rig = o.rig, W = worldMats(rig), par = b.parent && rig.bones.find(x => x.id === b.parent), PM = par ? W.get(par.id) : [1, 0, 0, 1, 0, 0];
  const M = W.get(b.id); head ||= M2.pt(M, 0, 0); tail ||= M2.pt(M, b.length, 0);
  if (b.connected && par) { const pt = M2.pt(PM, par.length, 0); head = pt; }
  const inv = M2.inv(PM); b.position = M2.pt(inv, head[0], head[1]).map(v => +v.toFixed(3)); b.rotation = +(Math.atan2(tail[1] - head[1], tail[0] - head[0]) - M2.angle(PM)).toFixed(5); b.length = +Math.max(2, Math.hypot(tail[0] - head[0], tail[1] - head[1])).toFixed(2);
  for (const c of rig.bones) if (c.parent === b.id && c.connected) c.position = [b.length, 0];
}
/** delete a bone; its children keep their place and go to its parent */
export function deleteBone(o, b) {
  const rig = o.rig, W = worldMats(rig), par = b.parent && rig.bones.find(x => x.id === b.parent), PM = par ? W.get(par.id) : [1, 0, 0, 1, 0, 0], inv = M2.inv(PM);
  for (const c of rig.bones) if (c.parent === b.id) { const CM = W.get(c.id), L = M2.mul(inv, CM); c.parent = b.parent; c.position = [L[4], L[5]].map(v => +v.toFixed(3)); c.rotation = +M2.angle(L).toFixed(5); c.connected = false; }
  rig.bones = rig.bones.filter(x => x !== b); if (rig.auto !== false) bindWeights(o);
}
/** CCD inverse kinematics: rotate the chain (the bone and up to n-1 parents) so the bone's tail reaches target. Returns {boneId: rotation}. */
export function solveIK(rig, bone, target, n, pose) {
  const chain = []; let c = bone; while (c && chain.length < n) { chain.push(c); c = c.parent ? rig.bones.find(x => x.id === c.parent) : null; }
  const rot = new Map(rig.bones.map(b => [b.id, pose(b).rotation])); const P = (b) => ({ ...pose(b), rotation: rot.get(b.id) });
  for (let it = 0; it < 24; it++) {
    for (const b of chain) { const W = worldMats(rig, P), head = M2.pt(W.get(b.id), 0, 0), eff = M2.pt(W.get(bone.id), bone.length, 0);
      const d = Math.atan2(target[1] - head[1], target[0] - head[0]) - Math.atan2(eff[1] - head[1], eff[0] - head[0]); rot.set(b.id, rot.get(b.id) + Math.atan2(Math.sin(d), Math.cos(d))); }
    const W = worldMats(rig, P), eff = M2.pt(W.get(bone.id), bone.length, 0); if (Math.hypot(eff[0] - target[0], eff[1] - target[1]) < 0.3) break;
  }
  return Object.fromEntries(chain.map(b => [b.id, rot.get(b.id)]));
}
/** paths of every bone (for keeping animation tracks working after a rename or a delete) */
export const allBonePaths = (rig) => new Map(rig.bones.map(b => [b.id, bonePath(rig, b)]));

// ---------------------------------------------------------------- overlay (bones like Blender's octahedral bones, the mesh, the weights)
// style: 'octa' (classic, chunky diamonds) | 'stick' (lean: a thin line) | 'joints' (high-visibility: big bright joints) | 'lines'
export function drawBone(ctx, h, t, sel, col, acc, style = 'octa') {
  if (style !== 'octa') { const big = style === 'joints';
    ctx.beginPath(); ctx.moveTo(h[0], h[1]); ctx.lineTo(t[0], t[1]); ctx.lineCap = 'round'; ctx.lineWidth = big ? 3 : style === 'stick' ? 2.5 : 1; ctx.strokeStyle = sel ? acc : big ? 'rgba(255,255,255,0.85)' : col; ctx.stroke(); ctx.lineCap = 'butt';
    if (style === 'lines') return;
    const r = big ? 7 : 3; ctx.beginPath(); ctx.arc(h[0], h[1], r, 0, 7); ctx.fillStyle = sel ? acc : big ? '#ffd23f' : col; ctx.fill(); if (big) { ctx.lineWidth = 2; ctx.strokeStyle = '#1b1b1b'; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(t[0], t[1], big ? 4.5 : 2.2, 0, 7); ctx.fillStyle = sel ? '#fff' : big ? '#ff7a3d' : col; ctx.fill(); if (big) { ctx.lineWidth = 1.5; ctx.strokeStyle = '#1b1b1b'; ctx.stroke(); } return; }
  const dx = t[0] - h[0], dy = t[1] - h[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, wd = Math.min(10, L * 0.18), mx = h[0] + dx * 0.18, my = h[1] + dy * 0.18;
  ctx.beginPath(); ctx.moveTo(h[0], h[1]); ctx.lineTo(mx - uy * wd, my + ux * wd); ctx.lineTo(t[0], t[1]); ctx.lineTo(mx + uy * wd, my - ux * wd); ctx.closePath();
  ctx.fillStyle = sel ? acc + 'cc' : 'rgba(40,40,40,0.55)'; ctx.fill(); ctx.lineWidth = sel ? 2 : 1.2; ctx.strokeStyle = sel ? '#fff' : col; ctx.stroke();
  ctx.beginPath(); ctx.arc(h[0], h[1], 4, 0, 7); ctx.fillStyle = sel ? '#fff' : col; ctx.fill(); ctx.beginPath(); ctx.arc(t[0], t[1], 3.2, 0, 7); ctx.fill();
}
/** Blender-like weight colours: blue (0) -> cyan -> green -> yellow -> red (1) */
export function heat(v) { const t = Math.max(0, Math.min(1, v)), h = (1 - t) * 240 / 60, x = 1 - Math.abs(h % 2 - 1); const [r, g, b] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : [0, x, 1]; return [r, g, b]; }
