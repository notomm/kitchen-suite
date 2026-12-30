// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Lines and shapes painted with a brush. Ladle and the tablet both use it, so what the tablet shows is what the painting gets.
export const KINDS = { line: 'slash', arrow: 'arrow-up-right', rect: 'square', round: 'squircle', ellipse: 'circle', triangle: 'triangle', polygon: 'pentagon', star: 'star', sparkle: 'sparkle' };
export const START = { kind: 'line', filled: false, equal: false, n: 5 };
export const open = (kind) => kind === 'line' || kind === 'arrow';
/** from corner a to corner b → the lines to paint. equal: as wide as high, and lines in steps of 15°; centre: a is the middle */
export function outline({ kind, n = 5 }, a, b, { equal = false, centre = false } = {}) {
  let dx = b[0] - a[0], dy = b[1] - a[1]; if (equal) { if (open(kind)) { const w = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * Math.PI / 12, d = dx * Math.cos(w) + dy * Math.sin(w); dx = d * Math.cos(w); dy = d * Math.sin(w); } else { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = m * (Math.sign(dx) || 1); dy = m * (Math.sign(dy) || 1) * (kind === 'triangle' ? Math.sqrt(3) / 2 : 1); } }
  const p = centre ? [a[0] - dx, a[1] - dy] : a, q = [a[0] + dx, a[1] + dy]; if (kind === 'line') return [[p, q]]; if (kind === 'arrow') { const d = Math.hypot(q[0] - p[0], q[1] - p[1]), w = Math.atan2(q[1] - p[1], q[0] - p[0]), h = d * 0.25, s = (o) => [q[0] - h * Math.cos(w + o), q[1] - h * Math.sin(w + o)]; return [[p, q], [s(0.55), q, s(-0.55)]]; }
  const x0 = Math.min(p[0], q[0]), y0 = Math.min(p[1], q[1]), w = Math.abs(q[0] - p[0]), h = Math.abs(q[1] - p[1]), cx = x0 + w / 2, cy = y0 + h / 2, ring = (L) => [[...L, L[0]]], up = dy < 0 && kind === 'triangle' ? -1 : 1;
  if (kind === 'sparkle') { const T = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], L = []; T.forEach(([u, v], i) => { const [s, t] = T[(i + 1) % 4], c = (k, m) => k + (0.5 - k) * 0.8 * m; for (let j = 0; j < 24; j++) { const z = j / 24, o = 1 - z, f = (a, b) => o * o * o * a + 3 * o * o * z * c(a, 1) + 3 * o * z * z * c(b, 1) + z * z * z * b; L.push([x0 + w * f(u, s), y0 + h * f(v, t)]); } }); return ring(L); }
  if (kind === 'rect') return ring([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]); if (kind === 'triangle') return ring([[cx, up > 0 ? y0 : y0 + h], [x0 + w, up > 0 ? y0 + h : y0], [x0, up > 0 ? y0 + h : y0]]);
  if (kind === 'ellipse') { const k = Math.max(48, Math.min(360, Math.round((w + h) / 3))); return ring(Array.from({ length: k }, (_, i) => { const t = i / k * 2 * Math.PI; return [cx + w / 2 * Math.cos(t), cy + h / 2 * Math.sin(t)]; })); }
  if (kind === 'round') { const r = Math.min(w, h) * 0.22, L = []; [[x0 + w - r, y0 + r, -90], [x0 + w - r, y0 + h - r, 0], [x0 + r, y0 + h - r, 90], [x0 + r, y0 + r, 180]].forEach(([u, v, s]) => { for (let i = 0; i <= 16; i++) { const t = (s + i / 16 * 90) * Math.PI / 180; L.push([u + r * Math.cos(t), v + r * Math.sin(t)]); } }); return ring(L); }
  // polygon and star: turned around the middle, then fitted to the box
  const k = Math.max(3, Math.min(12, Math.round(n))), m = kind === 'star' ? 2 * k : k, P = Array.from({ length: m }, (_, i) => { const t = -Math.PI / 2 + i / m * 2 * Math.PI, r = kind === 'star' && i % 2 ? 0.45 : 1; return [r * Math.cos(t), r * Math.sin(t)]; }), X = P.map((v) => v[0]), Y = P.map((v) => v[1]), ax = Math.min(...X), ay = Math.min(...Y), bw = Math.max(...X) - ax, bh = Math.max(...Y) - ay;
  return ring(P.map(([u, v]) => [x0 + (u - ax) / bw * w, y0 + (v - ay) / bh * h]));
}
/** paints it on an open stroke, in place of what the stroke had */
export function paintShape(s, shape, a, b, o = {}) {
  s.restart(); if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) return s.show(); const L = outline(shape, a, b, o), flat = shape.filled && !open(shape.kind); Object.assign(s.b, { smooth: 0, steady: 0, speed: false, feel: 0, ...(shape.kind === 'line' ? {} : { taperIn: 0, taperOut: 0 }) });
  if (flat) s.area(L[0]); else for (const P of L) { s.lift(); for (const [x, y] of P) s.add(x, y, 1); } s.show();
}
