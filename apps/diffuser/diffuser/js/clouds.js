// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Volumetric clouds (World ▸ Clouds): a layer of clouds between two heights, ray-marched in the sky.
// One shader, written in the subset that GLSL and Godot's shading language share, draws them in three places:
//   - the viewport and Material renders (a sky dome around the camera, three.js),
//   - Godot (a Sky with a sky shader: same code, same numbers),
//   - and it sets the closest native clouds elsewhere: Unreal's Volumetric Cloud and a Blender world (see the exporters).
// Path-traced renders (Rendered shading, the path tracer, LuxCoreRender) get them as the background picture: the sky
// and clouds drawn once into a panorama (cloudPanorama).
import * as THREE from 'three';
import { P } from './doc.js';
import { S } from './state.js';

export const CLOUD_DEFAULTS = { enabled: false, coverage: 0.45, density: 1, height: 1500, thickness: 800, scale: 1, wind_dir: 30, wind_speed: 6, color: '#ffffff', shadow: '#76849a' };
export const clouds = () => { const w = P.doc.world; return (w.clouds = { ...CLOUD_DEFAULTS, ...(w.clouds || {}) }); };

// ---- the shared code (GLSL ES 3 and Godot 4 shading language) ----
const CORE = `
float cl_hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cl_noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cl_hash(i + vec3(0.0, 0.0, 0.0)), cl_hash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(cl_hash(i + vec3(0.0, 1.0, 0.0)), cl_hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(cl_hash(i + vec3(0.0, 0.0, 1.0)), cl_hash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(cl_hash(i + vec3(0.0, 1.0, 1.0)), cl_hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float cl_fbm(vec3 p) { float a = 0.5; float s = 0.0; for (int i = 0; i < 5; i++) { s += a * cl_noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
float cl_density(vec3 p, float h01, float tm) {
  float shape = cl_fbm(p * cl_scale / 1800.0 + cl_wind * tm);
  float d = smoothstep(1.0 - cl_coverage, 1.0 - cl_coverage + 0.25, shape);
  d *= smoothstep(0.0, 0.2, h01) * smoothstep(1.0, 0.6, h01);   // rounded bottoms and tops
  return d * cl_density_k;
}
// the clouds seen along direction dir from the ground: rgb (already lit), a (how much they cover what is behind)
vec4 cl_clouds(vec3 dir, vec3 sun, float tm) {   // tm: seconds (Godot's TIME only exists inside sky())
  if (dir.y < 0.01) return vec4(0.0);
  float t0 = cl_height / dir.y; float t1 = (cl_height + cl_thickness) / dir.y;
  const int STEPS = 28; float dt = (t1 - t0) / float(STEPS);
  float trans = 1.0; vec3 col = vec3(0.0);
  float phase = 0.9 + 0.6 * pow(max(dot(dir, sun), 0.0), 8.0);   // brighter towards the sun (silver lining)
  for (int i = 0; i < STEPS; i++) {
    float t = t0 + (float(i) + 0.5) * dt; vec3 p = dir * t; float h01 = (p.y - cl_height) / cl_thickness;
    float d = cl_density(p, h01, tm);
    if (d > 0.001) {
      float toward = cl_density(p + sun * cl_thickness * 0.35, clamp(h01 + sun.y * 0.35, 0.0, 1.0), tm);   // one step towards the sun: self-shadow
      vec3 lit = mix(cl_shadow, cl_color, clamp(h01 * 0.4 + 0.75 - toward * 0.3, 0.0, 1.0)) * phase;
      float a = 1.0 - exp(-d * dt * 0.004);
      col += trans * a * lit; trans *= 1.0 - a;
      if (trans < 0.02) break;
    }
  }
  float fade = smoothstep(0.01, 0.12, dir.y);   // thin out towards the horizon (distance haze)
  return vec4(col, (1.0 - trans) * fade);
}`;

const GLSL_HEAD = `uniform float cl_time; uniform float cl_coverage; uniform float cl_density_k; uniform float cl_height; uniform float cl_thickness; uniform float cl_scale;
uniform vec3 cl_wind; uniform vec3 cl_color; uniform vec3 cl_shadow; uniform vec3 cl_sun;`;

/** the wind as a velocity (m/s, horizontal) and the sun direction (towards the sun) of the scene */
function windOf(c) { const a = (c.wind_dir || 0) * Math.PI / 180; return [Math.cos(a) * (c.wind_speed || 0) / 1800 * (c.scale || 1), 0, Math.sin(a) * (c.wind_speed || 0) / 1800 * (c.scale || 1)]; }
export function sunDirection() {
  const sun = Object.values(P.doc.scene?.nodes || {}).find((n) => n.type === 'DirectionalLight3D' && n.visible !== false);
  if (!sun) return [0.35, 0.75, 0.55];
  const r = (sun.rot || [0, 0, 0]).map((d) => d * Math.PI / 180), e = new THREE.Euler(r[0], r[1], r[2], 'YXZ');
  return new THREE.Vector3(0, 0, 1).applyEuler(e).normalize().toArray();   // a light shines along -Z: the sun is the other way
}

// ---------------------------------------------------------------- viewport (three.js)
/** An orthographic view has parallel rays, which all see one point of the sky. Diffuser shows the sky there as this lens
 *  would (tan of half of 50 degrees, the perspective view's), in every place that draws it: here, the path tracer, LuxCore. */
export const ORTHO_SKY_TAN = Math.tan(25 * Math.PI / 180);
// a full-screen quad; vDir: the world direction of the sky behind each pixel, for both kinds of camera
const SKY_VS = `varying vec3 vDir; void main(){
  vec2 k = vec2(1.0 / projectionMatrix[0][0], 1.0 / projectionMatrix[1][1]);
  vec3 v = projectionMatrix[3][3] > 0.5 ? vec3(position.x * ${ORTHO_SKY_TAN.toFixed(6)} * k.x / k.y, position.y * ${ORTHO_SKY_TAN.toFixed(6)}, -1.0)
    : vec3((position.xy + projectionMatrix[2].xy) * k, -1.0);
  vDir = v * mat3(viewMatrix);   // = transpose(view rotation) * v
  gl_Position = vec4(position.xy, 0.9999, 1.0); }`;
let backdrop = null;
/** three draws a sky or HDRI background as a cube of one metre around the camera: in an orthographic view that is a small
 *  box in the middle of a black screen. This draws it as a full-screen quad there instead, on every render of `scene`. */
export function orthoSky(scene, layered = () => []) {
  backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthWrite: false, depthTest: false,
    uniforms: { map: { value: null }, k: { value: 1 }, rot: { value: 0 } }, vertexShader: SKY_VS,
    fragmentShader: `uniform sampler2D map; uniform float k; uniform float rot; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); float c = cos(rot), s = sin(rot); d = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        gl_FragColor = vec4(textureLod(map, uv, 0.0).rgb * k, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  backdrop.name = '__backdrop'; backdrop.frustumCulled = false; backdrop.renderOrder = -1001; backdrop.userData.sky = true; backdrop.raycast = () => {}; backdrop.visible = false; scene.add(backdrop);
  let bg = null, domeWas = null, off = [];
  scene.onBeforeRender = (r, sc, cam) => {
    const t = scene.background; const plain = !scene.overrideMaterial;
    if (dome && dome.visible && !plain) { domeWas = dome; dome.visible = false; }   // override passes (depth) would draw the quads as a plane in the scene
    if (!plain) for (const m of layered()) if (m.visible) { m.visible = false; off.push(m); }   // fur layers: the surface under them is enough
    if (cam.isOrthographicCamera && plain && t?.isTexture && t.mapping === THREE.EquirectangularReflectionMapping) {
      bg = t; const u = backdrop.material.uniforms; u.map.value = t; u.k.value = scene.backgroundIntensity ?? 1; u.rot.value = scene.backgroundRotation?.y || 0;
      scene.background = null; backdrop.visible = true;
    }
  };
  scene.onAfterRender = () => { if (bg) { scene.background = bg; bg = null; backdrop.visible = false; } if (domeWas) { domeWas.visible = true; domeWas = null; } for (const m of off) m.visible = true; off = []; };
}
let dome = null;
/** puts the cloud dome in `scene` (or takes it out) to match World ▸ Clouds; `show` false hides it (Solid shading).
 *  It follows the camera and the timeline on every draw, so the viewport, Material renders and videos all get it. */
export function updateCloudDome(scene, show = true) {
  const c = clouds();
  if (!c.enabled || !show) { dome?.parent?.remove(dome); return false; }
  if (!dome) {
    // drawn first among the opaque objects (right after the background), blended over it; everything else covers it
    const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { cl_time: { value: 0 }, cl_coverage: { value: 0 }, cl_density_k: { value: 1 }, cl_height: { value: 1500 }, cl_thickness: { value: 800 }, cl_scale: { value: 1 },
        cl_wind: { value: new THREE.Vector3() }, cl_color: { value: new THREE.Color() }, cl_shadow: { value: new THREE.Color() }, cl_sun: { value: new THREE.Vector3() } },
      vertexShader: SKY_VS,
      fragmentShader: `${GLSL_HEAD}\nvarying vec3 vDir;\n${CORE}\nvoid main(){ vec4 c = cl_clouds(normalize(vDir), normalize(cl_sun), cl_time); gl_FragColor = vec4(c.rgb / max(c.a, 1e-4), c.a); }` });
    dome = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); dome.name = '__clouds'; dome.frustumCulled = false; dome.renderOrder = -1000;
    dome.userData.sky = true; dome.raycast = () => {};   // shows in renders, but isn't traced, picked or exported
    dome.onBeforeRender = () => { const u = dome.material.uniforms; u.cl_time.value = S.time || 0; u.cl_sun.value.fromArray(sunDirection()); };
  }
  if (dome.parent !== scene) scene.add(dome);
  const u = dome.material.uniforms; u.cl_coverage.value = c.coverage; u.cl_density_k.value = c.density; u.cl_height.value = c.height; u.cl_thickness.value = c.thickness;
  u.cl_scale.value = c.scale; u.cl_wind.value.fromArray(windOf(c)); u.cl_color.value.set(c.color); u.cl_shadow.value.set(c.shadow);
  return true;
}

// ---------------------------------------------------------------- path tracers: a panorama of the sky with the clouds
let pano = null;
/** the background as an equirectangular HDR picture (sky or colour, clouds on top) for the path tracers, or null when
 *  clouds are off. Drawn on the GPU and read back once per change (a still, or each frame of a video as the wind moves). */
export function cloudPanorama(renderer, W) {
  const c = clouds(); if (!c.enabled || !renderer) return null;
  const sun = sunDirection(); const tm = Math.round((S.time || 0) * 30) / 30;
  const key = JSON.stringify([c, W.background, W.sky_top, W.sky_horizon, W.bg, sun, tm]);
  if (pano?.key === key) return pano.tex;
  const w = 1024, h = 512;
  pano ||= { rt: new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: false }), scene: new THREE.Scene(), cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mat: null };
  if (!pano.mat) {
    pano.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false,
      uniforms: { cl_time: { value: 0 }, cl_coverage: { value: 0 }, cl_density_k: { value: 1 }, cl_height: { value: 1500 }, cl_thickness: { value: 800 }, cl_scale: { value: 1 },
        cl_wind: { value: new THREE.Vector3() }, cl_color: { value: new THREE.Color() }, cl_shadow: { value: new THREE.Color() }, cl_sun: { value: new THREE.Vector3() },
        sky_top: { value: new THREE.Color() }, sky_horizon: { value: new THREE.Color() }, cl_flat: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // three's equirectangular layout: u = atan(z, x) / 2pi + 0.5, v = asin(y) / pi + 0.5
      fragmentShader: `${GLSL_HEAD}\nuniform vec3 sky_top; uniform vec3 sky_horizon; uniform float cl_flat; varying vec2 vUv;\n${CORE}\nvoid main(){
        float phi = (vUv.x - 0.5) * 6.2831853; float th = (vUv.y - 0.5) * 3.1415927;
        vec3 d = vec3(cos(th) * cos(phi), sin(th), cos(th) * sin(phi));
        vec3 col = cl_flat > 0.5 ? sky_top : (d.y >= 0.0 ? mix(sky_horizon, sky_top, sqrt(clamp(d.y, 0.0, 1.0))) : sky_horizon * 0.6);
        vec4 c = cl_clouds(d, normalize(cl_sun), cl_time);
        gl_FragColor = vec4(mix(col, c.rgb / max(c.a, 1e-4), c.a), 1.0); }` });
    pano.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pano.mat));
  }
  const u = pano.mat.uniforms; const sky = W.background === 'sky';
  u.cl_coverage.value = c.coverage; u.cl_density_k.value = c.density; u.cl_height.value = c.height; u.cl_thickness.value = c.thickness; u.cl_scale.value = c.scale;
  u.cl_wind.value.fromArray(windOf(c)); u.cl_color.value.set(c.color); u.cl_shadow.value.set(c.shadow); u.cl_sun.value.fromArray(sun); u.cl_time.value = tm;
  u.sky_top.value.set(sky ? W.sky_top : W.bg); u.sky_horizon.value.set(sky ? (W.sky_horizon || '#b9c6d6') : W.bg); u.cl_flat.value = sky ? 0 : 1;
  const prev = renderer.getRenderTarget(); const tmp = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(pano.rt); renderer.render(pano.scene, pano.cam); renderer.setRenderTarget(prev); renderer.toneMapping = tmp;
  const px = new Float32Array(w * h * 4); renderer.readRenderTargetPixels(pano.rt, 0, 0, w, h, px);
  pano.tex?.dispose();
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat, THREE.FloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace;
  t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  pano.tex = t; pano.key = key; return t;
}

// ---------------------------------------------------------------- Godot: a sky shader with the same clouds
/** shader_type sky code: the world's sky gradient (or background colour) with the clouds on top, lit by the scene's first sun */
export function godotSkyShader(W) {
  const c = clouds(), hex = (h) => { const v = new THREE.Color(h); return `vec3(${v.r.toFixed(4)}, ${v.g.toFixed(4)}, ${v.b.toFixed(4)})`; };   // Godot's source_color: sRGB values
  const sky = W.background === 'sky';
  return `// Volumetric clouds from Diffuser (World ▸ Clouds). The same shader Diffuser draws them with.
shader_type sky;
uniform vec3 sky_top : source_color = ${hex(sky ? W.sky_top : W.bg)};
uniform vec3 sky_horizon : source_color = ${hex(sky ? (W.sky_horizon || '#b9c6d6') : W.bg)};
uniform vec3 ground : source_color = ${hex('#3a3530')};
uniform float cl_coverage : hint_range(0.0, 1.0) = ${c.coverage};
uniform float cl_density_k : hint_range(0.0, 4.0) = ${c.density};
uniform float cl_height = ${c.height};
uniform float cl_thickness = ${c.thickness};
uniform float cl_scale = ${c.scale};
uniform vec3 cl_wind = vec3(${windOf(c).map((v) => v.toFixed(6)).join(', ')});
uniform vec3 cl_color : source_color = ${hex(c.color)};
uniform vec3 cl_shadow : source_color = ${hex(c.shadow)};
uniform vec3 cl_sun_fallback = vec3(${sunDirection().map((v) => v.toFixed(4)).join(', ')});
${CORE}
void sky() {
  vec3 d = EYEDIR;
  vec3 col = d.y >= 0.0 ? mix(sky_horizon, sky_top, sqrt(clamp(d.y, 0.0, 1.0))) : mix(sky_horizon, ground, clamp(-d.y * 4.0, 0.0, 1.0));
  vec3 sun = LIGHT0_ENABLED ? LIGHT0_DIRECTION : normalize(cl_sun_fallback);
  vec4 c = cl_clouds(d, sun, TIME);
  COLOR = mix(col, c.rgb / max(c.a, 1e-4), c.a);
}
`;
}

/** what the other exporters need: plain numbers */
export function cloudSettings() { const c = clouds(); return c.enabled ? { ...c, wind: windOf(c), sun: sunDirection() } : null; }
