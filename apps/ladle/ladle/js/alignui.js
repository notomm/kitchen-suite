// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Align panel: lining layers up with each other, with the first one picked or with the artboard, and spreading them evenly.
import { $, $$, esc, SET, setSetting } from './ui.js';
import { ic } from './icons.js';
import { P, piece, on, topSelected, nodeBounds, parentWorld, value, setValue, checkpoint, changed } from './core/doc.js';
import { boundsOf, apply, inv } from './core/geom.js';
import { T } from './text.js';
export const LINE = [['l', 'align-start-vertical'], ['c', 'align-center-vertical'], ['r', 'align-end-vertical'], ['t', 'align-start-horizontal'], ['m', 'align-center-horizontal'], ['b', 'align-end-horizontal']];
export const SPREAD = [['dl', 'align-horizontal-distribute-start'], ['dh', 'align-horizontal-distribute-center'], ['dr', 'align-horizontal-distribute-end'], ['dt', 'align-vertical-distribute-start'], ['dv', 'align-vertical-distribute-center'], ['db', 'align-vertical-distribute-end']], SPACE = [['sh', 'align-horizontal-space-between'], ['sv', 'align-vertical-space-between']];
const top = () => topSelected().filter((n) => !n.locked), opts = () => ({ to: 'sel', gap: '', ...(SET.align || {}) });
export const can = (kind, L = top()) => L.length >= (/^s/.test(kind) ? (opts().gap === '' ? 3 : 2) : /^d/.test(kind) ? 3 : 1);
const shift = (n, dx, dy) => { if (Math.abs(dx) + Math.abs(dy) < 1e-6) return; const m = inv(parentWorld(n)), a = apply(m, 0, 0), b = apply(m, dx, dy), [x, y] = value(n, 'position'); setValue(n, 'position', [x + b[0] - a[0], y + b[1] - a[1]].map((v) => +v.toFixed(3))); };
/** kind = one of the lists above. to = 'sel' the box around all, 'first' the layer picked first, 'board' the artboard. One layer alone always goes by the artboard */
export function align(kind, to = opts().to, gap = opts().gap) {
  const L = top(), p = piece(); if (!L.length || !can(kind, L)) return; const B = new Map(L.map((n) => [n, nodeBounds(n)])), board = { x: 0, y: 0, w: p.w, h: p.h }, key = L.find((n) => n.id === P.sel[0]) || L[0], all = L.length < 2 || to === 'board' ? board : to === 'first' ? B.get(key) : boundsOf([...B.values()].flatMap((b) => [[b.x, b.y], [b.x + b.w, b.y + b.h]]));
  checkpoint(); if (/^[ds]/.test(kind)) {
    const down = /^(dt|dv|db|sv)$/.test(kind), a = down ? 'y' : 'x', s = down ? 'h' : 'w', go = (n, d) => shift(n, down ? 0 : d, down ? d : 0), S = [...L].sort((q, r) => B.get(q)[a] + B.get(q)[s] / 2 - B.get(r)[a] - B.get(r)[s] / 2), whole = to === 'board' ? board : null;
    if (kind[0] === 's') { const sum = S.reduce((v, n) => v + B.get(n)[s], 0), lo = whole ? 0 : Math.min(...S.map((n) => B.get(n)[a])), hi = whole ? whole[s] : Math.max(...S.map((n) => B.get(n)[a] + B.get(n)[s])), g = gap === '' ? (hi - lo - sum) / (S.length - 1) : +gap, k = S.indexOf(key); let at = gap === '' ? lo : to === 'first' ? B.get(key)[a] - S.slice(0, k).reduce((v, n) => v + B.get(n)[s] + g, 0) : lo; for (const n of S) { go(n, at - B.get(n)[a]); at += B.get(n)[s] + g; } }
    else { const f = /^(dl|dt)$/.test(kind) ? 0 : /^(dh|dv)$/.test(kind) ? 0.5 : 1, at = (n) => B.get(n)[a] + B.get(n)[s] * f, z = S[S.length - 1], c0 = whole ? B.get(S[0])[s] * f : at(S[0]), c1 = whole ? whole[s] - B.get(z)[s] * (1 - f) : at(z); S.forEach((n, i) => go(n, c0 + (c1 - c0) * i / (S.length - 1) - at(n))); }
  } else for (const n of L) { const b = B.get(n); if (to === 'first' && n === key && L.length > 1) continue; shift(n, kind === 'l' ? all.x - b.x : kind === 'c' ? all.x + all.w / 2 - b.x - b.w / 2 : kind === 'r' ? all.x + all.w - b.x - b.w : 0, kind === 't' ? all.y - b.y : kind === 'm' ? all.y + all.h / 2 - b.y - b.h / 2 : kind === 'b' ? all.y + all.h - b.y - b.h : 0); }
  changed();
}
let el = null;
export function render() {
  if (!el) return; const L = top(), o = opts(), set = (q) => { setSetting('align', { ...o, ...q }); render(); }, btns = (A) => A.map(([k, i]) => `<button data-al="${k}" title="${esc(T('align.' + k))}" ${can(k, L) ? '' : 'disabled'}>${ic(i, 17)}</button>`).join('');
  el.innerHTML = `<div class="sect sm">${esc(T('align.line'))}</div><div class="seg wide">${btns(LINE)}</div><div class="sect sm">${esc(T('align.spread'))}</div><div class="seg wide">${btns(SPREAD)}</div><div class="ir"><span class="il">${esc(T('align.space'))}</span><div class="seg">${btns(SPACE)}</div><input type="number" data-gap value="${o.gap}" placeholder="${esc(T('align.auto'))}" title="${esc(T('align.gap_tip'))}"><span class="muted">px</span></div>
    <div class="ir"><span class="il">${esc(T('align.to'))}</span><select data-to>${['sel', 'first', 'board'].map((k) => `<option value="${k}" ${o.to === k ? 'selected' : ''}>${esc(T('align.to_' + k))}</option>`).join('')}</select></div>${L.length ? '' : `<div class="hint">${esc(T('align.need'))}</div>`}`;
  $$('[data-al]', el).forEach((b) => { b.onclick = () => align(b.dataset.al); }); $('[data-to]', el).onchange = (e) => set({ to: e.target.value }); $('[data-gap]', el).onchange = (e) => set({ gap: e.target.value === '' ? '' : +e.target.value });
}
export function init(e) { el = e; on('select change open piece', render); render(); }
