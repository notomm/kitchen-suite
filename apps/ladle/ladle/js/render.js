// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Draws pieces onto a 2D canvas. The editor, thumbnails and the video export all use drawPiece(), so they always match.
// The rules follow Godot: strokes of rectangles and ellipses are inside the shape, colours multiply down the tree (modulate).
import { P, ASSETS, value, local, isShown, OVER } from './core/doc.js';
import { active, shaderOf, fxValues, drawnBox, wholePx, BEND } from './core/fx.js';
import { inner, animIn, setFit } from './core/comp.js';
import { partOf, isSheet, cell, frameSize } from './core/sheet.js';
import { run, runMesh } from './gl.js';
import { LOOK, hasPins, meshOf, bend, poseOf } from './core/puppet.js';
import { maskOf, hasLook, placeLetters, nine } from './core/extras.js';
import { pixels, drawPainting } from './core/raster.js';
import { geometry, sorted } from './core/gradient.js';
import { pathD, roundRectD, ellipseD, boundsOf, mul, inv } from './core/geom.js';
import { BLENDS, modeOf, asOne, bake } from './core/blend.js';
import * as PT from './core/pattern.js';

const css = (c, m = [1, 1, 1, 1]) => `rgba(${c.slice(0, 3).map((v, i) => Math.round(Math.max(0, Math.min(1, v * m[i])) * 255)).join(',')},${Math.max(0, Math.min(1, (c[3] ?? 1) * m[3]))})`;
export const FONTS = ['Inter', 'Open Sans', 'Space Grotesk', 'JetBrains Mono', 'Silkscreen', 'Press Start 2P', 'VT323'];
export const fontOf = (s) => `${s.bold ? 700 : 400} ${s.size}px "${s.font}", "Open Sans"`;
let meas = null; const mctx = () => (meas ||= document.createElement('canvas').getContext('2d'));
/** lines, widths and line height of a text (Godot's Label: ascent + descent, no extra spacing) */
export function textLayout(n) { const c = mctx(); c.font = fontOf(n.style); const lines = String(OVER.text?.(n) ?? n.text ?? '').split('\n'), m = c.measureText('Mg'), asc = Math.round(m.fontBoundingBoxAscent), lh = asc + Math.round(m.fontBoundingBoxDescent); return { lines, asc, lh, widths: lines.map((l) => c.measureText(l).width) }; }
export function fitText(n) { if (n.along) return; const L = textLayout(n); n.w = Math.max(4, Math.ceil(Math.max(...L.widths))); n.h = L.lh * L.lines.length; }
setFit(fitText);

const cache = new WeakMap();   // node → { key, path }: Path2D objects are only rebuilt when the shape changes
export function shapePath(n) {
  const key = n.type + n.w + '|' + n.h + '|' + (n.type === 'rect' ? n.style.radius : n.type === 'path' ? pathD(n.path) : ''); const c = cache.get(n); if (c?.key === key) return c.path;
  const d = n.type === 'rect' ? roundRectD(0, 0, n.w, n.h, n.style.radius) : n.type === 'ellipse' ? ellipseD(0, 0, n.w, n.h) : pathD(n.path), path = new Path2D(d); cache.set(n, { key, path }); return path;
}
/** a stroke that is being painted: the layer's pixels until it ends */
export const STROKE = { layer: null, c: null };
/** what a picture layer shows: its picture, or the pixels of a painting's layer (boardpaint.js) → { img, x, y, w, h } in the layer */
export function pictureOf(n) {
  if (!n.live) { const img = ASSETS.get(n.asset)?.img; return img ? { img, x: 0, y: 0, w: n.w, h: n.h } : null; } const l = P.doc.canvases.find((c) => c.id === n.src.canvas)?.layers.find((q) => q.id === n.src.layer); if (!l) return null; const img = STROKE.layer === l.id ? STROKE.c : pixels(l), kx = n.w / n.src.w, ky = n.h / n.src.h; return { img, x: -n.src.x * kx, y: -n.src.y * ky, w: img.width * kx, h: img.height * ky };
}
let tintCv = null;
/** a picture with its colours multiplied */
function tinted(img, m) { if (m[0] === 1 && m[1] === 1 && m[2] === 1) return img; tintCv ||= document.createElement('canvas'); const w = tintCv.width = img.naturalWidth || img.width, h = tintCv.height = img.naturalHeight || img.height, c = tintCv.getContext('2d'); c.drawImage(img, 0, 0, w, h); c.globalCompositeOperation = 'multiply'; c.fillStyle = css([m[0], m[1], m[2], 1]); c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'destination-in'; c.drawImage(img, 0, 0, w, h); return tintCv; }
function drawImage(ctx, n, m, an, t) {
  const pic = pictureOf(n), img = pic?.img; if (!img) { if (n.live) return; ctx.strokeStyle = '#e0605a'; ctx.strokeRect(0, 0, n.w, n.h); return; }
  const part = n.live ? null : partOf(n, P.doc.assets[n.asset], an, t, CLOCK.t ?? t); ctx.globalAlpha = Math.max(0, Math.min(1, m[3])); let src = img; if (n.crisp) ctx.imageSmoothingEnabled = false;
  src = tinted(img, m);
  if (part) ctx.drawImage(src, ...part, 0, 0, n.w, n.h); else if (n.slice && !n.live) for (const q of nine(n.slice, img.naturalWidth || img.width, img.naturalHeight || img.height, n.w, n.h)) ctx.drawImage(src, ...q); else ctx.drawImage(src, pic.x, pic.y, pic.w, pic.h); ctx.globalAlpha = 1; if (n.crisp) ctx.imageSmoothingEnabled = true;
}
/** fills a shape of layer n with its colour or its gradient */
function fill(ctx, p, rule, n, m) {
  if (n.style.pat) { const q = PT.patOf(n, P.doc); if (q && fillPattern(ctx, p, rule, n.w, n.h, q, n.style.pat, m)) return; } const g = n.style.grad; if (!g) { ctx.fillStyle = css(n.style.fill, m); return ctx.fill(p, rule); } const G = geometry(n, g), linear = g.kind === 'linear', o = linear ? ctx.createLinearGradient(...G.a, ...G.b) : ctx.createRadialGradient(0, 0, 0, 0, 0, 1); for (const s of sorted(g)) o.addColorStop(Math.max(0, Math.min(1, s.t)), css(s.c, m));
  if (linear) { ctx.fillStyle = o; return ctx.fill(p, rule); } ctx.save(); ctx.clip(p, rule); ctx.transform(...G.m); ctx.fillStyle = o; ctx.fillRect(-1e4, -1e4, 2e4, 2e4); ctx.restore();   // it can be stretched and turned, so it is painted in its own space
}
// ---- patterns: a tile that repeats, or (fades, rays, rings) the whole area at once
const TILES = new Map(), AREAS = new Map(), BUSY = new Set(); let patVer = 0; const keepFew = (M, n) => { while (M.size > n) M.delete(M.keys().next().value); }, used = (M, k) => { const v = M.get(k); if (v) { M.delete(k); M.set(k, v); } return v; };
/** a drawn or painted tile was changed */
export const patternsChanged = () => { patVer++; };
/** the size of one tile of a pattern that is an artboard, a painting or a picture → [w, h] of its source, or null when that is gone */
export function sourceOf(q) { if (q.kind === 'art') { const p = P.doc.pieces.find((x) => x.id === q.piece); return p && [p.w, p.h]; } if (q.kind === 'paint') { const c = P.doc.canvases.find((x) => x.id === q.canvas); return c && [c.w, c.h]; } const i = ASSETS.get(q.asset)?.img; return i && [i.naturalWidth || 256, i.naturalHeight || 256]; }
function tileSize(q) { if (!PT.TILED.test(q.kind)) return PT.tileOf(q); const s = sourceOf(q); if (!s) return null; const L = PT.LAYS[q.repeat] || PT.LAYS.grid; return [q.size * L.n[0], q.size * s[1] / s[0] * L.n[1]]; }
function drawTile(x, q, w, h, m) {
  if (!PT.TILED.test(q.kind)) { if (q.a) { x.fillStyle = css(q.a, m); x.fillRect(-1, -1, w + 2, h + 2); } for (const o of PT.draw(q, { x: 0, y: 0, w, h })) inkPattern(x, q, new Path2D(o.d), o.c, m); return; }
  const [sw, sh] = sourceOf(q), L = PT.LAYS[q.repeat] || PT.LAYS.grid, k = q.size / sw, one = (y) => { if (q.kind === 'art') { const p = P.doc.pieces.find((z) => z.id === q.piece), up = PLACE; drawPiece(y, p, null, 0, { bg: false }); PLACE = up; } else if (q.kind === 'paint') drawPainting(y, P.doc.canvases.find((z) => z.id === q.canvas)); else y.drawImage(ASSETS.get(q.asset).img, 0, 0, sw, sh); }, out = q.kind === 'art' ? 1 : 0;
  if (q.kind === 'art') { const p = P.doc.pieces.find((z) => z.id === q.piece); if (p.bg) { x.fillStyle = css(p.bg); x.fillRect(-1, -1, w + 2, h + 2); } } x.scale(k, k); if (q.crisp) x.imageSmoothingEnabled = false; for (let j = -1 - out; j <= 1; j++) for (let i = -1 - out; i <= 1; i++) for (const [ax, ay, mx, my] of L.at) { x.save(); x.translate((ax + i * L.n[0]) * sw, (ay + j * L.n[1]) * sh); if (mx || my) { x.translate(mx ? sw : 0, my ? sh : 0); x.scale(mx ? -1 : 1, my ? -1 : 1); } one(x); x.restore(); }
  if (m[0] !== 1 || m[1] !== 1 || m[2] !== 1) { x.setTransform(1, 0, 0, 1, 0, 0); const c = tinted(x.canvas, m); x.globalCompositeOperation = 'copy'; x.drawImage(c, 0, 0, x.canvas.width, x.canvas.height); }
}
function inkPattern(x, q, path, c, m) { const col = c === 'a' ? q.a : c === 'm' ? PT.middle(q) : q.b; if (!col) { x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; } else x.fillStyle = css(col, m); x.fill(path); x.globalCompositeOperation = 'source-over'; }
/** fills a path (in the space of a box w × h) with pattern q as st says. false: the pattern has nothing to show */
export function fillPattern(ctx, path, rule, w, h, q, st = {}, m = [1, 1, 1, 1]) {
  if (BUSY.has(q.id)) return false; const M = PT.matrixOf(q, st, w, h), T = ctx.getTransform(), k0 = Math.max(Math.hypot(T.a, T.b), Math.hypot(T.c, T.d)) * (st.s || 1), t3 = [m[0], m[1], m[2], 1];
  if (!PT.TILED.test(q.kind) && PT.field(q)) {
    /* drawn once into a picture: thousands of dots are slow to fill again at every move of the mouse */ const kf = Math.min(4096 / Math.max(w, h), Math.pow(2, Math.ceil(Math.log2(Math.max(0.05, k0 / (st.s || 1))) * 2) / 2)), cw = Math.max(1, Math.round(w * kf)), ch = Math.max(1, Math.round(h * kf)), key = JSON.stringify([q, st, w, h, cw, ch, t3]); let c = used(AREAS, key);
    if (!c) { c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d'); x.scale(cw / w, ch / h); if (q.a) { x.fillStyle = css(q.a, t3); x.fillRect(0, 0, w, h); } x.transform(...M); for (const o of PT.draw(q, PT.areaOf(M, w, h), M, { w, h })) inkPattern(x, q, new Path2D(o.d), o.c, t3); AREAS.set(key, c); keepFew(AREAS, 16); }
    ctx.save(); ctx.clip(path, rule); ctx.globalAlpha *= m[3]; ctx.drawImage(c, 0, 0, cw, ch, 0, 0, w, h); ctx.restore(); return true;
  }
  const S = tileSize(q); if (!S || !(S[0] > 0.5 && S[1] > 0.5)) return false; const near = Math.pow(2, Math.ceil(Math.log2(Math.max(0.05, k0)) * 2) / 2), k = Math.min(near, 3072 / Math.max(...S)), crisp = q.crisp && PT.TILED.test(q.kind), src = PT.TILED.test(q.kind) && sourceOf(q), kk = crisp ? Math.max(1, Math.round(k0 * q.size / src[0])) * src[0] / q.size : k, W = Math.max(1, Math.round(S[0] * kk)), H = Math.max(1, Math.round(S[1] * kk)), key = JSON.stringify([q, W, H, t3, PT.TILED.test(q.kind) ? patVer : 0]); let c = used(TILES, key);
  if (!c) { c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.scale(W / S[0], H / S[1]); BUSY.add(q.id); const root = ROOT, lv = level; level += 4; try { drawTile(x, q, S[0], S[1], t3); } finally { BUSY.delete(q.id); ROOT = root; level = lv; } TILES.set(key, c); keepFew(TILES, 60); }
  const f = ctx.createPattern(c, 'repeat'); f.setTransform(new DOMMatrix(M).scale(S[0] / W, S[1] / H)); ctx.save(); ctx.globalAlpha *= m[3]; if (crisp) ctx.imageSmoothingEnabled = false; ctx.fillStyle = f; ctx.fill(path, rule); ctx.restore(); return true;
}
/** a small picture of a pattern */
export function patternPicture(q, w, h, scale = 1) { const d = Math.min(2, globalThis.devicePixelRatio || 1), c = document.createElement('canvas'); c.width = w * d; c.height = h * d; const x = c.getContext('2d'); x.scale(d * scale, d * scale); const p = new Path2D(); p.rect(0, 0, w / scale, h / scale); fillPattern(x, p, 'nonzero', w / scale, h / scale, q); return c; }
function drawShape(ctx, n, m) {
  const s = n.style, p = shapePath(n), sw = s.stroke ? s.strokeW : 0;
  if (n.type === 'path') { if (s.fill) fill(ctx, p, n.path.rule || 'nonzero', n, m); if (sw) { ctx.lineWidth = sw; ctx.lineJoin = ctx.lineCap = 'round'; ctx.strokeStyle = css(s.stroke, m); ctx.stroke(p); } return; }
  if (!sw) { if (s.fill) fill(ctx, p, 'nonzero', n, m); return; }
  const w = n.w - 2 * sw, h = n.h - 2 * sw; if (w <= 0 || h <= 0) { ctx.fillStyle = css(s.stroke, m); ctx.fill(p); return; }
  const inner = new Path2D(n.type === 'rect' ? roundRectD(sw, sw, w, h, s.radius.map((r) => Math.max(0, r - sw))) : ellipseD(sw, sw, w, h));
  if (s.fill) fill(ctx, inner, 'nonzero', n, m);
  const ring = new Path2D(p); ring.addPath(inner); ctx.fillStyle = css(s.stroke, m); ctx.fill(ring, 'evenodd');
}
/** where every letter of a text on a path goes */
export function lettersOf(n) { const c = mctx(); c.font = fontOf(n.style); const text = [...String(OVER.text?.(n) ?? n.text ?? '').replace(/\n/g, ' ')], S = [0]; let s = ''; for (const q of text) { s += q; S.push(c.measureText(s).width); } return placeLetters(n.along, S, S.at(-1), n.style.align || 0).map((q) => ({ ...q, ch: text[q.i] })); }
/** the outline of a text is around its letters, behind them (Godot's outline_size) */
function edgeOf(ctx, n, m) { const s = n.style; if (!s.stroke || !(s.strokeW > 0)) return false; ctx.lineWidth = s.strokeW * 2; ctx.lineJoin = 'round'; ctx.strokeStyle = css(s.stroke, m); return true; }
function drawAlong(ctx, n, m) { ctx.font = fontOf(n.style); ctx.fillStyle = css(n.style.fill, m); ctx.textBaseline = 'alphabetic'; for (const edge of edgeOf(ctx, n, m) ? [true, false] : [false]) for (const q of lettersOf(n)) { ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.turn); if (edge) ctx.strokeText(q.ch, -q.w / 2, -(n.along.lift || 0)); else ctx.fillText(q.ch, -q.w / 2, -(n.along.lift || 0)); ctx.restore(); } }
function drawText(ctx, n, m) { if (n.along) return drawAlong(ctx, n, m); const L = textLayout(n), a = n.style.align; ctx.font = fontOf(n.style); ctx.fillStyle = css(n.style.fill, m); ctx.textBaseline = 'alphabetic'; const X = (i) => (a === 1 ? (n.w - L.widths[i]) / 2 : a === 2 ? n.w - L.widths[i] : 0); if (edgeOf(ctx, n, m)) L.lines.forEach((l, i) => ctx.strokeText(l, X(i), i * L.lh + L.asc)); L.lines.forEach((l, i) => ctx.fillText(l, X(i), i * L.lh + L.asc)); }
/** the clock of the shaders: null = the animation's time (so a video is always the same), a number = seconds while you look at a shader */
export const CLOCK = { t: null };
const pool = []; let level = 0, PLACE = [1, 0, 0, 1, 0, 0];   // PLACE: where the layer that is being drawn is on its artboard
let ROOT = null;   // { ctx, base, w, h }: the picture of the artboard that is being drawn
/** the artboard as it is so far, without the layers that come after */
function behind() { if (!ROOT) return null; const { ctx, base, w, h, bg } = ROOT, k = Math.min(1, 1280 / Math.max(w, h)), c = (behind.c ||= document.createElement('canvas')), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)); c.width = W; c.height = H; const x = c.getContext('2d'), M = new DOMMatrix([W / w, 0, 0, H / h, 0, 0]).multiply(base.inverse()); x.fillStyle = bg ? css(bg) : '#000'; x.fillRect(0, 0, W, H); x.setTransform(M); x.drawImage(ctx.canvas, 0, 0); return c; }
BEND.box = (n, an, t, b) => { const sh = shaderOf(n), o = { size: [n.w, n.h], area: [b.x, b.y, b.w, b.h], time: CLOCK.t ?? t, tint: [1, 1, 1, 1], place: PLACE, board: ROOT ? [ROOT.w, ROOT.h] : undefined, free: 'box', values: (ir) => fxValues(n, sh, ir, an, t) }; if (!run(sh, { width: 1, height: 1 }, o) || !o.out) return null; const q = o.out; return { x: q.x, y: q.y, w: q.w, h: q.h }; };
/** a clear canvas for the area b of a layer, as sharp as where it will be drawn; f(x) draws in the layer's own space */
function buffer(ctx, b, f) {
  const T = ctx.getTransform(), k0 = Math.max(Math.hypot(T.a, T.b), Math.hypot(T.c, T.d)), k = Math.max(0.05, Math.min(k0, 4096 / Math.max(b.w, b.h), Math.sqrt(Math.max(4e6, 2 * ctx.canvas.width * ctx.canvas.height) / Math.max(1, b.w * b.h)))), c = (pool[level] ||= document.createElement('canvas')), w = Math.max(1, Math.round(b.w * k)), h = Math.max(1, Math.round(b.h * k)); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.setTransform(w / b.w, 0, 0, h / b.h, 0, 0); x.translate(-b.x, -b.y); level++; try { f(x); } finally { level--; } return { c, x, w, h, k: w / b.w };
}
/** a layer with a shader: it is drawn alone, children included, then the shader paints the result */
function drawFx(ctx, n, an, t, m) {
  const b0 = drawnBox(n, an, t, 'fx'); if (!b0) return true; const b = wholePx(b0), { c, w, h } = buffer(ctx, b, (x) => drawContent(x, n, an, t, [1, 1, 1, 1]));
  const sh = shaderOf(n), o = { size: [n.w, n.h], area: [b.x, b.y, b.w, b.h], time: CLOCK.t ?? t, tint: m, place: PLACE, board: ROOT ? [ROOT.w, ROOT.h] : undefined, behind, free: true, values: (ir) => fxValues(n, sh, ir, an, t) }, out = run(sh, c, o); if (!out) return false; const q = o.out; if (q) ctx.drawImage(out, 0, 0, q.W, q.H, q.x, q.y, q.w, q.h); else ctx.drawImage(out, 0, 0, w, h, b.x, b.y, b.w, b.h); return true;
}
/** a clipping mask: the other layers of the group, only where the mask has something */
function drawMasked(ctx, n, mk, an, t, m) {
  const b0 = drawnBox(n, an, t, false); if (!b0) return; const b = wholePx(b0), A = buffer(ctx, b, (x) => { for (const k of n.children) if (k !== mk && !k.mask) drawNode(x, k, an, t, m); const B = buffer(x, b, (y) => drawNode(y, mk, an, t, [1, 1, 1, 1])); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'destination-in'; x.drawImage(B.c, 0, 0, B.w, B.h, 0, 0, x.canvas.width, x.canvas.height); }); ctx.drawImage(A.c, 0, 0, A.w, A.h, b.x, b.y, b.w, b.h);
}
/** 3D views: three.js is only loaded when a project has one */
export const STAGE = { m: null, wait: null, edit: null, changed: () => { }, load() { return (this.wait ||= import('./stage.js').then((m) => { this.m = m; m.setOnLoad(() => this.changed()); this.changed(); return m; }, (e) => { this.wait = null; console.error(e); throw e; })); } };
function drawView(ctx, n, m, an, t) {
  if (!STAGE.m) { STAGE.load(); return; } const T = ctx.getTransform(), k = Math.max(0.05, Math.min(Math.max(Math.hypot(T.a, T.b), Math.hypot(T.c, T.d)), 2048 / Math.max(n.w, n.h))), src = STAGE.m.draw(n, an, t, Math.round(n.w * k), Math.round(n.h * k), CLOCK.t ?? t, STAGE.edit === n.id && !!ctx.canvas.isConnected); ctx.globalAlpha = Math.max(0, Math.min(1, m[3])); if (n.scene.px > 1) ctx.imageSmoothingEnabled = false; ctx.drawImage(tinted(src, m), 0, 0, n.w, n.h); ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = true;
}
/** puppet warp: the layer is drawn at rest, then its picture is bent with the pins */
const straight = (n) => ({ ...n, puppet: undefined });
const boxOnly = LOOK.of; LOOK.of = (n) => { if (typeof document === 'undefined') return boxOnly(n); const q = straight(n), b0 = drawnBox(q, null, 0, false) || { x: 0, y: 0, w: n.w, h: n.h }, box = wholePx({ x: b0.x - 1, y: b0.y - 1, w: b0.w + 2, h: b0.h + 2 }), k = 256 / Math.max(box.w, box.h), c = document.createElement('canvas'), w = c.width = Math.max(1, Math.round(box.w * k)), h = c.height = Math.max(1, Math.round(box.h * k)), x = c.getContext('2d', { willReadFrequently: true }); x.setTransform(w / box.w, 0, 0, h / box.h, 0, 0); x.translate(-box.x, -box.y); drawContent(x, q, null, 0, [1, 1, 1, 1]); const d = x.getImageData(0, 0, w, h).data, a = new Uint8Array(w * h); let any = false; for (let i = 0; i < a.length; i++) if (d[i * 4 + 3] > 4) { a[i] = 1; any = true; } if (!any || isSheet(n)) a.fill(1); return { box, w, h, a }; };
LOOK.ver = (n) => (n.live ? P.doc.canvases.find((c) => c.id === n.src.canvas)?.layers.find((q) => q.id === n.src.layer)?.ver : 0);
function drawPuppet(ctx, n, an, t, m) { const M = meshOf(n), to = bend(M, poseOf(n, an, t)), b = wholePx(boundsOf(to)), s = buffer(ctx, M.box, (x) => drawContent(x, straight(n), an, t, m)), k = Math.min(s.k, 4096 / Math.max(b.w, b.h)), w = Math.max(1, Math.round(b.w * k)), h = Math.max(1, Math.round(b.h * k)), out = runMesh(s.c, { from: M.box, verts: M.verts, to, tris: M.tris, box: b, w, h }); if (out) ctx.drawImage(out, 0, 0, w, h, b.x, b.y, b.w, b.h); else drawContent(ctx, straight(n), an, t, m); }
function drawContent(ctx, n, an, t, m) { if (hasPins(n)) return drawPuppet(ctx, n, an, t, m); const mk = maskOf(n); if (mk) return drawMasked(ctx, n, mk, an, t, m); if (n.type === 'text') drawText(ctx, n, m); else if (n.type === 'image') drawImage(ctx, n, m, an, t); else if (n.type === 'view3d') drawView(ctx, n, m, an, t); else if (n.type !== 'group' && n.type !== 'use') drawShape(ctx, n, m); ctx.globalCompositeOperation = 'source-over'; const a = animIn(n, an); for (const k of inner(n)) drawNode(ctx, k, a, t, m); }
const drawBody = (ctx, n, an, t, m) => { if (!active(n) || !drawFx(ctx, n, an, t, m)) drawContent(ctx, n, an, t, m); };
/** the shadow and the glow of a layer (what: null = the layer on top of them too) */
function drawLook(ctx, n, an, t, m, body = true) {
  const b0 = drawnBox(n, an, t, 'fx'); if (!b0) return; const b = wholePx(b0), { c, w, h } = buffer(ctx, b, (x) => drawBody(x, n, an, t, m)); level++; try {
    const T = ctx.getTransform(), k = Math.sqrt(Math.abs(T.a * T.d - T.b * T.c)), throw_ = (e, dx, dy, times) => { const s = buffer(ctx, b, () => { }), x = s.x; x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(c, 0, 0, w, h, 0, 0, s.w, s.h); x.globalCompositeOperation = 'source-in'; x.fillStyle = css(e.c, [m[0], m[1], m[2], 1]); x.fillRect(0, 0, s.w, s.h); ctx.save(); ctx.globalCompositeOperation = 'source-over'; if (e.blur > 0) ctx.filter = `blur(${(e.blur * k / 2).toFixed(2)}px)`; for (let i = times; i > 0; i--) { ctx.globalAlpha = Math.min(1, i); ctx.drawImage(s.c, 0, 0, s.w, s.h, b.x + dx, b.y + dy, b.w, b.h); } ctx.restore(); };
    const both = () => { if (n.shadow) throw_(n.shadow, n.shadow.x, n.shadow.y, 1); if (n.glow) throw_(n.glow, 0, 0, Math.max(0, Math.min(6, n.glow.strength))); }; if (!body || !modeOf(n) || n.blend === 'add') both(); else { /* as in Photoshop and Godot: the layer mixes with what is behind its shadow, not with the shadow */ const to = ctx, op = ctx.globalCompositeOperation, B = wholePx(drawnBox(n, an, t)), s = buffer(ctx, B, (x) => { ctx = x; try { both(); } finally { ctx = to; } x.globalCompositeOperation = 'destination-out'; x.drawImage(c, 0, 0, w, h, b.x, b.y, b.w, b.h); }); ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(s.c, 0, 0, s.w, s.h, B.x, B.y, B.w, B.h); ctx.globalCompositeOperation = op; } } finally { level--; } if (body) ctx.drawImage(c, 0, 0, w, h, b.x, b.y, b.w, b.h);
}
/** a blending mode: the layer is drawn alone, with everything inside it, then mixed with what is behind */
function drawMixed(ctx, n, an, t, m) { const b0 = drawnBox(n, an, t, 'fx'); if (!b0) return; const b = wholePx(b0), { c, w, h } = buffer(ctx, b, (x) => drawContent(x, n, an, t, m)); ctx.drawImage(c, 0, 0, w, h, b.x, b.y, b.w, b.h); }
let STOP = null, UNDER = false;
export function drawNode(ctx, n, an, t, mod) {
  if (UNDER && !STOP) return; if (!isShown(n) && n !== STOP) return; const o = value(n, 'opacity', an, t), c = value(n, 'tint', an, t), m = [mod[0] * c[0], mod[1] * c[1], mod[2] * c[2], mod[3] * o[0]]; if (m[3] <= 0 && n !== STOP) return;
  const L = local(n, an, t), up = PLACE; PLACE = mul(up, L); ctx.save(); ctx.transform(...L); const mode = modeOf(n); if (mode) ctx.globalCompositeOperation = BLENDS[mode];
  if (n === STOP) STOP = null; else if (hasLook(n)) drawLook(ctx, n, an, t, m); else if (mode && !active(n) && (mode !== 'add' || asOne(n))) drawMixed(ctx, n, an, t, m); else drawBody(ctx, n, an, t, m); ctx.restore(); PLACE = up;
}
/** the piece at time t of animation `an`, at the context's current origin and scale */
export function drawPiece(ctx, p, an, t, { bg = true } = {}) {
  ctx.save(); if (p.clip) { ctx.beginPath(); ctx.rect(0, 0, p.w, p.h); ctx.clip(); }
  if (bg && p.bg) { ctx.fillStyle = css(p.bg); ctx.fillRect(0, 0, p.w, p.h); }
  PLACE = [1, 0, 0, 1, 0, 0]; const was = ROOT; ROOT = { ctx, base: ctx.getTransform(), w: p.w, h: p.h, bg: p.bg }; try { for (const n of p.nodes) drawNode(ctx, n, an, t, [1, 1, 1, 1]); } finally { ROOT = was; } ctx.restore();
}
export { css };
/** the frames of a sheet without gaps, for engines that want an even grid */
export function sheetPicture(n) { const s = n.sheet, a = P.doc.assets[n.asset], img = ASSETS.get(n.asset)?.img, [w, h] = frameSize(n, a).map((v) => Math.max(1, Math.round(v))), c = document.createElement('canvas'), x = c.getContext('2d'); c.width = w * s.cols; c.height = h * s.rows; if (img) for (let i = 0; i < s.n; i++) x.drawImage(img, ...cell(n, a, i), (i % s.cols) * w, Math.floor(i / s.cols) * h, w, h); return c; }
const sheet = (box, k) => { k = Math.min(k, 4096 / Math.max(box.w, box.h)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(box.w * k)); c.height = Math.max(1, Math.round(box.h * k)); const x = c.getContext('2d'); x.scale(c.width / box.w, c.height / box.h); x.translate(-box.x, -box.y); return x; };
/** one layer alone, as it is inside its own box: for engines that show it as a picture. whole = with its children and its shader */
export function layerPicture(n, box, m, whole, k = 2) { const x = sheet(box, k), t = [...m, 1]; if (whole) drawBody(x, n, null, 0, t); else drawContent(x, { ...n, children: [] }, null, 0, t); return x.canvas; }
/** a layer already mixed with what is behind it on its artboard, for engines that cannot mix: with Normal it looks the same. at = where its own corner is on the artboard, as a matrix */
export function mixedPicture(p, n, at, box, m) { const S = layerPicture(n, box, m, true), x = sheet(box, 2), s = S.getContext('2d'), w = S.width, h = S.height; x.transform(...inv(at)); STOP = n; UNDER = true; try { drawPiece(x, p, null, 0); } finally { STOP = null; UNDER = false; } const a = s.getImageData(0, 0, w, h); bake(modeOf(n), a.data, x.getImageData(0, 0, w, h).data); s.putImageData(a, 0, 0); return S; }
/** only the shadow and the glow of a layer */
export function lookPicture(n, box, m = [1, 1, 1], k = 1) { const x = sheet(box, k); drawLook(x, n, null, 0, [...m, 1], false); return x.canvas; }
