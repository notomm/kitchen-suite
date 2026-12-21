// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// OpenVDB files (.vdb), the volume format of Houdini, Blender, Unreal (Sparse Volume Textures),
// EmberGen and most renderers. Written from the published file layout (OpenVDB 8+, file version
// 224): float grids, a 5-4-3 tree, uncompressed buffers. The reader also handles zip-compressed
// and half-float files and mask-compressed buffers; Blosc-compressed files are refused politely.

const MAGIC = 0x56444220, FILE_VERSION = 224;
const NO_MASK_AND_ALL_VALS = 6, NO_MASK_OR_INACTIVE_VALS = 0, NO_MASK_AND_MINUS_BG = 1, MASK_AND_NO_INACTIVE_VALS = 3;
const COMPRESS_ACTIVE_MASK = 2;   // only active values are stored (inactive ones are the background, 0)

class W {
  constructor() { this.buf = new Uint8Array(1 << 16); this.n = 0; this.dv = new DataView(this.buf.buffer); }
  need(k) { if (this.n + k <= this.buf.length) return; let s = this.buf.length; while (s < this.n + k) s *= 2; const b = new Uint8Array(s); b.set(this.buf.subarray(0, this.n)); this.buf = b; this.dv = new DataView(b.buffer); }
  u8(v) { this.need(1); this.buf[this.n++] = v; }
  u32(v) { this.need(4); this.dv.setUint32(this.n, v, true); this.n += 4; }
  i32(v) { this.need(4); this.dv.setInt32(this.n, v, true); this.n += 4; }
  i64(v) { this.need(8); this.dv.setBigInt64(this.n, BigInt(v), true); this.n += 8; }
  f32(v) { this.need(4); this.dv.setFloat32(this.n, v, true); this.n += 4; }
  f64(v) { this.need(8); this.dv.setFloat64(this.n, v, true); this.n += 8; }
  bytes(b) { this.need(b.length); this.buf.set(b, this.n); this.n += b.length; }
  str(s) { const b = new TextEncoder().encode(s); this.u32(b.length); this.bytes(b); }
  f32s(a) { this.need(a.length * 4); new Uint8Array(this.buf.buffer, 0).set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), this.n); this.n += a.length * 4; }
  out() { return this.buf.slice(0, this.n); }
}
const maskBytes = (bits) => new Uint8Array(bits / 8);
const setBit = (m, i) => { m[i >> 3] |= 1 << (i & 7); };   // little-endian 64-bit words = bytes in order
const getBit = (m, i) => (m[i >> 3] >> (i & 7)) & 1;

function meta(w, entries) {
  w.u32(entries.length);
  for (const [name, type, v] of entries) {
    w.str(name); w.str(type);
    if (type === 'string') { const b = new TextEncoder().encode(v); w.u32(b.length); w.bytes(b); }
    else if (type === 'bool') { w.u32(1); w.u8(v ? 1 : 0); }
    else if (type === 'vec3i') { w.u32(12); v.forEach((x) => w.i32(x)); }
    else if (type === 'int64') { w.u32(8); w.i64(v); }
    else if (type === 'float') { w.u32(4); w.f32(v); }
  }
}

// grids: [{ name, data: Float32Array (x fastest), dims: [nx, ny, nz], voxelSize, origin: [x, y, z] world position of voxel (0,0,0)'s centre, threshold }]
export function writeVDB(grids) {
  const w = new W();
  w.i64(MAGIC); w.u32(FILE_VERSION); w.u32(10); w.u32(0); w.u8(1);
  const hex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const u = hex(); w.bytes(new TextEncoder().encode(`${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20, 32)}`));
  meta(w, [['creator', 'string', 'Diffuser']]);
  w.i32(grids.length);
  for (const g of grids) writeGrid(w, g);
  return w.out();
}
function writeGrid(w, g) {
  const [nx, ny, nz] = g.dims; const th = g.threshold ?? 1e-5; const vs = g.voxelSize; const LS = g.band > 0;
  // leaves (8³ blocks) that hold at least one active voxel
  const L = new Map();   // key "lx,ly,lz" -> {o:[x,y,z], mask, vals}
  let count = 0; const bmin = [1e9, 1e9, 1e9], bmax = [-1e9, -1e9, -1e9];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const v = g.data[x + nx * (y + ny * z)];
    // fog volumes: active where the value is above the threshold; level sets: active in the narrow
    // band, and leaves also cover the inside (inactive, -background) so signs stay right everywhere
    const act = LS ? Math.abs(v) < g.band : v > th; if (!act && !(LS && v < 0)) continue;
    const k = `${x >> 3},${y >> 3},${z >> 3}`; let leaf = L.get(k);
    if (!leaf) { leaf = { o: [x & ~7, y & ~7, z & ~7], mask: maskBytes(512), sel: LS ? maskBytes(512).fill(255) : null, vals: new Float32Array(512) }; L.set(k, leaf); }
    const i = ((x & 7) << 6) | ((y & 7) << 3) | (z & 7);
    if (!act) { leaf.sel[i >> 3] &= ~(1 << (i & 7)); continue; }   // inside: selection bit off = -background
    setBit(leaf.mask, i); leaf.vals[i] = v; count++;
    bmin[0] = Math.min(bmin[0], x); bmin[1] = Math.min(bmin[1], y); bmin[2] = Math.min(bmin[2], z); bmax[0] = Math.max(bmax[0], x); bmax[1] = Math.max(bmax[1], y); bmax[2] = Math.max(bmax[2], z);
  }
  // group: one 5-node at the origin (grids up to 4096 voxels a side), 4-nodes of 128³
  const n4 = new Map();
  for (const leaf of L.values()) {
    const [x, y, z] = leaf.o; const o4 = [x & ~127, y & ~127, z & ~127]; const k = o4.join(',');
    let n = n4.get(k); if (!n) { n = { o: o4, leaves: new Map() }; n4.set(k, n); }
    n.leaves.set(((x & 127) >> 3) << 8 | ((y & 127) >> 3) << 4 | ((z & 127) >> 3), leaf);
  }
  const c5 = new Map(); for (const n of n4.values()) { const [x, y, z] = n.o; c5.set(((x & 4095) >> 7) << 10 | ((y & 4095) >> 7) << 5 | ((z & 4095) >> 7), n); }
  // descriptor
  w.str(g.name); w.str('Tree_float_5_4_3'); w.str('');
  const offPos = w.n; w.i64(0); w.i64(0); w.i64(0);
  const gridPos = w.n;
  w.u32(COMPRESS_ACTIVE_MASK);
  if (!count) { bmin.fill(0); bmax.fill(0); }
  meta(w, [['class', 'string', g.class || 'fog volume'], ['file_bbox_max', 'vec3i', bmax], ['file_bbox_min', 'vec3i', bmin], ['file_voxel_count', 'int64', count], ['is_local_space', 'bool', false], ['is_saved_as_half_float', 'bool', false], ['name', 'string', g.name], ['value_type', 'string', 'float']]);
  // transform: index -> world = index * voxelSize + origin
  w.str('UniformScaleTranslateMap');
  for (const v of g.origin) w.f64(v);
  for (let i = 0; i < 3; i++) w.f64(vs); for (let i = 0; i < 3; i++) w.f64(vs); for (let i = 0; i < 3; i++) w.f64(1 / vs); for (let i = 0; i < 3; i++) w.f64(1 / (vs * vs)); for (let i = 0; i < 3; i++) w.f64(0.5 / vs);
  // topology
  w.i32(1);                 // buffer count
  w.f32(LS ? g.band : 0);   // background
  w.u32(0); w.u32(c5.size ? 1 : 0);
  const order4 = [...c5.keys()].sort((a, b) => a - b);
  if (c5.size) {
    w.i32(0); w.i32(0); w.i32(0);
    const cm = maskBytes(32768); for (const k of order4) setBit(cm, k);
    w.bytes(cm); w.bytes(maskBytes(32768)); w.u8(NO_MASK_OR_INACTIVE_VALS);   // no active tiles: no values
    for (const k of order4) {
      const n = c5.get(k); const cm4 = maskBytes(4096); for (const lk of n.leaves.keys()) setBit(cm4, lk);
      w.bytes(cm4); w.bytes(maskBytes(4096)); w.u8(NO_MASK_OR_INACTIVE_VALS);
      for (const lk of [...n.leaves.keys()].sort((a, b) => a - b)) w.bytes(n.leaves.get(lk).mask);
    }
  }
  const blockPos = w.n;
  for (const k of order4) { const n = c5.get(k); for (const lk of [...n.leaves.keys()].sort((a, b) => a - b)) { const leaf = n.leaves.get(lk); w.bytes(leaf.mask);
    const act = []; for (let i = 0; i < 512; i++) if (getBit(leaf.mask, i)) act.push(leaf.vals[i]);
    if (!LS) w.u8(NO_MASK_OR_INACTIVE_VALS);
    else if (!act.length && leaf.sel.every((b) => b === 0)) w.u8(NO_MASK_AND_MINUS_BG);   // all inside
    else { w.u8(MASK_AND_NO_INACTIVE_VALS); w.bytes(leaf.sel); }                           // inactive: +bg where the bit is on, -bg where off
    w.f32s(new Float32Array(act)); } }
  const endPos = w.n;
  w.dv.setBigInt64(offPos, BigInt(gridPos), true); w.dv.setBigInt64(offPos + 8, BigInt(blockPos), true); w.dv.setBigInt64(offPos + 16, BigInt(endPos), true);
}

// ---------- reader ----------
class R {
  constructor(u8) { this.u8 = u8; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.p = 0; }
  u8_() { return this.u8[this.p++]; } u32() { const v = this.dv.getUint32(this.p, true); this.p += 4; return v; } i32() { const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
  i64() { const v = Number(this.dv.getBigInt64(this.p, true)); this.p += 8; return v; } f32() { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v; } f64() { const v = this.dv.getFloat64(this.p, true); this.p += 8; return v; }
  bytes(n) { const b = this.u8.subarray(this.p, this.p + n); this.p += n; return b; } str() { return new TextDecoder().decode(this.bytes(this.u32())); }
}
function half(h) { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024); }
function readMeta(r) { const n = r.u32(); const out = {}; for (let i = 0; i < n; i++) { const name = r.str(), type = r.str(); const size = r.u32(); const b = r.bytes(size); const dv = new DataView(b.buffer, b.byteOffset, size);
  out[name] = type === 'string' ? new TextDecoder().decode(b) : type === 'bool' ? !!b[0] : type === 'vec3i' ? [dv.getInt32(0, true), dv.getInt32(4, true), dv.getInt32(8, true)] : type === 'float' ? dv.getFloat32(0, true) : type === 'int64' ? Number(dv.getBigInt64(0, true)) : type === 'int32' ? dv.getInt32(0, true) : null; } return out; }
async function inflate(b) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }

// returns [{name, class, dims, origin (world, voxel 0 centre), voxelSize, data: Float32Array, bboxMin}] (float grids only, densified over their active bbox)
export async function readVDB(u8, { maxDim = 256 } = {}) {
  const r = new R(u8);
  if (r.i64() !== MAGIC) throw new Error('This is not an OpenVDB file.');
  const ver = r.u32(); if (ver < 222) throw new Error(`This .vdb uses an old format (version ${ver}). Save it again from a newer program.`);
  r.u32(); r.u32(); const hasOffsets = r.u8_(); r.bytes(36); readMeta(r);
  if (!hasOffsets) throw new Error('This .vdb was written as a stream; Diffuser needs a regular .vdb file.');
  const nGrids = r.i32(); const out = [];
  for (let gi = 0; gi < nGrids; gi++) {
    const name = r.str().split('\x1e')[0]; let type = r.str(); const inst = ver >= 216 ? r.str() : '';
    const gridPos = r.i64(), blockPos = r.i64(), endPos = r.i64();
    const next = endPos;
    const isHalf = type.endsWith('_HalfFloat'); type = type.replace('_HalfFloat', '');
    if (inst || !/^Tree_float_5_4_3$/.test(type)) { r.p = next; continue; }
    r.p = gridPos; const comp = r.u32();
    if (comp & 4) throw new Error(`The grid "${name}" is Blosc-compressed, which Diffuser can't read yet. Save it uncompressed or zip-compressed (Houdini: File Cache › Compression: zip or none).`);
    const gm = readMeta(r);
    const mapType = r.str(); let tr = [0, 0, 0], sc = [1, 1, 1];
    if (/ScaleTranslateMap$/.test(mapType)) { tr = [r.f64(), r.f64(), r.f64()]; sc = [r.f64(), r.f64(), r.f64()]; r.p += 8 * 3 * 4; }
    else if (/^(Uniform)?ScaleMap$/.test(mapType)) { sc = [r.f64(), r.f64(), r.f64()]; r.p += 8 * 3 * 4; }
    else if (mapType === 'TranslationMap') { tr = [r.f64(), r.f64(), r.f64()]; }
    else { r.p = next; continue; }
    // topology
    r.i32(); const bg = isHalf ? half(r.dv.getUint16((r.p += 2) - 2, true)) : r.f32();
    const leaves = [];
    const vals = async (count, valueMask, childMask) => {   // io::readCompressedValues
      const md = r.u8_(); const maskComp = !!(comp & 2);
      let inactive = [0, 0]; if (md === 2 || md === 4 || md === 5) { inactive[0] = isHalf ? half(r.dv.getUint16((r.p += 2) - 2, true)) : r.f32(); if (md === 5) inactive[1] = isHalf ? half(r.dv.getUint16((r.p += 2) - 2, true)) : r.f32(); }
      let sel = null; if (md === 3 || md === 4 || md === 5) sel = r.bytes(count / 8);
      let readCount = count; if (maskComp && md !== NO_MASK_AND_ALL_VALS) { readCount = 0; for (let i = 0; i < count; i++) if (getBit(valueMask, i)) readCount++; }
      const bytesPer = isHalf ? 2 : 4; let raw;
      if (comp & 1) { const n = r.i64(); raw = n <= 0 ? r.bytes(-n) : await inflate(r.bytes(n)); } else raw = r.bytes(readCount * bytesPer);
      const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength); const v = new Float32Array(readCount);
      for (let i = 0; i < readCount; i++) v[i] = isHalf ? half(dv.getUint16(2 * i, true)) : dv.getFloat32(4 * i, true);
      if (readCount === count) return v;
      const full = new Float32Array(count); let j = 0;
      for (let i = 0; i < count; i++) full[i] = getBit(valueMask, i) ? v[j++] : (md === 1 ? -bg : md === 2 ? inactive[0] : sel ? (getBit(sel, i) ? inactive[1] : inactive[0]) : bg);
      return full;
    };
    const internal = async (o, log2, childLog) => {
      const N = 1 << (3 * log2); const cm = r.bytes(N / 8), vm = r.bytes(N / 8);
      await vals(N, vm, cm);
      for (let i = 0; i < N; i++) {
        if (!getBit(cm, i)) continue;
        const x = o[0] + ((i >> (2 * log2)) << childLog), y = o[1] + (((i >> log2) & ((1 << log2) - 1)) << childLog), z = o[2] + ((i & ((1 << log2) - 1)) << childLog);
        if (childLog === 3) leaves.push({ o: [x, y, z], mask: r.bytes(64) });
        else await internal([x, y, z], 4, 3);
      }
    };
    const nTiles = r.u32(), nChildren = r.u32();
    r.p += nTiles * (12 + (isHalf ? 2 : 4) + 1);
    for (let c = 0; c < nChildren; c++) { const o = [r.i32(), r.i32(), r.i32()]; await internal(o, 5, 7); }
    // buffers
    r.p = blockPos; const lv = [];
    for (const lf of leaves) { const m = r.bytes(64); lv.push({ ...lf, v: await vals(512, m, null) }); }
    r.p = next;
    if (!lv.length) continue;
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const l of lv) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], l.o[a]); mx[a] = Math.max(mx[a], l.o[a] + 7); }
    let dims = mx.map((v, a) => v - mn[a] + 1); const step = Math.max(1, Math.ceil(Math.max(...dims) / maxDim));
    dims = dims.map((d) => Math.ceil(d / step));
    const data = new Float32Array(dims[0] * dims[1] * dims[2]);
    for (const l of lv) for (let i = 0; i < 512; i++) {
      if (!getBit(l.mask, i)) continue;
      const x = (l.o[0] + (i >> 6) - mn[0]) / step | 0, y = (l.o[1] + ((i >> 3) & 7) - mn[1]) / step | 0, z = (l.o[2] + (i & 7) - mn[2]) / step | 0;
      const k = x + dims[0] * (y + dims[1] * z); data[k] = Math.max(data[k], l.v[i]);
    }
    const vs = sc[0] * step;
    out.push({ name, class: gm.class || '', dims, voxelSize: vs, origin: [tr[0] + mn[0] * sc[0], tr[1] + mn[1] * sc[1], tr[2] + mn[2] * sc[2]], data });
  }
  return out;
}
