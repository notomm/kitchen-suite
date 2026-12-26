// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - high-rise set, shared by both style kits: storeys of a tower to stack. Glass storeys are 16 x 16 m (8 m = two floors); the slim ones 8 x 16 m.
import { P } from '../prefabs.js';
import { draw, fbm, shade } from './paint.js';
import { rep } from './shapes.js';

const rnd = (a, b, s) => { const x = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return x - Math.floor(x); };
// curtain wall, 8 x 16 m per tile: 6 panes x 4 floors, silver joints, darker strip in front of each floor slab. lit = share of panes with the lights on
const curtain = (W, hi, base, lit, s) => () => { const glow = [], c = draw(W, W * 2, (u, v, x, y) => { const a = u * 6, b = v * 4, i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j, k = rnd(i, j, s), on = k < lit; const at = y * W + x;
  const mull = Math.min(p, 1 - p) * 1.333 < (hi ? 0.03 : 0.07) || Math.min(q, 1 - q) * 4 < (hi ? 0.05 : 0.12), slab = q > 0.8; let c;
  if (mull) c = [142, 152, 160]; else { const n = fbm(u, v, 2, 3, 40 + s), t = 0.78 + 0.3 * rnd(i, j, s + 5) + 0.35 * (n - 0.5) + (hi ? 0 : 0.35 * (1 - q)); c = shade(base, slab ? t * 0.62 : t); }
  if (on && !mull && !slab) { const w = 0.55 + 0.45 * rnd(i, j, s + 9), blind = q < 0.25 * rnd(j, i, s) ? 0.55 : 1, f = (1 - 0.45 * q) * w * blind; glow[at] = [255 * f, 206 * f, 142 * f]; if (!hi) c = shade(glow[at], 0.85); } return c; });
  return lit ? [c, draw(W, W * 2, (u, v, x, y) => glow[y * W + x] || [0, 0, 0])] : c; };
export const highriseTextures = (at, ph, hi) => { const W = hi ? 512 : 64, o = { tile: 8, ...(hi ? { panes: [6, 4] } : {}) }; return [
  at('curtain_blue', 'Curtain wall, blue glass', 'Windows & glass', curtain(W, hi, hi ? [104, 134, 162] : [84, 122, 160], 0, 3), o), at('curtain_lit', 'Curtain wall, blue glass, some lights on', 'Windows & glass', curtain(W, hi, hi ? [94, 124, 152] : [76, 112, 150], 0.16, 4), o),
  at('curtain_dark', 'Curtain wall, smoked glass', 'Windows & glass', curtain(W, hi, [54, 58, 64], 0.1, 6), o),
  at('tower_louvre', 'Plant floor louvres', 'Metal & paint', () => draw(hi ? 256 : 64, hi ? 256 : 64, (u, v) => { const p = (u * 3) % 1, q = (v * 16) % 1; return p < 0.03 ? [130, 138, 145] : shade([92, 100, 108], 0.45 + 0.75 * q); }), { tile: 4 }),
  ph('limestone', 'Limestone panels', 'Stone', 'concrete_wall_008', { tone: '#b9b2a4', con: 0.5, sat: 0.5 }, { tile: 4 }, (c, u, v) => { const e = Math.min((u * 3) % 1, 1 - (u * 3) % 1) * 1.33 < 0.012 || Math.min((v * 4) % 1, 1 - (v * 4) % 1) < 0.012; return e ? shade(c, 0.8) : c; }), ph('limestone_plain', 'Limestone, smooth', 'Stone', 'concrete_wall_008', { tone: '#b9b2a4', con: 0.4, sat: 0.5 }, { tile: 4 })]; };

// Storeys are stacked, so two parts must never end on the same plane: a part that would share its top with another one is sunk by SINK (it still fills the whole storey).
const SINK = 0.02;
export function highrise({ kit, hi, M }) { const T = (n) => `kit_${kit}_${M[n] || n}`, F = 'silver', cat = 'Towers (16 m)';
  const pf = (id, name, parts) => ({ id: `${kit}_${id}`, cat, name, parts: parts.flat(9).filter(Boolean) });
  const b = (w, h, d, x, y, z, t, name, o = {}) => P('box', { w, h, d, bevel: 0, top: 0 }, [x, y, z], T(t), { name, ...o, cap: o.cap ? T(o.cap) : null });
  // glass volume with real mullions: slim fins on every pane joint and a flat band at every floor (high-poly); just the picture on the low-poly one
  const glass = (w, h, d, x = 0, y = 0, z = 0, t = 'curtain_lit', cap = 'roof') => { const nx = Math.round(w / 4 * 3), nz = Math.round(d / 4 * 3), g = 4 / 3; return [b(w, h, d, x, y, z, t, 'glass', { cap, tags: ['glass'] }),
    hi && [rep(nx + 1, i => [-1, 1].map(s => b(0.05, h, 0.12, x - w / 2 + i * g, y, z + s * (d / 2 + 0.06), F, 'fin'))), rep(nz + 1, i => [-1, 1].map(s => b(0.12, h, 0.05, x + s * (w / 2 + 0.06), y, z - d / 2 + i * g, F, 'fin')))],
    rep(Math.round(h / 4), i => hi && b(w + 0.12, 0.1, d + 0.12, x, y + i * 4 - 0.05 + (i ? 0 : 0.05), z, F, 'floor band')), !hi && [-1, 1].flatMap(s => [-1, 1].map(k => b(0.3, h, 0.3, x + s * (w / 2 - 0.1), y - SINK, z + k * (d / 2 - 0.1), F, 'corner')))]; };
  const parapet = (w, d, y = 0, x = 0, z = 0) => [b(w, 0.2, d, x, y, z, 'roof', 'roof'), [-1, 1].map(s => [b(w + 0.2, 1.1, 0.25, x, y, z + s * (d / 2), F, 'parapet'), b(0.25, 1.1, d, x + s * (w / 2), y, z, F, 'parapet')])];
  const stone = (w, h, d) => { const n = Math.round(w / 3), one = (x, y, z, r, k) => { const a = r * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), at = (px, pz) => [x + px * c + pz * s, z - px * s + pz * c], put = (W, H, D, px, py, pz, t, name) => { const [X, Z] = at(px, pz); return b(W, H, D, X, y + py, Z, t, name, { rot: [0, r, 0] }); };
      return [P('panel', { w: 1.5, h: 2.6 }, [...((q) => [q[0], y + 0.8, q[1]])(at(0, 0.03))], T(k < 0.25 ? 'glass_lit' : 'glass'), { rot: [0, r, 0], name: 'glass', tags: ['glass'] }), put(1.8, 0.14, 0.3, 0, 0.66, 0.1, 'limestone', 'sill'), hi && [put(0.07, 2.6, 0.08, 0, 0.8, 0.05, 'dark', 'mullion'), put(1.5, 0.07, 0.08, 0, 2.3, 0.05, 'dark', 'transom')]]; };
    return [b(w, h, d, 0, 0, 0, 'limestone', 'wall', { cap: 'roof' }), rep(4, f => rep(Math.round(h / 4), j => rep(n, i => { const u = -w / 2 + w * (i + 0.5) / n, y = j * 4, k = rnd(i + f * 9, j, 2), R = f * 90, a = R * Math.PI / 180, e = w / 2; return one(u * Math.cos(a) + e * Math.sin(a), y, -u * Math.sin(a) + e * Math.cos(a), R, k); }))),
      rep(4, f => rep(n + 1, i => { const u = -w / 2 + w * i / n, a = f * Math.PI / 2, e = w / 2 + 0.14; return b(i % n ? 0.5 : 0.9, h, i % n ? 0.3 : 0.5, u * Math.cos(a) + e * Math.sin(a), -SINK, -u * Math.sin(a) + e * Math.cos(a), 'limestone_plain', 'pier', { rot: [0, f * 90, 0] }); }))]; };
  return [
    pf('tower_glass', 'Glass tower, two floors (16 x 16 x 8 m)', glass(16, 8, 16)),
    pf('tower_glass_slim', 'Glass tower, slim, two floors (8 x 16 x 8 m)', glass(8, 8, 16)),
    pf('tower_glass_notch', 'Glass tower with a deep slot, two floors (16 x 16 x 8 m)', [glass(8, 8, 16, 4), glass(20 / 3, 8, 40 / 3, -14 / 3, 0, 0, 'curtain_blue'), b(1.8, 8, 12, -0.7, -SINK, 0, 'tower_louvre', 'slot')]),
    pf('tower_plant', 'Glass tower, plant floor (16 x 16 x 4 m)', [b(15.4, 3.9, 15.4, 0, 0, 0, 'tower_louvre', 'louvres'), b(16.5, 0.35, 16.5, 0, 0, 0, F, 'band'), b(16.5, 0.35, 16.5, 0, 3.65, 0, F, 'band', { cap: 'roof' }), hi && rep(4, f => rep(13, i => { const a = f * Math.PI / 2, u = -8 + i * 4 / 3; return b(0.09, 4, 0.5, u * Math.cos(a) + 7.95 * Math.sin(a), 0, -u * Math.sin(a) + 7.95 * Math.cos(a), F, 'fin', { rot: [0, f * 90, 0] }); }))]),
    pf('tower_setback', 'Tower terrace, setback (16 x 16 m)', parapet(16, 16)),
    pf('tower_crown', 'Glass tower crown with lit fins (16 x 16 x 12 m)', [glass(12, 8, 12, 0, 0, 0, 'curtain_blue'), rep(4, f => rep(7, i => { const a = f * Math.PI / 2, u = -8 + i * 16 / 6, x = u * Math.cos(a) + 7.8 * Math.sin(a), z = -u * Math.sin(a) + 7.8 * Math.cos(a); return [b(0.35, 12, 0.7, x, 0, z, F, 'fin', { rot: [0, f * 90, 0] }), hi && b(0.12, 11, 0.06, x + 0.4 * Math.sin(a), 0.5, z + 0.4 * Math.cos(a), 'glow', 'light', { rot: [0, f * 90, 0] })]; })),
      [0.1, 5.8, 11.6].map(y => rep(4, f => { const a = f * Math.PI / 2; return b(16.3, 0.3, 0.3, 7.7 * Math.sin(a), y, 7.7 * Math.cos(a), F, 'ring', { rot: [0, f * 90, 0] }); }))]),
    pf('tower_lobby', 'Glass tower lobby (16 x 16 x 8 m)', [b(13, 7.4, 13, 0, 0, 0, 'curtain_lit', 'lobby glass', { tags: ['glass'] }), b(16.4, 0.8, 16.4, 0, 7.2, 0, F, 'soffit'), rep(4, f => [-6, -2, 2, 6].map(u => { const a = f * Math.PI / 2; return P('cyl', { sides: hi ? 24 : 8, r: 0.42, rTop: 0.42, h: 7.2 }, [u * Math.cos(a) + 7.2 * Math.sin(a), 0, -u * Math.sin(a) + 7.2 * Math.cos(a)], T('limestone_plain'), { name: 'column' }); })), b(5, 0.25, 3.4, 0, 3.2, 8.1, F, 'canopy'), b(4.4, 0.06, 2.8, 0, 3.15, 8.1, 'glow', 'canopy light'), [-1.4, 0, 1.4].map(x => [b(1.2, 2.7, 0.1, x, 0, 6.56, 'glass_lit', 'door', { map: 'fit' }), b(0.1, 2.9, 0.2, x - 0.7, 0, 6.6, 'dark', 'frame')]), b(0.1, 2.9, 0.2, 2.1, 0, 6.6, 'dark', 'frame')]),
    pf('tower_stone', 'Limestone tower, two floors (12 x 12 x 8 m)', stone(12, 8, 12)),
    pf('tower_stone_top', 'Limestone tower top, stepped (12 x 12 x 8 m)', [stone(9, 4, 9), rep(4, f => [-4.2, -1.5, 1.5, 4.2].map(u => { const a = f * Math.PI / 2; return b(0.8, Math.abs(u) > 3 ? 5.4 : 7.2, 0.8, u * Math.cos(a) + 4.4 * Math.sin(a), 0, -u * Math.sin(a) + 4.4 * Math.cos(a), 'limestone_plain', 'pier', { rot: [0, f * 90, 0] }); })), b(6.5, 3.4, 6.5, 0, 4, 0, 'tower_louvre', 'plant room', { cap: 'roof' }), b(7.2, 0.4, 7.2, 0, 7.4, 0, 'limestone', 'cornice', { cap: 'roof' })]),
  ]; }
