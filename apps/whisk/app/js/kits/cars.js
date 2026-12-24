// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - cars of the style kits. Three bodies (saloon, SUV, van) made with @adatechnology/game-vehicles(-fleet), MIT, see assets/kits/CREDITS.txt.
// High-poly: about 10 000 triangles, one part per material. Low-poly: the same car as a about 2 200 triangles that keep the shape, with a picture of the detailed one on them.
// Every "Car paint" texture fits every body: it is laid out like the views of a car. In a 1024 x 1024 picture: left side 0-330 px, right side 330-660,
// top 660-1000 (all three 800 px long), front and back in the 224 px column on the right. y counts down, wheels stand on the bottom edge of a view.
import { addKitAsset } from '../assets.js';
import { draw, fbm, shade } from './paint.js';

// car_*.bin / tree_*.bin: u32 header length, JSON { part: { n, i, pos, uv, idx } }, then int16 positions, uint16 UVs and indices
export async function readModel(name) { const r = await fetch('assets/kits/' + name + '.bin'); if (!r.ok) throw new Error('Missing ' + name + '.bin'); const buf = await r.arrayBuffer(), len = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))), at = 4 + len;
  return Object.fromEntries(Object.entries(head).map(([k, h]) => [k, { pos: Float32Array.from(new Int16Array(buf, at + h.pos, h.n * 3), v => v / (h.q || 8000)), uv: Float32Array.from(new Uint16Array(buf, at + h.uv, h.n * 2), v => v / 65535), idx: Uint32Array.from(new Uint16Array(buf, at + h.idx, h.i)) }])); }
const BODIES = ['sedan', 'suv', 'van'];
let loading = null;
export const loadCars = () => loading || (loading = Promise.all(BODIES.map(async (n) => { const [M, im] = await Promise.all([readModel('car_' + n), new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'assets/kits/car_' + n + '.jpg'; })]);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const look = { color: g.getImageData(0, 0, 512, 512).data, mask: g.getImageData(512, 0, 512, 512).data };
  for (const [k, g] of Object.entries(M)) addKitAsset(`kit_car_${n}_${k}`, { name: `${n} ${k}`, ...g, role: k, look: k === 'paint' || k === 'low' ? look : null });
})).catch(e => { loading = null; throw e; }));

// ---- paints ----
const solid = (c) => () => draw(32, 32, () => c);
const art = (hi, base, fn, post) => () => { const S = hi ? 1024 : 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true }); g.scale(S / 1024, S / 1024); g.fillStyle = base; g.fillRect(0, 0, 1024, 1024);
  // side(fn): draws on both sides. x runs from the tail (0) to the nose (800) with y up from the ground; text always reads the right way
  const side = (f) => { for (const [y, m] of [[330, 1], [660, -1]]) { g.save(); g.beginPath(); g.rect(0, y - 330, 800, 330); g.clip(); g.translate(m > 0 ? 0 : 800, y); g.scale(m, -1); f(g, (t, x, h, font, col) => { g.save(); g.translate(x, h); g.scale(m, -1); g.font = font; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 0, 0); g.restore(); }); g.restore(); } };
  fn(g, side); if (!post) return c; const D = g.getImageData(0, 0, S, S), d = D.data; for (let i = 0; i < d.length; i += 4) { const p = i / 4, q = post([d[i], d[i + 1], d[i + 2]], (p % S) / S, Math.floor(p / S) / S); d[i] = q[0]; d[i + 1] = q[1]; d[i + 2] = q[2]; } g.putImageData(D, 0, 0); return c; };
const checks = (g, y, x0, x1, s, a, b) => { for (let i = 0, x = x0; x < x1; x += s, i++) for (let r = 0; r < 2; r++) { g.fillStyle = (i + r) % 2 ? a : b; g.fillRect(x, y + r * s, s, s); } };
export const carTextures = (at, hi) => { const o = { tile: 2, surf: { rough: 0.2, metal: 0.05, bump: 0, vary: 0, cell: 0 } }, p = (id, name, fn, x = {}) => at('paint_car_' + id, name, 'Car paint', fn, { ...o, ...x }), metallic = { surf: { rough: 0.28, metal: 0.55, bump: 0, vary: 0, cell: 0 } }; return [
  p('white', 'White', solid([226, 227, 224])), p('black', 'Black', solid([22, 23, 26])), p('silver', 'Silver', solid([158, 163, 168]), metallic), p('grey', 'Graphite', solid([72, 77, 83]), metallic), p('red', 'Red', solid([150, 22, 24])), p('blue', 'Deep blue', solid([28, 58, 112]), metallic), p('green', 'Dark green', solid([30, 66, 50]), metallic), p('sand', 'Sand', solid([182, 164, 128])),
  p('cab', 'City cab, checker stripe', art(hi, '#e9a90c', (g, side) => side((g, text) => { checks(g, 132, 60, 740, 14, '#17171a', '#f1efe6'); text('TAXI', 330, 98, 'bold 46px sans-serif', '#17171a'); }))),
  p('cab_plain', 'City cab, plain', art(hi, '#e9a90c', (g, side) => side((g, text) => { text('TAXI', 330, 118, 'bold 54px sans-serif', '#17171a'); text('4B72', 560, 118, 'bold 24px sans-serif', '#17171a'); }))),
  p('twotone', 'Two-tone, cream over teal', art(hi, '#ddd3b8', (g, side) => side((g) => { g.fillStyle = '#2d6f73'; g.fillRect(0, 0, 800, 128); g.fillStyle = '#c9ccce'; g.fillRect(0, 126, 800, 5); }))),
  p('stripe', 'White with racing stripes', art(hi, '#e4e4e0', (g, side) => { g.fillStyle = '#1d3f8f'; g.fillRect(0, 792, 800, 28); g.fillRect(0, 840, 800, 28); for (const y of [0, 330]) { g.fillRect(890, y, 16, 330); g.fillRect(918, y, 16, 330); } side((g, text) => { g.fillStyle = '#1d3f8f'; g.fillRect(150, 60, 480, 16); g.fillStyle = '#fff'; g.beginPath(); g.arc(395, 112, 34, 0, 7); g.fill(); text('27', 395, 111, 'bold 44px sans-serif', '#1d3f8f'); }); })),
  p('patrol', 'Patrol, black and white', art(hi, '#17191c', (g, side) => side((g, text) => { g.fillStyle = '#e6e7e6'; g.fillRect(205, 0, 372, 330); text('PATROL', 390, 112, 'bold 48px sans-serif', '#1a2f66'); }))),
  p('delivery', 'Delivery company', art(hi, '#e8e6de', (g, side) => side((g, text) => { g.fillStyle = '#c4481f'; g.beginPath(); g.moveTo(0, 60); g.lineTo(520, 60); g.lineTo(440, 128); g.lineTo(0, 128); g.fill(); text('SWIFT PARCEL', 215, 94, 'italic bold 44px sans-serif', '#fff'); }))),
  p('worn', 'Old paint with rust', art(hi, '#6f8086', () => {}, (c, u, v) => { const n = fbm(u, v, 5, 5, 91), low = v < 0.65 ? 1 - Math.abs(((v * 1024) % 330) / 330 - 0.86) * 2.2 : 0.2, r = n + 0.16 * low; return r > 0.66 ? shade([118, 66, 38], 0.6 + n * 0.7) : shade(c, 0.78 + 0.4 * fbm(u, v, 3, 4, 92)); }), { surf: { rough: 0.62, metal: 0, bump: 0.5, vary: 0.2, cell: 0 } }),
  at('car_plate', 'Number plate', 'Signs & decals', () => { const c = document.createElement('canvas'); c.width = 128; c.height = 48; const g = c.getContext('2d'); g.fillStyle = '#ece9da'; g.fillRect(0, 0, 128, 48); g.strokeStyle = '#1f3560'; g.lineWidth = 3; g.strokeRect(3, 3, 122, 42); g.fillStyle = '#1f3560'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.fillText('WK 284', 64, 35); return c; }, { mode: 'decal' }),
  at('car_tail', 'Tail light glass', 'Neon & glow', () => [draw(16, 16, () => [150, 16, 12]), draw(16, 16, () => [70, 5, 3])], { surf: { rough: 0.15 } }), at('car_trim', 'Rubber and black trim', 'Misc', () => draw(16, 16, () => [27, 28, 30]), { surf: { rough: 0.72, metal: 0, bump: 0 } })]; };

// ---- prefabs ----
export function cars({ kit, hi, M }) { const T = (n) => `kit_${kit}_${M[n] || n}`, mesh = (body, role, tex) => ({ shape: 'mesh', p: { asset: `kit_car_${body}_${role}`, scale: 1 }, pos: [0, 0, 0], rot: [0, 0, 0], mat: { tex: T(tex), h: 0, s: 0, v: 0, map: 'auto' }, cap: null, name: role === 'low' || role === 'paint' ? 'car paint' : role, tags: [] });
  const box = (w, h, d, pos, tex, map) => ({ shape: 'box', p: { w, h, d, bevel: 0, top: 0 }, pos, rot: [0, 0, 0], mat: { tex: T(tex), h: 0, s: 0, v: 0, map: map || 'auto' }, cap: T('glow'), name: 'roof sign', tags: [] });
  const car = (id, name, body, paint, extra = []) => ({ id: `${kit}_${id}`, cat: 'Cars', name, parts: [...(hi ? [['paint', 'paint_car_' + paint], ['black', 'car_trim'], ['glass', 'carglass'], ['chrome', 'chrome'], ['lamp', 'glow'], ['tail', 'car_tail'], ['plate', 'car_plate']].map(([r, t]) => mesh(body, r, t)) : [mesh(body, 'low', 'paint_car_' + paint)]), ...extra] });
  const sign = [{ ...box(0.62, 0.17, 0.24, [-0.25, 1.46, 0], 'sign_taxi', 'fit'), rot: [0, 90, 0] }];
  return [car('car', 'Saloon car', 'sedan', 'silver'), car('car_red', 'Saloon car, red', 'sedan', 'red'), car('car_twotone', 'Saloon car, two-tone', 'sedan', 'twotone'), car('car_worn', 'Saloon car, old and rusty', 'sedan', 'worn'), car('cab', 'City cab', 'sedan', 'cab', sign), car('cab_plain', 'City cab, plain', 'sedan', 'cab_plain', sign),
    car('suv', 'SUV', 'suv', 'green'), car('suv_patrol', 'SUV, patrol', 'suv', 'patrol'), car('van', 'Van', 'van', 'white'), car('van_delivery', 'Van, delivery', 'van', 'delivery')]; }
