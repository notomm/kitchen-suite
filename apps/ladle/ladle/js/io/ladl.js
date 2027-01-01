// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// .ladl: a stored (uncompressed) ZIP, like .spat: project.json + assets/<id>.<ext>. No DOM except readLadl's picture decoding.
import { isFont } from '../core/fonts.js';
let T = null; const crcT = () => (T ||= Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }));
export function crc32(u8) { const t = crcT(); let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = t[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zipStore(files) {
  const enc = new TextEncoder(), parts = [], dir = []; let off = 0, dl = 0;
  for (const [name, data] of files) { const nm = enc.encode(name), u = typeof data === 'string' ? enc.encode(data) : data, crc = crc32(u), h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, u.length, true); h.setUint32(22, u.length, true); h.setUint16(26, nm.length, true);
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 0x21, true); d.setUint32(16, crc, true); d.setUint32(20, u.length, true); d.setUint32(24, u.length, true); d.setUint16(28, nm.length, true); d.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), nm, u); dir.push(new Uint8Array(d.buffer), nm); off += 30 + nm.length + u.length; dl += 46 + nm.length; }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dl, true); e.setUint32(16, off, true);
  const all = [...parts, ...dir, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of all) { out.set(x, p); p += x.length; } return out;
}
export async function unzip(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.length); let e = u8.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not a zip');
  const out = new Map(); let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) { const m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), o = v.getUint32(p + 42, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)), s = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true);
    let d = u8.slice(s, s + cs); if (m === 8) d = new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); else if (m) throw new Error('unknown compression'); if (crc32(d) !== v.getUint32(p + 16, true)) throw new Error('damaged file');
    out.set(name, d); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  return out;
}
/** ids of the pictures the document really uses, and of all its fonts */
export function usedAssets(doc) { const s = new Set(Object.entries(doc.assets || {}).filter(([, a]) => isFont(a)).map(([id]) => id)), go = (l) => l.forEach((n) => { if (n.asset) s.add(n.asset); for (const o of n.scene?.objs || []) { if (o.src?.asset) s.add(o.src.asset); if (o.mat?.pic) s.add(o.mat.pic); } for (const o of Object.values(n.over || {})) if (o.asset) s.add(o.asset); go(n.children); }); doc.pieces.forEach((p) => go(p.nodes)); for (const p of doc.patterns || []) if (p.asset) s.add(p.asset); for (const x of Object.values(doc.plugins || {})) for (const id of x?.assets || []) if (doc.assets[id]) s.add(id); return s; }   // a plug-in lists the files it needs, so they stay even while it is off
/** preview: a JPEG of the first artboard. With manifest.json the same file is also a Kitchen Package (suite-core/src/savefile). */
/** raster: layer id → { x, y, w, h, bytes }: what is painted on each layer, cut to its box (empty layers have none) */
export function writeLadl(doc, assets, preview = null, appVersion = '', raster = new Map()) {
  const used = usedAssets(doc), d = { ...doc, saved: new Date().toISOString(), canvases: (doc.canvases || []).map((c) => ({ ...c, layers: c.layers.map(({ ver, ...l }) => { const r = raster.get(l.id); return r ? { ...l, box: [r.x, r.y, r.w, r.h] } : l; }) })), assets: Object.fromEntries(Object.entries(doc.assets).filter(([id]) => used.has(id))) };
  const manifest = { format: 'kitchen-package', version: 1, app: { id: 'ladle', name: 'Ladle', version: appVersion }, title: doc.name, modified: d.saved, project: { path: 'project.json', format: 'ladle-project', version: 1 }, preview: preview ? { path: 'preview.jpg' } : null, logo: null, extra: {} };
  return zipStore([['manifest.json', JSON.stringify(manifest)], ...(preview ? [['preview.jpg', preview]] : []), ['project.json', JSON.stringify(d)], ...Object.entries(d.assets).map(([id, a]) => [`assets/${id}.${a.ext}`, assets.get(id).bytes]), ...[...raster].map(([id, r]) => [`raster/${id}.png`, r.bytes])]);
}
export async function readLadl(u8) {
  let z, doc; try { z = await unzip(u8); doc = JSON.parse(new TextDecoder().decode(z.get('project.json'))); } catch { throw new Error('not-ladle'); }
  if (doc.format !== 'ladle-project' || !Array.isArray(doc.pieces)) throw new Error('not-ladle'); if (doc.version > 1) throw new Error('newer');
  const bytes = new Map(); for (const [id, a] of Object.entries(doc.assets || {})) { const b = z.get(`assets/${id}.${a.ext}`); if (b) bytes.set(id, b); } delete doc.saved; const raster = new Map(); for (const c of doc.canvases || []) for (const l of c.layers) { const b = l.box && z.get(`raster/${l.id}.png`); if (b) raster.set(l.id, b); } return { doc, bytes, raster };
}
export const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };
export const decode = (bytes, ext) => new Promise((res, rej) => { const i = new Image(), u = URL.createObjectURL(new Blob([bytes], { type: MIME[ext] })); i.onload = () => res(i); i.onerror = () => rej(new Error('bad picture')); i.src = u; });
