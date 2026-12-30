// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Clipping masks, shadow and glow, text on a path, repeat and stretchable layers: commands and Inspector parts. And the Swatches panel.
import { $, $$, esc, toast, ask, menu, onContext, choose } from './ui.js';
import { ic } from './icons.js';
import { P, piece, find, topSelected, selected, select, checkpoint, changed, groupNodes, newNode, uniqueName, nodeNames, removeNodes, world, walk } from './core/doc.js';
import { newId } from './core/anim.js';
import { inv, mul, pathBounds } from './core/geom.js';
import { SHAPE, outline, mapPath } from './core/outline.js';
import * as X from './core/extras.js';
import { fitText } from './render.js';
import { redraw, normalize } from './canvas.js';
import { hexOf, rgbOf } from './panels.js';
import * as R from './rasterui.js';
import * as V3 from './stageui.js';
import { T } from './text.js';
const free = () => topSelected().filter((n) => !n.locked), step = (f) => { checkpoint(); f(); changed(); };

// ---------------------------------------------------------------- clipping mask
export const canMask = () => { const L = free(); return L.length > 1 || (L.length === 1 && L[0].type === 'group' && L[0].children.length > 1 && !X.maskOf(L[0])); };
/** the layer that others are clipped to: the only plain shape among them, else the one in front, as in Illustrator */
const maskFor = (L) => { const S = L.filter((n) => SHAPE.test(n.type)); return S.length === 1 ? S[0] : L[L.length - 1]; };
/** in the order they are drawn */
const drawn = (L) => { const O = []; walk(piece().nodes, (n) => { if (L.includes(n)) O.push(n); }); return O; };
/** which = the layer that says where the others show. When it was behind them and has a colour, a copy stays there: only the part outside goes away */
export function makeMask(which = null) {
  const L = drawn(free()); if (!canMask()) return toast(T('mask.need'), 'warn'); step(() => { const g = L.length === 1 ? L[0] : null, all = g ? g.children : L, k = which?.id ? which : g ? g.children.at(-1) : maskFor(L), back = all[0] === k && all.length > 1 && SHAPE.test(k.type) && (k.style.fill || k.style.stroke), box = g || groupNodes(L, T('mask.group')); if (back) { const c = structuredClone(k), f = find(k.id); c.id = newId(); c.name = uniqueName(k.name + ' ' + T('mask.behind'), nodeNames()); f.list.splice(f.index, 0, c); } k.mask = true; if (SHAPE.test(k.type) && !k.style.fill) k.style.fill = [1, 1, 1, 1]; delete k.blend; select([box.id]); }); toast(T('mask.done'));
}
/** for the menus: one line for each layer that could be the mask */
export const maskItems = () => { const L = drawn(free()); return L.length < 2 || L.length > 6 ? [] : [...L].reverse().filter((n) => n.type !== 'view3d').map((n) => [T('mask.inside', { name: n.name }), () => makeMask(n), n === maskFor(L) ? 'Ctrl+Shift+M' : '', false, false, 'scissors']); };
const maskGroup = () => { const n = selected().at(-1); if (!n) return null; if (X.maskOf(n) || n.children.some((k) => k.mask)) return n; const p = find(n.id)?.parent; return n.mask && p ? p : null; };
export const canRelease = () => !!maskGroup();
export function releaseMask() { const g = maskGroup(); if (g) step(() => { for (const k of g.children) delete k.mask; select([g.id]); }); }

// ---------------------------------------------------------------- text on a path
const pair = () => { const L = free(); return L.length === 2 && L.find((n) => n.type === 'text') && L.find((n) => SHAPE.test(n.type)) ? { t: L.find((n) => n.type === 'text'), s: L.find((n) => SHAPE.test(n.type)) } : null; };
export const canAlong = () => !!pair();
const settle = (n, path) => { const b = pathBounds(path); n.w = Math.max(1, b.w); n.h = Math.max(1, b.h); };
/** the text follows the outline of the shape; the shape goes away (Take off the path gives it back) */
export function alongPath() {
  const q = pair(); if (!q) return toast(T('along.need'), 'warn'); const { t, s } = q; step(() => { const shape = structuredClone({ ...s, children: [] }), top = find(t.id).parent, m = top ? mul(inv(world(top)), world(s)) : world(s), p = outline(s, m, true), b = pathBounds(p); t.along = { path: mapPath(p, [1, 0, 0, 1, -b.x, -b.y]), start: p.closed && s.type !== 'path' ? 0.25 : t.style.align === 1 ? 0.5 : t.style.align === 2 ? 1 : 0, lift: Math.round(t.style.size * 0.15), shape }; if (p.closed && s.type !== 'path') t.style.align = 1; Object.assign(t, { x: b.x, y: b.y, rot: 0, sx: 1, sy: 1, pivot: [0.5, 0.5] }); settle(t, t.along.path); removeNodes([s]); select([t.id]); });
}
export const canCircle = () => free().some((n) => n.type === 'text' && !n.along);
/** a text on its own bends around a circle */
export function onCircle() { const L = free().filter((n) => n.type === 'text' && !n.along); if (!L.length) return; step(() => { for (const n of L) { fitText(n); const r = Math.max(n.style.size * 1.5, n.w / Math.PI), c = newNode('ellipse', { w: 2 * r, h: 2 * r }), cx = n.x + n.w / 2, cy = n.y + n.h / 2; n.along = { path: outline(c, [1, 0, 0, 1, 0, 0]), start: 0.25, lift: 0 }; n.style.align = 1; Object.assign(n, { x: cx - r, y: cy - r, pivot: [0.5, 0.5] }); settle(n, n.along.path); } }); }
export function offPath(n) { step(() => { const s = n.along.shape; delete n.along; fitText(n); if (s) { s.id = newId(); s.name = uniqueName(s.name, nodeNames()); const f = find(n.id); f.list.splice(f.index, 0, s); } }); }

// ---------------------------------------------------------------- repeat
export const canRepeat = () => free().length > 0;
export function repeat(kind) {
  const L = free(); if (!L.length) return; step(() => { const one = L.length === 1 ? L[0] : groupNodes(L), src = one, w = src.w, h = src.h, g = groupNodes([one], T('rep.name')), r = structuredClone(X.REPEAT[kind]); if (kind === 'circle') r.radius = Math.round(Math.max(w, h) * 1.6); else { r.gapX = Math.round(Math.min(40, w * 0.2)); r.gapY = Math.round(Math.min(40, h * 0.2)); const p = piece(); r.columns = Math.max(1, Math.min(4, Math.floor(p.w * 0.9 / (w + r.gapX)))); r.rows = Math.max(1, Math.min(3, Math.floor(p.h * 0.9 / (h + r.gapY)))); } r.base = src.rot; g.rep = r; X.applyRepeat(g); select([g.id]); });
}

// ---------------------------------------------------------------- Inspector
const num = (k, v, o = {}) => `<label class="nf"><span>${esc(o.l || '')}</span><input type="number" data-xn="${k}" value="${+(+v).toFixed(2)}" step="${o.step || 1}" ${o.min !== undefined ? `min="${o.min}"` : ''} ${o.max !== undefined ? `max="${o.max}"` : ''}></label>`, col = (k, c) => `<div class="cf"><input type="color" data-xc="${k}" value="${hexOf(c)}"><input type="number" data-xa="${k}" min="0" max="100" value="${Math.round((c[3] ?? 1) * 100)}"><span class="muted">%</span></div>`, chk = (k, on_, label) => `<label class="ck"><input type="checkbox" data-xk="${k}" ${on_ ? 'checked' : ''}> ${esc(label)}</label>`;
export function inspectorHtml(n, row) {
  const h = [], sect = (t, d) => h.push(`<div class="sect sm" data-doc="${d}">${esc(T(t))}</div>`); if (n.type === 'group' && X.maskOf(n)) { sect('mask.title', 'masks'); h.push(`<div class="hint">${esc(T('mask.of', { name: X.maskOf(n).name }))}</div><button class="wide" data-xb="release">${esc(T('mask.release'))}</button>`); } if (n.mask) h.push(`<div class="hint" data-doc="masks">${ic('scissors', 12)} ${esc(T('mask.is'))}</div>`);
  if (n.along) { sect('along.title', 'text-path'); h.push(row(T('along.start'), `<input type="range" data-xr="along.start" min="0" max="1" step="0.005" value="${n.along.start}">${num('along.start%', n.along.start * 100)}<span class="muted">%</span>`), row(T('along.lift'), num('along.lift', n.along.lift || 0, { l: 'px' })), chk('along.flip', n.along.flip, T('along.flip')), `<button class="wide" data-xb="off">${esc(T('along.off'))}</button>`); }
  if (n.rep) { const r = n.rep; sect(r.kind === 'grid' ? 'rep.grid' : 'rep.circle', 'repeat'); h.push(...(r.kind === 'grid' ? [row(T('rep.size'), num('rep.columns', r.columns, { l: '↔', min: 1, max: 100 }) + num('rep.rows', r.rows, { l: '↕', min: 1, max: 100 })), row(T('rep.gap'), num('rep.gapX', r.gapX, { l: '↔' }) + num('rep.gapY', r.gapY, { l: '↕' }))] : [row(T('rep.count'), num('rep.count', r.count, { min: 1, max: 200 })), row(T('rep.radius'), num('rep.radius', r.radius, { l: 'px', min: 0 })), row(T('rep.from'), num('rep.from', r.from, { l: '°' }) + num('rep.arc', r.arc, { l: '↻', min: -360, max: 360 })), chk('rep.turn', r.turn, T('rep.turn'))]), row(T('rep.delay'), num('rep.delay', r.delay, { l: 's', min: 0, step: 0.05 })), `<div class="row"><button data-xb="again">${ic('refresh-cw', 14)} ${esc(T('rep.again'))}</button><button data-xb="unrep">${esc(T('rep.free'))}</button></div><div class="hint">${esc(T('rep.hint'))}</div>`); }
  if (/^(path|image)$/.test(n.type) && !n.live) { sect('slice.title', 'nine-slice'); h.push(chk('slice', n.slice, T('slice.on'))); if (n.slice) h.push(`<div class="ir"><span class="il">${esc(T('slice.margins'))}</span>${['←', '↑', '→', '↓'].map((l, i) => num('slice.' + i, n.slice.m[i], { l, min: 0 })).join('')}</div><div class="hint">${esc(T('slice.hint'))}</div>`); }
  sect('look.title', 'effects'); h.push(chk('shadow', n.shadow, T('look.shadow'))); if (n.shadow) h.push(row(T('f.colour'), col('shadow', n.shadow.c)), row(T('look.offset'), num('shadow.x', n.shadow.x, { l: 'X' }) + num('shadow.y', n.shadow.y, { l: 'Y' })), row(T('look.blur'), num('shadow.blur', n.shadow.blur, { l: 'px', min: 0, max: 200 }))); h.push(chk('glow', n.glow, T('look.glow'))); if (n.glow) h.push(row(T('f.colour'), col('glow', n.glow.c)), row(T('look.blur'), num('glow.blur', n.glow.blur, { l: 'px', min: 0, max: 200 })), row(T('look.strength'), num('glow.strength', n.glow.strength, { min: 0, max: 6, step: 0.1 }))); return h.join('');
}
export function wire(el, n, S) {
  const has = (q, k) => (k === 'shadow' || k === 'glow' ? q.type !== 'x' : k === 'slice' ? /^(path|image)$/.test(q.type) && !q.live : !!q[k]), all = (k) => S.filter((q) => has(q, k)), rep = (k) => { if (k === 'rep') for (const q of all('rep')) X.applyRepeat(q); };
  const put = (id, v) => { let [k, f] = id.split('.'); if (f?.endsWith('%')) { f = f.slice(0, -1); v = v / 100; } for (const q of all(k)) { if (!q[k]) continue; if (k === 'slice') { q.slice.m[+f] = v; q.slice.m = X.goodMargins(q.slice.m, q.w, q.h); } else q[k][f] = v; } rep(k); };
  $$('[data-xn]', el).forEach((i) => { i.onchange = () => { let v = +i.value; if (!Number.isFinite(v)) return; if (i.min !== '') v = Math.max(+i.min, v); if (i.max !== '') v = Math.min(+i.max, v); step(() => put(i.dataset.xn, v)); }; }); $$('[data-xr]', el).forEach((i) => { i.oninput = () => { checkpoint('x' + i.dataset.xr); put(i.dataset.xr, +i.value); P.dirty = true; redraw(); }; i.onchange = () => changed(); });
  $$('[data-xc]', el).forEach((i) => { const k = i.dataset.xc; i.oninput = () => { checkpoint('xc' + k); for (const q of S) if (q[k]) { q[k].c = [...rgbOf(i.value), q[k].c[3] ?? 1]; delete q[k].sw; } P.dirty = true; redraw(); }; i.onchange = () => changed(); }); $$('[data-xa]', el).forEach((i) => { const k = i.dataset.xa; i.onchange = () => step(() => { for (const q of S) if (q[k]) q[k].c = [...q[k].c.slice(0, 3), Math.max(0, Math.min(1, i.value / 100))]; }); });
  $$('[data-xk]', el).forEach((i) => { const id = i.dataset.xk; i.onchange = () => step(() => { if (id.includes('.')) return put(id, i.checked); for (const q of all(id)) { if (!i.checked) delete q[id]; else if (id === 'slice') makeSlice(q); else q[id] ||= structuredClone(id === 'glow' ? X.GLOW : X.SHADOW); } }); });
  const B = { release: releaseMask, off: () => offPath(n), again: () => step(() => rep('rep')), unrep: () => step(() => { for (const q of all('rep')) delete q.rep; }) }; $$('[data-xb]', el).forEach((b) => { b.onclick = B[b.dataset.xb]; });
}
/** margins that make sense to begin with: where the corners of the shape end, or a quarter of a picture */
function makeSlice(n) { if (n.type === 'path') { if (n.shape) normalize(n); const r = Math.max(0, ...n.path.pts.map((q) => q.r || 0)), m = r || Math.min(n.w, n.h) / 4; n.slice = { m: X.goodMargins([m, m, m, m], n.w, n.h), k: [1, 1] }; return; } const a = P.doc.assets[n.asset] || { w: n.w, h: n.h }, m = Math.min(n.w, n.h) / 4; n.slice = { m: X.goodMargins([m, m, m, m], n.w, n.h), k: [n.w / a.w, n.h / a.h] }; }

// ---------------------------------------------------------------- swatches
const list = () => (P.doc.swatches ||= []), rgb = (c) => `rgb(${c.slice(0, 3).map((v) => Math.round(v * 255)).join(',')})`, near = (a, b) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) < 0.004);
/** gives the selection the colour of a swatch, and keeps following it */
export function applySwatch(id, k = 'fill') { const s = X.swatch(id); if (!s) return; if ($('#editor').classList.contains('raster')) return R.setColor(hexOf(s.c)); const L = selected().filter((n) => n.style?.[k] !== undefined); if (!L.length) { const p = piece(); if (p && !selected().length) return step(() => { p.bg = [...s.c, p.bg?.[3] ?? 1]; p.sw = id; }); return toast(T('sw.need'), 'warn'); } step(() => { for (const n of L) { if (k === 'fill') { delete n.style.grad; delete n.style.pat; } n.style[k] = [...s.c, n.style[k]?.[3] ?? 1]; (n.style.sw ||= {})[k] = id; } }); }
const freshName = () => uniqueName(T('sw.one'), new Set(list().map((s) => s.name)));
export function addSwatch(c, name = freshName()) { const s = { id: newId('w'), name, c: c.slice(0, 3).map((v) => +v.toFixed(4)) }; list().push(s); return s; }
/** all the colours on this artboard that are not swatches yet; the layers then follow them */
export function collect() { const p = piece(); if (!p) return; step(() => { const of = (c) => list().find((s) => near(s.c, c)) || addSwatch(c); if (p.bg) p.sw = of(p.bg).id; walk(p.nodes, (n) => { const s = n.style || {}; for (const k of ['fill', 'stroke']) if (s[k] && !(k === 'fill' && s.grad)) (s.sw ||= {})[k] = of(s[k]).id; if (s.fill) for (const q of s.grad?.stops || []) q.sw = of(q.c).id; }); }); }
export function renderSwatches() {
  const el = $('#pnSwatches .pb'); if (!el || !P.doc) return; const L = list(), n = selected().at(-1), now = n?.style?.sw; el.innerHTML = `<div class="swg">${L.map((s) => `<button draggable="true" data-w="${s.id}" class="${now?.fill === s.id || now?.stroke === s.id ? 'on' : ''}" title="${esc(s.name)}"><i style="background:${rgb(s.c)}"></i><span data-user>${esc(s.name)}</span></button>`).join('')}</div>${L.length ? '' : `<div class="hint">${esc(T('sw.empty'))}</div>`}<div class="row"><button data-swa>${ic('plus', 14)} ${esc(T('sw.add'))}</button><button data-swc ${piece() ? '' : 'disabled'}>${ic('pipette', 14)} ${esc(T('sw.collect'))}</button></div>${L.length ? `<div class="hint">${esc(T('sw.hint'))}</div>` : ''}<input type="color" data-swe hidden>`;
  $$('[data-w]', el).forEach((b) => { b.ondragstart = (e) => { const s = X.swatch(b.dataset.w); V3.DRAG.what = { colour: s.c }; V3.DRAG.name = s.name; e.dataTransfer.setData('text/ladle-swatch', s.id); }; b.ondragend = () => { V3.DRAG.what = null; }; b.onclick = (e) => applySwatch(b.dataset.w, e.shiftKey ? 'stroke' : 'fill'); b.ondblclick = () => edit(b.dataset.w); }); $('[data-swa]', el).onclick = () => step(() => addSwatch($('#editor').classList.contains('raster') ? rgbOf(R.S.color) : n?.style?.fill || n?.style?.stroke || [0.58, 0.455, 0.84])); $('[data-swc]', el).onclick = collect;
}
function edit(id) { const s = X.swatch(id), i = $('#pnSwatches [data-swe]'); if (!s) return; i.value = hexOf(s.c); i.oninput = () => { checkpoint('swatch' + id); X.swatch(id).c = rgbOf(i.value); X.useSwatches(id); P.dirty = true; redraw(); const d = $(`#pnSwatches [data-w="${id}"] i`); if (d) d.style.background = i.value; }; i.onchange = () => changed(); i.click(); }
export function initSwatches() {
  onContext('#pnSwatches [data-w]', (e, r) => { const id = r.dataset.w, s = X.swatch(id), u = X.swatchUsers(id); menu(e, [[T('sw.edit'), () => edit(id), '', false, false, 'pipette'], [T('m.rename'), async () => { const a = await ask(T('dlg.rename'), [{ label: T('f.name'), value: s.name }]); if (a?.[0].trim()) step(() => { X.swatch(id).name = a[0].trim(); }); }, '', false, false, 'pencil'], [T('sw.stroke'), () => applySwatch(id, 'stroke'), 'Shift', false, false, 'square'], [T('sw.select', { n: u.filter((q) => q.p.id === P.cur).length }), () => select(u.filter((q) => q.p.id === P.cur).map((q) => q.n.id)), '', !u.some((q) => q.p.id === P.cur), false, 'mouse-pointer-2'], null, [T('m.delete'), async () => { if (u.length && await choose(T('sw.delete_q', { name: s.name }), esc(T('sw.delete_used', { n: u.length })), [['x', T('b.cancel')], ['y', T('b.delete'), true]]) !== 'y') return; step(() => { const L = list(); L.splice(L.findIndex((q) => q.id === id), 1); for (const { n } of X.swatchUsers(id)) { for (const k of ['fill', 'stroke']) if (n.style.sw?.[k] === id) X.letGo(n, k); for (const q of n.style.grad?.stops || []) if (q.sw === id) delete q.sw; } for (const p of P.doc.pieces) if (p.sw === id) delete p.sw; }); }, '', false, false, 'trash-2']]); });
}
