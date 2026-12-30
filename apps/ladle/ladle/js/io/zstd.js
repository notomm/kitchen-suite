// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Zstandard (RFC 8878) unpacker, without dictionaries: Illustrator 2020 and newer pack their own data with it. No DOM.
const LL = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [7, 0], [8, 0], [9, 0], [10, 0], [11, 0], [12, 0], [13, 0], [14, 0], [15, 0], [16, 1], [18, 1], [20, 1], [22, 1], [24, 2], [28, 2], [32, 3], [40, 3], [48, 4], [64, 6], [128, 7], [256, 8], [512, 9], [1024, 10], [2048, 11], [4096, 12], [8192, 13], [16384, 14], [32768, 15], [65536, 16]];
const ML = [...Array.from({ length: 32 }, (_, i) => [i + 3, 0]), [35, 1], [37, 1], [39, 1], [41, 1], [43, 2], [47, 2], [51, 3], [59, 3], [67, 4], [83, 4], [99, 5], [131, 7], [259, 8], [515, 9], [1027, 10], [2051, 11], [4099, 12], [8195, 13], [16387, 14], [32771, 15], [65539, 16]];
const DEF = { ll: [6, [4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1]], of: [5, [1, 1, 1, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1]], ml: [6, [1, 4, 3, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1, -1, -1]] };
const bad = () => { throw new Error('damaged file'); };

/** bits read from the end of a part to its start */
class Back {
  constructor(b, from, to) { this.b = b; this.from = from; const last = b[to - 1]; if (!last || to <= from) bad(); this.pos = (to - from) * 8 - Math.clz32(last) + 24 - 1; }
  /** n bits (n ≤ 25); past the start they are zeros */
  peek(n) { if (!n) return 0; const lo = this.pos - n; let v = 0; if (lo >= 0) { const i = this.from + (lo >> 3); v = (this.b[i] | this.b[i + 1] << 8 | this.b[i + 2] << 16 | this.b[i + 3] << 24) >>> (lo & 7); return v & (2 ** n - 1); } for (let k = 0; k < n; k++) { const p = this.pos - 1 - k; v = v * 2 + (p >= 0 ? this.b[this.from + (p >> 3)] >> (p & 7) & 1 : 0); } return v; }
  take(n) { if (n > 24) { const h = this.take(n - 16); return h * 65536 + this.take(16); } const v = this.peek(n); this.pos -= n; return v; }
}
/** how often each symbol occurs → { table, end } */
function weights(b, p, maxLog) {
  let bit = p * 8; const get = (n) => { let v = 0; for (let k = 0; k < n; k++) v |= (b[(bit + k) >> 3] >> ((bit + k) & 7) & 1) << k; return v; }, log = get(4) + 5; bit += 4; if (log > maxLog) bad();
  let left = (1 << log) + 1; const N = []; while (left > 1 && N.length < 256) { const bits = 32 - Math.clz32(left), low = (1 << bits) - 1 - left; let v = get(bits - 1); if (v < low) bit += bits - 1; else { v = get(bits); if (v >= 1 << (bits - 1)) v -= low; bit += bits; } const n = v - 1; N.push(n); left -= Math.abs(n); if (!n) for (let r = 3; r === 3;) { r = get(2); bit += 2; for (let k = 0; k < r; k++) N.push(0); } }
  if (left !== 1) bad(); return { table: fse(log, N), end: (bit + 7) >> 3 };
}
function fse(log, N) {
  const size = 1 << log, sym = new Uint8Array(size), bits = new Uint8Array(size), base = new Uint16Array(size), next = []; let high = size; N.forEach((n, s) => { if (n === -1) { sym[--high] = s; next[s] = 1; } else next[s] = n; });
  const step = (size >> 1) + (size >> 3) + 3; let p = 0; N.forEach((n, s) => { for (let i = 0; i < n; i++) { sym[p] = s; do p = (p + step) & (size - 1); while (p >= high); } }); if (p) bad();
  for (let i = 0; i < size; i++) { const x = next[sym[i]]++; bits[i] = log - (31 - Math.clz32(x)); base[i] = (x << bits[i]) - size; } return { log, sym, bits, base };
}
/** the Huffman table of the literals → { huf, end } */
function huffman(b, p) {
  const h = b[p++], W = []; let end; if (h >= 128) { const n = h - 127; for (let i = 0; i < n; i++) W.push(i & 1 ? b[p + (i >> 1)] & 15 : b[p + (i >> 1)] >> 4); end = p + ((n + 1) >> 1); }
  else { end = p + h; const { table: t, end: q } = weights(b, p, 6), r = new Back(b, q, end); let s1 = r.take(t.log), s2 = r.take(t.log); for (;;) { W.push(t.sym[s1]); if (r.pos < t.bits[s1]) { W.push(t.sym[s2]); break; } s1 = t.base[s1] + r.take(t.bits[s1]); W.push(t.sym[s2]); if (r.pos < t.bits[s2]) { W.push(t.sym[s1]); break; } s2 = t.base[s2] + r.take(t.bits[s2]); if (W.length > 255) bad(); } }
  const sum = W.reduce((s, w) => s + (w ? 1 << (w - 1) : 0), 0), log = 32 - Math.clz32(sum), rest = (1 << log) - sum; if (!sum || log > 11 || rest & (rest - 1)) bad(); W.push(32 - Math.clz32(rest));
  const sym = new Uint8Array(1 << log), len = new Uint8Array(1 << log); let at = 0; for (let w = 1; w <= log; w++) W.forEach((x, s) => { if (x !== w) return; const n = 1 << (w - 1); sym.fill(s, at, at + n); len.fill(log + 1 - w, at, at + n); at += n; }); return { huf: { log, sym, len }, end };
}
function literals(b, from, to, t, out, at, n) { const r = new Back(b, from, to); for (let i = 0; i < n; i++) { const k = r.peek(t.log); out[at + i] = t.sym[k]; r.pos -= t.len[k]; } if (r.pos !== 0) bad(); }

export function unzstd(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.length); let p = 0, out = new Uint8Array(Math.max(65536, b.length * 5)), n = 0; const room = (k) => { if (n + k <= out.length) return; const o = new Uint8Array(Math.max(out.length * 2, n + k)); o.set(out.subarray(0, n)); out = o; };
  while (p + 4 <= b.length) {
    const magic = v.getUint32(p, true); if ((magic & 0xfffffff0) >>> 0 === 0x184d2a50) { p += 8 + v.getUint32(p + 4, true); continue; } if (magic !== 0xfd2fb528) { if (n) break; bad(); } p += 4;
    const d = b[p++], single = d >> 5 & 1; if (!single) p++; if (d & 3) throw new Error('unknown compression'); p += [single, 2, 4, 8][d >> 6]; let huf = null, tabs = {}, rep = [1, 4, 8]; const start = n;
    for (let last = 0; !last;) {
      if (p + 3 > b.length) bad(); const h = b[p] | b[p + 1] << 8 | b[p + 2] << 16; p += 3; last = h & 1; const type = h >> 1 & 3, size = h >> 3; if (type === 3) bad(); if (type < 2) { room(size); if (type) out.fill(b[p++], n, n + size); else { out.set(b.subarray(p, p + size), n); p += size; } n += size; continue; }
      const end = p + size; if (end > b.length) bad();
      // literals
      const lt = b[p] & 3, f = b[p] >> 2 & 3; let lit, cnt; if (lt < 2) { if (f === 1) { cnt = (b[p] | b[p + 1] << 8) >> 4; p += 2; } else if (f === 3) { cnt = (b[p] | b[p + 1] << 8 | b[p + 2] << 16) >> 4; p += 3; } else cnt = b[p++] >> 3; if (lt) lit = new Uint8Array(cnt).fill(b[p++]); else { lit = b.subarray(p, p + cnt); p += cnt; } }
      else { const nb = [10, 10, 14, 18][f], raw = b[p] + b[p + 1] * 256 + b[p + 2] * 65536 + (nb > 10 ? b[p + 3] * 2 ** 24 : 0) + (nb > 14 ? b[p + 4] * 2 ** 32 : 0); cnt = Math.floor(raw / 16) % 2 ** nb; const cs = Math.floor(raw / 2 ** (4 + nb)) % 2 ** nb; p += nb === 10 ? 3 : nb === 14 ? 4 : 5; const le = p + cs; if (lt === 2) { const r = huffman(b, p); huf = r.huf; p = r.end; } if (!huf) bad(); lit = new Uint8Array(cnt);
        if (!f) literals(b, p, le, huf, lit, 0, cnt); else { const z = [v.getUint16(p, true), v.getUint16(p + 2, true), v.getUint16(p + 4, true)], q = (cnt + 3) >> 2; let a = p + 6; for (let i = 0; i < 4; i++) { const e = i < 3 ? a + z[i] : le; literals(b, a, e, huf, lit, i * q, i < 3 ? q : cnt - 3 * q); a = e; } } p = le; }
      // sequences
      let ns = b[p++]; if (ns === 255) { ns = v.getUint16(p, true) + 0x7f00; p += 2; } else if (ns > 127) ns = ((ns - 128) << 8) + b[p++]; let lp = 0; if (ns) { const m = b[p++]; [['ll', m >> 6, 9], ['of', m >> 4 & 3, 8], ['ml', m >> 2 & 3, 9]].forEach(([k, mode, max]) => { if (mode === 0) tabs[k] = fse(...DEF[k]); else if (mode === 1) tabs[k] = { log: 0, sym: [b[p++]], bits: [0], base: [0] }; else if (mode === 2) { const r = weights(b, p, max); tabs[k] = r.table; p = r.end; } else if (!tabs[k]) bad(); });
        const r = new Back(b, p, end), { ll, of, ml } = tabs; let a = r.take(ll.log), o = r.take(of.log), m2 = r.take(ml.log);
        for (let i = 0; i < ns; i++) { const oc = of.sym[o], ov = 2 ** oc + r.take(oc), [mb, mx] = ML[ml.sym[m2]], mlen = mb + r.take(mx), [lb, lx] = LL[ll.sym[a]], llen = lb + r.take(lx); let off; if (ov > 3) { off = ov - 3; rep = [off, rep[0], rep[1]]; } else { const k = ov - 1 + (llen ? 0 : 1); off = k === 3 ? rep[0] - 1 : rep[k]; if (k) rep = k === 1 ? [off, rep[0], rep[2]] : [off, rep[0], rep[1]]; }
          if (i + 1 < ns) { a = ll.base[a] + r.take(ll.bits[a]); m2 = ml.base[m2] + r.take(ml.bits[m2]); o = of.base[o] + r.take(of.bits[o]); } room(llen + mlen); out.set(lit.subarray(lp, lp + llen), n); n += llen; lp += llen; if (off > n - start || off <= 0) bad(); if (off >= mlen) out.copyWithin(n, n - off, n - off + mlen); else for (let k = 0; k < mlen; k++) out[n + k] = out[n + k - off]; n += mlen; } if (r.pos !== 0) bad(); }
      room(lit.length - lp); out.set(lit.subarray(lp), n); n += lit.length - lp; p = end; }
    if (d >> 2 & 1) p += 4;
  } return out.subarray(0, n);
}
