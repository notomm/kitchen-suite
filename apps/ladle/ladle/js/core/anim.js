// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Ladle's animation data (no DOM). An animation = { id, name, length, loop: 'none'|'linear'|'pingpong', step, tracks: [] }.
// A track = { id, node, prop, keys: [{ t, v: [numbers], e }] }; e = how the value travels to the NEXT key:
//   [x1, y1, x2, y2] = a cubic-bezier curve (CSS / After Effects style), or 'hold'.
// Exported 1:1 as Godot Bezier tracks (one per number): handles() gives Godot's in/out handles for a segment.
export const PROPS = {
  position: { n: 2, sub: ['position:x', 'position:y'] }, scale: { n: 2, sub: ['scale:x', 'scale:y'] }, rotation: { n: 1, sub: ['rotation'] },
  opacity: { n: 1, sub: ['modulate:a'] }, tint: { n: 3, sub: ['modulate:r', 'modulate:g', 'modulate:b'] },
};
export const LINEAR = [1 / 3, 1 / 3, 2 / 3, 2 / 3];
export const EASES = { linear: LINEAR, ease: [0.33, 0, 0.67, 1], in: [0.55, 0, 1, 0.45], out: [0, 0.55, 0.45, 1], in_out: [0.85, 0, 0.15, 1], back: [0.34, 1.56, 0.64, 1], anticipate: [0.36, 0, 0.66, -0.56], hold: 'hold' };
let uid = 0;
export const newId = (p = 'n') => p + Date.now().toString(36).slice(-6) + (uid++).toString(36);
export const newAnimation = (name) => ({ id: newId('a'), name, length: 1, loop: 'none', step: 1 / 60, tracks: [] });

export const findKey = (tr, t) => tr.keys.findIndex((k) => Math.abs(k.t - t) < 1e-4);
export function setKey(tr, t, v, e) {
  t = Math.max(0, +t.toFixed(5)); const i = findKey(tr, t); if (i >= 0) { tr.keys[i].v = v; if (e) tr.keys[i].e = e; return tr.keys[i]; }
  const k = { t, v, e: e || [...EASES.ease] }; tr.keys.push(k); tr.keys.sort((a, b) => a.t - b.t); return k;
}
/** Godot's handles for the number c between keys a and b: out = [dt, dv] of a, in = [dt, dv] of b */
export function handles(a, b, c) {
  if (a.e === 'hold') return { out: [0, 0], in: [0, 0] };
  const dt = b.t - a.t, dv = b.v[c] - a.v[c], [x1, y1, x2, y2] = a.e;
  return { out: [x1 * dt, y1 * dv], in: [(x2 - 1) * dt, (y2 - 1) * dv] };
}
const bz = (p1, p2, s) => { const u = 1 - s; return 3 * u * u * s * p1 + 3 * u * s * s * p2 + s * s * s; };
/** the eased progress (0…1, may overshoot) at x = 0…1 */
export function easeAt(e, x) {
  if (e === 'hold') return x >= 1 ? 1 : 0; if (x <= 0) return 0; if (x >= 1) return 1;
  let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const s = (lo + hi) / 2; if (bz(e[0], e[2], s) < x) lo = s; else hi = s; }
  return bz(e[1], e[3], (lo + hi) / 2);
}
export function evalTrack(tr, t) {
  const K = tr.keys, n = K.length; if (!n) return null; if (t <= K[0].t) return K[0].v; if (t >= K[n - 1].t) return K[n - 1].v;
  let i = 0; while (K[i + 1].t <= t) i++;
  const a = K[i], b = K[i + 1], w = easeAt(a.e, (t - a.t) / (b.t - a.t)); return a.v.map((v, c) => v + (b.v[c] - v) * w);
}
/** the animation time after playing for `s` seconds */
export function loopTime(an, s) {
  const L = Math.max(1e-6, an.length); if (an.loop === 'linear') return s % L;
  if (an.loop === 'pingpong') { const m = s % (2 * L); return m > L ? 2 * L - m : m; } return Math.min(s, L);
}
