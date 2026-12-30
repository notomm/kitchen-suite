// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Painting on an artboard. The paint is a painting of the Raster workspace as large as the artboard (canvas.board = the artboard's id);
// each of its layers shows on the artboard as a picture layer with live: true, that draws the painting's own pixels:
//   n = { type: 'image', live: true, src: { canvas, layer, x, y, w, h } }, x … h = the painted part, in the painting's pixels.
import { toast } from './ui.js';
import { P, on, piece, find, walk, newNode, uniqueName, nodeNames, selected, select, checkpoint, dropCheckpoint, changed, world, removeNodes, track } from './core/doc.js';
import { inv, apply, mul } from './core/geom.js';
import * as R from './core/raster.js';
import { STROKE } from './render.js';
import { S, board, renderBrush, brushNow } from './rasterui.js';
import { T } from './text.js';
let stroke = null, now = null, last = null;
const layerOf = (n) => { const c = P.doc.canvases.find((q) => q.id === n?.src?.canvas), l = c?.layers.find((q) => q.id === n.src.layer); return l ? { c, l, n } : null; };
/** the layer that would be painted on: the selected one, else the last one of this artboard */
export function target() { const s = selected().at(-1); if (s?.live && layerOf(s)) return layerOf(s); let r = null; walk(piece().nodes, (n) => { if (n.live && layerOf(n)?.c.board === P.cur) r = n; }); return r && layerOf(r); }
/** a new empty paint layer, above the selected one */
export function newPaint() {
  const p = piece(); let c = P.doc.canvases.find((q) => q.board === p.id && q.w === p.w && q.h === p.h); if (!c) { c = R.newPainting(uniqueName(T('type.painting') + ' ' + p.name, new Set(P.doc.canvases.map((q) => q.name))), p.w, p.h); c.board = p.id; P.doc.canvases.push(c); }
  const name = uniqueName(T('ras.paint'), nodeNames()), l = R.newLayer(c, name), n = newNode('image', { name, live: true, w: 1, h: 1, src: { canvas: c.id, layer: l.id, x: 0, y: 0, w: 1, h: 1 } }); c.layers.push(l); l.board = true; const s = selected()[0], f = s && find(s.id); if (f && !f.parent) f.list.splice(f.index + 1, 0, n); else p.nodes.push(n); if (!P.canvas) { P.canvas = c.id; P.layer = l.id; } return { c, l, n };
}
const seen = new WeakMap();   // node → version its box was made for
/** the layer's box follows what is painted; nothing moves on screen */
export function refit(p, n) {
  const t = layerOf(n); if (!t || seen.get(n) === t.l.ver) return; seen.set(n, t.l.ver); const g = R.paintedBox(R.pixels(t.l)) || { x: n.src.x, y: n.src.y, w: 1, h: 1 }, o = n.src; if (g.x === o.x && g.y === o.y && g.w === o.w && g.h === o.h) return; const kx = n.w / o.w, ky = n.h / o.h, dx = (g.x - o.x) * kx, dy = (g.y - o.y) * ky, still = !n.rot && n.sx === 1 && n.sy === 1 && !p.anims.some((a) => a.tracks.some((q) => q.node === n.id)), px = n.pivot[0] * n.w - dx, py = n.pivot[1] * n.h - dy;
  n.w = g.w * kx; n.h = g.h * ky; n.pivot = still ? [0.5, 0.5] : [px / n.w, py / n.h]; n.x += dx; n.y += dy; for (const a of p.anims) for (const k of track(n, 'position', a)?.keys || []) k.v = [k.v[0] + dx, k.v[1] + dy]; n.src = { ...o, ...g };
}
/** after painting in the Raster workspace: layers that are new get their picture on the artboard, layers that are gone lose it */
function sync() {
  for (const p of P.doc.pieces) { const gone = [], have = new Map(); walk(p.nodes, (n) => { if (!n.live) return; if (layerOf(n)) { refit(p, n); have.set(n.src.layer, n); } else gone.push(n); }); if (gone.length && p.id === P.cur) removeNodes(gone);
    for (const c of P.doc.canvases) if (c.board === p.id) c.layers.forEach((l, i) => { if (l.board) return; const g = R.paintedBox(R.pixels(l)); if (!g) return; l.board = true; const n = newNode('image', { name: uniqueName(l.name, nodeNames(p)), live: true, ...g, src: { canvas: c.id, layer: l.id, ...g } }), under = c.layers.slice(0, i).reverse().map((q) => have.get(q.id)).find((q) => q && p.nodes.includes(q)); if (under) p.nodes.splice(p.nodes.indexOf(under) + 1, 0, n); else p.nodes.push(n); }); }
}
on('change', sync);
/** the layer of artboard p that shows paint layer l */
export function nodeOf(p, l) { let r = null; if (p && l) walk(p.nodes, (n) => { if (n.live && n.src.layer === l.id) { r = n; return false; } }); return r; }
export const placeOf = (n, l) => M({ n, l });
const M = (t) => { const o = t.n.src; return mul(world(t.n), [t.n.w / o.w, 0, 0, t.n.h / o.h, -o.x * t.n.w / o.w, -o.y * t.n.h / o.h]); };   // painting → artboard
const pressure = (e) => (e.pointerType === 'pen' ? e.pressure : 1);
export function down(e, x, y) {
  let t = target(); if (t && (t.n.locked || !t.n.visible)) return toast(T(t.n.locked ? 'ras.locked' : 'ras.hidden', { name: t.n.name }), 'warn'); const pull = S.tool === 'smudge', rub = S.tool === 'eraser' || (e.pointerType === 'pen' && (e.buttons & 32) > 0); if (!t && (rub || pull)) return toast(T('ras.no_paint'), 'warn'); if (t && !rub && !pull) { const [a, b_] = apply(inv(M(t)), x, y), p = piece(); if ((a < 0 || b_ < 0 || a > t.c.w || b_ > t.c.h) && x >= 0 && y >= 0 && x <= p.w && y <= p.h) t = null; }   // it was moved or made smaller and does not reach here: a new one
  checkpoint(); const made = !t; t ||= newPaint(); const m = inv(M(t)), b = brushNow();
  now = { t, m, made }; stroke = pull && !rub ? new R.Smudge(t.l, b) : new R.Stroke(t.l, b, { erase: rub }); STROKE.layer = t.l.id; STROKE.c = stroke.c; const q = apply(m, x, y); if (e.shiftKey && last?.id === t.n.id) { const s = stroke.b.smooth; stroke.b.smooth = 0; stroke.add(last.x, last.y, last.p); stroke.add(...q, pressure(e)); stroke.b.smooth = s; } else stroke.add(...q, pressure(e));
}
export function move(e, pts) { if (!stroke) return false; for (const [x, y, p] of pts) stroke.add(...apply(now.m, x, y), p); return true; }
export function up() { if (!stroke) return false; const s = stroke, { t, made } = now; stroke = null; STROKE.layer = STROKE.c = null; const ok = s.end(); last = s.goalAt && { id: t.n.id, x: s.goalAt[0], y: s.goalAt[1], p: 1 }; if (!ok) { if (made) { removeNodes([t.n]); t.c.layers.splice(t.c.layers.indexOf(t.l), 1); if (!t.c.layers.length) P.doc.canvases.splice(P.doc.canvases.indexOf(t.c), 1); } dropCheckpoint(); return true; } refit(piece(), t.n); select([t.n.id]); changed(); return true; }
export const active = () => !!stroke;
/** the size of the brush on the artboard, for the ring at the mouse */
export function ring() { const t = target(), m = t ? M(t) : [1, 0, 0, 1]; return brushNow().size / 2 * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); }
export function turn(on_) { if (board.on === on_) return; board.on = on_; renderBrush(); }
/** a painting is about to go away or change size: its layers on artboards become ordinary pictures */
export function freeze(c, asset) { for (const p of P.doc.pieces) walk(p.nodes, (n) => { if (!n.live || n.src.canvas !== c.id) return; const t = layerOf(n); if (!t) return; n.asset = asset(t.l, n.src); delete n.live; delete n.src; }); }
/** is something painted at this spot of a live layer? (x, y in the layer) */
export function solid(n, x, y) { const t = layerOf(n), o = n.src; if (!t || x < 0 || y < 0 || x > n.w || y > n.h) return false; const px = Math.round(o.x + x * o.w / n.w), py = Math.round(o.y + y * o.h / n.h), d = R.pixels(t.l).getContext('2d').getImageData(px - 2, py - 2, 5, 5).data; for (let i = 3; i < 100; i += 4) if (d[i] > 20) return true; return false; }
