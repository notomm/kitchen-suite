// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Fur (real time): "shells", the way games draw it. The surface is drawn again in many thin layers, each a little further
// out, and a shader keeps only the small discs where a strand crosses that layer. No strand exists as geometry, so
// hundreds of thousands cost the same as a few; comb, sag, wind and the swing of a moving object bend them on the GPU.
//   - viewport, Material and Baked renders: this shader; Rendered shading and path-traced renders: drawn over the traced
//     picture with its depth. Path tracers can't see shells, so real strands (traceStrands) stand in for them in
//     reflections, refractions and shadows;
//   - Godot: the same shader (diffuser_fur.gdshader) in layers set up by diffuser_fur.gd, live, on skinned models too;
//   - Unreal: a mesh with its layers built in and a masked material with the same maths;
//   - Blender: its own hair particles; Houdini and glTF: ribbons (exportStrands).
// Props: MeshInstance3D / Instance props.fur.
import * as THREE from 'three';
import { nodes } from './doc.js';
import { worldMatrix, evalAt, exportAnim } from './export/common.js';
import { steadyWind } from './softbody.js';

const F = (k, label, type, o = {}) => ({ k: 'fur.' + k, label, type, ...o });
export const FUR_DEFAULTS = { enabled: false, cover: 'all', region: 0.18, facing: 0.15, length: 0.1, length_random: 0.45, density: 110, thickness: 0.62, layers: 48,
  angle: 40, comb: [0, -1, 0], sag: 0.35, clump: 0.45, frizz: 0.25, wind: [0, 0, 0], turbulence: 0.6, wind_response: 1, swing: 1,
  root_color: '#4a2c18', tip_color: '#d9a066', color_random: 0.3, shine: 0.5, use_base: false };
/** ready-made looks: what they change over the defaults */
export const FUR_LOOKS = {
  fox: ['Fox', {}],
  plush: ['Plush toy', { length: 0.045, length_random: 0.15, density: 170, thickness: 0.8, angle: 12, sag: 0.05, clump: 0.1, frizz: 0.1, root_color: '#8a5a7a', tip_color: '#f0b8d8', color_random: 0.1, shine: 0.2 }],
  shaggy: ['Shaggy (highland cow)', { length: 0.28, length_random: 0.5, density: 80, thickness: 0.6, layers: 64, angle: 55, sag: 0.9, clump: 0.75, frizz: 0.35, root_color: '#5a2a0e', tip_color: '#d08038', shine: 0.45 }],
  snow: ['Snow leopard (white)', { length: 0.12, density: 130, clump: 0.55, root_color: '#8c8f98', tip_color: '#f6f6fa', color_random: 0.15, shine: 0.35 }],
  black: ['Panther (black, glossy)', { length: 0.04, density: 190, thickness: 0.75, angle: 62, sag: 0.15, clump: 0.2, frizz: 0.08, root_color: '#0a0a0d', tip_color: '#34343f', color_random: 0.2, shine: 1 }],
  sheep: ['Wool (sheep)', { length: 0.1, length_random: 0.25, density: 90, thickness: 0.85, angle: 5, sag: 0, clump: 0.9, frizz: 1, root_color: '#a89878', tip_color: '#fbf4e4', color_random: 0.1, shine: 0.1, wind_response: 0.4 }],
  grass: ['Grass', { length: 0.16, length_random: 0.6, density: 60, thickness: 0.5, angle: 12, sag: 0.25, clump: 0.25, frizz: 0.15, root_color: '#1d3a12', tip_color: '#9ccb4a', color_random: 0.5, shine: 0.25, wind_response: 1.4, swing: 0 }],
};
const isTop = (p) => (p.fur?.cover || 'all') === 'top';
export const FUR_FIELDS = [
  F('length', 'Length', 'float', { min: 0.002, max: 2, step: 0.005, unit: 'm' }),
  F('length_random', 'Length variation', 'float', { min: 0, max: 1, step: 0.05 }),
  F('density', 'Density', 'float', { min: 5, max: 600, step: 5, tip: 'Strands along one metre: 110 is about 12,000 in every square metre. It costs nothing in speed; fine fur on a small object needs more.' }),
  F('thickness', 'Thickness', 'float', { min: 0.05, max: 1, step: 0.05, tip: 'How much of its own space each strand fills at the root: low is sparse hair, high is a dense coat.' }),
  F('cover', 'Grows on', 'select', { options: [['all', 'The whole surface'], ['top', 'The top only (a scalp, grass)']] }),
  F('region', 'Top part', 'float', { min: 0.01, max: 1, step: 0.01, show: isTop, tip: 'How much of the mesh, from its top down.' }),
  F('facing', 'Facing up at least', 'float', { min: -1, max: 1, step: 0.05, show: isTop }),
  F('angle', 'Angle', 'float', { min: 0, max: 88, step: 1, unit: '°', tip: '0° stands straight out of the surface, 80° lies flat along it (towards "Combed towards").' }),
  F('comb', 'Combed towards', 'vec3', { tip: 'The direction the coat lies (world space): 0, -1, 0 is down, 0, 0, -1 backwards.' }),
  F('sag', 'Sag', 'float', { min: 0, max: 2, step: 0.05, tip: 'How much strands bend down under their weight.' }),
  F('clump', 'Clumps', 'float', { min: 0, max: 1, step: 0.05, tip: 'Tips gather in tufts, as real coats do.' }),
  F('frizz', 'Frizz', 'float', { min: 0, max: 1, step: 0.05, tip: 'Wavy, curly strands: 1 is wool.' }),
  F('root_color', 'Root colour', 'color'), F('tip_color', 'Tip colour', 'color'),
  F('use_base', 'Mesh colours', 'bool', { tip: "Multiplies the fur by the colour and texture of the mesh's material: spots, stripes, a painted character." }),
  F('color_random', 'Colour variation', 'float', { min: 0, max: 1, step: 0.05 }),
  F('shine', 'Shine', 'float', { min: 0, max: 2, step: 0.05, tip: 'The two highlights hair has: a white one, and a coloured one nearer the tips.' }),
  F('wind_response', 'Wind response', 'float', { min: 0, max: 3, step: 0.05, tip: 'How much wind moves it (Add ▸ Forces and colliders ▸ Wind3D, and the wind below).' }),
  F('wind', 'Wind', 'vec3', { tip: 'A wind of its own, in metres per second, added to the Wind3D nodes.' }),
  F('turbulence', 'Gusts', 'float', { min: 0, max: 2, step: 0.05 }),
  F('swing', 'Swing', 'float', { min: 0, max: 3, step: 0.05, tip: 'How much it lags behind when the object moves or turns.' }),
  F('layers', 'Layers', 'int', { min: 8, max: 96, step: 4, tip: 'How many times the surface is drawn: more is smoother seen from the side, and slower. Far away Diffuser uses fewer by itself.' }),
];
export const furOn = (n) => !!((n?.type === 'MeshInstance3D' || n?.type === 'Instance') && n.props.fur?.enabled && !n.props.cloth?.enabled);
export const fur = (n) => ({ ...FUR_DEFAULTS, ...(n.props.fur || {}) });
export const furNodes = () => Object.values(nodes()).filter(furOn);

// ---------------------------------------------------------------- the maths, shared by GLSL, Godot's language and (rewritten by furHLSL) HLSL
/** where a strand is at height h (0 root, 1 tip), relative to its root, in strand lengths; tang: its direction there */
export const FUR_BEND = `
vec3 fur_bend(vec3 n, vec3 root, float free, vec3 combd, float ang0, float sagk, vec3 wnd, float gust, float response, vec3 lagv, float t, float h, out vec3 tang) {
  float ang = ang0 * free;
  // the coat isn't combed perfectly: slow swirls turn it a little
  vec3 cw = combd + 0.35 * vec3(sin(root.y * 5.1 + root.z * 3.7), sin(root.z * 4.3 + root.x * 6.1) * 0.5, sin(root.x * 5.7 - root.y * 4.9));
  vec3 c = cw - n * dot(cw, n);
  if (dot(c, c) < 0.0004) { c = vec3(0.0, 0.0, -1.0) + n * n.z; }
  if (dot(c, c) < 0.0004) { c = vec3(1.0, 0.0, 0.0); }
  vec3 b = n * cos(ang) + normalize(c) * sin(ang);
  vec3 bend = vec3(0.0, -0.8 * sagk, 0.0) + lagv;
  float w = length(wnd);
  if (w > 0.001) {
    vec3 wd = wnd / w; float amt = (1.0 - exp(-w * 0.16)) * response * 1.6;
    float x = dot(root, wd); vec3 sd = normalize(cross(wd, vec3(0.03, 1.0, 0.05)));
    // gusts travel along the wind as waves, with a quicker flutter on top
    float g = 0.55 + 0.45 * gust * (0.6 * sin(x * 3.1 - t * (1.6 + 0.35 * w) + 1.7 * sin(dot(root, sd) * 2.3)) + 0.4 * sin(x * 7.3 - t * (3.4 + 0.6 * w) + dot(root, sd) * 4.1));
    bend += wd * amt * g + sd * amt * gust * 0.22 * sin(t * (5.0 + 0.5 * w) + x * 11.0 + dot(root, sd) * 9.0);
  }
  bend *= 0.25 + 0.75 * free;
  vec3 d = b * h + bend * h * h; tang = normalize(b + 2.0 * bend * h);
  d *= h / max(length(d), 0.0001);                      // a strand bends, it doesn't stretch
  d += n * max(0.0, 0.10 * h - dot(d, n));              // and it doesn't go into the skin
  return d;
}`;
/** the strand crossing layer h at root position p: x coverage, y height along that strand (0..1), z and w random numbers of the strand */
export const FUR_STRAND = `
float fur_hash(vec2 p) { vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031); q += dot(q, vec3(q.y, q.z, q.x) + 33.33); return fract((q.x + q.y) * q.z); }
vec2 fur_hash2(vec2 p) { return vec2(fur_hash(p), fur_hash(p + vec2(37.7, 11.3))); }
vec4 fur_strand(vec3 root, vec3 n, float h, float pix, float dens, float thick, float lenvar, float clm, float frz) {
  vec3 an = abs(n); vec2 p = root.xz; float side = 0.0;   // seen along the axis the surface faces most, so strands need no UVs
  if (an.x > an.y && an.x > an.z) { p = root.zy; side = 17.0; } else if (an.z > an.y) { p = root.xy; side = 41.0; }
  // far away several strands fall in one pixel and would flicker: fewer, thicker ones stand for them
  float lod = exp2(max(0.0, ceil(log2(max(pix * dens * 1.3, 0.0001))))); vec2 q = p * dens / lod + side; float w = pix * dens / lod;
  if (clm > 0.0) {   // towards the middle of the nearest tuft, more towards the tips
    vec2 g = q / 7.0; vec2 i0 = floor(g - 0.5); vec2 best = g; float bd = 9.0;
    for (int k = 0; k < 4; k++) { vec2 c = i0 + vec2(float(k % 2), float(k / 2)); vec2 o = c + 0.2 + 0.6 * fur_hash2(c + 5.0); float d2 = dot(g - o, g - o); if (d2 < bd) { bd = d2; best = o; } }
    q += (q - best * 7.0) * clm * h * h * 1.3;
  }
  q += frz * h * vec2(sin(q.y * 1.9 + h * 7.0) + 0.5 * sin(q.x * 0.7 + h * 13.0), sin(q.x * 1.7 + h * 6.1) + 0.5 * sin(q.y * 0.9 - h * 11.0)) * 0.75;
  vec2 id = floor(q); vec2 r = fur_hash2(id); vec2 f = fract(q) - 0.5 - (r - 0.5) * 0.45;
  float patches = 0.5 + 0.25 * (sin(root.x * 9.0 + root.y * 7.0) + sin(root.z * 11.0 - root.y * 5.0));   // longer and shorter areas
  float len = 1.0 - lenvar * (0.7 * fur_hash(id + 9.1) + 0.3 * patches); float rel = h / max(len, 0.02);
  if (rel > 1.0) { return vec4(0.0); }
  float rad = 0.62 * thick * (1.0 - rel * rel * 0.92); float aa = clamp(w * 0.6, 0.015, 0.6); float d = length(f);
  float cov = clamp((rad - d) / aa + 0.5, 0.0, 1.0) * min(1.0, rad / (aa * 0.5));
  return vec4(cov, rel, r.x, r.y);
}`;
const HEAD = `uniform float uLen, uAng, uSag, uGust, uResp, uTime, uLayers, uDens, uThick, uVar, uClump, uFrizz, uShine, uColVar, uA2C; uniform vec3 uComb, uWind, uRoot, uTip; uniform mat4 uLag; uniform float uSwing;
varying vec3 vFurRoot, vFurN, vFurT; varying float vFurH, vFurMask;`;

function patchMaterial(m) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 furRoot; attribute vec4 furRest;\n${HEAD}\n${FUR_BEND}`)
      .replace('#include <project_vertex>', `
        vec4 furWP = modelMatrix * vec4(transformed, 1.0); vec3 furNW = normalize(inverseTransformDirection(transformedNormal, viewMatrix));
        vFurH = 1.0 - float(gl_InstanceID) / uLayers; vFurRoot = furRoot.xyz; vFurN = furRest.xyz; vFurMask = furRoot.w;
        float furL = uLen * furRoot.w; vec3 lag = ((uLag * vec4(transformed, 1.0)).xyz - furWP.xyz) * uSwing / max(furL, 0.02) * 0.35; lag *= min(1.0, 1.5 / max(length(lag), 0.0001));
        furWP.xyz += furL * fur_bend(furNW, furRoot.xyz, furRest.w, uComb, uAng, uSag, uWind, uGust, uResp, lag, uTime, vFurH, vFurT);
        vFurT = (viewMatrix * vec4(vFurT, 0.0)).xyz;
        vec4 mvPosition = viewMatrix * furWP; gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <worldpos_vertex>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\n vec4 worldPosition = furWP;\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}\n${FUR_STRAND}\nvec3 furTip; float furAO; float furRel; float furRnd;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        if (vFurMask < 0.03) discard;
        float furPix = max(length(dFdx(vFurRoot)), length(dFdy(vFurRoot)));
        vec4 fs = fur_strand(vFurRoot, vFurN, vFurH, furPix, uDens, uThick, uVar, uClump, uFrizz); bool under = vFurH < 1.6 / uLayers;   // the lowest layer: undercoat, no skin shows
        if (!under && fs.x < (uA2C > 0.5 ? 0.06 : 0.5)) discard;
        furRel = under ? 0.0 : fs.y; furRnd = fs.z; furAO = mix(0.22, 1.0, smoothstep(0.0, 0.85, vFurH));
        diffuseColor.rgb *= mix(uRoot, uTip, pow(furRel, 1.15)) * (1.0 + uColVar * (fs.w - 0.5) * 1.2); diffuseColor.a = under ? 1.0 : fs.x;`)
      .replace('#include <alphatest_fragment>', '').replace('#include <opaque_fragment>', 'if (uA2C < 0.5) diffuseColor.a = 1.0;\n gl_FragColor = vec4( outgoingLight, diffuseColor.a );')
      // hair lighting (Kajiya-Kay with Marschner's two highlights): a strand is lit by how light crosses it, not by a surface
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
        void RE_Direct_Fur( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
          vec3 L = directLight.direction, V = geometryViewDir, T = normalize(vFurT), H = normalize(L + V);
          float TL = dot(T, L), sinTL = sqrt(max(0.0, 1.0 - TL * TL)); float wrap = saturate((dot(geometryNormal, L) + 0.35) / 1.35);
          vec3 E = directLight.color * furAO;
          reflectedLight.directDiffuse += E * wrap * mix(1.0, sinTL, 0.65) * BRDF_Lambert(material.diffuseColor);
          float s = (furRnd - 0.5) * 0.25; vec3 T1 = normalize(T + geometryNormal * (0.08 + s)), T2 = normalize(T - geometryNormal * (0.18 - s));
          float a1 = dot(T1, H), a2 = dot(T2, H); float k = wrap * furAO * uShine;
          reflectedLight.directSpecular += directLight.color * k * (0.10 * pow(max(0.0, 1.0 - a1 * a1), 45.0) * smoothstep(-1.0, 0.0, a1) + material.diffuseColor * 0.55 * furRel * pow(max(0.0, 1.0 - a2 * a2), 12.0));
          // light coming through the tips from behind: the bright rim of backlit fur
          reflectedLight.directDiffuse += E * material.diffuseColor * furRel * 0.35 * pow(saturate(dot(-L, V) * 0.5 + 0.5), 6.0) * smoothstep(-0.9, 0.2, dot(geometryNormal, L));
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Fur`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= furAO; reflectedLight.indirectSpecular *= 0.25 * furAO;');
  };
  m.customProgramCacheKey = () => 'diffuser-fur-2';
}
function furMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide, name: 'fur' }); const V3 = () => ({ value: new THREE.Vector3() }), N = (v = 0) => ({ value: v });
  m.userData.u = { uLen: N(), uAng: N(), uSag: N(), uGust: N(), uResp: N(), uTime: N(), uLayers: N(32), uDens: N(), uThick: N(), uVar: N(), uClump: N(), uFrizz: N(), uShine: N(), uColVar: N(), uA2C: N(), uSwing: N(), uComb: V3(), uWind: V3(), uRoot: { value: new THREE.Color() }, uTip: { value: new THREE.Color() }, uLag: { value: new THREE.Matrix4() } };
  patchMaterial(m); return m;
}

// ---------------------------------------------------------------- the surface to grow on
const evAt = (t) => evalAt(t, exportAnim());
/** the mesh fur grows on: smooth normals across hard edges and seams (or the layers would come apart there), small enough
 *  triangles to bend (not for skinned meshes), and per vertex furRoot: the rest position in metres and how much fur grows; furRest: the rest normal and how freely the coat lies there
 *  (on a hard edge it stands up: lying down along one face it would go through the other) */
export function furGeometry(n, o, { maxTris = 9000, detail = 26 } = {}) {
  const g0 = o.geometry, P0 = g0.attributes.position; if (!P0) return null; const p = fur(n);
  const W = worldMatrix(n.id, evAt(0)); o.updateWorldMatrix(true, false); const wr = wrapperMatrix(o); const rel = new THREE.Matrix4().copy(wr).invert().multiply(o.matrixWorld); const M0 = new THREE.Matrix4().multiplyMatrices(W, rel);
  const sc = new THREE.Vector3().setFromMatrixScale(W); const metres = new THREE.Matrix4().makeScale(sc.x, sc.y, sc.z).multiply(rel); const uv0 = g0.attributes.uv;
  let pos = Array.from({ length: P0.count * 3 }, (_, i) => P0.getComponent(Math.floor(i / 3), i % 3)); let uv = uv0 ? Array.from({ length: P0.count * 2 }, (_, i) => uv0.getComponent(i >> 1, i & 1)) : null; let idx = g0.index ? Array.from(g0.index.array) : Array.from({ length: P0.count }, (_, i) => i);
  const box = new THREE.Box3().setFromBufferAttribute(P0); const size = box.getSize(new THREE.Vector3()).length() || 1; const eps = size * 1e-5; const key = (i) => `${Math.round(pos[3 * i] / eps)},${Math.round(pos[3 * i + 1] / eps)},${Math.round(pos[3 * i + 2] / eps)}`;
  if (!o.isSkinnedMesh) {   // split long edges until every triangle can follow the wind
    const target = size / detail;
    for (let pass = 0; pass < 7 && idx.length / 3 < maxTris; pass++) {
      const mid = new Map(); const out = []; let split = false; const cutE = (i, j) => { const kk = i < j ? i + '_' + j : j + '_' + i; if (mid.has(kk)) return mid.get(kk); const L = Math.hypot(pos[3 * i] - pos[3 * j], pos[3 * i + 1] - pos[3 * j + 1], pos[3 * i + 2] - pos[3 * j + 2]); let r = -1;
        if (L > target) { r = pos.length / 3; for (let d = 0; d < 3; d++) pos.push((pos[3 * i + d] + pos[3 * j + d]) / 2); if (uv) uv.push((uv[2 * i] + uv[2 * j]) / 2, (uv[2 * i + 1] + uv[2 * j + 1]) / 2); split = true; } mid.set(kk, r); return r; };
      for (let t = 0; t < idx.length; t += 3) {
        const v = [idx[t], idx[t + 1], idx[t + 2]], m = [cutE(v[0], v[1]), cutE(v[1], v[2]), cutE(v[2], v[0])]; const n1 = m.filter((x) => x >= 0).length;
        if (!n1) out.push(...v);
        else if (n1 === 3) out.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
        else if (n1 === 1) { const e = m.findIndex((x) => x >= 0); const A = v[e], B = v[(e + 1) % 3], C = v[(e + 2) % 3]; out.push(A, m[e], C, m[e], B, C); }
        else { const e = m.findIndex((x) => x < 0); const A = v[e], B = v[(e + 1) % 3], C = v[(e + 2) % 3], x = m[(e + 1) % 3], y = m[(e + 2) % 3]; out.push(A, B, x, A, x, y, y, x, C); }
      }
      idx = out; if (!split) break;
    }
  }
  // smooth normals (after the split, so a box is rounded only near its edges): faces around every position, by area and angle; faces that grow fur give the mask
  const acc = new Map(), mask = new Float32Array(pos.length / 3); const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), fn = new THREE.Vector3(), wn = new THREE.Vector3();
  const N3 = new THREE.Matrix3().getNormalMatrix(M0); const all = p.cover !== 'top'; let top = -Infinity, bot = Infinity; const yOf = (i) => { a.fromArray(pos, 3 * i).applyMatrix4(M0); return a.y; };
  if (!all) for (let i = 0; i < pos.length / 3; i++) { const y = yOf(i); top = Math.max(top, y); bot = Math.min(bot, y); }
  const cut = top - (top - bot) * p.region;
  for (let t = 0; t < idx.length; t += 3) {
    const [i, j, k] = [idx[t], idx[t + 1], idx[t + 2]]; a.fromArray(pos, 3 * i); b.fromArray(pos, 3 * j).sub(a); c.fromArray(pos, 3 * k).sub(a); fn.crossVectors(b, c); const l = fn.length(); if (l < 1e-14) continue; fn.multiplyScalar(1 / l);
    for (const v of [i, j, k]) { const kk = key(v); const e = acc.get(kk) || acc.set(kk, { n: new THREE.Vector3(), f: [] }).get(kk); if (!e.f.some((x) => x.dot(fn) > 0.999)) { e.f.push(fn.clone()); e.n.add(fn); } }   // each direction once: a box corner's normal is its diagonal
    const ok = all || wn.copy(fn).applyMatrix3(N3).normalize().y >= p.facing; if (ok) for (const v of [i, j, k]) mask[v] = all ? 1 : Math.max(mask[v], Math.min(1, Math.max(0, (yOf(v) - cut) / Math.max(1e-6, (top - bot) * 0.03) + 1)));
  }
  // round hard edges over about the length of the fur: strands fanning out within one small triangle would smear into sheets
  if (!o.isSkinnedMesh) {
    const ids = new Map(), list = []; const id = Array.from({ length: pos.length / 3 }, (_, i) => { const kk = key(i); let v = ids.get(kk); if (v === undefined) { v = list.length; ids.set(kk, v); list.push(acc.get(kk)); } return v; });
    if (list.some((e) => e && e.f.some((f) => f.dot(e.n) < 0.8 * e.n.length()))) {
      const E = new Set(); for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const i = id[idx[t + e]], j = id[idx[t + (e + 1) % 3]]; if (i !== j) E.add(i < j ? i * 1e6 + j : j * 1e6 + i); }
      const ed = [...E].map((x) => [Math.floor(x / 1e6), x % 1e6]); let el = 0; const inv = new Map(id.map((x, i) => [x, i])); for (const [i, j] of ed) { a.fromArray(pos, 3 * inv.get(i)); b.fromArray(pos, 3 * inv.get(j)); el += a.distanceTo(b); } el = el / Math.max(1, ed.length) * M0.getMaxScaleOnAxis();
      let cur = list.map((e) => (e ? e.n.clone().normalize() : new THREE.Vector3())); const it = Math.min(80, Math.ceil((p.length * 0.9 / Math.max(1e-6, el)) ** 2));
      for (let k = 0; k < it; k++) { const nx = cur.map((v) => v.clone().multiplyScalar(2)); for (const [i, j] of ed) { nx[i].add(cur[j]); nx[j].add(cur[i]); } cur = nx.map((v) => v.normalize()); }
      list.forEach((e, i) => { if (e) e.n.copy(cur[i]); });
    }
  }
  const nor = [], flat = []; for (let i = 0; i < pos.length / 3; i++) { const e = acc.get(key(i)); const m = e && e.n.lengthSq() > 1e-12 ? e.n.clone().normalize() : new THREE.Vector3(0, 1, 0); nor.push(m.x, m.y, m.z); let d = 1; for (const f of e?.f || []) d = Math.min(d, f.dot(m)); flat.push(d); }   // flat: 1 on a smooth surface, less on a hard edge
  const msk = mask;
  const nv = pos.length / 3; const g = new THREE.BufferGeometry(); const root = new Float32Array(nv * 4); const rest = new Float32Array(nv * 4); const NM = new THREE.Matrix3().getNormalMatrix(metres);
  for (let i = 0; i < nv; i++) { a.fromArray(pos, 3 * i).applyMatrix4(metres); root.set([a.x, a.y, a.z, msk[i]], 4 * i); a.fromArray(nor, 3 * i).applyMatrix3(NM).normalize(); const k = Math.max(0, 1 - Math.acos(Math.min(1, flat[i])) / 0.75); rest.set([a.x, a.y, a.z, k * k * (3 - 2 * k)], 4 * i); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('furRoot', new THREE.BufferAttribute(root, 4)); g.setAttribute('furRest', new THREE.BufferAttribute(rest, 4)); g.setIndex(idx);
  if (o.isSkinnedMesh) for (const k of ['skinIndex', 'skinWeight']) if (g0.attributes[k]) g.setAttribute(k, g0.attributes[k]);
  return g;
}
const wrapperMatrix = (o) => { let x = o; while (x && x.name !== '__content') x = x.parent; return x?.parent ? x.parent.matrixWorld : new THREE.Matrix4(); };
/** the meshes of a node's content that can grow fur */
export function furSources(content) { const out = []; content?.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.userData.pick && !o.userData.glyph && !o.userData.helper && o.geometry?.attributes.position?.count > 2) out.push(o); }); return out; }

// ---------------------------------------------------------------- viewport
const views = new Map();   // nodeId -> { key, meshes }
export const furViewList = () => [...views.values()].flatMap((v) => v.meshes).filter((m) => m.parent && m.visible);
let smooth = true;
/** alpha to coverage gives smooth strands in a multisampled target, but leaves holes in the alpha of a transparent picture */
export const setFurSmooth = (on) => { smooth = on; };
/** keeps the fur in step: `t` seconds, `dt` since the last frame, `live`: the swing follows what is on screen (dragging),
 *  otherwise the timeline (playing, rendering). Returns true while it moves by itself. */
export function updateFur(contentOf, t, dt, { live = true, show = true, clock = true } = {}) {
  const alive = new Set(); let moving = false;
  for (const n of furNodes()) {
    const c = contentOf(n.id); if (!c) continue; const src = furSources(c); if (!src.length) continue; alive.add(n.id); const p = fur(n);
    const key = JSON.stringify([c.uuid, src.map((o) => o.geometry.uuid), n.scl, Math.round(Math.log2(Math.max(1e-3, p.length)) * 3), p.cover, p.cover === 'top' ? [p.region, p.facing, n.rot] : 0]);
    let v = views.get(n.id);
    if (!v || v.key !== key) {
      drop(n.id); v = { key, meshes: [] }; moving = true;
      for (const o of src) {
        const g1 = furGeometry(n, o); if (!g1) continue; const g = new THREE.InstancedBufferGeometry(); g.index = g1.index; for (const [k, a] of Object.entries(g1.attributes)) g.setAttribute(k, a); g.instanceCount = p.layers;
        const mat = furMaterial(); const m = o.isSkinnedMesh ? new THREE.SkinnedMesh(g, mat) : new THREE.Mesh(g, mat); if (o.isSkinnedMesh) { m.bindMode = o.bindMode; m.bind(o.skeleton, o.bindMatrix); }
        m.name = '__fur'; m.userData = { nodeId: n.id, fur: true, src: o, lag: null }; m.matrixAutoUpdate = false; m.frustumCulled = false; m.raycast = () => {}; m.receiveShadow = true;
        m.onBeforeRender = (r, _s, cam) => {   // as many layers as the fur is pixels long, up to "Layers"
          const u = mat.userData.u; const h = r.getRenderTarget()?.height || r.domElement.height; const c0 = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld); const d = cam.isPerspectiveCamera ? Math.max(0.05, c0.distanceTo(new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld)) - (m.userData.r ?? 1)) : 1;
          const px = u.uLen.value * h * cam.projectionMatrix.elements[5] / 2 / d; const L = Math.round(Math.max(12, Math.min(m.userData.layers, px * 0.9))); g.instanceCount = L; u.uLayers.value = L;
          const a2c = smooth && (r.getRenderTarget() ? r.getRenderTarget().samples > 0 : false); u.uA2C.value = a2c ? 1 : 0;
          if (mat.alphaToCoverage !== a2c) { mat.alphaToCoverage = a2c; mat.blending = a2c ? THREE.CustomBlending : THREE.NoBlending; mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.ZeroFactor; mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneFactor; }
        };
        c.parent.add(m); v.meshes.push(m);
      }
      views.set(n.id, v);
    }
    const W = steadyWind(n, p.wind, t); const rad = p.angle * Math.PI / 180;
    for (const m of v.meshes) {
      const o = m.userData.src, u = m.material.userData.u; o.updateWorldMatrix(true, false); m.parent.updateWorldMatrix(true, false);
      m.matrix.copy(m.parent.matrixWorld).invert().multiply(o.matrixWorld); m.updateMatrixWorld(true); m.visible = show && o.visible !== false; m.userData.layers = p.layers;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); m.userData.r = m.geometry.boundingSphere.radius * m.matrixWorld.getMaxScaleOnAxis();
      Object.assign(u.uLen, { value: p.length }); u.uAng.value = rad; u.uSag.value = p.sag; u.uGust.value = W.gust ?? p.turbulence; u.uResp.value = p.wind_response; u.uTime.value = t; u.uDens.value = p.density; u.uThick.value = p.thickness; u.uVar.value = p.length_random;
      u.uClump.value = p.clump; u.uFrizz.value = p.frizz; u.uShine.value = p.shine; u.uColVar.value = p.color_random; u.uSwing.value = p.swing; u.uComb.value.fromArray(p.comb); u.uWind.value.fromArray(W.v); u.uRoot.value.set(p.root_color); u.uTip.value.set(p.tip_color);
      const base = o.userData.orig || o.material, bm = Array.isArray(base) ? base[0] : base; const map = p.use_base ? bm?.map || null : null; if (m.material.map !== map) { m.material.map = map; m.material.needsUpdate = true; } m.material.color.set(0xffffff); if (p.use_base && bm?.color) m.material.color.copy(bm.color);
      // the swing: where the surface was a moment ago. Live, a damped spring follows it; on the timeline it is read from the animation
      const L = u.uLag.value.elements, M = m.matrixWorld.elements;
      if (!live) { const now = new THREE.Matrix4().copy(worldMatrix(n.id, evAt(t))).invert(); u.uLag.value.copy(worldMatrix(n.id, evAt(Math.max(0, t - 0.09)))).multiply(now).multiply(m.matrixWorld); m.userData.lag = null; }
      else {
        const g = m.userData.lag ||= { x: M.slice(), v: new Array(16).fill(0) }; let e = 0; const steps = Math.max(1, Math.ceil(dt / 0.008)), h = Math.min(0.1, dt) / steps;
        for (let s = 0; s < steps; s++) for (let i = 0; i < 16; i++) { g.v[i] += ((M[i] - g.x[i]) * 170 - g.v[i] * 11) * h; g.x[i] += g.v[i] * h; }
        for (let i = 0; i < 16; i++) { L[i] = g.x[i]; e = Math.max(e, Math.abs(M[i] - g.x[i]), Math.abs(g.v[i]) * 0.05); } if (e > 2e-4 && p.swing > 0) moving = true;
      }
    }
    if (clock && W.v.some((x) => x) && p.wind_response > 0) moving = true;
  }
  for (const id of [...views.keys()]) if (!alive.has(id)) { drop(id); moving = true; }
  return moving;
}
function drop(id) { for (const m of views.get(id)?.meshes || []) { m.userData.strands?.mesh.geometry.dispose(); m.userData.strands?.mesh.material.dispose(); m.parent?.remove(m); m.geometry.dispose(); m.material.dispose(); } views.delete(id); }

// ---------------------------------------------------------------- strands for reflections and shadows (path tracers)
const STRAND_SHADE = 1.25;   // the tracer already darkens the depth of the coat; this meets the brightness of the drawn fur
export const TRACE_ONLY = 9;   // a layer no rasteriser draws: only the path tracer, which doesn't look at layers, finds these
const V = (a) => a.value;
/** fur_bend in JavaScript: where a strand is at height h, with this frame's wind and swing (n, root: arrays; out: relative to the root, in strand lengths) */
function bendLive(n, R, free, u, lag, h, out) {
  const ang = V(u.uAng) * free, cb = V(u.uComb), W = V(u.uWind), gust = V(u.uGust), t = V(u.uTime), S = Math.sin;
  const cw = [cb.x + 0.35 * S(R[1] * 5.1 + R[2] * 3.7), cb.y + 0.175 * S(R[2] * 4.3 + R[0] * 6.1), cb.z + 0.35 * S(R[0] * 5.7 - R[1] * 4.9)];
  let d = cw[0] * n[0] + cw[1] * n[1] + cw[2] * n[2]; let c = [cw[0] - n[0] * d, cw[1] - n[1] * d, cw[2] - n[2] * d], L = Math.hypot(...c);
  if (L < 0.02) { c = [n[0] * n[2], n[1] * n[2], n[2] * n[2] - 1]; L = Math.hypot(...c); } if (L < 0.02) { c = [1, 0, 0]; L = 1; }
  const ca = Math.cos(ang), sa = S(ang) / L; const b = [n[0] * ca + c[0] * sa, n[1] * ca + c[1] * sa, n[2] * ca + c[2] * sa];
  const e = [lag[0], lag[1] - 0.8 * V(u.uSag), lag[2]]; const w = Math.hypot(W.x, W.y, W.z);
  if (w > 0.001) {
    const wd = [W.x / w, W.y / w, W.z / w], amt = (1 - Math.exp(-w * 0.16)) * V(u.uResp) * 1.6; const x = R[0] * wd[0] + R[1] * wd[1] + R[2] * wd[2];
    let sd = [wd[1] * 0.05 - wd[2], wd[2] * 0.03 - wd[0] * 0.05, wd[0] - wd[1] * 0.03]; const q = Math.hypot(...sd) || 1; sd = sd.map((v) => v / q); const y = R[0] * sd[0] + R[1] * sd[1] + R[2] * sd[2];
    const g = 0.55 + 0.45 * gust * (0.6 * S(x * 3.1 - t * (1.6 + 0.35 * w) + 1.7 * S(y * 2.3)) + 0.4 * S(x * 7.3 - t * (3.4 + 0.6 * w) + y * 4.1)), k = amt * gust * 0.22 * S(t * (5 + 0.5 * w) + x * 11 + y * 9);
    for (let i = 0; i < 3; i++) e[i] += wd[i] * amt * g + sd[i] * k;
  }
  const f = 0.25 + 0.75 * free; for (let i = 0; i < 3; i++) out[i] = b[i] * h + e[i] * f * h * h;
  const s = h / Math.max(1e-4, Math.hypot(out[0], out[1], out[2])); for (let i = 0; i < 3; i++) out[i] *= s;
  d = Math.max(0, 0.1 * h - (out[0] * n[0] + out[1] * n[1] + out[2] * n[2])); for (let i = 0; i < 3; i++) out[i] += n[i] * d; return out;
}
/** real strands of one fur mesh of the viewport as it is now, in world space: fewer and thicker than the drawn ones,
 *  with the same coverage, colours, wind and swing. Kept until something about the fur changes. */
export function traceStrands(m, count, segs = 4) {
  const u = m.material.userData.u, g = m.geometry, M = m.matrixWorld, still = !(u.uWind.value.lengthSq() > 0 && V(u.uResp) > 0);
  const key = JSON.stringify([count, M.elements, still ? 0 : V(u.uTime), ...Object.entries(u).filter(([k]) => !['uTime', 'uLayers', 'uA2C'].includes(k)).map(([, x]) => (x.value?.isColor ? x.value.getHex() : x.value?.elements || x.value)), m.material.color.getHex(), m.isSkinnedMesh ? m.skeleton.bones.map((b) => b.matrixWorld.elements.reduce((a, v, i) => a + v * (i + 1), 0).toFixed(4)) : 0]);
  const old = m.userData.strands; if (old?.key === key) return old.mesh;
  // the surface in world space
  const P0 = g.attributes.position, N0 = g.attributes.normal, F = g.attributes.furRoot, E = g.attributes.furRest, I = g.index.array, nv = P0.count; const P3 = new Float32Array(nv * 3), N3 = new Float32Array(nv * 3), L3 = new Float32Array(nv * 3); const a = new THREE.Vector3(), b = new THREE.Vector3(), NM = new THREE.Matrix3().getNormalMatrix(M);
  for (let i = 0; i < nv; i++) {
    a.fromBufferAttribute(P0, i); b.fromBufferAttribute(N0, i);
    if (m.isSkinnedMesh) { b.multiplyScalar(0.01).add(a); m.applyBoneTransform(i, a); m.applyBoneTransform(i, b); b.sub(a).normalize(); }
    b.applyMatrix3(NM).normalize().toArray(N3, 3 * i); b.copy(a).applyMatrix4(u.uLag.value); a.applyMatrix4(M).toArray(P3, 3 * i); b.sub(a).toArray(L3, 3 * i);
  }
  const cum = []; let total = 0; const c = new THREE.Vector3();
  for (let t = 0; t < I.length; t += 3) { const [i, j, k] = [I[t], I[t + 1], I[t + 2]]; if ((F.getW(i) + F.getW(j) + F.getW(k)) / 3 >= 0.05) { a.fromArray(P3, 3 * i); b.fromArray(P3, 3 * j).sub(a); c.fromArray(P3, 3 * k).sub(a); total += b.cross(c).length() / 2; } cum.push(total); }
  if (!(total > 0)) return null;
  const D = V(u.uDens), N = Math.max(1, Math.round(Math.min(count, total * D * D))), width = 0.75 * V(u.uThick) * Math.sqrt(total / N), K = segs + 1; let seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const nS = N * K * 2, under = []; for (let t = 0; t < I.length; t += 3) if (cum[t / 3] > (t ? cum[t / 3 - 1] : 0)) under.push(nS + I[t], nS + I[t + 1], nS + I[t + 2]);
  const pos = new Float32Array((nS + nv) * 3), nor = new Float32Array((nS + nv) * 3), col = new Float32Array((nS + nv) * 4), idx = new Uint32Array(N * segs * 6 + under.length); let q6 = 0, q8 = 0, qi = 0; const rc = V(u.uRoot), tc = V(u.uTip), mc = m.material.color, o = [0, 0, 0];
  for (let s = 0; s < N; s++) {
    const r = R() * total; let lo = 0, hi = cum.length - 1; while (lo < hi) { const x = (lo + hi) >> 1; if (cum[x] <= r) lo = x + 1; else hi = x; } let p = R(), q = R(); if (p + q > 1) { p = 1 - p; q = 1 - q; } const W3 = [1 - p - q, p, q];
    const at = [0, 0, 0], n = [0, 0, 0], root = [0, 0, 0], lag = [0, 0, 0]; let mask = 0, free = 0;
    for (let v = 0; v < 3; v++) { const i = I[3 * lo + v], w = W3[v]; for (let d = 0; d < 3; d++) { at[d] += P3[3 * i + d] * w; n[d] += N3[3 * i + d] * w; root[d] += F.getComponent(i, d) * w; lag[d] += L3[3 * i + d] * w; } mask += F.getW(i) * w; free += E.getW(i) * w; }
    const nl = Math.hypot(...n) || 1; for (let d = 0; d < 3; d++) n[d] /= nl; const full = V(u.uLen) * mask, len = full * (1 - V(u.uVar) * R()), shade = 1 + V(u.uColVar) * (R() - 0.5) * 1.2; const lk = V(u.uSwing) / Math.max(full, 0.02) * 0.35; for (let d = 0; d < 3; d++) lag[d] *= lk; const ll = Math.hypot(...lag); if (ll > 1.5) for (let d = 0; d < 3; d++) lag[d] *= 1.5 / ll;
    // each ribbon shows its flat side outwards, turned a little at random (seen from its back it would be lit from inside the coat)
    bendLive(n, root, free, u, lag, 0.6, o); const ol = Math.hypot(...o) || 1, T = [o[0] / ol, o[1] / ol, o[2] / ol]; let A = [T[1] * n[2] - T[2] * n[1], T[2] * n[0] - T[0] * n[2], T[0] * n[1] - T[1] * n[0]], al = Math.hypot(...A); if (al < 0.05) { A = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [n[2], 0, -n[0]]; al = Math.hypot(...A); } A = A.map((x) => x / al);
    const ph = (R() - 0.5) * 1.8, cp = Math.cos(ph), sp = Math.sin(ph), side = [A[0] * cp + (T[1] * A[2] - T[2] * A[1]) * sp, A[1] * cp + (T[2] * A[0] - T[0] * A[2]) * sp, A[2] * cp + (T[0] * A[1] - T[1] * A[0]) * sp]; const base = s * K * 2;
    for (let k = 0; k <= segs; k++) {
      const h = k / segs; bendLive(n, root, free, u, lag, h, o); const hw = width * 0.5 * (1 - 0.9 * h);
      for (const g1 of [-1, 1]) { for (let d = 0; d < 3; d++) { pos[q6 + d] = at[d] + o[d] * len + side[d] * hw * g1; nor[q6 + d] = n[d]; } q6 += 3;   // lit like the coat they belong to, not like flat ribbons
        const sh = shade * STRAND_SHADE; col[q8] = (rc.r + (tc.r - rc.r) * h) * mc.r * sh; col[q8 + 1] = (rc.g + (tc.g - rc.g) * h) * mc.g * sh; col[q8 + 2] = (rc.b + (tc.b - rc.b) * h) * mc.b * sh; col[q8 + 3] = 1; q8 += 4; }
      if (k < segs) { const i = base + 2 * k; idx.set([i, i + 1, i + 2, i + 1, i + 3, i + 2], qi); qi += 6; }
    }
  }
  // the undercoat, as in the drawn fur: the skin doesn't show between the strands
  for (let i = 0; i < nv; i++) { const l = V(u.uLen) * F.getW(i) * 0.12; for (let d = 0; d < 3; d++) { pos[q6 + d] = P3[3 * i + d] + N3[3 * i + d] * l; nor[q6 + d] = N3[3 * i + d]; } q6 += 3; const k = STRAND_SHADE; col[q8] = (rc.r * 0.7 + tc.r * 0.3) * mc.r * k; col[q8 + 1] = (rc.g * 0.7 + tc.g * 0.3) * mc.g * k; col[q8 + 2] = (rc.b * 0.7 + tc.b * 0.3) * mc.b * k; col[q8 + 3] = 1; q8 += 4; }
  idx.set(under, qi);
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); G.setAttribute('color', new THREE.BufferAttribute(col, 4)); G.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = old?.mesh.material || Object.assign(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, name: 'fur strands' }), { matte: true });   // matte: camera rays pass through (render.js, luxcore.js)
  const mesh = new THREE.Mesh(G, mat); mesh.name = '__strands'; mesh.userData.strands = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.layers.set(TRACE_ONLY); old?.mesh.geometry.dispose(); m.userData.strands = { key, mesh }; return mesh;
}

// ---------------------------------------------------------------- strands as geometry (exports that can't run a shader)
const fr = Math.fround;
/** FUR_BEND for the exporters, without wind */
function bend(nn, r, p, h, free = 1) {
  const c = new THREE.Vector3(...p.comb).add(new THREE.Vector3(Math.sin(r.y * 5.1 + r.z * 3.7), Math.sin(r.z * 4.3 + r.x * 6.1) * 0.5, Math.sin(r.x * 5.7 - r.y * 4.9)).multiplyScalar(0.35)); c.addScaledVector(nn, -c.dot(nn)); if (c.lengthSq() < 4e-4) c.set(0, 0, -1).addScaledVector(nn, nn.z); if (c.lengthSq() < 4e-4) c.set(1, 0, 0);
  const A = p.angle * free * Math.PI / 180; const b = nn.clone().multiplyScalar(Math.cos(A)).addScaledVector(c.normalize(), Math.sin(A)); const d = b.multiplyScalar(h); d.y -= 0.8 * p.sag * h * h * (0.25 + 0.75 * free); d.multiplyScalar(h / Math.max(1e-4, d.length())); return d.addScaledVector(nn, Math.max(0, 0.1 * h - d.dot(nn)));
}
/** the fur of a node as ribbons, in world space at the start: at most `count` strands (thicker, to cover as much) */
export function exportStrands(n, content, { count = 12000, segs = 5 } = {}) {
  const p = fur(n); const P3 = [], C3 = [], IX = []; const list = furSources(content).map((o) => [o, furGeometry(n, o, { maxTris: 4000, detail: 14 })]); const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], nn = new THREE.Vector3(), rt = new THREE.Vector3(), side = new THREE.Vector3(); let total = 0; const tris = [];
  for (const [o, g] of list) { const M = new THREE.Matrix4().multiplyMatrices(worldMatrix(n.id, evAt(0)), new THREE.Matrix4().copy(wrapperMatrix(o)).invert().multiply(o.matrixWorld)); const N3 = new THREE.Matrix3().getNormalMatrix(M); const pw = g.attributes.position.clone().applyMatrix4(M), nw = g.attributes.normal; const ix = g.index.array;
    for (let t = 0; t < ix.length; t += 3) { const m = (g.attributes.furRoot.getW(ix[t]) + g.attributes.furRoot.getW(ix[t + 1]) + g.attributes.furRoot.getW(ix[t + 2])) / 3; if (m < 0.05) continue; for (let q = 0; q < 3; q++) v[q].fromBufferAttribute(pw, ix[t + q]); const ar = side.copy(v[1]).sub(v[0]).cross(nn.copy(v[2]).sub(v[0])).length() / 2; total += ar; tris.push([total, pw, nw, N3, ix, t, g.attributes.furRoot]); } }
  if (!tris.length) return null; let seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; const want = Math.round(Math.min(count, total * p.density * p.density)); const width = 0.9 * p.thickness * Math.sqrt(total / want); const rc = new THREE.Color(p.root_color), tc = new THREE.Color(p.tip_color), cc = new THREE.Color();
  for (let s = 0; s < want; s++) {
    const r = R() * total; let lo = 0, hi = tris.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (tris[m][0] < r) lo = m + 1; else hi = m; } const [, pw, nw, N3, ix, t, fr4] = tris[lo]; let a = R(), b = R(); if (a + b > 1) { a = 1 - a; b = 1 - b; } const w3 = [1 - a - b, a, b]; const pt = new THREE.Vector3(); nn.set(0, 0, 0); rt.set(0, 0, 0); let mk = 0;
    for (let q = 0; q < 3; q++) { const i = ix[t + q]; pt.addScaledVector(v[0].fromBufferAttribute(pw, i), w3[q]); nn.addScaledVector(v[0].fromBufferAttribute(nw, i), w3[q]); rt.addScaledVector(v[0].fromBufferAttribute(fr4, i), w3[q]); mk += fr4.getW(i) * w3[q]; } nn.applyMatrix3(N3).normalize();
    const len = p.length * mk * (1 - p.length_random * R()), shade = 1 + p.color_random * (R() - 0.5) * 1.2; const base = P3.length / 3; side.set(R() - 0.5, R() - 0.5, R() - 0.5).cross(nn).normalize();
    for (let q = 0; q <= segs; q++) { const h = q / segs; const d = bend(nn, rt, p, h).multiplyScalar(len).add(pt); const hw = width * 0.5 * (1 - 0.9 * h); P3.push(fr(d.x - side.x * hw), fr(d.y - side.y * hw), fr(d.z - side.z * hw), fr(d.x + side.x * hw), fr(d.y + side.y * hw), fr(d.z + side.z * hw)); cc.copy(rc).lerp(tc, h).multiplyScalar(shade); C3.push(cc.r, cc.g, cc.b, cc.r, cc.g, cc.b); if (q < segs) { const i = base + 2 * q; IX.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C3, 3)); g.setIndex(IX); g.computeVertexNormals(); g.userData = { strands: want }; return g;
}
/** Unreal: every layer as geometry, in world space: UV1 = root x, y; UV2 = root z, height; vertex colour = the way the surface faces */
export function exportShells(n, content, layers = 24) {
  const p = fur(n); const P3 = [], N3o = [], U0 = [], U1 = [], U2 = [], U3 = [], IX = []; const pt = new THREE.Vector3(), nn = new THREE.Vector3(), rt = new THREE.Vector3();
  for (const o of furSources(content)) {
    const g = furGeometry(n, o, { maxTris: 3500, detail: 16 }); if (!g) continue; const M = new THREE.Matrix4().multiplyMatrices(worldMatrix(n.id, evAt(0)), new THREE.Matrix4().copy(wrapperMatrix(o)).invert().multiply(o.matrixWorld)); const NM = new THREE.Matrix3().getNormalMatrix(M); const A = g.attributes, nv = A.position.count;
    for (let L = layers; L >= 1; L--) { const h = L / layers, base = P3.length / 3;
      for (let i = 0; i < nv; i++) { pt.fromBufferAttribute(A.position, i).applyMatrix4(M); nn.fromBufferAttribute(A.normal, i).applyMatrix3(NM).normalize(); rt.fromBufferAttribute(A.furRoot, i); const d = bend(nn, rt, p, h, A.furRest.getW(i)).multiplyScalar(p.length * A.furRoot.getW(i)).add(pt); P3.push(d.x, d.y, d.z); N3o.push(nn.x, nn.y, nn.z); U0.push(A.furRest.getX(i), A.furRest.getY(i)); U1.push(rt.x, rt.y); U2.push(rt.z, h); U3.push(A.furRest.getZ(i), A.furRoot.getW(i)); }
      const ix = g.index.array; for (let t = 0; t < ix.length; t += 3) if (A.furRoot.getW(ix[t]) + A.furRoot.getW(ix[t + 1]) + A.furRoot.getW(ix[t + 2]) > 0.1) IX.push(base + ix[t], base + ix[t + 1], base + ix[t + 2]); }
  }
  if (!IX.length) return null; const g = new THREE.BufferGeometry(); const s = (k, a, c) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, c)); s('position', P3, 3); s('normal', N3o, 3); s('uv', U0, 2); s('uv1', U1, 2); s('uv2', U2, 2); s('uv3', U3, 2);   // rest normal and mask as UVs: an engine can bend colours, never these
  g.setIndex(IX); return g;
}

