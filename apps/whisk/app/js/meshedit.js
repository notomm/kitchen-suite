// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - Edit Mode (Blender-like): vertex / edge / face selection, extrude, inset, bevel, loop cut, merge, fill, delete, flip.
// A part being edited is stored as shape 'poly' (polygons in part-local metres). While editing we keep a welded mesh:
//   M = { verts: [Vector3], faces: [{ vi: [index...], r: role, m: map, th: thin }] }   (faces counter-clockwise seen from outside)
import * as THREE from '../vendor/three.module.js';
import { buildFaces, newell, partMatrix } from './geom.js';
import * as E from './editor.js';
import { LineSegments2 } from '../vendor/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from '../vendor/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from '../vendor/addons/lines/LineMaterial.js';

const V3 = THREE.Vector3;
export const EM = { part: null, M: null, sel: new Set(), mode: 'vert', xray: false, modal: null, overlay: null, hover: null, last: null,
  opts: { extrude: 'region', inset: 'region', insetDepth: 0, bevelSegments: 1 } };
const r4 = (x) => +x.toFixed(4);
const ek = (a, b) => a < b ? a + '_' + b : b + '_' + a;

// ---------------- mesh <-> part ----------------
function weld(faces) {
  const verts = [], map = new Map(), out = []; const key = (v) => v.map(x => Math.round(x * 1e4)).join(',');
  for (const f of faces) { const vi = [];
    for (const v of f.v) { const k = key(v); let i = map.get(k); if (i === undefined) { i = verts.length; verts.push(new V3(v[0], v[1], v[2])); map.set(k, i); } if (vi[vi.length - 1] !== i) vi.push(i); }
    while (vi.length > 2 && vi[0] === vi[vi.length - 1]) vi.pop(); if (new Set(vi).size >= 3) out.push({ vi, r: f.r || 'side', m: f.m || null, th: !!f.th, ...(f.h ? { h: 1 } : {}) }); }
  return { verts, faces: out };
}
const clone = (M) => ({ verts: M.verts.map(v => v.clone()), faces: M.faces.map(f => ({ ...f, vi: f.vi.slice() })) });
const fnorm = (M, f) => newell(f.vi.map(i => M.verts[i])).normalize();
function roleOf(M, f) { if (f.th) return f.r || 'front'; const n = fnorm(M, f); return n.y > 0.7 ? 'top' : n.y < -0.7 ? 'bottom' : 'side'; }
function writeBack() { const { M, part } = EM; part.p = { faces: M.faces.map(f => ({ v: f.vi.map(i => [r4(M.verts[i].x), r4(M.verts[i].y), r4(M.verts[i].z)]), r: roleOf(M, f), ...(f.m ? { m: f.m } : {}), ...(f.th ? { th: 1 } : {}), ...(f.h ? { h: 1 } : {}) })) }; }
function compact(M, sel) { const used = new Map(); const verts = []; for (const f of M.faces) for (const i of f.vi) if (!used.has(i)) { used.set(i, verts.length); verts.push(M.verts[i]); }
  M.faces.forEach(f => f.vi = f.vi.map(i => used.get(i))); M.verts = verts; return new Set([...sel].filter(i => used.has(i)).map(i => used.get(i))); }
function dirMap(M) { const d = new Map(); M.faces.forEach((f, fi) => f.vi.forEach((a, k) => d.set(a + '_' + f.vi[(k + 1) % f.vi.length], fi))); return d; }
export const selFaces = (M = EM.M, sel = EM.sel) => M.faces.map((f, i) => f.vi.every(v => sel.has(v)) ? i : -1).filter(i => i >= 0);
export function selEdges(M = EM.M, sel = EM.sel) { const seen = new Map(); for (const f of M.faces) f.vi.forEach((a, k) => { const b = f.vi[(k + 1) % f.vi.length]; if (sel.has(a) && sel.has(b)) seen.set(ek(a, b), [a, b]); }); return [...seen.values()]; }
// caches (2.0): edges and visibility are computed once per mesh state, not on every mouse move
const EDGE_CACHE = new WeakMap(); const sig = (M) => { let n = M.faces.length; for (const f of M.faces) n += f.vi.length * 7 + (f.h ? 1 : 0) + f.vi[0]; return n; };
function allEdges(M) { const c = EDGE_CACHE.get(M); const g = sig(M); if (c && c.g === g) return c.e; const e = allEdges0(M); EDGE_CACHE.set(M, { g, e }); return e; }
// hidden faces (H / Shift+H / Alt+H, Edit Mode only): edges, vertices and picking skip what only hidden faces use
const VIS_CACHE = new WeakMap();
export function visible(M = EM.M) { const g = sig(M); const c = VIS_CACHE.get(M); if (c && c.g === g) return c.v; const verts = new Set(); let any = false;
  for (const f of M.faces) { if (f.h) { any = true; continue; } for (const i of f.vi) verts.add(i); } const edges = any ? allEdges(M).filter(([a, b]) => M.faces.some(f => !f.h && f.vi.includes(a) && f.vi.includes(b))) : allEdges(M);
  const v = { any, verts, edges }; VIS_CACHE.set(M, { g, v }); return v; }
function allEdges0(M) { const seen = new Map(); for (const f of M.faces) f.vi.forEach((a, k) => { const b = f.vi[(k + 1) % f.vi.length]; seen.set(ek(a, b), [a, b]); }); return [...seen.values()]; }

// ---------------- operators (pure: take a mesh copy + selection, return { M, sel }) ----------------
// mode: 'region' (one connected cap, like Blender's Extrude Region / manifold), 'normals' (region, each vertex follows its own normal),
// 'individual' (every face extruded on its own along its own normal)
export function opExtrude(M, sel, d, mode = 'region') {
  const S = selFaces(M, sel); if (!S.length) return null; const inS = new Set(S); const dir = dirMap(M); const n = new V3();
  if (mode === 'individual') { const out = new Set();
    for (const fi of S) { const f = M.faces[fi]; const fn = fnorm(M, f); const old = f.vi.slice(); const nw = old.map(i => { M.verts.push(M.verts[i].clone().addScaledVector(fn, d)); return M.verts.length - 1; });
      f.vi = nw; nw.forEach(i => out.add(i)); old.forEach((a, k) => { const b = old[(k + 1) % old.length]; M.faces.push({ vi: [a, b, nw[(k + 1) % old.length], nw[k]], r: 'side', m: f.m, th: false }); }); }
    S.forEach(fi => n.add(fnorm(M, M.faces[fi]))); return { M, sel: out, normal: n.lengthSq() > 1e-9 ? n.normalize() : new V3(0, 1, 0) }; }
  S.forEach(fi => n.add(fnorm(M, M.faces[fi]))); if (n.lengthSq() < 1e-9) n.set(0, 1, 0); n.normalize();
  const vn = new Map(); if (mode === 'normals') { for (const fi of S) { const fn = fnorm(M, M.faces[fi]); for (const i of M.faces[fi].vi) { if (!vn.has(i)) vn.set(i, []); vn.get(i).push(fn); } }
    for (const [i, list] of vn) { const a = new V3(); list.forEach(x => a.add(x)); if (a.lengthSq() < 1e-9) a.copy(n); a.normalize(); const c = Math.max(0.35, Math.min(...list.map(x => x.dot(a)))); vn.set(i, a.divideScalar(c)); } }
  const bound = []; for (const fi of S) { const vi = M.faces[fi].vi; vi.forEach((a, k) => { const b = vi[(k + 1) % vi.length]; const g = dir.get(b + '_' + a); if (g === undefined || !inS.has(g)) bound.push([a, b, fi]); }); }
  const dup = new Map(); const D = (i) => { if (!dup.has(i)) { dup.set(i, M.verts.length); M.verts.push(M.verts[i].clone().addScaledVector(mode === 'normals' ? vn.get(i) : n, d)); } return dup.get(i); };
  for (const fi of S) M.faces[fi].vi = M.faces[fi].vi.map(D);
  for (const [a, b, fi] of bound) M.faces.push({ vi: [a, b, dup.get(b), dup.get(a)], r: 'side', m: M.faces[fi].m, th: false });
  return { M, sel: new Set(dup.values()), normal: n };
}
// mode: 'region' (inset the outline of the whole selected area, like Blender's default) or 'individual' (each face on its own).
// depth moves the new inner faces along their normal (negative = push in).
export function opInset(M, sel, d, mode = 'region', depth = 0) {
  const S = selFaces(M, sel); if (!S.length) return null; const out = new Set();
  if (mode === 'region' && S.length > 1) { const r = insetRegion(M, S, d, depth); if (r) return r; }
  for (const fi of S) { const f = M.faces[fi]; const P = f.vi.map(i => M.verts[i]); const N = newell(P).normalize(); const n = P.length;
    let minE = Infinity; for (let i = 0; i < n; i++) minE = Math.min(minE, P[i].distanceTo(P[(i + 1) % n])); const dd = Math.min(d, minE * 0.45);
    const inner = P.map((p, i) => { const e1 = p.clone().sub(P[(i - 1 + n) % n]).normalize(), e2 = P[(i + 1) % n].clone().sub(p).normalize();
      const n1 = new V3().crossVectors(N, e1).normalize(), n2 = new V3().crossVectors(N, e2).normalize(); const k = Math.max(0.2, 1 + n1.dot(n2));
      M.verts.push(p.clone().addScaledVector(n1.add(n2), dd / k).addScaledVector(N, depth)); return M.verts.length - 1; });
    const old = f.vi.slice(); f.vi = inner; inner.forEach(i => out.add(i));
    for (let i = 0; i < n; i++) M.faces.push({ vi: [old[i], old[(i + 1) % n], inner[(i + 1) % n], inner[i]], r: f.r, m: f.m, th: f.th }); }
  return { M, sel: out };
}
function insetRegion(M, S, d, depth) {
  const inS = new Set(S); const dir = dirMap(M); const next = new Map(), prev = new Map(); let bad = false; const vfn = new Map();
  for (const fi of S) { const vi = M.faces[fi].vi; const fn = fnorm(M, M.faces[fi]); vi.forEach((a, k) => { const b = vi[(k + 1) % vi.length]; if (!vfn.has(a)) vfn.set(a, new V3()); vfn.get(a).add(fn);
    const g = dir.get(b + '_' + a); if (g === undefined || !inS.has(g)) { if (next.has(a) || prev.has(b)) bad = true; next.set(a, b); prev.set(b, a); } }); }
  if (bad || !next.size) return null; let minE = Infinity; for (const [a, b] of next) minE = Math.min(minE, M.verts[a].distanceTo(M.verts[b])); const dd = Math.min(d, minE * 0.45);
  const nw = new Map(); for (const [v, nx] of next) { const pv = prev.get(v); if (pv === undefined) return null; const N = vfn.get(v).clone().normalize(); const p = M.verts[v];
    const e1 = p.clone().sub(M.verts[pv]).normalize(), e2 = M.verts[nx].clone().sub(p).normalize(); const n1 = new V3().crossVectors(N, e1).normalize(), n2 = new V3().crossVectors(N, e2).normalize(); const k = Math.max(0.2, 1 + n1.dot(n2));
    M.verts.push(p.clone().addScaledVector(n1.add(n2), dd / k)); nw.set(v, M.verts.length - 1); }
  const region = new Set(); for (const fi of S) { const f = M.faces[fi]; f.vi = f.vi.map(i => nw.has(i) ? nw.get(i) : i); f.vi.forEach(i => region.add(i)); }
  const src = M.faces[S[0]]; for (const [a, b] of next) M.faces.push({ vi: [a, b, nw.get(b), nw.get(a)], r: src.r, m: src.m, th: src.th });
  if (depth) { const N = new V3(); vfn.forEach(x => N.add(x)); N.normalize(); region.forEach(i => M.verts[i].addScaledVector(N, depth)); }
  return { M, sel: region };
}
// bevel one edge a-b (1 segment). Vertices of valence 3 are replaced cleanly; higher valence gets a small corner triangle.
function bevelOne(M, a, b, w) {
  const dir = dirMap(M); const F1 = dir.get(a + '_' + b), F2 = dir.get(b + '_' + a); if (F1 === undefined || F2 === undefined) return null;
  const prevIn = (fi, v) => { const vi = M.faces[fi].vi; const k = vi.indexOf(v); return vi[(k - 1 + vi.length) % vi.length]; };
  const ring = (v, Fa, Fz) => { const p0 = prevIn(Fa, v); let p = p0; const list = [];
    for (let g = 0; g < 64; g++) { const G = dir.get(v + '_' + p); if (G === undefined) return null; if (G === Fz) return list.length ? { p0, q: p, list } : null; list.push(G); p = prevIn(G, v); } return null; };
  const RA = ring(a, F1, F2), RB = ring(b, F2, F1); if (!RA || !RB) return null;
  const V = M.verts; const lim = Math.min(V[a].distanceTo(V[RA.p0]), V[a].distanceTo(V[RA.q]), V[b].distanceTo(V[RB.p0]), V[b].distanceTo(V[RB.q])) * 0.48; w = Math.min(w, lim);
  const mk = (v, t) => { V.push(V[v].clone().lerp(V[t], w / Math.max(1e-6, V[v].distanceTo(V[t])))); return V.length - 1; };
  const a1 = mk(a, RA.p0), a2 = mk(a, RA.q), b1 = mk(b, RB.p0), b2 = mk(b, RB.q);
  const rep = (fi, v, arr) => { const vi = M.faces[fi].vi; const k = vi.indexOf(v); if (k >= 0) vi.splice(k, 1, ...arr); };
  const src = M.faces[F1]; rep(F1, a, [a1]); rep(F1, b, [b2]); rep(F2, b, [b1]); rep(F2, a, [a2]);
  const fix = (v, R, v1, v2) => { if (R.list.length === 1) rep(R.list[0], v, [v2, v1]); else { rep(R.list[0], v, [v, v1]); rep(R.list[R.list.length - 1], v, [v2, v]); M.faces.push({ vi: [v1, v, v2], r: 'side', m: src.m, th: false }); } };
  fix(a, RA, a1, a2); fix(b, RB, b1, b2);
  M.faces.push({ vi: [a1, a2, b1, b2], r: 'side', m: src.m, th: false });
  return { a, b, RA, RB, a1, a2, b1, b2, face: [a1, a2, b1, b2] };
}
export function opBevel(M, sel, w, segments = 1) {
  let edges = selEdges(M, sel); if (!edges.length) return null; const out = new Set(); let done = 0; const strips = [];
  // edges between two selected faces are interior of a selected region: bevel only the region's outline (like beveling a face's border)
  const S = new Set(selFaces(M, sel)); if (S.size) { const dir = dirMap(M); const outline = edges.filter(([a, b]) => !(S.has(dir.get(a + '_' + b)) && S.has(dir.get(b + '_' + a)))); if (outline.length) edges = outline; }
  while (edges.length) { const [a, b] = edges.shift(); const r = bevelOne(M, a, b, w); if (!r) continue; done++; r.face.forEach(i => out.add(i)); strips.push({ f: r.face, ca: M.verts[a].clone(), cb: M.verts[b].clone() });
    edges = edges.map(([x, y]) => { const remap = (v, o) => { if (v === r.a) return o === r.RA.p0 ? r.a1 : o === r.RA.q ? r.a2 : v; if (v === r.b) return o === r.RB.p0 ? r.b1 : o === r.RB.q ? r.b2 : v; return v; };
      return [remap(x, y), remap(y, x)]; }); }
  if (!done) return null;
  let flat = false; if (segments > 1) { const ok = (st) => M.faces.some(f => f.vi.length === 4 && st.f.every(i => f.vi.includes(i)));
    if (strips.every(ok)) for (const st of strips) roundStrip(M, st, segments, out); else flat = true; }
  return { M, sel: out, flat };
}
// split a bevel strip [a1, a2, b1, b2] into n quads following a rounded (quadratic) profile through the old corner
function roundStrip(M, st, n, out) {
  const [a1, a2, b1, b2] = st.f; const fi = M.faces.findIndex(f => f.vi.length === 4 && st.f.every(i => f.vi.includes(i)) && f.vi.indexOf(a2) === (f.vi.indexOf(a1) + 1) % 4); if (fi < 0) return;
  const bez = (p0, c, p1, t) => p0.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(c, 2 * t * (1 - t)).addScaledVector(p1, t * t);
  const A = [a1], B = [b2]; for (let k = 1; k < n; k++) { const t = k / n; M.verts.push(bez(M.verts[a1], st.ca, M.verts[a2], t)); A.push(M.verts.length - 1); M.verts.push(bez(M.verts[b2], st.cb, M.verts[b1], t)); B.push(M.verts.length - 1); }
  A.push(a2); B.push(b1); const src = M.faces[fi]; const quads = []; for (let k = 0; k < n; k++) quads.push({ vi: [A[k], A[k + 1], B[k + 1], B[k]], r: src.r, m: src.m, th: false });
  M.faces.splice(fi, 1); const ins = (P, Q, list) => { for (const f of M.faces) { const vi = f.vi; for (let k = 0; k < vi.length; k++) if (vi[k] === P && vi[(k + 1) % vi.length] === Q) { vi.splice(k + 1, 0, ...list); break; } } };
  ins(a2, a1, A.slice(1, -1).reverse()); ins(b2, b1, B.slice(1, -1)); M.faces.push(...quads); [...A, ...B].forEach(i => out.add(i));
}
// edge ring through quads starting at edge a-b
function edgeRing(M, a, b) {
  const dir = dirMap(M); const ring = new Map([[ek(a, b), [a, b]]]); const quads = new Set();
  const go = (x, y, fwd) => { for (let g = 0; g < 2000; g++) { const f = dir.get(fwd ? x + '_' + y : y + '_' + x); if (f === undefined || quads.has(f) || M.faces[f].vi.length !== 4) return; quads.add(f);
      const vi = M.faces[f].vi; let nx, ny; if (fwd) { const i = vi.indexOf(x); nx = vi[(i + 3) % 4]; ny = vi[(i + 2) % 4]; } else { const i = vi.indexOf(y); nx = vi[(i + 2) % 4]; ny = vi[(i + 3) % 4]; }
      if (ring.has(ek(nx, ny))) return; ring.set(ek(nx, ny), [nx, ny]); x = nx; y = ny; } };
  go(a, b, true); go(a, b, false); return { ring, quads };
}
export function opLoopCut(M, a, b, cuts = 1, t = 0.5) {
  const { ring, quads } = edgeRing(M, a, b); const nv = new Map(); const out = new Set();
  for (const [k, [x, y]] of ring) { const list = []; for (let c = 1; c <= cuts; c++) { const tt = cuts === 1 ? t : c / (cuts + 1); M.verts.push(M.verts[x].clone().lerp(M.verts[y], tt)); list.push(M.verts.length - 1); out.add(M.verts.length - 1); } nv.set(k, { x, list }); }
  const along = (P, Q) => { const e = nv.get(ek(P, Q)); if (!e) return null; return e.x === P ? e.list : e.list.slice().reverse(); };
  const add = [];
  for (const fi of quads) { const f = M.faces[fi]; const vi = f.vi; let i = [0, 1].find(i => along(vi[i], vi[i + 1]) && along(vi[(i + 2) % 4], vi[(i + 3) % 4])); if (i === undefined) continue;
    const A = [vi[i], ...along(vi[i], vi[i + 1]), vi[i + 1]], B = [vi[(i + 3) % 4], ...along(vi[(i + 3) % 4], vi[(i + 2) % 4]), vi[(i + 2) % 4]];
    for (let j = 0; j <= cuts; j++) { const q = [A[j], A[j + 1], B[j + 1], B[j]]; if (j === 0) f.vi = q; else add.push({ ...f, vi: q }); } f._cut = true; }
  for (const f of M.faces) { if (f._cut) { delete f._cut; continue; } const o = []; f.vi.forEach((P, k) => { o.push(P); const Q = f.vi[(k + 1) % f.vi.length]; const l = along(P, Q); if (l) o.push(...l); }); f.vi = o; }
  M.faces.push(...add); return { M, sel: out };
}
export function opMerge(M, sel) { if (sel.size < 2) return null; const ids = [...sel]; const c = new V3(); ids.forEach(i => c.add(M.verts[i])); c.divideScalar(ids.length); const t = ids[0]; M.verts[t].copy(c);
  const S = new Set(ids); M.faces.forEach(f => { f.vi = f.vi.map(i => S.has(i) ? t : i).filter((v, k, a) => v !== a[(k + 1) % a.length]); }); M.faces = M.faces.filter(f => new Set(f.vi).size >= 3); return { M, sel: new Set([t]) }; }
export function opFill(M, sel) { const ids = [...sel]; if (ids.length < 3) return null; const P = ids.map(i => M.verts[i]); const c = new V3(); P.forEach(p => c.add(p)); c.divideScalar(P.length);
  let n = new V3(); for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const x = new V3().crossVectors(P[i].clone().sub(c), P[j].clone().sub(c)); if (x.length() > n.length()) n = x; }
  if (n.lengthSq() < 1e-12) return null; n.normalize(); const u = new V3(); u.subVectors(P[0], c).normalize(); const v = new V3().crossVectors(n, u);
  const order = ids.map((id, k) => [id, Math.atan2(P[k].clone().sub(c).dot(v), P[k].clone().sub(c).dot(u))]).sort((x, y) => x[1] - y[1]).map(x => x[0]);
  const mc = new V3(); M.verts.forEach(p => mc.add(p)); mc.divideScalar(M.verts.length); if (n.dot(c.clone().sub(mc)) < 0) order.reverse();
  M.faces.push({ vi: order, r: 'side', m: null, th: false }); return { M, sel }; }
export function opDelete(M, sel, mode) {
  const before = M.faces.length;
  if (mode === 'face') { const S = new Set(selFaces(M, sel)); M.faces = M.faces.filter((f, i) => !S.has(i)); }
  else if (mode === 'edge') { const es = new Set(selEdges(M, sel).map(([a, b]) => ek(a, b))); M.faces = M.faces.filter(f => !f.vi.some((a, k) => es.has(ek(a, f.vi[(k + 1) % f.vi.length])))); }
  else M.faces = M.faces.filter(f => !f.vi.some(i => sel.has(i)));
  return M.faces.length === before ? null : { M, sel: new Set() };
}
export function opFlip(M, sel) { const S = selFaces(M, sel); (S.length ? S : M.faces.map((_, i) => i)).forEach(i => M.faces[i].vi.reverse()); return { M, sel }; }
export function selectLinked(M, sel) { const out = new Set(sel); let grow = true; while (grow) { grow = false; for (const f of M.faces) if (f.vi.some(i => out.has(i)) && !f.vi.every(i => out.has(i))) { f.vi.forEach(i => out.add(i)); grow = true; } } return out; }

// ---------------- entering / leaving edit mode ----------------
export const editing = () => !!EM.part;
export function enter(part) {
  if (!part) return E.emit('toast', 'Select a part first, then press Tab'), false;
  if (part.shape === 'mesh') return E.emit('toast', 'Imported meshes keep their own UV texture and cannot be edited - build with Whisk shapes instead'), false;
  E.pushUndo();
  if (part.shape !== 'poly') { const faces = buildFaces(part.shape, part.p); part.p = { faces: faces.map(f => ({ v: f.v.map(v => [r4(v.x), r4(v.y), r4(v.z)]), r: f.role, ...(f.map ? { m: f.map } : {}), ...(f.thin ? { th: 1 } : {}) })) }; part.shape = 'poly';
    E.emit('toast', 'Converted to an editable mesh (Ctrl+Z to go back to the parametric shape)'); }
  EM.part = part; E.ED.editId = part.id; reload(); EM.sel = new Set(); E.setSelection([part.id]); if (EM.M.faces.some(f => f.h)) E.rebuildMeshOnly(part); E.emit('editmode', true); refresh(); return true;
}
export function exit() { if (!EM.part) return; cancelModal(); EM.last = null; E.emit('lastop'); const p = EM.part; EM.part = null; E.ED.editId = null; EM.M = null; EM.sel.clear(); clearOverlay(); E.rebuildPart(p); E.emit('editmode', false); E.emit('changed'); }
export function reload() { if (!EM.part) return; const p = E.partById(EM.part.id); if (!p || p.shape !== 'poly') { EM.part = null; E.ED.editId = null; clearOverlay(); E.emit('editmode', false); return; } EM.part = p; EM.M = weld(p.p.faces); EM.sel = new Set([...EM.sel].filter(i => i < EM.M.verts.length)); }
export function setSelectMode(m) { EM.mode = m; if (m === 'face') { const f = new Set(selFaces().flatMap(i => EM.M.faces[i].vi)); EM.sel = f; } refresh(); E.emit('editsel'); }
export function setXray(on) { EM.xray = on; refresh(); E.emit('editsel'); }

// ---------------- apply an operator (with undo) ----------------
function commit(res, msg) { if (!res) return false; EM.last = null; E.emit('lastop'); EM.M = res.M; EM.sel = compact(EM.M, res.sel); writeBack(); E.rebuildMeshOnly(EM.part); refresh(); E.emit('changed'); E.emit('editsel'); if (msg) E.emit('toast', msg); return true; }
export function run(name) {
  if (!EM.part) return; const need = { extrude: 'face', inset: 'face', bevel: 'edge' }[name];
  if (need === 'face' && !selFaces().length) return E.emit('toast', 'Select one or more faces first (press 3 for face select)');
  if (need === 'edge' && !selEdges().length) return E.emit('toast', 'Select edges first (press 2 for edge select), or faces to bevel their border');
  if (name === 'extrude') return startModal('extrude'); if (name === 'inset') return startModal('inset'); if (name === 'bevel') return startModal('bevel');
  if (name === 'loopcut') return startLoopCut();
  E.pushUndo(); const M = clone(EM.M);
  const res = name === 'merge' ? opMerge(M, EM.sel) : name === 'fill' ? opFill(M, EM.sel) : name === 'delete' ? opDelete(M, EM.sel, EM.mode) : name === 'flip' ? opFlip(M, EM.sel) : null;
  if (!commit(res)) E.emit('toast', { merge: 'Select 2 or more vertices to merge', fill: 'Select 3 or more vertices to make a face', delete: 'Nothing selected to delete', flip: 'Nothing to flip' }[name] || 'Nothing to do');
}
export function selectAll(toggle = true) { const VIS = visible(); const ids = EM.M.verts.map((_, i) => i).filter(i => !VIS.any || VIS.verts.has(i)); EM.sel = toggle && EM.sel.size === ids.length ? new Set() : new Set(ids); refresh(); E.emit('editsel'); }
export function selectNone() { EM.sel = new Set(); refresh(); E.emit('editsel'); }
export function linked() { EM.sel = selectLinked(EM.M, EM.sel); refresh(); E.emit('editsel'); }
export function invert() { const VIS = visible(); EM.sel = new Set(EM.M.verts.map((_, i) => i).filter(i => !EM.sel.has(i) && (!VIS.any || VIS.verts.has(i)))); refresh(); E.emit('editsel'); }
export function moveSelectionTo(axis, value) { // inspector: type the centre of the selection
  const ids = [...EM.sel]; if (!ids.length) return; E.pushUndo(); const c = centroid(ids); const d = value - c.getComponent(axis); ids.forEach(i => EM.M.verts[i].setComponent(axis, EM.M.verts[i].getComponent(axis) + d));
  writeBack(); E.rebuildMeshOnly(EM.part); refresh(); E.emit('changed'); E.emit('editsel'); }
export const centroid = (ids = [...EM.sel]) => { const c = new V3(); ids.forEach(i => c.add(EM.M.verts[i])); return ids.length ? c.divideScalar(ids.length) : c; };
export const stats = () => EM.M ? { verts: EM.sel.size, edges: selEdges().length, faces: selFaces().length, total: [EM.M.verts.length, allEdges(EM.M).length, EM.M.faces.length] } : null;

// ---------------- overlay: vertices, edges, selected faces ----------------
const MATS = new Map(); const mat = (k, make) => { let m = MATS.get(k); if (!m) { m = make(); MATS.set(k, m); } return m; };
function clearOverlay() { if (EM.overlay) { E.ctx().scene.remove(EM.overlay); EM.overlay.traverse(o => o.geometry && o.geometry.dispose()); EM.overlay = null; } }
export function refresh(noGizmo = false) {
  clearOverlay(); if (!EM.part) return; const { scene } = E.ctx(); const M = EM.M; const g = new THREE.Group(); g.matrixAutoUpdate = false; g.matrix.copy(partMatrix(EM.part)); g.renderOrder = 5;
  const dt = !EM.xray; const SELC = [1, 0.6, 0.1], EDC = [0.06, 0.06, 0.06], VC = [0.02, 0.02, 0.02];
  // faces
  const fp = []; for (const fi of selFaces()) { const vi = M.faces[fi].vi; for (let k = 1; k < vi.length - 1; k++) for (const i of [vi[0], vi[k], vi[k + 1]]) fp.push(M.verts[i].x, M.verts[i].y, M.verts[i].z); }
  if (fp.length) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); g.add(new THREE.Mesh(geo, mat('face' + dt, () => new THREE.MeshBasicMaterial({ color: '#ff9e26', transparent: true, opacity: 0.28, depthTest: dt, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })))); }
  // edges
  const VIS = visible(M); const lp = [], lc = []; for (const [a, b] of VIS.edges) { const s = EM.sel.has(a) && EM.sel.has(b); lp.push(...M.verts[a].toArray(), ...M.verts[b].toArray()); const c = s ? SELC : EDC; lc.push(...c, ...c); }
  const { renderer } = E.ctx(); const lg = new LineSegmentsGeometry(); lg.setPositions(lp); lg.setColors(lc);
  const lm = mat('line' + dt, () => new LineMaterial({ vertexColors: true, linewidth: 2, depthTest: dt, transparent: true, opacity: 0.95 })); lm.resolution.set(renderer.domElement.clientWidth, renderer.domElement.clientHeight);
  g.add(new LineSegments2(lg, lm));
  // vertices (only in vertex mode, like Blender)
  if (EM.mode === 'vert') { const pp = [], pc = []; M.verts.forEach((v, i) => { if (VIS.any && !VIS.verts.has(i)) return; pp.push(v.x, v.y, v.z); pc.push(...(EM.sel.has(i) ? SELC : VC)); });
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3));
    g.add(new THREE.Points(pg, mat('pt8' + dt, () => new THREE.PointsMaterial({ size: 8, sizeAttenuation: false, vertexColors: true, depthTest: dt })))); }
  if (EM.mode === 'face') { const cp = [], cc = []; M.faces.forEach((f, fi) => { if (f.h) return; const c = new V3(); f.vi.forEach(i => c.add(M.verts[i])); c.divideScalar(f.vi.length); cp.push(c.x, c.y, c.z); cc.push(...(f.vi.every(i => EM.sel.has(i)) ? SELC : VC)); });
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
    g.add(new THREE.Points(pg, mat('pt5' + dt, () => new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, depthTest: dt })))); }
  // loop-cut preview
  if (EM.hover && EM.hover.preview) { const lg2 = new LineSegmentsGeometry(); lg2.setPositions(EM.hover.preview); const m2 = new LineMaterial({ color: 0xffd84a, linewidth: 3, depthTest: false }); m2.resolution.copy(lm.resolution); g.add(new LineSegments2(lg2, m2)); }
  g.traverse(o => o.renderOrder = 6); scene.add(g); EM.overlay = g;
  const mesh = E.ctx().meshes.get(EM.part.id); if (mesh) mesh.material.forEach(m => { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 1; m.transparent = EM.xray; m.opacity = EM.xray ? 0.45 : 1; m.needsUpdate = true; });
  if (!noGizmo) attachGizmo();
}

// ---------------- picking ----------------
function rayFrom(e) { const { renderer, camera } = E.ctx(); const r = renderer.domElement.getBoundingClientRect(); const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera); return rc.ray; }
const W = () => partMatrix(EM.part);
function toScreen(p) { const { renderer, camera } = E.ctx(); const r = renderer.domElement.getBoundingClientRect(); const v = p.clone().project(camera); return [(v.x + 1) / 2 * r.width + r.left, (1 - v.y) / 2 * r.height + r.top, v.z]; }
let WV = null; const worldVerts = () => { const Mw = W(); return EM.M.verts.map(v => v.clone().applyMatrix4(Mw)); };
function faceHit(ray) { const wv = WV || worldVerts(); let best = null; EM.M.faces.forEach((f, fi) => { if (f.h) return; const P = f.vi.map(i => wv[i]);
    for (let k = 1; k < P.length - 1; k++) { const hit = ray.intersectTriangle(P[0], P[k], P[k + 1], false, new V3()); if (hit) { const t = hit.distanceTo(ray.origin); if (!best || t < best.t) best = { fi, t, point: hit }; } } }); return best; }
const isVis = (pw, ray, front) => EM.xray || !front || pw.distanceTo(ray.origin) <= front.t + 0.02;
function nearestVert(e) { WV = worldVerts(); try { const ray = rayFrom(e); const front = faceHit(ray); let best = null; const VIS = visible();
  EM.M.verts.forEach((v, i) => { if (VIS.any && !VIS.verts.has(i)) return; const pw = WV[i]; const [x, y] = toScreen(pw); const d = Math.hypot(x - e.clientX, y - e.clientY);
    if (d < 14 && (!best || d < best.d)) { const toV = new THREE.Ray(ray.origin.clone(), pw.clone().sub(ray.origin).normalize()); const fh = faceHit(toV); if (isVis(pw, toV, fh)) best = { i, d }; } }); return best; } finally { WV = null; } }
function nearestEdge(e, all = false) { WV = worldVerts(); try { const ray = rayFrom(e); let best = null;
  for (const [a, b] of visible().edges) { const A = WV[a], B = WV[b]; const [ax, ay] = toScreen(A), [bx, by] = toScreen(B);
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1; let t = ((e.clientX - ax) * dx + (e.clientY - ay) * dy) / L; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(ax + t * dx - e.clientX, ay + t * dy - e.clientY);
    if (d < 12 && (!best || d < best.d)) { const mid = A.clone().lerp(B, t); const toV = new THREE.Ray(ray.origin.clone(), mid.clone().sub(ray.origin).normalize()); if (all || isVis(mid, toV, faceHit(toV))) best = { a, b, d, t }; } }
  return best; } finally { WV = null; } }
export function click(e) {
  if (!EM.part) return; clearLast(); let ids = null;
  if (EM.mode === 'vert') { const h = nearestVert(e); if (h) ids = [h.i]; }
  else if (EM.mode === 'edge') { const h = nearestEdge(e); if (h) ids = [h.a, h.b]; }
  else { WV = worldVerts(); const h = faceHit(rayFrom(e)); WV = null; if (h) ids = EM.M.faces[h.fi].vi.slice(); }
  if (!ids) { if (!e.shiftKey) EM.sel = new Set(); }
  else if (e.shiftKey) { const all = ids.every(i => EM.sel.has(i)); ids.forEach(i => all ? EM.sel.delete(i) : EM.sel.add(i)); }
  else EM.sel = new Set(ids);
  refresh(); E.emit('editsel');
}
export function boxSelect(x0, y0, x1, y1, add) { clearLast(); const Mw = W(); const [lx, hx, ly, hy] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)]; if (!add) EM.sel = new Set();
  const inside = (p) => { const [x, y, z] = toScreen(p.clone().applyMatrix4(Mw)); return z < 1 && x >= lx && x <= hx && y >= ly && y <= hy; };
  const VIS = visible(); if (EM.mode === 'face') EM.M.faces.forEach(f => { if (f.h) return; const c = new V3(); f.vi.forEach(i => c.add(EM.M.verts[i])); if (inside(c.divideScalar(f.vi.length))) f.vi.forEach(i => EM.sel.add(i)); });
  else EM.M.verts.forEach((v, i) => { if ((!VIS.any || VIS.verts.has(i)) && inside(v)) EM.sel.add(i); });
  refresh(); E.emit('editsel'); }

// ---------------- heavy updates at most once per frame (pointer events can come 120-1000 times a second) ----------------
let job = null, jobQueued = false;
function frameJob(fn) { job = fn; if (jobQueued) return; jobQueued = true; requestAnimationFrame(() => { jobQueued = false; const f = job; job = null; if (f) f(); }); }
function flushJob() { const f = job; job = null; if (f) f(); }
// ---------------- hide / reveal (H, Shift+H, Alt+H) - only in Edit Mode, like Blender ----------------
export function hide(unselected = false) { if (!EM.part) return; const M = EM.M; let F = M.faces.map((f, i) => i).filter(i => !M.faces[i].h);
  const full = (f) => f.vi.every(i => EM.sel.has(i)), anyS = (f) => f.vi.some(i => EM.sel.has(i));
  let pick = unselected ? F.filter(i => !anyS(M.faces[i])) : F.filter(i => full(M.faces[i])); if (!unselected && !pick.length) pick = F.filter(i => anyS(M.faces[i]));
  if (!pick.length) return E.emit('toast', unselected ? 'Nothing unselected to hide' : 'Select something to hide (H), or press Shift+H to hide the rest');
  E.pushUndo(); pick.forEach(i => M.faces[i].h = 1); if (!unselected) { const gone = new Set(pick.flatMap(i => M.faces[i].vi)); EM.sel = new Set([...EM.sel].filter(i => !gone.has(i))); } writeBack(); E.rebuildMeshOnly(EM.part); refresh(); E.emit('editsel');
  E.emit('toast', `${pick.length} face${pick.length > 1 ? 's' : ''} hidden · Alt+H shows them again (hidden only in Edit Mode)`); }
export function reveal() { if (!EM.part) return; const M = EM.M; const was = M.faces.filter(f => f.h); if (!was.length) return E.emit('toast', 'Nothing is hidden');
  E.pushUndo(); EM.sel = new Set(); was.forEach(f => { delete f.h; f.vi.forEach(i => EM.sel.add(i)); }); writeBack(); E.rebuildMeshOnly(EM.part); refresh(); E.emit('editsel'); E.emit('toast', `${was.length} face${was.length > 1 ? 's' : ''} revealed (and selected)`); }
export const hiddenCount = () => EM.M ? EM.M.faces.filter(f => f.h).length : 0;
// ---------------- gizmo on the selection ----------------
let gs = null;
export function attachGizmo() { const { tctl, pivot } = E.ctx(); if (!EM.part || !EM.sel.size || EM.modal) { tctl.detach(); return; }
  const Mw = W(); pivot.position.copy(centroid().applyMatrix4(Mw)); pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().extractRotation(Mw)); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld();
  tctl.attach(pivot); tctl.setMode(E.ED.mode); tctl.setSpace('local'); }
export function gizmoStart() { clearLast(); E.pushUndo(); const { pivot } = E.ctx(); pivot.updateMatrixWorld(); gs = { inv: pivot.matrixWorld.clone().invert(), ids: [...EM.sel], pos: [...EM.sel].map(i => EM.M.verts[i].clone()) }; }
export function gizmoMove() { if (!gs) return; const { pivot } = E.ctx(); pivot.updateMatrixWorld(); const Mw = W(), Mi = Mw.clone().invert();
  const T = Mi.clone().multiply(pivot.matrixWorld).multiply(gs.inv).multiply(Mw); gs.ids.forEach((id, k) => EM.M.verts[id].copy(gs.pos[k]).applyMatrix4(T));
  frameJob(() => { writeBack(); E.rebuildMeshOnly(EM.part); refresh(true); }); }
export function applyDelta(D) { if (!gs) return; const Mw = W(), Mi = Mw.clone().invert(); const T = Mi.clone().multiply(D).multiply(Mw); gs.ids.forEach((id, k) => EM.M.verts[id].copy(gs.pos[k]).applyMatrix4(T)); frameJob(() => { writeBack(); E.rebuildMeshOnly(EM.part); refresh(true); }); }
export function gizmoEnd() { if (!gs) return; flushJob(); gs = null; writeBack(); refresh(); E.emit('changed'); E.emit('editsel'); }

// ---------------- modal operators: move the mouse to set the amount, click / Enter = OK, Esc / right-click = cancel ----------------
function worldPerPixel(p) { const { camera, renderer } = E.ctx(); const h = renderer.domElement.clientHeight;
  return camera.isOrthographicCamera ? (camera.top - camera.bottom) / camera.zoom / h : 2 * p.distanceTo(camera.position) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / h; }
function startModal(kind) {
  E.pushUndo(); const base = clone(EM.M); const baseSel = new Set(EM.sel); const Mw = W(); const piv = centroid().applyMatrix4(Mw);
  const n = new V3(); selFaces(base, baseSel).forEach(fi => n.add(fnorm(base, base.faces[fi]))); n.normalize().transformDirection(Mw);
  EM.last = null; E.emit('lastop'); EM.modal = { kind, base, baseSel, piv, n, amount: 0, typed: '', start: null, opts: { ...EM.opts } }; E.ctx().tctl.detach(); E.ctx().orbit.enabled = false; applyModal(); hud();
}
function lineParam(ray, P, n) { const w0 = P.clone().sub(ray.origin); const a = n.dot(n), b = n.dot(ray.direction), c = ray.direction.dot(ray.direction), d = n.dot(w0), e = ray.direction.dot(w0); const den = a * c - b * b; return Math.abs(den) < 1e-6 ? null : (b * e - c * d) / den; }
export function modalMove(e) { const m = EM.modal; if (!m) return false;
  if (m.kind === 'extrude') { const s = lineParam(rayFrom(e), m.piv, m.n); if (s === null) return true; if (m.start === null) m.start = s; m.amount = s - m.start; }
  else { const [px, py] = toScreen(m.piv); const d = Math.hypot(e.clientX - px, e.clientY - py); if (m.start === null) m.start = d; m.amount = Math.max(0, (d - m.start) * worldPerPixel(m.piv)); }
  if (e.ctrlKey) m.amount = Math.round(m.amount / 0.0625) * 0.0625; m.typed = ''; frameJob(applyModal); hud(); return true; }
function applyModal() { const m = EM.modal; if (!m) return; const M = clone(m.base); const a = m.typed !== '' && !isNaN(+m.typed) ? +m.typed : m.amount;
  const o = m.opts || EM.opts; const res = m.kind === 'extrude' ? opExtrude(M, m.baseSel, a, o.extrude) : m.kind === 'inset' ? opInset(M, m.baseSel, a, o.inset, o.insetDepth || 0) : opBevel(M, m.baseSel, Math.max(0.001, a), Math.max(1, Math.round(o.bevelSegments || 1)));
  if (!res) return; EM.M = res.M; EM.sel = compact(EM.M, res.sel); writeBack(); E.rebuildMeshOnly(EM.part); refresh(); }
function hud() { const m = EM.modal; const a = m.typed !== '' ? m.typed + ' (typed)' : (m.amount).toFixed(3) + ' m';
  E.emit('status', `${{ extrude: 'Extrude', inset: 'Inset', bevel: 'Bevel' }[m.kind]}: ${a} · move the mouse · Ctrl = snap to 1 px (6.25 cm) · type a number · click/Enter OK · Esc cancel`); }
export function modalKey(e) { const m = EM.modal; if (!m) return false; const k = e.key;
  if (k === 'Enter') { confirmModal(); return true; } if (k === 'Escape') { cancelModal(); return true; }
  if (/^[0-9.\-]$/.test(k)) { m.typed += k; applyModal(); hud(); return true; } if (k === 'Backspace') { m.typed = m.typed.slice(0, -1); applyModal(); hud(); return true; } return true; }
export function confirmModal() { const m = EM.modal; if (!m) return; flushJob(); EM.modal = null; const a = m.typed !== '' && !isNaN(+m.typed) ? +m.typed : m.amount; EM.last = { kind: m.kind, base: m.base, baseSel: m.baseSel, amount: a, opts: m.opts, piv: m.piv, n: m.n }; E.emit('lastop'); E.ctx().orbit.enabled = true; refresh(); E.emit('changed'); E.emit('editsel'); E.emit('status', null); }
export function cancelModal() { job = null; const m = EM.modal; if (m) { EM.modal = null; EM.M = m.base; EM.sel = m.baseSel; writeBack(); E.rebuildMeshOnly(EM.part); E.ctx().orbit.enabled = true; refresh(); E.emit('status', null); }
  if (EM.hover) { EM.hover = null; E.ctx().orbit.enableZoom = true; refresh(); E.emit('status', null); } }
export const modalActive = () => !!EM.modal || !!EM.hover;

// ---------------- loop cut: hover an edge, wheel = number of cuts, click = cut (with one cut it goes where the mouse is) ----------------
function startLoopCut() { EM.hover = { cuts: 1, edge: null, preview: null }; E.ctx().orbit.enableZoom = false; E.ctx().tctl.detach(); E.emit('status', 'Loop cut: hover an edge · wheel = number of cuts · click to cut · Esc cancel'); }
export function loopHover(e) { const h = EM.hover; if (!h) return false; frameJob(() => loopHover0(e)); return true; }
function loopHover0(e) { const h = EM.hover; if (!h) return; const ed = nearestEdge(e, true); h.edge = ed;
  if (ed) { const M = clone(EM.M); const r = opLoopCut(M, ed.a, ed.b, h.cuts, h.cuts === 1 ? Math.max(0.05, Math.min(0.95, ed.t)) : 0.5); const pts = []; const nv = r.sel;
    for (const f of r.M.faces) f.vi.forEach((a, k) => { const b = f.vi[(k + 1) % f.vi.length]; if (nv.has(a) && nv.has(b) && a < b) pts.push(...r.M.verts[a].toArray(), ...r.M.verts[b].toArray()); });
    h.preview = pts.length ? pts : null; } else h.preview = null; refresh(); }
export function loopWheel(e) { const h = EM.hover; if (!h) return false; h.cuts = Math.max(1, Math.min(16, h.cuts + (e.deltaY < 0 ? 1 : -1))); E.emit('status', `Loop cut: ${h.cuts} cut${h.cuts > 1 ? 's' : ''} · click to cut · Esc cancel`); loopHover(e); return true; }
export function loopClick() { flushJob(); const h = EM.hover; if (!h) return false; if (!h.edge) return true; E.pushUndo(); const ed = h.edge; EM.hover = null; E.ctx().orbit.enableZoom = true; E.emit('status', null);
  const base = clone(EM.M), baseSel = new Set(EM.sel); const t = h.cuts === 1 ? Math.max(0.05, Math.min(0.95, ed.t)) : 0.5;
  const r = opLoopCut(clone(EM.M), ed.a, ed.b, h.cuts, t); commit(r, null); EM.last = { kind: 'loopcut', base, baseSel, a: ed.a, b: ed.b, cuts: h.cuts, t }; E.emit('lastop'); return true; }
// ---------------- "Adjust last operation" (Blender's redo panel): change the amount / mode of the operator you just did ----------------
export function redoLast(params) { const L = EM.last; if (!L || !EM.part) return; Object.assign(L, params); if (params.opts) L.opts = { ...L.opts, ...params.opts };
  const M = clone(L.base); let res = null;
  if (L.kind === 'loopcut') res = opLoopCut(M, L.a, L.b, Math.max(1, Math.round(L.cuts)), L.cuts > 1 ? 0.5 : Math.max(0.02, Math.min(0.98, L.t)));
  else if (L.kind === 'extrude') res = opExtrude(M, L.baseSel, L.amount, L.opts.extrude);
  else if (L.kind === 'inset') res = opInset(M, L.baseSel, Math.max(0, L.amount), L.opts.inset, L.opts.insetDepth || 0);
  else if (L.kind === 'bevel') res = opBevel(M, L.baseSel, Math.max(0.001, L.amount), Math.max(1, Math.round(L.opts.bevelSegments || 1)));
  if (!res) return E.emit('toast', 'That setting does not work on this selection'); if (res.flat) E.emit('toast', 'Rounded bevels (segments > 1) work on edges that do not meet at a corner - these stay a flat chamfer'); EM.M = res.M; EM.sel = compact(EM.M, res.sel); writeBack(); E.rebuildMeshOnly(EM.part); refresh(); E.emit('changed'); E.emit('editsel'); }
export const lastOp = () => EM.last;
export function clearLast() { if (EM.last) { EM.last = null; E.emit('lastop'); } }
// normal orientation of the selection (world space): Z = average normal of the selected faces (or of the faces around the selected vertices)
export function normalOrientation() { if (!EM.part || !EM.sel.size) return null; const M = EM.M; let F = selFaces(); if (!F.length) F = M.faces.map((f, i) => f.vi.some(v => EM.sel.has(v)) ? i : -1).filter(i => i >= 0);
  const n = new V3(); F.forEach(fi => n.add(fnorm(M, M.faces[fi]))); if (n.lengthSq() < 1e-9) return null; n.normalize();
  const es = selEdges(); let ref = es.length === 1 ? M.verts[es[0][1]].clone().sub(M.verts[es[0][0]]) : (F.length === 1 ? (() => { const vi = M.faces[F[0]].vi; let best = null, bl = -1; vi.forEach((a, k) => { const e = M.verts[vi[(k + 1) % vi.length]].clone().sub(M.verts[a]); if (e.length() > bl + 1e-6) { bl = e.length(); best = e; } }); return best; })() : new V3(0, 1, 0));
  ref.addScaledVector(n, -ref.dot(n)); if (ref.lengthSq() < 1e-8) { ref = Math.abs(n.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0); ref.addScaledVector(n, -ref.dot(n)); } ref.normalize();
  const y = ref, x = new V3().crossVectors(y, n).normalize(); const R = new THREE.Matrix4().makeBasis(x, y, n); const Q = new THREE.Quaternion().setFromRotationMatrix(R);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(W())).multiply(Q); }
