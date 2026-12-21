// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// GPUParticles3D, 1:1 with Godot 4: the node's properties and its ParticleProcessMaterial use
// Godot's names, defaults and maths (emission shapes, spread/flatness, accelerations, damping,
// turbulence, attractors, collisions, scale curve, colour ramp). The preview simulates on the CPU
// with a fixed step and per-particle seeds, so it is deterministic: scrubbing the timeline to any
// time shows exactly the same frame. Rendering: instanced billboards or instanced meshes.
import * as THREE from 'three';
import { pixelSpriteTexture, spriteVersion } from './sprites.js';
import { liquidField, marchTets, relaxMesh } from './liquidsolver.js';

// ---------- defaults (Godot's own, except a draw pass so something shows) ----------
export function defaultParticleProps(preset = 'sparks') {
  const base = {
    emitting: true, amount: 64, amount_ratio: 1, lifetime: 1, one_shot: false, preprocess: 0, speed_scale: 1, explosiveness: 0, randomness: 0,
    fixed_fps: 30, local_coords: false, draw_order: 'index', seed: 0,
    process: {
      emission_shape: 'point', emission_sphere_radius: 1, emission_box_extents: [1, 1, 1], emission_ring_axis: [0, 0, 1], emission_ring_height: 1, emission_ring_radius: 1, emission_ring_inner_radius: 0, emission_shape_offset: [0, 0, 0],
      direction: [1, 0, 0], spread: 45, flatness: 0, initial_velocity_min: 0, initial_velocity_max: 0, angular_velocity_min: 0, angular_velocity_max: 0,
      gravity: [0, -9.8, 0], linear_accel_min: 0, linear_accel_max: 0, radial_accel_min: 0, radial_accel_max: 0, tangential_accel_min: 0, tangential_accel_max: 0, damping_min: 0, damping_max: 0,
      angle_min: 0, angle_max: 0, scale_min: 1, scale_max: 1, scale_curve: null, color: '#ffffff', color_ramp: null, hue_variation_min: 0, hue_variation_max: 0,
      turbulence_enabled: false, turbulence_noise_strength: 1, turbulence_noise_scale: 9, turbulence_noise_speed: [0, 0, 0], turbulence_noise_speed_random: 0.2, turbulence_influence_min: 0.1, turbulence_influence_max: 0.1,
      collision_mode: 'disabled', collision_friction: 0, collision_bounce: 0, attractor_interaction_enabled: true, particle_flag_align_y: false,
      anim_speed_min: 0, anim_speed_max: 0, anim_offset_min: 0, anim_offset_max: 0,
    },
    draw: { mesh: 'QuadMesh', size: [0.2, 0.2], radius: 0.1 },
    material: { billboard: 'enabled', albedo: '#ffffff', texture: 'soft', vertex_color_use_as_albedo: true, emission_energy: 1, blend: 'add', unshaded: true, particles_anim_h_frames: 1, particles_anim_v_frames: 1, particles_anim_loop: true, pixel_snap: 0 },
  };
  const P = PRESETS[preset]; if (P) P(base);
  return base;
}
const merge = (o, p) => { for (const [k, v] of Object.entries(p)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && o[k] && typeof o[k] === 'object' ? merge({ ...o[k] }, v) : v; return o; };
const G = (stops) => stops.map(([t, c, a = 1]) => ({ t, c, a }));
export const PRESETS = {
  sparks: (b) => merge(b, { amount: 120, lifetime: 0.9, process: { direction: [0, 1, 0], spread: 35, initial_velocity_min: 3, initial_velocity_max: 6, gravity: [0, -6, 0], damping_min: 0.5, damping_max: 1.5, scale_min: 0.6, scale_max: 1, particle_flag_align_y: true, color_ramp: G([[0, '#fff3c0'], [0.3, '#ffb03a'], [1, '#ff3a10', 0]]) }, draw: { size: [0.04, 0.3] }, material: { texture: 'spark', emission_energy: 3 } }),
  fire: (b) => merge(b, { amount: 90, lifetime: 1.1, process: { emission_shape: 'sphere', emission_sphere_radius: 0.25, direction: [0, 1, 0], spread: 12, initial_velocity_min: 0.6, initial_velocity_max: 1.2, gravity: [0, 1.4, 0], angle_min: -180, angle_max: 180, angular_velocity_min: -40, angular_velocity_max: 40, scale_min: 0.8, scale_max: 1.4, scale_curve: [[0, 0.4], [0.3, 1], [1, 0.1]], color_ramp: G([[0, '#fff6c8'], [0.25, '#ffb43c'], [0.6, '#ff4a12', 0.7], [1, '#3a0a04', 0]]), turbulence_enabled: true, turbulence_noise_strength: 1.2, turbulence_noise_scale: 4, turbulence_influence_min: 0.05, turbulence_influence_max: 0.15 }, draw: { size: [0.7, 0.7] }, material: { texture: 'smoke', emission_energy: 2.5 } }),
  smoke: (b) => merge(b, { amount: 60, lifetime: 3.5, process: { emission_shape: 'sphere', emission_sphere_radius: 0.3, direction: [0, 1, 0], spread: 15, initial_velocity_min: 0.5, initial_velocity_max: 0.9, gravity: [0, 0.25, 0], damping_min: 0.1, damping_max: 0.2, angle_min: -180, angle_max: 180, angular_velocity_min: -15, angular_velocity_max: 15, scale_curve: [[0, 0.3], [1, 2.4]], color_ramp: G([[0, '#9a9a9a', 0], [0.15, '#8a8a8a', 0.55], [1, '#5a5a5a', 0]]), turbulence_enabled: true, turbulence_noise_strength: 0.8, turbulence_noise_scale: 6, turbulence_influence_min: 0.05, turbulence_influence_max: 0.12 }, draw: { size: [1, 1] }, material: { texture: 'smoke', blend: 'mix', emission_energy: 1 }, draw_order: 'view_depth' }),
  magic: (b) => merge(b, { amount: 200, lifetime: 1.6, process: { emission_shape: 'ring', emission_ring_axis: [0, 1, 0], emission_ring_radius: 1, emission_ring_inner_radius: 0.85, emission_ring_height: 0.05, direction: [0, 1, 0], spread: 10, initial_velocity_min: 0.5, initial_velocity_max: 1.5, gravity: [0, 0, 0], tangential_accel_min: 2, tangential_accel_max: 3, scale_curve: [[0, 0], [0.2, 1], [1, 0]], color_ramp: G([[0, '#ffffff'], [0.4, '#d48cff'], [1, '#5a2aff', 0]]) }, draw: { size: [0.12, 0.12] }, material: { texture: 'star', emission_energy: 4 } }),
  fireflies: (b) => merge(b, { amount: 40, lifetime: 4, process: { emission_shape: 'box', emission_box_extents: [3, 1, 3], emission_shape_offset: [0, 1, 0], spread: 180, initial_velocity_min: 0.1, initial_velocity_max: 0.3, gravity: [0, 0, 0], scale_curve: [[0, 0], [0.2, 1], [0.8, 1], [1, 0]], color: '#d8ff6a', turbulence_enabled: true, turbulence_noise_strength: 1, turbulence_noise_scale: 3, turbulence_influence_min: 0.3, turbulence_influence_max: 0.5 }, draw: { size: [0.08, 0.08] }, material: { texture: 'soft', emission_energy: 5 } }),
  rain: (b) => merge(b, { amount: 400, lifetime: 1, process: { emission_shape: 'box', emission_box_extents: [5, 0.1, 5], emission_shape_offset: [0, 6, 0], direction: [0, -1, 0], spread: 2, initial_velocity_min: 9, initial_velocity_max: 11, gravity: [0, -9.8, 0], particle_flag_align_y: true, color: '#a8c8ff', collision_mode: 'hide_on_contact' }, draw: { size: [0.015, 0.35] }, material: { texture: 'spark', blend: 'mix', emission_energy: 0.6 } }),
  snow: (b) => merge(b, { amount: 300, lifetime: 6, preprocess: 6, process: { emission_shape: 'box', emission_box_extents: [5, 0.1, 5], emission_shape_offset: [0, 6, 0], direction: [0, -1, 0], spread: 10, initial_velocity_min: 0.6, initial_velocity_max: 1, gravity: [0, -0.3, 0], damping_min: 0.1, damping_max: 0.2, turbulence_enabled: true, turbulence_noise_strength: 0.6, turbulence_noise_scale: 5, turbulence_influence_min: 0.1, turbulence_influence_max: 0.2, scale_min: 0.5, scale_max: 1 }, draw: { size: [0.07, 0.07] }, material: { texture: 'soft', blend: 'mix', emission_energy: 1 } }),
  explosion: (b) => merge(b, { amount: 160, lifetime: 1.4, one_shot: true, explosiveness: 1, process: { emission_shape: 'sphere', emission_sphere_radius: 0.2, spread: 180, initial_velocity_min: 2, initial_velocity_max: 7, gravity: [0, -2, 0], damping_min: 2, damping_max: 4, angle_min: -180, angle_max: 180, scale_curve: [[0, 0.5], [0.15, 1.4], [1, 2]], color_ramp: G([[0, '#ffffff'], [0.12, '#ffd060'], [0.35, '#ff5a1a', 0.85], [0.7, '#3a2a28', 0.6], [1, '#1a1a1a', 0]]) }, draw: { size: [0.8, 0.8] }, material: { texture: 'smoke', emission_energy: 3 } }),
  fountain: (b) => merge(b, { amount: 500, lifetime: 1.6, process: { direction: [0, 1, 0], spread: 8, initial_velocity_min: 5.5, initial_velocity_max: 6.5, gravity: [0, -9.8, 0], collision_mode: 'rigid', collision_bounce: 0.25, collision_friction: 0.3, color_ramp: G([[0, '#d8f2ff'], [1, '#4a9cff', 0.2]]) }, draw: { mesh: 'SphereMesh', radius: 0.035, blobby: true }, material: { blend: 'mix', unshaded: false, emission_energy: 0, albedo: '#cfeeff', roughness: 0.05, refraction: 0.9 } }),
  portal: (b) => merge(b, { amount: 300, lifetime: 2, process: { emission_shape: 'ring', emission_ring_axis: [0, 0, 1], emission_ring_radius: 1.2, emission_ring_inner_radius: 1.1, emission_ring_height: 0.02, emission_shape_offset: [0, 1.5, 0], spread: 180, initial_velocity_min: 0, initial_velocity_max: 0.2, gravity: [0, 0, 0], radial_accel_min: -1.2, radial_accel_max: -0.6, tangential_accel_min: 1.5, tangential_accel_max: 2.5, scale_curve: [[0, 0], [0.3, 1], [1, 0]], color_ramp: G([[0, '#7af0ff'], [0.5, '#8a5cff'], [1, '#ff4adf', 0]]) }, draw: { size: [0.1, 0.1] }, material: { texture: 'soft', emission_energy: 4 } }),
  // refined starters: ordinary GPUParticles3D settings (Godot names), meant to be layered (see COMPOUNDS)
  flame_core: (b) => merge(b, { amount: 48, lifetime: 0.75, process: { emission_shape: 'sphere', emission_sphere_radius: 0.16, direction: [0, 1, 0], spread: 8, initial_velocity_min: 0.9, initial_velocity_max: 1.5, gravity: [0, 1.8, 0], damping_min: 0.4, damping_max: 0.8, angle_min: -180, angle_max: 180, angular_velocity_min: -90, angular_velocity_max: 90, scale_min: 0.7, scale_max: 1.2, scale_curve: [[0, 0.5], [0.25, 1], [1, 0.05]], color_ramp: G([[0, '#ffe39a', 0.55], [0.2, '#ffa236', 0.6], [0.55, '#e8400f', 0.45], [0.8, '#8a1a06', 0.25], [1, '#3a0804', 0]]), turbulence_enabled: true, turbulence_noise_strength: 1.6, turbulence_noise_scale: 3.5, turbulence_noise_speed: [0, 1.2, 0], turbulence_influence_min: 0.08, turbulence_influence_max: 0.2 }, draw: { size: [0.34, 0.46] }, material: { texture: 'smoke', emission_energy: 1.3, blend: 'add' } }),
  smoke_soft: (b) => merge(b, { amount: 36, lifetime: 4, preprocess: 2, process: { emission_shape: 'sphere', emission_sphere_radius: 0.2, emission_shape_offset: [0, 0.55, 0], direction: [0, 1, 0], spread: 14, initial_velocity_min: 0.35, initial_velocity_max: 0.6, gravity: [0, 0.18, 0], damping_min: 0.05, damping_max: 0.15, angle_min: -180, angle_max: 180, angular_velocity_min: -12, angular_velocity_max: 12, scale_min: 0.8, scale_max: 1.3, scale_curve: [[0, 0.35], [0.4, 1.2], [1, 2.6]], color_ramp: G([[0, '#2e2a28', 0], [0.12, '#3a3532', 0.38], [0.6, '#4e4a48', 0.22], [1, '#5e5c5c', 0]]), turbulence_enabled: true, turbulence_noise_strength: 0.9, turbulence_noise_scale: 5, turbulence_noise_speed: [0.15, 0.4, 0], turbulence_influence_min: 0.05, turbulence_influence_max: 0.14 }, draw: { size: [0.9, 0.9] }, material: { texture: 'smoke', blend: 'mix', emission_energy: 1, unshaded: true } }),
  embers: (b) => merge(b, { amount: 40, lifetime: 2.4, process: { emission_shape: 'sphere', emission_sphere_radius: 0.22, emission_shape_offset: [0, 0.15, 0], direction: [0, 1, 0], spread: 30, initial_velocity_min: 0.6, initial_velocity_max: 1.6, gravity: [0, 0.7, 0], damping_min: 0.3, damping_max: 0.7, scale_min: 0.5, scale_max: 1.2, scale_curve: [[0, 1], [0.7, 0.8], [1, 0]], color_ramp: G([[0, '#fff4c0'], [0.3, '#ffb040'], [1, '#ff3a10', 0]]), turbulence_enabled: true, turbulence_noise_strength: 1.4, turbulence_noise_scale: 2.5, turbulence_influence_min: 0.15, turbulence_influence_max: 0.3 }, draw: { size: [0.03, 0.03] }, material: { texture: 'soft', emission_energy: 6 } }),
  // blobby water: refractive spheres (roughness/refraction are StandardMaterial3D names, exported 1:1), squash-free
  water_blobs: (b) => merge(b, { amount: 140, lifetime: 1.5, explosiveness: 0.25, process: { emission_shape: 'sphere', emission_sphere_radius: 0.08, direction: [0, 1, 0], spread: 22, initial_velocity_min: 3, initial_velocity_max: 4.4, gravity: [0, -9.8, 0], damping_min: 0, damping_max: 0.2, scale_min: 0.55, scale_max: 1.35, scale_curve: [[0, 0.5], [0.1, 1], [0.85, 0.9], [1, 0]], color: '#cfeeff', turbulence_enabled: true, turbulence_noise_strength: 0.6, turbulence_noise_scale: 4, turbulence_influence_min: 0.02, turbulence_influence_max: 0.06 }, draw: { mesh: 'SphereMesh', radius: 0.055, blobby: true }, material: { unshaded: false, albedo: '#e6f6ff', emission_energy: 0, roughness: 0.04, metallic: 0, refraction: 0.9 } }),
  mist: (b) => merge(b, { amount: 50, lifetime: 1.2, process: { emission_shape: 'sphere', emission_sphere_radius: 0.15, direction: [0, 1, 0], spread: 45, initial_velocity_min: 1, initial_velocity_max: 2.2, gravity: [0, -2.5, 0], damping_min: 1, damping_max: 2, angle_min: -180, angle_max: 180, scale_curve: [[0, 0.3], [1, 1.6]], color_ramp: G([[0, '#ffffff', 0], [0.2, '#e8f6ff', 0.35], [1, '#cfe8ff', 0]]) }, draw: { size: [0.35, 0.35] }, material: { texture: 'smoke', blend: 'mix' } }),
};
export const PRESET_LIST = [['sparks', 'Sparks'], ['fire', 'Fire'], ['smoke', 'Smoke (gas)'], ['explosion', 'Explosion'], ['magic', 'Magic ring'], ['portal', 'Portal swirl'], ['fireflies', 'Fireflies'], ['rain', 'Rain'], ['snow', 'Snow'], ['fountain', 'Fountain (liquid)'],
  ['flame_core', 'Flame core (hot, turbulent)'], ['smoke_soft', 'Soft smoke column'], ['embers', 'Floating embers'], ['water_blobs', 'Water blobs (refractive)'], ['mist', 'Spray mist']];
// layered effects: a Node3D with several ordinary GPUParticles3D (each exports 1:1, no node graph needed)
export const COMPOUNDS = {
  campfire: { label: 'Campfire (flame + smoke + embers)', layers: [['Flame', 'flame_core', [0, 0, 0]], ['Smoke', 'smoke_soft', [0, 0, 0]], ['Embers', 'embers', [0, 0, 0]]] },
  torch: { label: 'Torch (small flame + embers)', layers: [['Flame', 'flame_core', [0, 0, 0], { amount: 40, process: { emission_sphere_radius: 0.07 }, draw: { size: [0.22, 0.3] } }], ['Embers', 'embers', [0, 0, 0], { amount: 14 }]] },
  water_burst: { label: 'Water burst (blobs + mist)', layers: [['Blobs', 'water_blobs', [0, 0, 0]], ['Mist', 'mist', [0, 0.1, 0]]] },
};
export const COMPOUND_LIST = Object.entries(COMPOUNDS).map(([k, v]) => [k, v.label]);
export function compoundLayer(preset, over) { const p = defaultParticleProps(preset); return over ? merge(p, over) : p; }

// ---------- random numbers: one stream per particle and emission cycle (like Godot's alt_seed) ----------
function hash(a, b, c) { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; }
function rng(seed) { let s = seed || 1; return () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- 3D simplex noise and its curl (turbulence) ----------
const GR = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
const PERM = new Uint8Array(512); { const r = rng(1337); const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]; }
function snoise(x, y, z) {
  const F3 = 1 / 3, G3 = 1 / 6; const s = (x + y + z) * F3; const i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s);
  const t = (i + j + k) * G3; const x0 = x - i + t, y0 = y - j + t, z0 = z - k + t;
  let i1, j1, k1, i2, j2, k2;
  if (x0 >= y0) { if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; } else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; } }
  else { if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; } else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; } else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; } }
  const ii = i & 255, jj = j & 255, kk = k & 255; let n = 0;
  const c = (gx, gy, gz, xx, yy, zz) => { let tt = 0.6 - xx * xx - yy * yy - zz * zz; if (tt < 0) return 0; tt *= tt; const g = GR[PERM[gx + PERM[gy + PERM[gz]]] % 12]; return tt * tt * (g[0] * xx + g[1] * yy + g[2] * zz); };
  n += c(ii, jj, kk, x0, y0, z0); n += c(ii + i1, jj + j1, kk + k1, x0 - i1 + G3, y0 - j1 + G3, z0 - k1 + G3);
  n += c(ii + i2, jj + j2, kk + k2, x0 - i2 + 2 * G3, y0 - j2 + 2 * G3, z0 - k2 + 2 * G3); n += c(ii + 1, jj + 1, kk + 1, x0 - 1 + 3 * G3, y0 - 1 + 3 * G3, z0 - 1 + 3 * G3);
  return 32 * n;
}
// divergence-free swirl: curl of three offset noise fields (finite differences)
function curl(x, y, z, out) {
  const e = 0.1;
  const n1 = (a, b, c) => snoise(a, b, c), n2 = (a, b, c) => snoise(a + 31.4, b - 17.2, c + 8.9), n3 = (a, b, c) => snoise(a - 11.7, b + 41.1, c - 23.3);
  const dz2 = (n2(x, y, z + e) - n2(x, y, z - e)), dy3 = (n3(x, y + e, z) - n3(x, y - e, z));
  const dx3 = (n3(x + e, y, z) - n3(x - e, y, z)), dz1 = (n1(x, y, z + e) - n1(x, y, z - e));
  const dy1 = (n1(x, y + e, z) - n1(x, y - e, z)), dx2 = (n2(x + e, y, z) - n2(x - e, y, z));
  out[0] = (dy3 - dz2) / (2 * e); out[1] = (dz1 - dx3) / (2 * e); out[2] = (dx2 - dy1) / (2 * e);
}

// ---------- curves and gradients ----------
export function curveAt(pts, t) { if (!pts || !pts.length) return 1; if (t <= pts[0][0]) return pts[0][1]; for (let i = 0; i < pts.length - 1; i++) { const [a, va] = pts[i], [b, vb] = pts[i + 1]; if (t <= b) return va + (vb - va) * ((t - a) / Math.max(1e-6, b - a)); } return pts[pts.length - 1][1]; }
const hex3 = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
export function rampAt(stops, t, out) {
  if (!stops || !stops.length) { out[0] = out[1] = out[2] = out[3] = 1; return; }
  let a = stops[0], b = stops[stops.length - 1];
  if (t <= a.t) b = a; else if (t >= b.t) a = b; else for (let i = 0; i < stops.length - 1; i++) if (t <= stops[i + 1].t) { a = stops[i]; b = stops[i + 1]; break; }
  const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0; const ca = a._c ||= hex3(a.c), cb = b._c ||= hex3(b.c);
  out[0] = ca[0] + (cb[0] - ca[0]) * f; out[1] = ca[1] + (cb[1] - ca[1]) * f; out[2] = ca[2] + (cb[2] - ca[2]) * f; out[3] = (a.a ?? 1) + ((b.a ?? 1) - (a.a ?? 1)) * f;
}
function hueShift(rgb, deg) { if (!deg) return rgb; const c = new THREE.Color(rgb[0], rgb[1], rgb[2]); const hsl = {}; c.getHSL(hsl); c.setHSL((hsl.h + deg / 360 + 1) % 1, hsl.s, hsl.l); return [c.r, c.g, c.b]; }

// ---------- the simulator ----------
const D2R = Math.PI / 180;
export class ParticleSim {
  constructor() { this.t = -Infinity; this.key = ''; this.n = 0; }
  // (re)allocate when the amount or anything that changes spawning changes
  reset(props) {
    const n = Math.max(1, Math.min(200000, Math.round(props.amount)));
    this.n = n; this.props = props;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.age = new Float32Array(n); this.cycle = new Int32Array(n).fill(-999999);
    this.alive = new Uint8Array(n); this.life = new Float32Array(n); this.rnd = new Float32Array(n * 8); this.ang = new Float32Array(n);
    this.col = new Float32Array(n * 4); this.scl = new Float32Array(n); this.phase = new Float32Array(n);
    const r = rng(props.seed * 7919 + 17);
    // Godot: restart_phase = index / amount * (1 - explosiveness), jittered by randomness
    for (let i = 0; i < n; i++) this.phase[i] = (i / n) * (1 - (props.explosiveness || 0)) + (props.randomness || 0) * r() / n;
    this.t = -Math.max(0, props.preprocess || 0) - 1e-6; this.M = null;
  }
  // Mk: the process settings at this moment, when they are keyed on the timeline
  spawn(i, cyc, emitM, emitQ, Mk) {
    const P = this.props, M = Mk || P.process; const r = rng(hash(i + 1, cyc + 1000003, P.seed + 1));
    const R = this.rnd; for (let k = 0; k < 8; k++) R[i * 8 + k] = r();
    // emission shape (Godot: offset, then shape)
    let x = 0, y = 0, z = 0;
    switch (M.emission_shape) {
      case 'sphere': { let a, b, c; do { a = r() * 2 - 1; b = r() * 2 - 1; c = r() * 2 - 1; } while (a * a + b * b + c * c > 1); const s = M.emission_sphere_radius; x = a * s; y = b * s; z = c * s; break; }
      case 'sphere_surface': { const u = r() * 2 - 1, th = r() * Math.PI * 2, s = Math.sqrt(1 - u * u), R2 = M.emission_sphere_radius; x = s * Math.cos(th) * R2; y = u * R2; z = s * Math.sin(th) * R2; break; }
      case 'box': { const e = M.emission_box_extents; x = (r() * 2 - 1) * e[0]; y = (r() * 2 - 1) * e[1]; z = (r() * 2 - 1) * e[2]; break; }
      case 'ring': {
        const ax = new THREE.Vector3(...M.emission_ring_axis); if (ax.lengthSq() < 1e-8) ax.set(0, 0, 1); ax.normalize();
        const th = r() * Math.PI * 2, rr = Math.sqrt(r() * (M.emission_ring_radius ** 2 - M.emission_ring_inner_radius ** 2) + M.emission_ring_inner_radius ** 2);
        const h = (r() - 0.5) * M.emission_ring_height;
        const t1 = new THREE.Vector3(0, 1, 0).cross(ax); if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0); t1.normalize(); const t2 = ax.clone().cross(t1);
        const v = t1.multiplyScalar(Math.cos(th) * rr).add(t2.multiplyScalar(Math.sin(th) * rr)).add(ax.multiplyScalar(h)); x = v.x; y = v.y; z = v.z; break;
      }
      default: break;
    }
    const off = M.emission_shape_offset || [0, 0, 0]; x += off[0]; y += off[1]; z += off[2];
    // velocity: Godot's spread / flatness maths
    const spread = M.spread * D2R; const a1 = (r() * 2 - 1) * spread, a2 = (r() * 2 - 1) * spread * (1 - M.flatness);
    const dxz = [Math.sin(a1), 0, Math.cos(a1)], dyz = [0, Math.sin(a2), Math.cos(a2)]; dyz[2] = dyz[2] / Math.max(0.0001, Math.sqrt(Math.abs(dyz[2])));
    const sd = [dxz[0] * dyz[2], dyz[1], dxz[2] * dyz[2]];
    const dn = new THREE.Vector3(...M.direction); if (dn.lengthSq() < 1e-8) dn.set(0, 0, 1); dn.normalize();
    const bin = new THREE.Vector3(0, 1, 0).cross(dn); if (bin.length() < 1e-4) bin.set(0, 0, 1); bin.normalize(); const nor = bin.clone().cross(dn);
    const vel = M.initial_velocity_min + (M.initial_velocity_max - M.initial_velocity_min) * r();
    const vd = bin.multiplyScalar(sd[0]).add(nor.multiplyScalar(sd[1])).add(dn.multiplyScalar(sd[2])).multiplyScalar(vel);
    const p = new THREE.Vector3(x, y, z);
    if (emitM) { p.applyMatrix4(emitM); vd.applyQuaternion(emitQ); }
    const o = i * 3; this.pos[o] = p.x; this.pos[o + 1] = p.y; this.pos[o + 2] = p.z; this.vel[o] = vd.x; this.vel[o + 1] = vd.y; this.vel[o + 2] = vd.z;
    this.age[i] = 0; this.ang[i] = (M.angle_min + (M.angle_max - M.angle_min) * R[i * 8 + 3]) * D2R; this.alive[i] = 1; this.cycle[i] = cyc;
  }
  // advance to time t (seconds of the system's own clock); restarts when going back in time
  seek(t, ctx) {
    const P = this.props; if (!P) return;
    const fps = P.fixed_fps > 0 ? P.fixed_fps : 60; const dt = 1 / fps;
    if (t < this.t - 1e-6) this.reset(P);
    let steps = Math.floor((t - this.t) / dt);
    if (steps > fps * 120) { this.reset(P); this.t = Math.max(this.t, t - 60); steps = Math.floor((t - this.t) / dt); } // keep long seeks bounded
    for (let s = 0; s < steps; s++) this.step(this.t + dt, dt, ctx);
    this.frac = (t - this.t) / dt;
  }
  step(t, dt, ctx) {
    const P = this.props, M = ctx.processAt ? ctx.processAt(t) : P.process; this.M = M; const L = Math.max(0.001, P.lifetime); const n = this.n;
    const emitting = ctx.emittingAt ? ctx.emittingAt(t) : P.emitting; const ratio = ctx.ratioAt ? ctx.ratioAt(t) : P.amount_ratio;
    const emitM = P.local_coords ? null : ctx.emitM, emitQ = P.local_coords ? null : ctx.emitQ;
    const org = P.local_coords ? [0, 0, 0] : [ctx.emitM.elements[12], ctx.emitM.elements[13], ctx.emitM.elements[14]];
    const g = M.gravity; const gn = new THREE.Vector3(...g); const glen = gn.length(); if (glen > 0) gn.multiplyScalar(1 / glen); else gn.set(0, -1, 0);
    const turb = M.turbulence_enabled; const tsc = 1 / Math.max(0.01, M.turbulence_noise_scale) * 2.2; const ts = M.turbulence_noise_speed; const tmp = [0, 0, 0];
    const att = M.attractor_interaction_enabled ? ctx.attractors : []; const cols = M.collision_mode !== 'disabled' ? ctx.colliders : [];
    for (let i = 0; i < n; i++) {
      // which emission cycle this particle is in (Godot restarts a particle each lifetime at its phase)
      const cyc = Math.floor(t / L - this.phase[i]);
      if (cyc !== this.cycle[i]) {
        if (cyc < 0 || (P.one_shot && cyc > 0) || !emitting || (i / n) >= ratio) { if (this.cycle[i] !== cyc) { this.alive[i] = 0; this.cycle[i] = cyc; } continue; }
        this.spawn(i, cyc, emitM, emitQ, M);
        const born = (cyc + this.phase[i]) * L; this.age[i] = Math.max(0, t - born) - dt;   // keep exact timing between steps
      }
      if (!this.alive[i]) continue;
      const o = i * 3, R = this.rnd, ri = i * 8;
      this.age[i] += dt; const lt = this.age[i] / L; if (lt >= 1) { this.alive[i] = 0; continue; }
      let vx = this.vel[o], vy = this.vel[o + 1], vz = this.vel[o + 2]; const px = this.pos[o], py = this.pos[o + 1], pz = this.pos[o + 2];
      let fx = g[0], fy = g[1], fz = g[2];
      const vlen = Math.hypot(vx, vy, vz);
      const lin = M.linear_accel_min + (M.linear_accel_max - M.linear_accel_min) * R[ri];
      if (lin && vlen > 0) { fx += vx / vlen * lin; fy += vy / vlen * lin; fz += vz / vlen * lin; }
      const dx = px - org[0], dy = py - org[1], dz = pz - org[2]; const dl = Math.hypot(dx, dy, dz);
      const rad = M.radial_accel_min + (M.radial_accel_max - M.radial_accel_min) * R[ri + 1];
      if (rad && dl > 0) { fx += dx / dl * rad; fy += dy / dl * rad; fz += dz / dl * rad; }
      const tan = M.tangential_accel_min + (M.tangential_accel_max - M.tangential_accel_min) * R[ri + 2];
      if (tan && dl > 0) { let cx = dy / dl * gn.z - dz / dl * gn.y, cy = dz / dl * gn.x - dx / dl * gn.z, cz = dx / dl * gn.y - dy / dl * gn.x; const cl = Math.hypot(cx, cy, cz); if (cl > 0) { fx += cx / cl * tan; fy += cy / cl * tan; fz += cz / cl * tan; } }
      for (const A of att) { // GPUParticlesAttractor3D
        const lx = px - A.p[0], ly = py - A.p[1], lz = pz - A.p[2]; let d;
        if (A.box) { const q = A.inv; const qx = q[0] * lx + q[4] * ly + q[8] * lz, qy = q[1] * lx + q[5] * ly + q[9] * lz, qz = q[2] * lx + q[6] * ly + q[10] * lz; d = Math.max(Math.abs(qx) / A.size[0], Math.abs(qy) / A.size[1], Math.abs(qz) / A.size[2]) * 2; }
        else d = Math.hypot(lx, ly, lz) / A.radius;
        if (d >= 1) continue;
        const amt = Math.pow(1 - d, A.attenuation) * A.strength; const ll = Math.hypot(lx, ly, lz) || 1;
        let ax = -lx / ll, ay = -ly / ll, az = -lz / ll; ax += (A.dir[0] - ax) * A.directionality; ay += (A.dir[1] - ay) * A.directionality; az += (A.dir[2] - az) * A.directionality;
        fx += ax * amt; fy += ay * amt; fz += az * amt;
      }
      vx += fx * dt; vy += fy * dt; vz += fz * dt;
      const damp = M.damping_min + (M.damping_max - M.damping_min) * R[ri + 4];
      if (damp > 0) { const v = Math.hypot(vx, vy, vz); const nv = v - damp * dt; if (nv <= 0) { vx = vy = vz = 0; } else { const k = nv / v; vx *= k; vy *= k; vz *= k; } }
      if (turb) { // Godot: blend the velocity towards the noise direction, keeping its speed
        const tt = t; curl(px * tsc + ts[0] * tt, py * tsc + ts[1] * tt + R[ri + 5] * M.turbulence_noise_speed_random, pz * tsc + ts[2] * tt, tmp);
        const nl = Math.hypot(tmp[0], tmp[1], tmp[2]) || 1; const vm = Math.max(Math.hypot(vx, vy, vz), M.turbulence_noise_strength * 0.5);
        const infl = Math.min(1, Math.max(0, (M.turbulence_influence_min + (M.turbulence_influence_max - M.turbulence_influence_min) * R[ri + 6]) * M.turbulence_noise_strength));
        const k = vm * (1 + (1 - infl) * 0.2) / nl;
        vx += (tmp[0] * k - vx) * infl; vy += (tmp[1] * k - vy) * infl; vz += (tmp[2] * k - vz) * infl;
      }
      let nx = px + vx * dt, ny = py + vy * dt, nz = pz + vz * dt;
      for (const C of cols) { // GPUParticlesCollision3D
        let hit = false, nrx = 0, nry = 0, nrz = 0;
        if (C.kind === 'plane') { if (ny < C.p[1] && Math.abs(nx - C.p[0]) < C.size[0] / 2 && Math.abs(nz - C.p[2]) < C.size[2] / 2) { hit = true; nry = 1; ny = C.p[1]; } }
        else if (C.kind === 'sphere') { const cx = nx - C.p[0], cy = ny - C.p[1], cz = nz - C.p[2]; const d = Math.hypot(cx, cy, cz); if (d < C.radius) { hit = true; nrx = cx / (d || 1); nry = cy / (d || 1); nrz = cz / (d || 1); nx = C.p[0] + nrx * C.radius; ny = C.p[1] + nry * C.radius; nz = C.p[2] + nrz * C.radius; } }
        else if (C.kind === 'box') { const hx = C.size[0] / 2, hy = C.size[1] / 2, hz = C.size[2] / 2; const cx = nx - C.p[0], cy = ny - C.p[1], cz = nz - C.p[2];
          if (Math.abs(cx) < hx && Math.abs(cy) < hy && Math.abs(cz) < hz) { hit = true; const ox = hx - Math.abs(cx), oy = hy - Math.abs(cy), oz = hz - Math.abs(cz);
            if (oy <= ox && oy <= oz) { nry = Math.sign(cy) || 1; ny = C.p[1] + nry * hy; } else if (ox <= oz) { nrx = Math.sign(cx) || 1; nx = C.p[0] + nrx * hx; } else { nrz = Math.sign(cz) || 1; nz = C.p[2] + nrz * hz; } } }
        else if (C.kind === 'sdf') { // collider meshes (a signed distance grid in world space)
          const d = sdfAt(C, nx, ny, nz);
          if (d < 0.01) { const e = C.h * 0.5; let gx = sdfAt(C, nx + e, ny, nz) - sdfAt(C, nx - e, ny, nz), gy = sdfAt(C, nx, ny + e, nz) - sdfAt(C, nx, ny - e, nz), gz = sdfAt(C, nx, ny, nz + e) - sdfAt(C, nx, ny, nz - e); const gl = Math.hypot(gx, gy, gz);
            if (gl > 1e-9) { hit = true; nrx = gx / gl; nry = gy / gl; nrz = gz / gl; const push = 0.01 - d; nx += nrx * push; ny += nry * push; nz += nrz * push; } } }
        if (!hit) continue;
        if (M.collision_mode === 'hide_on_contact') { this.alive[i] = 0; break; }
        const vn = vx * nrx + vy * nry + vz * nrz;
        if (vn < 0) { vx -= (1 + M.collision_bounce) * vn * nrx; vy -= (1 + M.collision_bounce) * vn * nry; vz -= (1 + M.collision_bounce) * vn * nrz;
          const f = 1 - M.collision_friction; const tvx = vx - (vx * nrx + vy * nry + vz * nrz) * nrx, tvz = vz - (vx * nrx + vy * nry + vz * nrz) * nrz; vx -= tvx * (1 - f); vz -= tvz * (1 - f); }
      }
      if (!this.alive[i]) continue;
      this.pos[o] = nx; this.pos[o + 1] = ny; this.pos[o + 2] = nz; this.vel[o] = vx; this.vel[o + 1] = vy; this.vel[o + 2] = vz;
      const av = (M.angular_velocity_min + (M.angular_velocity_max - M.angular_velocity_min) * R[ri + 7]) * D2R; this.ang[i] += av * dt;
    }
    this.t = t;
  }
  // per-particle look for drawing (scale, colour) at the current state
  appearance(i, out) {
    const P = this.props, M = this.M || P.process; const lt = Math.min(1, this.age[i] / Math.max(0.001, P.lifetime)); const R = this.rnd, ri = i * 8;
    const s = (M.scale_min + (M.scale_max - M.scale_min) * R[ri + 3]) * curveAt(M.scale_curve, lt);
    const base = hex3(M.color); const ramp = out.ramp; rampAt(M.color_ramp, lt, ramp);
    let rgb = [base[0] * ramp[0], base[1] * ramp[1], base[2] * ramp[2]];
    const hv = M.hue_variation_min + (M.hue_variation_max - M.hue_variation_min) * R[ri + 5]; if (hv) rgb = hueShift(rgb, hv * 180);
    out.s = s; out.r = rgb[0]; out.g = rgb[1]; out.b = rgb[2]; out.a = ramp[3];
    // sprite-sheet frame (Godot: anim_speed 1 = one pass through the sheet per lifetime)
    const sp = (M.anim_speed_min || 0) + ((M.anim_speed_max || 0) - (M.anim_speed_min || 0)) * ((R[ri + 7] * 3.17 + R[ri + 3] * 0.5) % 1), of = (M.anim_offset_min || 0) + ((M.anim_offset_max || 0) - (M.anim_offset_min || 0)) * ((R[ri + 7] * 7.31) % 1);
    const f = of + lt * sp; out.f = P.material?.particles_anim_loop === false ? Math.min(0.9999, Math.max(0, f)) : f - Math.floor(f);
  }
}

function sdfAt(C, x, y, z) {
  let fx = (x - C.min[0]) / C.h - 0.5, fy = (y - C.min[1]) / C.h - 0.5, fz = (z - C.min[2]) / C.h - 0.5;
  if (fx < -1 || fy < -1 || fz < -1 || fx > C.nx || fy > C.ny || fz > C.nz) return 1e3;
  fx = Math.min(Math.max(fx, 0), C.nx - 1.001); fy = Math.min(Math.max(fy, 0), C.ny - 1.001); fz = Math.min(Math.max(fz, 0), C.nz - 1.001);
  const i = fx | 0, j = fy | 0, k = fz | 0, tx = fx - i, ty = fy - j, tz = fz - k; const f = C.phi, sy = C.nx, sz = C.nx * C.ny, a = i + sy * j + sz * k;
  const c00 = f[a] + (f[a + 1] - f[a]) * tx, c10 = f[a + sy] + (f[a + sy + 1] - f[a + sy]) * tx, c01 = f[a + sz] + (f[a + sz + 1] - f[a + sz]) * tx, c11 = f[a + sz + sy] + (f[a + sz + sy + 1] - f[a + sz + sy]) * tx;
  const c0 = c00 + (c10 - c00) * ty, c1 = c01 + (c11 - c01) * ty; return c0 + (c1 - c0) * tz;
}

// ---------- sprites (the draw pass texture), drawn once ----------
const spriteCache = new Map();
export const SPRITES = [['soft', 'Soft dot'], ['spark', 'Spark streak'], ['star', 'Star'], ['smoke', 'Smoke puff'], ['ring', 'Ring'], ['flare', 'Flare'], ['square', 'Square (pixel)'], ['none', 'None (plain colour)']];
export function spriteTexture(kind) {
  if (spriteCache.has(kind)) return spriteCache.get(kind);
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const rad = (r0, stops) => { const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, r0); stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, S, S); };
  switch (kind) {
    case 'spark': { const gr = g.createLinearGradient(0, 0, S, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); g.globalCompositeOperation = 'destination-in'; const v = g.createLinearGradient(0, 0, 0, S); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.35, 'rgba(0,0,0,1)'); v.addColorStop(1, 'rgba(0,0,0,0.2)'); g.fillStyle = v; g.fillRect(0, 0, S, S); break; }
    case 'star': rad(S / 2, [[0, 'rgba(255,255,255,1)'], [0.15, 'rgba(255,255,255,0.8)'], [0.4, 'rgba(255,255,255,0.08)'], [1, 'rgba(255,255,255,0)']]); g.globalCompositeOperation = 'lighter'; for (const [w, h] of [[S, 3], [3, S]]) { const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect((S - w) / 2, (S - h) / 2, w, h); } break;
    case 'smoke': { rad(S / 2, [[0, 'rgba(255,255,255,0.9)'], [0.5, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]); const img = g.getImageData(0, 0, S, S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const n = 0.65 + 0.35 * snoise(x / 9, y / 9, 3.1) + 0.15 * snoise(x / 4, y / 4, 7.7); const k = (y * S + x) * 4 + 3; img.data[k] = Math.max(0, Math.min(255, img.data[k] * n)); } g.putImageData(img, 0, 0); break; }
    case 'ring': g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 5; g.shadowColor = '#fff'; g.shadowBlur = 8; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 9, 0, 7); g.stroke(); break;
    case 'flare': rad(S / 2, [[0, 'rgba(255,255,255,1)'], [0.08, 'rgba(255,255,255,0.9)'], [0.25, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]); break;
    case 'square': g.fillStyle = '#fff'; g.fillRect(8, 8, S - 16, S - 16); break;
    case 'none': g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); break;
    default: rad(S / 2, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; if (kind === 'square') { t.magFilter = THREE.NearestFilter; }
  spriteCache.set(kind, t); return t;
}

// ---------- drawing ----------
const BB_VS = `
attribute vec3 iPos; attribute vec4 iColor; attribute vec2 iSize; attribute float iRot; attribute vec3 iVel; attribute float iFrame;
uniform float uBillboard; uniform float uAlignY; uniform vec2 uSheet; uniform float uSnap;
varying vec2 vUv; varying vec4 vColor;
void main() {
  // sprite-sheet frame (left to right, top to bottom)
  float total = uSheet.x * uSheet.y; float fr = min(floor(iFrame * total), total - 1.0);
  vUv = (uv + vec2(mod(fr, uSheet.x), uSheet.y - 1.0 - floor(fr / uSheet.x))) / uSheet; vColor = iColor;
  vec2 corner = position.xy * iSize;
  if (uBillboard > 0.5) {
    vec4 wp = modelMatrix * vec4(iPos, 1.0);
    if (uSnap > 0.0) { wp.xyz = floor(wp.xyz * uSnap + 0.5) / uSnap; corner = floor(corner * uSnap + 0.5) / uSnap; }   // pixel snap
    vec4 mv = viewMatrix * wp;
    if (uAlignY > 0.5) { vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz; vec2 d = length(vv.xy) > 1e-5 ? normalize(vv.xy) : vec2(0.0, 1.0); corner = vec2(corner.x * d.y + corner.y * d.x, -corner.x * d.x + corner.y * d.y); }
    else { float c = cos(iRot), s = sin(iRot); corner = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y); }
    mv.xy += corner; gl_Position = projectionMatrix * mv;
  } else {
    float c = cos(iRot), s = sin(iRot); vec3 p = iPos + vec3(c * corner.x - s * corner.y, s * corner.x + c * corner.y, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
}`;
const BB_FS = `
uniform sampler2D map; uniform vec3 uAlbedo; uniform float uEnergy; uniform float uUseVC;
varying vec2 vUv; varying vec4 vColor;
void main() {
  vec4 tx = texture2D(map, vUv);
  vec3 c = uAlbedo * tx.rgb * (uUseVC > 0.5 ? vColor.rgb : vec3(1.0));
  float a = tx.a * vColor.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(c * uEnergy, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
export class ParticleView {
  constructor() { this.group = new THREE.Group(); this.group.name = '__particles'; this.mesh = null; this.sig = ''; this.cap = 0; this.tmp = { ramp: [1, 1, 1, 1] }; }
  build(props) {
    const sig = JSON.stringify([props.draw, props.material, Math.round(props.amount), spriteVersion(props.material?.texture)]);
    if (sig === this.sig && this.mesh) return; this.sig = sig;
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose?.(); }
    const n = Math.max(1, Math.min(200000, Math.round(props.amount))); this.cap = n;
    const d = props.draw, m = props.material;
    if (d.mesh === 'QuadMesh') {
      const geo = new THREE.InstancedBufferGeometry(); const q = new THREE.PlaneGeometry(1, 1);
      geo.index = q.index; geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
      this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2); this.aRot = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); this.aVel = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.aFrame = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      for (const a of [this.aPos, this.aCol, this.aSize, this.aRot, this.aVel, this.aFrame]) a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iPos', this.aPos); geo.setAttribute('iColor', this.aCol); geo.setAttribute('iSize', this.aSize); geo.setAttribute('iRot', this.aRot); geo.setAttribute('iVel', this.aVel); geo.setAttribute('iFrame', this.aFrame);
      const tex = /^(px|sprite):/.test(m.texture || '') ? pixelSpriteTexture(m.texture) : spriteTexture(m.texture || 'soft');
      const mat = new THREE.ShaderMaterial({
        vertexShader: BB_VS, fragmentShader: BB_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: m.blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: !(m.pixel_snap > 0),   // pixel art keeps its exact palette
        uniforms: { uSheet: { value: new THREE.Vector2(Math.max(1, m.particles_anim_h_frames || 1), Math.max(1, m.particles_anim_v_frames || 1)) }, uSnap: { value: m.pixel_snap > 0 ? m.pixel_snap : 0 }, map: { value: tex }, uAlbedo: { value: new THREE.Color(m.albedo || '#ffffff') }, uEnergy: { value: Math.max(0, m.emission_energy ?? 1) }, uUseVC: { value: m.vertex_color_use_as_albedo === false ? 0 : 1 }, uBillboard: { value: m.billboard === 'disabled' ? 0 : 1 }, uAlignY: { value: props.process.particle_flag_align_y ? 1 : 0 } },
      });
      this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.kind = 'quad';
    } else {
      const geo = d.mesh === 'BoxMesh' ? new THREE.BoxGeometry(d.radius * 2, d.radius * 2, d.radius * 2) : new THREE.SphereGeometry(d.radius, 12, 8);
      const mat = m.unshaded ? new THREE.MeshBasicMaterial({ color: m.albedo, transparent: m.blend === 'add', blending: m.blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending })
        : m.refraction > 0   // refractive particles (water blobs): Godot's refraction, here a transmissive material
          ? new THREE.MeshPhysicalMaterial({ color: m.albedo, roughness: m.roughness ?? 0.05, metalness: m.metallic ?? 0, transmission: Math.min(1, m.refraction), ior: 1.333, thickness: (d.radius || 0.1) * 1.5, emissive: new THREE.Color(m.albedo), emissiveIntensity: m.emission_energy || 0 })
          : new THREE.MeshStandardMaterial({ color: m.albedo, roughness: m.roughness ?? 0.35, metalness: m.metallic ?? 0, emissive: new THREE.Color(m.albedo), emissiveIntensity: m.emission_energy || 0 });
      this.mesh = new THREE.InstancedMesh(geo, mat, n); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.kind = 'mesh';
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      this.mesh.castShadow = true;
    }
    this.mesh.userData.particleMesh = true; this.group.add(this.mesh);
  }
  // copy the simulation into the instance buffers; camera is used to sort for 'view_depth'
  update(sim, props, camera, worldInv) {
    this.build(props); if (!sim.n) return;
    const n = Math.min(sim.n, this.cap); const d = props.draw; const out = this.tmp;
    let order = null;
    if (props.draw_order === 'view_depth' && camera) {
      const cp = camera.position; const ids = []; for (let i = 0; i < n; i++) if (sim.alive[i]) ids.push(i);
      const dist = (i) => { const o = i * 3; return (sim.pos[o] - cp.x) ** 2 + (sim.pos[o + 1] - cp.y) ** 2 + (sim.pos[o + 2] - cp.z) ** 2; };
      ids.sort((a, b) => dist(b) - dist(a)); order = ids;
    } else if (props.draw_order === 'lifetime' || props.draw_order === 'reverse_lifetime') {
      const ids = []; for (let i = 0; i < n; i++) if (sim.alive[i]) ids.push(i); ids.sort((a, b) => (props.draw_order === 'lifetime' ? sim.age[a] - sim.age[b] : sim.age[b] - sim.age[a])); order = ids;
    }
    const list = order || [...Array(n).keys()].filter((i) => sim.alive[i]);
    const v = new THREE.Vector3(); let k = 0;
    if (this.kind === 'quad') {
      const P = this.aPos.array, C = this.aCol.array, S = this.aSize.array, Rr = this.aRot.array, V = this.aVel.array, Fr = this.aFrame.array;
      for (const i of list) {
        sim.appearance(i, out); const o = i * 3;
        v.set(sim.pos[o], sim.pos[o + 1], sim.pos[o + 2]); if (worldInv) v.applyMatrix4(worldInv);
        P[k * 3] = v.x; P[k * 3 + 1] = v.y; P[k * 3 + 2] = v.z;
        C[k * 4] = out.r; C[k * 4 + 1] = out.g; C[k * 4 + 2] = out.b; C[k * 4 + 3] = out.a;
        S[k * 2] = d.size[0] * out.s; S[k * 2 + 1] = d.size[1] * out.s; Rr[k] = sim.ang[i];
        V[k * 3] = sim.vel[o]; V[k * 3 + 1] = sim.vel[o + 1]; V[k * 3 + 2] = sim.vel[o + 2]; Fr[k] = out.f || 0; k++;
      }
      this.mesh.geometry.instanceCount = k;
      for (const a of [this.aPos, this.aCol, this.aSize, this.aRot, this.aVel, this.aFrame]) { a.needsUpdate = true; a.clearUpdateRanges?.(); }
    } else {
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), col = new THREE.Color();
      for (const i of list) {
        sim.appearance(i, out); const o = i * 3; v.set(sim.pos[o], sim.pos[o + 1], sim.pos[o + 2]); if (worldInv) v.applyMatrix4(worldInv);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sim.ang[i]); sc.setScalar(Math.max(1e-4, out.s)); M.compose(v, q, sc); this.mesh.setMatrixAt(k, M);
        col.setRGB(out.r, out.g, out.b); this.mesh.setColorAt(k, col); k++;
      }
      this.mesh.count = k; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
      if (d.blobby && d.mesh === 'SphereMesh') this.blobs(sim, props, list, worldInv); else if (this.blob) { this.blob.visible = false; this.mesh.visible = true; }
    }
    this.liveCount = k;
  }
  // Merge into liquid (draw.blobby): the drops are meshed into one surface every frame with the FLIP liquids'
  // own reconstruction (Zhu-Bridson field, marching tetrahedra, Taubin relax), so neighbouring drops flow
  // together like metaballs; a slow noise wobbles the surface. Viewport and Diffuser renders; Godot keeps
  // GPUParticles3D spheres (it has no particle metaballs).
  blobs(sim, props, list, worldInv) {
    const d = props.draw, m = props.material || {}; const n = list.length; const r = (d.radius || 0.05) * Math.max(0.3, props.process?.scale_max ?? 1);
    if (!this.blob) {
      this.blob = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial({ roughness: 0.06, metalness: 0, transmission: 0.92, ior: 1.333, thickness: 0.2, clearcoat: 0.3, clearcoatRoughness: 0.1 }));
      this.blob.name = '__blobs'; this.blob.frustumCulled = false; this.group.add(this.blob);
    }
    const B = this.blob; B.material.color.set(m.albedo || '#cfeeff'); B.material.thickness = r * 6; B.material.transmission = Math.min(1, m.refraction ?? 0.92);
    this.mesh.visible = false; B.visible = true;
    if (!n) { B.geometry.setDrawRange(0, 0); return; }
    const px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n); const v = new THREE.Vector3(); let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let k = 0; k < n; k++) { const o = list[k] * 3; v.set(sim.pos[o], sim.pos[o + 1], sim.pos[o + 2]); if (worldInv) v.applyMatrix4(worldInv); px[k] = v.x; py[k] = v.y; pz[k] = v.z; for (let c = 0; c < 3; c++) { const x = v.getComponent(c); if (x < lo[c]) lo[c] = x; if (x > hi[c]) hi[c] = x; } }
    // grid around the drops: cell = the drop radius, at most ~64 cells a side (bigger cells for wide fountains)
    let h = r * 0.65; const pad = r * 4; const ext = [0, 1, 2].map((c) => hi[c] - lo[c] + 2 * pad); const big = Math.max(...ext);
    if (big / h > 64) h = big / 64;
    const nx = Math.max(2, Math.ceil(ext[0] / h)), ny = Math.max(2, Math.ceil(ext[1] / h)), nz = Math.max(2, Math.ceil(ext[2] / h));
    const dim = { nx, ny, nz, h, ox: lo[0] - pad, oy: lo[1] - pad, oz: lo[2] - pad };
    const f = liquidField(px, py, pz, n, dim, r / 1.1, { scale: 1, smooth: 1, kernel: 2.2 });   // wide kernel: drops within ~2 radii merge
    const mesh = marchTets(f.phi, f.X, f.Y, f.Z, f.hm, [dim.ox, dim.oy, dim.oz]);
    if (!mesh.idx.length) { B.geometry.setDrawRange(0, 0); return; }
    relaxMesh(mesh, 5, [dim.ox, dim.oy, dim.oz], [dim.ox + nx * h, dim.oy + ny * h, dim.oz + nz * h], f.hm);
    // slow wobble along the normal (value noise in space and time), a fifth of a drop radius
    const P = mesh.pos, N = mesh.nor, t = sim.t || 0, a = r * 0.2, s = 1 / (r * 3);
    const hsh = (x, y, z) => { const q = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return q - Math.floor(q); };
    const noise = (x, y, z) => { const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let fx = x - ix, fy = y - iy, fz = z - iz; fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy); fz *= fz * (3 - 2 * fz);
      const L = (a0, b0, w) => a0 + (b0 - a0) * w; const c = (dx, dy, dz) => hsh(ix + dx, iy + dy, iz + dz);
      return L(L(L(c(0, 0, 0), c(1, 0, 0), fx), L(c(0, 1, 0), c(1, 1, 0), fx), fy), L(L(c(0, 0, 1), c(1, 0, 1), fx), L(c(0, 1, 1), c(1, 1, 1), fx), fy), fz) * 2 - 1; };
    for (let i = 0; i < P.length; i += 3) { const w = a * noise(P[i] * s + t * 0.7, P[i + 1] * s - t * 0.9, P[i + 2] * s); P[i] += N[i] * w; P[i + 1] += N[i + 1] * w; P[i + 2] += N[i + 2] * w; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(mesh.idx, 1)); g.computeVertexNormals(); g.computeBoundingSphere();
    B.geometry.dispose(); B.geometry = g;
  }
  dispose() { if (this.mesh) { this.mesh.geometry.dispose(); this.mesh.material.dispose?.(); } if (this.blob) { this.blob.geometry.dispose(); this.blob.material.dispose(); } }
}
