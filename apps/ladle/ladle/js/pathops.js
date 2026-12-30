// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Turning things into outlines: text, lines around shapes, and pictures (Image trace).
import { $, $$, esc, toast, SET, setSetting } from './ui.js';
import { piece, find, newNode, uniqueName, nodeNames, topSelected, removeNodes, groupNodes, select, checkpoint, changed, ASSETS, reparent } from './core/doc.js';
import { parts, pathBounds, pathD, scalePath, roundRectD, ellipseD, ID } from './core/geom.js';
import { SHAPE, leaves, setShape, islands, mapPath } from './core/outline.js';
import { rebox } from './core/gradient.js';
import { trace, traceImage } from './core/trace.js';
import { countPoints } from './core/tidy.js';
import { drawNode, pictureOf } from './render.js';
import { parsePath } from './io/svg.js';
import { T } from './text.js';
const WHITE = [1, 1, 1, 1], tick = () => new Promise((r) => setTimeout(r, 20));
/** draws with f(ctx) in a box (layer units) and traces what is there */
function traced(b, k, f, tol = 0.3) { k = Math.min(k, 6000 / b.w, 6000 / b.h, Math.sqrt(16e6 / (b.w * b.h))); const w = Math.ceil(b.w * k), h = Math.ceil(b.h * k), c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.setTransform(k, 0, 0, k, -b.x * k, -b.y * k); f(x); const d = x.getImageData(0, 0, w, h).data, F = new Uint8Array(w * h); for (let i = 0; i < F.length; i++) F[i] = d[i * 4 + 3]; const p = trace(F, w, h, { scale: k, tol }); return p && mapPath(p, [1, 0, 0, 1, b.x, b.y]); }
/** the letters of a text layer as one path, in the layer's own space; null when there is nothing to see */
export function textPath(n) { const m = Math.ceil(n.style.size * (n.along ? 1.3 : 0.4)), c = { ...structuredClone({ ...n, children: [] }), x: 0, y: 0, rot: 0, sx: 1, sy: 1, mod: [...WHITE], fx: undefined, blend: undefined, visible: true }; c.style.fill = [...WHITE]; delete c.style.grad; return traced({ x: -m, y: -m, w: n.w + 2 * m, h: n.h + 2 * m }, Math.max(2, 320 / n.style.size), (x) => drawNode(x, c, null, 0, WHITE)); }
/** a text layer becomes a path; its animations and actions stay */
export function outlineText(n) { const p = textPath(n); if (!p) return false; const fill = n.style.fill, grad = n.style.grad; delete n.text; delete n.along; n.style = { fill, stroke: null, strokeW: 4, ...(grad ? { grad } : {}) }; n.type = 'path'; n.path = p; setBox(n); return true; }
/** the box follows the path, without moving anything on screen (the pivot moves with it) */
export function setBox(n) { const b = pathBounds(n.path), w = Math.max(1, b.w), h = Math.max(1, b.h), px = n.pivot[0] * n.w, py = n.pivot[1] * n.h; if (n.style.pat) n.style.pat = { ...n.style.pat, x: +((n.style.pat.x || 0) - b.x).toFixed(2), y: +((n.style.pat.y || 0) - b.y).toFixed(2) }; for (const q of parts(n.path).flatMap((o) => o.pts)) { q.x -= b.x; q.y -= b.y; } if (n.style.grad) n.style.grad = rebox(n.style.grad, { x: 0, y: 0, w: n.w, h: n.h }, { ...b, w, h }); for (const c of n.children) { c.x -= b.x; c.y -= b.y; } Object.assign(n, { x: n.x + b.x, y: n.y + b.y, w, h, pivot: [(px - b.x) / w, (py - b.y) / h] }); for (const a of piece().anims) for (const t of a.tracks) if (t.node === n.id && t.prop === 'position') for (const k of t.keys) k.v = [k.v[0] + b.x, k.v[1] + b.y]; }
/** the line around a shape as a shape of its own, in the layer's space */
export function strokePath(n) {
  const w = n.style.strokeW; if (!n.style.stroke || !(w > 0)) return null; if (n.type !== 'path') { const make = (s) => (n.type === 'ellipse' ? ellipseD(s, s, n.w - 2 * s, n.h - 2 * s) : roundRectD(s, s, n.w - 2 * s, n.h - 2 * s, n.style.radius.map((r) => Math.max(0, r - s)))), close = (d) => ({ closed: true, pts: parsePath(d)[0].pts }); return n.w > 2 * w && n.h > 2 * w ? { ...close(make(0)), subs: [close(make(w))], rule: 'evenodd' } : close(make(0)); }
  const b = pathBounds(n.path), d = new Path2D(pathD(n.path)), m = w / 2 + 1; return traced({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m }, Math.max(2, Math.min(24, 40 / w)), (x) => { x.lineWidth = w; x.lineJoin = x.lineCap = 'round'; x.strokeStyle = '#fff'; x.stroke(d); }, 0.25);
}
/** the outline d pixels further out (d > 0) or in (d < 0), in the layer's space; null when nothing is left. join = 'round' | 'miter' */
export function offsetPath(path, d, join = 'round') {
  if (!d) return structuredClone(path); const b = pathBounds(path), m = Math.max(0, d) * (join === 'miter' ? 4 : 1) + 2, p = new Path2D(pathD({ ...path, closed: true, ...(path.subs ? { subs: path.subs.map((q) => ({ ...q, closed: true })) } : {}) }));
  return traced({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m }, Math.max(2, Math.min(12, 1400 / Math.max(b.w, b.h))), (x) => { x.fillStyle = x.strokeStyle = '#fff'; x.fill(p, path.rule || 'nonzero'); x.globalCompositeOperation = d > 0 ? 'source-over' : 'destination-out'; x.lineWidth = Math.abs(d) * 2; x.lineJoin = join; x.lineCap = 'round'; x.miterLimit = 4; x.stroke(p); }, 0.25);
}
const picks = (ok) => leaves(topSelected().filter((n) => !n.locked), ok);
export const canText = () => picks(/^text$/).length > 0;
export const canStroke = () => picks(SHAPE).some((n) => n.style.stroke && n.style.strokeW > 0);
export function textToPath() { const L = picks(/^text$/); if (!L.length) return; checkpoint(); let bad = 0; for (const n of L) if (!outlineText(n)) bad++; if (bad) toast(T('op.nothing'), 'warn'); changed(); }
/** Outline stroke. A shape with a fill too becomes two layers in a group, as in Illustrator */
export function outlineStroke() {
  const L = picks(SHAPE).filter((n) => n.style.stroke && n.style.strokeW > 0); if (!L.length) return toast(T('op.no_stroke'), 'warn'); checkpoint(); const out = [];
  for (const n of L) { const p = strokePath(n); if (!p) continue; const c = n.style.stroke, filled = !!n.style.fill; if (!filled) { n.type = 'path'; n.path = p; n.style = { fill: c, stroke: null, strokeW: 4 }; delete n.shape; setBox(n); out.push(n); continue; }
    const g = groupNodes([n], n.name), s = newNode('path', { name: uniqueName(T('op.line'), nodeNames()), path: p, style: { fill: c, stroke: null } }); for (const k of ['x', 'y', 'w', 'h', 'rot', 'sx', 'sy']) s[k] = n[k]; s.pivot = [...n.pivot]; g.children.push(s); setBox(s); if (n.type !== 'path') { const w = n.style.strokeW; if (n.w > 2 * w && n.h > 2 * w) { /* the fill of a box ends where its line begins */ const r = n.style.radius; const px = n.pivot[0] * n.w - w, py = n.pivot[1] * n.h - w; n.x += w; n.y += w; n.w -= 2 * w; n.h -= 2 * w; n.pivot = [px / n.w, py / n.h]; if (r) n.style.radius = r.map((v) => Math.max(0, v - w)); } } n.style.stroke = null; out.push(g); }
  select(out.map((n) => n.id)); changed();
}
export const canSplit = () => picks(/^path$/).some((n) => n.path.subs?.length);
/** every separate piece of a path becomes a layer (the letters of a word, the cells of a grid) */
/** loose = not in a group: Ungroup on a shape made of several parts */
export function splitPath(loose = false) { loose = loose === true;
  checkpoint(); const all = []; for (const n of picks(/^path$/)) { if (!n.path.subs?.length) continue; const open = parts(n.path).some((o) => !o.closed), L = open ? parts(n.path).map((o) => structuredClone({ closed: o.closed, pts: o.pts })) : islands(n.path); if (L.length < 2) continue; const f = find(n.id), made = L.map((p, i) => { const c = newNode('path', { name: n.name + ' ' + (i + 1), path: p }); c.style = structuredClone(n.style); for (const k of ['x', 'y', 'w', 'h', 'rot', 'sx', 'sy']) c[k] = n[k]; c.mod = [...n.mod]; c.pivot = [...n.pivot]; return c; }); f.list.splice(f.index + 1, 0, ...made); made.forEach((c) => { setBox(c); recentre(c); }); removeNodes([n]); if (loose) all.push(...made); else all.push(groupNodes(made, n.name)); } if (all.length) select(all.map((g) => g.id)); changed();
}
/** the pivot back in the middle, nothing moves (only without rotation and scale; otherwise it stays) */
function recentre(n) { if (!n.rot && n.sx === 1 && n.sy === 1) n.pivot = [0.5, 0.5]; }

// ---------------------------------------------------------------- image trace
const OPT = { colours: 8, detail: 60, smooth: 40, corners: 50 }, KINDS = { logo: { colours: 4, detail: 60, smooth: 45, corners: 60 }, drawing: { colours: 12, detail: 70, smooth: 40, corners: 45 }, bw: { colours: 2, detail: 60, smooth: 40, corners: 50 }, painting: { colours: 28, detail: 80, smooth: 25, corners: 35 } };
/** the pixels the tracer looks at, at most `most` on the longer side */
function pixelsOf(src, most) { const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height, k = Math.min(most / Math.max(sw, sh), Math.max(1, Math.min(4, 900 / Math.max(sw, sh)))), W = Math.max(1, Math.round(sw * k)), H = Math.max(1, Math.round(sh * k)), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, W, H); return { px: x.getImageData(0, 0, W, H).data, W, H, k }; }
const optsOf = (o, k) => ({ colours: o.colours, least: 4 * Math.min(1, k * k) + ((100 - o.detail) / 100) ** 2 * 900 * k, tol: (0.3 + (o.smooth / 100) ** 2 * 4), turn: 0.35 + (1 - o.corners / 100) * 1.1, scale: 1 }), fitTo = (L, q, w, h) => { for (const s of L) scalePath(s.path, w / q.W, h / q.H); return L; };
/** a picture as shapes: src = image or canvas, w × h = its size on the artboard */
export function shapesOf(src, w, h, o) { const q = pixelsOf(src, 1600); return fitTo(traceImage(q.px, q.W, q.H, optsOf(o, q.k)), q, w, h); }
/** the same without holding up the window: run(o, quick) → shapes, or null when a newer question came. quick = from a small picture */
function tracer(src, w, h) {
  const make = () => new Worker(new URL('./traceworker.js', import.meta.url), { type: 'module' }), pics = {}, ask = (W, q, o) => new Promise((done, bad) => { W.onmessage = ({ data }) => (data.error ? bad(new Error(data.error)) : done(fitTo(data.L, q, w, h))); W.onerror = (e) => bad(new Error(e.message)); W.postMessage({ px: q.px, w: q.W, h: q.H, o: optsOf(o, q.k) }); }); let quick = make(), full = make(), no = null;
  const stop = () => { if (!no) return; no(null); no = null; full.terminate(); full = make(); };
  return { stop, end() { no?.(null); no = null; quick.terminate(); full.terminate(); }, look: (o) => ask(quick, pics.q ||= pixelsOf(src, 380), o), run(o) { stop(); return new Promise((done, bad) => { no = done; ask(full, pics.f ||= pixelsOf(src, 1600), o).then((L) => { if (no === done) { no = null; done(L); } }, bad); }); } };
}
export const imageOf = () => { const n = topSelected().find((q) => q.type === 'image' && !q.locked); return n && pictureOf(n) ? n : null; };
/** the dialog. src: { img, w, h, name, done(shapes) } */
export function traceDialog(src) {
  const m = $('#askModal'), o = { ...OPT, ...(SET.trace || {}) }; let L = [], soon = 0, run = 0, full = false; const TR = tracer(src.img, src.w, src.h); const sl = (k, min, max) => `<label class="sl" title="${esc(T('tr.' + k + '_tip'))}"><span>${esc(T('tr.' + k))}</span><input type="range" min="${min}" max="${max}" value="${o[k]}" data-t="${k}"><output>${o[k]}</output></label>`, k = Math.min(1, 560 / src.w, 380 / src.h);
  m.innerHTML = `<div class="mini wide trc" data-doc="image-trace"><b>${esc(T('tr.title'))}</b><canvas width="${Math.round(src.w * k * 2)}" height="${Math.round(src.h * k * 2)}" style="width:${Math.round(src.w * k)}px"></canvas><div class="seg wide">${Object.keys(KINDS).map((q) => `<button data-kind="${q}">${esc(T('tr.k.' + q))}</button>`).join('')}</div>${sl('colours', 2, 40)}${sl('detail', 0, 100)}${sl('smooth', 0, 100)}${sl('corners', 0, 100)}<div class="muted" data-info></div><div class="row end"><button data-x>${esc(T('b.cancel'))}</button><button class="primary" data-ok>${esc(T('tr.ok'))}</button></div></div>`; m.classList.add('open');
  let busy = false, again = false; const cv = $('canvas', m), close = () => { clearTimeout(soon); run++; TR.end(); m.classList.remove('open'); m.innerHTML = ''; m.onkeydown = null; }, paint = () => { const x = cv.getContext('2d'); x.setTransform(k * 2, 0, 0, k * 2, 0, 0); x.clearRect(0, 0, src.w, src.h); for (const q of L) { x.fillStyle = `rgb(${q.colour.slice(0, 3).map((v) => Math.round(v * 255)).join(',')})`; x.fill(new Path2D(pathD(q.path)), 'evenodd'); } }, info = () => $('[data-info]', m), sharp = async () => { const me = run; try { const b = await TR.run({ ...o }); if (me !== run || !b) return; L = b; full = true; paint(); info().textContent = T('tr.info', { n: L.length, p: L.reduce((s, q) => s + countPoints(q.path), 0) }); } catch (e) { console.warn(e); if (info()) info().textContent = String(e.message || e); } };
  /** the sliders: a small picture answers at once and again and again while you drag; the real one follows when you stop */
  const later = async () => { full = false; run++; TR.stop(); clearTimeout(soon); if (busy) { again = true; return; } busy = true; const me = run; try { const a = await TR.look({ ...o }); if (!m.isConnected || !info()) return; L = a; paint(); info().textContent = T('tr.sharp'); } catch (e) { console.warn(e); } finally { busy = false; } if (again) { again = false; return later(); } if (me === run) soon = setTimeout(sharp, 220); };
  $$('[data-t]', m).forEach((i) => { i.oninput = () => { o[i.dataset.t] = +i.value; i.nextElementSibling.textContent = i.value; later(); }; }); $$('[data-kind]', m).forEach((b) => { b.onclick = () => { Object.assign(o, KINDS[b.dataset.kind]); $$('[data-t]', m).forEach((i) => { i.value = o[i.dataset.t]; i.nextElementSibling.textContent = i.value; }); later(); }; });
  $('[data-x]', m).onclick = close; m.onkeydown = (e) => { if (e.key === 'Escape') close(); }; $('[data-ok]', m).onclick = async () => { if (!full) { clearTimeout(soon); run++; $('[data-ok]', m).disabled = true; $('[data-info]', m).textContent = T('tr.busy'); const b = await TR.run({ ...o }); if (!b) return; L = b; } const R = L; setSetting('trace', o); close(); if (!R.length) return toast(T('op.nothing'), 'warn'); src.done(R); }; later();
}
const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
/** the shapes of a traced picture as layers in a group; at = where its top left corner goes */
export function placeShapes(L, name, x = 0, y = 0) { const made = L.map((q) => { const n = newNode('path', { name: uniqueName(hex(q.colour), nodeNames()), x, y, w: 1, h: 1, path: q.path, style: { fill: [...q.colour], stroke: null } }); piece().nodes.push(n); setShape(n, mapPath(n.path, [1, 0, 0, 1, x, y]), ID); return n; }); return groupNodes(made, uniqueName(name, nodeNames())); }
/** the picture layer becomes a group of shapes, in the same place and as large as it was */
const flat = (n) => { if (!n.live) return ASSETS.get(n.asset).img; const c = document.createElement('canvas'), o = n.src; c.width = o.w; c.height = o.h; c.getContext('2d').drawImage(pictureOf(n).img, -o.x, -o.y); return c; };
export function traceSelected() { const n = imageOf(); if (!n) return toast(T('tr.need'), 'warn'); traceDialog({ img: flat(n), w: n.w, h: n.h, done: (L) => { if (!find(n.id)) return; checkpoint(); const f = find(n.id), g = placeShapes(L, n.name); reparent(g, f.parent, f.index + 1); for (const k of ['rot', 'sx', 'sy']) g[k] = n[k]; g.x += n.x; g.y += n.y; g.mod = [...n.mod]; removeNodes([n]); select([g.id]); changed(); } }); }
export const items = () => [[T('op.text'), textToPath, 'Ctrl+Shift+O', !canText(), false, 'type'], [T('op.stroke'), outlineStroke, '', !canStroke(), false, 'circle-dot'], [T('op.split'), splitPath, '', !canSplit(), false, 'ungroup'], [T('tr.title') + '…', traceSelected, 'Ctrl+Shift+T', !imageOf(), false, 'image-to-shape']];
