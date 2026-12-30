// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Object ▸ Add movement…: ready-made ways to come in, go out and keep moving, shown on small previews.
import { $, $$, esc, toast } from './ui.js';
import { P, piece, topSelected, rest, checkpoint, changed, emit, on, uniqueName } from './core/doc.js';
import { newAnimation, evalTrack } from './core/anim.js';
import { MOVES, LENGTH, movement, addMovement } from './core/presets.js';
import { T } from './text.js';
let last = { mode: 'both', id: 'pop' };
const MODES = ['both', 'in', 'out', 'loop', 'once'], kindOf = (m) => (m === 'both' || m === 'out' ? 'in' : m);
/** o = { mode, id, time, back, gap, move, order }: writes the keys. Returns the animation to look at */
export function addMoves(nodes, o) {
  const p = piece(), ani = (name, loop) => { let a = p.anims.find((x) => x.name === name); if (!a) { const spare = p.anims.length === 1 && !p.anims[0].tracks.length ? p.anims[0] : null; a = spare || newAnimation(name); a.name = name; if (!spare) p.anims.push(a); } if (!a.tracks.length) a.length = 0.05; if (loop) a.loop = 'linear'; return a; };
  const L = o.order === 'back' ? [...nodes].reverse() : o.order === 'left' ? [...nodes].sort((a, b) => a.x - b.x) : o.order === 'top' ? [...nodes].sort((a, b) => a.y - b.y) : nodes, put = (a, out, time) => L.forEach((n, i) => addMovement(a, n.id, movement(o.id, (q) => rest(n, q), { out, at: i * o.gap, time, move: o.move })));
  let first = null; if (o.mode === 'both' || o.mode === 'in') { first = ani('in'); put(first, false, o.time); p.open ||= first.id; } if (o.mode === 'both' || o.mode === 'out') { const a = ani('out'); put(a, true, o.mode === 'both' ? o.back : o.time); first ||= a; }
  if (o.mode === 'loop') { first = ani('idle', true); L.forEach((n) => addMovement(first, n.id, movement(o.id, (q) => rest(n, q), { time: o.time, move: o.move }))); p.idle ||= first.id; } if (o.mode === 'once') { first = ani(uniqueName(o.id, new Set(p.anims.filter((a) => a.tracks.length).map((a) => a.name)))); put(first, false, o.time); } return first;
}
/** the Movements panel: a click puts the movement on the selected layers */
export const movesPanel = (host, then) => movesDialog(then, host);
export function movesDialog(then, host = null) {
  let nodes = topSelected(); if (!nodes.length && !host) return toast(T('mv.select'), 'warn'); const m = host || $('#askModal'); let mode = last.mode, id = last.id, raf = 0; const t0 = performance.now(), num = (k, v, step, tip) => `<label title="${esc(T(tip))}">${esc(T('mv.' + k))}<input type="number" data-v="${k}" value="${v}" step="${step}" min="0"></label>`;
  const draw = () => {
    const list = Object.keys(MOVES).filter((k) => MOVES[k].kind === kindOf(mode)); if (!list.includes(id)) id = list[0]; const L = LENGTH[mode === 'both' ? 'in' : mode];
    m.innerHTML = `<div class="${host ? 'mvp' : 'mini mv'}" data-doc="movements">${host ? `<div class="hint">${esc(nodes.length ? T('mv.click', { n: nodes.length }) : T('mv.select'))}</div>` : `<b>${esc(T('mv.title', { n: nodes.length }))}</b>`}<div class="seg wide">${MODES.map((k) => `<button data-m="${k}" class="${k === mode ? 'on' : ''}">${esc(T('mv.' + k))}</button>`).join('')}</div><div class="mvg">${list.map((k) => `<button data-id="${k}" class="${k === id ? 'on' : ''}"><canvas width="120" height="76"></canvas>${esc(T('mv.i.' + k))}</button>`).join('')}</div>
      <div class="mvo">${num('time', L, 0.05, 'mv.time_tip')}${mode === 'both' ? num('back', LENGTH.out, 0.05, 'mv.back_tip') : ''}${mode === 'loop' ? '' : num('gap', nodes.length > 1 ? 0.06 : 0, 0.01, 'mv.gap_tip')}${num('move', mode === 'loop' ? 60 : 80, 5, 'mv.move_tip')}${nodes.length > 1 && mode !== 'loop' ? `<label>${esc(T('mv.order'))}<select data-v="order">${['front', 'back', 'left', 'top'].map((k) => `<option value="${k}">${esc(T('mv.o.' + k))}</option>`).join('')}</select></label>` : ''}</div><div class="muted">${esc(T('mv.hint.' + mode))}</div>${host ? '' : `<div class="row end"><button data-x>${esc(T('b.cancel'))}</button><button class="primary" data-ok>${esc(T('mv.add'))}</button></div>`}</div>`;
    $$('[data-m]', m).forEach((b) => { b.onclick = () => { mode = b.dataset.m; draw(); }; }); $$('[data-id]', m).forEach((b) => { b.onclick = () => { id = b.dataset.id; $$('[data-id]', m).forEach((q) => q.classList.toggle('on', q === b)); if (host) ok(); }; b.ondblclick = host ? null : ok; if (host) b.disabled = !nodes.length; }); if (host) return paint(); $('[data-x]', m).onclick = close; $('[data-ok]', m).onclick = ok; m.onkeydown = (e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter') { e.preventDefault(); ok(); } }; $('[data-ok]', m).focus();
  };
  const get = (k, d = 0) => { const i = $(`[data-v="${k}"]`, m); return i ? (i.type === 'number' ? Math.max(0, +i.value || 0) : i.value) : d; };
  const close = () => { cancelAnimationFrame(raf); m.classList.remove('open'); m.innerHTML = ''; m.onkeydown = null; };
  const ok = () => { const o = { mode, id, time: Math.max(0.05, get('time', 0.4)), back: Math.max(0.05, get('back', 0.25)), gap: get('gap'), move: get('move', 80), order: get('order', 'front') }; last = { mode, id }; nodes = topSelected(); if (!nodes.length) return toast(T('mv.select'), 'warn'); if (!host) close(); checkpoint(); const a = addMoves(nodes, o); P.anim = a.id; P.keys = []; P.time = 0; changed(); emit('time'); then?.(); };
  const REST = { position: [60, 38], scale: [1, 1], rotation: [0], opacity: [1] }, tick = () => { raf = requestAnimationFrame(tick); if (!host || m.matches(':hover')) paint(); }, paint = () => { const col = getComputedStyle(document.documentElement).getPropertyValue('--acc'), s = host && !m.matches(':hover') ? 0.17 : (performance.now() - t0) / 1000;
    for (const b of $$('[data-id]', m)) { const k = b.dataset.id, kind = MOVES[k].kind, len = Math.max(0.1, get('time', 0.4)), cyc = kind === 'loop' ? len : len + 0.7, back = mode === 'both' ? Math.max(0.1, get('back', 0.25)) + 0.35 : 0, t = s % (cyc + back), out = mode === 'out' || (mode === 'both' && t > cyc), x = $('canvas', b).getContext('2d'), v = { ...REST }; for (const { prop, keys } of movement(k, (q) => REST[q], { out, time: out && mode === 'both' ? back - 0.35 : len, move: 34 })) v[prop] = evalTrack({ keys }, out && mode === 'both' ? t - cyc : t); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, 120, 76); x.globalAlpha = Math.max(0, Math.min(1, v.opacity[0])); x.translate(...v.position); x.rotate(v.rotation[0]); x.scale(...v.scale); x.fillStyle = col; x.beginPath(); x.roundRect(-24, -14, 48, 28, 7); x.fill(); } };
  if (host) { let was = ''; const again = () => { nodes = topSelected(); const k = nodes.map((n) => n.id).join(); if (k !== was) { was = k; draw(); } }; on('select change open', again); draw(); return tick(); }
  m.classList.add('open'); draw(); tick();
}
