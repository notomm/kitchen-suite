// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Shared pieces of the exporters: an output folder, image files (PNG, EXR), names that engines
// accept, the scene at any time (evaluated animations), particle caches and gas frames.
import * as THREE from 'three';
import { P, node, nodes, currentAnim } from '../doc.js';
import { evaluate, processTracks, processAtFn } from '../anim.js';
import { bridge } from '../bridge.js';
import { zipWrite } from '../zip.js';
import { zlibSync } from 'three/addons/libs/fflate.module.js';
import { ParticleSim } from '../particles.js';
import { effectiveProps } from '../graph.js';

const D2R = Math.PI / 180;

// ---------- output folder (or a .zip download in the browser) ----------
export class OutDir {
  constructor(root) { this.root = root; this.files = new Map(); }
  add(path, data) { this.files.set(path, typeof data === 'string' ? new TextEncoder().encode(data) : data); }
  size() { let s = 0; for (const d of this.files.values()) s += d.length; return s; }
  async flush(onProgress) {
    if (!bridge.native) { const z = zipWrite([...this.files].map(([name, data]) => ({ name: this.root.split(/[\\/]/).pop() + '/' + name, data }))); await bridge.writeFile(this.root.split(/[\\/]/).pop() + '.zip', z); return this.root; }
    let i = 0; for (const [p, d] of this.files) { await bridge.writeFile(this.root + '/' + p, d); onProgress?.(++i / this.files.size); }
    return this.root;
  }
}
export const safeFile = (s) => String(s).replace(/[^\w.\- ]+/g, '_').replace(/^\.+/, '_').trim() || 'untitled';
export const ident = (s) => String(s).replace(/[^A-Za-z0-9_]+/g, '_').replace(/^(\d)/, '_$1') || 'Node';

// ---------- images ----------
export async function canvasPNG(canvas) { const b = await new Promise((r) => canvas.toBlob(r, 'image/png')); return new Uint8Array(await b.arrayBuffer()); }
// PNG straight from RGBA bytes (no canvas): rows with filter 0, zlib by the browser's CompressionStream
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export async function rgbaPNG(w, h, rgba) {
  const raw = new Uint8Array(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (type, data) => { const b = new Uint8Array(12 + data.length); const dv = new DataView(b.buffer); dv.setUint32(0, data.length); b.set(new TextEncoder().encode(type), 4); b.set(data, 8); dv.setUint32(8 + data.length, crc32(b.subarray(4, 8 + data.length))); return b; };
  const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer); dv.setUint32(0, w); dv.setUint32(4, h); ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
// OpenEXR, half-float. rgb: Float32 rows in texture order: row 0 is v = 0, which glTF, Godot and
// Blender's glTF importer read as the image's first (top) row, so rows go out as they are.
// channels: 3 (RGB) or 4 (RGBA, premultiplied as EXR expects); zip: ZIP compression in blocks of
// 16 rows (OpenEXR's ZIP_COMPRESSION: bytes split odd/even, delta-coded, then zlib), else none.
export function writeEXR(w, h, rgb, { channels = 3, zip = false } = {}) {
  const head = []; const enc = (s) => [...new TextEncoder().encode(s), 0];
  const i32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); return [...b]; };
  const f32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); return [...b]; };
  const attr = (name, type, bytes) => head.push(...enc(name), ...enc(type), ...i32(bytes.length), ...bytes);
  const names = channels === 4 ? ['A', 'B', 'G', 'R'] : ['B', 'G', 'R'], src = channels === 4 ? [3, 2, 1, 0] : [2, 1, 0];
  const ch = []; for (const c of names) ch.push(...enc(c), ...i32(1), 0, 0, 0, 0, ...i32(1), ...i32(1)); ch.push(0);
  attr('channels', 'chlist', ch); attr('compression', 'compression', [zip ? 3 : 0]);
  attr('dataWindow', 'box2i', [...i32(0), ...i32(0), ...i32(w - 1), ...i32(h - 1)]); attr('displayWindow', 'box2i', [...i32(0), ...i32(0), ...i32(w - 1), ...i32(h - 1)]);
  attr('lineOrder', 'lineOrder', [0]); attr('pixelAspectRatio', 'float', f32(1)); attr('screenWindowCenter', 'v2f', [...f32(0), ...f32(0)]); attr('screenWindowWidth', 'float', f32(1));
  head.push(0);
  const lineBytes = w * names.length * 2, rows = zip ? 16 : 1, nb = Math.ceil(h / rows);
  const toHalf = THREE.DataUtils.toHalfFloat;
  // one block of rows, uncompressed: per row, each channel's values in channel-name order
  const rawBlock = (y0) => {
    const n = Math.min(rows, h - y0); const b = new Uint8Array(n * lineBytes); const dv = new DataView(b.buffer); let o = 0;
    for (let y = y0; y < y0 + n; y++) for (const c of src) for (let x = 0; x < w; x++, o += 2) dv.setUint16(o, toHalf(rgb[channels * (y * w + x) + c] || 0), true);
    return b;
  };
  const zipBlock = (raw) => {
    const n = raw.length, t = new Uint8Array(n); let a = 0, b = (n + 1) >> 1;
    for (let i = 0; i < n; i++) t[i & 1 ? b++ : a++] = raw[i];
    let p = t[0]; for (let i = 1; i < n; i++) { const d = (t[i] - p + 384) & 255; p = t[i]; t[i] = d; }
    const z = zlibSync(t, { level: 4 }); return z.length < n ? z : raw;
  };
  const blocks = []; for (let i = 0; i < nb; i++) { const raw = rawBlock(i * rows); blocks.push(zip ? zipBlock(raw) : raw); }
  const start = 8 + head.length + nb * 8; let total = start; for (const b of blocks) total += 8 + b.length;
  const out = new Uint8Array(total); const dv = new DataView(out.buffer);
  out.set([0x76, 0x2f, 0x31, 0x01, 2, 0, 0, 0], 0); out.set(head, 8);
  let o = start;
  for (let i = 0; i < nb; i++) { dv.setBigUint64(8 + head.length + i * 8, BigInt(o), true); dv.setInt32(o, i * rows, true); dv.setInt32(o + 4, blocks[i].length, true); out.set(blocks[i], o + 8); o += 8 + blocks[i].length; }
  return out;
}

// ---------- names engines accept: unique among siblings, no "/" ":" "." ----------
export function exportNames() {
  const names = new Map(); const root = P.doc.scene.root;
  const walk = (id) => {
    const n = node(id); const used = new Set();
    for (const c of n.children) {
      const cn = node(c); if (!cn) continue;
      let base = String(cn.name).replace(/[/:.@%"]/g, '_') || cn.type, nm = base, i = 2; while (used.has(nm)) nm = `${base}${i++}`;
      used.add(nm); names.set(c, nm); walk(c);
    }
  };
  names.set(root, String(node(root).name).replace(/[/:.@%"]/g, '_') || 'Scene'); walk(root);
  return names;
}
export function nodePath(id, names) { const parts = []; for (let x = node(id); x && x.id !== P.doc.scene.root; x = node(x.parent)) parts.unshift(names.get(x.id)); return parts.join('/') || '.'; }

// ---------- the scene at a time ----------
export function animTime(anim, t) { if (!anim) return t; const L = anim.length || 1; if (anim.loop === 'linear') return ((t % L) + L) % L; if (anim.loop === 'pingpong') { const k = ((t % (2 * L)) + 2 * L) % (2 * L); return k > L ? 2 * L - k : k; } return Math.min(t, L); }
export function localTRS(n, ev) {
  const v = ev?.get(n.id) || {}; const pos = v.position || n.pos, rot = v.rotation || n.rot, scl = v.scale || n.scl;
  return { pos, rot, scl, visible: v.visible ?? n.visible, values: v };
}
export function localMatrix(n, ev) {
  const { pos, rot, scl } = localTRS(n, ev);
  return new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R, 'YXZ')), new THREE.Vector3(...scl));
}
export function worldMatrix(id, ev) { const m = new THREE.Matrix4(); for (let x = node(id); x; x = node(x.parent)) m.premultiply(localMatrix(x, ev)); return m; }
// the animation exports use: the one open in the timeline, else the autoplay one, else the first
export function exportAnim() { return currentAnim() || P.doc.animations.find((a) => a.id === P.doc.player.autoplay) || P.doc.animations[0] || null; }
export function evalAt(t, anim = exportAnim()) { return evaluate(anim, animTime(anim, t)); }
// Godot's Transform3D(...) text: basis rows then origin
export function godotTransform(m) {
  const e = m.elements; const f = (v) => +v.toFixed(6);
  return `Transform3D(${[e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10], e[12], e[13], e[14]].map(f).join(', ')})`;
}

// ---------- particle caches (exact replay of the simulation, frame by frame) ----------
// returns { frames: [{pos: Float32Array(n*3), size: Float32Array(n), col: Float32Array(n*4)}], n, fps }
export function particleCache(id, { fps = 30, length = 4, attractors = [], colliders = [] } = {}) {
  const n = node(id); const props = effectiveProps(n.props); const sim = new ParticleSim(); sim.reset(props); sim.props = props;
  const anim = exportAnim(); const frames = []; const out = { r: 0, g: 0, b: 0, a: 0, s: 0, ramp: [1, 1, 1, 1] };
  const N = sim.n; const count = Math.max(2, Math.round(length * fps) + 1); const pTr = processTracks(anim, id);   // keyed process values, sampled at every step
  for (let f = 0; f < count; f++) {
    const t = f / fps; const ev = evalAt(t, anim); const M = worldMatrix(id, ev); const q = new THREE.Quaternion(); M.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    const v = ev.get(id) || {};
    const spd = v['particles:speed_scale'] ?? props.speed_scale;
    sim.seek(t * spd, { emitM: M, emitQ: q, attractors, colliders, emittingAt: () => v['particles:emitting'] ?? props.emitting, ratioAt: () => v['particles:amount_ratio'] ?? props.amount_ratio, processAt: processAtFn(props.process, pTr, anim, spd) || undefined });
    const fr = { pos: new Float32Array(N * 3), size: new Float32Array(N), col: new Float32Array(N * 4) };
    for (let i = 0; i < N; i++) {
      if (!sim.alive[i]) continue;
      sim.appearance(i, out);
      let px = sim.pos[3 * i], py = sim.pos[3 * i + 1], pz = sim.pos[3 * i + 2];
      if (props.local_coords) { const p = new THREE.Vector3(px, py, pz).applyMatrix4(M); px = p.x; py = p.y; pz = p.z; }
      fr.pos.set([px, py, pz], 3 * i); fr.size[i] = out.s; fr.col.set([out.r, out.g, out.b, out.a], 4 * i);
    }
    frames.push(fr);
  }
  return { frames, n: N, fps, props };
}
// a mesh whose morph targets are the particle positions of each frame (glTF can carry it; Blender
// imports it as shape keys). Each particle is three crossed quads sized by its size × alpha.
export function particleCacheMesh(cache, name) {
  const { frames, n } = cache; const props = cache.props;
  const base = props.draw?.mesh === 'QuadMesh' ? (props.draw.size?.[0] || 0.2) : (props.draw?.radius || 0.1) * 2;
  const quad = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]]; const axes = [(p) => [p[0], p[1], 0], (p) => [0, p[1], p[0]], (p) => [p[0], 0, p[1]]];
  const vpp = 12; const pos = new Float32Array(n * vpp * 3), col = new Float32Array(n * vpp * 4), uv = new Float32Array(n * vpp * 2); const idx = [];
  // colour: each particle's average over its frames (glTF morphs can't change colour)
  const avg = new Float32Array(n * 4), cnt = new Float32Array(n);
  for (const fr of frames) for (let i = 0; i < n; i++) if (fr.size[i] > 0) { for (let c = 0; c < 4; c++) avg[4 * i + c] += fr.col[4 * i + c]; cnt[i]++; }
  for (let i = 0; i < n; i++) for (let v = 0; v < vpp; v++) { for (let c = 0; c < 4; c++) col[4 * (i * vpp + v) + c] = cnt[i] ? avg[4 * i + c] / cnt[i] : 0; const q = quad[v % 4]; uv[2 * (i * vpp + v)] = (q[0] + 1) / 2; uv[2 * (i * vpp + v) + 1] = (q[1] + 1) / 2; }
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { const b = i * vpp + a * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const at = (fr, out) => {
    for (let i = 0; i < n; i++) {
      const s = fr.size[i] * base * 0.5 * Math.max(0.15, fr.col[4 * i + 3]); const c = [fr.pos[3 * i], fr.pos[3 * i + 1], fr.pos[3 * i + 2]];
      for (let a = 0; a < 3; a++) for (let k = 0; k < 4; k++) { const d = axes[a](quad[k]); const o = 3 * (i * vpp + a * 4 + k); out[o] = c[0] + d[0] * s; out[o + 1] = c[1] + d[1] * s; out[o + 2] = c[2] + d[2] * s; }
    }
  };
  at(frames[0], pos);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
  g.morphAttributes.position = frames.map((fr) => { const a = new Float32Array(pos.length); at(fr, a); for (let k = 0; k < a.length; k++) a[k] -= pos[k]; return new THREE.BufferAttribute(a, 3); });
  g.morphTargetsRelative = true;
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, name: name + '_mat' });
  const mesh = new THREE.Mesh(g, mat); mesh.name = name; mesh.updateMorphTargets();
  // one weight track: frame k has target k at 1
  const F = frames.length; const times = new Float32Array(F), vals = new Float32Array(F * F);
  for (let k = 0; k < F; k++) { times[k] = k / cache.fps; vals[k * F + k] = 1; }
  const clip = new THREE.AnimationClip(name + '_cache', (F - 1) / cache.fps, [new THREE.NumberKeyframeTrack(`${name}.morphTargetInfluences`, times, vals, THREE.InterpolateDiscrete)]);
  return { mesh, clip };
}
