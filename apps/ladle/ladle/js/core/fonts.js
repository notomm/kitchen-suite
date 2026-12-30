// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Font files of the project: an asset { name (the file's), ext, family } travels inside the .ladl and goes out with the export.
// A family of the project comes before one of the computer with the same name. One file = one family: Bold does nothing on it.
import { P, ASSETS } from './doc.js';
export const FONT_EXT = /^(ttf|otf|woff2?)$/i, isFont = (a) => FONT_EXT.test(a?.ext || '');
export const FONT_MIME = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };
export const fontAsset = (family, doc = P.doc) => Object.entries(doc?.assets || {}).find(([, a]) => isFont(a) && a.family === family) || null;
export const families = (doc = P.doc) => Object.values(doc?.assets || {}).filter(isFont).map((a) => a.family);
/** the name inside a .ttf or .otf ("Gotham Ultra Italic"), else the file's name */
export function familyOf(bytes, file) {
  const plain = file.split(/[\\/]/).pop().replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').trim() || 'Font'; try {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), sig = v.getUint32(0); if (sig !== 0x00010000 && sig !== 0x4f54544f && sig !== 0x74727565) return plain; let at = 0; for (let i = 0; i < v.getUint16(4); i++) if (v.getUint32(12 + i * 16) === 0x6e616d65) at = v.getUint32(12 + i * 16 + 8); if (!at) return plain;
    const n = v.getUint16(at + 2), base = at + v.getUint16(at + 4), N = {}; for (let i = 0; i < n; i++) { const r = at + 6 + i * 12, pf = v.getUint16(r), id = v.getUint16(r + 6), len = v.getUint16(r + 8), o = base + v.getUint16(r + 10); if (![1, 2, 4].includes(id) || (N[id] && pf !== 3)) continue; let s = ''; if (pf === 1) for (let k = 0; k < len; k++) s += String.fromCharCode(bytes[o + k]); else for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(v.getUint16(o + k)); N[id] = s; }
    const s = (N[4] || [N[1], N[2]].filter((x) => x && !/^regular$/i.test(x)).join(' ')).replace(/[^\p{L}\p{N} .+&-]/gu, ' ').replace(/\s+/g, ' ').trim(); return s || plain; } catch { return plain; }
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
/** a font file into the project → { id, family }; the same file again gives the same family */
export function keepFont(doc, id, file, bytes, taken = []) {
  for (const [k, a] of Object.entries(doc.assets)) if (isFont(a) && ASSETS.get(k) && same(ASSETS.get(k).bytes, bytes)) return { id: k, family: a.family };
  const ext = file.split('.').pop().toLowerCase(), name = file.split(/[\\/]/).pop().replace(/\.\w+$/, ''), used = new Set([...families(doc), ...taken]), f = familyOf(bytes, file); let family = f, i = 2; while (used.has(family)) family = `${f} ${i++}`; doc.assets[id] = { name, ext, family, w: 0, h: 0 }; ASSETS.set(id, { bytes, img: null }); return { id, family };
}
const live = new Map();   // family → { bytes, face }
/** makes the fonts of the project usable on the page → names of those that could not be read */
export async function useFonts(doc = P.doc) {
  const bad = []; for (const [id, a] of Object.entries(doc?.assets || {})) { if (!isFont(a)) continue; const b = ASSETS.get(id)?.bytes, was = live.get(a.family); if (!b || was?.bytes === b) continue; if (was) document.fonts.delete(was.face); try { const face = new FontFace(a.family, b.slice().buffer, { weight: '1 1000' }); await face.load(); document.fonts.add(face); live.set(a.family, { bytes: b, face }); } catch { live.delete(a.family); bad.push(a.name); } } return bad;
}
