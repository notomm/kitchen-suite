// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Diffuser's render engine: a GPU path tracer (three-gpu-pathtracer: BVH ray tracing, multiple
// importance sampling, PBR with transmission, emission, depth of field) with Intel Open Image
// Denoise (OIDN, the AI denoiser Blender uses) running on WebGPU, and a fast GPU filter when
// WebGPU is missing. The same engine draws the viewport's Rendered shading and renders stills.
// One Quality choice sets samples, bounces, resolution and denoising together.
import * as THREE from 'three';
import { WebGLPathTracer, PhysicalCamera, GradientEquirectTexture, } from 'three-gpu-pathtracer';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { lightmapTexture } from './lightmap.js';
import { PostFX, postActive, previewWorld } from './post.js';
import { ScreenFX, screenActive } from './screenfx.js';
import { hdriSettings, hdriNow } from './hdri.js';
import { cloudPanorama, clouds as cloudCfg, ORTHO_SKY_TAN } from './clouds.js';
import { traceStrands, TRACE_ONLY } from './fur.js';
import { P, node, nodes } from './doc.js';
import { PL } from './player.js';
import { bus, S, SET, setSetting } from './state.js';

// ---------- quality presets ----------
// viewport: how the Rendered shading trades speed for accuracy
export const VIEWPORT_Q = {
  fast: { label: 'Fast', scale: 0.5, bounces: 4, transmissive: 4, denoiseAt: [2, 4, 8, 16, 24], maxSamples: 24, lowRes: 0.15, small: true, tip: 'Half resolution, 4 bounces, denoised from the 2nd sample. Smooth while you work.' },
  balanced: { label: 'Balanced', scale: 0.75, bounces: 5, transmissive: 5, denoiseAt: [3, 8, 16, 32, 64, 128, 192], maxSamples: 192, lowRes: 0.2, small: true, tip: 'A clean picture in about a second, then it keeps refining up to 192 samples.' },
  accurate: { label: 'Accurate', scale: 1, bounces: 8, transmissive: 8, denoiseAt: [8, 32, 128, 512, 2048, 4096], maxSamples: 4096, lowRes: 0.25, small: false, tip: 'Full resolution and 8 bounces; keeps refining until you change something.' },
};
// Custom: the user's own viewport numbers, kept in the program's settings (the same for every project)
export const VIEWPORT_CUSTOM_DEFAULTS = { scale: 0.75, bounces: 6, transmissive: 6, maxSamples: 512, firstDenoise: 4, lowRes: 0.2 };
export const viewportCustom = () => ({ ...VIEWPORT_CUSTOM_DEFAULTS, ...(SET.viewport_custom || {}) });
Object.defineProperty(VIEWPORT_Q, 'custom', { enumerable: true, get() {
  const c = viewportCustom(); const at = []; if (c.firstDenoise > 0) for (let s = c.firstDenoise; s <= c.maxSamples; s *= 4) at.push(s);
  return { label: 'Custom', scale: c.scale, bounces: c.bounces, transmissive: c.transmissive, denoiseAt: at, maxSamples: c.maxSamples, lowRes: c.lowRes, small: c.scale < 1, tip: 'Your own settings, below. Diffuser keeps them for every project.' };
} });
// final renders: one choice sets everything (custom = your own numbers)
export const RENDER_Q = {
  draft: { label: 'Draft', samples: 32, bounces: 4, transmissive: 4, denoise: 'ai', small: true, tip: 'A quick look: seconds.' },
  preview: { label: 'Preview', samples: 128, bounces: 5, transmissive: 6, denoise: 'ai', small: false, tip: 'Good for sharing work in progress.' },
  final: { label: 'Final', samples: 512, bounces: 8, transmissive: 8, denoise: 'ai', small: false, tip: 'Clean, accurate light. For the finished picture or video frame.' },
  max: { label: 'Maximum', samples: 2048, bounces: 12, transmissive: 12, denoise: 'ai', small: false, tip: 'Glass, caustics and deep reflections. Slow.' },
  custom: { label: 'Custom', tip: 'Your own samples, bounces and denoiser below.' },
};
export function renderSettings() {
  const r = P.doc.render; const q = RENDER_Q[r.quality];
  return r.quality === 'custom' || !q ? { samples: r.samples, bounces: r.bounces, transmissive: r.transmissive, denoise: r.denoise, small: false } : { ...q };
}

// ---------- OIDN (WebGPU) ----------
const OIDN = { state: 'idle', nets: {} };
export const denoiserInfo = () => OIDN;
async function oidn(small) {
  const key = small ? 'small' : 'large';
  if (OIDN.nets[key]) return OIDN.nets[key];
  if (OIDN.state === 'nogpu' || OIDN.state === 'error') return null;
  if (!navigator.gpu) { OIDN.state = 'nogpu'; return null; }
  if (!OIDN.adapterChecked) { OIDN.adapterChecked = true; try { if (!(await navigator.gpu.requestAdapter())) { OIDN.state = 'nogpu'; return null; } } catch { OIDN.state = 'nogpu'; return null; } }
  try {
    const { initUNetFromURL } = await import('oidn-web');
    const net = await initUNetFromURL(`vendor/oidn-web/weights/${small ? 'rt_hdr_alb_nrm_small' : 'rt_hdr_alb_nrm'}.tza`, undefined, { aux: true, hdr: true });
    OIDN.nets[key] = net; OIDN.state = 'ready'; return net;
  } catch (e) { console.warn('OIDN', e); OIDN.state = 'error'; OIDN.error = e.message; return null; }
}
// One NaN or infinite pixel (a bad path-tracing sample, often in glass or liquid) poisons the network around it: OIDN
// then returned a whole black rectangle (its tile). Bad pixels are replaced by their neighbours first, and any pixel
// that still comes back bad gets the noisy colour.
function cleanHDR(c, w, h) {
  const ok = (i) => Number.isFinite(c[i]) && Number.isFinite(c[i + 1]) && Number.isFinite(c[i + 2]);
  let bad = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (ok(i)) { for (let k = 0; k < 3; k++) c[i + k] = Math.min(65504, Math.max(0, c[i + k])); continue; }
    bad++; let n = 0; const s = [0, 0, 0];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = (Y * w + X) * 4; if (!ok(j)) continue; for (let k = 0; k < 3; k++) s[k] += Math.max(0, c[j + k]); n++; }
    for (let k = 0; k < 3; k++) c[i + k] = n ? Math.min(65504, s[k] / n) : 0; if (!Number.isFinite(c[i + 3])) c[i + 3] = 1;
  }
  return bad;
}
function runOidn(net, color, albedo, normal, w, h) {
  cleanHDR(color, w, h);
  return new Promise((res, rej) => {
    try {
      const abort = net.tileExecute({ color: { data: color, width: w, height: h }, albedo: { data: albedo, width: w, height: h }, normal: { data: normal, width: w, height: h },
        done: (out) => { const o = out.data || out; for (let i = 0; i < o.length; i += 4) if (!(Number.isFinite(o[i]) && Number.isFinite(o[i + 1]) && Number.isFinite(o[i + 2]))) { o[i] = color[i]; o[i + 1] = color[i + 1]; o[i + 2] = color[i + 2]; } res(o); }, error: rej });
      runOidn.abort = abort;
    } catch (e) { rej(e); }
  });
}

// ---------- the path tracing scene: a clean copy of what the viewport shows ----------
const standardFrom = (m) => {
  if (!m) return new THREE.MeshStandardMaterial({ color: 0xcccccc });
  if (m.isMeshStandardMaterial) return m;
  if (m.isMeshBasicMaterial) return new THREE.MeshStandardMaterial({ color: 0x000000, emissive: m.color, emissiveIntensity: 1, emissiveMap: m.map, map: m.map, transparent: m.transparent, alphaTest: m.alphaTest });
  // Godot shaders can't run inside the path tracer: use their main texture, or a neutral grey
  // only plain 2D pictures: a 3D/array texture (gas volumes) or a render target here would be sampled
  // as whatever 2D texture sits on that unit, often the path tracer's own picture (faces "projecting" the view)
  const tex = Object.values(m.uniforms || {}).map((u) => u.value).find((v) => v && v.isTexture && !v.isData3DTexture && !v.isDataArrayTexture && !v.isRenderTargetTexture && !v.isCubeTexture && v.image && v.image.width > 4);
  return new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex || null, roughness: 0.8, emissive: tex ? 0xffffff : 0x000000, emissiveMap: tex || null, emissiveIntensity: tex ? 0.35 : 0 });
};
// Glow that never turns into squares: three's bloom spreads a single very bright pixel (a path-tracing
// firefly on a shiny metal like kintsugi gold, the low-res preview's blocks, or a NaN) through its 1/32
// mip, which is upscaled bilinearly into visible squares. This high-pass drops NaN/Inf, damps a pixel far
// brighter than its neighbours to their level, and caps what feeds the glow. The picture itself is unchanged.
const SAFE_HIGHPASS = `uniform sampler2D tDiffuse; uniform vec3 defaultColor; uniform float defaultOpacity; uniform float luminosityThreshold; uniform float smoothWidth; varying vec2 vUv;
vec3 clean(vec3 c){ return (any(isnan(c)) || any(isinf(c)) || c.r != c.r || c.g != c.g || c.b != c.b) ? vec3(0.0) : max(c, vec3(0.0)); }
float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main(){
  vec2 px = 1.0 / vec2(textureSize(tDiffuse, 0));
  vec4 texel = texture2D(tDiffuse, vUv); vec3 c = clean(texel.rgb);
  float n = 0.0;
  n = max(n, lum(clean(texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb))); n = max(n, lum(clean(texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb)));
  n = max(n, lum(clean(texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb))); n = max(n, lum(clean(texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb)));
  float l = lum(c); float cap = min(32.0, max(n * 4.0, luminosityThreshold + 1.0));
  if (l > cap) { c *= cap / l; l = cap; }
  // only the energy above the threshold glows (like Godot's HDR threshold), and that excess is compressed
  // (e / (1 + e/4), at most 4): a brightly lit white wall glows a little, not like a lamp. A soft edge at the
  // threshold keeps the glow from switching on in steps.
  float e = max(l - luminosityThreshold, 0.0); e = e / (1.0 + e * 0.25);
  float a = clamp(e / max(l, 1e-4), 0.0, 1.0) * smoothstep(0.0, max(smoothWidth, 0.01), l - luminosityThreshold);
  gl_FragColor = mix(vec4(defaultColor.rgb, defaultOpacity), vec4(c, texel.a), a);
}`;
// the glow's small mips are read with a cubic B-spline (4 bilinear taps) instead of plain bilinear:
// bilinear upscaling of a 1/32-size picture draws a bright spot as a square/diamond (the "square bloom")
const BLOOM_TAP = `vec4 bloomTap(sampler2D t, vec2 uv){
  vec2 sz = vec2(textureSize(t, 0)); vec2 st = uv * sz - 0.5; vec2 i = floor(st); vec2 f = st - i;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3; vec2 h0 = (i - 0.5 + w1 / g0) / sz, h1 = (i + 1.5 + w3 / g1) / sz;
  return g0.y * (g0.x * texture2D(t, vec2(h0.x, h0.y)) + g1.x * texture2D(t, vec2(h1.x, h0.y))) + g1.y * (g0.x * texture2D(t, vec2(h0.x, h1.y)) + g1.x * texture2D(t, vec2(h1.x, h1.y)));
}
`;
export function safeBloom(pass) {
  const m = pass?.materialHighPassFilter; if (!m || m.userData.safe) return pass;
  m.fragmentShader = SAFE_HIGHPASS; m.userData.safe = true; m.needsUpdate = true;
  const c = pass.compositeMaterial;
  if (c && /float lerpBloomFactor/.test(c.fragmentShader)) {
    c.fragmentShader = c.fragmentShader.replace(/float lerpBloomFactor/, BLOOM_TAP + 'float lerpBloomFactor').replace(/texture2D\(\s*(blurTexture\d)\s*,\s*vUv\s*\)/g, 'bloomTap($1, vUv)');
    c.needsUpdate = true;
  }
  // three's blur cuts its Gaussian at one sigma (KERNEL_RADIUS taps, sigma = KERNEL_RADIUS), which is
  // almost a box filter, and a separable box blur glows in squares. Twice the taps with sigma 0.6 × the
  // old radius: about the same spread, smooth to 3.3 sigma, so the glow is round.
  for (const b of pass.separableBlurMaterials || []) {
    const kr = +b.defines?.KERNEL_RADIUS; if (!kr || b.userData.round) continue;
    const n = kr * 2, sig = kr * 0.6; const co = []; for (let i = 0; i < n; i++) co.push(0.39894 * Math.exp(-0.5 * i * i / (sig * sig)) / sig);
    b.defines.KERNEL_RADIUS = n; b.uniforms.gaussianCoefficients.value = co; b.userData.round = true; b.needsUpdate = true;
  }
  return pass;
}
// meshes from the viewport scene (no helpers, no pick boxes, no particle sprites), lights, environment
// opts.final: a render, not the viewport: nodes that are not rendered are left out, and fur gets more strands
// opts.sims === false leaves out what simulations move every frame (liquid surfaces, mesh particles): the
// viewport's Rendered shading draws those over the traced picture while they play (ViewportTracer.compositeSims)
export function buildTraceScene(vp, opts = {}) { return opts.final && vp.withoutUnrendered ? vp.withoutUnrendered(() => traceSceneOf(vp, opts)) : traceSceneOf(vp, opts); }
function traceSceneOf(vp, opts) {
  const sims = opts.sims !== false;
  const sc = new THREE.Scene();
  const root = vp.scene;
  root.updateMatrixWorld(true);
  const scattered = [];
  root.traverseVisible((o) => {
    // gas volumes are ray-marched and composited on top (compositeParticles), never traced as a box
    if (o.userData.helper || o.userData.pick || o.userData.glyph || o.userData.caustics || o.userData.volume || o.userData.sky || o.userData.fur) return;
    if (!sims && (o.parent?.name === '__liquid' || o.name === '__blobs' || o.name === '__soft')) return;
    if (o.isMesh && !o.userData.particleMesh && !o.isLine && o.parent && !isHelper(o)) {
      if (o.material && !Array.isArray(o.material) && o.material.visible === false) return;
      if (o.isInstancedMesh) { if (o.userData.scatter) scattered.push(o); else expandInstanced(o, sc); return; }
      const mats = Array.isArray(o.material) ? o.material.map((m) => standardFrom(m.userData?.stdFor || m)) : standardFrom(o.userData.orig || o.material);
      const c = new THREE.Mesh(rgbaColors(o.geometry), mats); c.userData.src = o; c.matrixAutoUpdate = false; c.matrix.copy(o.matrixWorld); c.matrixWorld.copy(o.matrixWorld);
      if (o.isSkinnedMesh || o.morphTargetInfluences) { // posed meshes: bake the current pose
        const g = c.geometry === o.geometry ? o.geometry.clone() : c.geometry; const pos = g.attributes.position; const v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) { o.getVertexPosition(i, v); pos.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); c.geometry = g;
      }
      sc.add(c);
    } else if ((o.isDirectionalLight || o.isPointLight || o.isSpotLight || o.isRectAreaLight) && o.visible) {
      const L = o.clone(); L.matrixAutoUpdate = false; L.matrix.copy(o.matrixWorld); L.matrixWorld.copy(o.matrixWorld);
      if (o.target) { const t = new THREE.Object3D(); t.userData.lightTarget = true; t.position.setFromMatrixPosition(o.target.matrixWorld); t.updateMatrixWorld(); L.target = t; sc.add(t); }
      L.intensity = o.isDirectionalLight ? o.intensity * 1.1 : o.isRectAreaLight ? o.intensity : o.intensity * 4; sc.add(L);   // area lights: the path tracer samples the rectangle itself
    }
  });
  if (scattered.length) traceScatter(scattered, sc, opts.final ? 5e6 : 1.5e6, (opts.camera || vp.camera()).getWorldPosition(new THREE.Vector3()));
  // mesh particles (spheres, cubes) are real geometry; sprites are composited on top
  if (sims) for (const fx of vp.fxViews()) if (fx.kind === 'mesh' && fx.mesh?.visible !== false && fx.group.visible) expandInstanced(fx.mesh, sc, 6000);
  // fur: its layers are drawn over the picture, but mirrors, glass and shadows need something to hit: real strands that
  // the camera's own rays pass through (see newPathTracer), on a layer the rasterised guides don't draw
  const furs = vp.furViews?.() || []; const each = Math.round((opts.final ? 9000 : 3500) / Math.max(1, Math.sqrt(furs.length)));
  for (const f of furs) { const m = traceStrands(f, each); if (m) sc.add(m); }
  // World: background and ambient light from the sky or the colour
  const w = P.doc.world;
  // The background you see and the light the world gives are separate, like in Godot: the
  // background colour (or sky) is drawn behind, the ambient colour and energy light the scene.
  const env = new GradientEquirectTexture(64);
  const amb = new THREE.Color(w.ambient || '#ffffff');
  if (w.background === 'sky') { env.topColor.set(w.sky_top).lerp(amb, 0.25); env.bottomColor.set(w.sky_horizon || '#b9c6d6').multiplyScalar(0.6); env.exponent = 1.5; }
  else { env.topColor.copy(amb); env.bottomColor.copy(amb).multiplyScalar(0.55); env.exponent = 1; }
  env.update();
  sc.environment = env; sc.environmentIntensity = Math.max(0.02, (w.ambient_energy ?? 0.4) * 1.6);
  // HDRI: the picture itself lights the scene (importance-sampled by the path tracer) and shows behind
  const H = hdriSettings(); const hdr = w.background === 'hdri' ? hdriNow(H.key) : null;
  if (hdr) {
    env.dispose(); sc.environment = hdr; sc.environmentIntensity = H.energy; sc.environmentRotation.set(0, (H.rotation || 0) * Math.PI / 180, 0);
    sc.background = H.visible ? hdr : new THREE.Color(w.bg); sc.backgroundRotation.set(0, (H.rotation || 0) * Math.PI / 180, 0);
    sc.backgroundBlurriness = H.visible ? Math.max(0, Math.min(1, H.blur)) : 0; sc.backgroundIntensity = H.visible ? H.energy * (H.bg_energy ?? 1) : 1;
    return sc;
  }
  if (w.background === 'sky') { const sky = new GradientEquirectTexture(64); sky.topColor.set(w.sky_top); sky.bottomColor.set(w.sky_horizon || '#b9c6d6'); sky.exponent = 2; sky.update(); sc.background = sky; }
  else sc.background = new THREE.Color(w.bg);
  { const cp = cloudPanorama(vp.renderer, w); if (cp) sc.background = cp; }   // World ▸ Clouds: the sky with the clouds, as a panorama
  sc.backgroundIntensity = 1;
  return sc;
}
// the path tracer merges every mesh into one geometry with 4-component vertex colours (it adds them to meshes
// without): an RGB colour attribute (hair ribbons, mesh particles) made the merge throw and the Rendered view stop
function rgbaColors(g) {
  const c = g.attributes.color; if (!c || c.itemSize !== 3) return g;
  const out = g.clone(); const a = new Float32Array(c.count * 4);
  for (let i = 0; i < c.count; i++) { a[4 * i] = c.getX(i); a[4 * i + 1] = c.getY(i); a[4 * i + 2] = c.getZ(i); a[4 * i + 3] = 1; }
  out.setAttribute('color', new THREE.BufferAttribute(a, 4)); return out;
}
const isHelper = (o) => { for (let x = o; x; x = x.parent) if (x.userData.helper || x.isTransformControlsGizmo || x.type === 'TransformControlsGizmo' || x.type === 'TransformControlsPlane') return true; return false; };
// scattered plants and rocks (scatter.js) as real triangles, with their pictures. A path tracer has to hold every one in
// memory, so a very large field keeps the ones nearest to the camera
function traceScatter(meshes, sc, budget, eye) {
  let total = 0; for (const m of meshes) total += m.count * m.geometry.index.count / 3; let far = Infinity; const M = new THREE.Matrix4(), v = new THREE.Vector3();
  if (total > budget) { const D = []; for (const m of meshes) { const t = m.geometry.index.count / 3; for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, M); D.push([v.setFromMatrixPosition(M).applyMatrix4(m.matrixWorld).distanceTo(eye), t]); } } D.sort((a, b) => a[0] - b[0]); let s = 0; for (const [d, t] of D) { s += t; if (s > budget) { far = d; break; } } }
  const c = new THREE.Color(), NM = new THREE.Matrix3();
  for (const m of meshes) {
    const keep = []; for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, M); M.premultiply(m.matrixWorld); if (far === Infinity || v.setFromMatrixPosition(M).distanceTo(eye) < far) keep.push([i, M.clone()]); } if (!keep.length) continue;
    const g0 = m.geometry, P0 = g0.attributes.position, N0 = g0.attributes.normal, U0 = g0.attributes.uv, I0 = g0.index, k = P0.count, n = keep.length; const pos = new Float32Array(n * k * 3), nor = new Float32Array(n * k * 3), uv = new Float32Array(n * k * 2), col = new Float32Array(n * k * 3), idx = new Uint32Array(n * I0.count);
    keep.forEach(([i, W], q) => { NM.getNormalMatrix(W); if (m.instanceColor) m.getColorAt(i, c); else c.setRGB(1, 1, 1); for (let j = 0; j < k; j++) { const o = q * k + j; v.fromBufferAttribute(P0, j).applyMatrix4(W).toArray(pos, o * 3); v.fromBufferAttribute(N0, j).applyMatrix3(NM).normalize().toArray(nor, o * 3); uv[o * 2] = U0.getX(j); uv[o * 2 + 1] = U0.getY(j); c.toArray(col, o * 3); } for (let j = 0; j < I0.count; j++) idx[q * I0.count + j] = I0.array[j] + q * k; });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = standardFrom(m.userData.orig); const own = mat === m.userData.orig ? mat.clone() : mat; own.vertexColors = true; sc.add(new THREE.Mesh(rgbaColors(g), own));
  }
}
function expandInstanced(im, sc, cap = 6000) {
  const n = Math.min(im.count, cap); if (!n) return;
  const src = im.geometry.index ? im.geometry.toNonIndexed() : im.geometry; const P0 = src.attributes.position, N0 = src.attributes.normal; const k = P0.count;
  const pos = new Float32Array(n * k * 3), nor = new Float32Array(n * k * 3), col = new Float32Array(n * k * 3);
  const M = new THREE.Matrix4(), NM = new THREE.Matrix3(), v = new THREE.Vector3(), c = new THREE.Color();
  im.updateMatrixWorld(true);
  for (let i = 0; i < n; i++) {
    im.getMatrixAt(i, M); M.premultiply(im.matrixWorld); NM.getNormalMatrix(M); if (im.instanceColor) im.getColorAt(i, c); else c.setRGB(1, 1, 1);
    for (let j = 0; j < k; j++) { const o = (i * k + j) * 3; v.fromBufferAttribute(P0, j).applyMatrix4(M); pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z; v.fromBufferAttribute(N0, j).applyMatrix3(NM).normalize(); nor[o] = v.x; nor[o + 1] = v.y; nor[o + 2] = v.z; col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b; }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m0 = im.material; const mat = new (m0.transmission > 0 ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({ color: m0.color || 0xffffff, vertexColors: true, roughness: m0.roughness ?? 0.4, metalness: m0.metalness ?? 0, emissive: m0.emissive || 0x000000, emissiveIntensity: m0.emissiveIntensity ?? 0, ...(m0.transmission > 0 ? { transmission: m0.transmission, ior: m0.ior ?? 1.333, thickness: m0.thickness ?? 0.1 } : {}) });   // refractive particles stay glassy in traced pictures
  sc.add(new THREE.Mesh(rgbaColors(g), mat));
}

// The path tracer with Diffuser's changes to its shader:
//   - one shader for perspective and orthographic cameras. They were two, chosen by a define, so the first switch between
//     the views compiled the whole tracer again (seconds, with a black background meanwhile);
//   - in an orthographic view every ray is parallel, so the whole background was a single colour of the sky; it is seen
//     through a 50 degree lens instead, as in Material shading;
//   - rays straight from the camera pass through "matte" materials: fur strands, which are drawn over the picture by
//     their own shader and are here for reflections, refractions and shadows.
const ORTHO_RAYS = 'invProjectionMatrix[ 2 ][ 3 ] == 0.0';   // the inverse of an orthographic projection keeps w = 1
const TRACER_PATCH = [
  ['sampleBackground( ray.direction, rand2( 2 ) )', 'sampleBackground( skyDirection( ray.direction ), rand2( 2 ) )'],
  ['vec3 sampleBackground( vec3 direction, vec2 uv ) {', `vec3 skyDirection( vec3 direction ) {
      if ( ! ( ${ORTHO_RAYS} ) ) return direction;
      vec2 p = 2.0 * vUv - 1.0; vec3 lens = vec3( p.x * resolution.x / resolution.y, p.y, 0.0 ) * ${ORTHO_SKY_TAN.toFixed(6)};
      return normalize( direction + mat3( cameraWorldMatrix ) * lens );
    }
    vec3 sampleBackground( vec3 direction, vec2 uv ) {`],
  [/#if CAMERA_TYPE == 1(\s+\/\/ Orthographic projection[\s\S]*?)#else(\s+\/\/ Perspective projection[\s\S]*?)#endif/, `if ( ${ORTHO_RAYS} ) {$1} else {$2}`],
  ['for ( int i = 0; i < bounces; i ++ ) {', 'int strands = 0;\nfor ( int i = 0; i < bounces; i ++ ) {'],
  [/if \( material\.matte && state\.firstRay \) \{[\s\S]*?\}/, `if ( material.matte && state.firstRay && strands < 128 ) {
      ray.origin = stepRayOrigin( ray.origin, ray.direction, - surfaceHit.faceNormal, surfaceHit.dist );
      strands ++; i --; state.depth --; sobolBounceIndex --; continue;
    }`],
];
const RANDOM_COLUMNS = 20;
function newPathTracer(renderer) {
  const pt = new WebGLPathTracer(renderer);
  for (const m of new Set([pt._pathTracer.material, pt._lowResPathTracer.material])) {
    for (const [from, to] of TRACER_PATCH) { const next = m.fragmentShader.replace(from, to); if (next === m.fragmentShader) console.warn('path tracer: a patch was not applied', String(from).slice(0, 60)); m.fragmentShader = next; }
    // one variant of the shader for every camera Diffuser uses (a lens without blur has an aperture of 0)
    const set = m.setDefine; m.setDefine = function (k, v) { return set.call(this, k, k === 'CAMERA_TYPE' && v === 1 ? 0 : k === 'FEATURE_DOF' ? 1 : v); };
    // The table of random numbers has a column for every kind of choice a ray makes (0-16: which light, where on it, ...) and a
    // row for every bounce, but the library sizes the columns by the bounces: with few of them the last choices read outside
    // the table and got the same number in every sample, so that some noise stayed however many samples were taken.
    const st = m.stratifiedTexture, init = st.init; st.init = function (rows, cols, ...a) { return init.call(this, Math.max(rows, cols + 1), RANDOM_COLUMNS, ...a); };
    m.needsUpdate = true;
  }
  return pt;
}
// the camera the path tracer sees: the viewport camera, or the scene's Camera3D (with depth of field)
export function traceCamera(viewCam, aspect, camNode = null, vp = null) {
  if (viewCam.isOrthographicCamera) {   // the same box of space the viewport shows, zoom included
    const hh = (viewCam.top - viewCam.bottom) / 2, c = new THREE.OrthographicCamera(-hh * aspect, hh * aspect, hh, -hh, -100, 5000);   // (starting 100 m behind, not 1000: rays lose precision over distance)
    c.zoom = viewCam.zoom; c.position.copy(viewCam.position); c.quaternion.copy(viewCam.quaternion); c.updateProjectionMatrix(); c.updateMatrixWorld(); return c;
  }
  const c = new PhysicalCamera(viewCam.isPerspectiveCamera ? viewCam.fov : 50, aspect, 0.05, 5000);
  c.position.copy(viewCam.position); c.quaternion.copy(viewCam.quaternion);
  if (camNode) {
    c.fov = PL.ev.get(camNode.id)?.['camera:fov'] ?? camNode.props.fov;
    if (camNode.props.dof) { c.fStop = Math.max(0.3, camNode.props.f_stop || 2.8); c.focusDistance = (camNode.props.focus_node && vp?.postContext(viewCam, camNode).dof?.focus) || (PL.ev.get(camNode.id)?.['camera:focus_distance'] ?? camNode.props.focus_distance); c.apertureBlades = 6; }
    else c.fStop = 1e6;
  } else c.fStop = 1e6;
  c.updateProjectionMatrix(); c.updateMatrixWorld(); return c;
}

// ---------- AOVs for the denoiser (albedo, normal) ----------
const albedoOf = (m) => new THREE.MeshBasicMaterial({ color: m?.emissiveIntensity > 0.5 && m.emissive?.getHex() ? m.emissive : (m?.color || 0xffffff), map: m?.map || null, vertexColors: !!m?.vertexColors, side: THREE.DoubleSide });
const normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
// both are drawn first (so the scene's materials come back at once), then read back without stalling the GPU
async function renderAOVs(renderer, sc, cam, w, h) {
  const rtA = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType }), rtN = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType });
  const saved = []; sc.traverse((o) => { if (o.isMesh) saved.push([o, o.material]); });
  const bg = sc.background; sc.background = new THREE.Color(0, 0, 0);
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  for (const [o, m] of saved) o.material = Array.isArray(m) ? m.map(albedoOf) : albedoOf(m);
  renderer.setRenderTarget(rtA); renderer.clear(); renderer.render(sc, cam);
  for (const [o] of saved) o.material = normalMat;
  renderer.setRenderTarget(rtN); renderer.clear(); renderer.render(sc, cam);
  for (const [o, m] of saved) o.material = m;
  renderer.setRenderTarget(null); renderer.toneMapping = tm; sc.background = bg;
  const albedo = new Uint8Array(w * h * 4), normal = new Uint8Array(w * h * 4);
  try { await Promise.all([renderer.readRenderTargetPixelsAsync(rtA, 0, 0, w, h, albedo), renderer.readRenderTargetPixelsAsync(rtN, 0, 0, w, h, normal)]); }
  finally { rtA.dispose(); rtN.dispose(); }
  return { albedo, normal };
}
// ---------- Diffuser's own GPU denoiser (no WebGPU needed) ----------
// An edge-avoiding à-trous wavelet filter guided by albedo, normals and depth (the spatial part of
// SVGF): the noisy light is divided by the surface colour, blurred in five widening passes that
// stop at edges and depth jumps, then multiplied back. Textures and silhouettes stay sharp.
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const gbufMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  vertexShader: `varying vec3 vN; varying float vZ;
    #include <common>
    #include <morphtarget_pars_vertex>
    void main(){ vec3 objectNormal = normal; vN = normalize(normalMatrix * objectNormal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vN; varying float vZ; void main(){ vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; gl_FragColor = vec4(n, max(vZ, 1e-4)); }`,
});
const demodMat = new THREE.ShaderMaterial({ uniforms: { color: { value: null }, albedo: { value: null } }, vertexShader: VS,
  fragmentShader: `uniform sampler2D color, albedo; varying vec2 vUv; void main(){ vec4 c = texture2D(color, vUv); if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c.rgb = vec3(0.0); vec3 a = texture2D(albedo, vUv).rgb; gl_FragColor = vec4(c.rgb / max(a, vec3(0.03)), c.a); }` });   // a NaN sample would spread through the filter as a black square
const atrousMat = new THREE.ShaderMaterial({ uniforms: { src: { value: null }, gbuf: { value: null }, texel: { value: new THREE.Vector2() }, stepW: { value: 1 }, sigmaL: { value: 4 }, sigmaN: { value: 64 }, sigmaZ: { value: 0.03 } }, vertexShader: VS,
  fragmentShader: `uniform sampler2D src, gbuf; uniform vec2 texel; uniform float stepW, sigmaL, sigmaN, sigmaZ; varying vec2 vUv;
    float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    void main(){
      vec4 c0 = texture2D(src, vUv); vec4 g0 = texture2D(gbuf, vUv);
      if (g0.w <= 0.0) { gl_FragColor = c0; return; }
      float l0 = lum(c0.rgb); vec3 sum = vec3(0.0); float wsum = 0.0;
      const float k[3] = float[3](0.375, 0.25, 0.0625);
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
        vec2 uv = vUv + vec2(float(x), float(y)) * stepW * texel;
        vec4 c = texture2D(src, uv); vec4 g = texture2D(gbuf, uv);
        if (g.w <= 0.0) continue;
        float wn = pow(max(0.0, dot(g0.xyz, g.xyz)), sigmaN);
        float wz = exp(-abs(g0.w - g.w) / (sigmaZ * g0.w * stepW + 1e-4));
        float wl = exp(-abs(l0 - lum(c.rgb)) / (sigmaL * (0.15 + 0.5 * (l0 + lum(c.rgb)))));
        float w = k[abs(x)] * k[abs(y)] * wn * wz * wl;
        sum += c.rgb * w; wsum += w;
      }
      gl_FragColor = vec4(wsum > 0.0 ? sum / wsum : c0.rgb, c0.a);
    }` });
const remodMat = new THREE.ShaderMaterial({ uniforms: { irr: { value: null }, albedo: { value: null }, color: { value: null }, gbuf: { value: null } }, vertexShader: VS,
  fragmentShader: `uniform sampler2D irr, albedo, color, gbuf; varying vec2 vUv; void main(){ vec4 g = texture2D(gbuf, vUv); vec4 c = texture2D(color, vUv);
    if (g.w <= 0.0) { gl_FragColor = c; return; } gl_FragColor = vec4(texture2D(irr, vUv).rgb * max(texture2D(albedo, vUv).rgb, vec3(0.03)), c.a); }` });
const dnQuad = new FullScreenQuad(null);
let dnRT = null;
function dnTargets(w, h) {
  if (dnRT && dnRT.w === w && dnRT.h === h) return dnRT;
  dnRT && Object.values(dnRT).forEach((t) => t.dispose?.());
  const mk = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  dnRT = { w, h, albedo: new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), gbuf: new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), a: mk(), b: mk(), out: new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }) };
  return dnRT;
}
// strength 0..1 (more = smoother; use more at low sample counts). Returns Float32 RGBA.
function gpuSmooth(renderer, tex, w, h, strength, sc, cam, keep = null) {
  const T = dnTargets(w, h);
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  // guides: albedo and normal + depth
  const saved = []; sc.traverse((o) => { if (o.isMesh) saved.push([o, o.material]); });
  const bg = sc.background; sc.background = null; renderer.setClearColor(0x000000, 0);
  for (const [o, m] of saved) o.material = Array.isArray(m) ? m.map(albedoOf) : albedoOf(m);
  renderer.setRenderTarget(T.albedo); renderer.clear(); renderer.render(sc, cam);
  for (const [o] of saved) o.material = gbufMat;
  renderer.setRenderTarget(T.gbuf); renderer.clear(); renderer.render(sc, cam);
  for (const [o, m] of saved) o.material = m; sc.background = bg;
  // demodulate, filter five times with widening steps, remodulate
  dnQuad.material = demodMat; demodMat.uniforms.color.value = tex; demodMat.uniforms.albedo.value = T.albedo.texture;
  renderer.setRenderTarget(T.a); dnQuad.render(renderer);
  let src = T.a, dst = T.b; const U = atrousMat.uniforms; U.texel.value.set(1 / w, 1 / h); U.gbuf.value = T.gbuf.texture;
  const passes = strength > 0.7 ? 5 : 4;
  for (let i = 0; i < passes; i++) {
    U.src.value = src.texture; U.stepW.value = 1 << i; U.sigmaL.value = (0.2 + strength * 0.4) / (1 + i * 0.5);
    dnQuad.material = atrousMat; renderer.setRenderTarget(dst); dnQuad.render(renderer); [src, dst] = [dst, src];
  }
  dnQuad.material = remodMat; Object.assign(remodMat.uniforms, {}); remodMat.uniforms.irr.value = src.texture; remodMat.uniforms.albedo.value = T.albedo.texture; remodMat.uniforms.color.value = tex; remodMat.uniforms.gbuf.value = T.gbuf.texture;
  renderer.setRenderTarget(keep || T.out); dnQuad.render(renderer);
  if (keep) { renderer.setRenderTarget(null); renderer.toneMapping = tm; renderer.setClearColor(cc, ca); return null; }
  const a = new Float32Array(w * h * 4); renderer.readRenderTargetPixels(T.out, 0, 0, w, h, a);
  renderer.setRenderTarget(null); renderer.toneMapping = tm; renderer.setClearColor(cc, ca);
  return a;
}
// how hard to smooth for a given sample count
const smoothFor = (spp) => Math.max(0.15, Math.min(1, 1.25 - Math.log2(Math.max(1, spp)) * 0.12));

// shows HDR pixels through the same tone mapping as everything else
const showQuad = new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, opacity: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: 'uniform sampler2D map; uniform float opacity; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv); gl_FragColor.a *= opacity; }',
}));
const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });

// ---------- the viewport's Rendered shading ----------
export class ViewportTracer {
  constructor(vp) { this.vp = vp; this.pt = newPathTracer(vp.renderer); this.pt.renderToCanvas = true; this.pt.dynamicLowRes = true; this.pt.minSamples = 1; this.pt.fadeDuration = 200; this.pt.renderDelay = 0; this.pt.tiles.set(2, 2); this.sceneDirty = true; this.camKey = ''; this.denoised = null; this.denoising = false; this.nextDenoise = 0; this.lastBuild = 0; this.status = ''; }
  get settings() { return VIEWPORT_Q[P.doc.render.viewport] || VIEWPORT_Q.balanced; }
  markScene() { this.sceneDirty = true; }
  // the timeline moved: rebuild only if something traced (not a simulation) moved too. Rebuilding the BVH on
  // every played frame froze the picture between rebuilds and cost most of the frame rate.
  markEval() { this.evalDirty = true; }
  // what the traced picture depends on. With `sims` also what the simulations made (they are traced while they stand still)
  staticSig(sims) {
    const h = []; const f = (v) => +v.toFixed(4);
    this.vp.scene.traverse((o) => {
      if (!o.visible || o.userData.helper || o.userData.pick || o.userData.glyph || o.userData.particleMesh || o.userData.volume || o.userData.fur || o.userData.sky || o.userData.caustics) return;
      if (o.parent?.name === '__liquid' || o.name === '__blobs' || o.name === '__soft') { if (sims && o.isMesh) h.push(o.geometry.uuid, o.geometry.attributes.position?.version, o.geometry.index?.version, o.count, o.instanceMatrix?.version, matKey(o.userData.orig || o.material)); return; }
      if (!o.isMesh && !o.isLight) return;
      h.push(...o.matrixWorld.elements.map(f)); if (o.isLight) h.push(o.intensity, o.color.getHex(), o.distance, o.angle);
      else { h.push(o.geometry.uuid); for (const m of [].concat(o.userData.orig || o.material)) h.push(matKey(m)); if (o.morphTargetInfluences) h.push(...o.morphTargetInfluences.map(f)); if (o.isSkinnedMesh) for (const b of o.skeleton.bones) h.push(f(b.matrixWorld.elements.reduce((a, v, i) => a + v * (i + 1), 0))); }
    });
    h.push(envSig()); return h.join('|');
  }
  reset() { this.denoised = null; this.nextDenoise = 0; runOidn.abort?.(); this.pt.reset(); if (this.pacer) this.pacer.batch = 1; }
  dispose() { try { this.pt.dispose(); } catch { /* the tracer was never drawn */ } if (this.denoisedTex !== this.dnRT?.texture) this.denoisedTex?.dispose(); this.dnRT?.dispose(); this.ms?.dispose(); this.bgCopy?.dispose(); this.pacer?.reset(); }
  // draws one frame into `target` (an HDR render target of the composer); returns true while still refining
  frame(target) {
    const vp = this.vp, r = vp.renderer, q = this.settings, now = performance.now();
    // the orbit controls move the camera without updating its matrixWorld (the renderer does that later in
    // the frame): reading a stale matrix here missed the last camera move and left the picture "locked"
    const view = vp.camera(); view.updateMatrixWorld(); const sz = r.getDrawingBufferSize(new THREE.Vector2());
    const camNode = vp.viewingCamera();
    const ck = JSON.stringify([view.matrixWorld.elements.map((v) => +v.toFixed(5)), view.fov, view.isOrthographicCamera ? [view.zoom, view.top] : 0, sz.x, sz.y, camNode?.props]);
    // hold: a final render is running; the Rendered view keeps its picture and sends the GPU nothing new. The render moves
    // the time and the simulations meanwhile: that is looked at when it ends, or stopping a render rebuilt the whole
    // scene for nothing (seconds of frozen window with a liquid in it)
    const moving = this.hold ? !!this.simsOut : !!vp.simsMoving?.();
    // simulations playing: they are drawn over the picture (compositeSims); stopped: traced with the rest
    if (moving !== this.simsOut) { this.simsOut = moving; this.sceneDirty = true; }
    if (this.evalDirty && !this.hold) { this.evalDirty = false; if (!this.sceneDirty && this.staticSig(!moving) !== this.sig) this.sceneDirty = true; }
    if (!this.hold && this.sceneDirty && now - this.lastBuild > Math.max(120, 4 * (this.buildMs || 0))) {
      this.sceneDirty = false; this.lastBuild = now; this.sig = this.staticSig(!moving);
      this.ptScene = buildTraceScene(vp, { sims: !moving }); this.cam = traceCamera(view, sz.x / sz.y, camNode, vp);
      this.pt.bounces = Math.max(4, q.bounces); this.pt.transmissiveBounces = Math.max(4, q.transmissive); this.pt.renderScale = q.scale; this.pt.lowResScale = q.lowRes; this.pt.filterGlossyFactor = P.doc.render.filter_glossy ?? 0.5;
      this.pt.setScene(this.ptScene, this.cam); this.camKey = ck; this.reset(); this.buildMs = performance.now() - now;
    } else if (!this.hold && ck !== this.camKey && this.ptScene) {
      this.camKey = ck; this.cam = traceCamera(view, sz.x / sz.y, camNode, vp);
      this.pt.setCamera(this.cam); this.reset();
    }
    if (!this.ptScene) return true;
    r.setRenderTarget(target);
    const refining = this.pt.samples < q.maxSamples;
    // GPU pacing: at most one piece of path tracing in flight. Issuing a sample every frame while the GPU was still on
    // the last ones queued seconds of work in front of every click and camera move (the viewport lagged far behind
    // the mouse); now a frame that finds the GPU busy only redraws, and the tile size adapts so each piece takes
    // about one frame: the viewport stays at the screen's frame rate while the picture refines.
    this.pacer ||= new GpuPacer(r.getContext(), 16);
    const n = refining && !this.hold ? this.pacer.take() : 0;
    // a single piece that alone keeps the GPU busy for several frames is split into smaller tiles (at a sample's end)
    if (Math.abs(this.pt.samples - Math.round(this.pt.samples)) < 1e-6) {
      const t = this.pt.tiles.x;
      if (this.pacer.blocked > 3 && this.pacer.batch === 1 && t < 6) { this.pt.tiles.set(t + 1, t + 1); this.pacer.blocked = 0; }
      else if (this.pacer.batch >= 8 && t > 1) this.pt.tiles.set(t - 1, t - 1);
    }
    // keep accumulating; once a denoised picture exists it is shown on top until a cleaner one is ready
    if (n) { for (let k = 0; k < n && this.pt.samples < q.maxSamples; k++) this.pt.renderSample(); this.pacer.sent(); }
    else if (refining) { this.pt.pausePathTracing = true; this.pt.renderSample(); this.pt.pausePathTracing = false; }
    else if (!this.denoised) { this.pt.pausePathTracing = true; this.pt.renderSample(); this.pt.pausePathTracing = false; }
    if (this.denoised) { showQuad.material.uniforms.map.value = this.denoisedTex; showQuad.material.uniforms.opacity.value = 1; showQuad.render(r); }
    // denoise at the milestones of this quality
    const ms = q.denoiseAt; const due = ms.find((m) => m > this.nextDenoise - 0.5 && this.pt.samples >= m);
    if (due && !this.denoising && P.doc.render.denoise !== 'off') { this.nextDenoise = due + 1; this.runDenoise(q.small); }
    this.status = `${Math.floor(this.pt.samples)} / ${q.maxSamples} samples${this.denoised ? ' · denoised' + (OIDN.state === 'ready' ? ' (OIDN)' : '') : ''} · ${gpuName(r)}`;
    // a scene change that arrived inside the rebuild throttle must keep the viewport drawing until it is used
    return refining || this.denoising || this.sceneDirty;
  }
  async runDenoise(small) {
    const r = this.vp.renderer; const tgt = this.pt.target; if (!tgt) return;
    const w = tgt.width, h = tgt.height; this.denoising = true; const startSamples = this.pt.samples;
    try {
      const net = P.doc.render.denoise === 'ai' ? await oidn(small) : null;
      if (net) {   // OIDN runs on the CPU side (WebGPU): the colour and guides are read back asynchronously
        const color = new Float32Array(w * h * 4); await r.readRenderTargetPixelsAsync(tgt, 0, 0, w, h, color);
        if (this.pt.samples < startSamples || !this.ptScene) return;
        const { albedo, normal } = await renderAOVs(r, this.ptScene, this.cam, w, h); const out = await runOidn(net, color, albedo, normal, w, h);
        if (this.pt.samples < startSamples) return; // things changed meanwhile
        if (this.denoisedTex !== this.dnRT?.texture) this.denoisedTex?.dispose();
        const t = new THREE.DataTexture(out instanceof Float32Array ? out : new Float32Array(out), w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; t.minFilter = t.magFilter = THREE.LinearFilter;
        this.denoisedTex = t;
      } else {   // Diffuser's GPU denoiser: the result stays on the GPU and is shown from there
        if (!this.dnRT || this.dnRT.width !== w || this.dnRT.height !== h) { this.dnRT?.dispose(); this.dnRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }); }
        gpuSmooth(r, tgt.texture, w, h, smoothFor(startSamples), this.ptScene, this.cam, this.dnRT);
        if (this.denoisedTex !== this.dnRT.texture) this.denoisedTex?.dispose();
        this.denoisedTex = this.dnRT.texture;
      }
      this.denoised = { samples: startSamples };
    } catch (e) { console.warn('denoise', e); }
    finally { this.denoising = false; this.vp.request(); }
  }
  // sprites drawn over the traced picture, hidden behind geometry by a depth pre-pass
  compositeParticles(target) {
    const vp = this.vp, r = vp.renderer; const views = vp.fxViews().filter((f) => f.kind === 'quad' && f.group.visible);
    const dyn = this.simsOut ? [...vp.liquidViews().map((v) => v.group), ...vp.fxViews().filter((f) => f.kind === 'mesh' && f.group.visible).map((f) => f.group), ...(vp.softViews?.() || [])].filter((g) => g.visible) : []; dyn.push(...(vp.furViews?.() || []));   // fur is never traced: its layers are drawn over the picture
    if ((!views.length && !dyn.length) || !this.ptScene) return;
    r.setRenderTarget(target); const ac = r.autoClear; r.autoClear = false; r.clearDepth();
    this.ptScene.overrideMaterial = depthOnly; const bg = this.ptScene.background, env = this.ptScene.environment; this.ptScene.background = null;
    r.render(this.ptScene, vp.camera()); this.ptScene.overrideMaterial = null; this.ptScene.background = bg; this.ptScene.environment = env;
    if (dyn.length) {   // in a multisampled copy of the picture: fur, cloth and liquids get smooth edges, as in Material shading
      const fur = dyn.some((g) => g.userData.fur); let into = target;
      if (fur) {
        if (!this.ms || this.ms.width !== target.width || this.ms.height !== target.height) { this.ms?.dispose(); this.ms = new THREE.WebGLRenderTarget(target.width, target.height, { type: THREE.HalfFloatType, samples: 4 }); }
        into = this.ms; r.setRenderTarget(into); r.clear(); this.ptScene.overrideMaterial = depthOnly; this.ptScene.background = null; r.render(this.ptScene, vp.camera()); this.ptScene.overrideMaterial = null; this.ptScene.background = bg;
      }
      this.compositeSims(target, dyn, into);
      if (fur) { r.setRenderTarget(target); showQuad.material.uniforms.map.value = into.texture; showQuad.material.uniforms.opacity.value = 1; showQuad.render(r); }
    }
    const sc = new THREE.Scene(); for (const f of views) { const p = f.group.parent; sc.add(f.group); f.group.userData.back = p; }
    r.render(sc, vp.camera());
    for (const f of views) f.group.userData.back?.add(f.group);
    r.autoClear = ac;
  }
  // Moving simulations over the traced picture: the viewport's own scene drawn through layer 7, which only the
  // simulation objects and the lights are on (so they are lit like Material shading), depth-tested against the
  // traced geometry (pre-pass above); the traced picture is the background, so clear liquids refract it.
  compositeSims(target, groups, into = target) {
    const vp = this.vp, r = vp.renderer, sc = vp.scene, cam = vp.camera(); const L = 7;
    if (!this.bgCopy || this.bgCopy.width !== target.width || this.bgCopy.height !== target.height) { this.bgCopy?.dispose(); this.bgCopy = new THREE.WebGLRenderTarget(target.width, target.height, { type: THREE.HalfFloatType }); }
    r.setRenderTarget(this.bgCopy); showQuad.material.uniforms.map.value = target.texture; showQuad.material.uniforms.opacity.value = 1; showQuad.render(r); r.setRenderTarget(into);
    const on = []; for (const g of groups) g.traverse((o) => { if (!o.layers.isEnabled(L)) { o.layers.enable(L); on.push(o); } });
    sc.traverse((o) => { if (o.isLight && !o.layers.isEnabled(L)) { o.layers.enable(L); on.push(o); } });
    // one camera per kind, reused: three keys its transmission buffer (a screen-sized mipmapped target) by
    // camera id and never frees it, so a fresh clone every frame filled the GPU until Chromium's GPU process died
    const kind = cam.isPerspectiveCamera ? 'p' : 'o'; this.simCams ||= {}; const c = this.simCams[kind] ||= cam.clone();
    c.copy(cam); c.layers.set(L); const bg = sc.background; sc.background = this.bgCopy.texture;
    try { r.render(sc, c); } finally { sc.background = bg; for (const o of on) o.layers.disable(L); }
  }
}

// ---------- final renders: one frame (F12) or many (videos) ----------
// A FrameRenderer is set up once per render job and draws frames with the viewport's own GL
// renderer (the viewport is frozen meanwhile), so shaders, textures and the path tracer's BVH stay
// loaded between frames ("persistent data"). Engines:
//   material: what Material shading shows (raster, instant)
//   baked:    raster with the baked light map (instant, needs Bake › Lighting)
//   path:     the path tracer + denoiser (the BVH is kept while geometry doesn't move)
const VSQ = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const TM_FN = { [THREE.NoToneMapping]: 'col', [THREE.LinearToneMapping]: 'LinearToneMapping(col)', [THREE.ACESFilmicToneMapping]: 'ACESFilmicToneMapping(col)', [THREE.AgXToneMapping]: 'AgXToneMapping(col)', [THREE.NeutralToneMapping]: 'NeutralToneMapping(col)' };
// transparent pictures: alpha comes from before the glow; glow over empty background becomes
// partly see-through (its brightness), and colours are written straight (not premultiplied)
const tonemapFS = (tm) => `uniform sampler2D map; uniform sampler2D alphaMap; uniform float keepAlpha; varying vec2 vUv;
#include <common>
#include <tonemapping_pars_fragment>
void main(){ vec4 c = texture2D(map, vUv); vec3 col = any(isnan(c.rgb)) ? vec3(0.0) : clamp(c.rgb, 0.0, 65504.0); col = ${TM_FN[tm] || 'ACESFilmicToneMapping(col)'};   // (NaN pixels would print as black squares)
  if (keepAlpha > 0.5) {
    float a0 = clamp(texture2D(alphaMap, vUv).a, 0.0, 1.0);
    float a = clamp(max(a0, max(col.r, max(col.g, col.b))), 0.0, 1.0);
    col = a > 1e-4 ? clamp(col / a, 0.0, 1.0) : vec3(0.0);
    gl_FragColor = vec4(sRGBTransferOETF(vec4(col, 1.0)).rgb, a);
  } else gl_FragColor = vec4(sRGBTransferOETF(vec4(col, 1.0)).rgb, 1.0); }`;
export const ENGINES = {
  material: { label: 'Material (real-time)', short: 'Material', tip: 'What Material shading shows: Godot-like real-time lighting, glow, particles and gas. Instant: the fastest way to make a video.' },
  baked: { label: 'Baked lighting (instant)', short: 'Baked lighting', tip: 'Real-time drawing with the light baked in the Bake panel (bounces and soft shadows included). Instant frames with path-traced light.' },
  path: { label: 'Path tracer (Cycles-like)', short: 'Path tracer', tip: 'Light traced for every frame, with the AI denoiser. The most accurate; seconds per frame.' },
  luxcore: { label: 'LuxCoreRender (built in)', short: 'LuxCoreRender', tip: 'The production renderer that comes with Diffuser: unbiased path tracing on the CPU (or the GPU through OpenCL), caustics through glass and liquids, the AI denoiser. No Blender needed; slower than the GPU path tracer.' },
  cycles: { label: 'Cycles (in your Blender)', short: 'Cycles', tip: 'Diffuser builds the scene in your Blender and Cycles renders it (GPU when Blender finds one). Needs Blender 3.6+.' },
};
const geoSig = (sc) => { const a = []; sc.traverse((o) => { if (o.isMesh) a.push(o.geometry.uuid, o.geometry.attributes.position?.version, ...o.matrixWorld.elements.map((v) => +v.toFixed(5))); }); return a.join(','); };
const matKey = (m) => m ? [m.uuid, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.opacity, m.transmission, m.map?.uuid, m.emissiveMap?.uuid].join(':') : '';
const matSig = (sc) => { const a = []; sc.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => a.push(matKey(m))); }); return a.join('|'); };
const lightSig = (sc) => { const a = []; sc.traverse((o) => { if (o.isLight) a.push(o.type, o.color.getHex(), +o.intensity.toFixed(4), o.distance, o.angle, ...o.matrixWorld.elements.map((v) => +v.toFixed(4))); }); return a.join(','); };
const envSig = () => JSON.stringify([P.doc.world.background, P.doc.world.bg, P.doc.world.sky_top, P.doc.world.sky_horizon, P.doc.world.ambient, P.doc.world.ambient_energy, P.doc.world.background === 'hdri' ? [hdriSettings(), !!hdriNow(hdriSettings().key)] : 0, cloudCfg().enabled ? [cloudCfg(), Math.round((S.time || 0) * 30)] : 0]);

// Sending path-tracing samples faster than the GPU runs them fills its queue: the whole window (and on Windows, the desktop)
// freezes until it drains, and a long enough stall resets the driver. So samples go out in batches, one batch per frame of
// the window, sized by how fast the window keeps drawing: smaller when frames come late, bigger when the GPU has room.
// (A hidden or minimised window gets no frames: a timer stands in, so a render never stops there.)
const nextFrame = () => new Promise((res) => { let done = false; const go = () => { if (!done) { done = true; res(); } }; requestAnimationFrame(go); setTimeout(go, 100); });
// Keeps the GPU busy without letting work pile up: at most two batches in flight (each batch ends with a fence). A frame
// that finds both still running sends nothing; a frame that finds the GPU idle sends one piece more. So the GPU runs flat
// out while the queue in front of the window's own drawing stays about two frames long: clicks and camera moves wait
// for those frames at most, never for seconds of path tracing. (Waiting for each piece to finish before sending the next
// left the GPU idle between pieces: the viewport refined very slowly.)
/** the graphics chip WebGL runs on, shortened ("NVIDIA GeForce RTX 5070", "AMD Radeon(TM) Graphics"): shown in the
 *  Rendered view's status, since on two-GPU PCs Windows may hand the app the slow integrated one */
let gpuNameCache = null;
export function gpuName(r) {
  if (gpuNameCache) return gpuNameCache;
  try { const gl = r.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); const raw = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const m = /ANGLE \([^,]*,\s*(.+?)(?:\s*\(0x[0-9a-f]+\))?\s+(?:Direct3D|Vulkan|OpenGL|Metal)/i.exec(raw); gpuNameCache = (/SwiftShader/i.test(raw) ? 'software rendering (no GPU)' : m ? m[1] : raw).trim(); }
  catch { gpuNameCache = 'unknown GPU'; }
  return gpuNameCache;
}
export class GpuPacer {
  constructor(gl, max = 64) { this.gl = gl; this.q = []; this.batch = 1; this.max = max; this.blocked = 0; }
  /** how many pieces to send this frame (0: the GPU is still behind) */
  take() {
    const gl = this.gl; const now = performance.now(); const gap = this.last ? now - this.last : 16; this.last = now;
    while (this.q.length && gl.clientWaitSync(this.q[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(this.q.shift());
    // the window's own frame rate is the second signal (some drivers signal fences before the work is really done)
    if (gap > 45) this.batch = Math.max(1, Math.floor(this.batch / 2));
    if (this.q.length >= 2) { this.batch = Math.max(1, Math.floor(this.batch * 0.75)); this.blocked++; return 0; }
    if (!this.q.length && gap < 25) this.batch = Math.min(this.max, this.batch + 1);   // grows gently (a burst right after shaders compile would flood the queue)
    this.blocked = 0; return this.batch;
  }
  /** true when everything sent has been drawn */
  idle() { const gl = this.gl; while (this.q.length && gl.clientWaitSync(this.q[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(this.q.shift()); return !this.q.length; }
  /** call after sending this frame's pieces */
  sent() { this.q.push(this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0)); this.gl.flush(); }
  reset() { for (const f of this.q) this.gl.deleteSync(f); this.q = []; this.batch = 1; this.blocked = 0; }
}
export class FrameRenderer {
  // plain: no glow and no post effects (panorama faces: they would seam); keepHDR: also keep the linear
  // picture (after glow, before tone mapping, exposure applied) as this.hdrPixels, rows top-down, for EXR
  constructor(vp, { width, height, engine = 'path', transparent = false, camera = 'current', quality = null, plain = false, keepHDR = false } = {}) {
    this.keepHDR = keepHDR; this.fixedCam = null;
    this.vp = vp; this.r = vp.renderer; this.w = Math.max(16, width | 0); this.h = Math.max(16, height | 0); this.transparent = !!transparent;
    this.engine = engine === 'baked' && !vp.lightmap?.() ? 'path' : engine;
    this.q = quality || renderSettings();
    this.camNode = camera === 'view' ? null : vp.currentCameraNode();
    this.viewCam = vp.camera().clone();
    const W = this.w, H = this.h;
    const traced = this.engine === 'path' || this.engine === 'luxcore';
    this.hdr = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: traced ? 0 : 4, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) });   // traced: showHDR draws the scene's depth (screen shaders read it)
    // AO, reflections, fog and depth of field of Material shading (post.js) for the real-time engines
    this.postFx = !traced && !plain && postActive(previewWorld(P.doc.world), this.camNode?.props.dof) ? new PostFX(this.r) : null;
    this.ldr = new THREE.WebGLRenderTarget(W, H, { type: THREE.UnsignedByteType });
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H; this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.img = this.ctx.createImageData(W, H); this.pix = new Uint8Array(W * H * 4);
    this.tm = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { map: { value: this.hdr.texture }, alphaMap: { value: null }, keepAlpha: { value: this.transparent ? 1 : 0 }, toneMappingExposure: { value: vp.exposure ?? 1 } }, vertexShader: VSQ, fragmentShader: tonemapFS(vp.toneMapping), depthWrite: false, depthTest: false }));
    const Wd = P.doc.world;
    if (!plain && Wd.glow !== false && (Wd.glow_intensity ?? 0.8) > 0) this.bloom = safeBloom(new UnrealBloomPass(new THREE.Vector2(W, H), Wd.glow_intensity ?? 0.8, Wd.glow_radius ?? 0.4, Wd.glow_threshold ?? 0.9));
    // screen shaders and Adjustments of the World (0.13), not on panorama faces (they would seam)
    this.sfx = !plain && (screenActive('spatial') || screenActive('canvas')) ? new ScreenFX(this.r) : null;
    this.rebuilds = 0; this.frames = 0;
    if (traced) this.warmUp();
  }
  // The glow and tone mapping shaders are first needed when the picture is finished or stopped, and compiling them then
  // froze the window: traced renders compile them in the background while the samples run.
  warmUp() {
    const r = this.r, prev = r.getRenderTarget(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); const b = this.bloom;
    r.setRenderTarget(this.hdr);
    try { for (const m of [this.tm.material, ...(b ? [b.materialHighPassFilter, ...b.separableBlurMaterials, b.compositeMaterial, b.blendMaterial] : [])]) if (m) r.compileAsync(new THREE.Mesh(this.tm._mesh.geometry, m), cam).catch(() => {}); }
    catch (e) { console.warn('warm-up', e); } finally { r.setRenderTarget(prev); }
  }
  // the camera at the current time: the scene's Camera3D (animated) or the viewport's view as it was when the render started
  camera() {
    if (this.fixedCam) return this.fixedCam;   // set by the caller (panorama faces)
    const a = this.w / this.h;
    if (this.camNode && P.doc.scene.nodes[this.camNode.id]) { const c = this.vp.cameraObjectOf(this.camNode.id); c.aspect = a; c.near = this.camNode.props.near ?? 0.05; c.far = this.camNode.props.far ?? 4000; c.updateProjectionMatrix(); c.updateMatrixWorld(); return c; }
    const c = (this.viewCamFrame ||= this.viewCam.clone()).copy(this.viewCam); if (c.isPerspectiveCamera)   // reused (see compositeSims: one transmission buffer per camera id)
    c.aspect = a; else { const hh = (c.top - c.bottom) / 2; c.left = -hh * a; c.right = hh * a; } c.updateProjectionMatrix(); c.updateMatrixWorld(); return c;
  }
  // draws the frame of the scene as it is now; returns the picture in this.canvas
  async render({ signal, onProgress } = {}) {
    const t0 = performance.now(); const r = this.r; let samples = 0, denoiser = 'none', cancelled = false, hdrOut = null;
    const view = this.camera(); this._view = view;
    if (this.engine === 'material' || this.engine === 'baked') {
      this.vp.drawHDR(this.hdr, view, { baked: this.engine === 'baked', transparent: this.transparent });
      denoiser = this.engine === 'baked' ? 'none (baked lighting)' : 'none (real-time)';
    } else {
      const res = this.engine === 'luxcore' ? await this.luxTrace(view, { signal, onProgress, t0 }) : await this.trace(view, { signal, onProgress, t0 });
      samples = res.samples; denoiser = res.denoiser; cancelled = res.cancelled; hdrOut = res.out; this.notes = res.notes;
      if (cancelled && !hdrOut) return { canvas: null, width: this.w, height: this.h, samples: 0, denoiser, cancelled, seconds: (performance.now() - t0) / 1000, hdr: null, hdrPixels: null, notes: [] };   // nothing to show yet
    }
    await this.post(this.postFx ? this.vp.withoutUnrendered(() => this.postFx.apply(this.hdr, this.vp.postContext(view, this.camNode))) : this.hdr);
    return { canvas: this.canvas, width: this.w, height: this.h, samples, denoiser, cancelled, seconds: (performance.now() - t0) / 1000, hdr: hdrOut, hdrPixels: this.keepHDR ? this.hdrPixels : null, notes: this.notes || [] };
  }
  // glow, tone mapping, then the picture into this.canvas
  async post(src) {
    const r = this.r;
    if (this.transparent) {   // keep the alpha from before the glow
      if (!this.pre) { this.pre = new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.HalfFloatType }); this.copyQ = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { map: { value: null } }, vertexShader: VSQ, fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv); }', depthTest: false, depthWrite: false, blending: THREE.NoBlending })); }
      this.copyQ.material.uniforms.map.value = src.texture; const p0 = r.getRenderTarget(); r.setRenderTarget(this.pre); this.copyQ.render(r); r.setRenderTarget(p0);
      this.tm.material.uniforms.alphaMap.value = this.pre.texture;
    }
    if (this.sfx) this.sfx.runInPlace('spatial', src, this._view, { depthTexture: this.hdr.depthTexture });
    if (this.bloom) this.bloom.render(r, null, src, 0, false);
    if (this.keepHDR) this.hdrPixels = this.readHDR(src);
    this.tm.material.uniforms.map.value = src.texture;
    const prev = r.getRenderTarget(); r.setRenderTarget(this.ldr); r.clear(); this.tm.render(r);
    let outRT = this.ldr;
    if (this.sfx) { this.ldr2 ||= new THREE.WebGLRenderTarget(this.w, this.h, { type: THREE.UnsignedByteType }); if (this.sfx.run('canvas', this.ldr, this.ldr2, this._view)) outRT = this.ldr2; }
    r.setRenderTarget(prev); return r.readRenderTargetPixelsAsync(outRT, 0, 0, this.w, this.h, this.pix).then(() => this.toCanvas());   // async: no stall while the GPU finishes
  }
  toCanvas() {
    // GL rows run bottom-up
    const W4 = this.w * 4, d = this.img.data;
    for (let y = 0; y < this.h; y++) d.set(this.pix.subarray((this.h - 1 - y) * W4, (this.h - y) * W4), y * W4);
    this.ctx.putImageData(this.img, 0, 0); this.frames++;
  }
  // the linear picture of a half-float target as Float32 RGBA, rows top-down; alpha from before the glow
  readHDR(src) {
    const W = this.w, H = this.h, r = this.r, n = W * H * 4;
    const half = new Uint16Array(n); r.readRenderTargetPixels(src, 0, 0, W, H, half);
    let alpha = null; if (this.transparent && this.pre) { alpha = new Uint16Array(n); r.readRenderTargetPixels(this.pre, 0, 0, W, H, alpha); }
    const out = new Float32Array(n), k = this.vp.exposure ?? 1, f = THREE.DataUtils.fromHalfFloat;
    for (let y = 0; y < H; y++) {
      const si = (H - 1 - y) * W * 4, di = y * W * 4;
      for (let i = 0; i < W * 4; i += 4) {
        const a = this.transparent ? Math.max(0, Math.min(1, f((alpha || half)[si + i + 3]))) : 1;
        out[di + i] = Math.max(0, f(half[si + i]) * k); out[di + i + 1] = Math.max(0, f(half[si + i + 1]) * k); out[di + i + 2] = Math.max(0, f(half[si + i + 2]) * k); out[di + i + 3] = a;
      }
    }
    return out;
  }
  // motion blur (Material and Baked lighting): the scene at several moments inside the shutter,
  // averaged in HDR before glow and tone mapping, like a real camera
  async renderBlurred(times, prepare) {
    const t0 = performance.now(); const r = this.r, W = this.w, H = this.h;
    if (!this.acc) {
      this.acc = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
      this.addQ = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { map: { value: null }, k: { value: 1 } }, vertexShader: VSQ, fragmentShader: 'uniform sampler2D map; uniform float k; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv) * k; }',
        depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }));
    }
    const prev = r.getRenderTarget(), ac = r.autoClear, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
    r.setRenderTarget(this.acc); r.setClearColor(0x000000, 0); r.clear(); r.setRenderTarget(prev);
    for (const t of times) {
      await prepare(t);
      const vc = this.camera(); this._view = vc; this.vp.drawHDR(this.hdr, vc, { baked: this.engine === 'baked', transparent: this.transparent });
      this.addQ.material.uniforms.map.value = (this.postFx ? this.vp.withoutUnrendered(() => this.postFx.apply(this.hdr, this.vp.postContext(vc, this.camNode))) : this.hdr).texture; this.addQ.material.uniforms.k.value = 1 / times.length;
      r.setRenderTarget(this.acc); r.autoClear = false; this.addQ.render(r); r.setRenderTarget(prev); r.autoClear = ac;
    }
    r.setClearColor(cc, ca);
    await this.post(this.acc);
    return { canvas: this.canvas, width: W, height: H, samples: times.length, denoiser: `motion blur, ${times.length} steps`, cancelled: false, seconds: (performance.now() - t0) / 1000, hdrPixels: this.keepHDR ? this.hdrPixels : null };
  }
  // the path tracer gets its own GL context (kept for the whole job), apart from the viewport's renderer state
  tracer() {
    if (!this.tr) { const c = document.createElement('canvas'); c.width = this.w; c.height = this.h; this.tr = new THREE.WebGLRenderer({ canvas: c, antialias: false, alpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' }); this.tr.setSize(this.w, this.h, false); }
    return this.tr;
  }
  async trace(view, { signal, onProgress, t0 }) {
    const r = this.tracer(), q = this.q, rs = P.doc.render, W = this.w, H = this.h;
    const sc = buildTraceScene(this.vp, { final: true }); if (this.transparent) sc.background = null;
    const cam = traceCamera(view, W / H, this.camNode && P.doc.scene.nodes[this.camNode.id] ? this.camNode : null, this.vp);
    if (!this.pt) { this.pt = newPathTracer(r); this.pt.renderToCanvas = false; this.pt.tiles.set(Math.ceil(W / 640), Math.ceil(H / 640)); this.pt.bounces = Math.max(4, q.bounces); this.pt.transmissiveBounces = Math.max(4, q.transmissive); this.pt.filterGlossyFactor = rs.filter_glossy ?? 0.5; this.pt.minSamples = 1; }
    const pt = this.pt; const gs = geoSig(sc);
    if (rs.persistent !== false && this.ptScene && gs === this.geo) {
      // same geometry: keep the BVH, refresh only what changed
      if (matSig(sc) !== this.mat) { const olds = [], news = []; this.ptScene.traverse((o) => { if (o.isMesh) olds.push(o); }); sc.traverse((o) => { if (o.isMesh) news.push(o); });
        olds.forEach((o, i) => { const a = Array.isArray(o.material) ? o.material : [o.material], b = Array.isArray(news[i].material) ? news[i].material : [news[i].material]; a.forEach((m, k) => { if (b[k] && m !== b[k] && m.type === b[k].type) m.copy(b[k]); }); });
        this.mat = matSig(sc); pt.updateMaterials(); }
      if (lightSig(sc) !== this.lights) { const old = []; this.ptScene.traverse((o) => { if (o.isLight || o.userData.lightTarget) old.push(o); }); old.forEach((o) => o.parent.remove(o));
        const add = []; sc.traverse((o) => { if (o.isLight) add.push(o); }); for (const L of add) { if (L.target && L.target.parent === sc) { L.target.userData.lightTarget = true; this.ptScene.add(L.target); } this.ptScene.add(L); }
        this.lights = lightSig(this.ptScene); pt.updateLights(); }
      const es = envSig() + this.transparent; if (es !== this.env) { this.ptScene.environment = sc.environment; this.ptScene.environmentIntensity = sc.environmentIntensity; this.ptScene.background = sc.background; this.ptScene.environmentRotation.copy(sc.environmentRotation); this.ptScene.backgroundRotation.copy(sc.backgroundRotation); this.ptScene.backgroundBlurriness = sc.backgroundBlurriness; this.ptScene.backgroundIntensity = sc.backgroundIntensity; this.env = es; pt.updateEnvironment(); }
      pt.setCamera(cam);
    } else {
      pt.setScene(sc, cam); this.ptScene = sc; this.geo = gs; this.mat = matSig(sc); this.lights = lightSig(sc); this.env = envSig() + this.transparent; this.rebuilds++;
    }
    pt.reset(); this.cam = cam;
    const limit = (rs.time_limit || 0) * 1000; const ts = performance.now(); let cancelled = false; const pacer = new GpuPacer(r.getContext());
    while (pt.samples < q.samples) {
      if (signal?.aborted) { cancelled = true; break; }
      await nextFrame(); const n = pacer.take();
      for (let k = 0; k < n && pt.samples < q.samples; k++) pt.renderSample();
      if (n) pacer.sent();
      if (limit && performance.now() - ts > limit) break;
      onProgress?.({ samples: pt.samples, total: q.samples, elapsed: (performance.now() - t0) / 1000 });
    }
    // stopped: the samples already sent finish first, without the window waiting for them
    if (cancelled) { while (pacer.q.length && !pacer.idle()) await nextFrame(); if (pt.samples < 1) { pacer.reset(); return { samples: 0, denoiser: 'none', cancelled, out: null }; } }
    pacer.reset();
    const tgt = pt.target; const color = new Float32Array(W * H * 4); await r.readRenderTargetPixelsAsync(tgt, 0, 0, W, H, color);
    let out = color, denoiser = 'none';
    if (q.denoise !== 'off' && !cancelled) {
      onProgress?.({ samples: pt.samples, total: q.samples, elapsed: (performance.now() - t0) / 1000, phase: 'Denoising…' });
      const net = q.denoise === 'ai' ? await oidn(q.small) : null;
      if (net) { const { albedo, normal } = await renderAOVs(r, this.ptScene, cam, W, H);
        try {   // Stop during the denoising: the noisy picture is kept
          const stop = new Promise((res) => { if (signal?.aborted) res(null); else signal?.addEventListener('abort', () => res(null), { once: true }); });
          const clean = await Promise.race([runOidn(net, color, albedo, normal, W, H), stop]);
          if (clean) { out = new Float32Array(clean); denoiser = 'OIDN'; } else { runOidn.abort?.(); cancelled = true; }
        } catch (e) { console.warn(e); out = gpuSmooth(r, tgt.texture, W, H, smoothFor(pt.samples), this.ptScene, cam); denoiser = 'Diffuser GPU denoiser'; } }
      else { out = gpuSmooth(r, tgt.texture, W, H, smoothFor(pt.samples), this.ptScene, cam); denoiser = 'Diffuser GPU denoiser'; }
    }
    this.showHDR(out, this.ptScene, cam, cancelled);
    return { samples: Math.floor(pt.samples), denoiser, cancelled, out };
  }
  // the HDR picture into this.hdr, then particle sprites and gas volumes (depth-tested against the scene)
  showHDR(out, depthScene, cam, quick = false) { return this.vp.withoutUnrendered(() => this.showHDRNow(out, depthScene, cam, quick)); }
  showHDRNow(out, depthScene, cam, quick) {
    const W = this.w, H = this.h;
    if (!this.dataTex || this.dataTex.image.width !== W) { this.dataTex?.dispose(); this.dataTex = new THREE.DataTexture(new Float32Array(W * H * 4), W, H, THREE.RGBAFormat, THREE.FloatType); this.raw = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { map: { value: this.dataTex } }, vertexShader: VSQ, fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv); }', depthWrite: false, depthTest: false })); }
    this.dataTex.image.data.set(out); this.dataTex.needsUpdate = true;
    const vr = this.r; const prev = vr.getRenderTarget(), ac = vr.autoClear;
    { const r = vr;
    r.setRenderTarget(this.hdr); r.autoClear = false; r.setClearColor(0x000000, 0); r.clear(); this.raw.render(r);
    r.clearDepth(); const sc2 = depthScene; sc2.overrideMaterial = depthOnly; const bg = sc2.background; sc2.background = null; r.render(sc2, cam); sc2.overrideMaterial = null; sc2.background = bg;
    const ps = new THREE.Scene(); const views = this.vp.fxViews().filter((f) => f.kind === 'quad' && f.group.visible); for (const f of views) { f.group.userData.back = f.group.parent; ps.add(f.group); }
    this.drawFur(sc2, cam, quick ? 4 : 16);
    r.setRenderTarget(this.hdr); r.render(ps, cam); for (const f of views) f.group.userData.back?.add(f.group);
    r.setRenderTarget(prev); r.autoClear = ac; }
  }
  // Fur over a traced picture: lit as in Material shading, hidden by the traced scene's depth, the average of several
  // draws shifted by fractions of a pixel (a real anti-aliasing: every strand keeps its true coverage)
  drawFur(depthScene, cam, K = 16) {
    const list = this.vp.furViews?.() || []; if (!list.length) return; const r = this.r, W = this.w, H = this.h, sc = this.vp.scene, L = 7;
    if (!this.furRT) {
      const rt = (o) => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, ...o }); this.furRT = rt({}); this.furAcc = rt({ type: THREE.FloatType, depthBuffer: false });
      const q = (blendDst, k, src) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { map: { value: src }, k: { value: k } }, vertexShader: VSQ, fragmentShader: 'uniform sampler2D map; uniform float k; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv) * k; }', depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: blendDst }));
      this.furAdd = q(THREE.OneFactor, 1, this.furRT.texture); this.furOver = q(THREE.OneMinusSrcAlphaFactor, 1, this.furAcc.texture);
    }
    this.furAdd.material.uniforms.k.value = 1 / K;
    const on = []; for (const m of list) { m.layers.enable(L); on.push(m); } sc.traverse((o) => { if (o.isLight && !o.layers.isEnabled(L)) { o.layers.enable(L); on.push(o); } });
    const c = (this.furCam ||= cam.clone()).copy(cam); const bg = sc.background, dbg = depthScene.background; const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.furAcc); r.clear(); const halton = (i, b) => { let f = 1, v = 0; while (i) { f /= b; v += f * (i % b); i = Math.floor(i / b); } return v - 0.5; };
    try {
      sc.background = null; depthScene.background = null;
      for (let k = 1; k <= K; k++) {
        c.projectionMatrix.copy(cam.projectionMatrix); const e = c.projectionMatrix.elements, jx = 2 * halton(k, 2) / W * 1.2, jy = 2 * halton(k, 3) / H * 1.2; if (cam.isOrthographicCamera) { e[12] += jx; e[13] += jy; } else { e[8] += jx; e[9] += jy; } c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.matrixWorld.copy(cam.matrixWorld); c.matrixWorldInverse.copy(cam.matrixWorldInverse); c.matrixWorldAutoUpdate = false;
        r.setRenderTarget(this.furRT); r.clear(); c.layers.enableAll(); c.layers.disable(TRACE_ONLY); depthScene.overrideMaterial = depthOnly; r.render(depthScene, c); depthScene.overrideMaterial = null;
        c.layers.set(L); r.render(sc, c); r.setRenderTarget(this.furAcc); this.furAdd.render(r);
      }
    } finally { sc.background = bg; depthScene.background = dbg; for (const o of on) o.layers.disable(L); r.setClearColor(cc, ca); }
    r.setRenderTarget(this.hdr); this.furOver.render(r);
  }
  // ---------- LuxCoreRender (0.10): the bundled CPU/GPU renderer, run by the desktop app ----------
  async luxTrace(view, { signal, onProgress, t0 }) {
    const q = this.q, rs = P.doc.render, W = this.w, H = this.h;
    const sc = buildTraceScene(this.vp, { final: true });
    const cam = traceCamera(view, W / H, this.camNode && P.doc.scene.nodes[this.camNode.id] ? this.camNode : null, this.vp);
    const { luxScene } = await import('./luxcore.js'); const { bridge } = await import('./bridge.js');
    this.luxJob ||= 'job-' + Math.random().toString(36).slice(2); this.luxSent ||= new Set();
    onProgress?.({ samples: 0, total: q.samples, elapsed: (performance.now() - t0) / 1000, phase: 'Sending the scene to LuxCoreRender…' });
    const job = await luxScene(sc, cam, { width: W, height: H, samples: q.samples, bounces: q.bounces, transmissive: q.transmissive, denoise: q.denoise !== 'off', timeLimit: rs.time_limit || 0,
      device: rs.lux_device || 'cpu', light: rs.lux_light || 'path', caustics: !!rs.lux_caustics, clamp: rs.lux_clamp ?? 0, sent: this.luxSent });
    this.luxNotes = job.notes; this.luxStats = job.stats;
    const onP = (m) => { if (m.job !== this.luxJob) return; if (m.type === 'warn') { this.luxNotes = [...(this.luxNotes || []), m.message]; if (/CUDA/.test(m.message) && !SET.lux_cuda_failed) setSetting('lux_cuda_failed', true); return; }
      onProgress?.({ samples: m.spp, total: q.samples, elapsed: (performance.now() - t0) / 1000, phase: m.phase === 'denoise' ? 'Denoising (OIDN)…' : m.phase === 'finish' ? 'Finishing…' : m.phase === 'prepare' ? (P.doc.render.lux_caustics ? 'LuxCoreRender: building the scene and tracing caustic photons…' : 'LuxCoreRender: building the scene…') : undefined }); };
    luxListeners.add(onP); const abort = () => bridge.luxStop(this.luxJob); signal?.addEventListener('abort', abort);
    let res;
    try { res = await bridge.luxRender(this.luxJob, { files: job.files, cfg: job.cfg, scn: job.scn, w: W, h: H, spp: q.samples, denoise: q.denoise !== 'off', noCuda: !!SET.lux_cuda_failed }); }
    finally { luxListeners.delete(onP); signal?.removeEventListener('abort', abort); }
    const px = new Float32Array(W * H * 4); px.set(new Float32Array(res.data.buffer.slice(res.data.byteOffset, res.data.byteOffset + W * H * 16)));
    // LuxCore lights with the world, which also shows behind; Diffuser's background can differ
    // (a colour, a sky, a hidden or blurred HDRI, a transparent film): swap it in where rays left the scene
    const { backgroundPixels } = await import('./luxcore.js');
    const env = sc.environment ? backgroundPixels({ tex: sc.environment, rot: sc.environmentRotation, k: sc.environmentIntensity ?? 1 }, cam, W, H) : null;
    const B = sc.background; const bg = this.transparent || !B ? null : backgroundPixels(B.isColor ? { color: B, k: sc.backgroundIntensity ?? 1 } : { tex: B, rot: sc.backgroundRotation, k: sc.backgroundIntensity ?? 1, blur: sc.backgroundBlurriness || 0 }, cam, W, H);
    for (let i = 0; i < W * H; i++) {
      const o = i * 4, a = Math.max(0, Math.min(1, px[o + 3])), k = 1 - a;
      // where nothing was hit the background is exact; only edge pixels swap the world light's share
      if (a < 1e-3) for (let c = 0; c < 3; c++) px[o + c] = bg ? bg[o + c] : 0;
      else if (a < 0.999) for (let c = 0; c < 3; c++) { let v = px[o + c] - (env ? k * env[o + c] : 0); if (bg) v += k * bg[o + c]; px[o + c] = Math.max(0, v); }
      px[o + 3] = this.transparent ? a : 1;
    }
    this.showHDR(px, sc, cam);
    const engine = { PATHCPU: 'CPU', BIDIRCPU: 'CPU, bidirectional', PATHOCL: 'GPU' }[res.engine] || res.engine;
    return { samples: Math.round(res.spp), denoiser: q.denoise !== 'off' ? `OIDN (LuxCoreRender ${engine})` : `none (LuxCoreRender ${engine})`, cancelled: !!signal?.aborted, out: px, notes: this.luxNotes || [] };
  }
  dispose() { for (const k of ['furRT', 'furAcc', 'furAdd', 'furOver']) this[k]?.dispose(); this.sfx?.dispose(); this.ldr2?.dispose(); if (this.luxJob) import('./bridge.js').then(({ bridge }) => bridge.luxEnd(this.luxJob)); try { this.pt?.dispose(); } catch { /* never drawn */ } this.hdr.dispose(); this.ldr.dispose(); this.tm.dispose(); this.bloom?.dispose(); this.postFx?.dispose(); this.raw?.dispose(); this.dataTex?.dispose(); this.acc?.dispose(); this.addQ?.dispose(); this.pre?.dispose(); this.copyQ?.dispose(); this.tr?.dispose(); this.tr?.forceContextLoss?.(); }
}

export async function renderStill(vp, { onProgress, signal } = {}) {
  const rs = P.doc.render; const t0 = performance.now();
  const w = Math.max(16, Math.round(rs.width * rs.scale / 100)), h = Math.max(16, Math.round(rs.height * rs.scale / 100));
  const engine = rs.engine === 'cycles' ? 'path' : (rs.engine || 'path');
  vp.beginRender();
  let fr = null;
  try {
    fr = new FrameRenderer(vp, { width: w, height: h, engine, transparent: rs.transparent, camera: rs.camera });
    await vp.prepareFrame(S.time, null, { signal });
    if (signal?.aborted) return { canvas: null, cancelled: true, samples: 0, seconds: (performance.now() - t0) / 1000, engine: fr.engine };
    if (engine === 'baked' && fr.engine === 'baked') onProgress?.({ samples: 0, total: 1, elapsed: 0, phase: 'Drawing with baked lighting…' });
    const res = await fr.render({ signal, onProgress }); if (!res.canvas) return { ...res, engine: fr.engine };
    const copy = document.createElement('canvas'); copy.width = w; copy.height = h; copy.getContext('2d').drawImage(res.canvas, 0, 0);
    return { ...res, canvas: copy, engine: fr.engine, seconds: (performance.now() - t0) / 1000 };
  } finally { fr?.dispose(); vp.endRender(); }
}
export { oidn as loadDenoiser };
// LuxCoreRender's progress messages, sent by the desktop app to whichever job asked
const luxListeners = new Set();
import('./bridge.js').then(({ bridge }) => bridge.onLuxProgress?.((m) => luxListeners.forEach((f) => f(m))));

// ---------- baked lighting (light maps) ----------
// Meshes that have a light map get it (and a UV2 set); lights are already inside the map, so they
// are removed; the sky still gives reflections. Returns the HDR picture as Float32 RGBA.
export function bakedScene(sc, lm, renderer) {
  const tex = lightmapTexture(lm);
  sc.traverse((o) => {
    const key = o.userData.src?.userData.lmKey; const uv = key && lm.uvs[key];
    if (!o.isMesh || !uv) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    if (g.attributes.position.count * 2 !== uv.length) return;
    g.setAttribute('uv1', new THREE.BufferAttribute(uv, 2)); o.geometry = g;
    const mats = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => { const c = m.clone(); c.lightMap = tex; c.lightMapIntensity = 1; return c; });
    o.material = Array.isArray(o.material) ? mats : mats[0];
  });
  const lights = []; sc.traverse((o) => { if (o.isLight) lights.push(o); }); lights.forEach((l) => l.parent?.remove(l));
  if (sc.environment && renderer) { const pm = new THREE.PMREMGenerator(renderer); sc.environment = pm.fromEquirectangular(sc.environment).texture; pm.dispose(); }
  return tex;
}
