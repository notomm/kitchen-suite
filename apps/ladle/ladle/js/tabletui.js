// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Drawing on a tablet (add-on SET.addons.tablet, off by default): the small window with the QR code, and the desktop side of the link. app/tablet.js is the server, ladle/tablet the page on the tablet.
// tablet → Ladle: { tool } { size, opacity: 0 … 1 } { color } { brush: id } { do: … } { s: 'start' | 'add' | 'end' | 'cancel', … } { want: 'layers' | 'brushes' | 'boards' } { layer: { … } } { board } { sel } { move } { file, bytes follow }
//   { set: { a setting of the brush } } { brushdo: 'keep' | 'save' | 'reset' | 'rename' | 'delete', name } { shape: { kind, a, b, … }, seed, n } { photo: { where it goes }, bytes follow }
// Ladle → tablet: { st: what the bar and the windows show } and pictures: 1, 0, then x y w h W H strokes as 16-bit numbers, then a .png or .webp · 2, length of the id, id, .png = a picture of a brush
import { $, esc, toast, SET, setSetting, NATIVE } from './ui.js';
import { ic } from './icons.js';
import { P, on, piece, checkpoint, changed, undo, redo, setPiece, emit, value, setValue } from './core/doc.js';
import * as RU from './rasterui.js';
import * as R from './core/raster.js';
import { drawPiece } from './render.js';
import { newPaint, nodeOf } from './boardpaint.js';
import { picBytes } from './io/brushes.js';
import { KINDS } from './core/strokeshape.js';
import { TEXTS as BRUSH_TEXTS } from './brushmenu.js';
import { T } from './text.js';
const { S } = RU; let hooks = null, info = null, live = false, file = null, box = null, chosen = 0;
export const isOn = () => !!SET.addons?.tablet, setOn = (v) => { setSetting('addons', { ...(SET.addons || {}), tablet: !!v }); if (!v) close(); };
const say = (m) => NATIVE.tabletSend(typeof m === 'string' || m instanceof Uint8Array ? m : JSON.stringify(m));

// ---------------------------------------------------------------- the window with the code
export async function open() { if (!NATIVE) return; if (box) return; try { info = await NATIVE.tabletStart(); } catch (e) { return toast(T('tab.no_server', { why: e.message }), 'warn'); } if (!info.links.length) { NATIVE.tabletStop(); return toast(T('tab.no_net'), 'warn'); } chosen = 0; box = document.createElement('div'); box.className = 'tabletbox'; box.dataset.doc = 'tablet'; document.body.appendChild(box); render(); }
export function close() { if (!box) return; box.remove(); box = null; live = false; NATIVE.tabletStop(); }
const picture = (rows) => { const n = rows.length; let d = ''; rows.forEach((r, y) => { for (let x = 0; x < n; x++) if (r[x] === '1') d += `M${x + 4} ${y + 4}h1v1h-1z`; }); return `<svg viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`; };
function render() {
  if (!box) return; const L = info.links[chosen] || info.links[0], head = `<div class="tbh">${ic('tablet', 15)} <b>${esc(T('tab.title'))}</b><span class="grow"></span><button class="icb" data-x title="${esc(T('tab.stop'))}">${ic('x', 15)}</button></div>`;
  box.innerHTML = head + (info.connected ? `<div class="tbs"><i class="dot"></i> ${esc(T('tab.connected'))}</div>` : `<div class="tbq">${picture(L.qr)}</div><div>${esc(T('tab.how'))}</div>${info.links.length > 1 ? `<select data-l title="${esc(T('tab.net'))}">${info.links.map((q, i) => `<option value="${i}" ${i === chosen ? 'selected' : ''}>${esc(q.name)} · ${esc(q.ip)}</option>`).join('')}</select>` : ''}<input readonly value="${esc(L.url)}"><div class="muted tiny">${esc(T('tab.safe'))}</div>`);
  $('[data-x]', box).onclick = close; const s = $('[data-l]', box); if (s) s.onchange = () => { chosen = +s.value; render(); }; const i = $('input', box); if (i) i.onclick = () => i.select();
}

// ---------------------------------------------------------------- what the tablet shows
const TEXTS = ['actions', 'select', 'move', 'brush', 'smudge', 'eraser', 'layers', 'color', 'brushes', 'boards', 'pick', 'paintings', 'artboards', 'mirror', 'hand', 'import', 'full', 'fill', 'clear', 'deselect', 'new_layer', 'duplicate', 'delete', 'merge', 'lock_alpha', 'opacity', 'blend', 'undo', 'redo', 'off', 'waiting', 'taken', 'fit', 'touch', 'line', 'ellipse', 'no_paint', 'aim', 'aim_touch', 'aim_done', 'aim_reset', 'shape', 'filled', 'equal', 'steps', 'n', 'finger', 'photo', 'photo_bad', 'photo_big', 'place', 'cancel', 'cover', 'inside', 'flip', 'as_new'];
const list = () => [...Object.keys(R.PRESETS).map((k) => ({ id: k, name: T('brush.' + k), b: R.PRESETS[k] })), ...(SET.brushes || []).map((q, i) => ({ id: 'my' + i, name: q.name, b: q.b, own: true }))], now = () => (S.tool === 'eraser' ? S.eraser : S.tool === 'smudge' ? S.smudge : S.brush), curve = (v) => Math.max(1, Math.round(v * v * 500)), back = (s) => Math.sqrt(s / 500);
const thumb = (c, w, h) => { const k = R.makeCanvas(w, h), z = Math.min(w / c.width, h / c.height); k.getContext('2d').drawImage(c, (w - c.width * z) / 2, (h - c.height * z) / 2, c.width * z, c.height * z); return k.toDataURL('image/png'); };
let want = '', had = new Set(), sent = 0, timer = 0;
function state() {
  if (!live) return; const c = RU.painting(), l = RU.layer(), b = now(); const st = { name: c ? c.name : '', tool: /^(brush|eraser|smudge|shape|lasso|move)$/.test(S.tool) ? S.tool : 'brush', size: back(b.size), sizePx: b.size, opacity: b.opacity, color: S.color, color2: S.color2, b: { ...b }, w: c?.w || 0, h: c?.h || 0, id: c?.id || null, layer: l?.id || null, undo: true, redo: true, sel: S.sel, mirror: S.mirror, brush: S.from.brush || null, info: { ...RU.brushState(), next: RU.nextName() } };
  st.layers = c ? [...c.layers].reverse().map((l) => { const n = RU.boardOf(c) && nodeOf(RU.boardOf(c), l); return n ? { ...l, visible: n.visible, opacity: value(n, 'opacity')[0], blend: n.blend || 'normal' } : l; }).map((q) => ({ id: q.id, name: q.name, visible: q.visible, opacity: q.opacity, blend: q.blend, lockAlpha: q.lockAlpha, info: [q.blend !== 'normal' ? T('blend.' + q.blend) : '', q.opacity < 1 ? Math.round(q.opacity * 100) + '%' : ''].filter(Boolean).join(' · '), ...(want === 'layers' ? { pic: thumb(R.pixels(q), 92, 68) } : {}) })) : [];
  if (want === 'boards') st.boards = [...P.doc.canvases.filter((q) => !q.pat).map((q) => ({ id: q.id, kind: 'painting', name: q.name, on: q === c, pic: thumb(R.flatten(q), 132, 84) })), ...P.doc.pieces.filter((p) => !p.comp).map((p) => { const k = R.makeCanvas(p.w, p.h); drawPiece(k.getContext('2d'), p, null, 0); return { id: p.id, kind: 'artboard', name: p.name, on: c?.board === p.id, pic: thumb(k, 132, 84) }; })];
  st.swatches = [...new Set([...(P.doc.swatches || []).map((q) => (typeof q === 'string' ? q : q.c ? '#' + q.c.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('') : null)).filter(Boolean), '#ffffff', '#000000', '#9474d6', '#2ec4a0', '#ffee00', '#ff4b5c', '#3366ff', '#ff9a3c'])].slice(0, 24); say({ st }); if (c) front(c); for (const id of [b.pic, b.paper]) if (id && !had.has(id)) { had.add(id); picBytes(id).then((u) => { if (!u) return; const n = new TextEncoder().encode(id), m = new Uint8Array(2 + n.length + u.length); m[0] = 2; m[1] = n.length; m.set(n, 2); m.set(u, 2 + n.length); say(m); }); }
}
const soon = () => { clearTimeout(timer); timer = setTimeout(state, 60); };
/** what is in front of the paint on an artboard: the tablet puts it over the stroke you are drawing */
let shown = 0; function front(c) { const a = RU.boardOf(c) && RU.around(c), id = a?.over ? a.n : 0; if (id === shown) return; shown = id; if (!id) return say({ front: 0 }); a.over.toBlob(async (b) => { const u = new Uint8Array(await b.arrayBuffer()), m = new Uint8Array(1 + u.length); m[0] = 3; m.set(u, 1); say(m); }, 'image/webp', 0.9); }
let rough = null, fine = 0;   // the part that went out as a small, slightly blurred picture; when nothing happens for a moment it is sent again exactly
const sharpen = () => { clearTimeout(fine); if (rough) fine = setTimeout(() => { if (!live || !rough) return; if (inStroke || busy) return sharpen(); const r = rough; rough = null; view(r, true); }, 350); };
let mixed = null, busy = false, next = null, strokes = 0;
/** the painting with the artboard under it, or the part r of it */
function view(r, exact = false) { const c = RU.painting(); if (!c || !live) return; if (busy) { next = next && r && next.r ? { r: { x: Math.min(next.r.x, r.x), y: Math.min(next.r.y, r.y), r: Math.max(next.r.r, r.r), b: Math.max(next.r.b, r.b) } } : { r: next ? null : r }; return; } busy = true;
  const x = r ? Math.max(0, Math.floor(r.x) - 1) : 0, y = r ? Math.max(0, Math.floor(r.y) - 1) : 0, w = Math.min(c.w, r ? Math.ceil(r.r) + 1 : c.w) - x, h = Math.min(c.h, r ? Math.ceil(r.b) + 1 : c.h) - y, n = strokes, done = () => { busy = false; const q = next; next = null; if (q) view(q.r); sharpen(); }; if (w <= 0 || h <= 0) return done();
  if (mixed?.width !== w || mixed.height !== h) mixed = R.makeCanvas(w, h); const m = mixed.getContext('2d'), flat = c.layers.every((l) => l.blend === 'normal'); m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, w, h); m.translate(-x, -y); if (RU.boardOf(c)) RU.compose(m, c); else if (flat) R.drawPainting(m, c); else m.drawImage(R.flatten(c), 0, 0); front(c); const part = mixed, loose = !exact && w * h > 600000; if (loose) rough = rough ? { x: Math.min(rough.x, x), y: Math.min(rough.y, y), r: Math.max(rough.r, x + w), b: Math.max(rough.b, y + h) } : { x, y, r: x + w, b: y + h };
  part.toBlob(async (b) => { const u = new Uint8Array(await b.arrayBuffer()), a = new Uint8Array(16 + u.length), d = new DataView(a.buffer); a[0] = 1; [x, y, w, h, c.w, c.h, n & 65535].forEach((v, i) => d.setUint16(2 + i * 2, v)); a.set(u, 16); await say(a); done(); }, loose ? 'image/webp' : 'image/png', 0.95); }

// ---------------------------------------------------------------- what the tablet asks for
const layerOf = (id) => RU.painting()?.layers.find((q) => q.id === id), edit = (f) => { checkpoint(); f(); changed(); };
const DO = { undo, redo, fill: RU.fillAll, clear: RU.clear, deselect: RU.deselect, mirror: () => { S.mirror = !S.mirror; RU.renderBrush(); RU.redraw(); }, new_layer: RU.addLayer, duplicate: RU.duplicateLayer, delete: RU.deleteLayer, merge: RU.mergeDown };
let inStroke = false, photo = null;
const fit_ = (v, a, b) => Math.max(a, Math.min(b, Number.isFinite(+v) ? +v : 0));
/** a photo from the tablet, where it was put */
async function place(q, bytes) {
  let img; try { img = await createImageBitmap(new Blob([bytes])); } catch { say({ placed: 0 }); return toast(T('tab.photo_bad'), 'warn'); } const name = String(q.name || '').replace(/\.[^.]*$/, '').trim().slice(0, 60) || T('tab.photo');
  if (q.fresh || !RU.painting()) { const c = RU.addPainting(name, img.width, img.height); const l = c.layers[0], k = R.makeCanvas(c.w, c.h); k.getContext('2d').drawImage(img, 0, 0); R.commit(l, k, { x: 0, y: 0, w: c.w, h: c.h }); l.name = name; changed(); if (!hooks.raster()) hooks.toRaster(); } else await RU.placePicture(img, name, { x: fit_(q.x, -1e5, 1e5), y: fit_(q.y, -1e5, 1e5), w: fit_(q.w, 1, 1e5), h: fit_(q.h, 1, 1e5), r: fit_(q.r, -100, 100), flip: !!q.flip });
  img.close(); state(); view(); say({ placed: 1 });
}
async function got(m) {
  if (typeof m !== 'string') { if (photo) { const q = photo; photo = null; return place(q, new Uint8Array(m)); } if (file) { const n = file; file = null; await RU.importBrushes([{ name: n, bytes: new Uint8Array(m) }]); want = 'brushes'; state(); brushPics(); } return; } m = JSON.parse(m);
  if (m.hello) { live = true; shown = -1; had = new Set(); strokes = 0; if (!hooks.raster()) hooks.toRaster(); if (!RU.painting()) { if (piece() && P.doc.canvases.length === 0) { checkpoint(); const t = newPaint(); RU.open(t.c.id); changed(); } else if (P.doc.canvases[0]) RU.open(P.doc.canvases[0].id); } say({ T: Object.fromEntries(TEXTS.map((k) => [k, T('tab.' + k)]).concat(BRUSH_TEXTS.map((k) => ['br.' + k, T('br.' + k)]))), blends: Object.keys(R.BLENDS).map((k) => [k, T('blend.' + k)]) }); state(); view(); return; }
  if (!live) return; if (m.tool && !m.s && !m.shape) { RU.setTool(m.tool); return soon(); } if (m.size !== undefined) { now().size = curve(m.size); RU.remember(); return; } if (m.opacity !== undefined) { now().opacity = Math.max(0.01, Math.min(1, m.opacity)); RU.remember(); return; } if (m.color) return RU.setColor(m.color); if (m.brush) { const q = list().find((x) => x.id === m.brush); if (q) { S.tool = 'brush'; RU.pickBrush(q.id); state(); } return; }
  if (m.set) { for (const [k, v] of Object.entries(m.set)) RU.setBrush(k, v); return; } if (m.brushdo) { RU.brushDo(String(m.brushdo), m.name); state(); return; } if (m.photo) { photo = m.photo; return; }
  if (m.shape) { const q = m.shape, ok = Object.hasOwn(KINDS, q.kind) && [q.a, q.b].every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)); strokes = m.n; inStroke = true; const r = ok && RU.remote.shape({ tool: m.tool === 'eraser' ? 'eraser' : 'brush', seed: m.seed }, { kind: q.kind, filled: !!q.filled, n: fit_(q.n, 3, 12) }, q.a, q.b, { equal: !!q.equal }); inStroke = false; if (!r) return say({ no: m.n }); sent = key(); return view(r); }
  if (m.want !== undefined) { want = m.want; state(); if (want === 'brushes') brushPics(); return; } if (m.do) { if (Object.hasOwn(DO, m.do)) DO[m.do](); return soon(); } if (m.file) { file = String(m.file).slice(0, 120); return; }
  if (m.s === 'start') { inStroke = RU.remote.start({ tool: m.tool, seed: m.seed, b: m.b }); strokes = m.n; if (!inStroke) say({ no: m.n }); else RU.remote.add(m.p); return; } if (m.s === 'add') { if (inStroke) RU.remote.add(m.p); return; } if (m.s === 'end' || m.s === 'cancel') { if (!inStroke) return; if (m.s === 'cancel') { RU.remote.end(false); inStroke = false; return; } const r = RU.remote.end(); inStroke = false; sent = key(); view(r || { x: 0, y: 0, r: 1, b: 1 }); return; }
  if (m.fill) { RU.remote.fill(m.fill[0], m.fill[1], m.color2); return; } if (m.sel !== undefined) { S.sel = m.sel?.length > 2 ? m.sel : null; RU.redraw(); return soon(); } if (m.move) return RU.nudge(Math.round(m.move[0]), Math.round(m.move[1]), 'tab-move' + m.n);
  if (m.layer) { const l = layerOf(m.layer.id); if (!l) return; P.layer = l.id; const q = m.layer; const nd = RU.boardOf() && nodeOf(RU.boardOf(), l), to = nd || l; if ('visible' in q) edit(() => { to.visible = !!q.visible; }); else if ('opacity' in q) edit(() => { const v = Math.max(0, Math.min(1, +q.opacity)); if (nd) setValue(nd, 'opacity', [v]); else l.opacity = v; }); else if ('blend' in q && R.BLENDS[q.blend]) edit(() => { if (nd) { if (q.blend !== 'normal') nd.blend = q.blend; else delete nd.blend; } else l.blend = q.blend; }); else if ('lockAlpha' in q) edit(() => { l.lockAlpha = !!q.lockAlpha; }); else if (q.do && Object.hasOwn(DO, q.do)) DO[q.do](); else RU.renderPanels(); return state(); }
  if (m.board) { if (P.doc.canvases.some((c) => c.id === m.board)) RU.open(m.board); else if (P.doc.pieces.some((p) => p.id === m.board)) RU.paintOn(piece(m.board)); emit('canvas'); if (!hooks.raster()) hooks.toRaster(); want = ''; state(); view(); }
}
function brushPics() { const L = list(); let i = 0; const go = () => { if (!live || want !== 'brushes') return; const part = L.slice(i, i + 6).map((q) => ({ id: q.id, name: q.name, pic: R.sample(R.makeCanvas(290, 68), q.b, 'rgb(230,230,230)').toDataURL() })); say({ brushes: part, from: i, of: L.length }); i += 6; if (i < L.length) setTimeout(go, 0); }; go(); }
export function init(h) {
  hooks = h; if (!NATIVE?.onTabletMsg) return; let line = Promise.resolve(); NATIVE.onTabletMsg((m) => { line = line.then(() => got(m)).catch((e) => console.warn(e)); }); NATIVE.onTabletState((i) => { info = i; if (!i.connected) { live = false; if (inStroke) { RU.remote.end(false); inStroke = false; } } render(); });
  on('change open canvas', () => { if (!live) return; soon(); if (!inStroke && sent !== key()) { sent = key(); view(); } }); on('tool tool-size brushes', soon);
}
/** what is on the painting now: the picture is sent again only when it is another */
const key = () => { const c = RU.painting(); return c && JSON.stringify([c.id, c.w, c.h, c.bg, RU.boardOf(c) && live ? RU.around(c).n : 0, c.layers.map((l) => [l.id, l.ver, l.visible, l.opacity, l.blend])]); };
