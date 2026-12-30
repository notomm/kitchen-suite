// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// File ▸ Import: picks the reader for each kind of file, shows what will be different, then adds the result to the project (one undo step).
import * as L from '/kitchen-ui/layered.js';
import { esc, ask, choose, toast, NATIVE } from '../ui.js';
import { P, ASSETS, piece, newNode, newPiece, walk, uniqueName, nodeNames, checkpoint, changed, select, setPiece, emit } from '../core/doc.js';
import { newId, newAnimation } from '../core/anim.js';
import { boundsOf } from '../core/geom.js';
import { prune } from '../core/fx.js';
import * as R from '../core/raster.js';
import * as RU from '../rasterui.js';
import { loadFont, bringFont } from '../panels.js';
import { isFont, keepFont, useFonts, familyOf, FONT_EXT } from '../core/fonts.js';
import { decode } from './ladl.js';
import { draft } from './draft.js';
import { remember, gameSnap } from './tosource.js';
import { autoButtons } from '../core/act.js';
import { importSvg } from './svg.js';
import { importAi } from './ai.js';
import { importSpat } from './spat.js';
import { importTscn } from './tscn.js';
import { drawnDraft } from './drawn.js';
import { T } from '../text.js';
export const IMPORTS = ['svg', 'png', 'jpg', 'jpeg', 'webp', 'psd', 'psb', 'procreate', 'ai', 'spat', 'tscn', 'ttf', 'otf', 'woff', 'woff2', 'ladlepen'], canImport = (name) => IMPORTS.includes(name.split('.').pop().toLowerCase());
L.setPdfBase(new URL('../../vendor/pdfjs/', import.meta.url).href);
const BLEND = { multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', 'soft light': 'soft-light', 'color dodge': 'color-dodge', 'color burn': 'color-burn', 'hard light': 'hard-light', difference: 'difference', exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity', 'linear dodge (add)': 'add', 'linear dodge': 'add', add: 'add' };
const own = (doc) => doc.warnings.filter((w) => !/^Blend modes imported as Normal/.test(w));   // Ladle keeps some of them and says it itself
const plain = (b) => !b || /^(normal|pass ?through)$/i.test(b);

async function agree(notes, name) {
  const list = [...notes]; return !list.length || await choose(T('imp.title', { name }), `${esc(T('imp.lead'))}<ul class="notes">${list.map((k) => `<li>${esc(/^imp\.\w+$/.test(k) ? T(k) : k)}</li>`).join('')}</ul>`, [['x', T('b.cancel')], ['ok', T('b.convert'), true]]) === 'ok';
}
/** pictures, fonts and shaders of a draft into the project; its layers get their ids */
export async function adoptParts(d) {
  const ids = new Map(), F = d.assets.filter(isFont); d.assets = d.assets.filter((a) => !isFont(a));
  if (F.length) { const to = new Map(); for (const a of F) { const k = keepFont(P.doc, newId('f'), `${a.name}.${a.ext}`, a.bytes); if (a.res) P.doc.assets[k.id].res = a.res; to.set(a.family, k.family); }; await useFonts(); walk(d.nodes, (n) => { if (n.type === 'text' && to.has(n.style.font)) n.style.font = to.get(n.style.font); }); }
  const old = (a) => { for (const [id, b] of Object.entries(P.doc.assets)) { const s = b.name === a.name && b.ext === a.ext && ASSETS.get(id)?.bytes; if (s && s.length === a.bytes.length && s.every((v, i) => v === a.bytes[i])) return id; } return null; };   // the same picture again, from another scene
  for (const a of [...d.assets]) { const had = old(a); if (had) { ids.set(a.id, had); d.assets.splice(d.assets.indexOf(a), 1); continue; } let img = null; try { img = await decode(a.bytes, a.ext); } catch { /* shown as a missing picture */ } const id = newId('i'); ids.set(a.id, id); a.new = { id, img }; } for (const s of d.shaders || []) { const was = P.doc.shaders.find((q) => q.code === s.code && (q.keep || '') === (s.keep || '')), id = was ? was.id : s.id; if (!was) { s.name = uniqueName(s.name, new Set(P.doc.shaders.map((q) => q.name))); P.doc.shaders.push(s); } walk(d.nodes, (n) => { if (n.fx?.shader === s.id) n.fx.shader = id; }); }
  const fonts = new Set(); walk(d.nodes, (n) => { if (n.type === 'text') fonts.add(n.style.font); }); await Promise.all([...fonts].map(loadFont));
  for (const a of d.assets) { ASSETS.set(a.new.id, { bytes: a.bytes, img: a.new.img }); P.doc.assets[a.new.id] = { name: a.name, ext: a.ext, ...(a.res ? { res: a.res } : {}), w: a.w || a.new.img?.naturalWidth || 0, h: a.h || a.new.img?.naturalHeight || 0 }; } walk(d.nodes, (n) => { if (n.asset) n.asset = ids.get(n.asset); });
}
/** a draft (io/draft.js) into the project. inside = put it on the open artboard as one group, at `at` */
export async function applyDraft(d, { inside = false, at = null, step = true } = {}) {
  const btn = autoButtons(d.nodes); if (btn) toast(T('ui.found', { n: btn }));
  if (step) checkpoint(); await adoptParts(d);
  if (inside && piece()) { const p = piece(), k = Math.min(1, p.w / d.w, p.h / d.h), [x, y] = at || [p.w / 2, p.h / 2]; let g = d.nodes; if (g.length > 1 || k < 1) { g = [newNode('group', { name: uniqueName(d.name, nodeNames(p)), w: d.w, h: d.h, sx: k, sy: k, children: d.nodes, x: Math.round(x - d.w / 2), y: Math.round(y - d.h / 2) })]; } else { g[0].x = Math.round(x - g[0].w / 2); g[0].y = Math.round(y - g[0].h / 2); } p.nodes.push(...g); select(g.map((n) => n.id)); changed(); return p; }
  const L_ = P.doc.pieces, spare = L_.length === 1 && !L_[0].nodes.length && !L_[0].anims.some((a) => a.tracks.length) ? L_[0] : null, last = L_.at(-1), p = spare || newPiece('', d.w, d.h, last ? last.x + last.w + 80 : 0, last ? last.y : 0); if (!spare) L_.push(p);
  Object.assign(p, { name: uniqueName(d.name, new Set(L_.filter((q) => q !== p).map((q) => q.name))), w: d.w, h: d.h, bg: d.bg, clip: !!d.clip, nodes: d.nodes, anims: d.anims.length ? d.anims : [newAnimation('intro')] }); if (d.src) { p.src = d.src; remember(p); if (d.src.kind !== 'pen') p.src.game = gameSnap(d.nodes, d.anims, d.bg); } P.cur = null; setPiece(p.id); emit('piece'); changed(); return p;
}
/** the same file again after changes in Illustrator or Photoshop: layers with the same name and place in the tree get the new look and position; keys, buttons, shaders and values stay */
export async function updateFrom(target, name, bytes) {
  const ext = name.split('.').pop().toLowerCase(); let d; try { d = ext === 'svg' ? await importSvg(bytes, name, { addFont: loadFont }) : ext === 'ai' ? await importAi(bytes, name.replace(/\.\w+$/, ''), { addFont: loadFont }).then((A) => A.find((x) => x.name === piece().name) || A[P.doc.pieces.indexOf(piece())] || A[0]) : /^(psd|psb|procreate)$/.test(ext) ? await layeredPieces(ext === 'procreate' ? await L.readProcreate(bytes) : L.readPSD(bytes), name) : null; } catch (e) { toast(T('err.import', { name, why: WHY[e.message] ? T(WHY[e.message], { name }) : e.message }), 'warn'); return null; } if (!d) { toast(T('up.kinds'), 'warn'); return null; } if (!await agree(d.notes, name)) return null;
  const imgs = new Map(); for (const a of d.assets) { let img = null; try { img = await decode(a.bytes, a.ext); } catch { /* missing picture */ } imgs.set(a.id, { a, img }); } const fonts = new Set(); walk(d.nodes, (n) => { if (n.type === 'text') fonts.add(n.style.font); }); await Promise.all([...fonts].map(loadFont)); checkpoint(); const p = piece(), r = { same: 0, added: 0, gone: 0 };
  const asset = (n) => { if (!n.asset) return; const q = imgs.get(n.asset); if (!q) return; const id = newId('i'); ASSETS.set(id, { bytes: q.a.bytes, img: q.img }); P.doc.assets[id] = { name: q.a.name, ext: q.a.ext, w: q.a.w || q.img?.naturalWidth || 0, h: q.a.h || q.img?.naturalHeight || 0 }; n.asset = id; }, key = (n) => n.name.replace(/ \d+$/, '').toLowerCase();
  const merge = (old, next, dx, dy) => { const left = [...old], out = []; for (const n of next) { n.x -= dx; n.y -= dy; let i = left.findIndex((o) => o.name === n.name && (o.type === 'group') === (n.type === 'group')); if (i < 0) i = left.findIndex((o) => key(o) === key(n) && (o.type === 'group') === (n.type === 'group')); asset(n); if (i < 0) { walk(n.children, asset); out.push(n); r.added++; continue; } const o = left.splice(i, 1)[0], mx = n.x - o.x, my = n.y - o.y; r.same++; if (mx || my) for (const a of p.anims) for (const t of a.tracks) if (t.node === o.id && t.prop === 'position') for (const k of t.keys) k.v = [k.v[0] + mx, k.v[1] + my]; for (const k of ['type', 'x', 'y', 'w', 'h', 'path', 'text', 'asset']) if (n[k] !== undefined) o[k] = n[k]; else delete o[k]; o.style = n.style; if (n.rot || !o.rot) o.rot = n.rot; o.children = merge(o.children, n.children, 0, 0); out.push(o); } r.gone += left.length; return out; };
  if (target) { let next = d.nodes; if (next.length === 1 && next[0].type === 'group' && next[0].name === target.name) { const g = next[0]; next = g.children.map((k) => ({ ...k, x: k.x + g.x, y: k.y + g.y })); const g0 = target.w === d.w && target.h === d.h ? [0, 0] : [g.x, g.y]; target.children = merge(target.children, next, ...g0); if (g0[0] || g0[1]) { target.w = g.w; target.h = g.h; } } else target.children = merge(target.children, next, 0, 0); } else p.nodes = merge(p.nodes, d.nodes, 0, 0);
  prune(); changed(); toast(T('up.done', r)); return r;
}
const pxLayer = (q) => { const c = R.makeCanvas(q.w, q.h); if (q.w > 0 && q.h > 0) c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(q.rgba.buffer, q.rgba.byteOffset, q.w * q.h * 4), q.w, q.h), 0, 0); return c; };
/** a layered file as a painting: groups become part of the layers' names */
export function layeredPainting(doc, name) {
  const notes = new Set(own(doc)), out = [], size = { w: doc.W, h: doc.H }; const go = (list, path, op, vis) => { for (const q of list) { const nm = path + (q.name || 'Layer'), o = op * (q.opacity ?? 1), v = vis && q.visible !== false; if (q.type === 'group') { if (!plain(q.blend)) notes.add('imp.blend'); go(q.children, nm + ' / ', o, v); continue; } const b = BLEND[String(q.blend || '').toLowerCase()]; if (!plain(q.blend) && !b) notes.add('imp.blend'); const l = { id: newId('l'), name: nm, visible: v, locked: false, opacity: o, blend: b || 'normal', lockAlpha: false }; R.setPixels(l, size, q.w > 0 && q.h > 0 ? pxLayer(q) : null, q.x, q.y); out.push(l); } };
  go(doc.children, '', 1, true); return { layers: out, notes, ...size };
}
/** a layered file as separate pieces: groups stay groups, each layer is a picture you can move */
export async function layeredPieces(doc, name) {
  const D = draft(name, doc.W, doc.H); own(doc).forEach((w) => D.notes.add(w)); const go = async (list) => { const out = []; for (const q of list) { const o = { name: q.name || 'Layer', mod: [1, 1, 1, q.opacity ?? 1], visible: q.visible !== false }, add = BLEND[String(q.blend || '').toLowerCase()]; if (add) o.blend = add; if (!plain(q.blend) && !add) D.notes.add('imp.blend');
    if (q.type === 'group') { const kids = await go(q.children); if (!kids.length) continue; const b = boundsOf(kids.flatMap((k) => [[k.x, k.y], [k.x + k.w, k.y + k.h]])), g = newNode('group', { ...o, x: b.x, y: b.y, w: Math.max(1, b.w), h: Math.max(1, b.h) }); for (const k of kids) { k.x -= b.x; k.y -= b.y; } g.children = kids; out.push(g); continue; }
    if (!(q.w > 0 && q.h > 0)) continue; const c = pxLayer(q), b = R.paintedBox(c); if (!b) continue; const k = R.makeCanvas(b.w, b.h); k.getContext('2d').drawImage(c, -b.x, -b.y); const bytes = await png(k), a = { id: newId('i'), name: o.name, ext: 'png', bytes, w: b.w, h: b.h }; D.assets.push(a); out.push(newNode('image', { ...o, asset: a.id, x: q.x + b.x, y: q.y + b.y, w: b.w, h: b.h, })); } return out; };
  D.nodes = await go(doc.children); return D;
}
const png = async (c) => new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
/** a picture for the scene importer, cut to a region when it is a part of a sheet */
async function picture(bytes, ext, region, k = 1) { const img = await decode(bytes, ext); let w = img.naturalWidth || 256, h = img.naturalHeight || 256; if (ext === 'svg') { const s = new TextDecoder().decode(bytes.subarray(0, 4000)).match(/<svg[^>]*>/)?.[0] || '', v = /viewBox\s*=\s*["']([^"']+)/.exec(s)?.[1].trim().split(/[\s,]+/).map(Number); if (v?.length === 4 && !/\swidth\s*=/.test(s)) [, , w, h] = v; } w *= k; h *= k; if (!region) return { w, h }; const [x, y, a, b] = region.map(Math.round), c = R.makeCanvas(a || w, b || h); c.getContext('2d').drawImage(img, -x, -y, w, h); return { w: c.width, h: c.height, ext: 'png', bytes: await png(c) }; }
/** the frames of an animation that are not a grid already, as one: L = [{ bytes, ext, region }] */
async function joined(L) { const I = await Promise.all(L.map(async (q) => { const i = await decode(q.bytes, q.ext); return { i, r: (q.region || [0, 0, i.naturalWidth, i.naturalHeight]).map(Math.round) }; })), w = Math.max(...I.map((q) => q.r[2])), h = Math.max(...I.map((q) => q.r[3])), cols = Math.max(1, Math.min(I.length, Math.floor(8192 / w), Math.ceil(Math.sqrt(I.length * h / w)))), c = R.makeCanvas(w * cols, h * Math.ceil(I.length / cols)), x = c.getContext('2d'); I.forEach((q, i) => x.drawImage(q.i, ...q.r, (i % cols) * w + (w - q.r[2]) / 2, Math.floor(i / cols) * h + (h - q.r[3]) / 2, q.r[2], q.r[3])); return { w, h, cols, rows: Math.ceil(I.length / cols), ext: 'png', bytes: await png(c), W: c.width, H: c.height }; }
async function drawnScreens(bytes, path) { const f = JSON.parse(new TextDecoder().decode(bytes)); if (f.format !== 'ladle-drawn') throw new Error('bad-pen'); const io = await sceneIO(path), out = []; for (const [k, v] of Object.entries(f.screens)) { const d = await drawnDraft(k, v.ops || v, io, f.size); if (v.file) d.src = { kind: 'pen', root: io.root, file: v.file, screen: v.screen || k, pen: v.pen || 'pen' }; out.push(d); } return out; }
export const readScreens = (bytes, path) => drawnScreens(bytes, path);
export const sceneIO = async (path, opt = {}) => { const root = path && NATIVE ? await NATIVE.godotRoot(path) : null; return { ...opt, root, addFont: loadFont, image: picture, join: joined, font: (bytes, file) => ({ name: file.split(/[\\/]/).pop().replace(/\.\w+$/, ''), ext: file.split('.').pop().toLowerCase(), family: familyOf(bytes, file), bytes }), read: async (p) => { if (!NATIVE) throw new Error('no file'); return NATIVE.readFile(p); } }; };

/** a scene of the game as it is now, without what Ladle added to it */
export const readScene = async (path) => importTscn(await NATIVE.readFile(path), path, await sceneIO(path, { mine: false }));
/** any file as drafts, without questions: for Claude. A picture becomes an artboard of its own size */
export async function readDrafts(name, bytes, path = null) {
  const ext = name.split('.').pop().toLowerCase(), base = name.replace(/\.\w+$/, ''), o = { addFont: loadFont }; try {
    if (ext === 'ai') return await importAi(bytes, base, o); if (ext === 'svg') return [await importSvg(bytes, base, o)]; if (/^(psd|psb|procreate)$/.test(ext)) return [await layeredPieces(ext === 'procreate' ? await L.readProcreate(bytes) : L.readPSD(bytes), base)]; if (ext === 'spat') return [await importSpat(bytes, base)]; if (ext === 'ladlepen') return await drawnScreens(bytes, path); if (ext === 'tscn') return [await importTscn(bytes, path || name, await sceneIO(path))];
    if (/^(png|jpe?g|webp)$/.test(ext)) { const img = await decode(bytes, ext), w = img.naturalWidth, h = img.naturalHeight, D = draft(base, w, h), a = { id: newId('i'), name: base, ext, bytes, w, h }; D.assets.push(a); D.nodes.push(newNode('image', { name: base, asset: a.id, w, h })); return [D]; }
  } catch (e) { throw new Error(WHY[e.message] ? T(WHY[e.message], { name }) : e.message); } throw new Error(T('err.kind', { name }));
}
const WHY = { 'bad-svg': 'err.svg', empty: 'err.empty', 'not-spat': 'err.spat', 'no-2d': 'err.spat_3d', 'bad-tscn': 'err.tscn', 'bad-pen': 'err.pen', 'bad-ai': 'err.ai', 'ai-old': 'err.ai_old', 'ai-nopdf': 'err.ai_nopdf', '3d-scene': 'err.tscn_3d' };
/** → 'vector' | 'raster' (the workspace that shows the result) or null. addPicture: how the caller adds a flat picture */
export async function importFile(name, bytes, { path = null, at = null, addPicture, raster = false }) {
  const ext = name.split('.').pop().toLowerCase(), base = name.replace(/\.\w+$/, ''); if (FONT_EXT.test(ext)) return (await bringFont(name, bytes)) ? 'vector' : null; try {
    if (ext === 'ai') {
      const A = await importAi(bytes, base, { addFont: loadFont }), F = [{ label: T('imp.as'), value: raster ? 'painting' : 'pieces', options: [{ value: 'pieces', label: T('imp.as_shapes') }, { value: 'painting', label: T('imp.as_painting') }] }]; if (A.length > 1) F.push({ label: T('imp.boards'), value: 'all', options: [{ value: 'all', label: T('imp.boards_all', { n: A.length }) }, ...A.map((a, i) => ({ value: String(i), label: a.name }))] });
      const r = await ask(T('imp.title', { name }), F, T('b.import')); if (!r) return null; if (r[0] === 'painting') { const q = layeredPainting(await L.readAI(bytes), base); if (!q.layers.length) throw new Error('empty'); if (!await agree(q.notes, name)) return null; RU.addPainting(base, q.w, q.h, q.layers); return 'raster'; }
      const pick = r[1] === undefined || r[1] === 'all' ? A : [A[+r[1]]]; if (!await agree(new Set(pick.flatMap((d) => [...d.notes])), name)) return null; let first = null; for (const d of pick) { const p = await applyDraft(d, { step: !first }); first ||= p; } if (pick.length > 1) { setPiece(first.id); emit('piece'); changed(); } return 'vector';
    }
    if (ext === 'ladlepen') { const L = await drawnScreens(bytes, path); if (!await agree(new Set(L.flatMap((d) => [...d.notes])), name)) return null; let first = null; for (const d of L) { const p = await applyDraft(d, { step: !first }); first ||= p; } if (first) { setPiece(first.id); emit('piece'); changed(); } return 'vector'; }
    if (ext === 'svg' && !raster) { const r = await ask(T('imp.title', { name }), [{ label: T('imp.as'), value: 'shapes', options: [{ value: 'shapes', label: T('imp.as_shapes') }, { value: 'picture', label: T('imp.as_picture') }] }], T('b.import')); if (!r) return null; if (r[0] === 'picture') { await addPicture(name, bytes, at); return 'vector'; } const d = await importSvg(bytes, base, { addFont: loadFont }); if (!await agree(d.notes, name)) return null; await applyDraft(d, { inside: true, at }); return 'vector'; }
    if (/^(png|jpe?g|webp|svg)$/.test(ext)) { if (raster && RU.painting()) { const img = await decode(bytes, ext), c = RU.painting(), l = { id: newId('l'), name: uniqueName(base, new Set(c.layers.map((q) => q.name))), visible: true, locked: false, opacity: 1, blend: 'normal', lockAlpha: false }, w = img.naturalWidth || 256, h = img.naturalHeight || 256, k = Math.min(1, c.w / w, c.h / h), s = R.makeCanvas(Math.round(w * k), Math.round(h * k)); s.getContext('2d').drawImage(img, 0, 0, s.width, s.height); checkpoint(); R.setPixels(l, c, s, Math.round((c.w - s.width) / 2), Math.round((c.h - s.height) / 2)); c.layers.splice(c.layers.indexOf(RU.layer()) + 1, 0, l); P.layer = l.id; changed(); return 'raster'; } await addPicture(name, bytes, at); return 'vector'; }
    if (/^(psd|psb|procreate)$/.test(ext)) { const r = await ask(T('imp.title', { name }), [{ label: T('imp.as'), value: raster ? 'painting' : 'pieces', options: [{ value: 'pieces', label: T('imp.as_pieces') }, { value: 'painting', label: T('imp.as_painting') }] }], T('b.import')); if (!r) return null; const doc = ext === 'procreate' ? await L.readProcreate(bytes) : L.readPSD(bytes);
      if (r[0] === 'painting') { const q = layeredPainting(doc, base); if (!q.layers.length) throw new Error('empty'); if (!await agree(q.notes, name)) return null; RU.addPainting(base, q.w, q.h, q.layers); return 'raster'; } const d = await layeredPieces(doc, base); if (!d.nodes.length) throw new Error('empty'); if (!await agree(d.notes, name)) return null; await applyDraft(d); return 'vector'; }
    const d = ext === 'spat' ? await importSpat(bytes, base) : ext === 'tscn' ? await importTscn(bytes, path || name, await sceneIO(path)) : null; if (!d) { toast(T('err.kind', { name }), 'warn'); return null; } if (!d.nodes.length && !d.bg) throw new Error('empty'); if (!await agree(d.notes, name)) return null; await applyDraft(d); return d.anims.length ? 'motion' : 'vector';
  } catch (e) { console.warn(e); toast(WHY[e.message] ? T(WHY[e.message], { name }) : T('err.import', { name, why: e.message }), 'warn'); return null; }
}
