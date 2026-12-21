// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Quick FX: one-click game effects, each in two styles.
//   pixel:  pixel-art sprites, nearest filtering, pixel snap, stepped colour ramps
//   hi-bit: soft sprites, smooth ramps, more particles, glow
// An effect is an ordinary GPUParticles3D (Godot 1:1) with props.quickfx = { preset, style, ppu, px_scale }.
import { defaultParticleProps } from './particles.js';
import { spriteInfo } from './sprites.js';

const deep = (o) => JSON.parse(JSON.stringify(o));
const merge = (o, p) => { for (const [k, v] of Object.entries(p)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' ? merge({ ...o[k] }, v) : v; return o; };
// colour ramps: smooth (hi-bit) or in hard steps (pixel art)
const ramp = (cols, alphaEnd = 0) => cols.map((c, i) => ({ t: cols.length > 1 ? i / (cols.length - 1) : 0, c, a: i === cols.length - 1 ? alphaEnd : 1 }));
const steps = (cols) => { const out = []; const n = cols.length; cols.forEach((c, i) => { out.push({ t: i / n, c, a: 1 }); out.push({ t: Math.max(i / n, (i + 1) / n - 0.001), c, a: 1 }); }); return out; };

// p: the effect in both styles: common settings, then pixel / hibit overrides
const FX = {
  heal: { label: 'Healing aura', icon: 'heart-pulse', tip: 'Green crosses and sparkles rising around the feet.', colors: ['#a8f7a0', '#5ce07a', '#26b45e', '#0f6e46'],
    common: { amount: 40, lifetime: 1.6, process: { emission_shape: 'ring', emission_ring_axis: [0, 1, 0], emission_ring_radius: 0.6, emission_ring_inner_radius: 0.45, emission_ring_height: 0.05, direction: [0, 1, 0], spread: 6, initial_velocity_min: 0.6, initial_velocity_max: 1.2, gravity: [0, 0.4, 0], damping_min: 0.2, damping_max: 0.5 } },
    pixel: { sprite: 'px:cross', px_scale: 1, blend: 'mix' }, hibit: { sprite: 'star', amount: 90, size: 0.18, blend: 'add', turbulence: 0.3 } },
  explosion: { label: 'Explosion', icon: 'bomb', tip: 'A one-shot fireball that turns to smoke.', colors: ['#fffbe0', '#ffd84a', '#ff8a2a', '#d23a1e', '#3a2a2a'],
    common: { amount: 60, lifetime: 1.1, one_shot: true, explosiveness: 1, process: { emission_shape: 'sphere', emission_sphere_radius: 0.2, spread: 180, initial_velocity_min: 2.5, initial_velocity_max: 6, gravity: [0, 0.6, 0], damping_min: 3, damping_max: 5, angle_min: -180, angle_max: 180, scale_min: 0.8, scale_max: 1.4 } },
    pixel: { sprite: 'px:puff', px_scale: 1, blend: 'mix', anim: 1 }, hibit: { sprite: 'smoke', amount: 160, size: 0.7, blend: 'add', scale_curve: [[0, 0.4], [0.3, 1], [1, 1.4]] } },
  fireburst: { label: 'Fire burst', icon: 'flame', tip: 'A quick upward burst of flames.', colors: ['#fff4b0', '#ffcf3a', '#ff7b1c', '#c8301a'],
    common: { amount: 40, lifetime: 0.8, explosiveness: 0.6, process: { emission_shape: 'sphere', emission_sphere_radius: 0.25, direction: [0, 1, 0], spread: 25, initial_velocity_min: 0.8, initial_velocity_max: 1.8, gravity: [0, 1.2, 0], damping_min: 2, damping_max: 3 } },
    pixel: { sprite: 'px:flame', px_scale: 1, blend: 'mix', anim: 1 }, hibit: { sprite: 'smoke', amount: 40, size: 0.3, blend: 'add', scale_curve: [[0, 1], [1, 0.2]], turbulence: 0.6 } },
  shield: { label: 'Magic shield', icon: 'shield', tip: 'A shimmering bubble of light around a character.', colors: ['#e8f6ff', '#7ac8ff', '#3a7cff', '#5a2ae8'],
    common: { amount: 60, lifetime: 1.2, process: { emission_shape: 'sphere_surface', emission_sphere_radius: 1, emission_shape_offset: [0, 1, 0], spread: 180, initial_velocity_min: 0, initial_velocity_max: 0.05, gravity: [0, 0, 0], tangential_accel_min: 0.6, tangential_accel_max: 1.2, scale_curve: [[0, 0], [0.2, 1], [0.8, 1], [1, 0]] } },
    pixel: { sprite: 'px:twinkle', px_scale: 1, blend: 'add', anim: 2 }, hibit: { sprite: 'flare', amount: 220, size: 0.16, blend: 'add' } },
  sparkles: { label: 'Sparkles', icon: 'sparkles', tip: 'Twinkling stars around a pick-up or a magic object.', colors: ['#ffffff', '#fff2a8', '#ffcf4a', '#ff9a3a'],
    common: { amount: 24, lifetime: 1.4, process: { emission_shape: 'box', emission_box_extents: [0.6, 0.6, 0.6], emission_shape_offset: [0, 0.8, 0], spread: 180, initial_velocity_min: 0.05, initial_velocity_max: 0.2, gravity: [0, 0.1, 0], scale_curve: [[0, 0], [0.25, 1], [0.75, 1], [1, 0]] } },
    pixel: { sprite: 'px:twinkle', px_scale: 1, blend: 'add', anim: 1 }, hibit: { sprite: 'star', amount: 50, size: 0.3, blend: 'add' } },
  smokepuff: { label: 'Smoke puff', icon: 'cloud', tip: 'A one-shot puff of smoke (landing, disappearing, teleport).', colors: ['#f2f2f2', '#c6c6cc', '#8d8d96', '#55555e'],
    common: { amount: 18, lifetime: 1.2, one_shot: true, explosiveness: 0.9, process: { emission_shape: 'sphere', emission_sphere_radius: 0.25, spread: 180, initial_velocity_min: 0.6, initial_velocity_max: 1.4, gravity: [0, 0.4, 0], damping_min: 1.5, damping_max: 2.5, angle_min: -180, angle_max: 180, scale_min: 0.8, scale_max: 1.3 } },
    pixel: { sprite: 'px:puff', px_scale: 1, blend: 'mix', anim: 1 }, hibit: { sprite: 'smoke', amount: 30, size: 0.8, blend: 'mix', scale_curve: [[0, 0.5], [1, 1.5]] } },
  hit: { label: 'Hit impact', icon: 'zap', tip: 'A fast one-shot burst of shards when something gets hit.', colors: ['#ffffff', '#fff1a0', '#ffb43a', '#ff5a2a'],
    common: { amount: 16, lifetime: 0.4, one_shot: true, explosiveness: 1, process: { emission_shape: 'point', direction: [0, 0, 1], spread: 180, flatness: 0.7, initial_velocity_min: 3, initial_velocity_max: 6, gravity: [0, 0, 0], damping_min: 6, damping_max: 10, angle_min: -180, angle_max: 180, particle_flag_align_y: false } },
    pixel: { sprite: 'px:shard', px_scale: 1, blend: 'mix' }, hibit: { sprite: 'spark', amount: 40, size: [0.06, 0.4], blend: 'add', align: true } },
  poison: { label: 'Poison cloud', icon: 'skull', tip: 'Slow, bubbling green fumes (with skulls in pixel style).', colors: ['#d8ff9a', '#7ee04a', '#3a9a3a', '#5a2a7a'],
    common: { amount: 40, lifetime: 2.4, process: { emission_shape: 'sphere', emission_sphere_radius: 0.7, emission_shape_offset: [0, 0.4, 0], direction: [0, 1, 0], spread: 40, initial_velocity_min: 0.15, initial_velocity_max: 0.4, gravity: [0, 0.15, 0], damping_min: 0.3, damping_max: 0.6, scale_curve: [[0, 0.3], [0.3, 1], [1, 0.8]] } },
    pixel: { sprite: 'px:bubble', px_scale: 1, blend: 'mix', turbulence: 0.4 }, hibit: { sprite: 'smoke', amount: 70, size: 0.7, blend: 'mix', turbulence: 0.5 } },
  splash: { label: 'Water splash', icon: 'droplets', tip: 'Drops thrown up when something lands in water.', colors: ['#ffffff', '#c8ecff', '#6ac0ff', '#2a7ad8'],
    common: { amount: 30, lifetime: 0.9, one_shot: true, explosiveness: 0.95, process: { emission_shape: 'ring', emission_ring_axis: [0, 1, 0], emission_ring_radius: 0.25, emission_ring_inner_radius: 0.1, emission_ring_height: 0.02, direction: [0, 1, 0], spread: 35, initial_velocity_min: 2.5, initial_velocity_max: 4.5, gravity: [0, -9.8, 0], particle_flag_align_y: true } },
    pixel: { sprite: 'px:drop', px_scale: 1, blend: 'mix' }, hibit: { sprite: 'soft', amount: 80, size: [0.08, 0.16], blend: 'mix', align: true } },
  levelup: { label: 'Level up', icon: 'arrow-big-up', tip: 'A column of golden light rising.', colors: ['#ffffff', '#fff3a0', '#ffd23a', '#ff9a1a'],
    common: { amount: 50, lifetime: 1.2, process: { emission_shape: 'ring', emission_ring_axis: [0, 1, 0], emission_ring_radius: 0.45, emission_ring_inner_radius: 0.35, emission_ring_height: 0.05, direction: [0, 1, 0], spread: 2, initial_velocity_min: 1.6, initial_velocity_max: 2.6, gravity: [0, 0.5, 0] } },
    pixel: { sprite: 'px:twinkle', px_scale: 1, blend: 'add', anim: 1 }, hibit: { sprite: 'spark', amount: 120, size: [0.05, 0.35], blend: 'add', align: true } },
  coins: { label: 'Coin burst', icon: 'coins', tip: 'Spinning coins popping out and bouncing on the floor.', colors: ['#fff7c0', '#ffd23a', '#e89a1a', '#b86a10'],
    common: { amount: 14, lifetime: 1.6, one_shot: true, explosiveness: 0.9, process: { emission_shape: 'point', emission_shape_offset: [0, 0.3, 0], direction: [0, 1, 0], spread: 30, initial_velocity_min: 3, initial_velocity_max: 4.5, gravity: [0, -9.8, 0], collision_mode: 'rigid', collision_bounce: 0.35, collision_friction: 0.4 } },
    pixel: { sprite: 'px:coin', px_scale: 1, blend: 'mix', anim: 3 }, hibit: { sprite: 'px:coin', px_scale: 2, blend: 'mix', anim: 3 } },
  dust: { label: 'Landing dust', icon: 'wind', tip: 'A ring of dust rolling out when a character lands.', colors: ['#efe2c8', '#c8b292', '#9a8466', '#6a5a46'],
    common: { amount: 20, lifetime: 0.7, one_shot: true, explosiveness: 1, process: { emission_shape: 'ring', emission_ring_axis: [0, 1, 0], emission_ring_radius: 0.25, emission_ring_inner_radius: 0.2, emission_ring_height: 0.01, emission_shape_offset: [0, 0.05, 0], direction: [0, 0.15, 0], spread: 180, flatness: 1, initial_velocity_min: 1.5, initial_velocity_max: 2.5, gravity: [0, 0.3, 0], damping_min: 3, damping_max: 4, radial_accel_min: 0.5, radial_accel_max: 1 } },
    pixel: { sprite: 'px:puff', px_scale: 1, blend: 'mix', anim: 1 }, hibit: { sprite: 'smoke', amount: 40, size: 0.4, blend: 'mix', scale_curve: [[0, 0.4], [1, 1.2]] } },
};
export const QUICKFX = FX;
export const QUICKFX_LIST = Object.entries(FX).map(([k, v]) => [k, v.label]);
export const PPU = 32;   // pixel style: pixels per metre (a sprite pixel is 1/32 m at Pixel scale 1)

// the quad size that keeps a pixel sprite pixel-perfect
export function pixelSize(sprite, pxScale, ppu = PPU) { const i = spriteInfo(sprite) || { w: 8, h: 8, hframes: 1, vframes: 1 }; return [i.w / i.hframes / ppu * pxScale, i.h / i.vframes / ppu * pxScale]; }
// sets the sprite of a particle effect (sheet frames, filtering and size follow it)
export function setSprite(props, sprite, { pxScale = props.quickfx?.px_scale || 1 } = {}) {
  const i = spriteInfo(sprite); const m = props.material ||= {};
  m.texture = sprite; m.particles_anim_h_frames = i?.hframes || 1; m.particles_anim_v_frames = i?.vframes || 1; m.particles_anim_loop = true;
  const pixel = !!i?.pixel && /^(px|sprite):/.test(sprite);
  m.texture_filter = pixel ? 'nearest' : 'linear';
  if (pixel) { props.draw = { ...(props.draw || {}), mesh: 'QuadMesh', size: pixelSize(sprite, pxScale, props.quickfx?.ppu || PPU) }; }
  if ((i?.hframes || 1) * (i?.vframes || 1) > 1 && !(props.process.anim_speed_max > 0)) { props.process.anim_speed_min = props.process.anim_speed_max = 1; }
  if ((i?.hframes || 1) * (i?.vframes || 1) <= 1) { props.process.anim_speed_min = props.process.anim_speed_max = 0; }
  return props;
}
export function buildQuickFX(key, style = 'pixel', { colors } = {}) {
  const fx = FX[key]; if (!fx) throw new Error('No Quick FX "' + key + '".');
  const S = fx[style] || fx.pixel; const p = merge(defaultParticleProps('none'), deep(fx.common));
  const cols = colors || fx.colors;
  p.process.color = '#ffffff'; p.process.color_ramp = style === 'pixel' ? steps(cols) : ramp(cols, 0);
  if (style === 'pixel') p.process.color_ramp.push({ t: 1, c: cols[cols.length - 1], a: 0 });
  if (style !== 'pixel' && (S.blend || 'add') === 'add') p.process.color_ramp.forEach((s) => (s.a *= 0.65));   // additive sprites pile up: keep them from burning to white
  if (S.amount) p.amount = S.amount;
  if (S.scale_curve) p.process.scale_curve = S.scale_curve;
  if (S.turbulence) { p.process.turbulence_enabled = true; p.process.turbulence_noise_strength = S.turbulence * 2; p.process.turbulence_noise_scale = 3; p.process.turbulence_influence_min = S.turbulence * 0.3; p.process.turbulence_influence_max = S.turbulence * 0.6; }
  if (S.align) p.process.particle_flag_align_y = true;
  p.material = { billboard: 'enabled', albedo: '#ffffff', texture: 'soft', vertex_color_use_as_albedo: true, emission_energy: style === 'pixel' ? 1 : 1.2, blend: S.blend || 'add', unshaded: true, pixel_snap: style === 'pixel' ? PPU : 0 };
  p.quickfx = { preset: key, style, ppu: PPU, px_scale: S.px_scale || 1 };
  p.draw = { mesh: 'QuadMesh', size: Array.isArray(S.size) ? S.size : [S.size || 0.2, S.size || 0.2], radius: 0.1 };
  setSprite(p, S.sprite, { pxScale: S.px_scale || 1 });
  if (S.anim) { p.process.anim_speed_min = S.anim * 0.8; p.process.anim_speed_max = S.anim * 1.2; }
  if (style === 'pixel') { p.fixed_fps = 24; p.draw_order = 'index'; }
  return p;
}
// the effect's settings the Quick FX panel shows (simple words, several Godot fields at once)
export function quickGet(p, k) {
  const M = p.process;
  switch (k) {
    case 'speed': return (M.initial_velocity_min + M.initial_velocity_max) / 2;
    case 'gravity': return M.gravity[1];
    case 'scale': return (M.scale_min + M.scale_max) / 2;
    default: return null;
  }
}
export function quickSet(p, k, v) {
  const M = p.process;
  switch (k) {
    case 'speed': { const a = (M.initial_velocity_min + M.initial_velocity_max) / 2 || 1, r = v / a; M.initial_velocity_min = +(M.initial_velocity_min * r).toFixed(3); M.initial_velocity_max = +(M.initial_velocity_max * r).toFixed(3); if (!a) { M.initial_velocity_min = v * 0.8; M.initial_velocity_max = v * 1.2; } break; }
    case 'gravity': M.gravity = [M.gravity[0], v, M.gravity[2]]; break;
    case 'scale': { const a = (M.scale_min + M.scale_max) / 2 || 1, r = v / a; M.scale_min = +(M.scale_min * r).toFixed(3); M.scale_max = +(M.scale_max * r).toFixed(3); break; }
  }
}

// ---------- Weather (Quick FX › Weather): Rain, Snow and Hail in the gallery's two styles ----------
// pixel:  Godot GPUParticles3D with 2D pixel-art sprites (px:rainstreak, px:flake, px:hail, px:splash), stepped colours,
//         pixel snap: no 3D meshes;
// hi-bit: the realistic version: thin motion streaks with splashes, two sizes of drifting flakes, and real hailstones
//         (SphereMesh particles) bouncing off a ground collider (GPUParticlesCollisionBox3D) with ice chips.
// Each is a Node3D of ordinary GPUParticles3D layers, so every layer exports 1:1.
export const WEATHER = {
  rain: { label: 'Rain', icon: 'cloud-rain', tip: 'Rain over a 10 m square, with splashes on the ground.', colors: ['#e8f4ff', '#a8c8ff', '#6a94d8'] },
  snow: { label: 'Snow', icon: 'snowflake', tip: 'Snow drifting down over a 10 m square.', colors: ['#ffffff', '#e6f0ff', '#b8c8e8'] },
  hail: { label: 'Hail', icon: 'cloud-hail', tip: 'Hailstones that bounce on the ground (a collision box is included).', colors: ['#ffffff', '#dcecff', '#9ab4d8'] },
};
export const WEATHER_LIST = Object.entries(WEATHER).map(([k, v]) => [k, v.label]);
const AREA = { emission_shape: 'box', emission_box_extents: [5, 0.1, 5], emission_shape_offset: [0, 6, 0] };
const GROUND = { emission_shape: 'box', emission_box_extents: [5, 0.01, 5], emission_shape_offset: [0, 0.02, 0] };
function pixelLayer(base, sprite, cols, over = {}) {
  const p = merge(defaultParticleProps(base), deep(over));
  p.process.color = '#ffffff'; p.process.color_ramp = steps(cols); p.process.color_ramp.push({ t: 1, c: cols[cols.length - 1], a: over.fadeEnd === false ? 1 : 0 });
  p.material = { ...p.material, billboard: 'enabled', albedo: '#ffffff', vertex_color_use_as_albedo: true, blend: 'mix', unshaded: true, emission_energy: 1, pixel_snap: PPU };
  p.quickfx = { preset: 'weather', style: 'pixel', ppu: PPU, px_scale: 1 };
  setSprite(p, sprite, { pxScale: 1 }); p.fixed_fps = 24; p.draw_order = 'index'; delete p.fadeEnd; return p;
}
function softLayer(base, over) { const p = merge(defaultParticleProps(base), deep(over)); p.material = { ...p.material, texture_filter: 'linear' }; return p; }
export function buildWeather(key, style = 'pixel') {
  const W = WEATHER[key]; if (!W) throw new Error('No weather "' + key + '".');
  const L = (name, props, pos = [0, 0, 0]) => ({ type: 'GPUParticles3D', name, props, pos });
  const ground = { type: 'GPUParticlesCollisionBox3D', name: 'Ground', pos: [0, -0.05, 0], props: { size: [12, 0.1, 12] } };
  if (style === 'pixel') {
    if (key === 'rain') return [
      L('Rain', pixelLayer('rain', 'px:rainstreak', W.colors, { amount: 500, lifetime: 0.7, process: { ...AREA, initial_velocity_min: 8, initial_velocity_max: 9, spread: 1, particle_flag_align_y: true, collision_mode: 'hide_on_contact' } })),
      L('Splashes', pixelLayer('rain', 'px:splash', ['#ffffff', '#c8e0ff'], { amount: 160, lifetime: 0.25, process: { ...GROUND, direction: [0, 1, 0], spread: 0, initial_velocity_min: 0, initial_velocity_max: 0, gravity: [0, 0, 0], particle_flag_align_y: false, collision_mode: 'disabled', anim_speed_min: 1, anim_speed_max: 1 } })),
    ];
    if (key === 'snow') return [L('Snow', pixelLayer('snow', 'px:flake', W.colors, { amount: 260, lifetime: 7, preprocess: 7, process: { ...AREA, angle_min: 0, angle_max: 0 }, fadeEnd: false }))];
    return [
      L('Hail', pixelLayer('rain', 'px:hail', W.colors, { amount: 120, lifetime: 1.6, process: { ...AREA, initial_velocity_min: 6, initial_velocity_max: 8, spread: 3, particle_flag_align_y: false, collision_mode: 'rigid', collision_bounce: 0.45, collision_friction: 0.3 }, fadeEnd: false })),
      ground,
    ];
  }
  // realistic
  if (key === 'rain') return [
    L('Streaks', softLayer('rain', { amount: 1800, lifetime: 0.6, process: { ...AREA, initial_velocity_min: 11, initial_velocity_max: 13, spread: 1.5, color_ramp: [{ t: 0, c: '#dfeeff', a: 0.55 }, { t: 1, c: '#a8c8ff', a: 0.45 }], collision_mode: 'hide_on_contact' }, draw: { mesh: 'QuadMesh', size: [0.012, 0.5] }, material: { texture: 'spark', blend: 'mix', emission_energy: 0.4, unshaded: true } })),
    L('Splashes', softLayer('sparks', { amount: 520, lifetime: 0.35, process: { ...GROUND, direction: [0, 1, 0], spread: 55, initial_velocity_min: 0.8, initial_velocity_max: 1.8, gravity: [0, -9.8, 0], damping_min: 0, damping_max: 0, particle_flag_align_y: true, scale_curve: [[0, 1], [1, 0.4]], color_ramp: [{ t: 0, c: '#ffffff', a: 0.7 }, { t: 1, c: '#cfe2ff', a: 0 }], collision_mode: 'disabled' }, draw: { mesh: 'QuadMesh', size: [0.012, 0.06] }, material: { texture: 'spark', blend: 'mix', emission_energy: 0.4, unshaded: true } })),
  ];
  if (key === 'snow') return [
    L('Flakes', softLayer('snow', { amount: 900, lifetime: 8, preprocess: 8, process: { ...AREA, initial_velocity_min: 0.5, initial_velocity_max: 0.9, angle_min: -180, angle_max: 180, angular_velocity_min: -40, angular_velocity_max: 40, scale_min: 0.6, scale_max: 1.3, color_ramp: [{ t: 0, c: '#ffffff', a: 0.95 }, { t: 0.9, c: '#f2f6ff', a: 0.95 }, { t: 1, c: '#f2f6ff', a: 0 }] }, draw: { mesh: 'QuadMesh', size: [0.06, 0.06] }, material: { texture: 'star', blend: 'mix', emission_energy: 0.8, unshaded: true } })),
    L('Fine snow', softLayer('snow', { amount: 1600, lifetime: 9, preprocess: 9, process: { ...AREA, initial_velocity_min: 0.3, initial_velocity_max: 0.6, turbulence_noise_strength: 1.1, turbulence_influence_min: 0.2, turbulence_influence_max: 0.35, scale_min: 0.4, scale_max: 0.9, color_ramp: [{ t: 0, c: '#ffffff', a: 0.7 }, { t: 1, c: '#e8f0ff', a: 0 }] }, draw: { mesh: 'QuadMesh', size: [0.022, 0.022] }, material: { texture: 'soft', blend: 'mix', emission_energy: 0.8, unshaded: true } })),
  ];
  return [
    L('Hailstones', softLayer('rain', { amount: 260, lifetime: 2.4, process: { ...AREA, initial_velocity_min: 9, initial_velocity_max: 12, spread: 4, particle_flag_align_y: false, scale_min: 0.6, scale_max: 1.3, color: '#eef6ff', color_ramp: null, collision_mode: 'rigid', collision_bounce: 0.45, collision_friction: 0.4 }, draw: { mesh: 'SphereMesh', radius: 0.022 }, material: { albedo: '#eef6ff', unshaded: false, emission_energy: 0, roughness: 0.25, metallic: 0, refraction: 0.3, blend: 'mix' } })),
    L('Ice chips', softLayer('sparks', { amount: 260, lifetime: 0.3, process: { ...GROUND, direction: [0, 1, 0], spread: 70, initial_velocity_min: 0.8, initial_velocity_max: 2, gravity: [0, -9.8, 0], damping_min: 0, damping_max: 0, scale_curve: [[0, 1], [1, 0.3]], color_ramp: [{ t: 0, c: '#ffffff', a: 0.8 }, { t: 1, c: '#dcecff', a: 0 }], collision_mode: 'disabled' }, draw: { mesh: 'QuadMesh', size: [0.025, 0.025] }, material: { texture: 'soft', blend: 'mix', emission_energy: 0.5, unshaded: true } })),
    ground,
  ];
}
