// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// World panel additions (0.7): the HDRI section and browser, ambient occlusion, reflections and fog.
import { $, $$, h, esc, icon, toast, openDialog, numField, section } from './ui.js';
import { bus } from './state.js';
import { P, checkpoint, markDirty } from './doc.js';
import { HDRI_DEFAULTS, HDRI_CATEGORIES, hdriSettings, hdriLibrary, loadLibrary, hdriInfo, addHdriFile, hdriTexture } from './hdri.js';
import { POST_DEFAULTS } from './post.js';
import { clouds } from './clouds.js';

const setHdri = (patch, soft) => { const w = P.doc.world; w.hdri = { ...hdriSettings(), ...patch }; markDirty(soft ? 'doc-soft' : 'doc'); };
// a number row writing doc.world[group][key] (or doc.world.hdri)
function numRow(label, get, set, o = {}) {
  const row = h(`<div class="prop"><label data-tip="${esc(o.tip || label)}">${esc(label)}</label><input value="${+(+get()).toFixed(o.decimals ?? 3)}"><span class="muted">${esc(o.unit || '')}</span></div>`);
  numField($('input', row), { step: o.step ?? 0.05, min: o.min ?? 0, max: o.max ?? 100, decimals: o.decimals ?? 3, onStart: () => checkpoint(), onChange: (v) => set(v, true), onEnd: () => markDirty() });
  return row;
}
const grp = (k) => (P.doc.world[k] = { ...POST_DEFAULTS[k], ...(P.doc.world[k] || {}) });
const setGrp = (k, key, v, soft) => { grp(k)[key] = v; markDirty(soft ? 'doc-soft' : 'doc'); };

// World › Background when it is HDRI
export function hdriSection() {
  const H = hdriSettings(); const info = hdriInfo(H.key);
  const el = h(`<div>
    <button class="hdri-pick" data-a="pick" data-tip="Choose a built-in HDRI or load your own .hdr / .exr.">${info?.thumb ? `<img src="${esc(info.thumb)}" alt="">` : `<span class="hdri-empty">${icon('image')}</span>`}<span><b>${esc(info?.label || 'Loading…')}</b><br><span class="muted">${info ? (info.builtin ? `${esc(info.category)} · CC0` : 'Your file') : ''} · change…</span></span></button>
    </div>`);
  el.append(
    numRow('Energy', () => H.energy, (v, s) => setHdri({ energy: v }, s), { max: 16, tip: 'How much light the HDRI gives the scene (and how bright it looks behind). Godot: Environment › Sky energy.' }),
    numRow('Rotation', () => H.rotation, (v, s) => setHdri({ rotation: v }, s), { min: -360, max: 360, step: 1, decimals: 1, unit: '°', tip: 'Turns the HDRI around the vertical axis, to move the sun or the brightest window.' }));
  const vis = h(`<div class="prop"><label data-tip="Show the HDRI behind the scene. Off: the background colour shows, but the HDRI still lights the scene.">Show behind</label><label><input type="checkbox" ${H.visible ? 'checked' : ''}>Visible</label><span></span></div>`);
  $('input', vis).onchange = (e) => { checkpoint(); setHdri({ visible: e.target.checked }); };
  el.appendChild(vis);
  if (H.visible) el.append(numRow('Blur', () => H.blur, (v, s) => setHdri({ blur: v }, s), { max: 1, step: 0.02, tip: 'Blurs the HDRI behind the scene (not its light), like a shallow-focus photo.' }),
    numRow('Backdrop', () => H.bg_energy ?? 1, (v, s) => setHdri({ bg_energy: v }, s), { max: 8, tip: 'Brightness of the visible background only, on top of Energy.' }));
  else el.appendChild(h(`<div class="prop"><label>Colour</label><input type="color" data-k="bg" value="${P.doc.world.bg}"><span></span></div>`));
  $('[data-a=pick]', el).onclick = () => openHdriBrowser();
  if (!info) loadLibrary().then(() => bus.emit('doc-soft'));
  return el;
}

// the HDRI browser: categories of thumbnails, the project's own HDRIs, and Load…
export async function openHdriBrowser() {
  await loadLibrary(); const lib = hdriLibrary(); let cat = 'All';
  const cur = () => hdriSettings().key;
  const mine = () => Object.values(P.doc.assets).filter((a) => a.kind === 'hdri');
  const d = openDialog(`<h3>Choose an HDRI</h3><p class="expl">An HDRI is a 360° photo of a place with its real light. It lights the scene (and its reflections) and can show behind it. The built-in ones are CC0 from Poly Haven.</p>
    <div class="row wrap hdri-cats"></div><div class="hdri-grid"></div>
    <div class="btns"><button data-a="load">${icon('folder-open')}Load .hdr / .exr…</button><span style="flex:1"></span><button class="primary" data-a="done">Done</button></div>`, { wide: true, cls: 'hdri-dlg', onKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.close(); } } });
  const draw = () => {
    const cats = ['All', ...HDRI_CATEGORIES, ...(mine().length ? ['Mine'] : [])];
    $('.hdri-cats', d.card).innerHTML = cats.map((c) => `<button data-cat="${c}" class="${c === cat ? 'on' : ''}">${c}</button>`).join('');
    $$('[data-cat]', d.card).forEach((b) => (b.onclick = () => { cat = b.dataset.cat; draw(); }));
    const items = [...(cat === 'All' || cat === 'Mine' ? mine().map((a) => ({ key: 'asset:' + a.id, label: a.name, thumb: a.meta?.thumb, sub: 'Your file' })) : []),
      ...(cat === 'Mine' ? [] : lib.filter((e) => cat === 'All' || e.category === cat).sort((a, b) => HDRI_CATEGORIES.indexOf(a.category) - HDRI_CATEGORIES.indexOf(b.category)).map((e) => ({ key: 'lib:' + e.id, label: e.label, thumb: 'vendor/hdri/' + e.thumb, sub: e.category })))];
    $('.hdri-grid', d.card).innerHTML = items.map((it) => `<button class="hdri-card ${it.key === cur() && P.doc.world.background === 'hdri' ? 'on' : ''}" data-key="${esc(it.key)}" data-tip="${esc(it.label)}">${it.thumb ? `<img src="${esc(it.thumb)}" alt="" loading="lazy">` : '<span class="hdri-empty"></span>'}<span>${esc(it.label)}</span><span class="muted">${esc(it.sub)}</span></button>`).join('');
    $$('[data-key]', d.card).forEach((b) => (b.onclick = () => useHdri(b.dataset.key).then(draw)));
  };
  $('[data-a=done]', d.card).onclick = () => d.close();
  $('[data-a=load]', d.card).onclick = () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.hdr,.exr'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; await loadHdriFile(f.name, new Uint8Array(await f.arrayBuffer())); cat = 'Mine'; draw(); }; inp.click(); };
  draw();
}
// makes an HDRI the world's background and light
export async function useHdri(key) {
  checkpoint(); const w = P.doc.world; w.background = 'hdri'; w.hdri = { ...hdriSettings(), key }; markDirty();
  try { await hdriTexture(key); } catch (e) { toast('Couldn\'t read that HDRI: ' + esc(e.message), 'warn'); }
}
export async function loadHdriFile(name, bytes) {
  try { checkpoint(); const key = await addHdriFile(name, bytes); const w = P.doc.world; w.background = 'hdri'; w.hdri = { ...hdriSettings(), key }; markDirty(); toast(`${esc(name)} is the world's HDRI now (saved in the project).`); return key; }
  catch (e) { toast(`Couldn't read ${esc(name)}: ${esc(e.message)}`, 'warn'); return null; }
}

// World › Ambient occlusion, Reflections, Fog
export function postSections(host) {
  const w = P.doc.world;
  const toggle = (k, label, tip) => { const g = grp(k); const r = h(`<div class="prop"><label data-tip="${esc(tip)}">${label}</label><label><input type="checkbox" ${g.enabled ? 'checked' : ''}>On</label><span></span></div>`); $('input', r).onchange = (e) => { checkpoint(); setGrp(k, 'enabled', e.target.checked); }; return r; };
  const ao = h('<div></div>'); const A = grp('ao');
  ao.append(toggle('ao', 'Ambient occlusion', 'Darkens creases, corners and the ground under objects, like Godot\'s SSAO. Material shading and real-time renders (the path tracer does it for real).'));
  if (A.enabled) ao.append(numRow('Radius', () => A.radius, (v, s) => setGrp('ao', 'radius', v, s), { max: 10, unit: 'm', tip: 'How far around a point other surfaces darken it. Godot: SSAO › Radius.' }),
    numRow('Intensity', () => A.intensity, (v, s) => setGrp('ao', 'intensity', v, s), { max: 1, step: 0.02, tip: 'How dark the occlusion gets (0-1). Godot: SSAO › Intensity.' }),
    numRow('Falloff', () => A.falloff, (v, s) => setGrp('ao', 'falloff', v, s), { max: 1, step: 0.02, tip: 'How quickly far surfaces stop counting: 0 hard, 1 soft. Godot: SSAO › Power.' }));
  host.appendChild(section('Ambient occlusion', ao, { doc: 'world-ao', open: A.enabled }));
  const ss = h('<div></div>'); const R = grp('ssr');
  ss.append(toggle('ssr', 'Reflections', 'Screen-space reflections: shiny surfaces reflect what is on screen (floors, water, metal). Godot: SSR. Rough surfaces (roughness above 0.65) are skipped.'));
  if (R.enabled) ss.append(numRow('Strength', () => R.intensity, (v, s) => setGrp('ssr', 'intensity', v, s), { max: 2 }),
    numRow('Max distance', () => R.max_distance, (v, s) => setGrp('ssr', 'max_distance', v, s), { max: 100, step: 0.5, unit: 'm', tip: 'How far a reflection ray travels. Godot: SSR › Max Steps (converted).' }),
    numRow('Thickness', () => R.thickness, (v, s) => setGrp('ssr', 'thickness', v, s), { min: 0.01, max: 5, step: 0.02, unit: 'm', tip: 'How thick objects are assumed to be behind what the screen shows. Godot: SSR › Depth Tolerance.' }));
  host.appendChild(section('Reflections', ss, { doc: 'world-ssr', open: R.enabled }));
  const fg = h('<div></div>'); const F = grp('fog');
  fg.append(toggle('fog', 'Fog', 'Light-scattering fog lit by the sun and the sky, thicker low down if you give it a height falloff. Godot: Volumetric Fog.'));
  if (F.enabled) {
    const col = (key, label, tip) => { const r = h(`<div class="prop"><label data-tip="${esc(tip)}">${label}</label><input type="color" value="${F[key]}"><span></span></div>`); const i = $('input', r); let on = false; i.oninput = () => { if (!on) { checkpoint(); on = true; } setGrp('fog', key, i.value, true); }; i.onchange = () => { on = false; markDirty(); }; return r; };
    fg.append(numRow('Density', () => F.density, (v, s) => setGrp('fog', 'density', v, s), { max: 5, step: 0.005, decimals: 4, tip: 'How thick the fog is (per metre). 0.01 a light haze, 0.1 thick. Godot: Volumetric Fog › Density.' }),
      col('albedo', 'Colour', 'The colour the fog scatters light with. Godot: Albedo.'),
      numRow('Anisotropy', () => F.anisotropy, (v, s) => setGrp('fog', 'anisotropy', v, s), { min: -0.9, max: 0.9, step: 0.02, tip: 'Positive: the fog glows looking towards the sun (shafts, haze at sunset). Negative: towards the back. Godot: Anisotropy.' }),
      col('emission', 'Glow colour', 'The fog gives its own light (magic mist, toxic gas). Godot: Emission.'),
      numRow('Glow energy', () => F.emission_energy, (v, s) => setGrp('fog', 'emission_energy', v, s), { max: 16, tip: 'Godot: Emission Energy.' }),
      numRow('Height', () => F.height, (v, s) => setGrp('fog', 'height', v, s), { min: -1000, max: 1000, step: 0.1, unit: 'm', tip: 'Below this height the fog is at full density.' }),
      numRow('Height falloff', () => F.height_falloff, (v, s) => setGrp('fog', 'height_falloff', v, s), { max: 10, step: 0.02, tip: 'How fast the fog thins out above Height. 0: the same everywhere; 1: much thinner a few metres up (ground mist). Godot: FogMaterial › Height Falloff.' }),
      numRow('Length', () => F.length, (v, s) => setGrp('fog', 'length', v, s), { min: 1, max: 4000, step: 1, unit: 'm', tip: 'How far the fog reaches into the sky. Godot: Volumetric Fog › Length.' }));
  }
  host.appendChild(section('Fog', fg, { doc: 'world-fog', open: F.enabled }));
  const cl = h('<div></div>'); const C = clouds(); const setC = (key, v, soft) => { clouds()[key] = v; markDirty(soft ? 'doc-soft' : 'doc'); };
  const on = h(`<div class="prop"><label data-tip="A layer of volumetric clouds in the sky, drifting with the wind on the timeline. Exports: Godot (the same sky shader), Unreal (Volumetric Cloud), Blender (a cloud world). Path-traced renders don't show them yet.">Clouds</label><label><input type="checkbox" ${C.enabled ? 'checked' : ''}>On</label><span></span></div>`);
  $('input', on).onchange = (e) => { checkpoint(); setC('enabled', e.target.checked); };
  cl.append(on);
  if (C.enabled) {
    const ccol = (key, label, tip) => { const r = h(`<div class="prop"><label data-tip="${esc(tip)}">${label}</label><input type="color" value="${C[key]}"><span></span></div>`); const i = $('input', r); let st = false; i.oninput = () => { if (!st) { checkpoint(); st = true; } setC(key, i.value, true); }; i.onchange = () => { st = false; markDirty(); }; return r; };
    cl.append(numRow('Coverage', () => C.coverage, (v, s) => setC('coverage', v, s), { max: 1, step: 0.01, tip: 'How much of the sky the clouds cover: 0 clear, 1 overcast.' }),
      numRow('Density', () => C.density, (v, s) => setC('density', v, s), { max: 4, step: 0.02, tip: 'How thick each cloud is: low values are wispy.' }),
      numRow('Height', () => C.height, (v, s) => setC('height', v, s), { min: 100, max: 10000, step: 10, decimals: 0, unit: 'm', tip: 'Where the cloud layer starts. Unreal: Layer Bottom Altitude.' }),
      numRow('Thickness', () => C.thickness, (v, s) => setC('thickness', v, s), { min: 50, max: 8000, step: 10, decimals: 0, unit: 'm', tip: 'How tall the cloud layer is. Unreal: Layer Height.' }),
      numRow('Size', () => C.scale, (v, s) => setC('scale', v, s), { min: 0.1, max: 8, step: 0.05, tip: 'Higher: more, smaller clouds.' }),
      numRow('Wind direction', () => C.wind_dir, (v, s) => setC('wind_dir', v, s), { min: -360, max: 360, step: 1, decimals: 0, unit: '°' }),
      numRow('Wind speed', () => C.wind_speed, (v, s) => setC('wind_speed', v, s), { max: 200, step: 0.5, unit: 'm/s', tip: 'How fast the clouds drift as the timeline plays.' }),
      ccol('color', 'Lit colour', 'The sunny side of the clouds.'), ccol('shadow', 'Shadow colour', 'The underside and the side away from the sun.'));
  }
  host.appendChild(section('Clouds', cl, { doc: 'world-clouds', open: C.enabled }));
  void w;
}
