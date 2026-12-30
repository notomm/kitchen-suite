// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// A .webm file from encoded VP9 frames, with a second stream for the transparency (as FFmpeg and browsers write it: BlockAdditions, AlphaMode). No DOM.
const bytes = (...p) => { const n = p.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const idB = (id) => { const o = []; for (let v = id; v > 0; v = Math.floor(v / 256)) o.unshift(v % 256); return Uint8Array.from(o); }, uint = (v) => { const o = []; do { o.unshift(v % 256); v = Math.floor(v / 256); } while (v > 0); return Uint8Array.from(o); };
const size = (n) => { const o = new Uint8Array(8); o[0] = 1; for (let i = 7; i > 0; i--) { o[i] = n % 256; n = Math.floor(n / 256); } return o; }, small = (n) => (n < 127 ? Uint8Array.of(128 | n) : n < 16383 ? Uint8Array.of(64 | n >> 8, n & 255) : size(n));
const el = (id, ...body) => { const b = bytes(...body.map((x) => (typeof x === 'number' ? uint(x) : typeof x === 'string' ? new TextEncoder().encode(x) : x))); return bytes(idB(id), small(b.length), b); }, float = (v) => { const o = new Uint8Array(8); new DataView(o.buffer).setFloat64(0, v); return o; };
/** frames = [{ t: ms, key, data, alpha: Uint8Array | null }] */
export function writeWebm({ w, h, fps, frames, app = 'Ladle' }) {
  const alpha = frames.some((f) => f.alpha), head = el(0x1a45dfa3, el(0x4286, 1), el(0x42f7, 1), el(0x42f2, 4), el(0x42f3, 8), el(0x4282, 'webm'), el(0x4287, 4), el(0x4285, 2)), end = frames.at(-1).t + 1000 / fps;
  const info = el(0x1549a966, el(0x2ad7b1, 1000000), el(0x4d80, app), el(0x5741, app), el(0x4489, float(end))), tracks = el(0x1654ae6b, el(0xae, el(0xd7, 1), el(0x73c5, 1), el(0x83, 1), el(0x86, 'V_VP9'), el(0x23e383, Math.round(1e9 / fps)), ...(alpha ? [el(0x55ee, 1)] : []), el(0xe0, el(0xb0, w), el(0xba, h), ...(alpha ? [el(0x53c0, 1)] : []))));
  const groups = []; for (const f of frames) { if (f.key || !groups.length || f.t - groups.at(-1).t > 5000) groups.push({ t: f.t, L: [] }); groups.at(-1).L.push(f); }
  const clusters = groups.map((g) => { let before = null; return el(0x1f43b675, el(0xe7, Math.round(g.t)), ...g.L.map((f) => { const d = Math.round(f.t) - Math.round(g.t), b = bytes(Uint8Array.of(0x81, d >> 8 & 255, d & 255, 0), f.data), r = el(0xa0, el(0xa1, b), ...(f.alpha ? [el(0x75a1, el(0xa6, el(0xee, 1), el(0xa5, f.alpha)))] : []), ...(f.key ? [] : [el(0xfb, neg(before - Math.round(f.t)))])); before = Math.round(f.t); return r; })); });
  const cueSize = groups.length * 40 + 20, at = info.length + tracks.length; let p = at + cueSize; const cues = el(0x1c53bb6b, ...groups.map((g, i) => { const c = el(0xbb, el(0xb3, Math.round(g.t)), el(0xb7, el(0xf7, 1), el(0xf1, p))); p += clusters[i].length; return c; })), pad = cueSize - cues.length, gap = bytes(Uint8Array.of(0xec), size(pad - 9), new Uint8Array(pad - 9)), body = bytes(info, tracks, cues, gap, ...clusters); return bytes(head, idB(0x18538067), size(body.length), body);
}
const neg = (v) => { const o = new Uint8Array(4); new DataView(o.buffer).setInt32(0, v); return o; };
