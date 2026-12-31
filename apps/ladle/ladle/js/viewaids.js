// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Rulers, guides, the grid, and what the canvas snaps to. Guides belong to an artboard (piece.guides = { v: [x], h: [y] }), the grid's size to the project (doc.grid = { size, main }), the switches to this computer.
import { SET, setSetting, ask, toast } from './ui.js';
import { P, piece, emit, local, checkpoint, changed } from './core/doc.js';
import { mul, ID, boundsOf, corners } from './core/geom.js';
import { outline } from './core/outline.js';
import * as S from './core/snap.js';
import { T } from './text.js';
export const R = 18;
const DEF = { rulers: true, grid: false, guides: true, lock: false, snap: true, shapes: true, toGuides: true, toGrid: true };
export const on = (k) => ({ ...DEF, ...(SET.view || {}) })[k];
export const toggle = (k) => { setSetting('view', { ...(SET.view || {}), [k]: !on(k) }); emit('aids'); };
export const grid = () => ({ size: 8, main: 8, ...(P.doc.grid || {}) });
export async function gridDialog() { const g = grid(), r = await ask(T('aid.grid_size'), [{ label: T('aid.every'), type: 'number', value: g.size }, { label: T('aid.main'), type: 'number', value: g.main }]); if (!r) return; const s = Math.max(1, +r[0] || g.size), m = Math.max(1, Math.round(+r[1] || g.main)); checkpoint(); P.doc.grid = { size: s, main: m }; if (!on('grid')) toggle('grid'); changed(); }
/** where the rulers start counting: a point of the artboard (piece.origin), its corner without one */
export const origin = () => piece()?.origin || [0, 0];
/** the marks of the rulers at this zoom: { step: with a number, sub: the small ones } */
export const marksOf = (z) => { const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((s) => s * z >= 55) || 20000; return { step, sub: step / (/^[25]/.test(String(step)) && step % 5 !== 0 ? 4 : 5) }; };
/** a place on the nearest mark of the rulers. c = 0 across, 1 down */
export const toMark = (v, c, z) => { const o = origin()[c], { sub } = marksOf(z); return o + Math.round((v - o) / sub) * sub; };
export const resetOrigin = () => { if (!piece()?.origin) return; checkpoint(); delete piece().origin; changed(); };
export const guides = () => piece()?.guides || { v: [], h: [] };
export const clearGuides = () => { checkpoint(); delete piece().guides; changed(); };
let held = null;   // the guides that were copied, with the size of their artboard; they stay when another project opens
const some = (p) => !!(p?.guides?.v.length || p?.guides?.h.length), few = (L) => [...new Set(L.map((v) => +v.toFixed(3)))];
/** adds guides g to artboard p; one that is already there stays one */
const addTo = (p, g, kx = 1, ky = 1) => { const o = p.guides || { v: [], h: [] }; p.guides = { v: few([...o.v, ...g.v.map((v) => v * kx)]), h: few([...o.h, ...g.h.map((v) => v * ky)]) }; };
export const copyGuides = (p) => { held = { w: p.w, h: p.h, g: structuredClone(p.guides) }; toast(T('aid.copied', { n: held.g.v.length + held.g.h.length })); };
export const pasteGuides = (p, fit = false) => { if (!held) return; checkpoint(); addTo(p, held.g, fit ? p.w / held.w : 1, fit ? p.h / held.h : 1); if (!on('guides')) toggle('guides'); changed(); };
export const guidesToAll = (p) => { const L = P.doc.pieces.filter((q) => q !== p && !q.pat && !q.comp); checkpoint(); for (const q of L) addTo(q, p.guides); changed(); toast(T('aid.to_all_done', { n: L.length })); };
export const guideItems = (p) => [[T('aid.copy'), () => copyGuides(p), '', !some(p), false, 'copy'], [T('aid.paste'), () => pasteGuides(p), '', !p || !held, false, 'clipboard-paste'], ...(p && held && (held.w !== p.w || held.h !== p.h) ? [[T('aid.paste_fit'), () => pasteGuides(p, true), '', false, false, 'scaling']] : []), [T('aid.to_all'), () => guidesToAll(p), '', !some(p) || P.doc.pieces.filter((q) => !q.pat && !q.comp).length < 2, false, 'layers']];
export const items = () => [[T('aid.rulers'), () => toggle('rulers'), 'Ctrl+R', false, on('rulers'), 'ruler'], [T('aid.guides'), () => toggle('guides'), 'Ctrl+;', false, on('guides')], [T('aid.origin'), resetOrigin, '', !piece()?.origin], [T('aid.lock'), () => toggle('lock'), '', !on('guides'), on('lock'), 'lock'], ...guideItems(piece()), [T('aid.clear'), clearGuides, '', !guides().v.length && !guides().h.length, false, 'trash-2'], [T('aid.grid'), () => toggle('grid'), "Ctrl+'", false, on('grid'), 'grid-3x3'], [T('aid.grid_size') + '…', gridDialog], null,
  [T('aid.snap'), () => toggle('snap'), 'Ctrl+U', false, on('snap'), 'magnet'], ['   ' + T('aid.to_shapes'), () => toggle('shapes'), '', !on('snap'), on('shapes')], ['   ' + T('aid.to_guides'), () => toggle('toGuides'), '', !on('snap'), on('toGuides')], ['   ' + T('aid.to_grid'), () => toggle('toGrid'), '', !on('snap'), on('toGrid')]];

// ---------------------------------------------------------------- snapping
/** the visible layers that are not in `skip`, as outlines; `see` = the part of the artboard on screen */
export function targets(skip = new Set(), see = null, extra = []) {
  const L = [...extra], go = (list, m) => { for (const n of list) { if (!n.visible || skip.has(n.id)) continue; const w = mul(m, local(n)); if (n.type !== 'group') { const b = boundsOf(corners(w, n.w, n.h)); if (!see || (b.x < see.x + see.w && b.x + b.w > see.x && b.y < see.y + see.h && b.y + b.h > see.y)) L.push(S.shape(outline(n, w, true))); } go(n.children, w); } };
  go(piece().nodes, ID); return S.targets(L, piece(), guides());
}
/** the layers that move, in one or many outlines */
export function moving(nodes, world) { const L = [], go = (n, m) => { if (!n.visible) return; if (n.type !== 'group') L.push(outline(n, m, true)); n.children.forEach((c) => go(c, mul(m, local(c)))); }; nodes.forEach((n) => go(n, world(n))); if (L.length <= 24) return L.map(S.shape); const b = boundsOf(L.flatMap((p) => p.pts.map((q) => [q.x, q.y]))); return [S.shape({ closed: true, pts: [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => ({ x, y, i: [0, 0], o: [0, 0] })) })]; }
const opt = (z, o) => ({ tol: 8 / z, shapes: on('shapes'), guides: on('toGuides') && on('guides'), grid: on('grid') && on('toGrid') ? grid().size : 0, ...o });
export const snapMove = (d, M, T_, z, o = {}) => S.snap(d, M, T_, opt(z, o));
export const snapPoint = (p, T_, z, o = {}) => S.snap(p, [S.dotShape([0, 0])], T_, opt(z, o));

// ---------------------------------------------------------------- drawing (ctx in screen pixels, m = the artboard's matrix)
const GUIDE = '#2fc3ee', HIT = '#ff4f9a';
export function drawGrid(ctx, p, m, z) {
  const g = grid(), s = g.size * z, k = s >= 5 ? 1 : s * g.main >= 5 ? g.main : 0; if (!on('grid') || !k) return; const big = Math.max(1, g.main); ctx.save(); ctx.beginPath(); ctx.rect(m[4], m[5], p.w * z, p.h * z); ctx.clip(); ctx.lineWidth = 1;
  const { width, height } = ctx.canvas, line = (n, len, off, far, v) => { for (const main of [false, true]) { ctx.strokeStyle = main ? '#8f9fff66' : '#8f9fff2e'; ctx.beginPath(); for (let i = Math.max(1, Math.floor(-off / s / k)) * k; i * g.size < len; i += k) { if ((i % big === 0) !== main) continue; const x = Math.round(off + i * s) + 0.5; if (x > far) break; if (v) { ctx.moveTo(x, m[5]); ctx.lineTo(x, m[5] + p.h * z); } else { ctx.moveTo(m[4], x); ctx.lineTo(m[4] + p.w * z, x); } } ctx.stroke(); } }; line(0, p.w, m[4], width, true); line(0, p.h, m[5], height, false); ctx.restore();
}
export function drawGuides(ctx, m, z, W, H, hot) { if (!on('guides')) return; const g = guides(); ctx.lineWidth = 1; for (const k of ['v', 'h']) g[k].forEach((v, i) => { ctx.strokeStyle = GUIDE; ctx.globalAlpha = hot?.k === k && hot.i === i ? 1 : 0.75; const x = Math.round((k === 'v' ? m[4] : m[5]) + v * z) + 0.5; ctx.beginPath(); if (k === 'v') { ctx.moveTo(x, 0); ctx.lineTo(x, H); } else { ctx.moveTo(0, x); ctx.lineTo(W, x); } ctx.stroke(); }); ctx.globalAlpha = 1; }
export function guideAt(x, y, m, z) { if (!on('guides') || on('lock') || !piece()) return null; const g = guides(); for (const k of ['v', 'h']) { const i = g[k].findIndex((v) => Math.abs((k === 'v' ? m[4] - x : m[5] - y) + v * z) < 4); if (i >= 0) return { k, i }; } return null; }
/** what the thing you drag is snapped to */
export function drawMarks(ctx, marks, m, z, font) {
  if (!marks?.length) return; ctx.save(); ctx.strokeStyle = ctx.fillStyle = HIT; ctx.lineWidth = 1; const X = (v) => m[4] + v * z, Y = (v) => m[5] + v * z;
  for (const q of marks) { if (q.k === 'gap') { /* the same distance on both sides: a measure on each, with its length */ ctx.lineWidth = 1.5; for (const [a, b] of q.g) { const A = q.c ? Y(a) : X(a), B_ = q.c ? Y(b) : X(b), o = q.c ? X(q.at) : Y(q.at); ctx.beginPath(); for (const [x, y] of [[A, o], [B_, o]]) { const e = 5; if (q.c) { ctx.moveTo(y - e, x); ctx.lineTo(y + e, x); } else { ctx.moveTo(x, y - e); ctx.lineTo(x, y + e); } } if (q.c) { ctx.moveTo(o, A); ctx.lineTo(o, B_); } else { ctx.moveTo(A, o); ctx.lineTo(B_, o); } ctx.stroke(); ctx.font = '11px ' + font; const s = String(+(b - a).toFixed(1)), w = ctx.measureText(s).width + 8, mx = q.c ? o + 7 : (A + B_) / 2 - w / 2, my = q.c ? (A + B_) / 2 - 7 : o + 6; ctx.fillRect(mx, my, w, 15); ctx.fillStyle = '#fff'; ctx.fillText(s, mx + 4, my + 11); ctx.fillStyle = HIT; } continue; }
    if (q.k === 'v' || q.k === 'h') { ctx.beginPath(); if (q.k === 'v') { ctx.moveTo(X(q.v), Y(q.a) - 6); ctx.lineTo(X(q.v), Y(q.b) + 6); } else { ctx.moveTo(X(q.a) - 6, Y(q.v)); ctx.lineTo(X(q.b) + 6, Y(q.v)); } ctx.stroke(); continue; } const x = X(q.p[0]), y = Y(q.p[1]);
    if (q.t) { const l = q.k === 'touch' ? 26 : 12; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - q.t[0] * l, y - q.t[1] * l); ctx.lineTo(x + q.t[0] * l, y + q.t[1] * l); ctx.stroke(); } ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.stroke(); ctx.lineWidth = 1; ctx.font = '11px ' + font; const s = T('aid.' + q.k), w = ctx.measureText(s).width; ctx.globalAlpha = 0.92; ctx.fillRect(x + 9, y - 21, w + 8, 15); ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.fillText(s, x + 13, y - 10); ctx.fillStyle = HIT; }
  ctx.restore();
}
export function drawRulers(ctx, m, z, W, H, c, mouse, sel) {
  if (!on('rulers') || !piece()) return; ctx.save(); ctx.lineWidth = 1; ctx.font = '9px ' + c.font; ctx.fillStyle = c.header; ctx.fillRect(0, 0, W, R); ctx.fillRect(0, 0, R, H); const { step, sub } = marksOf(z), [ox, oy] = origin();
  if (sel) { ctx.fillStyle = c.acc; ctx.globalAlpha = 0.3; ctx.fillRect(Math.max(R, m[4] + sel.x * z), 0, sel.w * z, R); ctx.fillRect(0, Math.max(R, m[5] + sel.y * z), R, sel.h * z); ctx.globalAlpha = 1; }
  for (const v of [false, true]) { const o = v ? m[5] + oy * z : m[4] + ox * z, far = v ? H : W; ctx.save(); ctx.beginPath(); ctx.rect(v ? 0 : R, v ? R : 0, v ? R : W, v ? H : R); ctx.clip(); ctx.beginPath(); ctx.strokeStyle = c.muted; ctx.fillStyle = c.text; for (let i = Math.floor((R - o) / z / sub) - 1; o + i * sub * z < far; i++) { const x = Math.round(o + i * sub * z) + 0.5, main = Math.abs(i * sub / step - Math.round(i * sub / step)) < 1e-6, l = main ? R : 5; if (v) { ctx.moveTo(R - l, x); ctx.lineTo(R, x); } else { ctx.moveTo(x, R - l); ctx.lineTo(x, R); } if (main) { const s = String(Math.round(i * sub * 100) / 100); if (v) { ctx.save(); ctx.translate(9, x + 3); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'right'; ctx.fillText(s, 0, 0); ctx.restore(); } else ctx.fillText(s, x + 3, 9); } } ctx.globalAlpha = 0.7; ctx.stroke(); ctx.globalAlpha = 1; if (mouse) { ctx.strokeStyle = c.acc; ctx.beginPath(); const x = Math.round(mouse[v ? 1 : 0]) + 0.5; if (v) { ctx.moveTo(0, x); ctx.lineTo(R, x); } else { ctx.moveTo(x, 0); ctx.lineTo(x, R); } ctx.stroke(); } ctx.restore(); }
  ctx.fillStyle = c.header; ctx.fillRect(0, 0, R, R); ctx.strokeStyle = c.line; ctx.beginPath(); ctx.moveTo(R + 0.5, 0); ctx.lineTo(R + 0.5, H); ctx.moveTo(0, R + 0.5); ctx.lineTo(W, R + 0.5); ctx.stroke(); ctx.strokeStyle = piece().origin ? c.acc : c.muted; ctx.beginPath(); ctx.moveTo(9.5, 4); ctx.lineTo(9.5, 15); ctx.moveTo(4, 9.5); ctx.lineTo(15, 9.5); ctx.stroke(); ctx.restore();
}
