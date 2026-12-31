// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Scatter3D: grass, plants, trees and rocks (or the user's own models) spread over surfaces, for level design.
//   - the library: vendor/scatter (low-poly: Kenney's Nature Kit; high-poly: Poly Haven's scans and Whisk's trees; built
//     by tools/make_scatter.mjs). A thing to scatter is lib:<id>, asset:<id>[|<piece>] or node:<id> (an object of the scene);
//   - placing: the same seed always gives the same places. Every candidate has its own random numbers, so more density
//     adds things without moving the others;
//   - drawing: one InstancedMesh per variant and material, so thousands cost a few draw calls; plants sway on the GPU;
//   - exports: scatterCopies() gives the models and where they stand (Godot: MultiMesh, Blender: instances, Unreal: HISM).
// No UI here (scatterui.js) and no viewport: viewport.js passes what it knows in `ctx`.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { P, node, nodes } from './doc.js';
import { SCATTER_DEFAULTS } from './scatterprops.js';
import { instantiate } from './importers.js';
import { steadyWind } from './softbody.js';

export { SCATTER_DEFAULTS, defaultScatterProps } from './scatterprops.js';
export const scatter = (n) => ({ ...SCATTER_DEFAULTS, ...n.props });
export const scatterNodes = () => Object.values(nodes()).filter((n) => n.type === 'Scatter3D');
export const MAX_COPIES = 60000, MAX_TRIES = 500000;
const F = (k, label, type, o = {}) => ({ k, label, type, ...o });
export const SCATTER_FIELDS = [
  F('density', 'Density', 'float', { min: 0.001, max: 200, step: 0.05, unit: '/m²', tip: 'How many in every square metre. Grass: 5 to 30. Bushes: 0.1 to 0.5. Trees: 0.01 to 0.1.' }),
  F('spacing', 'Keep apart', 'float', { min: 0, max: 50, step: 0.05, unit: 'm', tip: 'The smallest distance between two of them, so trees and rocks do not grow into each other. 0: anywhere.' }),
  F('seed', 'Seed', 'int', { min: 0, max: 99999, step: 1, tip: 'Another number gives another arrangement. The same number always gives the same one.' }),
  F('scale_min', 'Size from', 'float', { min: 0.01, max: 20, step: 0.02, unit: '×' }), F('scale_max', 'Size to', 'float', { min: 0.01, max: 20, step: 0.02, unit: '×' }),
  F('turn', 'Random turn', 'float', { min: 0, max: 360, step: 5, unit: '°', tip: 'How far each one may be turned around itself. 0: all look the same way.' }),
  F('tilt', 'Random lean', 'float', { min: 0, max: 90, step: 1, unit: '°' }),
  F('align', 'Follow the slope', 'float', { min: 0, max: 1, step: 0.05, tip: '0: they stand straight up, as trees do. 1: they stand on the surface, as stones and moss do.' }),
  F('sink', 'Sink in', 'float', { min: -2, max: 5, step: 0.01, unit: 'm', tip: 'How deep they go into the ground. Negative: they float above it.' }),
  F('color_random', 'Colour variation', 'float', { min: 0, max: 1, step: 0.05, tip: 'Lighter, darker, warmer and cooler copies.' }),
  F('wind', 'Wind', 'float', { min: 0, max: 4, step: 0.05, tip: 'How much plants sway: 0 still, 1 a breeze. With Wind3D nodes in the scene they follow those.' }),
];
export const SCATTER_WHERE = [
  F('slope', 'Steepest slope', 'float', { min: 0, max: 180, step: 1, unit: '°', tip: '0: only flat ground. 45: hills too. 90: walls. 180: undersides as well.' }),
  F('patches', 'Patches', 'float', { min: 0, max: 1, step: 0.05, tip: '0: everywhere the same. Higher: they gather in patches and leave bare ground between them.' }),
  F('patch_size', 'Patch size', 'float', { min: 0.1, max: 100, step: 0.1, unit: 'm', show: (p) => (p.patches ?? 0) > 0 }),
  F('clear', 'Stay clear of other objects', 'bool', { tip: 'Nothing grows inside or right under the other objects of the scene: houses, roads, props.' }),
  F('height_limit', 'Limit the height', 'bool', { tip: 'Only between two heights: no trees above the snow line, reeds only by the water.' }),
  F('height_min', 'From height', 'float', { min: -1000, max: 1000, step: 0.1, unit: 'm', show: (p) => p.height_limit }), F('height_max', 'To height', 'float', { min: -1000, max: 1000, step: 0.1, unit: 'm', show: (p) => p.height_limit }),
];

// ---------- ready-made mixes: layers of items, each with its own density ----------
const L = (name, items, o) => ({ name, items: items.map((x) => (Array.isArray(x) ? { src: 'lib:' + x[0], weight: x[1] ?? 1, scale: x[2] ?? 1 } : { src: 'lib:' + x, weight: 1, scale: 1 })), ...o });
const ROCKS = { align: 0.8, tilt: 12, scale_min: 0.5, scale_max: 1.5, slope: 70, collision: true, wind: 0 }, TREES = { align: 0, tilt: 2, scale_min: 0.75, scale_max: 1.3, slope: 35, collision: true };
export const SCATTER_PRESETS = {
  low_meadow: ['Meadow', 'low', [L('Grass', [['low_grass', 3], ['low_grass_tall', 1]], { density: 6, patches: 0.15 }), L('Flowers', ['low_flowers_red', 'low_flowers_yellow', 'low_flowers_purple'], { density: 0.6, patches: 0.55, patch_size: 2.5 })]],
  low_grass: ['Grass', 'low', [L('Grass', [['low_grass', 3], ['low_grass_tall', 1]], { density: 7 })]],
  low_forest: ['Forest', 'low', [L('Trees', [['low_tree', 2], ['low_oak', 2], ['low_pine', 1]], { ...TREES, density: 0.12, spacing: 2.6 }), L('Undergrowth', [['low_bush', 2], ['low_plant', 2], ['low_mushrooms', 1], ['low_stump', 0.4], ['low_log', 0.3]], { density: 0.35, spacing: 0.6 }), L('Grass', [['low_grass', 3], ['low_grass_tall', 1]], { density: 3, patches: 0.4 })]],
  low_pines: ['Pine wood', 'low', [L('Pines', [['low_pine', 2], ['low_pine_tall', 3]], { ...TREES, density: 0.14, spacing: 2.4 }), L('Rocks', [['low_rock', 3], ['low_boulder', 1]], { ...ROCKS, density: 0.12 }), L('Grass', ['low_grass'], { density: 2, patches: 0.5 })]],
  low_autumn: ['Autumn wood', 'low', [L('Trees', [['low_autumn', 3], ['low_oak', 1]], { ...TREES, density: 0.12, spacing: 2.6 }), L('Ground', [['low_grass_tall', 2], ['low_mushrooms', 1], ['low_log', 0.4]], { density: 0.8 })]],
  low_rocks: ['Rocks', 'low', [L('Rocks', [['low_rock', 5], ['low_boulder', 1], ['low_rock_tall', 0.4]], { ...ROCKS, density: 0.35, spacing: 0.5 })]],
  low_desert: ['Desert', 'low', [L('Cactus', ['low_cactus'], { ...TREES, density: 0.05, spacing: 2, wind: 0 }), L('Rocks', [['low_rock_brown', 2], ['low_rock', 1]], { ...ROCKS, density: 0.1 })]],
  low_beach: ['Palm beach', 'low', [L('Palms', ['low_palm'], { ...TREES, tilt: 8, density: 0.04, spacing: 3 }), L('Ground', [['low_plant', 2], ['low_rock', 1]], { density: 0.15 })]],
  high_meadow: ['Meadow', 'high', [L('Grass', [['high_grass', 6], ['high_grass_dry', 1]], { density: 7, scale_min: 0.8, scale_max: 1.4 }), L('Flowers', [['high_dandelion', 2, 1.6], ['high_empodium', 2, 1.4], ['high_gazania', 1, 1.6], ['high_celandine', 1, 1.3]], { density: 2, patches: 0.4, patch_size: 2 })]],
  high_grass: ['Grass', 'high', [L('Grass', [['high_grass', 1]], { density: 8, scale_min: 0.8, scale_max: 1.4 })]],
  high_lawn: ['Lawn', 'high', [L('Lawn', [['high_lawn', 1]], { density: 16, scale_min: 0.8, scale_max: 1.2, tilt: 2, align: 1 })]],
  high_forest: ['Forest', 'high', [L('Trees', [['high_oak', 2], ['high_ash', 2], ['high_young', 1]], { ...TREES, density: 0.07, spacing: 3.6 }), L('Undergrowth', [['high_fern', 4], ['high_bush', 0.6], ['high_nettle', 1], ['high_weed', 2]], { density: 0.6, patches: 0.4, scale_min: 1, scale_max: 1.8 }), L('Forest floor', [['high_branches', 3], ['high_bark', 3], ['high_stump', 0.5], ['high_trunk', 0.4], ['high_mossy_rocks', 0.5, 0.5]], { density: 0.15, align: 0.9, wind: 0, collision: true }), L('Grass', [['high_grass', 1]], { density: 5, patches: 0.35 })]],
  high_pines: ['Pine wood', 'high', [L('Pines', [['high_pine', 1]], { ...TREES, density: 0.08, spacing: 3 }), L('Forest floor', [['high_grey_rocks', 1, 0.6], ['high_branches', 3], ['high_moss', 6, 2]], { density: 0.5, align: 1, wind: 0 }), L('Ferns', [['high_fern', 1]], { density: 0.4, patches: 0.5, scale_min: 1, scale_max: 1.7 })]],
  high_autumn: ['Autumn birches', 'high', [L('Birches', [['high_autumn', 1]], { ...TREES, density: 0.1, spacing: 2.6 }), L('Dry grass', [['high_grass_dry', 3], ['high_grass', 1]], { density: 5 })]],
  high_rocks: ['Rocks', 'high', [L('Rocks', [['high_mossy_rocks', 2, 0.5], ['high_grey_rocks', 2, 0.5], ['high_boulder', 0.4]], { ...ROCKS, density: 0.12, spacing: 0.8 }), L('Stones', [['high_stones', 1]], { density: 1.5, align: 1, tilt: 20, wind: 0, patches: 0.4 })]],
};

// ---------- the library ----------
let LIB = null;
export const scatterLibrary = () => (LIB ||= fetch('vendor/scatter/library.json').then((r) => r.json()));
export let LIB_BY_ID = {}; scatterLibrary().then((l) => { LIB_BY_ID = Object.fromEntries(l.map((x) => [x.id, x])); }).catch((e) => { LIB = null; console.warn('scatter library', e); });
const files = new Map(), sources = new Map();   // file -> Promise<scene>; src -> { variants } | Promise
const loadFile = (f) => { if (!files.has(f)) files.set(f, new GLTFLoader().loadAsync('vendor/scatter/' + f).then((g) => g.scene).catch((e) => { files.delete(f); throw e; })); return files.get(f); };
/** plain float geometry in the model's own space, whatever the file stored */
function flat(mesh, inv) {
  const g = new THREE.BufferGeometry(), s = mesh.geometry, m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld), nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3(), c = s.attributes.position.count;
  const pos = new Float32Array(c * 3), nor = new Float32Array(c * 3); if (!s.attributes.normal) s.computeVertexNormals();
  for (let i = 0; i < c; i++) { v.fromBufferAttribute(s.attributes.position, i).applyMatrix4(m).toArray(pos, i * 3); v.fromBufferAttribute(s.attributes.normal, i).applyMatrix3(nm).normalize().toArray(nor, i * 3); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  const uv = s.attributes.uv, u = new Float32Array(c * 2); if (uv) for (let i = 0; i < c; i++) { u[i * 2] = uv.getX(i); u[i * 2 + 1] = uv.getY(i); } g.setAttribute('uv', new THREE.BufferAttribute(u, 2));
  if (s.attributes.color) { const k = new Float32Array(c * 3); for (let i = 0; i < c; i++) { k[i * 3] = s.attributes.color.getX(i); k[i * 3 + 1] = s.attributes.color.getY(i); k[i * 3 + 2] = s.attributes.color.getZ(i); } g.setAttribute('color', new THREE.BufferAttribute(k, 3)); }
  g.setIndex(s.index ? new THREE.BufferAttribute(Uint32Array.from(s.index.array), 1) : new THREE.BufferAttribute(Uint32Array.from({ length: c }, (_, i) => i), 1));
  if (m.determinant() < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } }
  return g;
}
/** an object as one variant: a geometry per material, its height and reach */
function variantOf(obj, { name = '', own = false } = {}) {
  obj.updateMatrixWorld(true); const inv = own ? new THREE.Matrix4().copy(obj.matrixWorld).invert() : new THREE.Matrix4();   // the library's files keep their scale on the node
  const by = new Map();
  obj.traverse((o) => { if (!o.isMesh || o.userData.pick || o.userData.glyph || o.userData.helper || o.isInstancedMesh) return; const src = o.userData.orig || o.material;
    if (Array.isArray(src)) { const g = flat(o, inv); for (const gr of o.geometry.groups) { const q = g.clone(); q.setIndex(new THREE.BufferAttribute(g.index.array.slice(gr.start, gr.start + gr.count), 1)); add(src[gr.materialIndex], q); } } else add(src, flat(o, inv)); });
  function add(m, g) { if (!m) return; if (!by.has(m)) by.set(m, []); by.get(m).push(g); }
  const parts = []; const box = new THREE.Box3();
  for (const [m, gs] of by) { if (gs.some((g) => !g.attributes.color)) gs.forEach((g) => g.deleteAttribute('color')); const g = gs.length > 1 ? mergeGeometries(gs) : gs[0]; g.computeBoundingBox(); box.union(g.boundingBox); parts.push({ geometry: g, material: m }); }
  const h = box.isEmpty() ? 0 : Math.max(0.001, box.max.y); return { name, parts, height: h, radius: box.isEmpty() ? 0 : Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 };
}
/** the variants of a thing to scatter: { variants, sway, kind, name } or null when it is gone */
export async function scatterSource(src, ctx) {
  const [kind, ref] = [src.slice(0, src.indexOf(':')), src.slice(src.indexOf(':') + 1)];
  if (kind === 'lib') {
    if (!sources.has(src)) sources.set(src, (async () => { const it = (await scatterLibrary()).find((x) => x.id === ref); if (!it) return null; const sc = await loadFile(it.file); const variants = [];
      for (let i = 0; i < it.variants; i++) { const o = sc.getObjectByName(`${ref}_${i}`); if (o) variants.push(variantOf(o, { name: `${ref}_${i}` })); }
      for (const v of variants) for (const p of v.parts) { p.material.side = p.material.alphaTest > 0 ? THREE.DoubleSide : THREE.FrontSide; if (p.material.map) p.material.map.anisotropy = 4; p.sway = /_bark$/.test(p.material.name) ? it.sway * 0.8 : it.sway; }
      return { variants, sway: it.sway, kind: it.kind, name: it.name }; })().catch((e) => { sources.delete(src); throw e; }));
    return sources.get(src);
  }
  if (kind === 'asset') {
    const [id, piece] = ref.split('|'); const a = P.doc.assets[id]; if (!a) return null; const key = src + ':' + a.added;
    if (!sources.has(key)) sources.set(key, instantiate(a, piece ?? null).then((o) => ({ variants: [variantOf(o, { name: a.name, own: true })], sway: 0, kind: 'own', name: a.name.replace(/\.[^.]+$/, '') })).catch((e) => { sources.delete(key); throw e; }));
    return sources.get(key);
  }
  if (kind === 'node') { const n = node(ref), c = n && ctx?.contentOf(ref); if (!c || !['MeshInstance3D', 'Instance'].includes(n.type)) return null; const v = variantOf(c, { name: n.name, own: true }); return v.parts.length ? { variants: [v], sway: 0, kind: 'own', name: n.name } : null; }
  return null;
}
export function sourceName(src) { const r = src.slice(src.indexOf(':') + 1); if (src.startsWith('lib:')) return LIB_BY_ID[r]?.name || r; if (src.startsWith('node:')) return node(r)?.name || 'Missing object'; const [a, pc] = r.split('|'); const x = P.doc.assets[a]; return x ? (pc != null && x.meta?.pieces?.find((q) => String(q.id) === pc)?.name) || x.name.replace(/\.[^.]+$/, '') : 'Missing file'; }

// ---------- placing ----------
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const h3 = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, z, s) { const a = Math.floor(x), b = Math.floor(y), c = Math.floor(z); const f = (t) => t * t * (3 - 2 * t); const u = f(x - a), v = f(y - b), w = f(z - c); const m = (p, q, t) => p + (q - p) * t;
  return m(m(m(h3(a, b, c, s), h3(a + 1, b, c, s), u), m(h3(a, b + 1, c, s), h3(a + 1, b + 1, c, s), u), v), m(m(h3(a, b, c + 1, s), h3(a + 1, b, c + 1, s), u), m(h3(a, b + 1, c + 1, s), h3(a + 1, b + 1, c + 1, s), u), v), w); }
/** painted places: the last stroke that touches a point decides. Strokes are [x, y, z, radius, 1 adds / 0 erases] in world space */
function painted(strokes, fill) {
  if (!strokes?.length) return () => fill; let big = 0.5; for (const s of strokes) big = Math.max(big, s[3]); const G = new Map(), k = (x, z) => x + ',' + z;
  strokes.forEach((s, i) => { for (let x = Math.floor((s[0] - s[3]) / big); x <= Math.floor((s[0] + s[3]) / big); x++) for (let z = Math.floor((s[2] - s[3]) / big); z <= Math.floor((s[2] + s[3]) / big); z++) { const q = k(x, z); if (!G.has(q)) G.set(q, []); G.get(q).push(i); } });
  return (x, y, z) => { const c = G.get(k(Math.floor(x / big), Math.floor(z / big))); if (c) for (let i = c.length - 1; i >= 0; i--) { const s = strokes[c[i]]; if ((x - s[0]) ** 2 + (y - s[1]) ** 2 + (z - s[2]) ** 2 <= s[3] * s[3]) return !!s[4]; } return fill; };
}
/**
 * where everything stands. surfaces: [{ id, tris: Float32Array (local), matrix }], items: [{ weight, scale, variants, height }],
 * blockers: a MeshBVH in world space or null. Returns { places: [{ item, variant, m: Matrix4 elements, tint: [r, g, b] }], full }
 */
export function place(p, surfaces, items, blockers = null) {
  const out = []; let full = false; const W = items.reduce((s, it) => s + (it.variants ? Math.max(0, it.weight) : 0), 0); if (!(W > 0) || !(p.density > 0)) return { places: out, full, area: 0 };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3(), nn = new THREE.Vector3(), pt = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), dir = new THREE.Vector3(), sc = new THREE.Vector3(), M = new THREE.Matrix4(), ray = new THREE.Ray();
  const minY = Math.cos((p.slope ?? 45) * Math.PI / 180) - 1e-6; const on = painted(p.strokes, p.fill !== false); const cell = Math.max(0.01, p.spacing || 0), grid = new Map(); let areaAll = 0;
  surfaces.forEach((S, si) => {
    // the triangles that are flat enough, by area, in world space
    const T = [], cum = []; let area = 0; const t = S.tris;
    for (let i = 0; i < t.length; i += 9) { a.fromArray(t, i).applyMatrix4(S.matrix); b.fromArray(t, i + 3).applyMatrix4(S.matrix); c.fromArray(t, i + 6).applyMatrix4(S.matrix); nn.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a)); const d = nn.length(); if (d < 1e-10 || nn.y / d < minY) continue; area += d / 2; cum.push(area); T.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, nn.x / d, nn.y / d, nn.z / d); }
    if (!cum.length) return; areaAll += area; let N = Math.round(area * p.density); if (N > MAX_TRIES) { N = MAX_TRIES; full = true; }
    for (let i = 0; i < N; i++) {
      if (out.length >= MAX_COPIES) { full = true; break; }
      const r = rng((Math.imul(p.seed + 1, 73856093) ^ Math.imul(i + 1, 19349663) ^ Math.imul(si + 1, 83492791)) | 0); r();
      const want = r() * area; let lo = 0, hi = cum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < want) lo = mid + 1; else hi = mid; }
      let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const o = lo * 12;
      const x = T[o] + (T[o + 3] - T[o]) * u + (T[o + 6] - T[o]) * v, y = T[o + 1] + (T[o + 4] - T[o + 1]) * u + (T[o + 7] - T[o + 1]) * v, z = T[o + 2] + (T[o + 5] - T[o + 2]) * u + (T[o + 8] - T[o + 2]) * v;
      if (p.height_limit && (y < p.height_min || y > p.height_max)) continue; if (!on(x, y, z)) continue;
      if (p.patches > 0) { const k = 1 / Math.max(0.05, p.patch_size), w = 0.7 * noise(x * k, y * k, z * k, p.seed) + 0.3 * noise(x * k * 2.7, y * k * 2.7, z * k * 2.7, p.seed + 7); if (w + (r() - 0.5) * 0.12 < 0.2 + p.patches * 0.5) continue; } else r();
      let pick = r() * W, item = 0; for (; item < items.length - 1; item++) { const w = items[item].variants ? Math.max(0, items[item].weight) : 0; if (pick < w) break; pick -= w; } if (!items[item].variants) continue;
      const it = items[item], variant = Math.min(it.variants - 1, Math.floor(r() * it.variants)); const s = (p.scale_min + (p.scale_max - p.scale_min) * r()) * (it.scale ?? 1); const ry = r(), rt = r(), rd = r(), t1 = r(), t2 = r();
      if (p.spacing > 0) { const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell); let near = false; for (let dx = -1; dx <= 1 && !near; dx++) for (let dy = -1; dy <= 1 && !near; dy++) for (let dz = -1; dz <= 1 && !near; dz++) for (const g of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) if ((g[0] - x) ** 2 + (g[1] - y) ** 2 + (g[2] - z) ** 2 < p.spacing * p.spacing) { near = true; break; } if (near) continue; }
      if (blockers) { ray.origin.set(x, y + 0.02, z); ray.direction.copy(up); const hit = blockers.raycastFirst(ray, THREE.DoubleSide); if (hit && (hit.face.normal.y > 0 || hit.distance < Math.max(0.3, it.height * s))) continue; }   // seen from its back: it is inside something
      if (p.spacing > 0) { const k = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push([x, y, z]); }
      nn.set(T[o + 9], T[o + 10], T[o + 11]); dir.copy(up).lerp(nn, p.align).normalize(); if (dir.lengthSq() < 0.5) dir.copy(nn); q.setFromUnitVectors(up, dir);
      const lean = p.tilt * rt * Math.PI / 180, la = rd * Math.PI * 2; q.multiply(q2.setFromAxisAngle(ab.set(Math.cos(la), 0, Math.sin(la)), lean)); q.multiply(q2.setFromAxisAngle(up, (ry - 0.5) * p.turn * Math.PI / 180));
      pt.set(x, y, z).addScaledVector(dir, -(p.sink || 0)); M.compose(pt, q, sc.setScalar(s));
      const k = p.color_random, l = 1 + (t1 - 0.5) * 0.7 * k, w = (t2 - 0.5) * 0.35 * k; out.push({ item, variant, m: M.elements.slice(), tint: [l * (1 + w), l, l * (1 - w)] });
    }
  });
  return { places: out, full, area: areaAll };
}

// ---------- drawing ----------
const TIME = { value: 0 };
/** the sway, in world space: the higher up a plant, the more it moves; gusts travel along the wind */
export const SWAY = `
vec3 scatter_sway(vec3 wp, vec3 root, float h, vec3 wnd, float amount, float t) {
  float w = length(wnd); if (w < 0.001 || amount <= 0.0) { return vec3(0.0); }
  vec3 d = wnd / w; vec3 s = vec3(-d.z, 0.0, d.x); float x = dot(root, d); float y = max(0.0, wp.y - root.y); float k = clamp(y / max(h, 0.001), 0.0, 1.2); k *= k;
  float gust = 0.55 + 0.45 * sin(x * 0.45 - t * (0.7 + 0.12 * w) + 1.3 * sin(dot(root, s) * 0.31)); float quick = sin(t * (2.1 + 0.3 * w) + x * 2.3 + dot(root, s) * 1.7) + 0.5 * sin(t * 4.7 + wp.x * 3.1 + wp.z * 2.7);
  float amp = (1.0 - exp(-w * 0.18)) * amount * min(h, 1.6) * 0.32;
  return (d * (0.35 + gust + 0.18 * quick) + s * 0.22 * quick) * amp * k - vec3(0.0, amp * k * 0.18 * gust, 0.0);
}`;
function swaying(src, u) {
  const m = src.clone(); m.userData = { ...src.userData, scatterOf: src }; m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uTime: TIME });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nuniform vec3 uScWind; uniform float uScH, uScAmt, uTime; varying float vScY;\n${SWAY}`)
      .replace('#include <project_vertex>', `vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
 mvPosition = instanceMatrix * mvPosition; vec3 scRoot = (modelMatrix * instanceMatrix[3]).xyz; float scS = length(instanceMatrix[1].xyz);
#else
 vec3 scRoot = modelMatrix[3].xyz; float scS = 1.0;
#endif
 vScY = position.y / max(uScH, 0.001); mvPosition = modelMatrix * mvPosition; mvPosition.xyz += scatter_sway(mvPosition.xyz, scRoot, uScH * scS, uScWind, uScAmt, uTime); mvPosition = viewMatrix * mvPosition; gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vScY; uniform float uScShade;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= mix(1.0 - uScShade, 1.0, smoothstep(0.0, 0.7, vScY));')   // darker between the stems
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));   // both sides of a leaf are lit alike
  }; m.customProgramCacheKey = () => 'diffuser-scatter-3'; return m;
}
const views = new Map();   // node id -> { group, key, wind, counts, full, uniforms, token }
export const scatterView = (id) => views.get(id) || null;
export const scatterViews = () => [...views.values()];
const keyOf = (p) => { const { wind, collision, ...q } = p; void wind; void collision; return JSON.stringify(q); };
/** the surfaces and what may stand on them, as numbers place() understands; also what they depend on, as text */
function gather(n, p, ctx) {
  const surfaces = [], deps = []; let waiting = false;
  for (const id of p.surfaces) { const s = node(id); if (!s) continue; const t = ctx.tris(s), w = ctx.wrapper(id); if (!t || !w) { waiting = true; continue; } if (!t.tris.length) { if (s.type === 'Instance') waiting = true; continue; } surfaces.push({ id, tris: t.tris, matrix: w.matrixWorld.clone() }); deps.push(t.key, w.matrixWorld.elements.map((v) => v.toFixed(4)).join()); }
  let block = null; if (p.clear) { const own = new Set([...p.surfaces, ...p.items.filter((x) => x.src.startsWith('node:')).map((x) => x.src.slice(5))]); block = []; for (const x of Object.values(nodes())) { if (own.has(x.id) || !['MeshInstance3D', 'Instance'].includes(x.type) || !ctx.shown(x)) continue; const t = ctx.tris(x), w = ctx.wrapper(x.id); if (!t?.tris.length || !w) continue; block.push({ tris: t.tris, matrix: w.matrixWorld.clone() }); deps.push('b' + t.key, w.matrixWorld.elements.map((v) => v.toFixed(3)).join()); } }
  for (const it of p.items) if (it.src.startsWith('node:')) { const x = node(it.src.slice(5)); deps.push(x ? ctx.tris(x)?.key + JSON.stringify(x.props.material || x.props.material_overrides || 0) : 'gone'); }
  return { surfaces, block, deps, waiting };
}
function blockBVH(block) { if (!block?.length) return null; const n = block.reduce((s, b) => s + b.tris.length, 0), pos = new Float32Array(n), v = new THREE.Vector3(); let o = 0; for (const b of block) for (let i = 0; i < b.tris.length; i += 3, o += 3) v.fromArray(b.tris, i).applyMatrix4(b.matrix).toArray(pos, o); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); return new MeshBVH(g); }
/** the parts and places of one Scatter3D, computed now: { items: [{ src, source }], places, full } */
export async function scatterNow(n, ctx) {
  const p = scatter(n); const G = gather(n, p, ctx); const src = await Promise.all(p.items.map((it) => scatterSource(it.src, ctx).catch(() => null)));
  const items = p.items.map((it, i) => ({ weight: it.weight ?? 1, scale: it.scale ?? 1, variants: src[i]?.variants.length || 0, height: src[i] ? Math.max(...src[i].variants.map((v) => v.height)) : 0 }));
  return { p, sources: src, ...place(p, G.surfaces, items, blockBVH(G.block)), waiting: G.waiting };
}
let running = 0;
/** brings every Scatter3D up to date. Returns true when something on screen changed. ctx: { tris, wrapper, contentOf, shown, request } */
export function updateScatter(ctx) {
  let changed = false; const live = new Set();
  for (const n of scatterNodes()) {
    live.add(n.id); let V = views.get(n.id); if (!V) { V = { group: new THREE.Group(), key: null, meshes: [], total: 0, full: false }; V.group.name = '__scatter'; V.group.matrixAutoUpdate = false; views.set(n.id, V); }
    const w = ctx.wrapper(n.id), host = ctx.contentOf(n.id); if (!w || !host) continue; if (V.group.parent !== host) { host.add(V.group); changed = true; }
    w.updateWorldMatrix(true, false); V.group.matrix.copy(host.matrixWorld.copy(w.matrixWorld)).invert(); V.group.matrixWorldNeedsUpdate = true;   // its things stand in the world, wherever the node is
    const p = scatter(n); const G = gather(n, p, ctx); V.waiting = G.waiting; const key = keyOf(p) + '|' + G.deps.join('|'); if (key === V.key) continue; V.key = key; const token = (V.token = Symbol()); running++;
    scatterNow(n, ctx).then((R) => { if (V.token !== token || !node(n.id)) return; fill(V, R, n); ctx.request(n.id); }).catch((e) => console.warn('scatter', e)).finally(() => running--);
  }
  for (const [id, V] of views) if (!live.has(id)) { clearView(V); V.group.parent?.remove(V.group); views.delete(id); changed = true; }
  return changed;
}
/** renders and exports wait for this */
export async function scatterReady(ctx) { for (let i = 0; i < 400; i++) { updateScatter(ctx); if (!running && !scatterViews().some((v) => v.waiting && i < 100)) return; await new Promise((r) => setTimeout(r, 25)); } }
function clearView(V) { for (const m of V.meshes) { V.group.remove(m); m.dispose(); if (m.material.userData.scatterOf) m.material.dispose(); } V.meshes = []; }
function fill(V, R, n) {
  clearView(V); V.total = R.places.length; V.full = R.full; V.area = R.area; V.tris = 0; const by = new Map(); for (const x of R.places) { const k = x.item + ':' + x.variant; if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
  const M = new THREE.Matrix4(), C = new THREE.Color(); V.sway = 0; V.wind = { value: new THREE.Vector3() };
  for (const [k, list] of by) { const [i, v] = k.split(':').map(Number), S = R.sources[i], X = S.variants[v]; const big = S.kind !== 'grass' && S.kind !== 'flower' && S.kind !== 'plant';
    for (const part of X.parts) { const sway = part.sway || 0; V.sway = Math.max(V.sway, sway); const amt = { value: 0 };
      const im = new THREE.InstancedMesh(part.geometry, sway || part.material.alphaTest > 0 ? swaying(part.material, { uScWind: V.wind, uScH: { value: X.height }, uScAmt: amt, uScShade: { value: big ? 0 : 0.5 } }) : part.material, list.length); im.userData = { nodeId: n.id, liveShader: true, scatter: true, orig: part.material, sway, amt }; im.castShadow = big; im.receiveShadow = true;
      list.forEach((x, j) => { im.setMatrixAt(j, M.fromArray(x.m)); im.setColorAt(j, C.setRGB(...x.tint)); }); im.computeBoundingSphere(); V.group.add(im); V.meshes.push(im); V.tris += (part.geometry.index.count / 3) * list.length; } }
}
/** moves the plants: true when the picture changes. t: seconds */
export function swayScatter(t) {
  let moving = false; TIME.value = t;
  for (const [id, V] of views) { const n = node(id); if (!n || !V.sway || !V.meshes.length) continue; const p = scatter(n); const s = steadyWind(n, [0, 0, 0], 0).v; const own = Math.hypot(...s) > 0.01; V.wind.value.set(...(own ? s : [1.7, 0, 0.8])); for (const m of V.meshes) if (m.userData.sway) m.userData.amt.value = p.wind * m.userData.sway; if (p.wind > 0) moving = true; }
  return moving;
}

// ---------- exports ----------
/** what a Scatter3D becomes elsewhere: [{ name, src, kind, sway, variants: [{ parts, height, radius, list: [{ m, tint }] }] }] and its settings */
export async function scatterCopies(n, ctx) {
  await scatterReady(ctx); const R = await scatterNow(n, ctx); const out = R.p.items.map((it, i) => { const S = R.sources[i]; return S && { name: S.name, src: it.src, kind: S.kind, sway: S.sway, variants: S.variants.map((v) => ({ ...v, list: [] })) }; });
  for (const x of R.places) out[x.item].variants[x.variant].list.push(x);
  const items = out.filter(Boolean).map((o) => ({ ...o, variants: o.variants.filter((v) => v.list.length) })).filter((o) => o.variants.length); return { items, total: R.places.length, full: R.full, props: R.p };
}
/** one variant as a plain object for the glTF writer */
export function variantObject(v, name) { const g = new THREE.Group(); g.name = name; v.parts.forEach((p, i) => { const m = new THREE.Mesh(p.geometry, p.material); m.name = v.parts.length > 1 ? `${name}_${i ? 'b'.repeat(i) : 'a'}` : name + '_mesh'; if (p.material.map) p.material.map.userData.mimeType ||= 'image/webp'; if (p.material.normalMap) p.material.normalMap.userData.mimeType ||= 'image/webp'; g.add(m); }); return g; }
