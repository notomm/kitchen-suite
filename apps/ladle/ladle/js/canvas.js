// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The canvas: artboards on a pasteboard, the drawing tools, selecting, moving, resizing, rotating and editing points.
import { $, toast, SET, setSetting, ask } from './ui.js';
import { P, on, emit, piece, find, local as localM, selected, topSelected, select, setPiece, newNode, newPiece, uniqueName, nodeNames, value, setValue, world, parentWorld, checkpoint, dropCheckpoint, changed, posed, nodeBounds, removeNodes } from './core/doc.js';
import { mul, inv, apply, corners, boundsOf, pathBounds, scalePath, segments, parts, pathD } from './core/geom.js';
import { rebox, newGrad } from './core/gradient.js';
import { drawPiece, drawNode, shapePath, fitText, fontOf, textLayout, lettersOf, css } from './render.js';
import * as AID from './viewaids.js';
import { shape } from './core/snap.js';
import { SHAPE, toPath, outline, leaves, setShape, toParent, space } from './core/outline.js';
import { SHAPES, shapePathOf, defaults } from './core/shapes.js';
import { quad, convex, warpPath } from './core/warp.js';
import { outlineText } from './pathops.js';
import * as BP from './boardpaint.js';
import { slicePath } from './core/extras.js';
import { relax, brush, unrelax } from './core/tidy.js';
import { hasPins, meshOf, poseOf, under as unbend } from './core/puppet.js';
import * as PW from './puppetui.js';
import * as BU from './builderui.js';
import * as PN from './penui.js';
import { LAYS } from './core/pattern.js';
import * as V3 from './stageui.js';
import { T } from './text.js';

export const V = { x: 60, y: 60, z: 1, tool: 'select', auto: true, grad: false, preview: null, shape: defaults('polygon'), warp: 'persp', pts: new Set(), more: new Map(), menu: null };   // grad = the handles are those of the gradient
let cv, ctx, W = 0, H = 0, raf = 0, drag = null, pen = null, edit = null, hover = null, marks = null, mouse = null, hot = null, T0 = null, warp = null;   // marks = what is snapped now, T0 = what a point about to be placed can snap to
const style = (k) => getComputedStyle(document.documentElement).getPropertyValue('--' + k).trim() || '#888';
const view = () => [V.z, 0, 0, V.z, V.x, V.y];
const pieceM = (p) => mul(view(), [1, 0, 0, 1, p.x, p.y]);
export const nodeM = (n) => mul(pieceM(piece()), world(n));
export const toBoard = (x, y) => apply(inv(view()), x, y);
export const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

const cursorOf = (t) => t === 'hand' ? 'grab' : t === 'select' || t === 'points' ? 'default' : t === 'text' ? 'text' : t === 'smooth' || t === 'paint' ? 'none' : 'crosshair';
export const showPiece = (id) => { setPiece(id); emit('piece'); };
/** only the finished artboard: cropped to its edges, without guides, rulers, names and selection. The mouse moves the view, nothing else */
export function preview(on = !V.neat) { if (on === !!V.neat || (on && !piece())) return false; if (edit) endText(true); finishPen(false); V.neat = on; cv.style.cursor = on ? 'grab' : cursorOf(V.tool); emit('aids'); emit('tool'); redraw(); return true; }
export function setTool(t) { V.neat = false; PN.leave(); finishPen(false); warp = null; V.pts = new Set(); V.more = new Map(); V.tool = t; BP.turn(t === 'paint'); marks = null; cv.style.cursor = cursorOf(t); emit('tool'); redraw(); }
export function fit(sel = false) {
  const b = sel && P.sel.length ? (() => { const r = boundsOf(selected().flatMap((n) => corners(world(n), n.w, n.h))); return { ...r, x: r.x + piece().x, y: r.y + piece().y }; })() : seenPieces().length ? boundsOf(seenPieces().flatMap((p) => [[p.x, p.y], [p.x + p.w, p.y + p.h]])) : { x: 0, y: 0, w: 1280, h: 720 };
  V.z = Math.min(16, Math.max(0.02, Math.min((W - 100) / Math.max(1, b.w), (H - 110) / Math.max(1, b.h)) * (!sel && piece()?.pat ? 0.5 : 1))); V.x = W / 2 - (b.x + b.w / 2) * V.z; V.y = H / 2 + 8 - (b.y + b.h / 2) * V.z; V.auto = !sel; emit('view'); redraw();
}
export function zoom(k, cx = W / 2, cy = H / 2) { const z = Math.min(64, Math.max(0.02, V.z * k)), r = z / V.z; V.x = cx - (cx - V.x) * r; V.y = cy - (cy - V.y) * r; V.z = z; V.auto = false; emit('view'); redraw(); }

// ---------------------------------------------------------------- drawing
/** the tile of a pattern is alone on the canvas, with itself all around it; on other artboards it does not show */
export const seenPieces = () => { const p = piece(); return p?.pat ? [p] : P.doc.pieces.filter((q) => !q.pat); };
function drawAround(p) {
  const q = P.doc.patterns?.find((x) => x.id === p.pat), L = LAYS[q?.repeat] || LAYS.grid, m = pieceM(p), an = posed(), w = p.w * L.n[0] * V.z, h = p.h * L.n[1] * V.z; ctx.fillStyle = p.bg ? css(p.bg) : checker; if (p.bg && p.bg[3] < 1) { ctx.fillStyle = checker; ctx.fillRect(0, 0, W, H); ctx.fillStyle = css(p.bg); } ctx.fillRect(0, 0, W, H); let i0 = Math.floor(-m[4] / w) - 1, i1 = Math.ceil((W - m[4]) / w) + 1, j0 = Math.floor(-m[5] / h) - 1, j1 = Math.ceil((H - m[5]) / h) + 1; if ((i1 - i0) * (j1 - j0) > 90) { i0 = j0 = -2; i1 = j1 = 2; }
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const [ax, ay, mx, my] of L.at) { ctx.save(); ctx.translate((ax + i * L.n[0]) * p.w * V.z, (ay + j * L.n[1]) * p.h * V.z); ctx.transform(...m); if (mx || my) { ctx.translate(mx ? p.w : 0, my ? p.h : 0); ctx.scale(mx ? -1 : 1, my ? -1 : 1); } drawPiece(ctx, p, an, P.time, { bg: false }); ctx.restore(); }
  ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = style('view'); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(m[4], m[5], p.w * V.z, p.h * V.z); ctx.fill('evenodd'); ctx.restore();
}
let checker = null;
function draw() {
  if (!P.doc) return; const dpr = devicePixelRatio || 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = style('view'); ctx.fillRect(0, 0, W, H);
  if (V.neat && piece()) { const p = piece(), m = pieceM(p); ctx.fillStyle = '#0b0b0b'; ctx.fillRect(0, 0, W, H); ctx.save(); ctx.beginPath(); ctx.rect(m[4], m[5], p.w * V.z, p.h * V.z); ctx.clip(); if (!p.bg) { ctx.fillStyle = style('view'); ctx.fillRect(m[4], m[5], p.w * V.z, p.h * V.z); } ctx.transform(...m); drawPiece(ctx, p, posed(), P.time); ctx.restore(); return; }
  if (!checker) { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); x.fillStyle = '#2a2a2a'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#333'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); checker = ctx.createPattern(c, 'repeat'); }
  const acc = style('acc'); ctx.font = '12px ' + style('font');
  for (const p of seenPieces()) { const m = pieceM(p), cur = p.id === P.cur;
    if (!p.bg) { ctx.fillStyle = checker; ctx.fillRect(m[4], m[5], p.w * V.z, p.h * V.z); }
    if (p.pat) drawAround(p); else { ctx.save(); ctx.transform(...m); drawPiece(ctx, p, cur ? posed() : null, cur ? P.time : 0); ctx.restore(); }
    AID.drawGrid(ctx, p, m, V.z); ctx.lineWidth = 1; ctx.strokeStyle = cur ? acc : '#0008'; ctx.strokeRect(m[4] - 0.5, m[5] - 0.5, p.w * V.z + 1, p.h * V.z + 1); ctx.fillStyle = cur ? acc : '#aaa'; ctx.fillText(p.name, m[4], m[5] - 7); }
  if (!piece()) return; const line = (pts, closed = true) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (closed) ctx.closePath(); ctx.stroke(); };
  ctx.strokeStyle = acc; if (hover && !drag && !P.sel.includes(hover.id) && find(hover.id)) { ctx.lineWidth = 1; line(corners(nodeM(hover), hover.w, hover.h)); }
  ctx.lineWidth = 1.5; for (const n of selected()) line(corners(nodeM(n), n.w, n.h));
  const one = selected().length === 1 ? selected()[0] : null;
  if (one && V.tool === 'select' && !P.playing && !one.locked) { const H = handlesOf(one); ctx.lineWidth = 1; if (H[0]?.c) { const a = H.at(-1); for (const h of H.slice(0, -1)) for (const [w, c] of [[3, '#0008'], [1.5, '#fff']]) { ctx.lineWidth = w; ctx.strokeStyle = c; line([[a.x, a.y], [h.x, h.y]], false); } ctx.strokeStyle = acc; } for (const h of H) { ctx.fillStyle = h.c || (h.k === 'pivot' ? acc : '#fff'); ctx.beginPath(); if (h.c) ctx.arc(h.x, h.y, 6, 0, 7); else if (h.k === 'rot' || h.k === 'pivot') ctx.arc(h.x, h.y, 4, 0, 7); else ctx.rect(h.x - 3.5, h.y - 3.5, 7, 7); if (h.k === 'pivot') { ctx.lineWidth = 3; ctx.strokeStyle = '#0006'; ctx.stroke(); ctx.lineWidth = 1.25; ctx.strokeStyle = '#fff'; } else ctx.fill(); ctx.stroke(); } }
  { const B = scaleBox(); if (B) { ctx.lineWidth = 1; if (!B.single) { ctx.setLineDash([5, 4]); line(corners(B.m, B.w, B.h)); ctx.setLineDash([]); } for (const h of scaleHandles(B)) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.rect(h.x - 4, h.y - 4, 8, 8); ctx.fill(); ctx.stroke(); } if (drag?.kind === 'scale' && mouse) { const [a, b] = drag.k.map((v) => Math.round(v * 100)), t = a === b ? `${a}%` : `${a}% × ${b}%`; ctx.font = '11px ' + style('font'); ctx.fillStyle = '#000b'; ctx.fillRect(mouse[0] + 14, mouse[1] + 14, ctx.measureText(t).width + 10, 17); ctx.fillStyle = '#fff'; ctx.fillText(t, mouse[0] + 19, mouse[1] + 26); } } }
  if (V.tool === 'points' || PN.isPen(V.tool)) for (const q of ptShapes()) { let i = 0; const S = ptsOf(q); parts(pathOf(q)).forEach((p) => { drawPoints(p, nodeM(q), i, S); i += p.pts.length; }); }
  if (one && !P.playing) for (const w of widgets(one)) { ctx.lineWidth = 1.5; ctx.strokeStyle = '#000a'; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(w.x, w.y, 5, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = acc; ctx.beginPath(); ctx.arc(w.x, w.y, 2.2, 0, 7); ctx.fill(); ctx.strokeStyle = acc; }
  if (one?.slice && V.tool === 'select' && !P.playing) { const m = nodeM(one), [l, t, r, b] = one.slice.m, at = (x, y) => apply(m, x, y); ctx.lineWidth = 1; ctx.setLineDash([4, 3]); for (const c of ['#000a', acc]) { ctx.strokeStyle = c; for (const x of [l, one.w - r]) line([at(x, 0), at(x, one.h)], false); for (const y of [t, one.h - b]) line([at(0, y), at(one.w, y)], false); ctx.lineDashOffset = 3; } ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.strokeStyle = acc; }
  if (one?.along) { const m = nodeM(one); ctx.save(); ctx.transform(...m); const q = shapePath({ ...one, type: 'path', path: one.along.path }); ctx.lineWidth = 1 / (Math.hypot(m[0], m[1]) || 1); ctx.strokeStyle = acc; ctx.stroke(q); ctx.restore(); }
  if (V.tool === 'distort') drawWarp(line, acc); if (V.tool === 'puppet') PW.draw(ctx, acc); if (V.tool === 'builder') BU.draw(ctx, pieceM(piece()), acc); if (PN.isPen(V.tool)) PN.draw(ctx, V.tool, acc); if (V.tool === 'three') V3.draw(ctx, acc);
  if (pen) { ctx.save(); const m = pieceM(piece()), q = pen.pts[pen.pts.length - 1]; ctx.strokeStyle = acc; ctx.beginPath(); const s = (x, y) => apply(m, x, y); ctx.moveTo(...s(pen.pts[0].x, pen.pts[0].y));
    for (const [a, b] of segments(pen)) ctx.bezierCurveTo(...s(a.x + a.o[0], a.y + a.o[1]), ...s(b.x + b.i[0], b.y + b.i[1]), ...s(b.x, b.y)); if (pen.at && !drag) ctx.bezierCurveTo(...s(q.x + q.o[0], q.y + q.o[1]), ...s(...pen.at), ...s(...pen.at)); ctx.stroke(); drawPoints(pen, m); ctx.restore(); }
  if (V.preview) for (const { n, path } of V.preview) if (find(n.id)) { const m = nodeM(n); ctx.save(); ctx.transform(...m); const q = shapePath({ ...n, type: 'path', path }); ctx.restore(); ctx.save(); ctx.transform(...m); ctx.lineWidth = 1.5 / (Math.hypot(m[0], m[1]) || 1); ctx.strokeStyle = '#ff4f9a'; ctx.stroke(q); ctx.restore(); parts(path).forEach((p) => drawPoints(p, m)); }
  AID.drawGuides(ctx, pieceM(piece()), V.z, W, H, hot); if (drag?.kind === 'origin' && drag.moved && mouse) { const m = pieceM(piece()), [a, b] = AID.origin(), X = Math.round(m[4] + a * V.z) + 0.5, Y = Math.round(m[5] + b * V.z) + 0.5; ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = acc; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X, 0); ctx.lineTo(X, H); ctx.moveTo(0, Y); ctx.lineTo(W, Y); ctx.stroke(); ctx.restore(); } AID.drawMarks(ctx, marks, pieceM(piece()), V.z, style('font'));
  if ((V.tool === 'smooth' || V.tool === 'paint') && mouse && drag?.kind !== 'pan') for (const [w, c] of [[3, '#0006'], [1.25, '#fff']]) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.beginPath(); ctx.arc(mouse[0], mouse[1], V.tool === 'paint' ? Math.max(1.5, BP.ring() * V.z) : brushR(), 0, 7); ctx.stroke(); }
  if (drag?.kind === 'new') { const g = ghost(drag), m = mul(pieceM(piece()), [1, 0, 0, 1, g.x, g.y]); if (g.type !== 'text') { ctx.save(); ctx.transform(...pieceM(piece())); drawNode(ctx, g, null, 0, [1, 1, 1, 0.55]); ctx.restore(); } ctx.save(); ctx.transform(...m); ctx.strokeStyle = acc; ctx.lineWidth = 1.5 / V.z; ctx.stroke(g.type === 'text' ? shapePath({ ...g, type: 'rect', style: { radius: [0, 0, 0, 0] } }) : shapePath(g)); ctx.restore(); ctx.font = '11px ' + style('font'); const s = g.lineTo ? `${Math.round(Math.hypot(g.w, g.h))}` : `${+g.w.toFixed(1)} × ${+g.h.toFixed(1)}`, [tx, ty] = apply(m, g.w, g.h); ctx.fillStyle = '#000b'; ctx.fillRect(tx + 8, ty + 8, ctx.measureText(s).width + 10, 17); ctx.fillStyle = '#fff'; ctx.fillText(s, tx + 13, ty + 20); }
  if (drag?.kind === 'drop' && mouse && drag.c) { const [a, b] = mouse; ctx.beginPath(); ctx.arc(a, b, 22, 0, 7); ctx.lineWidth = 10; ctx.strokeStyle = css([...drag.c, 1]); ctx.stroke(); ctx.lineWidth = 1; for (const r of [17, 27]) for (const [o, s] of [[0, '#000'], [1, '#fff']]) { ctx.strokeStyle = s; ctx.beginPath(); ctx.arc(a, b, r + o, 0, 7); ctx.stroke(); } }
  if (drag?.box) { const b = drag.box; ctx.lineWidth = 1; ctx.strokeStyle = acc; ctx.strokeRect(b.x, b.y, b.w, b.h); if (drag.kind === 'marquee') { ctx.globalAlpha = 0.12; ctx.fillStyle = acc; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.globalAlpha = 1; } }
  if (AID.on('rulers')) { const S = selected(); AID.drawRulers(ctx, pieceM(piece()), V.z, W, H, { font: style('font'), header: style('header'), text: style('htext'), muted: style('muted'), line: style('line'), acc }, mouse, S.length && S.length < 200 ? boundsOf(S.flatMap((n) => corners(world(n), n.w, n.h))) : null); }
}
function drawPoints(p, m, from = -1, S = V.pts) { const acc = style('acc'); ctx.lineWidth = 1; ctx.strokeStyle = acc; p.pts.forEach((q, qi) => { const c = apply(m, q.x, q.y), sel = from >= 0 && S.has(from + qi); for (const h of [q.i, q.o]) if (h[0] || h[1]) { const e = apply(m, q.x + h[0], q.y + h[1]); ctx.beginPath(); ctx.moveTo(...c); ctx.lineTo(...e); ctx.stroke(); ctx.beginPath(); ctx.arc(e[0], e[1], 3, 0, 7); ctx.fillStyle = acc; ctx.fill(); } ctx.fillStyle = sel ? acc : '#fff'; const z = sel ? 4 : 3; ctx.fillRect(c[0] - z, c[1] - z, 2 * z, 2 * z); ctx.strokeStyle = sel ? '#fff' : acc; ctx.strokeRect(c[0] - z, c[1] - z, 2 * z, 2 * z); ctx.strokeStyle = acc; }); }
const sortedEnd = (g, k) => { const S = [...g.stops].sort((p, q) => p.t - q.t), c = (k === 'a' ? S[0] : S.at(-1)).c; return css([...c.slice(0, 3), 1]); };
const H8 = [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]];
function handlesOf(n) {
  const m = nodeM(n), at = (u, v) => apply(m, u * n.w, v * n.h), g = V.grad && n.style.grad, out = n.type === 'group' || n.type === 'text' || n.type === 'use' ? [] : H8.map(([k, u, v]) => ({ k, u, v, x: at(u, v)[0], y: at(u, v)[1] }));
  if (g) return ['c', 'b', 'a'].filter((k) => g[k]).map((k) => { const [x, y] = at(...g[k]); return { k: 'g' + k, x, y, c: sortedEnd(g, k) }; });
  const c = at(0.5, 0), d = Math.hypot(m[2], m[3]) || 1, s = Math.sign(n.sy || 1); out.push({ k: 'rot', x: c[0] - m[2] / d * 22 * s, y: c[1] - m[3] / d * 22 * s }); const q = at(...n.pivot); out.push({ k: 'pivot', x: q[0], y: q[1] }); return out;
}

/** the box that scales what has no size of its own (groups, texts, copies) and several layers together: { L, m: box → screen, w, h, single } */
function scaleBox() {
  if (V.tool !== 'select' || P.playing || V.grad) return null; const L = topSelected().filter((n) => !n.locked && n.visible); if (!L.length) return null; if (L.length === 1) { const n = L[0]; return /^(group|text|use)$/.test(n.type) && n.w > 0 && n.h > 0 ? { L, m: nodeM(n), w: n.w, h: n.h, single: n } : null; }
  const b = boundsOf(L.flatMap((n) => corners(world(n), n.w, n.h))); return b.w > 0 && b.h > 0 ? { L, m: mul(pieceM(piece()), [1, 0, 0, 1, b.x, b.y]), w: b.w, h: b.h, b, single: null } : null;
}
const scaleHandles = (B) => H8.map(([k, u, v]) => { const [x, y] = apply(B.m, u * B.w, v * B.h); return { k, u, v, x, y }; });
/** a drag of its handles: corners keep the proportions, sides stretch, Alt = from the middle */
function scaleTo(d, x, y, e) {
  const { B, h: { u, v } } = d, mid = e.altKey, ax = mid ? 0.5 : 1 - u, ay = mid ? 0.5 : 1 - v, [lx, ly] = apply(inv(B.m), x, y), kx0 = u === 0.5 ? 1 : (lx / B.w - ax) / (u - ax), ky0 = v === 0.5 ? 1 : (ly / B.h - ay) / (v - ay), turned = !B.single && d.list.some((q) => Math.abs(q.m[1]) + Math.abs(q.m[2]) > 1e-6); let kx = Math.max(0.01, kx0), ky = Math.max(0.01, ky0);
  if (u !== 0.5 && v !== 0.5) { const w = B.w * Math.abs(u - ax), g = B.h * Math.abs(v - ay); kx = ky = Math.max(0.01, (kx0 * w * w + ky0 * g * g) / (w * w + g * g)); } else if (e.shiftKey || turned) kx = ky = u === 0.5 ? ky : kx; d.k = [kx, ky];
  if (B.single) { const { n, sc, pm } = d.list[0]; setValue(n, 'scale', [sc[0] * kx, sc[1] * ky].map((q) => +q.toFixed(5))); const at = apply(B.m, ax * B.w, ay * B.h), now = apply(nodeM(n), ax * B.w, ay * B.h), im = inv(pm), dx = at[0] - now[0], dy = at[1] - now[1], [px, py] = value(n, 'position'); setValue(n, 'position', r3([px + im[0] * dx + im[2] * dy, py + im[1] * dx + im[3] * dy])); }
  else { const A = [B.b.x + ax * B.w, B.b.y + ay * B.h]; for (const q of d.list) { setValue(q.n, 'scale', [q.sc[0] * kx, q.sc[1] * ky].map((z) => +z.toFixed(5))); const dx = (q.at[0] - A[0]) * (kx - 1), dy = (q.at[1] - A[1]) * (ky - 1), im = q.im; setValue(q.n, 'position', r3([q.pos[0] + im[0] * dx + im[2] * dy, q.pos[1] + im[1] * dx + im[3] * dy])); } }
  emit('value');
}
function startScale(e, B, h, x, y) { checkpoint(); drag = { kind: 'scale', B, h, x, y, k: [1, 1], list: B.L.map((n) => { const m = world(n); return { n, m, sc: value(n, 'scale'), pos: value(n, 'position'), at: apply(m, n.pivot[0] * n.w, n.pivot[1] * n.h), im: inv(parentWorld(n)), pm: mul(pieceM(piece()), parentWorld(n)) }; }) }; grab(e); }
/** the arrows of the mouse over a handle */
const ARROWS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'], arrowOf = (h, m) => { const x = (h.u - 0.5) * 2, y = (h.v - 0.5) * 2, a = Math.atan2(m[1] * x + m[3] * y, m[0] * x + m[2] * y); return ARROWS[((Math.round(a / (Math.PI / 4)) % 4) + 4) % 4]; };
// ---------------------------------------------------------------- picking
function inside(n, x, y) {
  const m = nodeM(n), [lx, ly] = apply(inv(m), x, y); if (n.type === 'group') return false; if (n.type === 'view3d') return lx >= 0 && ly >= 0 && lx <= n.w && ly <= n.h; return insideAt(n, lx, ly);
}
/** is the point of the layer painted? With pins: the point of the drawing that is under the mouse now */
export function isInside(n, x, y) { const p = apply(inv(nodeM(n)), x, y); if (hasPins(n)) return !!unbend(meshOf(n), poseOf(n, posed(), P.time), p); if (n.type !== 'group') return inside(n, x, y); for (let h = pick(x, y, true); h; h = find(h.id).parent) if (h === n) return true; return false; }
function insideAt(n, lx, ly) {
  const box = lx >= 0 && ly >= 0 && lx <= n.w && ly <= n.h; if (n.live) return box && BP.solid(n, lx, ly); if (n.along) return lettersOf(n).some((q) => Math.hypot(q.x - lx, q.y - ly) < n.style.size * 0.9); if (n.type === 'text' || n.type === 'image' || n.type === 'use') return box;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); const p = shapePath(n); ctx.lineWidth = Math.max(n.type === 'path' ? n.style.strokeW : 0, 6 / V.z); const r = (n.style.fill && ctx.isPointInPath(p, lx, ly, n.path?.rule || 'nonzero')) || ctx.isPointInStroke(p, lx, ly); ctx.restore(); return r;
}
/** the node under the mouse; `deep` = the exact shape, otherwise the outermost group (or the one inside the selected group) */
function pick(x, y, deep = false) {
  const go = (list) => { for (let i = list.length - 1; i >= 0; i--) { const n = list[i]; if (!n.visible || n.locked) continue; if (hasPins(n)) { if (isInside(n, x, y)) return n; continue; } const c = go(n.children); if (c) return c; if (inside(n, x, y)) return n; } return null; };
  let n = piece() && go(piece().nodes); if (!n || deep) return n; const chain = []; for (let q = n; q; q = find(q.id).parent) chain.push(q);
  const i = chain.findIndex((q) => P.sel.includes(q.id)); if (i >= 0) return chain[i]; const near = chain.findIndex((q) => P.sel.some((s) => find(s)?.parent === find(q.id).parent && find(s)?.parent)); return near >= 0 ? chain[near] : chain[chain.length - 1];
}
const pieceAt = (x, y) => { const [bx, by] = toBoard(x, y); return [...seenPieces()].reverse().find((p) => bx >= p.x && by >= p.y - 20 / V.z && bx <= p.x + p.w && by <= p.y + p.h) || null; };
const titleAt = (x, y) => { const [bx, by] = toBoard(x, y); return seenPieces().find((p) => by < p.y && by > p.y - 20 / V.z && bx >= p.x && bx < p.x + Math.max(40 / V.z, p.name.length * 8 / V.z)) || null; };

// ---------------------------------------------------------------- mouse
const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const inPiece = (x, y) => apply(inv(pieceM(piece())), x, y);
const brushR = () => SET.smooth || 24;
const seen = () => { const [x, y] = inPiece(0, 0); return { x, y, w: W / V.z, h: H / V.z }; };
const under = (list) => { const s = new Set(); const go = (n) => { s.add(n.id); n.children.forEach(go); }; list.forEach(go); return s; };
const fresh = () => (T0 ||= AID.targets(new Set(), seen(), pen ? [ownPoints(pen, null, [1, 0, 0, 1, 0, 0])] : []));
/** the other points of the path that is being drawn or edited */
function ownPoints(p, q, m) { const N = parts(p).flatMap((s) => s.pts).filter((o) => o !== q).map((o) => apply(m, o.x, o.y)); return { b: { x: N[0]?.[0] ?? -1e9, y: N[0]?.[1] ?? -1e9, w: 0, h: 0 }, segs: [], nodes: N }; }
/** where a point goes: snapped, or on whole pixels (Alt: exactly under the mouse). Ctrl = no snapping. → [x, y] in the artboard, .x .y = set by a rule */
function put(e, x, y, L, o = {}) { const p = inPiece(x, y), k = o.step || 1, round = (v) => (e.altKey && !o.whole ? v : Math.round(v / k) * k); marks = null; if (!AID.on('snap') || e.ctrlKey || e.metaKey) return Object.assign(p.map(round), { x: false, y: false }); const r = AID.snapPoint(p, L, V.z, o.hold ? { hold: o.hold } : {}); marks = r.marks; return Object.assign([r.x ? +r.d[0].toFixed(3) : round(r.d[0]), r.y ? +r.d[1].toFixed(3) : round(r.d[1])], { x: r.x, y: r.y }); }
const pathOf = (n) => { if (n.type === 'path') return n.path; const c = { ...n, style: { ...n.style } }; toPath(c); return c.path; };
const flatPts = (p) => parts(p).flatMap((o) => o.pts);
/** the round handles inside the corners. With Edit points they belong to the points you picked, otherwise to all corners */
function widgets(n) {
  if (!/^(select|points)$/.test(V.tool) || V.grad || n.locked || P.motion || !/^(rect|path)$/.test(n.type) || (n.shape && SHAPES[n.shape.kind]?.line)) return []; const m = nodeM(n), k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])), out = [], path = pathOf(n), all = flatPts(path); if (all.length > (V.tool === 'points' && V.pts.size ? 4000 : 40) || Math.min(n.w, n.h) * k < 46) return []; let i = 0;
  for (const o of parts(path)) { const N = o.pts.length; o.pts.forEach((q, j) => { const id = i + j; if ((!o.closed && (!j || j === N - 1)) || (V.tool === 'points' && V.pts.size && !V.pts.has(id))) return; const a = o.pts[(j - 1 + N) % N], b = o.pts[(j + 1) % N], c = apply(m, q.x, q.y), to = (h, z, g) => { const p = h[0] || h[1] ? [q.x + h[0], q.y + h[1]] : g[0] || g[1] ? [z.x + g[0], z.y + g[1]] : [z.x, z.y], s = apply(m, ...p), l = Math.hypot(s[0] - c[0], s[1] - c[1]) || 1; return [(s[0] - c[0]) / l, (s[1] - c[1]) / l]; }, u = to(q.i, a, a.o), v = to(q.o, b, b.i), bx = u[0] + v[0], by = u[1] + v[1], l = Math.hypot(bx, by); if (l < 0.25) return; const r = (q.r || 0) * k, d = 17 + Math.min(r, Math.min(n.w, n.h) * k / 2); out.push({ id, x: c[0] + bx / l * d, y: c[1] + by / l * d, c, dir: [bx / l, by / l], r: q.r || 0, k }); }); i += N; }
  return out;
}
/** sets the radius of corners (ids = which points; none = all) */
export function setCorners(n, r, ids = null) { r = Math.max(0, +r.toFixed(2)); if (n.type === 'rect') { r = Math.min(r, n.w / 2, n.h / 2); n.style.radius = n.style.radius.map((v, i) => (!ids || ids.has(i) ? r : v)); return; } delete n.shape; flatPts(n.path).forEach((q, i) => { if (ids && !ids.has(i)) return; if (r) q.r = r; else delete q.r; }); }
/** the shape that is being drawn, as a layer that is not in the project yet */
function ghost(d) {
  const a = d.p0, b = d.p1, f = (v) => +v.toFixed(3), x = f(Math.min(a[0], b[0])), y = f(Math.min(a[1], b[1])), w = Math.max(1, f(Math.abs(b[0] - a[0]))), h = Math.max(1, f(Math.abs(b[1] - a[1])));
  if (d.type === 'line') { const n = newNode('path', { name: T('type.line'), x, y, w, h, path: { closed: false, pts: [a, b].map((p) => ({ x: f(p[0] - x), y: f(p[1] - y), i: [0, 0], o: [0, 0] })) } }); n.style = { ...n.style, fill: null, stroke: n.style.fill }; n.lineTo = true; return n; }
  if (d.type === 'shape') { const S = SHAPES[V.shape.kind], n = newNode('path', { name: T('shape.' + V.shape.kind), x, y, w, h, path: shapePathOf(V.shape, w, h), shape: structuredClone(V.shape) }); if (S.line) n.style = { ...n.style, fill: null, stroke: n.style.fill, strokeW: 2 }; return n; } return newNode(d.type, { name: T('type.' + d.type), x, y, w, h });
}
export const drawingShape = () => drag?.kind === 'new' && drag.type === 'shape';
/** arrow keys while a shape is being drawn: more or fewer columns, rows, sides… */
export function tweakShape(dx, dy) { const F = Object.entries(SHAPES[V.shape.kind].f || {}); if (!F.length) return; const [k, [a, b, s]] = dy && F.length > 1 && /columns|rings/.test(F[0][0]) ? F[1] : F[0]; V.shape[k] = Math.max(a, Math.min(b, V.shape[k] + (dx || dy) * s)); redraw(); }

// ---------------------------------------------------------------- distort: perspective, free corners, skew
/** the four corners of what is selected, in the artboard; kept while you stay in the tool, so you can go on from where you were */
function warpNow() { if (drag?.kind === 'warp') return drag.w; const n = topSelected().length === 1 ? topSelected()[0] : null; if (!n || n.locked || /^(image|use)$/.test(n.type)) return null; if (warp?.n === n && warp.stamp === JSON.stringify([n.x, n.y, n.w, n.h, n.rot, n.sx, n.sy, n.type])) return warp; const Q = corners(world(n), n.w, n.h); return (warp = { n, stamp: JSON.stringify([n.x, n.y, n.w, n.h, n.rot, n.sx, n.sy, n.type]), from: Q.map((q) => [...q]), Q: Q.map((q) => [...q]), src: null }); }
const warpDots = (w) => { const m = pieceM(piece()), S = w.Q.map((q) => apply(m, ...q)); return [...S.map((p, i) => ({ i, p })), ...S.map((p, i) => ({ side: i, p: [(p[0] + S[(i + 1) % 4][0]) / 2, (p[1] + S[(i + 1) % 4][1]) / 2] }))]; };
function drawWarp(line, acc) { const w = warpNow(); if (!w) return; const D = warpDots(w); ctx.strokeStyle = acc; ctx.lineWidth = 1.5; line(D.slice(0, 4).map((d) => d.p)); for (const d of D) { ctx.fillStyle = '#fff'; ctx.beginPath(); if (d.side === undefined) ctx.rect(d.p[0] - 5, d.p[1] - 5, 10, 10); else ctx.arc(d.p[0], d.p[1], 4.5, 0, 7); ctx.fill(); ctx.stroke(); } }
function warpDown(e, x, y) {
  let w = warpNow(), h = w && warpDots(w).find((d) => Math.hypot(d.p[0] - x, d.p[1] - y) < 10); if (!h) { const n = pick(x, y, e.ctrlKey); if (!n && !w) toast(T('warp.need'), 'warn'); return select(n ? [n.id] : []); } checkpoint();
  if (!w.src) { for (const t of leaves([w.n], /^text$/)) outlineText(t); const L = leaves([w.n]); if (!L.length) { dropCheckpoint(); return toast(T('warp.need'), 'warn'); } L.forEach(toPath); w.src = L.map((n) => ({ n, base: structuredClone({ ...n, children: [] }), path: outline(n, space(n)) })); const im = inv([w.from[1][0] - w.from[0][0], w.from[1][1] - w.from[0][1], w.from[3][0] - w.from[0][0], w.from[3][1] - w.from[0][1], ...w.from[0]]); w.unit = (px, py) => apply(im, px, py); }
  drag = { kind: 'warp', w, h, x, y, Q: w.Q.map((q) => [...q]), old: w.src.map((s) => structuredClone({ ...s.n, children: [] })) }; grab(e);
}
function warpMove(d, x, y, e) {
  const w = d.w, Q = d.Q.map((q) => [...q]), dx = (x - d.x) / V.z, dy = (y - d.y) / V.z, add = (i, a, b) => { Q[i] = [Q[i][0] + a, Q[i][1] + b]; }, i = d.h.i, mode = e.shiftKey ? 'free' : V.warp;
  if (i === undefined) { const a = d.h.side, b = (a + 1) % 4; if (mode === 'persp' || mode === 'skew') { /* a side slides along itself: skew */ const u = [d.Q[b][0] - d.Q[a][0], d.Q[b][1] - d.Q[a][1]], l = Math.hypot(...u) || 1, t = (dx * u[0] + dy * u[1]) / l; add(a, u[0] / l * t, u[1] / l * t); add(b, u[0] / l * t, u[1] / l * t); } else { add(a, dx, dy); add(b, dx, dy); } }
  else if (mode === 'persp') { /* the corner next to it moves the other way: the side gets nearer or farther */ const nx = [1, 0, 3, 2][i], ny = [3, 2, 1, 0][i], u = [d.Q[nx][0] - d.Q[i][0], d.Q[nx][1] - d.Q[i][1]], v = [d.Q[ny][0] - d.Q[i][0], d.Q[ny][1] - d.Q[i][1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1, a = (dx * u[0] + dy * u[1]) / lu, b = (dx * v[0] + dy * v[1]) / lv; if (Math.abs(a) > Math.abs(b)) { add(i, u[0] / lu * a, u[1] / lu * a); add(nx, -u[0] / lu * a, -u[1] / lu * a); } else { add(i, v[0] / lv * b, v[1] / lv * b); add(ny, -v[0] / lv * b, -v[1] / lv * b); } }
  else if (mode === 'skew') { const o = [1, 0, 3, 2][i]; add(i, dx, dy); add(o, dx, dy); } else add(i, dx, dy);
  if (!convex(Q)) return; w.Q = Q; d.moved = true; warpApply(w, false);
}
/** always from the shapes as they were when the tool started, so nothing gets worse by dragging again and again */
function warpApply(w, last, old = null) { const f = quad(w.Q); w.src.forEach((s, k) => { if (last) { const kids = s.n.children, now = s.n; Object.assign(now, structuredClone(old[k]), { children: kids }); } const p = warpPath(s.path, (px, py) => f(...w.unit(px, py))), grad = s.base.style.grad; const m = localM(s.n, null); setShape(s.n, toParent(s.n, p), m, last); if (grad) s.n.style.grad = structuredClone(grad); }); }

function down(e) {
  if (edit) return endText(true); const [x, y] = local(e); if (P.playing) emit('stop');
  if (drag) return; if (V.neat) { drag = { kind: 'pan', x, y, vx: V.x, vy: V.y }; cv.style.cursor = 'grabbing'; return grab(e); } if (V.tool === 'three' && piece() && (e.button === 1 || e.button === 0)) { const d = V3.down(e, x, y, pick(x, y)); if (d === 'done') return redraw(); if (d) { drag = d; return grab(e); } } if (e.button === 1 || e.button === 2 || (e.button === 0 && V.tool === 'hand')) { drag = { kind: 'pan', x, y, vx: V.x, vy: V.y, right: e.button === 2 }; cv.style.cursor = 'grabbing'; return grab(e); } if (e.button !== 0) return; T0 = null;
  if (piece() && AID.on('rulers') && (x < AID.R || y < AID.R)) { if (x < AID.R && y < AID.R) { if (e.button) return; checkpoint(); drag = { kind: 'origin', x, y, L: AID.targets(new Set(), seen()) }; return grab(e); } if (!AID.on('guides')) AID.toggle('guides'); checkpoint(); const k = x < AID.R ? 'v' : 'h', g = (piece().guides ||= { v: [], h: [] }); g[k].push(0); hot = { k, i: g[k].length - 1 }; drag = { kind: 'guide', ...hot, x, y, L: AID.targets(new Set(), seen()) }; move(e); return grab(e); }
  const tl = titleAt(x, y); if (V.tool !== 'pen' && V.tool !== 'artboard') { if (tl) { setPiece(tl.id); select([]); checkpoint(); drag = { kind: 'piece', x, y, p: tl, px: tl.x, py: tl.y }; return grab(e); } const p = pieceAt(x, y); if (p && p.id !== P.cur && !(V.tool === 'select' && pick(x, y))) setPiece(p.id); }
  if (V.tool === 'artboard') { const [bx, by] = toBoard(x, y); drag = { kind: 'newpiece', x, y, bx, by, box: { x, y, w: 0, h: 0 } }; return grab(e); }
  if (!piece()) return toast(T('msg.need_artboard'), 'warn');
  if (V.tool === 'paint') { BP.down(e, ...inPiece(x, y)); if (BP.active()) { drag = { kind: 'paint', x, y }; grab(e); } return; }
  if (V.tool === 'pen') return penDown(e, x, y);
  if (V.tool === 'points') return pointsDown(e, x, y);
  if (V.tool === 'smooth') return smoothDown(e, x, y);
  if (V.tool === 'distort') return warpDown(e, x, y);
  if (PN.isPen(V.tool)) { const r = PN.down(V.tool, x, y, pick(x, y, true)); if (r?.id !== undefined) { dragPoint(e, r.n, r.id, x, y, 'p', null, r.fresh); grab(e); } else if (r) { drag = { kind: 'penpt', x, y }; grab(e); } return redraw(); }
  if (V.tool === 'builder') { if (e.button === 0 && piece() && BU.down(e, ...inPiece(x, y))) { drag = { kind: 'builder', x, y }; grab(e); } return redraw(); }
  if (V.tool === 'puppet') { const d = PW.down(e, x, y, pick); if (d) { drag = d; grab(e); } return redraw(); }
  if (V.tool === 'gradient') { const n = selected().find((q) => q.style.fill && SHAPE.test(q.type) && !q.locked && (q === pick(x, y, true) || selected().length === 1)) || pick(x, y, true); if (!n || !SHAPE.test(n.type) || n.locked) return toast(T('grad.need'), 'warn'); select([n.id]); checkpoint(); n.style.fill ||= [0.58, 0.455, 0.84, 1]; const g = (n.style.grad ||= newGrad('linear', n.style.fill)); V.grad = true; drag = { kind: 'gradnew', n, x, y, m: nodeM(n), old: structuredClone(g) }; return grab(e); }
  if (V.tool === 'pick') { if (e.button) return; if (e.altKey) { const n = pick(x, y, true), L = selected().filter((q) => q !== n && !q.locked && q.type !== 'image'); if (!n || !L.length) return toast(T('pick.need'), 'warn'); checkpoint(); for (const q of L) for (const k of ['fill', 'stroke', 'strokeW', 'grad', 'pat', 'sw']) if (n.style[k] !== undefined && (q.style[k] !== undefined || /grad|pat|sw/.test(k))) q.style[k] = structuredClone(n.style[k]); else if (/grad|pat|sw/.test(k)) delete q.style[k]; return changed(); } checkpoint(); drag = { kind: 'drop', x, y, stroke: e.shiftKey, src: true }; drag.c = colourAt(x, y); dropTo(drag.c, drag.stroke); return grab(e); }
  if (V.tool === 'three') { drag = { kind: 'newview', x, y, box: { x, y, w: 0, h: 0 } }; return grab(e); }
  if (V.tool !== 'select') { const L = fresh(), p0 = put(e, x, y, L, { whole: true }), [sx, sy] = apply(pieceM(piece()), ...p0); drag = { kind: 'new', type: V.tool, x: sx, y: sy, L, p0, p1: p0 }; return grab(e); }
  const one = selected().length === 1 && !selected()[0].locked ? selected()[0] : null, h = one && handlesOf(one).find((q) => (q.k !== 'pivot' || e.altKey) && Math.hypot(q.x - x, q.y - y) < 7);   // the pivot needs Alt: it sits in the middle, where people grab the layer
  if (!h) { const B = scaleBox(), q = B && scaleHandles(B).find((z) => Math.hypot(z.x - x, z.y - y) < 9); if (q) return startScale(e, B, q, x, y); }
  if (!h && one && roundDown(e, one, x, y)) return;
  if (h) { checkpoint(); drag = { kind: h.c ? 'grad' : h.k === 'rot' ? 'rot' : h.k === 'pivot' ? 'pivot' : 'size', h, n: one, x, y, m: nodeM(one), w: one.w, hh: one.h, rot: value(one, 'rotation')[0], pos: value(one, 'position'), path: one.path && structuredClone(one.path), g: structuredClone(one.style.grad), pm: mul(pieceM(piece()), parentWorld(one)) }; if (drag.kind === 'size') drag.L = AID.targets(under([one]), seen()); return grab(e); }
  const gd = AID.guideAt(x, y, pieceM(piece()), V.z); if (gd) { const u = pick(x, y); if (!u || !P.sel.includes(u.id)) { checkpoint(); drag = { kind: 'guide', ...gd, x, y, L: AID.targets(new Set(), seen()) }; hot = gd; return grab(e); } }
  const n = pick(x, y, e.ctrlKey || e.metaKey);
  if (!n) { if (!e.shiftKey) select([]); drag = { kind: 'marquee', x, y, box: { x, y, w: 0, h: 0 }, keep: [...P.sel] }; return grab(e); }
  if (e.shiftKey) return select([n.id], true); if (!P.sel.includes(n.id)) select([n.id]); startMove(x, y); drag.alt = e.altKey; grab(e);
}
function roundDown(e, n, x, y) { const w = widgets(n).find((q) => Math.hypot(q.x - x, q.y - y) < 8); if (!w) return false; checkpoint(); const ids = V.tool === 'points' ? (V.pts.size ? new Set(V.pts) : new Set([w.id])) : e.altKey ? new Set([w.id]) : null; drag = { kind: 'round', n, w, ids, x, y }; grab(e); return true; }
function startMove(x, y) { checkpoint(); const L = topSelected().filter((n) => !n.locked); drag = { M: AID.moving(L, world), L: AID.targets(under(L), seen()), at: inPiece(x, y), kind: 'move', x, y, moved: false, list: L.map((n) => ({ n, pos: value(n, 'position'), im: inv(mul(pieceM(piece()), parentWorld(n))) })) }; }
const grab = (e) => { cv.setPointerCapture(e.pointerId); redraw(); };
const boxOf = (d, x, y, square) => { let w = x - d.x, h = y - d.y; if (square) { const s = Math.max(Math.abs(w), Math.abs(h)); w = s * (Math.sign(w) || 1); h = s * (Math.sign(h) || 1); } return { x: Math.min(d.x, d.x + w), y: Math.min(d.y, d.y + h), w: Math.abs(w), h: Math.abs(h) }; };
let last = null;
/** Alt and Shift work at once, also while the mouse stays still */
const rekey = (e) => { if (!/^(Alt|Shift)$/.test(e.key) || !drag || !last || e.repeat || !/^(size|scale|new)$/.test(drag.kind)) return; e.preventDefault(); const { clientX, clientY, pointerId, pointerType, buttons } = last; move({ clientX, clientY, pointerId, pointerType, buttons, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }); };
/** the colour of the artboard under the pointer; null where nothing is */
export function colourAt(x, y) { const p = piece(), [a, b] = inPiece(x, y); if (!p || a < 0 || b < 0 || a >= p.w || b >= p.h) return null; const c = document.createElement('canvas'); c.width = c.height = 1; const X = c.getContext('2d', { willReadFrequently: true }); X.translate(-Math.floor(a), -Math.floor(b)); drawPiece(X, p, posed(), P.time); const q = X.getImageData(0, 0, 1, 1).data; return q[3] < 8 ? null : [0, 1, 2].map((i) => +(q[i] / 255).toFixed(4)); }
/** the eyedropper: the colour goes to what is selected (Shift = its stroke), or with nothing selected to the next shape */
function dropTo(c, stroke) { if (!c) return; V.ink = c; const k = stroke ? 'stroke' : 'fill', L = selected().filter((n) => !n.locked && n.style?.[k] !== undefined); for (const n of L) { n.style[k] = [...c, n.style[k]?.[3] || 1]; if (k === 'fill') { delete n.style.grad; delete n.style.pat; } if (n.style.sw) { delete n.style.sw[k]; if (!Object.keys(n.style.sw).length) delete n.style.sw; } } drag.moved ||= L.length > 0; emit('ink', c); }
function move(e) {
  last = e; const [x, y] = local(e); mouse = [x, y]; if (!drag) { if (V.neat) return; if (AID.on('rulers') || V.tool === 'smooth' || V.tool === 'paint') redraw(); if (PN.isPen(V.tool) && piece() && PN.hover(V.tool, x, y)) redraw(); if (V.tool === 'builder' && piece()) { if (BU.hover(...inPiece(x, y))) redraw(); } if (V.tool === 'three') { const c3 = V3.hover(x, y); if (c3) { cv.style.cursor = c3; return; } } const edge = AID.on('rulers') && piece() && (x < AID.R) !== (y < AID.R) ? (x < AID.R ? 'v' : 'h') : null, g = edge ? null : V.tool === 'select' && piece() ? AID.guideAt(x, y, pieceM(piece()), V.z) : null; if (g?.k !== hot?.k || g?.i !== hot?.i) { hot = g; redraw(); } const sz = !edge && !g && V.tool === 'select' && piece() ? (() => { const S = selected(), o1 = S.length === 1 && !S[0].locked ? S[0] : null, a = o1 && !V.grad && handlesOf(o1).find((q) => q.u !== undefined && Math.hypot(q.x - x, q.y - y) < 7); if (a) return arrowOf(a, nodeM(o1)); const B = scaleBox(), q = B && scaleHandles(B).find((z) => Math.hypot(z.x - x, z.y - y) < 9); return q ? arrowOf(q, B.m) : null; })() : null; cv.style.cursor = sz || (edge || g ? ((edge || g.k) === 'v' ? 'ew-resize' : 'ns-resize') : V.tool === 'points' && piece() && !edge && loosePart(x, y) ? 'move' : cursorOf(V.tool)); if (edge) { marks = null; return; }
    if (pen) { pen.at = put(e, x, y, fresh(), { step: 0.5 }); redraw(); } else if (piece() && /^(rect|ellipse|shape|line|text|pen)$/.test(V.tool)) { const had = marks?.length; put(e, x, y, fresh(), { whole: true }); if (had || marks?.length) redraw(); } else { const n = V.tool === 'select' && piece() ? pick(x, y, e.ctrlKey) : null; if (n !== hover) { hover = n; redraw(); } } return; }
  const d = drag, dx = x - d.x, dy = y - d.y;
  if (d.kind === 'pan') { if (d.right && !d.moved && Math.hypot(dx, dy) < 4) return; d.moved = true; V.x = d.vx + dx; V.y = d.vy + dy; V.auto = false; emit('view'); }
  else if (d.kind === 'piece') { d.moved = d.moved || Math.hypot(dx, dy) > 3; if (d.moved) { d.p.x = Math.round(d.px + dx / V.z); d.p.y = Math.round(d.py + dy / V.z); } }
  else if (d.kind === 'origin') { if (!d.moved && Math.hypot(dx, dy) < 3) return; d.moved = true; const p = inPiece(x, y), q = AID.on('snap') && !e.ctrlKey ? AID.snapPoint(p, d.L, V.z) : { d: p, marks: null }; marks = q.marks; piece().origin = [q.x ? q.d[0] : Math.round(q.d[0]), q.y ? q.d[1] : Math.round(q.d[1])].map((v) => +v.toFixed(3)); if (!piece().origin[0] && !piece().origin[1]) delete piece().origin; }
  else if (d.kind === 'guide') { const c = d.k === 'v' ? 0 : 1, p = inPiece(x, y)[c], g = piece().guides[d.k]; marks = null; let v = e.altKey ? p : Math.round(p); if (AID.on('snap') && !e.ctrlKey) { const near = !e.shiftKey && AID.on('shapes') && (c ? d.L.Y : d.L.X).reduce((b, q) => (Math.abs(q.v - p) < Math.abs((b?.v ?? Infinity) - p) ? q : b), null); if (near && Math.abs(near.v - p) < 7 / V.z) { v = near.v; marks = [{ k: 'on', p: near.at, t: null }]; } else if (AID.on('grid') && AID.on('toGrid')) { const s = AID.grid().size; v = Math.round(p / s) * s; } else if (AID.on('rulers') && !e.altKey) v = AID.toMark(p, c, V.z); } g[d.i] = +v.toFixed(3); d.moved = true; }
  else if (d.kind === 'paint') { const L = e.getCoalescedEvents?.() || []; BP.move(e, (L.length ? L : [e]).map((q) => [...inPiece(...local(q)), q.pointerType === 'pen' ? q.pressure : 1])); }
  else if (d.kind === 'drop') { const c = colourAt(x, y); if (c) dropTo(d.c = c, d.stroke); }
  else if (d.kind === 'smooth') smoothMove(d, x, y);
  else if (d.kind === 'round') { const w = d.w, t = (x - w.c[0]) * w.dir[0] + (y - w.c[1]) * w.dir[1]; let r = Math.max(0, (t - 17) / w.k); if (!e.altKey || V.tool === 'select') r = Math.round(r); setCorners(d.n, r, d.ids); d.moved = true; }
  else if (d.kind === 'warp') warpMove(d, x, y, e);
  else if (d.kind === 'puppet') PW.move(d, x, y, e);
  else if (d.kind === 'builder') BU.move(e, ...inPiece(x, y));
  else if (d.kind === 'penpt') PN.move(e, x, y);
  else if (d.kind === 'three') V3.move(d, x, y, e);
  else if (d.kind === 'gradnew') { if (Math.hypot(dx, dy) < 3) return; const n = d.n, g = n.style.grad, im = inv(d.m), a = apply(im, d.x, d.y); let [bx, by] = apply(im, x, y); if (e.shiftKey) { const l = Math.hypot(bx - a[0], by - a[1]), t = Math.round(Math.atan2(by - a[1], bx - a[0]) / (Math.PI / 12)) * Math.PI / 12; bx = a[0] + Math.cos(t) * l; by = a[1] + Math.sin(t) * l; } const f = (p, q) => [+(p / n.w).toFixed(4), +(q / n.h).toFixed(4)]; g.a = f(...a); g.b = f(bx, by); if (g.kind === 'radial') g.c = f(a[0] - (by - a[1]), a[1] + (bx - a[0])); d.moved = true; }
  else if (d.kind === 'new') { d.o ||= d.p0; d.p0 = d.o; if (!e.shiftKey) d.p1 = put(e, x, y, d.L, { whole: true }); else { marks = null; const p = inPiece(x, y), w = p[0] - d.p0[0], h = p[1] - d.p0[1]; if (d.type === 'line') { const t = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(w, h); d.p1 = [Math.round(d.p0[0] + Math.cos(t) * l), Math.round(d.p0[1] + Math.sin(t) * l)]; } else { const q = Math.round(Math.max(Math.abs(w), Math.abs(h))); d.p1 = [d.p0[0] + q * (Math.sign(w) || 1), d.p0[1] + q * (Math.sign(h) || 1)]; } } if (e.altKey) d.p0 = d.o.map((v, i) => 2 * v - d.p1[i]); }
  else if (d.kind === 'ptbox') { if (!d.moved && Math.hypot(dx, dy) < 4) return; d.moved = true; d.box = boxOf(d, x, y, false); boxPoints(d); }
  else if (d.box) { marks = null; d.box = boxOf(d, x, y, d.kind !== 'marquee' && e.shiftKey); if (d.kind === 'marquee') { const [a, b] = inPiece(d.box.x, d.box.y), s = 1 / V.z; P.sel = [...new Set([...d.keep, ...(piece()?.nodes || []).filter((n) => { const r = nodeBounds(n); return n.visible && !n.locked && r.x < a + d.box.w * s && r.x + r.w > a && r.y < b + d.box.h * s && r.y + r.h > b; }).map((n) => n.id)])]; } }
  else if (d.kind === 'move') { if (!d.moved && Math.hypot(dx, dy) < 3) return; d.moved = true; const hold = e.shiftKey ? (Math.abs(dx) < Math.abs(dy) ? 'y' : 'x') : null; let ax = hold === 'y' ? 0 : dx, ay = hold === 'x' ? 0 : dy, sx = false, sy = false; marks = null; if (AID.on('snap') && !e.ctrlKey && !e.metaKey) { const r = AID.snapMove([ax / V.z, ay / V.z], d.M, d.L, V.z, { hold, at: d.at }); marks = r.marks; ax = r.d[0] * V.z; ay = r.d[1] * V.z; sx = r.x; sy = r.y; }
    for (const { n, pos, im } of d.list) { const v = [pos[0] + im[0] * ax + im[2] * ay, pos[1] + im[1] * ax + im[3] * ay]; const flat = Math.abs(im[1]) + Math.abs(im[2]) < 1e-9, R = (q, s) => (s || (!flat && (sx || sy)) ? +q.toFixed(3) : Math.round(q)); setValue(n, 'position', e.altKey ? v : [R(v[0], sx), R(v[1], sy)]); } emit('value'); }
  else if (d.kind === 'rot') { const c = apply(d.m, d.n.pivot[0] * d.w, d.n.pivot[1] * d.hh), a = Math.atan2(y - c[1], x - c[0]) - Math.atan2(d.y - c[1], d.x - c[0]); let r = d.rot + Math.atan2(Math.sin(a), Math.cos(a)); if (e.shiftKey) r = Math.round(r / (Math.PI / 12)) * Math.PI / 12; setValue(d.n, 'rotation', [r]); emit('value'); }
  else if (d.kind === 'pivot') { const [lx, ly] = apply(inv(d.m), x, y), s = (v) => { for (const q of [0, 0.5, 1]) if (Math.abs(v - q) < 0.04) return q; return +v.toFixed(3); }; movePivot(d.n, [s(lx / d.w), s(ly / d.hh)]); emit('value'); }
  else if (d.kind === 'grad') gradTo(d, x, y, e.shiftKey);
  else if (d.kind === 'scale') scaleTo(d, x, y, e);
  else if (d.kind === 'size') { const flat = Math.abs(d.m[1]) + Math.abs(d.m[2]) < 1e-6, { u, v } = d.h, keep = e.shiftKey || (d.n.type === 'image' && u !== 0.5 && v !== 0.5); marks = null; d.fx = d.fy = false; let q = [x, y]; if (!keep && AID.on('snap') && !e.ctrlKey && (flat || (u !== 0.5 && v !== 0.5))) { const hold = u === 0.5 ? 'y' : v === 0.5 ? 'x' : null, r = AID.snapPoint(inPiece(x, y), d.L, V.z, { hold, touch: !hold }); marks = r.marks; q = apply(pieceM(piece()), ...r.d); d.fx = r.x || (!flat && r.y); d.fy = r.y || (!flat && r.x); } resize(d, ...q, e.shiftKey, e.altKey); }
  else if (d.kind === 'pen') { const q = d.q, [px, py] = inPiece(x, y); q.o = Math.hypot(dx, dy) > 3 ? [px - q.x, py - q.y] : [0, 0]; q.i = q.o.map((v) => -v); }
  else if (d.kind === 'point') { if (!d.moved && Math.hypot(dx, dy) < 3) return; if (d.n.type !== 'path') { toPath(d.n); d.q = flatPts(d.n.path)[d.id]; d.with = d.withIds.map((i) => flatPts(d.n.path)[i]).map((q) => ({ q, x: q.x, y: q.y })); d.from = [d.q.x, d.q.y]; } const q = d.q; if (d.part === 'p') { const [px, py] = e.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? [x, d.y] : [d.x, y]) : [x, y], s = put(e, px + d.gx, py + d.gy, d.L, { hold: e.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? 'x' : 'y') : null }); [q.x, q.y] = apply(inv(d.lm), ...s); for (const o of d.with) { o.q.x = o.x + q.x - d.from[0]; o.q.y = o.y + q.y - d.from[1]; } if (d.others.length) { const a0 = apply(d.lm, ...d.from), a1 = apply(d.lm, q.x, q.y); carry(d, [a1[0] - a0[0], a1[1] - a0[1]]); } } else { let [lx, ly] = apply(inv(d.m), x, y); if (e.shiftKey) { const a = Math.round(Math.atan2(ly - q.y, lx - q.x) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(lx - q.x, ly - q.y); lx = q.x + Math.cos(a) * l; ly = q.y + Math.sin(a) * l; } q[d.part] = [lx - q.x, ly - q.y]; if (!e.altKey) q[d.part === 'i' ? 'o' : 'i'] = q[d.part].map((v) => -v); } d.moved = true; }
  redraw();
}
/** one handle of the gradient: the first one moves all of it, the second turns and stretches it, the third (radial) makes it oval. Shift = steps of 15° */
function gradTo(d, x, y, step) {
  const n = d.n, g = n.style.grad, o = d.g, [lx, ly] = apply(inv(d.m), x, y), f = (p) => [+(p[0] / n.w).toFixed(4), +(p[1] / n.h).toFixed(4)], P_ = (p) => [p[0] * n.w, p[1] * n.h], a = P_(o.a), b = P_(o.b), k = d.h.k[1];
  if (k === 'a') { const dx = lx - a[0], dy = ly - a[1]; for (const q of ['a', 'b', 'c']) if (o[q]) { const v = P_(o[q]); g[q] = q === 'b' && g.kind === 'linear' ? o.b : f([v[0] + dx, v[1] + dy]); } return; }
  let v = [lx - a[0], ly - a[1]]; if (step) { const L = Math.hypot(...v), r = Math.round(Math.atan2(v[1], v[0]) / (Math.PI / 12)) * Math.PI / 12; v = [Math.cos(r) * L, Math.sin(r) * L]; } if (k === 'b') { g.b = f([a[0] + v[0], a[1] + v[1]]); if (o.c) { const c = P_(o.c), r = Math.hypot(c[0] - a[0], c[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1); g.c = f([a[0] - v[1] * r, a[1] + v[0] * r]); } }
  else { const u = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(...u) || 1, r = Math.abs(-u[1] * v[0] + u[0] * v[1]) / L; g.c = f([a[0] - u[1] / L * r, a[1] + u[0] / L * r]); }
}
/** moves the pivot without moving the node on screen */
const r3 = (v) => v.map((q) => +q.toFixed(3));
export function movePivot(n, pv) { const m = world(n), a = apply(m, 0, 0); n.pivot = pv; const b = apply(world(n), 0, 0), im = inv(parentWorld(n)), dx = a[0] - b[0], dy = a[1] - b[1], [x, y] = value(n, 'position'); setValue(n, 'position', r3([x + im[0] * dx + im[2] * dy, y + im[1] * dx + im[3] * dy])); }
function resize(d, x, y, keep, mid) {
  const n = d.n, [lx, ly] = apply(inv(d.m), x, y), { u, v } = d.h; let w = u === 1 ? lx : u === 0 ? d.w - lx : d.w, h = v === 1 ? ly : v === 0 ? d.hh - ly : d.hh; if (mid) { if (u !== 0.5) w = 2 * w - d.w; if (v !== 0.5) h = 2 * h - d.hh; } w = Math.max(1, d.fx ? +w.toFixed(3) : Math.round(w)); h = Math.max(1, d.fy ? +h.toFixed(3) : Math.round(h));
  if (keep || (n.type === 'image' && !n.slice && u !== 0.5 && v !== 0.5)) { const k = u === 0.5 ? h / d.hh : v === 0.5 ? w / d.w : Math.max(w / d.w, h / d.hh); w = d.w * k; h = d.hh * k; }
  n.w = w; n.h = h; if (d.path) { if (n.shape) n.path = shapePathOf(n.shape, w, h); else if (n.slice) n.path = slicePath(d.path, n.slice.m, d.w, d.hh, w, h); else { n.path = structuredClone(d.path); scalePath(n.path, w / d.w, h / d.hh); } }
  const fu = mid ? 0.5 : 1 - u, fv = mid ? 0.5 : 1 - v, fixed = apply(d.m, fu * d.w, fv * d.hh), now = apply(nodeM(n), fu * w, fv * h), im = inv(d.pm), dx = fixed[0] - now[0], dy = fixed[1] - now[1], [px, py] = value(n, 'position');   // the opposite side stays where it is, or with Alt the middle
  setValue(n, 'position', [px + im[0] * dx + im[2] * dy, py + im[1] * dx + im[3] * dy].map((q) => +q.toFixed(3))); emit('value');
}
function up(e) {
  const d = drag; if (!d) return; drag = null; marks = T0 = null; const [x, y] = local(e); if (d.kind === 'pan') { cv.style.cursor = V.neat ? 'grab' : cursorOf(V.tool); if (d.right && !d.moved) return V.menu?.(e); }
  if (d.kind === 'piece') { if (d.moved) changed(); else dropCheckpoint(); }
  else if (d.kind === 'move') { if (d.moved) changed(); else { dropCheckpoint(); const n = pick(x, y); if (n && P.sel.length > 1 && !e.shiftKey) select([n.id]); } }
  else if (d.kind === 'scale') { if (Math.hypot(x - d.x, y - d.y) > 0) changed(); else dropCheckpoint(); }
  else if (d.kind === 'rot' || d.kind === 'pivot' || d.kind === 'size' || d.kind === 'grad') { if (Math.hypot(x - d.x, y - d.y) > 0) changed(); else dropCheckpoint(); }
  else if (d.kind === 'marquee') select(P.sel);
  else if (d.kind === 'origin') { if (d.moved) changed(); else dropCheckpoint(); marks = null; }
  else if (d.kind === 'guide') { const g = piece().guides, out = d.k === 'v' ? x < (AID.on('rulers') ? AID.R : 0) || x > W : y < (AID.on('rulers') ? AID.R : 0) || y > H; if (!d.moved) dropCheckpoint(); else { if (out) g[d.k].splice(d.i, 1); if (!g.v.length && !g.h.length) delete piece().guides; changed(); } hot = null; }
  else if (d.kind === 'paint') BP.up();
  else if (d.kind === 'smooth') smoothUp(d);
  else if (d.kind === 'round' || d.kind === 'gradnew') { if (d.moved) changed(); else { if (d.old) d.n.style.grad = d.old; dropCheckpoint(); } emit('select'); }
  else if (d.kind === 'warp') { if (d.moved) { warp = d.w; warpApply(d.w, true, d.old); d.w.stamp = JSON.stringify([d.w.n.x, d.w.n.y, d.w.n.w, d.w.n.h, d.w.n.rot, d.w.n.sx, d.w.n.sy, d.w.n.type]); changed(); } else dropCheckpoint(); }
  else if (d.kind === 'puppet') PW.up(d);
  else if (d.kind === 'builder') BU.up();
  else if (d.kind === 'penpt') PN.up();
  else if (d.kind === 'three') V3.up(d);
  else if (d.kind === 'newview') { if (d.box.w > 8 && d.box.h > 8) { const [a, b] = inPiece(d.box.x, d.box.y); V3.addView({ x: Math.round(a), y: Math.round(b), w: Math.round(d.box.w / V.z), h: Math.round(d.box.h / V.z) }); } }
  else if (d.kind === 'ptbox') { if (d.moved) emit('points'); else pointsClick(d); }
  else if (d.kind === 'newpiece') { const big = d.box.w > 8 && d.box.h > 8, [bx, by] = toBoard(d.box.x, d.box.y); addPiece(big ? { x: Math.round(bx), y: Math.round(by), w: Math.round(d.box.w / V.z), h: Math.round(d.box.h / V.z) } : {}); setTool('select'); }
  else if (d.kind === 'new') { const small = d.type === 'line' ? Math.hypot(d.p1[0] - d.p0[0], d.p1[1] - d.p0[1]) * V.z < 4 : Math.abs(d.p1[0] - d.p0[0]) * V.z < 4 || Math.abs(d.p1[1] - d.p0[1]) * V.z < 4; if (small) { if (d.type === 'line') return redraw(); const wide = d.type === 'shape' && /grid|cells|dots|hexes/.test(V.shape.kind); d.p1 = [d.p0[0] + (wide ? 300 : 100), d.p0[1] + (wide ? 200 : 100)]; }
    const n = ghost(d); delete n.lineTo; checkpoint(); if (V.ink) { if (d.type === 'line') n.style.stroke = [...V.ink, 1]; else if (n.style.fill) n.style.fill = [...V.ink, 1]; } n.name = uniqueName(n.name, nodeNames()); if (d.type === 'text') { n.text = T('type.text'); n.pivot = [0.5, 0.5]; fitText(n); }
    piece().nodes.push(n); select([n.id]); setTool('select'); changed(); if (d.type === 'text') startText(n, true); }
  else if (d.kind === 'drop') { if (d.moved) changed(); else dropCheckpoint(); }
  else if (d.kind === 'point') { if (d.moved) { normalize(d.n); d.far?.forEach((k) => normalize(k.n)); changed(); } else if (d.fresh) { normalize(d.n); changed(); } else dropCheckpoint(); }
  redraw();
}
export function addPiece(o = {}) { checkpoint(); const L = P.doc.pieces, last = L.filter((q) => !q.pat).at(-1), p = newPiece(uniqueName(T('type.piece'), new Set(L.map((q) => q.name))), o.w, o.h, o.x ?? (last ? last.x + last.w + 80 : 0), o.y ?? (last ? last.y : 0)); L.push(p); setPiece(p.id); changed(); if (V.auto) fit(); return p; }

// ---- pen
function penDown(e, x, y) {
  const [px, py] = put(e, x, y, fresh(), { step: 0.5 }); marks = null; if (pen && pen.pts.length > 1) { const a = apply(pieceM(piece()), pen.pts[0].x, pen.pts[0].y); if (Math.hypot(a[0] - x, a[1] - y) < 8) return finishPen(true); }
  const q = { x: px, y: py, i: [0, 0], o: [0, 0] }; pen ||= { closed: false, pts: [], at: null }; pen.pts.push(q); pen.at = null; drag = { kind: 'pen', q, x, y }; grab(e);
}
export function finishPen(closed) {
  if (!pen) return false; const p = { closed, pts: pen.pts }; pen = null; drag = null; if (p.pts.length > 1) { checkpoint(); const n = newNode('path', { name: uniqueName(T('type.path'), nodeNames()), path: p, x: 0, y: 0 }); if (!closed) n.style = { ...n.style, fill: null, stroke: n.style.fill }; piece().nodes.push(n); normalize(n); select([n.id]); changed(); } redraw(); return true;
}
/** the Smooth tool: evens out the outline under the brush. What it does not touch keeps its points */
function smoothDown(e, x, y) { let n = selected().find((q) => SHAPE.test(q.type) && !q.locked && reaches(q, x, y)); if (!n) { n = pick(x, y, true); if (n && !SHAPE.test(n.type)) n = null; if (n) select([n.id]); } if (!n) return toast(T('path.smooth_on'), 'warn'); checkpoint(); toPath(n); const m = nodeM(n), k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1; drag = { kind: 'smooth', n, x, y, m, k, S: relax(n.path, Math.max(1.5, brushR() / 10) / k), old: n.path, any: false }; smoothMove(drag, x, y); grab(e); }
function reaches(n, x, y) { const m = mul(pieceM(piece()), world(n)), r = brushR(), s = shape(outline(n, m)); return s.segs.some(({ s: c }) => { for (let i = 0; i <= 12; i++) { const t = i / 12, u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, f = t * t * t; if (Math.hypot(a * c[0] + b * c[2] + d * c[4] + f * c[6] - x, a * c[1] + b * c[3] + d * c[5] + f * c[7] - y) < r + 6) return true; } return false; }); }
function smoothMove(d, x, y) { const [lx, ly] = apply(inv(d.m), x, y); if (!brush(d.S, lx, ly, brushR() / d.k, 0.6)) return; d.any = true; const L = d.S.map(({ p, S }) => ({ closed: p.closed, pts: S.map((q) => ({ x: q.x, y: q.y, i: [0, 0], o: [0, 0] })) })); d.n.path = { ...d.old, ...L[0], ...(L.length > 1 ? { subs: L.slice(1) } : {}) }; }
function smoothUp(d) { if (!d.any) { d.n.path = d.old; return dropCheckpoint(); } const L = unrelax(d.S, 0.4 / d.k); d.n.path = { ...d.old, ...L[0], ...(L.length > 1 ? { subs: L.slice(1) } : {}) }; normalize(d.n); changed(); }
export const busy = () => !!drag;
export const brushSize = (k) => { setSetting('smooth', Math.max(6, Math.min(120, Math.round(brushR() * k)))); emit('tool'); redraw(); };
/** makes a path's box fit its points again, keeping it in place */
export function normalize(n) { delete n.shape; const b = pathBounds(n.path); if (n.style.pat) n.style.pat = { ...n.style.pat, x: +((n.style.pat.x || 0) - b.x).toFixed(2), y: +((n.style.pat.y || 0) - b.y).toFixed(2) }; if (n.style.grad) n.style.grad = rebox(n.style.grad, { x: 0, y: 0, w: n.w, h: n.h }, { ...b, w: Math.max(1, b.w), h: Math.max(1, b.h) }); const m = world(n), at = apply(m, b.x, b.y); for (const q of parts(n.path).flatMap((s) => s.pts)) { q.x -= b.x; q.y -= b.y; } n.w = Math.max(1, b.w); n.h = Math.max(1, b.h); const now = apply(world(n), 0, 0), im = inv(parentWorld(n)), dx = at[0] - now[0], dy = at[1] - now[1], [x, y] = value(n, 'position'); setValue(n, 'position', r3([x + im[0] * dx + im[2] * dy, y + im[1] * dx + im[3] * dy])); }
/** Edit points works on every selected shape, also inside a group. V.pts = the points picked on the first one, V.more = those of the others: id → Set */
const ptShapes = () => [...new Set(leaves(selected()))].filter((n) => SHAPE.test(n.type) && !n.locked && n.visible);
export const ptsOf = (n) => (V.tool !== 'points' ? new Set() : n === ptShapes()[0] ? V.pts : V.more.get(n.id) || new Set());
let hold = false; /** other shapes and points at once: L = [[shape, Set]] */
function pickPoints(L) { V.pts = L[0]?.[1] || new Set(); V.more = new Map(L.slice(1).map(([n, S]) => [n.id, S])); const ids = L.map(([n]) => n.id); hold = true; try { if (ids.join() !== P.sel.join()) select(ids); } finally { hold = false; } emit('points'); }
const allPts = () => ptShapes().map((n) => [n, new Set(ptsOf(n))]);
/** every shape that can be reached on the artboard, the ones inside groups too */
export function ptAll() { const out = [], go = (L) => { for (const n of L) { if (!n.visible || n.locked) continue; if (SHAPE.test(n.type)) out.push(n); go(n.children); } }; go(piece()?.nodes || []); return out; }
const inBox = (b, [x, y]) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
function crosses(n, m, b) { return shape(outline(n, m)).segs.some(({ s: c }) => { for (let i = 0; i <= 16; i++) { const t = i / 16, u = 1 - t, p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, f = t * t * t; if (inBox(b, [p * c[0] + q * c[2] + r * c[4] + f * c[6], p * c[1] + q * c[3] + r * c[5] + f * c[7]])) return true; } return false; }); }
/** the drag box of Edit points: the points inside it, of any shape; a shape only crossed by it is selected without points */
function boxPoints(d) { const b = d.box, L = new Map(d.keep.map(([n, S]) => [n, new Set(S)])), hit = []; for (const n of d.all ||= ptAll().map((n) => { const m = nodeM(n); return { n, m, pts: flatPts(pathOf(n)).map((q) => apply(m, q.x, q.y)), b: boundsOf(corners(m, n.w, n.h)) }; })) { const S = new Set(n.pts.flatMap((p, i) => (inBox(b, p) ? [i] : []))); if (!S.size && (n.b.x > b.x + b.w || n.b.x + n.b.w < b.x || n.b.y > b.y + b.h || n.b.y + n.b.h < b.y || !crosses(n.n, n.m, b))) continue; hit.push([n.n, S]); } const some = hit.some(([, S]) => S.size); for (const [n, S] of hit) if (S.size || !some) L.set(n, new Set([...(L.get(n) || []), ...S])); pickPoints([...L].sort((p, q) => q[1].size - p[1].size)); }
/** the separate part of a selected shape under the mouse, with its holes: { n, ids of its points }. A shape in one piece has none: there a drag draws the box */
function loosePart(x, y) {
  for (const n of ptShapes().reverse()) { const path = pathOf(n), L = parts(path); if (L.length < 2 || !n.style.fill) continue; const [u, v] = apply(inv(nodeM(n)), x, y), hit = (d, px, py, rule) => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); const r = ctx.isPointInPath(d, px, py, rule); ctx.restore(); return r; }; if (!hit(new Path2D(pathD(path)), u, v, path.rule || 'nonzero')) continue;
    const D = L.map((o) => new Path2D(pathD({ closed: true, pts: o.pts }))), B = L.map((o) => { const b = pathBounds({ closed: true, pts: o.pts }); return b.w * b.h; }), over = D.flatMap((d, i) => (hit(d, u, v) ? [i] : [])); if (!over.length) continue; const top_ = over.reduce((p, i) => (B[i] < B[p] ? i : p)), within = (i, j) => i !== j && B[i] < B[j] && hit(D[j], L[i].pts[0].x, L[i].pts[0].y), mine = L.map((_, i) => i).filter((i) => i === top_ || (within(i, top_) && !L.some((_, j) => j !== top_ && within(i, j) && within(j, top_)))); if (mine.length === L.length) continue;
    let at = 0; const ids = []; L.forEach((o, i) => { if (mine.includes(i)) for (let k = 0; k < o.pts.length; k++) ids.push(at + k); at += o.pts.length; }); return { n, ids }; } return null;
}
/** starts dragging point id of shape n, with the other points that are picked. fresh = it was only just made, so a click alone keeps it */
function dragPoint(e, n, id, x, y, part = 'p', all = null, fresh = false) {
  if (part !== 'p' && n.type !== 'path') toPath(n); const path = pathOf(n); all ||= flatPts(path); const mine = n.type === 'path' ? flatPts(n.path) : all, withIds = part === 'p' ? [...ptsOf(n)].filter((i) => i !== id && all[i]) : [], others = part === 'p' ? allPts().filter(([k, s]) => k !== n && s.size) : [], m = nodeM(n), at = apply(m, mine[id].x, mine[id].y);
  drag = { kind: 'point', n, id, q: mine[id], part, m, lm: world(n), x, y, gx: part === 'p' ? at[0] - x : 0, gy: part === 'p' ? at[1] - y : 0, fresh, withIds, others, with: withIds.map((i) => ({ q: mine[i], x: mine[i].x, y: mine[i].y })), from: [mine[id].x, mine[id].y], L: part === 'p' ? AID.targets(new Set([n.id, ...others.map(([k]) => k.id)]), seen(), [ownPointsBut(path, new Set([id, ...withIds]), world(n))]) : null };
}
const ownPointsBut = (p, S, m) => { const N = flatPts(p).filter((_, i) => !S.has(i)).map((o) => apply(m, o.x, o.y)); return { b: { x: N[0]?.[0] ?? -1e9, y: N[0]?.[1] ?? -1e9, w: 0, h: 0 }, segs: [], nodes: N }; };
function pointsDown(e, x, y) {
  const L0 = ptShapes(); if (L0.length === 1 && roundDown(e, L0[0], x, y)) return; for (const n of [...L0].reverse()) { const m = nodeM(n), path = pathOf(n), all = flatPts(path), S = ptsOf(n); for (const [id, q] of all.entries()) for (const part of ['o', 'i', 'p']) { if (part !== 'p' && !q[part][0] && !q[part][1]) continue; const c = part === 'p' ? apply(m, q.x, q.y) : apply(m, q.x + q[part][0], q.y + q[part][1]);
    if (Math.hypot(c[0] - x, c[1] - y) < 7) { if (part === 'p') { const L = allPts(), me = L.find((k) => k[0] === n)[1]; if (e.shiftKey && S.has(id)) { me.delete(id); pickPoints(L); return redraw(); } if (!e.shiftKey && !S.has(id)) L.forEach((k) => k[1].clear()); me.add(id); pickPoints([[n, me], ...L.filter((k) => k[0] !== n)]); } checkpoint(); if (part === 'p' && e.altKey) { toPath(n); const o = flatPts(n.path)[id], on_ = o.i[0] || o.i[1] || o.o[0] || o.o[1]; o.i = on_ ? [0, 0] : [-n.w / 6, 0]; o.o = on_ ? [0, 0] : [n.w / 6, 0]; normalize(n); changed(); return redraw(); }
      dragPoint(e, n, id, x, y, part, all); return grab(e); } } }
  { const lp = loosePart(x, y); if (lp) { const L = allPts(), me = L.find((k) => k[0] === lp.n)[1], had = lp.ids.every((i) => me.has(i)); if (e.shiftKey && had) { lp.ids.forEach((i) => me.delete(i)); pickPoints(L); return redraw(); } if (!e.shiftKey && !had) L.forEach((k) => k[1].clear()); lp.ids.forEach((i) => me.add(i)); pickPoints([[lp.n, me], ...L.filter((k) => k[0] !== lp.n)]); checkpoint(); dragPoint(e, lp.n, lp.ids[0], x, y); return grab(e); } }
  const keep = e.shiftKey ? allPts() : []; drag = { kind: 'ptbox', hit: pick(x, y, true), keep, was: allPts(), x, y, box: { x, y, w: 0, h: 0 } }; grab(e);
}
/** a click without a drag: the shape under the mouse */
function pointsClick(d) { const h = d.hit, L = d.keep; if (h && SHAPE.test(h.type)) return pickPoints(L.some(([n]) => n === h) ? L.filter(([n]) => n !== h) : [...L, [h, new Set()]]); if (d.keep.length) return; V.pts = new Set(); V.more = new Map(); select(h ? [h.id] : []); emit('points'); }
/** moves the picked points of the other shapes along. v = how far, on the artboard */
function carry(d, v) { if (!d.far) d.far = d.others.map(([n, S]) => { toPath(n); const P0 = flatPts(n.path), m = inv(world(n)); return { n, m, L: [...S].filter((i) => P0[i]).map((i) => ({ q: P0[i], x: P0[i].x, y: P0[i].y })) }; }); for (const { m, L } of d.far) for (const o of L) { o.q.x = o.x + m[0] * v[0] + m[2] * v[1]; o.q.y = o.y + m[1] * v[0] + m[3] * v[1]; } }
/** the arrow keys with points picked */
export function nudgePoints(x, y) { if (V.tool !== 'points') return false; const others = allPts().filter(([, S]) => S.size); if (!others.length) return false; checkpoint('nudge'); const d = { others }; carry(d, [x, y]); d.far.forEach((k) => normalize(k.n)); changed(); return true; }
/** removes the points picked with Edit points; true when there were some */
export function deletePoints() { const T_ = V.tool === 'points' ? allPts().filter(([, S]) => S.size) : []; if (!T_.length) return false; checkpoint(); const gone = []; for (const [n, S] of T_) { toPath(n); let i = 0; const L = parts(n.path).map((o) => ({ closed: o.closed, pts: o.pts.filter(() => !S.has(i++)) })).filter((o) => o.pts.length > 1); if (!L.length) gone.push(n); else { n.path = { ...L[0], ...(L.length > 1 ? { subs: L.slice(1) } : {}), ...(n.path.rule ? { rule: n.path.rule } : {}) }; normalize(n); } } const left = P.sel.filter((id) => !gone.some((n) => n.id === id)); if (gone.length) removeNodes(gone); V.pts = new Set(); V.more = new Map(); select(left); changed(); return true; }

// ---- text on the canvas
export function startText(n, all = false) {
  endText(false); const t = document.createElement('textarea'); t.className = 'textedit'; t.value = n.text; t.spellcheck = false; $('#stage').appendChild(t); const old = n.text; edit = { n, t, old };
  const place = () => { fitText(n); const m = nodeM(n), s = n.style; Object.assign(t.style, { font: fontOf(s), lineHeight: textLayout(n).lh + 'px', color: css(s.fill), width: n.w + 40 + 'px', height: n.h + 4 + 'px', transform: `matrix(${m.join(',')})`, textAlign: 'left' }); };
  place(); n.visible = false; t.oninput = () => { n.text = t.value; place(); }; t.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); endText(true); } }; t.onblur = () => endText(true); redraw(); setTimeout(() => { t.focus(); if (all) t.select(); }, 0);
}
function endText(keep) { if (!edit) return; const { n, t, old } = edit; edit = null; n.visible = true; const v = keep ? t.value : old; t.remove(); n.text = old; if (v !== old) { checkpoint(); n.text = v; fitText(n); changed(); emit('select'); } else fitText(n); if (!n.text.trim()) { removeNodes([n]); select([]); changed(); } redraw(); }
export const editingText = () => !!edit;

export function initCanvas(host) {
  cv = document.createElement('canvas'); host.appendChild(cv); ctx = cv.getContext('2d'); const size = () => { const r = host.getBoundingClientRect(), dpr = devicePixelRatio || 1; if (!r.width) return; W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px'; if (V.auto && P.doc) fit(); else redraw(); };
  new ResizeObserver(size).observe(host); size();
  addEventListener('keydown', rekey); addEventListener('keyup', rekey);
  cv.onpointerdown = down; cv.onpointermove = move; cv.onpointerup = up; cv.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); }); cv.onpointercancel = () => { if (drag?.kind === 'paint') BP.up(); drag = null; redraw(); }; cv.onpointerleave = () => { hover = null; mouse = null; if (!drag) marks = null; redraw(); };
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = local(e); if (V.tool === 'three' && !e.shiftKey && !e.ctrlKey && piece() && V3.wheel(e, x, y)) return; if (e.shiftKey) { V.x -= e.deltaY || e.deltaX; V.auto = false; redraw(); } else zoom(Math.exp(-e.deltaY * 0.0015), x, y); }, { passive: false });
  cv.ondblclick = (e) => { if (V.neat) return; const [x, y] = local(e); if (piece() && AID.on('rulers') && x < AID.R && y < AID.R) return AID.resetOrigin(); if (V.tool === 'pen') return finishPen(false); if (V.tool !== 'select' || !piece()) return; const gd = AID.guideAt(x, y, pieceM(piece()), V.z); if (gd) { ask(T('aid.guide_at'), [{ label: gd.k === 'v' ? 'X' : 'Y', type: 'number', value: AID.guides()[gd.k][gd.i] }]).then((r) => { if (r && Number.isFinite(+r[0])) { checkpoint(); piece().guides[gd.k][gd.i] = +r[0]; changed(); } }); return; } const n = pick(x, y, true); if (!n) return; if (P.sel[0] === n.id || !find(n.id).parent || n.type === 'use') { if (n.type === 'text' && !n.along) startText(n, true); else if (n.type === 'use') emit('open-component'); else if (n.type === 'view3d') setTool('three'); else if (n.type === 'path') setTool('points'); } select([n.id]); };
  on('change piece select time value open aids tool-size', redraw); on('change piece view tool open', () => { T0 = null; }); let was = null; on('select open', () => { const id = P.sel.join(); if (id !== was) { was = id; if (hold) return; V.pts = new Set(); V.more = new Map(); warp = null; emit('points'); } }); document.fonts.addEventListener('loadingdone', () => { redraw(); });
}
export const pickAt = (e) => { const [x, y] = local(e); return piece() ? pick(x, y) : null; };
export const boardAt = (e) => { const [x, y] = local(e); return piece() ? inPiece(x, y) : toBoard(x, y); };
