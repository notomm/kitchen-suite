// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Liquid solver: FLIP on a staggered (MAC) grid, like Blender's Mantaflow liquids and Houdini's
// FLIP, made small enough to preview live and bake quickly.
//   particles carry the liquid; each step: particles → grid, gravity, surface tension, viscosity
//   (implicit), pressure (conjugate gradient, free surface), grid → particles (FLIP/PIC mix),
//   advection (RK2), collisions with signed distance fields (friction, stickiness, thickness).
//   Surfaces: particles → smooth signed distance field → marching tetrahedra.
// No imports: it runs inside a Worker (liquidworker.js) as well as on the page.

export function liquidDims(props) {
  const s = props.size, res = Math.max(8, Math.min(256, Math.round(props.resolution || 48)));
  const h = Math.max(s[0], s[1], s[2]) / res;
  return { nx: Math.max(4, Math.round(s[0] / h)), ny: Math.max(4, Math.round(s[1] / h)), nz: Math.max(4, Math.round(s[2] / h)), h };
}
let seed = 1234567;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// ---------- signed distance of colliders ----------
// closest point on a triangle (Ericson), squared distance
function triDist2(px, py, pz, t, o) {
  const ax = t[o], ay = t[o + 1], az = t[o + 2], bx = t[o + 3], by = t[o + 4], bz = t[o + 5], cx = t[o + 6], cy = t[o + 7], cz = t[o + 8];
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let qx, qy, qz;
  if (d1 <= 0 && d2 <= 0) { qx = ax; qy = ay; qz = az; }
  else {
    const bpx = px - bx, bpy = py - by, bpz = pz - bz; const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { qx = bx; qy = by; qz = bz; }
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); qx = ax + abx * v; qy = ay + aby * v; qz = az + abz * v; }
      else {
        const cpx = px - cx, cpy = py - cy, cpz = pz - cz; const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) { qx = cx; qy = cy; qz = cz; }
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); qx = ax + acx * w; qy = ay + acy * w; qz = az + acz * w; }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); qx = bx + (cx - bx) * w; qy = by + (cy - by) * w; qz = bz + (cz - bz) * w; }
            else { const den = 1 / (va + vb + vc); const v = vb * den, w = vc * den; qx = ax + abx * v + acx * w; qy = ay + aby * v + acy * w; qz = az + abz * v + acz * w; }
          }
        }
      }
    }
  }
  const dx = px - qx, dy = py - qy, dz = pz - qz; return dx * dx + dy * dy + dz * dz;
}
// triangles already in domain space (9 floats each); closed meshes get a real inside (ray parity),
// open ones (planes, single walls) become shells of `thickness`
export function meshSDF(dim, tris, closed, thickness) {
  const { nx, ny, nz, h, ox, oy, oz } = dim; const N = nx * ny * nz; const band = 3 * h;
  const d2 = new Float32Array(N).fill(band * band);
  const nt = tris.length / 9;
  for (let t = 0; t < nt; t++) {
    const o = t * 9; let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let v = 0; v < 3; v++) { const x = tris[o + v * 3], y = tris[o + v * 3 + 1], z = tris[o + v * 3 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const i0 = Math.max(0, Math.floor((x0 - band - ox) / h - 0.5)), i1 = Math.min(nx - 1, Math.ceil((x1 + band - ox) / h - 0.5));
    const j0 = Math.max(0, Math.floor((y0 - band - oy) / h - 0.5)), j1 = Math.min(ny - 1, Math.ceil((y1 + band - oy) / h - 0.5));
    const k0 = Math.max(0, Math.floor((z0 - band - oz) / h - 0.5)), k1 = Math.min(nz - 1, Math.ceil((z1 + band - oz) / h - 0.5));
    for (let k = k0; k <= k1; k++) { const pz = oz + (k + 0.5) * h;
      for (let j = j0; j <= j1; j++) { const py = oy + (j + 0.5) * h; let a = i0 + nx * (j + ny * k);
        for (let i = i0; i <= i1; i++, a++) { const dd = triDist2(ox + (i + 0.5) * h, py, pz, tris, o); if (dd < d2[a]) d2[a] = dd; } } }
  }
  const phi = new Float32Array(N); for (let a = 0; a < N; a++) phi[a] = Math.sqrt(d2[a]);
  if (closed) {
    // ray parity along +x through every cell row: crossings flip inside/outside
    const hits = new Map();
    for (let t = 0; t < nt; t++) {
      const o = t * 9; const ay = tris[o + 1], az = tris[o + 2], by = tris[o + 4], bz = tris[o + 5], cy = tris[o + 7], cz = tris[o + 8];
      // (from 0.501 cells: the rays below run a hair above the middle, and a row left out here lost the inside of shapes centred on the grid)
      const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - oy) / h - 0.501)), j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - oy) / h - 0.5));
      const k0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - oz) / h - 0.501)), k1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - oz) / h - 0.5));
      const det = (by - ay) * (cz - az) - (cy - ay) * (bz - az); if (Math.abs(det) < 1e-12) continue;
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) {
        const py = oy + (j + 0.50013) * h, pz = oz + (k + 0.50029) * h;   // (a hair off centre: rays don't run along the edges of boxes)
        const l1 = ((py - ay) * (cz - az) - (cy - ay) * (pz - az)) / det, l2 = ((by - ay) * (pz - az) - (py - ay) * (bz - az)) / det;
        if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
        const x = tris[o] + (tris[o + 3] - tris[o]) * l1 + (tris[o + 6] - tris[o]) * l2;
        const key = j + ny * k; let arr = hits.get(key); if (!arr) hits.set(key, (arr = [])); arr.push(x);
      }
    }
    for (const [key, arr] of hits) {
      arr.sort((a, b) => a - b); const j = key % ny, k = (key / ny) | 0;
      for (let q = 0; q + 1 < arr.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((arr[q] - ox) / h - 0.5)), i1 = Math.min(nx - 1, Math.floor((arr[q + 1] - ox) / h - 0.5));
        for (let i = i0; i <= i1; i++) { const a = i + nx * (j + ny * k); phi[a] = -phi[a]; }
      }
    }
    for (let a = 0; a < N; a++) phi[a] -= thickness;
  } else { const th = Math.max(thickness, h * 0.75); for (let a = 0; a < N; a++) phi[a] -= th; }
  return phi;
}
function primSDF(dim, c) {
  const { nx, ny, nz, h, ox, oy, oz } = dim; const phi = new Float32Array(nx * ny * nz);
  for (let k = 0, a = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, a++) {
    const x = ox + (i + 0.5) * h - c.c[0], y = oy + (j + 0.5) * h - c.c[1], z = oz + (k + 0.5) * h - c.c[2];
    if (c.kind === 'sphere') phi[a] = Math.hypot(x, y, z) - c.r;
    else { const qx = Math.abs(x) - c.hs[0], qy = Math.abs(y) - c.hs[1], qz = Math.abs(z) - c.hs[2]; phi[a] = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0); }
  }
  return phi;
}
const xform = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

export class LiquidSolver {
  // props: FluidDomain3D props; scene: { colliders:[{tris (mesh space), closed, friction, stickiness, thickness, mats:[per-frame 16 floats, mesh → domain]} | {kind:'sphere'|'box', frames:[{c, r|hs}], ...}], inflows:[{shape, mode, frames:[{m: 16 floats inflow → domain, on, v:[x,y,z]}], radius, size, height, spread}], outflows:[...] }
  constructor(props, scene = {}, { maxParticles = 300000 } = {}) {
    this.props = props; this.windData = scene.winds || null; const d = liquidDims(props); Object.assign(this, d);
    const s = props.size; this.ox = -s[0] / 2; this.oy = -s[1] / 2; this.oz = -s[2] / 2;
    const { nx, ny, nz } = this; const N = nx * ny * nz; this.N = N;
    this.dim = { nx, ny, nz, h: this.h, ox: this.ox, oy: this.oy, oz: this.oz };
    this.nu = (nx + 1) * ny * nz; this.nv = nx * (ny + 1) * nz; this.nw = nx * ny * (nz + 1);
    const F = (n) => new Float32Array(n);
    this.u = F(this.nu); this.v = F(this.nv); this.w = F(this.nw); this.uo = F(this.nu); this.vo = F(this.nv); this.wo = F(this.nw);
    this.uw = F(this.nu); this.vw = F(this.nv); this.ww = F(this.nw);
    this.uv = new Uint8Array(this.nu); this.vv = new Uint8Array(this.nv); this.wv = new Uint8Array(this.nw);   // valid faces
    this.cell = new Uint8Array(N); this.count = new Uint16Array(N); this.p = F(N); this.frac = F(N);
    this.phiS = F(N).fill(1e3); this.sid = new Int16Array(N).fill(-1); this.svx = F(N); this.svy = F(N); this.svz = F(N);
    this.cap = 4096; this.n = 0; this.maxParticles = maxParticles; this.alloc(this.cap);
    this.scene = scene; this.frame = 0; this.time = 0; this.rest = 8; this.colCache = [];
    this.rp = this.h * 0.5 * 0.9;   // particle radius (spacing h/2)
    seed = 1234567 + (props.seed | 0);
    this.updateColliders(0, 1 / 30);
  }
  alloc(cap) {
    const grow = (a) => { const b = new Float32Array(cap); if (a) b.set(a.subarray(0, this.n)); return b; };
    this.px = grow(this.px); this.py = grow(this.py); this.pz = grow(this.pz); this.vx = grow(this.vx); this.vy = grow(this.vy); this.vz = grow(this.vz); this.cap = cap;
  }
  add(x, y, z, vx, vy, vz) {
    if (this.n >= this.maxParticles) return false;
    if (this.n >= this.cap) this.alloc(Math.min(this.maxParticles, this.cap * 2));
    const i = this.n++; this.px[i] = x; this.py[i] = y; this.pz[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz; return true;
  }
  remove(i) { const l = --this.n; this.px[i] = this.px[l]; this.py[i] = this.py[l]; this.pz[i] = this.pz[l]; this.vx[i] = this.vx[l]; this.vy[i] = this.vy[l]; this.vz[i] = this.vz[l]; }

  // ---------- colliders at frame f (meshes are recomputed only when they move) ----------
  updateColliders(f, dt) {
    const { N } = this; const cols = this.scene.colliders || [];
    const phiS = this.phiS, sid = this.sid; phiS.fill(1e3); sid.fill(-1); this.svx.fill(0); this.svy.fill(0); this.svz.fill(0);
    this.colProps = cols.map((c) => ({ friction: c.friction ?? 0.1, stickiness: c.stickiness ?? 0 }));
    cols.forEach((c, ci) => {
      let phi, prev = null, cur;
      if (c.verts) {   // a simulated cloth: its shape at this frame, and how fast each part of it moves
        const V = c.verts[Math.min(f, c.verts.length - 1)], P = c.verts[Math.max(0, Math.min(f - 1, c.verts.length - 1))]; const cache = this.colCache[ci]; let d = Infinity; if (cache) { d = 0; for (let q = 0; q < V.length; q++) d = Math.max(d, Math.abs(V[q] - cache.v[q])); }
        if (d < 0.03 * this.h) phi = cache.phi;
        else { const I = c.idx, t = new Float32Array(I.length * 3); for (let q = 0; q < I.length; q++) { t[3 * q] = V[3 * I[q]]; t[3 * q + 1] = V[3 * I[q] + 1]; t[3 * q + 2] = V[3 * I[q] + 2]; } phi = meshSDF(this.dim, t, c.closed, c.thickness || 0); this.colCache[ci] = { v: V, phi }; }
        const { nx, ny, nz, h, svx, svy, svz } = this; const cnt = new Map(); if (V !== P) for (let q = 0; q < V.length; q += 3) { const i = Math.floor((V[q] - this.ox) / h), j = Math.floor((V[q + 1] - this.oy) / h), k = Math.floor((V[q + 2] - this.oz) / h);
          for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let e = -2; e <= 2; e++) { const x = i + a, y = j + b, z = k + e; if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue; const id = x + nx * (y + ny * z), w = 1 / (1 + a * a + b * b + e * e); let r = cnt.get(id); if (!r) cnt.set(id, (r = [0, 0, 0, 0])); r[0] += w; r[1] += w * (V[q] - P[q]); r[2] += w * (V[q + 1] - P[q + 1]); r[3] += w * (V[q + 2] - P[q + 2]); } }
        for (let a = 0; a < N; a++) if (phi[a] < phiS[a]) { phiS[a] = phi[a]; sid[a] = ci; const r = cnt.get(a); if (r) { svx[a] = r[1] / r[0] / dt; svy[a] = r[2] / r[0] / dt; svz[a] = r[3] / r[0] / dt; } else { svx[a] = svy[a] = svz[a] = 0; } }
        return;
      }
      if (c.tris) {
        const mats = c.mats; cur = mats[Math.min(f, mats.length - 1)]; prev = f > 0 ? mats[Math.min(f - 1, mats.length - 1)] : cur;
        const cache = this.colCache[ci];
        if (cache && cache.m.every((v, i) => Math.abs(v - cur[i]) < 1e-6)) phi = cache.phi;
        else {
          const t = c.tris, out = new Float32Array(t.length);
          for (let q = 0; q < t.length; q += 3) { const p = xform(cur, t[q], t[q + 1], t[q + 2]); out[q] = p[0]; out[q + 1] = p[1]; out[q + 2] = p[2]; }
          phi = meshSDF(this.dim, out, c.closed, c.thickness || 0); this.colCache[ci] = { m: cur.slice(), phi };
        }
      } else {
        const fr = c.frames[Math.min(f, c.frames.length - 1)]; const key = JSON.stringify(fr);
        const cache = this.colCache[ci]; if (cache && cache.key === key) phi = cache.phi; else { phi = primSDF(this.dim, { kind: c.kind, ...fr }); this.colCache[ci] = { key, phi }; }
        const fp = c.frames[Math.max(0, Math.min(f - 1, c.frames.length - 1))]; cur = { c: fr.c }; prev = { c: fp.c };
      }
      // collider velocity at cells near its surface (moving buckets push the liquid)
      const moving = c.tris ? prev.some((v, i) => Math.abs(v - cur[i]) > 1e-6) : (prev.c[0] !== cur.c[0] || prev.c[1] !== cur.c[1] || prev.c[2] !== cur.c[2]);
      let rel = null;
      if (moving && c.tris) { rel = mul(cur, inv(prev)); }
      for (let a = 0; a < N; a++) {
        if (phi[a] < phiS[a]) {
          phiS[a] = phi[a]; sid[a] = ci;
          if (moving && phi[a] < 2 * this.h) {
            const i = a % this.nx, j = ((a / this.nx) | 0) % this.ny, k = (a / (this.nx * this.ny)) | 0;
            const x = this.ox + (i + 0.5) * this.h, y = this.oy + (j + 0.5) * this.h, z = this.oz + (k + 0.5) * this.h;
            if (rel) { const q = xform(rel, x, y, z); this.svx[a] = (q[0] - x) / dt; this.svy[a] = (q[1] - y) / dt; this.svz[a] = (q[2] - z) / dt; }
            else { this.svx[a] = (cur.c[0] - prev.c[0]) / dt; this.svy[a] = (cur.c[1] - prev.c[1]) / dt; this.svz[a] = (cur.c[2] - prev.c[2]) / dt; }
          } else { this.svx[a] = 0; this.svy[a] = 0; this.svz[a] = 0; }
        }
      }
    });
  }
  // the signed distance of colliders at a point (trilinear), and its gradient
  // outward direction from the colliders at a point; deep inside a closed mesh the field is flat (beyond its
  // 3-cell band), so wider steps are tried until one finds the way out
  sdfGrad(x, y, z, out) {
    const h = this.h;
    for (const e of [h * 0.5, h * 2, h * 6]) {
      const gx = this.sdf(x + e, y, z) - this.sdf(x - e, y, z), gy = this.sdf(x, y + e, z) - this.sdf(x, y - e, z), gz = this.sdf(x, y, z + e) - this.sdf(x, y, z - e);
      const gl = Math.hypot(gx, gy, gz); if (gl > 1e-9) { out[0] = gx / gl; out[1] = gy / gl; out[2] = gz / gl; return true; }
    }
    return false;
  }
  sdf(x, y, z) {
    const { nx, ny, nz, h } = this; let fx = (x - this.ox) / h - 0.5, fy = (y - this.oy) / h - 0.5, fz = (z - this.oz) / h - 0.5;
    fx = Math.min(Math.max(fx, 0), nx - 1.001); fy = Math.min(Math.max(fy, 0), ny - 1.001); fz = Math.min(Math.max(fz, 0), nz - 1.001);
    const i = fx | 0, j = fy | 0, k = fz | 0; const tx = fx - i, ty = fy - j, tz = fz - k; const f = this.phiS;
    const a = i + nx * (j + ny * k), sy = nx, sz = nx * ny;
    const c00 = f[a] + (f[a + 1] - f[a]) * tx, c10 = f[a + sy] + (f[a + sy + 1] - f[a + sy]) * tx, c01 = f[a + sz] + (f[a + sz + 1] - f[a + sz]) * tx, c11 = f[a + sz + sy] + (f[a + sz + sy + 1] - f[a + sz + sy]) * tx;
    const c0 = c00 + (c10 - c00) * ty, c1 = c01 + (c11 - c01) * ty; return c0 + (c1 - c0) * tz;
  }

  // ---------- inflow, fill, outflow ----------
  inside(sh, fr, x, y, z) {
    // fr.inv: domain → inflow local
    const q = xform(fr.inv, x, y, z);
    if (sh.shape === 'sphere') return q[0] * q[0] + q[1] * q[1] + q[2] * q[2] < sh.radius * sh.radius;
    if (sh.shape === 'cylinder') return q[0] * q[0] + q[2] * q[2] < sh.radius * sh.radius && Math.abs(q[1]) < sh.height / 2;
    return Math.abs(q[0]) < sh.size[0] / 2 && Math.abs(q[1]) < sh.size[1] / 2 && Math.abs(q[2]) < sh.size[2] / 2;
  }
  emit(f, fill) {
    const { nx, ny, nz, h, count } = this;
    for (const s of this.scene.inflows || []) {
      if ((s.mode === 'fill') !== fill) continue;
      const fr = s.frames[Math.min(f, s.frames.length - 1)]; if (!fr.on && !fill) continue;
      const [x0, y0, z0, x1, y1, z1] = fr.box;
      const i0 = Math.max(0, Math.floor((x0 - this.ox) / h)), i1 = Math.min(nx - 1, Math.floor((x1 - this.ox) / h));
      const j0 = Math.max(0, Math.floor((y0 - this.oy) / h)), j1 = Math.min(ny - 1, Math.floor((y1 - this.oy) / h));
      const k0 = Math.max(0, Math.floor((z0 - this.oz) / h)), k1 = Math.min(nz - 1, Math.floor((z1 - this.oz) / h));
      const sp = s.spread || 0;
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const a = i + nx * (j + ny * k); if (this.phiS[a] < 0) continue;
        const have = fill ? 0 : count[a]; if (have >= this.rest * 0.75) continue;
        // 2×2×2 jittered sub-cells
        for (let q = 0; q < 8; q++) {
          if (!fill && q < have) continue;
          const x = this.ox + (i + 0.25 + 0.5 * (q & 1) + (rnd() - 0.5) * 0.4) * h, y = this.oy + (j + 0.25 + 0.5 * ((q >> 1) & 1) + (rnd() - 0.5) * 0.4) * h, z = this.oz + (k + 0.25 + 0.5 * (q >> 2) + (rnd() - 0.5) * 0.4) * h;
          if (!this.inside(s, fr, x, y, z) || this.sdf(x, y, z) < this.rp) continue;
          const v = fr.v; const r = sp * Math.hypot(v[0], v[1], v[2]);
          if (!this.add(x, y, z, v[0] + (rnd() - 0.5) * r, v[1] + (rnd() - 0.5) * r, v[2] + (rnd() - 0.5) * r)) return;
          count[a]++;
        }
      }
    }
  }
  inflowVelocities(f) {
    // particles inside an active inflow keep its velocity (like Blender's inflow objects)
    for (const s of this.scene.inflows || []) {
      if (s.mode === 'fill') continue; const fr = s.frames[Math.min(f, s.frames.length - 1)]; if (!fr.on) continue;
      const [x0, y0, z0, x1, y1, z1] = fr.box;
      for (let p = 0; p < this.n; p++) { const x = this.px[p], y = this.py[p], z = this.pz[p]; if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) continue; if (this.inside(s, fr, x, y, z)) { this.vx[p] = fr.v[0]; this.vy[p] = fr.v[1]; this.vz[p] = fr.v[2]; } }
    }
  }
  outflow(f) {
    const walls = this.props.walls || 'floor'; const r = this.rp;
    const lo = [this.ox, this.oy, this.oz], hi = [-this.ox, -this.oy, -this.oz];
    const outs = (this.scene.outflows || []).map((s) => ({ s, fr: s.frames[Math.min(f, s.frames.length - 1)] })).filter((o) => o.fr.on);
    for (let p = this.n - 1; p >= 0; p--) {
      const x = this.px[p], y = this.py[p], z = this.pz[p];
      let gone = false;
      if (walls !== 'box') { if (x < lo[0] || x > hi[0] || z < lo[2] || z > hi[2] || y > hi[1]) gone = true; if (walls === 'open' && y < lo[1]) gone = true; }
      if (!gone) for (const o of outs) { const [x0, y0, z0, x1, y1, z1] = o.fr.box; if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1 && this.inside(o.s, o.fr, x, y, z)) { gone = true; break; } }
      if (!Number.isFinite(x + y + z)) gone = true;
      if (gone) this.remove(p);
    }
    void r;
  }

  // ---------- particle ↔ grid ----------
  countCells() {
    const { nx, ny, nz, h, count } = this; count.fill(0);
    for (let p = 0; p < this.n; p++) {
      const i = Math.floor((this.px[p] - this.ox) / h), j = Math.floor((this.py[p] - this.oy) / h), k = Math.floor((this.pz[p] - this.oz) / h);
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue; const a = i + nx * (j + ny * k); if (count[a] < 65535) count[a]++;
    }
  }
  splat(grid, wts, X, Y, Z, gx, gy, gz, val, sx, sy, sz) {
    // trilinear weights on a staggered component grid with dims (X,Y,Z), position in that grid's index space
    gx = Math.min(Math.max(gx, 0), X - 1.0001); gy = Math.min(Math.max(gy, 0), Y - 1.0001); gz = Math.min(Math.max(gz, 0), Z - 1.0001);
    const i = gx | 0, j = gy | 0, k = gz | 0; const fx = gx - i, fy = gy - j, fz = gz - k;
    const a = i + X * (j + Y * k), SY = X, SZ = X * Y;
    const w000 = (1 - fx) * (1 - fy) * (1 - fz), w100 = fx * (1 - fy) * (1 - fz), w010 = (1 - fx) * fy * (1 - fz), w110 = fx * fy * (1 - fz);
    const w001 = (1 - fx) * (1 - fy) * fz, w101 = fx * (1 - fy) * fz, w011 = (1 - fx) * fy * fz, w111 = fx * fy * fz;
    grid[a] += w000 * val; wts[a] += w000; grid[a + 1] += w100 * val; wts[a + 1] += w100;
    grid[a + SY] += w010 * val; wts[a + SY] += w010; grid[a + SY + 1] += w110 * val; wts[a + SY + 1] += w110;
    grid[a + SZ] += w001 * val; wts[a + SZ] += w001; grid[a + SZ + 1] += w101 * val; wts[a + SZ + 1] += w101;
    grid[a + SZ + SY] += w011 * val; wts[a + SZ + SY] += w011; grid[a + SZ + SY + 1] += w111 * val; wts[a + SZ + SY + 1] += w111;
    void sx; void sy; void sz;
  }
  interp(grid, X, Y, Z, gx, gy, gz) {
    gx = Math.min(Math.max(gx, 0), X - 1.0001); gy = Math.min(Math.max(gy, 0), Y - 1.0001); gz = Math.min(Math.max(gz, 0), Z - 1.0001);
    const i = gx | 0, j = gy | 0, k = gz | 0; const fx = gx - i, fy = gy - j, fz = gz - k;
    const a = i + X * (j + Y * k), SY = X, SZ = X * Y; const f = grid;
    const c00 = f[a] + (f[a + 1] - f[a]) * fx, c10 = f[a + SY] + (f[a + SY + 1] - f[a + SY]) * fx, c01 = f[a + SZ] + (f[a + SZ + 1] - f[a + SZ]) * fx, c11 = f[a + SZ + SY] + (f[a + SZ + SY + 1] - f[a + SZ + SY]) * fx;
    const c0 = c00 + (c10 - c00) * fy, c1 = c01 + (c11 - c01) * fy; return c0 + (c1 - c0) * fz;
  }
  velAt(x, y, z, U, V, W) {
    const { nx, ny, nz, h } = this; const gx = (x - this.ox) / h, gy = (y - this.oy) / h, gz = (z - this.oz) / h;
    return [this.interp(U, nx + 1, ny, nz, gx, gy - 0.5, gz - 0.5), this.interp(V, nx, ny + 1, nz, gx - 0.5, gy, gz - 0.5), this.interp(W, nx, ny, nz + 1, gx - 0.5, gy - 0.5, gz)];
  }
  p2g() {
    const { nx, ny, nz, h, u, v, w, uw, vw, ww } = this; u.fill(0); v.fill(0); w.fill(0); uw.fill(0); vw.fill(0); ww.fill(0);
    for (let p = 0; p < this.n; p++) {
      const gx = (this.px[p] - this.ox) / h, gy = (this.py[p] - this.oy) / h, gz = (this.pz[p] - this.oz) / h;
      this.splat(u, uw, nx + 1, ny, nz, gx, gy - 0.5, gz - 0.5, this.vx[p]);
      this.splat(v, vw, nx, ny + 1, nz, gx - 0.5, gy, gz - 0.5, this.vy[p]);
      this.splat(w, ww, nx, ny, nz + 1, gx - 0.5, gy - 0.5, gz, this.vz[p]);
    }
    for (let a = 0; a < this.nu; a++) { this.uv[a] = uw[a] > 1e-6 ? 1 : 0; if (uw[a] > 1e-6) u[a] /= uw[a]; }
    for (let a = 0; a < this.nv; a++) { this.vv[a] = vw[a] > 1e-6 ? 1 : 0; if (vw[a] > 1e-6) v[a] /= vw[a]; }
    for (let a = 0; a < this.nw; a++) { this.wv[a] = ww[a] > 1e-6 ? 1 : 0; if (ww[a] > 1e-6) w[a] /= ww[a]; }
  }
  markCells() {
    const { N, cell, count, phiS } = this;
    for (let a = 0; a < N; a++) cell[a] = phiS[a] < 0 ? 2 : count[a] > 0 ? 1 : 0;
  }
  // velocities of faces touching a solid (or a closed domain wall) follow the solid
  boundary() {
    const { nx, ny, nz, u, v, w, cell } = this; const walls = this.props.walls || 'floor';
    const sideWall = walls === 'box', floorWall = walls !== 'open';
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i <= nx; i++) {
      const a = i + (nx + 1) * (j + ny * k); const l = i > 0 ? cell[i - 1 + nx * (j + ny * k)] : (sideWall ? 2 : 0), r = i < nx ? cell[i + nx * (j + ny * k)] : (sideWall ? 2 : 0);
      if (l === 2 || r === 2) { const c = l === 2 && i > 0 ? i - 1 + nx * (j + ny * k) : i < nx ? i + nx * (j + ny * k) : -1; u[a] = c >= 0 && cell[c] === 2 ? this.svx[c] : 0; }
    }
    for (let k = 0; k < nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i < nx; i++) {
      const a = i + nx * (j + (ny + 1) * k); const b = j > 0 ? cell[i + nx * (j - 1 + ny * k)] : (floorWall ? 2 : 0), t = j < ny ? cell[i + nx * (j + ny * k)] : (sideWall ? 2 : 0);
      if (b === 2 || t === 2) { const c = b === 2 && j > 0 ? i + nx * (j - 1 + ny * k) : j < ny ? i + nx * (j + ny * k) : -1; v[a] = c >= 0 && cell[c] === 2 ? this.svy[c] : 0; }
    }
    for (let k = 0; k <= nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = i + nx * (j + ny * k); const b = k > 0 ? cell[i + nx * (j + ny * (k - 1))] : (sideWall ? 2 : 0), f = k < nz ? cell[i + nx * (j + ny * k)] : (sideWall ? 2 : 0);
      if (b === 2 || f === 2) { const c = b === 2 && k > 0 ? i + nx * (j + ny * (k - 1)) : k < nz ? i + nx * (j + ny * k) : -1; w[a] = c >= 0 && cell[c] === 2 ? this.svz[c] : 0; }
    }
  }
  // surface tension (continuum surface force on the smoothed liquid fraction) and gravity
  forces(dt) {
    const { nx, ny, nz, h, v, frac, count } = this; const g = this.props.gravity ?? -9.81;
    for (let a = 0; a < this.nv; a++) v[a] += g * dt;
    const sigma = this.props.surface_tension || 0; if (sigma <= 0) return;
    const N = this.N; for (let a = 0; a < N; a++) frac[a] = Math.min(1, count[a] / this.rest);
    // one blur pass
    const f2 = new Float32Array(N); const sy = nx, sz = nx * ny;
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = i + nx * (j + ny * k); f2[a] = (frac[a] * 2 + frac[a - 1] + frac[a + 1] + frac[a - sy] + frac[a + sy] + frac[a - sz] + frac[a + sz]) / 8; }
    // normal n = ∇f/|∇f| at cells, curvature κ = -div(n), force ∝ σ κ ∇f on faces
    const gxv = new Float32Array(N), gyv = new Float32Array(N), gzv = new Float32Array(N), kap = new Float32Array(N);
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = i + nx * (j + ny * k); const gx = (f2[a + 1] - f2[a - 1]) / 2, gy = (f2[a + sy] - f2[a - sy]) / 2, gz = (f2[a + sz] - f2[a - sz]) / 2; const l = Math.hypot(gx, gy, gz); if (l > 1e-3) { gxv[a] = gx / l; gyv[a] = gy / l; gzv[a] = gz / l; } }
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = i + nx * (j + ny * k); kap[a] = -((gxv[a + 1] - gxv[a - 1]) + (gyv[a + sy] - gyv[a - sy]) + (gzv[a + sz] - gzv[a - sz])) / (2 * h); }
    const s = sigma * dt * 0.02;
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const a = i + nx * (j + ny * k); const gx = (f2[a] - f2[a - 1]) / h, gy = (f2[a] - f2[a - sy]) / h, gz = (f2[a] - f2[a - sz]) / h;
      if (gx) this.u[i + (nx + 1) * (j + ny * k)] += s * 0.5 * (kap[a] + kap[a - 1]) * gx;
      if (gy) v[i + nx * (j + (ny + 1) * k)] += s * 0.5 * (kap[a] + kap[a - sy]) * gy;
      if (gz) this.w[a] += s * 0.5 * (kap[a] + kap[a - sz]) * gz;
    }
  }
  // implicit viscosity: (I - ν dt ∇²) u = u*, red-black Gauss-Seidel on liquid faces; walls and
  // solids are no-slip (they hold the liquid back), open borders copy the face (no drag)
  viscosity(dt) {
    const nu = this.props.viscosity || 0; if (nu <= 1e-6) return;
    const { nx, ny, nz, h, cell } = this; const kk = nu * dt / (h * h); const iters = Math.min(160, Math.max(10, Math.ceil(12 + Math.log2(1 + kk) * 10)));   // thick liquids at small scales need more
    const walls = this.props.walls || 'floor'; const sideWall = walls === 'box', floorWall = walls !== 'open';
    const solidCell = (i, j, k) => { if (i < 0 || i >= nx || k < 0 || k >= nz) return sideWall ? 1 : -1; if (j < 0) return floorWall ? 1 : -1; if (j >= ny) return sideWall ? 1 : -1; return cell[i + nx * (j + ny * k)] === 2 ? 1 : 0; };
    // comp: axis 0/1/2; a face of that axis at (i,j,k) sits between cells (i,j,k) and (i,j,k) - e_axis
    const comp = (U, valid, X, Y, Z, ax) => {
      const U0 = U.slice(); const SY = X, SZ = X * Y;
      const e = [ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0];
      // neighbour state per face and direction: 0 = use the face, 1 = no-slip (0), 2 = copy own value
      const st = new Uint8Array(X * Y * Z * 6);
      const dirs = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
      for (let k = 0, a = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++, a++) {
        if (!valid[a]) continue;
        for (let d = 0; d < 6; d++) {
          const ni = i + dirs[d][0], nj = j + dirs[d][1], nk = k + dirs[d][2];
          if (ni < 0 || nj < 0 || nk < 0 || ni >= X || nj >= Y || nk >= Z) { const sc = solidCell(ni - (d < 2 ? 0 : 0), nj, nk); st[a * 6 + d] = sc === 1 ? 1 : 2; continue; }
          // the neighbour face touches a solid cell on either side → no-slip
          const s1 = solidCell(ni, nj, nk), s2 = solidCell(ni - e[0], nj - e[1], nk - e[2]);
          st[a * 6 + d] = s1 === 1 || s2 === 1 ? 1 : 0;
        }
      }
      for (let it = 0; it < iters; it++) for (let rb = 0; rb < 2; rb++) {
        for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) { let i = (j + k + rb) & 1; let a = i + X * (j + Y * k);
          for (; i < X; i += 2, a += 2) {
            if (!valid[a]) continue; let sum = 0; const o = a * 6;
            const nbs = [a - 1, a + 1, a - SY, a + SY, a - SZ, a + SZ];
            for (let d = 0; d < 6; d++) { const t = st[o + d]; sum += t === 0 ? U[nbs[d]] : t === 1 ? 0 : U[a]; }
            U[a] = (U0[a] + kk * sum) / (1 + 6 * kk);
          } }
      }
    };
    comp(this.u, this.uv, nx + 1, ny, nz, 0); comp(this.v, this.vv, nx, ny + 1, nz, 1); comp(this.w, this.wv, nx, ny, nz + 1, 2);
  }
  // pressure: A q = -h·div (+ volume correction), Jacobi-preconditioned conjugate gradient
  project(dt) {
    const { nx, ny, nz, h, u, v, w, cell, count } = this; const sy = nx, sz = nx * ny;
    const walls = this.props.walls || 'floor';
    const idx = []; const map = this.pmap || (this.pmap = new Int32Array(this.N)); map.fill(-1);
    for (let a = 0; a < this.N; a++) if (cell[a] === 1) { map[a] = idx.length; idx.push(a); }
    const M = idx.length; if (!M) return;
    const nb = new Int32Array(M * 6), diag = new Float32Array(M), b = new Float64Array(M);
    const vol = this.props.volume_correction ?? 1;
    for (let q = 0; q < M; q++) {
      const a = idx[q]; const i = a % nx, j = ((a / nx) | 0) % ny, k = (a / sz) | 0;
      const nbs = [i > 0 ? a - 1 : -2, i < nx - 1 ? a + 1 : -2, j > 0 ? a - sy : -3, j < ny - 1 ? a + sy : -2, k > 0 ? a - sz : -2, k < nz - 1 ? a + sz : -2];
      let d = 0;
      for (let s = 0; s < 6; s++) {
        let c = nbs[s], type;
        if (c === -2) type = walls === 'box' ? 2 : 0; else if (c === -3) type = walls === 'open' ? 0 : 2; else type = cell[c];
        if (type === 2) { nb[q * 6 + s] = -1; continue; }
        d++; nb[q * 6 + s] = type === 1 ? map[c] : -1;
      }
      diag[q] = d;
      const div = u[i + 1 + (nx + 1) * (j + ny * k)] - u[i + (nx + 1) * (j + ny * k)] + v[i + nx * (j + 1 + (ny + 1) * k)] - v[i + nx * (j + (ny + 1) * k)] + w[a + sz] - w[a];
      b[q] = -h * div;
      if (vol > 0) { const ex = count[a] / this.rest - 1.25; if (ex > 0) b[q] += h * h * Math.min(ex, 2) * vol * 0.5 / dt; }
    }
    // CG
    const x = new Float64Array(M), r = Float64Array.from(b), z = new Float64Array(M), pp = new Float64Array(M), Ap = new Float64Array(M);
    for (let q = 0; q < M; q++) z[q] = diag[q] ? r[q] / diag[q] : 0; pp.set(z);
    let rz = 0; for (let q = 0; q < M; q++) rz += r[q] * z[q];
    let bn = 0; for (let q = 0; q < M; q++) bn = Math.max(bn, Math.abs(b[q])); const tol = 1e-5 * Math.max(bn, 1e-9);
    const maxIt = this.props.pressure_iterations || 400;
    for (let it = 0; it < maxIt; it++) {
      for (let q = 0; q < M; q++) { let s = diag[q] * pp[q]; const o = q * 6; for (let t = 0; t < 6; t++) { const c = nb[o + t]; if (c >= 0) s -= pp[c]; } Ap[q] = s; }
      let pAp = 0; for (let q = 0; q < M; q++) pAp += pp[q] * Ap[q]; if (pAp <= 0) break;
      const al = rz / pAp; let rmax = 0;
      for (let q = 0; q < M; q++) { x[q] += al * pp[q]; r[q] -= al * Ap[q]; const ar = Math.abs(r[q]); if (ar > rmax) rmax = ar; }
      if (rmax < tol) { this.cgIters = it; break; }
      for (let q = 0; q < M; q++) z[q] = diag[q] ? r[q] / diag[q] : 0;
      let rz2 = 0; for (let q = 0; q < M; q++) rz2 += r[q] * z[q];
      const be = rz2 / rz; rz = rz2; for (let q = 0; q < M; q++) pp[q] = z[q] + be * pp[q];
    }
    const P = this.p; P.fill(0); for (let q = 0; q < M; q++) P[idx[q]] = x[q];
    // subtract the gradient on faces next to liquid (air has q = 0, solids keep their velocity)
    const typ = (c, outType) => (c < 0 ? outType : cell[c]);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) {
      const l = i - 1 + nx * (j + ny * k), rr = l + 1; const tl = cell[l], tr = cell[rr];
      if ((tl === 1 || tr === 1) && tl !== 2 && tr !== 2) u[i + (nx + 1) * (j + ny * k)] -= (P[rr] - P[l]) / h;
    }
    for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) {
      const bo = i + nx * (j - 1 + ny * k), to = bo + sy; const tb = cell[bo], tt = cell[to];
      if ((tb === 1 || tt === 1) && tb !== 2 && tt !== 2) v[i + nx * (j + (ny + 1) * k)] -= (P[to] - P[bo]) / h;
    }
    for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const ba = i + nx * (j + ny * (k - 1)), fr = ba + sz; const tb = cell[ba], tf = cell[fr];
      if ((tb === 1 || tf === 1) && tb !== 2 && tf !== 2) w[fr] -= (P[fr] - P[ba]) / h;
    }
    // open sides and top: faces on the domain edge next to liquid see q = 0 outside
    if (walls !== 'box') {
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const l = nx * (j + ny * k); if (cell[l] === 1) u[(nx + 1) * (j + ny * k)] -= (P[l] - 0) / h; const r2 = nx - 1 + nx * (j + ny * k); if (cell[r2] === 1) u[nx + (nx + 1) * (j + ny * k)] -= (0 - P[r2]) / h; }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const b0 = i + nx * j; if (cell[b0] === 1) w[b0] -= (P[b0] - 0) / h; const f0 = i + nx * (j + ny * (nz - 1)); if (cell[f0] === 1) w[f0 + sz] -= (0 - P[f0]) / h; }
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const t0 = i + nx * (ny - 1 + ny * k); if (cell[t0] === 1) v[i + nx * (ny + (ny + 1) * k)] -= (0 - P[t0]) / h; }
    }
    void typ;
    // faces next to liquid are now valid; extrapolate the rest
    this.validFromCells();
  }
  validFromCells() {
    const { nx, ny, nz, cell } = this; const sy = nx, sz = nx * ny;
    this.uv.fill(0); this.vv.fill(0); this.wv.fill(0);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = i + nx * (j + ny * k); if (cell[a] !== 1) continue;
      this.uv[i + (nx + 1) * (j + ny * k)] = 1; this.uv[i + 1 + (nx + 1) * (j + ny * k)] = 1;
      this.vv[i + nx * (j + (ny + 1) * k)] = 1; this.vv[i + nx * (j + 1 + (ny + 1) * k)] = 1;
      this.wv[a] = 1; this.wv[a + sz] = 1;
    }
    void sy;
  }
  extrapolate(layers = 3) {
    const run = (U, valid, X, Y, Z) => {
      const SY = X, SZ = X * Y; let cur = valid.slice();
      for (let L = 0; L < layers; L++) {
        const nxt = cur.slice();
        for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) {
          const a = i + X * (j + Y * k); if (cur[a]) continue; let s = 0, c = 0;
          if (i > 0 && cur[a - 1]) { s += U[a - 1]; c++; } if (i < X - 1 && cur[a + 1]) { s += U[a + 1]; c++; }
          if (j > 0 && cur[a - SY]) { s += U[a - SY]; c++; } if (j < Y - 1 && cur[a + SY]) { s += U[a + SY]; c++; }
          if (k > 0 && cur[a - SZ]) { s += U[a - SZ]; c++; } if (k < Z - 1 && cur[a + SZ]) { s += U[a + SZ]; c++; }
          if (c) { U[a] = s / c; nxt[a] = 1; }
        }
        cur = nxt;
      }
    };
    const { nx, ny, nz } = this;
    run(this.u, this.uv, nx + 1, ny, nz); run(this.v, this.vv, nx, ny + 1, nz); run(this.w, this.wv, nx, ny, nz + 1);
  }
  g2p() {
    const flip = this.props.flip_ratio ?? 0.95; const { nx, ny, nz, h, u, v, w, uo, vo, wo } = this;
    for (let p = 0; p < this.n; p++) {
      const gx = (this.px[p] - this.ox) / h, gy = (this.py[p] - this.oy) / h, gz = (this.pz[p] - this.oz) / h;
      const un = this.interp(u, nx + 1, ny, nz, gx, gy - 0.5, gz - 0.5), vn = this.interp(v, nx, ny + 1, nz, gx - 0.5, gy, gz - 0.5), wn = this.interp(w, nx, ny, nz + 1, gx - 0.5, gy - 0.5, gz);
      const ud = un - this.interp(uo, nx + 1, ny, nz, gx, gy - 0.5, gz - 0.5), vd = vn - this.interp(vo, nx, ny + 1, nz, gx - 0.5, gy, gz - 0.5), wd = wn - this.interp(wo, nx, ny, nz + 1, gx - 0.5, gy - 0.5, gz);
      this.vx[p] = flip * (this.vx[p] + ud) + (1 - flip) * un; this.vy[p] = flip * (this.vy[p] + vd) + (1 - flip) * vn; this.vz[p] = flip * (this.vz[p] + wd) + (1 - flip) * wn;
    }
  }
  advect(dt) {
    const { u, v, w, h, nx, ny, nz } = this; const r = this.rp; const damp = Math.max(0, 1 - (this.props.damping || 0) * dt);
    const walls = this.props.walls || 'floor'; const lo = [this.ox + r, this.oy + r, this.oz + r], hi = [-this.ox - r, -this.oy - r, -this.oz - r];
    for (let p = 0; p < this.n; p++) {
      let x = this.px[p], y = this.py[p], z = this.pz[p]; const x0 = x, y0 = y, z0 = z;
      const v1 = this.velAt(x, y, z, u, v, w); const mx = x + v1[0] * dt * 0.5, my = y + v1[1] * dt * 0.5, mz = z + v1[2] * dt * 0.5;
      const v2 = this.velAt(mx, my, mz, u, v, w);
      x += v2[0] * dt; y += v2[1] * dt; z += v2[2] * dt;
      let vx = this.vx[p] * damp, vy = this.vy[p] * damp, vz = this.vz[p] * damp;
      // colliders
      let phi = this.sdf(x, y, z);
      // tunnelling: a fast particle that crossed into a collider this step goes back to where it crossed
      if (phi < 0 && this.sdf(x0, y0, z0) >= 0) {
        let a = 0, b = 1; for (let it = 0; it < 5; it++) { const m = (a + b) / 2; if (this.sdf(x0 + (x - x0) * m, y0 + (y - y0) * m, z0 + (z - z0) * m) >= 0) a = m; else b = m; }
        x = x0 + (x - x0) * a; y = y0 + (y - y0) * a; z = z0 + (z - z0) * a; phi = this.sdf(x, y, z);
      }
      if (phi < r * 1.5) {
        const G = this._g || (this._g = [0, 0, 0]);
        if (this.sdfGrad(x, y, z, G)) {
          let gx = G[0], gy = G[1], gz = G[2];
          const i = Math.min(nx - 1, Math.max(0, Math.floor((x - this.ox) / h))), j = Math.min(ny - 1, Math.max(0, Math.floor((y - this.oy) / h))), k = Math.min(nz - 1, Math.max(0, Math.floor((z - this.oz) / h)));
          const a = i + nx * (j + ny * k); const ci = this.sid[a]; const cp = ci >= 0 ? this.colProps[ci] : { friction: 0.1, stickiness: 0 };
          const sx = this.svx[a], sy = this.svy[a], sz = this.svz[a];
          if (phi < r) { x += gx * (r - phi); y += gy * (r - phi); z += gz * (r - phi); }
          let rx = vx - sx, ry = vy - sy, rz = vz - sz; const vn = rx * gx + ry * gy + rz * gz;
          if (vn < 0 || phi < r) {
            const nvn = Math.min(vn, 0); rx -= nvn * gx; ry -= nvn * gy; rz -= nvn * gz;
            const f = Math.min(1, cp.friction * dt * 30); const tn = rx * gx + ry * gy + rz * gz; const tx = rx - tn * gx, ty = ry - tn * gy, tz = rz - tn * gz;
            rx = tn * gx + tx * (1 - f); ry = tn * gy + ty * (1 - f); rz = tn * gz + tz * (1 - f);
          }
          if (cp.stickiness > 0 && phi < r * 3) { const s = cp.stickiness * 3 * dt; rx -= gx * s; ry -= gy * s; rz -= gz * s; }
          vx = rx + sx; vy = ry + sy; vz = rz + sz;
        }
      }
      // domain walls
      if (walls !== 'open' && y < lo[1]) { y = lo[1]; if (vy < 0) vy = 0; }
      if (walls === 'box') {
        if (x < lo[0]) { x = lo[0]; if (vx < 0) vx = 0; } if (x > hi[0]) { x = hi[0]; if (vx > 0) vx = 0; }
        if (z < lo[2]) { z = lo[2]; if (vz < 0) vz = 0; } if (z > hi[2]) { z = hi[2]; if (vz > 0) vz = 0; }
        if (y > hi[1]) { y = hi[1]; if (vy > 0) vy = 0; }
      }
      this.px[p] = x; this.py[p] = y; this.pz[p] = z; this.vx[p] = vx; this.vy[p] = vy; this.vz[p] = vz;
    }
  }
  maxSpeed() { let m = 0; for (let p = 0; p < this.n; p++) { const s = this.vx[p] * this.vx[p] + this.vy[p] * this.vy[p] + this.vz[p] * this.vz[p]; if (s > m) m = s; } return Math.sqrt(m); }
  substep(dt, f) {
    this.inflowVelocities(f);
    this.countCells();
    this.emit(f, false);
    this.p2g(); this.countCells(); this.markCells();
    this.extrapolate(2);
    this.uo.set(this.u); this.vo.set(this.v); this.wo.set(this.w);
    this.forces(dt);
    this.boundary();
    this.viscosity(dt);
    this.boundary();
    this.project(dt);
    this.extrapolate(3);
    this.boundary();
    this.g2p();
    if (this.windData) this.blow(dt, f);
    this.advect(dt);
    this.outflow(f);
    this.time += dt;
  }
  // Wind: air dragging on the liquid's surface. Every particle in a cell that touches air is pulled towards the wind's speed,
  // more the more sides are open (a thin stream or a drop goes with it, a pool only ripples and drifts at the top), and
  // hardly at all behind something: a wall, a glass, the liquid itself.
  blow(dt, f) {
    const W = this.windData; if (!W) return; const winds = W.frames[Math.min(f, W.frames.length - 1)]; if (!winds.length) return;
    const { nx, ny, nz, h, cell, count, px, py, pz, vx, vy, vz } = this; const sy = nx, sz = nx * ny; const open = (this.openCell ||= new Float32Array(this.N)); this.countCells(); open.fill(-1);
    const t = this.time; const gust = (t1, x, y, z, k) => 1 + k * (0.6 * Math.sin(1.7 * t1 + 1.3 * x + 0.4 * z) * Math.cos(2.3 * t1 + 1.1 * z + 0.7 * y) + 0.4 * Math.sin(4.1 * t1 + 2.9 * x - 1.7 * y));   // the same gusts as cloth (softbody.js)
    const mean = [0, 0, 0]; for (const w of winds) for (let c = 0; c < 3; c++) mean[c] += w.v[c]; const ml = Math.hypot(...mean) || 1, ux = mean[0] / ml, uy = mean[1] / ml, uz = mean[2] / ml;
    const filled = (i, j, k) => { const a = i + sy * j + sz * k; return cell[a] === 2 || count[a] > 0; };
    const exposure = (i, j, k) => {
      let e = 0; const a = i + sy * j + sz * k;
      if (i === 0 || (!count[a - 1] && cell[a - 1] !== 2)) e++; if (i === nx - 1 || (!count[a + 1] && cell[a + 1] !== 2)) e++;
      if (j === 0 || (!count[a - sy] && cell[a - sy] !== 2)) e++; if (j === ny - 1 || (!count[a + sy] && cell[a + sy] !== 2)) e++;
      if (k === 0 || (!count[a - sz] && cell[a - sz] !== 2)) e++; if (k === nz - 1 || (!count[a + sz] && cell[a + sz] !== 2)) e++;
      if (!e) return 0; let x = i + 0.5, y = j + 0.5, z = k + 0.5;
      for (let s = 0; s < 14; s++) { x -= ux; y -= uy; z -= uz; const p = Math.floor(x), q = Math.floor(y), r = Math.floor(z); if (p < 0 || q < 0 || r < 0 || p >= nx || q >= ny || r >= nz) break; if ((p !== i || q !== j || r !== k) && filled(p, q, r)) return (e / 6) * Math.min(1, 0.15 + s * 0.05); }
      return e / 6;
    };
    for (let p = 0; p < this.n; p++) {
      const i = Math.floor((px[p] - this.ox) / h), j = Math.floor((py[p] - this.oy) / h), k = Math.floor((pz[p] - this.oz) / h); if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue;
      const a = i + sy * j + sz * k; let e = open[a]; if (e < 0) e = open[a] = exposure(i, j, k); if (!e) continue;
      let wx = 0, wy = 0, wz = 0; const x = px[p], y = py[p], z = pz[p];
      for (const w of winds) {
        if (w.inv) { const m = w.inv; if (Math.abs(m[0] * x + m[4] * y + m[8] * z + m[12]) > w.h[0] || Math.abs(m[1] * x + m[5] * y + m[9] * z + m[13]) > w.h[1] || Math.abs(m[2] * x + m[6] * y + m[10] * z + m[14]) > w.h[2]) continue; }
        const g = gust(t + w.ph, x, y, z, w.k); wx += w.v[0] * g; wy += w.v[1] * g; wz += w.v[2] * g;
      }
      if (!wx && !wy && !wz) continue;
      const rx = wx - vx[p], ry = wy - vy[p], rz = wz - vz[p]; const q = 1 - Math.exp(-0.3 * W.resp * e * Math.hypot(rx, ry, rz) * dt);   // quadratic drag (stronger than real air on drops this coarse, so that a wind you can feel shows); never past the wind's own speed
      // only what the wind pushes: still air around a falling stream is not a brake
      const along = (rx * wx + ry * wy + rz * wz) / (wx * wx + wy * wy + wz * wz); if (along <= 0) continue; const m = q * along; vx[p] += wx * m; vy[p] += wy * m; vz[p] += wz * m;
    }
  }
  // one frame; substeps from the CFL condition (at most cfl cells per step), at least props.substeps
  step(dt, f) {
    if (f === 0 || !this.filled) { this.filled = true; this.emit(f, true); }
    this.updateColliders(f, dt);
    let left = dt, n = 0; const minSub = Math.max(1, this.props.substeps || 1); const cfl = this.props.cfl || 2;
    while (left > 1e-7 && n < 64) {
      const umax = this.maxSpeed() + Math.sqrt(Math.abs(this.props.gravity ?? 9.81) * this.h);
      let sdt = Math.min(dt / minSub, cfl * this.h / Math.max(umax, 1e-4));
      // capillary waves: explicit surface tension is stable below √(h³ / (2π σ/ρ)) (Brackbill et al.)
      const st = 0.02 * (this.props.surface_tension || 0); if (st > 0) sdt = Math.min(sdt, Math.max(dt / 48, Math.sqrt(this.h ** 3 / (2 * Math.PI * st))));
      if (sdt > left) sdt = left; else if (sdt > left / 2) sdt = left / 2;
      this.substep(sdt, f); left -= sdt; n++;
    }
    this.lastSubsteps = n; this.frame = f;
  }

  // ---------- output ----------
  // positions quantised to 16 bits in the domain box; every particle up to `max`
  particles(max = 1e9) {
    const n = Math.min(this.n, max); const step = this.n / n; const out = new Uint16Array(n * 3);
    const sx = 65535 / (-2 * this.ox), sy = 65535 / (-2 * this.oy), sz = 65535 / (-2 * this.oz);
    for (let q = 0; q < n; q++) { const p = Math.floor(q * step); out[q * 3] = Math.max(0, Math.min(65535, (this.px[p] - this.ox) * sx)); out[q * 3 + 1] = Math.max(0, Math.min(65535, (this.py[p] - this.oy) * sy)); out[q * 3 + 2] = Math.max(0, Math.min(65535, (this.pz[p] - this.oz) * sz)); }
    return out;
  }
  // spray (fast, nearly alone), foam (fast at the surface), bubbles (stirred deep inside)
  secondary(max = 20000) {
    const { nx, ny, nz, h, count, cell } = this; this.countCells(); const sy = nx, sz = nx * ny;
    const speedRef = Math.max(0.5, this.props.foam_speed || 1.4);
    const out = []; const pick = (p, t) => { if (out.length < max * 4) out.push(this.px[p], this.py[p], this.pz[p], t); };
    for (let p = 0; p < this.n; p++) {
      const i = Math.floor((this.px[p] - this.ox) / h), j = Math.floor((this.py[p] - this.oy) / h), k = Math.floor((this.pz[p] - this.oz) / h);
      if (i < 1 || j < 1 || k < 1 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) continue;
      const a = i + nx * (j + ny * k); const sp = Math.hypot(this.vx[p], this.vy[p], this.vz[p]);
      let air = 0; for (const o of [1, -1, sy, -sy, sz, -sz]) if (count[a + o] === 0 && cell[a + o] !== 2) air++;
      if (count[a] <= 2 && sp > speedRef * 1.3) pick(p, 0);
      else if (air && sp > speedRef) pick(p, 1);
      else if (!air && count[a] >= this.rest && sp > speedRef * 0.8 && (p & 3) === 0) pick(p, 2);
    }
    const n = out.length / 4; const res = new Uint16Array(n * 3), type = new Uint8Array(n);
    const sx2 = 65535 / (-2 * this.ox), sy2 = 65535 / (-2 * this.oy), sz2 = 65535 / (-2 * this.oz);
    for (let q = 0; q < n; q++) { res[q * 3] = (out[q * 4] - this.ox) * sx2; res[q * 3 + 1] = (out[q * 4 + 1] - this.oy) * sy2; res[q * 3 + 2] = (out[q * 4 + 2] - this.oz) * sz2; type[q] = out[q * 4 + 3]; }
    return { pos: res, type };
  }
  // surface mesh of the current particles (see liquidField)
  surface({ scale = 1, smooth = 1, prev = null, temporal = 0, relax = 0, kernel = KERNEL } = {}) {
    const f = liquidField(this.px, this.py, this.pz, this.n, this.dim, this.rp, { scale, smooth, prev, temporal, kernel });
    const mesh = marchTets(f.phi, f.X, f.Y, f.Z, f.hm, [this.ox, this.oy, this.oz]); mesh.field = f.phi;   // the field (temporal blend) stays unrelaxed
    if (relax > 0) relaxMesh(mesh, relax, [this.ox, this.oy, this.oz], [-this.ox, -this.oy, -this.oz], f.hm);
    this.pushOutOfColliders(mesh, f.hm * 0.6);   // the grid rounds sharp corners by up to ~half a fine cell
    return mesh;
  }
  // the surface sits about a particle radius outside the particles, so next to a wall it poked through it
  // (liquid showing on the far side of a box): vertices are moved out of colliders to a small margin
  pushOutOfColliders(mesh, margin) {
    if (!this.phiS || !this.colProps?.length) return; const P = mesh.pos, G = [0, 0, 0];
    for (let i = 0; i < P.length; i += 3) { const d = this.sdf(P[i], P[i + 1], P[i + 2]); if (d >= margin) continue;
      if (this.sdfGrad(P[i], P[i + 1], P[i + 2], G)) { const m = margin - d; P[i] += G[0] * m; P[i + 1] += G[1] * m; P[i + 2] += G[2] * m; } }
  }
  stats() { let fluid = 0; for (let a = 0; a < this.N; a++) if (this.cell[a] === 1) fluid++; return { particles: this.n, fluidCells: fluid, substeps: this.lastSubsteps, cg: this.cgIters }; }
}
// 4×4 matrix helpers (column-major, like three.js)
function mul(a, b) { const o = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; }
export function inv(m) {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!det) return m.slice(); det = 1 / det;
  return [(a11 * b11 - a12 * b10 + a13 * b09) * det, (a02 * b10 - a01 * b11 - a03 * b09) * det, (a31 * b05 - a32 * b04 + a33 * b03) * det, (a22 * b04 - a21 * b05 - a23 * b03) * det,
    (a12 * b08 - a10 * b11 - a13 * b07) * det, (a00 * b11 - a02 * b08 + a03 * b07) * det, (a32 * b02 - a30 * b05 - a33 * b01) * det, (a20 * b05 - a22 * b02 + a23 * b01) * det,
    (a10 * b10 - a11 * b08 + a13 * b06) * det, (a01 * b08 - a00 * b10 - a03 * b06) * det, (a30 * b04 - a31 * b02 + a33 * b00) * det, (a21 * b02 - a20 * b04 - a23 * b00) * det,
    (a11 * b07 - a10 * b09 - a12 * b06) * det, (a00 * b09 - a01 * b07 + a02 * b06) * det, (a31 * b01 - a30 * b03 - a32 * b00) * det, (a20 * b03 - a21 * b01 + a22 * b00) * det];
}

// Kernel radius in cells. 0.95 (before) only reached the next particle, so a stretching pour or a thin sheet
// broke into separate beads ("particle blobs"); a wider kernel bridges those gaps, as Zhu & Bridson suggest.
export const KERNEL = 1.6;
// particles → signed distance to the liquid surface (Zhu & Bridson) on a grid `scale` times finer than
// the simulation, smoothed near the surface, blended with the previous frame (temporal stability),
// closed at the domain border. Used for meshes and for .vdb level sets.
export function liquidField(px, py, pz, n, dim, rpIn, { scale = 1, smooth = 1, prev = null, temporal = 0, kernel = KERNEL } = {}) {
  const h = dim.h, m = Math.max(1, Math.min(4, scale | 0)); const hm = h / m; const ox = dim.ox, oy = dim.oy, oz = dim.oz;
  const X = dim.nx * m + 1, Y = dim.ny * m + 1, Z = dim.nz * m + 1; const NN = X * Y * Z;
  const R = h * kernel, R2 = R * R, rp = (rpIn || h * 0.45) * 1.1;
  const W = new Float32Array(NN), Ax = new Float32Array(NN), Ay = new Float32Array(NN), Az = new Float32Array(NN);
  const rc = Math.ceil(R / hm);
  for (let p = 0; p < n; p++) {
    const x = px[p] - ox, y = py[p] - oy, z = pz[p] - oz;
    const ci = Math.round(x / hm), cj = Math.round(y / hm), ck = Math.round(z / hm);
    for (let k = Math.max(0, ck - rc); k <= Math.min(Z - 1, ck + rc); k++) { const dz = k * hm - z;
      for (let j = Math.max(0, cj - rc); j <= Math.min(Y - 1, cj + rc); j++) { const dy = j * hm - y; const dyz = dy * dy + dz * dz; if (dyz > R2) continue;
        let a = Math.max(0, ci - rc) + X * (j + Y * k);
        for (let i = Math.max(0, ci - rc); i <= Math.min(X - 1, ci + rc); i++, a++) { const dx = i * hm - x; const d2 = dx * dx + dyz; if (d2 >= R2) continue;
          const t = 1 - d2 / R2; const wgt = t * t * t; W[a] += wgt; Ax[a] += wgt * x; Ay[a] += wgt * y; Az[a] += wgt * z; } } }
  }
  let phi = new Float32Array(NN);
  for (let k = 0, a = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++, a++) {
    if (W[a] <= 0) { phi[a] = R; continue; }
    const dx = i * hm - Ax[a] / W[a], dy = j * hm - Ay[a] / W[a], dz = k * hm - Az[a] / W[a];
    phi[a] = Math.min(R, Math.sqrt(dx * dx + dy * dy + dz * dz) - rp * Math.min(1, W[a] * 2));
  }
  const SY = X, SZ = X * Y;
  for (let s = 0; s < smooth; s++) {
    const out = phi.slice();
    for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) { const a = i + X * (j + Y * k); if (Math.abs(phi[a]) > 2 * hm) continue;
      out[a] = 0.5 * phi[a] + (phi[a - 1] + phi[a + 1] + phi[a - SY] + phi[a + SY] + phi[a - SZ] + phi[a + SZ]) / 12; }
    phi = out;
  }
  if (prev && temporal > 0 && prev.length === NN) for (let a = 0; a < NN; a++) if (Math.abs(phi[a]) < 2 * hm || Math.abs(prev[a]) < 2 * hm) phi[a] = phi[a] * (1 - temporal) + prev[a] * temporal;
  for (let k = 0; k < Z; k++) for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) if (i === 0 || j === 0 || k === 0 || i === X - 1 || j === Y - 1 || k === Z - 1) { const a = i + X * (j + Y * k); if (phi[a] < hm * 0.3) phi[a] = hm * 0.3; }
  return { phi, X, Y, Z, hm };
}
// ---------- surface relax ----------
// Marching tetrahedra on a particle field leaves faceted slivers and a bump per particle ("blobs").
// Taubin smoothing (a shrink step λ, then an inflate step μ) evens the triangles and the bumps without
// shrinking the liquid; vertices stay inside the domain box (pits against a wall are smoothed too). Normals are rebuilt
// from the relaxed triangles (area-weighted), so shading follows the smooth surface.
export function relaxMesh(mesh, iters, lo, hi, hm) {
  const P = mesh.pos, I = mesh.idx, n = P.length / 3; if (!n || !I.length) return mesh;
  // neighbours from the triangles (CSR)
  const deg = new Uint32Array(n + 1);
  for (let t = 0; t < I.length; t += 3) { deg[I[t]] += 2; deg[I[t + 1]] += 2; deg[I[t + 2]] += 2; }
  const start = new Uint32Array(n + 1); for (let i = 0; i < n; i++) start[i + 1] = start[i] + deg[i];
  const nb = new Uint32Array(start[n]); const fill = start.slice(0, n);
  for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2]; nb[fill[a]++] = b; nb[fill[a]++] = c; nb[fill[b]++] = a; nb[fill[b]++] = c; nb[fill[c]++] = a; nb[fill[c]++] = b; }
  const e = hm * 0.25; const mn = lo.map((v) => v + e), mx = hi.map((v) => v - e);
  const tmp = new Float32Array(P.length);
  const pass = (f) => {
    for (let i = 0; i < n; i++) {
      const s0 = start[i], s1 = start[i + 1]; if (s1 === s0) { tmp[i * 3] = P[i * 3]; tmp[i * 3 + 1] = P[i * 3 + 1]; tmp[i * 3 + 2] = P[i * 3 + 2]; continue; }
      let x = 0, y = 0, z = 0; for (let q = s0; q < s1; q++) { const j = nb[q] * 3; x += P[j]; y += P[j + 1]; z += P[j + 2]; } const k = 1 / (s1 - s0);
      tmp[i * 3] = Math.min(mx[0], Math.max(mn[0], P[i * 3] + f * (x * k - P[i * 3])));
      tmp[i * 3 + 1] = Math.min(mx[1], Math.max(mn[1], P[i * 3 + 1] + f * (y * k - P[i * 3 + 1])));
      tmp[i * 3 + 2] = Math.min(mx[2], Math.max(mn[2], P[i * 3 + 2] + f * (z * k - P[i * 3 + 2])));
    }
    P.set(tmp);
  };
  for (let it = 0; it < iters; it++) { pass(0.5); pass(-0.53); }
  const N = mesh.nor; N.fill(0);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;   // length = 2 × area: area-weighted
    for (const o of [a, b, c]) { N[o] += cx; N[o + 1] += cy; N[o + 2] += cz; }
  }
  for (let i = 0; i < n; i++) { const o = i * 3; const l = Math.hypot(N[o], N[o + 1], N[o + 2]) || 1; N[o] /= l; N[o + 1] /= l; N[o + 2] /= l; }
  return mesh;
}
// ---------- marching tetrahedra (Kuhn split: 6 tetrahedra per cube, conforming across cubes) ----------
const KUHN = [[0, 1, 3, 7], [0, 1, 5, 7], [0, 2, 3, 7], [0, 2, 6, 7], [0, 4, 5, 7], [0, 4, 6, 7]];   // corners by bits x=1, y=2, z=4
export function marchTets(phi, X, Y, Z, hm, origin) {
  const SY = X, SZ = X * Y; const off = [0, 1, SY, SY + 1, SZ, SZ + 1, SZ + SY, SZ + SY + 1];
  const pos = [], nor = [], idx = []; const vmap = new Map();
  const grad = (a, i, j, k) => [(i < X - 1 ? phi[a + 1] : phi[a]) - (i > 0 ? phi[a - 1] : phi[a]), (j < Y - 1 ? phi[a + SY] : phi[a]) - (j > 0 ? phi[a - SY] : phi[a]), (k < Z - 1 ? phi[a + SZ] : phi[a]) - (k > 0 ? phi[a - SZ] : phi[a])];
  const vert = (a, b) => {
    const key = a < b ? a * 2097152 * 4 + b : b * 2097152 * 4 + a; let v = vmap.get(key); if (v !== undefined) return v;
    const fa = phi[a], fb = phi[b]; const t = Math.min(1, Math.max(0, fa / (fa - fb)));
    const ia = a % X, ja = ((a / X) | 0) % Y, ka = (a / SZ) | 0, ib = b % X, jb = ((b / X) | 0) % Y, kb = (b / SZ) | 0;
    pos.push((ia + (ib - ia) * t) * hm + origin[0], (ja + (jb - ja) * t) * hm + origin[1], (ka + (kb - ka) * t) * hm + origin[2]);
    const ga = grad(a, ia, ja, ka), gb = grad(b, ib, jb, kb); let nx = ga[0] + (gb[0] - ga[0]) * t, ny = ga[1] + (gb[1] - ga[1]) * t, nz = ga[2] + (gb[2] - ga[2]) * t; const l = Math.hypot(nx, ny, nz) || 1;
    nor.push(nx / l, ny / l, nz / l); v = pos.length / 3 - 1; vmap.set(key, v); return v;
  };
  const tri = (a, b, c) => {
    // orient along the field gradient (outward = increasing phi)
    const pa = a * 3, pb = b * 3, pc = c * 3;
    const ux = pos[pb] - pos[pa], uy = pos[pb + 1] - pos[pa + 1], uz = pos[pb + 2] - pos[pa + 2], vx = pos[pc] - pos[pa], vy = pos[pc + 1] - pos[pa + 1], vz = pos[pc + 2] - pos[pa + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const nx = nor[pa] + nor[pb] + nor[pc], ny = nor[pa + 1] + nor[pb + 1] + nor[pc + 1], nz = nor[pa + 2] + nor[pb + 2] + nor[pc + 2];
    if (a === b || b === c || a === c) return;
    if (cx * nx + cy * ny + cz * nz >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };
  for (let k = 0; k < Z - 1; k++) for (let j = 0; j < Y - 1; j++) for (let i = 0; i < X - 1; i++) {
    const base = i + SY * j + SZ * k; let neg = 0, pos0 = 0;
    for (let c = 0; c < 8; c++) { if (phi[base + off[c]] < 0) neg++; else pos0++; }
    if (!neg || !pos0) continue;
    for (const T of KUHN) {
      const n = [base + off[T[0]], base + off[T[1]], base + off[T[2]], base + off[T[3]]]; const ins = n.map((a) => phi[a] < 0);
      const ic = ins.filter(Boolean).length; if (ic === 0 || ic === 4) continue;
      if (ic === 1 || ic === 3) {
        const lone = ins.indexOf(ic === 1); const others = [0, 1, 2, 3].filter((q) => q !== lone);
        tri(vert(n[lone], n[others[0]]), vert(n[lone], n[others[1]]), vert(n[lone], n[others[2]]));
      } else {
        const In = [0, 1, 2, 3].filter((q) => ins[q]), Out = [0, 1, 2, 3].filter((q) => !ins[q]);
        const a = vert(n[In[0]], n[Out[0]]), b = vert(n[In[0]], n[Out[1]]), c = vert(n[In[1]], n[Out[1]]), d = vert(n[In[1]], n[Out[0]]);
        tri(a, b, c); tri(a, c, d);
      }
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint32Array(idx) };
}
