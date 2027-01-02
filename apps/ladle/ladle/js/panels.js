// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The panels beside the canvas: Artboards, Layers and the Inspector.
import { $, $$, esc, ask, toast, pickFile, twice, editName, blendOptions } from './ui.js';
import { ic } from './icons.js';
import { anim, P, piece, find, selected, select, setPiece, value, setValue, toggleKey, hasKey, track, checkpoint, dropCheckpoint, changed, reparent } from './core/doc.js';
import { EASES } from './core/anim.js';
import { scalePath } from './core/geom.js';
import { FONTS, fitText } from './render.js';
import { movePivot, redraw } from './canvas.js';
import * as SH from './shaderui.js';
import * as A from './actui.js';
import * as G from './gradui.js';
import { SHAPES, shapePathOf } from './core/shapes.js';
import { parts, sharpen } from './core/geom.js';
import { flipHtml, wireFlip } from './flipui.js';
import { setCorners, ptsOf, V as CV } from './canvas.js';
import * as CU from './compui.js';
import * as EX from './extrasui.js';
import { letGo, slicePath } from './core/extras.js';
import * as V3 from './stageui.js';
import * as SU from './sheetui.js';
import * as PW from './puppetui.js';
import { traceSelected } from './pathops.js';
import { openCutout } from './cutoutui.js';
import { keepFont, useFonts, families } from './core/fonts.js';
import { linked, lk, wireLinks, along } from './scrub.js';
import { ALL } from './every.js';
import { T } from './text.js';
import { newId } from './core/anim.js';
let toShaders = () => { }; export const onEditShader = (f) => { toShaders = f; };

export const TYPE_IC = { rect: 'square', ellipse: 'circle', path: 'spline-pointer', text: 'type', image: 'image', group: 'folder', use: 'component', view3d: 'box' };
const closed = new Set();
export const hexOf = (c) => '#' + c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
export const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// ---------------------------------------------------------------- artboards
/** the artboard clicked last in the panel, until you click elsewhere: Ctrl+D copies it */
let boardPicked = null; export const pickedBoard = () => (boardPicked === P.cur && !P.sel.length ? piece() : null); export const pickBoard = (id) => { boardPicked = id; };
addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#pnPieces')) boardPicked = null; }, true);
export function renderPieces(el) {
  el.innerHTML = P.doc.pieces.filter((p) => !p.pat).map((p) => `<div class="lrow ${p.id === P.cur ? 'on' : ''}" data-p="${p.id}">${ic(p.comp ? 'component' : 'frame', 14)}<span class="nm" data-user>${esc(p.name)}</span><span class="muted tiny">${p.w} × ${p.h}</span></div>`).join('') || `<div class="hint">${esc(T('pieces.empty'))}</div>`;
  $$('[data-p]', el).forEach((r) => { r.onclick = () => { const again = twice('p' + r.dataset.p); setPiece(r.dataset.p); select([]); boardPicked = r.dataset.p; if (again) renamePiece(piece(r.dataset.p)); }; });
}
export async function renamePiece(p) { if (editName($(`#pnPieces [data-p="${p.id}"]`), p.name, (v) => { checkpoint(); p.name = v; changed(); })) return; const r = await ask(T('dlg.rename'), [{ label: T('f.name'), value: p.name }]); if (r?.[0].trim()) { checkpoint(); p.name = r[0].trim(); changed(); } }

// ---------------------------------------------------------------- layers (top of the list = in front)
export function renderLayers(el) {
  const p = piece(), rows = []; const go = (list, d) => { for (let i = list.length - 1; i >= 0; i--) { const n = list[i], kids = n.children.length; rows.push(`<div class="lrow ${P.sel.includes(n.id) ? 'on' : ''} ${ALL.on && !n.locked ? 'too' : ''} ${n.visible ? '' : 'off'}" draggable="true" data-n="${n.id}" style="padding-left:${6 + d * 14}px"><i class="tw" data-tw>${kids ? ic(closed.has(n.id) ? 'chevron-right' : 'chevron-down', 12) : ''}</i>${ic(TYPE_IC[n.type], 14)}<span class="nm" data-user>${esc(n.name)}</span>${n.ui ? ic('mouse-pointer-click', 12) : ''}${n.fx?.on ? ic('sparkles', 12) : ''}${n.mask ? ic('scissors', 12) : ''}${n.shadow || n.glow ? ic('blend', 12) : ''}<i class="lb ${n.locked ? 'set' : ''}" data-lk title="${esc(T('tip.lock'))}">${ic(n.locked ? 'lock' : 'lock-open', 13)}</i><i class="lb ${n.visible ? '' : 'set'}" data-vis title="${esc(T('tip.visible'))}">${ic(n.visible ? 'eye' : 'eye-off', 13)}</i></div>`); if (kids && !closed.has(n.id)) go(n.children, d + 1); } };
  if (p) go(p.nodes, 0); el.innerHTML = rows.join('') || `<div class="hint">${esc(T('layers.empty'))}</div>`;
}
export function wireLayers(el) {
  const row = (e) => e.target.closest('[data-n]'); let dragId = null; const clear = () => $$('.dropb,.dropa,.dropi', el).forEach((r) => r.classList.remove('dropb', 'dropa', 'dropi'));
  el.onclick = (e) => { const r = row(e); if (!r) return select([]); const n = find(r.dataset.n).node;
    if (e.target.closest('[data-tw]') && n.children.length) { closed.has(n.id) ? closed.delete(n.id) : closed.add(n.id); return renderLayers(el); }
    for (const [q, k] of [['[data-lk]', 'locked'], ['[data-vis]', 'visible']]) if (e.target.closest(q)) { checkpoint(); n[k] = !n[k]; return changed(); }
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey && twice('n' + n.id)) { select([n.id]); return renameNode(n); }
    if (e.shiftKey && P.sel.length) { const ids = $$('[data-n]', el).map((x) => x.dataset.n), a = ids.indexOf(P.sel[P.sel.length - 1]), b = ids.indexOf(n.id); return select([...new Set([...P.sel, ...ids.slice(Math.min(a, b), Math.max(a, b) + 1)])]); } select([n.id], e.ctrlKey || e.metaKey); };
  el.ondragstart = (e) => { dragId = row(e)?.dataset.n; if (dragId && !P.sel.includes(dragId)) select([dragId]); e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/ladle-layer', dragId || ''); const n = dragId && find(dragId)?.node; V3.DRAG.what = n?.type === 'image' && n.asset && !n.live ? { pic: n.asset } : null; V3.DRAG.name = n?.name; };
  const zone = (e, r) => { const b = r.getBoundingClientRect(), k = (e.clientY - b.top) / b.height; return k < 0.28 ? 'dropb' : k > 0.72 ? 'dropa' : 'dropi'; };
  el.ondragover = (e) => { if (!dragId) return; e.preventDefault(); e.stopPropagation(); clear(); const r = row(e); if (r) r.classList.add(zone(e, r)); };
  el.ondragend = () => { dragId = null; V3.DRAG.what = null; clear(); };
  el.ondrop = (e) => { if (!dragId) return; e.preventDefault(); e.stopPropagation(); const r = row(e), z = r && zone(e, r); clear(); const moving = P.sel.map((id) => find(id)?.node).filter(Boolean); dragId = null; checkpoint(); let ok = true;
    for (const n of moving) { if (!r) { ok = reparent(n, null) && ok; continue; } const t = find(r.dataset.n); if (t.node === n) continue; if (z === 'dropi') { ok = reparent(n, t.node) && ok; closed.delete(t.node.id); continue; }
      let i = t.list.indexOf(t.node) + (z === 'dropb' ? 1 : 0); if (find(n.id).list === t.list && t.list.indexOf(n) < i) i--; ok = reparent(n, t.parent, i) && ok; }
    if (!ok) toast(T('msg.own_child'), 'warn'); changed(); };
}
/** in its row of the Layers panel, or in a small window when that row is not on the screen */
export async function renameNode(n) { const r0 = $(`#pnLayers [data-n="${n.id}"]`); if (r0?.getClientRects().length) { r0.scrollIntoView({ block: 'nearest' }); if (editName(r0, n.name, (v) => { checkpoint(); n.name = v; changed(); })) return; } const r = await ask(T('dlg.rename'), [{ label: T('f.name'), value: n.name }]); if (r?.[0].trim()) { checkpoint(); n.name = r[0].trim(); changed(); } }

// ---------------------------------------------------------------- inspector
const r2 = (v) => +(+v).toFixed(2);
const numF = (id, label, v, o = {}) => `<label class="nf"><span>${esc(label)}</span><input type="number" data-f="${id}" value="${r2(v)}" step="${o.step ?? 1}" ${o.min !== undefined ? `min="${o.min}"` : ''} ${o.max !== undefined ? `max="${o.max}"` : ''}></label>`;
const colF = (id, c, none = false) => `<div class="cf">${none ? `<input type="checkbox" data-on="${id}" ${c ? 'checked' : ''}>` : ''}<input type="color" data-c="${id}" value="${hexOf(c || [0, 0, 0])}" ${c ? '' : 'disabled'}>${c && c.length > 3 ? `<input type="number" data-a="${id}" min="0" max="100" value="${Math.round(c[3] * 100)}"><span class="muted">%</span>` : ''}</div>`;
const row = (label, html, prop = null, n = null) => `<div class="ir"><span class="il">${esc(label)}</span>${html}${prop && P.motion && !P.state ? `<button class="kf ${track(n, prop) ? 'tr' : ''} ${hasKey(n, prop) ? 'on' : ''}" data-k="${prop}" data-doc="animate" title="${esc(T('tip.stopwatch'))}">${ic('key-round', 13)}</button>` : ''}</div>`;
export function renderInspector(el) {
  const p = piece(), S = selected(), n = S[S.length - 1]; if (!p) { el.innerHTML = `<div class="hint">${esc(T('msg.need_artboard'))}</div>`; return; }
  if (!n) { el.innerHTML = `<div class="sect sm">${esc(T('insp.artboard'))}</div>${row(T('f.name'), `<input data-t="name" value="${esc(p.name)}">`)}${row(T('f.size'), numF('pw', 'W', p.w, { min: 1 }) + numF('ph', 'H', p.h, { min: 1 }))}${row(T('f.background'), colF('bg', p.bg, true))}<label class="ck"><input type="checkbox" data-clip ${p.clip ? 'checked' : ''}> ${esc(T('f.clip'))}</label>${p.pat ? '' : `<label class="ck" data-doc="components"><input type="checkbox" data-comp ${p.comp ? 'checked' : ''}> ${esc(T('comp.is'))}</label>${A.pieceHtml(p, row)}`}${keyBox()}`; A.wirePiece(el, p); return wire(el, null); }
  const s = n.style, pos = value(n, 'position'), sc = value(n, 'scale'), tint = value(n, 'tint'), pv = n.pivot;
  el.innerHTML = `<div class="sect sm">${esc(S.length > 1 ? T('insp.many', { n: S.length }) : T('type.' + n.type))}</div>
    ${S.length === 1 ? row(T('f.name'), `<input data-t="nname" value="${esc(n.name)}">`) : ''}
    ${S.length === 1 && CV.tool === 'puppet' ? PW.inspectorHtml(n) + `<div class="sect sm">${esc(T('insp.place'))}</div>` : ''}
    ${S.length === 1 && n.type === 'view3d' ? V3.inspectorHtml(n) + `<div class="sect sm">${esc(T('insp.place'))}</div>` : ''}
    ${row(T('f.position'), numF('x', 'X', pos[0]) + numF('y', 'Y', pos[1]), 'position', n)}
    ${/^(group|text|use)$/.test(n.type) ? '' : row(T('f.size'), numF('w', 'W', n.w, { min: 1 }) + lk('size') + numF('h', 'H', n.h, { min: 1 }))}
    ${row(T('f.scale'), numF('sx', 'X', sc[0] * 100) + lk('scale') + numF('sy', 'Y', sc[1] * 100) + '<span class="muted">%</span>', 'scale', n)}
    ${row(T('f.rotation'), numF('rot', '°', value(n, 'rotation')[0] * 180 / Math.PI) + flipHtml(), 'rotation', n)}
    ${row(T('f.pivot'), `<div class="pv">${[0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => `<i data-pv="${x},${y}" class="${pv[0] === x && pv[1] === y ? 'on' : ''}"></i>`)).join('')}</div>`)}
    ${row(T('f.opacity'), numF('op', '', value(n, 'opacity')[0] * 100, { min: 0, max: 100 }) + '<span class="muted">%</span>', 'opacity', n)}
    ${row(T('f.tint'), colF('tint', tint), 'tint', n)}
    ${row(T('f.blend'), `<select data-blend data-doc="blending" title="${esc(T('blend.tip'))}">${blendOptions(n.blend)}</select>`)}
    ${s.fill !== undefined ? `<div class="sect sm">${esc(T('insp.look'))}</div>${row(n.type === 'text' ? T('f.colour') : T('f.fill'), s.grad || s.pat ? `<div class="cf"><input type="checkbox" data-on="fill" checked></div>` : colF('fill', s.fill, n.type !== 'text'))}${G.gradHtml(n, row)}` : ''}
    ${s.stroke !== undefined ? row(T('f.stroke'), colF('stroke', s.stroke, true) + (s.stroke ? numF('strokeW', 'px', s.strokeW, { min: 0 }) : '')) : ''}
    ${n.type === 'rect' ? row(T('f.corners'), [0, 1, 2, 3].map((i) => numF('r' + i, '', s.radius[i], { min: 0 })).join('')) : ''}
    ${n.shape && SHAPES[n.shape.kind] ? `<div class="sect sm">${esc(T('shape.' + n.shape.kind))}</div>${Object.entries(SHAPES[n.shape.kind].f || {}).map(([k, [a, b, st]]) => row(T('sf.' + k), `<input type="range" min="${a}" max="${Math.min(b, k === 'gap' || k === 'radius' || k === 'cut' ? 100 : b)}" step="${st}" value="${n.shape[k]}" data-shr="${k}"><input type="number" class="shn" min="${a}" max="${b}" step="${st}" value="${n.shape[k]}" data-shn="${k}">`)).join('')}` : ''}
    ${n.type === 'path' && !SHAPES[n.shape?.kind]?.line && !n.shape?.columns ? row(T('f.corners'), numF('cr', 'px', cornerOf(n), { min: 0 }) + `<button class="icb" data-sharp title="${esc(T('tip.unround'))}">${esc(T('f.unround'))}</button>`) : ''}
    ${n.type === 'text' ? `<textarea data-t="text" rows="3">${esc(n.text)}</textarea>${row(T('f.font'), `<select data-font>${[...new Set([...families(), ...FONTS, 'Segoe UI', 'Arial', s.font])].map((f) => `<option ${f === s.font ? 'selected' : ''}>${esc(f)}</option>`).join('')}<option value="…">${esc(T('f.other_font'))}</option><option value="+">${esc(T('f.font_file'))}</option></select>`)}${row(T('f.size'), numF('size', 'px', s.size, { min: 1 }) + `<label class="ck"><input type="checkbox" data-bold ${s.bold ? 'checked' : ''}> ${esc(T('f.bold'))}</label>`)}${row(T('f.align'), `<select data-al>${['left', 'centre', 'right'].map((a, i) => `<option value="${i}" ${s.align === i ? 'selected' : ''}>${esc(T('align.' + a))}</option>`).join('')}</select>`)}` : ''}
    ${n.type === 'image' ? `<div class="row uib"><button data-trace data-doc="image-trace" title="${esc(T('tr.tip'))} (Ctrl+Shift+T)">${ic('image-to-shape', 14)} ${esc(T('tr.title'))}…</button><button data-cutout data-doc="cutout" title="${esc(T('cut3.tip'))} (Ctrl+Shift+K)">${ic('scissors-line-dashed', 14)} ${esc(T('cut3.title'))}…</button></div>` : n.type === 'group' && n.children.some((k) => k.cut) ? `<button class="wide" data-cutout>${ic('scissors-line-dashed', 14)} ${esc(T('cut3.again'))}…</button>` : ''}
    ${CU.useHtml(n, row)}
    ${EX.inspectorHtml(n, row)}
    ${n.type === 'use' ? '' : SH.inspectorHtml(n, S, row, numF, value)}
    ${S.length === 1 ? SU.inspectorHtml(n, row) : ''}
    ${S.length === 1 && CV.tool !== 'puppet' ? PW.inspectorHtml(n) : ''}
    ${A.inspectorHtml(n, row)}
    ${keyBox()}`;
  wire(el, n); EX.wire(el, n, S); if (S.length === 1) { PW.wire(el, n); SU.wire(el, n, anim); V3.wire(el, n); } G.wireGrad(el, n, S); CU.wire(el, n, S); if (n.type !== 'use') SH.wireInspector(el, n, S, toShaders); A.wireInspector(el, n, S);
}
/** the radius of the corners you picked (or of the first one that has any) */
const picked = () => (CV.tool === 'points' && CV.pts.size ? CV.pts : null), cornerOf = (n) => { const L = parts(n.path).flatMap((o) => o.pts), S = picked(); return (S ? L.find((q, i) => S.has(i)) : L.find((q) => q.r))?.r || 0; };
/** the easing of the selected keys */
function keyBox() {
  if (!P.motion || !P.keys.length) return ''; const e = P.keys[0].k.e, name = Object.entries(EASES).find(([, v]) => String(v) === String(e))?.[0] || 'custom';
  return `<div class="sect sm">${esc(P.keys.length > 1 ? T('insp.keys', { n: P.keys.length }) : T('insp.key'))}</div>${row(T('f.easing'), `<select data-ease data-doc="easing">${[...Object.keys(EASES), 'custom'].map((k) => `<option value="${k}" ${k === name ? 'selected' : ''}>${esc(T('ease.' + k))}</option>`).join('')}</select>`)}${e === 'hold' ? '' : `<canvas data-curve data-doc="easing" width="440" height="440" title="${esc(T('tip.curve'))}"></canvas>`}`;
}
function curve(cv) {
  const c = cv.getContext('2d'), M = 130, S = 180, X = (v) => M + v * S, Y = (v) => M + (1 - v) * S, st = getComputedStyle(document.documentElement), acc = st.getPropertyValue('--acc');
  const draw = () => { const e = P.keys[0].k.e; c.clearRect(0, 0, 440, 440); c.lineWidth = 1; c.strokeStyle = '#8885'; c.strokeRect(M, M, S, S); c.lineWidth = 2; c.strokeStyle = '#999'; for (const [a, b, x, y] of [[0, 0, e[0], e[1]], [1, 1, e[2], e[3]]]) { c.beginPath(); c.moveTo(X(a), Y(b)); c.lineTo(X(x), Y(y)); c.stroke(); } c.lineWidth = 5; c.strokeStyle = acc; c.beginPath(); c.moveTo(X(0), Y(0)); c.bezierCurveTo(X(e[0]), Y(e[1]), X(e[2]), Y(e[3]), X(1), Y(1)); c.stroke(); c.fillStyle = '#fff'; for (const i of [0, 2]) { c.beginPath(); c.arc(X(e[i]), Y(e[i + 1]), 9, 0, 7); c.fill(); } };
  const at = (ev) => { const b = cv.getBoundingClientRect(), k = 440 / b.width; return [((ev.clientX - b.left) * k - M) / S, 1 - ((ev.clientY - b.top) * k - M) / S]; }; let h = null;
  cv.onpointerdown = (ev) => { const [x, y] = at(ev), e = P.keys[0].k.e; h = Math.hypot(x - e[0], y - e[1]) < Math.hypot(x - e[2], y - e[3]) ? 0 : 2; checkpoint(); cv.setPointerCapture(ev.pointerId); cv.onpointermove(ev); };
  cv.onpointermove = (ev) => { if (h === null) return; const [x, y] = at(ev), e = [...P.keys[0].k.e]; e[h] = +Math.max(0, Math.min(1, x)).toFixed(3); e[h + 1] = +Math.max(-0.65, Math.min(1.65, y)).toFixed(3); for (const { k } of P.keys) k.e = [...e]; draw(); redraw(); };
  cv.onpointerup = () => { h = null; changed(); }; draw();
}
function wire(el, n) {
  const tb = $('[data-trace]', el); if (tb) tb.onclick = traceSelected; const cb = $('[data-cutout]', el); if (cb) cb.onclick = openCutout;
  const S = selected(), p = piece(), each = (f, tag) => { checkpoint(tag); S.forEach(f); changed(); };
  const num = { x: (v) => (q) => setValue(q, 'position', [v, value(q, 'position')[1]]), y: (v) => (q) => setValue(q, 'position', [value(q, 'position')[0], v]), sx: (v) => (q) => setValue(q, 'scale', along(value(q, 'scale'), 0, v / 100, linked('scale'))), sy: (v) => (q) => setValue(q, 'scale', along(value(q, 'scale'), 1, v / 100, linked('scale'))), rot: (v) => (q) => setValue(q, 'rotation', [v * Math.PI / 180]), op: (v) => (q) => setValue(q, 'opacity', [Math.max(0, Math.min(1, v / 100))]),
    cr: (v) => (q) => { if (/^(rect|path)$/.test(q.type)) setCorners(q, v, picked() && ptsOf(q)); }, w: (v) => (q) => sizeTo(q, ...along([q.w, q.h], 0, v, linked('size')).map((x) => Math.max(1, x))), h: (v) => (q) => sizeTo(q, ...along([q.w, q.h], 1, v, linked('size')).map((x) => Math.max(1, x))), strokeW: (v) => (q) => { if (q.style.stroke) q.style.strokeW = v; }, size: (v) => (q) => { if (q.type === 'text') { q.style.size = v; fitText(q); } }, ...Object.fromEntries([0, 1, 2, 3].map((i) => ['r' + i, (v) => (q) => { if (q.type === 'rect') q.style.radius[i] = v; }])) };
  const sizeTo = (q, w, h) => { if (/^(group|text|use)$/.test(q.type)) return; if (q.shape) q.path = shapePathOf(q.shape, w, h); else if (q.path && q.slice) q.path = slicePath(q.path, q.slice.m, q.w, q.h, w, h); else if (q.path) scalePath(q.path, w / q.w, h / q.h); q.w = w; q.h = h; };
  wireLinks(el, () => renderInspector(el)); $$('[data-f]:not([data-f^="fx:"])', el).forEach((i) => { i.onchange = () => { let v = +i.value; if (!Number.isFinite(v)) return renderInspector(el); if (i.min !== '') v = Math.max(+i.min, v); const k = i.dataset.f; if (k === 'pw' || k === 'ph') { checkpoint(); p[k[1]] = Math.round(v); changed(); } else each(num[k](v)); }; });
  const shp = (k, v, end) => { checkpoint('shape' + k); S.forEach((q) => { if (q.shape && SHAPES[q.shape.kind].f?.[k]) { q.shape[k] = v; q.path = shapePathOf(q.shape, q.w, q.h); } }); if (end) changed(); else { P.dirty = true; redraw(); } }; $$('[data-shr]', el).forEach((i) => { const t = i.nextElementSibling; i.oninput = () => { t.value = i.value; shp(i.dataset.shr, +i.value); }; i.onchange = () => shp(i.dataset.shr, +i.value, true); t.onchange = () => shp(i.dataset.shr, Math.max(+t.min, Math.min(+t.max, +t.value || 0)), true); });
  wireFlip(el); const us = $('[data-sharp]', el); if (us) us.onclick = () => { checkpoint(); let k = 0; for (const q of S) if (q.type === 'path') { const all = parts(q.path).flatMap((o) => o.pts), only = picked() && new Set(all.filter((_, i) => ptsOf(q).has(i))); k += sharpen(q.path, only); parts(q.path).flatMap((o) => o.pts).forEach((o) => { if (o.r && (!only || only.has(o))) { delete o.r; k++; } }); delete q.shape; } if (k) { CV.pts.clear(); CV.more.clear(); changed(); } else { dropCheckpoint(); toast(T('msg.no_round'), 'warn'); } };
  const setCol = (id, c) => { if (id === 'bg') { p.bg = c; delete p.sw; } else S.forEach((q) => { if (id === 'tint') setValue(q, 'tint', c.slice(0, 3)); else if (q.style[id] !== undefined) { q.style[id] = c && [...c]; letGo(q, id); if (id === 'fill' && !c) delete q.style.grad; } }); }, getCol = (id) => id === 'bg' ? p.bg : id === 'tint' ? value(n, 'tint') : n.style[id];
  $$('[data-c]', el).forEach((i) => { const id = i.dataset.c; i.oninput = () => { checkpoint('col' + id); setCol(id, [...rgbOf(i.value), getCol(id)?.[3] ?? 1]); P.dirty = true; redraw(); }; i.onchange = () => changed(); });
  $$('[data-a]', el).forEach((i) => { i.onchange = () => { checkpoint(); setCol(i.dataset.a, [...getCol(i.dataset.a).slice(0, 3), Math.max(0, Math.min(1, i.value / 100))]); changed(); }; });
  $$('[data-on]', el).forEach((i) => { i.onchange = () => { checkpoint(); setCol(i.dataset.on, i.checked ? (i.dataset.on === 'stroke' ? [1, 1, 1, 1] : i.dataset.on === 'bg' ? [0.1, 0.1, 0.12, 1] : [0.58, 0.455, 0.84, 1]) : null); changed(); }; });
  $$('[data-k]', el).forEach((b) => { b.onclick = () => { const prop = b.dataset.k; checkpoint(); const had = hasKey(n, prop); S.forEach((q) => { if (hasKey(q, prop) === had) toggleKey(q, prop); }); changed(); }; });
  $$('[data-pv]', el).forEach((i) => { i.onclick = () => each((q) => movePivot(q, i.dataset.pv.split(',').map(Number))); });
  const t = (k, f) => { const i = $(`[data-t="${k}"]`, el); if (i) i.onchange = () => f(i.value); }; t('name', (v) => { if (v.trim()) { checkpoint(); p.name = v.trim(); changed(); } }); t('nname', (v) => { if (v.trim()) { checkpoint(); n.name = v.trim(); changed(); } }); t('text', (v) => { checkpoint(); n.text = v; fitText(n); changed(); });
  const q = (s, f) => { const i = $(s, el); if (i) i.onchange = () => f(i); }; q('[data-comp]', (i) => { checkpoint(); if (i.checked) p.comp = true; else delete p.comp; changed(); }); q('[data-clip]', (i) => { checkpoint(); p.clip = i.checked; changed(); }); const txt = (f) => each((x) => { if (x.type === 'text') { f(x); fitText(x); } });
  q('[data-blend]', (i) => each((x) => { if (i.value === 'normal') delete x.blend; else x.blend = i.value; }));
  q('[data-bold]', (i) => txt((x) => { x.style.bold = i.checked; })); q('[data-al]', (i) => txt((x) => { x.style.align = +i.value; }));
  q('[data-font]', async (i) => { let f = i.value; if (f === '+') { const g = await pickFile('.ttf,.otf,.woff,.woff2'); if (!g || !await bringFont(g.name, new Uint8Array(await g.arrayBuffer()))) renderInspector(el); return; } if (f === '…') { let L = []; try { L = [...new Set((await queryLocalFonts()).map((x) => x.family))].sort(); } catch { /* asked for a name instead */ } const r = await ask(T('f.font'), [L.length ? { label: T('f.font'), value: n.style.font, options: L } : { label: T('f.font'), value: n.style.font }]); if (!r?.[0].trim()) return renderInspector(el); f = r[0].trim(); } await loadFont(f); txt((x) => { x.style.font = f; }); });
  q('[data-ease]', (i) => { if (i.value === 'custom') return; checkpoint(); for (const { k } of P.keys) k.e = structuredClone(EASES[i.value]); changed(); }); const cv = $('[data-curve]', el); if (cv) curve(cv);
}
/** a font file into the project, and on the selected texts. → its family */
export async function bringFont(name, bytes) {
  checkpoint(); const r = keepFont(P.doc, newId('f'), name, bytes); if ((await useFonts()).length) { delete P.doc.assets[r.id]; dropCheckpoint(); toast(T('err.font', { name }), 'warn'); return null; }
  const L = selected().filter((n) => n.type === 'text'); for (const n of L) { n.style.font = r.family; n.style.bold = false; fitText(n); } changed(); if (!L.length) toast(T('msg.font', { name: r.family })); return r.family;
}
export const loadFont = (f) => Promise.all([400, 700].map((w) => document.fonts.load(`${w} 20px "${f}"`))).catch(() => { });
