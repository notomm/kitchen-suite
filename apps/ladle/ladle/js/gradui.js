// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Gradient fills in the Inspector: kind, colour stops on a bar, angle. The handles on the canvas are in canvas.js.
import { $, $$, esc } from './ui.js';
import { ic } from './icons.js';
import { P, emit, checkpoint, changed } from './core/doc.js';
import { newGrad, sorted, colourAt } from './core/gradient.js';
import { V, redraw } from './canvas.js';
import { hexOf, rgbOf } from './panels.js';
import { patHtml, wirePat, fillWith } from './patternui.js';
import { T } from './text.js';
let sel = { id: null, i: 0 };
const css = (c) => `rgba(${c.slice(0, 3).map((v) => Math.round(v * 255))},${c[3] ?? 1})`, bar = (g) => `linear-gradient(to right,${sorted(g).map((s) => `${css(s.c)} ${s.t * 100}%`).join(',')})`;
const angle = (n) => { const g = n.style.grad, dx = (g.b[0] - g.a[0]) * n.w, dy = (g.b[1] - g.a[1]) * n.h; return Math.round(Math.atan2(dy, dx) * 180 / Math.PI); };
export function gradHtml(n, row) {
  if (!n.style.fill || !/^(rect|ellipse|path)$/.test(n.type)) return ''; const g = n.style.grad; if (sel.id !== n.id || !g || sel.i >= g.stops.length) sel = { id: n.id, i: 0 };
  let h = row(T('grad.kind'), `<select data-gk data-doc="gradients">${[['', 'grad.none'], ['linear', 'grad.linear'], ['radial', 'grad.radial'], ['pat', 'pat.pattern']].map(([v, k]) => `<option value="${v}" ${v === (n.style.pat ? 'pat' : g?.kind || '') ? 'selected' : ''}>${esc(T(k))}</option>`).join('')}</select>${g ? `<button class="icb ${V.grad ? 'on' : ''}" data-ge title="${esc(T('grad.on_canvas'))}">${ic('move', 13)}</button><button class="icb" data-gr title="${esc(T('grad.reverse'))}">${ic('arrow-left-right', 13)}</button>` : ''}`); if (n.style.pat) return h + patHtml(n, row); if (!g) return h; const s = g.stops[sel.i];
  h += `<div class="gbar" data-gb data-doc="gradients" title="${esc(T('grad.bar_tip'))}"><i style="background:${bar(g)}"></i>${g.stops.map((q, i) => `<b data-gs="${i}" class="${i === sel.i ? 'on' : ''}" style="left:${q.t * 100}%;--c:${css([...q.c.slice(0, 3), 1])}"></b>`).join('')}</div>`;
  h += row(T('grad.stop'), `<input type="color" data-gc value="${hexOf(s.c)}"><input type="number" data-gal min="0" max="100" value="${Math.round((s.c[3] ?? 1) * 100)}" title="${esc(T('f.opacity'))}"><span class="muted">%</span><input type="number" data-gt min="0" max="100" value="${Math.round(s.t * 100)}" title="${esc(T('f.position'))}"><button class="icb" data-gd ${g.stops.length < 3 ? 'disabled' : ''} title="${esc(T('b.delete'))}">${ic('trash-2', 13)}</button>`);
  if (g.kind === 'linear') h += row(T('grad.angle'), `<input type="number" data-ga step="15" value="${angle(n)}"><span class="muted">°</span>`); return h;
}
export function wireGrad(el, n, S) {
  const k = $('[data-gk]', el); if (!k) return; const all = S.filter((q) => q.style.fill && /^(rect|ellipse|path)$/.test(q.type)), g = n.style.grad, spread = () => all.forEach((q) => { if (q !== n) q.style.grad = structuredClone(n.style.grad); }), ch = (f) => { checkpoint(); f(); spread(); changed(); };
  wirePat(el, S); k.onchange = () => { if (k.value === 'pat') return fillWith(all); checkpoint(); all.forEach((q) => { delete q.style.pat; }); all.forEach((q) => { const o = q.style.grad; if (!k.value) { if (o) q.style.fill = colourAt(o, 0.5); delete q.style.grad; } else q.style.grad = { ...newGrad(k.value, q.style.fill), ...(o ? { stops: o.stops } : {}) }; }); if (!k.value) V.grad = false; changed(); }; if (!g) return;
  const q = (s, ev, f) => { const b = $(s, el); if (b) b[ev] = () => f(b); }, s = g.stops[sel.i], live = (f, tag) => { checkpoint(tag); f(); spread(); P.dirty = true; const i = $('.gbar i', el); if (i) i.style.background = bar(g); redraw(); };
  q('[data-ge]', 'onclick', () => { V.grad = !V.grad; emit('select'); redraw(); }); q('[data-gr]', 'onclick', () => ch(() => { g.stops = sorted(g).reverse().map((x) => ({ ...x, t: +(1 - x.t).toFixed(4) })); sel.i = 0; }));
  const c = $('[data-gc]', el); c.oninput = () => live(() => { s.c = [...rgbOf(c.value), s.c[3] ?? 1]; delete s.sw; }, 'gradc'); c.onchange = () => changed(); q('[data-gal]', 'onchange', (b) => ch(() => { s.c = [...s.c.slice(0, 3), Math.max(0, Math.min(1, b.value / 100))]; })); q('[data-gt]', 'onchange', (b) => ch(() => { s.t = Math.max(0, Math.min(1, b.value / 100)); })); q('[data-gd]', 'onclick', () => ch(() => { g.stops.splice(sel.i, 1); sel.i = 0; }));
  q('[data-ga]', 'onchange', (b) => ch(() => turn(n, +b.value * Math.PI / 180))); const B = $('[data-gb]', el), at = (e) => { const r = B.getBoundingClientRect(); return Math.max(0, Math.min(1, +((e.clientX - r.left) / r.width).toFixed(3))); }; let drag = null;
  B.onpointerdown = (e) => { let i = e.target.dataset.gs; if (i === undefined) { checkpoint(); const t = at(e); g.stops.push({ t, c: colourAt(g, t).map((v) => +v.toFixed(4)) }); sel.i = g.stops.length - 1; spread(); changed(); return; } i = +i; if (i !== sel.i) { sel.i = i; $$('[data-gs]', el).forEach((b) => b.classList.toggle('on', +b.dataset.gs === i)); } checkpoint(); drag = { i, b: e.target, moved: false }; B.setPointerCapture(e.pointerId); };
  B.onpointermove = (e) => { if (!drag) return; drag.moved = true; g.stops[drag.i].t = at(e); drag.b.style.left = g.stops[drag.i].t * 100 + '%'; $('i', B).style.background = bar(g); spread(); redraw(); }; B.onpointerup = () => { if (drag) { drag = null; changed(); } };
}
/** a linear gradient at an angle, from side to side of the layer */
export function turn(n, r) { const c = Math.cos(r), s = Math.sin(r), L = (Math.abs(c) * n.w + Math.abs(s) * n.h) / 2, f = (v) => +v.toFixed(4); n.style.grad.a = [f(0.5 - c * L / n.w), f(0.5 - s * L / n.h)]; n.style.grad.b = [f(0.5 + c * L / n.w), f(0.5 + s * L / n.h)]; }
