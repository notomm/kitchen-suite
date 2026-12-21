// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - "voxelize": extrude a flat part along the shape of its texture's non-transparent pixels.
// The front and back follow the opaque pixels (merged into rectangles), the thickness walls follow the outline of the pixels and take the
// colour of the edge pixel. The result is a mesh part with its own small texture (top half = face colours, bottom half = darker side colours).
import * as THREE from '../vendor/three.module.js';
import { buildFaces, newell } from './geom.js';
import { faceMaterial, faceGrid } from './bake.js';
import { adjust } from './textures.js';

const MAX_TEXELS = 512 * 512;
export const SIDE_SHADE = 0.78;
// the face of a part that can be voxelized: single-face parts (plane, panel, text, a one-face mesh) -> the face, else null
export function voxelFace(part) { if (!part || part.shape === 'mesh') return null; const fs = buildFaces(part.shape, part.p); if (fs.length === 1) return fs[0];
  // thin double-sided shapes: pick the biggest face if every other face is parallel to it (a flat slab)
  return null; }
const inPoly = (q, P) => { let inside = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > q[1]) !== (yj > q[1]) && q[0] < (xj - xi) * (q[1] - yi) / (yj - yi) + xi) inside = !inside; } return inside; };
// pixel grid of the face: { g, n, nu, nv, rgba (Uint8 nu*nv*4), opaque (Uint8 nu*nv), corner(i, j) -> local Vector3 at the face plane }
export function facePixels(part, face) {
  const n = newell(face.v).normalize(); const fm = faceMaterial(part, face.role, face); const te = fm.te; const g = faceGrid(face.v, n, fm.mode, te, 16);
  const nu = g.nu, nv = g.nv; if (nu * nv > MAX_TEXELS) return { tooBig: true, nu, nv };
  const P2 = face.v.map(v => [v.dot(g.t), v.dot(g.b)]); const rgba = new Uint8ClampedArray(nu * nv * 4); const opaque = new Uint8Array(nu * nv); const D = te.data.data; let hasAlpha = false;
  const cu = (i) => g.mode === 'fit' ? g.umin + i / nu * g.du : g.u0 + i / g.p, cw = (j) => g.mode === 'fit' ? g.wmax - j / nv * g.dw : g.w1 - j / g.p;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const u = (cu(i) + cu(i + 1)) / 2, w = (cw(j) + cw(j + 1)) / 2;
    let x, y; if (g.mode === 'fit') { x = Math.min(te.w - 1, Math.max(0, Math.floor((u - g.umin) / g.du * te.w))); y = Math.min(te.h - 1, Math.max(0, Math.floor((g.wmax - w) / g.dw * te.h))); }
    else { const ppm = te.w / te.tile; x = ((Math.floor(u * ppm) % te.w) + te.w) % te.w; y = te.h - 1 - (((Math.floor(w * ppm) % te.h) + te.h) % te.h); }
    const s = (y * te.w + x) * 4; const a = D[s + 3]; if (a < 250) hasAlpha = true; const k = j * nu + i; const c = adjust(D[s], D[s + 1], D[s + 2], part.mat);
    rgba[k * 4] = c[0]; rgba[k * 4 + 1] = c[1]; rgba[k * 4 + 2] = c[2]; rgba[k * 4 + 3] = 255; opaque[k] = a >= 128 && inPoly([u, w], P2) ? 1 : 0; }
  const corner = (i, j, off = 0) => g.t.clone().multiplyScalar(cu(i)).addScaledVector(g.b, cw(j)).addScaledVector(n, g.d + off);
  return { g, n, nu, nv, rgba, opaque, corner, hasAlpha, te };
}
// greedy rectangles over the opaque pixels
function rects(op, nu, nv) { const used = new Uint8Array(nu * nv); const out = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * nu + i; if (!op[k] || used[k]) continue; let w = 1; while (i + w < nu && op[k + w] && !used[k + w]) w++;
    let h = 1; grow: while (j + h < nv) { for (let x = 0; x < w; x++) { const kk = (j + h) * nu + i + x; if (!op[kk] || used[kk]) break grow; } h++; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) used[(j + y) * nu + i + x] = 1; out.push([i, j, w, h]); } return out; }
// side walls: runs of boundary edges with the same colour; dir 0..3 = -u (left), +u (right), top (j-), bottom (j+)
function sides(op, rgba, nu, nv) { const out = []; const same = (a, b) => rgba[a * 4] === rgba[b * 4] && rgba[a * 4 + 1] === rgba[b * 4 + 1] && rgba[a * 4 + 2] === rgba[b * 4 + 2];
  const free = (i, j) => i < 0 || j < 0 || i >= nu || j >= nv || !op[j * nu + i];
  for (let j = 0; j < nv; j++) for (const [dir, dj] of [[2, -1], [3, 1]]) { let i = 0; while (i < nu) { const k = j * nu + i; if (op[k] && free(i, j + dj)) { let e = i + 1; while (e < nu && op[j * nu + e] && free(e, j + dj) && same(k, j * nu + e)) e++; out.push({ dir, a: i, b: e, line: dj < 0 ? j : j + 1, px: k }); i = e; } else i++; } }
  for (let i = 0; i < nu; i++) for (const [dir, di] of [[0, -1], [1, 1]]) { let j = 0; while (j < nv) { const k = j * nu + i; if (op[k] && free(i + di, j)) { let e = j + 1; while (e < nv && op[e * nu + i] && free(i + di, e) && same(k, e * nu + i)) e++; out.push({ dir, a: j, b: e, line: di < 0 ? i : i + 1, px: k }); j = e; } else j++; } }
  return out; }
export function estimate(part, face = voxelFace(part)) { if (!face) return null; const F = facePixels(part, face); if (F.tooBig) return { tris: Infinity, ...F };
  const r = rects(F.opaque, F.nu, F.nv).length, s = sides(F.opaque, F.rgba, F.nu, F.nv).length; return { tris: (r * 2 + s) * 2, rects: r, sides: s, nu: F.nu, nv: F.nv, hasAlpha: F.hasAlpha, opaqueCount: F.opaque.reduce((a, b) => a + b, 0) }; }
// -> { pos: [...], uv: [...], idx: [...], canvas } in part-local metres (thickness along the face normal, both faces)
export function voxelize(part, thickness, face = voxelFace(part)) {
  if (!face) throw new Error('Voxelize works on flat one-face parts (Plane, Flat panel, Text)'); const F = facePixels(part, face); if (F.tooBig) throw new Error(`The texture covers ${F.nu} × ${F.nv} pixels on this part - too big to voxelize`);
  const { nu, nv, opaque, rgba, n, corner } = F; if (!opaque.some(x => x)) throw new Error('No visible pixels to extrude');
  const c = document.createElement('canvas'); c.width = nu; c.height = nv * 2; const g2 = c.getContext('2d'); const img = g2.createImageData(nu, nv * 2);
  for (let k = 0; k < nu * nv; k++) { for (let ch = 0; ch < 3; ch++) { img.data[k * 4 + ch] = rgba[k * 4 + ch]; img.data[(k + nu * nv) * 4 + ch] = Math.round(rgba[k * 4 + ch] * SIDE_SHADE); } img.data[k * 4 + 3] = img.data[(k + nu * nv) * 4 + 3] = 255; }
  g2.putImageData(img, 0, 0);
  const pos = [], uv = [], idx = []; const T = Math.max(0.005, thickness);
  const quad = (pts, uvs, want) => { const nn = newell(pts); if (nn.dot(want) < 0) { pts = pts.slice().reverse(); uvs = uvs.slice().reverse(); } const b = pos.length / 3;
    pts.forEach((p, i) => { pos.push(+p.x.toFixed(5), +p.y.toFixed(5), +p.z.toFixed(5)); uv.push(uvs[i][0], uvs[i][1]); }); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const H = nv * 2; const nBack = n.clone().negate();
  for (const [i, j, w, h] of rects(opaque, nu, nv)) { const U = [[i / nu, j / H], [(i + w) / nu, j / H], [(i + w) / nu, (j + h) / H], [i / nu, (j + h) / H]];
    quad([corner(i, j, T), corner(i + w, j, T), corner(i + w, j + h, T), corner(i, j + h, T)], U, n);
    quad([corner(i, j, 0), corner(i + w, j, 0), corner(i + w, j + h, 0), corner(i, j + h, 0)], U, nBack); }
  const g = F.g; const dirs = [g.t.clone().negate(), g.t.clone(), g.b.clone(), g.b.clone().negate()];
  for (const s of sides(opaque, rgba, nu, nv)) { const px = s.px, ci = px % nu, cj = Math.floor(px / nu); const U = [[(ci + 0.5) / nu, (nv + cj + 0.5) / H]]; const uvs = [U[0], U[0], U[0], U[0]];
    let a0, a1; if (s.dir >= 2) { a0 = [s.a, s.line]; a1 = [s.b, s.line]; } else { a0 = [s.line, s.a]; a1 = [s.line, s.b]; }
    quad([corner(a0[0], a0[1], 0), corner(a1[0], a1[1], 0), corner(a1[0], a1[1], T), corner(a0[0], a0[1], T)], uvs, dirs[s.dir]); }
  return { pos, uv, idx, canvas: c, tris: idx.length / 3 };
}
