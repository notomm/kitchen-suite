// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - mesh builders for kit prefabs: forms that are slow to make by hand from primitives (walls with a real arch opening, turned columns,
// bent tubes, smooth bodies). They return editable 'poly' faces { v, r, th, m }, so the result can still be changed in Edit Mode.
export const r4 = (v) => v.map(x => +x.toFixed(4));
export const rep = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
// outline of an arched opening, from the right foot over the top to the left foot. pointed = two arcs (Gothic)
export function archLine(w, spring, y0 = 0, n = 8, pointed = false) { const r = w / 2, m = Math.max(1, Math.round(n / 2)), a = Math.PI / 3;
  const top = pointed ? [...rep(m + 1, i => [-r + w * Math.cos(a * i / m), spring + w * Math.sin(a * i / m)]), ...rep(m, i => [r - w * Math.cos(a * (m - 1 - i) / m), spring + w * Math.sin(a * (m - 1 - i) / m)])] : rep(n + 1, i => [r * Math.cos(Math.PI * i / n), spring + r * Math.sin(Math.PI * i / n)]);
  return [[r, y0], ...top, [-r, y0]]; }
// wall w x h x d (centred on z = 0) with an arched opening ow wide that starts at oy
export function archWall(w, h, d, { ow, spring, oy = 0, n = 8, pointed = false }) { const W = w / 2, r = ow / 2, z = d / 2, L = archLine(ow, spring, oy, n, pointed), f = []; const front = [[[r, 0], [W, 0], [W, h], [r, h]], [[-W, 0], [-r, 0], [-r, h], [-W, h]]]; if (oy > 0) front.push([[-r, 0], [r, 0], [r, oy], [-r, oy]]);
  for (let i = 1; i < L.length - 2; i++) { const a = L[i], b = L[i + 1]; if (a[0] - b[0] > 1e-5) front.push([b, a, [a[0], h], [b[0], h]]); }
  for (const q of front) { f.push({ v: q.map(p => r4([...p, z])) }, { v: q.slice().reverse().map(p => r4([...p, -z])) }); }
  for (let i = 0; i < L.length - 1; i++) { const a = L[i], b = L[i + 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-5) f.push({ v: [r4([...a, z]), r4([...b, z]), r4([...b, -z]), r4([...a, -z])] }); }
  if (oy > 0) f.push({ v: [[-r, oy, z], [r, oy, z], [r, oy, -z], [-r, oy, -z]].map(r4), r: 'top' });
  f.push({ v: [[W, 0, z], [W, 0, -z], [W, h, -z], [W, h, z]].map(r4) }, { v: [[-W, 0, -z], [-W, 0, z], [-W, h, z], [-W, h, -z]].map(r4) }, { v: [[-W, h, z], [W, h, z], [W, h, -z], [-W, h, -z]].map(r4), r: 'top' }); return f; }
// flat pane that fills an arched opening
export const archPane = (w, spring, y0, z, n, pointed) => [{ v: archLine(w, spring, y0, n, pointed).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-5).map(p => r4([...p, z])), th: 1, m: 'fit' }];
// convex outline (counter-clockwise, seen from the front) pulled from z0 to z1
export const extrude = (P, z0, z1) => [{ v: P.map(p => r4([...p, z1])) }, { v: P.slice().reverse().map(p => r4([...p, z0])) }, ...P.map((a, i) => { const b = P[(i + 1) % P.length]; return { v: [r4([...a, z0]), r4([...b, z0]), r4([...b, z1]), r4([...a, z1])], ...(b[0] < a[0] - 1e-6 && Math.abs(b[1] - a[1]) < Math.abs(b[0] - a[0]) ? { r: 'top' } : {}) }; })];
// turned shape: profile = [[radius, y], ...] from bottom to top. flute > 0 presses in every second side
export function lathe(profile, sides, { flute = 0, cx = 0, cz = 0 } = {}) { const R = profile.map(([r, y, k = 1]) => rep(sides, i => { const a = -2 * Math.PI * i / sides, q = r * (k && flute && i % 2 ? 1 - flute : 1); return r4([cx + q * Math.cos(a), y, cz + q * Math.sin(a)]); })), f = [];
  for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < sides; k++) { const m = (k + 1) % sides, lo = profile[i][0] > 1e-5, hi = profile[i + 1][0] > 1e-5; if (lo || hi) f.push({ v: lo && hi ? [R[i][k], R[i][m], R[i + 1][m], R[i + 1][k]] : lo ? [R[i][k], R[i][m], R[i + 1][k]] : [R[i][k], R[i + 1][m], R[i + 1][k]] }); }
  if (profile[0][0] > 1e-5) f.push({ v: R[0].slice().reverse(), r: 'bottom' }); if (profile[profile.length - 1][0] > 1e-5) f.push({ v: R[R.length - 1].slice(), r: 'top' }); return f; }
// tube along points that lie in one vertical plane; side = horizontal direction across that plane; flat < 1 squashes it sideways
export function tube(path, radii, sides, side, flat = 1) { const ring = path.map((p, i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], t = [0, 1, 2].map(k => b[k] - a[k]), l = Math.hypot(...t) || 1, u = [side[1] * t[2] - side[2] * t[1], side[2] * t[0] - side[0] * t[2], side[0] * t[1] - side[1] * t[0]].map(x => x / l);
    return rep(sides, k => { const g = 2 * Math.PI * k / sides, c = Math.cos(g) * radii[i] * flat, s = Math.sin(g) * radii[i]; return r4([0, 1, 2].map(m => p[m] + side[m] * c + u[m] * s)); }); });
  const f = []; for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < sides; k++) { const m = (k + 1) % sides, q = [ring[i][k], ring[i][m], ring[i + 1][m], ring[i + 1][k]]; f.push(outward(q, path[i].map((x, j) => (x + path[i + 1][j]) / 2))); }
  return [...f, outward(ring[0], path[1]), outward(ring[ring.length - 1], path[path.length - 2])]; }
export function outward(q, c) { const e = (a, b) => b.map((x, i) => x - a[i]), a = e(q[0], q[1]), b = e(q[0], q[2]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], m = q[0].map((_, i) => q.reduce((s, p) => s + p[i], 0) / q.length - c[i]); return { v: n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0 ? q.slice().reverse() : q }; }
// body lofted along X. keys = [[x, half width at the belt, y bottom, y top, half width at the top], ...], resampled smoothly to n stations. Returns { shell, top }
export function loft(keys, n, round = 0.18) { const at = (x) => { let i = 0; while (i < keys.length - 2 && x > keys[i + 1][0]) i++; const a = keys[i], b = keys[i + 1], t = (x - a[0]) / (b[0] - a[0]), s = n > keys.length ? t * t * (3 - 2 * t) : t; return a.map((v, k) => k ? v + (b[k] - v) * s : x); };
  const X = n > keys.length ? rep(n, i => keys[0][0] + (keys[keys.length - 1][0] - keys[0][0]) * i / (n - 1)) : keys.map(k => k[0]);
  const S = X.map(x => { const [, w, y0, y1, wt] = at(x), h = y1 - y0, k = Math.min(round, h * 0.4); return [[-w * 0.92, y0], [-w, y0 + k], [-w, y1 - k], [-wt, y1], [wt, y1], [w, y1 - k], [w, y0 + k], [w * 0.92, y0]].map(([z, y]) => r4([x, y, z])); });
  const shell = [], top = []; for (let i = 0; i < S.length - 1; i++) { const c = [(X[i] + X[i + 1]) / 2, S[i].reduce((s, p) => s + p[1], 0) / 8, 0]; for (let k = 0; k < 8; k++) { const m = (k + 1) % 8; (k === 3 ? top : shell).push(outward([S[i][k], S[i][m], S[i + 1][m], S[i + 1][k]], c)); } }
  const mid = [(X[0] + X[X.length - 1]) / 2, S[0][0][1], 0]; shell.push(outward(S[0], mid), outward(S[S.length - 1], mid)); return { shell, top }; }
