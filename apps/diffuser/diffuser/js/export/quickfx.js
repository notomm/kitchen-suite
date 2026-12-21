// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Quick FX › Export to Godot: one effect as a ready-to-use Godot 4 scene. The folder holds
//   <name>.tscn                 a Node3D (or Node2D) with the GPUParticles3D (or GPUParticles2D)
//   <name>_process.tres         its ParticleProcessMaterial (reusable on other emitters)
//   <name>_sprite.png           the sprite or sprite sheet
//   <name>_pixel.gdshader       crisp pixel snap for 3D pixel art (only when Pixel snap is on)
// Paths inside are relative, so the folder can go anywhere in a Godot project.
import { node } from '../doc.js';
import { bridge } from '../bridge.js';
import { effectiveProps } from '../graph.js';
import { spriteInfo } from '../sprites.js';
import { OutDir, safeFile, ident } from './common.js';
import { processMaterial, particleMaterial, spriteBytes, pixelShader } from './godot.js';

const num = (v) => { const r = +(+v).toFixed(6); return Number.isInteger(r) ? r + '.0' : String(r); };
const V2 = (a) => `Vector2(${a.map(num).join(', ')})`;
const DRAW_ORDER = { index: 0, lifetime: 1, reverse_lifetime: 2, view_depth: 3 };

// p in 2D: metres become pixels (ppu), +Y goes down, the sprite is drawn at its pixel size × scale
function to2D(p0, ppu, frameW) {
  const p = JSON.parse(JSON.stringify(p0)); const M = p.process; const k = ppu;
  const flip = (v) => [v[0] * k, -v[1] * k, v[2] * k];
  M.gravity = flip(M.gravity); M.emission_shape_offset = flip(M.emission_shape_offset || [0, 0, 0]);
  M.emission_box_extents = (M.emission_box_extents || [1, 1, 1]).map((v) => v * k);
  for (const f of ['emission_sphere_radius', 'emission_ring_radius', 'emission_ring_inner_radius', 'emission_ring_height', 'initial_velocity_min', 'initial_velocity_max', 'linear_accel_min', 'linear_accel_max', 'radial_accel_min', 'radial_accel_max', 'tangential_accel_min', 'tangential_accel_max', 'damping_min', 'damping_max']) M[f] = (M[f] || 0) * k;
  let d = [M.direction[0], -M.direction[1], 0]; if (Math.hypot(d[0], d[1]) < 1e-3) { d = [1, 0, 0]; M.spread = 180; } M.direction = d;
  if (M.turbulence_enabled) M.turbulence_noise_scale = (M.turbulence_noise_scale || 1) * k / 32;
  const D = p.draw || {}; const sizePx = (D.size?.[0] || 0.2) * ppu; const s = sizePx / Math.max(1, frameW);
  M.scale_min = (M.scale_min ?? 1) * s; M.scale_max = (M.scale_max ?? 1) * s;
  M.particle_flag_disable_z = true;
  return p;
}

export async function exportQuickFX(id, { folder = null, mode = '3d', ppu = 32, name = null } = {}) {
  const n = node(id); if (!n || n.type !== 'GPUParticles3D') throw new Error('Select a particle effect first.');
  const p = effectiveProps(n.props); const MA = p.material || {}; const base = safeFile(name || n.name).replace(/\s+/g, '_').toLowerCase();
  if (!folder && bridge.native) { folder = await bridge.chooseFolder('Choose where to put the Godot effect'); if (!folder) return null; }
  const out = new OutDir(`${folder || '/export'}/${base}`);
  // resources (one counter for the .tscn, one for the .tres)
  const mk = () => { const ext = [], sub = []; let rid = 0;
    return { ext, sub,
      E: (type, path) => { const id = `${++rid}_${type.toLowerCase()}`; ext.push(`[ext_resource type="${type}" path="${path}" id="${id}"]`); return `ExtResource("${id}")`; },
      S: (type, props) => { const id = `${type}_${++rid}`; sub.push(`[sub_resource type="${type}" id="${id}"]\n${Object.entries(props).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k} = ${v}`).join('\n')}\n`); return `SubResource("${id}")`; } }; };
  const T = mk(), R = mk();
  const info = spriteInfo(MA.texture) || { w: 64, h: 64, hframes: 1, vframes: 1 };
  const hf = MA.particles_anim_h_frames || info.hframes || 1, vf = MA.particles_anim_v_frames || info.vframes || 1;
  const pixel = MA.texture_filter === 'nearest' || /^(px|sprite):/.test(MA.texture || '');
  let tex = null; const spriteName = `${base}_sprite.png`;
  if (MA.texture && MA.texture !== 'none' && (p.draw?.mesh || 'QuadMesh') === 'QuadMesh') { out.add(spriteName, await spriteBytes(MA.texture)); tex = T.E('Texture2D', spriteName); }
  const is2D = mode === '2d'; const pp = is2D ? to2D(p, ppu, (info.w || 64) / hf) : p;
  // the process material lives in its own .tres
  const pm = processMaterial(pp, R.S); if (is2D) pm.particle_flag_disable_z = 'true';
  if (hf * vf > 1 && !pm.anim_speed_max) Object.assign(pm, { anim_speed_min: num(pp.process.anim_speed_min || 1), anim_speed_max: num(pp.process.anim_speed_max || 1) });
  const tres = `[gd_resource type="ParticleProcessMaterial" load_steps=${R.sub.length + 1} format=3]\n\n${R.sub.join('\n')}${R.sub.length ? '\n' : ''}[resource]\n${Object.entries(pm).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k} = ${v}`).join('\n')}\n`;
  out.add(`${base}_process.tres`, tres); const ppm = T.E('ParticleProcessMaterial', `${base}_process.tres`);
  const lines = []; let root, extra = [];
  const common = [`emitting = ${p.emitting === false ? 'false' : 'true'}`, `amount = ${p.amount}`, `lifetime = ${num(p.lifetime)}`, p.one_shot ? 'one_shot = true' : '', `preprocess = ${num(p.preprocess || 0)}`,
    `speed_scale = ${num(p.speed_scale ?? 1)}`, `explosiveness = ${num(p.explosiveness || 0)}`, `randomness = ${num(p.randomness || 0)}`, `fixed_fps = ${p.fixed_fps || 0}`, p.local_coords ? 'local_coords = true' : '', `process_material = ${ppm}`].filter(Boolean);
  if (is2D) {
    root = 'Node2D';
    const mat = T.S('CanvasItemMaterial', { blend_mode: MA.blend === 'add' ? '1' : undefined, particles_animation: hf * vf > 1 ? 'true' : undefined, particles_anim_h_frames: hf * vf > 1 ? hf : undefined, particles_anim_v_frames: hf * vf > 1 ? vf : undefined, particles_anim_loop: hf * vf > 1 && MA.particles_anim_loop !== false ? 'true' : undefined });
    lines.push(`[node name=${JSON.stringify(ident(n.name))} type="GPUParticles2D" parent="."]`, pixel ? 'texture_filter = 1' : '', `material = ${mat}`, ...common, tex ? `texture = ${tex}` : '', `draw_order = ${p.draw_order === 'index' ? 0 : 1}`,
      `visibility_rect = Rect2(${[-8 * ppu, -8 * ppu, 16 * ppu, 16 * ppu].map(num).join(', ')})`);
  } else {
    root = 'Node3D';
    const mat = particleMaterial(p, { S: T.S, E1: (type, path) => T.E(type, path), tex, shaderPath: `${base}_pixel.gdshader`, addShader: (f, add) => out.add(f, pixelShader(add)) });
    const D = p.draw || {}; const meshType = D.mesh === 'SphereMesh' ? 'SphereMesh' : D.mesh === 'BoxMesh' ? 'BoxMesh' : 'QuadMesh';
    const mesh = T.S(meshType, meshType === 'QuadMesh' ? { material: mat, size: V2(D.size || [0.2, 0.2]) } : { material: mat, radius: meshType === 'SphereMesh' ? num(D.radius || 0.1) : undefined, height: meshType === 'SphereMesh' ? num((D.radius || 0.1) * 2) : undefined, size: meshType === 'BoxMesh' ? `Vector3(${[1, 1, 1].map(() => num((D.radius || 0.1) * 2)).join(', ')})` : undefined });
    lines.push(`[node name=${JSON.stringify(ident(n.name))} type="GPUParticles3D" parent="."]`, ...common, `draw_order = ${DRAW_ORDER[p.draw_order] ?? 0}`, 'visibility_aabb = AABB(-8, -8, -8, 16, 16, 16)', `draw_pass_1 = ${mesh}`);
  }
  // one-shot effects get a tiny script: call play() (or tick "Autoplay") to fire them again
  if (p.one_shot) { out.add(`${base}.gd`, `extends ${root}\n## Diffuser Quick FX: ${n.name}. Call play() to fire the effect (again).\n@export var autoplay := true\n\nfunc _ready() -> void:\n\tif autoplay:\n\t\tplay()\n\nfunc play() -> void:\n\tvar p = get_child(0)\n\tp.restart()\n\tp.emitting = true\n`); extra.push(`script = ${T.E('Script', `${base}.gd`)}`); }
  const tscn = `[gd_scene load_steps=${T.ext.length + T.sub.length + 1} format=3]\n\n${T.ext.join('\n')}\n\n${T.sub.join('\n')}\n[node name=${JSON.stringify(ident(n.name) + 'FX')} type="${root}"]\n${extra.join('\n')}${extra.length ? '\n' : ''}\n${lines.filter(Boolean).join('\n')}\n`;
  out.add(`${base}.tscn`, tscn);
  out.add('README.txt', `Diffuser Quick FX: ${n.name} (${is2D ? 'GPUParticles2D' : 'GPUParticles3D'}) for Godot 4.2 or newer.\n\nCopy this folder anywhere into your Godot project and drag ${base}.tscn into a scene.\n${p.one_shot ? 'It is a one-shot effect: it fires when the scene starts; call play() on its root to fire it again.\n' : ''}${is2D ? `Units: ${ppu} pixels per metre.\n` : ''}${!is2D && MA.pixel_snap > 0 ? `Pixel snap: ${base}_pixel.gdshader keeps sprite pixels square on a ${MA.pixel_snap} px/m grid.\n` : ''}The process material is ${base}_process.tres: reuse it on other emitters.\n`);
  const dir = await out.flush();
  return { dir, files: out.files.size, bytes: out.size(), main: `${base}.tscn`, names: [...out.files.keys()] };
}
