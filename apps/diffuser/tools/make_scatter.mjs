// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Builds diffuser/vendor/scatter (the plants, trees and rocks of Scatter3D) from the original CC0 models and Whisk's trees.
//   npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp   (anywhere; then NODE_PATH or run it from there)
//   node make_scatter.mjs <folder with the models> <diffuser/vendor/scatter> <whisk/app/assets/kits>
// The models folder holds clones of github.com/zuujis-cc0/polyhaven-models-nature, -2, -3, -5 and opengameart-kenney-3d-art.
import { createRequire } from 'node:module'; import path from 'node:path'; import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
const req = createRequire(path.join(process.cwd(), 'x.js')); const imp = (m) => import(pathToFileURL(req.resolve(m)).href);
const { NodeIO, Document } = await import(pathToFileURL(path.join(process.cwd(), 'node_modules/@gltf-transform/core/dist/index.modern.js')).href).catch(() => imp('@gltf-transform/core'));
const F = await imp('@gltf-transform/functions'); const { ALL_EXTENSIONS, EXTTextureWebP } = await imp('@gltf-transform/extensions'); const { MeshoptSimplifier } = await imp('meshoptimizer'); const sharp = (await imp('sharp')).default;
const [SRC, OUT, KITS] = process.argv.slice(2); fs.mkdirSync(OUT + '/high', { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS); await MeshoptSimplifier.ready;
const list = [];

// ---------- reading: every model becomes variants [{ parts: [{ mat, pos, nor, uv, idx }] }], standing on the ground at the origin ----------
const mul = (m, v, w) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * w, m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * w, m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * w];
function variants(doc, keep, target) {
  const out = [];
  for (const s of doc.getRoot().listScenes()) for (const n of s.listChildren()) {
    if (keep && !keep.some((k) => n.getName().includes(k))) continue; const parts = [];
    n.traverse((x) => { const M = x.getWorldMatrix(); for (const p of x.getMesh()?.listPrimitives() || []) {
      const A = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), U = p.getAttribute('TEXCOORD_0'); const c = A.getCount(); const pos = new Float32Array(c * 3), nor = new Float32Array(c * 3), uv = new Float32Array(c * 2);
      for (let i = 0; i < c; i++) { pos.set(mul(M, A.getElement(i, []), 1), i * 3); const q = mul(M, N.getElement(i, []), 0), l = Math.hypot(...q) || 1; nor.set(q.map((v) => v / l), i * 3); if (U) uv.set(U.getElement(i, []), i * 2); }
      let idx = p.getIndices() ? Uint32Array.from(p.getIndices().getArray()) : Uint32Array.from({ length: c }, (_, i) => i);
      parts.push({ mat: p.getMaterial(), pos, nor, uv, idx }); } });
    out.push({ name: n.getName(), parts });
  }
  for (const v of out) for (const p of v.parts) if (target && p.idx.length / 3 > target) shrink(p, target);
  return out;
}
function shrink(p, tris) {
  const c = p.pos.length / 3, at = new Float32Array(c * 5); for (let i = 0; i < c; i++) at.set([p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2], p.uv[i * 2], p.uv[i * 2 + 1]], i * 5);
  let [idx] = MeshoptSimplifier.simplifyWithAttributes(p.idx, p.pos, 3, at, 5, [0.3, 0.3, 0.3, 0.5, 0.5], null, tris * 3, 0.06);
  if (idx.length > tris * 4) [idx] = MeshoptSimplifier.simplify(p.idx, p.pos, 3, tris * 3, 0.08, ['Permissive']);   // a scan cut into many small islands
  compact(p, idx);
}
function compact(p, idx) { const map = new Map(), order = []; p.idx = Uint32Array.from(idx, (i) => { if (!map.has(i)) { map.set(i, order.length); order.push(i); } return map.get(i); }); const pick = (a, n) => { const o = new Float32Array(order.length * n); order.forEach((i, k) => o.set(a.subarray(i * n, i * n + n), k * n)); return o; }; p.pos = pick(p.pos, 3); p.nor = pick(p.nor, 3); p.uv = pick(p.uv, 2); }
/** on the ground (y = 0), over the origin where it touches it; sink: that part of its height goes under */
function ground(v, { scale = 1, sink = 0, height = 0 } = {}) {
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const each = (fn) => { for (const p of v.parts) for (let i = 0; i < p.pos.length; i += 3) fn(p.pos, i); };
  each((a, i) => { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], a[i + k]); hi[k] = Math.max(hi[k], a[i + k]); } }); const h = hi[1] - lo[1]; if (height) scale = height / h;
  let x = 0, z = 0, n = 0; each((a, i) => { if (a[i + 1] < lo[1] + h * 0.08) { x += a[i]; z += a[i + 2]; n++; } }); x /= n; z /= n;
  each((a, i) => { a[i] = (a[i] - x) * scale; a[i + 1] = (a[i + 1] - lo[1] - h * sink) * scale; a[i + 2] = (a[i + 2] - z) * scale; });
  v.h = h * scale; v.r = Math.max(hi[0] - lo[0], hi[2] - lo[2]) / 2 * scale; return v;
}
// tiny pieces (single blades, bits of moss) come as patches of many, or a lawn would need millions
function patches(vs, count, pieces, radius) {
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  return Array.from({ length: count }, (_, k) => { const o = { mat: vs[0].parts[0].mat, pos: [], nor: [], uv: [], idx: [] };
    for (let i = 0; i < pieces; i++) { const p = vs[Math.floor(rnd() * vs.length)].parts[0], a = rnd() * 6.283, r = Math.sqrt(rnd()) * radius, t = rnd() * 6.283, c = Math.cos(t), s = Math.sin(t), z = 0.8 + rnd() * 0.5, b = o.pos.length / 3;
      for (let j = 0; j < p.pos.length; j += 3) { o.pos.push((p.pos[j] * c - p.pos[j + 2] * s) * z + Math.cos(a) * r, p.pos[j + 1] * z, (p.pos[j] * s + p.pos[j + 2] * c) * z + Math.sin(a) * r); o.nor.push(p.nor[j] * c - p.nor[j + 2] * s, p.nor[j + 1], p.nor[j] * s + p.nor[j + 2] * c); } o.uv.push(...p.uv); for (const x of p.idx) o.idx.push(x + b); }
    return ground({ name: 'patch' + k, parts: [{ mat: o.mat, pos: Float32Array.from(o.pos), nor: Float32Array.from(o.nor), uv: Float32Array.from(o.uv), idx: Uint32Array.from(o.idx) }] }); });
}
// ---------- pictures ----------
async function colour(buf, size, { alpha = false, tint = null, cut = 110 } = {}) {
  let s = sharp(buf).resize(size, size, { fit: 'fill' }); const { data, info } = await s.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (tint) for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) data[i + k] = Math.min(255, data[i + k] * tint[k]);
  if (alpha) {   // clear pixels take the average colour, so no dark rim shows when the picture is shrunk
    const m = [0, 0, 0]; let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { for (let k = 0; k < 3; k++) m[k] += data[i + k]; n++; } for (let i = 0; i < data.length; i += 4) { if (data[i + 3] < 40) for (let k = 0; k < 3; k++) data[i + k] = m[k] / n; }
  }
  const o = sharp(data, { raw: info }); return (alpha ? o : o.removeAlpha()).webp({ quality: 82, alphaQuality: 90, exact: true }).toBuffer();
}
// the models come without their transparency: it is where the picture is black, or in the mask map
async function keyed(buf, key, arm) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); const m = key === 'black' ? null : await sharp(arm).resize(info.width, info.height, { fit: 'fill' }).removeAlpha().raw().toBuffer(); const st = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
  for (let i = 0, k = 0; i < data.length; i += 4, k += 3) data[i + 3] = 255 * (key === 'black' ? st(Math.max(data[i], data[i + 1], data[i + 2]), 16, 40) : key === 'arm-g' ? 1 - st(m[k + 1], 200, 235) : st(m[k], 90, 140));
  return sharp(data, { raw: info }).png().toBuffer();
}
const normalPic = (buf, size) => sharp(buf).resize(size, size, { fit: 'fill' }).removeAlpha().webp({ quality: 80 }).toBuffer();
// ---------- writing ----------
async function write(file, models, mats) {   // models: [{ id, variants }], mats: Map(source material -> { color, normal, alpha, rough })
  const doc = new Document(); doc.createExtension(EXTTextureWebP).setRequired(true); const buf = doc.createBuffer(); const scene = doc.createScene('scatter'); const M = new Map();
  for (const [k, m] of mats) { const x = doc.createMaterial(m.name).setRoughnessFactor(m.rough ?? 0.9).setMetallicFactor(0); const tex = (d, n) => doc.createTexture(m.name + n).setImage(d).setMimeType('image/webp'); x.setBaseColorTexture(tex(m.color, '')); if (m.near) x.getBaseColorTextureInfo().setMagFilter(9728).setMinFilter(9728); if (m.normal) x.setNormalTexture(tex(m.normal, '_normal')); if (m.alpha) x.setAlphaMode('MASK').setAlphaCutoff(0.35).setDoubleSided(true); M.set(k, x); }
  for (const mo of models) mo.variants.forEach((v, i) => {
    const mesh = doc.createMesh(mo.id + '_' + i); for (const p of v.parts) { const acc = (a, t) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf); mesh.addPrimitive(doc.createPrimitive().setMaterial(M.get(p.mat)).setIndices(acc(p.pos.length / 3 < 65535 ? Uint16Array.from(p.idx) : p.idx, 'SCALAR')).setAttribute('POSITION', acc(p.pos, 'VEC3')).setAttribute('NORMAL', acc(p.nor, 'VEC3')).setAttribute('TEXCOORD_0', acc(p.uv, 'VEC2'))); }
    scene.addChild(doc.createNode(mo.id + '_' + i).setMesh(mesh));
  });
  await doc.transform(F.quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 })); await io.write(OUT + '/' + file, doc); return fs.statSync(OUT + '/' + file).size;
}
const entry = (o, vs) => list.push({ ...o, variants: vs.length, tris: Math.round(vs.reduce((s, v) => s + v.parts.reduce((q, p) => q + p.idx.length / 3, 0), 0) / vs.length), height: +(vs.reduce((s, v) => s + v.h, 0) / vs.length).toFixed(2), radius: +(vs.reduce((s, v) => s + v.r, 0) / vs.length).toFixed(2) });

// ---------- low-poly: Kenney's Nature Kit, one palette picture for all ----------
// id, name, kind, height in metres, models that are its variants, sway in the wind
const LOW = [
  ['low_grass', 'Grass', 'grass', 0.35, ['grass', 'grass_leafs'], 1], ['low_grass_tall', 'Tall grass', 'grass', 0.6, ['grass_large', 'grass_leafsLarge'], 1], ['low_plant', 'Leafy plant', 'plant', 0.45, ['plant_flatShort', 'plant_flatTall'], 0.7],
  ['low_flowers_red', 'Red flowers', 'flower', 0.4, ['flower_redA', 'flower_redB', 'flower_redC'], 0.8], ['low_flowers_yellow', 'Yellow flowers', 'flower', 0.4, ['flower_yellowA', 'flower_yellowB', 'flower_yellowC'], 0.8], ['low_flowers_purple', 'Purple flowers', 'flower', 0.4, ['flower_purpleA', 'flower_purpleB', 'flower_purpleC'], 0.8],
  ['low_mushrooms', 'Mushrooms', 'plant', 0.3, ['mushroom_redGroup', 'mushroom_tanGroup', 'mushroom_red'], 0], ['low_bush', 'Bush', 'bush', 0.9, ['plant_bush', 'plant_bushDetailed', 'plant_bushLarge'], 0.3],
  ['low_tree', 'Round tree', 'tree', 5, ['tree_default', 'tree_detailed', 'tree_fat'], 0.25], ['low_oak', 'Oak', 'tree', 6, ['tree_oak', 'tree_plateau', 'tree_blocks'], 0.25], ['low_autumn', 'Autumn tree', 'tree', 5, ['tree_default_fall', 'tree_oak_fall', 'tree_fat_fall'], 0.25],
  ['low_pine', 'Pine', 'tree', 7, ['tree_pineRoundA', 'tree_pineRoundC', 'tree_pineRoundE'], 0.2], ['low_pine_tall', 'Tall pine', 'tree', 9, ['tree_pineTallA_detailed', 'tree_pineTallB_detailed', 'tree_pineTallC_detailed'], 0.2], ['low_palm', 'Palm', 'tree', 6, ['tree_palmDetailedTall', 'tree_palmDetailedShort', 'tree_palmBend'], 0.3], ['low_cactus', 'Cactus', 'plant', 1.6, ['cactus_tall', 'cactus_short'], 0],
  ['low_rock', 'Rocks', 'rock', 0.35, ['stone_smallA', 'stone_smallC', 'stone_smallE', 'stone_smallFlatA', 'stone_smallG'], 0], ['low_boulder', 'Boulders', 'rock', 1.2, ['stone_largeA', 'stone_largeB', 'stone_largeD', 'stone_largeF'], 0], ['low_rock_tall', 'Standing stones', 'rock', 2.6, ['stone_tallA', 'stone_tallC', 'stone_tallE', 'stone_tallI'], 0], ['low_rock_brown', 'Earth rocks', 'rock', 0.8, ['rock_largeA', 'rock_largeC', 'rock_smallB', 'rock_smallD'], 0],
  ['low_log', 'Logs', 'wood', 0.35, ['log', 'log_large'], 0], ['low_stump', 'Stumps', 'wood', 0.5, ['stump_old', 'stump_round', 'stump_squareDetailed'], 0],
];
{
  const kd = path.join(SRC, 'opengameart-kenney-3d-art/nature-kit', fs.readdirSync(path.join(SRC, 'opengameart-kenney-3d-art/nature-kit'))[0], 'Models/GLTF format'); const pal = new Map(); const models = []; const KEY = 'palette';
  // Kenney's mint greens and pale browns, a little deeper so that they sit on a ground of any colour
  const TONE = { leafsGreen: '#5f9e52', leafsDark: '#3d7a50', grass: '#74ad4f', leafsFall: '#d1793a', woodBark: '#8d5f41', woodBarkDark: '#6d4a38', stone: '#8f959c', dirt: '#8a6b52', dirtDark: '#6f5442', stoneDark: '#747a83', wood: '#c39a6b', woodInner: '#d8b283', colorRed: '#d9535a', colorYellow: '#f0c43e', colorPurple: '#9478dc', colorTan: '#d9ad7c' };
  const S = 64;
  for (const [id, name, kind, h, files, sway] of LOW) {
    const vs = []; let ref = 0; for (const f of files) { const v = variants(await io.read(`${kd}/${f}.glb`))[0]; const q = ground(v); ref = Math.max(ref, q.h); vs.push(v); }
    for (const v of vs) { ground(v, { scale: h / ref, sink: kind === 'rock' ? 0.06 : 0 });
      const one = { mat: KEY, pos: [], nor: [], uv: [], idx: [] }; for (const p of v.parts) { const key = p.mat.getName(); if (!pal.has(key)) pal.set(key, { i: pal.size, c: TONE[key] || '#' + p.mat.getBaseColorFactor().slice(0, 3).map((x) => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0')).join('') }); const u = (pal.get(key).i + 0.5) / S, o = one.pos.length / 3; one.pos.push(...p.pos); one.nor.push(...p.nor); for (let i = 0; i < p.pos.length / 3; i++) one.uv.push(u, 0.5); one.idx.push(...Array.from(p.idx, (i) => i + o)); }
      v.parts = [{ mat: KEY, pos: Float32Array.from(one.pos), nor: Float32Array.from(one.nor), uv: Float32Array.from(one.uv), idx: Uint32Array.from(one.idx) }]; }
    models.push({ id, variants: vs }); entry({ id, name, set: 'low', kind, file: 'low.glb', sway }, vs);
  }
  const px = Buffer.alloc(S * 4 * 3, 128); for (const { i, c } of pal.values()) for (let y = 0; y < 4; y++) for (let k = 0; k < 3; k++) px[(y * S + i) * 3 + k] = parseInt(c.slice(1 + k * 2, 3 + k * 2), 16);
  console.log('low.glb', await write('low.glb', models, new Map([[KEY, { name: 'low_poly_palette', color: await sharp(px, { raw: { width: S, height: 4, channels: 3 } }).webp({ lossless: true }).toBuffer(), rough: 1, near: true }]])), [...pal].map(([k, v]) => k + v.c).join(' '));
}
// ---------- high-poly: Poly Haven's scans and plants ----------
// id, name, kind, model, repository, options
const N = 'polyhaven-models-nature'; const HIGH = [
  ['high_grass', 'Meadow grass', 'grass', 'grass_medium_01', N + '-2', { keep: ['small', 'mid', 'tall'], tris: 260, sway: 1, size: 1024, patch: [8, 11, 0.3], up: 0.75, light: [1.3, 1.5, 0.95], scale: 1.4 }], ['high_grass_dry', 'Dry grass', 'grass', 'grass_medium_02', N + '-2', { tris: 420, sway: 1, patch: [6, 7, 0.28], up: 0.6, light: [1.05, 0.98, 0.72], scale: 1.4 }], ['high_lawn', 'Short grass (blades)', 'grass', 'grass_bermuda_01', N + '-2', { sway: 0.7, patch: [6, 34, 0.2], up: 0.8, light: [0.75, 1.1, 0.5] }],
  ['high_moss', 'Moss', 'grass', 'moss_01', N + '-3', { sway: 0, patch: [5, 60, 0.13], up: 0.6, light: [1.3, 1.5, 1] }], ['high_fern', 'Fern', 'plant', 'fern_02', N, { sway: 0.8, key: 'arm-g', up: 0.5, light: [0.95, 1.2, 0.75] }],
  ['high_dandelion', 'Dandelions', 'flower', 'dandelion_01', N, { keep: ['_c_', '_d_', '_e_'], tris: 1600, sway: 0.6, up: 0.4, light: [1.2, 1.3, 1.1] }], ['high_celandine', 'Celandine', 'flower', 'celandine_01', N, { keep: ['_a_', '_b_', '_d_', '_e_'], tris: 1200, sway: 0.4, up: 0.4, light: [1.2, 1.3, 1.1] }], ['high_gazania', 'Orange gazania', 'flower', 'flower_gazania', N + '-2', { keep: ['_c_', '_d_', '_e_', '_f_'], tris: 1600, sway: 0.6, up: 0.4, light: [1.15, 1.2, 1.05] }], ['high_empodium', 'Yellow stars', 'flower', 'flower_empodium', N + '-2', { sway: 0.8, up: 0.4, light: [1.15, 1.2, 1.05] }],
  ['high_weed', 'Broad-leaf weed', 'plant', 'weed_plant_02', N + '-5', { sway: 0.6, height: 0.14, up: 0.5, light: [1.2, 1.4, 1] }], ['high_nettle', 'Nettles', 'plant', 'nettle_plant', N + '-3', { keep: ['medium_b', 'small_a', 'small_b'], tris: 4000, sway: 0.8, height: 0.55, up: 0.4, light: [1.2, 1.4, 1] }], ['high_shrub', 'Leafy shrub', 'bush', 'shrub_03', N + '-5', { sway: 0.5, height: 0.7, key: 'arm-r', up: 0.3 }],
  ['high_stones', 'Small stones', 'rock', 'namaqualand_stones_01', N + '-3', { tris: 500, sink: 0.12, normal: true }], ['high_mossy_rocks', 'Mossy rocks', 'rock', 'rock_moss_set_01', N + '-5', { tris: 1400, sink: 0.08, normal: true }], ['high_grey_rocks', 'Grey rocks', 'rock', 'rock_moss_set_02', N + '-5', { tris: 1400, sink: 0.08, normal: true }], ['high_boulder', 'Boulder', 'rock', 'boulder_01', N, { tris: 4000, sink: 0.08, normal: true, size: 1024 }], ['high_boulder_red', 'Desert boulder', 'rock', 'namaqualand_boulder_04', N + '-3', { tris: 3500, sink: 0.05, normal: true, size: 1024 }],
  ['high_stump', 'Tree stump', 'wood', 'tree_stump_01', N + '-5', { tris: 3500, sink: 0.03, normal: true }], ['high_trunk', 'Fallen trunk', 'wood', 'dead_tree_trunk', N, { tris: 3000, sink: 0.05, normal: true }], ['high_branches', 'Fallen branches', 'wood', 'dry_branches_medium_01', N, { tris: 1500, normal: true }], ['high_bark', 'Bark pieces', 'wood', 'bark_debris_01', N, { tris: 700, normal: true }],
];
for (const [id, name, kind, model, repo, o] of HIGH) {
  const doc = await io.read(`${SRC}/${repo}/${model}/1k/${model}_1k.gltf`); let vs = variants(doc, o.keep, o.tris).map((v) => ground(v, { sink: o.sink || 0 })); if (o.height) { const k = o.height / Math.max(...vs.map((v) => v.h)); vs = vs.map((v) => ground(v, { scale: k })); } if (o.patch) vs = patches(vs, ...o.patch); if (o.scale) vs = vs.map((v) => ground(v, { scale: o.scale })); if (o.up) for (const v of vs) for (const p of v.parts) for (let i = 0; i < p.nor.length; i += 3) { const y = p.nor[i + 1] < 0 ? -1 : 1, q = [0, 1, 2].map((k) => p.nor[i + k] * y * (1 - o.up) + (k === 1 ? o.up : 0)), l = Math.hypot(...q) || 1; for (let k = 0; k < 3; k++) p.nor[i + k] = q[k] / l; }   // grass is lit like the ground it grows on
  const size = o.size || 512; const mats = new Map();
  for (const m of doc.getRoot().listMaterials()) { const plant = !['rock', 'wood'].includes(kind); let a = Buffer.from(m.getBaseColorTexture().getImage()); if (plant) a = await keyed(a, o.key || 'black', Buffer.from(m.getMetallicRoughnessTexture().getImage())); const alpha = plant; mats.set(m, { name: id, color: await colour(a, size, { alpha, tint: o.light || null }), alpha, normal: o.normal ? await normalPic(Buffer.from(m.getNormalTexture().getImage()), size) : null, rough: kind === 'rock' ? 0.95 : 0.85 }); }
  const by = await write(`high/${id}.glb`, [{ id, variants: vs }], mats); entry({ id, name, set: 'high', kind, file: `high/${id}.glb`, sway: o.sway || 0, credit: 'Poly Haven, ' + model }, vs); console.log(id, by, JSON.stringify(list.at(-1)));
}
// ---------- high-poly trees: Whisk's own (grown with EZ-Tree) ----------
const readBin = (f) => { const b = fs.readFileSync(f), len = b.readUInt32LE(0), head = JSON.parse(b.subarray(4, 4 + len).toString()), at = b.byteOffset + 4 + len, ab = b.buffer; const cp = (T, o, n) => new T(ab.slice(at + o, at + o + n * T.BYTES_PER_ELEMENT)); return Object.fromEntries(Object.entries(head).map(([k, h]) => [k, { pos: Float32Array.from(cp(Int16Array, h.pos, h.n * 3), (v) => v / (h.q || 8000)), uv: Float32Array.from(cp(Uint16Array, h.uv, h.n * 2), (v) => v / 65535), idx: Uint32Array.from(cp(Uint16Array, h.idx, h.i)) }])); };
const normals = (p) => { const n = new Float32Array(p.pos.length), P = p.pos; for (let t = 0; t < p.idx.length; t += 3) { const [a, b, c] = [p.idx[t] * 3, p.idx[t + 1] * 3, p.idx[t + 2] * 3], u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]), x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const i of [a, b, c]) for (let k = 0; k < 3; k++) n[i + k] += x[k]; } return n; };
const unit = (n) => { for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } return n; };
for (const [id, name, kind, tree, leaf, tint, bark, btint] of [
  ['high_oak', 'Oak', 'tree', 'oak', 'leaf_oak', [1.0, 0.93, 0.6], 'bark_oak', [0.92, 0.86, 0.78]], ['high_ash', 'Ash', 'tree', 'ash', 'leaf_ash', [0.98, 1.02, 0.6], 'bark_oak', [0.92, 0.86, 0.78]], ['high_young', 'Young tree', 'tree', 'young', 'leaf_ash', [0.98, 1.02, 0.6], 'bark_birch', null],
  ['high_autumn', 'Autumn birch', 'tree', 'autumn', 'leaf_aspen', [1.05, 0.68, 0.22], 'bark_birch', null], ['high_pine', 'Pine', 'tree', 'pine', 'leaf_pine', [1.0, 0.98, 0.84], 'bark_oak', [0.92, 0.86, 0.78]], ['high_bush', 'Big bush', 'bush', 'shrub', 'leaf_oak', [1.0, 0.93, 0.6], 'bark_oak', [0.92, 0.86, 0.78]]]) {
  const m = readBin(`${KITS}/tree_${tree}.bin`); const all = Object.entries(m).map(([k, p]) => ({ mat: k, ...p, nor: unit(normals(p)) })); const v = { parts: all };
  // leaves are lit like a crown, not like cards: their normals point away from its middle
  const L = all.find((p) => p.mat === 'leaf'); let lo = 1e9, hi = -1e9; for (let i = 1; i < L.pos.length; i += 3) { lo = Math.min(lo, L.pos[i]); hi = Math.max(hi, L.pos[i]); } const cy = lo + (hi - lo) * 0.35; for (let i = 0; i < L.pos.length; i += 3) { const d = [L.pos[i], (L.pos[i + 1] - cy), L.pos[i + 2]], l = Math.hypot(...d) || 1; for (let k = 0; k < 3; k++) L.nor[i + k] = d[k] / l + (k === 1 ? 0.35 : 0); } unit(L.nor);
  ground(v); const by = await write(`high/${id}.glb`, [{ id, variants: [v] }], new Map([['leaf', { name: id + '_leaves', color: await colour(fs.readFileSync(`${KITS}/${leaf}.webp`), 512, { alpha: true, tint }), alpha: true, rough: 0.75 }], ['bark', { name: id + '_bark', color: await colour(fs.readFileSync(`${KITS}/${bark}.jpg`), 512, { tint: btint }), rough: 0.95 }]]));
  entry({ id, name, set: 'high', kind, file: `high/${id}.glb`, sway: 0.25, credit: 'Whisk (EZ-Tree)' }, [v]); console.log(id, by, JSON.stringify(list.at(-1)));
}
fs.writeFileSync(OUT + '/library.json', '[\n' + list.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n');
