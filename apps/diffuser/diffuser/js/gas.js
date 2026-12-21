// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// GasVolume3D: smoke and fire simulated on a grid (gassolver.js, run in a Worker), cached frame by
// frame so the timeline can scrub it, baked into the project, drawn by ray marching a 3D texture.
import * as THREE from 'three';
import { gridDims } from './gassolver.js';

const F = (k, label, type, o = {}) => ({ k, label, type, ...o });
export const GAS_PRESETS = {
  campfire: { label: 'Campfire', mode: 'fire', size: [1.6, 2.8, 1.6], resolution: 44, source: { shape: 'sphere', radius: 0.32, offset: [0, -1.2, 0], density: 1, temperature: 1.6, velocity: [0, 1.5, 0], noise: 0.85 }, buoyancy: 1.6, weight: 0.03, vorticity: 0.9, turbulence: 1.6, turbulence_scale: 0.3, dissipation: 0.3, cooling: 0.9, burn_smoke: 1.1, smoke_color: '#6a6662', smoke_density: 8, fire_intensity: 6, fire_color: '#ff7a1a' },
  smoke: { label: 'Smoke plume', mode: 'smoke', size: [2, 3.2, 2], resolution: 40, source: { shape: 'sphere', radius: 0.35, offset: [0, -1.25, 0], density: 1.4, temperature: 0.35, velocity: [0, 1, 0], noise: 0.5 }, buoyancy: 0.9, weight: 0.05, vorticity: 0.5, turbulence: 0.8, turbulence_scale: 0.5, dissipation: 0.12, cooling: 0.5, burn_smoke: 0, smoke_color: '#b4b4b8', smoke_density: 5, fire_intensity: 0, fire_color: '#ff7a1a' },
  explosion: { label: 'Explosion', mode: 'fire', size: [3.2, 3.2, 3.2], resolution: 44, emit_duration: 0.25, source: { shape: 'sphere', radius: 0.55, offset: [0, -0.9, 0], density: 6, temperature: 4, velocity: [0, 3, 0], noise: 0.4 }, buoyancy: 1.4, weight: 0.08, vorticity: 1.2, turbulence: 1.5, turbulence_scale: 0.5, dissipation: 0.25, cooling: 1.4, burn_smoke: 1.2, smoke_color: '#2e2b29', smoke_density: 5, fire_intensity: 9, fire_color: '#ff6a10' },
  steam: { label: 'Steam', mode: 'smoke', size: [1.4, 2.4, 1.4], resolution: 36, source: { shape: 'box', radius: 0.3, size: [0.35, 0.08, 0.35], offset: [0, -1.05, 0], density: 1.2, temperature: 0.4, velocity: [0, 0.6, 0], noise: 0.6 }, buoyancy: 0.7, weight: 0, vorticity: 0.3, turbulence: 0.8, turbulence_scale: 0.3, dissipation: 0.9, cooling: 0.6, burn_smoke: 0, smoke_color: '#eef2f6', smoke_density: 4, fire_intensity: 0, fire_color: '#ff7a1a' },
  torch: { label: 'Torch flame', mode: 'fire', size: [0.8, 1.6, 0.8], resolution: 36, source: { shape: 'sphere', radius: 0.12, offset: [0, -0.62, 0], density: 0.5, temperature: 1.4, velocity: [0, 1, 0], noise: 0.6 }, buoyancy: 1.6, weight: 0, vorticity: 0.6, turbulence: 1.0, turbulence_scale: 0.18, dissipation: 0.8, cooling: 3, burn_smoke: 0.2, smoke_color: '#2a2826', smoke_density: 3, fire_intensity: 8, fire_color: '#ff8a2a' },
};
export const GAS_PRESET_LIST = Object.entries(GAS_PRESETS).map(([k, v]) => [k, v.label]);
export function defaultGasProps(preset = 'campfire') {
  const p = JSON.parse(JSON.stringify(GAS_PRESETS[preset] || GAS_PRESETS.campfire)); delete p.label;
  return { emitting: true, emit_duration: 0, time_scale: 1, quality: 'normal', wind: [0, 0, 0], shadow: 0.8, ...p, preset };
}
export const GAS_SECTIONS = [
  ['Domain', 'gas-domain', [
    F('mode', 'Kind', 'select', { options: [['fire', 'Fire (heat that burns into smoke)'], ['smoke', 'Smoke']] }),
    F('size', 'Box size', 'vec3', { tip: 'The simulation happens inside this box (drawn in the viewport). Smoke that leaves the top or sides disappears.' }),
    F('resolution', 'Resolution', 'int', { min: 12, max: 160, step: 2, tip: 'Cells along the longest side. More = finer detail, slower: 40 previews live, 80-120 for final bakes.' }),
    F('time_scale', 'Time scale', 'float', { min: 0.05, max: 4, step: 0.05, tip: 'Slow motion below 1.' }),
    F('quality', 'Pressure solve', 'select', { options: [['normal', 'Normal'], ['high', 'High (rounder swirls, slower)']], adv: true })]],
  ['Source', 'gas-source', [
    F('emitting', 'Emitting', 'bool', { key: 'gas:emitting' }),
    F('emit_duration', 'Emit for (s)', 'float', { min: 0, step: 0.05, tip: '0 = keeps emitting. A short time makes a puff or an explosion.' }),
    F('source.shape', 'Shape', 'select', { options: [['sphere', 'Sphere'], ['box', 'Box']] }),
    F('source.radius', 'Radius', 'float', { min: 0.02, step: 0.02, show: (p) => p.source.shape !== 'box' }),
    F('source.size', 'Half size', 'vec3', { show: (p) => p.source.shape === 'box' }),
    F('source.offset', 'Position in box', 'vec3', { tip: 'Where the source sits, from the centre of the box.' }),
    F('source.density', 'Smoke amount', 'float', { min: 0, step: 0.05 }),
    F('source.temperature', 'Heat', 'float', { min: 0, step: 0.05, tip: 'Hot gas rises and, for fire, glows.' }),
    F('source.velocity', 'Push', 'vec3', { tip: 'Speed the gas leaves the source with (metres per second).' }),
    F('source.noise', 'Flicker', 'float', { min: 0, max: 1, step: 0.05, tip: 'How unevenly the source emits: makes flames lick.' })]],
  ['Forces', 'gas-forces', [
    F('buoyancy', 'Buoyancy', 'float', { min: 0, step: 0.05, tip: 'How strongly heat rises.' }),
    F('weight', 'Smoke weight', 'float', { min: 0, step: 0.01, tip: 'How much thick smoke sinks.' }),
    F('vorticity', 'Swirl', 'float', { min: 0, step: 0.05, tip: 'Keeps small curls alive (vorticity confinement).' }),
    F('turbulence', 'Turbulence', 'float', { min: 0, step: 0.05 }), F('turbulence_scale', 'Turbulence size', 'float', { min: 0.02, step: 0.02 }),
    F('wind', 'Wind', 'vec3', { tip: 'A steady push, in metres per second squared.' })]],
  ['Fade', 'gas-fade', [
    F('dissipation', 'Smoke fades', 'float', { min: 0, step: 0.02, tip: 'How fast smoke thins out, per second.' }),
    F('cooling', 'Cooling', 'float', { min: 0, step: 0.05, tip: 'How fast heat goes away: short flames cool fast.' }),
    F('burn_smoke', 'Fire makes smoke', 'float', { min: 0, step: 0.05, show: (p) => p.mode === 'fire' })]],
  ['Look', 'gas-look', [
    F('smoke_color', 'Smoke colour', 'color'), F('smoke_density', 'Smoke thickness', 'float', { min: 0, step: 0.1 }),
    F('fire_color', 'Flame colour', 'color', { show: (p) => p.mode === 'fire' }), F('fire_intensity', 'Flame brightness', 'float', { min: 0, step: 0.1, show: (p) => p.mode === 'fire', tip: 'Above about 1 the flame glows (World › Glow).' }),
    F('shadow', 'Self-shadow', 'float', { min: 0, max: 1, step: 0.05, tip: 'How much the smoke shades itself from the sun.' })]],
];
// what changes the simulation (anything else only changes how it looks)
export const simKey = (p) => JSON.stringify([p.mode, p.size, p.resolution, p.time_scale, p.quality, p.emit_duration, p.source, p.buoyancy, p.weight, p.vorticity, p.turbulence, p.turbulence_scale, p.wind, p.dissipation, p.cooling, p.burn_smoke]);

// ---------- frame cache (live, from the Worker, or baked) ----------
export class GasCache {
  constructor() { this.frames = []; this.key = ''; this.worker = null; this.job = 0; this.total = 0; this.done = false; this.baked = false; this.listeners = new Set(); }
  dims() { return this.meta; }
  // (re)start the simulation for fps * frames; colliders and the per-frame emitting values come from the scene
  run(props, { fps, frames, colliders, emit, key }) {
    if (key === this.key) return;
    this.stop(); this.key = key; this.frames = []; this.total = frames; this.done = false; this.baked = false;
    this.meta = { ...gridDims(props), fps };
    if (!this.worker) {
      this.worker = new Worker(new URL('./gasworker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const m = e.data; if (m.job !== this.job) return;
        if (m.type === 'frame') { this.frames[m.i] = { data: m.data, dmax: m.dmax, tmax: m.tmax }; this.listeners.forEach((f) => f(m.i)); }
        else if (m.type === 'done') { this.done = true; this.listeners.forEach((f) => f(-1)); }
      };
    }
    this.worker.postMessage({ type: 'run', job: ++this.job, props: JSON.parse(JSON.stringify(props)), fps, frames, colliders, emit });
  }
  stop() { this.job++; this.worker?.postMessage({ type: 'stop' }); }
  setBaked(meta, frames, key) { this.stop(); this.key = key; this.meta = meta; this.frames = frames; this.total = frames.length; this.done = true; this.baked = true; }
  dispose() { this.worker?.terminate(); this.worker = null; }
  progress() { return this.total ? this.frames.filter(Boolean).length / this.total : 0; }
  frameAt(i) { // the newest ready frame at or before i
    for (let k = Math.min(i, this.frames.length - 1); k >= 0; k--) if (this.frames[k]) return { f: this.frames[k], i: k };
    return null;
  }
}

// bake blob: [u32 json length][json][frames: N*2 bytes each], deflated
export async function packGas(meta, frames, key) {
  const N = meta.nx * meta.ny * meta.nz;
  const head = new TextEncoder().encode(JSON.stringify({ ...meta, key, count: frames.length, dmax: frames.map((f) => f.dmax), tmax: frames.map((f) => f.tmax) }));
  const raw = new Uint8Array(4 + head.length + frames.length * N * 2);
  new DataView(raw.buffer).setUint32(0, head.length, true); raw.set(head, 4);
  frames.forEach((f, i) => raw.set(f.data, 4 + head.length + i * N * 2));
  return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
}
export async function unpackGas(u8) {
  const raw = new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const hl = new DataView(raw.buffer).getUint32(0, true); const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + hl)));
  const N = head.nx * head.ny * head.nz; const frames = [];
  for (let i = 0; i < head.count; i++) frames.push({ data: raw.slice(4 + hl + i * N * 2, 4 + hl + (i + 1) * N * 2), dmax: head.dmax[i], tmax: head.tmax[i] });
  return { meta: { nx: head.nx, ny: head.ny, nz: head.nz, h: head.h, fps: head.fps }, frames, key: head.key };
}

// ---------- drawing: ray marching through a 3D texture ----------
const VS = `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FS = `precision highp sampler3D;
uniform sampler3D vol; uniform vec3 camLocal; uniform vec3 boxSize; uniform float dmax, tmax, densityScale, fireIntensity, shadowAmt, steps;
uniform vec3 smokeColor, fireColor, lightDir, lightColor, ambient; uniform float jitterSeed;
varying vec3 vPos;
vec2 hitBox(vec3 ro, vec3 rd){ vec3 inv = 1.0 / rd; vec3 t0 = (-0.5 - ro) * inv, t1 = (0.5 - ro) * inv; vec3 mn = min(t0, t1), mx = max(t0, t1); return vec2(max(max(mn.x, mn.y), mn.z), min(min(mx.x, mx.y), mx.z)); }
vec3 flame(float t){ // black body-ish ramp tinted by the flame colour
  vec3 c = mix(vec3(0.0), fireColor * 0.6, smoothstep(0.0, 0.35, t));
  c = mix(c, fireColor, smoothstep(0.3, 0.6, t)); c = mix(c, vec3(1.0, 0.85, 0.55), smoothstep(0.6, 1.0, t)); return c; }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + jitterSeed) * 43758.5453); }
void main(){
  vec3 ro = camLocal, rd = normalize(vPos - camLocal);
  vec2 tb = hitBox(ro, rd); tb.x = max(tb.x, 0.0); if (tb.y <= tb.x) discard;
  float len = tb.y - tb.x; float n = min(steps, 160.0); float dt = len / n;
  float wlen = length(rd * boxSize) * dt;   // metres per step
  vec3 p = ro + rd * (tb.x + dt * hash(gl_FragCoord.xy));
  vec3 col = vec3(0.0); float T = 1.0;
  vec3 ld = normalize(lightDir / boxSize);   // light direction in box units
  for (int i = 0; i < 160; i++) {
    if (float(i) >= n) break;
    vec2 s = texture(vol, p + 0.5).rg; float d = s.r * dmax * densityScale; float heat = s.g * tmax;
    if (d > 0.002 || heat > 0.01) {
      float a = 1.0 - exp(-d * wlen);
      float sh = 1.0;
      if (shadowAmt > 0.0 && d > 0.01) { float acc = 0.0; for (int j = 1; j <= 4; j++) acc += texture(vol, p + 0.5 + ld * 0.06 * float(j)).r; sh = exp(-acc * dmax * densityScale * 0.06 * length(ld * boxSize) * 4.0 * shadowAmt); }
      vec3 lit = smokeColor * (ambient + lightColor * sh);
      vec3 emit = fireIntensity > 0.0 ? flame(clamp(heat, 0.0, 1.0)) * fireIntensity * smoothstep(0.05, 0.4, heat) : vec3(0.0);
      col += T * (lit * a + emit * (1.0 - exp(-max(d, 0.6) * wlen * 1.5)));
      T *= 1.0 - a;
      if (T < 0.01) break;
    }
    p += rd * dt;
  }
  gl_FragColor = vec4(col, 1.0 - T);
}`;
export class VolumeView {
  constructor() {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, side: THREE.BackSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: { vol: { value: null }, camLocal: { value: new THREE.Vector3() }, boxSize: { value: new THREE.Vector3(1, 1, 1) }, dmax: { value: 1 }, tmax: { value: 1 }, densityScale: { value: 4 }, fireIntensity: { value: 0 }, shadowAmt: { value: 0.8 }, steps: { value: 96 },
        smokeColor: { value: new THREE.Color() }, fireColor: { value: new THREE.Color() }, lightDir: { value: new THREE.Vector3(0.3, 1, 0.2) }, lightColor: { value: new THREE.Color(1, 1, 1) }, ambient: { value: new THREE.Color(0.4, 0.4, 0.4) }, jitterSeed: { value: 0 } },
    });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.name = '__volume'; this.mesh.userData.volume = true;   // not traced as geometry, hidden from AO/SSR
    this.group = new THREE.Group(); this.group.add(this.mesh); this.kind = 'quad';   // composited like particle sprites in traced pictures
    const inv = new THREE.Matrix4(), cp = new THREE.Vector3();
    this.mesh.onBeforeRender = (r, sc, cam) => { inv.copy(this.mesh.matrixWorld).invert(); this.mat.uniforms.camLocal.value.copy(cp.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(inv)); };
    this.tex = null; this.shownKey = '';
  }
  setLook(p, light, ambient) {
    const U = this.mat.uniforms; this.mesh.scale.fromArray(p.size); U.boxSize.value.fromArray(p.size);
    U.smokeColor.value.set(p.smoke_color || '#999999').convertSRGBToLinear(); U.fireColor.value.set(p.fire_color || '#ff7a1a').convertSRGBToLinear();
    U.densityScale.value = p.smoke_density ?? 4; U.fireIntensity.value = p.mode === 'fire' ? (p.fire_intensity ?? 6) : 0; U.shadowAmt.value = p.shadow ?? 0.8;
    if (light) { U.lightDir.value.copy(light.dir); U.lightColor.value.copy(light.color); }
    if (ambient) U.ambient.value.copy(ambient);
  }
  // meta: grid dims; frame: {data, dmax, tmax}
  setFrame(meta, frame, key) {
    if (!frame) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    if (this.shownKey === key) return; this.shownKey = key;
    const { nx, ny, nz } = meta;
    if (!this.tex || this.tex.image.width !== nx || this.tex.image.height !== ny || this.tex.image.depth !== nz) {
      this.tex?.dispose();
      this.tex = new THREE.Data3DTexture(frame.data, nx, ny, nz); this.tex.format = THREE.RGFormat; this.tex.type = THREE.UnsignedByteType;
      this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.unpackAlignment = 1; this.mat.uniforms.vol.value = this.tex;
    } else this.tex.image.data = frame.data;
    this.tex.needsUpdate = true;
    this.mat.uniforms.dmax.value = frame.dmax; this.mat.uniforms.tmax.value = frame.tmax;
  }
  dispose() { this.tex?.dispose(); this.mat.dispose(); this.mesh.geometry.dispose(); }
}
// the box outline and source shown when the node is selected
export function gasGlyph(p, col = 0xff9f43) {
  const g = new THREE.Group();
  const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...p.size)), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.55 }));
  g.add(box);
  const s = p.source || {}; const sg = s.shape === 'box' ? new THREE.BoxGeometry(...(s.size || [0.3, 0.3, 0.3]).map((x) => x * 2)) : new THREE.IcosahedronGeometry(s.radius ?? 0.3, 1);
  const src = new THREE.LineSegments(new THREE.EdgesGeometry(sg), new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.8 }));
  src.position.fromArray(s.offset || [0, 0, 0]); g.add(src);
  return g;
}
