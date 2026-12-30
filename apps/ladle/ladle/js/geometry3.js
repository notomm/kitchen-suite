// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Shapes for 3D views, made with three.js: ready-made ones with Godot's default sizes, and drawn outlines with depth. Works without a page too.
import * as THREE from '../vendor/three/three.module.js';
import { mergeVertices, toCreasedNormals } from '../vendor/three/jsm/utils/BufferGeometryUtils.js';
import { parts, rounded } from './core/geom.js';
import { cubics } from './core/snap.js';
const MAKE = { box: () => new THREE.BoxGeometry(1, 1, 1), sphere: () => new THREE.SphereGeometry(0.5, 64, 32), cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 2, 64, 4), cone: () => new THREE.CylinderGeometry(0, 0.5, 2, 64, 4), torus: () => { const g = new THREE.TorusGeometry(0.75, 0.25, 32, 64); g.rotateX(Math.PI / 2); return g; }, plane: () => { const g = new THREE.PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2); return g; }, capsule: () => new THREE.CapsuleGeometry(0.5, 1, 16, 64), prism: () => { const g = new THREE.CylinderGeometry(0.577, 0.577, 1, 3).toNonIndexed(); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI); g.computeVertexNormals(); return g; }, gem: () => { const g = new THREE.OctahedronGeometry(0.5, 0); g.scale(0.8, 1.2, 0.8); g.computeVertexNormals(); return g; } };
const inside = (p, Q) => { let r = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if (Q[i].y > p.y !== Q[j].y > p.y && p.x < (Q[j].x - Q[i].x) * (p.y - Q[i].y) / (Q[j].y - Q[i].y) + Q[i].x) r = !r; return r; };
/** an outline with depth, its middle at the origin. unit = metres for one pixel */
export function extrude({ path, depth = 0.3, bevel = 0.02, unit = 0.01 }) {
  const L = parts(rounded(path)).map((p) => { const Q = []; for (const s of cubics({ ...p, subs: undefined })) { const flat = Math.abs((s[2] - s[0]) * (s[7] - s[1]) - (s[3] - s[1]) * (s[6] - s[0])) + Math.abs((s[4] - s[0]) * (s[7] - s[1]) - (s[5] - s[1]) * (s[6] - s[0])) < 1e-3, n = flat ? 1 : 10; for (let i = 0; i < n; i++) { const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t, v = new THREE.Vector2(a * s[0] + b * s[2] + c * s[4] + d * s[6], a * s[1] + b * s[3] + c * s[5] + d * s[7]); if (!Q.length || v.distanceTo(Q.at(-1)) > 1e-3) Q.push(v); } } if (Q.length > 2 && Q[0].distanceTo(Q.at(-1)) < 1e-3) Q.pop(); return Q; }).filter((Q) => Q.length > 2); if (!L.length) return new THREE.BufferGeometry();
  const all = L.flat(), x0 = Math.min(...all.map((v) => v.x)), x1 = Math.max(...all.map((v) => v.x)), y0 = Math.min(...all.map((v) => v.y)), y1 = Math.max(...all.map((v) => v.y)); for (const v of all) v.set((v.x - (x0 + x1) / 2) * unit, ((y0 + y1) / 2 - v.y) * unit);
  const deep = L.map((Q, i) => L.filter((R, j) => j !== i && inside(Q[0], R)).length), S = []; L.forEach((Q, i) => { if (deep[i] % 2) return; const s = new THREE.Shape(Q); L.forEach((R, j) => { if (deep[j] === deep[i] + 1 && inside(R[0], Q)) s.holes.push(new THREE.Path(R)); }); S.push(s); });
  const b = Math.max(0, Math.min(bevel, depth / 2 - 1e-4)); let g = new THREE.ExtrudeGeometry(S, { depth: Math.max(0.001, depth - 2 * b), bevelEnabled: b > 1e-4, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, steps: 1 }); g.translate(0, 0, -Math.max(0.001, depth - 2 * b) / 2); g.clearGroups(); g = toCreasedNormals(g, 0.3); return g;
}
export const geometry = (src) => (src.path ? extrude(src) : (MAKE[src.shape] || MAKE.box)());
/** plain lists: { pos, nor, uv, idx } */
export function lists(g) { if (!g.index) g = mergeVertices(g, 1e-5); const n = g.attributes.position.count; return { pos: Array.from(g.attributes.position.array), nor: Array.from(g.attributes.normal.array), uv: g.attributes.uv ? Array.from(g.attributes.uv.array) : new Array(n * 2).fill(0), idx: Array.from(g.index.array) }; }
export { THREE };
