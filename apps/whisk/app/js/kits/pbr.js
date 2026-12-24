// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - "Lit materials" of the high-poly kit: instead of one baked atlas, every texture stays a tiling material with normal, ambient
// occlusion, roughness, metallic and emission maps. The maps are worked out from the colours with plain filters: no AI, nothing to install.
// The scrambler breaks up the visible repeat with 3D Voronoi cells in world space (each cell shifts the texture, the borders are blended),
// so it also runs across the seams of modules. Bricks, tiles and boards would be cut by a shift: they only get slow colour variation.
import * as THREE from '../../vendor/three.module.js';
import { faceMaterial } from '../bake.js';
import { buildFaces, newell, partMatrix, faceUV } from '../geom.js';
import { adjust, texOrDefault } from '../textures.js';
import { assetOf } from '../assets.js';

// surface by category, then by texture id: rough, metal, bump (depth of the normal map), vary (roughness follows the brightness), cell = scrambler cell in metres (0 = keep the pattern)
const CAT = { Walls: [0.9, 0, 0.8, 0.1, 1.7], Brick: [0.88, 0, 2.2, 0.1, 0], Stone: [0.8, 0, 1.8, 0.15, 0], Roofs: [0.85, 0, 2.2, 0.1, 0], Ground: [0.88, 0, 1.3, 0.2, 1.7], Wood: [0.6, 0, 1, 0.25, 0], 'Metal & paint': [0.4, 0, 0.3, 0.25, 2.3],
  Nature: [0.95, 0, 1.6, 0.05, 1.3], Water: [0.06, 0, 0.8, 0, 1.9], 'Windows & glass': [0.06, 0.55, 0, 0, 0], 'Neon & glow': [0.5, 0, 0, 0, 0] };
const IDS = [[/steel|chrome|solar/, { metal: 1, rough: 0.3 }], [/bronze|black_metal|composite|grating/, { metal: 0.8, rough: 0.45 }], [/car|cab_/, { rough: 0.22, bump: 0, vary: 0.05, cell: 0 }], [/carglass/, { rough: 0.05, metal: 0.5 }], [/marble/, { rough: 0.25, bump: 0.15, vary: 0.1, cell: 2.3 }], [/tyre|rubber/, { rough: 0.95, metal: 0 }],
  [/cobble|paving|sett|crosswalk|road_line/, { cell: 0, bump: 2.4 }], [/gravel|dirt|rubble/, { cell: 1.7, bump: 2.6 }], [/concrete_cast|formwork/, { cell: 0 }], [/curtain|tower_glass/, { rough: 0.05, metal: 0.75, bump: 0.6, vary: 0 }], [/sash/, { rough: 0.25, metal: 0.2, bump: 0.6 }]];
export function surface(te) { const [rough, metal, bump, vary, cell] = CAT[te.category] || [0.8, 0, 1, 0.1, 0], s = { rough, metal, bump, vary, cell }; for (const [re, o] of IDS) if (re.test(te.id)) Object.assign(s, o); Object.assign(s, te.surf); if (te.mode === 'decal') s.cell = 0; return s; }

const cv = (w, h, data) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0); return c; };
// box blur that wraps around (the maps tile like the texture)
function blur(a, w, h, r) { const n = 2 * r + 1, t = new Float32Array(a.length), o = new Float32Array(a.length), m = (x, k) => ((x % k) + k) % k;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + m(x, w)]; for (let x = 0; x < w; x++) { t[y * w + x] = s / n; s += a[y * w + m(x + r + 1, w)] - a[y * w + m(x - r, w)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[m(y, h) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[m(y + r + 1, h) * w + x] - t[m(y - r, h) * w + x]; } } return o; }
const MAPS = new Map();
// { normal, orm } canvases of a texture. normal: OpenGL style (green = up); orm: red = occlusion, green = roughness, blue = metallic
export function maps(te) { const old = MAPS.get(te.id); if (old && old.src === te.data) return old; const { w, h } = te, D = te.data.data, s = surface(te), n = w * h, L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = (D[i * 4] * 0.3 + D[i * 4 + 1] * 0.59 + D[i * 4 + 2] * 0.11) / 255;
  const wide = blur(L, w, h, Math.max(2, w >> 5)), fine = blur(L, w, h, 1), H = new Float32Array(n); let dev = 0;       // stains and shadows are wide, relief is small: keep what differs from the surroundings
  for (let i = 0; i < n; i++) { H[i] = fine[i] - wide[i]; dev += Math.abs(H[i]) / n; } const gain = Math.min(1 / Math.max(dev, 0.004), 40);
  const N = new Uint8ClampedArray(n * 4), O = new Uint8ClampedArray(n * 4), k = s.bump * 0.16 * gain * Math.min(1, w / 512 + 0.25), pane = te.panes;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, xl = y * w + (x + w - 1) % w, xr = y * w + (x + 1) % w, yu = ((y + h - 1) % h) * w + x, yd = ((y + 1) % h) * w + x;
    let dx = (H[xl] - H[xr]) * k, dy = (H[yd] - H[yu]) * k;
    if (pane) { const a = x / w * pane[0], b = y / h * pane[1], c = Math.floor(a), r = Math.floor(b), q = (z) => { const v = Math.sin(c * 127.1 + r * 311.7 + z) * 43758.5453; return v - Math.floor(v) - 0.5; }; dx += q(1) * 0.03 + (a - c - 0.5) * 0.035; dy += q(2) * 0.03 - (b - r - 0.5) * 0.035; }   // glass panes never stand perfectly flat: broken reflections
    const l = 127.5 / Math.hypot(dx, dy, 1); N[i * 4] = 127.5 + dx * l; N[i * 4 + 1] = 127.5 + dy * l; N[i * 4 + 2] = 127.5 + l; N[i * 4 + 3] = 255;
    O[i * 4] = 255 * Math.min(1, 1 + Math.min(0, H[i]) * gain * 0.16 * Math.min(1, s.bump)); O[i * 4 + 1] = 255 * Math.min(1, Math.max(0.04, s.rough - H[i] * gain * s.vary * 0.3)); O[i * 4 + 2] = 255 * s.metal; O[i * 4 + 3] = 255; }
  const m = { src: te.data, normal: cv(w, h, N), orm: cv(w, h, O), ...s }; MAPS.set(te.id, m); return m; }

// ---------------- geometry: one group per material, UVs that tile, normals smoothed over soft edges ----------------
// an imported model keeps its own picture as one material
const OWN = new Map(); const ownTex = (id, a) => { const o = OWN.get(id); if (o && o.data === a.data) return o; const D = a.data, c = document.createElement('canvas'); c.width = a.w; c.height = a.h; c.getContext('2d').putImageData(D, 0, 0); const t = { id: 'model_' + id, category: '', mode: 'decal', data: D, img: c, w: a.w, h: a.h, tile: 1, surf: { rough: 0.7, bump: 0 } }; OWN.set(id, t); return t; };
const slug = (s) => String(s).replace(/[^A-Za-z0-9]+/g, '_');
export function litPiece(piece) { const B = new Map(); let tris = 0;
  for (const part of piece.parts) { if (part.hidden || (part.shape !== 'mesh' && texOrDefault(part.mat.tex)?.blend)) continue; const own = part.shape === 'mesh' ? assetOf(part) : null; if (part.shape === 'mesh' && !own) continue;
    const M = partMatrix(part), NM = new THREE.Matrix3().getNormalMatrix(M), faces = buildFaces(part.shape, part.p, own && own.uvLit ? { uv: own.uvLit } : null), at = new Map(), mid = own && own.center ? new THREE.Vector3(...own.center).multiplyScalar(part.p.scale || 1).applyMatrix4(M) : null;
    const F = faces.map(f => { const nl = newell(f.v), area = nl.length(); nl.normalize(); const wv = f.v.map(v => v.clone().applyMatrix4(M)), nw = nl.clone().applyMatrix3(NM).normalize(), key = wv.map(v => `${Math.round(v.x * 2000)},${Math.round(v.y * 2000)},${Math.round(v.z * 2000)}`); key.forEach(k => { if (!at.has(k)) at.set(k, []); at.get(k).push([nw, area]); }); return { f, nl, nw, wv, key }; });
    for (const { f, nl, nw, wv, key } of F) { const { te, mode, hsv } = own ? { te: own.kit && !own.low ? { ...own.te, mode: 'decal' } : ownTex(own.kit ? own.id + '_' + own.te.id : part.p.asset, own), mode: 'own', hsv: part.mat } : faceMaterial(part, f.role, f), fit = mode === 'fit', c = [hsv.h || 0, hsv.s || 0, hsv.v || 0], id = [te.id, ...c, te.tile, fit ? 'fit' : ''].join('|');
      if (!B.has(id)) B.set(id, { te, fit, c, name: 'whisk_pbr__' + slug(te.id) + (c.some(x => x) ? '__' + slug(c.map(x => Math.round(x) < 0 ? 'm' + -Math.round(x) : Math.round(x)).join('_')) : '') + (fit ? '__fit' : te.tile !== undefined ? '__' + slug(+te.tile.toFixed(3)) : ''), pos: [], nor: [], uv: [] }); const b = B.get(id);
      const uv = own ? f.uvs.map(([a, b]) => [a, 1 - b]) : faceUV(f.v, nl, mode, te.tile), ns = mid ? wv.map(v => v.clone().sub(mid).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize()) : key.map(k => { const s = new THREE.Vector3(); for (const [n, a] of at.get(k)) if (n.dot(nw) > 0.76) s.addScaledVector(n, a); return s.lengthSq() ? s.normalize() : nw; });
      for (let k = 1; k < wv.length - 1; k++) { tris++; for (const i of [0, k, k + 1]) { b.pos.push(wv[i].x, wv[i].y, wv[i].z); b.nor.push(ns[i].x, ns[i].y, ns[i].z); b.uv.push(uv[i][0], 1 - uv[i][1]); } }
      // leaves light up like one round crown: the same normals on both sides, so the back is its own triangle
      if (mid) for (let k = 1; k < wv.length - 1; k++) { tris++; for (const i of [0, k + 1, k]) { b.pos.push(wv[i].x, wv[i].y, wv[i].z); b.nor.push(ns[i].x, ns[i].y, ns[i].z); b.uv.push(uv[i][0], 1 - uv[i][1]); } } } }
  const pos = [], nor = [], uv = [], groups = []; for (const b of B.values()) { groups.push({ ...b, start: pos.length / 3, count: b.pos.length / 3 }); for (const [to, from] of [[pos, b.pos], [nor, b.nor], [uv, b.uv]]) for (const x of from) to.push(x); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return { geometry: g, groups, stats: { tris } }; }

// ---------------- materials ----------------
const COLOR = new Map(), MATS = new Map(), TEXS = new WeakMap();
function tinted(te, c, glow) { const src = glow ? te.edata : te.data; if (!c.some(x => x)) return glow ? te.emis : te.img; const key = te.id + c + !!glow, old = COLOR.get(key); if (old && old.src === src) return old.c;
  const D = src.data, o = new Uint8ClampedArray(D.length), m = { h: c[0], s: c[1], v: c[2] }; for (let i = 0; i < D.length; i += 4) { const q = adjust(D[i], D[i + 1], D[i + 2], m); o[i] = q[0]; o[i + 1] = q[1]; o[i + 2] = q[2]; o[i + 3] = D[i + 3]; } const r = { src, c: cv(te.w, te.h, o) }; COLOR.set(key, r); return r.c; }
const tex = (c, srgb) => { let t = TEXS.get(c); if (!t) { t = new THREE.CanvasTexture(c); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; TEXS.set(c, t); } return t; };
// what the exporters need to know about one material: { name, files: { file name: canvas }, albedo, normal, orm, emission, cell, tile, cut }
export function recipe(g) { const { te, c } = g, m = maps(te), id = slug(te.id), files = {}, add = (k, cvs) => { const n = `${id}${k}.png`; files[n] = cvs; return n; }, t = c.some(x => x) ? '_' + g.name.split('__')[2] : '';
  return { name: g.name, files, albedo: add(t + '_color', tinted(te, c)), normal: add('_normal', m.normal), orm: add('_orm', m.orm), emission: te.edata ? add(t + '_glow', tinted(te, c, true)) : null, cell: g.fit ? 0 : m.cell, panes: !g.fit && te.panes || null, tile: te.tile, vary: g.fit || te.category === 'Windows & glass' || !m.bump ? 0 : 1, cut: !!te.hasAlpha, leaf: !!(te.surf && te.surf.leaf) }; }
export function material(g, scramble = true) { const key = g.name + scramble, old = MATS.get(key); if (old && old.userData.src === g.te.data) return old; const m = maps(g.te), r = recipe(g);
  const t = new THREE.MeshStandardMaterial({ name: g.name, map: tex(tinted(g.te, g.c), true), normalMap: tex(m.normal), roughnessMap: tex(m.orm), metalnessMap: tex(m.orm), aoMap: tex(m.orm), roughness: 1, metalness: 1 }); t.normalScale.set(1, -1); // UVs run down, like glTF
  if (g.te.edata) { t.emissiveMap = tex(tinted(g.te, g.c, true), true); t.emissive = new THREE.Color(1, 1, 1); } if (g.te.hasAlpha) { t.alphaTest = 0.5; if (!r.leaf) t.side = THREE.DoubleSide; }
  Object.defineProperty(t.userData, 'src', { value: g.te.data, enumerable: false }); if (scramble) scrambleThree(t, r); MATS.set(key, t); return t; }
export function litMesh(piece, name, scramble = true) { const r = litPiece(piece), mats = r.groups.map(g => material(g, scramble)); if (mats.length > 1) r.groups.forEach((g, i) => r.geometry.addGroup(g.start, g.count, i));
  const m = new THREE.Mesh(r.geometry, mats.length > 1 ? mats : mats[0]); m.name = name; m.whisk = { surfaces: r.groups.map(g => ({ name: g.name, kind: 'pbr', recipe: recipe(g) })), clip: null }; m.stats = r.stats; return m; }

// ---------------- the scrambler ----------------
// one source for WebGL and Godot; Unreal gets the same maths in HLSL below. wk_cells: offsets of the two nearest Voronoi cells + how much of the first
const CORE = `
vec3 wk_hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float wk_noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); float r = 0.0;
	for (int k = 0; k < 8; k++) { vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2)); vec3 w = mix(1.0 - f, f, o); r += wk_hash(i + o).x * w.x * w.y * w.z; } return r; }
float wk_cells(vec3 p, out vec2 oa, out vec2 ob) { vec3 b = floor(p - 0.5); float d1 = 9.0, d2 = 9.0; oa = vec2(0.0); ob = vec2(0.0);
	for (int k = 0; k < 8; k++) { vec3 c = b + vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2)); vec3 h = wk_hash(c + 17.0); float d = length(c + 0.5 + (h - 0.5) * 0.7 - p);
		if (d < d1) { d2 = d1; ob = oa; d1 = d; oa = h.zy; } else if (d < d2) { d2 = d; ob = h.zy; } }
	return 0.5 + 0.5 * smoothstep(0.0, 0.22, d2 - d1); }
vec2 wk_panes(vec2 uv, vec3 org, vec2 n) { vec3 h = wk_hash(vec3(floor(uv.y * n.y + 0.001) + 31.0, floor(org.y + 0.5) + 7.0, floor(org.x + org.z * 3.0 + 0.5))); return floor(h.xy * n) / n; }
`;
function scrambleThree(mat, r) { if (!r.cell && !r.vary && !r.panes) return; const on = r.cell > 0 || !!r.panes; mat.customProgramCacheKey = () => 'wk' + on + r.cell + r.vary + r.panes;
  mat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wkPos; varying vec3 wkOrg;').replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\nwkPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nwkPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif\nwkOrg = modelMatrix[3].xyz;');
    const f = (x) => x.toFixed(4), T = (n, uv) => on ? `mix(textureGrad(${n}, ${uv} + wkB, wkX, wkY), textureGrad(${n}, ${uv} + wkA, wkX, wkY), wkW)` : `texture2D(${n}, ${uv})`;
    const inc = (n) => THREE.ShaderChunk[n].replace(/texture2D\(\s*(\w+)\s*,\s*(\w+)\s*\)/g, (_, a, b) => T(a, b));
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 wkPos; varying vec3 wkOrg;\n' + CORE).replace('#include <map_fragment>', `${on ? `vec2 wkA, wkB; float wkW = ${r.panes ? `1.0; wkA = wkB = wk_panes(vMapUv, wkOrg, vec2(${f(r.panes[0])}, ${f(r.panes[1])}))` : `wk_cells(wkPos / ${f(r.cell)}, wkA, wkB)`}; vec2 wkX = dFdx(vMapUv), wkY = dFdy(vMapUv);` : ''}\n${inc('map_fragment')}\nfloat wkN = wk_noise(wkPos * 0.37) * 0.6 + wk_noise(wkPos * 1.3) * 0.4 - 0.5; ${r.vary ? 'diffuseColor.rgb *= 1.0 + wkN * 0.34;' : ''}`)
      .replace('#include <normal_fragment_maps>', inc('normal_fragment_maps')).replace('#include <roughnessmap_fragment>', inc('roughnessmap_fragment') + (r.vary ? '\nroughnessFactor = clamp(roughnessFactor + wkN * 0.18, 0.04, 1.0);' : '')).replace('#include <metalnessmap_fragment>', inc('metalnessmap_fragment')).replace('#include <emissivemap_fragment>', inc('emissivemap_fragment')); }; }

// Godot 4 spatial shader used by every lit material (parameters differ)
export const godotTileShader = (cut, leaf) => `shader_type spatial;
// Whisk lit material: tiling texture + maps, scrambled in world space so the repeat does not show. Moving objects: turn use_world off.
render_mode ${cut && !leaf ? 'cull_disabled' : 'cull_back'};
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D orm_tex : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D emission_tex : source_color, hint_default_black, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float cell_size = 1.7; // metres per Voronoi cell, 0 = keep the pattern (bricks, tiles, boards)
uniform vec2 pane_grid = vec2(0.0); // curtain walls: panes and floors per tile; every floor is shifted by whole panes
uniform float variation : hint_range(0.0, 1.0) = 0.34;
uniform float normal_strength : hint_range(0.0, 4.0) = 1.0;
uniform float emission_energy = 1.0;
uniform bool use_world = true;
varying vec3 wk_pos;
varying vec3 wk_org;
${CORE}
void vertex() { wk_pos = use_world ? (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz : VERTEX; wk_org = MODEL_MATRIX[3].xyz; }
void fragment() {
	vec2 a = vec2(0.0), b = vec2(0.0); float w = 1.0;
	if (cell_size > 0.0) { w = wk_cells(wk_pos / cell_size, a, b); }
	else if (pane_grid.x > 0.0) { a = wk_panes(UV, wk_org, pane_grid); b = a; }
	vec2 dx = dFdx(UV), dy = dFdy(UV);
	vec4 c = mix(textureGrad(albedo_tex, UV + b, dx, dy), textureGrad(albedo_tex, UV + a, dx, dy), w);
	vec3 n = mix(textureGrad(normal_tex, UV + b, dx, dy).rgb, textureGrad(normal_tex, UV + a, dx, dy).rgb, w);
	vec3 orm = mix(textureGrad(orm_tex, UV + b, dx, dy).rgb, textureGrad(orm_tex, UV + a, dx, dy).rgb, w);
	float v = (wk_noise(wk_pos * 0.37) * 0.6 + wk_noise(wk_pos * 1.3) * 0.4 - 0.5) * variation;
	ALBEDO = c.rgb * (1.0 + v); ${cut ? 'ALPHA = c.a; ALPHA_SCISSOR_THRESHOLD = 0.5;' : ''}${leaf ? ' BACKLIGHT = c.rgb * 0.45;' : ''}
	NORMAL_MAP = n; NORMAL_MAP_DEPTH = normal_strength;
	AO = orm.r; AO_LIGHT_AFFECT = 0.3; ROUGHNESS = clamp(orm.g + v * 0.5, 0.04, 1.0); METALLIC = orm.b;
	EMISSION = textureGrad(emission_tex, UV + a, dx, dy).rgb * emission_energy;
}
`;
// Unreal: Custom node code. P = world position in cm (Z up) -> metres, Y up. Returns float4(offset a, offset b); the weight and the variation have their own nodes
const HL = CORE.replace(/\bvec([23])\b/g, 'float$1').replace(/\bmix\(/g, 'lerp(').replace(/\bfract\(/g, 'frac(').replace(/float([23])\(0\.0\)/g, (_, n) => `float${n}(${Array(+n).fill('0.0').join(', ')})`);
export const unrealCode = () => { const body = 'struct WK {' + HL.replace(/\n/g, '\n') + '}; WK k; float3 q = float3(P.x, P.z, -P.y) / 100.0;'; return { panes: body.replace('float3 q = float3(P.x, P.z, -P.y) / 100.0;', 'float3 q = float3(P.x, P.z, -P.y) / 100.0; return UV + k.wk_panes(UV, q, N);'), cells: body + ' float2 a, b; k.wk_cells(q / Cell, a, b); return float4(a, b);', weight: body + ' float2 a, b; return k.wk_cells(q / Cell, a, b);', vary: body + ' return k.wk_noise(q * 0.37) * 0.6 + k.wk_noise(q * 1.3) * 0.4 - 0.5;' }; };
