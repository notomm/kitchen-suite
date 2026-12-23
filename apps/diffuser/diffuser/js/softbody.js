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
import { contentOf, isCollider, bakeSettings } from './viewport.js';
import { worldMatrix, evalAt, exportAnim } from './export/common.js';

const F = (k, label, type, o = {}) => ({ k, label, type, ...o });
export const CLOTH_DEFAULTS = { enabled: false, pin: 'top', stiffness: 0.95, bend: 0.15, mass: 0.25, damping: 0.03, gravity: 1, wind: [0, 0, 0], turbulence: 0.4, friction: 0.4, thickness: 0.012, floor: true, quality: 'normal' };
export const HAIR_DEFAULTS = { enabled: false, count: 400, length: 0.22, length_random: 0.25, segments: 10, region: 0.18, facing: 0.15, droop: 0.6, stiffness: 0.3, damping: 0.06, gravity: 1, wind: [0, 0, 0], turbulence: 0.4, width: 0.006, root_color: '#3b2416', tip_color: '#8a6040', seed: 1, floor: true };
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
  F('cloth.floor', 'Floor at 0', 'bool', { tip: 'It lands on the ground plane (y = 0).' }),
  F('cloth.quality', 'Quality', 'select', { options: [['draft', 'Draft (fast)'], ['normal', 'Normal'], ['high', 'High (stiffer, slower)']], adv: true }),
];
export const HAIR_FIELDS = [
  F('hair.count', 'Strands', 'int', { min: 1, max: 4000, step: 10, tip: 'How many strands are simulated. Each is drawn as a thin ribbon (Godot, Unreal and Blender get the same strands).' }),
  F('hair.length', 'Length', 'float', { min: 0.01, max: 3, step: 0.01, unit: 'm' }),
  F('hair.length_random', 'Length variation', 'float', { min: 0, max: 1, step: 0.05 }),
  F('hair.segments', 'Segments', 'int', { min: 2, max: 32, step: 1, tip: 'Points per strand: more bend more smoothly, and cost more.' }),
  F('hair.region', 'Grows on the top', 'float', { min: 0.01, max: 1, step: 0.01, tip: 'The part of the mesh, from its top down, that grows hair: 0.15 is a scalp on a head, 1 the whole mesh.' }),
  F('hair.facing', 'Facing up at least', 'float', { min: -1, max: 1, step: 0.05, tip: 'Only faces pointing up at least this much grow hair (-1: every face, 0: not the underside).' }),
  F('hair.droop', 'Combed down', 'float', { min: 0, max: 1, step: 0.05, tip: 'The rest shape: 0 stands straight out of the surface, 1 is combed down.' }),
  F('hair.stiffness', 'Stiffness', 'float', { min: 0, max: 1, step: 0.01, tip: 'How strongly strands keep their combed shape: low is long loose hair, high is short or gelled hair, fur.' }),
  F('hair.damping', 'Damping', 'float', { min: 0, max: 1, step: 0.01 }),
  F('hair.gravity', 'Gravity', 'float', { min: 0, max: 4, step: 0.05 }),
  F('hair.wind', 'Wind', 'vec3', { tip: 'Metres per second.' }),
  F('hair.turbulence', 'Gusts', 'float', { min: 0, max: 2, step: 0.05 }),
  F('hair.width', 'Width', 'float', { min: 0.0005, max: 0.05, step: 0.0005, unit: 'm', tip: 'Ribbon width at the root (it tapers to the tip).' }),
  F('hair.root_color', 'Root colour', 'color'), F('hair.tip_color', 'Tip colour', 'color'),
  F('hair.seed', 'Seed', 'int', { min: 1, max: 9999, step: 1, adv: true, tip: 'Changes where the strands grow.' }),
  F('hair.floor', 'Floor at 0', 'bool'),
];
export const clothOn = (n) => !!(n?.type === 'MeshInstance3D' && n.props.cloth?.enabled);
export const hairOn = (n) => !!((n?.type === 'MeshInstance3D' || n?.type === 'Instance') && n.props.hair?.enabled);
export const cloth = (n) => ({ ...CLOTH_DEFAULTS, ...(n.props.cloth || {}) });
export const hair = (n) => ({ ...HAIR_DEFAULTS, ...(n.props.hair || {}) });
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
/** every collider at evaluated time `ev`, in world space; `skip`: the simulated node itself */
function collidersAt(ev, skip) {
  const out = []; const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const n of Object.values(nodes())) {
    if (n.id === skip) continue;
    if (clothOn(n)) continue;   // another cloth is not a solid
    const isForce = /^GPUParticlesCollision(Sphere|Box)3D$/.test(n.type);
    if (!isForce && !isCollider(n)) continue;
    const M = worldMatrix(n.id, ev); M.decompose(p, q, s); const thick = n.props.collider?.thickness || 0;
    const R = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
    const box = (c, h) => out.push({ k: 'box', c: c.toArray(), h, R: R.elements.slice() });
    if (n.type === 'GPUParticlesCollisionSphere3D') { out.push({ k: 'sphere', c: p.toArray(), r: (n.props.radius || 1) * Math.max(s.x, s.y, s.z) }); continue; }
    if (n.type === 'GPUParticlesCollisionBox3D') { box(p, (n.props.size || [2, 2, 2]).map((v, i) => v * s.getComponent(i) / 2)); continue; }
    const m = n.type === 'MeshInstance3D' ? n.props.mesh : null;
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
  // pushes points out of the colliders (and the floor), with friction against their previous position
  collide(cols, thick, fr, floor) {
    const { x, o, w, n } = this; const d = [0, 0, 0];
    const push = (i, nx, ny, nz, depth) => {
      x[3 * i] += nx * depth; x[3 * i + 1] += ny * depth; x[3 * i + 2] += nz * depth;
      if (fr > 0) { const vx = x[3 * i] - o[3 * i], vy = x[3 * i + 1] - o[3 * i + 1], vz = x[3 * i + 2] - o[3 * i + 2]; const vn = vx * nx + vy * ny + vz * nz; x[3 * i] -= (vx - vn * nx) * fr; x[3 * i + 1] -= (vy - vn * ny) * fr; x[3 * i + 2] -= (vz - vn * nz) * fr; }
    };
    for (let i = 0; i < n; i++) {
      if (!w[i]) continue;
      if (floor && x[3 * i + 1] < thick) push(i, 0, 1, 0, thick - x[3 * i + 1]);
      for (const c of cols) {
        d[0] = x[3 * i] - c.c[0]; d[1] = x[3 * i + 1] - c.c[1]; d[2] = x[3 * i + 2] - c.c[2];
        if (c.k === 'sphere') { const L = Math.hypot(d[0], d[1], d[2]), R = c.r + thick; if (L < R && L > 1e-9) push(i, d[0] / L, d[1] / L, d[2] / L, R - L); }
        else if (c.k === 'box') {
          const e = c.R; let best = Infinity, ax = -1, sg = 1;
          for (let a = 0; a < 3; a++) { const l = d[0] * e[3 * a] + d[1] * e[3 * a + 1] + d[2] * e[3 * a + 2]; const pen = c.h[a] + thick - Math.abs(l); if (pen <= 0) { ax = -2; break; } if (pen < best) { best = pen; ax = a; sg = l < 0 ? -1 : 1; } }
          if (ax >= 0) push(i, e[3 * ax] * sg, e[3 * ax + 1] * sg, e[3 * ax + 2] * sg, best);
        } else {   // capsule / cylinder along axis a
          const t = d[0] * c.a[0] + d[1] * c.a[1] + d[2] * c.a[2]; const R = c.r + thick;
          if (c.k === 'capsule') { const tc = Math.max(-c.hh, Math.min(c.hh, t)); const rx = d[0] - c.a[0] * tc, ry = d[1] - c.a[1] * tc, rz = d[2] - c.a[2] * tc; const L = Math.hypot(rx, ry, rz); if (L < R && L > 1e-9) push(i, rx / L, ry / L, rz / L, R - L); }
          else if (Math.abs(t) < c.hh + thick) {
            const rx = d[0] - c.a[0] * t, ry = d[1] - c.a[1] * t, rz = d[2] - c.a[2] * t; const L = Math.hypot(rx, ry, rz);
            if (L < R) { const side = R - L, cap = c.hh + thick - Math.abs(t); if (side < cap && L > 1e-9) push(i, rx / L, ry / L, rz / L, side); else { const sg = t < 0 ? -1 : 1; push(i, c.a[0] * sg, c.a[1] * sg, c.a[2] * sg, cap); } }
          }
        }
      }
    }
  }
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
  return { kind: 'cloth', p, mesh: m, solver: s, vmass: Math.max(1e-6, p.mass * area / nv), area };
}

/** hair strands of a node (deterministic): roots and rest points in the node's own space, and the head sphere */
export function hairRest(n) {
  const p = hair(n); const m = restMesh(n.id); if (!m) return null;
  const M0 = worldMatrix(n.id, evAt(0)); const up = new THREE.Vector3(0, 1, 0).transformDirection(new THREE.Matrix4().copy(M0).invert()).normalize();   // world up, in local space
  const down = up.clone().negate(); const back = new THREE.Vector3(0, 0, -1).transformDirection(new THREE.Matrix4().copy(M0).invert()).normalize();   // world -Z: behind a character facing +Z
  const W0 = xform(M0, m.pos, new Float32Array(m.pos.length)); let top = -Infinity, bot = Infinity; for (let i = 1; i < W0.length; i += 3) { top = Math.max(top, W0[i]); bot = Math.min(bot, W0[i]); }
  const cut = top - (top - bot) * p.region;
  // faces that grow hair, by area
  const tris = []; let total = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let t = 0; t < m.idx.length; t += 3) {
    const [i, j, k] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]];
    if (Math.max(W0[3 * i + 1], W0[3 * j + 1], W0[3 * k + 1]) < cut) continue;
    a.fromArray(m.pos, 3 * i); b.fromArray(m.pos, 3 * j); c.fromArray(m.pos, 3 * k); nn.subVectors(b, a).cross(c.clone().sub(a)); const ar = nn.length() / 2; if (ar < 1e-12) continue; nn.normalize();
    if (nn.dot(up) < p.facing) continue;
    total += ar; tris.push([i, j, k, total, nn.toArray()]);
  }
  if (!tris.length) return { p, strands: 0, S: p.segments, rest: new Float32Array(0), nrm: new Float32Array(0), head: null };
  const R = rng(p.seed * 7919 + 13); const S = Math.max(2, Math.round(p.segments)); const N = Math.max(1, Math.round(p.count));
  const rest = new Float32Array(N * (S + 1) * 3), nrm = new Float32Array(N * 3); const box = new THREE.Box3();
  for (let s = 0; s < N; s++) {
    const r = R() * total; let lo = 0, hi = tris.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (tris[mid][3] < r) lo = mid + 1; else hi = mid; }
    const [i, j, k, , fn] = tris[lo]; let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    a.fromArray(m.pos, 3 * i); b.fromArray(m.pos, 3 * j); c.fromArray(m.pos, 3 * k); const root = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v); box.expandByPoint(root);
    const n0 = new THREE.Vector3().fromArray(fn); nrm.set(fn, 3 * s);
    // combed: along the surface, downhill (from the crown, towards the back of the head)
    const comb = down.clone().addScaledVector(n0, -down.dot(n0)); if (comb.lengthSq() < 0.02) comb.copy(back).addScaledVector(n0, -back.dot(n0)); comb.normalize();
    const L = p.length * (1 - p.length_random * R()); const seg = L / S; const pt = root.clone();
    for (let q = 0; q <= S; q++) {
      if (q) { const f = q / S; const dir = n0.clone().lerp(comb, p.droop).addScaledVector(down, p.droop * f); if (dir.lengthSq() < 1e-8) dir.copy(down); pt.addScaledVector(dir.normalize(), seg); }
      rest.set([pt.x, pt.y, pt.z], 3 * (s * (S + 1) + q));
    }
  }
  // the head: a sphere under the scalp, so strands lie on it instead of going through
  const sz = box.getSize(new THREE.Vector3()); const hr = Math.max(sz.x, sz.z) * 0.5 * 0.98; const ctr = box.getCenter(new THREE.Vector3()); const head = hr > 1e-3 ? { c: ctr.addScaledVector(up, box.max.clone().sub(box.getCenter(new THREE.Vector3())).dot(up) - hr).toArray(), r: hr } : null;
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
function inputKey(n) {
  const { fps, length } = bakeSettings(); const anim = exportAnim();
  const cols = Object.values(nodes()).filter((x) => x.id !== n.id && (isCollider(x) || /^GPUParticlesCollision/.test(x.type))).map((x) => [x.id, x.pos, x.rot, x.scl, x.parent, x.props.mesh, x.props.collider]);
  return JSON.stringify([n.type, n.props.cloth, n.props.hair, n.props.mesh, n.props.asset, n.pos, n.rot, n.scl, n.parent, fps, length, anim?.id, anim?.tracks?.length, JSON.stringify(anim?.tracks || []).length, cols, P.doc.physics?.auto_colliders]);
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
  if (sim.kind === 'hair' && sim.H.head) { const c = new THREE.Vector3().fromArray(sim.H.head.c).applyMatrix4(M1); const sc = new THREE.Vector3().setFromMatrixScale(M1); cols.push({ k: 'sphere', c: c.toArray(), r: sim.H.head.r * Math.max(sc.x, sc.y, sc.z) }); }
  // targets: pinned cloth vertices / hair roots and rest shape, moving from the previous frame's place to this one's
  const restSrc = sim.kind === 'cloth' ? sim.mesh.pos : sim.H.rest;
  const T0 = e.tgt || xform(worldMatrix(n.id, evAt((f - 1) / fps)), restSrc, new Float32Array(restSrc.length)); const T1 = xform(M1, restSrc, new Float32Array(restSrc.length)); e.tgt = T1;
  const { x, o, w } = s; const nPts = s.n; const damp = Math.pow(1 - Math.min(0.99, p.damping), h * 30);
  const wind = p.wind || [0, 0, 0]; const windOn = wind.some((v) => v);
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
        const gu = gust(t, cx, cy, cz, p.turbulence);
        const vx = (3 * cx - (o[3 * i] + o[3 * j] + o[3 * l])) / 3 / h, vy = (3 * cy - (o[3 * i + 1] + o[3 * j + 1] + o[3 * l + 1])) / 3 / h, vz = (3 * cz - (o[3 * i + 2] + o[3 * j + 2] + o[3 * l + 2])) / 3 / h;
        const rx = wind[0] * gu - vx, ry = wind[1] * gu - vy, rz = wind[2] * gu - vz; const vn = rx * nx + ry * ny + rz * nz;
        const F = 0.6 * vn * Math.abs(vn) * A2 / 2 / 3 / sim.vmass;   // ½ ρ Cd A (v·n)|v·n|, per vertex
        for (const v of [i, j, l]) { ax[3 * v] += F * nx; ax[3 * v + 1] += F * ny; ax[3 * v + 2] += F * nz; }
      }
    }
    for (let i = 0; i < nPts; i++) {
      if (!w[i]) { for (let c = 0; c < 3; c++) { o[3 * i + c] = x[3 * i + c]; x[3 * i + c] = T0[3 * i + c] + (T1[3 * i + c] - T0[3 * i + c]) * a; } continue; }
      let gx = ax[3 * i], gy = ax[3 * i + 1] + g, gz = ax[3 * i + 2];
      if (windOn && sim.kind === 'hair') { const gu = gust(t, x[3 * i], x[3 * i + 1], x[3 * i + 2], p.turbulence) * 0.8; gx += wind[0] * gu; gy += wind[1] * gu; gz += wind[2] * gu; }
      for (let c = 0; c < 3; c++) { const v = (x[3 * i + c] - o[3 * i + c]) * damp; o[3 * i + c] = x[3 * i + c]; x[3 * i + c] += v + (c === 0 ? gx : c === 1 ? gy : gz) * h * h; }
    }
    if (sim.kind === 'hair') {   // keep the combed shape, softer towards the tips
      const S = sim.H.S; const ks = (0.002 + 0.06 * p.stiffness * p.stiffness) * 8 / sub;   // per substep; about the same per frame at any quality
      for (let i = 0; i < nPts; i++) { if (!w[i]) continue; const q = i % (S + 1); const k2 = ks * (1 - 0.75 * q / S); for (let c = 0; c < 3; c++) { const tg = T0[3 * i + c] + (T1[3 * i + c] - T0[3 * i + c]) * a; x[3 * i + c] += (tg - x[3 * i + c]) * k2; } }
    }
    s.project(iters);
    s.collide(cols, sim.kind === 'cloth' ? p.thickness : 0.002, sim.kind === 'cloth' ? p.friction : 0.3, p.floor);
  }
  e.frames[f] = x.slice();
}
/** computes frames up to `want` (or all), spending at most `budget` ms; returns true when something new was computed */
export function advance(n, want = Infinity, budget = 12) {
  const e = entry(n); if (e.done || !e.sim) return false; const t0 = performance.now(); let did = false;
  want = Math.min(want, e.total - 1);
  while (e.frames.length <= want) {
    const f = e.frames.length;
    if (f === 0) { const s = e.sim.solver; const src = e.sim.kind === 'cloth' ? e.sim.mesh.pos : e.sim.H.rest; xform(worldMatrix(n.id, evAt(0)), src, s.x); s.o.set(s.x); if (e.sim.kind === 'cloth') for (const i of pinnedOf(src, worldMatrix(n.id, evAt(0)), e.sim.p.pin)) s.w[i] = 0; e.tgt = null; e.frames[0] = s.x.slice(); }
    else step(e, f);
    did = true; if (performance.now() - t0 > budget) break;
  }
  if (e.frames.length >= e.total) e.done = true;
  if (did) bus.emit('soft-progress', n.id);
  return did;
}
export function softStatus(id) { const n = node(id); if (!n || !(clothOn(n) || hairOn(n))) return { text: '', state: '' }; const e = entry(n); if (e.sim?.empty) return { text: 'No faces grow hair: lower "Facing up at least" or raise "Grows on the top".', state: 'warn' }; if (!e.sim) return { text: 'This mesh has no faces to simulate.', state: 'warn' }; return e.done ? { text: `Simulated: ${e.total} frames (${e.sim.kind === 'cloth' ? `${e.sim.solver.n} vertices` : `${e.sim.H.strands} strands`}).`, state: 'ok' } : { text: `Simulating… ${e.frames.length} / ${e.total} frames`, state: 'run' }; }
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
      if (e.sim.kind === 'cloth') v.material.side = THREE.DoubleSide;
      views.set(n.id, v); changed = true;
    }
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
function firstMaterial(c) { let m = null; c.traverse((o) => { if (!m && o.isMesh && !o.userData.pick && !o.userData.glyph && o.material && !Array.isArray(o.material)) m = o.material; }); return m || new THREE.MeshStandardMaterial(); }
function dropView(id) { const v = views.get(id); if (!v) return; v.parent?.remove(v); v.geometry.dispose(); if (v.userData.soft === 'hair') v.material.dispose(); views.delete(id); }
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
