// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Material-shading post effects (Godot's Environment and CameraAttributes): ambient occlusion
// (GTAO), screen-space reflections, volumetric-style height fog and depth of field. They run
// on the HDR picture with its depth, before glow and tone mapping, in the viewport and in
// Material / Baked lighting renders and videos. AO, reflections and fog live in doc.world (ao, ssr,
// fog); depth of field belongs to the Camera3D looked through (props dof, f_stop, focus_distance,
// focus_node, dof_near_transition, dof_far_transition), like Godot's CameraAttributes.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

export const POST_DEFAULTS = {
  ao: { enabled: false, radius: 0.5, intensity: 1, falloff: 1 },
  ssr: { enabled: false, intensity: 1, max_distance: 8, thickness: 0.3 },
  fog: { enabled: false, density: 0.03, albedo: '#ffffff', anisotropy: 0.2, emission: '#000000', emission_energy: 1, height: 0, height_falloff: 0, length: 64 },
};
export const postSettings = (w) => Object.fromEntries(Object.entries(POST_DEFAULTS).map(([k, d]) => [k, { ...d, ...(w[k] || {}) }]));
// SDFGI darkens creases and contact areas by itself in Godot: with GI = SDFGI the preview (and Material renders)
// run the AO pass even when World › Ambient occlusion is off, with its settings or soft defaults. Exports unchanged.
export const previewWorld = (w) => (w?.gi?.mode !== 'sdfgi' || w.ao?.enabled) ? w : { ...w, ao: { ...POST_DEFAULTS.ao, intensity: 0.6, ...(w.ao || {}), enabled: true } };
export const postActive = (w, dof = null) => ['ao', 'ssr', 'fog'].some((k) => w[k]?.enabled) || !!dof;

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const VIEWPOS = `
uniform sampler2D tDepth; uniform mat4 projInv;
vec3 viewPos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 v = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return v.xyz / v.w; }`;

// ---------- fog: exponential height fog lit by the sun (Henyey-Greenstein) and the sky ----------
const FOG_FS = `${VIEWPOS}
uniform sampler2D tColor; uniform mat4 camWorld; uniform vec3 camPos;
uniform float density, falloff, baseY, fogLen, g; uniform vec3 albedo, emission, sunDir, sunCol, ambCol;
varying vec2 vUv;
void main(){
  vec4 c = texture2D(tColor, vUv); float d = texture2D(tDepth, vUv).x;
  vec3 vp = viewPos(vUv); vec3 wp = (camWorld * vec4(vp, 1.0)).xyz;
  vec3 dir = normalize(wp - camPos); float s = d >= 0.99999 ? fogLen : min(length(wp - camPos), fogLen * 4.0);
  // optical depth along the ray of density * exp(-falloff * (y - baseY)), above baseY
  float y0 = max(camPos.y - baseY, 0.0), dy = dir.y * s; float tau;
  if (falloff * abs(dy) < 1e-3) tau = density * exp(-falloff * y0) * s;
  else tau = density * exp(-falloff * y0) * (1.0 - exp(-falloff * dy)) / (falloff * dy) * s;
  tau = min(tau, 60.0); float T = exp(-tau);
  // Henyey-Greenstein phase (normalised: 1/4π when isotropic), like Godot's volumetric fog
  float cosT = dot(dir, sunDir); float g2 = g * g; float hg = (1.0 - g2) / (12.566371 * pow(max(1e-4, 1.0 + g2 - 2.0 * g * cosT), 1.5));
  vec3 Lin = albedo * (ambCol + sunCol * hg) + emission;
  gl_FragColor = vec4(c.rgb * T + Lin * (1.0 - T), c.a + (1.0 - c.a) * (1.0 - T));
}`;

// ---------- depth of field: thin-lens circle of confusion, then a disc gather ----------
const COC_FS = `${VIEWPOS}
uniform sampler2D tColor; uniform float focus, lensK, maxCoc, nearT, farT, isPersp; varying vec2 vUv;
void main(){
  vec3 vp = viewPos(vUv); float z = isPersp > 0.5 ? max(1e-3, -vp.z) : focus;
  float coc = lensK * (z - focus) / z;   // signed, in pixels: + far, - near
  if (farT > 0.0 && z > focus) coc *= smoothstep(0.0, farT, z - focus);
  if (nearT > 0.0 && z < focus) coc *= smoothstep(0.0, nearT, focus - z);
  coc = clamp(coc, -maxCoc, maxCoc);
  gl_FragColor = vec4(texture2D(tColor, vUv).rgb, coc);
}`;
const BOKEH_FS = `
uniform sampler2D tCoc; uniform vec2 px; uniform float maxCoc; varying vec2 vUv;
const int N = 56;
void main(){
  vec4 c0 = texture2D(tCoc, vUv); float r0 = abs(c0.a);
  vec3 acc = c0.rgb; float wsum = 1.0;
  float R = max(r0, maxCoc * 0.5);
  for (int i = 1; i < N; i++) {
    float fi = float(i); float rr = sqrt(fi / float(N)) * R; float th = fi * 2.39996323;
    vec2 o = vec2(cos(th), sin(th)) * rr;
    vec4 s = texture2D(tCoc, vUv + o * px); float rs = abs(s.a);
    // a sample counts where its own blur reaches this pixel; in-focus pixels behind don't bleed forward
    float w = smoothstep(rr - 1.0, rr + 1.0, rs);
    if (s.a > c0.a + 2.0 && c0.a > -0.5) w *= smoothstep(rr - 1.0, rr + 1.0, r0);
    acc += s.rgb * w; wsum += w;
  }
  gl_FragColor = vec4(acc / wsum, texture2D(tCoc, vUv).a);
}`;
const COPY_FS = 'uniform sampler2D tColor; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tColor, vUv); }';

// ---------- screen-space reflections: normals, roughness and metalness from a material pass ----------
const SSR_FS = `${VIEWPOS}
uniform sampler2D tColor, tGbuf, tGdepth; uniform mat4 proj; uniform float intensity, maxDist, thick; uniform vec2 px; varying vec2 vUv;
vec3 decodeN(vec2 f){ f = f * 2.0 - 1.0; vec3 n = vec3(f.x, f.y, 1.0 - abs(f.x) - abs(f.y)); float t = max(-n.z, 0.0); n.x += n.x >= 0.0 ? -t : t; n.y += n.y >= 0.0 ? -t : t; return normalize(n); }
vec2 toUv(vec3 v){ vec4 p = proj * vec4(v, 1.0); return p.xy / p.w * 0.5 + 0.5; }
void main(){
  vec4 c = texture2D(tColor, vUv); vec4 gb = texture2D(tGbuf, vUv);
  float d = texture2D(tDepth, vUv).x; float rough = gb.b, metal = gb.a;
  if (d >= 0.99999 || rough > 0.65 || gb.r + gb.g == 0.0) { gl_FragColor = vec4(0.0); return; }
  vec3 P = viewPos(vUv);
  // something in front of the surface that has no material here (fur): it is not what the normals belong to, so it doesn't mirror
  vec4 gp = projInv * vec4(vUv * 2.0 - 1.0, texture2D(tGdepth, vUv).x * 2.0 - 1.0, 1.0); float gz = gp.z / gp.w; if (P.z - gz > 0.004 * abs(gz) + 2.0 * fwidth(gz) + 0.002) { gl_FragColor = vec4(0.0); return; }
  vec3 N = decodeN(gb.rg); vec3 V = normalize(P); vec3 R = reflect(V, N);
  float F = mix(0.04, 1.0, metal) + (1.0 - mix(0.04, 1.0, metal)) * pow(1.0 - max(0.0, dot(-V, N)), 5.0);
  float k = F * pow(1.0 - rough / 0.65, 2.0) * intensity; if (k < 0.01) { gl_FragColor = vec4(0.0); return; }
  // start a little off the surface, with a per-pixel jitter so the steps don't band
  vec3 P0 = P + N * 0.01 * max(1.0, -P.z * 0.05); float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 hit = vec3(0.0); float found = 0.0; vec3 q = P0; float stepL = maxDist / 64.0; vec3 lastQ = P0;
  for (int i = 0; i < 64; i++) {
    float fi = float(i) + jit; q = P0 + R * stepL * fi * (1.0 + fi * 0.02); vec2 uv = toUv(q);
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
    float sz = viewPos(uv).z; float diff = sz - q.z;
    if (diff > 0.0 && diff < thick) {
      vec3 a = lastQ, b = q;   // refine
      for (int j = 0; j < 5; j++) { vec3 m = (a + b) * 0.5; vec2 mu = toUv(m); if (viewPos(mu).z - m.z > 0.0) b = m; else a = m; }
      hit = b; found = 1.0; break;
    }
    lastQ = q;
  }
  if (found < 0.5) { gl_FragColor = vec4(0.0); return; }
  vec2 huv = toUv(hit); vec2 e = smoothstep(0.0, 0.1, huv) * smoothstep(0.0, 0.1, 1.0 - huv);
  float fade = e.x * e.y * (1.0 - smoothstep(0.6, 1.0, length(hit - P) / maxDist));
  // metals tint what they reflect with their own colour (taken from the picture's hue there)
  vec3 tint = mix(vec3(1.0), c.rgb / max(max(c.r, max(c.g, c.b)), 1e-3), metal);
  gl_FragColor = vec4(texture2D(tColor, huv).rgb * tint, clamp(k * fade, 0.0, 1.0));
}`;
// the reflections, blurred more on rougher surfaces (and to hide missed rays), over the picture
const SSR_MIX_FS = `
uniform sampler2D tColor, tRefl, tGbuf; uniform vec2 px; varying vec2 vUv;
void main(){
  vec4 c = texture2D(tColor, vUv); float rough = texture2D(tGbuf, vUv).b; float rad = 1.5 + rough * 10.0;
  vec4 acc = vec4(0.0); float ws = 0.0;
  for (int i = 0; i < 16; i++) { float fi = float(i); float rr = sqrt((fi + 0.5) / 16.0) * rad; float th = fi * 2.39996323;
    vec4 s = texture2D(tRefl, vUv + vec2(cos(th), sin(th)) * rr * px); float w = 1.0; acc += vec4(s.rgb * s.a, s.a) * w; ws += w; }
  acc /= ws; vec3 refl = acc.a > 1e-4 ? acc.rgb / acc.a : vec3(0.0);
  gl_FragColor = vec4(mix(c.rgb, refl, clamp(acc.a, 0.0, 1.0)), c.a);
}`;

export class PostFX {
  constructor(renderer) {
    this.r = renderer; this.w = 1; this.h = 1; this.gtao = null; this.gtaoPersp = null;
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.a = rt(); this.b = rt(); this.coc = rt();
    this.gbuf = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: true, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
    const q = (fs, u) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false }));
    const U = () => ({ tDepth: { value: null }, projInv: { value: new THREE.Matrix4() } });
    this.fog = q(FOG_FS, { ...U(), tColor: { value: null }, camWorld: { value: new THREE.Matrix4() }, camPos: { value: new THREE.Vector3() }, density: { value: 0 }, falloff: { value: 0 }, baseY: { value: 0 }, fogLen: { value: 64 }, g: { value: 0 },
      albedo: { value: new THREE.Color() }, emission: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(0, 0, 0) }, ambCol: { value: new THREE.Color() } });
    this.cocQ = q(COC_FS, { ...U(), tColor: { value: null }, focus: { value: 5 }, lensK: { value: 0 }, maxCoc: { value: 16 }, nearT: { value: 0 }, farT: { value: 0 }, isPersp: { value: 1 } });
    this.bokeh = q(BOKEH_FS, { tCoc: { value: null }, px: { value: new THREE.Vector2() }, maxCoc: { value: 16 } });
    this.ssrMix = q(SSR_MIX_FS, { tColor: { value: null }, tRefl: { value: null }, tGbuf: { value: null }, px: { value: new THREE.Vector2() } });
    this.refl = rt();
    this.ssr = q(SSR_FS, { ...U(), tColor: { value: null }, tGbuf: { value: null }, tGdepth: { value: null }, proj: { value: new THREE.Matrix4() }, intensity: { value: 1 }, maxDist: { value: 8 }, thick: { value: 0.3 }, px: { value: new THREE.Vector2() } });
    this.copy = q(COPY_FS, { tColor: { value: null } });
    this.gbMats = new WeakMap();
  }
  setSize(w, h) {
    if (w === this.w && h === this.h) return; this.w = w; this.h = h;
    for (const t of [this.a, this.b, this.coc, this.gbuf, this.refl]) t.setSize(w, h); this.gtao?.setSize(w, h);
  }
  // runs the enabled effects on src (a render target with a depthTexture); returns the target with the result
  // ctx: { world, scene, camera, hide(fn) (hides what must not take part: sprites, editor helpers), sun:{dir,color}, amb:Color, dof:{focus, fstop, near, far}|null }
  apply(src, ctx) {
    const W = postSettings(ctx.world); const r = this.r; const cam = ctx.camera;
    this.setSize(src.width, src.height);
    let cur = src; const other = () => (cur === this.a ? this.b : this.a);
    const prevRT = r.getRenderTarget(), ac = r.autoClear; r.autoClear = true;
    const run = (quad, out) => { r.setRenderTarget(out); quad.render(r); };
    const persp = !!cam.isPerspectiveCamera;
    // ambient occlusion: GTAO renders its own normals (sprites and helpers hidden)
    if (W.ao.enabled) {
      if (!this.gtao || this.gtaoPersp !== persp) { this.gtao?.dispose(); this.gtao = new GTAOPass(ctx.scene, cam, this.w, this.h); this.gtaoPersp = persp; }
      const g = this.gtao; g.scene = ctx.scene; g.camera = cam; g.setSize(this.w, this.h);
      g.updateGtaoMaterial({ radius: Math.max(0.01, W.ao.radius), distanceFallOff: Math.max(0, Math.min(1, W.ao.falloff)), thickness: 1, scale: 1, samples: 16 });
      g.blendIntensity = Math.max(0, Math.min(1, W.ao.intensity));
      if (g.gtaoMaterial.defines.PERSPECTIVE_CAMERA !== (persp ? 1 : 0)) { g.gtaoMaterial.defines.PERSPECTIVE_CAMERA = persp ? 1 : 0; g.gtaoMaterial.needsUpdate = true; }
      const out = other(); ctx.hide(() => g.render(r, out, cur)); cur = out;
    }
    const setView = (u) => { u.tDepth.value = src.depthTexture; u.projInv.value.copy(cam.projectionMatrixInverse); };
    // reflections: normals, roughness and metalness of every opaque surface, then a ray march in view space
    if (W.ssr.enabled) {
      ctx.hide(() => this.renderGbuf(ctx.scene, cam));
      const u = this.ssr.material.uniforms; setView(u); u.tColor.value = cur.texture; u.tGbuf.value = this.gbuf.texture; u.tGdepth.value = this.gbuf.depthTexture; u.proj.value.copy(cam.projectionMatrix);
      u.intensity.value = W.ssr.intensity; u.maxDist.value = Math.max(0.5, W.ssr.max_distance); u.thick.value = Math.max(0.01, W.ssr.thickness); u.px.value.set(1 / this.w, 1 / this.h);
      run(this.ssr, this.refl);
      const m = this.ssrMix.material.uniforms; m.tColor.value = cur.texture; m.tRefl.value = this.refl.texture; m.tGbuf.value = this.gbuf.texture; m.px.value.set(1 / this.w, 1 / this.h);
      const out = other(); run(this.ssrMix, out); cur = out;
    }
    if (W.fog.enabled) {
      const u = this.fog.material.uniforms; setView(u); u.tColor.value = cur.texture; u.camWorld.value.copy(cam.matrixWorld); u.camPos.value.setFromMatrixPosition(cam.matrixWorld);
      u.density.value = Math.max(0, W.fog.density); u.falloff.value = Math.max(0, W.fog.height_falloff); u.baseY.value = W.fog.height || 0; u.fogLen.value = Math.max(1, W.fog.length); u.g.value = Math.max(-0.95, Math.min(0.95, W.fog.anisotropy));
      u.albedo.value.set(W.fog.albedo).convertSRGBToLinear(); u.emission.value.set(W.fog.emission).convertSRGBToLinear().multiplyScalar(W.fog.emission_energy ?? 1);
      if (ctx.sun) { u.sunDir.value.copy(ctx.sun.dir); u.sunCol.value.copy(ctx.sun.color); } else u.sunCol.value.setRGB(0, 0, 0);
      u.ambCol.value.copy(ctx.amb || new THREE.Color(0.3, 0.3, 0.3));
      const out = other(); run(this.fog, out); cur = out;
    }
    if (ctx.dof) {
      const u = this.cocQ.material.uniforms; setView(u); u.tColor.value = cur.texture;
      const D = ctx.dof; const F = Math.max(0.05, D.focus);
      // thin lens on a 24 mm-high sensor: focal length from the field of view, aperture = f / N
      const fov = persp ? cam.fov * Math.PI / 180 : 0.6; const sensor = 0.024; const f = sensor / 2 / Math.tan(fov / 2); const A = f / Math.max(0.3, D.fstop);
      u.focus.value = F; u.lensK.value = (A * f / Math.max(1e-4, F - f)) / sensor * this.h;
      const maxCoc = Math.max(2, Math.round(this.h / 1080 * 24)); u.maxCoc.value = maxCoc; u.nearT.value = D.near || 0; u.farT.value = D.far || 0; u.isPersp.value = persp ? 1 : 0;
      run(this.cocQ, this.coc);
      const b = this.bokeh.material.uniforms; b.tCoc.value = this.coc.texture; b.px.value.set(1 / this.w, 1 / this.h); b.maxCoc.value = maxCoc;
      const out = other(); run(this.bokeh, out); cur = out;
    }
    r.setRenderTarget(prevRT); r.autoClear = ac;
    return cur;
  }
  copyTo(src, dst) { const r = this.r, p = r.getRenderTarget(); this.copy.material.uniforms.tColor.value = src.texture; r.setRenderTarget(dst); this.copy.render(r); r.setRenderTarget(p); }
  // the material pass for reflections: octahedral normal (rg), roughness (b), metalness (a)
  renderGbuf(scene, cam) {
    const r = this.r; const swapped = []; const bg = scene.background; scene.background = null;
    scene.traverse((o) => {
      if (!o.isMesh || !o.visible) return; const m = o.material; if (Array.isArray(m)) return;
      if (!m || m.transparent || m.visible === false) { if (o.visible) { o.visible = false; swapped.push([o, null]); } return; }
      let gm = this.gbMats.get(m);
      if (!gm) {
        gm = new THREE.MeshNormalMaterial({ side: m.side }); const U = { uRough: { value: 1 }, uMetal: { value: 0 } }; gm.userData.u = U;
        gm.onBeforeCompile = (sh) => {
          sh.uniforms.uRough = U.uRough; sh.uniforms.uMetal = U.uMetal;
          sh.fragmentShader = 'uniform float uRough; uniform float uMetal;\nvec2 octE(vec3 n){ n /= (abs(n.x) + abs(n.y) + abs(n.z)); vec2 o = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0); return o * 0.5 + 0.5; }\n' + sh.fragmentShader.replace(/gl_FragColor = vec4\( packNormalToRGB\( normal \), diffuseColor\.a \);/, 'gl_FragColor = vec4(octE(normalize(normal)), uRough, uMetal);');
        };
        this.gbMats.set(m, gm);
      }
      gm.userData.u.uRough.value = m.roughness ?? 1; gm.userData.u.uMetal.value = m.metalness ?? 0; gm.side = m.side;
      swapped.push([o, m]); o.material = gm;
    });
    const p = r.getRenderTarget(), cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(), tm = r.toneMapping;
    r.setRenderTarget(this.gbuf); r.setClearColor(0x000000, 0); r.clear(); r.toneMapping = THREE.NoToneMapping; r.render(scene, cam);
    r.setRenderTarget(p); r.setClearColor(cc, ca); r.toneMapping = tm; scene.background = bg;
    for (const [o, m] of swapped) { if (m) o.material = m; else o.visible = true; }
  }
  dispose() { this.gbuf.depthTexture?.dispose(); for (const t of [this.a, this.b, this.coc, this.gbuf, this.refl]) t.dispose(); this.gtao?.dispose(); for (const q of [this.fog, this.cocQ, this.bokeh, this.ssr, this.ssrMix, this.copy]) q.dispose(); }
}
