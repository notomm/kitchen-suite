// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Cloth and hair (experimental): position-based dynamics on a mesh's own vertices (cloth) or on strands grown from its
// surface (hair). The simulation is deterministic and runs frame by frame along the timeline, so scrubbing, renders and
// every export see the same motion:
//   - glTF, Blender (.blend, Alembic, USD, FBX), Unreal and Houdini get it baked: one morph target (shape key) per frame;
//   - Godot gets it live, as games need it: cloth is a SoftBody3D, hair a strand script (diffuser_hair.gd) that runs the
//     same solver at run time and follows the character.
// Props: MeshInstance3D props.cloth, MeshInstance3D / Instance props.hair (each with `enabled`).
import * as THREE from 'three';
import { P, node, nodes } from './doc.js';
import { bus } from './state.js';
import { contentOf, isCollider, colliderTris, bakeSettings, shadedMaterial } from './viewport.js';
import { meshSDF } from './liquidsolver.js';
import { fur, furOn } from './fur.js';
import { customShape } from './text3d.js';
import { worldMatrix, evalAt, exportAnim } from './export/common.js';

const F = (k, label, type, o = {}) => ({ k, label, type, ...o });
export const CLOTH_DEFAULTS = { enabled: false, pin: 'top', stiffness: 0.95, bend: 0.15, mass: 0.25, damping: 0.03, gravity: 1, wind: [0, 0, 0], turbulence: 0.4, friction: 0.4, thickness: 0.012, pressure: 0, floor: true, quality: 'normal' };
export const HAIR_DEFAULTS = { enabled: false, cover: 'all', count: 400, length: 0.22, length_random: 0.25, segments: 10, region: 0.18, facing: 0.15, angle: 35, comb: [0, -1, 0], droop: 0.4, stiffness: 0.3, damping: 0.06, gravity: 1, wind: [0, 0, 0], turbulence: 0.4, width: 0.006, root_color: '#3b2416', tip_color: '#8a6040', seed: 1, floor: true };
export const CLOTH_FIELDS = [
  F('cloth.pin', 'Pinned', 'select', { options: [['top', 'Top edge'], ['corners', 'Top corners'], ['none', 'Nothing (falls freely)']], tip: 'Which vertices hold on: the highest edge of the mesh as it stands at frame 0. Pinned vertices follow the node when it moves.' }),
  F('cloth.stiffness', 'Stretch stiffness', 'float', { min: 0, max: 1, step: 0.01, tip: 'How much the cloth resists stretching: 1 barely stretches (canvas), lower is knit or rubbery.' }),
  F('cloth.bend', 'Bend stiffness', 'float', { min: 0, max: 1, step: 0.01, tip: 'How much it resists folding: low for silk, higher for leather or thick felt.' }),
  F('cloth.mass', 'Weight', 'float', { min: 0.01, max: 5, step: 0.01, tip: 'Kilograms per square metre: 0.1 silk, 0.25 cotton, 0.6 denim, 1.5 heavy canvas. Heavy cloth catches less wind.' }),
  F('cloth.damping', 'Damping', 'float', { min: 0, max: 1, step: 0.01, tip: 'How quickly it settles (air drag on every point).' }),
  F('cloth.gravity', 'Gravity', 'float', { min: 0, max: 4, step: 0.05, tip: '1 = Earth.' }),
  F('cloth.wind', 'Wind', 'vec3', { tip: 'Wind speed in metres per second: it pushes on the faces it hits, so a flag flaps.' }),
  F('cloth.turbulence', 'Gusts', 'float', { min: 0, max: 2, step: 0.05, tip: 'How unsteady the wind is.' }),
  F('cloth.friction', 'Friction', 'float', { min: 0, max: 1, step: 0.05, tip: 'How much it grips what it lies on.' }),
  F('cloth.thickness', 'Thickness', 'float', { min: 0.001, max: 0.1, step: 0.001, tip: 'How far it stays from colliders (metres).' }),
  F('cloth.pressure', 'Pressure', 'float', { min: 0, max: 3, step: 0.05, def: 0, tip: 'Closed meshes only (a sphere, a box, a pillow): air inside. 0 crumples like an empty bag, 1 keeps its volume (a cushion), more inflates it (a balloon). Open cloth (a plane) ignores it.' }),
  F('cloth.floor', 'Floor at 0', 'bool', { tip: 'It lands on the ground plane (y = 0).' }),
  F('cloth.quality', 'Quality', 'select', { options: [['draft', 'Draft (fast)'], ['normal', 'Normal'], ['high', 'High (stiffer, slower)']], adv: true }),
  F('cloth.godot', 'In Godot', 'select', { def: 'live', options: [['live', 'Live (SoftBody3D, reacts in the game)'], ['baked', 'Baked (this exact motion, in a loop)']], tip: 'Live: Godot simulates the cloth itself while the game runs (it reacts to the player, but its solver differs a little and wind gusts are not kept). Baked: the motion you see here, wind and all, played as an animation. Blender, Unreal, Houdini and glTF always get it baked.' }),
];
export const HAIR_FIELDS = [
  F('hair.count', 'Strands', 'int', { min: 1, max: 4000, step: 10, tip: 'How many strands are simulated. Each is drawn as a thin ribbon (Godot, Unreal and Blender get the same strands).' }),
  F('hair.length', 'Length', 'float', { min: 0.01, max: 3, step: 0.01, unit: 'm' }),
  F('hair.length_random', 'Length variation', 'float', { min: 0, max: 1, step: 0.05 }),
  F('hair.segments', 'Segments', 'int', { min: 2, max: 32, step: 1, tip: 'Points per strand: more bend more smoothly, and cost more.' }),
  F('hair.cover', 'Grows on', 'select', { options: [['all', 'The whole surface'], ['top', 'The top only (a scalp)']], tip: 'Where strands grow: every face of the mesh (fur, grass, a fuzzy ball), or only its top part (hair on a head).' }),
  F('hair.region', 'Top part', 'float', { min: 0.01, max: 1, step: 0.01, show: (p) => hairCover(p.hair) === 'top', tip: 'How much of the mesh, from its top down, grows hair: 0.15 is a scalp on a head, 1 the whole height.' }),
  F('hair.facing', 'Facing up at least', 'float', { min: -1, max: 1, step: 0.05, show: (p) => hairCover(p.hair) === 'top', tip: 'Only faces pointing up at least this much grow hair (-1: every face, 0: not the underside).' }),
  F('hair.angle', 'Angle', 'float', { min: 0, max: 90, step: 1, unit: '°', def: 35, tip: 'How the strands leave the surface: 0° straight out, 90° lying flat along it (towards "Combed towards").' }),
  F('hair.comb', 'Combed towards', 'vec3', { def: [0, -1, 0], tip: 'The direction strands lean and lie (world space): 0, -1, 0 is down, 0, 0, -1 is backwards, 1, 0, 0 sideways. Each strand follows it along its own face.' }),
  F('hair.droop', 'Sag', 'float', { min: 0, max: 1, step: 0.05, tip: 'How much the strands bend down under their weight along their length: 0 stays straight, 1 hangs.' }),
  F('hair.stiffness', 'Stiffness', 'float', { min: 0, max: 1, step: 0.01, tip: 'How strongly strands keep their combed shape: low is long loose hair, high is short or gelled hair, fur.' }),
  F('hair.damping', 'Damping', 'float', { min: 0, max: 1, step: 0.01 }),
  F('hair.gravity', 'Gravity', 'float', { min: 0, max: 4, step: 0.05 }),
  F('hair.wind', 'Wind', 'vec3', { tip: 'Metres per second.' }),
  F('hair.turbulence', 'Gusts', 'float', { min: 0, max: 2, step: 0.05 }),
  F('hair.width', 'Width', 'float', { min: 0.0005, max: 0.05, step: 0.0005, unit: 'm', tip: 'Ribbon width at the root (it tapers to the tip).' }),
  F('hair.root_color', 'Root colour', 'color'), F('hair.tip_color', 'Tip colour', 'color'),
  F('hair.seed', 'Seed', 'int', { min: 1, max: 9999, step: 1, adv: true, tip: 'Changes where the strands grow.' }),
  F('hair.floor', 'Floor at 0', 'bool'),
  F('hair.godot', 'In Godot', 'select', { def: 'live', options: [['live', 'Live (follows the character)'], ['baked', 'Baked (this exact motion, in a loop)']], tip: 'Live: diffuser_hair.gd runs this solver in the game and follows the mesh as it moves. Baked: the motion you see here played as an animation (for a mesh that stays put). Other engines always get it baked.' }),
];
export const clothOn = (n) => !!(n?.type === 'MeshInstance3D' && n.props.cloth?.enabled);
export const hairOn = (n) => !!((n?.type === 'MeshInstance3D' || n?.type === 'Instance') && n.props.hair?.enabled);
export const cloth = (n) => ({ ...CLOTH_DEFAULTS, ...(n.props.cloth || {}) });
// projects saved before "Grows on" and "Angle" keep their look: the top part, and the old combed shape (angle null)
const hairCover = (h) => h?.cover || (h && 'region' in h ? 'top' : 'all');
export const hair = (n) => { const h = n.props.hair || {}; return { ...HAIR_DEFAULTS, ...h, cover: hairCover(n.props.hair), angle: 'angle' in h || !('region' in h) ? (h.angle ?? HAIR_DEFAULTS.angle) : null }; };
export const softNodes = () => Object.values(nodes()).filter((n) => clothOn(n) || hairOn(n));

// ---------------------------------------------------------------- small helpers
function rng(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const C3 = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

/** the node's mesh in its own space (welded): { pos, uv, idx } */
export function restMesh(id) {
  const c = contentOf(id); if (!c) return null;
  const w = c.parent; w.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(w.matrixWorld).invert();
  const P3 = [], UV = [], IX = []; const map = new Map(); const v = new THREE.Vector3();
  c.traverse((o) => {
    if (!o.isMesh || o.userData.pick || o.userData.glyph || o.userData.helper || o.isInstancedMesh) return;
    const g = o.geometry, pos = g.attributes.position; if (!pos) return; const uv = g.attributes.uv;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); const local = [];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m); const k = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      let j = map.get(k); if (j === undefined) { j = P3.length / 3; map.set(k, j); P3.push(v.x, v.y, v.z); UV.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0); }
      local.push(j);
    }
    const ix = g.index ? g.index.array : null; const nt = (ix ? ix.length : pos.count) / 3;
    for (let t = 0; t < nt; t++) { const a = local[ix ? ix[3 * t] : 3 * t], b = local[ix ? ix[3 * t + 1] : 3 * t + 1], d = local[ix ? ix[3 * t + 2] : 3 * t + 2]; if (a !== b && b !== d && a !== d) IX.push(a, b, d); }
  });
  if (!IX.length) return null;
  return { pos: new Float32Array(P3), uv: new Float32Array(UV), idx: new Uint32Array(IX) };
}

// ---------------------------------------------------------------- colliders (analytic shapes, moving with the animation)
const boundsCache = new Map();
function localBounds(id) {
  const c = contentOf(id); if (!c) return null; const key = c.uuid + c.children.length; const hit = boundsCache.get(id); if (hit?.key === key) return hit.b;
  const w = c.parent; w.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(w.matrixWorld).invert(); const b = new THREE.Box3(); const bb = new THREE.Box3();
  c.traverse((o) => { if (o.isMesh && !o.userData.pick && !o.userData.glyph && !o.userData.helper && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); bb.copy(o.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); b.union(bb); } });
  boundsCache.set(id, { key, b }); return b;
}
// ---------- any mesh as a collider: a signed distance grid in the mesh's own space ----------
const sdfCache = new Map();   // nodeId -> { key, sdf }
function sdfOf(n) {
  const t = colliderTris(n); if (!t?.tris.length) return null; const hit = sdfCache.get(n.id); if (hit?.key === t.key) return hit.sdf;
  const b = new THREE.Box3().setFromArray(t.tris); const sz = b.getSize(new THREE.Vector3()); const h = Math.max(sz.x, sz.y, sz.z, 1e-3) / 64; b.expandByScalar(4 * h); b.getSize(sz);
  const dim = { nx: Math.ceil(sz.x / h), ny: Math.ceil(sz.y / h), nz: Math.ceil(sz.z / h), h, ox: b.min.x, oy: b.min.y, oz: b.min.z };
  const sdf = { ...dim, phi: meshSDF(dim, t.tris, t.closed, 0) }; sdfCache.set(n.id, { key: t.key, sdf }); return sdf;
}
function sampleSDF(g, x, y, z) {
  const fx = (x - g.ox) / g.h - 0.5, fy = (y - g.oy) / g.h - 0.5, fz = (z - g.oz) / g.h - 0.5; if (fx < 0 || fy < 0 || fz < 0 || fx >= g.nx - 1 || fy >= g.ny - 1 || fz >= g.nz - 1) return 3 * g.h;
  const i = fx | 0, j = fy | 0, k = fz | 0, tx = fx - i, ty = fy - j, tz = fz - k, f = g.phi, sy = g.nx, sz = g.nx * g.ny, a = i + sy * j + sz * k;
  const l = (p, q, t) => p + (q - p) * t; return l(l(l(f[a], f[a + 1], tx), l(f[a + sy], f[a + sy + 1], tx), ty), l(l(f[a + sz], f[a + sz + 1], tx), l(f[a + sz + sy], f[a + sz + sy + 1], tx), ty), tz);
}
// fur keeps things off the skin: about as far as its strands stand up
const furPad = (n) => { if (!furOn(n)) return 0; const p = fur(n); return 0.9 * p.length * Math.max(0.25, Math.cos(p.angle * Math.PI / 180)); };
const ROUND = { SphereMesh: 1, BoxMesh: 1, CapsuleMesh: 1, CylinderMesh: 1, PlaneMesh: 1 };
/** every collider at evaluated time `ev`, in world space; `skip`: the simulated node itself */
function collidersAt(ev, skip, only = null) {
  const out = []; const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const n of only ? [only] : Object.values(nodes())) {
    if (!only && n.id === skip) continue;
    if (clothOn(n)) continue;   // another cloth is not a solid
    const isForce = /^GPUParticlesCollision(Sphere|Box)3D$/.test(n.type);
    if (!only && !isForce && !isCollider(n)) continue;
    const M = worldMatrix(n.id, ev); M.decompose(p, q, s); const thick = (n.props.collider?.thickness || 0) + furPad(n);
    const R = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
    const box = (c, h) => out.push({ k: 'box', c: c.toArray(), h, R: R.elements.slice() });
    if (n.type === 'GPUParticlesCollisionSphere3D') { out.push({ k: 'sphere', c: p.toArray(), r: (n.props.radius || 1) * Math.max(s.x, s.y, s.z) }); continue; }
    if (n.type === 'GPUParticlesCollisionBox3D') { box(p, (n.props.size || [2, 2, 2]).map((v, i) => v * s.getComponent(i) / 2)); continue; }
    const m = n.type === 'MeshInstance3D' ? n.props.mesh : null;
    // text, booleans, models, cones, rings: their real shape
    if (!only && (!ROUND[m?.type] || customShape(n) || (m.type === 'CylinderMesh' && m.top_radius !== m.bottom_radius))) {
      const g = sdfOf(n); if (g) { const sc = (s.x + s.y + s.z) / 3; out.push({ k: 'sdf', g, c: p.toArray(), inv: new THREE.Matrix4().copy(M).invert().elements, N: new THREE.Matrix3().getNormalMatrix(M).elements, s: sc, pad: thick }); continue; }
    }
    if (m?.type === 'SphereMesh') out.push({ k: 'sphere', c: p.toArray(), r: m.radius * Math.max(s.x, s.y, s.z) + thick });
    else if (m?.type === 'BoxMesh') box(p, m.size.map((v, i) => v * s.getComponent(i) / 2 + thick));
    else if (m?.type === 'CapsuleMesh' || m?.type === 'CylinderMesh') {
      const r = (m.radius ?? Math.max(m.top_radius ?? 0.5, m.bottom_radius ?? 0.5)) * Math.max(s.x, s.z) + thick, hh = (m.height ?? 2) * s.y / 2;
      const ax = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      out.push({ k: m.type === 'CapsuleMesh' ? 'capsule' : 'cyl', c: p.toArray(), a: ax.toArray(), r, hh: m.type === 'CapsuleMesh' ? Math.max(0, hh - r) : hh });
    } else {   // anything else: the box around it
      const b = localBounds(n.id); if (!b || b.isEmpty()) continue;
      const c = b.getCenter(new THREE.Vector3()).applyMatrix4(M); box(c, [0, 1, 2].map((i) => (b.max.getComponent(i) - b.min.getComponent(i)) / 2 * s.getComponent(i) + thick));
    }
  }
  return out;
}

// ---------------------------------------------------------------- the solver
// x: positions (world), o: previous positions, w: inverse masses; distance constraints ca/cb/cr with stiffness group cg
class Solver {
  constructor(n, cons, groups) {
    this.n = n; this.x = new Float32Array(3 * n); this.o = new Float32Array(3 * n); this.w = new Float32Array(n).fill(1);
    this.ca = new Uint32Array(cons.map((c) => c[0])); this.cb = new Uint32Array(cons.map((c) => c[1])); this.cr = new Float32Array(cons.map((c) => c[2])); this.cg = new Uint8Array(cons.map((c) => c[3]));
    this.k = groups;   // stiffness per group (0..1, per iteration)
  }
  project(iters) {
    const { x, w, ca, cb, cr, cg } = this; const kk = this.k.map((k) => 1 - Math.pow(1 - Math.min(0.999, k), 1 / iters));
    for (let it = 0; it < iters; it++) {
      for (let c = 0; c < ca.length; c++) {
        const a = ca[c], b = cb[c], wa = w[a], wb = w[b], ws = wa + wb; if (!ws) continue;
        const dx = x[3 * b] - x[3 * a], dy = x[3 * b + 1] - x[3 * a + 1], dz = x[3 * b + 2] - x[3 * a + 2]; const L = Math.sqrt(dx * dx + dy * dy + dz * dz); if (L < 1e-9) continue;
        const s = (L - cr[c]) / (L * ws) * kk[cg[c]];
        x[3 * a] += wa * s * dx; x[3 * a + 1] += wa * s * dy; x[3 * a + 2] += wa * s * dz;
        x[3 * b] -= wb * s * dx; x[3 * b + 1] -= wb * s * dy; x[3 * b + 2] -= wb * s * dz;
      }
    }
  }
  // pushes points out of the colliders (and the floor), with friction against their previous position. Cloth also
  // tests the middle of every edge (edges = this.ce): a box corner between two vertices no longer pokes through.
  collide(cols, thick, fr, floor) {
    const { x, o, w, n } = this; const P = [0, 0, 0, 0];
    const push = (i, nx, ny, nz, depth) => {
      x[3 * i] += nx * depth; x[3 * i + 1] += ny * depth; x[3 * i + 2] += nz * depth;
      if (fr > 0) { const vx = x[3 * i] - o[3 * i], vy = x[3 * i + 1] - o[3 * i + 1], vz = x[3 * i + 2] - o[3 * i + 2]; const vn = vx * nx + vy * ny + vz * nz; x[3 * i] -= (vx - vn * nx) * fr; x[3 * i + 1] -= (vy - vn * ny) * fr; x[3 * i + 2] -= (vz - vn * nz) * fr; }
    };
    for (let i = 0; i < n; i++) {
      if (!w[i]) continue;
      if (floor && x[3 * i + 1] < thick) push(i, 0, 1, 0, thick - x[3 * i + 1]);
      for (const c of cols) if (penetration(x[3 * i], x[3 * i + 1], x[3 * i + 2], c, thick, P)) push(i, P[0], P[1], P[2], P[3]);
    }
    const ce = this.ce; if (!ce || !cols.length) return;
    for (let k = 0; k < ce.length; k += 2) {
      const a = ce[k], b = ce[k + 1]; const ws = w[a] + w[b]; if (!ws) continue;
      const mx = (x[3 * a] + x[3 * b]) / 2, my = (x[3 * a + 1] + x[3 * b + 1]) / 2, mz = (x[3 * a + 2] + x[3 * b + 2]) / 2;
      for (const c of cols) if (penetration(mx, my, mz, c, thick, P)) {
        // moving both ends by the depth moves the middle by the depth (a pinned end stays: the other moves twice as far)
        const ka = 2 * w[a] / ws, kb = 2 * w[b] / ws;
        if (ka) push(a, P[0], P[1], P[2], P[3] * ka); if (kb) push(b, P[0], P[1], P[2], P[3] * kb);
      }
    }
  }
}
// ---------- cloth on cloth: the later one in the scene lies on the earlier one ----------
const clothList = () => Object.values(nodes()).filter(clothOn);
const clothsBefore = (n) => { const l = clothList(); return l.slice(0, Math.max(0, l.indexOf(n))); };
/** the other cloth at one moment: points, normals and a hash of them */
function sheet(e, X) {
  const I = e.sim.mesh.idx, N = new Float32Array(X.length); const R = e.sim.edge * (e.sim.scale || 1) * 1.1;
  for (let t = 0; t < I.length; t += 3) { const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2]; const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2]; const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; for (const v of [a, b, c]) { N[v] += nx; N[v + 1] += ny; N[v + 2] += nz; } }
  for (let i = 0; i < N.length; i += 3) { const L = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= L; N[i + 1] /= L; N[i + 2] /= L; }
  const H = new Map(); for (let i = 0; i < X.length; i += 3) { const k = cellKey(Math.floor(X[i] / R), Math.floor(X[i + 1] / R), Math.floor(X[i + 2] / R)); const l = H.get(k); if (l) l.push(i); else H.set(k, [i]); }
  return { X, N, H, R };
}
const cellKey = (i, j, k) => (i + 5e4) * 1e10 + (j + 5e4) * 1e5 + (k + 5e4);
/** keeps solver s on the side of the sheet it was on (its previous positions against the sheet's) */
function onSheet(s, S, prev, gap, fr) {
  const { x, o, w, n } = s; const { X, N, H, R } = S;
  for (let q = 0; q < n; q++) {
    if (!w[q]) continue; const i = 3 * q; const ci = Math.floor(x[i] / R), cj = Math.floor(x[i + 1] / R), ck = Math.floor(x[i + 2] / R); let best = R * R, b = -1;
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (let d = -1; d <= 1; d++) { const l = H.get(cellKey(ci + a, cj + c, ck + d)); if (l) for (const v of l) { const D = (x[i] - X[v]) ** 2 + (x[i + 1] - X[v + 1]) ** 2 + (x[i + 2] - X[v + 2]) ** 2; if (D < best) { best = D; b = v; } } }
    if (b < 0) continue; const nx = N[b], ny = N[b + 1], nz = N[b + 2];
    const was = (o[i] - prev[b]) * nx + (o[i + 1] - prev[b + 1]) * ny + (o[i + 2] - prev[b + 2]) * nz, sg = was < 0 ? -1 : 1; const d = ((x[i] - X[b]) * nx + (x[i + 1] - X[b + 1]) * ny + (x[i + 2] - X[b + 2]) * nz) * sg; if (d >= gap) continue;
    const m = (gap - d) * sg; x[i] += nx * m; x[i + 1] += ny * m; x[i + 2] += nz * m;
    // friction against the sheet's own motion
    const vx = x[i] - o[i] - (X[b] - prev[b]), vy = x[i + 1] - o[i + 1] - (X[b + 1] - prev[b + 1]), vz = x[i + 2] - o[i + 2] - (X[b + 2] - prev[b + 2]), vn = vx * nx + vy * ny + vz * nz; x[i] -= (vx - vn * nx) * fr; x[i + 1] -= (vy - vn * ny) * fr; x[i + 2] -= (vz - vn * nz) * fr;
  }
}
// how deep point p is inside collider c (grown by thick): fills out = [nx, ny, nz, depth] and returns true when inside
function penetration(px, py, pz, c, thick, out) {
  if (c.k === 'sdf') {
    const e = c.inv, g = c.g; const x = e[0] * px + e[4] * py + e[8] * pz + e[12], y = e[1] * px + e[5] * py + e[9] * pz + e[13], z = e[2] * px + e[6] * py + e[10] * pz + e[14];
    const T = Math.min((thick + c.pad) / c.s, 2.8 * g.h), d = sampleSDF(g, x, y, z); if (d >= T) return false;
    for (const h of [g.h, 3 * g.h, 8 * g.h]) {   // deep inside, the field is flat: wider steps find the way out
      const gx = sampleSDF(g, x + h, y, z) - sampleSDF(g, x - h, y, z), gy = sampleSDF(g, x, y + h, z) - sampleSDF(g, x, y - h, z), gz = sampleSDF(g, x, y, z + h) - sampleSDF(g, x, y, z - h); if (Math.hypot(gx, gy, gz) < 1e-6) continue;
      const N = c.N, nx = N[0] * gx + N[3] * gy + N[6] * gz, ny = N[1] * gx + N[4] * gy + N[7] * gz, nz = N[2] * gx + N[5] * gy + N[8] * gz, L = Math.hypot(nx, ny, nz); out[0] = nx / L; out[1] = ny / L; out[2] = nz / L; out[3] = (T - d) * c.s; return true;
    }
    return false;
  }
  const dx = px - c.c[0], dy = py - c.c[1], dz = pz - c.c[2];
  if (c.k === 'sphere') { const L = Math.hypot(dx, dy, dz), R = c.r + thick; if (L < R && L > 1e-9) { out[0] = dx / L; out[1] = dy / L; out[2] = dz / L; out[3] = R - L; return true; } return false; }
  if (c.k === 'box') {
    const e = c.R; let best = Infinity, ax = -1, sg = 1;
    for (let a = 0; a < 3; a++) { const l = dx * e[3 * a] + dy * e[3 * a + 1] + dz * e[3 * a + 2]; const pen = c.h[a] + thick - Math.abs(l); if (pen <= 0) return false; if (pen < best) { best = pen; ax = a; sg = l < 0 ? -1 : 1; } }
    out[0] = e[3 * ax] * sg; out[1] = e[3 * ax + 1] * sg; out[2] = e[3 * ax + 2] * sg; out[3] = best; return true;
  }
  // capsule / cylinder along axis a
  const t = dx * c.a[0] + dy * c.a[1] + dz * c.a[2]; const R = c.r + thick;
  if (c.k === 'capsule') { const tc = Math.max(-c.hh, Math.min(c.hh, t)); const rx = dx - c.a[0] * tc, ry = dy - c.a[1] * tc, rz = dz - c.a[2] * tc; const L = Math.hypot(rx, ry, rz); if (L < R && L > 1e-9) { out[0] = rx / L; out[1] = ry / L; out[2] = rz / L; out[3] = R - L; return true; } return false; }
  if (Math.abs(t) >= c.hh + thick) return false;
  const rx = dx - c.a[0] * t, ry = dy - c.a[1] * t, rz = dz - c.a[2] * t; const L = Math.hypot(rx, ry, rz); if (L >= R) return false;
  const side = R - L, cap = c.hh + thick - Math.abs(t);
  if (side < cap && L > 1e-9) { out[0] = rx / L; out[1] = ry / L; out[2] = rz / L; out[3] = side; return true; }
  const sg = t < 0 ? -1 : 1; out[0] = c.a[0] * sg; out[1] = c.a[1] * sg; out[2] = c.a[2] * sg; out[3] = cap; return true;
}
// Wind3D nodes at evaluated time `ev`: velocity (along the node's -Z) and, for a box, world -> box space
export function windsAt(ev) {
  const out = [];
  for (const n of Object.values(nodes())) {
    if (n.type !== 'Wind3D' || n.visible === false || !(n.props.strength > 0)) continue;
    const M = worldMatrix(n.id, ev); const d = new THREE.Vector3(0, 0, -1).transformDirection(M).multiplyScalar(n.props.strength);
    const w = { v: d.toArray(), k: n.props.turbulence ?? 0.5, ph: (n.id.charCodeAt(0) || 0) * 0.37 };
    if (n.props.shape === 'box') { w.inv = new THREE.Matrix4().copy(M).invert().elements; w.h = (n.props.size || [6, 6, 6]).map((v) => v / 2); }
    out.push(w);
  }
  return out;
}
/** the wind at a point: the cloth's or hair's own wind plus every Wind3D that reaches it; fills out[0..2] */
function windAt(t, x, y, z, own, ownK, fields, out) {
  let g = gust(t, x, y, z, ownK); out[0] = own[0] * g; out[1] = own[1] * g; out[2] = own[2] * g;
  for (const f of fields) {
    if (f.inv) { const e = f.inv; const lx = e[0] * x + e[4] * y + e[8] * z + e[12], ly = e[1] * x + e[5] * y + e[9] * z + e[13], lz = e[2] * x + e[6] * y + e[10] * z + e[14]; if (Math.abs(lx) > f.h[0] || Math.abs(ly) > f.h[1] || Math.abs(lz) > f.h[2]) continue; }
    g = gust(t + f.ph, x, y, z, f.k); out[0] += f.v[0] * g; out[1] += f.v[1] * g; out[2] += f.v[2] * g;
  }
  return out;
}
/** the wind reaching a node's middle at time t (its own plus the Wind3D nodes), without gusts: { v, gust: how gusty } */
export function steadyWind(n, own, t) {
  const ev = evAt(t), f = windsAt(ev); const o = new THREE.Vector3().setFromMatrixPosition(worldMatrix(n.id, ev)); const v = [0, 0, 0]; windAt(t, o.x, o.y, o.z, own || [0, 0, 0], 0, f.map((x) => ({ ...x, k: 0 })), v);
  return { v, gust: f.length ? Math.max(...f.map((x) => x.k)) : null };
}
/** a constant wind for Godot's live hair script: its own wind plus the Wind3D nodes reaching the node at frame 0 */
export function windForGodot(n) {
  const p = hair(n); const o = new THREE.Vector3().setFromMatrixPosition(worldMatrix(n.id, evAt(0))); const W = [0, 0, 0];
  windAt(0, o.x, o.y, o.z, p.wind || [0, 0, 0], 0, windsAt(evAt(0)).map((f) => ({ ...f, k: 0 })), W); return W;
}
// signed volume of a closed triangle mesh at positions x
function volumeOf(x, I) { let v = 0; for (let t = 0; t < I.length; t += 3) { const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2]; v += x[a] * (x[b + 1] * x[c + 2] - x[b + 2] * x[c + 1]) + x[a + 1] * (x[b + 2] * x[c] - x[b] * x[c + 2]) + x[a + 2] * (x[b] * x[c + 1] - x[b + 1] * x[c]); } return v / 6; }
// pressure: one position-based volume constraint (C = V - target), moving every free vertex along its volume gradient
function keepVolume(s, I, target, k) {
  const { x, w } = s; const g = new Float32Array(x.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2];
    g[a] += (x[b + 1] * x[c + 2] - x[b + 2] * x[c + 1]) / 6; g[a + 1] += (x[b + 2] * x[c] - x[b] * x[c + 2]) / 6; g[a + 2] += (x[b] * x[c + 1] - x[b + 1] * x[c]) / 6;
    g[b] += (x[c + 1] * x[a + 2] - x[c + 2] * x[a + 1]) / 6; g[b + 1] += (x[c + 2] * x[a] - x[c] * x[a + 2]) / 6; g[b + 2] += (x[c] * x[a + 1] - x[c + 1] * x[a]) / 6;
    g[c] += (x[a + 1] * x[b + 2] - x[a + 2] * x[b + 1]) / 6; g[c + 1] += (x[a + 2] * x[b] - x[a] * x[b + 2]) / 6; g[c + 2] += (x[a] * x[b + 1] - x[a + 1] * x[b]) / 6;
  }
  let den = 0; for (let i = 0; i < s.n; i++) den += w[i] * (g[3 * i] ** 2 + g[3 * i + 1] ** 2 + g[3 * i + 2] ** 2); if (den < 1e-12) return;
  const lam = -(volumeOf(x, I) - target) / den * k;
  for (let i = 0; i < s.n; i++) if (w[i]) { x[3 * i] += lam * w[i] * g[3 * i]; x[3 * i + 1] += lam * w[i] * g[3 * i + 1]; x[3 * i + 2] += lam * w[i] * g[3 * i + 2]; }
}
// a smooth, deterministic gust factor
const gust = (t, x, y, z, k) => 1 + k * (0.6 * Math.sin(1.7 * t + 1.3 * x + 0.4 * z) * Math.cos(2.3 * t + 1.1 * z + 0.7 * y) + 0.4 * Math.sin(4.1 * t + 2.9 * x - 1.7 * y));
const QUALITY = { draft: [4, 3], normal: [8, 4], high: [12, 8] };   // substeps per frame, iterations per substep

// ---------------------------------------------------------------- building a simulation for a node
function evAt(t) { return evalAt(t, exportAnim()); }
const xform = (M, src, dst) => { const e = M.elements; for (let i = 0; i < src.length; i += 3) { const x = src[i], y = src[i + 1], z = src[i + 2]; dst[i] = e[0] * x + e[4] * y + e[8] * z + e[12]; dst[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; dst[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; } return dst; };

/** which vertices are pinned (cloth): the top band of the mesh as it stands at frame 0 (the same rule as diffuser_cloth.gd) */
export function pinnedOf(pos, M, mode) {
  if (mode === 'none') return [];
  const W = xform(M, pos, new Float32Array(pos.length)); let top = -Infinity, bot = Infinity;
  for (let i = 1; i < W.length; i += 3) { top = Math.max(top, W[i]); bot = Math.min(bot, W[i]); }
  if (top - bot < 1e-4) return [];   // lying flat: nothing is "the top"
  const band = Math.max(1e-3, (top - bot) * 0.01); const ids = []; for (let i = 0; i < W.length / 3; i++) if (W[3 * i + 1] >= top - band) ids.push(i);
  if (mode !== 'corners' || ids.length < 2) return ids;
  let sx = [Infinity, -Infinity], sz = [Infinity, -Infinity]; for (const i of ids) { sx = [Math.min(sx[0], W[3 * i]), Math.max(sx[1], W[3 * i])]; sz = [Math.min(sz[0], W[3 * i + 2]), Math.max(sz[1], W[3 * i + 2])]; }
  const a = sx[1] - sx[0] >= sz[1] - sz[0] ? 0 : 2; let lo = ids[0], hi = ids[0];
  for (const i of ids) { if (W[3 * i + a] < W[3 * lo + a]) lo = i; if (W[3 * i + a] > W[3 * hi + a]) hi = i; }
  return [lo, hi];
}

function buildCloth(n) {
  const p = cloth(n); const m = restMesh(n.id); if (!m) return null;
  const nv = m.pos.length / 3; const cons = []; const edges = new Map(); const ek = (a, b) => (a < b ? a * nv + b : b * nv + a);
  const len = (a, b) => Math.hypot(m.pos[3 * a] - m.pos[3 * b], m.pos[3 * a + 1] - m.pos[3 * b + 1], m.pos[3 * a + 2] - m.pos[3 * b + 2]);
  let area = 0;
  for (let t = 0; t < m.idx.length; t += 3) {
    const v = [m.idx[t], m.idx[t + 1], m.idx[t + 2]];
    for (let e = 0; e < 3; e++) { const a = v[e], b = v[(e + 1) % 3], c = v[(e + 2) % 3]; const k = ek(a, b); const hit = edges.get(k); if (hit === undefined) { edges.set(k, c); cons.push([a, b, len(a, b), 0]); } else if (hit >= 0) { cons.push([hit, c, len(hit, c), 1]); edges.set(k, -1); } }
    const A = new THREE.Vector3(m.pos[3 * v[0]], m.pos[3 * v[0] + 1], m.pos[3 * v[0] + 2]), B = new THREE.Vector3(m.pos[3 * v[1]], m.pos[3 * v[1] + 1], m.pos[3 * v[1] + 2]), C = new THREE.Vector3(m.pos[3 * v[2]], m.pos[3 * v[2] + 1], m.pos[3 * v[2] + 2]);
    area += B.sub(A).cross(C.sub(A)).length() / 2;
  }
  const s = new Solver(nv, cons, [p.stiffness, p.bend * 0.5]);
  const ed = cons.filter((c) => c[3] === 0); s.ce = new Uint32Array(ed.flatMap((c) => [c[0], c[1]]));
  const closed = [...edges.values()].every((v) => v === -1);   // every edge between two faces: a closed surface (it can hold air)
  const edge = ed.length ? ed.reduce((t, c) => t + c[2], 0) / ed.length : 0;   // mean edge length (local space)
  return { kind: 'cloth', p, mesh: m, solver: s, vmass: Math.max(1e-6, p.mass * area / nv), area, edge, closed };
}

/** hair strands of a node (deterministic): roots and rest points in the node's own space, and the head sphere */
export function hairRest(n) {
  const p = hair(n); const m = restMesh(n.id); if (!m) return null;
  const M0 = worldMatrix(n.id, evAt(0)); const up = new THREE.Vector3(0, 1, 0).transformDirection(new THREE.Matrix4().copy(M0).invert()).normalize();   // world up, in local space
  const down = up.clone().negate(); const back = new THREE.Vector3(0, 0, -1).transformDirection(new THREE.Matrix4().copy(M0).invert()).normalize();   // world -Z: behind a character facing +Z
  const W0 = xform(M0, m.pos, new Float32Array(m.pos.length)); let top = -Infinity, bot = Infinity; for (let i = 1; i < W0.length; i += 3) { top = Math.max(top, W0[i]); bot = Math.min(bot, W0[i]); }
  const all = p.cover !== 'top'; const cut = all ? -Infinity : top - (top - bot) * p.region;
  // faces that grow hair, by area
  const tris = []; let total = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let t = 0; t < m.idx.length; t += 3) {
    const [i, j, k] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]];
    if (Math.max(W0[3 * i + 1], W0[3 * j + 1], W0[3 * k + 1]) < cut) continue;
    a.fromArray(m.pos, 3 * i); b.fromArray(m.pos, 3 * j); c.fromArray(m.pos, 3 * k); nn.subVectors(b, a).cross(c.clone().sub(a)); const ar = nn.length() / 2; if (ar < 1e-12) continue; nn.normalize();
    if (!all && nn.dot(up) < p.facing) continue;
    total += ar; tris.push([i, j, k, total, nn.toArray()]);
  }
  const combW = new THREE.Vector3().fromArray(p.comb || [0, -1, 0]); const comb0 = (combW.lengthSq() > 1e-8 ? combW : new THREE.Vector3(0, -1, 0)).transformDirection(new THREE.Matrix4().copy(M0).invert()).normalize();   // "Combed towards", in local space
  const tilt = p.angle == null ? null : Math.max(0, Math.min(90, p.angle)) * Math.PI / 180;
  if (!tris.length) return { p, strands: 0, S: p.segments, rest: new Float32Array(0), nrm: new Float32Array(0), head: null };
  const R = rng(p.seed * 7919 + 13); const S = Math.max(2, Math.round(p.segments)); const N = Math.max(1, Math.round(p.count));
  const rest = new Float32Array(N * (S + 1) * 3), nrm = new Float32Array(N * 3); const box = new THREE.Box3();
  for (let s = 0; s < N; s++) {
    const r = R() * total; let lo = 0, hi = tris.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (tris[mid][3] < r) lo = mid + 1; else hi = mid; }
    const [i, j, k, , fn] = tris[lo]; let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    a.fromArray(m.pos, 3 * i); b.fromArray(m.pos, 3 * j); c.fromArray(m.pos, 3 * k); const root = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v); box.expandByPoint(root);
    const n0 = new THREE.Vector3().fromArray(fn); nrm.set(fn, 3 * s);
    // combed: along the surface, downhill (from the crown, towards the back of the head)
    const lean = tilt == null ? down : comb0;
    const comb = lean.clone().addScaledVector(n0, -lean.dot(n0)); if (comb.lengthSq() < 0.02) comb.copy(back).addScaledVector(n0, -back.dot(n0)); if (comb.lengthSq() < 0.02) comb.set(1, 0, 0).addScaledVector(n0, -n0.x); comb.normalize();
    const base = tilt == null ? null : n0.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(comb, Math.sin(tilt));   // leaves the surface at "Angle"
    const L = p.length * (1 - p.length_random * R()); const seg = L / S; const pt = root.clone();
    for (let q = 0; q <= S; q++) {
      if (q) { const f = q / S; const dir = base ? base.clone().addScaledVector(down, p.droop * f * 1.5) : n0.clone().lerp(comb, p.droop).addScaledVector(down, p.droop * f); if (dir.lengthSq() < 1e-8) dir.copy(down); pt.addScaledVector(dir.normalize(), seg); }
      rest.set([pt.x, pt.y, pt.z], 3 * (s * (S + 1) + q));
    }
  }
  // the head: a sphere under the scalp, so strands lie on it instead of going through (a scalp only: on a whole
  // surface the mesh itself is the collider, when it is one)
  const sz = box.getSize(new THREE.Vector3()); const hr = Math.max(sz.x, sz.z) * 0.5 * 0.98; const ctr = box.getCenter(new THREE.Vector3()); const head = !all && hr > 1e-3 ? { c: ctr.addScaledVector(up, box.max.clone().sub(box.getCenter(new THREE.Vector3())).dot(up) - hr).toArray(), r: hr } : null;
  return { p, strands: N, S, rest, nrm, head };
}

function buildHair(n) {
  const H = hairRest(n); if (!H || !H.strands) return H ? { kind: 'hair', empty: true, H } : null;
  const { strands: N, S, rest } = H; const cons = [];
  for (let s = 0; s < N; s++) for (let q = 0; q < S; q++) {
    const i = s * (S + 1) + q; const d = (a, b) => Math.hypot(rest[3 * a] - rest[3 * b], rest[3 * a + 1] - rest[3 * b + 1], rest[3 * a + 2] - rest[3 * b + 2]);
    cons.push([i, i + 1, d(i, i + 1), 0]); if (q < S - 1) cons.push([i, i + 2, d(i, i + 2), 1]);
  }
  const s = new Solver(N * (S + 1), cons, [1, 0.15 + 0.6 * H.p.stiffness]);
  for (let st = 0; st < N; st++) s.w[st * (S + 1)] = 0;
  return { kind: 'hair', p: H.p, H, solver: s };
}

// ---------------------------------------------------------------- cache: frames along the timeline, computed on demand
const sims = new Map();   // nodeId -> { key, sim, frames: Float32Array[], fps, total, done }
let rev = 0; bus.on('dirty', () => { rev++; });
const meshId = (id) => { let u = ''; contentOf(id)?.traverse((o) => { if (o.isMesh && !o.userData.pick && !o.userData.glyph) u += o.geometry.uuid; }); return u; };
/** a mesh's geometry was rebuilt (text, booleans): the simulations check their inputs again */
export const touchSoft = () => { rev++; };
function inputKey(n) {
  const { fps, length } = bakeSettings(); const anim = exportAnim();
  const cols = Object.values(nodes()).filter((x) => x.id !== n.id && (isCollider(x) || /^GPUParticlesCollision/.test(x.type) || x.type === 'Wind3D')).map((x) => [x.id, x.pos, x.rot, x.scl, x.parent, x.props.mesh, x.props.collider, furPad(x), customShape(x) ? meshId(x.id) : 0, x.type === 'Wind3D' ? [x.props, x.visible] : 0]);
  if (clothOn(n)) for (const c of clothsBefore(n)) cols.push(entry(c).key);
  return JSON.stringify([n.type, n.props.cloth, n.props.hair, n.props.mesh, customShape(n) ? meshId(n.id) : 0, n.props.asset, n.pos, n.rot, n.scl, n.parent, fps, length, anim?.id, anim?.tracks?.length, JSON.stringify(anim?.tracks || []).length, cols, P.doc.physics?.auto_colliders]);
}
function entry(n) {
  let e = sims.get(n.id);
  if (e && e.rev === rev && e.contentId === contentOf(n.id)?.uuid) return e;
  const key = inputKey(n) + (contentOf(n.id)?.uuid || '');
  if (e && e.key === key) { e.rev = rev; return e; }
  const { fps, length } = bakeSettings(); const total = Math.max(2, Math.round(length * fps) + 1);
  const sim = clothOn(n) ? buildCloth(n) : hairOn(n) ? buildHair(n) : null;
  e = { key, rev, contentId: contentOf(n.id)?.uuid, sim, frames: [], fps, total, done: !sim || sim.empty, nodeId: n.id };
  sims.set(n.id, e); bus.emit('soft-progress', n.id); return e;
}
// one frame step (frame f-1 -> f)
function step(e, f) {
  const { sim, fps } = e; const s = sim.solver; const p = sim.p; const n = node(e.nodeId);
  const [sub, iters] = QUALITY[p.quality] || QUALITY.normal; const dt = 1 / fps, h = dt / sub; const g = -9.81 * p.gravity;
  const t1 = f / fps; const ev1 = evAt(t1); const M1 = worldMatrix(n.id, ev1); const cols = collidersAt(ev1, n.id);
  // fur on a whole primitive (sphere, box, capsule, cylinder) lies on its own mesh; other meshes would only give their box
  if (sim.kind === 'hair' && p.cover !== 'top' && /^(Sphere|Box|Capsule|Cylinder)Mesh$/.test(n.props.mesh?.type || '')) cols.push(...collidersAt(ev1, null, n));
  sim.scale ??= new THREE.Vector3().setFromMatrixScale(M1).length() / Math.sqrt(3);
  if (sim.kind === 'hair' && sim.H.head) { const c = new THREE.Vector3().fromArray(sim.H.head.c).applyMatrix4(M1); const sc = new THREE.Vector3().setFromMatrixScale(M1); cols.push({ k: 'sphere', c: c.toArray(), r: sim.H.head.r * Math.max(sc.x, sc.y, sc.z) }); }
  // targets: pinned cloth vertices / hair roots and rest shape, moving from the previous frame's place to this one's
  const restSrc = sim.kind === 'cloth' ? sim.mesh.pos : sim.H.rest;
  const T0 = e.tgt || xform(worldMatrix(n.id, evAt((f - 1) / fps)), restSrc, new Float32Array(restSrc.length)); const T1 = xform(M1, restSrc, new Float32Array(restSrc.length)); e.tgt = T1;
  const { x, o, w } = s; const nPts = s.n; const damp = Math.pow(1 - Math.min(0.99, p.damping), h * 30);
  const under = sim.kind === 'cloth' ? clothsBefore(n).map((c) => { const u = entry(c); if (!u.sim || u.sim.empty) return null; while (u.frames.length <= f && u.frames.length < u.total) nextFrame(u); return u.frames[f] ? { e: u, A: u.frames[f - 1], B: u.frames[f], last: u.frames[f - 1] } : null; }).filter(Boolean) : [];
  const wind = p.wind || [0, 0, 0]; const fields = windsAt(ev1); const windOn = fields.length > 0 || wind.some((v) => v); const W3 = [0, 0, 0];
  const ax = new Float32Array(3 * nPts);
  for (let k = 1; k <= sub; k++) {
    const a = k / sub; const t = t1 - dt + a * dt;
    ax.fill(0);
    if (windOn && sim.kind === 'cloth') {   // pressure on each face from the wind relative to the cloth
      const I = sim.mesh.idx;
      for (let q = 0; q < I.length; q += 3) {
        const i = I[q], j = I[q + 1], l = I[q + 2];
        const e1x = x[3 * j] - x[3 * i], e1y = x[3 * j + 1] - x[3 * i + 1], e1z = x[3 * j + 2] - x[3 * i + 2], e2x = x[3 * l] - x[3 * i], e2y = x[3 * l + 1] - x[3 * i + 1], e2z = x[3 * l + 2] - x[3 * i + 2];
        let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x; const A2 = Math.hypot(nx, ny, nz); if (A2 < 1e-12) continue; nx /= A2; ny /= A2; nz /= A2;
        const cx = (x[3 * i] + x[3 * j] + x[3 * l]) / 3, cy = (x[3 * i + 1] + x[3 * j + 1] + x[3 * l + 1]) / 3, cz = (x[3 * i + 2] + x[3 * j + 2] + x[3 * l + 2]) / 3;
        windAt(t, cx, cy, cz, wind, p.turbulence, fields, W3);
        const vx = (3 * cx - (o[3 * i] + o[3 * j] + o[3 * l])) / 3 / h, vy = (3 * cy - (o[3 * i + 1] + o[3 * j + 1] + o[3 * l + 1])) / 3 / h, vz = (3 * cz - (o[3 * i + 2] + o[3 * j + 2] + o[3 * l + 2])) / 3 / h;
        const rx = W3[0] - vx, ry = W3[1] - vy, rz = W3[2] - vz; const vn = rx * nx + ry * ny + rz * nz;
        const F = 0.6 * vn * Math.abs(vn) * A2 / 2 / 3 / sim.vmass;   // ½ ρ Cd A (v·n)|v·n|, per vertex
        for (const v of [i, j, l]) { ax[3 * v] += F * nx; ax[3 * v + 1] += F * ny; ax[3 * v + 2] += F * nz; }
      }
    }
    for (let i = 0; i < nPts; i++) {
      if (!w[i]) { for (let c = 0; c < 3; c++) { o[3 * i + c] = x[3 * i + c]; x[3 * i + c] = T0[3 * i + c] + (T1[3 * i + c] - T0[3 * i + c]) * a; } continue; }
      let gx = ax[3 * i], gy = ax[3 * i + 1] + g, gz = ax[3 * i + 2];
      if (windOn && sim.kind === 'hair') { windAt(t, x[3 * i], x[3 * i + 1], x[3 * i + 2], wind, p.turbulence, fields, W3); gx += W3[0] * 0.8; gy += W3[1] * 0.8; gz += W3[2] * 0.8; }
      for (let c = 0; c < 3; c++) { const v = (x[3 * i + c] - o[3 * i + c]) * damp; o[3 * i + c] = x[3 * i + c]; x[3 * i + c] += v + (c === 0 ? gx : c === 1 ? gy : gz) * h * h; }
    }
    if (sim.kind === 'hair') {   // keep the combed shape, softer towards the tips
      const S = sim.H.S; const ks = (0.002 + 0.06 * p.stiffness * p.stiffness) * 8 / sub;   // per substep; about the same per frame at any quality
      for (let i = 0; i < nPts; i++) { if (!w[i]) continue; const q = i % (S + 1); const k2 = ks * (1 - 0.75 * q / S); for (let c = 0; c < 3; c++) { const tg = T0[3 * i + c] + (T1[3 * i + c] - T0[3 * i + c]) * a; x[3 * i + c] += (tg - x[3 * i + c]) * k2; } }
    }
    s.project(iters);
    if (sim.kind === 'cloth' && sim.closed && p.pressure > 0) { sim.V0 ??= Math.abs(volumeOf(T1, sim.mesh.idx)); const sg = Math.sign(volumeOf(x, sim.mesh.idx)) || 1; keepVolume(s, sim.mesh.idx, sg * sim.V0 * p.pressure, 0.5); }
    // cloth keeps at least a tenth of an edge away: its flat faces between vertices stay outside round colliders
    s.collide(cols, sim.kind === 'cloth' ? Math.max(p.thickness, sim.edge * sim.scale * 0.1) : 0.002, sim.kind === 'cloth' ? p.friction : 0.3, p.floor);
    for (const u of under) { const X = new Float32Array(u.B.length); for (let i = 0; i < X.length; i++) X[i] = u.A[i] + (u.B[i] - u.A[i]) * a; onSheet(s, sheet(u.e, X), u.last, Math.max(0.004, p.thickness + (u.e.sim.p.thickness || 0)), p.friction); u.last = X; }
  }
  e.frames[f] = x.slice();
}
function nextFrame(e) {
  const n = node(e.nodeId);
  const f = e.frames.length;
  if (f === 0) { const s = e.sim.solver; const src = e.sim.kind === 'cloth' ? e.sim.mesh.pos : e.sim.H.rest; xform(worldMatrix(n.id, evAt(0)), src, s.x); s.o.set(s.x); if (e.sim.kind === 'cloth') for (const i of pinnedOf(src, worldMatrix(n.id, evAt(0)), e.sim.p.pin)) s.w[i] = 0; e.tgt = null; e.frames[0] = s.x.slice(); }
  else step(e, f);
}
/** computes frames up to `want` (or all), spending at most `budget` ms; returns true when something new was computed */
export function advance(n, want = Infinity, budget = 12) {
  const e = entry(n); if (e.done || !e.sim) return false; const t0 = performance.now(); let did = false;
  want = Math.min(want, e.total - 1);
  while (e.frames.length <= want) {
    nextFrame(e);
    did = true; if (performance.now() - t0 > budget) break;
  }
  if (e.frames.length >= e.total) e.done = true;
  if (did) bus.emit('soft-progress', n.id);
  return did;
}
export function softStatus(id) { const n = node(id); if (!n || !(clothOn(n) || hairOn(n))) return { text: '', state: '' }; const e = entry(n); if (e.sim?.empty) return { text: 'No faces grow hair: lower "Facing up at least", raise "Top part", or set "Grows on" to the whole surface.', state: 'warn' }; if (!e.sim) return { text: 'This mesh has no faces to simulate.', state: 'warn' }; return e.done ? { text: `Simulated: ${e.total} frames (${e.sim.kind === 'cloth' ? `${e.sim.solver.n} vertices, ${e.sim.mesh.idx.length / 3} triangles` : `${e.sim.H.strands} strands`}).`, state: 'ok' } : { text: `Simulating… ${e.frames.length} / ${e.total} frames`, state: 'run' }; }
/** a cloth's whole motion for other simulations, or null while it is still being computed: world positions per frame */
export function clothMotion(n) { const e = entry(n); return e.done && e.sim && !e.sim.empty ? { key: e.key, frames: e.frames, idx: e.sim.mesh.idx, closed: !!e.sim.closed, thickness: e.sim.p.thickness || 0, friction: e.sim.p.friction } : null; }
/** a cloth's triangles in world space at time t, as far as it is computed (for particles and gas) */
export function clothShape(n, t) { const e = entry(n); const f = Math.min(e.frames.length - 1, Math.max(0, Math.round(t * e.fps))); const X = e.frames[f]; if (!X || !e.sim?.mesh) return null; const I = e.sim.mesh.idx, tris = new Float32Array(I.length * 3); for (let i = 0; i < I.length; i++) tris.set(X.subarray(3 * I[i], 3 * I[i] + 3), 3 * i); return { tris, closed: !!e.sim.closed, key: e.rev + ':' + f }; }
/** every frame, for exports and renders */
export async function softFrames(id) {
  const n = node(id); if (!n) return null; let e = entry(n);
  while (!e.done) { advance(n, Infinity, 150); await new Promise((r) => setTimeout(r, 0)); e = entry(n); }
  return e.sim && !e.sim.empty ? e : null;
}

// ---------------------------------------------------------------- drawing: cloth mesh and hair ribbons
/** hair ribbons from strand points: 2 vertices per point, tapering to the tip; returns positions (and fills uv/colour once) */
export function ribbon(H, x, out, width) {
  const { strands: N, S, nrm } = H; const t = new THREE.Vector3(), side = new THREE.Vector3(), nn = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let s = 0; s < N; s++) {
    nn.fromArray(nrm, 3 * s);
    for (let q = 0; q <= S; q++) {
      const i = s * (S + 1) + q; const a = Math.max(0, q - 1) + s * (S + 1), b = Math.min(S, q + 1) + s * (S + 1);
      t.set(x[3 * b] - x[3 * a], x[3 * b + 1] - x[3 * a + 1], x[3 * b + 2] - x[3 * a + 2]).normalize();
      side.crossVectors(t, Math.abs(t.dot(up)) > 0.95 ? nn : up).normalize().multiplyScalar(width * 0.5 * (1 - 0.85 * q / S));
      const o = 6 * i; out[o] = x[3 * i] - side.x; out[o + 1] = x[3 * i + 1] - side.y; out[o + 2] = x[3 * i + 2] - side.z; out[o + 3] = x[3 * i] + side.x; out[o + 4] = x[3 * i + 1] + side.y; out[o + 5] = x[3 * i + 2] + side.z;
    }
  }
  return out;
}
/** an empty geometry with the right topology (cloth: the mesh; hair: ribbons) */
export function softGeometry(e, { colors = true } = {}) {
  const g = new THREE.BufferGeometry();
  if (e.sim.kind === 'cloth') { const m = e.sim.mesh; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.pos.length), 3)); g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2)); g.setIndex(new THREE.BufferAttribute(m.idx, 1)); return g; }
  const { strands: N, S } = e.sim.H; const nv = N * (S + 1) * 2; const uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3), idx = [];
  const r = C3(e.sim.p.root_color), tp = C3(e.sim.p.tip_color);
  for (let s = 0; s < N; s++) for (let q = 0; q <= S; q++) {
    const i = s * (S + 1) + q, f = q / S; for (let k = 0; k < 2; k++) { uv[4 * i + 2 * k] = k; uv[4 * i + 2 * k + 1] = f; for (let c = 0; c < 3; c++) col[6 * i + 3 * k + c] = r[c] + (tp[c] - r[c]) * f; }
    if (q < S) { const a = 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (colors) g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); return g;
}
export function fillPositions(e, fr, arr) { if (e.sim.kind === 'cloth') arr.set(fr); else ribbon(e.sim.H, fr, arr, e.sim.p.width); return arr; }

const views = new Map();   // nodeId -> mesh
export const softViewList = () => [...views.values()].filter((v) => v.parent);
/** keeps the viewport's cloth and hair in step with time t; returns true when something changed on screen */
export function updateSoft(t, { budget = 10 } = {}) {
  let changed = false; const live = new Set();
  for (const n of softNodes()) {
    const c = contentOf(n.id); if (!c) continue; live.add(n.id);
    const e = entry(n); if (!e.sim || e.sim.empty) { dropView(n.id); continue; }
    const fi = Math.max(0, Math.min(e.total - 1, Math.floor(t * e.fps + 1e-4)));
    if (advance(n, fi, budget)) changed = true;
    if (!e.done) advance(n, Infinity, 4);   // keeps going in the background, a little each frame (no redraw for that)
    const fr = e.frames[Math.min(fi, e.frames.length - 1)]; if (!fr) continue;
    let v = views.get(n.id);
    if (!v || v.userData.key !== e.key) {
      dropView(n.id);
      const mat = e.sim.kind === 'cloth' ? firstMaterial(c) : new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.55, name: 'hair' });
      v = new THREE.Mesh(softGeometry(e), mat); v.name = '__soft'; v.userData.nodeId = n.id; v.userData.key = e.key; v.userData.soft = e.sim.kind; v.matrixAutoUpdate = false; v.castShadow = v.receiveShadow = true; v.frustumCulled = false;
      views.set(n.id, v); changed = true;
    }
    // the material of the mesh as it is now (a drop, a shader, an edit replace it), in the viewport's shading
    if (e.sim.kind === 'cloth') { const m = firstMaterial(c); if (m.side !== THREE.DoubleSide) { m.side = THREE.DoubleSide; m.needsUpdate = true; } if (v.userData.orig !== m) { v.userData.orig = m; changed = true; } }
    else v.userData.orig ||= v.material;
    { const m = shadedMaterial(v.userData.orig); if (v.material !== m) { v.material = m; changed = true; } }
    const w = c.parent; if (v.parent !== w) w.add(v);
    w.updateWorldMatrix(true, false); v.matrix.copy(w.matrixWorld).invert(); v.matrixWorldNeedsUpdate = true;   // positions are world space
    if (v.userData.frame !== fr) { fillPositions(e, fr, v.geometry.attributes.position.array); v.geometry.attributes.position.needsUpdate = true; v.geometry.computeVertexNormals(); v.geometry.computeBoundingSphere(); v.userData.frame = fr; changed = true; }
    if (e.sim.kind === 'cloth') c.traverse((o) => { if (o.isMesh && !o.userData.pick && !o.userData.glyph && o.visible) { o.visible = false; o.userData.softHidden = true; } });
  }
  for (const id of [...views.keys()]) if (!live.has(id)) { dropView(id); changed = true; }
  // a mesh whose cloth was turned off shows again
  for (const n of Object.values(nodes())) if (!clothOn(n)) contentOf(n.id)?.traverse((o) => { if (o.userData.softHidden) { o.visible = true; o.userData.softHidden = false; } });
  return changed;
}
function firstMaterial(c) { let m = null; c.traverse((o) => { if (!m && o.isMesh && !o.userData.pick && !o.userData.glyph && o.material && !Array.isArray(o.material)) m = o.userData.orig || o.material; }); return m || new THREE.MeshStandardMaterial(); }
function dropView(id) { const v = views.get(id); if (!v) return; v.parent?.remove(v); v.geometry.dispose(); if (v.userData.soft === 'hair') v.userData.orig?.dispose(); views.delete(id); }
/** removes what is still drawn of cloth and hair that were turned off (also while the simulations are paused) */
export function dropStaleSoft() { let c = false; for (const id of [...views.keys()]) { const n = node(id); const kind = n && (clothOn(n) ? 'cloth' : hairOn(n) ? 'hair' : ''); if (kind !== views.get(id).userData.soft) { dropView(id); c = true; if (kind !== 'cloth') contentOf(id)?.traverse((o) => { if (o.userData.softHidden) { o.visible = true; o.userData.softHidden = false; } }); } } return c; }
export const softBusy = () => softNodes().some((n) => !entry(n).done);

// ---------------------------------------------------------------- exports
/** a world-space mesh whose morph targets are the frames (glTF; Blender imports them as shape keys), and its weight track */
export function softCacheMesh(e, name, material, { maxTargets = 240 } = {}) {
  const g = softGeometry(e, { colors: false }); const pos = g.attributes.position.array; fillPositions(e, e.frames[0], pos);
  const step = Math.max(1, Math.ceil(e.frames.length / maxTargets)); const keep = []; for (let f = 0; f < e.frames.length; f += step) keep.push(f); if (keep[keep.length - 1] !== e.frames.length - 1) keep.push(e.frames.length - 1);
  const tmp = new Float32Array(pos.length);
  g.morphAttributes.position = keep.map((f) => { fillPositions(e, e.frames[f], tmp); const d = new Float32Array(pos.length); for (let k = 0; k < d.length; k++) d[k] = tmp[k] - pos[k]; return new THREE.BufferAttribute(d, 3); });
  g.morphTargetsRelative = true; g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material); mesh.name = name; mesh.updateMorphTargets();
  const K = keep.length; const times = new Float32Array(K), vals = new Float32Array(K * K); for (let k = 0; k < K; k++) { times[k] = keep[k] / e.fps; vals[k * K + k] = 1; }
  return { mesh, times, vals, targets: K };
}
