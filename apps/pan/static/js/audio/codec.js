// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Audio file helpers: decoding (incl. AIFF and PCM CAF that browsers can't read), WAV writing, ZIP read/write, peaks.
export const SR = 44100;
let decodeCtx = null;
const dctx = () => (decodeCtx ||= new OfflineAudioContext(2, 1, SR));

export const AUDIO_EXT = /\.(wav|wave|mp3|ogg|oga|opus|flac|m4a|aac|aif|aiff|aifc|caf|webm)$/i;

function makeBuffer(chans, sr) {
  const len = chans[0].length, b = new AudioBuffer({ numberOfChannels: chans.length, length: Math.max(1, len), sampleRate: sr });
  chans.forEach((c, i) => b.copyToChannel(c, i)); return b;
}
/** Resample any AudioBuffer to the project rate. */
export async function toRate(buf, sr = SR) {
  if (buf.sampleRate === sr) return buf;
  const ch = Math.min(2, buf.numberOfChannels), oc = new OfflineAudioContext(ch, Math.max(1, Math.ceil(buf.duration * sr)), sr);
  const s = oc.createBufferSource(); s.buffer = buf; s.connect(oc.destination); s.start(); return oc.startRendering();
}
const str4 = (u, o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
function ext80(dv, o) {   // IEEE 754 80-bit extended (AIFF sample rate)
  const exp = dv.getUint16(o) & 0x7fff, hi = dv.getUint32(o + 2), lo = dv.getUint32(o + 6);
  if (!exp && !hi && !lo) return 0; return (hi * 2 ** 32 + lo) * 2 ** (exp - 16383 - 63);
}
function readPcm(dv, off, frames, ch, bits, little, float) {
  const bps = bits / 8, out = Array.from({ length: ch }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) for (let c = 0; c < ch; c++) {
    const p = off + (i * ch + c) * bps; let v;
    if (float) v = bits === 64 ? dv.getFloat64(p, little) : dv.getFloat32(p, little);
    else if (bits === 8) v = little ? (dv.getUint8(p) - 128) / 128 : dv.getInt8(p) / 128;
    else if (bits === 16) v = dv.getInt16(p, little) / 32768;
    else if (bits === 24) { const b0 = dv.getUint8(p), b1 = dv.getUint8(p + 1), b2 = dv.getUint8(p + 2); let x = little ? (b2 << 16) | (b1 << 8) | b0 : (b0 << 16) | (b1 << 8) | b2; if (x & 0x800000) x -= 0x1000000; v = x / 8388608; }
    else v = dv.getInt32(p, little) / 2147483648;
    out[c][i] = v;
  }
  return out;
}
function decodeAiff(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), aifc = str4(u, 8) === 'AIFC';
  let p = 12, ch = 0, frames = 0, bits = 16, sr = 44100, comp = 'NONE', data = -1;
  while (p + 8 <= u.length) {
    const id = str4(u, p), n = dv.getUint32(p + 4);
    if (id === 'COMM') { ch = dv.getUint16(p + 8); frames = dv.getUint32(p + 10); bits = dv.getUint16(p + 14); sr = ext80(dv, p + 16); if (aifc) comp = str4(u, p + 26); }
    else if (id === 'SSND') data = p + 16 + dv.getUint32(p + 8);
    p += 8 + n + (n & 1);
  }
  if (data < 0 || !ch) throw new Error('Broken AIFF file');
  const little = comp === 'sowt', float = comp === 'fl32' || comp === 'FL32' || comp === 'fl64';
  if (!['NONE', 'sowt', 'twos', 'fl32', 'FL32', 'fl64'].includes(comp)) throw new Error(`AIFF compression "${comp}" is not supported`);
  if (comp === 'fl64') bits = 64; else if (float) bits = 32;
  frames = Math.min(frames, Math.floor((u.length - data) / (ch * bits / 8)));
  return makeBuffer(readPcm(dv, data, frames, ch, bits, little, float), sr);
}
function decodeCaf(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); let p = 8, sr = 44100, fmt = '', flags = 0, ch = 0, bits = 0, data = -1, dlen = 0;
  while (p + 12 <= u.length) {
    const id = str4(u, p), n = Number(dv.getBigInt64(p + 4));
    if (id === 'desc') { sr = dv.getFloat64(p + 12); fmt = str4(u, p + 20); flags = dv.getUint32(p + 24); ch = dv.getUint32(p + 36); bits = dv.getUint32(p + 40); }
    else if (id === 'data') { data = p + 16; dlen = n < 0 ? u.length - data : n - 4; }
    if (n < 0) break; p += 12 + n;
  }
  if (fmt !== 'lpcm' || data < 0) throw new Error('Only uncompressed (PCM) .caf files can be imported. Convert Apple Loops / AAC .caf to WAV first.');
  const float = !!(flags & 1), little = !!(flags & 2), frames = Math.floor(Math.min(dlen, u.length - data) / (ch * bits / 8));
  return makeBuffer(readPcm(dv, data, frames, ch, bits, little, float), sr);
}
/** bytes (Uint8Array) -> AudioBuffer at the project rate, max 2 channels. */
export async function decodeAudio(bytes, name = '') {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let buf;
  if (u.length > 12 && str4(u, 0) === 'FORM' && (str4(u, 8) === 'AIFF' || str4(u, 8) === 'AIFC')) buf = decodeAiff(u);
  else if (u.length > 8 && str4(u, 0) === 'caff') buf = decodeCaf(u);
  else {
    try { buf = await dctx().decodeAudioData(u.slice().buffer); }
    catch { throw new Error(`Can't read "${name || 'this file'}" - try WAV, MP3, OGG, FLAC or AIFF`); }
  }
  if (buf.numberOfChannels > 2) { const c = [buf.getChannelData(0), buf.getChannelData(1)]; buf = makeBuffer(c, buf.sampleRate); }
  return toRate(buf);
}

export function encodeWav(buf, bits = 16, chans = null) {
  const data = chans || Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  const sr = buf ? buf.sampleRate : SR, ch = data.length, n = data[0].length, bps = bits / 8, fmt = bits === 32 ? 3 : 1;
  const ab = new ArrayBuffer(44 + n * ch * bps), dv = new DataView(ab), w = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * bps, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, fmt, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * bps, true); dv.setUint16(32, ch * bps, true); dv.setUint16(34, bits, true); w(36, 'data'); dv.setUint32(40, n * ch * bps, true);
  let p = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    let v = Math.max(-1, Math.min(1, data[c][i]));
    if (bits === 32) dv.setFloat32(p, data[c][i], true);
    else if (bits === 16) dv.setInt16(p, Math.round(v * 32767), true);
    else if (bits === 8) dv.setUint8(p, Math.round(v * 127) + 128);
    else { const x = Math.round(v * 8388607); dv.setUint8(p, x & 255); dv.setUint8(p + 1, (x >> 8) & 255); dv.setUint8(p + 2, (x >> 16) & 255); }
    p += bps;
  }
  return new Uint8Array(ab);
}
export function wavInfo(u) { const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); return { sr: dv.getUint32(24, true), ch: dv.getUint16(22, true), bits: dv.getUint16(34, true) }; }

export function peaks(buf, spp = 256) {
  const n = Math.ceil(buf.length / spp), out = new Float32Array(n * 2), chs = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  for (let k = 0; k < n; k++) {
    let mn = 0, mx = 0; const a = k * spp, b = Math.min(buf.length, a + spp);
    for (const d of chs) for (let i = a; i < b; i++) { const v = d[i]; if (v < mn) mn = v; else if (v > mx) mx = v; }
    out[2 * k] = mn; out[2 * k + 1] = mx;
  }
  return { spp, data: out };
}
export function reversed(buf) {
  const b = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: buf.length, sampleRate: buf.sampleRate });
  for (let c = 0; c < buf.numberOfChannels; c++) { const s = buf.getChannelData(c), d = b.getChannelData(c), n = s.length; for (let i = 0; i < n; i++) d[i] = s[n - 1 - i]; }
  return b;
}
export function slice(buf, a, b) {   // seconds
  const s = Math.max(0, Math.floor(a * buf.sampleRate)), e = Math.min(buf.length, Math.ceil(b * buf.sampleRate));
  return makeBuffer(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i).slice(s, Math.max(s + 1, e))), buf.sampleRate);
}
export function normalize(buf, peakDb = -1) {
  let pk = 0; for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) { const a = Math.abs(v); if (a > pk) pk = a; }
  if (pk < 1e-6) return buf; const g = Math.pow(10, peakDb / 20) / pk;
  return makeBuffer(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i).map(v => v * g)), buf.sampleRate);
}
export function trimSilence(buf, db = -60, padSec = 0.005) {
  const thr = Math.pow(10, db / 20), n = buf.length, chs = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  const loud = (i) => chs.some(d => Math.abs(d[i]) > thr);
  let a = 0; while (a < n - 1 && !loud(a)) a++; let b = n - 1; while (b > a && !loud(b)) b--;
  const pad = Math.round(padSec * buf.sampleRate); return slice(buf, Math.max(0, a - pad) / buf.sampleRate, Math.min(n, b + 1 + pad) / buf.sampleRate);
}
export const fromChannels = makeBuffer;

// ---------------------------------------------------------------- ZIP (store on write; store + deflate on read)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export const crc32 = (u) => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)), dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate());
  for (const f of files) {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const name = enc.encode(f.path), crc = crc32(data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  let csize = 0; for (const c of central) csize += c.length;
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
/** Returns {path: () => Promise<Uint8Array>} for every file in a zip (store or deflate). */
export function readZip(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); let e = u.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a zip file');
  const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = {}, dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), loc = dv.getUint32(p + 42, true);
    const name = dec.decode(u.subarray(p + 46, p + 46 + nlen));
    const start = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true), raw = u.subarray(start, start + csize);
    if (!name.endsWith('/')) out[name] = method === 0 ? async () => raw : method === 8 ? async () => new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : async () => { throw new Error('Unsupported zip compression in ' + name); };
    p += 46 + nlen + xlen + clen;
  }
  return out;
}
