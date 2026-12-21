// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Quick FX workspace's panels: the effect gallery (one click adds a game-ready effect) and the
// Quick FX panel (the few settings that matter, the sprite, and Export to Godot).
import { $, $$, h, esc, icon, toast, ask, section, numField, choose, typingIn } from './ui.js';
import { bus, S, SET, setSetting } from './state.js';
import { P, node, addNode, checkpoint, markDirty, defaultParticleGraph } from './doc.js';
import { QUICKFX, buildQuickFX, setSprite, quickGet, quickSet, PPU, pixelSize, WEATHER, buildWeather } from './quickfx.js';
import { effectSlots, saveSelectionAsEffect } from './kitsui.js';
import { PIXEL_LIST, SOFT_LIST, projectSprites, saveSprite, deleteSprite, spriteThumb, spriteInfo } from './sprites.js';
import { spriteTexture } from './particles.js';
import { fieldRow } from './fields.js';
import { select, restartParticles } from './viewport.js';
import { editSprite } from './spriteeditor.js';
import { bridge } from './bridge.js';

const style = () => SET.quickfx_style || 'pixel';
const current = () => { const id = S.sel[S.sel.length - 1]; const n = id && node(id); return n?.type === 'GPUParticles3D' ? n : null; };
const thumb = async (key, size, frame = 0) => spriteThumb(key, size, spriteTexture, frame);

// adds a Quick FX effect (or replaces the selected Quick FX effect when replace is true)
export function addQuickFX(key, st = style(), { replace = true, pos = null } = {}) {
  const fx = QUICKFX[key]; if (!fx) throw new Error('Unknown effect ' + key);
  checkpoint(); const props = buildQuickFX(key, st);
  let n = current();
  if (replace && n?.props.quickfx) { n.props = props; n.name = n.name.replace(/^[A-Za-z]+(?=\d*$)/, fx.label.replace(/[^A-Za-z]/g, '')); }
  else n = addNode('GPUParticles3D', { name: fx.label.replace(/[^A-Za-z]/g, ''), pos: pos || [0, key === 'shield' || key === 'sparkles' ? 0 : 0.5, 0], props });
  markDirty(); select([n.id]); restartParticles(n.id); return n;
}

// Simulation starters: a fire, smoke or liquid simulation ready in one click, at a low resolution so
// it previews in seconds. They are ordinary GasVolume3D / FluidDomain3D nodes made from the existing presets
// (nothing new in the file or the exports); raise Resolution before the final bake.
const SIM_STARTERS = {
  campfire: { label: 'Campfire', icon: 'flame', color: '#ff7a1a', tip: 'A gas-simulated campfire with smoke, at a fast preview resolution.', kind: 'gas', preset: 'campfire', props: { resolution: 28 } },
  torch: { label: 'Torch flame', icon: 'flame', color: '#ffb040', tip: 'A small, steady flame for torches and candles (gas simulation, fast).', kind: 'gas', preset: 'torch', props: { resolution: 24 } },
  smoke: { label: 'Smoke column', icon: 'cloud', color: '#b4b4b8', tip: 'A rising smoke plume (gas simulation, fast).', kind: 'gas', preset: 'smoke', props: { resolution: 26 } },
  pour: { label: 'Water pour', icon: 'droplets', color: '#3fa9f5', tip: 'Water pouring onto the floor (FLIP liquid, fast preview; bake it for a smooth surface).', kind: 'liquid', preset: 'water', props: { resolution: 28, bake_resolution: 56 }, inflow: { speed: 2.5, radius: 0.12 }, at: [0, 2, 0] },
  block: { label: 'Water block', icon: 'box', color: '#6fd3ff', tip: 'A block of water dropped at frame 0 that splashes and settles (FLIP liquid, fast).', kind: 'liquid', preset: 'water', props: { resolution: 28, bake_resolution: 56 }, inflow: { mode: 'fill', shape: 'box', size: [0.8, 0.6, 0.8] }, at: [0, 0.9, 0] },
  lava: { label: 'Lava flow', icon: 'droplet', color: '#ff4b0d', tip: 'Thick glowing lava oozing out (FLIP liquid with real lava viscosity, fast).', kind: 'liquid', preset: 'lava', props: { resolution: 24, bake_resolution: 48 }, inflow: { speed: 1.2, radius: 0.1 }, at: [0, 1.6, 0] },
};
export function addSimStarter(key) {
  const st = SIM_STARTERS[key]; if (!st) throw new Error('Unknown starter ' + key);
  checkpoint(); const name = st.label.replace(/[^A-Za-z]/g, '');
  let n;
  if (st.kind === 'gas') {
    n = addNode('GasVolume3D', { name, opts: { preset: st.preset }, pos: [0, 0, 0] });
    Object.assign(n.props, st.props); n.pos = [0, (n.props.size?.[1] || 2) / 2, 0];
  } else {
    n = addNode('FluidDomain3D', { name, opts: { preset: st.preset }, pos: [0, 1, 0] }); Object.assign(n.props, st.props);
    addNode('FluidInflow3D', { name: name + 'Inflow', opts: { inflow: st.inflow }, pos: st.at });
  }
  markDirty(); select([n.id]); return n;
}

// Quick FX › Weather: a Node3D holding the layers (ordinary GPUParticles3D, plus a collision box for hail)
export function addWeather(key, st = style()) {
  checkpoint(); const layers = buildWeather(key, st);
  const g = addNode('Node3D', { name: WEATHER[key].label + (st === 'pixel' ? 'Pixel' : ''), pos: [0, 0, 0] });
  for (const L of layers) { const props = L.props; if (L.type === 'GPUParticles3D') props.graph = defaultParticleGraph(props); addNode(L.type, { parent: g.id, name: L.name, pos: L.pos, props }); }
  markDirty(); select([g.id]); return g;
}

export function createFXGallery(el) {
  const host = h('<div class="fxgal" data-doc="quickfx"></div>'); el.appendChild(host);
  const draw = () => {
    const st = style(); const sel = current();
    host.innerHTML = `<div class="row fx-style" data-tip="Pixel: pixel-art sprites, sharp pixels and stepped colours, for 2D-looking games. Hi-bit: smooth sprites and glow."><button data-st="pixel" class="${st === 'pixel' ? 'on' : ''}">${icon('grid-3x3')}Pixel</button><button data-st="hibit" class="${st === 'hibit' ? 'on' : ''}">${icon('sparkle')}Hi-bit</button></div>
      <div class="muted fx-hint">${sel?.props.quickfx ? `Click an effect to swap <b>${esc(sel.name)}</b> for it. <a data-a="new">Add as new instead</a>` : 'Click an effect to add it to the scene.'}</div>
      <div class="fx-cards">${Object.entries(QUICKFX).map(([k, f]) => `<button class="fx-card" data-fx="${k}" data-tip="${esc(f.tip)}"><span class="fx-th" style="background:radial-gradient(circle at 50% 60%, ${f.colors[1]}55, transparent 70%)"><canvas width="48" height="48" data-th="${k}"></canvas></span><span>${esc(f.label)}</span></button>`).join('')}</div>
      <div class="muted fx-hint" style="margin-top:10px" data-doc="quickfx-weather"><b>Weather</b>: ${st === 'pixel' ? 'pixel-art rain, snow and hail (GPU particles with 2D sprites)' : 'realistic streaks, flakes and bouncing hailstones with splashes'}. The Pixel / Hi-bit switch above picks the look.</div>
      <div class="fx-cards">${Object.entries(WEATHER).map(([k, f]) => `<button class="fx-card" data-wx="${k}" data-tip="${esc(f.tip)}" data-doc="quickfx-weather"><span class="fx-th" style="color:${f.colors[1]}">${st === 'pixel' ? `<canvas width="48" height="48" data-wth="${k}"></canvas>` : icon(f.icon)}</span><span>${esc(f.label)}</span></button>`).join('')}</div>
      <div class="muted fx-hint" style="margin-top:10px" data-doc="quickfx-sims"><b>Simulations</b>: fire, smoke and liquids that preview in seconds. Raise Resolution before the final bake.</div>
      <div class="fx-cards">${Object.entries(SIM_STARTERS).map(([k, f]) => `<button class="fx-card" data-sim="${k}" data-tip="${esc(f.tip)}" data-doc="quickfx-sims"><span class="fx-th" style="background:radial-gradient(circle at 50% 60%, ${f.color}55, transparent 70%);color:${f.color}">${icon(f.icon)}</span><span>${esc(f.label)}</span></button>`).join('')}</div>
      <div class="row fx-mine" style="margin-top:10px" data-doc="kits"><span class="muted fx-hint" style="margin:0" data-tip="Your saved effect setups, in every project (the Effect kit; also in the Kits panel)."><b>My effects</b></span><span class="grow"></span><button data-a="savefx" data-tip="Save the selected effect (its layers and sprites) to your Effect kit.">${icon('plus')}Save</button></div>
      <div data-a="mine"></div>`;
    $('[data-a=savefx]', host).onclick = saveSelectionAsEffect; effectSlots($('[data-a=mine]', host));
    $$('[data-wx]', host).forEach((b) => (b.onclick = () => { const k = b.dataset.wx; addWeather(k, style()); toast(`${WEATHER[k].label} (${style() === 'pixel' ? 'Pixel' : 'Realistic'}) added over a 10 m square. Each layer is an ordinary GPUParticles3D.`); }));
    if (st === 'pixel') for (const [k, sp] of [['rain', 'px:rainstreak'], ['snow', 'px:flake'], ['hail', 'px:hail']]) thumb(sp, 48).then((c) => { const t = $(`[data-wth="${k}"]`, host); if (!t) return; const g = t.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = WEATHER[k].colors[1]; g.fillRect(0, 0, 48, 48); g.globalCompositeOperation = 'destination-in'; g.drawImage(c, 0, 0); });
    $$('[data-st]', host).forEach((b) => (b.onclick = () => { setSetting('quickfx_style', b.dataset.st); draw(); }));
    $$('[data-sim]', host).forEach((b) => (b.onclick = () => { const st = SIM_STARTERS[b.dataset.sim]; addSimStarter(b.dataset.sim); toast(`${st.label} added (${st.kind === 'gas' ? 'gas' : 'liquid'} simulation, fast preview). Tweak it in the Inspector; bake it from the Bake panel.`); }));
    let asNew = false; const a = $('[data-a=new]', host); if (a) a.onclick = () => { asNew = true; a.textContent = 'The next click adds a new effect.'; };
    $$('[data-fx]', host).forEach((b) => (b.onclick = () => { const n = addQuickFX(b.dataset.fx, style(), { replace: !asNew }); toast(`${QUICKFX[b.dataset.fx].label} (${style() === 'pixel' ? 'Pixel' : 'Hi-bit'}) ${asNew || !n ? 'added' : 'ready'}. Tweak it in the Quick FX panel.`); }));
    for (const [k, f] of Object.entries(QUICKFX)) {
      const sp = (f[st] || f.pixel).sprite;
      // the sprite at its fullest frame, tinted with the effect's colours
      thumb(sp, 48, Math.floor((spriteInfo(sp)?.hframes || 1) / 2)).then((c) => { const t = $(`[data-th="${k}"]`, host); if (!t) return; const g = t.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0); g.globalCompositeOperation = 'multiply'; const gr = g.createLinearGradient(0, 0, 0, 48); f.colors.slice(0, 3).forEach((col, i) => gr.addColorStop(i / 2, col)); g.fillStyle = gr; g.fillRect(0, 0, 48, 48); g.globalCompositeOperation = 'destination-in'; g.drawImage(c, 0, 0); });
    }
  };
  bus.on('sel', draw); bus.on('project-loaded', draw); bus.on('kits', (k) => { if (k === 'effects') draw(); });
  draw(); return { onShow: draw };
}

export function createQuickFXPanel(el) {
  const host = h('<div class="qfx" data-doc="quickfx"></div>'); el.appendChild(host);
  let busy = false;
  const draw = () => {
    if (busy) return; host.innerHTML = '';
    const n = current();
    if (!n) { host.appendChild(h(`<div class="empty-note">Pick an effect in the gallery, or select any particle system, to tweak it here.</div>`)); return; }
    const p = n.props; const ids = [n.id]; const q = p.quickfx;
    host.appendChild(h(`<div class="qfx-head"><b>${esc(n.name)}</b><span class="muted">${q ? `${esc(QUICKFX[q.preset]?.label || q.preset)} · ${q.style === 'pixel' ? 'Pixel' : 'Hi-bit'}` : 'Particles'}</span><button class="icon" data-a="replay" data-tip="Play the effect again from the start (one-shot effects fire once).">${icon('rotate-ccw')}</button></div>`));
    $('[data-a=replay]', host).onclick = () => restartParticles(n.id);
    // the look
    const look = h('<div></div>');
    for (const f of [{ k: 'process.color_ramp', label: 'Colours', type: 'ramp', tip: 'Colour and transparency over each particle\'s life. White and grey sprite pixels take these colours.' }]) { const r = fieldRow(ids, f); if (r) look.appendChild(r); }
    host.appendChild(section('Colours', look, { doc: 'quickfx' }));
    // the few numbers that matter
    const b = h('<div></div>');
    const F = (k, label, type, o = {}) => ({ k, label, type, ...o });
    const fields = [F('amount', 'Particle count', 'int', { min: 1, max: 5000, tip: 'How many particles are alive at once (Godot: Amount).' }), F('lifetime', 'Lifetime (s)', 'float', { min: 0.05, step: 0.05, tip: 'How long each particle lives.' })];
    for (const f of fields) { const r = fieldRow(ids, f); if (r) b.appendChild(r); }
    const custom = (k, label, tip, o = {}) => {
      const row = h(`<div class="prop"><label data-tip="${esc(tip)}">${esc(label)}</label><div class="fv"><input value="${+(+quickGet(p, k)).toFixed(3)}"></div><span></span></div>`);
      numField($('input', row), { step: o.step ?? 0.05, min: o.min ?? -Infinity, max: o.max ?? Infinity, decimals: 3, onStart: () => checkpoint(), onChange: (v) => { quickSet(node(n.id).props, k, v); markDirty('doc-soft'); }, onEnd: () => markDirty() });
      b.appendChild(row);
    };
    custom('speed', 'Speed (m/s)', 'How fast particles leave (sets Initial Velocity min and max together).', { min: 0 });
    custom('gravity', 'Gravity', 'Downward pull (negative) or upward lift (positive), in m/s².', { step: 0.1 });
    for (const f of [F('process.spread', 'Spread (°)', 'float', { min: 0, max: 180, step: 1, tip: '0 = a straight jet, 180 = every direction.' })]) b.appendChild(fieldRow(ids, f));
    custom('scale', 'Scale', 'Size multiplier of every particle (Scale min and max together).', { min: 0 });
    for (const f of [F('process.emission_shape', 'Emission shape', 'select', { options: [['point', 'Point'], ['sphere', 'Sphere'], ['sphere_surface', 'Sphere surface'], ['box', 'Box'], ['ring', 'Ring']] }),
      F('process.emission_sphere_radius', 'Radius', 'float', { min: 0, step: 0.05, show: (pp) => /sphere/.test(pp.process.emission_shape) }),
      F('process.emission_box_extents', 'Half size', 'vec3', { show: (pp) => pp.process.emission_shape === 'box' }),
      F('process.emission_ring_radius', 'Ring radius', 'float', { min: 0, step: 0.05, show: (pp) => pp.process.emission_shape === 'ring' }),
      F('one_shot', 'One shot', 'bool', { tip: 'Fire once, then stop (explosions, hits). Godot: One Shot.' }), F('explosiveness', 'Explosiveness', 'float', { min: 0, max: 1, step: 0.05, tip: '0 = a steady stream, 1 = all particles at once.' }),
      F('material.blend', 'Blend', 'select', { options: [['add', 'Add (glow)'], ['mix', 'Mix (solid pixels, smoke)']] })]) { const r = fieldRow(ids, f); if (r) b.appendChild(r); }
    // pixel snap & billboard
    const snapOn = (p.material.pixel_snap || 0) > 0;
    const ps = h(`<div class="prop"><label data-tip="Snap particles to a grid of pixels so pixel art stays crisp (Godot: a small .gdshader).">Pixel snap</label><div class="fv row"><label><input type="checkbox" ${snapOn ? 'checked' : ''}>On</label><input class="ppu" value="${p.material.pixel_snap || p.quickfx?.ppu || PPU}" ${snapOn ? '' : 'disabled'} data-tip="Pixels per metre"><span class="muted">px/m</span></div><span></span></div>`);
    $('input[type=checkbox]', ps).onchange = (e) => { checkpoint(); const P2 = node(n.id).props; P2.material.pixel_snap = e.target.checked ? +$('.ppu', ps).value || PPU : 0; markDirty(); draw(); };
    numField($('.ppu', ps), { step: 1, min: 1, max: 512, decimals: 0, onStart: () => checkpoint(), onChange: (v) => { const P2 = node(n.id).props; P2.material.pixel_snap = Math.round(v); P2.quickfx && (P2.quickfx.ppu = Math.round(v)); if (/^(px|sprite):/.test(P2.material.texture)) P2.draw.size = pixelSize(P2.material.texture, P2.quickfx?.px_scale || 1, Math.round(v)); markDirty('doc-soft'); }, onEnd: () => markDirty() });
    b.appendChild(ps);
    const bb = h(`<div class="prop"><label data-tip="Face the camera (billboard), stretch along the direction of travel, or lie flat.">Billboard</label><div class="fv"><select><option value="face">Face the camera</option><option value="align">Point where it flies</option><option value="flat">Flat (no billboard)</option></select></div><span></span></div>`);
    const bsel = $('select', bb); bsel.value = p.material.billboard === 'disabled' ? 'flat' : p.process.particle_flag_align_y ? 'align' : 'face';
    bsel.onchange = () => { checkpoint(); const P2 = node(n.id).props; P2.material.billboard = bsel.value === 'flat' ? 'disabled' : 'enabled'; P2.process.particle_flag_align_y = bsel.value === 'align'; markDirty(); };
    b.appendChild(bb);
    host.appendChild(section('Settings', b, { doc: 'quickfx' }));
    // sprite
    host.appendChild(section('Sprite', spriteSection(n), { doc: 'quickfx' }));
    // export
    const ex = h(`<div><div class="row wrap"><button class="primary" data-a="g3">${icon('box')}Export to Godot (3D)…</button><button data-a="g2">${icon('square')}Godot 2D…</button></div><div class="muted" style="margin-top:4px;font-size:.9em">A ready .tscn with a ${'GPUParticles3D'} (or GPUParticles2D), its ParticleProcessMaterial .tres, the sprite PNG${snapOn ? ' and a pixel-snap .gdshader' : ''}.</div></div>`);
    $('[data-a=g3]', ex).onclick = () => exportFX(n.id, '3d'); $('[data-a=g2]', ex).onclick = () => exportFX(n.id, '2d');
    host.appendChild(section('Export', ex, { doc: 'quickfx' }));
  };
  bus.on('sel', draw); bus.on('doc', () => { if (!typingIn(host)) draw(); }); bus.on('sprites', () => { if (!typingIn(host)) draw(); });
  draw(); return { onShow: draw };
}

function spriteSection(n) {
  const p = n.props; const cur = p.material.texture;
  const mine = Object.entries(projectSprites()).map(([id, s]) => ['sprite:' + id, s.name]);
  const groups = [['Pixel art', PIXEL_LIST], ['Mine', mine], ['Smooth', SOFT_LIST]];
  const box = h(`<div class="fx-sprites">${groups.filter(([, l]) => l.length).map(([g, l]) => `<div class="lbl">${g}</div><div class="fx-sp">${l.map(([k, label]) => `<button class="${k === cur ? 'on' : ''}" data-sp="${esc(k)}" data-tip="${esc(label)}${spriteInfo(k)?.hframes > 1 ? ` · ${spriteInfo(k).hframes} frames` : ''}"><canvas width="32" height="32" data-thumb="${esc(k)}"></canvas></button>`).join('')}</div>`).join('')}
    <div class="row wrap" style="margin-top:6px"><button data-a="upload" data-tip="Your own PNG: one sprite, or a sprite sheet (frames in a grid).">${icon('upload')}Upload PNG…</button><button data-a="draw" data-tip="Paint this sprite pixel by pixel in the sprite editor (a copy if it is built in). The particles update as you paint.">${icon('brush')}Draw / edit</button><button data-a="new" data-tip="Start a new sprite in the sprite editor.">${icon('plus')}New</button>${cur?.startsWith('sprite:') ? `<button class="icon" data-a="del" data-tip="Remove this sprite from the project.">${icon('trash-2')}</button>` : ''}</div></div>`);
  $$('[data-thumb]', box).forEach((c) => thumb(c.dataset.thumb, 32).then((t) => { const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(t, 0, 0); }));
  $$('[data-sp]', box).forEach((b) => (b.onclick = () => { checkpoint(); setSprite(node(n.id).props, b.dataset.sp); markDirty(); restartParticles(n.id); }));
  $('[data-a=upload]', box).onclick = () => uploadSprite(n.id);
  $('[data-a=draw]', box).onclick = async () => { await editSprite({ key: /^(px|sprite):/.test(cur) ? cur : null, node: n.id, size: 16 }); showSpriteEditor(); };
  $('[data-a=new]', box).onclick = async () => { await editSprite({ size: 16, node: n.id }); showSpriteEditor(); };
  const del = $('[data-a=del]', box); if (del) del.onclick = () => { checkpoint(); const id = cur.slice(7); for (const x of Object.values(P.doc.scene.nodes)) if (x.props?.material?.texture === cur) setSprite(x.props, 'px:pixel'); deleteSprite(id); markDirty(); };
  return box;
}
function showSpriteEditor() { bus.emit('show-panel', 'sprites'); }

// a PNG (or sprite sheet) from disk becomes a project sprite
export async function uploadSprite(nodeId) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/gif,image/webp';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return; const bmp = await createImageBitmap(f);
    const guess = bmp.width % bmp.height === 0 ? bmp.width / bmp.height : 1;
    const r = await ask('Add sprite', [{ key: 'name', label: 'Name', value: f.name.replace(/\.\w+$/, '') }, { key: 'h', label: 'Columns (frames across)', type: 'number', value: guess, min: 1 }, { key: 'v', label: 'Rows (frames down)', type: 'number', value: 1, min: 1 }],
      { expl: `${bmp.width}×${bmp.height} px. A sprite sheet's frames play over each particle's life (left to right, then down).`, ok: 'Add' });
    if (!r) return; const hf = Math.max(1, Math.round(r.h) || 1), vf = Math.max(1, Math.round(r.v) || 1);
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    const key = await saveSprite({ name: r.name || 'sprite', w: bmp.width, h: bmp.height, hframes: hf, vframes: vf, rgba: g.getImageData(0, 0, bmp.width, bmp.height).data });
    const n = node(nodeId); if (n) { checkpoint(); setSprite(n.props, key); markDirty(); restartParticles(n.id); }
    if (bmp.width / hf > 128) toast('A large sprite: it is shown smooth (linear filtering), not as pixel art.');
  };
  inp.click();
}

export async function exportFX(id, mode) {
  let ppu = node(id)?.props.material?.pixel_snap || node(id)?.props.quickfx?.ppu || PPU;
  if (mode === '2d') { const r = await ask('Export to Godot 2D', [{ key: 'ppu', label: 'Pixels per metre', type: 'number', value: ppu, min: 1, help: 'Diffuser works in metres, 2D Godot in pixels. 32 suits 16×16 tile games; 64 or more for hi-res.' }], { ok: 'Export' }); if (!r) return; ppu = r.ppu || PPU; }
  try {
    const { exportQuickFX } = await import('./export/quickfx.js');
    const res = await exportQuickFX(id, { mode, ppu }); if (!res) return;
    const t = toast(`Godot ${mode === '2d' ? '2D' : '3D'} effect exported: ${res.files} files.${bridge.native ? ' <a data-a="show">Show in folder</a>' : ''}`);
    const a = t?.querySelector?.('[data-a=show]'); if (a) a.onclick = () => bridge.showInFolder(res.dir + '/' + res.main);
    return res;
  } catch (e) { toast('Export failed: ' + esc(e.message || e), 'error'); }
}
void choose;
