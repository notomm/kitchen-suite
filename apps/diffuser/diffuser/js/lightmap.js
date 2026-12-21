// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Light maps: baked ray tracing into a texture atlas.
// 1. unwrap: every baked mesh gets a second UV set (uv1, "UV2" in Godot/Blender) whose charts
//    (groups of triangles facing about the same way) are flattened and packed into one atlas.
// 2. bake: on the GPU, every texel of the atlas shoots rays against a BVH of the whole scene
//    (three-mesh-bvh): shadow rays to the lights, and a cosine ray per pass that brings back
//    sky light or the light already baked where it lands (so bounces build up pass by pass).
// 3. clean: an edge-aware blur inside each chart, then the borders are grown so filtering never
//    reads empty texels. The result is irradiance (light arriving), in linear HDR.
import * as THREE from 'three';
import { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, BVHShaderGLSL } from 'three-mesh-bvh';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// ---------- unwrap ----------
// entries: [{key, geometry (non-indexed), matrixWorld}] -> sets geometry attribute uv1, returns {size, texelsPerUnit, charts}
export function unwrap(entries, { texelsPerUnit = 32, maxSize = 2048, padding = 2 } = {}) {
  const allCharts = [];
  const nm = new THREE.Matrix3(), p = new THREE.Vector3();
  for (const e of entries) {
    const pos = e.geometry.attributes.position; const n = pos.count; const T = n / 3;
    const W = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p.fromBufferAttribute(pos, i).applyMatrix4(e.matrixWorld); W[3 * i] = p.x; W[3 * i + 1] = p.y; W[3 * i + 2] = p.z; }
    const tn = new Float32Array(T * 3), area = new Float32Array(T);
    for (let t = 0; t < T; t++) {
      const a = 9 * t; const ux = W[a + 3] - W[a], uy = W[a + 4] - W[a + 1], uz = W[a + 5] - W[a + 2], vx = W[a + 6] - W[a], vy = W[a + 7] - W[a + 1], vz = W[a + 8] - W[a + 2];
      let cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx; const l = Math.hypot(cx, cy, cz); area[t] = l / 2;
      if (l > 0) { cx /= l; cy /= l; cz /= l; } tn[3 * t] = cx; tn[3 * t + 1] = cy; tn[3 * t + 2] = cz;
    }
    // edge adjacency on welded positions
    const q = (i) => `${Math.round(W[3 * i] * 1e4)},${Math.round(W[3 * i + 1] * 1e4)},${Math.round(W[3 * i + 2] * 1e4)}`;
    const vid = new Map(); const vk = new Int32Array(n); for (let i = 0; i < n; i++) { const k = q(i); if (!vid.has(k)) vid.set(k, vid.size); vk[i] = vid.get(k); }
    const edges = new Map(); const ekey = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a);
    for (let t = 0; t < T; t++) for (let s = 0; s < 3; s++) { const k = ekey(vk[3 * t + s], vk[3 * t + (s + 1) % 3]); const l = edges.get(k); if (l) l.push(t); else edges.set(k, [t]); }
    const chartOf = new Int32Array(T).fill(-1);
    for (let seed = 0; seed < T; seed++) {
      if (chartOf[seed] >= 0) continue;
      const cid = allCharts.length; const nx = tn[3 * seed], ny = tn[3 * seed + 1], nz = tn[3 * seed + 2];
      const tris = [seed]; chartOf[seed] = cid;
      for (let qi = 0; qi < tris.length; qi++) {
        const t = tris[qi];
        for (let s = 0; s < 3; s++) for (const o of edges.get(ekey(vk[3 * t + s], vk[3 * t + (s + 1) % 3]))) {
          if (chartOf[o] >= 0) continue;
          if (tn[3 * o] * nx + tn[3 * o + 1] * ny + tn[3 * o + 2] * nz > 0.72) { chartOf[o] = cid; tris.push(o); }
        }
      }
      // project on the seed's plane
      const N = new THREE.Vector3(nx, ny, nz); if (N.lengthSq() < 0.5) N.set(0, 1, 0);
      const U = new THREE.Vector3().crossVectors(N, Math.abs(N.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
      const V = new THREE.Vector3().crossVectors(N, U);
      let mu = Infinity, mv = Infinity, Mu = -Infinity, Mv = -Infinity; const uv = new Float32Array(tris.length * 6);
      tris.forEach((t, j) => { for (let s = 0; s < 3; s++) { const a = 3 * (3 * t + s); const u = W[a] * U.x + W[a + 1] * U.y + W[a + 2] * U.z, v = W[a] * V.x + W[a + 1] * V.y + W[a + 2] * V.z; uv[6 * j + 2 * s] = u; uv[6 * j + 2 * s + 1] = v; mu = Math.min(mu, u); mv = Math.min(mv, v); Mu = Math.max(Mu, u); Mv = Math.max(Mv, v); } });
      allCharts.push({ entry: e, tris, uv, mu, mv, w: Mu - mu, h: Mv - mv });
    }
  }
  // pack (shelf packing, tallest first), shrinking the texel density until it fits
  let tpu = texelsPerUnit, size = 0, placed = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const rects = allCharts.map((c, i) => ({ i, w: Math.max(1, Math.ceil(c.w * tpu)) + 2 * padding, h: Math.max(1, Math.ceil(c.h * tpu)) + 2 * padding }));
    const total = rects.reduce((s, r) => s + r.w * r.h, 0);
    size = 64; while (size * size < total * 1.25 && size < maxSize) size *= 2;
    for (; size <= maxSize; size *= 2) {
      rects.sort((a, b) => b.h - a.h); let x = 0, y = 0, rowH = 0, ok = true;
      for (const r of rects) {
        if (r.w > size) { ok = false; break; }
        if (x + r.w > size) { x = 0; y += rowH; rowH = 0; }
        if (y + r.h > size) { ok = false; break; }
        r.x = x; r.y = y; x += r.w; rowH = Math.max(rowH, r.h);
      }
      if (ok) { placed = rects; break; }
    }
    if (placed) break;
    tpu *= 0.75;
  }
  if (!placed) throw new Error('The scene is too big for one light map: lower the texel density.');
  // write uv1
  for (const e of entries) e.geometry.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(e.geometry.attributes.position.count * 2), 2));
  for (const r of placed) {
    const c = allCharts[r.i]; const out = c.entry.geometry.attributes.uv1.array;
    c.tris.forEach((t, j) => { for (let s = 0; s < 3; s++) {
      out[2 * (3 * t + s)] = (r.x + padding + (c.uv[6 * j + 2 * s] - c.mu) * tpu) / size;
      out[2 * (3 * t + s) + 1] = (r.y + padding + (c.uv[6 * j + 2 * s + 1] - c.mv) * tpu) / size;
    } });
  }
  return { size, texelsPerUnit: tpu, charts: allCharts.length };
}

// ---------- bake ----------
const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
function gbufferMaterial(kind) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: `attribute vec2 uv1; varying vec3 vW; varying vec3 vN;
      void main(){ vW = (modelMatrix * vec4(position, 1.0)).xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = vec4(uv1 * 2.0 - 1.0, 0.0, 1.0); }`,
    fragmentShader: `varying vec3 vW; varying vec3 vN; void main(){ gl_FragColor = ${kind === 'pos' ? 'vec4(vW, 1.0)' : 'vec4(normalize(vN), 1.0)'}; }`,
  });
}
const BAKE_FS = `
precision highp isampler2D; precision highp usampler2D;
${BVHShaderGLSL.common_functions}
${BVHShaderGLSL.bvh_struct_definitions}
${BVHShaderGLSL.bvh_ray_functions}
#define MAX_DIR 4
#define MAX_PT 16
uniform BVH bvh; uniform sampler2D nrmAttr, uvAttr, albAttr, emiAttr;
uniform sampler2D gPos, gNrm, acc; uniform float frame, eps;
uniform int nDir, nPt; uniform vec3 dirDir[MAX_DIR], dirCol[MAX_DIR]; uniform float dirSoft[MAX_DIR];
uniform vec3 ptPos[MAX_PT], ptCol[MAX_PT], ptAxis[MAX_PT]; uniform float ptRange[MAX_PT], ptCos[MAX_PT];
uniform vec3 skyTop, skyBottom; uniform float bounce;
varying vec2 vUv;
uint hs; float rnd(){ hs ^= hs << 13u; hs ^= hs >> 17u; hs ^= hs << 5u; return float(hs & 0xffffffu) / 16777216.0; }
vec3 cosDir(vec3 n){ float a = 6.2831853 * rnd(), r = sqrt(rnd()); vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0,1,0)) : cross(n, vec3(1,0,0))); vec3 b = cross(n, t); return normalize(t * r * cos(a) + b * r * sin(a) + n * sqrt(max(0.0, 1.0 - r * r))); }
bool occluded(vec3 o, vec3 d, float maxD){ uvec4 fi; vec3 fn, bc; float side, dist; return bvhIntersectFirstHit(bvh, o, d, fi, fn, bc, side, dist) && dist < maxD; }
vec3 sky(vec3 d){ return mix(skyBottom, skyTop, smoothstep(-0.2, 0.6, d.y)); }
void main(){
  vec4 P = texture2D(gPos, vUv); vec4 prev = texture2D(acc, vUv);
  if (P.w < 0.5) { gl_FragColor = prev; return; }
  hs = uint(gl_FragCoord.x) * 1973u + uint(gl_FragCoord.y) * 9277u + uint(frame) * 26699u + 1u; rnd(); rnd();
  vec3 n = normalize(texture2D(gNrm, vUv).xyz); vec3 o = P.xyz + n * eps;
  vec3 E = vec3(0.0);
  for (int i = 0; i < MAX_DIR; i++) { if (i >= nDir) break;
    vec3 L = normalize(-dirDir[i] + (vec3(rnd(), rnd(), rnd()) - 0.5) * dirSoft[i]); float ndl = dot(n, L);
    if (ndl > 0.0 && !occluded(o, L, 1e6)) E += dirCol[i] * ndl; }
  for (int i = 0; i < MAX_PT; i++) { if (i >= nPt) break;
    vec3 lp = ptPos[i] + (vec3(rnd(), rnd(), rnd()) - 0.5) * 0.08; vec3 dv = lp - o; float d = length(dv); vec3 L = dv / d; float ndl = dot(n, L);
    if (ndl <= 0.0) continue;
    float att = (1.0 / max(pow(d, 1.5), 0.01)) * pow(clamp(1.0 - pow(d / ptRange[i], 4.0), 0.0, 1.0), 2.0);
    if (ptCos[i] > -1.5) att *= smoothstep(ptCos[i], ptCos[i] + 0.05, dot(-L, ptAxis[i]));
    if (att > 1e-4 && !occluded(o, L, d - 0.01)) E += ptCol[i] * ndl * att; }
  // one bounce ray: sky, or the light already baked where it lands
  vec3 d = cosDir(n); uvec4 fi; vec3 fn, bc; float side, dist;
  if (bvhIntersectFirstHit(bvh, o, d, fi, fn, bc, side, dist)) {
    if (side > 0.0) {
      vec2 huv = textureSampleBarycoord(uvAttr, bc, fi.xyz).xy;
      vec3 alb = textureSampleBarycoord(albAttr, bc, fi.xyz).rgb, emi = textureSampleBarycoord(emiAttr, bc, fi.xyz).rgb;
      E += (alb * texture2D(acc, huv).rgb * bounce + emi * 3.14159265);
    }
  } else E += sky(d) * 3.14159265;
  gl_FragColor = vec4(mix(prev.rgb, E, 1.0 / (frame + 1.0)), 1.0);
}`;
const SMOOTH_FS = `uniform sampler2D src, gPos, gNrm; uniform vec2 texel; uniform float stepW, spatial; varying vec2 vUv;
  void main(){ vec4 c = texture2D(src, vUv); vec4 p0 = texture2D(gPos, vUv); if (p0.w < 0.5) { gl_FragColor = c; return; } vec3 n0 = texture2D(gNrm, vUv).xyz;
    vec3 s = vec3(0.0); float ws = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 uv = vUv + vec2(x, y) * texel * stepW; vec4 p = texture2D(gPos, uv); if (p.w < 0.5) continue;
      vec3 n = texture2D(gNrm, uv).xyz; float w = pow(max(0.0, dot(n, n0)), 32.0) * exp(-distance(p.xyz, p0.xyz) / spatial); vec3 v = texture2D(src, uv).rgb;
      float k = (x == 0 ? 0.375 : abs(x) == 1 ? 0.25 : 0.0625) * (y == 0 ? 0.375 : abs(y) == 1 ? 0.25 : 0.0625); s += v * w * k; ws += w * k; }
    gl_FragColor = vec4(ws > 0.0 ? s / ws : c.rgb, 1.0); }`;
const DILATE_FS = `uniform sampler2D src; uniform vec2 texel; varying vec2 vUv;
  void main(){ vec4 c = texture2D(src, vUv); if (c.a > 0.5) { gl_FragColor = c; return; }
    vec3 s = vec3(0.0); float n = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec4 v = texture2D(src, vUv + vec2(x, y) * texel); if (v.a > 0.5) { s += v.rgb; n += 1.0; } }
    gl_FragColor = n > 0.0 ? vec4(s / n, 1.0) : vec4(0.0); }`;

// scene: {meshes: [{geometry with uv1 (non-indexed), matrixWorld, albedo:Color(linear), emission:Color(linear)}],
//         dirLights: [{dir, color(linear*intensity), soft}], pointLights: [{pos, color, range, axis?, cosOuter?}], skyTop, skyBottom}
export async function bakeLightmap(renderer, scene, { size, samples = 128, bounces = true, onProgress, signal } = {}) {
  const t0 = performance.now();
  // merged world-space geometry for the BVH, with per-vertex attributes for what a ray hits
  let total = 0; for (const m of scene.meshes) total += m.geometry.attributes.position.count;
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3), uv = new Float32Array(total * 2), alb = new Float32Array(total * 3), emi = new Float32Array(total * 3);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3(); let o = 0;
  for (const m of scene.meshes) {
    const g = m.geometry; const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv1; nm.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < P.count; i++, o++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); pos.set([v.x, v.y, v.z], 3 * o);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nrm.set([v.x, v.y, v.z], 3 * o);
      uv[2 * o] = U.getX(i); uv[2 * o + 1] = U.getY(i);
      alb.set([m.albedo.r, m.albedo.g, m.albedo.b], 3 * o); emi.set([m.emission.r, m.emission.g, m.emission.b], 3 * o);
    }
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3)); merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  merged.setAttribute('uvl', new THREE.BufferAttribute(uv, 2)); merged.setAttribute('alb', new THREE.BufferAttribute(alb, 3)); merged.setAttribute('emi', new THREE.BufferAttribute(emi, 3));
  merged.setIndex(Array.from({ length: total }, (_, i) => i));
  const bvh = new MeshBVH(merged, { maxLeafTris: 4 });
  const bvhU = new MeshBVHUniformStruct(); bvhU.updateFrom(bvh);
  const tex = (k) => { const t = new FloatVertexAttributeTexture(); t.updateFrom(merged.attributes[k]); return t; };
  const nrmT = tex('normal'), uvT = tex('uvl'), albT = tex('alb'), emiT = tex('emi');
  // scene extent decides the ray offset
  merged.computeBoundingBox(); const ext = merged.boundingBox.getSize(new THREE.Vector3()).length();

  const RT = (type = THREE.FloatType) => new THREE.WebGLRenderTarget(size, size, { type, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const gPos = RT(), gNrm = RT();
  const linRT = () => new THREE.WebGLRenderTarget(size, size, { type: THREE.FloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  let accA = linRT(), accB = linRT();
  const old = { rt: renderer.getRenderTarget(), tm: renderer.toneMapping, cc: renderer.getClearColor(new THREE.Color()), ca: renderer.getClearAlpha(), as: renderer.autoClear, sc: renderer.getScissorTest() };
  renderer.setScissorTest(false);
  renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = false;
  // G-buffer in atlas space
  const gs = new THREE.Scene(); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  for (const m of scene.meshes) { const mesh = new THREE.Mesh(m.geometry); mesh.matrixAutoUpdate = false; mesh.matrix.copy(m.matrixWorld); mesh.frustumCulled = false; gs.add(mesh); }
  gs.updateMatrixWorld(true);
  for (const [rt, kind] of [[gPos, 'pos'], [gNrm, 'nrm']]) { gs.overrideMaterial = gbufferMaterial(kind); renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(gs, cam); gs.overrideMaterial.dispose(); }
  for (const r of [accA, accB]) { renderer.setRenderTarget(r); renderer.setClearColor(0, 0); renderer.clear(); }
  // lights
  const D = scene.dirLights.slice(0, 4), PT = scene.pointLights.slice(0, 16);
  const arr = (k, l, f) => Array.from({ length: k }, (_, i) => (l[i] ? f(l[i]) : f(null)));
  const mat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VS, fragmentShader: BAKE_FS, glslVersion: null,
    uniforms: {
      bvh: { value: bvhU }, nrmAttr: { value: nrmT }, uvAttr: { value: uvT }, albAttr: { value: albT }, emiAttr: { value: emiT },
      gPos: { value: gPos.texture }, gNrm: { value: gNrm.texture }, acc: { value: null }, frame: { value: 0 }, eps: { value: Math.max(1e-3, ext * 2e-4) },
      nDir: { value: D.length }, dirDir: { value: arr(4, D, (l) => (l ? l.dir.clone() : new THREE.Vector3())) }, dirCol: { value: arr(4, D, (l) => (l ? new THREE.Vector3(l.color.r, l.color.g, l.color.b) : new THREE.Vector3())) }, dirSoft: { value: arr(4, D, (l) => (l ? l.soft ?? 0.03 : 0)) },
      nPt: { value: PT.length }, ptPos: { value: arr(16, PT, (l) => (l ? l.pos.clone() : new THREE.Vector3())) }, ptCol: { value: arr(16, PT, (l) => (l ? new THREE.Vector3(l.color.r, l.color.g, l.color.b) : new THREE.Vector3())) },
      ptAxis: { value: arr(16, PT, (l) => (l?.axis ? l.axis.clone() : new THREE.Vector3(0, -1, 0))) }, ptRange: { value: arr(16, PT, (l) => (l ? l.range : 1)) }, ptCos: { value: arr(16, PT, (l) => (l?.cosOuter ?? -2)) },
      skyTop: { value: new THREE.Vector3(scene.skyTop.r, scene.skyTop.g, scene.skyTop.b) }, skyBottom: { value: new THREE.Vector3(scene.skyBottom.r, scene.skyBottom.g, scene.skyBottom.b) }, bounce: { value: bounces ? 1 : 0 },
    },
  });
  const quad = new FullScreenQuad(mat);
  let cancelled = false;
  for (let s = 0; s < samples; s++) {
    if (signal?.aborted) { cancelled = true; break; }
    renderer.setScissorTest(false); renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = false;
    mat.uniforms.frame.value = s; mat.uniforms.acc.value = accA.texture;
    renderer.setRenderTarget(accB); quad.render(renderer); [accA, accB] = [accB, accA];
    if (s % 4 === 3) { onProgress?.((s + 1) / samples); await new Promise((r) => setTimeout(r, 0)); }
  }
  // clean: three edge-aware blur passes, then grow the borders
  const sm = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: SMOOTH_FS, uniforms: { src: { value: null }, gPos: { value: gPos.texture }, gNrm: { value: gNrm.texture }, texel: { value: new THREE.Vector2(1 / size, 1 / size) }, stepW: { value: 1 }, spatial: { value: Math.max(0.05, ext * 0.01) } } });
  quad.material = sm;
  const blurPasses = samples >= 512 ? 1 : samples >= 128 ? 2 : 3;
  for (let i = 0; i < blurPasses; i++) { sm.uniforms.src.value = accA.texture; sm.uniforms.stepW.value = 1 << i; renderer.setRenderTarget(accB); quad.render(renderer); [accA, accB] = [accB, accA]; }
  // mark empty texels (alpha 0) before dilation
  const mark = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: 'uniform sampler2D src, gPos; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(src, vUv).rgb, texture2D(gPos, vUv).w); }', uniforms: { src: { value: accA.texture }, gPos: { value: gPos.texture } } });
  quad.material = mark; renderer.setRenderTarget(accB); quad.render(renderer); [accA, accB] = [accB, accA];
  const dl = new THREE.ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: DILATE_FS, uniforms: { src: { value: null }, texel: { value: new THREE.Vector2(1 / size, 1 / size) } } });
  quad.material = dl;
  for (let i = 0; i < 4; i++) { dl.uniforms.src.value = accA.texture; renderer.setRenderTarget(accB); quad.render(renderer); [accA, accB] = [accB, accA]; }
  const out = new Float32Array(size * size * 4); renderer.readRenderTargetPixels(accA, 0, 0, size, size, out);
  // restore and free
  renderer.setRenderTarget(old.rt); renderer.setScissorTest(old.sc); renderer.toneMapping = old.tm; renderer.setClearColor(old.cc, old.ca); renderer.autoClear = old.as;
  for (const x of [gPos, gNrm, accA, accB, nrmT, uvT, albT, emiT, mat, sm, mark, dl]) x.dispose();
  bvhU.dispose?.(); merged.dispose(); quad.dispose();
  return { size, data: out, samples, cancelled, seconds: (performance.now() - t0) / 1000 };
}

// ---------- storage ----------
// blob: deflate([u32 json length][json {size, key, entries:{key:{count}}}][atlas RGB half floats][uv1 arrays as float32 in entry order])
export async function packLightmap({ size, data, uvs, key, meta = {} }) {
  const entries = {}; let uvBytes = 0; for (const [k, a] of Object.entries(uvs)) { entries[k] = { count: a.length / 2 }; uvBytes += a.length * 4; }
  const head = new TextEncoder().encode(JSON.stringify({ size, key, entries, ...meta }));
  const px = size * size; const raw = new Uint8Array(4 + head.length + px * 6 + uvBytes); const dv = new DataView(raw.buffer);
  dv.setUint32(0, head.length, true); raw.set(head, 4); let o = 4 + head.length;
  for (let i = 0; i < px; i++) for (let c = 0; c < 3; c++, o += 2) dv.setUint16(o, THREE.DataUtils.toHalfFloat(data[4 * i + c]), true);
  for (const a of Object.values(uvs)) { raw.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o += a.byteLength; }
  return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
}
export async function unpackLightmap(u8) {
  const raw = new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const dv = new DataView(raw.buffer); const hl = dv.getUint32(0, true); const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + hl)));
  const px = head.size * head.size; let o = 4 + hl;
  const half = new Uint16Array(px * 4);
  for (let i = 0; i < px; i++) { for (let c = 0; c < 3; c++, o += 2) half[4 * i + c] = dv.getUint16(o, true); half[4 * i + 3] = 0x3c00; }
  const uvs = {};
  for (const [k, e] of Object.entries(head.entries)) { uvs[k] = new Float32Array(raw.slice(o, o + e.count * 8).buffer); o += e.count * 8; }
  return { ...head, half, uvs };
}
export function lightmapTexture(lm) {
  const t = new THREE.DataTexture(lm.half, lm.size, lm.size, THREE.RGBAFormat, THREE.HalfFloatType);
  t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.flipY = false; t.channel = 1; t.needsUpdate = true;
  return t;
}
// RGB float32 of the atlas (for exporters)
export function lightmapFloats(lm) {
  const px = lm.size * lm.size; const out = new Float32Array(px * 3);
  for (let i = 0; i < px; i++) for (let c = 0; c < 3; c++) out[3 * i + c] = THREE.DataUtils.fromHalfFloat(lm.half[4 * i + c]);
  return out;
}
