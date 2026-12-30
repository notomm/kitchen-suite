// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The effect gallery: a stack of effects (core/effects.js) on the selected layers, where it stays editable as a shader, or painted into a layer of the Raster workspace.
import { $, $$, esc, toast } from './ui.js';
import { ic } from './icons.js';
import { P, ASSETS, piece, selected, select, checkpoint, changed, uniqueName, track, value } from './core/doc.js';
import { newId } from './core/anim.js';
import { EFFECTS, CATS, fresh, build, cost, partOf, fieldOf } from './core/effects.js';
import { labelStacks } from './core/shader.js';
import { drawnBox, wholePx, shaderOf, setShader, usersOf, fxValues } from './core/fx.js';
import { layerPicture } from './render.js';
import { run, available } from './gl.js';
import * as R from './core/raster.js';
import * as RU from './rasterui.js';
import { T } from './text.js';
labelStacks((s, k) => `${T('fxg.e.' + s.fx)}: ${T('fxg.f.' + k)}`);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const shaderFor = (stack, id = 'fxg') => ({ id, name: '', stack, code: build(stack), nodes: [], links: [], v: {} });
const values = (sh) => (ir) => fxValues({ fx: null }, sh, ir, null, 0);
/** a picture through a stack, one effect after the other (cheap however many blurs there are). area = its size in pixels, when the canvas is smaller */
export function through(stack, src, area = [src.width, src.height]) { let c = src; for (const s of stack) { if (s.off) continue; const sh = shaderFor([{ ...s, id: 'fx1' }], 'fxg_' + s.fx); const o = run(sh, c, { size: area, area: [0, 0, ...area], time: 0, tint: [1, 1, 1, 1], values: values(sh) }); if (!o) return c; const k = mk(src.width, src.height); k.getContext('2d').drawImage(o, 0, 0, src.width, src.height, 0, 0, k.width, k.height); c = k; } return c; }

/** a layer becomes a picture of itself, effects included, in the same place */
export function flatten(n) {
  const b0 = drawnBox(n, null, 0, 'fx'); if (!b0) return; const b = wholePx(b0), c = layerPicture(n, b, [1, 1, 1], true, 2), id = newId('i'); let t = null; ASSETS.set(id, { img: c, get bytes() { return t ||= Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]), (q) => q.charCodeAt(0)); } }); P.doc.assets[id] = { name: n.name, ext: 'png', w: c.width, h: c.height };
  const px = n.pivot[0] * n.w - b.x, py = n.pivot[1] * n.h - b.y; for (const a of piece().anims) { for (const k of track(n, 'position', a)?.keys || []) k.v = [k.v[0] + b.x, k.v[1] + b.y]; a.tracks = a.tracks.filter((q) => q.node !== n.id || !/^(fx|pin|3d):/.test(q.prop)); } for (const k of ['puppet', 'path', 'shape', 'text', 'bind', 'along', 'rep', 'slice', 'fx', 'live', 'src', 'comp', 'over']) delete n[k];
  Object.assign(n, { type: 'image', asset: id, x: n.x + b.x, y: n.y + b.y, w: b.w, h: b.h, pivot: [px / b.w, py / b.h], children: [], style: {} });
}

const OPEN = { cat: 'all' };
export const canGallery = () => (RU.isActive() ? !!RU.layer() : selected().some((n) => !n.locked));
export function openGallery() {
  const raster = RU.isActive(), L = raster ? [] : selected().filter((n) => !n.locked), n = L.at(-1), l = raster ? RU.layer() : null; if (raster ? !l : !n) return toast(T('fxg.need'), 'warn'); if (!available()) return toast(T('sh.no_gl'), 'warn');
  // the picture before the effects, and room around it for the ones that paint outside
  const old = n && shaderOf(n), mine = old?.stack ? old : null; let stack = mine ? structuredClone(mine.stack) : []; if (mine) for (const s of stack) for (const k of Object.keys(EFFECTS[s.fx].in)) { const v = value(n, 'fx:' + fieldOf(s, k), null, 0); s.v[k] = EFFECTS[s.fx].in[k].min === undefined ? v.slice(0, 3) : v[0]; }
  let src, area; if (raster) { const c = R.pixels(l), k = Math.min(1, 900 / Math.max(c.width, c.height)); src = mk(c.width * k, c.height * k); src.getContext('2d').drawImage(c, 0, 0, src.width, src.height); area = [c.width, c.height]; } else { const b0 = drawnBox({ ...n, fx: undefined }, null, 0, 'fx'); if (!b0 || !b0.w || !b0.h) return toast(T('fxg.need'), 'warn'); const m = Math.max(b0.w, b0.h) * 0.12, b = wholePx({ x: b0.x - m, y: b0.y - m, w: b0.w + 2 * m, h: b0.h + 2 * m }); src = layerPicture({ ...n, fx: undefined }, b, [1, 1, 1], true, Math.min(2, 900 / Math.max(b.w, b.h))); area = [b.w, b.h]; }
  const m = $('#askModal'); let raf = 0, dirty = true, alive = true, before = false, at = stack.length - 1; const ids = () => { let i = 1; while (stack.some((s) => s.id === 'fx' + i)) i++; return 'fx' + i; };
  m.innerHTML = `<div class="mini fxg" data-doc="effect-gallery"><div class="row"><b>${esc(T('fxg.title'))}</b><span class="muted grow" data-user>${esc(raster ? l.name : L.map((q) => q.name).join(', '))}</span><button data-liq>${ic('waves', 14)} ${esc(T('liq.title'))}…</button></div><div class="fxb"><div class="fxv"><canvas></canvas><button data-before>${ic('eye', 14)} ${esc(T('fxg.before'))}</button></div><div class="fxl"><div class="seg wide">${['all', ...CATS].map((c) => `<button data-cat="${c}">${esc(T('fxg.c.' + c))}</button>`).join('')}</div><div class="mvg"></div></div><div class="fxs_"><div class="sect sm">${esc(T('fxg.stack'))}</div><div class="fxst"></div></div></div><div class="hint" data-note></div><div class="row end"><button data-clear>${esc(T('fxg.clear'))}</button><span class="grow"></span>${raster ? '' : `<button data-flat title="${esc(T('fxg.flat_tip'))}">${esc(T('fxg.flat'))}</button>`}<button data-x>${esc(T('b.cancel'))}</button><button class="primary" data-ok>${esc(T('b.apply'))}</button></div></div>`; m.classList.add('open');
  const cv = $('.fxv canvas', m), close = () => { alive = false; cancelAnimationFrame(raf); m.classList.remove('open'); m.innerHTML = ''; m.onkeydown = m.onclick = null; };
  const size = () => { const b = $('.fxv', m).getBoundingClientRect(), k = Math.min((b.width - 16) / src.width, (b.height - 16) / src.height, 2); cv.width = src.width; cv.height = src.height; cv.style.width = src.width * k + 'px'; }; size();
  const tick = () => { if (!alive) return; raf = requestAnimationFrame(tick); if (!dirty) return; dirty = false; const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(before ? src : through(stack, src, area), 0, 0); };
  const note = () => { const c = cost(stack), q = $('[data-note]', m); q.className = 'hint' + (!raster && c > 1000 ? ' warn-t' : ''); q.textContent = raster ? T(RU.S.sel ? 'fxg.on_sel' : 'fxg.on_paint') : c > 1000 ? T('fxg.heavy') : old && !mine ? T('fxg.replaces', { name: old.name }) : T('fxg.on_layer'); };
  const add = (fx) => { stack.push(fresh(fx, ids())); at = stack.length - 1; list(); dirty = true; };
  // ---- the stack: the last effect is on top
  const list = () => {
    note(); const el = $('.fxst', m); el.innerHTML = stack.length ? stack.map((s, i) => { const E = EFFECTS[s.fx]; return `<div class="fxi ${i === at ? 'on' : ''}" data-i="${i}"><div class="row"><button class="icb" data-eye title="${esc(T('sh.onoff'))}">${ic(s.off ? 'eye-off' : 'eye', 13)}</button><b class="grow" data-pick>${esc(T('fxg.e.' + s.fx))}</b><button class="icb" data-up ${i === stack.length - 1 ? 'disabled' : ''} title="${esc(T('fxg.later'))}">${ic('arrow-up', 13)}</button><button class="icb" data-down ${i ? '' : 'disabled'} title="${esc(T('fxg.earlier'))}">${ic('arrow-down', 13)}</button><button class="icb" data-del title="${esc(T('m.delete'))}">${ic('trash-2', 13)}</button></div>${i === at ? Object.entries(E.in).map(([k, f]) => (f.min === undefined ? `<label class="rs"><span>${esc(T('fxg.f.' + k))}</span><input type="color" data-k="${k}" value="${hex(s.v[k])}"></label>` : `<label class="rs"><span>${esc(T('fxg.f.' + k))}</span><input type="range" data-k="${k}" min="${f.min}" max="${f.max}" step="${f.step}" value="${s.v[k]}"><input type="number" data-n="${k}" value="${+(+s.v[k]).toFixed(2)}" step="${f.step}"></label>`)).join('') : ''}</div>`; }).reverse().join('') : `<div class="hint">${esc(T('fxg.empty'))}</div>`;
    $$('.fxi', el).forEach((d) => { const i = +d.dataset.i, s = stack[i], q = (sel, f) => { const b = $(sel, d); if (b) b.onclick = f; }, swap = (a, b) => { [stack[a], stack[b]] = [stack[b], stack[a]]; at = b; list(); dirty = true; }; q('[data-pick]', () => { at = i === at ? -1 : i; list(); }); q('[data-eye]', () => { s.off = !s.off; list(); dirty = true; }); q('[data-up]', () => swap(i, i + 1)); q('[data-down]', () => swap(i, i - 1)); q('[data-del]', () => { stack.splice(i, 1); at = Math.min(at, stack.length - 1); list(); dirty = true; });
      $$('[data-k]', d).forEach((r) => { r.oninput = () => { const f = EFFECTS[s.fx].in[r.dataset.k]; s.v[r.dataset.k] = f.min === undefined ? unhex(r.value) : +r.value; const o = $(`[data-n="${r.dataset.k}"]`, d); if (o) o.value = r.value; dirty = true; }; }); $$('[data-n]', d).forEach((r) => { r.onchange = () => { const f = EFFECTS[s.fx].in[r.dataset.n], v = Math.max(f.min, Math.min(f.max, +r.value || 0)); s.v[r.dataset.n] = v; r.value = v; $(`[data-k="${r.dataset.n}"]`, d).value = v; dirty = true; }; }); });
  };
  // ---- the effects, each with a small picture
  const small = mk(112, 76); { const k = Math.min(112 / src.width, 76 / src.height); small.getContext('2d').drawImage(src, (112 - src.width * k) / 2, (76 - src.height * k) / 2, src.width * k, src.height * k); }
  const shots = new Map(); let todo = []; const later = () => { if (!alive || !todo.length) return; const [k, c] = todo.shift(); if (c.isConnected) { if (!shots.has(k)) shots.set(k, through([fresh(k, 'fx1')], small, [168, 114])); c.getContext('2d').drawImage(shots.get(k), 0, 0); } setTimeout(later, 4); };
  const cats = () => { $$('[data-cat]', m).forEach((b) => b.classList.toggle('on', b.dataset.cat === OPEN.cat)); const G = $('.fxl .mvg', m), idle = !todo.length; G.innerHTML = Object.entries(EFFECTS).filter(([, e]) => OPEN.cat === 'all' || e.cat === OPEN.cat).map(([k]) => `<button data-fx="${k}"><canvas width="112" height="76"></canvas>${esc(T('fxg.e.' + k))}</button>`).join(''); todo = $$('[data-fx]', G).map((b) => { b.onclick = () => add(b.dataset.fx); return [b.dataset.fx, $('canvas', b)]; }); if (idle) later(); else setTimeout(later, 4); };
  $$('[data-cat]', m).forEach((b) => { b.onclick = () => { OPEN.cat = b.dataset.cat; cats(); }; }); const bf = $('[data-before]', m); bf.onpointerdown = () => { before = dirty = true; }; bf.onpointerup = bf.onpointerleave = () => { if (before) { before = false; dirty = true; } };
  $('[data-clear]', m).onclick = () => { stack = []; at = -1; list(); dirty = true; }; $('[data-x]', m).onclick = close; m.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }; m.tabIndex = -1; m.focus(); m.onclick = () => { if (m.innerHTML && !m.contains(document.activeElement)) m.focus(); }; $('[data-liq]', m).onclick = async () => { close(); (await import('./liquify.js')).openLiquify(); };
  $('[data-ok]', m).onclick = () => { close(); if (raster) return bake(l, stack); apply(L, stack, mine); }; const fl = $('[data-flat]', m); if (fl) fl.onclick = () => { close(); if (!stack.some((s) => !s.off) && !old) return; checkpoint(); put(L, stack, mine); for (const q of L) flatten(q); prune(); select(L.map((q) => q.id)); changed(); }; list(); cats(); tick();
}
const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join(''), unhex = (h) => [1, 3, 5].map((i) => +(parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4));
const prune = () => { P.doc.shaders = P.doc.shaders.filter((s) => !s.stack || usersOf(s).length); };
/** the stack as the shader of these layers. The one they had is changed when nobody else uses it */
export function put(L, stack, mine = null) {
  if (!stack.length) { for (const n of L) if (n.fx && shaderOf(n)?.stack) dropFx(n, () => false); return null; } let sh = mine && usersOf(mine).every((n) => L.includes(n)) ? mine : null; if (!sh) { sh = { id: newId('s'), name: uniqueName(T('fxg.name'), new Set(P.doc.shaders.map((s) => s.name))), nodes: [], links: [] }; P.doc.shaders.push(sh); } sh.stack = structuredClone(stack); sh.code = build(sh.stack); for (const n of L) { if (n.fx?.shader !== sh.id) { dropFx(n, () => false); setShader(n, sh.id); } else { n.fx.v = {}; n.fx.on = true; for (const a of piece().anims) a.tracks = a.tracks.filter((t) => t.node !== n.id || !t.prop.startsWith('fx:') || partOf(sh, t.prop.slice(3))); } } return sh;
}
function dropFx(n) { for (const a of piece().anims) a.tracks = a.tracks.filter((t) => t.node !== n.id || !t.prop.startsWith('fx:')); setShader(n, null); }
function apply(L, stack, mine) { checkpoint(); put(L, stack, mine); prune(); changed(); }
/** into the pixels of a painted layer, inside the selection */
export function bake(l, stack, sel = RU.S.sel) {
  if (!stack.some((s) => !s.off)) return; checkpoint(); const c = R.pixels(l), out = through(stack, c), w = mk(c.width, c.height), x = w.getContext('2d'); if (sel?.length > 2) { x.drawImage(c, 0, 0); x.save(); R.clipTo(x, sel); x.clearRect(0, 0, w.width, w.height); x.drawImage(out, 0, 0); x.restore(); } else x.drawImage(out, 0, 0); if (l.lockAlpha) { x.globalCompositeOperation = 'destination-in'; x.drawImage(c, 0, 0); } R.commit(l, w, { x: 0, y: 0, w: c.width, h: c.height }); changed();
}
