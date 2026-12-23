// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// PBR Maker presets (0.9): common materials with their maps made procedurally (seamless, 512 px), so
// they cost nothing to ship and tile on any mesh. Each preset gives a spec (Godot StandardMaterial3D
// names, see pbr.js) and canvases for its maps; adding one to a project turns the canvases into images.
// Liquid presets (water, honey, oil…) are surfaces for FluidDomain3D too.
import { MAT_DEFAULTS, addImage, addLibraryMaterial, library } from './pbr.js';

const N = 512;
// ---------- seamless noise ----------
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
// value noise on a lattice that wraps every `p` cells (tileable)
function vnoise(x, y, p, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (a) => ((a % p) + p) % p; const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// fractal noise at u,v in 0..1, base frequency f (cells per tile), 0..1
function fbm(u, v, f, oct = 5, s = 1, gain = 0.5) { let a = 0.5, t = 0, n = 0; for (let o = 0; o < oct; o++) { t += a * vnoise(u * f, v * f, f, s + o * 17); n += a; a *= gain; f *= 2; } return t / n; }
// stretched fbm (brushed metal): frequency fx across, fy along
function fbm2(u, v, fx, fy, oct = 4, s = 1) { let a = 0.5, t = 0, n = 0; for (let o = 0; o < oct; o++) { t += a * vnoise(u * fx, v * fy, Math.max(fx, fy), s + o * 31); n += a; a *= 0.5; fx *= 2; fy *= 2; } return t / n; }
// Worley (cells per tile `c`): [F1, F2] distances, tileable
function worley(u, v, c, s = 7) {
  const x = u * c, y = v * c, xi = Math.floor(x), yi = Math.floor(y); let f1 = 9, f2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j; const wx = ((cx % c) + c) % c, wy = ((cy % c) + c) % c;
    const px = cx + hash(wx, wy, s), py = cy + hash(wx, wy, s + 1); const d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return [f1, f2];
}
const mix = (a, b, t) => a + (b - a) * t; const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

// ---------- map builders ----------
function field(fn) { const f = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) f[y * N + x] = fn(x / N, y / N); return f; }
function canvasOf(fn) {
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); const d = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const p = fn(x, y, x / N, y / N); const i = (y * N + x) * 4; d.data[i] = p[0]; d.data[i + 1] = p[1]; d.data[i + 2] = p[2]; d.data[i + 3] = p[3] ?? 255; }
  g.putImageData(d, 0, 0); return c;
}
const grey = (f) => canvasOf((x, y) => { const v = clamp(f[y * N + x]) * 255; return [v, v, v]; });
// ORM: R ambient occlusion, G roughness, B metallic (Unreal's and glTF's packing)
const ormOf = (ao, rough, metal) => canvasOf((x, y) => { const i = y * N + x; return [clamp(ao ? ao[i] : 1) * 255, clamp(rough[i]) * 255, clamp(metal ? metal[i] : 0) * 255]; });
// OpenGL normal map from a height field (wraps, so it tiles)
function normalOf(hf, strength = 4) {
  return canvasOf((x, y) => {
    const H = (a, b) => hf[((b + N) % N) * N + ((a + N) % N)];
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength; const l = Math.hypot(dx, dy, 1);
    return [(-dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255];
  });
}
const aoOf = (hf, k = 1.5) => { const out = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (const [a, b] of [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, -3], [3, -3], [-3, 3]]) s += Math.max(0, hf[((y + b + N) % N) * N + ((x + a + N) % N)] - hf[y * N + x]); out[y * N + x] = clamp(1 - s * k); } return out; };

// ---------- the presets ----------
const P = [];
const def = (id, name, category, tags, make, extra = {}) => P.push({ id, name, category, tags, make, ...extra });

def('gold', 'Gold (polished)', 'Metal', ['gold', 'metal', 'jewellery'], () => {
  const r = field((u, v) => 0.12 + 0.1 * fbm(u, v, 8, 4, 3));
  return { spec: { albedo: '#ffc356', metallic: 1, roughness: 1, specular: 0.5 }, maps: { roughness_texture: grey(r) } };
});
def('silver', 'Silver', 'Metal', ['silver', 'metal', 'chrome'], () => ({ spec: { albedo: '#f2f1ee', metallic: 1, roughness: 0.12 }, maps: {} }));
def('copper', 'Copper', 'Metal', ['copper', 'metal'], () => {
  const r = field((u, v) => 0.2 + 0.25 * fbm(u, v, 6, 5, 5));
  const col = canvasOf((x, y, u, v) => mixc([238, 152, 112], [200, 110, 80], fbm(u, v, 4, 4, 9)));
  return { spec: { metallic: 1, roughness: 1 }, maps: { albedo_texture: col, roughness_texture: grey(r) } };
});
def('brushed_steel', 'Brushed steel', 'Metal', ['steel', 'metal', 'brushed', 'aluminium'], () => {
  const s = field((u, v) => fbm2(u, v, 2, 256, 3, 11));
  const h = field((u, v) => fbm2(u, v, 2, 256, 3, 11) * 0.5);
  return { spec: { albedo: '#c9cbcf', metallic: 1, roughness: 1, normal_scale: 0.5 }, maps: { roughness_texture: grey(s.map((x) => 0.25 + 0.25 * x)), normal_texture: normalOf(h, 6) } };
});
def('rusty_iron', 'Rusty iron', 'Metal', ['rust', 'iron', 'metal', 'old'], () => {
  const m = field((u, v) => sstep(0.42, 0.58, fbm(u, v, 4, 6, 21)));   // 1 = bare metal
  const h = field((u, v, i) => (1 - sstep(0.42, 0.58, fbm(u, v, 4, 6, 21))) * (0.4 + 0.6 * fbm(u, v, 32, 3, 22)));
  const col = canvasOf((x, y, u, v) => { const t = m[y * N + x]; const rust = mixc([120, 52, 22], [176, 88, 40], fbm(u, v, 16, 4, 23)); return mixc(rust, [140, 140, 145], t); });
  return { spec: { metallic: 1, roughness: 1, height_scale: 0.01 }, maps: { albedo_texture: col, orm_texture: ormOf(aoOf(h), m.map((t) => mix(0.9, 0.35, t)), m), normal_texture: normalOf(h, 3) } };
});
def('marble_white', 'Marble (Carrara)', 'Stone', ['marble', 'stone', 'white'], () => {
  const vein = field((u, v) => { const t = Math.sin((u + v * 0.6 + fbm(u, v, 3, 6, 31) * 1.6) * Math.PI * 4); return Math.pow(1 - Math.abs(t), 12) * 0.8 + Math.pow(1 - Math.abs(Math.sin((u * 0.7 - v + fbm(u, v, 4, 6, 33) * 2) * Math.PI * 6)), 30) * 0.5; });
  const col = canvasOf((x, y, u, v) => { const t = clamp(vein[y * N + x]); const base = mixc([226, 224, 220], [210, 210, 207], fbm(u, v, 6, 4, 34)); return mixc(base, [112, 114, 120], t);   /* white stone stays under ~0.75 linear, like real marble */ });
  return { spec: { roughness: 1, specular: 0.5, clearcoat: 0.3, clearcoat_roughness: 0.05 }, maps: { albedo_texture: col, roughness_texture: grey(vein.map((t) => 0.12 + 0.1 * t)) } };
});
def('marble_black', 'Marble (Nero Marquina)', 'Stone', ['marble', 'stone', 'black'], () => {
  const vein = field((u, v) => { const [f1, f2] = worley(u + fbm(u, v, 4, 5, 41) * 0.3, v, 5, 42); return Math.pow(1 - sstep(0, 0.08, f2 - f1), 2); });
  const col = canvasOf((x, y, u, v) => mixc(mixc([18, 18, 20], [30, 30, 33], fbm(u, v, 8, 4, 43)), [232, 230, 226], vein[y * N + x] * 0.9));
  return { spec: { roughness: 0.1, clearcoat: 0.4, clearcoat_roughness: 0.04 }, maps: { albedo_texture: col } };
});
def('rough_stone', 'Rough stone', 'Stone', ['stone', 'rock', 'rough'], () => {
  const h = field((u, v) => { const [f1] = worley(u, v, 6, 51); return 0.55 * fbm(u, v, 8, 6, 52) + 0.45 * (1 - clamp(f1)); });
  const col = canvasOf((x, y, u, v) => { const t = h[y * N + x]; return mixc([92, 88, 82], [150, 146, 138], t * 0.8 + 0.2 * fbm(u, v, 32, 3, 53)); });
  return { spec: { roughness: 1, height_scale: 0.04 }, maps: { albedo_texture: col, orm_texture: ormOf(aoOf(h, 2), h.map((t) => 0.95 - 0.15 * t), null), normal_texture: normalOf(h, 6), height_texture: grey(h) } };
});
def('concrete', 'Concrete', 'Stone', ['concrete', 'cement', 'urban'], () => {
  const pits = field((u, v) => { const [f1] = worley(u, v, 40, 61); return sstep(0.05, 0.12, f1); });
  const h = field((u, v, x) => 0.5 + 0.3 * fbm(u, v, 16, 5, 62));
  for (let i = 0; i < h.length; i++) h[i] = h[i] * (0.7 + 0.3 * pits[i]);
  const col = canvasOf((x, y, u, v) => { const t = fbm(u, v, 4, 5, 63); const g = 140 + 30 * t - 40 * (1 - pits[y * N + x]); return [g, g * 0.99, g * 0.96]; });
  return { spec: { roughness: 0.9 }, maps: { albedo_texture: col, normal_texture: normalOf(h, 3) } };
});
def('kintsugi', 'Kintsugi', 'Ceramic', ['kintsugi', 'ceramic', 'gold', 'japanese', 'pottery'], () => {
  // glazed ceramic broken along Voronoi edges, the seams filled with gold
  const seam = field((u, v) => { const w = fbm(u, v, 6, 4, 71) * 0.08; const [f1, f2] = worley(u + w, v - w, 4, 72); const [g1, g2] = worley(u - w, v + w, 9, 73); return Math.max(1 - sstep(0.015, 0.035, f2 - f1), (1 - sstep(0.008, 0.02, g2 - g1)) * sstep(0.5, 0.6, fbm(u, v, 3, 3, 74))); });
  const col = canvasOf((x, y, u, v) => mixc(mixc([24, 40, 52], [34, 58, 72], fbm(u, v, 3, 4, 75)), [255, 196, 90], seam[y * N + x]));
  const rough = seam.map((t) => mix(0.08, 0.28, t)); const h = seam.map((t) => t * 0.6);
  return { spec: { roughness: 1, metallic: 1, clearcoat: 0.5, clearcoat_roughness: 0.03, height_scale: 0.003 }, maps: { albedo_texture: col, orm_texture: ormOf(null, rough, seam), normal_texture: normalOf(h, 2) } };
});
def('glazed_ceramic', 'Glazed ceramic', 'Ceramic', ['ceramic', 'porcelain', 'glaze'], () => ({ spec: { albedo: '#e4e0d8', roughness: 0.08, clearcoat: 0.6, clearcoat_roughness: 0.02 }, maps: {} }));
def('terracotta', 'Terracotta', 'Ceramic', ['terracotta', 'clay', 'pottery'], () => {
  const h = field((u, v) => fbm(u, v, 24, 4, 81));
  const col = canvasOf((x, y, u, v) => mixc([166, 84, 52], [196, 110, 72], fbm(u, v, 5, 4, 82)));
  return { spec: { roughness: 0.85 }, maps: { albedo_texture: col, normal_texture: normalOf(h, 1.5) } };
});
def('wood_oak', 'Oak wood', 'Organic', ['wood', 'oak', 'timber'], () => {
  const ring = field((u, v) => { const r = (u + fbm(u, v * 0.25, 4, 5, 91) * 0.35) * 18; return Math.pow(r - Math.floor(r), 3); });
  const col = canvasOf((x, y, u, v) => mixc([196, 146, 92], [122, 78, 42], clamp(ring[y * N + x] * 0.8 + 0.2 * fbm2(u, v, 64, 4, 3, 92))));
  return { spec: { roughness: 1 }, maps: { albedo_texture: col, roughness_texture: grey(ring.map((t) => 0.5 + 0.25 * t)), normal_texture: normalOf(ring.map((t) => t * 0.3), 2) } };
});
def('leather', 'Leather', 'Organic', ['leather', 'skin'], () => {
  const h = field((u, v) => { const [f1, f2] = worley(u, v, 48, 101); return sstep(0, 0.25, f2 - f1) * 0.8 + 0.2 * fbm(u, v, 16, 3, 102); });
  const col = canvasOf((x, y, u, v) => mixc([58, 32, 20], [96, 56, 34], fbm(u, v, 6, 4, 103) * 0.6 + h[y * N + x] * 0.4));
  return { spec: { roughness: 1 }, maps: { albedo_texture: col, roughness_texture: grey(h.map((t) => 0.85 - 0.3 * t)), normal_texture: normalOf(h, 1.5) } };   // rougher, softer grain: no sparkly glints under strong lights
});
// ---------- fabrics (drapes, curtains, clothes): woven threads, seamless at any tiling ----------
// thread height of a weave: plain (over-under) or twill (diagonal, denim); f threads per tile
function weave(u, v, f, twill = false) {
  const i = Math.floor(u * f), j = Math.floor(v * f); const over = twill ? ((i + j) % 4 + 4) % 4 < 2 : (i + j) % 2 === 0;
  const across = Math.abs(Math.sin(Math.PI * v * f)), along = Math.abs(Math.sin(Math.PI * u * f));
  return over ? 0.55 + 0.45 * across : 0.55 + 0.45 * along - 0.25;
}
const fabric = (id, name, tags, { colA, colB, f = 96, twill = false, rough = 0.95, spec = {}, normal = 1.2, slub = 0.25, alpha = null }) => def(id, name, 'Fabric', ['fabric', 'cloth', ...tags], () => {
  const h = field((u, v) => weave(u, v, f, twill) * (1 - slub) + slub * fbm2(u, v, 4, 64, 3, id.length * 13));
  const col = canvasOf((x, y, u, v) => { const c = mixc(colA, colB, clamp(h[y * N + x] * 0.7 + 0.3 * fbm(u, v, 8, 3, id.length * 7))); return alpha ? [...c, clamp(alpha(u, v, h[y * N + x])) * 255] : c; });
  return { spec: { roughness: 1, double_sided: true, ...spec }, maps: { albedo_texture: col, roughness_texture: grey(h.map((t) => rough - 0.08 * t)), normal_texture: normalOf(h.map((t) => t * 0.25), normal) } };
});
fabric('fabric_cotton', 'Cotton', ['cotton', 'drape', 'sheet', 'shirt'], { colA: [214, 210, 200], colB: [240, 237, 230], f: 128 });
fabric('fabric_linen', 'Linen', ['linen', 'drape', 'curtain', 'natural'], { colA: [184, 168, 140], colB: [222, 210, 188], f: 72, slub: 0.4, normal: 1.6 });
fabric('fabric_denim', 'Denim', ['denim', 'jeans', 'twill', 'blue'], { colA: [34, 52, 92], colB: [92, 116, 160], f: 80, twill: true, normal: 2 });
fabric('fabric_wool', 'Wool felt', ['wool', 'felt', 'blanket', 'soft'], { colA: [110, 40, 36], colB: [140, 58, 52], f: 40, slub: 0.7, normal: 0.6, rough: 1, spec: { sheen: 0.35, sheen_color: '#e0b0a8' } });
fabric('fabric_silk', 'Silk (satin)', ['silk', 'satin', 'shiny', 'drape'], { colA: [196, 170, 214], colB: [226, 208, 238], f: 160, slub: 0.08, normal: 0.4, rough: 0.38, spec: { sheen: 0.6, sheen_color: '#ffffff', specular: 0.6 } });
fabric('fabric_velvet', 'Velvet', ['velvet', 'drape', 'curtain', 'theatre', 'red'], { colA: [104, 14, 32], colB: [150, 30, 52], f: 200, slub: 0.6, normal: 0.3, rough: 1, spec: { sheen: 1, sheen_color: '#ff8fa0' } });
// sheer: see-through voile for curtains (alpha blend: the threads a little more solid than the gaps)
fabric('fabric_sheer', 'Sheer curtain (voile)', ['sheer', 'voile', 'curtain', 'transparent', 'tulle'], { colA: [236, 232, 222], colB: [252, 250, 245], f: 110, slub: 0.15, normal: 0.6, spec: { transparency: 'alpha', opacity: 1 }, alpha: (u, v, h) => 0.22 + 0.35 * h });
// lace: a cut-out pattern of holes (alpha scissor: sharp edges, and it casts patterned shadows)
fabric('fabric_lace', 'Lace', ['lace', 'curtain', 'white', 'pattern'], { colA: [236, 234, 228], colB: [255, 255, 252], f: 160, slub: 0, normal: 0.8, spec: { transparency: 'alpha_scissor', alpha_scissor_threshold: 0.5 },
  alpha: (u, v, h) => { const [f1, f2] = worley(u, v, 8, 151); return (f1 > 0.2 && f1 < 0.3) || f2 - f1 < 0.04 || h > 0.85 ? 1 : 0; } });   // rings, the lines between them, a fine net
def('rubber', 'Rubber', 'Synthetic', ['rubber', 'black', 'tyre'], () => ({ spec: { albedo: '#1a1a1a', roughness: 0.85, specular: 0.3 }, maps: {} }));
def('plastic_glossy', 'Glossy plastic', 'Synthetic', ['plastic', 'shiny', 'toy'], () => ({ spec: { albedo: '#d22f2f', roughness: 0.18, specular: 0.5 }, maps: {} }));
def('car_paint', 'Car paint', 'Synthetic', ['paint', 'car', 'lacquer', 'metallic'], () => {
  const flakes = field((u, v) => 0.35 + 0.3 * hash(Math.floor(u * 512), Math.floor(v * 512), 111));
  return { spec: { albedo: '#0d3a8a', metallic: 0.6, roughness: 1, clearcoat: 1, clearcoat_roughness: 0.02 }, maps: { roughness_texture: grey(flakes) } };
});
def('glass_clear', 'Clear glass', 'Glass & liquids', ['glass', 'clear', 'transparent'], () => ({ spec: { albedo: '#ffffff', roughness: 0.02, refraction: 1, ior: 1.5 }, maps: {} }));
def('glass_frosted', 'Frosted glass', 'Glass & liquids', ['glass', 'frosted', 'matte'], () => ({ spec: { albedo: '#f2f6f8', roughness: 0.35, refraction: 1, ior: 1.5 }, maps: {} }));
// liquid surfaces (FluidDomain3D's Surface material, and any mesh)
def('water', 'Water', 'Glass & liquids', ['water', 'liquid'], () => ({ spec: { albedo: '#e8f6ff', roughness: 0.02, refraction: 1, ior: 1.333 }, maps: {} }), { liquid: true });
def('honey', 'Honey', 'Glass & liquids', ['honey', 'liquid', 'syrup'], () => ({ spec: { albedo: '#e09a1c', roughness: 0.05, refraction: 0.85, ior: 1.49 }, maps: {} }), { liquid: true });
def('syrup', 'Syrup', 'Glass & liquids', ['syrup', 'liquid', 'maple'], () => ({ spec: { albedo: '#8a3c0e', roughness: 0.04, refraction: 0.8, ior: 1.47 }, maps: {} }), { liquid: true });
def('oil', 'Oil', 'Glass & liquids', ['oil', 'liquid', 'olive'], () => ({ spec: { albedo: '#c8b23a', roughness: 0.03, refraction: 0.9, ior: 1.47 }, maps: {} }), { liquid: true });
def('molten_metal', 'Molten metal', 'Glass & liquids', ['molten', 'metal', 'liquid', 'hot'], () => {
  const e = canvasOf((x, y, u, v) => { const t = fbm(u, v, 4, 5, 121); return mixc([255, 90, 10], [255, 220, 120], sstep(0.4, 0.75, t)); });
  return { spec: { albedo: '#3a2a20', metallic: 1, roughness: 0.25, emission: '#ffffff', emission_energy: 3 }, maps: { emission_texture: e } };
}, { liquid: true });
def('lava', 'Lava', 'Glass & liquids', ['lava', 'magma', 'liquid', 'hot', 'volcanic'], () => {
  const crack = field((u, v) => { const w = fbm(u, v, 5, 4, 131) * 0.1; const [f1, f2] = worley(u + w, v + w, 5, 132); return 1 - sstep(0.02, 0.12, f2 - f1); });
  const h = crack.map((t) => 1 - t);
  const col = canvasOf((x, y, u, v) => mixc([28, 24, 22], [48, 40, 36], fbm(u, v, 16, 4, 133)));
  const em = canvasOf((x, y, u, v) => { const t = crack[y * N + x]; return mixc([0, 0, 0], mixc([255, 60, 0], [255, 200, 60], t), t); });
  return { spec: { roughness: 0.9, emission: '#ffffff', emission_energy: 4, height_scale: 0.03 }, maps: { albedo_texture: col, emission_texture: em, normal_texture: normalOf(h, 4) } };
}, { liquid: true });

export const PRESETS = P;
export const presetById = (id) => P.find((p) => p.id === id);
export const presetCategories = () => [...new Set(P.map((p) => p.category))];
// canvases are made once per session
const built = new Map();
export function buildPreset(id) { if (!built.has(id)) { const p = presetById(id); const r = p.make(); built.set(id, { spec: { ...MAT_DEFAULTS, ...r.spec }, maps: r.maps }); } return built.get(id); }
const canvasPNG = (c) => new Promise((res) => c.toBlob(async (b) => res(new Uint8Array(await b.arrayBuffer())), 'image/png'));
// a preset in the project's library (reused if it is already there, unless `fresh`)
export async function addPresetToProject(id, { fresh = false } = {}) {
  const p = presetById(id); if (!p) throw new Error('No preset called ' + id);
  if (!fresh) { const ex = Object.values(library()).find((m) => m.source === 'preset:' + id); if (ex) return ex.id; }
  const b = buildPreset(id); const spec = { ...b.spec };
  for (const [slot, c] of Object.entries(b.maps)) spec[slot] = addImage(`${id}_${slot.replace('_texture', '')}.png`, await canvasPNG(c), { preset: id });
  return addLibraryMaterial(p.name, spec, { category: p.category, tags: p.tags, source: 'preset:' + id, liquid: p.liquid ? { preset: id } : null });
}
