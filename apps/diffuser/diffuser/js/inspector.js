// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Inspector: the properties of the selected node (Godot's Inspector) or of the
// selected animation keys. Key icons next to properties insert keys, like Godot.
import * as THREE from 'three';
import { materialEditor } from './matui.js';
import { materialUsers, unlink, updateLibraryMaterial } from './pbr.js';
import { $, $$, h, esc, icon, section, numField, toast, menu, ask, confirmBox, fmtSig, typingIn, T } from './ui.js';
import { bridge } from './bridge.js';
import { bus, S, SET } from './state.js';
import { P, node, NODE_TYPES, MESHES, TARGETS, checkpoint, markDirty, currentAnim, assetUsers, defaultParticleGraph, setRendered } from './doc.js';
import { MODULES, MODULE_ORDER, activeModules, moduleName, exportNote } from './graph.js';
import { fieldRow } from './fields.js';
import { scatterSections } from './scatterui.js';
import { FUR_DEFAULTS, FUR_FIELDS, FUR_LOOKS } from './fur.js';
import { GAS_SECTIONS, GAS_PRESET_LIST, defaultGasProps } from './gas.js';
import { gasStatus, bakeGas, clearBake, liquidStatus, bakeLiquid, stopLiquidBake } from './bake.js';
import { LIQUID_SECTIONS, LIQUID_PRESET_LIST, LIQUID_PRESETS, liquidCharacter } from './liquid.js';
import { textRows, booleanBody } from './shapesui.js';
import { inflateBody, inflateOn } from './inflate.js';
import { bakeSettings, isCollider, viewCamera, pilotCamera, piloting } from './viewport.js';
import { defaultParticleProps, PRESET_LIST } from './particles.js';
import { PRESETS as WHISK_PRESETS, presetDefaults, CODE_TEMPLATE, defaultGraph as defaultShaderGraph, FX, shaderCode } from './whisk/fx.js';
import { translate as gdToUnreal } from './export/gd2hlsl.js';
import { TEX } from './whisk/textures.js';
import { PROPS, TRACK_TYPES, EASES, INTERP, ease, keyDisplayValue, keyStoreValue, valueKind, trackLabel, sortKeys, getRest, godotPath, clipNames } from './anim.js';
import { PL, reevaluate } from './player.js';
import { setProp, insertKey, trackOf, keyAtPlayhead, warnAnimated } from './edit.js';
import { sceneStats } from './viewport.js';
import { CLOTH_FIELDS, HAIR_FIELDS, CLOTH_DEFAULTS, HAIR_DEFAULTS, softStatus } from './softbody.js';

let host, busy = false, ACT = {};
export function setInspectorActions(a) { ACT = a; }

export function createInspector(el) {
  host = h('<div class="pane-scroll" data-doc="inspector"></div>'); el.appendChild(host);
  const re = () => { if (!busy && !typingIn(host)) render(); };
  bus.on('shapes', () => { if (!host.contains(document.activeElement) || !document.activeElement.matches('input,textarea,select')) re(); });
  bus.on('sel', render); bus.on('doc', re); bus.on('anim', re); bus.on('keysel', render);
  bus.on('evaluated', () => { if (!busy && !typingIn(host)) refreshValues(); });
  render();
  return { onShow: render };
}

const shown = (n, prop) => { const ev = PL.ev.get(n.id); return ev && ev[prop] !== undefined ? ev[prop] : getRest(n, prop); };
function keyBtn(n, prop) {
  const tr = trackOf(n.id, prop); const at = keyAtPlayhead(tr);
  const b = h(`<button class="keybtn ${tr ? 'has' : ''} ${at ? 'atkey' : ''}" data-tip="${at ? 'Update the key at the playhead' : 'Insert a key at the playhead'} for ${esc(PROPS[prop]?.label || prop)}${tr ? '' : ' (creates a track)'}." data-sc="I" data-doc="keys">${icon('key-round')}</button>`);
  b.onclick = () => { checkpoint(); insertKey(n.id, prop); markDirty(); };
  return b;
}
// one gesture = one undo step; drags update live
function editor(ids, prop) {
  let animated = false;
  return {
    onStart: () => { busy = true; checkpoint(); animated = false; },
    onChange: (fn) => { for (const id of ids) if (setProp(id, prop, fn(node(id))) === 'animated') animated = true; markDirty('doc-soft'); },
    onEnd: () => { busy = false; markDirty(); if (animated) warnAnimated(prop); },
  };
}
function vecRow(ids, prop, { step = 0.05, decimals = 3 } = {}) {
  const n = node(ids[ids.length - 1]); const v = shown(n, prop);
  const row = h(`<div class="prop" data-prop="${prop}"><label data-tip="${esc(PROPS[prop].label)}${PROPS[prop].unit === '°' ? ' in degrees (Godot: rotation_degrees)' : ''}." data-doc="inspector-transform">${esc(PROPS[prop].label)}</label><div class="vec">${['X', 'Y', 'Z'].map((a, i) => `<span class="ax" data-ax="${a}"><input data-i="${i}" value="${+(+v[i]).toFixed(decimals)}"></span>`).join('')}</div></div>`);
  const ed = editor(ids, prop);
  $$('input', row).forEach((inp) => {
    const i = +inp.dataset.i;
    numField(inp, { step, decimals, onStart: ed.onStart, onEnd: ed.onEnd, onChange: (val) => ed.onChange((nn) => { const cur = shown(nn, prop).slice(); cur[i] = val; return cur; }) });
  });
  row.appendChild(keyBtn(n, prop));
  return row;
}
function floatRow(ids, prop, { step = 0.01, min = -Infinity, max = Infinity, decimals = 3, label } = {}) {
  const n = node(ids[ids.length - 1]); const d = PROPS[prop];
  const row = h(`<div class="prop" data-prop="${prop}"><label data-tip="${esc(label || d?.label)}${d?.godot ? ` (Godot: ${esc(d.godot)})` : ''}.">${esc(label || d.label)}</label><input value="${+(+shown(n, prop)).toFixed(decimals)}"></div>`);
  const ed = editor(ids, prop);
  numField($('input', row), { step, min: d?.min ?? min, max: d?.max ?? max, decimals, onStart: ed.onStart, onEnd: ed.onEnd, onChange: (v) => ed.onChange(() => v) });
  row.appendChild(PROPS[prop] ? keyBtn(n, prop) : h('<span></span>'));
  return row;
}
function colorRow(ids, prop) {
  const n = node(ids[ids.length - 1]);
  const row = h(`<div class="prop" data-prop="${prop}"><label data-tip="${esc(PROPS[prop].label)} (Godot: ${esc(PROPS[prop].godot)}).">${esc(PROPS[prop].label)}</label><div class="row"><input type="color" value="${shown(n, prop) || '#ffffff'}"><span class="muted">${esc(shown(n, prop))}</span></div></div>`);
  const ed = editor(ids, prop); const inp = $('input', row); let started = false;
  inp.oninput = () => { if (!started) { ed.onStart(); started = true; } ed.onChange(() => inp.value); inp.nextElementSibling.textContent = inp.value; };
  inp.onchange = () => { if (started) { started = false; ed.onEnd(); } };
  row.appendChild(keyBtn(n, prop));
  return row;
}
function boolRow(ids, prop, label) {
  const n = node(ids[ids.length - 1]);
  const row = h(`<div class="prop" data-prop="${prop}"><label>${esc(label || PROPS[prop].label)}</label><label><input type="checkbox" ${shown(n, prop) ? 'checked' : ''}>On</label></div>`);
  const ed = editor(ids, prop);
  $('input', row).onchange = (e) => { ed.onStart(); ed.onChange(() => e.target.checked); ed.onEnd(); };
  row.appendChild(keyBtn(n, prop));
  return row;
}
// plain (not animatable) props: mesh sizes, camera near/far…
function plainNum(ids, label, get, set, opts = {}) {
  const n = node(ids[ids.length - 1]);
  const row = h(`<div class="prop"><label data-tip="${esc(opts.tip || label)}">${esc(label)}</label><input value="${+(+get(n)).toFixed(opts.decimals ?? 3)}"><span></span></div>`);
  numField($('input', row), { step: opts.step ?? 0.05, min: opts.min ?? -Infinity, max: opts.max ?? Infinity, decimals: opts.decimals ?? 3,
    onStart: () => { busy = true; checkpoint(); }, onChange: (v) => { ids.forEach((id) => set(node(id), v)); markDirty('doc-soft'); }, onEnd: () => { busy = false; markDirty(); } });
  return row;
}
function plainVec(ids, label, get, set, opts = {}) {
  const n = node(ids[ids.length - 1]); const v = get(n);
  const row = h(`<div class="prop"><label>${esc(label)}</label><div class="vec" style="grid-template-columns:repeat(${v.length},1fr)">${v.map((x, i) => `<span class="ax" data-ax="${'XYZ'[i]}"><input data-i="${i}" value="${+(+x).toFixed(3)}"></span>`).join('')}</div><span></span></div>`);
  $$('input', row).forEach((inp) => numField(inp, { step: opts.step ?? 0.05, min: opts.min ?? 0.001, decimals: 3,
    onStart: () => { busy = true; checkpoint(); }, onChange: (val) => { ids.forEach((id) => { const c = get(node(id)).slice(); c[+inp.dataset.i] = val; set(node(id), c); }); markDirty('doc-soft'); }, onEnd: () => { busy = false; markDirty(); } }));
  return row;
}

function render() {
  if (!host) return;
  host.innerHTML = '';
  if (S.keySel.length) return renderKeys();
  const ids = S.sel.filter((id) => node(id));
  if (!ids.length) return renderScene();
  const n = node(ids[ids.length - 1]); const t = NODE_TYPES[n.type];
  const same = ids.every((id) => node(id).type === n.type);
  const head = h(`<div class="row" style="margin-bottom:8px"><span class="${t.cls}">${icon(n.type === 'MeshInstance3D' ? MESHES[n.props.mesh?.type]?.icon || 'box' : t.icon)}</span><input class="grow" value="${esc(n.name)}" data-tip="Node name. It is part of the node's path in Godot (Parent/Child)." data-doc="scene"><span class="tag" data-tip="${esc(t.tip)}">${esc(t.label)}</span></div>`);
  const nameInp = $('input', head);
  nameInp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') nameInp.blur(); };
  nameInp.onchange = () => { const v = nameInp.value.trim().replace(/[/:]/g, '_'); if (v && v !== n.name) { checkpoint(); n.name = v; markDirty(); } };
  host.appendChild(head);
  if (ids.length > 1) host.appendChild(h(`<div class="muted" style="margin:-4px 0 8px">${ids.length} nodes selected: changes apply to all of them.</div>`));
  if (n.id === P.doc.scene.root) { host.appendChild(h('<div class="muted">The scene root. Add nodes under it with <b>Add</b> (Shift+A); in Godot it becomes the root of the saved scene.</div>')); return; }

  const tr = h('<div></div>');
  tr.append(vecRow(ids, 'position', { step: 0.05 }), vecRow(ids, 'rotation', { step: 1, decimals: 2 }), vecRow(ids, 'scale', { step: 0.02 }));
  if (n.type !== 'Scatter3D') host.appendChild(section('Transform', tr, { doc: 'inspector-transform' }));   // what it grows stands on its surfaces, wherever the node is
  const vis = h('<div></div>'); vis.appendChild(boolRow(ids, 'visible'));
  if (n.id !== P.doc.scene.root) {
    const rr = h(`<div class="prop"><label data-tip="${esc(T('render.insp_tip'))}" data-doc="render-hidden">${esc(T('render.insp'))}</label><label><input type="checkbox" ${n.render !== false ? 'checked' : ''}>${esc(T('render.on'))}</label><span></span></div>`);
    $('input', rr).onchange = (e) => { checkpoint(); setRendered(ids, e.target.checked); markDirty(); }; vis.appendChild(rr);
  }
  host.appendChild(section('Visibility', vis, { doc: 'inspector', open: true }));
  if (!same) return;

  if (n.type === 'MeshInstance3D') {
    const m = n.props.mesh; const mb = h('<div></div>');
    const sel = h(`<div class="prop"><label data-tip="Which Godot primitive mesh this is.">Mesh</label><select>${Object.entries(MESHES).map(([k, v]) => `<option value="${k}" ${k === m.type ? 'selected' : ''}>${v.label} (${k})</option>`).join('')}</select><span></span></div>`);
    $('select', sel).onchange = (e) => { checkpoint(); ids.forEach((id) => { node(id).props.mesh = { type: e.target.value, ...JSON.parse(JSON.stringify(MESHES[e.target.value].params)) }; }); markDirty(); };
    mb.appendChild(sel);
    if (m.type === 'TextMesh') textRows(ids, mb, plainNum);
    else for (const [k, v] of Object.entries(MESHES[m.type].params)) {
      const label = k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
      if (Array.isArray(v)) mb.appendChild(plainVec(ids, label, (x) => x.props.mesh[k], (x, val) => (x.props.mesh[k] = val)));
      else { const seg = /segments|rings|subdivide/.test(k), sub = /subdivide/.test(k); mb.appendChild(plainNum(ids, label, (x) => x.props.mesh[k], (x, val) => (x.props.mesh[k] = seg ? Math.max(sub ? 0 : 3, Math.round(val)) : val), { step: seg ? 1 : 0.02, min: seg ? (sub ? 0 : 3) : 0.001, max: seg ? 256 : Infinity, decimals: seg ? 0 : 3 })); }
    }
    host.appendChild(section(m.type === 'TextMesh' ? 'Text' : 'Mesh', mb, { doc: m.type === 'TextMesh' ? 'text3d' : 'inspector-mesh' }));
    host.appendChild(section('Boolean', booleanBody(ids), { doc: 'booleans', open: !!n.props.booleans?.length || ids.length > 1 }));
    { const ib = inflateBody(ids); if (ib) host.appendChild(section(T('inflate.title'), ib, { doc: 'inflatables', open: inflateOn(n) })); }
    const mat = h('<div></div>');
    const linkId = n.props.material?.link; const L = linkId && P.doc.materials?.[linkId];
    if (L) { const users = materialUsers(linkId).length; const lr = h(`<div class="mat-link">${icon('link')}<span class="grow"><b>${esc(L.name)}</b><br><span class="muted">${users > 1 ? `Shared by ${users} nodes: changes reach them all` : 'From the material library'}</span></span><button data-a="unique" data-tip="Give this mesh its own copy, so changes stay here.">Make unique</button></div>`);
      $('[data-a=unique]', lr).onclick = () => { checkpoint(); ids.forEach((id) => unlink(id)); markDirty(); }; mat.appendChild(lr); }
    mat.append(colorRow(ids, 'material:albedo'), floatRow(ids, 'material:metallic', { step: 0.01 }), floatRow(ids, 'material:roughness', { step: 0.01 }), colorRow(ids, 'material:emission'), floatRow(ids, 'material:emission_energy', { step: 0.05 }));
    host.appendChild(section('Material (StandardMaterial3D)', mat, { doc: 'inspector-material' }));
    if (!n.props.material?.shader) {
      // textures, normal, height, AO, transparency, glass, coat, tiling (pbr.js); a linked material changes in the library
      const setM = (patch, soft, start) => { if (start) { checkpoint(); return; } if (!Object.keys(patch).length) { if (!soft) markDirty(); return; }
        const lk = node(ids[0]).props.material?.link; if (lk && ids.every((id) => node(id).props.material?.link === lk)) updateLibraryMaterial(lk, patch); else ids.forEach((id) => Object.assign(node(id).props.material, patch));
        markDirty(soft ? 'doc-soft' : 'doc'); };
      const setC = (patch, soft, start) => { if (!soft && !start && Object.keys(patch).length) checkpoint(); setM(patch, soft, start); };
      materialEditor(host, () => node(ids[0]).props.material, setC, { skip: ['albedo', 'metallic', 'roughness', 'emission', 'emission_energy'], open: { base: true, surface: true } });
    }
  }
  if (n.type === 'GPUParticles3D') renderParticles(ids, n);
  if (n.type === 'GasVolume3D') renderGas(ids, n);
  if (n.type === 'FluidDomain3D') renderLiquid(ids, n);
  if (n.type === 'FluidInflow3D' || n.type === 'FluidOutflow3D') renderFlow(ids, n);
  if (n.type === 'MeshInstance3D' || n.type === 'Instance') renderCollider(ids, n);
  if (n.type === 'MeshInstance3D' || n.type === 'Instance') { renderFur(ids, n); renderSoft(ids, n); }
  if (/^GPUParticles(Attractor|Collision)/.test(n.type)) {
    const b = h('<div></div>'); const att = n.type.includes('Attractor');
    if (att) { b.append(floatRow(ids, 'attractor:strength', { step: 0.05 }), floatRow(ids, 'attractor:attenuation', { step: 0.05 }), plainNum(ids, 'Directionality', (x) => x.props.directionality, (x, v) => (x.props.directionality = v), { step: 0.01, min: 0, max: 1, tip: '0 pulls towards the centre, 1 pushes along the node\'s -Z axis (like wind).' })); }
    if (n.props.radius !== undefined) b.appendChild(plainNum(ids, 'Radius', (x) => x.props.radius, (x, v) => (x.props.radius = v), { step: 0.05, min: 0.01 }));
    if (n.props.size) b.appendChild(plainVec(ids, 'Size', (x) => x.props.size, (x, v) => (x.props.size = v)));
    b.appendChild(h(`<div class="muted" style="font-size:.9em;margin-top:4px">${att ? 'Pulls particles whose Attractors module is on. Negative strength pushes.' : 'Particles whose Collision module is on bounce off this or vanish on it.'}</div>`));
    host.appendChild(section(att ? 'Attractor' : 'Collision', b, { doc: 'forces' }));
  }
  if (n.type === 'Scatter3D') scatterSections(ids, n, host, { fieldRow });
  if (n.type === 'Wind3D') {
    const b = h('<div></div>');
    for (const f of [
      { k: 'strength', label: 'Speed', type: 'float', min: 0, max: 60, step: 0.1, unit: 'm/s', tip: 'Wind speed along the arrow (the node\'s -Z): 3 a breeze, 8 a strong wind, 20 a storm. Rotate the node to aim it.' },
      { k: 'turbulence', label: 'Gusts', type: 'float', min: 0, max: 2, step: 0.05, tip: 'How unsteady it is: 0 a steady stream, 1 gusty.' },
      { k: 'shape', label: 'Blows', type: 'select', options: [['everywhere', 'Everywhere'], ['box', 'Inside a box']], tip: 'Everywhere in the scene, or only inside the box drawn around the node.' },
      { k: 'size', label: 'Box size', type: 'vec3', show: (p) => p.shape === 'box' }]) { const r = fieldRow(ids, f); if (r) b.appendChild(r); }
    b.appendChild(h('<div class="muted" style="font-size:.9em;margin-top:4px">Moves liquids, cloth, hair and fur (each has a Wind response or a wind of its own in the Inspector). Particles use attractors.</div>'));
    host.appendChild(section('Wind', b, { doc: 'soft-wind' }));
  }
  if (n.type === 'MeshInstance3D') renderShader(ids, n);
  if (n.type === 'Camera3D') {
    const c = h('<div></div>');
    c.append(floatRow(ids, 'camera:fov', { step: 0.5, decimals: 1 }), plainNum(ids, 'Near', (x) => x.props.near, (x, v) => (x.props.near = v), { step: 0.01, min: 0.001 }), plainNum(ids, 'Far', (x) => x.props.far, (x, v) => (x.props.far = v), { step: 10, min: 0.01 }));
    const cur = h(`<div class="prop"><label data-tip="The current camera is used by the camera view (Numpad 0) and, later, by video renders.">Current</label><label><input type="checkbox" ${n.props.current ? 'checked' : ''}>Use this camera</label><span></span></div>`);
    $('input', cur).onchange = (e) => { checkpoint(); for (const x of Object.values(P.doc.scene.nodes)) if (x.type === 'Camera3D') x.props.current = false; n.props.current = e.target.checked; markDirty(); };
    c.appendChild(cur);
    const v = h(`<div class="row" style="margin-top:6px;gap:6px"><button data-a="pilot" class="${piloting() ? 'on' : ''}" style="flex:1" data-tip="Goes to this camera's view and lets you fly it: orbit, pan and zoom move the camera itself (with Auto-key on they write keys). Press again to stop." data-sc="Shift+C" data-doc="viewport-nav">${icon('lock')}${piloting() ? 'Stop piloting' : 'Pilot camera'}</button><button data-a="look" style="flex:1" data-tip="See what this camera sees, without moving it. Press 0 to go back to your view." data-sc="Numpad 0">${icon('video')}Look through</button></div>`);
    $('[data-a=pilot]', v).onclick = () => pilotCamera(undefined, n.id); $('[data-a=look]', v).onclick = () => viewCamera(n.id); c.appendChild(v);
    const off = bus.on('vp-state', () => { const b = $('[data-a=pilot]', v); if (!v.isConnected) { off?.(); return; } b.classList.toggle('on', piloting()); b.lastChild.textContent = piloting() ? 'Stop piloting' : 'Pilot camera'; });
    host.appendChild(section('Camera', c, { doc: 'inspector-camera' }));
    const d = h('<div></div>');
    const dof = h(`<div class="prop"><label data-tip="Depth of field: things far from the focus distance get blurry, like a real lens. Shows when looking through this camera (Material and Rendered shading) and in renders.">Depth of field</label><label><input type="checkbox" ${n.props.dof ? 'checked' : ''}>On</label><span></span></div>`);
    $('input', dof).onchange = (e) => { checkpoint(); ids.forEach((id) => (node(id).props.dof = e.target.checked)); markDirty(); };
    d.append(dof, floatRow(ids, 'camera:focus_distance', { step: 0.05 }), plainNum(ids, 'f-stop', (x) => x.props.f_stop ?? 2.8, (x, v) => (x.props.f_stop = v), { step: 0.1, min: 0.3, max: 64, tip: 'Smaller numbers blur more (f/1.4 very blurry, f/16 almost sharp).' }));
    // focus on an object (follows it) or on a clicked point
    const others = Object.values(P.doc.scene.nodes).filter((x) => x.id !== P.doc.scene.root && x.id !== n.id && x.type !== 'Camera3D');
    const ft = h(`<div class="prop"><label data-tip="Keep this object in focus, wherever it or the camera moves (the focus distance then follows it).">Focus on</label><select><option value="">The focus distance</option>${others.map((x) => `<option value="${x.id}" ${n.props.focus_node === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><span></span></div>`);
    $('select', ft).onchange = (e) => { checkpoint(); ids.forEach((id) => (node(id).props.focus_node = e.target.value || null)); markDirty(); };
    const pk = h(`<button style="margin:2px 0 4px" data-tip="Click a point in the viewport: the focus distance becomes the distance from this camera to it.">${icon('crosshair')}Pick focus point</button>`);
    pk.onclick = () => import('./viewport.js').then((V) => V.pickFocusPoint((pt) => {
      if (!pt) { if (pt === null) toast('Nothing there to focus on.'); return; }
      const cw = V.viewportApi.cameraObjectOf(n.id); cw.updateMatrixWorld(); const c = new THREE.Vector3().setFromMatrixPosition(cw.matrixWorld); const fwd = new THREE.Vector3(0, 0, -1).transformDirection(cw.matrixWorld);
      const dist = Math.max(0.05, +pt.clone().sub(c).dot(fwd).toFixed(3)); checkpoint(); ids.forEach((id) => { const x = node(id); x.props.focus_distance = dist; x.props.focus_node = null; x.props.dof = true; }); markDirty(); toast(`Focus distance: ${dist} m.`);
    }));
    d.append(ft, pk,
      plainNum(ids, 'Near transition', (x) => x.props.dof_near_transition ?? 0, (x, v) => (x.props.dof_near_transition = v), { step: 0.05, min: 0, max: 1000, tip: 'Metres in front of the focus over which the blur fades in (0: as a real lens). Godot: Near Transition.' }),
      plainNum(ids, 'Far transition', (x) => x.props.dof_far_transition ?? 0, (x, v) => (x.props.dof_far_transition = v), { step: 0.05, min: 0, max: 1000, tip: 'Metres behind the focus over which the blur fades in (0: as a real lens). Godot: Far Transition.' }));
    host.appendChild(section('Depth of field', d, { doc: 'camera-dof' }));
  }
  if (/Light3D$/.test(n.type)) {
    const l = h('<div></div>');
    l.append(colorRow(ids, 'light:color'), floatRow(ids, 'light:energy', { step: 0.05 }));
    if (n.type !== 'DirectionalLight3D' && n.type !== 'AreaLight3D') l.appendChild(floatRow(ids, 'light:range', { step: 0.1 }));
    if (n.type === 'AreaLight3D') l.append(
      plainNum(ids, 'Width (m)', (x) => x.props.width ?? 1, (x, v) => (x.props.width = v), { step: 0.05, min: 0.01, max: 100, tip: 'Size of the glowing rectangle along X. Bigger = softer shadows. Unreal: Source Width; Blender: Size X.' }),
      plainNum(ids, 'Height (m)', (x) => x.props.height ?? 1, (x, v) => (x.props.height = v), { step: 0.05, min: 0.01, max: 100, tip: 'Size along Y. It shines from its front side (the line in the viewport). Unreal: Source Height; Blender: Size Y.' }));
    if (n.type === 'SpotLight3D') l.appendChild(floatRow(ids, 'light:angle', { step: 0.5, decimals: 1 }));
    if (n.type === 'DirectionalLight3D') {
      const s = h(`<div class="prop"><label>Shadow</label><label><input type="checkbox" ${n.props.shadow ? 'checked' : ''}>Cast shadows</label><span></span></div>`);
      $('input', s).onchange = (e) => { checkpoint(); ids.forEach((id) => (node(id).props.shadow = e.target.checked)); markDirty(); };
      l.appendChild(s);
    }
    host.appendChild(section('Light', l, { doc: 'inspector-light' }));
  }
  if (n.type === 'Instance') {
    const a = P.doc.assets[n.props.asset];
    const b = h(`<div>${a ? `<div class="prop"><label>File</label><span title="${esc(a.src || a.name)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(a.name)}</span><span></span></div>
      <div class="prop"><label>Kind</label><span>${esc(kindLabel(a))}</span><span></span></div>
      ${n.props.piece != null ? `<div class="prop"><label>Whisk piece</label><span>${esc(a.meta?.pieces?.find((p) => p.id === n.props.piece)?.name || n.props.piece)}</span><span></span></div>` : ''}
      <div class="prop"><label>Used by</label><span>${assetUsers(a.id).length} node(s)</span><span></span></div>
      ${clipNames(n).length ? `<div class="prop"><label data-tip="An animation that came inside the file (Blender action, glTF/FBX clip, Whisk idle animation). It plays in step with the timeline." data-doc="imported-animations">Animation</label><select data-a="clip"><option value="">None</option>${clipNames(n).map((c) => `<option ${c === n.props.clip ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><span></span></div>
      <div class="prop"><label>Loop</label><label><input type="checkbox" data-a="cloop" ${n.props.clip_loop !== false ? 'checked' : ''}>Repeat</label><span></span></div>
      <div class="prop"><label data-tip="Playback speed of the file's animation (1 = as made).">Speed</label><input data-a="cspeed" value="${n.props.clip_speed ?? 1}"><span></span></div>` : `<div class="muted" style="font-size:.9em">${n.props.clip === '__auto' ? 'Loading…' : 'No animations inside this file.'}</div>`}
      <div class="row wrap" style="margin-top:6px"><button data-a="re" data-tip="Read the original file again (it must still be at the same place)." data-doc="reimport">${icon('refresh-cw')}Reimport</button><button data-a="assets">${icon('package')}Show in Assets</button></div>` : '<div class="danger-t">The file of this node is missing from the project.</div>'}</div>`);
    if (a) { $('[data-a=re]', b).onclick = () => ACT.reimport && ACT.reimport(a.id); $('[data-a=assets]', b).onclick = () => ACT.showAssets && ACT.showAssets(a.id); }
    const cs = $('[data-a=clip]', b); if (cs) {
      cs.onchange = () => { checkpoint(); ids.forEach((id) => (node(id).props.clip = cs.value || null)); markDirty(); };
      $('[data-a=cloop]', b).onchange = (e) => { checkpoint(); ids.forEach((id) => (node(id).props.clip_loop = e.target.checked)); markDirty(); };
      numField($('[data-a=cspeed]', b), { step: 0.05, min: -8, max: 8, decimals: 2, onStart: () => checkpoint(), onChange: (v) => { ids.forEach((id) => (node(id).props.clip_speed = v)); markDirty('doc-soft'); }, onEnd: () => markDirty() });
    }
    host.appendChild(section('Instanced scene', b, { doc: 'inspector-instance' }));
    // materials: the file's own, or library materials over them (all meshes, or the ones you dropped them on)
    const ov = n.props.material_overrides || {}; const lib = Object.values(P.doc.materials || {});
    const mb = h(`<div><div class="prop"><label data-tip="Use a library material on every mesh of this model instead of the file's own. Drop materials from PBR Maker on single meshes.">All meshes</label><select data-a="all"><option value="">The file's own materials</option>${lib.map((m) => `<option value="${m.id}" ${ov['*'] === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select><span></span></div>
      ${Object.entries(ov).filter(([k]) => k !== '*').map(([k, id]) => `<div class="prop"><label title="${esc(k)}">${esc(k.split('/').pop() || k)}</label><span class="grow">${esc(P.doc.materials?.[id]?.name || '?')}</span><button class="icon" data-clear="${esc(k)}" data-tip="Back to the file's material">${icon('x')}</button></div>`).join('')}
      <button data-a="extract" data-tip="Turn this model's materials (from Blender, glTF, FBX…) into editable library materials, textures included; the model then uses them.">${icon('palette')}Extract materials to the library</button></div>`);
    $('[data-a=all]', mb).onchange = (e) => { checkpoint(); ids.forEach((id) => { const x = node(id); if (e.target.value) x.props.material_overrides = { '*': e.target.value }; else delete x.props.material_overrides; }); markDirty(); };
    $$('[data-clear]', mb).forEach((bt) => (bt.onclick = () => { checkpoint(); ids.forEach((id) => { const o = node(id).props.material_overrides; if (o) { delete o[bt.dataset.clear]; if (!Object.keys(o).length) delete node(id).props.material_overrides; } }); markDirty(); }));
    $('[data-a=extract]', mb).onclick = async () => { const { extractMaterials } = await import('./pbrio.js'); const r = await extractMaterials(n.id); if (r) toast(`${r.count} material${r.count === 1 ? '' : 's'} added to the library${r.textures ? `, with ${r.textures} texture${r.textures > 1 ? 's' : ''}` : ''}.${r.extra ? ' ' + r.extra : ''}`); };
    host.appendChild(section('Materials', mb, { doc: 'materials', open: !!Object.keys(ov).length }));
  }
}
export const kindLabel = (a) => ({ glb: 'glTF binary (.glb)', gltf: 'glTF (.gltf)', obj: 'Wavefront (.obj)', fbx: 'FBX (.fbx)', stl: 'STL', ply: 'PLY', wsk: 'Whisk kit (.wsk)', hdri: 'HDRI environment (.hdr / .exr)', font: 'Font (3D text)', image: 'Texture (material map)' }[a.kind] || a.kind) + (a.meta?.from ? ` · converted from .${a.meta.from} by Blender` : '');

function refreshValues() {
  // cheap refresh while playing: only the numbers, keeps focus and scroll
  const ids = S.sel.filter((id) => node(id)); if (!ids.length || S.keySel.length) return;
  const n = node(ids[ids.length - 1]);
  for (const row of $$('.prop[data-prop]', host)) {
    const prop = row.dataset.prop; const v = shown(n, prop); const d = PROPS[prop]; if (!d) continue;
    if (d.kind === 'vec3') $$('input', row).forEach((inp, i) => (inp.value = +(+v[i]).toFixed(prop === 'rotation' ? 2 : 3)));
    else if (d.kind === 'float') $('input', row).value = +(+v).toFixed(3);
    else if (d.kind === 'color') { $('input', row).value = v; const m = $('.muted', row); if (m) m.textContent = v; }
    else if (d.kind === 'bool') $('input', row).checked = !!v;
    const kb = $('.keybtn', row); if (kb) { const tr = trackOf(n.id, prop); kb.classList.toggle('has', !!tr); kb.classList.toggle('atkey', !!keyAtPlayhead(tr)); }
  }
}

function renderScene() {
  const st = sceneStats();
  const pr = h(`<div><div class="prop"><label data-tip="The engine this project is built for. Nodes speak its words and you are told early what will export 1:1, be converted or be baked." data-doc="target">Build for</label><select>${Object.entries(TARGETS).map(([k, t]) => `<option value="${k}" ${P.doc.target === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select><span></span></div>
    <div class="muted" style="font-size:.9em">${esc(TARGETS[P.doc.target || 'godot'].tip)}</div></div>`);
  $('select', pr).onchange = (e) => { checkpoint(); P.doc.target = e.target.value; FX.lang = e.target.value; markDirty(); };
  const ac = h(`<div class="prop" style="margin-top:6px"><label data-tip="On: every visible mesh blocks liquids, gas and particles unless its Collider is set to Off. Off: only meshes with Collider On do." data-doc="colliders">Colliders</label><label><input type="checkbox" ${P.doc.physics?.auto_colliders !== false ? 'checked' : ''}>Visible meshes collide</label><span></span></div>`);
  $('input', ac).onchange = (e) => { checkpoint(); (P.doc.physics ||= {}).auto_colliders = e.target.checked; markDirty(); };
  pr.appendChild(ac);
  host.appendChild(section('Project', pr, { doc: 'target' }));
  const a = currentAnim();
  host.appendChild(h(`<div class="empty-note" style="text-align:left;padding:4px 2px 10px">
    <b>${esc(P.doc.name)}</b><br>${st.nodes} node(s) · ${st.tris.toLocaleString()} triangles · ${Object.keys(P.doc.assets).length} imported file(s) · ${P.doc.animations.length} animation(s)${a ? `<br>Current animation: <b>${esc(a.name)}</b>, ${a.length.toFixed(2)} s` : ''}
    <p>Click a node in the viewport or in the Scene panel to see its properties here.</p></div>`));
}

// ---------- keys (Godot's "Animation key" inspector) ----------
function easeCanvas(e) {
  const c = h('<canvas class="curve" width="440" height="140" data-tip="The easing curve from this key to the next one."></canvas>');
  requestAnimationFrame(() => {
    const g = c.getContext('2d'); const W = c.width, H = c.height; g.clearRect(0, 0, W, H);
    g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--border'); g.lineWidth = 1; g.beginPath(); g.moveTo(10, H - 10); g.lineTo(W - 10, 10); g.stroke();
    g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--acc'); g.lineWidth = 3; g.beginPath();
    for (let i = 0; i <= 100; i++) { const x = i / 100, y = ease(x, e); const px = 10 + x * (W - 20), py = H - 10 - y * (H - 20); i ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke();
  });
  return c;
}
function renderKeys() {
  const a = currentAnim(); if (!a) { S.keySel = []; return render(); }
  const items = S.keySel.map((ks) => { const tr = a.tracks.find((t) => t.id === ks.track); return tr && tr.keys[ks.index] ? { tr, k: tr.keys[ks.index] } : null; }).filter(Boolean);
  if (!items.length) { S.keySel = []; return render(); }
  const { tr, k } = items[items.length - 1];
  const T = TRACK_TYPES[tr.type];
  host.appendChild(h(`<div class="row" style="margin-bottom:8px"><span class="${T.cls}">${icon(T.icon)}</span><b class="grow">${items.length > 1 ? items.length + ' keys' : 'Animation key'}</b><span class="tag">${esc(T.label)}</span></div>`));
  host.appendChild(h(`<div class="muted" style="margin:-4px 0 8px;word-break:break-all">${esc(node(tr.node)?.name || '?')} · ${esc(trackLabel(tr))}<span class="adv"><br>Godot path: ${esc(godotPath(tr))}</span></div>`));
  const body = h('<div></div>');
  const commit = (fn) => { checkpoint(); fn(); sortKeys(tr); markDirty(); };
  // time
  if (items.length === 1) {
    const r = h(`<div class="prop"><label data-tip="When this key happens, in seconds.">Time (s)</label><input value="${k.t}"><span></span></div>`);
    numField($('input', r), { step: a.step || 0.01, min: 0, max: a.length, decimals: 4, onStart: () => checkpoint(), onChange: (v) => { k.t = v; }, onEnd: () => { sortKeys(tr); S.keySel = [{ track: tr.id, index: tr.keys.indexOf(k) }]; markDirty(); } });
    body.appendChild(r);
    // value
    const kind = valueKind(tr); const dv = keyDisplayValue(tr, k.v);
    let vr;
    if (kind === 'vec3') {
      vr = h(`<div class="prop"><label>Value${tr.type === 'rotation_3d' ? ' (°)' : ''}</label><div class="vec">${[0, 1, 2].map((i) => `<span class="ax" data-ax="${'XYZ'[i]}"><input data-i="${i}" value="${+(+dv[i]).toFixed(3)}"></span>`).join('')}</div><span></span></div>`);
      $$('input', vr).forEach((inp) => numField(inp, { step: tr.type === 'rotation_3d' ? 1 : 0.05, decimals: 3, onStart: () => checkpoint(), onChange: (v) => { const c = keyDisplayValue(tr, k.v).slice(); c[+inp.dataset.i] = v; k.v = keyStoreValue(tr, c); markDirty('doc-soft'); }, onEnd: () => markDirty() }));
    } else if (kind === 'clip') {
      const names = clipNames(node(tr.node));
      vr = h(`<div class="prop"><label data-tip="The animation of the imported file that starts at this key (Godot: Animation Playback Track).">Animation</label><select>${['[stop]', ...names].map((nm) => `<option ${nm === dv ? 'selected' : ''}>${esc(nm)}</option>`).join('')}</select><span></span></div>`);
      $('select', vr).onchange = (e) => commit(() => (k.v = e.target.value));
    } else if (kind === 'color') {
      vr = h(`<div class="prop"><label>Value</label><input type="color" value="${dv}"><span></span></div>`);
      $('input', vr).onchange = (e) => commit(() => (k.v = e.target.value));
    } else if (kind === 'bool') {
      vr = h(`<div class="prop"><label>Value</label><label><input type="checkbox" ${dv ? 'checked' : ''}>On</label><span></span></div>`);
      $('input', vr).onchange = (e) => commit(() => (k.v = e.target.checked));
    } else {
      vr = h(`<div class="prop"><label>Value</label><input value="${+(+dv).toFixed(4)}"><span></span></div>`);
      numField($('input', vr), { step: 0.01, decimals: 4, onStart: () => checkpoint(), onChange: (v) => { k.v = v; markDirty('doc-soft'); }, onEnd: () => markDirty() });
    }
    body.appendChild(vr);
  }
  if (tr.type !== 'bezier' && tr.type !== 'animation') {
    const e = k.e ?? 1;
    const preset = EASES.find(([v]) => v === e);
    const er = h(`<div><div class="prop"><label data-tip="How the value moves from this key to the next one. Godot calls it the key's Easing (transition)." data-doc="easing">Easing</label><select>${EASES.map(([v, l]) => `<option value="${v}" ${v === e ? 'selected' : ''}>${l}</option>`).join('')}${preset ? '' : `<option selected value="custom">Custom (${e})</option>`}</select><span></span></div>
      <div class="prop adv"><label data-tip="The exact Godot transition value: 1 linear, above 1 ease in, between 0 and 1 ease out, below 0 in-out, 0 constant.">Curve value</label><input value="${e}"><span></span></div></div>`);
    er.appendChild(easeCanvas(e));
    $('select', er).onchange = (ev) => commit(() => items.forEach((it) => { if (it.tr.type !== 'bezier') it.k.e = +ev.target.value; }));
    numField($('.adv input', er), { step: 0.05, decimals: 3, onStart: () => checkpoint(), onChange: (v) => items.forEach((it) => { if (it.tr.type !== 'bezier') it.k.e = v; }), onEnd: () => markDirty() });
    body.appendChild(er);
    if (tr.interp === 'nearest' || tr.update === 'discrete') body.appendChild(h(`<div class="muted" style="font-size:.9em;margin-top:4px">This track uses ${tr.update === 'discrete' ? 'Discrete update' : 'Nearest interpolation'}, so the value jumps at each key and easing has no effect.</div>`));
  } else if (items.length === 1) {
    const br = h(`<div>
      <div class="prop"><label data-tip="Handle before the key: time offset (s) and value offset.">In handle</label><div class="vec" style="grid-template-columns:1fr 1fr"><input data-h="in" data-i="0" value="${k.in[0]}"><input data-h="in" data-i="1" value="${k.in[1]}"></div><span></span></div>
      <div class="prop"><label data-tip="Handle after the key: time offset (s) and value offset.">Out handle</label><div class="vec" style="grid-template-columns:1fr 1fr"><input data-h="out" data-i="0" value="${k.out[0]}"><input data-h="out" data-i="1" value="${k.out[1]}"></div><span></span></div>
      <div class="prop"><label data-tip="Balanced: both handles stay in line. Mirrored: in line and the same length. Free: each handle moves alone.">Handle mode</label><select>${['free', 'balanced', 'mirrored'].map((m) => `<option ${k.mode === m ? 'selected' : ''} value="${m}">${m[0].toUpperCase() + m.slice(1)}</option>`).join('')}</select><span></span></div>
      <div class="row"><button data-a="flat">${icon('minus')}Flat handles</button><button data-a="linear">${icon('slash')}Straight to neighbours</button></div></div>`);
    $$('input', br).forEach((inp) => numField(inp, { step: 0.01, decimals: 3, onStart: () => checkpoint(), onChange: (v) => { k[inp.dataset.h][+inp.dataset.i] = inp.dataset.h === 'in' && +inp.dataset.i === 0 ? Math.min(0, v) : inp.dataset.h === 'out' && +inp.dataset.i === 0 ? Math.max(0, v) : v; markDirty('doc-soft'); }, onEnd: () => markDirty() }));
    $('select', br).onchange = (e) => commit(() => (k.mode = e.target.value));
    $('[data-a=flat]', br).onclick = () => commit(() => { k.in = [k.in[0], 0]; k.out = [k.out[0], 0]; });
    $('[data-a=linear]', br).onclick = () => commit(() => {
      const i = tr.keys.indexOf(k), p = tr.keys[i - 1], nx = tr.keys[i + 1];
      if (p) k.in = [(p.t - k.t) / 3, (p.v - k.v) / 3]; if (nx) k.out = [(nx.t - k.t) / 3, (nx.v - k.v) / 3];
    });
    body.appendChild(br);
  }
  body.appendChild(h(`<div class="prop adv" style="margin-top:6px"><label>Track interpolation</label><span>${esc(INTERP[tr.interp] || tr.interp)} · ${esc(tr.update)}</span><span></span></div>`));
  const del = h(`<div class="row" style="margin-top:10px"><button data-a="del">${icon('trash-2')}Delete key${items.length > 1 ? 's' : ''}</button><button data-a="node">${icon('mouse-pointer-2')}Select the node</button></div>`);
  $('[data-a=del]', del).onclick = () => ACT.deleteKeys && ACT.deleteKeys();
  $('[data-a=node]', del).onclick = () => { S.keySel = []; S.sel = [tr.node]; bus.emit('keysel'); bus.emit('sel'); };
  body.appendChild(del);
  host.appendChild(section('Key', body, { doc: 'keys' }));
}

// ---------- GPUParticles3D ----------
function animatedHook(ids) {
  return (prop, f = {}) => {
    const d = PROPS[prop]; if (!d) return null;
    if (d.kind === 'bool') return boolRow(ids, prop);
    if (d.kind === 'vec3') return vecRow(ids, prop, { step: f.step ?? 0.05 });
    if (d.kind === 'color') return colorRow(ids, prop);
    return floatRow(ids, prop, { step: f.step ?? 0.01, label: f.label });
  };
}
function renderParticles(ids, n) {
  const top = h(`<div class="row wrap" style="margin-bottom:8px">
    <select data-a="preset" data-tip="Replace the look and motion with a ready effect (keeps position and name)." data-doc="particles"><option value="">Preset…</option>${PRESET_LIST.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
    <button data-a="restart" data-tip="Start the effect again from zero (Godot: restart()).">${icon('rotate-ccw')}Restart</button>
    <button data-a="nodes" data-tip="Open this effect's node graph." data-doc="nodes">${icon('workflow')}Nodes</button></div>`);
  $('[data-a=preset]', top).onchange = (e) => { if (!e.target.value) return; checkpoint(); for (const id of ids) { const x = node(id); const keep = { emitting: x.props.emitting }; x.props = { ...defaultParticleProps(e.target.value), ...keep }; x.props.graph = defaultParticleGraph(x.props); } markDirty(); };
  $('[data-a=restart]', top).onclick = () => ACT.restartParticles && ids.forEach((id) => ACT.restartParticles(id));
  $('[data-a=nodes]', top).onclick = () => ACT.openNodes && ACT.openNodes(n.id);
  host.appendChild(top);
  const act = activeModules(n.props.graph); const inGraph = new Set((n.props.graph?.nodes || []).map((x) => x.type));
  const style = SET.nodeStyle || 'diffuser';
  for (const type of MODULE_ORDER) {
    if (!inGraph.has(type) && !MODULES[type].fixed) continue;
    const m = MODULES[type]; const body = h('<div></div>');
    for (const f of m.fields) { const r = fieldRow(ids, f, { animated: animatedHook(ids) }); if (r) body.appendChild(r); }
    const [fate, note] = exportNote(type, P.doc.target);
    const sec = section(moduleName(type, style), body, { doc: 'particle-' + type, open: ['emitter', 'shape', 'velocity', 'color', 'render'].includes(type), extra: `<span class="badge ${fate}" data-tip="${esc(note)}">${fate === 'native' ? '1:1' : fate}</span>` });
    $('h4', sec).classList.add('modhead');
    if (!act.has(type)) { sec.classList.add('bypassed'); $('h4 span', sec).textContent += ' (bypassed)'; }
    host.appendChild(sec);
  }
  const miss = MODULE_ORDER.filter((t) => !inGraph.has(t) && !MODULES[t].fixed);
  if (miss.length) host.appendChild(h(`<div class="muted" style="font-size:.9em">Not in the graph: ${miss.map((t) => esc(moduleName(t, style))).join(', ')}. Add them in the Nodes panel.</div>`));
}

// ---------- gas and fire ----------
function renderGas(ids, n) {
  const top = h(`<div style="margin-bottom:8px"><div class="row wrap">
    <select data-a="preset" data-tip="Replace the settings with a ready effect (keeps position and name)." data-doc="gas"><option value="">Preset…</option>${GAS_PRESET_LIST.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
    <button data-a="bake" class="primary" data-tip="Keep the simulated frames inside the project, so scrubbing, renders and exports use them without simulating again." data-doc="bake">${icon('flame')}Bake</button>
    <button data-a="clear" data-tip="Forget the baked frames (the simulation runs live again).">${icon('trash-2')}Clear bake</button></div>
    <div class="muted gas-status" style="font-size:.9em;margin-top:6px"></div></div>`);
  const st = $('.gas-status', top);
  let offs = [];
  const upd = () => { if (!st.isConnected) { offs.forEach((f) => f()); offs = []; return; } const r = gasStatus(n.id); st.textContent = r.text; st.className = 'muted gas-status ' + r.state; const cb = $('[data-a=clear]', top); if (cb) cb.disabled = !P.doc.bake?.items?.['gas/' + n.id]; };
  offs = [bus.on('gas-progress', upd), bus.on('bake', upd)]; setTimeout(upd, 50);
  $('[data-a=preset]', top).onchange = (e) => { if (!e.target.value) return; checkpoint(); for (const id of ids) { const x = node(id); x.props = { ...defaultGasProps(e.target.value), emitting: x.props.emitting }; } markDirty(); };
  $('[data-a=bake]', top).onclick = async (e) => { const b = e.currentTarget; b.disabled = true; b.innerHTML = `${icon('loader')}Baking…`; try { for (const id of ids) await bakeGas(id); } finally { b.disabled = false; b.innerHTML = `${icon('flame')}Bake`; } };
  $('[data-a=clear]', top).onclick = () => ids.forEach((id) => clearBake('gas/' + id));
  if (n.props.imported) {
    const im = n.props.imported; top.querySelector('.row').remove();
    top.prepend(h(`<div class="muted" style="font-size:.9em;margin-bottom:4px">Imported from <b>${esc(im.file)}</b>: ${im.frames} frame(s), ${im.grid.join('×')} voxels. Its look can be changed; its motion comes from the file.</div>`));
  }
  host.appendChild(top);
  for (const [title, doc, fields] of GAS_SECTIONS) {
    if (n.props.imported && !['gas-look'].includes(doc)) continue;
    const body = h('<div></div>');
    for (const f of fields) { const r = fieldRow(ids, f, { animated: animatedHook(ids) }); if (r) body.appendChild(r); }
    host.appendChild(section(title, body, { doc, open: ['gas-domain', 'gas-source', 'gas-look'].includes(doc) }));
  }
  if (!n.props.imported) host.appendChild(h(`<div class="muted" style="font-size:.9em">Frames: ${bakeSettings().fps} per second for ${bakeSettings().length.toFixed(2)} s (the animation's length; change it in the Bake panel). Colliders (GPUParticlesCollision nodes) inside the box block the gas.</div>`));
}

// ---------- liquids ----------
function renderLiquid(ids, n) {
  const top = h(`<div style="margin-bottom:8px"><div class="row wrap">
    <select data-a="preset" data-tip="One click sets the measured viscosity, density and surface tension, the splashiness and the look (and, with the box below, the matching PBR material)." data-doc="liquid-presets"><option value="">Preset…</option><optgroup label="Real liquids">${LIQUID_PRESET_LIST.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</optgroup><optgroup label="Your presets" data-a="mine"></optgroup></select>
    <button class="icon" data-a="pmenu" data-tip="Save these settings as a preset, or manage your presets (they are kept for every project)." data-doc="liquid-presets">${icon('ellipsis')}</button>
    <button data-a="bake" class="primary" data-tip="Simulate again at Bake detail with a smooth, steady surface (and spray, foam and bubbles), and keep it in the project." data-doc="liquid-bake">${icon('droplets')}Bake</button>
    <button data-a="stop">${icon('square')}Stop</button>
    <button data-a="clear" data-tip="Forget the bake (the live preview comes back).">${icon('trash-2')}Clear bake</button></div>
    <div class="muted gas-status liq-status" style="font-size:.9em;margin-top:6px"></div></div>`);
  const st = $('.liq-status', top); let offs = [];
  const upd = () => { if (!st.isConnected) { offs.forEach((f) => f()); offs = []; return; } const r = liquidStatus(n.id); st.textContent = r.text; st.className = 'muted gas-status liq-status ' + r.state;
    $('[data-a=clear]', top).disabled = !P.doc.bake?.items?.['liquid/' + n.id]; $('[data-a=stop]', top).style.display = r.state === 'run' && /Baking/.test(r.text) ? '' : 'none'; $('[data-a=bake]', top).disabled = /Baking/.test(r.text); };
  offs = [bus.on('liquid-progress', upd), bus.on('bake', upd)]; setTimeout(upd, 50);
  import('./liquidpresets.js').then(async (LP) => {
    const mine = await LP.userPresets(); const g = $('[data-a=mine]', top); if (!g) return;
    if (mine.length) g.innerHTML = mine.map((e) => `<option value="u:${e.id}">${esc(e.name)}</option>`).join(''); else g.remove();
    const wm = h(`<label class="row" style="margin-top:6px;font-size:.92em" data-tip="Presets of real liquids also put the matching PBR material (PBR Maker's water, oil, syrup, honey, molten metal, lava) on the surface, and add it to the material library. Off: the Look settings below draw the surface."><input type="checkbox" ${LP.usePresetMaterial() ? 'checked' : ''}>Presets bring their PBR material</label>`);
    $('input', wm).onchange = (e) => LP.setUsePresetMaterial(e.target.checked); top.firstElementChild.after(wm);
  });
  $('[data-a=preset]', top).onchange = async (e) => { const k = e.target.value; if (!k) return; e.target.value = '';
    const LP = await import('./liquidpresets.js'); try { const r = await LP.applyPreset(ids, k); toast(`${esc(r.label)}${r.matId ? ` with its material "${esc(P.doc.materials[r.matId].name)}"` : ''}.`); } catch (err) { toast(esc(err.message), 'warn'); } };
  $('[data-a=pmenu]', top).onclick = async (e) => { const r = e.currentTarget.getBoundingClientRect(); const LP = await import('./liquidpresets.js'); const mine = await LP.userPresets();
    menu({ clientX: r.left, clientY: r.bottom }, [
      ['Save as a preset…', async () => { const a = await ask('Save liquid preset', [{ key: 'n', label: 'Name', value: LIQUID_PRESETS[n.props.preset]?.label ? LIQUID_PRESETS[n.props.preset].label + ' (mine)' : 'My liquid' }]); if (!a) return; const sp = await LP.savePreset(a.n, n.props); toast(`Preset "${esc(sp.name)}" saved: it is in the Preset list of every project.${sp.material?.dropped ? ' The surface material\'s textures are not kept in presets.' : ''}`); render(); }, '', 0, 0, 'save'],
      null, ...(mine.length ? [{ head: 'Your presets' }, ...mine.map((x) => ({ sub: x.name, icon: 'droplet', items: [
        ['Rename…', async () => { const a = await ask('Rename preset', [{ key: 'n', label: 'Name', value: x.name }]); if (a) { await LP.renamePreset(x.id, a.n); render(); } }],
        ['Update from this liquid', async () => { await LP.savePreset(x.name, n.props); toast(`"${esc(x.name)}" updated.`); }],
        ['Delete', async () => { if (await confirmBox(`Delete the preset "${x.name}"?`, 'Liquids that used it keep their settings.', 'Delete')) { await LP.deletePreset(x.id); render(); } }]] }))] : [['No presets of your own yet', null, '', 1]]),
      null, ['Export my presets…', async () => { const p2 = await bridge.saveDialog({ title: 'Export liquid presets', defaultPath: 'liquid-presets.json', filters: [{ name: 'Liquid presets', extensions: ['json'] }] }); if (p2) { await bridge.writeFile(p2, new TextEncoder().encode(JSON.stringify({ format: 'diffuser-liquid-presets', version: 1, presets: mine }, null, 1))); toast('Exported.'); } }, '', !mine.length, 0, 'upload'],
      ['Import presets…', () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json'; i.onchange = async () => { try { const d = JSON.parse(await i.files[0].text()); const k = await LP.importPresets(d.presets); toast(`${k} preset${k === 1 ? '' : 's'} imported.`); render(); } catch { toast('That file is not a list of liquid presets.', 'warn'); } }; i.click(); }, '', 0, 0, 'download'],
    ]); };
  $('[data-a=bake]', top).onclick = async () => { for (const id of ids) await bakeLiquid(id); };
  $('[data-a=stop]', top).onclick = () => ids.forEach(stopLiquidBake);
  $('[data-a=clear]', top).onclick = () => ids.forEach((id) => clearBake('liquid/' + id));
  host.appendChild(top);
  for (const [title, doc, fields] of LIQUID_SECTIONS) {
    const body = h('<div></div>');
    for (const f of fields) { if (f.k === 'size' && n.props.auto_size) continue; const r = fieldRow(ids, f, {}); if (r) body.appendChild(r); }
    if (doc === 'liquid-physics') { const ch = liquidCharacter(n.props); const pr = LIQUID_PRESETS[n.props.preset];
      body.appendChild(h(`<div class="muted" style="font-size:.88em;line-height:1.45;margin-top:4px" data-doc="liquid-physics">Kinematic viscosity ${fmtSig(ch.nu * 1e6)} mm²/s · on this ${ch.L < 1 ? (ch.L * 100).toFixed(0) + ' cm' : ch.L.toFixed(2) + ' m'} box it ${ch.feel} · drops round off below ${fmtSig(ch.cap * 1000)} mm.${pr && n.props.mu === pr.mu && n.props.sigma === pr.sigma ? ` Values: ${esc(pr.src)}.` : ''}</div>`)); }
    host.appendChild(section(title, body, { doc, open: doc !== 'liquid-quality' }));
  }
  // Surface material (0.9): a library material instead of the Look settings
  const lib = Object.values(P.doc.materials || {}).sort((x, y) => (!!y.liquid - !!x.liquid) || x.name.localeCompare(y.name));
  const sm = h(`<div><div class="prop"><label data-tip="Use a material from the project's library (PBR Maker presets: water, honey, syrup, oil, molten metal, lava…) for the surface instead of the Look settings. Textures are projected from above.">Surface material</label><select>
    <option value="">The Look settings</option>${lib.map((m) => `<option value="${m.id}" ${n.props.surface_material === m.id ? 'selected' : ''}>${esc(m.name)}${m.liquid ? ' (liquid)' : ''}</option>`).join('')}</select><span></span></div>
    ${lib.length ? '' : '<div class="muted" style="font-size:.9em">The project has no library materials yet: add some with PBR Maker (Preferences › Add-ons), or Extract materials from a model.</div>'}</div>`);
  $('select', sm).onchange = (e) => { checkpoint(); ids.forEach((id) => { const x = node(id); if (e.target.value) x.props.surface_material = e.target.value; else delete x.props.surface_material; }); markDirty(); };
  host.appendChild(section('Surface material', sm, { doc: 'materials', open: !!n.props.surface_material }));
  const cols = Object.values(P.doc.scene.nodes).filter(isCollider).length;
  host.appendChild(h(`<div class="muted" style="font-size:.9em;line-height:1.45">Frames: ${bakeSettings().fps} per second for ${bakeSettings().length.toFixed(2)} s (Bake panel). ${cols} collider${cols === 1 ? '' : 's'} in the scene (cyan outlines): ${P.doc.physics?.auto_colliders !== false ? 'visible meshes block the liquid unless their Collider is Off' : 'only meshes with Collider On block the liquid'}.</div>`));
}
const FLOW_FIELDS = (inflow) => [
  { k: 'shape', label: 'Shape', type: 'select', options: [['cylinder', 'Cylinder (nozzle)'], ['sphere', 'Sphere'], ['box', 'Box']] },
  { k: 'radius', label: 'Radius', type: 'float', min: 0.01, step: 0.01, show: (p) => p.shape !== 'box' },
  { k: 'height', label: 'Height', type: 'float', min: 0.01, step: 0.01, show: (p) => p.shape === 'cylinder' },
  { k: 'size', label: 'Size', type: 'vec3', min: 0.01, step: 0.05, show: (p) => p.shape === 'box' },
  ...(inflow ? [
    { k: 'mode', label: 'Mode', type: 'select', options: [['inflow', 'Inflow (pours)'], ['fill', 'Fill (liquid at the start)']], tip: 'Inflow pours continuously along the arrow. Fill puts liquid in the shape once, at frame 0 (a full glass, a dam).' },
    { k: 'speed', label: 'Speed', type: 'float', min: 0, max: 60, step: 0.1, show: (p) => p.mode !== 'fill', tip: 'm/s along the arrow (the node\'s -Y axis: rotate the node to aim it).' },
    { k: 'spread', label: 'Spread', type: 'float', min: 0, max: 1, step: 0.01, show: (p) => p.mode !== 'fill', tip: 'Random wobble of the stream.' },
    { k: 'start', label: 'Start (s)', type: 'float', min: 0, step: 0.05, show: (p) => p.mode !== 'fill' },
    { k: 'end', label: 'Stop (s)', type: 'float', min: 0, step: 0.05, show: (p) => p.mode !== 'fill', tip: '0 = never stops.' }] : []),
];
function renderFlow(ids, n) {
  const b = h('<div></div>'); const inflow = n.type === 'FluidInflow3D';
  for (const f of FLOW_FIELDS(inflow)) { const r = fieldRow(ids, f, {}); if (r) b.appendChild(r); }
  if (n.props.mode !== 'fill') b.appendChild(boolRow(ids, 'fluid:emitting'));
  b.appendChild(h(`<div class="muted" style="font-size:.88em;margin-top:6px">${inflow ? 'Feeds every liquid whose box contains it. Animate it (position, rotation, Emitting) like any node.' : 'Removes the liquid that enters it, in every liquid around it.'}</div>`));
  host.appendChild(section(inflow ? 'Inflow' : 'Outflow (drain)', b, { doc: 'liquid-objects' }));
}
// ---------- collisions: one switch per mesh ----------
// cloth (meshes) and hair (meshes and models): softbody.js
function renderFur(ids, n) {
  const on = !!n.props.fur?.enabled; const body = h('<div></div>');
  const tog = h(`<div class="prop"><label data-tip="Dense fur, hair or grass drawn by a shader, in real time: it bends with the wind and swings when the object moves. Godot and Unreal get it live too; Blender gets its own hair. For a few long strands that fall and collide, use Hair." data-doc="fur">Fur</label><label><input type="checkbox" ${on ? 'checked' : ''}>On</label><span></span></div>`);
  $('input', tog).onchange = (e) => { checkpoint(); for (const id of ids) { const x = node(id); x.props.fur = { ...FUR_DEFAULTS, ...(x.props.fur || {}), enabled: e.target.checked }; } markDirty(); };
  body.appendChild(tog);
  if (on) {
    if (n.props.cloth?.enabled) body.appendChild(h('<div class="muted" style="font-size:.9em">Cloth can\'t carry fur yet: turn Cloth off to see it.</div>'));
    const lk = h(`<div class="prop"><label data-tip="Ready-made coats: they fill in the settings below, which you can then change.">Look</label><select><option value="">Choose…</option>${Object.entries(FUR_LOOKS).map(([k, [l]]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select><span></span></div>`);
    $('select', lk).onchange = (e) => { const L = FUR_LOOKS[e.target.value]; if (!L) return; checkpoint(); for (const id of ids) { const x = node(id); const keep = x.props.fur; x.props.fur = { ...FUR_DEFAULTS, cover: keep.cover, region: keep.region, facing: keep.facing, comb: keep.comb, wind: keep.wind, use_base: keep.use_base, ...L[1], enabled: true }; } markDirty(); };
    body.appendChild(lk);
    for (const f of FUR_FIELDS) { const r = fieldRow(ids, f); if (r) body.appendChild(r); }
  }
  host.appendChild(section('Fur', body, { doc: 'fur', open: on }));
}
function renderSoft(ids, n) {
  // hair saved before "Grows on" existed grew on the top part: show that choice (it doesn't change the simulation)
  for (const id of ids) { const hp = node(id).props.hair; if (hp && !('cover' in hp)) hp.cover = 'region' in hp ? 'top' : 'all'; }
  const kinds = n.type === 'MeshInstance3D' ? [['cloth', 'Cloth', CLOTH_FIELDS, CLOTH_DEFAULTS], ['hair', 'Hair', HAIR_FIELDS, HAIR_DEFAULTS]] : [['hair', 'Hair', HAIR_FIELDS, HAIR_DEFAULTS]];
  for (const [k, title, fields, defs] of kinds) {
    const on = !!n.props[k]?.enabled; const body = h('<div></div>');
    const tog = h(`<div class="prop"><label data-tip="${k === 'cloth' ? 'Simulates this mesh as cloth (experimental). Godot gets a SoftBody3D; Blender, Unreal, Houdini and glTF get the motion baked as shape keys.' : 'Grows simulated strands on this mesh (experimental). Godot gets them live (diffuser_hair.gd); Blender, Unreal, Houdini and glTF get them baked as ribbons with shape keys.'}">${title}</label><label><input type="checkbox" ${on ? 'checked' : ''}>Simulate</label><span></span></div>`);
    $('input', tog).onchange = (e) => {
      checkpoint();
      for (const id of ids) { const x = node(id); x.props[k] = { ...defs, ...(x.props[k] || {}), enabled: e.target.checked };
        // a plane needs vertices to fold: give a bare one a grid
        if (k === 'cloth' && e.target.checked && x.props.mesh?.type === 'PlaneMesh' && !(x.props.mesh.subdivide_width > 4)) Object.assign(x.props.mesh, { subdivide_width: 31, subdivide_depth: 31 }); }
      if (k === 'cloth' && e.target.checked && n.props.mesh?.type !== 'PlaneMesh') toast('Cloth drapes best as a Plane with subdivisions (Mesh ▸ Subdivide width / depth). A closed mesh (sphere, box) crumples like an empty bag: give it Pressure to fill it with air.');
      markDirty();
    };
    body.appendChild(tog);
    if (on) {
      const st = h('<div class="muted gas-status" style="font-size:.9em;margin:2px 0 6px"></div>'); body.appendChild(st);
      let offs = []; const upd = () => { if (!st.isConnected) { offs.forEach((f) => f()); offs = []; return; } const r = softStatus(n.id); st.textContent = r.text; st.className = 'muted gas-status ' + r.state; };
      offs = [bus.on('soft-progress', upd)]; setTimeout(upd, 50);
      for (const f of fields) { const r = fieldRow(ids, f); if (r) body.appendChild(r); }
    }
    host.appendChild(section(title, body, { doc: 'soft-' + k, open: on }));
  }
}
function renderCollider(ids, n) {
  const c = n.props.collider || {}; const mode = c.mode || 'auto'; const eff = isCollider(n);
  const b = h(`<div><div class="prop"><label data-tip="Auto: a collider while it is visible (and the project's automatic colliders are on). On: always. Off: liquids, gas and particles pass through it." data-doc="colliders">Collider</label><div class="seg">${[['auto', 'Auto'], ['on', 'On'], ['off', 'Off']].map(([k, l]) => `<button data-m="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div><span></span></div>
    <div class="muted" style="font-size:.88em;margin:-2px 0 6px">${eff ? 'Blocks liquids, gas and particles (cyan outline in the viewport).' : 'Not a collider: simulations pass through it.'}</div></div>`);
  $$('[data-m]', b).forEach((x) => (x.onclick = () => { checkpoint(); for (const id of ids) { const p = node(id).props; p.collider = { ...(p.collider || {}), mode: x.dataset.m }; } markDirty(); }));
  for (const f of [
    { k: 'collider.friction', label: 'Friction', type: 'float', min: 0, max: 1, step: 0.01, tip: 'How much liquid slows down sliding over it.' },
    { k: 'collider.stickiness', label: 'Stickiness', type: 'float', min: 0, max: 5, step: 0.05, tip: 'Liquid clings to it (honey on a spoon).' },
    { k: 'collider.thickness', label: 'Thickness', type: 'float', min: 0, max: 1, step: 0.005, tip: 'Makes it act a little thicker: closes small gaps; thin open meshes (planes) get at least one cell.' }]) {
    if (!n.props.collider) n.props.collider = { mode: 'auto' };
    for (const id of ids) { const c2 = node(id).props.collider ||= { mode: 'auto' }; c2.friction ??= 0.1; c2.stickiness ??= 0; c2.thickness ??= 0; }   // the solver's defaults, shown (not NaN)
    const r = fieldRow(ids, { ...f }, {}); if (r) { if (!eff) r.classList.add('dim'); b.appendChild(r); }
  }
  host.appendChild(section('Collisions', b, { doc: 'colliders', open: eff || mode !== 'auto' }));
}

// ---------- Godot shaders on a mesh ----------
function renderShader(ids, n) {
  const sh = n.props.material?.shader || null;
  const kind = sh ? (sh.kind === 'preset' ? 'preset:' + sh.preset : sh.kind) : 'standard';
  const b = h(`<div><div class="prop"><label data-tip="Standard = Godot's StandardMaterial3D (works in every engine and in the path tracer). A Godot shader runs your own .gdshader code, a node graph or one of Whisk's effects." data-doc="shaders">Material</label><select data-a="kind">
    <option value="standard" ${kind === 'standard' ? 'selected' : ''}>StandardMaterial3D</option><option value="code" ${kind === 'code' ? 'selected' : ''}>Godot shader (.gdshader code)</option><option value="nodes" ${kind === 'nodes' ? 'selected' : ''}>Shader nodes</option>
    <optgroup label="Whisk effects">${Object.entries(WHISK_PRESETS).map(([k, p]) => `<option value="preset:${k}" ${kind === 'preset:' + k ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup></select><span></span></div></div>`);
  $('[data-a=kind]', b).onchange = (e) => {
    checkpoint(); const v = e.target.value;
    for (const id of ids) { const mm = node(id).props.material;
      if (v === 'standard') mm.shader = null;
      else if (v === 'code') mm.shader = { kind: 'code', code: mm.shader?.kind === 'code' ? mm.shader.code : CODE_TEMPLATE.replace('render_mode unshaded;', 'render_mode cull_back;'), unlit: false, texture: mm.shader?.texture || null };
      else if (v === 'nodes') mm.shader = { kind: 'nodes', graph: mm.shader?.graph || defaultShaderGraph(), unlit: false, texture: mm.shader?.texture || null };
      else { const pr = v.slice(7); mm.shader = { kind: 'preset', preset: pr, params: presetDefaults(pr), bind: { ...(WHISK_PRESETS[pr].bind || {}) }, unlit: false, texture: mm.shader?.texture || 'holo' }; } }
    markDirty();
  };
  if (sh) {
    const texIds = Object.keys(TEX).sort();
    const tx = h(`<div class="prop"><label data-tip="The texture the shader reads as its main picture (the first sampler2D). Whisk's kit textures are available.">Texture</label><select><option value="">None (white)</option>${texIds.map((t) => `<option ${t === sh.texture ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><span></span></div>`);
    $('select', tx).onchange = (e) => { checkpoint(); ids.forEach((id) => (node(id).props.material.shader.texture = e.target.value || null)); markDirty(); };
    b.appendChild(tx);
    const ul = h(`<div class="prop"><label data-tip="Unshaded: lights don't change it (glows, holograms). Off: shaded like a solid surface.">Unshaded</label><label><input type="checkbox" ${sh.unlit ? 'checked' : ''}>On</label><span></span></div>`);
    $('input', ul).onchange = (e) => { checkpoint(); ids.forEach((id) => (node(id).props.material.shader.unlit = e.target.checked)); markDirty(); }; b.appendChild(ul);
    if (sh.kind === 'preset') {
      for (const p of WHISK_PRESETS[sh.preset]?.params || []) {
        const v = sh.params?.[p.k] ?? p.def; let r;
        if (p.type === 'select') r = h(`<div class="prop"><label>${esc(p.label)}</label><select>${p.options.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span></span></div>`);
        else if (p.type === 'bool') r = h(`<div class="prop"><label>${esc(p.label)}</label><label><input type="checkbox" ${v ? 'checked' : ''}>On</label><span></span></div>`);
        else if (p.type === 'color') r = h(`<div class="prop"><label>${esc(p.label)}</label><input type="color" value="${v}"><span></span></div>`);
        else r = h(`<div class="prop"><label>${esc(p.label)}</label><input value="${v}"><span></span></div>`);
        const inp = $('select, input', r);
        const apply = (val) => { ids.forEach((id) => { const s2 = node(id).props.material.shader; s2.params = { ...(s2.params || {}), [p.k]: val }; }); };
        if (p.type === 'float' || p.type === 'int') numField(inp, { step: p.step || 0.05, min: p.min ?? -Infinity, max: p.max ?? Infinity, decimals: 3, onStart: () => checkpoint(), onChange: (x) => { apply(x); markDirty('doc-soft'); }, onEnd: () => markDirty() });
        else inp.onchange = () => { checkpoint(); apply(p.type === 'bool' ? inp.checked : inp.value); markDirty(); };
        b.appendChild(r);
      }
    }
    const row = h(`<div class="row wrap" style="margin-top:6px">${sh.kind === 'code' ? `<button data-a="code">${icon('code')}Edit code…</button>` : ''}${sh.kind === 'nodes' ? `<button data-a="nodes">${icon('workflow')}Edit nodes</button>` : ''}<button data-a="show">${icon('file-text')}Show .gdshader</button></div>`);
    const ce = $('[data-a=code]', row); if (ce) ce.onclick = () => ACT.editCode && ACT.editCode(n.id);
    const ne = $('[data-a=nodes]', row); if (ne) ne.onclick = () => ACT.openNodes && ACT.openNodes(n.id);
    $('[data-a=show]', row).onclick = () => ACT.showCode && ACT.showCode(n.id);
    b.appendChild(row);
    b.appendChild(h(`<div class="muted" style="font-size:.88em;margin-top:6px">${P.doc.target === 'godot' ? 'Exports to Godot as this exact .gdshader.' : P.doc.target === 'unreal' ? (() => { let r; try { r = gdToUnreal(shaderCode(sh, { unlit: !!sh.unlit })); } catch (e) { r = { ok: false, reason: e.message }; } return r.ok ? 'Unreal: translated to an Unreal material (HLSL Custom nodes, its uniforms as parameters); Blender gets its base colour and texture.' : `Unreal and Blender get its base colour and texture (${esc(r.reason)}); the .gdshader still exports to Godot.`; })() : 'Unreal and Blender get its base colour and texture as a standard material (shader code has no equivalent there); the .gdshader file still exports to Godot.'} The path tracer shows its main texture.</div>`));
  }
  host.appendChild(section('Shader', b, { doc: 'shaders' }));
}
