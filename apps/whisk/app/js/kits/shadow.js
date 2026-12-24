// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - contact shadows: a soft dark patch (2 triangles) under cars, trees and props, like games drew them before real-time shadows.
// Every piece is baked alone, so it cannot darken the ground it is placed on. The patch is a normal part: move, resize or delete it.
// Lit materials leave it out, because there the engine casts real shadows.
import * as THREE from '../../vendor/three.module.js';
import { buildFaces, partMatrix } from '../geom.js';
import { draw } from './paint.js';

const edge = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
export const shadowTextures = (at) => { const o = { mode: 'decal', blend: true }; return [
  at('shadow_box', 'Contact shadow, square', 'Misc', () => draw(64, 64, (u, v) => { const x = Math.max(0, Math.abs(u - 0.5) * 2 - 0.62) / 0.38, y = Math.max(0, Math.abs(v - 0.5) * 2 - 0.62) / 0.38; return [18, 17, 20, 225 * edge(1 - Math.hypot(x, y))]; }), o),
  at('shadow_round', 'Contact shadow, round', 'Misc', () => draw(64, 64, (u, v) => [18, 17, 20, 205 * edge((1 - Math.hypot(u - 0.5, v - 0.5) * 2) * 1.25)]), o)]; };
const NONE = /railing|fence|garden_wall|wall_|palm_pair|sign_street/;   // long thin things and walls: the ground band is enough
const patch = (kit, tex, x, z, w, d) => ({ shape: 'poly', p: { faces: [{ v: [[-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, 0, -d / 2], [-w / 2, 0, -d / 2]].map(p => p.map(q => +q.toFixed(3))), r: 'top', th: 1, m: 'fit' }] }, pos: [+x.toFixed(3), 0.014, +z.toFixed(3)], rot: [0, 0, 0], mat: { tex: `kit_${kit}_shadow_${tex}`, h: 0, s: 0, v: 0, map: 'fit' }, cap: null, name: 'contact shadow', tags: ['shadow'] });
// adds the patches to the prefabs that stand on the ground
export function addShadows(kit, prefabs) { for (const f of prefabs) { if (!/^(Props|Cars)$/.test(f.cat) || NONE.test(f.id) || f.parts.some(p => (p.tags || []).includes('shadow'))) continue;
  const low = new THREE.Box3(), all = new THREE.Box3(), car = f.cat === 'Cars'; for (const p of f.parts) { const M = partMatrix(p); for (const q of buildFaces(p.shape, p.p)) for (const v of q.v) { const w = v.clone().applyMatrix4(M); all.expandByPoint(w); if (w.y < (car ? 2 : 0.5)) low.expandByPoint(w); } }
  if (low.isEmpty() || all.min.y > 0.12) continue; const s = low.getSize(new THREE.Vector3()), c = low.getCenter(new THREE.Vector3()), round = !car && Math.abs(s.x - s.z) < 0.35 * Math.max(s.x, s.z), k = Math.min(0.6, 0.3 + 0.2 * Math.min(s.x, s.z));
  const out = [patch(kit, round ? 'round' : 'box', c.x, c.z, car ? s.x + 0.9 : s.x + k * 2, car ? s.z + 0.95 : s.z + k * 2)], a = all.getSize(new THREE.Vector3());
  if (/tree|parasol|table|tent|stall|cafe/.test(f.id) && Math.min(a.x, a.z) > 1.2) { const m = all.getCenter(new THREE.Vector3()), q = patch(kit, 'round', m.x, m.z, a.x * 1.2, a.z * 1.2); q.pos[1] = 0.008; q.name = 'canopy shadow'; out.push(q); }
  f.parts = [...f.parts, ...out]; } }
