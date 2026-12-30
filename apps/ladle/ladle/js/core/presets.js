// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Ready-made movements (no DOM): how a piece comes in, goes out, or keeps moving. They become ordinary keys.
import { newId, EASES } from './anim.js';
const OUT = [0.16, 1, 0.3, 1], BACK = EASES.back, SOFT = EASES.ease, S = 'scale', M = 'position', O = 'opacity', R = 'rotation';
// in: value at the start = rest changed by `from`; keys [k (0…1), change, ease]. Changes: scale and opacity multiply, position (px, times `move`) and rotation (radians) add.
const enter = (parts, e = OUT) => ({ kind: 'in', parts: parts.map(([p, from, x = e, until = 1]) => [p, [[0, from, x], [until, null, SOFT]]]) });
const FADE = [O, 0, OUT, 0.6];
export const MOVES = {
  pop: enter([[S, [0, 0], BACK], [O, 0, OUT, 0.35]]), fade: enter([[O, 0, SOFT]]), grow: enter([[S, [0.8, 0.8]], FADE]), shrink: enter([[S, [1.25, 1.25]], FADE]),
  up: enter([[M, [0, 1]], FADE]), down: enter([[M, [0, -1]], FADE]), left: enter([[M, [1, 0]], FADE]), right: enter([[M, [-1, 0]], FADE]),
  drop: { kind: 'in', parts: [[M, [[0, [0, -2], [0.5, 0, 0.9, 0.6]], [0.45, null, [0.1, 0.5, 0.4, 1]], [0.65, [0, -0.35], [0.6, 0, 0.9, 0.5]], [0.82, null, [0.1, 0.5, 0.4, 1]], [0.91, [0, -0.08], [0.6, 0, 0.9, 0.5]], [1, null, SOFT]]], [O, [[0, 0, OUT], [0.25, null, SOFT]]]] },
  stretch: enter([[S, [0, 1], BACK], [O, 0, OUT, 0.2]]), unfold: enter([[S, [1, 0], OUT], [O, 0, OUT, 0.2]]), spin: enter([[R, -Math.PI, OUT], [S, [0, 0], OUT], [O, 0, OUT, 0.4]]), swing: { kind: 'in', parts: [[R, [[0, -0.6, SOFT], [0.35, 0.25, SOFT], [0.65, -0.1, SOFT], [1, null, SOFT]]], [O, [[0, 0, OUT], [0.3, null, SOFT]]]] },
  pulse: { kind: 'loop', parts: [[S, [[0, null, SOFT], [0.5, [1.06, 1.06], SOFT], [1, null, SOFT]]]] }, float: { kind: 'loop', parts: [[M, [[0, null, SOFT], [0.5, [0, -0.15], SOFT], [1, null, SOFT]]]] }, blink: { kind: 'loop', parts: [[O, [[0, null, SOFT], [0.5, 0.25, SOFT], [1, null, SOFT]]]] }, sway: { kind: 'loop', parts: [[R, [[0, null, SOFT], [0.25, 0.06, SOFT], [0.75, -0.06, SOFT], [1, null, SOFT]]]] }, turn: { kind: 'loop', parts: [[R, [[0, null, EASES.linear], [1, 2 * Math.PI, SOFT]]]] },
  shake: { kind: 'once', parts: [[M, [[0, null, SOFT], [0.15, [-0.25, 0], SOFT], [0.35, [0.22, 0], SOFT], [0.55, [-0.15, 0], SOFT], [0.75, [0.08, 0], SOFT], [1, null, SOFT]]]] }, bump: { kind: 'once', parts: [[S, [[0, null, OUT], [0.3, [1.2, 1.2], SOFT], [1, null, BACK]]]] }, wobble: { kind: 'once', parts: [[R, [[0, null, SOFT], [0.2, 0.14, SOFT], [0.45, -0.1, SOFT], [0.7, 0.05, SOFT], [1, null, SOFT]]]] }, flash: { kind: 'once', parts: [[O, [[0, null, SOFT], [0.25, 0.2, SOFT], [0.5, null, SOFT], [0.75, 0.2, SOFT], [1, null, SOFT]]]] },
};
export const LENGTH = { in: 0.4, out: 0.25, loop: 2, once: 0.45 };
const flip = (e) => (Array.isArray(e) ? [1 - e[2], 1 - e[3], 1 - e[0], 1 - e[1]].map((v) => +v.toFixed(4)) : e);
/** keys for one layer. rest(prop) = its values; out = the way back (it leaves as it came); at = when it starts → [{ prop, keys }] */
export function movement(id, rest, { out = false, at = 0, time = 0.4, move = 80 } = {}) {
  const change = (prop, c) => { const r = rest(prop); if (c === null) return [...r]; const q = [].concat(c); return r.map((v, i) => +(prop === S || prop === O ? v * q[i] : v + q[i] * (prop === M ? move : 1)).toFixed(5)); };
  return MOVES[id].parts.map(([prop, K]) => { let k = K.map(([t, c, e]) => ({ t, v: change(prop, c), e: structuredClone(e) })); if (out) { k = k.map((q, i) => ({ t: 1 - q.t, v: q.v, e: i ? flip(K[i - 1][2]) : [...SOFT] })).reverse(); } return { prop, keys: k.map((q) => ({ ...q, t: +(at + q.t * time).toFixed(5) })) }; });
}
/** puts keys into an animation: the layer's old keys of the same property are replaced */
export function addMovement(a, node, list) { for (const { prop, keys } of list) { a.tracks = a.tracks.filter((t) => !(t.node === node && t.prop === prop)); a.tracks.push({ id: newId('t'), node, prop, keys }); a.length = Math.max(a.length, +keys.at(-1).t.toFixed(5)); } }
