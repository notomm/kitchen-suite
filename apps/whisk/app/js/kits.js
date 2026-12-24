// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - style kits: built-in add-ons (Preferences > Add-ons), each with its own textures and prefabs. A kit's code is only loaded when
// the add-on is on, or when an open project uses its textures (then it still looks right, but the kit stays out of the libraries).
import { TEX, register, notifyTextures } from './textures.js';
import { KIT_PREFABS } from './prefabs.js';
import { kitOf, kitsIn } from './bake.js';
import { addShadows } from './kits/shadow.js';

export const KITS = [
  { id: 'retro', setting: 'kitRetro', icon: 'package', badge: 'Retro', name: 'Retro low-poly kit', load: () => import('./kits/retro.js'),
    summary: 'Houses, shops, streets and props like early-2000s console games: very few polygons, small dithered photo textures, soft vertex-style shadows.' },
  { id: 'real', setting: 'kitReal', icon: 'package', badge: 'Realistic', name: 'High-poly modular kit', load: () => import('./kits/realistic.js'),
    summary: 'Wall, floor, stair and facade modules plus props for modern realistic scenes: rounded edges, 512 px photo textures, smooth shadows.' },
];
const LOADED = new Map(), ON = new Set();
export const kitsOn = () => KITS.filter(k => ON.has(k.id));
export const kitBadge = (id) => { const k = KITS.find(x => x.id === id); return k ? `<em class="kbadge ${k.id}">${k.badge}</em>` : ''; };
async function load(id) { if (!LOADED.has(id)) LOADED.set(id, KITS.find(k => k.id === id).load().then(async m => {
  const [all] = await Promise.all([Promise.all(m.TEXTURES.map(t => t.draw())), m.loadModels()]);
  for (const [i, t] of m.TEXTURES.entries()) { const [c, glow] = [].concat(all[i]); register({ id: t.id, name: t.name, category: t.category, tile: t.tile || 2, mode: t.mode || 'tile', kit: id, panes: t.panes, surf: t.surf, blend: t.blend, builtin: true, scope: 'temp' }, c, glow || null); }
  addShadows(id, m.PREFABS); return m; }).catch(e => { LOADED.delete(id); throw e; })); return LOADED.get(id); }
export async function setKit(id, on) { const m = await load(id); on ? ON.add(id) : ON.delete(id);
  KIT_PREFABS.splice(0, KIT_PREFABS.length, ...KIT_PREFABS.filter(p => p.kit !== id), ...(on ? m.PREFABS.map(p => ({ ...p, kit: id })) : []));
  for (const t of m.TEXTURES) TEX[t.id].scope = on ? 'builtin' : 'temp'; notifyTextures(); }   // 'temp' = usable but not listed
// a project that uses a kit's textures needs them even when the add-on is off. Copies embedded for other programs are dropped again.
export async function kitsForCollection(col) { col.textures = (col.textures || []).filter(t => !kitOf(t.id)); await Promise.all(kitsIn(col.pieces).map(load)); }
