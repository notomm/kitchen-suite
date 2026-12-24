// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Liquids: presets, Inspector sections, the frame cache (live preview from a Worker, or a bake),
// compact frame packing for the .dfsr, and the viewport view (surface mesh with a real liquid
// material, particles, spray/foam/bubbles, caustics light).
import * as THREE from 'three';
import { liquidDims } from './liquidsolver.js';

const F = (k, label, type, o = {}) => ({ k, label, type, ...o });
const LOOK_WATER = { color: '#e9f6ff', ior: 1.333, roughness: 0.02, transmission: 1, absorption_color: '#3aa0d8', absorption_distance: 1.6, emission_color: '#000000', emission_strength: 0, caustics: true };
const look = (o) => ({ emission_color: '#000000', emission_strength: 0, caustics: false, ...o });
// Physical liquids (0.11): dynamic viscosity mu (Pa·s), density (kg/m³) and surface tension sigma
// (N/m) are the measured values of the real liquid at its usual temperature; the solver gets them
// in scene units (solverProps). `material` is the matching PBR Maker preset; `src` where the numbers come from.
export const LIQUID_PRESETS = {
  water: { label: 'Water', mu: 0.001, density: 998, sigma: 0.0728, flip_ratio: 0.96, damping: 0, look: LOOK_WATER, foam: true, material: 'water', src: 'water at 20 °C' },
  splash: { label: 'Splash / waterfall', mu: 0.001, density: 998, sigma: 0.0728, flip_ratio: 0.98, damping: 0, look: LOOK_WATER, foam: true, inflow_speed: 4.5, material: 'water', src: 'water at 20 °C, a fast inflow' },
  milk: { label: 'Milk', mu: 0.002, density: 1030, sigma: 0.045, flip_ratio: 0.9, damping: 0, look: look({ color: '#f7f2e8', ior: 1.35, roughness: 0.28, transmission: 0, absorption_color: '#f2e6cf', absorption_distance: 0.05 }), foam: false, src: 'whole milk at 20 °C' },
  oil: { label: 'Oil (olive)', mu: 0.084, density: 911, sigma: 0.032, flip_ratio: 0.9, damping: 0, look: look({ color: '#f4dc8c', ior: 1.47, roughness: 0.03, transmission: 1, absorption_color: '#b8901a', absorption_distance: 0.35, caustics: true }), foam: false, material: 'oil', src: 'olive oil at 20 °C' },
  syrup: { label: 'Syrup (maple)', mu: 0.2, density: 1330, sigma: 0.07, flip_ratio: 0.85, damping: 0, look: look({ color: '#c9762a', ior: 1.47, roughness: 0.03, transmission: 0.9, absorption_color: '#7a3008', absorption_distance: 0.08, caustics: true }), foam: false, material: 'syrup', src: 'maple syrup at room temperature (0.035-0.65 Pa·s by grade)' },
  honey: { label: 'Honey', mu: 10, density: 1420, sigma: 0.05, flip_ratio: 0.75, damping: 0, look: look({ color: '#ffd27a', ior: 1.49, roughness: 0.04, transmission: 0.95, absorption_color: '#d98a12', absorption_distance: 0.12, caustics: true }), foam: false, material: 'honey', src: 'flower honey at 20 °C (7-14 Pa·s)' },
  mud: { label: 'Mud / sludge', mu: 3, density: 1700, sigma: 0.07, flip_ratio: 0.7, damping: 0, look: look({ color: '#4a3424', ior: 1.4, roughness: 0.75, transmission: 0, absorption_color: '#2a1a10', absorption_distance: 0.05 }), foam: false, src: 'an approximation: mud is not a Newtonian liquid' },
  molten_metal: { label: 'Molten metal (steel)', mu: 0.006, density: 7000, sigma: 1.8, flip_ratio: 0.95, damping: 0, look: look({ color: '#ffb070', ior: 2.5, roughness: 0.18, transmission: 0, absorption_color: '#ff6a00', absorption_distance: 0.05, emission_color: '#ff7a1a', emission_strength: 6 }), foam: false, material: 'molten_metal', src: 'liquid steel at about 1600 °C' },
  lava: { label: 'Lava (basaltic)', mu: 100, density: 2600, sigma: 0.35, flip_ratio: 0.7, damping: 0, look: look({ color: '#2b0f06', ior: 1.5, roughness: 0.55, transmission: 0, absorption_color: '#ff5a10', absorption_distance: 0.1, emission_color: '#ff4b0d', emission_strength: 3.5 }), foam: false, material: 'lava', src: 'fluid basaltic lava at about 1150 °C (30-1000 Pa·s)' },
};
export const LIQUID_PRESET_LIST = Object.entries(LIQUID_PRESETS).map(([k, v]) => [k, v.label]);
// the physics a preset sets (also what a saved preset keeps)
export const LIQUID_PHYS_KEYS = ['mu', 'density', 'sigma', 'flip_ratio', 'damping'];
export const LIQUID_LOOK_KEYS = ['color', 'ior', 'roughness', 'transmission', 'absorption_color', 'absorption_distance', 'emission_color', 'emission_strength', 'caustics'];
export function defaultLiquidProps(preset = 'water') {
  const p = LIQUID_PRESETS[preset] || LIQUID_PRESETS.water;
  return {
    preset, size: [3, 2.5, 3], auto_size: true, walls: 'floor', resolution: 40, bake_resolution: 72,
    gravity: -9.81, mu: p.mu, density: p.density, sigma: p.sigma, unit_scale: 1, flip_ratio: p.flip_ratio, damping: p.damping,
    substeps: 1, cfl: 2, max_particles: 400000, time_scale: 1, wind: [0, 0, 0], wind_response: 1, wind_gusts: 0.4,
    mesh_scale: 2, smoothing: 3, mesh_relax: 6, temporal: 0.25, spray: p.foam, foam_speed: 1.4,
    display: 'surface', ...JSON.parse(JSON.stringify(p.look)), particle_color: '#6cc3ff',
  };
}
// projects before 0.11 stored the solver's own numbers (viscosity in m²/s of the scene, an
// arbitrary surface tension): the same simulation in real units at scale 1
export function migrateLiquid(p) {
  if (p.mu !== undefined) return p;
  const rho = p.density || 1000;
  p.mu = +((p.viscosity || 0) * rho).toPrecision(6); p.sigma = +((p.surface_tension || 0) * 0.02 * rho).toPrecision(6); p.unit_scale ??= 1;
  delete p.viscosity; delete p.surface_tension; return p;
}
const sig = (x) => +(+x).toPrecision(9);
// real units -> the solver's scene units. A scene unit is unit_scale metres: viscosity ν = μ/ρ / s²,
// surface tension σ/(ρ s³) (the solver's CSF force is 0.02 × its value × κ ∇f), gravity g / s
export function solverProps(p) {
  if (p.mu === undefined) return p;
  const s = Math.max(1e-4, p.unit_scale || 1), rho = Math.max(1, p.density || 1000);
  return { ...p, viscosity: sig(p.mu / rho / (s * s)), surface_tension: sig((50 * (p.sigma || 0)) / (rho * s * s * s)), gravity: sig((p.gravity ?? -9.81) / s) };
}
// what the numbers mean at this size (Inspector)
export function liquidCharacter(p) {
  const s = p.unit_scale || 1, rho = p.density || 1000, nu = (p.mu || 0) / rho; const L = Math.max(...(p.size || [1])) * s;
  const re = (Math.sqrt(9.81 * L) * L) / Math.max(1e-9, nu);   // a pour falling the box's height
  const cap = Math.sqrt((p.sigma || 0) / (rho * 9.81));
  const feel = re > 2000 ? 'splashes freely' : re > 50 ? 'flows, a little heavy' : re > 1 ? 'thick, slow' : 'very thick: oozes';
  return { nu, re, cap, L, feel };
}
export const INFLOW_DEFAULTS = { shape: 'cylinder', radius: 0.12, size: [0.3, 0.3, 0.3], height: 0.12, mode: 'inflow', speed: 2.5, spread: 0.04, start: 0, end: 0, emitting: true };
export const OUTFLOW_DEFAULTS = { shape: 'box', radius: 0.5, size: [1, 0.3, 1], height: 0.3, emitting: true };

export const LIQUID_SECTIONS = [
  ['Domain', 'liquid-domain', [
    F('auto_size', 'Auto size', 'bool', { tip: 'Fit the box around the inflows and the colliders under them. Turn off to set the size yourself.' }),
    F('size', 'Size', 'vec3', { min: 0.1, step: 0.1, tip: 'The box the liquid lives in, in metres.' }),
    F('walls', 'Walls', 'select', { options: [['floor', 'Floor only'], ['box', 'Closed tank'], ['open', 'Open (liquid falls out)']], tip: 'Which sides of the box hold the liquid. Floor only: liquid that leaves the sides is removed.' }),
    F('resolution', 'Preview detail', 'int', { min: 12, max: 96, tip: 'Cells along the longest side for the live preview. 30-48 stays real-time.' }),
    F('bake_resolution', 'Bake detail', 'int', { min: 16, max: 200, tip: 'Cells along the longest side when you bake. 64-100 for finished shots; time and memory grow with the cube of this.' })]],
  ['Liquid', 'liquid-physics', [
    F('mu', 'Viscosity', 'float', { min: 0, max: 1e6, log: true, unit: 'Pa·s', tip: 'Dynamic viscosity, as measured in a lab: water 0.001, olive oil 0.08, maple syrup 0.2, honey 10, basaltic lava 100+. Drag to multiply.' }),
    F('density', 'Density', 'float', { min: 1, max: 25000, log: true, unit: 'kg/m³', tip: 'Mass per cubic metre: water 998, oil 911, honey 1420, lava 2600, steel 7000. With viscosity it gives the kinematic viscosity the motion follows (ν = μ/ρ), and with surface tension the size of drops.' }),
    F('sigma', 'Tension', 'float', { min: 0, max: 5, log: true, unit: 'N/m', tip: 'Surface tension: water 0.073, oil 0.032, honey 0.05, lava 0.35, molten steel 1.8. It shapes drops and threads at small sizes (a few cm): set Scale for small scenes.' }),
    F('unit_scale', 'Scale', 'float', { min: 0.001, max: 1000, log: true, unit: 'm / unit', tip: 'How many real metres one scene unit is. 1 = the scene is real size. A glass modelled 2 units tall that is 20 cm in reality: 0.1. Real liquids only look right at their real size (honey looks thick in a jar, not across a 3 m box).' }),
    F('flip_ratio', 'Splashiness', 'float', { min: 0, max: 1, step: 0.01, tip: 'FLIP ratio (a solver setting, not a property of the liquid): high keeps lively splashes and detail (water 0.96), low smooths the motion and the noise of thick liquids.' }),
    F('damping', 'Damping', 'float', { min: 0, max: 2, step: 0.01, tip: 'An extra, unphysical slowing each second (0 for real liquids).' }),
    F('gravity', 'Gravity', 'float', { min: -50, max: 50, step: 0.1, unit: 'm/s²', tip: 'Real gravity, downwards is negative (Earth -9.81). The Scale turns it into scene units.' }),
    F('wind_response', 'Wind response', 'float', { min: 0, max: 5, step: 0.05, def: 1, tip: 'How much wind moves it (Add ▸ Forces and colliders ▸ Wind3D, and the wind below). Thin streams, drops and spray go with the wind, the top of a pool ripples and drifts, and what is behind something is sheltered. Heavy liquids move less. 0 ignores wind.' }),
    F('wind', 'Wind', 'vec3', { def: [0, 0, 0], tip: 'A wind of its own, in metres per second, added to the Wind3D nodes.' }),
    F('wind_gusts', 'Gusts', 'float', { min: 0, max: 2, step: 0.05, def: 0.4, show: (p) => (p.wind || []).some((v) => v), tip: 'How unsteady its own wind is.' })]],
  ['Quality', 'liquid-quality', [
    F('substeps', 'Min substeps', 'int', { min: 1, max: 16, tip: 'Steps per frame at least. More are added automatically when the liquid is fast (CFL).' }),
    F('mesh_scale', 'Surface detail', 'int', { min: 1, max: 3, tip: 'Baked surface grid, times finer than the simulation (2 is smooth).' }),
    F('smoothing', 'Smoothing', 'int', { min: 0, max: 8, tip: 'Smoothing passes on the baked surface.' }),
    F('mesh_relax', 'Surface relax', 'int', { min: 0, max: 20, def: 6, tip: 'Evens out the baked surface\'s triangles and the bump each particle leaves, without shrinking the liquid (Taubin smoothing). 0 = the raw mesh, 6 is smooth, more for thick liquids.' }),
    F('temporal', 'Steadiness', 'float', { min: 0, max: 0.8, step: 0.05, tip: 'Blends each baked surface with the previous one so it doesn\'t flicker. Too high leaves trails.' }),
    F('spray', 'Spray, foam, bubbles', 'bool', { tip: 'Bake white-water particles: spray flying off, foam on fast surfaces, bubbles in stirred water.' }),
    F('max_particles', 'Max particles', 'int', { min: 10000, max: 3000000, tip: 'A safety limit.' })]],
  ['Look', 'liquid-look', [
    F('display', 'Show', 'select', { options: [['surface', 'Surface'], ['particles', 'Particles'], ['both', 'Both']], tip: 'Surface: the meshed liquid. Particles: the simulation points (fast to read).' }),
    F('color', 'Colour', 'color', { tip: 'Surface tint.' }),
    F('transmission', 'See-through', 'float', { min: 0, max: 1, step: 0.05, tip: '1 = clear like water or glass, 0 = opaque (mud, milk, lava).' }),
    F('ior', 'IOR', 'float', { min: 1, max: 2.5, step: 0.01, tip: 'How much it bends light: water 1.33, oil 1.47, honey 1.49.' }),
    F('roughness', 'Roughness', 'float', { min: 0, max: 1, step: 0.01 }),
    F('absorption_color', 'Depth colour', 'color', { tip: 'The colour it takes when it is deep.' }),
    F('absorption_distance', 'Depth distance', 'float', { min: 0.01, max: 20, step: 0.05, tip: 'How deep (m) before the depth colour is reached.' }),
    F('emission_color', 'Glow colour', 'color'), F('emission_strength', 'Glow', 'float', { min: 0, max: 20, step: 0.1 }),
    F('caustics', 'Caustics', 'bool', { tip: 'Shimmering light under clear liquid in Material shading (an approximation; the path tracer traces real refraction).' })]],
];
// what changes the simulation (look settings don't)
export const liquidSimKey = (p0, bake) => { const p = solverProps(p0); return JSON.stringify([p.size, bake ? p.bake_resolution : p.resolution, p.walls, p.gravity, p.viscosity, p.surface_tension, p.flip_ratio, p.damping, p.substeps, p.cfl, p.max_particles, p.time_scale, bake ? [p.mesh_scale, p.smoothing, p.temporal, p.spray, p.foam_speed, ...(p.mesh_relax != null ? [p.mesh_relax] : [])] : 0]); };   // mesh_relax only when set, so older bakes stay valid

// ---------- frame cache ----------
export class LiquidCache {
  constructor() { this.frames = []; this.key = ''; this.worker = null; this.job = 0; this.total = 0; this.done = false; this.baked = false; this.listeners = new Set(); this.stats = null; }
  // mode: 'preview' (live) or 'bake' (resolves with the frames when finished)
  run(props, job, mode = 'preview') {
    if (mode === 'preview' && job.key === this.key) return null;
    this.stop(); this.key = job.key; this.frames = []; this.total = job.frames; this.done = false; this.baked = false; this.mode = mode;
    const res = mode === 'bake' ? props.bake_resolution : props.resolution;
    this.meta = { ...liquidDims({ ...props, resolution: res }), size: props.size.slice(), fps: job.fps };
    if (!this.worker) {
      this.worker = new Worker(new URL('./liquidworker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const m = e.data; if (m.job !== this.job) return;
        if (m.type === 'frame') { this.frames[m.i] = m.frame; this.stats = m.stats; this.listeners.forEach((f) => f(m.i)); }
        else if (m.type === 'done') { this.done = true; this.listeners.forEach((f) => f(-1)); this.resolve?.(this.frames); this.resolve = null; }
        else if (m.type === 'error') { this.error = m.message; this.done = true; this.listeners.forEach((f) => f(-1)); this.reject?.(new Error(m.message)); this.reject = null; }
      };
    }
    this.worker.postMessage({ type: 'run', job: ++this.job, mode, props: JSON.parse(JSON.stringify({ ...solverProps(props), resolution: res })), fps: job.fps, frames: job.frames, scene: job.scene });
    return mode === 'bake' ? new Promise((res2, rej) => { this.resolve = res2; this.reject = rej; }) : null;
  }
  stop() { this.job++; this.worker?.postMessage({ type: 'stop' }); this.reject?.(new Error('stopped')); this.reject = null; this.resolve = null; }
  setBaked(meta, frames, key) { this.stop(); this.key = key; this.meta = meta; this.frames = frames; this.total = frames.length; this.done = true; this.baked = true; }
  dispose() { this.worker?.terminate(); this.worker = null; }
  progress() { return this.total ? this.frames.filter(Boolean).length / this.total : 0; }
  frameAt(i) { for (let k = Math.min(i, this.frames.length - 1); k >= 0; k--) if (this.frames[k]) return { f: this.frames[k], i: k }; return null; }
}

// ---------- packing: each frame deflated on its own ----------
// frame: { parts: Uint16Array (xyz, in the domain box), mesh: { pos: Uint16Array, nor: Int8Array, idx: Uint32Array }, sec: { pos: Uint16Array, type: Uint8Array } }
const deflate = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
const inflate = async (u8) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
function frameBytes(fr) {
  const parts = [fr.parts || new Uint16Array(0), fr.mesh?.pos || new Uint16Array(0), fr.mesh?.nor || new Int8Array(0), deltaIdx(fr.mesh?.idx || new Uint32Array(0)), fr.sec?.pos || new Uint16Array(0), fr.sec?.type || new Uint8Array(0)];
  const head = new Uint32Array(parts.length); parts.forEach((p, i) => (head[i] = p.byteLength));
  const out = new Uint8Array(head.byteLength + parts.reduce((s, p) => s + p.byteLength, 0)); out.set(new Uint8Array(head.buffer)); let o = head.byteLength;
  for (const p of parts) { out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), o); o += p.byteLength; }
  return out;
}
function frameFrom(u8) {
  const head = new Uint32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + 24)); let o = 24; const take = (n) => { const b = u8.slice(o, o + n); o += n; return b.buffer; };
  const parts = new Uint16Array(take(head[0])), pos = new Uint16Array(take(head[1])), nor = new Int8Array(take(head[2])), idx = undeltaIdx(new Int32Array(take(head[3])));
  const spos = new Uint16Array(take(head[4])), stype = new Uint8Array(take(head[5]));
  return { parts, mesh: pos.length ? { pos, nor, idx } : null, sec: spos.length ? { pos: spos, type: stype } : null };
}
// triangle indices as differences (they grow slowly, so they compress well)
function deltaIdx(idx) { const d = new Int32Array(idx.length); let prev = 0; for (let i = 0; i < idx.length; i++) { d[i] = idx[i] - prev; prev = idx[i]; } return d; }
function undeltaIdx(d) { const idx = new Uint32Array(d.length); let prev = 0; for (let i = 0; i < d.length; i++) { prev += d[i]; idx[i] = prev; } return idx; }
export async function packLiquid(meta, frames, key) {
  const blobs = []; for (const f of frames) blobs.push(await deflate(frameBytes(f)));
  const head = new TextEncoder().encode(JSON.stringify({ ...meta, key, count: frames.length, sizes: blobs.map((b) => b.length) }));
  const out = new Uint8Array(4 + head.length + blobs.reduce((s, b) => s + b.length, 0)); new DataView(out.buffer).setUint32(0, head.length, true); out.set(head, 4);
  let o = 4 + head.length; for (const b of blobs) { out.set(b, o); o += b.length; } return out;
}
export async function unpackLiquid(u8) {
  const hl = new DataView(u8.buffer, u8.byteOffset).getUint32(0, true); const head = JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + hl)));
  let o = 4 + hl; const frames = [];
  for (const n of head.sizes) { frames.push(frameFrom(await inflate(u8.subarray(o, o + n)))); o += n; }
  const { key, count, sizes, ...meta } = head; void count; void sizes; return { meta, frames, key };
}
// a frame's surface in domain space (Float32), for exports
export function frameMesh(meta, fr) {
  if (!fr?.mesh) return null; const s = meta.size; const P = fr.mesh.pos, n = P.length / 3; const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { pos[i * 3 + c] = (P[i * 3 + c] / 65535 - 0.5) * s[c]; nor[i * 3 + c] = fr.mesh.nor[i * 3 + c] / 127; }
  return { pos, nor, idx: fr.mesh.idx };
}
export function frameParticles(meta, arr) { const s = meta.size; const n = arr.length / 3; const out = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = (arr[i * 3 + c] / 65535 - 0.5) * s[c]; return out; }

// ---------- viewport view ----------
const PT_VS = `attribute float kind; uniform float size; uniform float scale; varying float vKind; void main(){ vKind = kind; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * scale / -mv.z; }`;
const PT_FS = `uniform vec3 color; uniform float opacity; varying float vKind; void main(){ vec2 c = gl_PointCoord * 2.0 - 1.0; float r = dot(c, c); if (r > 1.0) discard; vec3 n = vec3(c.x, -c.y, sqrt(1.0 - r)); float l = 0.35 + 0.65 * max(dot(n, normalize(vec3(0.4, 0.8, 0.5))), 0.0); vec3 col = vKind < 0.5 ? color * l : vKind < 1.5 ? vec3(0.95) * (0.7 + 0.3 * l) : vKind < 2.5 ? vec3(1.0) * (0.8 + 0.2 * l) : vec3(0.85, 0.95, 1.0); gl_FragColor = vec4(col, vKind > 2.5 ? 0.35 : opacity); }`;
function causticsTexture() {
  const S = 256; const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  // a soft cellular pattern: bright thin ridges between cells, like light focused by waves
  const pts = Array.from({ length: 28 }, (_, i) => [((i * 97) % 251) / 251 * S, ((i * 173) % 241) / 241 * S]);
  const img = x.getImageData(0, 0, S, S); const d = img.data;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let d1 = 1e9, d2 = 1e9; for (const [px, py] of pts) for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { const dd = (i - px - ox) ** 2 + (j - py - oy) ** 2; if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd; }
    const e = Math.sqrt(d2) - Math.sqrt(d1); const v = Math.max(0, 1 - e / 7); const o = (j * S + i) * 4; d[o] = d[o + 1] = d[o + 2] = Math.round(255 * Math.pow(v, 2.2)); d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
let CAUSTICS = null;
// fine moving ripples for clear liquids (viewport, Material shading, path tracer): a tileable normal map from
// three octaves of value noise. Exports keep their own material (scene3.js liquidMaterial), so nothing changes there.
let RIPPLES = null;
function ripplesTexture() {
  const S = 128, H = new Float32Array(S * S); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [cells, amp] of [[8, 1], [16, 0.5], [32, 0.25]]) {
    const g = Array.from({ length: cells * cells }, rnd); const at = (x, y) => g[((y % cells) + cells) % cells * cells + ((x % cells) + cells) % cells];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const fx = x / S * cells, fy = y / S * cells, ix = Math.floor(fx), iy = Math.floor(fy); let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      H[y * S + x] += amp * ((at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty); }
  }
  const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'); const img = x.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let i = 0; i < S; i++) { const h = (a, b) => H[((b + S) % S) * S + ((a + S) % S)]; const dx = (h(i + 1, y) - h(i - 1, y)) * 2, dy = (h(i, y + 1) - h(i, y - 1)) * 2; const l = Math.hypot(dx, dy, 1); const o = (y * S + i) * 4;
    img.data[o] = (-dx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255; }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.repeat.set(2.5, 2.5); return t;
}
export class LiquidView {
  constructor() {
    this.group = new THREE.Group(); this.group.name = '__liquid'; this.kind = 'liquid';
    this.material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transmission: 1, ior: 1.333, roughness: 0.02, thickness: 0.5, side: THREE.FrontSide });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material); this.mesh.name = 'liquid surface'; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.userData.liquid = true;
    this.ptMat = new THREE.ShaderMaterial({ uniforms: { size: { value: 0.02 }, scale: { value: 600 }, color: { value: new THREE.Color('#6cc3ff') }, opacity: { value: 1 } }, vertexShader: PT_VS, fragmentShader: PT_FS, transparent: false });
    this.points = new THREE.Points(new THREE.BufferGeometry(), this.ptMat); this.points.frustumCulled = false; this.points.userData.liquidPoints = true;
    this.secMat = new THREE.ShaderMaterial({ uniforms: { size: { value: 0.012 }, scale: { value: 600 }, color: { value: new THREE.Color('#ffffff') }, opacity: { value: 0.95 } }, vertexShader: PT_VS, fragmentShader: PT_FS, transparent: true, depthWrite: false });
    this.sec = new THREE.Points(new THREE.BufferGeometry(), this.secMat); this.sec.frustumCulled = false; this.sec.userData.liquidPoints = true;
    this.group.add(this.mesh, this.points, this.sec);
    this.key = ''; this.look = {};
  }
  setLook(p, h, { ripples = true } = {}) {
    const m = this.material;
    m.color.set(p.color || '#ffffff'); m.transmission = p.transmission ?? 1; m.ior = p.ior ?? 1.333; m.roughness = p.roughness ?? 0.02; m.metalness = 0;
    m.attenuationColor.set(p.absorption_color || '#ffffff'); m.attenuationDistance = Math.max(0.01, p.absorption_distance ?? 1); m.thickness = 0.6;
    m.emissive.set(p.emission_color || '#000000'); m.emissiveIntensity = p.emission_strength || 0; m.specularIntensity = 1;
    // refraction depth follows the liquid's size (a glass of water vs a pool), not a fixed 0.6 m
    m.thickness = Math.min(1.5, Math.max(0.08, Math.min(...(p.size || [1, 1, 1])) * 0.3));
    const rip = (ripples && m.transmission > 0.3 && m.roughness < 0.35) ? (RIPPLES ||= ripplesTexture()) : null;
    if (m.normalMap !== rip) { m.normalMap = rip; m.needsUpdate = true; } m.normalScale.set(0.18, 0.18);
    m.transparent = false; m.needsUpdate = m.userData.t !== (m.transmission > 0) ? true : m.needsUpdate; m.userData.t = m.transmission > 0;
    this.ptMat.uniforms.color.value.set(p.particle_color || '#6cc3ff'); this.ptMat.uniforms.size.value = (h || 0.05) * 0.55; this.secMat.uniforms.size.value = (h || 0.05) * 0.16;
    this.display = p.display || 'surface'; this.vis();
    this.caustics = !!p.caustics && (p.transmission ?? 1) > 0.5;
  }
  vis() { const d = this.display || 'surface'; this.mesh.visible = d !== 'particles'; this.points.visible = d !== 'surface' || !this.hasMesh; }
  // a frame (see packLiquid); meta: { size, fps, nx.., h }
  setFrame(meta, fr, key) {
    if (key === this.key) return; this.key = key;
    if (!fr) { this.mesh.geometry.setDrawRange(0, 0); this.points.geometry.setDrawRange(0, 0); this.sec.geometry.setDrawRange(0, 0); this.hasMesh = false; return; }
    const s = meta.size;
    const q = (arr) => { const n = arr.length / 3; const out = new Float32Array(n * 3); for (let i = 0; i < n; i++) { out[i * 3] = (arr[i * 3] / 65535 - 0.5) * s[0]; out[i * 3 + 1] = (arr[i * 3 + 1] / 65535 - 0.5) * s[1]; out[i * 3 + 2] = (arr[i * 3 + 2] / 65535 - 0.5) * s[2]; } return out; };
    if (fr.mesh && fr.mesh.idx.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(q(fr.mesh.pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(fr.mesh.nor).map((v) => v / 127), 3)); { const P3 = g.attributes.position.array; const uv = new Float32Array(P3.length / 3 * 2); for (let i = 0; i < uv.length / 2; i++) { uv[i * 2] = P3[i * 3] + 0.5 * P3[i * 3 + 1]; uv[i * 2 + 1] = P3[i * 3 + 2] + 0.5 * P3[i * 3 + 1]; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }   // planar UVs (1 tile per metre) for textured Surface materials
      // the triangles: this call used to sit inside the comment above, so the surface drew as loose triangle soup
      g.setIndex(new THREE.BufferAttribute(fr.mesh.idx, 1));
      g.computeBoundingSphere(); g.computeBoundingBox(); this.mesh.geometry.dispose(); this.mesh.geometry = g; this.hasMesh = true;
    } else { this.mesh.geometry.setDrawRange(0, 0); this.hasMesh = false; }
    if (fr.parts?.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(q(fr.parts), 3)); g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(fr.parts.length / 3), 1)); this.points.geometry.dispose(); this.points.geometry = g; }
    else this.points.geometry.setDrawRange(0, 0);
    if (fr.sec?.pos?.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(q(fr.sec.pos), 3)); g.setAttribute('kind', new THREE.BufferAttribute(Float32Array.from(fr.sec.type, (t) => t + 1), 1)); this.sec.geometry.dispose(); this.sec.geometry = g; this.sec.visible = true; }
    else { this.sec.geometry.setDrawRange(0, 0); this.sec.visible = false; }
    this.vis(); this.updateCaustics();
  }
  // the ripples drift with the liquid's time; true when they moved (the viewport redraws)
  tick(t) { if (!this.hasMesh || this.material.normalMap !== RIPPLES || !RIPPLES) return false; const o = RIPPLES.offset; const x = t * 0.045, y = -t * 0.03; if (o.x === x && o.y === y) return false; o.set(x, y); return true; }
  // a spotlight above the liquid projecting a moving caustics pattern (Material shading only)
  updateCaustics(t = 0) {
    if (!this.caustics || !this.hasMesh) { if (this.cLight) this.cLight.visible = false; return; }
    if (!this.cLight) {
      CAUSTICS ||= causticsTexture();
      const L = new THREE.SpotLight(0xd8f2ff, 6, 0, Math.PI / 5, 0.6, 0); L.map = CAUSTICS; L.castShadow = true; L.shadow.mapSize.set(512, 512); L.userData.helper = false; L.userData.caustics = true; L.name = 'liquid caustics';
      L.target.userData.caustics = true; this.group.add(L, L.target); this.cLight = L;
    }
    const bb = this.mesh.geometry.boundingBox; if (!bb) return;
    const c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    this.cLight.position.set(c.x, bb.max.y + Math.max(sz.x, sz.z) * 1.2 + 0.5, c.z); this.cLight.target.position.set(c.x, bb.min.y, c.z);
    this.cLight.angle = Math.min(1.3, Math.atan2(Math.max(sz.x, sz.z) * 0.75, this.cLight.position.y - bb.min.y)); this.cLight.visible = true;
    CAUSTICS.offset.set(Math.sin(t * 0.7) * 0.1 + t * 0.03, Math.cos(t * 0.5) * 0.1 - t * 0.02); CAUSTICS.rotation = t * 0.05;
  }
  dispose() { this.mesh.geometry.dispose(); this.points.geometry.dispose(); this.sec.geometry.dispose(); this.material.dispose(); this.ptMat.dispose(); this.secMat.dispose(); this.cLight?.dispose?.(); }
}

// gizmos: the domain box, the inflow (shape + flow arrow), the outflow
export function domainGlyph(p, col = 0x3fa9f5) {
  const g = new THREE.Group(); const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...p.size)), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.8 }));
  box.userData.glyph = true; g.add(box); g.userData.glyph = true; return g;
}
function shapeLines(p, col, dash) {
  let geo;
  if (p.shape === 'sphere') geo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(p.radius, 1));
  else if (p.shape === 'cylinder') geo = new THREE.EdgesGeometry(new THREE.CylinderGeometry(p.radius, p.radius, p.height, 20, 1), 30);
  else geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(...p.size));
  const m = dash ? new THREE.LineDashedMaterial({ color: col, dashSize: 0.04, gapSize: 0.03 }) : new THREE.LineBasicMaterial({ color: col });
  const l = new THREE.LineSegments(geo, m); if (dash) l.computeLineDistances(); l.userData.glyph = true; return l;
}
export function inflowGlyph(p) {
  const g = new THREE.Group(); g.userData.glyph = true; const col = p.mode === 'fill' ? 0x6fd3ff : 0x3fa9f5;
  g.add(shapeLines(p, col, p.mode === 'fill'));
  if (p.mode !== 'fill') {   // flow direction: local -Y, length grows with speed
    const len = 0.25 + Math.min(1.5, (p.speed || 0) * 0.15); const a = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 0), len, col, 0.08, 0.05);
    a.traverse((o) => (o.userData.glyph = true)); g.add(a);
  }
  return g;
}
export function outflowGlyph(p) { const g = new THREE.Group(); g.userData.glyph = true; g.add(shapeLines(p, 0xff7a59, true)); return g; }
