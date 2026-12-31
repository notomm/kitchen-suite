// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Taking a picture off its background (no DOM, no AI): the magic wand, and the edge of what stays: hard, soft or mixed.
// d = RGBA bytes, w × h. A selection is one byte per pixel: 1 = stays.
const lum = (d, i) => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
/** how different two colours look, 0…about 100. Brightness counts less than the colour itself, so shadows on a wall stay the wall */
function far(d, i, r, g, b, a) { if (d[i + 3] < 8 || a < 8) return Math.abs(d[i + 3] - a) / 2.55; const y = lum(d, i) - (0.3 * r + 0.59 * g + 0.11 * b), u = (d[i] - r) - y, v = (d[i + 2] - b) - y; return Math.sqrt(y * y * 0.7 + (u * u + v * v) * 1.3) * 0.39; }
/** the magic wand: the pixels like the one at (x, y). tol 0…100, joined = only those that touch it, → Uint8Array */
export function wand(d, w, h, x, y, tol, joined = true) {
  const M = new Uint8Array(w * h); x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= w || y >= h) return M; let r = 0, g = 0, b = 0, a = 0, n = 0; const p0 = (y * w + x) * 4; for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) { const p = (j * w + i) * 4; if (far(d, p, d[p0], d[p0 + 1], d[p0 + 2], d[p0 + 3]) > 12) continue; r += d[p]; g += d[p + 1]; b += d[p + 2]; a += d[p + 3]; n++; } r /= n; g /= n; b /= n; a /= n; const t = tol * 0.7 + 1, ok = (i) => far(d, i * 4, r, g, b, a) <= t;
  if (!joined) { for (let i = 0; i < M.length; i++) if (ok(i)) M[i] = 1; return M; } return flood(M, w, h, [y * w + x], ok);
}
function flood(M, w, h, seeds, ok) {
  const S = []; for (const s of seeds) if (!M[s] && ok(s)) S.push(s); while (S.length) { const s = S.pop(); if (M[s]) continue; const y = Math.floor(s / w), row = y * w; let a = s, b = s; while (a > row && !M[a - 1] && ok(a - 1)) a--; while (b < row + w - 1 && !M[b + 1] && ok(b + 1)) b++; for (let i = a; i <= b; i++) M[i] = 1; for (const o of [-w, w]) { if (y + Math.sign(o) < 0 || y + Math.sign(o) >= h) continue; let run = false; for (let i = a + o; i <= b + o; i++) { const q = !M[i] && ok(i); if (q && !run) S.push(i); run = q; } } } return M;
}
/** what is not the background, when the background is what the border of the picture shows: the colours of the border, reached from the border */
export function subject(d, w, h, tol) {
  const B = [], C = []; for (let x = 0; x < w; x++) B.push(x, (h - 1) * w + x); for (let y = 1; y < h - 1; y++) B.push(y * w, y * w + w - 1); const step = Math.max(1, Math.floor(B.length / 1500)); for (let i = 0; i < B.length; i += step) { const p = B[i] * 4, c = C.find((q) => far(d, p, q.r / q.n, q.g / q.n, q.b / q.n, q.a / q.n) < 9); if (c) { c.r += d[p]; c.g += d[p + 1]; c.b += d[p + 2]; c.a += d[p + 3]; c.n++; } else if (C.length < 60) C.push({ r: d[p], g: d[p + 1], b: d[p + 2], a: d[p + 3], n: 1 }); }
  const all = C.reduce((s, c) => s + c.n, 0), L = C.filter((c) => c.n > all * 0.025).map((c) => [c.r / c.n, c.g / c.n, c.b / c.n, c.a / c.n]), t = tol * 0.7 + 1, M = flood(new Uint8Array(w * h), w, h, B, (i) => L.some((c) => far(d, i * 4, ...c) <= t)); for (let i = 0; i < M.length; i++) M[i] = 1 - M[i];
  // the background also shows between hairs and fingers, where the border does not reach it: only near the edge, and only when it is really the same colour
  const E = distance(M, w, h), near = Math.max(8, Math.max(w, h) / 25); for (let i = 0; i < M.length; i++) if (M[i] && E[i] < near && L.some((c) => far(d, i * 4, ...c) <= t * 0.6)) M[i] = 0; return specks(M, w, h, 6);
}
/** takes away spots and fills holes smaller than `least` pixels */
export function specks(M, w, h, least) {
  const seen = new Uint8Array(M.length), S = []; for (let s = 0; s < M.length; s++) { if (seen[s]) continue; const v = M[s], L = [s]; seen[s] = 1; S.push(s); while (S.length) { const p = S.pop(), x = p % w; for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < M.length && !seen[q] && M[q] === v) { seen[q] = 1; S.push(q); if (L.length <= least) L.push(q); } } if (L.length <= least) for (const p of L) M[p] = 1 - v; } return M;
}
/** how far every pixel is from the edge of the selection, in pixels: above 0 inside, below 0 outside */
export function distance(M, w, h) {
  const D = new Float32Array(w * h), A = 1, B = Math.SQRT2, big = 1e6; for (let i = 0; i < D.length; i++) { const x = i % w; D[i] = (x > 0 && M[i - 1] !== M[i]) || (x < w - 1 && M[i + 1] !== M[i]) || (i >= w && M[i - w] !== M[i]) || (i < D.length - w && M[i + w] !== M[i]) ? 0.5 : big; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; let v = D[i]; if (x) v = Math.min(v, D[i - 1] + A); if (y) { v = Math.min(v, D[i - w] + A); if (x) v = Math.min(v, D[i - w - 1] + B); if (x < w - 1) v = Math.min(v, D[i - w + 1] + B); } D[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; let v = D[i]; if (x < w - 1) v = Math.min(v, D[i + 1] + A); if (y < h - 1) { v = Math.min(v, D[i + w] + A); if (x < w - 1) v = Math.min(v, D[i + w + 1] + B); if (x) v = Math.min(v, D[i + w - 1] + B); } D[i] = v; }
  for (let i = 0; i < D.length; i++) if (!M[i]) D[i] = -D[i]; return D;
}
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a || 1e-6))); return t * t * (3 - 2 * t); };
/** a grid of averages, read between its cells: put(x, y, values) then done() then get(x, y, out) → is there anything near */
function grid(w, h, s, k) { const W = Math.ceil(w / s) + 1, H = Math.ceil(h / s) + 1; let G = new Float64Array(W * H * (k + 1)); const n = k + 1; return {
  put(x, y, v) { const c = (Math.floor(y / s) * W + Math.floor(x / s)) * n; for (let i = 0; i < k; i++) G[c + i] += v[i]; G[c + k]++; },
  spread(times) { for (let t = 0; t < times; t++) for (const o of [1, W]) { const Q = new Float64Array(G.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = y * W + x, a = o === 1 ? x > 0 : y > 0, b = o === 1 ? x < W - 1 : y < H - 1; for (let i = 0; i < n; i++) Q[c * n + i] = G[c * n + i] + (a ? G[(c - o) * n + i] : 0) * 0.7 + (b ? G[(c + o) * n + i] : 0) * 0.7; } G = Q; } },
  get(x, y, out) { const X = Math.max(0, x / s - 0.5), Y = Math.max(0, y / s - 0.5), x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0; out.fill(0); let sum = 0; for (const [i, j, q] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) { if (x0 + i >= W || y0 + j >= H) continue; const c = ((y0 + j) * W + x0 + i) * n; sum += G[c + k] * q; for (let m = 0; m < k; m++) out[m] += G[c + m] * q; } if (sum < 1e-9) return false; for (let m = 0; m < k; m++) out[m] /= sum; return true; } }; }
export const EDGE = { edge: 'mixed', shift: 0, width: 0, soft: 3, bias: 50, clean: true };
/** the selection as see-through values. o = EDGE: edge 'hard' (a pixel stays or goes, nothing between) | 'soft' (`soft` pixels of fade) | 'mixed' (looks at the picture: sharp outlines stay sharp, hair and blur fade),
 *  shift = the edge goes out (+) or in (−), width = how far around the edge 'mixed' looks (0 = by itself), bias = 0 rather hard … 100 rather soft, clean = takes the colour of the background off the edge
 *  → { a: Uint8Array, rgb: Uint8ClampedArray like d with the edge cleaned, or null } */
export function matte(d, w, h, M, o = {}) {
  o = { ...EDGE, ...o }; const N = w * h, out = new Uint8Array(N), D = distance(M, w, h), sh = o.shift, R = Math.max(2, o.width || Math.max(9, Math.min(40, Math.round(Math.max(w, h) / 90))));
  if (o.edge === 'hard') { for (let i = 0; i < N; i++) out[i] = D[i] + sh > 0 ? 255 : 0; for (let i = 0; i < N; i++) if (d[i * 4 + 3] < 255) out[i] = out[i] * d[i * 4 + 3] / 255; return { a: out, rgb: null }; }
  // the colours that surely stay and surely go, near every place of the edge
  const s = Math.max(2, Math.round(R / 2)), F = grid(w, h, s, 3), G = grid(w, h, s, 3), near = R * 5, v = [0, 0, 0], f = [0, 0, 0], b = [0, 0, 0]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, t = D[i] + sh; if (d[i * 4 + 3] < 8 && t > 0) continue; if (Math.abs(t) > near || Math.abs(t) < (o.edge === 'soft' ? Math.max(1.5, o.soft * 0.5) : R * 0.8)) continue; v[0] = d[i * 4]; v[1] = d[i * 4 + 1]; v[2] = d[i * 4 + 2]; (t > 0 ? F : G).put(x, y, v); } F.spread(5); G.spread(5);
  const al = new Float32Array(N), rgb = o.clean ? new Uint8ClampedArray(d) : null; if (o.edge === 'soft') { const r = Math.max(0.5, o.soft); for (let i = 0; i < N; i++) al[i] = smooth(-r / 2, r / 2, D[i] + sh); }
  else {
    const T = grid(w, h, Math.max(3, Math.round(R * 0.8)), 1), E = grid(w, h, Math.max(3, Math.round(R * 0.8)), 1), sure = new Float32Array(N); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, t = D[i] + sh, u = Math.abs(t); if (u >= R) { al[i] = t > 0 ? 1 : 0; continue; } const m = t > 0 ? 1 : 0; let q = m, c = 0; if (F.get(x, y, f) && G.get(x, y, b)) { const p = i * 4, X = f[0] - b[0], Y = f[1] - b[1], Z = f[2] - b[2], L = X * X + Y * Y + Z * Z; c = smooth(18, 55, Math.sqrt(L)); if (L > 1) q = Math.max(0, Math.min(1, ((d[p] - b[0]) * X + (d[p + 1] - b[1]) * Y + (d[p + 2] - b[2]) * Z) / L)); q = smooth(0.08, 0.92, q); } const deep = smooth(0.55, 1, u / R); q = q * c + smooth(-0.8, 0.8, t) * (1 - c); al[i] = q * (1 - deep) + m * deep; sure[i] = c; }
    // how thick the change is around here: about a pixel for an outline, many for hair, fur, glass and blur
    const one = [1], nil = [0]; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (Math.abs(D[i] + sh) >= R) continue; T.put(x, y, al[i] > 0.12 && al[i] < 0.88 ? one : nil); E.put(x, y, Math.abs(D[i] + sh) <= 1 ? one : nil); } T.spread(1); E.spread(1); const t0 = 3.4 - o.bias * 0.05, g = [0], e = [0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, u = Math.abs(D[i] + sh); if (u >= R) continue; let fade = 0; if (T.get(x, y, g) && E.get(x, y, e)) { const thick = 2 * g[0] / Math.max(0.02, e[0]); fade = o.bias >= 100 ? 1 : o.bias <= 0 ? 0 : smooth(t0, t0 + 2.2, thick); } const sharp = u > 2.2 ? (D[i] + sh > 0 ? 1 : 0) : Math.max(0, Math.min(1, (al[i] - 0.5) * 2.2 + 0.5)); al[i] = al[i] * fade + sharp * (1 - fade); }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, a = al[i]; out[i] = Math.round(a * d[i * 4 + 3]); if (rgb && a > 0.004 && a < 0.996) { const p = i * 4; if (!G.get(x, y, b)) continue; const has = F.get(x, y, f), k = Math.max(a, 0.12); for (let c = 0; c < 3; c++) { const pure = (d[p + c] - (1 - a) * b[c]) / k, q = Math.max(0, Math.min(255, pure)); rgb[p + c] = has ? q * a + (0.5 * q + 0.5 * f[c]) * (1 - a) : q; } } }
  return { a: out, rgb };
}
/** a round brush into a selection: v = 1 stays, 0 goes, along a line */
export function dab(M, w, h, x0, y0, x1, y1, r, v) { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, r / 3))); for (let k = 0; k <= n; k++) { const cx = x0 + (x1 - x0) * k / n, cy = y0 + (y1 - y0) * k / n; for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, cy + r); y++) { const q = r * r - (y + 0.5 - cy) ** 2; if (q < 0) continue; const s = Math.sqrt(q); for (let x = Math.max(0, Math.ceil(cx - s - 0.5)); x <= Math.min(w - 1, cx + s - 0.5); x++) M[y * w + x] = v; } } }
/** a brush that follows the picture: inside its circle only what looks like the middle and touches it. put(i) for every pixel it takes */
export function smart(d, w, h, x, y, r, tol, put) {
  const cx = Math.max(0, Math.min(w - 1, Math.floor(x))), cy = Math.max(0, Math.min(h - 1, Math.floor(y))), x0 = Math.max(0, Math.floor(x - r)), y0 = Math.max(0, Math.floor(y - r)), x1 = Math.min(w - 1, Math.ceil(x + r)), y1 = Math.min(h - 1, Math.ceil(y + r)), W = x1 - x0 + 1, H = y1 - y0 + 1; if (W < 1 || H < 1) return; const p = (cy * w + cx) * 4, seen = new Uint8Array(W * H), S = [(cy - y0) * W + cx - x0], t = tol * 0.7 + 1, core = (r * 0.3) ** 2; seen[S[0]] = 1;
  while (S.length) { const q = S.pop(), a = q % W, b = (q - a) / W, X = a + x0, Y = b + y0; put(Y * w + X); for (const [u, v] of [[a - 1, b], [a + 1, b], [a, b - 1], [a, b + 1]]) { if (u < 0 || v < 0 || u >= W || v >= H) continue; const k = v * W + u; if (seen[k]) continue; const e = (u + x0 + 0.5 - x) ** 2 + (v + y0 + 0.5 - y) ** 2; if (e > r * r) continue; if (e > core && far(d, ((v + y0) * w + u + x0) * 4, d[p], d[p + 1], d[p + 2], d[p + 3]) > t) continue; seen[k] = 1; S.push(k); } }
}
/** puts a selection in order → how many pixels changed. what = 'holes' (closed ones are filled) | 'main' (only the largest piece stays) | 'specks' | 'smooth' | 'grow' | 'shrink' */
export function tidy(M, w, h, what) {
  const was = M.slice(), N = M.length; if (what === 'specks') specks(M, w, h, Math.max(30, N / 1500));
  else if (what === 'holes' || what === 'main') { const v = what === 'main' ? 1 : 0, id = new Int32Array(N), size = [0], rim = [false], S = []; for (let s = 0; s < N; s++) { if (M[s] !== v || id[s]) continue; const k = size.length; size.push(0); rim.push(false); id[s] = k; S.push(s); while (S.length) { const p = S.pop(), x = p % w; size[k]++; if (!x || x === w - 1 || p < w || p >= N - w) rim[k] = true; for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < N && M[q] === v && !id[q]) { id[q] = k; S.push(q); } } } if (v) { let b = 0; for (let k = 1; k < size.length; k++) if (size[k] > (size[b] || 0)) b = k; for (let i = 0; i < N; i++) if (id[i] && id[i] !== b) M[i] = 0; } else for (let i = 0; i < N; i++) if (id[i] && !rim[id[i]]) M[i] = 1; }
  else if (what === 'grow' || what === 'shrink') { const D = distance(M, w, h), t = what === 'grow' ? -1.2 : 1.2; for (let i = 0; i < N; i++) M[i] = D[i] > t ? 1 : 0; }
  else if (what === 'smooth') { const r = Math.max(2, Math.round(Math.max(w, h) / 500)), sum = new Int32Array((w + 1) * (h + 1)); for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += was[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + s; } } for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1), c = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]; M[y * w + x] = c * 2 > (x1 - x0) * (y1 - y0) ? 1 : 0; } }
  let n = 0; for (let i = 0; i < N; i++) if (M[i] !== was[i]) n++; return n;
}
