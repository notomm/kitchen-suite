// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The PBR material editor, shared by the Inspector (a mesh's material) and PBR Maker (library materials).
// get() returns the current spec; set(patch, soft) changes it (soft: while dragging, no undo step yet).
import { $, $$, h, esc, icon, toast, numField, section, openDialog } from './ui.js';
import { P } from './doc.js';
import { MAT_DEFAULTS, TEX_SLOTS, spec, imageBytes, addImage, imageSource } from './pbr.js';

const TIP = {
  albedo_texture: 'Base colour picture (sRGB). Godot: Albedo › Texture. Blender: Base Color. Unreal: Base Color.',
  orm_texture: 'One packed texture: R ambient occlusion, G roughness, B metallic (Unreal\'s ORM, Godot\'s ORMMaterial3D, glTF).',
  metallic_texture: 'Greyscale: white is metal. Multiplied by Metallic.', roughness_texture: 'Greyscale: white is rough. Multiplied by Roughness.',
  normal_texture: 'Normal map for small bumps. OpenGL (Godot, Blender, glTF) or DirectX (Unreal, Substance DX): pick below.',
  emission_texture: 'Glowing parts (sRGB), times the emission colour and energy.', height_texture: 'Greyscale height: Bump shades small detail; Displace really moves the surface (needs a mesh with many vertices).',
  ao_texture: 'Ambient occlusion baked into a picture: darkens crevices.',
};
// a small thumbnail of an image ref
export function thumbInto(img, ref) { if (!ref) { img.removeAttribute('src'); return; } const b = imageBytes(ref); if (!b?.bytes) return; const u = URL.createObjectURL(new Blob([b.bytes])); img.onload = () => setTimeout(() => URL.revokeObjectURL(u), 1000); img.src = u; }
async function pickImage() {
  return new Promise((res) => {
    const imgs = Object.values(P.doc.assets).filter((a) => a.kind === 'image');
    const d = openDialog(`<h3>Choose a texture</h3><div class="tex-grid">${imgs.map((a) => `<button class="tex-card" data-ref="img:${a.id}"><img data-t="img:${a.id}" alt=""><span>${esc(a.name)}</span></button>`).join('') || '<div class="muted">No pictures in the project yet.</div>'}</div>
      <div class="btns"><button data-a="file">${icon('folder-open')}Load a picture…</button><span style="flex:1"></span><button data-a="cancel">Cancel</button></div>`, { cls: 'tex-dlg', onKey: (e) => { if (e.key === 'Escape') { d.close(); res(null); } } });
    $$('img[data-t]', d.card).forEach((im) => thumbInto(im, im.dataset.t));
    $$('[data-ref]', d.card).forEach((b) => (b.onclick = () => { d.close(); res(b.dataset.ref); }));
    $('[data-a=cancel]', d.card).onclick = () => { d.close(); res(null); };
    $('[data-a=file]', d.card).onclick = () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; d.close(); res(addImage(f.name, new Uint8Array(await f.arrayBuffer()))); }; inp.click(); };
  });
}
function texRow(key, label, get, set) {
  const v = get()[key];
  const r = h(`<div class="prop texslot"><label data-tip="${esc(TIP[key] || label)}">${esc(label)}</label><div class="fv row"><button class="tex-thumb" data-a="pick" data-tip="Choose or load a picture">${v ? '<img alt="">' : icon('image-plus')}</button><span class="muted grow tex-name">${v ? esc(imageBytes(v)?.name || 'missing') : 'none'}</span>${v ? `<button class="icon" data-a="clear" data-tip="Remove the texture">${icon('x')}</button>` : ''}</div><span></span></div>`);
  if (v) thumbInto($('img', r), v);
  $('[data-a=pick]', r).onclick = async () => { const ref = await pickImage(); if (ref) set({ [key]: ref }); };
  const c = $('[data-a=clear]', r); if (c) c.onclick = () => set({ [key]: null });
  r.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); } });
  r.addEventListener('drop', async (e) => { const f = [...e.dataTransfer.files].find((x) => /image\//.test(x.type)); if (!f) return; e.preventDefault(); e.stopPropagation(); set({ [key]: addImage(f.name, new Uint8Array(await f.arrayBuffer())) }); });
  return r;
}
function num(key, label, get, set, o = {}) {
  const r = h(`<div class="prop"><label data-tip="${esc(o.tip || label)}">${esc(label)}</label><input value="${+(+get()[key]).toFixed(o.decimals ?? 3)}"><span class="muted">${esc(o.unit || '')}</span></div>`);
  numField($('input', r), { step: o.step ?? 0.01, min: o.min ?? 0, max: o.max ?? 1, decimals: o.decimals ?? 3, onStart: () => set({}, false, true), onChange: (v) => set({ [key]: v }, true), onEnd: () => set({}, false) });
  return r;
}
function col(key, label, get, set, tip) {
  const r = h(`<div class="prop"><label data-tip="${esc(tip || label)}">${esc(label)}</label><input type="color" value="${get()[key]}"><span></span></div>`);
  const i = $('input', r); let on = false; i.oninput = () => { if (!on) { set({}, false, true); on = true; } set({ [key]: i.value }, true); }; i.onchange = () => { on = false; set({}, false); };
  return r;
}
function sel(key, label, opts, get, set, tip) {
  const r = h(`<div class="prop"><label data-tip="${esc(tip || label)}">${esc(label)}</label><select>${opts.map(([v, l]) => `<option value="${v}" ${get()[key] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span></span></div>`);
  $('select', r).onchange = (e) => set({ [key]: e.target.value }); return r;
}
function chk(key, label, get, set, tip) { const r = h(`<div class="prop"><label data-tip="${esc(tip || label)}">${esc(label)}</label><label><input type="checkbox" ${get()[key] ? 'checked' : ''}>On</label><span></span></div>`); $('input', r).onchange = (e) => set({ [key]: e.target.checked }); return r; }

// the editor; skip: keys drawn elsewhere (the Inspector keeps its animatable rows for albedo, metallic, …)
export function materialEditor(host, get, set, { skip = [], open = {} } = {}) {
  const G = () => spec(get()); const S = (patch, soft, start) => set(patch, soft, start);
  const sk = new Set(skip); const add = (el, row, key) => { if (!sk.has(key)) el.appendChild(row); };
  const base = h('<div></div>');
  add(base, col('albedo', 'Base colour', G, S, 'Godot: Albedo colour. Multiplies the texture.'), 'albedo'); add(base, texRow('albedo_texture', 'Texture', G, S), 'albedo_texture');
  host.appendChild(section('Base colour', base, { doc: 'materials', open: open.base ?? true }));
  const surf = h('<div></div>');
  add(surf, num('metallic', 'Metallic', G, S, { tip: 'Metal (1) or not (0).' }), 'metallic'); add(surf, num('roughness', 'Roughness', G, S, { tip: 'Mirror (0) to matte (1).' }), 'roughness');
  add(surf, num('specular', 'Specular', G, S, { tip: 'Reflection of non-metals. 0.5 is right for almost everything (Godot metallic_specular, Blender Specular IOR Level, Unreal Specular).' }), 'specular');
  surf.append(texRow('orm_texture', 'ORM', G, S), texRow('roughness_texture', 'Roughness map', G, S), texRow('metallic_texture', 'Metallic map', G, S));
  host.appendChild(section('Surface', surf, { doc: 'materials', open: open.surface ?? true }));
  const nm = h('<div></div>'); nm.append(texRow('normal_texture', 'Normal map', G, S));
  if (G().normal_texture) nm.append(num('normal_scale', 'Strength', G, S, { max: 4, step: 0.05 }), sel('normal_convention', 'Convention', [['opengl', 'OpenGL (Godot, Blender, glTF)'], ['directx', 'DirectX (Unreal, Substance DX)']], G, S, 'Which way the green channel points. Exports convert it for each engine.'));
  nm.append(texRow('height_texture', 'Height map', G, S));
  if (G().height_texture) nm.append(num('height_scale', 'Height', G, S, { max: 1, step: 0.005, unit: 'm' }), sel('height_mode', 'Mode', [['bump', 'Bump (shading only)'], ['displace', 'Displace (moves vertices)']], G, S, 'Bump works on any mesh; Displace needs many vertices (Godot exports it as heightmap parallax, Blender as true displacement).'));
  nm.append(texRow('ao_texture', 'AO map', G, S)); if (G().ao_texture || G().orm_texture) nm.append(num('ao_strength', 'AO strength', G, S, { max: 1 }));
  host.appendChild(section('Normal, height, AO', nm, { doc: 'materials', open: open.detail ?? !!(G().normal_texture || G().height_texture || G().ao_texture) }));
  const em = h('<div></div>');
  add(em, col('emission', 'Colour', G, S, 'Light the surface gives itself.'), 'emission'); add(em, num('emission_energy', 'Energy', G, S, { max: 64, step: 0.05 }), 'emission_energy'); em.append(texRow('emission_texture', 'Texture', G, S));
  host.appendChild(section('Emission', em, { doc: 'materials', open: open.emission ?? (G().emission !== '#000000' || !!G().emission_texture) }));
  const tr = h('<div></div>');
  tr.append(sel('transparency', 'Transparency', [['disabled', 'Opaque'], ['alpha', 'Alpha blend'], ['alpha_scissor', 'Alpha cut-out (leaves, fences)'], ['alpha_hash', 'Alpha hash (dithered)']], G, S, 'Godot: Transparency. Blender: Blend Mode. Unreal: Blend Mode (Translucent / Masked).'));
  if (G().transparency !== 'disabled') tr.append(num('opacity', 'Opacity', G, S));
  if (G().transparency === 'alpha_scissor') tr.append(num('alpha_scissor_threshold', 'Cut-out at', G, S));
  tr.append(num('refraction', 'Refraction', G, S, { tip: 'Glass and liquids: light passes through and bends (Blender Transmission, Unreal refraction, Godot refraction). Best in Rendered shading and renders.' }));
  if (G().refraction > 0) tr.append(num('ior', 'IOR', G, S, { min: 1, max: 2.5, step: 0.01, tip: 'Index of refraction: water 1.33, glass 1.5, diamond 2.42.' }));
  tr.append(num('clearcoat', 'Clear coat', G, S, { tip: 'A thin varnish layer on top (car paint, lacquer, kintsugi).' })); if (G().clearcoat > 0) tr.append(num('clearcoat_roughness', 'Coat roughness', G, S));
  tr.append(num('sheen', 'Sheen', G, S, { tip: 'The soft glow of fabric at grazing angles: velvet, satin, felt. Godot: Rim. Blender: Sheen (through glTF). Unreal has no plain equivalent.' })); if (G().sheen > 0) tr.append(col('sheen_color', 'Sheen colour', G, S, 'The colour of the glow (usually white or a light shade of the fabric).'));
  tr.append(chk('double_sided', 'Double sided', G, S, 'Show the back faces too (leaves, cloth, thin glass). Godot: Cull Mode Disabled.'));
  host.appendChild(section('Transparency, glass, coat, sheen', tr, { doc: 'materials', open: open.glass ?? (G().transparency !== 'disabled' || G().refraction > 0 || G().clearcoat > 0 || G().sheen > 0) }));
  const uv = h('<div></div>');
  const vecRow = (key, label, tip) => { const r = h(`<div class="prop"><label data-tip="${esc(tip)}">${esc(label)}</label><div class="fv row"><input data-i="0" value="${G()[key][0]}"><input data-i="1" value="${G()[key][1]}"></div><span></span></div>`);
    $$('input', r).forEach((inp) => numField(inp, { step: 0.05, min: key === 'uv_scale' ? 0.001 : -100, max: 100, decimals: 3, onStart: () => S({}, false, true), onChange: (v) => { const a = [...G()[key]]; a[+inp.dataset.i] = v; S({ [key]: a }, true); }, onEnd: () => S({}, false) })); return r; };
  uv.append(vecRow('uv_scale', 'Tiling', 'How many times the textures repeat across the surface (Godot UV1 Scale).'), vecRow('uv_offset', 'Offset', 'Shift the textures (Godot UV1 Offset).'));
  host.appendChild(section('Texture tiling', uv, { doc: 'materials', open: open.uv ?? false }));
}
export { MAT_DEFAULTS, TEX_SLOTS, imageSource };
