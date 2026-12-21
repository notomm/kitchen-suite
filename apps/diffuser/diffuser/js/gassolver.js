// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Grid gas solver (smoke and fire): a small Eulerian fluid on a box of cells, like Houdini's
// Pyro or Blender's Mantaflow smoke, made to be cheap enough to preview live and bake.
// Semi-Lagrangian advection, buoyancy, vorticity confinement, curl-noise turbulence,
// red-black Gauss-Seidel pressure projection. Open top and sides, closed floor, static colliders.
// Runs inside a Worker (gasworker.js) as well as on the page.
import { meshSDF } from './liquidsolver.js';

// ---------- small value noise (deterministic) ----------
function hash3(x, y, z, s) { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h & 0xffffff) / 0xffffff; }
const fade = (t) => t * t * (3 - 2 * t);
export function vnoise(x, y, z, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); const xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz, s);
  const x00 = c(0, 0, 0) + (c(1, 0, 0) - c(0, 0, 0)) * xf, x10 = c(0, 1, 0) + (c(1, 1, 0) - c(0, 1, 0)) * xf;
  const x01 = c(0, 0, 1) + (c(1, 0, 1) - c(0, 0, 1)) * xf, x11 = c(0, 1, 1) + (c(1, 1, 1) - c(0, 1, 1)) * xf;
  const y0 = x00 + (x10 - x00) * yf, y1 = x01 + (x11 - x01) * yf;
  return (y0 + (y1 - y0) * zf) * 2 - 1;
}

export function gridDims(props) {
  const s = props.size, res = Math.max(8, Math.min(160, Math.round(props.resolution || 40)));
  const h = Math.max(s[0], s[1], s[2]) / res;
  return { nx: Math.max(6, Math.round(s[0] / h)), ny: Math.max(6, Math.round(s[1] / h)), nz: Math.max(6, Math.round(s[2] / h)), h };
}

export class GasSolver {
  // props: the GasVolume3D props; colliders: [{kind:'sphere', c:[x,y,z], r} | {kind:'box', min:[], max:[]}] in the domain's local space
  constructor(props, colliders = []) {
    this.props = props; const { nx, ny, nz, h } = gridDims(props);
    Object.assign(this, { nx, ny, nz, h }); const N = nx * ny * nz; this.N = N;
    const F = () => new Float32Array(N);
    this.d = F(); this.T = F(); this.u = F(); this.v = F(); this.w = F();
    this.d0 = F(); this.T0 = F(); this.u0 = F(); this.v0 = F(); this.w0 = F();
    this.p = F(); this.div = F(); this.solid = new Uint8Array(N);
    this.time = 0; this.frame = 0;
    const s = props.size;
    // mesh colliders (triangles in the domain's space): cells inside them, or within a shell of open meshes
    for (const c of colliders) if (c.kind === 'mesh') { const phi = meshSDF({ nx, ny, nz, h, ox: -s[0] / 2, oy: -s[1] / 2, oz: -s[2] / 2 }, c.tris, c.closed, c.thickness || 0); for (let a = 0; a < N; a++) if (phi[a] < 0) this.solid[a] = 1; }
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = -s[0] / 2 + (i + 0.5) * h, y = -s[1] / 2 + (j + 0.5) * h, z = -s[2] / 2 + (k + 0.5) * h;
      for (const c of colliders) { if (c.kind === 'mesh') continue;
        if (c.kind === 'sphere' ? (x - c.c[0]) ** 2 + (y - c.c[1]) ** 2 + (z - c.c[2]) ** 2 < c.r * c.r
          : x > c.min[0] && x < c.max[0] && y > c.min[1] && y < c.max[1] && z > c.min[2] && z < c.max[2]) this.solid[i + nx * (j + ny * k)] = 1;
      }
    }
    // coarse turbulence grid (1 cell = 4 fine cells), refreshed every step
    this.tn = [Math.ceil(nx / 4) + 1, Math.ceil(ny / 4) + 1, Math.ceil(nz / 4) + 1];
    const TN = this.tn[0] * this.tn[1] * this.tn[2]; this.tx = new Float32Array(TN); this.ty = new Float32Array(TN); this.tz = new Float32Array(TN);
  }
  idx(i, j, k) { return i + this.nx * (j + this.ny * k); }

  // trilinear sample in cell-centre coordinates; open = 0 outside (scalars) or clamp (velocity)
  sample(f, x, y, z, clamp) {
    const { nx, ny, nz } = this;
    if (!clamp && (x < -0.5 || y < -0.5 || z < -0.5 || x > nx - 0.5 || y > ny - 0.5 || z > nz - 0.5)) return 0;
    x = Math.min(Math.max(x, 0), nx - 1.001); y = Math.min(Math.max(y, 0), ny - 1.001); z = Math.min(Math.max(z, 0), nz - 1.001);
    const i = x | 0, j = y | 0, k = z | 0; const fx = x - i, fy = y - j, fz = z - k;
    const a = i + nx * (j + ny * k), sy = nx, sz = nx * ny;
    const c00 = f[a] + (f[a + 1] - f[a]) * fx, c10 = f[a + sy] + (f[a + sy + 1] - f[a + sy]) * fx;
    const c01 = f[a + sz] + (f[a + sz + 1] - f[a + sz]) * fx, c11 = f[a + sz + sy] + (f[a + sz + sy + 1] - f[a + sz + sy]) * fx;
    const c0 = c00 + (c10 - c00) * fy, c1 = c01 + (c11 - c01) * fy;
    return c0 + (c1 - c0) * fz;
  }
  advect(dst, src, dt, clamp) {
    const { nx, ny, nz, h, u, v, w } = this; const s = dt / h;
    for (let k = 0, a = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, a++) {
      if (this.solid[a]) { dst[a] = 0; continue; }
      dst[a] = this.sample(src, i - u[a] * s, j - v[a] * s, k - w[a] * s, clamp);
    }
  }
  project(iters) {
    const { nx, ny, nz, h, u, v, w, p, div, solid } = this; const sy = nx, sz = nx * ny;
    // divergence; outside: open sides/top copy the edge velocity, the floor and colliders are walls
    for (let k = 0, a = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, a++) {
      if (solid[a]) { div[a] = 0; continue; }
      const ur = i < nx - 1 ? (solid[a + 1] ? 0 : u[a + 1]) : u[a], ul = i > 0 ? (solid[a - 1] ? 0 : u[a - 1]) : u[a];
      const vt = j < ny - 1 ? (solid[a + sy] ? 0 : v[a + sy]) : v[a], vb = j > 0 ? (solid[a - sy] ? 0 : v[a - sy]) : -v[a];
      const wf = k < nz - 1 ? (solid[a + sz] ? 0 : w[a + sz]) : w[a], wb = k > 0 ? (solid[a - sz] ? 0 : w[a - sz]) : w[a];
      div[a] = -0.5 * h * (ur - ul + vt - vb + wf - wb);
    }
    // red-black Gauss-Seidel, warm-started from the last step's pressure
    for (let it = 0; it < iters; it++) for (let col = 0; col < 2; col++) {
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) {
        let i = (j + k + col) & 1; let a = i + nx * (j + ny * k);
        for (; i < nx; i += 2, a += 2) {
          if (solid[a]) continue;
          let sum = 0, cnt = 6;
          // open boundary: p = 0 outside; floor and solids: Neumann (no contribution, one less neighbour)
          if (i > 0) { if (solid[a - 1]) cnt--; else sum += p[a - 1]; }
          if (i < nx - 1) { if (solid[a + 1]) cnt--; else sum += p[a + 1]; }
          if (j > 0) { if (solid[a - sy]) cnt--; else sum += p[a - sy]; } else cnt--;
          if (j < ny - 1) { if (solid[a + sy]) cnt--; else sum += p[a + sy]; }
          if (k > 0) { if (solid[a - sz]) cnt--; else sum += p[a - sz]; }
          if (k < nz - 1) { if (solid[a + sz]) cnt--; else sum += p[a + sz]; }
          p[a] = (div[a] + sum) / cnt;
        }
      }
    }
    const g = 0.5 / h;
    for (let k = 0, a = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, a++) {
      if (solid[a]) { u[a] = v[a] = w[a] = 0; continue; }
      const pc = p[a];
      const pr = i < nx - 1 ? (solid[a + 1] ? pc : p[a + 1]) : 0, pl = i > 0 ? (solid[a - 1] ? pc : p[a - 1]) : 0;
      const pt = j < ny - 1 ? (solid[a + sy] ? pc : p[a + sy]) : 0, pb = j > 0 ? (solid[a - sy] ? pc : p[a - sy]) : pc;
      const pf = k < nz - 1 ? (solid[a + sz] ? pc : p[a + sz]) : 0, pk = k > 0 ? (solid[a - sz] ? pc : p[a - sz]) : 0;
      u[a] -= g * (pr - pl); v[a] -= g * (pt - pb); w[a] -= g * (pf - pk);
    }
  }
  vorticity(eps, dt) {
    if (eps <= 0) return;
    const { nx, ny, nz, h, u, v, w } = this; const sy = nx, sz = nx * ny;
    const ox = this.u0, oy = this.v0, oz = this.w0, mag = this.d0;   // scratch
    const g = 0.5 / h;
    for (let k = 1, a; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      a = i + nx * (j + ny * k);
      const x = (w[a + sy] - w[a - sy] - v[a + sz] + v[a - sz]) * g, y = (u[a + sz] - u[a - sz] - w[a + 1] + w[a - 1]) * g, z = (v[a + 1] - v[a - 1] - u[a + sy] + u[a - sy]) * g;
      ox[a] = x; oy[a] = y; oz[a] = z; mag[a] = Math.sqrt(x * x + y * y + z * z);
    }
    for (let k = 2, a; k < nz - 2; k++) for (let j = 2; j < ny - 2; j++) for (let i = 2; i < nx - 2; i++) {
      a = i + nx * (j + ny * k);
      let Nx = (mag[a + 1] - mag[a - 1]) * g, Ny = (mag[a + sy] - mag[a - sy]) * g, Nz = (mag[a + sz] - mag[a - sz]) * g;
      const l = Math.sqrt(Nx * Nx + Ny * Ny + Nz * Nz) + 1e-6; Nx /= l; Ny /= l; Nz /= l;
      const f = eps * h * dt;
      u[a] += f * (Ny * oz[a] - Nz * oy[a]); v[a] += f * (Nz * ox[a] - Nx * oz[a]); w[a] += f * (Nx * oy[a] - Ny * ox[a]);
    }
  }
  turbulence(amount, scale, dt) {
    if (amount <= 0) return;
    const { nx, ny, nz, h, tn, tx, ty, tz, u, v, w } = this; const s = this.props.size; const t = this.time * 0.35;
    // curl of a noise vector field on the coarse grid
    const e = 0.15, fr = 1 / Math.max(0.05, scale);
    const P = (x, y, z, o) => vnoise(x * fr + o * 31.7, y * fr - t, z * fr + o * 17.1, 7 + o);
    for (let k = 0, a = 0; k < tn[2]; k++) for (let j = 0; j < tn[1]; j++) for (let i = 0; i < tn[0]; i++, a++) {
      const x = -s[0] / 2 + i * 4 * h, y = -s[1] / 2 + j * 4 * h, z = -s[2] / 2 + k * 4 * h;
      const dPz_dy = (P(x, y + e, z, 2) - P(x, y - e, z, 2)), dPy_dz = (P(x, y, z + e, 1) - P(x, y, z - e, 1));
      const dPx_dz = (P(x, y, z + e, 0) - P(x, y, z - e, 0)), dPz_dx = (P(x + e, y, z, 2) - P(x - e, y, z, 2));
      const dPy_dx = (P(x + e, y, z, 1) - P(x - e, y, z, 1)), dPx_dy = (P(x, y + e, z, 0) - P(x, y - e, z, 0));
      tx[a] = (dPz_dy - dPy_dz) / (2 * e); ty[a] = (dPx_dz - dPz_dx) / (2 * e); tz[a] = (dPy_dx - dPx_dy) / (2 * e);
    }
    const f = amount * dt; const TX = tn[0], TY = tn[1];
    for (let k = 0, a = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, a++) {
      if (this.d[a] < 1e-3 && this.T[a] < 1e-3) continue;   // only where there is something to stir
      const ci = Math.min(TX - 2, (i / 4) | 0), cj = Math.min(TY - 2, (j / 4) | 0), ck = Math.min(tn[2] - 2, (k / 4) | 0);
      const b = ci + TX * (cj + TY * ck);
      u[a] += f * tx[b]; v[a] += f * ty[b]; w[a] += f * tz[b];
    }
  }
  // one simulation step of dt seconds. emitting: 0..1 (animatable)
  step(dt, emitting = 1) {
    const P = this.props, { nx, ny, nz, h, d, T, u, v, w } = this; const s = P.size; const src = P.source || {};
    const fire = P.mode === 'fire';
    // sources
    if (emitting > 0 && (!(P.emit_duration > 0) || this.time < P.emit_duration)) {
      const r = src.radius ?? 0.35, o = src.offset || [0, -s[1] / 2 + 0.3, 0]; const half = src.size || [r, r, r];
      const nz0 = src.noise ?? 0.5; const sv = src.velocity || [0, 1, 0];
      const i0 = Math.max(0, Math.floor((o[0] - r * 1.2 + s[0] / 2) / h)), i1 = Math.min(nx - 1, Math.ceil((o[0] + r * 1.2 + s[0] / 2) / h));
      const j0 = Math.max(0, Math.floor((o[1] - r * 1.2 + s[1] / 2) / h)), j1 = Math.min(ny - 1, Math.ceil((o[1] + r * 1.2 + s[1] / 2) / h));
      const k0 = Math.max(0, Math.floor((o[2] - r * 1.2 + s[2] / 2) / h)), k1 = Math.min(nz - 1, Math.ceil((o[2] + r * 1.2 + s[2] / 2) / h));
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const a = i + nx * (j + ny * k); if (this.solid[a]) continue;
        const x = -s[0] / 2 + (i + 0.5) * h - o[0], y = -s[1] / 2 + (j + 0.5) * h - o[1], z = -s[2] / 2 + (k + 0.5) * h - o[2];
        let f;
        if (src.shape === 'box') f = Math.max(0, 1 - Math.max(Math.abs(x) / half[0], Math.abs(y) / half[1], Math.abs(z) / half[2]));
        else f = Math.max(0, 1 - Math.sqrt(x * x + y * y + z * z) / r);
        if (f <= 0) continue;
        f = Math.min(1, f * 2.5);
        const n = 1 - nz0 + nz0 * (0.5 + 0.5 * vnoise(x * 4 + this.time * 2.1, y * 4 - this.time * 3.3, z * 4, 3));
        const e = f * n * emitting * dt;
        d[a] += (src.density ?? 1) * e * (fire ? 0.3 : 1);
        if (fire || (src.temperature ?? 0) > 0) T[a] = Math.min(1.5, T[a] + (src.temperature ?? (fire ? 1 : 0.4)) * e * 4);
        const k2 = 1 - Math.exp(-dt * 10 * f);
        u[a] += (sv[0] - u[a]) * k2; v[a] += (sv[1] - v[a]) * k2; w[a] += (sv[2] - w[a]) * k2;
      }
    }
    // forces: buoyancy (heat rises, smoke weighs), wind, vorticity, turbulence
    const b = (P.buoyancy ?? 1) * 7, wt = P.weight ?? 0.1; const wind = P.wind || [0, 0, 0];
    for (let a = 0; a < this.N; a++) {
      if (this.solid[a]) continue;
      v[a] += dt * (b * T[a] - wt * d[a]);
      u[a] += dt * wind[0]; v[a] += dt * wind[1]; w[a] += dt * wind[2];
    }
    this.vorticity(P.vorticity ?? 0.4, dt);
    this.turbulence(P.turbulence ?? 0.5, P.turbulence_scale ?? 0.6, dt);
    this.project(P.quality === 'high' ? 30 : 18);
    // advect everything with the divergence-free velocity
    this.advect(this.d0, d, dt, false); this.advect(this.T0, T, dt, false);
    this.advect(this.u0, u, dt, true); this.advect(this.v0, v, dt, true); this.advect(this.w0, w, dt, true);
    [this.d, this.d0] = [this.d0, this.d]; [this.T, this.T0] = [this.T0, this.T];
    [this.u, this.u0] = [this.u0, this.u]; [this.v, this.v0] = [this.v0, this.v]; [this.w, this.w0] = [this.w0, this.w];
    // fire turns into smoke as it cools; smoke and heat fade
    const D = this.d, TT = this.T; const kd = Math.exp(-(P.dissipation ?? 0.2) * dt), kt = Math.exp(-(P.cooling ?? (fire ? 1.8 : 0.6)) * dt), bs = (P.burn_smoke ?? 0.6) * dt;
    for (let a = 0; a < this.N; a++) { const t = TT[a]; D[a] = (D[a] + (fire ? t * bs : 0)) * kd; TT[a] = t * kt; }
    this.time += dt;
  }
  // a frame for the cache: density and heat as bytes (RG, x fastest) plus their scales
  snapshot() {
    const N = this.N; let dm = 1e-6, tm = 1e-6;
    for (let a = 0; a < N; a++) { if (this.d[a] > dm) dm = this.d[a]; if (this.T[a] > tm) tm = this.T[a]; }
    const out = new Uint8Array(N * 2); const kd = 255 / dm, kt = 255 / tm;
    for (let a = 0; a < N; a++) { out[2 * a] = Math.min(255, this.d[a] * kd + 0.5); out[2 * a + 1] = Math.min(255, this.T[a] * kt + 0.5); }
    return { data: out, dmax: dm, tmax: tm };
  }
}
