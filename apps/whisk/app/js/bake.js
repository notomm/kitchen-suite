// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - unwrap, paint layers and the pixel-art AO bake (same algorithm as the Kadikoy kit generator).
import * as THREE from '../vendor/three.module.js';
import { buildFaces, newell, faceBasis, faceShade, partMatrix, faceUV } from './geom.js';
import { effectiveShader, capShader } from './fx.js';
import { TEX, texOrDefault, adjust } from './textures.js';
import { assetOf } from './assets.js';

// part.id -> {canvas, ctx, img(ImageData), sig, W}  (the editable paint layer of a part, lives here at runtime; saved as PNG data URL in part.paint)
export const PAINT = new Map();
export const BAKE_DEFAULTS = { ao: true, strength: 1.0, radius: 0.8, ground: true, shade: true, density: 16, tintMid: '#d6d1ed', tintDark: '#a399cc', rays: 24 };
// AO looks: 'pixel' = the 3 hard bands; the others are smooth, sampled every 1/grid m and interpolated, with bilinear atlases. ppm = choices for px/m
export const LOOKS = {
  pixel: { label: 'Pixel bands', ppm: [16, 32], set: { strength: 1, radius: 0.8, density: 16, tintMid: '#d6d1ed', tintDark: '#a399cc', rays: 24 } },
  retro: { label: 'Retro vertex shading', ppm: [16, 32, 64], grid: 4, set: { strength: 1, radius: 1, density: 64, tintMid: '#cbc3b8', tintDark: '#8d857d', rays: 24 } },
  real: { label: 'Realistic smooth', ppm: [32, 64, 128, 256], grid: 16, set: { strength: 1, radius: 0.8, density: 64, tintMid: '#c3c5ca', tintDark: '#6e727a', rays: 48 } },
};
// which style kit a texture belongs to (known from its id, so it also works when the add-on is off)
export const kitOf = (texId) => (/^kit_(retro|real)_/.exec(texId || '') || [])[1] || null;
export function kitsIn(pieces) { const n = {}; for (const pc of pieces || []) for (const p of pc.parts || []) for (const k of [kitOf(p.mat && p.mat.tex), kitOf(p.cap)]) if (k) n[k] = (n[k] || 0) + 1; return Object.keys(n).sort((a, b) => n[b] - n[a]); }
// bake settings with a look applied. 'auto' keeps the pixel settings (b.pixel remembers them) and each kit piece uses its own look
const pick = (b) => Object.fromEntries(Object.keys(LOOKS.pixel.set).map(k => [k, b[k]]));
export function withLook(b, look) { const own = !b.look || b.look === 'auto' || b.look === 'pixel' ? pick(b) : b.pixel || LOOKS.pixel.set;
  return { ...b, pixel: own, look, ...(look === 'auto' || look === 'pixel' ? own : LOOKS[look].set) }; }

// which texture/mapping a face of a part uses
export function faceMaterial(part, role, face = null) {
  const texId = (role === 'top' && part.cap) ? part.cap : part.mat.tex; let te = texOrDefault(texId);
  const ts = part.mat && part.mat.ts; if (ts && ts !== 1 && te) te = { ...te, tile: te.tile * ts }; // per-part texture size (tiling scale)
  let mode = part.mat.map === 'auto' || !part.mat.map ? ((te.mode === 'decal' || (face && face.map === 'fit')) ? 'fit' : 'tile') : part.mat.map;
  if ((mode === 'beltx' || mode === 'beltz') && part.cap && role !== 'top') mode = 'tile'; // the belt only runs over the Top-faces texture when there is one
  return { te, mode, hsv: part.mat };
}
// kit photos are finer than most bakes: use a copy averaged down to about the bake's px/m, so they don't turn into noise
function shrink(te, density) { const k = 2 ** Math.floor(Math.log2(te.w / te.tile / density) + 1e-6); if (!te.kit || te.mode === 'decal' || k < 2 || te.w % k || te.h % k) return te; const key = te.id + '/' + k; const old = MIPS.get(key); if (old && old.src === te.data) return { ...te, ...old.to };
  const box = (d) => { if (!d) return null; const w = te.w / k, h = te.h / k, o = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let s = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += d.data[((y * k + j) * te.w + x * k + i) * 4 + c]; o[(y * w + x) * 4 + c] = s / (k * k); } return { data: o }; };
  const to = { w: te.w / k, h: te.h / k, data: box(te.data), edata: box(te.edata) }; MIPS.set(key, { src: te.data, to }); return { ...te, ...to }; }
const MIPS = new Map();
// pixel grid of one face (in the part's local space)
export function faceGrid(vs, n, mode, te, density = 16, cap = Infinity) {
  const { t, b, proj } = faceBasis(n, mode); const us = vs.map(v => v.dot(t)), ws = vs.map(v => v.dot(b));
  const inv = proj ? new THREE.Matrix3().set(t.x, t.y, t.z, b.x, b.y, b.z, n.x, n.y, n.z).invert() : null;
  const umin = Math.min(...us), umax = Math.max(...us), wmin = Math.min(...ws), wmax = Math.max(...ws); const d = n.dot(vs[0]);
  if (mode === 'fit') return { mode, t, b, n, d, inv, umin, wmax, du: (umax - umin) || 1, dw: (wmax - wmin) || 1, nu: te.w, nv: te.h, us, ws };
  const ppm = te.w / te.tile;            // texture pixels per metre (kit: 32 px / 2 m = 16)
  const scale = density / 16;           // optional extra resolution for the bake (paint/AO finer than the texture)
  const p = Math.min(cap, ppm * Math.max(1, Math.round(scale)));
  const u0 = Math.floor(umin * p + 1e-6) / p, u1 = Math.ceil(umax * p - 1e-6) / p, w0 = Math.floor(wmin * p + 1e-6) / p, w1 = Math.ceil(wmax * p - 1e-6) / p;
  return { mode, t, b, n, d, inv, ppm, p, u0, w1, nu: Math.max(1, Math.round((u1 - u0) * p)), nv: Math.max(1, Math.round((w1 - w0) * p)), us, ws };
}
// texel (i,j) (j from the top) -> local u,w
export function texelUW(g, i, j) {
  if (g.mode === 'fit') return [g.umin + (i + 0.5) / g.nu * g.du, g.wmax - (j + 0.5) / g.nv * g.dw];
  return [g.u0 + (i + 0.5) / g.p, g.w1 - (j + 0.5) / g.p];
}
// sample the base texture at local (u,w) -> [r,g,b] and emissive [r,g,b]|null (GPU-identical nearest lookup, flipY convention)
export function sampleTex(te, g, u, w) {
  let x, y;
  if (g.mode === 'fit') { x = Math.min(te.w - 1, Math.max(0, Math.floor((u - g.umin) / g.du * te.w))); y = Math.min(te.h - 1, Math.max(0, Math.floor((g.wmax - w) / g.dw * te.h))); }
  else { const ppm = te.w / te.tile; x = ((Math.floor(u * ppm) % te.w) + te.w) % te.w; y = te.h - 1 - (((Math.floor(w * ppm) % te.h) + te.h) % te.h); }
  const i = (y * te.w + x) * 4, D = te.data.data; const c = [D[i], D[i + 1], D[i + 2]]; c.a = D[i + 3];
  let e = null; if (te.edata) { const E = te.edata.data; if (E[i] + E[i + 1] + E[i + 2] > 6) e = [E[i], E[i + 1], E[i + 2]]; }
  return [c, e];
}
function pack(sizes, maxW = 4096) {
  const order = sizes.map((s, i) => i).sort((a, b) => sizes[b][1] - sizes[a][1]);
  for (let W = 64; W <= maxW; W *= 2) { let x = 0, y = 0, rh = 0, ok = true; const pl = [];
    for (const i of order) { const w = sizes[i][0] + 2, h = sizes[i][1] + 2; if (w > W) { ok = false; break; } if (x + w > W) { x = 0; y += rh; rh = 0; } pl[i] = [x, y]; x += w; rh = Math.max(rh, h); }
    if (ok && y + rh <= W) return { W, pl }; }
  throw new Error('This piece is too big for one atlas - split it or lower the texel density');
}

// ---------- part unwrap (used by texture paint) ----------
export function unwrapPart(part, density = 16) {
  const faces = buildFaces(part.shape, part.p).map(f => { const n = newell(f.v).normalize(); const fm = faceMaterial(part, f.role, f); return { ...f, n, ...fm, g: faceGrid(f.v, n, fm.mode, fm.te, density, fm.te.kit ? 32 : Infinity) }; });
  const { W, pl } = pack(faces.map(f => [f.g.nu, f.g.nv]), 2048);
  faces.forEach((f, k) => { f.rect = pl[k]; });
  return { W, H: W, faces, sig: faces.map(f => f.g.nu + 'x' + f.g.nv).join(',') + '@' + W };
}
// atlas pixel coordinates of a local vertex on a face
export function vertexAtlasXY(f, v) {
  const g = f.g, u = v.dot(g.t), w = v.dot(g.b);
  const x = g.mode === 'fit' ? (u - g.umin) / g.du * g.nu : (u - g.u0) * g.p; const y = g.mode === 'fit' ? (g.wmax - w) / g.dw * g.nv : (g.w1 - w) * g.p;
  return [f.rect[0] + 1 + x, f.rect[1] + 1 + y];
}

// ---------- AO helpers ----------
const fib = (k) => Array.from({ length: k }, (_, i) => { const u = (i + 0.5) / k, r = Math.sqrt(u), ph = i * 2.399963; return [r * Math.cos(ph), r * Math.sin(ph), Math.sqrt(1 - u)]; });
function blur3(a, w, h) { const o = new Float32Array(a.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = Math.min(w - 1, Math.max(0, x + dx)), yy = Math.min(h - 1, Math.max(0, y + dy)); s += a[yy * w + xx]; } o[y * w + x] = s / 9; } return o; }
function regularize(l, w, h) { // 3x3 mode filter (kills specks) + 1px "mid" halo around dark regions -> clean pixel-art bands
  if (w < 3 || h < 3) return l; const nw = new Uint8Array(l.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = [0, 0, 0];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) c[l[Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))]]++;
    const me = l[y * w + x], mx = Math.max(...c); nw[y * w + x] = c[me] >= mx ? me : c.indexOf(mx); }
  const out = nw.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (nw[y * w + x] !== 0) continue;
    const nb = (xx, yy) => xx >= 0 && yy >= 0 && xx < w && yy < h && nw[yy * w + xx] === 2; if (nb(x - 1, y) || nb(x + 1, y) || nb(x, y - 1) || nb(x, y + 1)) out[y * w + x] = 1; }
  return out; }
const hexRGB = (h) => [0, 2, 4].map(i => parseInt(h.replace('#', '').slice(i, i + 2), 16) / 255);
const tick = () => new Promise(r => setTimeout(r, 0));

// smooth looks: AO on a coarse grid over the face, interpolated -> white / mid / dark tint as a gradient (+ a soft contact shadow at wall feet)
function smoothShade(px, emask, wy, nu, nv, g, { S, N, shade, tm, td, grid, ao }) {
  const fit = g.mode === 'fit', gw = Math.max(2, Math.ceil((fit ? g.du : nu / g.p) * grid) + 1), gh = Math.max(2, Math.ceil((fit ? g.dw : nv / g.p) * grid) + 1); let A = new Float32Array(gw * gh);
  if (ao) { for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) A[j * gw + i] = ao(...texelUW(g, i / (gw - 1) * (nu - 1), j / (gh - 1) * (nv - 1))); if (grid > 8) A = blur3(A, gw, gh); }
  const base = N.y > 0.9 ? 0.12 : 0.04, foot = S.ground && Math.abs(N.y) < 0.5;   // base: what an open face gets from its own voxels
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * nu + i; if (emask[k]) continue; const x = nu > 1 ? i / (nu - 1) * (gw - 1) : 0, y = nv > 1 ? j / (nv - 1) * (gh - 1) : 0, i0 = Math.min(gw - 2, Math.floor(x)), j0 = Math.min(gh - 2, Math.floor(y)), a = x - i0, b = y - j0, q = j0 * gw + i0;
    let t = Math.max(0, (A[q] * (1 - a) + A[q + 1] * a) * (1 - b) + (A[q + gw] * (1 - a) + A[q + gw + 1] * a) * b - base) * 2 * S.strength;
    if (foot && wy[k] > -0.05 && wy[k] < 0.4) t = Math.max(t, 0.8 * (1 - Math.max(0, wy[k]) / 0.4)); t = Math.min(1, t) * 2;
    for (let c = 0; c < 3; c++) px[k * 4 + c] *= shade * (t < 1 ? 1 + (tm[c] - 1) * t : tm[c] + (td[c] - tm[c]) * (t - 1)); } }

// ---------- the bake ----------
// piece = {parts:[...]}; returns {geometry, atlas(canvas), emis(canvas|null), W, stats}
// opts.split = Set of part ids that get their own surface (animated parts), opts.fx = 'live' (shader parts get their own surface with tile UVs,
// not in the atlas) | 'none' (shader parts are baked like normal textured parts), opts.bakedTex = Map partId -> texture id to use instead (baked shader frame)
// does a piece stand on the ground? piece.bake.foot = the user's answer, HOOK.stands(piece) = what the levels show (null = unknown)
export const HOOK = { stands: null };
export const standsAuto = (piece) => (HOOK.stands && HOOK.stands(piece)) ?? true;
export async function bakePiece(piece, settings = {}, progress = () => {}, opts = {}) {
  const auto = !settings.look || settings.look === 'auto', look = auto ? kitsIn([piece])[0] || 'pixel' : settings.look, grid = LOOKS[look].grid;
  const S = { ...BAKE_DEFAULTS, ...settings, ...(auto && grid ? LOOKS[look].set : {}) };
  if (S.ground && !(piece.bake?.foot ?? (grid ? standsAuto(piece) : true))) S.ground = false;   // an upper storey has no dark foot
  const all = [], meshParts = [];
  for (let part of piece.parts) {
    if (part.hidden || (opts.noBlend && texOrDefault(part.mat.tex).blend)) continue;
    if (part.shape !== 'mesh' && texOrDefault(part.mat.tex).blend) { // contact shadow: its own see-through surface, no AO
      const M = partMatrix(part), NM = new THREE.Matrix3().getNormalMatrix(M); for (const f of buildFaces(part.shape, part.p)) { const nl = newell(f.v).normalize(); all.push({ part, M, lv: f.v, nl, nw: nl.clone().applyMatrix3(NM).normalize(), wv: f.v.map(v => v.clone().applyMatrix4(M)), thin: true, te: texOrDefault(part.mat.tex), mode: 'fit', fxLive: true, plain: true, surf: 'blend:' + part.mat.tex }); } continue; }
    const fxLive = opts.fx === 'live' && part.shape !== 'mesh' && !!effectiveShader(part) && !(opts.bakedTex && opts.bakedTex.has(part.id));
    const capLive = opts.fx === 'live' && part.shape !== 'mesh' && !!part.cap && !!capShader(part) && !(opts.bakedTex && opts.bakedTex.has(part.id));
    if (opts.bakedTex && opts.bakedTex.has(part.id)) part = { ...part, mat: { ...part.mat, tex: opts.bakedTex.get(part.id) }, cap: null };
    const surf = fxLive ? 'fx:' + part.id : opts.split && opts.split.has(part.id) ? 'anim:' + part.id : 'static';
    if (part.shape === 'mesh') { // imported mesh: keeps its own (already pixel-art) texture as one island, casts AO onto the rest
      const a = assetOf(part); if (!a) continue; const M = partMatrix(part); const NM = new THREE.Matrix3().getNormalMatrix(M); const tris = [];
      for (const f of buildFaces('mesh', part.p, a)) { const nl = newell(f.v).normalize(); const wv = f.v.map(v => v.clone().applyMatrix4(M)); const nw = nl.clone().applyMatrix3(NM).normalize();
        tris.push({ wv, uvs: f.uvs, nw }); all.push({ wv, nw, meshTri: true, thin: false, rod: false }); }
      meshParts.push({ part, a, tris, surf }); continue; }
    const M = partMatrix(part); const NM = new THREE.Matrix3().getNormalMatrix(M); const faces = buildFaces(part.shape, part.p);
    const lv = faces.flatMap(f => f.v); const bb = new THREE.Box3().setFromPoints(lv); const sz = bb.getSize(new THREE.Vector3()); const dims = [sz.x, sz.y, sz.z].sort((a, b) => a - b);
    const rod = dims[1] < 0.14; // thin posts/rails/balusters cast no AO (kit rule: avoids dirt-like specks)
    let paint = null, uw = null; const pr = PAINT.get(part.id);
    if (pr) { uw = unwrapPart(part, 16); if (uw.sig === pr.sig) paint = pr; }
    faces.forEach((f, fi) => { const nl = newell(f.v).normalize(); const fm = faceMaterial(part, f.role, f); fm.te = shrink(fm.te, S.density);
      all.push({ part, M, NM, lv: f.v, nl, nw: nl.clone().applyMatrix3(NM).normalize(), wv: f.v.map(v => v.clone().applyMatrix4(M)), thin: f.thin, rod, role: f.role, ...fm,
        g: grid ? faceGrid(f.v, nl, fm.mode, fm.te, 16, S.density) : faceGrid(f.v, nl, fm.mode, fm.te, S.density, fm.te.kit ? S.density : Infinity), paint, puw: uw ? uw.faces[fi] : null, ...(part.cap && f.role === 'top' ? { surf: capLive ? 'fx:' + part.id + '~cap' : surf === 'fx:' + part.id ? (opts.split && opts.split.has(part.id) ? 'anim:' + part.id : 'static') : surf, fxLive: capLive } : { surf, fxLive }) }); });
  }
  if (!all.some(f => !f.plain) && !meshParts.length) throw new Error('Nothing to bake');
  // ---- voxelize occluders ----
  const CELL = 0.0625; const bb = new THREE.Box3(); all.forEach(f => f.wv.forEach(v => bb.expandByPoint(v)));
  const lo = bb.min.clone().subScalar(S.radius + 0.2), hi = bb.max.clone().addScalar(S.radius + 0.2);
  const NX = Math.ceil((hi.x - lo.x) / CELL) + 1, NY = Math.ceil((hi.y - lo.y) / CELL) + 1, NZ = Math.ceil((hi.z - lo.z) / CELL) + 1;
  if (NX * NY * NZ > 60e6) throw new Error('Piece too large for the AO grid');
  const occ = new Uint8Array(NX * NY * NZ); const vid = (x, y, z) => (Math.floor((x - lo.x) / CELL) * NY + Math.floor((y - lo.y) / CELL)) * NZ + Math.floor((z - lo.z) / CELL);
  for (const f of all) { if (f.thin || f.rod) continue; const { t, b } = faceBasis(f.nw); const P = f.wv; const q = P.map(v => [v.dot(t), v.dot(b)]); const d = f.nw.dot(P[0]);
    const xs = q.map(a => a[0]), ys = q.map(a => a[1]); const st = 0.025;
    for (let u = Math.min(...xs); u <= Math.max(...xs) + 1e-6; u += st) for (let w = Math.min(...ys); w <= Math.max(...ys) + 1e-6; w += st) {
      let inside = true; for (let i = 0; i < q.length; i++) { const a = q[i], c = q[(i + 1) % q.length]; if ((c[0] - a[0]) * (w - a[1]) - (c[1] - a[1]) * (u - a[0]) < -1e-6) { inside = false; break; } }
      if (!inside) continue; const p = t.clone().multiplyScalar(u).addScaledVector(b, w).addScaledVector(f.nw, d); occ[vid(p.x, p.y, p.z)] = 1; }
    P.forEach(p => { occ[vid(p.x, p.y, p.z)] = 1; }); }
  // ---- per-face texel islands ----
  const DIR = fib(S.rays); const steps = []; for (let s = 0.05; s <= S.radius + 1e-6; s += 0.05) steps.push(s);
  const tm = hexRGB(S.tintMid), td = hexRGB(S.tintDark); const isl = []; let done = 0; let anyCut = false;
  for (const f of all) {
    if (f.meshTri || f.fxLive) continue;
    if (f.nw.y < -0.9) { const [c] = sampleTex(f.te, f.g, f.g.us[0], f.g.ws[0]); isl.push({ f, w: 1, h: 1, px: new Uint8ClampedArray([c[0] * .5, c[1] * .5, c[2] * .5, 255]), ep: null, one: true }); continue; }
    const g = f.g, nu = g.nu, nv = g.nv; const px = new Uint8ClampedArray(nu * nv * 4); const ep = new Uint8ClampedArray(nu * nv * 4); let anyE = false;
    const aof = new Float32Array(nu * nv), wy = new Float32Array(nu * nv), emask = new Uint8Array(nu * nv);
    const { t: wt, b: wb } = faceBasis(f.nw); const N = f.nw; const shade = S.shade ? faceShade(N) : 1; const tmp = new THREE.Vector3();
    const D = DIR.map(([a, b, c]) => wt.clone().multiplyScalar(a).addScaledVector(wb, b).addScaledVector(N, c));
    const toWorld = (u, w) => (g.inv ? tmp.set(u, w, g.d).applyMatrix3(g.inv) : tmp.copy(g.t).multiplyScalar(u).addScaledVector(g.b, w).addScaledVector(g.n, g.d)).applyMatrix4(f.M);
    const aoHere = () => { let hit = 0; const ox = tmp.x + N.x * 0.09, oy = tmp.y + N.y * 0.09, oz = tmp.z + N.z * 0.09;
      for (const d of D) { for (const s of steps) { const x = ox + d.x * s, y = oy + d.y * s, z = oz + d.z * s;
        if (x < lo.x || y < lo.y || z < lo.z || x >= hi.x || y >= hi.y || z >= hi.z) break; if (occ[vid(x, y, z)]) { hit++; break; } } }
      return hit / D.length; };
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const [u, w] = texelUW(g, i, j); const k = j * nu + i;
      toWorld(u, w); wy[k] = tmp.y;
      let [c, e] = sampleTex(f.te, g, u, w); let alphaCut = false; let alpha = c.a ?? 255; c = adjust(c[0], c[1], c[2], f.hsv); if (alpha < 128) anyCut = true;
      if (f.paint && f.puw) { const pi = f.paint.img.data, W = f.paint.W, pg = f.puw.g; const ax = f.puw.rect[0] + 1 + Math.floor(i * pg.nu / nu), ay = f.puw.rect[1] + 1 + Math.floor(j * pg.nv / nv);
        const q = (ay * W + ax) * 4; const a = pi[q + 3] / 255; if (pi[q + 3] === 1) { alphaCut = true; } else if (a > 0) c = [c[0] * (1 - a) + pi[q] * a, c[1] * (1 - a) + pi[q + 1] * a, c[2] * (1 - a) + pi[q + 2] * a]; }
      if (alphaCut) { alpha = 0; anyCut = true; }
      if (e) { e = adjust(e[0], e[1], e[2], f.hsv); emask[k] = 1; anyE = true; ep.set([e[0], e[1], e[2], 255], k * 4); }
      px.set([c[0], c[1], c[2], alpha < 128 ? 0 : 255], k * 4);
      if (S.ao && !f.thin && !grid) aof[k] = aoHere();
    }
    if (grid) { smoothShade(px, emask, wy, nu, nv, g, { S, N, shade, tm, td, grid, ao: S.ao && !f.thin ? (u, w) => { toWorld(u, w); return aoHere(); } : null });
      isl.push({ f, w: nu, h: nv, px, ep: anyE ? ep : null }); if (++done % 12 === 0) { progress(done / all.length); await tick(); } continue; }
    let lvl = new Uint8Array(nu * nv);
    if (S.ao && !f.thin) { const a = blur3(blur3(aof, nu, nv), nu, nv); const flat = N.y > 0.9; const m = (flat ? 0.22 : 0.10) / S.strength, dk = (flat ? 0.40 : 0.24) / S.strength;
      for (let k = 0; k < a.length; k++) lvl[k] = a[k] >= dk ? 2 : a[k] >= m ? 1 : 0; lvl = regularize(lvl, nu, nv); }
    if (S.ground && Math.abs(N.y) < 0.5) for (let k = 0; k < lvl.length; k++) { if (wy[k] < 0.1 && wy[k] > -0.05) lvl[k] = 2; else if (wy[k] < 0.26 && wy[k] > -0.05) lvl[k] = Math.max(lvl[k], 1); }
    for (let k = 0; k < nu * nv; k++) { if (emask[k]) continue; const tt = lvl[k] === 2 ? td : lvl[k] === 1 ? tm : [1, 1, 1];
      for (let ch = 0; ch < 3; ch++) px[k * 4 + ch] = px[k * 4 + ch] * shade * tt[ch]; }
    isl.push({ f, w: nu, h: nv, px, ep: anyE ? ep : null });
    if (++done % 12 === 0) { progress(done / all.length); await tick(); }
  }
  for (const mp of meshParts) { const a = mp.a, D = a.data.data, px = new Uint8ClampedArray(D.length);
    for (let k = 0; k < D.length; k += 4) { const c = adjust(D[k], D[k + 1], D[k + 2], mp.part.mat); px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = a.hasAlpha && D[k + 3] < 128 ? 0 : 255; } if (a.hasAlpha) anyCut = true;
    isl.push({ mesh: mp, w: a.w, h: a.h, px, ep: null }); }
  // ---- pack + write atlas ----
  const { W, pl } = pack(isl.map(s => [s.w, s.h]));
  const atlas = document.createElement('canvas'); atlas.width = atlas.height = W; const ctx = atlas.getContext('2d'); const A = ctx.createImageData(W, W);
  let emisAny = isl.some(s => s.ep); const EA = emisAny ? new ImageData(W, W) : null; for (let k = 3; EA && k < EA.data.length; k += 4) EA.data[k] = 255;
  isl.forEach((s, k) => { const [x0, y0] = pl[k]; s.rect = [x0, y0];
    for (let y = -1; y <= s.h; y++) for (let x = -1; x <= s.w; x++) { const sx = Math.min(s.w - 1, Math.max(0, x)), sy = Math.min(s.h - 1, Math.max(0, y)); const si = (sy * s.w + sx) * 4, di = ((y0 + 1 + y) * W + (x0 + 1 + x)) * 4;
      A.data[di] = s.px[si]; A.data[di + 1] = s.px[si + 1]; A.data[di + 2] = s.px[si + 2]; A.data[di + 3] = s.px[si + 3] ?? 255;
      if (s.ep && EA) { EA.data[di] = s.ep[si]; EA.data[di + 1] = s.ep[si + 1]; EA.data[di + 2] = s.ep[si + 2]; } } });
  ctx.putImageData(A, 0, 0); let emis = null; if (EA) { emis = document.createElement('canvas'); emis.width = emis.height = W; emis.getContext('2d').putImageData(EA, 0, 0); }
  // ---- geometry with atlas UVs (one group per surface: static, each animated part, each live-shader part) ----
  const SURF = new Map(); const bucket = (k) => { if (!SURF.has(k)) SURF.set(k, { pos: [], nor: [], uv: [], col: [] }); return SURF.get(k); };
  isl.forEach(s => { if (s.mesh) { const B = bucket(s.mesh.surf || 'static'); for (const t of s.mesh.tris) for (let k = 0; k < 3; k++) { const v = t.wv[k], [u, vv] = t.uvs[k];
        const uu = ((u % 1) + 1) % 1 === 0 && u !== 0 ? 1 : (u < 0 || u > 1 ? ((u % 1) + 1) % 1 : u), vq = (vv < 0 || vv > 1 ? ((vv % 1) + 1) % 1 : vv);
        B.pos.push(v.x, v.y, v.z); B.nor.push(t.nw.x, t.nw.y, t.nw.z); B.uv.push((s.rect[0] + 1 + uu * s.w) / W, 1 - (s.rect[1] + 1 + vq * s.h) / W); B.col.push(1, 1, 1); } return; }
    const f = s.f; const B = bucket(f.surf || 'static'); const verts = f.wv; const uvs = f.lv.map(v => {
      if (s.one) return [(s.rect[0] + 1.5) / W, 1 - (s.rect[1] + 1.5) / W];
      const g = f.g, u = v.dot(g.t), w = v.dot(g.b);
      const x = g.mode === 'fit' ? (u - g.umin) / g.du * g.nu : (u - g.u0) * g.p, y = g.mode === 'fit' ? (g.wmax - w) / g.dw * g.nv : (g.w1 - w) * g.p;
      return [(s.rect[0] + 1 + x) / W, 1 - (s.rect[1] + 1 + y) / W]; });
    for (let k = 1; k < verts.length - 1; k++) for (const idx of [0, k, k + 1]) { B.pos.push(verts[idx].x, verts[idx].y, verts[idx].z); B.nor.push(f.nw.x, f.nw.y, f.nw.z); B.uv.push(...uvs[idx]); B.col.push(1, 1, 1); } });
  // live-shader faces: texture-space UVs like the viewport (Godot convention: v down), vertex colour = Whisk's face shading
  for (const f of all) { if (!f.fxLive) continue; const B = bucket(f.surf); const uvs = faceUV(f.lv, f.nl, f.mode, f.te.tile); const sh = S.shade && !f.plain ? (f.te.edata ? 1 : faceShade(f.nw)) : 1;
    for (let k = 1; k < f.wv.length - 1; k++) for (const idx of [0, k, k + 1]) { const v = f.wv[idx]; B.pos.push(v.x, v.y, v.z); B.nor.push(f.nw.x, f.nw.y, f.nw.z); B.uv.push(uvs[idx][0], 1 - uvs[idx][1]); B.col.push(sh, sh, sh); } }
  const pos = [], nor = [], uv = [], col = []; const groups = []; const keys = [...SURF.keys()].sort((a, b) => (a === 'static' ? -1 : b === 'static' ? 1 : a < b ? -1 : 1));
  for (const k of keys) { const B = SURF.get(k); const start = pos.length / 3; for (const [to, from] of [[pos, B.pos], [nor, B.nor], [uv, B.uv], [col, B.col]]) for (const x of from) to.push(x); // no push(...): dense pieces overflow the stack
    groups.push({ key: k, kind: k === 'static' ? 'static' : k.split(':')[0], partId: k === 'static' || k.startsWith('blend:') ? null : k.slice(k.indexOf(':') + 1).split('~')[0], tex: k.startsWith('blend:') ? k.slice(6) : null, sub: k.includes('~') ? k.split('~')[1] : null, start, count: B.pos.length / 3 }); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (opts.fx === 'live' || opts.split) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (groups.length > 1) groups.forEach((gr, i) => geo.addGroup(gr.start, gr.count, i));
  progress(1); return { geometry: geo, groups, atlas, emis, W, look, smooth: !!grid, hasAlpha: anyCut, stats: { tris: pos.length / 9, faces: isl.length, atlas: W } };
}
// see-through material of a contact shadow (UVs run down, so the picture is not flipped)
export function blendMat(id) { const t = new THREE.CanvasTexture(TEX[id].img); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, name: 'whisk_' + id }); }
export function bakedMesh(res, name) {
  const mk = (c) => { const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = res.smooth ? THREE.LinearFilter : THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; t.userData.raw = true; return t; };
  const mat = new THREE.MeshStandardMaterial({ map: mk(res.atlas), roughness: 1, metalness: 0, name: name + '_mat' }); if (res.hasAlpha) { mat.alphaTest = 0.5; mat.side = THREE.DoubleSide; }
  if (res.emis) { mat.emissiveMap = mk(res.emis); mat.emissive = new THREE.Color(1, 1, 1); }
  const m = new THREE.Mesh(res.geometry, res.groups.some(g => g.tex) ? res.groups.map(g => g.tex ? blendMat(g.tex) : mat) : mat); m.name = name; return m;
}
