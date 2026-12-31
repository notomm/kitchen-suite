// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Flip: the selected layers are mirrored around their common middle, with their keys. Nothing is redrawn: the scale changes sign and the turn goes the other way.
import { $$, esc, toast } from './ui.js';
import { ic } from './icons.js';
import { piece, topSelected, world, local, parentWorld, walk, checkpoint, changed } from './core/doc.js';
import { apply, inv, mul, boundsOf, corners } from './core/geom.js';
import { SHAPE, mapPath, setShape, toPath } from './core/outline.js';
import { hasPins } from './core/puppet.js';
import { T } from './text.js';
// Lucide names its icons after the line in the middle: flip-vertical-2 is left to right
const free = () => topSelected().filter((n) => !n.locked);
/** down = top and bottom change places; else left and right */
export function flip(down = false) {
  const L = free(); if (!L.length) return toast(T('flip.need'), 'warn'); const b = boundsOf(L.flatMap((n) => corners(world(n), n.w, n.h))), c = [b.x + b.w / 2, b.y + b.h / 2]; checkpoint();
  for (const n of L) {
    const P = parentWorld(n), I = inv(P), px = n.pivot[0] * n.w, py = n.pivot[1] * n.h, s = P[0] * P[3] - P[1] * P[2] < 0 ? -1 : 1, th = Math.atan2(-P[2], P[3]), k = down ? 1 : 0;
    const place = ([x, y]) => { const q = apply(P, x + px, y + py); q[k] = 2 * c[k] - q[k]; const r = apply(I, ...q); return [+(r[0] - px).toFixed(3), +(r[1] - py).toFixed(3)]; }, turn = ([r]) => [+(-r - 2 * th * s).toFixed(6) || 0], size = (v) => v.map((x, i) => (i === k ? -x : x));
    [n.x, n.y] = place([n.x, n.y]); [n.rot] = turn([n.rot]); [n.sx, n.sy] = size([n.sx, n.sy]);
    for (const a of piece().anims) for (const t of a.tracks) if (t.node === n.id) { const f = { position: place, rotation: turn, scale: size }[t.prop]; if (f) for (const q of t.keys) q.v = f(q.v); }
  } changed();
}
// ---------------------------------------------------------------- apply: the turn and the scale go into the points
const turned = (n) => Math.abs(n.rot) > 1e-6 || Math.abs(n.sx - 1) > 1e-6 || Math.abs(n.sy - 1) > 1e-6, square = (m) => Math.abs(m[0] * m[2] + m[1] * m[3]) < 1e-4 * (Math.hypot(m[0], m[1]) * Math.hypot(m[2], m[3]) || 1), rest = (n) => local(n, null, 0);
/** a shape, or a group with a shape somewhere: a text or a picture has no points to turn */
const canHold = (n) => SHAPE.test(n.type) || (n.type === 'group' && n.children.length > 0);
export const canApply = () => free().some((n) => canHold(n) && turned(n));
const keyed = (id, props) => piece().anims.some((a) => a.tracks.some((t) => t.node === id && t.keys.length && props.includes(t.prop)));
/** why a layer can't: null = it can. m = where it ends up */
function hinder(n, m, top) { if (keyed(n.id, top ? ['rotation', 'scale'] : ['rotation', 'scale', 'position'])) return 'apply.keys'; if (hasPins(n)) return 'apply.pins'; if (!canHold(n) && !square(m)) return 'apply.skew'; for (const c of canHold(n) ? n.children : []) { const r = hinder(c, mul(m, rest(c)), false); if (r) return r; } return null; }
/** n gets the look it has under m, with its own box straight. m = from the layer to the space around it */
function hold(n, m, top) {
  const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), kids = canHold(n) ? n.children.map((c) => [c, mul(m, rest(c))]) : [], back = (x, y) => [1, 0, 0, 1, -x, -y];
  if (SHAPE.test(n.type)) { toPath(n); if (n.style.stroke) n.style.strokeW = +(n.style.strokeW * k).toFixed(3); if (n.shadow) { const [a, b] = [n.shadow.x, n.shadow.y]; n.shadow = { ...n.shadow, x: +(m[0] * a + m[2] * b).toFixed(2), y: +(m[1] * a + m[3] * b).toFixed(2), blur: +(n.shadow.blur * k).toFixed(2) }; } delete n.slice; setShape(n, mapPath(n.path, m), m, top); for (const [c, w] of kids) hold(c, mul(back(n.x, n.y), w), false); return; }
  if (n.type === 'group') { for (const [c, w] of kids) hold(c, w, false); const b = boundsOf(n.children.flatMap((c) => corners(rest(c), c.w, c.h))), dx = b.x - n.x, dy = b.y - n.y; for (const c of n.children) { c.x = +(c.x - b.x).toFixed(3); c.y = +(c.y - b.y).toFixed(3); } Object.assign(n, { x: b.x, y: b.y, w: Math.max(1, b.w), h: Math.max(1, b.h), rot: 0, sx: 1, sy: 1 }); if (top) for (const a of piece().anims) for (const t of a.tracks) if (t.node === n.id && t.prop === 'position') for (const q of t.keys) q.v = [q.v[0] + dx, q.v[1] + dy]; return; }
  const sx = Math.hypot(m[0], m[1]) || 1, px = n.pivot[0] * n.w, py = n.pivot[1] * n.h, p = apply(m, px, py); Object.assign(n, { rot: Math.atan2(m[1], m[0]), sx, sy: (m[0] * m[3] - m[1] * m[2]) / sx, x: p[0] - px, y: p[1] - py });
}
export function applyTurn() {
  const L = free().filter((n) => canHold(n) && turned(n)); if (!L.length) return toast(T(free().some((n) => turned(n)) ? 'apply.shape' : 'apply.need'), 'warn'); const why = new Set(), ok = L.filter((n) => { const r = hinder(n, rest(n), true); if (r) why.add(r); return !r; }); if (ok.length) { checkpoint(); for (const n of ok) hold(n, rest(n), true); changed(); } for (const r of why) toast(T(r), 'warn');
}
export const applyItem = () => [T('apply.do'), applyTurn, '', !canApply(), false, 'square-check'];
export const flipItems = () => [[T('flip.h'), () => flip(), 'Shift+H', !free().length, false, 'flip-vertical-2'], [T('flip.v'), () => flip(true), 'Shift+V', !free().length, false, 'flip-horizontal-2']];
export const flipHtml = () => [['0', 'flip.h', 'flip-vertical-2', 'H'], ['1', 'flip.v', 'flip-horizontal-2', 'V']].map(([v, t, i, k]) => `<button class="icb" data-flip="${v}" data-doc="flip" title="${esc(T(t))} (Shift+${k})">${ic(i, 15)}</button>`).join('') + (canApply() ? `<button class="icb" data-apply data-doc="apply-rotation" title="${esc(T('apply.do'))}">${ic('square-check', 15)}</button>` : '');
export const wireFlip = (el) => { const a = $$('[data-apply]', el)[0]; if (a) a.onclick = applyTurn; $$('[data-flip]', el).forEach((b) => { b.onclick = () => flip(b.dataset.flip === '1'); }); };
