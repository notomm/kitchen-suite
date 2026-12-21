// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Particle node graphs. A GPUParticles3D's graph says which modules are active and in what
// order; the values live in the node's Godot properties. Modules that are missing or bypassed
// (Houdini's bypass flag) fall back to Godot's defaults: effectiveProps() gives what is simulated
// and exported. The same field lists build the Inspector, the node editor's parameter pane and
// the per-engine notes.
import { defaultParticleProps } from './particles.js';
import { PROPS } from './anim.js';
import { SPRITES } from './particles.js';
import { PIXEL_LIST, projectSprites } from './sprites.js';
// every sprite a particle can use: soft ones, the pixel-art library and the project's own
export const allSprites = () => [...SPRITES, ...PIXEL_LIST.map(([k, l]) => [k, 'Pixel · ' + l]), ...Object.entries(projectSprites()).map(([id, sp]) => ['sprite:' + id, 'Mine · ' + sp.name])];
const dyn = (f, opts) => Object.defineProperty(f, 'options', { get: opts, enumerable: true });

const F = (k, label, type, o = {}) => ({ k, label, type, ...o });
const DEF = defaultParticleProps('none');
const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
export const getPath = (o, path) => get(o, path) ?? get(DEF, path);
export function setPath(o, path, v) { const ks = path.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) a = a[ks[i]] ||= {}; a[ks[ks.length - 1]] = v; }

// names: [Diffuser (Blender-like), Houdini (POP network), Godot property group, Unreal Niagara module]
export const MODULES = {
  emitter: { names: ['Emitter', 'POP Source', 'GPUParticles3D', 'Emitter State + Spawn Rate'], icon: 'sparkles', colour: '#e2a05a', fixed: true,
    tip: 'How many particles, how long they live and how they are released.',
    fields: [F('amount', 'Amount', 'int', { min: 1, max: 200000, tip: 'How many particles are alive at most (Godot: amount).' }), F('lifetime', 'Lifetime (s)', 'float', { min: 0.01, step: 0.05 }), F('one_shot', 'One shot', 'bool', { tip: 'Emit once, then stop.' }),
      F('explosiveness', 'Explosiveness', 'float', { min: 0, max: 1, step: 0.01, tip: '0 = a steady stream, 1 = all at once.' }), F('randomness', 'Randomness', 'float', { min: 0, max: 1, step: 0.01 }),
      F('preprocess', 'Preprocess (s)', 'float', { min: 0, step: 0.1, tip: 'Start as if it had already run this long (rain already falling).' }), F('speed_scale', 'Speed scale', 'float', { min: 0, step: 0.05, key: 'particles:speed_scale' }),
      F('emitting', 'Emitting', 'bool', { key: 'particles:emitting' }), F('amount_ratio', 'Amount ratio', 'float', { min: 0, max: 1, step: 0.01, key: 'particles:amount_ratio' }),
      F('fixed_fps', 'Fixed FPS', 'int', { min: 0, max: 240, adv: true }), F('local_coords', 'Local coords', 'bool', { tip: 'Particles move with the emitter (on) or stay where they were born (off).' }),
      F('draw_order', 'Draw order', 'select', { options: [['index', 'Index'], ['lifetime', 'Lifetime'], ['reverse_lifetime', 'Reverse lifetime'], ['view_depth', 'View depth']], adv: true }), F('seed', 'Seed', 'int', { min: 0, max: 99999, tip: 'Another seed gives another random pattern.' })],
    summary: (p) => `${p.amount} particles · ${p.lifetime} s${p.one_shot ? ' · once' : ''}` },
  shape: { names: ['Emission shape', 'POP Source › Emission Type', 'Process › Emission Shape', 'Shape Location'], icon: 'shapes', colour: '#e06c75',
    tip: 'Where particles are born.',
    fields: [F('process.emission_shape', 'Shape', 'select', { options: [['point', 'Point'], ['sphere', 'Sphere'], ['sphere_surface', 'Sphere surface'], ['box', 'Box'], ['ring', 'Ring']] }),
      F('process.emission_sphere_radius', 'Radius', 'float', { min: 0, step: 0.05, show: (p) => /sphere/.test(p.process.emission_shape) }),
      F('process.emission_box_extents', 'Half size', 'vec3', { show: (p) => p.process.emission_shape === 'box' }),
      F('process.emission_ring_axis', 'Ring axis', 'vec3', { show: (p) => p.process.emission_shape === 'ring' }), F('process.emission_ring_radius', 'Ring radius', 'float', { min: 0, step: 0.05, show: (p) => p.process.emission_shape === 'ring' }),
      F('process.emission_ring_inner_radius', 'Inner radius', 'float', { min: 0, step: 0.05, show: (p) => p.process.emission_shape === 'ring' }), F('process.emission_ring_height', 'Ring height', 'float', { min: 0, step: 0.05, show: (p) => p.process.emission_shape === 'ring' }),
      F('process.emission_shape_offset', 'Offset', 'vec3')],
    summary: (p) => p.process.emission_shape.replace('_', ' ') },
  velocity: { names: ['Velocity', 'POP Velocity', 'Process › Direction + Initial Velocity', 'Add Velocity in Cone'], icon: 'move-up-right', colour: '#61afef',
    tip: 'Which way particles start moving, and how fast.',
    fields: [F('process.direction', 'Direction', 'vec3'), F('process.spread', 'Spread (°)', 'float', { min: 0, max: 180, step: 1 }), F('process.flatness', 'Flatness', 'float', { min: 0, max: 1, step: 0.01, adv: true }),
      F('process.initial_velocity_min', 'Speed min', 'float', { step: 0.05 }), F('process.initial_velocity_max', 'Speed max', 'float', { step: 0.05 }),
      F('process.angular_velocity_min', 'Spin min (°/s)', 'float', { step: 1, adv: true }), F('process.angular_velocity_max', 'Spin max (°/s)', 'float', { step: 1, adv: true }),
      F('process.particle_flag_align_y', 'Align to velocity', 'bool', { tip: 'Turn each particle to point where it flies (streaks, rain). Godot: Particle Flags › Align Y.' })],
    summary: (p) => `${p.process.initial_velocity_min}–${p.process.initial_velocity_max} m/s · ${p.process.spread}°` },
  forces: { names: ['Gravity & accelerations', 'POP Force', 'Process › Gravity + Accelerations', 'Gravity Force + Acceleration'], icon: 'arrow-down', colour: '#98c379',
    tip: 'Pull downwards, speed up, push outwards or spin around the emitter.',
    fields: [F('process.gravity', 'Gravity', 'vec3'), F('process.linear_accel_min', 'Linear min', 'float', { step: 0.1, adv: true }), F('process.linear_accel_max', 'Linear max', 'float', { step: 0.1, adv: true }),
      F('process.radial_accel_min', 'Radial min', 'float', { step: 0.1, tip: 'Positive pushes away from the emitter, negative pulls in.' }), F('process.radial_accel_max', 'Radial max', 'float', { step: 0.1 }),
      F('process.tangential_accel_min', 'Swirl min', 'float', { step: 0.1, tip: 'Tangential acceleration: spins particles around the emitter.' }), F('process.tangential_accel_max', 'Swirl max', 'float', { step: 0.1 })],
    summary: (p) => `gravity ${p.process.gravity[1]}` },
  drag: { names: ['Drag', 'POP Drag', 'Process › Damping', 'Drag'], icon: 'wind', colour: '#56b6c2', tip: 'Slows particles down over time (Godot: damping).',
    fields: [F('process.damping_min', 'Damping min', 'float', { min: 0, step: 0.05 }), F('process.damping_max', 'Damping max', 'float', { min: 0, step: 0.05 })],
    summary: (p) => `${p.process.damping_min}–${p.process.damping_max}` },
  turbulence: { names: ['Turbulence', 'POP Wind (curl noise)', 'Process › Turbulence', 'Curl Noise Force'], icon: 'tornado', colour: '#c678dd', tip: 'Swirling noise: smoke, fire, fireflies, magic.',
    fields: [F('process.turbulence_enabled', 'Enabled', 'bool'), F('process.turbulence_noise_strength', 'Strength', 'float', { min: 0, step: 0.05 }), F('process.turbulence_noise_scale', 'Scale', 'float', { min: 0.01, step: 0.1, tip: 'Bigger = larger, slower swirls.' }),
      F('process.turbulence_noise_speed', 'Drift', 'vec3', { adv: true }), F('process.turbulence_noise_speed_random', 'Drift random', 'float', { min: 0, step: 0.05, adv: true }),
      F('process.turbulence_influence_min', 'Influence min', 'float', { min: 0, max: 1, step: 0.01 }), F('process.turbulence_influence_max', 'Influence max', 'float', { min: 0, max: 1, step: 0.01 })],
    summary: (p) => `strength ${p.process.turbulence_noise_strength}` },
  attractors: { names: ['Attractors', 'POP Attract', 'Process › Attractor Interaction', 'Point Attraction Force'], icon: 'magnet', colour: '#e5c07b', tip: 'Lets the scene\'s attractor nodes pull these particles.',
    fields: [F('process.attractor_interaction_enabled', 'React to attractors', 'bool')], summary: () => 'attractor nodes in the scene' },
  collision: { names: ['Collision', 'POP Collision Detect', 'Process › Collision', 'Collision'], icon: 'shield', colour: '#d19a66', tip: 'Particles bounce off (or vanish on) the scene\'s collision nodes.',
    fields: [F('process.collision_mode', 'Mode', 'select', { options: [['rigid', 'Bounce (rigid)'], ['hide_on_contact', 'Vanish on contact'], ['disabled', 'Off']] }), F('process.collision_bounce', 'Bounce', 'float', { min: 0, max: 1, step: 0.05 }), F('process.collision_friction', 'Friction', 'float', { min: 0, max: 1, step: 0.05 })],
    summary: (p) => p.process.collision_mode.replace(/_/g, ' ') },
  size: { names: ['Size over life', 'POP Attribute › pscale', 'Process › Scale + Angle', 'Scale Sprite Size'], icon: 'scale-3d', colour: '#a0c4ff', tip: 'How big particles are, and how that changes over their life.',
    fields: [F('process.scale_min', 'Scale min', 'float', { min: 0, step: 0.05 }), F('process.scale_max', 'Scale max', 'float', { min: 0, step: 0.05 }), F('process.scale_curve', 'Over life', 'curve'),
      F('process.angle_min', 'Angle min (°)', 'float', { step: 1, adv: true }), F('process.angle_max', 'Angle max (°)', 'float', { step: 1, adv: true })],
    summary: (p) => `×${p.process.scale_min}–${p.process.scale_max}` },
  color: { names: ['Colour over life', 'POP Color', 'Process › Color + Color Ramp', 'Color from Curve'], icon: 'palette', colour: '#ff79c6', tip: 'Colour and transparency over each particle\'s life.',
    fields: [F('process.color', 'Colour', 'color'), F('process.color_ramp', 'Over life', 'ramp'), F('process.hue_variation_min', 'Hue variation min', 'float', { min: -1, max: 1, step: 0.01, adv: true }), F('process.hue_variation_max', 'Hue variation max', 'float', { min: -1, max: 1, step: 0.01, adv: true })],
    summary: (p) => (p.process.color_ramp ? `${p.process.color_ramp.length}-stop ramp` : p.process.color) },
  render: { names: ['Render', 'Render (display flag)', 'Draw Pass 1 + Material', 'Sprite / Mesh Renderer'], icon: 'eye', colour: '#b257bc', fixed: true, output: true, tip: 'What each particle looks like: a sprite that faces the camera, or a small mesh.',
    fields: [F('draw.mesh', 'Draw pass', 'select', { options: [['QuadMesh', 'Sprite (QuadMesh)'], ['SphereMesh', 'Sphere (SphereMesh)'], ['BoxMesh', 'Cube (BoxMesh)']] }),
      F('draw.size', 'Sprite size', 'vec2', { show: (p) => p.draw.mesh === 'QuadMesh' }), F('draw.radius', 'Mesh radius', 'float', { min: 0.001, step: 0.01, show: (p) => p.draw.mesh !== 'QuadMesh' }),
      F('draw.blobby', 'Merge into liquid', 'bool', { show: (p) => p.draw.mesh === 'SphereMesh', tip: 'Melts neighbouring drops into one smooth, wobbling water surface (metaballs), meshed every frame like the liquid simulations. Diffuser viewport and renders only: Godot gets the separate spheres (it has no particle metaballs).' }),
      dyn(F('material.texture', 'Sprite', 'select', { show: (p) => p.draw.mesh === 'QuadMesh', tip: 'The picture on each particle. Pixel and Mine sprites are pixel art (sharp, nearest filtering); draw your own in the Quick FX workspace.' }), allSprites),
      F('material.particles_anim_h_frames', 'Sheet columns', 'int', { min: 1, max: 64, adv: true, show: (p) => p.draw.mesh === 'QuadMesh', tip: 'Frames side by side in the sprite sheet. Godot: StandardMaterial3D › Particles Anim › H Frames.' }),
      F('material.particles_anim_v_frames', 'Sheet rows', 'int', { min: 1, max: 64, adv: true, show: (p) => p.draw.mesh === 'QuadMesh', tip: 'Godot: Particles Anim › V Frames.' }),
      F('process.anim_speed_min', 'Sheet speed min', 'float', { min: 0, step: 0.1, show: (p) => (p.material.particles_anim_h_frames || 1) * (p.material.particles_anim_v_frames || 1) > 1, tip: 'How many times the sheet plays in a particle\'s life (1 = once). Godot: Animation › Speed.' }),
      F('process.anim_speed_max', 'Sheet speed max', 'float', { min: 0, step: 0.1, show: (p) => (p.material.particles_anim_h_frames || 1) * (p.material.particles_anim_v_frames || 1) > 1 }),
      F('process.anim_offset_max', 'Random start frame', 'float', { min: 0, max: 1, step: 0.05, adv: true, show: (p) => (p.material.particles_anim_h_frames || 1) * (p.material.particles_anim_v_frames || 1) > 1, tip: 'Start each particle at a random frame (0 = all at the first). Godot: Animation › Offset Max.' }),
      F('material.pixel_snap', 'Pixel snap (px/m)', 'int', { min: 0, max: 512, show: (p) => p.draw.mesh === 'QuadMesh', tip: 'Snap particles to a pixel grid this many pixels per metre, for crisp pixel art (0 = off). Exported to Godot as a small shader.' }), F('material.billboard', 'Billboard', 'select', { options: [['enabled', 'Face the camera'], ['disabled', 'Flat (no billboard)']], show: (p) => p.draw.mesh === 'QuadMesh' }),
      F('material.albedo', 'Albedo', 'color'), F('material.emission_energy', 'Glow energy', 'float', { min: 0, step: 0.1, tip: 'Brightness multiplier. Above 1 the sprite glows (with World › Glow).' }),
      F('material.blend', 'Blend', 'select', { options: [['add', 'Add (glow, fire, magic)'], ['mix', 'Mix (smoke, rain, dust)']] }), F('material.vertex_color_use_as_albedo', 'Use particle colour', 'bool', { adv: true }), F('material.unshaded', 'Unshaded', 'bool', { show: (p) => p.draw.mesh !== 'QuadMesh' })],
    summary: (p) => (p.draw.mesh === 'QuadMesh' ? `${p.material.texture} sprite · ${p.material.blend}` : p.draw.mesh) },
};
// every number, vector and colour of the process material can be keyed on the timeline, like in Godot
// (AnimationPlayer track "<node>:process_material:<field>"); e.g. rain that starts slowly: key Amount ratio and Speed min
for (const m of Object.values(MODULES)) for (const f of m.fields) {
  const fm = /^process\.(\w+)$/.exec(f.k); if (!fm || !['float', 'vec3', 'color'].includes(f.type) || f.key) continue;
  f.key = 'pm:' + fm[1];
  PROPS[f.key] = { label: f.label.replace(/ \(.*\)$/, ''), kind: f.type, godot: 'process_material:' + fm[1], types: ['GPUParticles3D'], min: f.min, max: f.max, step: f.step, particle: true };
}
export const MODULE_ORDER = ['emitter', 'shape', 'velocity', 'forces', 'drag', 'turbulence', 'attractors', 'collision', 'size', 'color', 'render'];
export const STYLE = { diffuser: 0, houdini: 1, godot: 2, unreal: 3 };
export const moduleName = (type, style = 'diffuser') => MODULES[type]?.names[STYLE[style] ?? 0] || type;

// support per target engine: 'native' | 'convert' | 'bake'
export function exportNote(type, target) {
  if (target === 'godot') return ['native', 'Exports 1:1 to Godot.'];
  // Unreal (update 6): a live Niagara system from the Diffuser template, except what the template can't do (baked)
  if (target === 'unreal') return type === 'collision' || type === 'attractors' ? ['bake', 'Unreal: an effect using this stays a baked Geometry Cache (the Niagara template has no collisions or attractors).']
    : ['convert', 'Unreal: a User Parameter of the Diffuser Niagara template (live), or a baked Geometry Cache if you export with Particles: Baked caches.'];
  return ['bake', 'Baked into an animated cache (Alembic or glTF shape keys): no live particles there.'];
}

// the modules that are active: walk the chain from the emitter to the render node
export function activeModules(graph) {
  if (!graph?.nodes) return new Set(MODULE_ORDER);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const start = graph.nodes.find((n) => n.type === 'emitter'); const out = new Set(); let cur = start; const seen = new Set();
  while (cur && !seen.has(cur.id)) { seen.add(cur.id); if (!cur.bypass) out.add(cur.type); const l = graph.links.find((x) => x.from[0] === cur.id); cur = l ? byId.get(l.to[0]) : null; }
  out.add('emitter'); out.add('render');
  return out;
}
// what is really simulated: properties of inactive modules go back to Godot's defaults
export function effectiveProps(props) {
  const act = activeModules(props.graph);
  const out = JSON.parse(JSON.stringify({ ...props, graph: undefined }));
  for (const [type, m] of Object.entries(MODULES)) {
    if (act.has(type)) continue;
    for (const f of m.fields) setPath(out, f.k, JSON.parse(JSON.stringify(get(DEF, f.k) ?? null)));
  }
  if (!act.has('turbulence')) out.process.turbulence_enabled = false;
  if (!act.has('collision')) out.process.collision_mode = 'disabled';
  if (!act.has('attractors')) out.process.attractor_interaction_enabled = false;
  return out;
}
export const fieldDefault = (path) => JSON.parse(JSON.stringify(get(DEF, path) ?? null));
