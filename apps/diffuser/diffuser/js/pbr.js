// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// PBR materials (0.9). One material model for the whole app, with Godot's StandardMaterial3D names
// (Diffuser is Godot-first) and a clear mapping to Blender's Principled BSDF and Unreal's PBR inputs:
//
//   Diffuser / Godot           Blender Principled BSDF          Unreal Engine
//   albedo, albedo_texture     Base Color                       Base Color
//   metallic(_texture)         Metallic                         Metallic
//   roughness(_texture)        Roughness                        Roughness
//   specular                   Specular IOR Level (×2 = F0)     Specular
//   normal_texture/scale       Normal Map node                  Normal (DirectX: green flipped)
//   emission(_energy/_texture) Emission Color / Strength        Emissive Color
//   height_texture/scale       Displacement node                World Position Offset / Displacement
//   ao_texture                 (multiplied in by Diffuser)      Ambient Occlusion
//   opacity, transparency      Alpha, blend mode                Opacity / Opacity Mask, Blend Mode
//   refraction, ior            Transmission Weight, IOR         Refraction (translucent)
//   clearcoat(_roughness)      Coat Weight / Roughness          Clear Coat shading model
//   sheen, sheen_color         Sheen Weight / Tint (glTF sheen)  (none: Godot gets Rim, Unreal nothing)
//   orm_texture                (split into its channels)        ORM packed texture (R AO, G rough, B metal)
//
// Textures are project assets of kind 'image' (the original PNG/JPG bytes), referred to as 'img:<id>'.
// Shared materials live in doc.materials (the material library of the project); a mesh that uses one
// keeps a copy of its values plus material.link, so every engine and exporter reads one place.
import * as THREE from 'three';
import { P, node, nodes, addAsset, markDirty } from './doc.js';
import { bus } from './state.js';

export const MAT_DEFAULTS = {
  albedo: '#ffffff', albedo_texture: null, opacity: 1, transparency: 'disabled', alpha_scissor_threshold: 0.5,
  metallic: 0, metallic_texture: null, roughness: 1, roughness_texture: null, orm_texture: null, specular: 0.5,
  normal_texture: null, normal_scale: 1, normal_convention: 'opengl',
  emission: '#000000', emission_energy: 1, emission_texture: null,
  height_texture: null, height_scale: 0.03, height_mode: 'bump',
  ao_texture: null, ao_strength: 1,
  refraction: 0, ior: 1.5, clearcoat: 0, clearcoat_roughness: 0.03, sheen: 0, sheen_color: '#ffffff',
  uv_scale: [1, 1], uv_offset: [0, 0], double_sided: false,
};
export const TEX_SLOTS = [
  ['albedo_texture', 'Base colour', true], ['orm_texture', 'ORM (AO · rough · metal)', false], ['metallic_texture', 'Metallic', false], ['roughness_texture', 'Roughness', false],
  ['normal_texture', 'Normal', false], ['emission_texture', 'Emission', true], ['height_texture', 'Height / displacement', false], ['ao_texture', 'Ambient occlusion', false],
];
export const spec = (m) => ({ ...MAT_DEFAULTS, ...(m || {}) });
export const library = () => (P.doc.materials ||= {});
export const hasTextures = (m) => TEX_SLOTS.some(([k]) => m?.[k]);

// ---------- images ----------
export function addImage(name, bytes, meta = {}) {
  const a = addAsset({ name, kind: 'image', files: new Map([[name, bytes]]), main: name, meta }); return 'img:' + a.id;
}
export function imageBytes(ref) { const id = ref?.startsWith('img:') ? ref.slice(4) : null; const a = id && P.doc.assets[id]; return a ? { bytes: P.blobs.get(id)?.get(a.main), name: a.main, asset: a } : null; }
const mimeOf = (name) => (/\.jpe?g$/i.test(name) ? 'image/jpeg' : /\.webp$/i.test(name) ? 'image/webp' : 'image/png');
const bitmaps = new Map();   // ref -> Promise<ImageBitmap|canvas>
export function imageSource(ref) {
  if (!bitmaps.has(ref)) bitmaps.set(ref, (async () => { const b = imageBytes(ref); if (!b?.bytes) throw new Error('missing image ' + ref); return createImageBitmap(new Blob([b.bytes], { type: mimeOf(b.name) }), { imageOrientation: 'flipY' }); })());
  return bitmaps.get(ref);
}
// a texture per (image, colour space, uv transform); loaded asynchronously, 'tex-ready' when it arrives
const texCache = new Map();
export function texture(ref, { srgb = false, uv_scale = [1, 1], uv_offset = [0, 0] } = {}) {
  if (!ref) return null; const key = [ref, srgb, uv_scale, uv_offset].join('|');
  let t = texCache.get(key); if (t) return t;
  t = new THREE.Texture(); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.repeat.set(uv_scale[0], uv_scale[1]); t.offset.set(uv_offset[0], uv_offset[1]); t.flipY = false; t.userData.ref = ref;
  imageSource(ref).then((img) => { t.image = img; t.needsUpdate = true; bus.emit('tex-ready', ref); }).catch((e) => console.warn(e));
  texCache.set(key, t); return t;
}
bus.on('project-loaded', () => { texCache.clear(); bitmaps.clear(); });

// ---------- three.js materials ----------
// one MeshPhysicalMaterial driven by a spec (and animated values: material:albedo, …)
export function newThreeMaterial() { const m = new THREE.MeshPhysicalMaterial(); m.userData.pbr = true; return m; }
export function applySpec(mat, m0, anim = {}) {
  const m = spec(m0); const uv = { uv_scale: m.uv_scale, uv_offset: m.uv_offset };
  const T = (k, srgb) => texture(m[k], { srgb, ...uv });
  const sig = TEX_SLOTS.map(([k]) => m[k] || '').join('|') + m.transparency + m.height_mode + (m.refraction > 0) + m.double_sided + m.normal_convention;
  mat.color.set(anim['material:albedo'] ?? m.albedo); mat.map = T('albedo_texture', true);
  mat.metalness = anim['material:metallic'] ?? m.metallic; mat.roughness = anim['material:roughness'] ?? m.roughness;
  const orm = T('orm_texture', false);
  // three reads roughness from G and metalness from B: an ORM texture fits as is, a grey map too
  mat.roughnessMap = T('roughness_texture', false) || orm; mat.metalnessMap = T('metallic_texture', false) || orm;
  mat.aoMap = T('ao_texture', false) || orm; mat.aoMapIntensity = m.ao_strength;
  mat.normalMap = T('normal_texture', false); mat.normalScale.set(m.normal_scale, m.normal_convention === 'directx' ? -m.normal_scale : m.normal_scale);
  mat.emissive.set(anim['material:emission'] ?? m.emission); mat.emissiveIntensity = anim['material:emission_energy'] ?? m.emission_energy; mat.emissiveMap = T('emission_texture', true);
  if (mat.emissiveMap && mat.emissive.getHex() === 0) mat.emissive.set('#ffffff');
  const h = T('height_texture', false);
  mat.bumpMap = h && m.height_mode === 'bump' ? h : null; mat.bumpScale = m.height_scale * 40;
  mat.displacementMap = h && m.height_mode === 'displace' ? h : null; mat.displacementScale = m.height_scale; mat.displacementBias = -m.height_scale / 2;
  // Godot's metallic_specular 0.5 = F0 0.04, as Blender's Specular IOR Level 0.5
  mat.specularIntensity = Math.min(1, m.specular * 2); mat.ior = m.ior;
  mat.transmission = m.refraction; mat.thickness = m.refraction > 0 ? 0.5 : 0;
  mat.clearcoat = m.clearcoat; mat.clearcoatRoughness = m.clearcoat_roughness;
  mat.sheen = m.sheen || 0; mat.sheenColor?.set(m.sheen_color || '#ffffff'); mat.sheenRoughness = 0.45;   // velvet, satin: a soft glow at grazing angles
  const op = anim['material:opacity'] ?? m.opacity;
  mat.transparent = m.transparency === 'alpha'; mat.opacity = m.transparency === 'disabled' ? 1 : op;
  mat.alphaTest = m.transparency === 'alpha_scissor' ? m.alpha_scissor_threshold : 0; mat.alphaHash = m.transparency === 'alpha_hash';
  mat.depthWrite = m.transparency !== 'alpha';
  mat.side = m.double_sided ? THREE.DoubleSide : THREE.FrontSide;
  mat.userData.spec = m; if (m.name) mat.name = m.name;
  if (mat.userData.sig !== sig) { mat.userData.sig = sig; mat.needsUpdate = true; }
  return mat;
}
// textures still loading get their pictures now (exporters need them)
export async function texturesReady(root) {
  const jobs = [];
  root.traverse((o) => { for (const m of [].concat(o.material || [])) if (m) for (const k of ['map', 'roughnessMap', 'metalnessMap', 'aoMap', 'normalMap', 'emissiveMap', 'bumpMap', 'displacementMap']) {
    const t = m[k]; if (t?.userData?.ref && !t.image) jobs.push(imageSource(t.userData.ref).then((img) => { t.image = img; t.needsUpdate = true; }).catch(() => { m[k] = null; }));
  } });
  await Promise.all(jobs); return root;
}
// three material from an imported model -> spec (images become project images)
export async function specFromThree(mat, name = 'material') {
  const m = { ...MAT_DEFAULTS };
  if (mat.color) m.albedo = '#' + mat.color.getHexString(THREE.SRGBColorSpace);
  if (mat.metalness != null) m.metallic = +mat.metalness.toFixed(3); if (mat.roughness != null) m.roughness = +mat.roughness.toFixed(3);
  if (mat.emissive) { m.emission = '#' + mat.emissive.getHexString(THREE.SRGBColorSpace); m.emission_energy = +(mat.emissiveIntensity ?? 1).toFixed(3); }
  if (mat.specularIntensity != null) m.specular = +(mat.specularIntensity / 2).toFixed(3);
  if (mat.transmission) m.refraction = +mat.transmission.toFixed(3); if (mat.ior) m.ior = +mat.ior.toFixed(3);
  if (mat.sheen) { m.sheen = +mat.sheen.toFixed(3); m.sheen_color = '#' + mat.sheenColor.getHexString(); }
  if (mat.clearcoat) { m.clearcoat = +mat.clearcoat.toFixed(3); m.clearcoat_roughness = +(mat.clearcoatRoughness || 0).toFixed(3); }
  if (mat.transparent && mat.opacity < 1) { m.transparency = 'alpha'; m.opacity = +mat.opacity.toFixed(3); } else if (mat.alphaTest > 0) { m.transparency = 'alpha_scissor'; m.alpha_scissor_threshold = mat.alphaTest; }
  m.double_sided = mat.side === THREE.DoubleSide;
  if (mat.normalScale) { m.normal_scale = +Math.abs(mat.normalScale.x).toFixed(3); }
  const grab = async (tex, slot) => { if (!tex?.image) return null; const png = await imagePNG(tex.image); return png ? addImage(`${name}_${slot}.png`, png) : null; };
  const same = (a, b) => a && b && a.image === b.image;
  m.albedo_texture = await grab(mat.map, 'basecolor');
  if (mat.roughnessMap && same(mat.roughnessMap, mat.metalnessMap)) m.orm_texture = await grab(mat.roughnessMap, 'orm');
  else { m.roughness_texture = await grab(mat.roughnessMap, 'roughness'); m.metallic_texture = await grab(mat.metalnessMap, 'metallic'); }
  if (mat.aoMap && !same(mat.aoMap, mat.roughnessMap)) m.ao_texture = await grab(mat.aoMap, 'ao');
  m.normal_texture = await grab(mat.normalMap, 'normal'); m.emission_texture = await grab(mat.emissiveMap, 'emission');
  if (mat.map?.repeat && (mat.map.repeat.x !== 1 || mat.map.repeat.y !== 1)) m.uv_scale = [mat.map.repeat.x, mat.map.repeat.y];
  return m;
}
export async function imagePNG(img) {
  try {
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d');
    if (img.data) { const d = new ImageData(img.width, img.height); const n = img.data.length / (img.width * img.height); for (let i = 0; i < img.width * img.height; i++) { for (let k = 0; k < 3; k++) d.data[i * 4 + k] = img.data[i * n + Math.min(k, n - 1)]; d.data[i * 4 + 3] = n === 4 ? img.data[i * 4 + 3] : 255; } g.putImageData(d, 0, 0); }
    else g.drawImage(img, 0, 0);
    const b = await new Promise((r) => c.toBlob(r, 'image/png')); return new Uint8Array(await b.arrayBuffer());
  } catch { return null; }
}

// ---------- the project's material library ----------
const uid = () => 'm' + Math.random().toString(36).slice(2, 9);
export function addLibraryMaterial(name, m, extra = {}) { const id = uid(); library()[id] = { id, name, category: extra.category || 'Project', tags: extra.tags || [], spec: { ...MAT_DEFAULTS, ...m }, source: extra.source || null, liquid: extra.liquid || null }; bus.emit('materials'); return id; }
export function materialUsers(id) {
  return Object.values(nodes()).filter((n) => (n.type === 'MeshInstance3D' && n.props.material?.link === id) || (n.props.material_overrides && Object.values(n.props.material_overrides).includes(id)) || n.props.surface_material === id);
}
// a library material on a node: meshes keep a linked copy; imported models get an override per mesh (or '*')
export function assignMaterial(nodeId, matId, { meshPath = '*' } = {}) {
  const n = node(nodeId); const L = library()[matId]; if (!n || !L) return false;
  if (n.type === 'MeshInstance3D') { n.props.material = { ...JSON.parse(JSON.stringify(L.spec)), shader: null, link: matId }; return true; }
  if (n.type === 'Instance') { n.props.material_overrides = meshPath === '*' ? { '*': matId } : { ...(n.props.material_overrides || {}), [meshPath]: matId }; return true; }
  if (n.type === 'FluidDomain3D') { n.props.surface_material = matId; return true; }
  return false;
}
// library edits reach every mesh that links to the material
export function updateLibraryMaterial(id, patch) {
  const L = library()[id]; if (!L) return; Object.assign(L.spec, patch);
  for (const n of materialUsers(id)) if (n.type === 'MeshInstance3D') Object.assign(n.props.material, patch);
  bus.emit('materials');
}
export function unlink(nodeId) { const n = node(nodeId); if (n?.props.material) delete n.props.material.link; }
// the material a mesh of an Instance uses instead of the file's own (null = the file's own)
export function overrideFor(n, meshPath) {
  const o = n.props.material_overrides; if (!o) return null; const id = o[meshPath] ?? o['*']; return id ? library()[id]?.spec || null : null;
}
// path of a mesh inside an imported model, stable between loads (names, else child indices)
export function meshPath(root, obj) { const parts = []; for (let o = obj; o && o !== root; o = o.parent) parts.unshift(o.name || String(o.parent ? o.parent.children.indexOf(o) : 0)); return parts.join('/'); }
// apply overrides to a built model (viewport, exports); keeps the file's materials in userData.fileMat
export function applyOverrides(root, n, anim = {}) {
  root.traverse((o) => {
    if (!o.isMesh || o.userData.glyph || o.userData.pick) return;
    o.userData.fileMat ||= o.userData.orig || o.material; const s = overrideFor(n, meshPath(root, o));
    if (!s) { if (o.userData.orig?.userData?.override) { o.userData.orig = o.userData.fileMat; o.material = o.userData.fileMat; } return; }
    let m = o.userData.orig?.userData?.override ? o.userData.orig : null; if (!m) { m = newThreeMaterial(); m.userData.override = true; }
    applySpec(m, s, anim); o.userData.orig = m; o.material = m;
  });
}

// ---------- texture sets: Blender / Unreal / Substance / Poly Haven / ambientCG names ----------
const SLOT_WORDS = [
  ['orm_texture', /(^|[_\-. ])(orm|arm|occlusionroughnessmetallic|occlusion_roughness_metallic|rma)([_\-. ]|$)/i],
  ['normal_texture', /(^|[_\-. ])(normal|nor|nrm|norm|n)(gl|dx|_gl|_dx|_opengl|_directx)?([_\-. ]|$)/i],
  ['albedo_texture', /(^|[_\-. ])(albedo|basecolou?r|base_colou?r|diffuse|diff|col|color|colour|bc|d)([_\-. ]|$)/i],
  ['roughness_texture', /(^|[_\-. ])(roughness|rough|rgh|r)([_\-. ]|$)/i],
  ['metallic_texture', /(^|[_\-. ])(metallic|metalness|metal|mtl|m)([_\-. ]|$)/i],
  ['ao_texture', /(^|[_\-. ])(ao|ambientocclusion|ambient_occlusion|occlusion|occ)([_\-. ]|$)/i],
  ['height_texture', /(^|[_\-. ])(height|displacement|disp|bump|h)([_\-. ]|$)/i],
  ['emission_texture', /(^|[_\-. ])(emission|emissive|emit|glow|e)([_\-. ]|$)/i],
  ['opacity', /(^|[_\-. ])(opacity|alpha|mask|transparency)([_\-. ]|$)/i],
];
// files: [{name}] -> { slots: {slot: index}, base, convention, ignored:[names] }
export function detectTextureSet(files) {
  const slots = {}; const ignored = []; let convention = 'opengl';
  const stem = (n) => n.replace(/\.(png|jpe?g|webp|tga|exr|tif+)$/i, '').replace(/_?\d+k$/i, '');
  files.forEach((f, i) => {
    const s = stem(f.name); let hit = null;
    for (const [slot, re] of SLOT_WORDS) if (re.test(s)) { hit = slot; break; }
    if (!hit || slots[hit] != null) { ignored.push(f.name); return; }
    slots[hit] = i; if (hit === 'normal_texture' && /(dx|directx)/i.test(s)) convention = 'directx';
  });
  // Unreal names (T_Name_N) are DirectX normals unless they say GL
  if (slots.normal_texture != null && /^t_/i.test(files[slots.normal_texture].name) && !/gl/i.test(files[slots.normal_texture].name)) convention = 'directx';
  const names = files.map((f) => stem(f.name)); let base = names[0] || 'material';
  if (names.length > 1) { let p = names[0]; for (const n of names) while (!n.startsWith(p)) p = p.slice(0, -1); base = p.replace(/[_\-. ]+$/, '') || base; }
  return { slots, base: base.replace(/^t_/i, ''), convention, ignored };
}
// images -> a library material
export async function materialFromImages(files, { name = null, convention = null, slots = null } = {}) {
  const det = detectTextureSet(files); const sl = slots || det.slots; const m = { ...MAT_DEFAULTS, normal_convention: convention || det.convention };
  // a separate opacity mask goes into the base colour's alpha (where Godot, three, Blender's glTF and Unreal read it)
  let albedoFile = sl.albedo_texture != null ? files[sl.albedo_texture] : null; const mask = sl.opacity != null ? files[sl.opacity] : null;
  if (mask) {
    const bmp = async (f) => createImageBitmap(new Blob([f.data]));
    const mb = await bmp(mask); const ab = albedoFile ? await bmp(albedoFile) : null; const w = ab ? ab.width : mb.width, hgt = ab ? ab.height : mb.height;
    const c = document.createElement('canvas'); c.width = w; c.height = hgt; const g = c.getContext('2d', { willReadFrequently: true });
    if (ab) g.drawImage(ab, 0, 0); else { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, hgt); }
    const col = g.getImageData(0, 0, w, hgt); g.clearRect(0, 0, w, hgt); g.drawImage(mb, 0, 0, w, hgt); const mk = g.getImageData(0, 0, w, hgt);
    for (let i = 0; i < col.data.length; i += 4) col.data[i + 3] = mk.data[i];
    g.putImageData(col, 0, 0); const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    albedoFile = { name: (albedoFile?.name || mask.name).replace(/\.[^.]+$/, '') + '_alpha.png', data: new Uint8Array(await blob.arrayBuffer()) };
    m.transparency = 'alpha_scissor'; m.albedo_texture = addImage(albedoFile.name, albedoFile.data);
  }
  for (const [slot, i] of Object.entries(sl)) {
    const f = files[i]; if (!f || slot === 'opacity' || (slot === 'albedo_texture' && mask)) continue;
    m[slot] = addImage(f.name, f.data);
  }
  if (m.metallic_texture || m.orm_texture) m.metallic = 1;   // the texture decides
  if (m.roughness_texture || m.orm_texture) m.roughness = 1;
  if (m.emission_texture) { m.emission = '#ffffff'; m.emission_energy = 1; }
  return addLibraryMaterial(name || det.base, m, { source: 'textures' });
}

// ---------- .dmat files (a material with its textures, zip: material.json + textures/*) ----------
export async function dmatBytes(id, { thumb = null } = {}) {
  const { zipWrite, bytes } = await import('./zip.js'); const L = library()[id]; if (!L) return null;
  const files = []; const sp = { ...L.spec };
  for (const [k] of TEX_SLOTS) { const b = sp[k] && imageBytes(sp[k]); if (b?.bytes) { const fn = `textures/${k.replace('_texture', '')}_${b.name.replace(/[^\w.\-]/g, '_')}`; files.push([fn, b.bytes]); sp[k] = fn; } }
  files.unshift(['material.json', bytes(JSON.stringify({ format: 'diffuser-material', version: 1, name: L.name, category: L.category, tags: L.tags, spec: sp, liquid: L.liquid || null }, null, 1))]);
  if (thumb) files.push(['thumb.png', thumb]);
  return zipWrite(files.map(([name, data]) => ({ name, data })));
}
export async function importDmat(u8, fallbackName = 'material') {
  const { zipRead, text } = await import('./zip.js'); const z = await zipRead(u8); const get = (n) => z.find?.((f) => f.name === n)?.data ?? z.get?.(n) ?? z[n];
  const j = JSON.parse(text(get('material.json'))); if (j.format !== 'diffuser-material') throw new Error('Not a Diffuser material.');
  const sp = { ...MAT_DEFAULTS, ...j.spec };
  for (const [k] of TEX_SLOTS) if (typeof sp[k] === 'string' && sp[k].startsWith('textures/')) { const d = get(sp[k]); sp[k] = d ? addImage(sp[k].split('/').pop(), d) : null; }
  return addLibraryMaterial(j.name || fallbackName, sp, { category: j.category || 'Imported', tags: j.tags || [], liquid: j.liquid });
}
export function touch() { markDirty(); bus.emit('materials'); }
// a linked mesh edited in the Inspector's colour/metal/rough/emission rows: the change goes to the
// library material and every other mesh that uses it (the library edits all users at once, so a
// difference can only come from such an edit)
const LINK_KEYS = ['albedo', 'metallic', 'roughness', 'emission', 'emission_energy'];
function syncLinks() {
  const lib = P.doc?.materials; if (!lib) return;
  for (const n of Object.values(nodes())) {
    const m = n.type === 'MeshInstance3D' && n.props.material; const L = m?.link && lib[m.link]; if (!L) continue;
    const diff = {}; for (const k of LINK_KEYS) if (m[k] !== undefined && m[k] !== L.spec[k]) diff[k] = m[k];
    if (Object.keys(diff).length) updateLibraryMaterial(m.link, diff);
  }
}
bus.on('doc', syncLinks); bus.on('doc-soft', syncLinks);
