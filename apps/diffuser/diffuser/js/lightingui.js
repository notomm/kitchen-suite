// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Lighting panel (0.13): every light of the scene in one list, light rigs, and global illumination
// (how bounce light is made in Godot and Unreal). Part of the World workspace with World, Render and Bake.
import { $, $$, h, esc, icon, menu, toast, numField, section, choose } from './ui.js';
import { bus, S } from './state.js';
import { P, nodes, node, addNode, checkpoint, markDirty, deleteNodes, NODE_TYPES } from './doc.js';
import { showPanel } from './panels.js';
import { select, currentLightmap } from './viewport.js';

const LIGHTS = ['DirectionalLight3D', 'OmniLight3D', 'SpotLight3D', 'AreaLight3D'];
export const GI_MODES = {
  none: { label: 'None', tip: 'Only direct light and the ambient light. Fastest.', godot: 'No GI node.', unreal: 'Lumen off (no dynamic global illumination).' },
  lightmap: { label: 'Baked light map', tip: 'Bounce light computed once and stored in textures: the best quality for scenes that don\'t move.', godot: '', unreal: 'Static lighting: lights set to Static; press Build › Build Lighting in Unreal.' },
  voxelgi: { label: 'VoxelGI (Godot)', tip: 'Godot bakes the scene into a grid of voxels once; lights can still move. Good for rooms and small levels.', godot: 'A VoxelGI node around the scene: select it and press Bake in Godot.', unreal: 'Lumen (Unreal\'s dynamic GI): no voxel bake to carry over.' },
  sdfgi: { label: 'SDFGI (Godot)', tip: 'Godot computes bounce light for big open worlds in real time (Forward+ only). No baking.', godot: 'Environment › SDFGI.', unreal: 'Lumen (Unreal\'s dynamic GI).' },
};
export const GI_DEFAULTS = { mode: 'none', lightmap_engine: 'diffuser', voxel_subdiv: 128, sdfgi_cascades: 4, sdfgi_min_cell: 0.2, sdfgi_occlusion: false, energy: 1 };
export const giSettings = (w = P.doc.world) => ({ ...GI_DEFAULTS, ...(w.gi || {}) });

// the scene's size, for VoxelGI's extents: meshes' positions and scales (rough, generous)
export function sceneBounds() {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const n of Object.values(nodes())) {
    if (!['MeshInstance3D', 'Instance', 'FluidDomain3D', 'GasVolume3D'].includes(n.type) || n.visible === false) continue;
    const r = Math.max(...(n.scl || [1, 1, 1]).map(Math.abs)) * (n.type === 'Instance' ? 2 : 1);
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], (n.pos?.[i] || 0) - r); max[i] = Math.max(max[i], (n.pos?.[i] || 0) + r); }
  }
  if (!isFinite(min[0])) return { center: [0, 1, 0], size: [10, 10, 10] };
  return { center: min.map((v, i) => (v + max[i]) / 2), size: min.map((v, i) => Math.max(2, (max[i] - v) * 1.15)) };
}

// light rigs: a few lights (and, when the world has no HDRI, a matching sky and ambient light), one undo step
const RIGS = {
  daylight: { label: 'Daylight', icon: 'sun', tip: 'A warm sun high up and a blue sky.', lights: [['DirectionalLight3D', 'Sun', [-50, -35, 0], [0, 6, 0], { color: '#fff3e0', energy: 1.2, shadow: true }]], world: { background: 'sky', sky_top: '#4f7fc4', sky_horizon: '#c7d8ea', ambient: '#bcd2f0', ambient_energy: 0.45 } },
  sunset: { label: 'Sunset', icon: 'sun', tip: 'A low orange sun and a warm sky.', lights: [['DirectionalLight3D', 'Low sun', [-8, -70, 0], [0, 3, 0], { color: '#ffb070', energy: 1.1, shadow: true }]], world: { background: 'sky', sky_top: '#3b4a7a', sky_horizon: '#f29a5c', ambient: '#e0a07a', ambient_energy: 0.3 } },
  night: { label: 'Night', icon: 'star', tip: 'A dim blue moon and a dark sky.', lights: [['DirectionalLight3D', 'Moon', [-40, 30, 0], [0, 6, 0], { color: '#9fb4ff', energy: 0.25, shadow: true }]], world: { background: 'sky', sky_top: '#05070f', sky_horizon: '#1a2238', ambient: '#3a4a7a', ambient_energy: 0.12 } },
  studio: { label: 'Studio (three-point)', icon: 'lightbulb', tip: 'Key, fill and rim lights around the scene\'s centre, like a photo studio.', lights: [
    // about half the old strengths: lit white surfaces stay under the glow threshold (frosted glass no longer
    // reads as emissive, rough materials don't glint into the bloom); the key/fill/rim balance is the same
    ['SpotLight3D', 'Key light', [-35, 40, 0], [3, 4, 3.5], { color: '#fff4e8', energy: 3, range: 14, angle: 40 }],
    ['OmniLight3D', 'Fill light', [0, 0, 0], [-4, 2.5, 2.5], { color: '#dfe8ff', energy: 0.7, range: 12 }],
    ['SpotLight3D', 'Rim light', [-30, 160, 0], [0, 4, -4.5], { color: '#ffffff', energy: 2.4, range: 14, angle: 35 }]], world: null },
};
// applying a rig to a scene that already has lights asks whether it replaces them or goes on top
// (it used to stack silently, so a second rig doubled the light)
async function applyRig(key) {
  const R = RIGS[key]; const lights = Object.values(nodes()).filter((n) => LIGHTS.includes(n.type));
  if (!lights.length) return addRig(key);
  const how = await choose(`Apply the ${R.label} rig`, `<p>This scene already has ${lights.length} light${lights.length > 1 ? 's' : ''}. Replace them with the rig, or add the rig on top of them?</p><p class="muted">Replacing deletes the current lights (and rig groups left empty). Both are one undo step.</p>`,
    [['cancel', 'Cancel'], ['add', 'Add on top'], ['replace', 'Override', true]]);
  if (how === 'add') addRig(key); else if (how === 'replace') addRig(key, lights.map((n) => n.id));
}
function addRig(key, replace = null) {
  const R = RIGS[key]; checkpoint();
  if (replace?.length) {
    const parents = new Set(replace.map((id) => node(id)?.parent).filter(Boolean)); deleteNodes(replace);
    // rig groups ("… rig") that held only those lights go too
    const empty = [...parents].filter((id) => { const n = node(id); return n && n.id !== P.doc.scene.root && n.type === 'Node3D' && / rig$/.test(n.name) && !n.children.length; });
    if (empty.length) deleteNodes(empty);
  }
  const c = sceneBounds().center; const group = addNode('Node3D', { name: `${R.label} rig`, pos: [0, 0, 0] });
  const ids = R.lights.map(([type, name, rot, pos, props]) => addNode(type, { parent: group.id, name, rot, pos: key === 'studio' ? pos.map((v, i) => v + (i === 1 ? 0 : c[i])) : pos, props: { ...NODEFAULT(type), ...props } }).id);
  const W = P.doc.world; let sky = false;
  if (R.world && W.background !== 'hdri') { Object.assign(W, R.world); sky = true; }
  markDirty(); select(ids);
  toast(`${R.label}: ${ids.length} light(s)${replace?.length ? ` replacing ${replace.length}` : ''}${sky ? ', sky and ambient light set' : ''}. Undo with Ctrl+Z.`);
}
const NODEFAULT = (type) => ({ DirectionalLight3D: { color: '#ffffff', energy: 1, shadow: false }, OmniLight3D: { color: '#ffffff', energy: 1, range: 5 }, SpotLight3D: { color: '#ffffff', energy: 1, range: 5, angle: 45 }, AreaLight3D: { color: '#ffffff', energy: 1, width: 1, height: 1 } }[type]);

export function createLighting(el) {
  const host = h('<div class="pane-scroll" data-doc="lighting"></div>'); el.appendChild(host);
  const draw = () => {
    const ae = document.activeElement; if (host.contains(ae) && ae.matches('input:not([type]), input[type=text], textarea')) return;
    host.innerHTML = '';
    const lights = Object.values(nodes()).filter((n) => LIGHTS.includes(n.type));
    // ---------- the lights ----------
    const lb = h(`<div>${lights.length ? '' : '<div class="muted" style="font-size:.9em;padding:2px 0 6px">No lights yet: the scene is lit by the World\'s ambient light only.</div>'}<div data-rows></div>
      <div class="row" style="gap:6px;margin-top:6px"><button data-a="add" class="grow" style="justify-content:center">${icon('plus')}Add a light</button><button data-a="rig" class="grow" style="justify-content:center">${icon('sun')}Light rig</button></div></div>`);
    const rows = $('[data-rows]', lb);
    for (const n of lights) {
      const p = n.props; const on = S.sel.includes(n.id);
      const r = h(`<div class="row ${on ? 'sel' : ''}" style="gap:5px;padding:3px 2px;border-radius:4px;${on ? 'background:var(--sel-bg,rgba(80,140,255,.18))' : ''}">
        <button class="icon" data-a="vis" data-tip="Show or hide this light.">${icon(n.visible === false ? 'eye-off' : 'eye')}</button>
        <span data-a="pick" class="grow" style="min-width:0;overflow:hidden;text-overflow:ellipsis;cursor:pointer" data-tip="${esc(NODE_TYPES[n.type].tip)} Click to select it.">${icon(NODE_TYPES[n.type].icon)} ${esc(n.name)}</span>
        <input type="color" value="${esc(p.color || '#ffffff')}" style="width:28px" data-tip="Colour">
        <input data-a="energy" value="${p.energy ?? 1}" style="width:46px" data-tip="Energy (Godot's light_energy)">
        ${n.type === 'DirectionalLight3D' ? `<label data-tip="Casts shadows."><input type="checkbox" data-a="shadow" ${p.shadow ? 'checked' : ''}>${icon('box')}</label>` : '<span style="width:30px"></span>'}</div>`);
      $('[data-a=pick]', r).onclick = (e) => select([n.id], e.shiftKey || e.ctrlKey);
      $('[data-a=vis]', r).onclick = () => { checkpoint(); n.visible = n.visible === false; markDirty(); };
      let started = false; const ci = $('input[type=color]', r);
      ci.oninput = () => { if (!started) { checkpoint(); started = true; } p.color = ci.value; markDirty('doc-soft'); }; ci.onchange = () => { started = false; markDirty(); };
      numField($('[data-a=energy]', r), { step: 0.05, min: 0, max: 1000, decimals: 2, onStart: () => checkpoint(), onChange: (v) => { p.energy = v; markDirty('doc-soft'); }, onEnd: () => markDirty() });
      const sh = $('[data-a=shadow]', r); if (sh) sh.onchange = () => { checkpoint(); p.shadow = sh.checked; markDirty(); };
      rows.appendChild(r);
    }
    $('[data-a=add]', lb).onclick = (ev) => menu(ev, LIGHTS.map((t) => [NODE_TYPES[t].label + ' · ' + NODE_TYPES[t].tip.split(':')[0].replace(/\.$/, ''), () => { checkpoint(); const c = sceneBounds().center; const n = addNode(t, { pos: t === 'DirectionalLight3D' ? [0, 6, 0] : [c[0] + 2, c[1] + 3, c[2] + 2], rot: t === 'OmniLight3D' ? [0, 0, 0] : [-55, 30, 0] }); markDirty(); select([n.id]); }, '', false, false, NODE_TYPES[t].icon]), { below: ev.currentTarget });
    $('[data-a=rig]', lb).onclick = (ev) => menu(ev, Object.entries(RIGS).map(([k, R]) => [`${R.label} · ${R.tip}`, () => applyRig(k), '', false, false, R.icon]), { below: ev.currentTarget });
    host.appendChild(section('Lights', lb, { doc: 'lighting' }));

    // ---------- global illumination ----------
    const G = giSettings(); const M = GI_MODES[G.mode] || GI_MODES.none; const set = (k, v) => { checkpoint(); P.doc.world.gi = { ...giSettings(), [k]: v }; markDirty(); };
    const lm = currentLightmap(); const b = sceneBounds();
    let fields = '';
    if (G.mode === 'lightmap') fields = `<div class="prop"><label data-tip="Diffuser's light map: baked here (Bake panel), carried to every export. Godot's LightmapGI: Godot bakes its own (meshes need UV2: Diffuser's primitives get it; imported models need Light Baking › Static Lightmaps in their import settings).">Baked by</label><div class="seg"><button data-lme="diffuser" class="${G.lightmap_engine !== 'godot' ? 'on' : ''}">Diffuser</button><button data-lme="godot" class="${G.lightmap_engine === 'godot' ? 'on' : ''}">Godot (LightmapGI)</button></div><span></span></div>
      <div class="muted" style="font-size:.9em">${G.lightmap_engine === 'godot' ? 'Godot export: a LightmapGI node; select it and press Bake Lightmaps in Godot.' : lm ? `${icon('check')} A light map is baked (${lm.size || ''}${lm.size ? ' px' : ''}). It shows in Rendered shading with the Baked lighting engine.` : `No light map yet: <a data-a="bake">bake one in the Bake panel</a>.`}</div>`;
    else if (G.mode === 'voxelgi') fields = `<div class="prop"><label data-tip="Voxels along the longest side: more is sharper and slower to bake (Godot's Subdiv).">Subdivision</label><select data-g="voxel_subdiv">${[64, 128, 256, 512].map((v) => `<option ${+G.voxel_subdiv === v ? 'selected' : ''}>${v}</option>`).join('')}</select><span></span></div>
      <div class="muted" style="font-size:.9em">Around the scene: ${b.size.map((v) => v.toFixed(1)).join(' × ')} m.</div>`;
    else if (G.mode === 'sdfgi') fields = `<div class="prop"><label data-tip="Rings of detail around the camera: more reach further (Godot's Cascades).">Cascades</label><input data-n="sdfgi_cascades" value="${G.sdfgi_cascades}"><span></span></div>
      <div class="prop"><label data-tip="The smallest detail in metres, near the camera (Godot's Min Cell Size).">Min cell size</label><input data-n="sdfgi_min_cell" value="${G.sdfgi_min_cell}"><span></span></div>
      <div class="prop"><label data-tip="Stops light leaking through thin walls; a little slower.">Occlusion</label><label><input type="checkbox" data-c="sdfgi_occlusion" ${G.sdfgi_occlusion ? 'checked' : ''}>On</label><span></span></div>`;
    const gi = h(`<div><div class="prop"><label data-tip="How bounce light (light reflected off surfaces) is made in the game engine.">Mode</label><select data-g="mode">${Object.entries(GI_MODES).map(([k, x]) => `<option value="${k}" ${G.mode === k ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><span></span></div>
      <div class="muted" style="font-size:.9em;margin-bottom:4px">${esc(M.tip)}</div>${fields}
      ${G.mode !== 'none' ? `<div class="prop"><label data-tip="How strong the bounce light is.">Energy</label><input data-n="energy" value="${G.energy}"><span></span></div>` : ''}
      <table class="plan" style="margin-top:6px;font-size:.9em"><tr><td><b>Godot</b></td><td>${esc(G.mode === 'lightmap' ? (G.lightmap_engine === 'godot' ? 'A LightmapGI node: Bake Lightmaps in Godot.' : 'Diffuser\'s light map on UV2, by a small script and shader.') : M.godot)}</td></tr>
      <tr><td><b>Unreal</b></td><td>${esc(M.unreal)}</td></tr><tr><td><b>Blender</b></td><td>Cycles computes bounce light by itself; for EEVEE add an Irradiance Volume (the export doesn't make one).</td></tr><tr><td><b>Diffuser</b></td><td>Bounce light shows in Rendered shading (path tracer, LuxCoreRender) and with Baked lighting. Material shading has none, like Godot without GI.</td></tr></table></div>`);
    $$('select[data-g]', gi).forEach((s2) => (s2.onchange = () => set(s2.dataset.g, s2.dataset.g === 'voxel_subdiv' ? +s2.value : s2.value)));
    $$('[data-lme]', gi).forEach((b2) => (b2.onclick = () => set('lightmap_engine', b2.dataset.lme)));
    $$('[data-c]', gi).forEach((c2) => (c2.onchange = () => set(c2.dataset.c, c2.checked)));
    $$('input[data-n]', gi).forEach((inp) => { const k = inp.dataset.n; numField(inp, { step: k === 'sdfgi_cascades' ? 1 : 0.05, min: k === 'sdfgi_cascades' ? 1 : 0.01, max: k === 'sdfgi_cascades' ? 8 : 16, decimals: k === 'sdfgi_cascades' ? 0 : 2, onStart: () => checkpoint(), onChange: (v) => { P.doc.world.gi = { ...giSettings(), [k]: v }; }, onEnd: () => markDirty() }); });
    const bk = $('[data-a=bake]', gi); if (bk) bk.onclick = () => showPanel('bake');
    host.appendChild(section('Global illumination', gi, { doc: 'lighting-gi' }));
  };
  bus.on('project-loaded', draw); bus.on('doc', draw); bus.on('sel', draw); bus.on('bake', draw);
  draw();
  return { onShow: draw };
}

