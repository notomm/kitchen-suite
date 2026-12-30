// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Shared by Spatula and Ladle (served at /kitchen-ui/layered.js). Layered pictures -> one common tree, so every format becomes the same 2D rig hierarchy (groups = Node2D pivots, layers = Sprite2D):
//   { W, H, children: [node…] (bottom first, like Godot's draw order), warnings: [] }
//   node = { type: 'group', name, visible, opacity, children } | { type: 'layer', name, visible, opacity, blend, x, y, w, h, rgba }
// Formats: Photoshop .psd / .psb (own reader: 8/16/32-bit RGB, grayscale, CMYK; raw, RLE and ZIP channels; groups, masks),
// Procreate .procreate (ZIP + NSKeyedArchiver plist + LZO tiles; own readers), Illustrator .ai (its PDF part, rendered by pdf.js,
// one picture per layer = PDF optional content group). Anything that cannot be read falls back to the flattened picture with a warning.
import { unzipSync, unzlibSync, strFromU8 } from './vendor/fflate.module.js';

// ---------------------------------------------------------------- shared helpers
/** RGBA pixels -> PNG bytes */
export async function rgbaToPNG(rgba, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, w * h * 4), w, h), 0, 0);
  const b = await new Promise(r => c.toBlob(r, 'image/png')); return new Uint8Array(await b.arrayBuffer());
}
/** shrink a layer to the pixels it really uses (null when it is empty) */
export function cropLayer(L) {
  const { w, h, rgba } = L; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] > 2) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null; if (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1) return L;
  const nw = x1 - x0 + 1, nh = y1 - y0 + 1, out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < nh; y++) out.set(rgba.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x1 + 1) * 4), y * nw * 4);
  return { ...L, x: L.x + x0, y: L.y + y0, w: nw, h: nh, rgba: out };
}
const countLayers = (n) => n.type === 'layer' ? 1 : n.children.reduce((s, c) => s + countLayers(c), 0);
export const layerCount = (doc) => doc.children.reduce((s, c) => s + countLayers(c), 0);

// ---------------------------------------------------------------- Photoshop .psd / .psb
const BLEND = { norm: 'normal', pass: 'pass through', diss: 'dissolve', dark: 'darken', 'mul ': 'multiply', idiv: 'color burn', lbrn: 'linear burn', dkCl: 'darker color', lite: 'lighten', 'scrn': 'screen', 'div ': 'color dodge', lddg: 'linear dodge (add)', lgCl: 'lighter color', over: 'overlay', sLit: 'soft light', hLit: 'hard light', vLit: 'vivid light', lLit: 'linear light', pLit: 'pin light', hMix: 'hard mix', diff: 'difference', smud: 'exclusion', fsub: 'subtract', fdiv: 'divide', 'hue ': 'hue', 'sat ': 'saturation', colr: 'color', 'lum ': 'luminosity' };
const LONG_PSB = new Set(['LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph', 'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD']);
class Rd {
  constructor(u8) { this.u = u8; this.v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.o = 0; }
  u8() { return this.u[this.o++]; } i16() { const x = this.v.getInt16(this.o); this.o += 2; return x; } u16() { const x = this.v.getUint16(this.o); this.o += 2; return x; }
  i32() { const x = this.v.getInt32(this.o); this.o += 4; return x; } u32() { const x = this.v.getUint32(this.o); this.o += 4; return x; }
  u64() { const hi = this.u32(), lo = this.u32(); return hi * 4294967296 + lo; }
  str(n) { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.u[this.o + i]); this.o += n; return s; }
  bytes(n) { const b = this.u.subarray(this.o, this.o + n); this.o += n; return b; }
  skip() { const n = this.u32(); this.o += n; }   // a u32 length and the block it measures
}
/** decode one channel plane (compression: 0 raw, 1 RLE, 2 ZIP, 3 ZIP with prediction) to 8-bit values */
function psdPlane(r, comp, w, h, depth, psb, end, rleCounts) {
  const bpc = depth === 1 ? 0 : depth / 8, out = new Uint8Array(w * h); if (!w || !h) return out;
  const fromRaw = (raw) => { if (depth === 8) out.set(raw.subarray(0, w * h)); else if (depth === 16) for (let i = 0; i < w * h; i++) out[i] = raw[i * 2];
    else if (depth === 32) { const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength); for (let i = 0; i < w * h; i++) out[i] = Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, dv.getFloat32(i * 4)), 1 / 2.2) * 255))); }
    else if (depth === 1) { const rb = Math.ceil(w / 8); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = (raw[y * rb + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255; } };
  if (comp === 0) { fromRaw(r.bytes(depth === 1 ? Math.ceil(w / 8) * h : w * h * bpc)); return out; }
  if (comp === 1) {
    const counts = rleCounts || Array.from({ length: h }, () => psb ? r.u32() : r.u16()); const rowBytes = depth === 1 ? Math.ceil(w / 8) : w * bpc, raw = new Uint8Array(rowBytes * h);
    for (let y = 0; y < h; y++) { const stop = r.o + counts[y]; let p = y * rowBytes; const rowEnd = p + rowBytes;
      while (r.o < stop && p < rowEnd) { let n = r.u8(); if (n > 127) n -= 256; if (n >= 0) { for (let i = 0; i <= n && p < rowEnd; i++) raw[p++] = r.u[r.o + i]; r.o += n + 1; } else if (n !== -128) { const b = r.u8(); for (let i = 0; i < 1 - n && p < rowEnd; i++) raw[p++] = b; } }
      r.o = stop; }
    fromRaw(raw); return out;
  }
  if (comp === 2 || comp === 3) {
    const raw = unzlibSync(r.bytes(end - r.o));
    if (comp === 3) { const rowBytes = w * bpc;
      if (depth === 8) for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) raw[y * w + x] = (raw[y * w + x] + raw[y * w + x - 1]) & 255;
      else if (depth === 16) for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) { const i = y * rowBytes + x * 2, v = ((raw[i] << 8) | raw[i + 1]) + ((raw[i - 2] << 8) | raw[i - 1]); raw[i] = (v >> 8) & 255; raw[i + 1] = v & 255; }
      else if (depth === 32) { for (let y = 0; y < h; y++) { const row = raw.subarray(y * rowBytes, (y + 1) * rowBytes); for (let i = 1; i < rowBytes; i++) row[i] = (row[i] + row[i - 1]) & 255; const t = row.slice(); for (let x = 0; x < w; x++) for (let b = 0; b < 4; b++) row[x * 4 + b] = t[b * w + x]; } } }
    fromRaw(raw); return out;
  }
  throw new Error('unknown channel compression ' + comp);
}
function planesToRGBA(mode, planes, w, h, out) {
  const n = w * h, A = planes[-1];
  for (let i = 0; i < n; i++) {
    let R, G, B;
    if (mode === 3) { R = planes[0]?.[i] ?? 0; G = planes[1]?.[i] ?? 0; B = planes[2]?.[i] ?? 0; }
    else if (mode === 4) { const c = 255 - (planes[0]?.[i] ?? 255), m = 255 - (planes[1]?.[i] ?? 255), y = 255 - (planes[2]?.[i] ?? 255), k = 255 - (planes[3]?.[i] ?? 255); R = 255 - Math.min(255, c + k); G = 255 - Math.min(255, m + k); B = 255 - Math.min(255, y + k); }
    else { R = G = B = planes[0]?.[i] ?? 0; }
    out[i * 4] = R; out[i * 4 + 1] = G; out[i * 4 + 2] = B; out[i * 4 + 3] = A ? A[i] : 255;
  }
  return out;
}
export function readPSD(bytes) {
  const r = new Rd(bytes), warnings = [];
  if (r.str(4) !== '8BPS') throw new Error('this is not a Photoshop file');
  const ver = r.u16(), psb = ver === 2; if (ver !== 1 && ver !== 2) throw new Error('unknown Photoshop file version ' + ver);
  r.o += 6; const nch = r.u16(), H = r.u32(), W = r.u32(), depth = r.u16(), mode = r.u16();
  if (![1, 3, 4, 8].includes(mode)) throw new Error(`Photoshop colour mode ${({ 0: 'Bitmap', 2: 'Indexed', 7: 'Multichannel', 9: 'Lab' })[mode] || mode} is not supported: convert the file to RGB (Image ▸ Mode ▸ RGB Color)`);
  if (![1, 8, 16, 32].includes(depth)) throw new Error('unsupported bit depth ' + depth);
  if (mode === 4) warnings.push('CMYK colours were converted to RGB without a colour profile: they can look slightly different.');
  r.skip(); r.skip();                        // colour mode data, image resources
  const lmLen = psb ? r.u64() : r.u32(), lmEnd = r.o + lmLen; const layers = []; let mergedAlpha = false;
  if (lmLen > 0) {
    const liLen = psb ? r.u64() : r.u32(), liEnd = r.o + liLen;
    if (liLen > 0) {
      let count = r.i16(); if (count < 0) { count = -count; mergedAlpha = true; }
      for (let i = 0; i < count; i++) {
        const top = r.i32(), left = r.i32(), bottom = r.i32(), right = r.i32(), nc = r.u16(), chans = [];
        for (let c = 0; c < nc; c++) chans.push({ id: r.i16(), len: psb ? r.u64() : r.u32() });
        if (r.str(4) !== '8BIM') throw new Error('damaged layer record'); const blend = r.str(4), opacity = r.u8(), clipping = r.u8(), flags = r.u8(); r.o++;
        const exLen = r.u32(), exEnd = r.o + exLen; const L = { top, left, bottom, right, chans, blend, opacity: opacity / 255, clipping, hidden: !!(flags & 2), name: '', section: 0, mask: null };
        const mLen = r.u32(), mEnd = r.o + mLen;
        if (mLen >= 20) { const mt = r.i32(), ml = r.i32(), mb = r.i32(), mr = r.i32(), def = r.u8(), mf = r.u8(); L.mask = { top: mt, left: ml, bottom: mb, right: mr, def, disabled: !!(mf & 2) }; }
        r.o = mEnd; r.skip();                    // blending ranges
        const nl = r.u8(); L.name = new TextDecoder('latin1').decode(r.bytes(nl)); r.o += (4 - ((nl + 1) % 4)) % 4;
        while (r.o + 12 <= exEnd) {
          const sig = r.str(4); if (sig !== '8BIM' && sig !== '8B64') { r.o -= 3; continue; }  // re-align on padding
          const key = r.str(4), len = psb && LONG_PSB.has(key) ? r.u64() : r.u32(), dEnd = r.o + len;
          if (key === 'luni') { const n = r.u32(); let s = ''; for (let k = 0; k < n; k++) s += String.fromCharCode(r.u16()); L.name = s.replace(/\0+$/, ''); }
          else if (key === 'lsct' || key === 'lsdk') { L.section = r.u32(); if (len >= 12) { r.o += 4; const bk = r.str(4); if (bk) L.blend = bk; } }
          else if (['SoLd', 'SoLE', 'PlLd'].includes(key)) L.smart = true;
          else if (['levl', 'curv', 'brit', 'hue2', 'hue ', 'blnc', 'selc', 'mixr', 'grdm', 'phfl', 'expA', 'vibA', 'thrs', 'post', 'nvrt', 'clrL', 'blwh', 'SoCo', 'GdFl', 'PtFl'].includes(key)) L.adjust = key;
          r.o = dEnd;
        }
        r.o = exEnd; layers.push(L);
      }
      // channel image data, layer by layer
      for (const L of layers) {
        const w = L.right - L.left, h = L.bottom - L.top, planes = {};
        for (const c of L.chans) { const start = r.o, end = start + c.len; if (c.len < 2) { r.o = end; continue; }
          const comp = r.u16(); let cw = w, chh = h; if (c.id === -2 || c.id === -3) { const m = L.mask; if (!m) { r.o = end; continue; } cw = m.right - m.left; chh = m.bottom - m.top; }
          try { planes[c.id] = psdPlane(r, comp, cw, chh, depth, psb, end); } catch (e) { warnings.push(`Layer “${L.name}”: a channel could not be read (${e.message}).`); }
          r.o = end; }
        if (w > 0 && h > 0) { const rgba = planesToRGBA(mode, planes, w, h, new Uint8ClampedArray(w * h * 4));
          const m = L.mask, mp = planes[-2];
          if (m && mp && !m.disabled) { const mw = m.right - m.left; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const gx = x + L.left - m.left, gy = y + L.top - m.top; const v = gx >= 0 && gy >= 0 && gx < mw && gy < m.bottom - m.top ? mp[gy * mw + gx] : m.def; rgba[(y * w + x) * 4 + 3] = rgba[(y * w + x) * 4 + 3] * v / 255; } }
          L.rgba = rgba; }
      }
      r.o = liEnd;
    }
  }
  // the tree: records are bottom first; a "bounding section divider" (3) opens a group, the folder record (1 or 2) closes it
  const root = { type: 'group', children: [] }, stack = [root]; let skippedAdj = 0, clipped = 0; const blends = new Set();
  for (const L of layers) {
    const cur = stack[stack.length - 1];
    if (L.section === 3) { const g = { type: 'group', name: '', visible: true, opacity: 1, children: [] }; cur.children.push(g); stack.push(g); continue; }
    if (L.section === 1 || L.section === 2) { const g = stack.length > 1 ? stack.pop() : { type: 'group', children: [] }; g.name = L.name || 'Group'; g.visible = !L.hidden; g.opacity = L.opacity; if (L.blend !== 'pass' && L.blend !== 'norm') blends.add(BLEND[L.blend] || L.blend); continue; }
    if (L.adjust && !(L.rgba && L.right > L.left)) { skippedAdj++; continue; }
    if (!L.rgba) continue;
    if (L.clipping) clipped++; if (L.blend !== 'norm' && L.blend !== 'pass') blends.add(BLEND[L.blend] || L.blend);
    cur.children.push({ type: 'layer', name: L.name || 'Layer', visible: !L.hidden, opacity: L.opacity, blend: BLEND[L.blend] || L.blend, x: L.left, y: L.top, w: L.right - L.left, h: L.bottom - L.top, rgba: L.rgba });
  }
  if (skippedAdj) warnings.push(`${skippedAdj} adjustment / fill layer${skippedAdj > 1 ? 's were' : ' was'} skipped (they have no pixels of their own): merge them into the layers below in Photoshop to keep their look.`);
  if (clipped) warnings.push(`${clipped} clipping mask${clipped > 1 ? 's were' : ' was'} imported as ordinary layer${clipped > 1 ? 's' : ''}: merge each clipped layer into its base to keep the look.`);
  if (blends.size) warnings.push(`Blend modes imported as Normal: ${[...blends].join(', ')}.`);
  // no layers: the merged image at the end of the file
  if (!layers.length) {
    r.o = lmEnd; const comp = r.u16(); const planes = {}; let rle = null;
    if (comp === 1) rle = Array.from({ length: H * nch }, () => psb ? r.u32() : r.u16());
    const ids = mode === 3 ? [0, 1, 2, -1] : mode === 4 ? [0, 1, 2, 3, -1] : [0, -1];
    for (let c = 0; c < Math.min(nch, ids.length); c++) planes[ids[c]] = psdPlane(r, comp, W, H, depth, psb, bytes.length, rle && rle.slice(c * H, (c + 1) * H));
    if (!(mergedAlpha || nch > (mode === 3 ? 3 : mode === 4 ? 4 : 1))) delete planes[-1];
    root.children.push({ type: 'layer', name: 'Background', visible: true, opacity: 1, blend: 'normal', x: 0, y: 0, w: W, h: H, rgba: planesToRGBA(mode, planes, W, H, new Uint8ClampedArray(W * H * 4)) });
    warnings.push('This Photoshop file has no layers saved in it, so it came in as one flat picture.');
  }
  return { W, H, children: root.children, warnings };
}

// ---------------------------------------------------------------- Procreate .procreate
/** binary property list (bplist00) -> JS values; UIDs become { $uid } */
export function readBplist(u8) {
  if (strFromU8(u8.subarray(0, 8)) !== 'bplist00') throw new Error('not a binary plist');
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), n = u8.length;
  const offSize = u8[n - 26], refSize = u8[n - 25], num = Number(v.getBigUint64(n - 24)), top = Number(v.getBigUint64(n - 16)), tableAt = Number(v.getBigUint64(n - 8));
  const uint = (at, size) => { let x = 0; for (let i = 0; i < size; i++) x = x * 256 + u8[at + i]; return x; };
  const offsets = Array.from({ length: num }, (_, i) => uint(tableAt + i * offSize, offSize)), memo = new Map();
  const obj = (i) => {
    if (memo.has(i)) return memo.get(i); let at = offsets[i]; const m = u8[at], t = m >> 4, low = m & 15; at++;
    const len = () => { if (low !== 15) return low; const im = u8[at] & 15, sz = 1 << im; const L = uint(at + 1, sz); at += 1 + sz; return L; };
    let out;
    if (t === 0) out = low === 8 ? false : low === 9 ? true : null;
    else if (t === 1) { const sz = 1 << low; out = sz === 8 ? Number(v.getBigInt64(at)) : uint(at, sz); }
    else if (t === 2) out = low === 2 ? v.getFloat32(at) : v.getFloat64(at);
    else if (t === 3) out = new Date((978307200 + v.getFloat64(at)) * 1000);
    else if (t === 4) { const L = len(); out = u8.slice(at, at + L); }
    else if (t === 5) { const L = len(); out = strFromU8(u8.subarray(at, at + L), true); }
    else if (t === 6) { const L = len(); let s = ''; for (let k = 0; k < L; k++) s += String.fromCharCode(v.getUint16(at + k * 2)); out = s; }
    else if (t === 8) out = { $uid: uint(at, low + 1) };
    else if (t === 10) { const L = len(); out = []; memo.set(i, out); for (let k = 0; k < L; k++) out.push(obj(uint(at + k * refSize, refSize))); }
    else if (t === 13) { const L = len(); out = {}; memo.set(i, out); for (let k = 0; k < L; k++) out[obj(uint(at + k * refSize, refSize))] = obj(uint(at + (L + k) * refSize, refSize)); }
    else throw new Error('unknown plist object type ' + t);
    memo.set(i, out); return out;
  };
  return obj(top);
}
/** NSKeyedArchiver plist -> plain objects (NSArray / NSDictionary / NSString unwrapped, $class kept as $class) */
export function unarchive(pl) {
  const O = pl.$objects, memo = new Map();
  const res = (x) => {
    if (x && typeof x === 'object' && '$uid' in x) { const i = x.$uid; if (memo.has(i)) return memo.get(i); const raw = O[i]; if (raw === '$null') return null;
      if (raw && typeof raw === 'object' && !(raw instanceof Uint8Array) && !Array.isArray(raw)) {
        const cls = raw.$class ? O[raw.$class.$uid]?.$classname : null;
        if (raw['NS.objects'] && !raw['NS.keys']) { const a = []; memo.set(i, a); for (const e of raw['NS.objects']) a.push(res(e)); return a; }
        if (raw['NS.keys']) { const d = {}; memo.set(i, d); raw['NS.keys'].forEach((k, j) => { d[res(k)] = res(raw['NS.objects'][j]); }); return d; }
        if ('NS.string' in raw) return raw['NS.string']; if ('NS.bytes' in raw) return raw['NS.bytes'];
        const o = { $class: cls }; memo.set(i, o); for (const [k, v] of Object.entries(raw)) if (k !== '$class') o[k] = res(v); return o; }
      memo.set(i, raw); return raw; }
    if (Array.isArray(x)) return x.map(res); return x;
  };
  return res(pl.$top.root);
}
/** LZO1X decompression (the format Procreate stores its tiles in) */
export function lzo1x(src, outLen) {
  const out = new Uint8Array(outLen); let ip = 0, op = 0, t = 0, mp = 0;
  const lit = (n) => { if (op + n > outLen || ip + n > src.length) throw new Error('LZO overrun'); out.set(src.subarray(ip, ip + n), op); op += n; ip += n; };
  const copy = (from, n) => { if (from < 0 || op + n > outLen) throw new Error('LZO bad match'); for (let k = 0; k < n; k++) out[op++] = out[from++]; };
  const ext = (base) => { let x = 0; while (src[ip] === 0) { x += 255; ip++; if (ip >= src.length) throw new Error('LZO overrun'); } return x + base + src[ip++]; };
  let state = 'start';
  for (;;) {
    if (state === 'start') { if (src[ip] > 17) { t = src[ip++] - 17; if (t < 4) state = 'match_next'; else { lit(t); state = 'first_literal'; } } else state = 'loop'; continue; }
    if (state === 'loop') { t = src[ip++]; if (t >= 16) { state = 'match'; continue; } if (t === 0) t = ext(15); lit(t + 3); state = 'first_literal'; continue; }
    if (state === 'first_literal') { t = src[ip++]; if (t >= 16) { state = 'match'; continue; } mp = op - (1 + 0x0800) - (t >> 2) - (src[ip++] << 2); copy(mp, 3); state = 'match_done'; continue; }
    if (state === 'match') {
      if (t >= 64) { mp = op - 1 - ((t >> 2) & 7) - (src[ip++] << 3); t = (t >> 5) - 1; copy(mp, t + 2); }
      else if (t >= 32) { t &= 31; if (t === 0) t = ext(31); mp = op - 1 - ((src[ip] >> 2) + (src[ip + 1] << 6)); ip += 2; copy(mp, t + 2); }
      else if (t >= 16) { mp = op - ((t & 8) << 11); t &= 7; if (t === 0) t = ext(7); mp -= (src[ip] >> 2) + (src[ip + 1] << 6); ip += 2; if (mp === op) break; mp -= 0x4000; copy(mp, t + 2); }
      else { mp = op - 1 - (t >> 2) - (src[ip++] << 2); copy(mp, 2); }
      state = 'match_done'; continue;
    }
    if (state === 'match_done') { t = src[ip - 2] & 3; if (t === 0) { state = 'loop'; continue; } state = 'match_next'; continue; }
    if (state === 'match_next') { lit(t); t = src[ip++]; state = 'match'; continue; }
  }
  return op === outLen ? out : out.subarray(0, op);
}
const parseSize = (s) => { const m = /\{\s*([\d.]+)\s*,\s*([\d.]+)\s*\}/.exec(String(s || '')); return m ? [Math.round(+m[1]), Math.round(+m[2])] : null; };
/** the 8 ways a picture can be turned or flipped (Procreate stores tiles in its own canvas orientation): (x, y, w, h) -> [X, Y] */
const TURNS = [(x, y) => [x, y], (x, y, w) => [w - 1 - x, y], (x, y, w, h) => [x, h - 1 - y], (x, y, w, h) => [w - 1 - x, h - 1 - y],
  (x, y) => [y, x], (x, y, w, h) => [h - 1 - y, x], (x, y, w) => [y, w - 1 - x], (x, y, w, h) => [h - 1 - y, w - 1 - x]];
function turn(rgba, w, h, k) {
  const f = TURNS[k], swap = k >= 4, nw = swap ? h : w, nh = swap ? w : h, out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [X, Y] = f(x, y, w, h), i = (y * w + x) * 4, j = (Y * nw + X) * 4; out[j] = rgba[i]; out[j + 1] = rgba[i + 1]; out[j + 2] = rgba[i + 2]; out[j + 3] = rgba[i + 3]; }
  return { rgba: out, w: nw, h: nh };
}
async function decodeImage(bytes) { const bmp = await createImageBitmap(new Blob([bytes])); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0); return { w: c.width, h: c.height, rgba: x.getImageData(0, 0, c.width, c.height).data }; }
function tiny(rgba, w, h, n = 24) { const out = new Float32Array(n * n * 3); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (Math.floor((y + 0.5) * h / n) * w + Math.floor((x + 0.5) * w / n)) * 4, a = rgba[i + 3] / 255, k = (y * n + x) * 3; for (let ch = 0; ch < 3; ch++) out[k + ch] = rgba[i + ch] * a + 255 * (1 - a); } return out; }
export async function readProcreate(bytes) {
  let files; try { files = unzipSync(bytes); } catch { throw new Error('this .procreate file is not a readable archive (it may be damaged, or still downloading from iCloud)'); }
  const warnings = [], thumbName = Object.keys(files).find(k => /QuickLook\/Thumbnail\.png$/i.test(k));
  const fallback = async (why) => { if (!thumbName) throw new Error(`this .procreate file could not be read (${why}) and has no preview picture to fall back to`);
    const im = await decodeImage(files[thumbName]); warnings.push(`The layers of this Procreate file could not be read (${why}), so its preview picture came in as one flat, small layer. In Procreate: Share ▸ PSD, then import the .psd.`);
    return { W: im.w, H: im.h, children: [{ type: 'layer', name: 'Preview', visible: true, opacity: 1, blend: 'normal', x: 0, y: 0, w: im.w, h: im.h, rgba: im.rgba }], warnings }; };
  let doc; try { doc = unarchive(readBplist(files['Document.archive'])); } catch (e) { return fallback('Document.archive: ' + e.message); }
  const size = parseSize(doc.size), tile = +doc.tileSize || 256; if (!size) return fallback('no canvas size');
  const [W, H] = size, cols = Math.ceil(W / tile), rows = Math.ceil(H / tile);
  const chunks = (uuid) => Object.keys(files).filter(k => k.startsWith(uuid + '/') && /\d+~\d+(\.chunk|\.lz4)?$/.test(k));
  /** a layer's pixels in storage orientation */
  const pixels = (uuid) => {
    const out = new Uint8ClampedArray(W * H * 4); let n = 0;
    for (const k of chunks(uuid)) {
      const m = /(\d+)~(\d+)/.exec(k.split('/').pop()); const col = +m[1], row = +m[2]; if (col >= cols || row >= rows) continue;
      const tw = col === cols - 1 && W % tile ? W % tile : tile, th = row === rows - 1 && H % tile ? H % tile : tile, need = tw * th * 4, raw = files[k];
      let px; if (raw.length === need) px = raw; else { px = lzo1x(raw, need); if (px.length !== need) throw new Error('a tile has the wrong size'); }
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const s = (y * tw + x) * 4, d = ((row * tile + y) * W + col * tile + x) * 4, a = px[s + 3];
        out[d + 3] = a; if (a) { out[d] = Math.min(255, px[s] * 255 / a); out[d + 1] = Math.min(255, px[s + 1] * 255 / a); out[d + 2] = Math.min(255, px[s + 2] * 255 / a); } }
      n++;
    }
    return n ? out : null;
  };
  try {
    // which way up: compare the stored composite with the preview picture (both made by Procreate)
    let T = 2;
    const comp = doc.composite?.UUID && pixels(doc.composite.UUID);
    if (comp && thumbName) { const th = await decodeImage(files[thumbName]), ref = tiny(th.rgba, th.w, th.h); let best = Infinity;
      for (let c = 0; c < 8; c++) { const t = turn(comp, W, H, c); if (Math.abs(t.w / t.h - th.w / th.h) > 0.05) continue; const v = tiny(t.rgba, t.w, t.h); let e = 0; for (let i = 0; i < v.length; i++) e += (v[i] - ref[i]) ** 2; if (e < best) { best = e; T = c; } } }
    const outW = T >= 4 ? H : W, outH = T >= 4 ? W : H; let empty = 0; const blends = new Set();
    const BL = { 0: 'normal', 1: 'multiply', 2: 'screen', 3: 'add', 4: 'lighten', 5: 'exclusion', 6: 'difference', 7: 'subtract', 8: 'linear burn', 9: 'color dodge', 10: 'color burn', 11: 'overlay', 12: 'hard light', 13: 'color', 14: 'luminosity', 15: 'hue', 16: 'saturation', 17: 'soft light', 19: 'darken', 20: 'hard mix', 21: 'vivid light', 22: 'linear light', 23: 'pin light', 24: 'lighter color', 25: 'darker color', 26: 'divide' };
    const node = (L) => {
      if (!L || typeof L !== 'object') return null;
      if (Array.isArray(L.children) || /Group/i.test(L.$class || '')) { const kids = (L.children || []).map(node).filter(Boolean).reverse(); return { type: 'group', name: L.name || 'Group', visible: !L.hidden, opacity: L.opacity ?? 1, children: kids }; }
      const px = L.UUID && pixels(L.UUID); if (!px) { empty++; return null; }
      const t = turn(px, W, H, T); const b = BL[L.blend] || 'normal'; if (b !== 'normal') blends.add(b);
      return { type: 'layer', name: L.name || 'Layer', visible: !L.hidden, opacity: L.opacity ?? 1, blend: b, x: 0, y: 0, w: t.w, h: t.h, rgba: t.rgba };
    };
    const list = (Array.isArray(doc.layers) ? doc.layers : doc.unwrappedLayers || []).map(node).filter(Boolean).reverse();   // Procreate lists the top layer first
    if (!list.length) return fallback('no layer pixels found');
    if (empty) warnings.push(`${empty} empty layer${empty > 1 ? 's were' : ' was'} skipped.`);
    if (blends.size) warnings.push(`Blend modes imported as Normal: ${[...blends].join(', ')}.`);
    if (!doc.backgroundHidden) warnings.push('Procreate\'s background colour is not a layer: it was left out (add a picture or a coloured Node2D behind if you need it).');
    return { W: outW, H: outH, children: list, warnings };
  } catch (e) { return fallback(e.message); }
}

// ---------------------------------------------------------------- Illustrator .ai (its PDF part)
let PDFJS = null, PDF_BASE = null;
/** Where the program keeps PDF.js (only needed for .ai): the address of its folder, with a slash at the end */
export const setPdfBase = (url) => { PDF_BASE = url; };
async function pdfjs() {
  if (PDFJS) return PDFJS; if (!PDF_BASE) throw new Error('this program cannot read .ai files'); PDFJS = await import(PDF_BASE + 'pdf.min.mjs'); PDFJS.GlobalWorkerOptions.workerSrc = PDF_BASE + 'pdf.worker.min.mjs'; return PDFJS;
}
export async function readAI(bytes, { maxSide = 2048 } = {}) {
  const head = strFromU8(bytes.subarray(0, 32));
  if (!head.startsWith('%PDF')) {
    if (head.startsWith('%!PS')) throw new Error('this is an old PostScript-style Illustrator file (Illustrator 8 or older, or EPS), which has no PDF part to read. In Illustrator: File ▸ Save As ▸ Illustrator with “Create PDF Compatible File” on, or File ▸ Export ▸ Export As ▸ PSD (keep layers).');
    throw new Error('this .ai file has no PDF part to read');
  }
  const P = await pdfjs(), warnings = [];
  const pdf = await P.getDocument({ data: bytes.slice(), isEvalSupported: false, standardFontDataUrl: PDF_BASE + 'standard_fonts/', disableFontFace: false }).promise;
  try {
    const page = await pdf.getPage(1); if (pdf.numPages > 1) warnings.push(`Only the first artboard was imported (the file has ${pdf.numPages}).`);
    const text = (await page.getTextContent()).items.map(i => i.str).join(' ');
    if (/saved without PDF Content/i.test(text)) throw new Error('this Illustrator file was saved without its PDF part (“Create PDF Compatible File” was off). In Illustrator: File ▸ Save As ▸ Illustrator with that option on, or export a layered PSD.');
    const vp0 = page.getViewport({ scale: 1 }), scale = Math.min(2, maxSide / Math.max(vp0.width, vp0.height)), vp = page.getViewport({ scale });
    const W = Math.round(vp.width), H = Math.round(vp.height);
    const render = async (cfg) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d', { willReadFrequently: true });
      await page.render({ canvasContext: ctx, viewport: vp, background: 'rgba(0,0,0,0)', optionalContentConfigPromise: cfg ? Promise.resolve(cfg) : undefined }).promise; return ctx.getImageData(0, 0, W, H).data; };
    const cfg = await pdf.getOptionalContentConfig(); const gmap = cfg ? (typeof cfg.getGroups === 'function' ? cfg.getGroups() : Object.fromEntries([...cfg])) || {} : {}, groups = Object.entries(gmap).map(([id, g]) => ({ id, name: g.name, visible: g.visible }));
    if (!groups.length) { warnings.push('This Illustrator file has no layers in its PDF part (or was saved flattened), so it came in as one picture. Put the parts you want to move on separate top-level layers in Illustrator.');
      return { W, H, children: [{ type: 'layer', name: 'Artwork', visible: true, opacity: 1, blend: 'normal', x: 0, y: 0, w: W, h: H, rgba: await render(null) }], warnings }; }
    // paint order (bottom first) from the page's drawing commands: the first time each layer's content appears
    const ops = await page.getOperatorList(), seen = [];
    for (let i = 0; i < ops.fnArray.length; i++) if (ops.fnArray[i] === P.OPS.beginMarkedContentProps && ops.argsArray[i]?.[0] === 'OC') { const id = ops.argsArray[i][1]?.id; if (id && !seen.includes(id)) seen.push(id); }
    const rank = (id) => { const k = seen.indexOf(id); return k < 0 ? 1e9 : k; };
    const one = async (g) => { for (const o of groups) cfg.setVisibility(o.id, o.id === g.id); const px = await render(cfg); return { type: 'layer', name: g.name || 'Layer', visible: g.visible !== false, opacity: 1, blend: 'normal', x: 0, y: 0, w: W, h: H, rgba: px }; };
    // nesting from the layer panel order (Illustrator only makes top-level layers into PDF layers, so groups are rare)
    const order = typeof cfg.getOrder === 'function' ? cfg.getOrder() : null; const byId = new Map(groups.map(g => [g.id, g])); const used = new Set();
    const build = async (list) => { const out = []; for (const e of list || []) {
      if (typeof e === 'string') { const g = byId.get(e); if (g && !used.has(e)) { used.add(e); out.push({ n: await one(g), r: rank(e) }); } }
      else if (e && Array.isArray(e.order)) { const kids = await build(e.order); if (e.name) out.push({ n: { type: 'group', name: e.name, visible: true, opacity: 1, children: kids.sort((a, b) => a.r - b.r).map(k => k.n) }, r: Math.min(...kids.map(k => k.r), 1e9) }); else out.push(...kids); } }
      return out; };
    let items = order ? await build(order) : []; for (const g of groups) if (!used.has(g.id)) items.push({ n: await one(g), r: rank(g.id) });
    items = items.sort((a, b) => a.r - b.r);
    // anything drawn outside every layer (rare) is lost: say so when the full render has more than the layers together
    return { W, H, children: items.map(i => i.n), warnings };
  } finally { pdf.destroy(); }
}
