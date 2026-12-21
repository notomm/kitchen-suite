// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Whisk (app/js/geom.js), unchanged except the three.js import: Diffuser builds Whisk pieces with the same code.
// Whisk - geometry: parametric low-poly shapes as convex polygon faces, flat shaded, pixel-art UVs.
// Conventions: Y up, origin = bottom centre of the shape, FRONT faces +Z (same as Godot's +Z).
import * as THREE from 'three';

export const SHAPES = {
  box:       { label: 'Box',          params: { w: 2, h: 1, d: 2, bevel: 0, top: 0 } },
  cyl:       { label: 'Cylinder',     params: { sides: 8, r: 0.5, rTop: 0.5, h: 1 } },
  wedge:     { label: 'Ramp / wedge', params: { w: 2, h: 1, d: 2 } },
  stairs:    { label: 'Stairs',       params: { w: 2, h: 1, d: 2, steps: 4 } },
  roofHip:   { label: 'Hip roof',     params: { w: 4, h: 1.5, d: 4, ridge: 0.5, over: 0.3 } },
  roofGable: { label: 'Gable roof',   params: { w: 4, h: 1.8, d: 4, over: 0.3 } },
  arch:      { label: 'Arched slab',  params: { w: 1, h: 1.6, d: 0.1, pointed: 0 } },
  dome:      { label: 'Dome',         params: { r: 1.5, sides: 8, rings: 3, squash: 0.9 } },
  sphere:    { label: 'Sphere',       params: { r: 0.5, segments: 8, rings: 6 } },
  roundbox:  { label: 'Round cube',   params: { w: 1, h: 1, d: 1, radius: 0.2, segments: 2 } },
  cone:      { label: 'Cone',         params: { r: 0.5, h: 1, sides: 8 } },
  pyramid:   { label: 'Pyramid',      params: { w: 1, h: 1, d: 1 } },
  torus:     { label: 'Torus',        params: { R: 0.6, r: 0.2, sides: 8, segments: 12 } },
  panel:     { label: 'Flat panel',   params: { w: 1, h: 1, arch: 0 } },
  plane:     { label: 'Plane',        params: { w: 2, d: 2 } },
  // Navmesh tiles: the exact walkable surfaces of the GridMap navmesh (2 x 1 x 2 m cells) so pieces tile with it
  navFlat:   { label: 'Flat',         params: { w: 2, h: 1, d: 2, solid: 0 }, cat: 'nav' },
  navRamp:   { label: 'Ramp',         params: { w: 2, h: 1, d: 2, solid: 1 }, cat: 'nav' },
  navCorner: { label: 'Outer corner', params: { w: 2, h: 1, d: 2, solid: 1 }, cat: 'nav' },
  navInner:  { label: 'Inner corner', params: { w: 2, h: 1, d: 2, solid: 1 }, cat: 'nav' },
};
// corner heights (0/1 x h) of the navmesh tiles at (-x,-z), (+x,-z), (+x,+z), (-x,+z) and whether the top splits along the (+x,-z)-(-x,+z) diagonal
const NAV = { navFlat: [[0, 0, 0, 0], false], navRamp: [[0, 1, 1, 0], false], navCorner: [[0, 0, 1, 0], true], navInner: [[0, 1, 1, 1], true] };
export const PARAM_INFO = { w: 'Width (X)', h: 'Height (Y)', d: 'Depth (Z)', bevel: 'Corner bevel', top: 'Top bevel', sides: 'Sides', r: 'Radius', rTop: 'Top radius',
  steps: 'Steps', segments: 'Segments', solid: 'Solid (0/1)', radius: 'Round radius', R: 'Ring radius', ridge: 'Ridge length', over: 'Overhang', pointed: 'Pointed (0/1)', rings: 'Rings', squash: 'Squash', arch: 'Arch top (0-2)' };
export const INT_PARAMS = new Set(['sides', 'steps', 'rings', 'pointed', 'arch', 'segments', 'solid']);
// detail sliders (poly count) shown for these params: [min, max]
export const DETAIL_PARAMS = { sides: [3, 32], segments: [1, 32], rings: [2, 16] };

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// ring of 2D points (x,z) -> 3D at height y
const ring = (pts, y) => pts.map(([x, z]) => V(x, y, z));
function profileRect(w, d, b) {
  const hw = w / 2, hd = d / 2; b = Math.max(0, Math.min(b, hw * 0.95, hd * 0.95));
  if (b <= 1e-4) return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  return [[-hw + b, -hd], [hw - b, -hd], [hw, -hd + b], [hw, hd - b], [hw - b, hd], [-hw + b, hd], [-hw, hd - b], [-hw, -hd + b]];
}
function loft(lo, hi, faces, capBottom = true, capTop = true) {
  const n = lo.length;
  for (let i = 0; i < n; i++) faces.push({ v: [lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]], role: 'side' });
  if (capBottom) faces.push({ v: lo.slice(), role: 'bottom' });
  if (capTop) faces.push({ v: hi.slice(), role: 'top' });
}
function boxFaces(w, h, d, x = 0, y = 0, z = 0) {
  const p = profileRect(w, d, 0).map(([a, b]) => [a + x, b + z]); const f = []; loft(ring(p, y), ring(p, y + h), f); return f;
}

// returns [{v:[Vector3...], role, solid}] ; 'solid' groups faces of one convex solid (for orientation fixing)
// imported geometry: 'poly' = editable polygons from the Kadikoy kit, 'mesh' = triangles of an imported .glb (see assets.js)
export const MESH_SOURCE = { get: null };
// shapes added by plugins: id -> build(params) returning [{ v: [[x,y,z], ...], role }] (counter-clockwise seen from outside, metres)
export const CUSTOM_SHAPES = {};
export function buildFaces(shape, p) {
  if (shape === 'poly') return p.faces.map(f => ({ v: f.v.map(a => V(a[0], a[1], a[2])), role: f.r || 'side', thin: !!f.th, map: f.m || null, hid: !!f.h }));
  if (shape === 'mesh') { const a = MESH_SOURCE.get && MESH_SOURCE.get(p.asset); if (!a) return []; const out = []; const P = a.pos, U = a.uv, I = a.idx;
    for (let k = 0; k < I.length; k += 3) { const t = [I[k], I[k + 1], I[k + 2]]; out.push({ v: t.map(i => V(P[i * 3] * p.scale, P[i * 3 + 1] * p.scale, P[i * 3 + 2] * p.scale)), uvs: t.map(i => [U[i * 2], U[i * 2 + 1]]), role: 'side', thin: false, mesh: true }); }
    return out.filter(f => newell(f.v).length() > 1e-9); }
  if (CUSTOM_SHAPES[shape]) { let fs = []; try { fs = CUSTOM_SHAPES[shape](p) || []; } catch (e) { console.error(e); } return fs.map((f, i) => ({ v: f.v.map(a => V(a[0], a[1], a[2])), role: f.role || 'side', solid: f.solid ?? 0, ...(f.map ? { map: f.map } : {}) })); }
  const out = []; let sid = 0;
  const add = (faces) => { const s = sid++; faces.forEach(f => { f.solid = s; out.push(f); }); };
  switch (shape) {
    case 'box': {
      const top = Math.max(0, Math.min(p.top || 0, p.h * 0.45, p.w * 0.45, p.d * 0.45));
      const pr = profileRect(p.w, p.d, p.bevel || 0); const f = [];
      if (top > 1e-4) {
        const pr2 = profileRect(p.w - 2 * top, p.d - 2 * top, Math.max(0, (p.bevel || 0) - top * 0.6));
        const lo = ring(pr, 0), mid = ring(pr, p.h - top);
        loft(lo, mid, f, true, false);
        // inset top ring may have different point count -> resample to same count
        const hi = ring(pr2.length === pr.length ? pr2 : profileRect(p.w - 2 * top, p.d - 2 * top, (p.bevel || 0) > 1e-4 ? 0.0011 : 0), p.h);
        loft(mid, hi, f, false, true);
      } else loft(ring(pr, 0), ring(pr, p.h), f);
      add(f); break;
    }
    case 'cyl': {
      const n = Math.max(3, Math.round(p.sides)); const pts = (r) => Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * (i + 0.5) / n; return [r * Math.cos(a), r * Math.sin(a)]; });
      const f = []; const rt = Math.max(0, p.rTop);
      if (rt < 1e-4) { const lo = ring(pts(p.r), 0); for (let i = 0; i < n; i++) f.push({ v: [lo[i], lo[(i + 1) % n], V(0, p.h, 0)], role: 'side' }); f.push({ v: lo, role: 'bottom' }); }
      else loft(ring(pts(p.r), 0), ring(pts(rt), p.h), f);
      add(f); break;
    }
    case 'wedge': { // rises toward +X : 0 at -X, h at +X (same as the navmesh ramps)
      const hw = p.w / 2, hd = p.d / 2, h = p.h;
      const A = V(-hw, 0, -hd), B = V(hw, 0, -hd), C = V(hw, 0, hd), D = V(-hw, 0, hd), Bt = V(hw, h, -hd), Ct = V(hw, h, hd);
      add([{ v: [A, B, C, D], role: 'bottom' }, { v: [A, D, Ct, Bt], role: 'top' }, { v: [B, Bt, Ct, C], role: 'side' }, { v: [A, Bt, B], role: 'side' }, { v: [D, C, Ct], role: 'side' }]); break;
    }
    case 'stairs': {
      const n = Math.max(1, Math.round(p.steps)); const sw = p.w / n;
      for (let k = 0; k < n; k++) add(boxFaces(sw, p.h * (k + 1) / n, p.d, -p.w / 2 + sw * (k + 0.5), 0, 0)); break;
    }
    case 'roofHip': {
      const W = p.w + 2 * p.over, D = p.d + 2 * p.over; const rl = Math.max(0, Math.min(1, p.ridge)) * (W - D > 0 ? W - D : 0) + 1e-3;
      const lo = ring(profileRect(W, D, 0), 0); const hi = ring([[-rl / 2, 0], [rl / 2, 0], [rl / 2, 0.001], [-rl / 2, 0.001]], p.h);
      const f = []; loft(lo, hi, f, true, false); add(f); break;
    }
    case 'roofGable': { // ridge along X
      const W = p.w + 2 * p.over, D = p.d + 2 * p.over, hw = W / 2, hd = D / 2;
      const a = V(-hw, 0, -hd), b = V(hw, 0, -hd), c = V(hw, 0, hd), d = V(-hw, 0, hd), r0 = V(-hw, p.h, 0), r1 = V(hw, p.h, 0);
      add([{ v: [a, b, c, d], role: 'bottom' }, { v: [d, c, r1, r0], role: 'top' }, { v: [a, r0, r1, b], role: 'top' }, { v: [a, d, r0], role: 'side' }, { v: [b, r1, c], role: 'side' }]); break;
    }
    case 'plane': { const hw = p.w / 2, hd = p.d / 2; out.push({ v: [V(-hw, 0, -hd), V(-hw, 0, hd), V(hw, 0, hd), V(hw, 0, -hd)], role: 'top', solid: sid++, thin: true }); break; }
    case 'navFlat': case 'navRamp': case 'navCorner': case 'navInner': {
      const [hs, diag] = NAV[shape]; const hw = p.w / 2, hd = p.d / 2; const C = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]; const T = C.map(([x, z], i) => V(x, hs[i] * p.h, z)), B = C.map(([x, z]) => V(x, 0, z));
      const tops = diag ? [[T[0], T[3], T[1]], [T[1], T[3], T[2]]] : [[T[0], T[3], T[2], T[1]]];
      if (!p.solid || hs.every(h => h === 0)) { tops.forEach(v => out.push({ v, role: 'top', solid: sid, thin: true })); sid++; break; }
      const f = tops.map(v => ({ v, role: 'top' })); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; if (hs[i] || hs[j]) f.push({ v: [B[i], B[j], T[j], T[i]], role: 'side' }); }
      f.push({ v: B.slice(), role: 'bottom' }); add(f); break; }
    case 'arch': case 'panel': {
      const w = p.w, h = p.h; const hw = w / 2; let pts = [[-hw, 0], [hw, 0]];
      const kind = shape === 'arch' ? (p.pointed ? 2 : 1) : Math.round(p.arch || 0);
      if (kind === 0) pts.push([hw, h], [-hw, h]);
      else { const ah = hw, sy = Math.max(0, h - ah); pts.push([hw, sy]);
        if (kind === 1) for (let k = 1; k < 6; k++) { const a = Math.PI * k / 6; pts.push([hw * Math.cos(a), sy + ah * Math.sin(a)]); }
        else pts.push([0, sy + ah * 1.15]);
        pts.push([-hw, sy]); }
      if (shape === 'panel') { out.push({ v: pts.map(([x, y]) => V(x, y, 0)), role: 'front', solid: sid++, thin: true }); }
      else { const d = p.d; const f = []; const lo = pts.map(([x, y]) => V(x, y, -d / 2)), hi = pts.map(([x, y]) => V(x, y, d / 2));
        for (let i = 0; i < pts.length; i++) f.push({ v: [lo[i], lo[(i + 1) % pts.length], hi[(i + 1) % pts.length], hi[i]], role: i === 0 ? 'bottom' : 'side' });
        f.push({ v: lo.slice(), role: 'side' }); f.push({ v: hi.slice(), role: 'front' }); add(f); }
      break;
    }
    case 'dome': {
      const n = Math.max(3, Math.round(p.sides)), rings = Math.max(1, Math.round(p.rings)); const R = [];
      for (let k = 0; k <= rings; k++) { const ph = (Math.PI / 2) * k / rings, rr = p.r * Math.cos(ph), y = p.r * p.squash * Math.sin(ph);
        R.push(Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * (i + 0.5) / n; return V(rr * Math.cos(a), y, rr * Math.sin(a)); })); }
      const f = [];
      for (let k = 0; k < rings; k++) for (let i = 0; i < n; i++) { const q = [R[k][i], R[k][(i + 1) % n], R[k + 1][(i + 1) % n], R[k + 1][i]];
        f.push({ v: k === rings - 1 ? [q[0], q[1], q[2]] : q, role: 'side' }); }
      f.push({ v: R[0].slice(), role: 'bottom' }); add(f); break;
    }
    case 'sphere': { const n = Math.max(3, Math.round(p.segments)), rg = Math.max(2, Math.round(p.rings)), r = p.r; const R = [];
      for (let k = 0; k <= rg; k++) { const ph = -Math.PI / 2 + Math.PI * k / rg, rr = r * Math.cos(ph), y = r + r * Math.sin(ph);
        R.push(Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * (i + 0.5) / n; return V(rr * Math.cos(a), y, rr * Math.sin(a)); })); }
      const f = []; for (let k = 0; k < rg; k++) for (let i = 0; i < n; i++) { const a = R[k][i], b = R[k][(i + 1) % n], c = R[k + 1][(i + 1) % n], d = R[k + 1][i];
        f.push({ v: k === 0 ? [a, c, d] : k === rg - 1 ? [a, b, d] : [a, b, c, d], role: 'auto' }); }
      add(f); break; }
    case 'roundbox': { const hw = p.w / 2, hh = p.h / 2, hd = p.d / 2; const r = Math.max(0.001, Math.min(p.radius, hw * 0.999, hh * 0.999, hd * 0.999)); const sg = Math.max(1, Math.round(p.segments));
      const coords = (a) => { const c = []; for (let i = 0; i <= sg; i++) c.push(-a + r * (1 - Math.cos(Math.PI / 2 * i / sg))); for (let i = 0; i <= sg; i++) c.push(a - r + r * Math.sin(Math.PI / 2 * i / sg)); return c; };
      const X = coords(hw), Y = coords(hh), Z = coords(hd); const ins = [hw - r, hh - r, hd - r];
      const map = (x, y, z) => { const q = [Math.max(-ins[0], Math.min(ins[0], x)), Math.max(-ins[1], Math.min(ins[1], y)), Math.max(-ins[2], Math.min(ins[2], z))]; const d = V(x - q[0], y - q[1], z - q[2]); const L = d.length() || 1; return V(q[0] + d.x / L * r, q[1] + d.y / L * r + hh, q[2] + d.z / L * r); };
      const f = []; const grid = (U, W, fn) => { for (let i = 0; i < U.length - 1; i++) for (let j = 0; j < W.length - 1; j++) f.push({ v: [fn(U[i], W[j]), fn(U[i + 1], W[j]), fn(U[i + 1], W[j + 1]), fn(U[i], W[j + 1])], role: 'auto' }); };
      grid(X, Z, (x, z) => map(x, hh, z)); grid(X, Z, (x, z) => map(x, -hh, z)); grid(X, Y, (x, y) => map(x, y, hd)); grid(X, Y, (x, y) => map(x, y, -hd)); grid(Z, Y, (z, y) => map(hw, y, z)); grid(Z, Y, (z, y) => map(-hw, y, z));
      add(f); break; }
    case 'cone': { const n = Math.max(3, Math.round(p.sides)); const lo = ring(Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * (i + 0.5) / n; return [p.r * Math.cos(a), p.r * Math.sin(a)]; }), 0);
      const f = []; for (let i = 0; i < n; i++) f.push({ v: [lo[i], lo[(i + 1) % n], V(0, p.h, 0)], role: 'side' }); f.push({ v: lo, role: 'bottom' }); add(f); break; }
    case 'pyramid': { const hw = p.w / 2, hd = p.d / 2; const a = V(-hw, 0, -hd), b = V(hw, 0, -hd), c = V(hw, 0, hd), d = V(-hw, 0, hd), t = V(0, p.h, 0);
      add([{ v: [a, b, c, d], role: 'bottom' }, { v: [a, b, t], role: 'side' }, { v: [b, c, t], role: 'side' }, { v: [c, d, t], role: 'side' }, { v: [d, a, t], role: 'side' }]); break; }
    case 'torus': { const n = Math.max(3, Math.round(p.segments)), m = Math.max(3, Math.round(p.sides)); const r = Math.min(p.r, p.R * 0.95);
      const P = (i, j) => { const a = 2 * Math.PI * i / n, b = 2 * Math.PI * j / m; const rr = p.R + r * Math.cos(b); return V(rr * Math.cos(a), r + r * Math.sin(b), rr * Math.sin(a)); };
      for (let i = 0; i < n; i++) { const f = []; for (let j = 0; j < m; j++) f.push({ v: [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], role: 'auto' }); add(f); } break; }
  }
  // clean degenerate verts + orient every face outward (relative to the centre of its solid)
  const centres = {};
  for (const f of out) { const c = centres[f.solid] || (centres[f.solid] = { s: V(0, 0, 0), n: 0 }); f.v.forEach(v => { c.s.add(v); c.n++; }); }
  const res = [];
  for (const f of out) {
    const vs = []; for (const v of f.v) if (!vs.length || vs[vs.length - 1].distanceTo(v) > 1e-6) vs.push(v);
    if (vs.length > 2 && vs[0].distanceTo(vs[vs.length - 1]) < 1e-6) vs.pop();
    if (vs.length < 3) continue;
    const n = newell(vs); if (n.length() < 1e-7) continue;
    if (f.thin) { if (n.z < 0) vs.reverse(); }
    else { const c = centres[f.solid]; const cen = c.s.clone().divideScalar(c.n); const fc = vs.reduce((a, b) => a.add(b), V(0, 0, 0)).divideScalar(vs.length);
      if (n.dot(fc.sub(cen)) < 0) vs.reverse(); }
    let role = f.role; if (role === 'auto') { const nn = newell(vs).normalize(); role = nn.y > 0.7 ? 'top' : nn.y < -0.7 ? 'bottom' : 'side'; }
    res.push({ v: vs, role, thin: !!f.thin });
  }
  return res;
}
export function newell(vs) { const n = V(0, 0, 0); for (let i = 0; i < vs.length; i++) { const a = vs[i], b = vs[(i + 1) % vs.length]; n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y); } return n; }
// face basis: t (u axis) and b (v axis, "up" on walls)
// 'beltx' / 'beltz' mapping: the texture's V axis follows one direction over every face (conveyor belts over ramps and corners)
export function faceBasis(n, mode) {
  if (mode === 'beltx' || mode === 'beltz') { const D = mode === 'beltx' ? V(1, 0, 0) : V(0, 0, -1);
    // tops and slopes: one planar projection for all of them, so the belt runs on without a seam over every crease of a ramp or corner
    if (Math.abs(n.y) > 0.2 && Math.abs(n.dot(D)) < 0.97) return { t: mode === 'beltx' ? V(0, 0, 1) : V(1, 0, 0), b: D.clone(), proj: true };
    const b = D.clone().addScaledVector(n, -D.dot(n)); if (b.lengthSq() > 0.02) { b.normalize(); return { t: b.clone().cross(n).normalize(), b }; } }
  if (Math.abs(n.y) > 0.97) return { t: V(1, 0, 0), b: V(0, 0, n.y > 0 ? -1 : 1) };
  const t = V(0, 1, 0).cross(n).normalize(); const b = n.clone().cross(t).normalize(); return { t, b };
}
export const LIGHT = V(0.4, 0.9, 0.5).normalize();
export const faceShade = (n) => 0.62 + 0.38 * Math.min(1, Math.max(0, n.dot(LIGHT)) / 0.82);

export function partMatrix(part) {
  const m = new THREE.Matrix4(); const e = new THREE.Euler(...part.rot.map(THREE.MathUtils.degToRad), 'YXZ');
  const sc = part.scl || [1, 1, 1]; m.compose(V(...part.pos), new THREE.Quaternion().setFromEuler(e), V(sc[0], sc[1], sc[2])); return m;
}
// UV in the part's own space: 'tile' = world metres / tile size, 'fit' = 0..1 over the face
export function faceUV(vs, n, mode, tile) {
  const { t, b } = faceBasis(n, mode); const us = vs.map(v => v.dot(t)), ws = vs.map(v => v.dot(b));
  if (mode === 'fit') { const u0 = Math.min(...us), u1 = Math.max(...us), w0 = Math.min(...ws), w1 = Math.max(...ws);
    return vs.map((_, i) => [(us[i] - u0) / ((u1 - u0) || 1), (ws[i] - w0) / ((w1 - w0) || 1)]); }
  return vs.map((_, i) => [us[i] / tile, ws[i] / tile]);
}
