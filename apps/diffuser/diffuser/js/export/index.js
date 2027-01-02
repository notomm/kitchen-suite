// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// File › Export: plans what each target gets (1:1, converted, baked, left out), asks first when
// anything is not 1:1 ("I will convert it, but I can't assure it will work."), then writes it.
import { $, $$, h, esc, icon, toast, openDialog, T } from '../ui.js';
import { P, nodes, TARGETS } from '../doc.js';
import { bridge } from '../bridge.js';
import { bus } from '../state.js';
import { currentLightmap, setExternalRender, colliderNodes } from '../viewport.js';
import { lightmapFloats } from '../lightmap.js';
import { exportGodot } from './godot.js';
import { blenderInputs, runBlender, exportBlender } from './blender.js';
import { clipsOf } from '../importers.js';
import { OutDir, safeFile, writeEXR } from './common.js';
import { sceneGLB } from './scene3.js';
import * as THREE from 'three';
import { postSettings } from '../post.js';
import { giSettings } from '../lightingui.js';
import { adjustOn } from '../screenfx.js';
import { unrealShaders, unrealNiagara, niagaraBlocker, niagaraBuildSheet, NIAGARA_SPAWN_HLSL, NIAGARA_UPDATE_HLSL, SPRITE_MATERIAL_HLSL, SHADERS_PY, NIAGARA_PY, REAPPLY_NIAGARA_PY, NIAGARA_TEMPLATE } from './unrealfx.js';
import { cloudSettings } from '../clouds.js';
import { furNodes } from '../fur.js';
import { SCATTER_UNREAL_PY, hasScatter } from './scatterexport.js';
import { FUR_PY, furHLSL, unrealFur } from './furexport.js';

export const EXPORTS = {
  godot: { label: 'Godot 4 project…', short: 'Godot 4', icon: 'gamepad-2', tip: 'A Godot 4 project folder: GPUParticles3D, .gdshader, AnimationPlayer, WorldEnvironment, all 1:1.' },
  unreal: { label: 'Unreal Engine 5…', short: 'Unreal Engine 5', icon: 'box', tip: 'glTF scene, Alembic particle caches (Geometry Cache), OpenVDB volumes (Sparse Volume Textures) and an import script.' },
  blender: { label: 'Blender (.blend)…', short: 'Blender', icon: 'circle-dot', tip: 'A .blend built by your Blender: Cycles, lights, cameras, particle caches, volumes.' },
  houdini: { label: 'Houdini (.abc + .vdb)…', short: 'Houdini', icon: 'wind', tip: 'Alembic for geometry, animation and particles; OpenVDB for gas.' },
  gltf: { label: 'glTF scene (.glb)…', short: 'glTF', icon: 'package', tip: 'One .glb with meshes, lights, cameras, animation, particle caches and liquids (one mesh per frame).' },
  whisk: { label: 'Whisk kit (.wsk)…', short: 'Whisk', icon: 'package', tip: 'A .wsk for Whisk: Whisk pieces and levels go back exactly, other meshes become Whisk pieces.' },
  fbx: { label: 'FBX (via Blender)…', short: 'FBX', icon: 'box', tip: 'One .fbx written by your Blender: meshes, cameras, lights, animation, particle caches, liquids as one mesh per frame.' },
};
// Unreal export choices (update 6): particles as live Niagara systems or baked caches, Godot shaders translated or base colour only
export const unrealOptions = () => ({ particles: 'niagara', shaders: 'translate', ...(P.doc.export?.unreal || {}) });
// what happens to each thing, before anything is written
export function planExport(target) {
  const rows = []; const add = (fate, what, note) => rows.push([fate, what, note]);
  const N = Object.values(nodes()); const has = (t) => N.filter((n) => n.type === t);
  const shaders = has('MeshInstance3D').filter((n) => n.props.material?.shader); const lm = !!currentLightmap();
  const liq = has('FluidDomain3D'); const liqBaked = liq.filter((n) => P.doc.bake?.items?.['liquid/' + n.id]).length;
  const liqNote = liqBaked < liq.length ? ' Not baked: the live preview\'s coarse surface is used (bake it first for the smooth one).' : '';
  const parts = has('GPUParticles3D'), gas = has('GasVolume3D'), forces = N.filter((n) => /^GPUParticles(Attractor|Collision)/.test(n.type));
  const anims = P.doc.animations.length; const valTracks = P.doc.animations.flatMap((a) => a.tracks).filter((t) => t.type === 'value' && t.prop !== 'visible').length;
  if (target === 'whisk') {
    const kitA = Object.values(P.doc.assets).filter((a) => a.kind === 'wsk'); const lvs = N.filter((n) => n.props?.whisk?.level);
    const meshes = N.filter((n) => n.visible !== false && (n.type === 'MeshInstance3D' || (n.type === 'Instance' && P.doc.assets[n.props.asset]?.kind !== 'wsk')));
    if (kitA.length) add('native', `${kitA.length} Whisk kit(s)`, 'Pieces, textures, shaders, imported meshes and animations written back as Whisk saved them.');
    if (lvs.length) add('native', `${lvs.length} level(s)`, 'Rebuilt from their tiles as they are now (snapped to the grid).');
    if (meshes.length) add('convert', `${meshes.length} mesh node(s)`, 'Become Whisk pieces of imported meshes (colour or base texture per material), centred on their own origin.');
    if (anims) add('convert', 'Animation', 'Each converted node\'s own movement in the current animation becomes a Whisk animation of its piece.');
    const fx = N.filter((n) => /Particles|Gas|Fluid|Light3D|Camera3D/.test(n.type)); if (fx.length) add('skip', `${fx.length} effect/light/camera node(s)`, 'No place in a Whisk kit.');
    if (P.doc.world.background === 'hdri' || ['ao', 'ssr', 'fog'].some((k) => P.doc.world[k]?.enabled)) add('skip', 'World', 'Whisk has no environment settings.');
    return rows;
  }
  if (target === 'godot') {
    add('native', 'Scene, meshes, materials, lights, cameras', 'Godot nodes, 1:1.');
    if (N.some((n) => n.type === 'AreaLight3D')) add('convert', 'Area lights', 'Godot has no area light: SpotLight3D at 89° with soft shadows (Light Size = half the rectangle).');
    if (parts.length) add('native', `${parts.length} particle effect(s)`, 'GPUParticles3D + ParticleProcessMaterial, 1:1.');
    if (forces.length) add('native', `${forces.length} attractor/collider node(s)`, '1:1.');
    if (has('Wind3D').length) add('convert', `${has('Wind3D').length} wind node(s)`, 'Area3D with wind: live SoftBody3D cloth feels it (steady, no gusts); liquids, and cloth and hair set to Baked, already carry it.');
    if (furNodes().length) add('native', `${furNodes().length} fur coat(s)`, 'Live, with the same shader: wind, swing and lighting.');
    if (hasScatter()) add('native', `${has('Scatter3D').length} scatter(s)`, 'MultiMeshes with the same wind: thousands of copies for a few draw calls.');
    if (parts.some((n) => n.props.process?.collision_mode && n.props.process.collision_mode !== 'disabled') && colliderNodes().length) add('convert', 'Collider meshes (particles)', 'A GPUParticlesCollisionSDF3D around them: press "Bake SDF" on it once in Godot.');
    if (shaders.length) add('native', `${shaders.length} shader(s)`, '.gdshader files, 1:1.');
    if (anims) add('native', `${anims} animation(s)`, 'AnimationPlayer, 1:1.');
    if (gas.length) add('bake', `${gas.length} gas simulation(s)`, 'Flipbook frames drawn by a ray-marching .gdshader (Godot has no simulated gas).');
    if (liq.length) add('bake', `${liq.length} liquid(s)`, 'A .glb with one mesh per frame, shown in turn by a small script (also in the editor), and a refracting liquid .gdshader. Godot has no liquid simulation.' + liqNote);
    if (lm) add('convert', 'Baked lighting', 'A light map on UV2 applied by a small script and shader (Godot\'s LightmapGI is rebuilt by Godot itself).');
  } else {
    const viaBlender = target === 'blender' || target === 'houdini' || target === 'unreal' || target === 'fbx';
    add('convert', 'Scene, meshes, materials, cameras', target === 'gltf' ? 'glTF.' : 'Through glTF; materials become standard (PBR) materials.');
    if (N.some((n) => n.type === 'AreaLight3D')) add('convert', 'Area lights', target === 'blender' ? 'Blender Area lights (rectangle).' : target === 'unreal' ? 'Rect Lights (made by import_to_unreal.py from the imported spots).' : 'glTF has no area lights: wide spot lights (the rectangle is in manifest.json).');
    if (N.some((n) => /Light3D$/.test(n.type))) add('convert', 'Lights', target === 'blender' ? 'Strengths converted to Blender\'s watts.' : 'Strengths converted; check them in the target.');
    if (anims) add('bake', `${anims > 1 ? 'The current animation' : 'The animation'}`, 'Sampled once per frame, so Godot easing and curves are kept exactly; other animations are left out.');
    const multi = N.filter((n) => n.type === 'Instance' && clipsOf(n.props.asset, n.props.piece).length > 1);
    if (multi.length && target !== 'gltf') add('convert', `${multi.length} character(s) with several clips`, 'The scene carries the current clip; characters/<name>.glb next to it has every clip' + (target === 'unreal' ? ' (imported as a Skeletal Mesh with its Anim Sequences).' : target === 'blender' ? ' (actions in the .blend, in a collection left out of the scene).' : '.'));
    else if (multi.length) add('convert', `${multi.length} character(s) with several clips`, 'Only the current clip is in the .glb: export to Godot, Blender or Unreal for every clip.');
    if (valTracks) add('convert', `${valTracks} property track(s)`, 'Colours, energies and other property keys are not carried by glTF: they are left out.');
    const UO = unrealOptions(); const live = target === 'unreal' && UO.particles === 'niagara' ? parts.filter((n) => n.visible !== false && !niagaraBlocker(n)) : [];
    if (live.length) add('convert', `${live.length} particle effect(s) as Niagara`, 'Live Niagara systems from the Diffuser template (build it once in Unreal from the build sheet in the export folder); their baked caches come too, as the fallback.');
    if (parts.length > live.length) add('bake', `${parts.length - live.length} particle effect(s)`, target === 'unreal' ? (UO.particles === 'niagara' ? 'Collisions, attractors, mesh particles, liquid drops and effects with timeline keys stay baked: ' : '') + 'Mesh caches written as Alembic (Geometry Cache) by Blender, or as glTF morph targets without it.' : target === 'houdini' ? 'Mesh caches in the Alembic file.' : 'Mesh caches (shape keys): positions and sizes per frame.');
    if (forces.length) add('skip', `${forces.length} attractor/collider node(s)`, 'Their effect is already in the particle caches.');
    if (has('Wind3D').length) add('skip', `${has('Wind3D').length} wind node(s)`, 'Their effect is already in the baked liquids, cloth and hair.');
    if (hasScatter()) add(['unreal', 'blender'].includes(target) ? 'native' : 'convert', `${has('Scatter3D').length} scatter(s)`, target === 'unreal' ? 'Hierarchical Instanced Static Meshes, placed in the open level by the script. Still: no wind.' : target === 'blender' ? 'Instances: one model of each kind in memory. Still: no wind.' : 'One object per copy, sharing their meshes. Still: no wind.');
    if (furNodes().length) add('convert', `${furNodes().length} fur coat(s)`, target === 'unreal' ? 'Live: a layered mesh with a material that moves in the wind (its parameters stay editable).' : target === 'blender' ? "Blender's own hair particles, still." : 'Ribbons, still (engines without a fur shader).');
    if (parts.some((n) => (n.props.material?.pixel_snap || 0) > 0)) add('convert', 'Pixel snap', 'A Godot shader: the caches keep the exact motion and the pixel sprites come as PNGs in sprites/ (set their filter to Nearest in the target), but positions are not snapped to the pixel grid.');
    if (shaders.length) add('convert', `${shaders.length} Godot shader(s)`, target === 'unreal' && unrealOptions().shaders === 'translate' ? 'Translated to Unreal materials (HLSL Custom nodes, parameters, textures, World Position Offset); a shader that can\'t be translated keeps its base colour or texture (the report says why).' : 'Become their base colour or texture: shader code has no equivalent here.');
    if (gas.length) add(target === 'gltf' ? 'skip' : 'bake', `${gas.length} gas simulation(s)`, target === 'gltf' ? 'glTF has no volumes: export to Blender, Unreal or Houdini for .vdb.' : `OpenVDB sequences (density${gas.some((g) => g.props.mode === 'fire') ? ', temperature' : ''})${target === 'unreal' ? ' for Sparse Volume Textures (UE 5.3+)' : ''}.`);
    if (liq.length) add('bake', `${liq.length} liquid(s)`, (target === 'gltf' ? 'One mesh per frame, switched by a stepped animation (glTF can\'t change a mesh\'s shape over time).' : target === 'fbx' ? 'One mesh per frame, switched by stepped scale keys.' : target === 'blender' ? 'An Alembic mesh cache next to the .blend (Mesh Sequence Cache), with a Principled liquid material.' : target === 'houdini' ? 'In the Alembic file (changing topology), plus OpenVDB level sets ("surface") per frame.' : 'Alembic Geometry Cache, plus OpenVDB level sets per frame.') + liqNote);
    if (lm) add('convert', 'Baked lighting', target === 'unreal' ? 'Light-map UVs go on UV channel 1; the light map itself comes as .exr (Unreal bakes its own).' : 'Light-map UVs on the second UV set; the light map as .exr.');
    if (target === 'houdini' || target === 'blender') add('convert', 'USD', `Blender also writes the scene as .usda (geometry, cameras, lights, the animation) for ${target === 'houdini' ? 'Solaris' : 'USD pipelines (Omniverse, Unreal\'s USD Stage)'}.`);
    if (viaBlender) add(bridge.native ? 'native' : 'skip', 'Blender', bridge.native ? 'Your Blender is used to build the file (Preferences › Blender). Without it, the folder has a script to finish by hand.' : 'Needs the desktop app.');
  }
  const blown = N.filter((n) => n.type === 'MeshInstance3D' && n.props.inflate?.enabled).length; if (blown) add('bake', T('inflate.plan', { n: blown }), T('inflate.plan_note'));
  const off = N.filter((n) => n.render === false).length; if (off) add(target === 'godot' || target === 'blender' || target === 'unreal' ? 'convert' : 'skip', T('render.plan', { n: off }), T('render.plan_' + ({ godot: 'godot', blender: 'blender', unreal: 'unreal' }[target] || 'other')));
  // 0.7: HDRI and the Material-shading post effects
  const W = P.doc.world; const hd = W.background === 'hdri'; const post = ['ao', 'ssr', 'fog'].filter((k) => W[k]?.enabled); const camDof = has('Camera3D').filter((n) => n.props.dof).length;
  const PN = { ao: 'ambient occlusion', ssr: 'reflections', fog: 'fog' };
  if (target === 'godot') {
    if (hd) add(W.hdri?.blur > 0.02 && W.hdri?.visible !== false ? 'convert' : 'native', 'HDRI', 'A PanoramaSkyMaterial with the original file; light and reflections from the sky.' + (W.hdri?.blur > 0.02 && W.hdri?.visible !== false ? ' Godot has no background blur: it shows sharp.' : ''));
    if (post.length) add(post.includes('ao') ? 'convert' : 'native', post.map((k) => PN[k]).join(', '), 'Environment SSAO / SSR / Volumetric Fog' + (W.fog?.enabled && W.fog.height_falloff > 0 ? ' (height fog: a world FogVolume with a FogMaterial)' : '') + (post.includes('ao') ? '; AO radius and intensity converted to Godot\'s scale.' : '.'));
    if (camDof) add('convert', 'Depth of field', 'CameraAttributesPractical: blur distances set from the focus distance and f-stop.');
  } else if (target === 'blender') {
    if (hd) add('native', 'HDRI', 'An Environment Texture in the World, with the same rotation and strength.' + (W.hdri?.blur > 0.02 && W.hdri?.visible !== false ? ' No background blur in Blender.' : ''));
    if (post.length) add('convert', post.map((k) => PN[k]).join(', '), 'EEVEE ambient occlusion and screen-space reflections; fog as a world volume (no height falloff). Cycles computes these for real.');
  } else if (target === 'unreal' || target === 'houdini') {
    if (hd) add('convert', 'HDRI', target === 'unreal' ? 'Imported as a cube texture for a Sky Light.' : 'The .hdr / .exr file is in the folder (hdri/).');
    if (post.length) add(target === 'unreal' ? 'convert' : 'skip', post.map((k) => PN[k]).join(', '), target === 'unreal' ? 'In the Post Process Volume (AO, reflections) and an Exponential Height Fog.' : 'Screen effects of Diffuser\'s viewport: set them in the target.');
  } else if (hd || post.length) add('skip', [hd && 'HDRI', ...post.map((k) => PN[k])].filter(Boolean).join(', '), 'glTF and FBX have no environment or screen effects.');
  // 0.13: screen shaders, sky shader, Adjustments, global illumination
  const sfx = (W.screen_fx || []).filter((e) => e.enabled !== false); const G = giSettings(W);
  if (target === 'godot') {
    if (sfx.length) add('native', `${sfx.length} screen shader(s)`, 'Full-screen ColorRects on a CanvasLayer and full-screen quads, with their parameters; credits in diffuser/shaders/CREDITS.txt.');
    if (W.sky_shader) add('native', 'Sky shader', 'A Sky with its ShaderMaterial.');
    if (adjustOn(W)) add('native', 'Adjustments', 'Environment › Adjustments.');
    if (G.mode !== 'none') add(G.mode === 'sdfgi' ? 'native' : 'convert', 'Global illumination', G.mode === 'sdfgi' ? 'Environment › SDFGI.' : G.mode === 'voxelgi' ? 'A VoxelGI node: press Bake on it in Godot.' : G.lightmap_engine === 'godot' ? 'A LightmapGI node: press Bake Lightmaps in Godot.' : 'Diffuser\'s light map (see Baked lighting).');
  } else if (target === 'unreal') {
    add('convert', 'World', 'A Post Process Volume (exposure, bloom, AO, reflections, GI method, colour grading), height fog and a Sky Light; details in the report.');
    if (sfx.length || W.sky_shader) add('skip', [sfx.length && `${sfx.length} screen shader(s)`, W.sky_shader && 'sky shader'].filter(Boolean).join(', '), 'Godot-only shaders: Unreal can\'t run them.');
    if (G.mode !== 'none') add('convert', 'Global illumination', G.mode === 'lightmap' ? 'Static lights; Build Lighting in Unreal.' : 'Lumen.');
  } else if (target === 'blender' && G.mode !== 'none') add('convert', 'Global illumination', 'Cycles computes bounce light by itself; EEVEE needs an Irradiance Volume, which the export does not make.');
  if (target !== 'godot' && target !== 'unreal' && (sfx.length || W.sky_shader || adjustOn(W))) add('skip', [sfx.length && `${sfx.length} screen shader(s)`, W.sky_shader && 'sky shader', adjustOn(W) && 'Adjustments'].filter(Boolean).join(', '), target === 'blender' ? 'Godot shaders don\'t run in Blender; Adjustments: use the Compositor.' : 'Not carried by this format.');
  if (P.doc.target !== target && !(target === 'houdini' || target === 'gltf') && P.doc.target) add('convert', 'Build for', `This project is built for ${TARGETS[P.doc.target].label}: what is marked "convert" or "bake" in the Inspector applies.`);
  return rows;
}
const FATE = { native: ['1:1', 'native'], convert: ['convert', 'convert'], bake: ['bake', 'bake'], skip: ['left out', 'skip'] };

export async function exportDialog(target) {
  const ex = EXPORTS[target]; const rows = planExport(target);
  const lossy = rows.some((r) => r[0] === 'convert' || r[0] === 'skip' || r[0] === 'bake');
  const ok = await new Promise((res) => {
    const d = openDialog(`<h3>Export to ${esc(ex.short)}</h3><p class="expl">${esc(ex.tip)}</p>
      <table class="plan">${rows.map(([f, w, n]) => `<tr><td><span class="badge ${FATE[f][1]}">${FATE[f][0]}</span></td><td><b>${esc(w)}</b><div class="muted">${esc(n)}</div></td></tr>`).join('')}</table>
      ${target === 'unreal' ? unrealOptionsHTML() : ''}
      ${lossy ? '<p class="warn-t" style="margin-top:10px"><b>I will convert it, but I can\'t assure it will work.</b></p>' : ''}
      <div class="btns"><button data-a="no">Cancel</button><button class="primary" data-a="yes">${icon('download')}${lossy ? 'Convert and export' : 'Export'}</button></div>`, { wide: true, onKey: (e) => { if (e.key === 'Escape') { d.close(); res(false); } } });
    $('[data-a=no]', d.card).onclick = () => { d.close(); res(false); };
    $('[data-a=yes]', d.card).onclick = () => { d.close(); res(true); };
    $$('[data-uo]', d.card).forEach((sel) => { sel.onchange = () => { P.doc.export = { ...(P.doc.export || {}), unreal: { ...unrealOptions(), [sel.dataset.uo]: sel.value } }; P.dirty = true; d.close(); res('again'); }; });
  });
  if (ok === 'again') return exportDialog(target);   // the plan changes with the choice
  if (!ok) return null;
  let folder = '/export';
  if (target === 'gltf' || target === 'fbx') { folder = target === 'fbx' && !bridge.native ? '/export' : null; }
  else if (bridge.native) { folder = await bridge.chooseFolder(`Choose where to put the ${ex.short} export`); if (!folder) return null; }
  return runExport(target, folder);
}
function unrealOptionsHTML() {
  const O = unrealOptions(); const sel = (k, opts) => `<select data-uo="${k}">${opts.map(([v, l]) => `<option value="${v}" ${O[k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `<div class="row" style="gap:14px;margin-top:10px;flex-wrap:wrap"><label class="row" style="gap:6px">Particles ${sel('particles', [['niagara', 'Niagara (live, with baked fallback)'], ['baked', 'Baked caches only']])}</label>
    <label class="row" style="gap:6px">Godot shaders ${sel('shaders', [['translate', 'Translate to Unreal materials'], ['basic', 'Base colour / texture only']])}</label></div>`;
}
let busy = false;
export async function runExport(target, folder, { quiet = false } = {}) {
  if (busy) { toast('An export is already running.'); return null; } busy = true;
  const report = []; const prog = toastProgress(`Exporting to ${EXPORTS[target].short}…`);
  const onProgress = (m) => prog.set(m);
  setExternalRender(() => true);   // the viewport rests while the GPU and the page work on the export
  try {
    let res;
    if (target === 'godot') res = await exportGodot(folder, { onProgress, report });
    else if (target === 'blender') res = await exportBlender(folder, { onProgress, report });
    else if (target === 'unreal') res = await exportUnreal(folder, { onProgress, report });
    else if (target === 'houdini') res = await exportHoudini(folder, { onProgress, report });
    else if (target === 'gltf') res = await exportGLTF({ onProgress, report });
    else if (target === 'fbx') res = await exportFBX(folder, { onProgress, report });
    else if (target === 'whisk') { const { exportWhisk } = await import('./whisk.js'); res = await exportWhisk(folder, { onProgress, report }); }
    prog.done();
    P.doc.export = { ...(P.doc.export || {}), last: { target, dir: res.dir, at: new Date().toISOString() } };
    if (!quiet) {
      const t = toast(`Exported to ${esc(EXPORTS[target].short)}: ${res.files} file(s), ${(res.bytes / 1048576).toFixed(1)} MB.${bridge.native && res.dir ? ' <a data-a="show">Show in folder</a>' : ''}`);
      const a = t?.querySelector?.('[data-a=show]'); if (a) a.onclick = () => bridge.showInFolder(res.dir + '/' + (res.main || ''));
      const warn = report.filter((r) => r[0] === 'skip' || r[0] === 'convert'); if (warn.length) setTimeout(() => toast(warn.map((r) => `${esc(r[1])}: ${esc(r[2])}`).join('<br>'), 'warn'), 400);
    }
    bus.emit('exported', { target, ...res, report });
    return { ...res, report };
  } catch (e) { prog.done(); console.error(e); toast(`The export stopped: ${esc(e.message)}`, 'warn'); return null; }
  finally { busy = false; setExternalRender(null); }
}
function toastProgress(text) {
  const el = h(`<div class="export-prog"><div class="row">${icon('loader')}<b>${esc(text)}</b></div><div class="muted" data-m>Starting…</div></div>`); document.body.appendChild(el);
  return { set: (m) => { $('[data-m]', el).textContent = m; }, done: () => el.remove() };
}

// ---------- Unreal ----------
const UNREAL_SCRIPT = String.raw`# Diffuser -> Unreal Engine 5. In the Unreal Editor: enable the "Python Editor Script Plugin",
# then Tools > Execute Python Script... and pick this file. Everything is imported into
# /Game/Diffuser/<scene name>: the glTF scene, particle caches (Alembic -> Geometry Cache),
# volumes (OpenVDB -> Sparse Volume Texture, Unreal 5.3+) and the light map texture.
import unreal, os, json
HERE = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(HERE, 'manifest.json')))
DEST = globals().get('KITCHEN_DEST') or '/Game/Diffuser/' + M.get('file', 'scene')   # Kitchen Easy Import chooses the folder
PLACE = globals().get('KITCHEN_PLACE', True)     # put lights, fog and live effects into the open level
SCENE = not globals().get('KITCHEN_DEST')        # Kitchen Easy Import puts the scene together itself
tools = unreal.AssetToolsHelpers.get_asset_tools()
LEVEL = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)

def plain(name):   # asset names have no spaces or signs
    return ''.join(c if c.isalnum() or c == '_' else '_' for c in str(name))

def stem(f):   # the name Unreal gives an imported file: spaces and signs become _
    return ''.join(c if c.isalnum() or c in '_-+' else '_' for c in os.path.splitext(os.path.basename(f))[0])

class Made(dict):
    """Materials by slot name: Unreal may have changed the signs in it."""
    def __setitem__(self, k, v): dict.__setitem__(self, plain(k), v)
    def __getitem__(self, k): return dict.__getitem__(self, plain(k))
    def __contains__(self, k): return dict.__contains__(self, plain(k))

def make_asset(name, folder, kind, factory):
    """The asset with this name, made when it is not there. An old material is emptied and filled again, so what uses it keeps working."""
    name = plain(name); path = folder + '/' + name
    if not unreal.EditorAssetLibrary.does_asset_exist(path):
        return tools.create_asset(name, folder, kind, factory)
    a = unreal.load_asset(path)
    if isinstance(a, unreal.Material):
        unreal.MaterialEditingLibrary.delete_all_material_expressions(a)
        for k, v in (('blend_mode', unreal.BlendMode.BLEND_OPAQUE), ('shading_model', unreal.MaterialShadingModel.MSM_DEFAULT_LIT), ('two_sided', False)):
            a.set_editor_property(k, v)
    return a

def wear(mesh, made):   # puts materials on the slots with their names. Unreal hands out copies of the slots: changing one changes nothing by itself
    static = isinstance(mesh, unreal.StaticMesh); slots = list(mesh.get_editor_property('static_materials' if static else 'materials')); hit = False
    for i, sl in enumerate(slots):
        nm = str(sl.get_editor_property('material_slot_name'))
        if nm not in made:
            continue
        hit = True
        if static:
            mesh.set_material(i, made[nm])
        else:
            sl.set_editor_property('material_interface', made[nm]); slots[i] = sl
    if hit and not static:
        mesh.set_editor_property('materials', slots)
    if hit:
        unreal.EditorAssetLibrary.save_loaded_asset(mesh)
    return hit
def task(path, dest, options=None):
    t = unreal.AssetImportTask()
    t.filename = path; t.destination_path = dest; t.automated = True; t.save = True; t.replace_existing = True
    if options is not None:
        t.options = options
    return t

tasks = [task(os.path.join(HERE, 'scene.glb'), DEST + '/Scene')]
for f in M.get('alembic', []):
    o = unreal.AbcImportSettings()
    try:
        o.import_type = unreal.AlembicImportType.GEOMETRY_CACHE
        o.conversion_settings.preset = unreal.AbcConversionPreset.MAYA   # Alembic is Y-up, metres
        o.conversion_settings.scale = unreal.Vector(100.0, -100.0, 100.0)
    except Exception as e:
        unreal.log_warning('Diffuser: Alembic settings: %s' % e)
    tasks.append(task(os.path.join(HERE, f), DEST + '/Particles', o))
for g in M.get('gas', []):
    d = os.path.join(HERE, 'volumes', g['name'])
    if os.path.isdir(d):
        files = sorted(x for x in os.listdir(d) if x.endswith('.vdb'))
        if files:
            tasks.append(task(os.path.join(d, files[0]), DEST + '/Volumes'))
for c in M.get('characters', []):   # every clip of an imported character: Skeletal Mesh + Anim Sequences
    tasks.append(task(os.path.join(HERE, c['file']), DEST + '/Characters/' + c['name']))
if M.get('lightmap'):
    tasks.append(task(os.path.join(HERE, 'lightmap.exr'), DEST + '/Textures'))
hdri_tasks = []
if os.path.isdir(os.path.join(HERE, 'hdri')):
    for x in sorted(os.listdir(os.path.join(HERE, 'hdri'))):
        hdri_tasks.append(task(os.path.join(HERE, 'hdri', x), DEST + '/Sky')); tasks.append(hdri_tasks[-1])
tools.import_asset_tasks(tasks)
# the HDRI (imported as a cube texture) lights the level through a Sky Light
for t in hdri_tasks if PLACE else []:
    try:
        cube = unreal.load_asset(t.imported_object_paths[0])
        sky = LEVEL.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 0)); sky.set_actor_label('Diffuser HDRI Sky Light')
        c = sky.get_component_by_class(unreal.SkyLightComponent)
        c.set_editor_property('source_type', unreal.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP); c.set_editor_property('cubemap', cube)
        c.set_editor_property('intensity', float(M.get('world', {}).get('hdri', {}).get('energy', 1)))
    except Exception as e:
        unreal.log_warning('Diffuser: HDRI sky light: %s' % e)
# the world (Diffuser 0.13): an unbound Post Process Volume, height fog, global illumination, light mobility
def diffuser_world():
    W = M.get('unreal_world')
    if not W or not PLACE:
        return
    def val(v):
        if isinstance(v, dict) and 'enum' in v:
            return getattr(getattr(unreal, v['enum']), v['value'])
        if isinstance(v, list) and len(v) == 4:
            return unreal.Vector4(*[float(x) for x in v])
        if isinstance(v, list) and len(v) == 3:
            return unreal.LinearColor(float(v[0]), float(v[1]), float(v[2]), 1.0)
        return v
    ppv = LEVEL.spawn_actor_from_class(unreal.PostProcessVolume, unreal.Vector(0, 0, 0)); ppv.set_actor_label('Diffuser World')
    ppv.set_editor_property('unbound', True)
    st = ppv.get_editor_property('settings')
    for k, v in W.get('post', {}).items():
        try:
            st.set_editor_property(k, val(v)); st.set_editor_property('override_' + k, True)
        except Exception as e:
            unreal.log_warning('Diffuser: post process %s: %s' % (k, e))
    ppv.set_editor_property('settings', st)
    F = W.get('fog')
    if F:
        fog = LEVEL.spawn_actor_from_class(unreal.ExponentialHeightFog, unreal.Vector(0, 0, F.get('height', 0) * 100)); fog.set_actor_label('Diffuser Fog')
        c = fog.get_component_by_class(unreal.ExponentialHeightFogComponent)
        for k, v in (('fog_density', F['density']), ('fog_height_falloff', F['falloff']), ('volumetric_fog', True), ('volumetric_fog_extinction_scale', F.get('extinction', 1.0))):
            try:
                c.set_editor_property(k, v)
            except Exception as e:
                unreal.log_warning('Diffuser: fog %s: %s' % (k, e))
        for k in ('fog_inscattering_luminance', 'fog_inscattering_color'):   # 5.1+ / older
            try:
                c.set_editor_property(k, unreal.LinearColor(*F['color'], 1.0)); break
            except Exception:
                pass
        try:
            c.set_editor_property('volumetric_fog_albedo', unreal.Color(*[int(round(x * 255)) for x in F['albedo']], 255))
        except Exception as e:
            unreal.log_warning('Diffuser: fog albedo: %s' % e)
    A = W.get('ambient')
    if A:
        sky = LEVEL.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 0)); sky.set_actor_label('Diffuser Ambient Sky Light')
        c = sky.get_component_by_class(unreal.SkyLightComponent)
        c.set_editor_property('source_type', unreal.SkyLightSourceType.SLS_CAPTURED_SCENE); c.set_editor_property('intensity', float(A['intensity']))
        c.set_editor_property('light_color', unreal.Color(*[int(round(x * 255)) for x in A['color']], 255))
        try:   # with no sky to capture, the ambient colour comes from below
            c.set_editor_property('real_time_capture', bool(W.get('sky_atmosphere')))
            c.set_editor_property('lower_hemisphere_is_black', False); c.set_editor_property('lower_hemisphere_color', unreal.LinearColor(*A['color_linear'], 1.0))
        except Exception as e:
            unreal.log_warning('Diffuser: sky light: %s' % e)
    if W.get('sky_atmosphere'):
        sa = LEVEL.spawn_actor_from_class(unreal.SkyAtmosphere, unreal.Vector(0, 0, 0)); sa.set_actor_label('Diffuser Sky Atmosphere')
    CL = W.get('clouds')
    if CL:   # Unreal's own volumetric clouds; their look comes from the cloud material, so the rest is a hint
        vc = LEVEL.spawn_actor_from_class(unreal.VolumetricCloud, unreal.Vector(0, 0, 0)); vc.set_actor_label('Diffuser Clouds')
        c = vc.get_component_by_class(unreal.VolumetricCloudComponent)
        for k, v in (('layer_bottom_altitude', float(CL['bottom_km'])), ('layer_height', float(CL['height_km']))):
            try:
                c.set_editor_property(k, v)
            except Exception as e:
                unreal.log_warning('Diffuser: clouds %s: %s' % (k, e))
        unreal.log('Diffuser: clouds: coverage %.2f, density %.2f, wind %d deg at %.1f m/s. Set them in a Material Instance of the cloud material.' % (CL['coverage'], CL['density'], CL['wind_dir'], CL['wind_speed']))
    if W.get('static_lights'):
        for a in LEVEL.get_all_level_actors():
            if isinstance(a, unreal.Light):
                try:
                    a.root_component.set_mobility(unreal.ComponentMobility.STATIC)
                except Exception as e:
                    unreal.log_warning('Diffuser: light mobility: %s' % e)
        unreal.log('Diffuser: lights are Static: use Build > Build Lighting Only for the baked light.')
try:
    diffuser_world()
except Exception as e:
    unreal.log_warning('Diffuser: world: %s' % e)
# AreaLight3D (glTF has no area lights, so it arrives as a wide Spot Light): swapped for a Rect Light with the same
# transform, intensity and colour, and the rectangle's size (Diffuser metres -> Unreal centimetres)
def diffuser_area_lights():
    areas = [L for L in M.get('lights', []) if L.get('area')]
    if not areas or not SCENE:
        return
    actors = LEVEL.get_all_level_actors()
    for L in areas:
        spot = next((a for a in actors if isinstance(a, unreal.SpotLight) and L['light'] in a.get_actor_label()), None)
        if spot is None:
            unreal.log_warning('Diffuser: area light %s: place the imported scene in the level and run this script again; it becomes a Rect Light.' % L['name'])
            continue
        rect = LEVEL.spawn_actor_from_class(unreal.RectLight, spot.get_actor_location(), spot.get_actor_rotation())
        rect.set_actor_label(L['name'] + ' (Rect Light)')
        rc = rect.get_component_by_class(unreal.RectLightComponent); sc = spot.get_component_by_class(unreal.SpotLightComponent)
        rc.set_editor_property('source_width', L['area']['width'] * 100.0); rc.set_editor_property('source_height', L['area']['height'] * 100.0)
        try:
            rc.set_editor_property('intensity', sc.get_editor_property('intensity')); rc.set_editor_property('light_color', sc.get_editor_property('light_color'))
        except Exception as e:
            unreal.log_warning('Diffuser: area light %s intensity: %s' % (L['name'], e))
        LEVEL.destroy_actor(spot)
try:
    diffuser_area_lights()
except Exception as e:
    unreal.log_warning('Diffuser: area lights: %s' % e)
# "Show in renders" off in Diffuser: hidden in the game (and in renders), still there in the editor
def diffuser_hidden():
    names = set(M.get('hidden_in_renders', []))
    if not names or not SCENE:
        return
    done = set()
    for a in LEVEL.get_all_level_actors():
        lb = a.get_actor_label()
        if lb in names:
            a.set_actor_hidden_in_game(True); done.add(lb)
    if done:
        unreal.log('Diffuser: hidden in game: %s' % ', '.join(sorted(done)))
    else:
        unreal.log_warning('Diffuser: place the imported scene in the level and run this script again: the objects left out of renders are hidden in game then.')
try:
    diffuser_hidden()
except Exception as e:
    unreal.log_warning('Diffuser: hidden objects: %s' % e)
# PBR materials (Diffuser 0.9): a Material per Diffuser material, built from its maps, on the matching slots
def diffuser_materials():
    mats = M.get('materials', [])
    if not mats:
        return
    MEL = unreal.MaterialEditingLibrary; MP = unreal.MaterialProperty
    tex_tasks = []
    for MD in mats:
        for slot, f in MD.get('textures', {}).items():
            tex_tasks.append(task(os.path.join(HERE, f), DEST + '/Materials/Textures'))
    tools.import_asset_tasks(tex_tasks)
    def tex(f):
        a = unreal.load_asset(DEST + '/Materials/Textures/' + stem(f))
        return a
    def lin(c):
        c = c.lstrip('#'); v = [int(c[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
        return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
    made = Made()
    for MD in mats:
        V = MD.get('values', {}); T = MD.get('textures', {}); name = 'M_' + MD['name']
        try:
            m = make_asset(name, DEST + '/Materials', unreal.Material, unreal.MaterialFactoryNew())
            y = [0]
            def node(cls):
                y[0] += 220; return MEL.create_material_expression(m, cls, -500, y[0])
            def sample(slot, kind):
                t = tex(T[slot])
                if not t:
                    return None
                if kind != 'color':
                    t.set_editor_property('srgb', False)
                    if kind == 'normal':
                        t.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_NORMALMAP)
                        t.set_editor_property('flip_green_channel', V.get('normal_convention', 'opengl') == 'opengl')   # Unreal is DirectX
                    else:
                        t.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_MASKS)
                s = node(unreal.MaterialExpressionTextureSample); s.set_editor_property('texture', t)
                if kind == 'normal': s.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
                elif kind != 'color': s.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_MASKS)
                uv = V.get('uv_scale', [1, 1])
                if uv != [1, 1]:
                    tc = node(unreal.MaterialExpressionTextureCoordinate); tc.set_editor_property('u_tiling', uv[0]); tc.set_editor_property('v_tiling', uv[1]); MEL.connect_material_expressions(tc, '', s, 'UVs')
                return s
            def const(v):
                c = node(unreal.MaterialExpressionConstant); c.set_editor_property('r', float(v)); return c
            def color(hexc):
                c = node(unreal.MaterialExpressionConstant3Vector); r, g, b = lin(hexc); c.set_editor_property('constant', unreal.LinearColor(r, g, b, 1)); return c
            def mul(a, ao, b, bo=''):
                x = node(unreal.MaterialExpressionMultiply); MEL.connect_material_expressions(a, ao, x, 'A'); MEL.connect_material_expressions(b, bo, x, 'B'); return x
            base = color(V.get('albedo', '#ffffff'))
            if T.get('albedo_texture'):
                s = sample('albedo_texture', 'color'); base = mul(s, 'RGB', base) if s else base
            MEL.connect_material_property(base, '', MP.MP_BASE_COLOR)
            orm = sample('orm_texture', 'mask') if T.get('orm_texture') else None
            for key, prop, ch in (('metallic', MP.MP_METALLIC, 'B'), ('roughness', MP.MP_ROUGHNESS, 'G')):
                c = const(V.get(key, 0 if key == 'metallic' else 1))
                s = sample(key + '_texture', 'mask') if T.get(key + '_texture') else None
                if s: c = mul(s, 'G' if key == 'roughness' else 'B', c)
                elif orm: c = mul(orm, ch, c)
                MEL.connect_material_property(c, '', prop)
            MEL.connect_material_property(const(V.get('specular', 0.5)), '', MP.MP_SPECULAR)
            ao = sample('ao_texture', 'mask') if T.get('ao_texture') else None
            if ao: MEL.connect_material_property(ao, 'R', MP.MP_AMBIENT_OCCLUSION)
            elif orm: MEL.connect_material_property(orm, 'R', MP.MP_AMBIENT_OCCLUSION)
            if T.get('normal_texture'):
                s = sample('normal_texture', 'normal')
                if s: MEL.connect_material_property(s, 'RGB', MP.MP_NORMAL)
            em = V.get('emission', '#000000')
            if em != '#000000' or T.get('emission_texture'):
                e = color(em if em != '#000000' else '#ffffff'); e = mul(e, '', const(V.get('emission_energy', 1)))
                if T.get('emission_texture'):
                    s = sample('emission_texture', 'color'); e = mul(s, 'RGB', e) if s else e
                MEL.connect_material_property(e, '', MP.MP_EMISSIVE_COLOR)
            tr = V.get('transparency', 'disabled')
            if tr == 'alpha' or V.get('refraction', 0) > 0:
                m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_TRANSLUCENT)
                MEL.connect_material_property(const(V.get('opacity', 1) if tr == 'alpha' else 1 - 0.8 * V.get('refraction', 0)), '', MP.MP_OPACITY)
                if V.get('refraction', 0) > 0: MEL.connect_material_property(const(V.get('ior', 1.5)), '', MP.MP_REFRACTION)
            elif tr in ('alpha_scissor', 'alpha_hash'):
                m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED); MEL.connect_material_property(const(V.get('opacity', 1)), '', MP.MP_OPACITY_MASK)
            if V.get('clearcoat', 0) > 0:
                m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_CLEAR_COAT)
                MEL.connect_material_property(const(V['clearcoat']), '', MP.MP_CUSTOM_DATA0); MEL.connect_material_property(const(V.get('clearcoat_roughness', 0.03)), '', MP.MP_CUSTOM_DATA1)
            if T.get('height_texture') and V.get('height_mode') == 'displace':
                s = sample('height_texture', 'mask')
                if s:
                    vn = node(unreal.MaterialExpressionVertexNormalWS); h = mul(s, 'R', const(V.get('height_scale', 0.03) * 100)); MEL.connect_material_property(mul(h, '', vn), '', MP.MP_WORLD_POSITION_OFFSET)
            m.set_editor_property('two_sided', bool(V.get('double_sided', False)))
            MEL.recompile_material(m); unreal.EditorAssetLibrary.save_loaded_asset(m)
            made[MD['name']] = m
        except Exception as e:
            unreal.log_warning('Diffuser: material %s: %s' % (MD['name'], e))
    # put them on the imported meshes' slots of the same name
    for a in unreal.EditorAssetLibrary.list_assets(DEST + '/Scene', recursive=True):
        mesh = unreal.load_asset(a)
        if not isinstance(mesh, (unreal.StaticMesh, unreal.SkeletalMesh)):
            continue
        try:
            wear(mesh, made)
        except Exception as e:
            unreal.log_warning('Diffuser: material slots of %s: %s' % (a, e))
try:
    diffuser_materials()
except Exception as e:
    unreal.log_warning('Diffuser: materials: %s' % e)
${FUR_PY}
try:
    diffuser_fur()
except Exception as e:
    unreal.log_warning('Diffuser: fur: %s' % e)
${SCATTER_UNREAL_PY}
try:
    diffuser_scatter()
except Exception as e:
    unreal.log_warning('Diffuser: scatter: %s' % e)
${SHADERS_PY}
# baked particles, liquids, cloth and hair: Unreal gives a Geometry Cache its grey grid, so the materials are made here
def diffuser_caches():
    caches = [c for c in (unreal.load_asset(p) for p in unreal.EditorAssetLibrary.list_assets(DEST + '/Particles', recursive=True)) if isinstance(c, unreal.GeometryCache)]
    if not caches:
        return
    MEL = unreal.MaterialEditingLibrary; MP = unreal.MaterialProperty
    def lin(c):
        c = str(c).lstrip('#'); v = [int(c[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
        return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
    def start(name, blend, unlit):
        m = make_asset('M_' + name, DEST + '/Materials', unreal.Material, unreal.MaterialFactoryNew())
        m.set_editor_property('blend_mode', blend); m.set_editor_property('two_sided', True)
        m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_UNLIT if unlit else unreal.MaterialShadingModel.MSM_DEFAULT_LIT)
        m.set_editor_property('used_with_geometry_cache', True)
        return m
    def number(m, v, prop, y):
        e = MEL.create_material_expression(m, unreal.MaterialExpressionConstant, -500, y); e.set_editor_property('r', float(v)); MEL.connect_material_property(e, '', prop)
    def color(m, v, prop, y):
        e = MEL.create_material_expression(m, unreal.MaterialExpressionConstant3Vector, -500, y); e.set_editor_property('constant', unreal.LinearColor(float(v[0]), float(v[1]), float(v[2]), 1.0)); MEL.connect_material_property(e, '', prop)
    def done(m):
        MEL.recompile_material(m); unreal.EditorAssetLibrary.save_loaded_asset(m); return m
    def particle(P):   # Unreal doesn't read the vertex colours of the file, so the effect's own colour goes into the material
        unlit = P.get('unshaded', True); m = start(P['name'], unreal.BlendMode.BLEND_ADDITIVE if P.get('blend') == 'add' else unreal.BlendMode.BLEND_TRANSLUCENT, unlit)
        c = [float(x) for x in P.get('color', [1, 1, 1, 1])]; light = float(P.get('emission', 1)) if unlit else 1.0; prop = MP.MP_EMISSIVE_COLOR if unlit else MP.MP_BASE_COLOR
        tint = MEL.create_material_expression(m, unreal.MaterialExpressionConstant3Vector, -900, 0); tint.set_editor_property('constant', unreal.LinearColor(c[0] * light, c[1] * light, c[2] * light, 1.0))
        picture = os.path.join(HERE, 'sprites', str(P.get('sprite')) + '.png'); tx = None
        if P.get('sprite') and os.path.exists(picture):
            t = task(picture, DEST + '/Particles/Textures'); tools.import_asset_tasks([t])
            tx = next((x for x in (unreal.load_asset(q) for q in t.imported_object_paths) if isinstance(x, unreal.Texture2D)), None)
        if not tx:
            MEL.connect_material_property(tint, '', prop); number(m, c[3], MP.MP_OPACITY, 300)
            return done(m)
        tx.set_editor_property('compression_settings', unreal.TextureCompressionSettings.TC_DEFAULT); tx.set_editor_property('srgb', True)   # Unreal can take a picture for a normal map
        if str(P.get('sprite_key') or '').startswith(('px:', 'sprite:')):   # pixel art stays sharp
            tx.set_editor_property('filter', unreal.TextureFilter.TF_NEAREST)
        unreal.EditorAssetLibrary.save_loaded_asset(tx)
        ts = MEL.create_material_expression(m, unreal.MaterialExpressionTextureSample, -900, 300); ts.set_editor_property('texture', tx)
        both = MEL.create_material_expression(m, unreal.MaterialExpressionMultiply, -500, 0); MEL.connect_material_expressions(tint, '', both, 'A'); MEL.connect_material_expressions(ts, '', both, 'B'); MEL.connect_material_property(both, '', prop)
        fade = MEL.create_material_expression(m, unreal.MaterialExpressionMultiply, -500, 300); fade.set_editor_property('const_b', c[3]); MEL.connect_material_expressions(ts, 'A', fade, 'A'); MEL.connect_material_property(fade, '', MP.MP_OPACITY)
        return done(m)
    def liquid(L):
        k = L.get('look', {}); clear = float(k.get('transmission', 1))
        m = start(L['name'] + '_liquid', unreal.BlendMode.BLEND_TRANSLUCENT if clear > 0.3 else unreal.BlendMode.BLEND_OPAQUE, False)
        tint = lin(k.get('color', '#ffffff'))
        if clear > 0.3:   # seen through: the colour that the liquid keeps
            tint = [a * b for a, b in zip(tint, lin(k.get('absorption_color', '#ffffff')))]
            m.set_editor_property('translucency_lighting_mode', unreal.TranslucencyLightingMode.TLM_SURFACE)
            number(m, 1.0 - 0.65 * clear, MP.MP_OPACITY, 600)
        color(m, tint, MP.MP_BASE_COLOR, 0); number(m, k.get('roughness', 0.02), MP.MP_ROUGHNESS, 200)
        if k.get('emission_strength', 0) > 0:
            color(m, [x * float(k['emission_strength']) for x in lin(k.get('emission_color', '#000000'))], MP.MP_EMISSIVE_COLOR, 400)
        return done(m)
    def soft(S):   # as the object looks in scene.glb
        look = S.get('surface', {})
        m = start(S['name'], unreal.BlendMode.BLEND_OPAQUE, False); base = look.get('color', [1, 1, 1, 1]); tx = None
        if look.get('picture'):
            want = plain(look['picture'])
            tx = next((x for x in (unreal.load_asset(q) for q in unreal.EditorAssetLibrary.list_assets(DEST + '/Scene', recursive=True)) if want and isinstance(x, unreal.Texture2D) and plain(x.get_name()).endswith(want)), None)
        if tx:
            ts = MEL.create_material_expression(m, unreal.MaterialExpressionTextureSample, -900, 0); ts.set_editor_property('texture', tx)
            c = MEL.create_material_expression(m, unreal.MaterialExpressionConstant3Vector, -900, 300); c.set_editor_property('constant', unreal.LinearColor(float(base[0]), float(base[1]), float(base[2]), 1.0))
            mul = MEL.create_material_expression(m, unreal.MaterialExpressionMultiply, -500, 0); MEL.connect_material_expressions(ts, '', mul, 'A'); MEL.connect_material_expressions(c, '', mul, 'B'); MEL.connect_material_property(mul, '', MP.MP_BASE_COLOR)
        else:
            color(m, base, MP.MP_BASE_COLOR, 0)
        number(m, look.get('roughness', 1), MP.MP_ROUGHNESS, 400); number(m, look.get('metallic', 1), MP.MP_METALLIC, 500)
        return done(m)
    things = [(x['name'], particle, x) for x in M.get('particles', [])] + [(x['name'], liquid, x) for x in M.get('liquids', [])] + [(x['name'], soft, x) for x in M.get('softbodies', [])]
    made = {}
    for name, build, x in things:
        try:
            made[plain(name)] = build(x)
        except Exception as e:
            unreal.log_warning('Diffuser: the material of %s: %s' % (name, e))
    for c in caches:
        now = list(c.get_editor_property('materials')); names = []
        for prop in ('material_slot_names', 'track_names'):
            try:
                names = [str(x) for x in c.get_editor_property(prop)]; break
            except Exception:
                pass
        for i in range(len(now)):
            fit = [n for n in made if i < len(names) and plain(names[i]).startswith(n)]
            hit = max(fit, key=len) if fit else next(iter(made)) if len(things) == 1 else None
            if hit:
                now[i] = made[hit]
        c.set_editor_property('materials', now); unreal.EditorAssetLibrary.save_loaded_asset(c)
try:
    diffuser_caches()
except Exception as e:
    unreal.log_warning('Diffuser: cache materials: %s' % e)
try:
    diffuser_shaders()
except Exception as e:
    unreal.log_warning('Diffuser: shaders: %s' % e)
${NIAGARA_PY}
try:
    diffuser_niagara()
except Exception as e:
    unreal.log_warning('Diffuser: Niagara: %s' % e)
for t in tasks:
    unreal.log('Diffuser imported %s -> %s' % (os.path.basename(t.filename), ', '.join(t.imported_object_paths)))
unreal.log('Diffuser: done. Drag the Scene into your level. Volumes: import the whole .vdb sequence from the Content Browser if you need every frame.')
`;
async function exportUnreal(folder, { onProgress, report }) {
  const base = safeFile(P.doc.name || 'diffuser_scene'); const out = new OutDir(`${folder}/${base}_unreal`);
  const { files, manifest } = await blenderInputs({ abc: false, blend: false, file: base, report, onProgress, liquidVDB: true, furAs: 'shells' });
  manifest.alembic = [];
  for (const p of manifest.particles) if (p.color_spread > 0.25) report.push(['convert', p.node, 'Its particles have different colours. Unreal reads no colours from a Geometry Cache, so the baked ones all have the middle colour.']);
  if (manifest.softbodies?.length) {   // what cloth and hair look like, for the material of their Geometry Cache
    const g = files['scene.glb'], n = new DataView(g.buffer, g.byteOffset).getUint32(12, true), j = JSON.parse(new TextDecoder().decode(g.subarray(20, 20 + n)));
    for (const b of manifest.softbodies) {
      const node = j.nodes?.find((x) => x.mesh != null && [b.name, b.name + '_mesh', b.node].includes(x.name)), m = j.materials?.[j.meshes?.[node?.mesh]?.primitives[0].material]?.pbrMetallicRoughness; if (!m) continue;
      const t = m.baseColorTexture && j.textures[m.baseColorTexture.index]; b.surface = { color: m.baseColorFactor || [1, 1, 1, 1], roughness: m.roughnessFactor ?? 1, metallic: m.metallicFactor ?? 1, picture: t ? j.images[t.source]?.name || null : null };
    }
  }
  if (furNodes().length) { manifest.unreal_fur = unrealFur(); const H = furHLSL(); out.add('fur/pixel.hlsl', H.pixel); out.add('fur/offset.hlsl', H.offset); }
  if (manifest.particles.length || manifest.liquids.length || manifest.softbodies?.length) {
    onProgress?.('Blender is writing the Alembic caches…');
    const only = { ...files }; const m2 = { ...manifest, scatter: [], abc: true, unreal: true, blend: false, file: 'particles', caches: [...manifest.particles, ...manifest.liquids, ...(manifest.softbodies || [])].map((x) => x.name) };
    only['manifest.json'] = new TextEncoder().encode(JSON.stringify(m2));
    const r = await runBlender(only);
    if (r.ok && r.files['particles.abc']) { out.add('particles.abc', r.files['particles.abc']); manifest.alembic.push('particles.abc'); }
    else report.push(['convert', 'Particles and liquids', `Alembic needs Blender (${r.error || 'it did not run'}): particle caches are inside scene.glb as morph targets instead${manifest.liquids.length ? ', and liquids come only as .vdb level sets' : ''}.`]);
  }
  for (const [p, d] of Object.entries(files)) if (p !== 'build_in_blender.py' && p !== 'manifest.json' && !p.startsWith('liquid/')) out.add(p, d);
  manifest.unreal_world = unrealWorld(report);
  const UO = unrealOptions();
  if (UO.shaders === 'translate') { const sh = await unrealShaders(report); manifest.shaders = sh.list; for (const [p, d] of Object.entries(sh.files)) out.add(p, d); }
  if (UO.particles === 'niagara' && manifest.particles.length) {
    const ni = await unrealNiagara(report);
    if (ni.systems.length) {
      manifest.niagara = { template: ni.template, systems: ni.systems, sprite_hlsl: SPRITE_MATERIAL_HLSL };
      for (const [p, d] of Object.entries(ni.files)) out.add(p, d);
      out.add('Diffuser_Niagara_Build_Sheet.md', niagaraBuildSheet()); out.add('niagara/DiffuserSpawn.hlsl', NIAGARA_SPAWN_HLSL); out.add('niagara/DiffuserUpdate.hlsl', NIAGARA_UPDATE_HLSL);
      out.add('reapply_niagara.py', REAPPLY_NIAGARA_PY(UNREAL_SCRIPT.slice(0, UNREAL_SCRIPT.indexOf('\ntasks = ['))));
    }
  }
  out.add('manifest.json', JSON.stringify(manifest, null, 1)); out.add('import_to_unreal.py', UNREAL_SCRIPT);
  out.add('README - Diffuser export.txt', `For Unreal Engine 5.1 or newer.\n\n1. In Unreal: Edit › Plugins, enable "Python Editor Script Plugin" (and "Sparse Volume Textures" for gas, 5.3+). Restart.\n2. Tools › Execute Python Script…, choose import_to_unreal.py from this folder.\n3. Everything lands in /Game/Diffuser/${base}. Drag the scene into the level.\n\nOr import by hand: scene.glb (File › Import Into Level), particles.abc as a Geometry Cache, volumes/*.vdb as a Sparse Volume Texture sequence, lightmap.exr as a texture.\nLight-map UVs are on UV channel 1 of the meshes. Unreal relights the scene itself (Lumen or its own light maps).\n${manifest.shaders?.length ? `\nGodot shaders: ${manifest.shaders.length} became Unreal materials (Content › Diffuser › ${base} › Shaders), with HLSL Custom nodes and their uniforms as material parameters. The others keep their base colour or texture.\n` : ''}${manifest.niagara ? `\nParticles as Niagara: ${manifest.niagara.systems.length} effect(s) can be live Niagara systems. They use one template, ${NIAGARA_TEMPLATE}, that you build once per project with Diffuser_Niagara_Build_Sheet.md (about 15 minutes). Without it the baked Geometry Caches are used. After building it, run reapply_niagara.py. If an effect's settings ever reset after reopening the level, run reapply_niagara.py again and save.\n` : ''}`);
  const dir = await out.flush((f) => onProgress?.(`Writing files… ${Math.round(f * 100)}%`));
  return { dir, files: out.files.size, bytes: out.size(), main: 'import_to_unreal.py' };
}
// the World in Unreal's terms (0.13): Post Process Volume settings, height fog, Sky Light, GI method; what has
// no counterpart is reported. Diffuser's units are metres, Unreal's centimetres.
const lin = (hex) => { const c = new THREE.Color(hex || '#ffffff'); c.convertSRGBToLinear(); return [c.r, c.g, c.b].map((v) => +v.toFixed(4)); };
const srgb01 = (hex) => { const c = new THREE.Color(hex || '#ffffff'); return [c.r, c.g, c.b].map((v) => +v.toFixed(4)); };
export function unrealWorld(report = []) {
  const W = P.doc.world; const PS = postSettings(W); const G = giSettings(W); const post = {};
  // exposure fixed like Diffuser's (no eye adaptation); Unreal's own filmic curve
  post.auto_exposure_method = { enum: 'AutoExposureMethod', value: 'AEM_MANUAL' }; post.auto_exposure_apply_physical_camera_exposure = false; post.auto_exposure_bias = +Math.log2(Math.max(1e-3, W.exposure ?? 1)).toFixed(3);
  if ((W.tonemap || 'aces') !== 'aces') report.push(['convert', 'Tone mapping', `Unreal uses its own filmic curve (close to ACES): ${W.tonemap === 'linear' ? 'Linear' : W.tonemap === 'agx' ? 'AgX' : 'Filmic'} has no counterpart, so colours look somewhat different.`]);
  post.bloom_intensity = W.glow !== false ? +((W.glow_intensity ?? 0.8) * 0.8).toFixed(3) : 0; post.bloom_threshold = W.glow !== false ? +(W.glow_threshold ?? 0.9).toFixed(3) : -1;
  if (W.glow !== false) report.push(['convert', 'Glow', 'Unreal\'s Bloom: intensity and threshold carried over, the radius isn\'t (Unreal\'s bloom size works differently).']);
  if (PS.ao.enabled) { post.ambient_occlusion_intensity = +Math.min(1, PS.ao.intensity).toFixed(3); post.ambient_occlusion_radius = +(PS.ao.radius * 100).toFixed(1); report.push(['convert', 'Ambient occlusion', 'Unreal\'s screen-space AO in the Post Process Volume (radius in cm); with Lumen, Lumen\'s own occlusion is added.']); }
  else post.ambient_occlusion_intensity = 0;
  // global illumination and reflections
  const lumen = G.mode === 'voxelgi' || G.mode === 'sdfgi';
  post.dynamic_global_illumination_method = { enum: 'DynamicGlobalIlluminationMethod', value: lumen ? 'LUMEN' : 'NONE' };
  post.reflection_method = { enum: 'ReflectionMethod', value: lumen ? 'LUMEN' : PS.ssr.enabled ? 'SCREEN_SPACE' : 'NONE' };
  if (!lumen && PS.ssr.enabled) { post.screen_space_reflection_intensity = 100; post.screen_space_reflection_quality = 60; }
  if (lumen) report.push(['convert', 'Global illumination', `${G.mode === 'voxelgi' ? 'VoxelGI' : 'SDFGI'} becomes Lumen (Unreal\'s dynamic GI and reflections): same idea, its own look. Project Settings must allow Lumen (the default in new UE5 projects).`]);
  if (G.mode === 'lightmap') report.push(['convert', 'Global illumination', 'Baked light map: the lights become Static; press Build › Build Lighting Only in Unreal (Lightmass makes its own light map).' + (currentLightmap() && G.lightmap_engine !== 'godot' ? ' Diffuser\'s light map comes along as lightmap.exr for reference.' : '')]);
  // Adjustments -> colour grading
  if (adjustOn(W)) { const A = W.adjust; post.color_saturation = [A.saturation ?? 1, A.saturation ?? 1, A.saturation ?? 1, 1]; post.color_contrast = [A.contrast ?? 1, A.contrast ?? 1, A.contrast ?? 1, 1]; post.color_gain = [A.brightness ?? 1, A.brightness ?? 1, A.brightness ?? 1, 1]; report.push(['convert', 'Adjustments', 'Colour Grading (Saturation, Contrast, Gain): Unreal applies them in its own colour space, so they act a little differently.']); }
  // fog: Exponential Height Fog with volumetric fog
  let fog = null;
  if (PS.fog.enabled) { fog = { density: +Math.min(0.5, PS.fog.density).toFixed(4), falloff: +Math.max(0.001, PS.fog.height_falloff || 0.001).toFixed(4), height: PS.fog.height || 0, color: lin(PS.fog.albedo), albedo: srgb01(PS.fog.albedo), extinction: 1 }; report.push(['convert', 'Fog', 'An Exponential Height Fog with volumetric fog: density and falloff are converted between the engines\' units, so check how thick it looks.']); }
  // ambient light without an HDRI: a Sky Light of that colour
  const ambient = W.background !== 'hdri' ? { color: srgb01(W.ambient), color_linear: lin(W.ambient), intensity: +((W.ambient_energy ?? 0.4) * 2.5).toFixed(3) } : null;
  if (W.background === 'sky') report.push(['convert', 'Sky gradient', 'Unreal has no gradient sky: a Sky Atmosphere (lit by the first Directional Light) and a real-time Sky Light take its place, so the sky\'s colours are Unreal\'s, not yours.']);
  else if (W.background === 'color') report.push(['convert', 'Ambient light', 'A Sky Light whose lower half gives the ambient colour: Unreal has no flat ambient light, so it is weaker from above. Add a Sky Atmosphere or an HDRI for a fuller ambient light.']);
  const fx = (W.screen_fx || []).filter((e) => e.enabled !== false);
  if (fx.length) report.push(['skip', `${fx.length} screen shader(s)`, `Godot-only: Unreal can't run Godot shaders (${fx.map((e) => e.name).join(', ')}). Rebuild them as Post Process Materials if you need them.`]);
  if (W.sky_shader) report.push(['skip', 'Sky shader', 'Godot-only: Unreal can\'t run it; the Background is used instead.']);
  const cs = cloudSettings(); const clouds = cs && { bottom_km: cs.height / 1000, height_km: cs.thickness / 1000, coverage: cs.coverage, density: cs.density, wind_dir: cs.wind_dir, wind_speed: cs.wind_speed };
  if (clouds) report.push(['convert', 'Clouds', 'A Volumetric Cloud (with a Sky Atmosphere) at the same height and thickness. Unreal\'s cloud material sets their shape: coverage and wind are in the export log.']);
  return { post, fog, ambient, clouds, sky_atmosphere: W.background === 'sky' || !!clouds, static_lights: G.mode === 'lightmap' };
}
// ---------- Houdini ----------
async function exportHoudini(folder, { onProgress, report }) {
  const base = safeFile(P.doc.name || 'diffuser_scene'); const out = new OutDir(`${folder}/${base}_houdini`);
  const { files, manifest } = await blenderInputs({ abc: true, usd: true, blend: false, file: base, report, onProgress, liquidVDB: true });
  onProgress?.('Blender is writing the Alembic file…');
  const r = await runBlender(files);
  if (r.ok && r.files[`${base}.abc`]) out.add(`${base}.abc`, r.files[`${base}.abc`]);
  if (r.ok && r.files[`${base}.usda`]) out.add(`${base}.usda`, r.files[`${base}.usda`]);   // the same scene as USD (Solaris)
  else report.push(['convert', 'Alembic', `Alembic is written by Blender (${r.error || 'it did not run'}): use scene.glb in Houdini (File › Import › glTF) instead.`]);
  for (const [p, d] of Object.entries(files)) if (p.startsWith('volumes/') || p.startsWith('hdri/') || p.startsWith('characters/') || p === 'scene.glb' || p === 'lightmap.exr') out.add(p, d);
  out.add('manifest.json', JSON.stringify(manifest, null, 1));
  out.add('README - Diffuser export.txt', `For Houdini.\n\n${base}.usda (when Blender wrote it): the same scene as USD, for Solaris (LOP Network › Sublayer or Reference).\n${base}.abc: geometry, the animation and particle caches (Alembic SOP, or File › Import › Alembic Scene).\nvolumes/<name>/<name>_####.vdb: gas frames with "density"${manifest.gas.some((g) => g.mode === 'fire') ? ' and "temperature"' : ''} grids (File SOP with $F4, frame 1 = 0 s at ${manifest.fps} fps).\nscene.glb: the same scene as glTF.\n${manifest.liquids.length ? `\nLiquids: in ${base}.abc as meshes that change every frame, and volumes/<name>_liquid/<name>_liquid_####.vdb as level sets (grid "surface"; Convert VDB to polygons, or VDB from Polygons for collisions).\n` : ''}`);
  const dir = await out.flush((f) => onProgress?.(`Writing files… ${Math.round(f * 100)}%`));
  return { dir, files: out.files.size, bytes: out.size(), main: `${base}.abc` };
}
// ---------- glTF ----------
// ---------- FBX (written by Blender) ----------
async function exportFBX(folder, { onProgress, report }) {
  const base = safeFile(P.doc.name || 'diffuser_scene');
  let path = null;
  if (bridge.native && folder) path = `${folder}/${base}.fbx`;
  else if (bridge.native) { path = await bridge.saveDialog({ title: 'Export FBX', defaultPath: base + '.fbx', filters: [{ name: 'FBX', extensions: ['fbx'] }] }); if (!path) throw new Error('No file chosen.'); if (!/\.fbx$/i.test(path)) path += '.fbx'; }
  const { files } = await blenderInputs({ abc: false, blend: false, fbx: true, file: base, report, onProgress });
  onProgress?.('Blender is writing the FBX file…');
  const r = await runBlender(files);
  if (!r.ok || !r.files[base + '.fbx']) throw new Error(`FBX is written by Blender (${r.error || 'it did not run'}). Install Blender 3.6+ (Preferences › Blender), or export glTF instead.`);
  if (path) { await bridge.writeFile(path, r.files[base + '.fbx']); return { dir: path.replace(/[\\/][^\\/]*$/, ''), files: 1, bytes: r.files[base + '.fbx'].length, main: path.split(/[\\/]/).pop() }; }
  const out = new OutDir(`${folder}/${base}_fbx`); out.add(base + '.fbx', r.files[base + '.fbx']); const dir = await out.flush(); return { dir, files: 1, bytes: r.files[base + '.fbx'].length, main: base + '.fbx' };
}
async function exportGLTF({ onProgress, report }) {
  const base = safeFile(P.doc.name || 'diffuser_scene');
  const r = await sceneGLB({ report, onProgress });
  const p = bridge.native ? await bridge.saveDialog({ title: 'Export glTF', defaultPath: base + '.glb', filters: [{ name: 'glTF binary', extensions: ['glb'] }] }) : base + '.glb';
  if (!p) throw new Error('No file chosen.');
  await bridge.writeFile(/\.glb$/i.test(p) ? p : p + '.glb', r.data);
  if (Object.values(nodes()).some((n) => n.type === 'GasVolume3D')) report.push(['skip', 'Gas', 'glTF has no volumes.']);
  return { dir: p.replace(/[\\/][^\\/]*$/, ''), files: 1, bytes: r.data.length, main: p.split(/[\\/]/).pop() };
}
