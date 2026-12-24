// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Blows a closed shape up like a balloon (the Inflatables add-on, inflate.js). No imports from the page: it runs in a Worker.
//   1. each separate piece (a letter) gets an even skin of small triangles, from its signed distance field;
//   2. air pushes the skin outwards while its threads resist being stretched but fold freely when they are squeezed:
//      that alone makes the pillow shape and the wrinkles along the seams of foil balloons;
//   3. the result keeps both positions, flat and full, so that "Air" is a blend between them and costs nothing.
import { meshSDF } from './liquidsolver.js';

/** the separate pieces of a triangle soup (corners that touch belong together) */
function pieces(tris) {
  const id = new Map(), n = tris.length / 3, v = new Int32Array(n); let b = [Infinity, -Infinity]; for (const x of tris) { if (x < b[0]) b[0] = x; if (x > b[1]) b[1] = x; } const e = Math.max(1e-6, (b[1] - b[0]) * 1e-5);
  for (let i = 0; i < n; i++) { const k = `${Math.round(tris[3 * i] / e)},${Math.round(tris[3 * i + 1] / e)},${Math.round(tris[3 * i + 2] / e)}`; let j = id.get(k); if (j === undefined) id.set(k, (j = id.size)); v[i] = j; }
  const up = Int32Array.from({ length: id.size }, (_, i) => i); const root = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  for (let i = 0; i < n; i += 3) { const a = root(v[i]); up[root(v[i + 1])] = a; up[root(v[i + 2])] = a; }
  const out = new Map(); for (let i = 0; i < n; i += 3) { const r = root(v[i]); let l = out.get(r); if (!l) out.set(r, (l = [])); for (let q = 0; q < 9; q++) l.push(tris[3 * i + q]); }
  return [...out.values()].map((l) => Float32Array.from(l));
}
/** surface nets: one vertex per cell the surface crosses, one quad per crossed grid edge: an even mesh, whatever the original triangles were */
function skin(phi, d) {
  const { nx, ny, nz, h, ox, oy, oz } = d, sy = nx, sz = nx * ny; const at = new Int32Array(nx * ny * nz).fill(-1), pos = [], quads = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = i + sy * j + sz * k; let m = 0; const f = [phi[a], phi[a + 1], phi[a + sy], phi[a + sy + 1], phi[a + sz], phi[a + sz + 1], phi[a + sz + sy], phi[a + sz + sy + 1]]; for (let q = 0; q < 8; q++) if (f[q] < 0) m |= 1 << q; if (m === 0 || m === 255) continue;
    let x = 0, y = 0, z = 0, c = 0;
    for (let q = 0; q < 8; q++) for (const b of [1, 2, 4]) { if (q & b) continue; const r = q | b; if ((f[q] < 0) === (f[r] < 0)) continue; const t = f[q] / (f[q] - f[r]); x += (q & 1) + (b === 1 ? t : 0); y += (q >> 1 & 1) + (b === 2 ? t : 0); z += (q >> 2 & 1) + (b === 4 ? t : 0); c++; }
    at[a] = pos.length / 3; pos.push(ox + (i + 0.5 + x / c) * h, oy + (j + 0.5 + y / c) * h, oz + (k + 0.5 + z / c) * h);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = i + sy * j + sz * k, s = phi[a] < 0; const q4 = (p, q, r, t, flip) => { const l = [at[p], at[q], at[r], at[t]]; if (l.some((v) => v < 0)) return; quads.push(...(flip ? l : [l[0], l[3], l[2], l[1]])); };
    if (s !== phi[a + 1] < 0) q4(a - sy - sz, a - sz, a, a - sy, s); if (s !== phi[a + sy] < 0) q4(a - 1 - sz, a - 1, a, a - sz, s); if (s !== phi[a + sz] < 0) q4(a - 1 - sy, a - sy, a, a - 1, s);
  }
  return { pos: Float32Array.from(pos), quads: Uint32Array.from(quads) };
}
/** outward area normals (not normalised) of a quad mesh */
function areaNormals(x, Q, out) {
  out.fill(0);
  for (let q = 0; q < Q.length; q += 4) {
    const a = 3 * Q[q], b = 3 * Q[q + 1], c = 3 * Q[q + 2], d = 3 * Q[q + 3]; const ux = x[c] - x[a], uy = x[c + 1] - x[a + 1], uz = x[c + 2] - x[a + 2], vx = x[d] - x[b], vy = x[d + 1] - x[b + 1], vz = x[d + 2] - x[b + 2];
    const nx = (uy * vz - uz * vy) / 8, ny = (uz * vx - ux * vz) / 8, nz = (ux * vy - uy * vx) / 8; for (const v of [a, b, c, d]) { out[v] += nx; out[v + 1] += ny; out[v + 2] += nz; }
  }
}
function blow(rest, Q, h, { stretch, wrinkles, over }) {
  const n = rest.length / 3, x = Float32Array.from(rest), o = Float32Array.from(rest), N = new Float32Array(3 * n), avg = new Float32Array(3 * n), deg = new Uint16Array(n);
  // threads: the sides of every quad, and its diagonals (softer: they let it shear)
  const seen = new Set(), A = [], B = [], K = []; const add = (a, b, k) => { const key = a < b ? a * n + b : b * n + a; if (seen.has(key)) return; seen.add(key); A.push(a); B.push(b); K.push(k); };
  for (let q = 0; q < Q.length; q += 4) for (let e = 0; e < 4; e++) add(Q[q + e], Q[q + (e + 1) % 4], 1); for (let q = 0; q < Q.length; q += 4) { add(Q[q], Q[q + 2], 0.5); add(Q[q + 1], Q[q + 3], 0.5); }
  const m = A.length, ea = Uint32Array.from(A), eb = Uint32Array.from(B), ek = Float32Array.from(K), er = new Float32Array(m); const give = 1 + 0.55 * stretch + 0.6 * over;   // rubber grows, foil doesn't
  for (let c = 0; c < m; c++) { const a = 3 * ea[c], b = 3 * eb[c]; er[c] = Math.hypot(rest[a] - rest[b], rest[a + 1] - rest[b + 1], rest[a + 2] - rest[b + 2]); if (ek[c] === 1) { deg[ea[c]]++; deg[eb[c]]++; } }
  let far = 0; { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = 0; i < rest.length; i++) { const d = i % 3; b[d] = Math.min(b[d], rest[i]); b[d + 3] = Math.max(b[d + 3], rest[i]); } far = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]); }
  const steps = Math.round(Math.min(260, 70 + 2.2 * far / h)), fold = 0.02 + 0.5 * (1 - wrinkles) ** 2, iron = 0.015 + 0.3 * (1 - wrinkles) ** 2; const push = 0.10 * h;   // how far the air moves the skin in one step
  // the skin gives little by little (now): slack all at once would fall into folds
  for (let s = 0; s < steps; s++) {
    areaNormals(x, Q, N); const late = s / steps, now = 1 + (give - 1) * Math.min(1, late * 1.7); const damp = 0.96 - 0.3 * late, air = push * Math.min(1, (1 - late) * 2.2) ** 1.5;   // the air lets go towards the end, so that the skin settles at its true size
    for (let i = 0; i < n; i++) { const k = 3 * i, l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1, f = air * Math.min(2, l / (h * h)) / l; for (let d = 0; d < 3; d++) { const v = (x[k + d] - o[k + d]) * damp; o[k + d] = x[k + d]; x[k + d] += v + N[k + d] * f; } }
    for (let it = late > 0.6 ? 12 : 5; it > 0; it--) for (let q = 0; q < m; q++) {
      const c = it & 1 ? m - 1 - q : q;   // back and forth: pulls travel both ways across the skin
      const a = 3 * ea[c], b = 3 * eb[c], dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], L = Math.sqrt(dx * dx + dy * dy + dz * dz); if (L < 1e-9) continue;
      const r0 = er[c], d1 = L > r0 * now ? L - r0 * now : L < r0 ? (L - r0) * fold : 0; if (!d1) continue;   // free between its own length and how far it stretches
      const w = 0.5 * ek[c] * d1 / L; x[a] += w * dx; x[a + 1] += w * dy; x[a + 2] += w * dz; x[b] -= w * dx; x[b + 1] -= w * dy; x[b + 2] -= w * dz;
    }
    // the stiffness of the skin: smooths folds smaller than it can make
    avg.fill(0); for (let c = 0; c < m; c++) if (ek[c] === 1) { const a = 3 * ea[c], b = 3 * eb[c]; for (let d = 0; d < 3; d++) { avg[a + d] += x[b + d]; avg[b + d] += x[a + d]; } }
    for (let i = 0; i < n; i++) if (deg[i]) for (let d = 0; d < 3; d++) { const k = 3 * i + d, mv = (avg[k] / deg[i] - x[k]) * iron; x[k] += mv; o[k] += mv; }
  }
  return x;
}
// ---------- filling a box ----------
// The other way to blow a shape up: every piece at once, inside a box. The pieces are laid out to share the box (rows and
// columns, as a text reads), then all of them swell until they press against its walls and against each other.
const spans = (l) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const T of l) for (let i = 0; i < T.length; i++) { const d = i % 3; if (T[i] < lo[d]) lo[d] = T[i]; if (T[i] > hi[d]) hi[d] = T[i]; } return { lo, hi }; };
const dice = (i) => { const v = Math.sin((i + 1) * 127.1) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
/** rows of columns of pieces: [{ lo, hi, cols: [{ ids, lo, hi }] }], top row first. Dots, commas and accents go with their row. */
export function layOut(list) {
  const S = list.map((T, i) => ({ i, ...spans([T]) })); const tall = S.map((s) => s.hi[1] - s.lo[1]).sort((a, b) => b - a), ref = tall[tall.length >> 1 > 0 ? Math.floor(tall.length / 3) : 0]; const rows = [];
  const big = S.filter((s) => s.hi[1] - s.lo[1] > 0.4 * ref).sort((a, b) => (b.hi[1] - b.lo[1]) - (a.hi[1] - a.lo[1])), small = S.filter((s) => !big.includes(s));
  for (const s of big) { const r = rows.find((r) => Math.min(r.hi, s.hi[1]) - Math.max(r.lo, s.lo[1]) > 0.35 * (s.hi[1] - s.lo[1])); if (r) { r.lo = Math.min(r.lo, s.lo[1]); r.hi = Math.max(r.hi, s.hi[1]); r.l.push(s); } else rows.push({ lo: s.lo[1], hi: s.hi[1], l: [s] }); }
  for (const s of small) { const c = (s.lo[1] + s.hi[1]) / 2; const gap = (r) => Math.max(0, r.lo - c, c - r.hi) - (c > r.hi ? 0.15 * ref : 0); const r = rows.reduce((a, b) => (gap(b) < gap(a) ? b : a)); r.l.push(s); }   // (between two rows it is more likely the dot of the lower one)
  rows.sort((a, b) => b.hi - a.hi);
  return rows.map((r) => {
    const cols = []; for (const s of [...r.l].sort((a, b) => (b.hi[0] - b.lo[0]) - (a.hi[0] - a.lo[0]))) { const w = s.hi[0] - s.lo[0]; const c = cols.find((c) => Math.min(c.hi[0], s.hi[0]) - Math.max(c.lo[0], s.lo[0]) > 0.5 * w); if (c) { c.ids.push(s.i); for (let d = 0; d < 3; d++) { c.lo[d] = Math.min(c.lo[d], s.lo[d]); c.hi[d] = Math.max(c.hi[d], s.hi[d]); } } else cols.push({ ids: [s.i], lo: [...s.lo], hi: [...s.hi] }); }
    cols.sort((a, b) => a.lo[0] - b.lo[0]); return { lo: Math.min(...cols.map((c) => c.lo[1])), hi: Math.max(...cols.map((c) => c.hi[1])), cols };
  });
}
/** where each piece starts in the box: { c, s, a, t } = its centre, scale, turn (radians) and new centre */
function seats(list, box, vary) {
  const rows = layOut(list), out = []; const W = box.hi[0] - box.lo[0], H = box.hi[1] - box.lo[1]; const share = rows.map((r) => (r.hi - r.lo) ** 0.7), sum = share.reduce((a, v) => a + v, 0); let y = box.hi[1], n = 0;
  rows.forEach((r, ri) => {
    const ch = H * share[ri] / sum, wide = r.cols.map((c, i) => (c.hi[0] - c.lo[0]) ** 0.75 * (1 + 0.45 * vary * dice(17 * ri + i))), ws = wide.reduce((a, v) => a + v, 0); let x = box.lo[0];
    r.cols.forEach((c, i) => {
      const cw = W * wide[i] / ws, gap = 0.12 * Math.min(cw, ch), w = c.hi[0] - c.lo[0], hh = c.hi[1] - c.lo[1], part = hh / (r.hi - r.lo); const a = vary * 0.42 * dice(31 * ri + 7 * i + 3);
      let sx = (cw - gap) / w, sy = (ch - gap) / (r.hi - r.lo); if (part > 0.55) sy /= part; else sx = Math.min(sx, 1.6 * sy); sx = Math.min(sx, 2.2 * sy); sy = Math.min(sy, 2.2 * sx);   // (a dash or a comma keeps its height in the line)
      const co = Math.abs(Math.cos(a)), si = Math.abs(Math.sin(a)), fit = Math.min(1, (cw - gap) / (sx * w * co + sy * hh * si), (ch - gap) / (sx * w * si + sy * hh * co)); sx *= fit; sy *= fit;
      const cc = [(c.lo[0] + c.hi[0]) / 2, (c.lo[1] + c.hi[1]) / 2, (c.lo[2] + c.hi[2]) / 2]; const ty = part > 0.55 ? y - ch / 2 : y - ch / 2 + (cc[1] - (r.lo + r.hi) / 2) * (ch - gap) / (r.hi - r.lo);
      for (const id of c.ids) out[id] = { c: cc, s: [sx, sy, Math.min(Math.sqrt(sx * sy), 0.6 * (box.hi[2] - box.lo[2]) / ((c.hi[2] - c.lo[2]) || 1))], a, t: [x + cw / 2, ty, (box.lo[2] + box.hi[2]) / 2], n: n++ }; x += cw;
    }); y -= ch;
  });
  return out;
}
function seat(T, m, back) {
  const out = new Float32Array(T.length), co = Math.cos(m.a), si = Math.sin(m.a);
  for (let i = 0; i < T.length; i += 3) {
    if (!back) { const x = (T[i] - m.c[0]) * m.s[0], y = (T[i + 1] - m.c[1]) * m.s[1]; out[i] = m.t[0] + x * co - y * si; out[i + 1] = m.t[1] + x * si + y * co; out[i + 2] = m.t[2] + (T[i + 2] - m.c[2]) * m.s[2]; }
    else { const x = T[i] - m.t[0], y = T[i + 1] - m.t[1]; out[i] = m.c[0] + (x * co + y * si) / m.s[0]; out[i + 1] = m.c[1] + (y * co - x * si) / m.s[1]; out[i + 2] = m.c[2] + (T[i + 2] - m.t[2]) / m.s[2]; }
  }
  return out;
}
/** how strokes run, seen from the front: for each point the tensor (xx, xy, yy) of the direction across its stroke */
function across(phi, dim, pos) {
  const { nx, ny, nz, h } = dim, n = nx * ny, D = new Float32Array(n); const big = nx + ny;
  for (let a = 0; a < n; a++) { let m = Infinity; for (let k = 0; k < nz; k++) m = Math.min(m, phi[a + n * k]); D[a] = m < 0 ? big : 0; }
  const r2 = Math.SQRT2; for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = i + nx * j; D[a] = Math.min(D[a], D[a - 1] + 1, D[a - nx] + 1, D[a - nx - 1] + r2, D[a - nx + 1] + r2); } for (let j = ny - 2; j > 0; j--) for (let i = nx - 2; i > 0; i--) { const a = i + nx * j; D[a] = Math.min(D[a], D[a + 1] + 1, D[a + nx] + 1, D[a + nx + 1] + r2, D[a + nx - 1] + r2); }
  let J = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]; for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = i + nx * j; if (!D[a]) continue; const x = (D[a + 1] - D[a - 1]) / 2, y = (D[a + nx] - D[a - nx]) / 2; J[0][a] = x * x; J[1][a] = x * y; J[2][a] = y * y; }
  for (let p = 0; p < 6; p++) J = J.map((c) => { const o = new Float32Array(n); for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = i + nx * j; o[a] = (4 * c[a] + c[a - 1] + c[a + 1] + c[a - nx] + c[a + nx]) / 8; } return o; });
  const out = new Float32Array(pos.length); for (let i = 0; i < pos.length; i += 3) { const a = Math.max(0, Math.min(nx - 1, Math.round((pos[i] - dim.ox) / h - 0.5))) + nx * Math.max(0, Math.min(ny - 1, Math.round((pos[i + 1] - dim.oy) / h - 0.5))), t = J[0][a] + J[2][a]; if (t > 1e-6) { out[i] = J[0][a] / t; out[i + 1] = J[1][a] / t; out[i + 2] = J[2][a] / t; } else out[i] = out[i + 2] = 0.5; }
  return out;
}
/** swells every piece together. rest: all the points; piece: which piece each belongs to */
function fillBox(rest, Q, piece, np, h, box, dir, { stretch, wrinkles, over, fill }) {
  const n = rest.length / 3, x = Float32Array.from(rest), o = Float32Array.from(rest), N = new Float32Array(3 * n), U = new Float32Array(3 * n), N0 = new Float32Array(3 * n), avg = new Float32Array(3 * n), deg = new Uint16Array(n);
  const seen = new Set(), A = [], B = [], K = []; const add = (a, b, k) => { const key = a < b ? a * n + b : b * n + a; if (seen.has(key)) return; seen.add(key); A.push(a); B.push(b); K.push(k); };
  for (let q = 0; q < Q.length; q += 4) for (let e = 0; e < 4; e++) add(Q[q + e], Q[q + (e + 1) % 4], 1); const m1 = A.length; for (let q = 0; q < Q.length; q += 4) { add(Q[q], Q[q + 2], 0.5); add(Q[q + 1], Q[q + 3], 0.5); }
  const m = A.length, ea = Uint32Array.from(A), eb = Uint32Array.from(B), ek = Float32Array.from(K), er = new Float32Array(m), eg = new Float32Array(m), now = new Float32Array(m), ep = new Uint16Array(m);   // eg: how much a thread takes part in the growth. Strokes get fatter, not longer: a letter that grew along its strokes would buckle
  for (let c = 0; c < m; c++) { const a = 3 * ea[c], b = 3 * eb[c]; er[c] = Math.hypot(rest[a] - rest[b], rest[a + 1] - rest[b + 1], rest[a + 2] - rest[b + 2]); { const u = rest[a] - rest[b], v = rest[a + 1] - rest[b + 1], w = rest[a + 2] - rest[b + 2], q = [0, 1, 2].map((d) => (dir[a + d] + dir[b + d]) / 2); eg[c] = 0.12 + 0.88 * Math.min(1, (u * u * q[0] + 2 * u * v * q[1] + v * v * q[2] + w * w) / (er[c] * er[c] || 1)); } ep[c] = piece[ea[c]]; if (ek[c] === 1) { deg[ea[c]]++; deg[eb[c]]++; } }
  const unit = (src, out) => { for (let i = 0; i < 3 * n; i += 3) { const l = Math.hypot(src[i], src[i + 1], src[i + 2]) || 1; out[i] = src[i] / l; out[i + 1] = src[i + 1] / l; out[i + 2] = src[i + 2] / l; } }; areaNormals(rest, Q, N); unit(N, N0);
  const size = box.hi.map((v, d) => v - box.lo[d]), far = Math.max(size[0], size[1]); const steps = Math.round(Math.min(260, 130 + 0.7 * far / h)), fold = 0.02 + 0.5 * (1 - wrinkles) ** 2, iron = 0.015 + 0.3 * (1 - wrinkles) ** 2, push = 0.1 * h, skinGap = 0.35 * h;
  const grow = new Float32Array(np).fill(1), touch = new Float32Array(np), side = new Float32Array(np), hit = new Uint8Array(n); const most = 1 + 1.6 * fill + 0.4 * over;
  // contacts: each point against the nearest point of another piece (or of its own, across a gap) on the side their skins face. Who is near whom changes slowly: it is looked up every few steps
  const cell = 2 * h, gx = Math.ceil(size[0] / cell) + 3, gy = Math.ceil(size[1] / cell) + 3; let gz = 0, z0 = 0, head = null; const next = new Int32Array(n), mate = new Int32Array(n);
  const X = (v) => Math.max(0, Math.min(gx - 1, Math.floor((v - box.lo[0]) / cell) + 1)), Y = (v) => Math.max(0, Math.min(gy - 1, Math.floor((v - box.lo[1]) / cell) + 1)), Z = (v) => Math.max(0, Math.min(gz - 1, Math.floor((v - z0) / cell)));
  const meet = () => {
    let lo = Infinity, hi = -Infinity; for (let i = 2; i < 3 * n; i += 3) { if (x[i] < lo) lo = x[i]; if (x[i] > hi) hi = x[i]; } z0 = lo - cell; const nz = Math.ceil((hi - lo) / cell) + 3; if (nz > gz || !head) { gz = nz; head = new Int32Array(gx * gy * gz); } head.fill(-1); mate.fill(-1);
    for (let i = n - 1; i >= 0; i--) { const c = X(x[3 * i]) + gx * (Y(x[3 * i + 1]) + gy * Z(x[3 * i + 2])); next[i] = head[c]; head[c] = i; }
    const R2 = cell * cell;
    for (let i = 0; i < n; i++) {
      const a = 3 * i, xa = x[a], ya = x[a + 1], za = x[a + 2], ua = U[a], va = U[a + 1], wa = U[a + 2], pi = piece[i], cx = X(xa), cy = Y(ya), cz = Z(za), k1 = Math.min(gz - 1, cz + 1), j1 = Math.min(gy - 1, cy + 1), l1 = Math.min(gx - 1, cx + 1); let best = R2, w = -1;
      for (let k = Math.max(0, cz - 1); k <= k1; k++) for (let j = Math.max(0, cy - 1); j <= j1; j++) for (let l = Math.max(0, cx - 1); l <= l1; l++) for (let v = head[l + gx * (j + gy * k)]; v >= 0; v = next[v]) {
        const b = 3 * v, dx = xa - x[b], dy = ya - x[b + 1], dz = za - x[b + 2], d2 = dx * dx + dy * dy + dz * dz; if (d2 >= best || ua * U[b] + va * U[b + 1] + wa * U[b + 2] > -0.15) continue;
        if (piece[v] === pi && !((rest[a] - rest[b]) * N0[b] + (rest[a + 1] - rest[b + 1]) * N0[b + 1] + (rest[a + 2] - rest[b + 2]) * N0[b + 2] > 0.5 * h)) continue;   // the same piece: only skins that face each other across a gap, not its front and its back
        best = d2; w = v;
      }
      mate[i] = w;
    }
  };
  const contacts = (strength) => {
    for (let i = 0; i < n; i++) {
      hit[i] = 0; const w = mate[i]; if (w < 0) continue; const a = 3 * i, b = 3 * w; let nx = U[b] - U[a], ny = U[b + 1] - U[a + 1], nz = U[b + 2] - U[a + 2]; const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= l; ny /= l; nz /= l;
      const s = (x[a] - x[b]) * nx + (x[a + 1] - x[b + 1]) * ny + (x[a + 2] - x[b + 2]) * nz; if (s >= skinGap) continue; hit[i] = 1; const p = Math.min(0.5 * h, skinGap - s) * 0.5 * strength, f = 0.5 * p;   // (half of it as speed: the push itself hardly moves the piece on)
      x[a] += nx * p; x[a + 1] += ny * p; x[a + 2] += nz * p; x[b] -= nx * p; x[b + 1] -= ny * p; x[b + 2] -= nz * p; o[a] += nx * f; o[a + 1] += ny * f; o[a + 2] += nz * f; o[b] -= nx * f; o[b + 1] -= ny * f; o[b + 2] -= nz * f;
    }
  };
  const walls = () => { for (let i = 0; i < 3 * n; i += 3) for (let d = 0; d < 3; d++) { const v = x[i + d]; if (v < box.lo[d]) x[i + d] = box.lo[d]; else if (v > box.hi[d]) x[i + d] = box.hi[d]; } };
  for (let s = 0; s < steps; s++) {
    areaNormals(x, Q, N); unit(N, U); const late = s / steps, damp = 0.94 - 0.3 * late, air = push * Math.min(1, (1 - late) * 3) ** 1.2;
    // each piece goes on growing until its sides are pressed all round
    if (late > 0.12 && late < 0.8) { touch.fill(0); side.fill(0); for (let i = 0; i < n; i++) { const w = Math.hypot(U[3 * i], U[3 * i + 1]); if (w < 0.8) continue; side[piece[i]]++; const e = 0.4 * h; if (hit[i] || x[3 * i] < box.lo[0] + e || x[3 * i] > box.hi[0] - e || x[3 * i + 1] < box.lo[1] + e || x[3 * i + 1] > box.hi[1] - e) touch[piece[i]]++; }
      for (let p = 0; p < np; p++) { const c = side[p] ? touch[p] / side[p] : 1; grow[p] = Math.min(most, grow[p] * (1 + (2.4 / steps) * Math.max(0, 1 - c / 0.92))); } }
    for (let i = 0; i < n; i++) { const k = 3 * i, l = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1, f = air * Math.min(2, l / (h * h)) / l; for (let d = 0; d < 3; d++) { const v = (x[k + d] - o[k + d]) * damp; o[k + d] = x[k + d]; x[k + d] += v + N[k + d] * f; } }
    const loose = 1 + (0.55 * stretch + 0.3 * over) * Math.min(1, late * 1.7);
    for (let c = 0; c < m; c++) now[c] = er[c] * (1 + (grow[ep[c]] - 1) * eg[c]);
    for (let it = late > 0.8 ? 8 : 5; it > 0; it--) for (let q = 0, e = it % 3 ? m1 : m; q < e; q++) {   // (the sides come first in the list, then the diagonals: those can do with fewer passes)
      const c = it & 1 ? e - 1 - q : q, a = 3 * ea[c], b = 3 * eb[c], dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], L = Math.sqrt(dx * dx + dy * dy + dz * dz); if (L < 1e-9) continue;
      const r0 = now[c], d1 = L > r0 * loose ? L - r0 * loose : L < r0 ? (L - r0) * fold : 0; if (!d1) continue; const w = 0.5 * ek[c] * d1 / L; x[a] += w * dx; x[a + 1] += w * dy; x[a + 2] += w * dz; x[b] -= w * dx; x[b + 1] -= w * dy; x[b + 2] -= w * dz;
    }
    avg.fill(0); for (let c = 0; c < m; c++) if (ek[c] === 1) { const a = 3 * ea[c], b = 3 * eb[c]; for (let d = 0; d < 3; d++) { avg[a + d] += x[b + d]; avg[b + d] += x[a + d]; } }
    for (let i = 0; i < n; i++) if (deg[i]) for (let d = 0; d < 3; d++) { const k = 3 * i + d, mv = (avg[k] / deg[i] - x[k]) * iron; x[k] += mv; o[k] += mv; }
    if (s % 5 === 0) meet(); contacts(1); walls();
  }
  for (let s = 0; s < 6; s++) { areaNormals(x, Q, N); unit(N, U); if (s % 3 === 0) meet(); contacts(0.7); walls(); }
  return { x, grow };
}
/** the box around a shape: size where it is set (0 or none: automatic, the shape's own bounds and room to swell towards the front and the back) */
export function boxAround(lo, hi, size, rows = 1) { const own = hi.map((v, d) => v - lo[d]), s = own.map((v, d) => (size?.[d] > 0 ? size[d] : d < 2 ? v * 1.04 : Math.max(v, 1.2 * own[1] / rows))); const c = lo.map((v, d) => (v + hi[d]) / 2); return { lo: c.map((v, d) => v - s[d] / 2), hi: c.map((v, d) => v + s[d] / 2) }; }
/** like inflateMesh, but filling a box. box: { size: [x, y, z] or null (automatic), fill, vary } */
export function inflateInBox(tris, { stretch = 0.1, wrinkles = 0.7, detail = 48, over = 0, box = {} } = {}) {
  if (!tris.length) return { error: 'empty' }; const list = pieces(tris).filter((T) => { const s = spans([T]), w = s.hi.map((v, d) => v - s.lo[d]); return Math.min(...w) > 1e-4 * Math.max(...w); }); if (!list.length) return { error: 'open' }; const all = spans(list), B = boxAround(all.lo, all.hi, box.size, layOut(list).length); const seatsOf = seats(list, B, box.vary ?? 0);
  const put = list.map((T, i) => seat(T, seatsOf[i])), S = put.map((T) => { const s = spans([T]); return s.hi.map((v, d) => v - s.lo[d]); }); const bigs = S.map((s) => Math.max(...s)).sort((a, b) => b - a), thin = Math.min(...S.map((s) => Math.min(...s)));
  let h = bigs[bigs.length >> 1] / Math.max(12, detail); h = Math.min(h, Math.max(thin / 2.2, bigs[0] / 160)); const parts = []; let nv = 0, nq = 0;   // one size of cell for every piece: they have to meet
  const area = S.reduce((a, s) => a + 2 * s[0] * s[1], 0); h = Math.max(h, Math.sqrt(area / 160000));
  put.forEach((T, i) => {
    const s = spans([T]), pad = 3.02 * h, dim = { h }; ['x', 'y', 'z'].forEach((a, d) => { dim['n' + a] = Math.ceil((s.hi[d] - s.lo[d] + 2 * pad) / h); dim['o' + a] = (s.lo[d] + s.hi[d]) / 2 - dim['n' + a] * h / 2; });
    const phi = meshSDF(dim, T, true, 0); for (let a = 0; a < phi.length; a++) phi[a] += 1e-3 * h; const K = skin(phi, dim); if (!K.quads.length) return; parts.push({ ...K, dir: across(phi, dim, K.pos), m: seatsOf[i] }); nv += K.pos.length / 3; nq += K.quads.length;
  });
  if (!parts.length) return { error: 'open' }; const pos = new Float32Array(3 * nv), flat = new Float32Array(3 * nv), dir = new Float32Array(3 * nv), Q = new Uint32Array(nq), who = new Uint16Array(nv); let v = 0, q = 0;
  parts.forEach((p, i) => { pos.set(p.pos, 3 * v); dir.set(p.dir, 3 * v); flat.set(seat(p.pos, p.m, true), 3 * v); for (const k of p.quads) Q[q++] = v + k; who.fill(i, v, v + p.pos.length / 3); v += p.pos.length / 3; });
  const { x, grow } = fillBox(pos, Q, who, parts.length, h, B, dir, { stretch, wrinkles, over, fill: box.fill ?? 1 }); const idx = new Uint32Array(nq / 4 * 6); let i = 0;
  for (let k = 0; k < nq; k += 4) { idx[i++] = Q[k]; idx[i++] = Q[k + 1]; idx[i++] = Q[k + 2]; idx[i++] = Q[k]; idx[i++] = Q[k + 2]; idx[i++] = Q[k + 3]; }
  return { flat, full: x, idx, pieces: parts.length, grow: [...grow], box: B };
}
/** tris: a closed shape as loose triangles. Returns { flat, full, idx } or { error: 'open' | 'empty' } */
export function inflateMesh(tris, { stretch = 0.1, wrinkles = 0.7, detail = 48, over = 0 } = {}) {
  if (!tris.length) return { error: 'empty' }; const parts = []; let nv = 0, ni = 0; const list = pieces(tris);
  for (const T of list) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < T.length; i++) { const d = i % 3; if (T[i] < lo[d]) lo[d] = T[i]; if (T[i] > hi[d]) hi[d] = T[i]; } const size = hi.map((v, d) => v - lo[d]), big = Math.max(...size), thin = Math.min(...size); if (!(big > 0)) continue;
    // cells small enough for the thinnest side; many pieces share the budget
    let h = big / Math.max(12, detail); h = Math.min(h, Math.max(thin / 2.2, big / 160)); h = Math.max(h, Math.cbrt(size.reduce((a, v) => a * (v + 6 * h), 1) / 5e6));
    const pad = 3.02 * h, dim = { nx: Math.ceil((size[0] + 2 * pad) / h), ny: Math.ceil((size[1] + 2 * pad) / h), nz: Math.ceil((size[2] + 2 * pad) / h), h }; ['x', 'y', 'z'].forEach((a, d) => { dim['o' + a] = (lo[d] + hi[d]) / 2 - dim['n' + a] * h / 2; });   // centred, so that a symmetric shape stays symmetric
    const phi = meshSDF(dim, T, true, 0); for (let a = 0; a < phi.length; a++) phi[a] += 1e-3 * h;   // (grid points lying exactly on a face are all outside, not a coin toss)
    const S = skin(phi, dim); if (!S.quads.length) continue; const full = blow(S.pos, S.quads, h, { stretch, wrinkles, over });
    parts.push({ flat: S.pos, full, quads: S.quads }); nv += S.pos.length / 3; ni += S.quads.length / 4 * 6;
  }
  if (!parts.length) return { error: 'open' };
  const flat = new Float32Array(nv * 3), full = new Float32Array(nv * 3), idx = new Uint32Array(ni); let v = 0, i = 0;
  for (const p of parts) { flat.set(p.flat, 3 * v); full.set(p.full, 3 * v); const Q = p.quads; for (let q = 0; q < Q.length; q += 4) { idx[i++] = v + Q[q]; idx[i++] = v + Q[q + 1]; idx[i++] = v + Q[q + 2]; idx[i++] = v + Q[q]; idx[i++] = v + Q[q + 2]; idx[i++] = v + Q[q + 3]; } v += p.flat.length / 3; }
  return { flat, full, idx, pieces: parts.length };
}
