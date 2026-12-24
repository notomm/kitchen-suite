// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Material import and export (0.9): extracting a model's materials (glTF, FBX, Blender via its report),
// texture sets (Blender / Unreal / Substance / Poly Haven / ambientCG naming), .dmat files, and the
// engine mappings: Godot StandardMaterial3D, glTF/Blender/Unreal through glTF plus what glTF can't carry.
import * as THREE from 'three';
import { $, h, esc, icon, toast, openDialog } from './ui.js';
import { P, node, checkpoint, markDirty } from './doc.js';
import { bridge } from './bridge.js';
import { MAT_DEFAULTS, TEX_SLOTS, spec, library, specFromThree, addLibraryMaterial, addImage, imageBytes, meshPath, detectTextureSet, materialFromImages, dmatBytes, importDmat, texturesReady } from './pbr.js';

// ---------- a model's materials -> library materials (with Blender's extras), used as overrides ----------
export async function extractMaterials(nodeId) {
  const n = node(nodeId); if (!n || n.type !== 'Instance') return null;
  const { contentOf } = await import('./viewport.js'); const c = contentOf(n.id); const root = c?.children.find((x) => x.name !== '__loading');
  if (!root) { toast('The model is still loading.', 'warn'); return null; }
  const a = P.doc.assets[n.props.asset]; const bl = new Map((a?.meta?.materials || []).map((m) => [m.name, m]));
  checkpoint(); const made = new Map(); const ov = {}; let textures = 0, extra = 0;
  const meshes = []; root.traverse((o) => { if (o.isMesh && !o.userData.glyph && !o.userData.pick) meshes.push(o); });
  for (const o of meshes) {
    const fm = o.userData.fileMat || o.userData.orig || o.material; const mats = Array.isArray(fm) ? fm : [fm];
    const m0 = mats[0]; if (!m0) continue;
    if (!made.has(m0)) {
      const nm = m0.name || `${n.name}_material_${made.size + 1}`; const sp = await specFromThree(m0, nm.replace(/[^\w\-]/g, '_'));
      textures += TEX_SLOTS.filter(([k]) => sp[k]).length;
      // Blender's Principled extras (specular level, coat, transmission, displacement): from the import report
      const b = bl.get(m0.name);
      if (b) {
        if (b.specular != null) sp.specular = +b.specular.toFixed(3); if (b.coat) { sp.clearcoat = +b.coat.toFixed(3); sp.clearcoat_roughness = +(b.coat_roughness ?? 0.03).toFixed(3); }
        if (b.transmission) { sp.refraction = b.transmission; sp.ior = b.ior || 1.5; } if (b.backface) sp.double_sided = true;
        if (b.height_texture) { const f = P.blobs.get(a.id)?.get('mats/' + b.height_texture); if (f) { sp.height_texture = addImage(b.height_texture, f); sp.height_scale = +(b.height_scale ?? 0.03).toFixed(4); sp.height_mode = 'bump'; textures++; extra++; } }
      }
      made.set(m0, addLibraryMaterial(nm, sp, { category: 'From ' + (a?.name || 'model'), source: a?.meta?.from ? 'blender' : a?.kind }));
    }
    ov[meshPath(root, o)] = made.get(m0);
  }
  n.props.material_overrides = ov; markDirty();
  return { count: made.size, textures, extra: extra ? `${extra} Blender displacement map(s) kept as height maps.` : '' };
}

// ---------- texture sets ----------
// images dropped or imported together: one material, with each picture in its slot (the user can fix the guess)
export async function importImageSet(files) {
  const det = detectTextureSet(files);
  const slots = ['albedo_texture', 'orm_texture', 'roughness_texture', 'metallic_texture', 'normal_texture', 'height_texture', 'ao_texture', 'emission_texture', 'opacity'];
  const label = { albedo_texture: 'Base colour', orm_texture: 'ORM', roughness_texture: 'Roughness', metallic_texture: 'Metallic', normal_texture: 'Normal', height_texture: 'Height', ao_texture: 'AO', emission_texture: 'Emission', opacity: 'Opacity mask' };
  const byIdx = new Map(Object.entries(det.slots).map(([k, i]) => [i, k]));
  const r = await new Promise((res) => {
    const d = openDialog(`<h3>Make a material from ${files.length} picture${files.length > 1 ? 's' : ''}</h3><p class="expl">Diffuser guessed each picture's role from its name (Blender, Unreal, Substance, Poly Haven and ambientCG names). Fix anything it got wrong.</p>
      <div class="prop"><label>Name</label><input data-a="name" value="${esc(det.base)}"><span></span></div>
      <table class="plan">${files.map((f, i) => `<tr><td>${esc(f.name)}</td><td><select data-i="${i}"><option value="">Not used</option>${slots.map((s) => `<option value="${s}" ${byIdx.get(i) === s ? 'selected' : ''}>${label[s]}</option>`).join('')}</select></td></tr>`).join('')}</table>
      <div class="prop"><label data-tip="OpenGL: Godot, Blender, glTF, Poly Haven. DirectX: Unreal, Substance (DX), ambientCG _NormalDX.">Normal map</label><select data-a="conv"><option value="opengl" ${det.convention === 'opengl' ? 'selected' : ''}>OpenGL (green up)</option><option value="directx" ${det.convention === 'directx' ? 'selected' : ''}>DirectX (green down)</option></select><span></span></div>
      <div class="btns"><button data-a="cancel">Cancel</button><button class="primary" data-a="ok">Make material</button></div>`, { onKey: (e) => { if (e.key === 'Escape') { d.close(); res(null); } } });
    $('[data-a=cancel]', d.card).onclick = () => { d.close(); res(null); };
    $('[data-a=ok]', d.card).onclick = () => { const sl = {}; d.card.querySelectorAll('[data-i]').forEach((s) => { if (s.value && sl[s.value] == null) sl[s.value] = +s.dataset.i; }); const out = { name: $('[data-a=name]', d.card).value || det.base, convention: $('[data-a=conv]', d.card).value, slots: sl }; d.close(); res(out); };
  });
  if (!r) return null;
  checkpoint(); const id = await materialFromImages(files, r); markDirty();
  toast(`Material "${esc(library()[id].name)}" is in the material library.`); return id;
}
export async function exportDmat(id) {
  const L = library()[id]; if (!L) return;
  // the optional 128 px thumb.png (guide §6), drawn like the Material Editor's preview, so My library shows it
  let thumb = null; try { const { renderPreview, specMaterial } = await import('./matpreview.js'); const u = renderPreview(specMaterial('save', L.spec), { size: 128 }); thumb = Uint8Array.from(atob(u.split(',')[1]), (c) => c.charCodeAt(0)); } catch { /* no preview: the file is still complete */ }
  const data = await dmatBytes(id, { thumb });
  const p = await bridge.saveDialog({ title: 'Save material', defaultPath: L.name.replace(/[^\w\- ]/g, '_') + '.dmat', filters: [{ name: 'Diffuser material', extensions: ['dmat'] }] });
  if (!p) return; await bridge.writeFile(p, data); toast(`Saved ${esc(p.split(/[\\/]/).pop())}.`);
}
export { importDmat };

// ---------- export helpers ----------
// a copy of a texture's picture with the green channel turned over (DirectX <-> OpenGL normal maps)
async function flipGreen(ref) {
  const b = imageBytes(ref); if (!b?.bytes) return null;
  const bmp = await createImageBitmap(new Blob([b.bytes])); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height); for (let i = 1; i < d.data.length; i += 4) d.data[i] = 255 - d.data[i]; g.putImageData(d, 0, 0);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png')); return new Uint8Array(await blob.arrayBuffer());
}
// three objects about to be written as glTF: library textures get their pictures and glTF's orientation
// (Diffuser keeps them pre-flipped), DirectX normal maps become OpenGL (glTF's convention)
export async function prepareForGLTF(root) {
  await texturesReady(root);
  const done = new Map(); const KEYS = ['map', 'roughnessMap', 'metalnessMap', 'aoMap', 'normalMap', 'emissiveMap', 'bumpMap', 'displacementMap'];
  const fix = async (m) => {
    if (!m || !KEYS.some((k) => m[k]?.userData?.ref)) return m;
    if (done.has(m)) return done.get(m);
    const c = m.clone(); c.userData = { ...m.userData }; done.set(m, c);   // never touch the viewport's material
    for (const k of KEYS) {
      const t = m[k]; if (!t?.userData?.ref || !t.image) continue;
      const tc = t.clone(); tc.flipY = true;
      if (k === 'normalMap' && c.normalScale.y < 0) { const bytes = await flipGreen(t.userData.ref); if (bytes) tc.image = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'flipY' }); c.normalScale = c.normalScale.clone(); c.normalScale.y = -c.normalScale.y; }
      c[k] = tc;
    }
    return c;
  };
  const objs = []; root.traverse((x) => { if (x.material) objs.push(x); });
  for (const o of objs) o.material = Array.isArray(o.material) ? await Promise.all(o.material.map(fix)) : await fix(o.material);
  return root;
}
// Godot StandardMaterial3D for a spec. S(type, props) and E(type, path) add resources; add(path, bytes) writes a file.
export async function godotStandardMaterial(m0, { S, E, add, C, num, V3, name, report, triplanar = false }) {
  const m = spec(m0); const files = new Map();
  const tex = async (k, transform = null) => {
    const ref = m[k]; if (!ref) return undefined; const b = imageBytes(ref); if (!b?.bytes) return undefined;
    const ext = (b.name.match(/\.(png|jpe?g|webp)$/i)?.[1] || 'png').toLowerCase();
    const key = ref + (transform || ''); if (files.has(key)) return files.get(key);
    const path = `diffuser/textures/${name.replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '')}_${k.replace('_texture', '')}.${transform ? 'png' : ext}`;
    add(path, transform === 'flipG' ? await flipGreen(ref) : b.bytes); const r = E('Texture2D', path); files.set(key, r); return r;
  };
  const on = (b) => (b ? 'true' : undefined);
  const trans = { disabled: undefined, alpha: '1', alpha_scissor: '2', alpha_hash: '3' }[m.transparency];
  const orm = await tex('orm_texture');
  const p = {
    transparency: m.refraction > 0 ? '1' : trans, alpha_scissor_threshold: m.transparency === 'alpha_scissor' ? num(m.alpha_scissor_threshold) : undefined,
    cull_mode: m.double_sided ? '2' : undefined,
    albedo_color: C(m.albedo, m.transparency !== 'disabled' ? m.opacity : 1), albedo_texture: await tex('albedo_texture'),
    metallic: num(m.metallic), metallic_specular: num(m.specular), metallic_texture: (await tex('metallic_texture')) || orm, metallic_texture_channel: orm && !m.metallic_texture ? '2' : undefined,
    roughness: num(m.roughness), roughness_texture: (await tex('roughness_texture')) || orm, roughness_texture_channel: orm && !m.roughness_texture ? '1' : undefined,
    normal_enabled: on(m.normal_texture), normal_scale: m.normal_texture ? num(m.normal_scale) : undefined, normal_texture: await tex('normal_texture', m.normal_convention === 'directx' ? 'flipG' : null),
    emission_enabled: on(m.emission !== '#000000' || m.emission_texture), emission: m.emission !== '#000000' || m.emission_texture ? C(m.emission_texture && m.emission === '#000000' ? '#ffffff' : m.emission) : undefined,
    emission_energy_multiplier: m.emission !== '#000000' || m.emission_texture ? num(m.emission_energy) : undefined, emission_texture: await tex('emission_texture'),
    heightmap_enabled: on(m.height_texture), heightmap_scale: m.height_texture ? num(m.height_scale * 100) : undefined, heightmap_texture: await tex('height_texture'),
    ao_enabled: on(m.ao_texture || orm), ao_texture: (await tex('ao_texture')) || orm, ao_texture_channel: orm && !m.ao_texture ? '0' : undefined, ao_light_affect: m.ao_texture || orm ? num(1 - m.ao_strength * 0.5) : undefined,
    refraction_enabled: on(m.refraction > 0), refraction_scale: m.refraction > 0 ? num(0.05 * m.refraction) : undefined,
    rim_enabled: on(m.sheen > 0), rim: m.sheen > 0 ? num(m.sheen) : undefined, rim_tint: m.sheen > 0 ? num(0.5) : undefined,   // sheen (velvet): Godot's Rim is its fabric glow
    clearcoat_enabled: on(m.clearcoat > 0), clearcoat: m.clearcoat > 0 ? num(m.clearcoat) : undefined, clearcoat_roughness: m.clearcoat > 0 ? num(m.clearcoat_roughness) : undefined,
    uv1_triplanar: triplanar ? 'true' : undefined,
    uv1_scale: m.uv_scale[0] !== 1 || m.uv_scale[1] !== 1 ? V3([m.uv_scale[0], m.uv_scale[1], 1]) : undefined, uv1_offset: m.uv_offset[0] || m.uv_offset[1] ? V3([m.uv_offset[0], m.uv_offset[1], 0]) : undefined,
  };
  if (m.height_texture && m.height_mode === 'displace') report?.push(['convert', name, 'Height map: Godot shows it as heightmap parallax (Displace mode moves vertices only in Diffuser, Blender and Unreal).']);
  if (m.refraction > 0) report?.push(['convert', name, 'Glass: Godot refraction is screen-space (no real light bending through thick glass).']);
  return S('StandardMaterial3D', p);
}
// what Blender (and Unreal) need beside the glTF: height maps (glTF can't carry them), per material name
export function heightExtras(root, out, prefix = 'textures') {
  const list = []; const seen = new Set();
  root.traverse((o) => { for (const m of [].concat(o.material || [])) {
    const s = m?.userData?.spec; if (!s?.height_texture || seen.has(m.name)) continue; seen.add(m.name);
    const b = imageBytes(s.height_texture); if (!b?.bytes) continue; const file = `${prefix}/${m.name.replace(/[^\w\-]/g, '_')}_height.${b.name.split('.').pop()}`; out[file] = b.bytes;
    list.push({ material: m.name, file, scale: s.height_scale, mode: s.height_mode });
  } });
  return list;
}
