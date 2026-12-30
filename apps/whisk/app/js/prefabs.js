// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - built-in prefab library. A prefab = list of parts. Origin = bottom centre; facade prefabs have their BACK at z=0 (the wall surface)
// and stick out toward +Z, so dropping them on a wall orients them automatically.
import { SHAPES } from './geom.js';
import { store } from './store.js';

export const P = (shape, p, pos, tex, o = {}) => ({ shape, p: { ...SHAPES[shape].params, ...p }, pos, rot: o.rot || [0, 0, 0], mat: { tex, h: 0, s: 0, v: 0, map: o.map || 'auto' },
  cap: o.cap || null, name: o.name || shape, tags: o.tags || [] });
export const row = (n, w, fn) => Array.from({ length: n }, (_, i) => fn(-w / 2 + w * (i + 0.5) / n, i));

function winArch(glass, w = 1.0, h = 1.5, pointed = 0) {
  return [P('box', { w: w + 0.45, h: 0.12, d: 0.24, top: 0.03 }, [0, 0, 0.12], 'stone_l', { name: 'sill', tags: ['sill'] }),
    P('arch', { w: w + 0.3, h: h + 0.24, d: 0.06, pointed }, [0, 0.0, 0.03], 'stone_l', { name: 'surround' }),
    P('panel', { w, h, arch: pointed ? 2 : 1 }, [0, 0.12, 0.065], glass, { name: 'glass', tags: ['glass'] })];
}
function winRect(glass, w, h, frame = 'metal_d', sill = 'metal') {
  return [P('box', { w: w + 0.3, h: 0.08, d: 0.16 }, [0, 0, 0.08], sill, { name: 'sill', tags: ['sill'] }),
    P('box', { w: w + 0.14, h: h + 0.14, d: 0.035 }, [0, 0.02, 0.0225], frame, { name: 'frame' }),
    P('panel', { w, h }, [0, 0.09, 0.045], glass, { name: 'glass', tags: ['glass'] })];
}
const bal = (w, d) => [P('box', { w, h: 0.14, d }, [0, 0, d / 2], 'stone_l', { name: 'slab' }), P('box', { w, h: 0.07, d: 0.07 }, [0, 0.92, d - 0.03], 'metal_d', { name: 'rail' }),
  ...row(Math.round(w / 0.4), w - 0.1, (x) => P('box', { w: 0.05, h: 0.78, d: 0.05 }, [x, 0.14, d - 0.03], 'metal_d', { name: 'baluster' }))];
const rail = (fam) => fam === 'stone'
  ? [P('box', { w: 2, h: 0.14, d: 0.24 }, [0, 0, 0], 'stone_l', { name: 'base' }), P('box', { w: 2, h: 0.12, d: 0.28 }, [0, 0.88, 0], 'stone_l', { name: 'rail' }),
     ...row(5, 2, (x) => P('cyl', { sides: 6, r: 0.06, rTop: 0.05, h: 0.74 }, [x, 0.14, 0], 'stone_l', { name: 'baluster' }))]
  : [P('box', { w: 0.07, h: 0.98, d: 0.07 }, [-0.96, 0, 0], 'steel_dark', { name: 'post' }), P('box', { w: 0.07, h: 0.98, d: 0.07 }, [0, 0, 0], 'steel_dark', { name: 'post' }),
     P('box', { w: 2, h: 0.08, d: 0.08 }, [0, 0.96, 0], fam === 'neon' ? 'neon_cyan' : 'steel', { name: 'rail' }), P('box', { w: 2, h: 0.05, d: 0.05 }, [0, 0.52, 0], 'steel', { name: 'rail' })];

export const BUILTIN_PREFABS = [
  // ---- windows ----
  { id: 'win_arch', cat: 'Windows', name: 'Arched window', parts: winArch('win_ott') },
  { id: 'win_arch_lit', cat: 'Windows', name: 'Arched window (lit)', parts: winArch('win_ott_lit') },
  { id: 'win_pointed', cat: 'Windows', name: 'Pointed-arch window', parts: winArch('win_ott', 0.9, 1.6, 1) },
  { id: 'win_tall', cat: 'Windows', name: 'Tall arched window', parts: winArch('win_ott_lit', 1.0, 2.1) },
  { id: 'win_modern', cat: 'Windows', name: 'Modern window', parts: winRect('win_mod', 1.7, 1.5) },
  { id: 'win_modern_lit', cat: 'Windows', name: 'Modern window (warm)', parts: winRect('win_mod_w', 1.7, 1.5) },
  { id: 'win_small', cat: 'Windows', name: 'Small square window', parts: winRect('win_mod', 0.7, 0.7, 'stone_l', 'stone_l') },
  { id: 'win_scifi', cat: 'Windows', name: 'Sci-fi window', parts: [...winRect('scifi_win_c', 1.6, 1.2, 'steel_dark', 'steel'), P('box', { w: 1.7, h: 0.05, d: 0.05 }, [0, 1.42, 0.05], 'neon_cyan', { name: 'strip' })] },
  { id: 'win_band', cat: 'Windows', name: 'Glass band (4 m)', parts: [P('box', { w: 3.9, h: 1.3, d: 0.04 }, [0, 0, 0.02], 'steel_dark', { name: 'frame' }),
      P('panel', { w: 3.8, h: 1.2 }, [0, 0.05, 0.045], 'scifi_win_w', { name: 'glass', tags: ['glass'] }), ...row(3, 2.6, (x) => P('box', { w: 0.08, h: 1.28, d: 0.06 }, [x, 0.01, 0.05], 'steel', { name: 'mullion' }))] },
  // ---- sills & frames ----
  { id: 'sill_stone', cat: 'Sills & trims', name: 'Stone sill', parts: [P('box', { w: 1.45, h: 0.12, d: 0.24, top: 0.03 }, [0, 0, 0.12], 'stone_l', { name: 'sill' })] },
  { id: 'sill_metal', cat: 'Sills & trims', name: 'Metal sill', parts: [P('box', { w: 1.9, h: 0.08, d: 0.16 }, [0, 0, 0.08], 'metal', { name: 'sill' })] },
  { id: 'cornice_4', cat: 'Sills & trims', name: 'Cornice (4 m)', parts: [P('box', { w: 4.1, h: 0.14, d: 0.1 }, [0, 0, 0.05], 'stone_l'), P('box', { w: 4.3, h: 0.1, d: 0.22 }, [0, 0.14, 0.11], 'stone_l'), P('box', { w: 4.2, h: 0.06, d: 0.16 }, [0, 0.24, 0.08], 'stone')] },
  { id: 'plinth_4', cat: 'Sills & trims', name: 'Plinth (4 m)', parts: [P('box', { w: 4.2, h: 0.26, d: 0.14 }, [0, 0, 0.07], 'stone'), P('box', { w: 4.1, h: 0.08, d: 0.08 }, [0, 0.26, 0.04], 'stone_l')] },
  { id: 'string_course', cat: 'Sills & trims', name: 'String course (4 m)', parts: [P('box', { w: 4.0, h: 0.12, d: 0.08 }, [0, 0, 0.04], 'stone_l')] },
  { id: 'pilaster', cat: 'Sills & trims', name: 'Pilaster (3 m)', parts: [P('box', { w: 0.38, h: 2.65, d: 0.19 }, [0, 0, 0.105], 'stone'), P('box', { w: 0.46, h: 0.1, d: 0.26 }, [0, 2.6, 0.13], 'stone_l')] },
  { id: 'neon_strip', cat: 'Sills & trims', name: 'Neon strip (4 m)', parts: [P('box', { w: 3.8, h: 0.14, d: 0.08 }, [0, 0, 0.04], 'neon_purple')] },
  // ---- doors ----
  { id: 'door_wood', cat: 'Doors', name: 'Wooden door', parts: [P('box', { w: 1.2, h: 0.1, d: 0.5 }, [0, 0, 0.25], 'stone_l', { name: 'step' }), P('box', { w: 1.0, h: 2.05, d: 0.06 }, [0, 0.1, 0.03], 'stone_l', { name: 'frame' }),
      P('panel', { w: 0.8, h: 1.9 }, [0, 0.1, 0.065], 'door', { name: 'door', tags: ['door'] })] },
  { id: 'door_arch', cat: 'Doors', name: 'Arched door', parts: [P('box', { w: 1.4, h: 0.1, d: 0.5 }, [0, 0, 0.25], 'stone_l', { name: 'step' }), P('arch', { w: 1.3, h: 2.5, d: 0.06 }, [0, 0.1, 0.03], 'stone_l', { name: 'frame' }),
      P('panel', { w: 1.0, h: 2.25, arch: 1 }, [0, 0.1, 0.065], 'door', { name: 'door', tags: ['door'] })] },
  { id: 'door_shutter', cat: 'Doors', name: 'Roller shutter', parts: [P('box', { w: 2.6, h: 2.6, d: 0.05 }, [0, 0, 0.025], 'metal_d', { name: 'frame' }), P('panel', { w: 2.4, h: 2.4 }, [0, 0.05, 0.055], 'door_roll', { name: 'shutter', tags: ['door'] })] },
  { id: 'door_scifi', cat: 'Doors', name: 'Sci-fi door', parts: [P('box', { w: 1.5, h: 2.3, d: 0.08 }, [0, 0, 0.04], 'steel_dark', { name: 'frame' }), P('panel', { w: 1.2, h: 2.1 }, [0, 0.05, 0.085], 'tread_tech', { name: 'door', tags: ['door'] }),
      P('box', { w: 1.3, h: 0.06, d: 0.05 }, [0, 2.2, 0.1], 'neon_cyan', { name: 'light' })] },
  { id: 'shopfront', cat: 'Doors', name: 'Shop window', parts: [P('box', { w: 2.5, h: 1.85, d: 0.05 }, [0, 0.4, 0.025], 'stone_l', { name: 'frame' }), P('panel', { w: 2.3, h: 1.7 }, [0, 0.47, 0.055], 'shopfront', { name: 'glass', tags: ['glass'] })] },
  // ---- facade extras ----
  { id: 'balcony', cat: 'Facade', name: 'Balcony', parts: bal(3.4, 0.7), optional: true },
  { id: 'balcony_small', cat: 'Facade', name: 'Small balcony', parts: bal(1.6, 0.6), optional: true },
  { id: 'awning_red', cat: 'Facade', name: 'Awning (red)', parts: [P('box', { w: 2.6, h: 0.06, d: 0.95 }, [0, 0, 0.47], 'awn_red', { rot: [20, 0, 0], map: 'fit', name: 'awning' })], optional: true },
  { id: 'awning_yellow', cat: 'Facade', name: 'Awning (yellow)', parts: [P('box', { w: 2.6, h: 0.06, d: 0.95 }, [0, 0, 0.47], 'awn_yel', { rot: [20, 0, 0], map: 'fit', name: 'awning' })], optional: true },
  { id: 'awning_blue', cat: 'Facade', name: 'Awning (blue)', parts: [P('box', { w: 2.6, h: 0.06, d: 0.95 }, [0, 0, 0.47], 'awn_blue', { rot: [20, 0, 0], map: 'fit', name: 'awning' })], optional: true },
  { id: 'sign_board', cat: 'Facade', name: 'Neon sign board', parts: [P('box', { w: 3.1, h: 0.56, d: 0.06 }, [0, 0, 0.03], 'metal_d', { name: 'frame' }), P('panel', { w: 3.0, h: 0.46 }, [0, 0.05, 0.065], 'sign_kadikoy', { name: 'sign', tags: ['sign'] })], optional: true },
  { id: 'ac_wall', cat: 'Facade', name: 'Wall AC unit', parts: [P('box', { w: 0.9, h: 0.6, d: 0.35 }, [0, 0, 0.175], 'ac_body', { name: 'body' }), P('panel', { w: 0.7, h: 0.45 }, [0, 0.07, 0.355], 'ac_vent', { name: 'vent' })], optional: true },
  { id: 'pipe_vertical', cat: 'Facade', name: 'Drain pipe (3 m)', parts: [P('cyl', { sides: 6, r: 0.07, rTop: 0.07, h: 3 }, [0, 0, 0.1], 'steel', { name: 'pipe' })], optional: true },
  // ---- roof parts ----
  { id: 'pinnacle', cat: 'Roof parts', name: 'Pinnacle', parts: [P('cyl', { sides: 4, r: 0.22, rTop: 0, h: 0.45 }, [0, 0, 0], 'stone_l')] },
  { id: 'chimney', cat: 'Roof parts', name: 'Chimney', parts: [P('box', { w: 0.5, h: 0.9, d: 0.5 }, [0, 0, 0], 'wall_brick'), P('box', { w: 0.6, h: 0.1, d: 0.6 }, [0, 0.9, 0], 'stone_l')] },
  { id: 'parapet_4', cat: 'Roof parts', name: 'Parapet (4 m)', parts: [P('box', { w: 4, h: 0.5, d: 0.24 }, [0, 0, 0], 'stone'), P('box', { w: 4.16, h: 0.1, d: 0.36 }, [0, 0.5, 0], 'stone_l')] },
  { id: 'roof_tank', cat: 'Roof parts', name: 'Water tank', parts: [...[[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].map(([x, z]) => P('box', { w: 0.12, h: 1, d: 0.12 }, [x, 0, z], 'metal_d')),
      P('cyl', { sides: 8, r: 0.9, rTop: 0.9, h: 1.1 }, [0, 1, 0], 'tank_metal'), P('cyl', { sides: 8, r: 0.9, rTop: 0.1, h: 0.45 }, [0, 2.1, 0], 'metal_d')] },
  // ---- whole bodies (start pieces from these) ----
  { id: 'body_plaster', cat: 'Bodies (4x4 m)', name: 'Plaster floor 4x4x3', parts: [P('box', { w: 4, h: 3, d: 4 }, [0, 0, 0], 'wall_ott', { cap: 'roof_deck', name: 'body', tags: ['body'] })] },
  { id: 'body_brick', cat: 'Bodies (4x4 m)', name: 'Brick floor 4x4x3', parts: [P('box', { w: 4, h: 3, d: 4 }, [0, 0, 0], 'wall_brick', { cap: 'roof_deck', name: 'body', tags: ['body'] })] },
  { id: 'body_modern', cat: 'Bodies (4x4 m)', name: 'Modern floor 4x4x3', parts: [P('box', { w: 4, h: 3, d: 4 }, [0, 0, 0], 'wall_mod', { cap: 'roof_deck', name: 'body', tags: ['body'] })] },
  { id: 'body_scifi', cat: 'Bodies (4x4 m)', name: 'Sci-fi floor 4x4x3', parts: [P('box', { w: 4, h: 3, d: 4, bevel: 0.15 }, [0, 0, 0], 'scifi_wall', { cap: 'roof_deck', name: 'body', tags: ['body'] })] },
  { id: 'body_chamfer', cat: 'Bodies (4x4 m)', name: 'Chamfered floor 4x4x3', parts: [P('box', { w: 4, h: 3, d: 4, bevel: 0.6 }, [0, 0, 0], 'wall_ott', { cap: 'roof_deck', name: 'body', tags: ['body'] })] },
  { id: 'roof_hip', cat: 'Bodies (4x4 m)', name: 'Hip roof', parts: [P('box', { w: 4.2, h: 0.12, d: 4.2 }, [0, 0, 0], 'stone_l'), P('roofHip', { w: 4, d: 4, h: 1.5, ridge: 0.5, over: 0.3 }, [0, 0.12, 0], 'shingle', { tags: ['roof'] })] },
  { id: 'roof_gable', cat: 'Bodies (4x4 m)', name: 'Gable roof', parts: [P('box', { w: 4.1, h: 0.12, d: 4.1 }, [0, 0, 0], 'stone_l'), P('roofGable', { w: 4, d: 4, h: 1.8, over: 0.3 }, [0, 0.12, 0], 'shingle', { tags: ['roof'] })] },
  { id: 'roof_flat', cat: 'Bodies (4x4 m)', name: 'Flat roof + parapet', parts: [P('box', { w: 4.1, h: 0.32, d: 4.1 }, [0, 0, 0], 'stone', { cap: 'roof_deck' }),
      ...[[0, -1.88, 0], [0, 1.88, 0], [-1.88, 0, 90], [1.88, 0, 90]].map(([x, z, r]) => P('box', { w: r ? 3.52 : 4.1, h: 0.5, d: 0.24 }, [x, 0.32, z], 'stone', { rot: [0, r, 0], cap: 'stone_l' }))] },
  { id: 'dome', cat: 'Bodies (4x4 m)', name: 'Dome', parts: [P('cyl', { sides: 8, r: 1.8, rTop: 1.8, h: 0.9 }, [0, 0, 0], 'stone'), P('dome', { r: 1.7, sides: 8, rings: 3, squash: 0.95 }, [0, 0.9, 0], 'dome_metal')] },
  // ---- grid tiles (2x2 m cell, walk surface at y=0) ----
  { id: 'tile_ground', cat: 'Grid tiles (2 m)', name: 'Ground tile', parts: [P('box', { w: 2, h: 1, d: 2 }, [0, -1, 0], 'quay_wall', { cap: 'plaza', tags: ['body'] })] },
  { id: 'tile_stairs', cat: 'Grid tiles (2 m)', name: 'Stairs tile', parts: [P('box', { w: 2, h: 1, d: 2 }, [0, -1, 0], 'quay_wall', { cap: 'plaza' }), P('stairs', { w: 2, h: 1, d: 2, steps: 4 }, [0, 0, 0], 'quay_wall', { cap: 'stair_tread' })] },
  { id: 'tile_ramp', cat: 'Grid tiles (2 m)', name: 'Ramp tile', parts: [P('box', { w: 2, h: 1, d: 2 }, [0, -1, 0], 'quay_wall', { cap: 'plaza' }), P('wedge', { w: 2, h: 1, d: 2 }, [0, 0, 0], 'quay_wall', { cap: 'plaza' })] },
  { id: 'tile_wood', cat: 'Grid tiles (2 m)', name: 'Wooden pier tile', parts: [P('box', { w: 2, h: 0.3, d: 2 }, [0, -0.3, 0], 'steel_dark', { cap: 'dock_wood' }),
      ...[[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]].map(([x, z]) => P('cyl', { sides: 6, r: 0.15, rTop: 0.15, h: 1.5 }, [x, -1.8, z], 'steel_dark'))] },
  // ---- props ----
  { id: 'rail_metal', cat: 'Props', name: 'Railing metal (2 m)', parts: rail('metal') },
  { id: 'rail_neon', cat: 'Props', name: 'Railing neon (2 m)', parts: rail('neon') },
  { id: 'rail_stone', cat: 'Props', name: 'Balustrade (2 m)', parts: rail('stone') },
  { id: 'lamp', cat: 'Props', name: 'Street lamp', parts: [P('cyl', { sides: 6, r: 0.22, rTop: 0.18, h: 0.25 }, [0, 0, 0], 'stone'), P('cyl', { sides: 6, r: 0.09, rTop: 0.07, h: 3.6 }, [0, 0.25, 0], 'paint_teal'),
      P('box', { w: 0.9, h: 0.1, d: 0.1 }, [0.4, 3.85, 0], 'metal_d'), P('box', { w: 0.42, h: 0.1, d: 0.3 }, [0.8, 3.75, 0], 'neon_warm')] },
  { id: 'crate', cat: 'Props', name: 'Crate', parts: [P('box', { w: 0.9, h: 0.9, d: 0.9, top: 0.04 }, [0, 0, 0], 'wood')] },
  { id: 'barrel', cat: 'Props', name: 'Barrel', parts: [P('cyl', { sides: 8, r: 0.35, rTop: 0.35, h: 0.95 }, [0, 0, 0], 'steel_dark')] },
  { id: 'bollard', cat: 'Props', name: 'Bollard', parts: [P('cyl', { sides: 8, r: 0.14, rTop: 0.11, h: 0.32 }, [0, 0, 0], 'paint_red')] },
  { id: 'bench', cat: 'Props', name: 'Bench', parts: [P('box', { w: 1.5, h: 0.1, d: 0.5 }, [0, 0.45, 0], 'wood'), P('box', { w: 1.5, h: 0.4, d: 0.08 }, [0, 0.55, -0.24], 'wood'),
      P('box', { w: 0.12, h: 0.7, d: 0.54 }, [-0.72, 0, 0], 'paint_blue'), P('box', { w: 0.12, h: 0.7, d: 0.54 }, [0.72, 0, 0], 'paint_blue')] },
];
export const PREFAB_CATS = ['Windows', 'Sills & trims', 'Doors', 'Facade', 'Roof parts', 'Bodies (4x4 m)', 'Towers (16 m)', 'Grid tiles (2 m)', 'Cars', 'Props', 'My prefabs'];
export let USER_PREFABS = [];
export async function loadUserPrefabs() { USER_PREFABS = await store.listUserPrefabs(); }
export async function saveUserPrefab(name, parts) {
  const id = 'up_' + Date.now().toString(36); USER_PREFABS.push({ id, cat: 'My prefabs', name, parts, user: true }); await store.saveUserPrefabs(USER_PREFABS); return id; }
export async function deleteUserPrefab(id) { USER_PREFABS = USER_PREFABS.filter(p => p.id !== id); await store.saveUserPrefabs(USER_PREFABS); }
export const PLUGIN_PREFABS = [], KIT_PREFABS = []; // KIT_PREFABS: the style kits that are switched on (kits.js)
export const allPrefabs = () => [...BUILTIN_PREFABS, ...KIT_PREFABS, ...PLUGIN_PREFABS, ...USER_PREFABS];
export const prefabById = (id) => allPrefabs().find(p => p.id === id);
