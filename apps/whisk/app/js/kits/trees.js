// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - trees of the high-poly kit, grown with EZ-Tree (MIT, see assets/kits/CREDITS.txt): real branches and leaf pictures on small cards.
import { addKitAsset } from '../assets.js';
import { readModel } from './cars.js';
import { shade } from './paint.js';

const TREES = ['oak', 'ash', 'autumn', 'pine', 'young', 'shrub'];
let loading = null;
export const loadTrees = () => loading || (loading = Promise.all(TREES.map(async (n) => { const M = await readModel('tree_' + n);
  for (const [role, g] of Object.entries(M)) { if (role === 'leaf') { let lo = Infinity, hi = -Infinity, r = 0; const P = g.pos; for (let i = 0; i < P.length; i += 3) { lo = Math.min(lo, P[i + 1]); hi = Math.max(hi, P[i + 1]); r = Math.max(r, Math.hypot(P[i], P[i + 2])); }
      // unlit views have no light on the crown: four tones, darker inside and below. tone = which of them each corner uses
      const c = [0, lo + (hi - lo) * 0.4, 0], tone = new Uint8Array(P.length / 3); for (let v = 0; v < tone.length; v += 4) { const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], out = Math.hypot(x, z) / r, up = (y - lo) / (hi - lo); tone.fill(Math.max(0, Math.min(3, Math.floor((out * 0.55 + up * 0.6 + ((v * 7) % 13) / 13 * 0.25) * 3.4))), v, v + 4); }
      addKitAsset(`kit_tree_${n}_leaf`, { name: n + ' leaves', role, center: c, tone, ...g }); } else addKitAsset(`kit_tree_${n}_bark`, { name: n + ' bark', role, ...g }); } })).catch(e => { loading = null; throw e; }));

const img = (f) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Missing kit picture ' + f)); i.src = 'assets/kits/' + f; });
const pic = (f, tint = null) => async () => { const im = await img(f), c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 512, 512); const D = g.getImageData(0, 0, 512, 512), d = D.data;
  // clear pixels take the average leaf colour, so no dark rim shows up when the picture is shrunk
  const m = [0, 0, 0]; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { for (let k = 0; k < 3; k++) m[k] += d[i + k]; n++; } for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 40) for (let k = 0; k < 3; k++) d[i + k] = m[k] / n; if (tint) { const q = shade([d[i] * tint[0], d[i + 1] * tint[1], d[i + 2] * tint[2]], 1); d[i] = q[0]; d[i + 1] = q[1]; d[i + 2] = q[2]; } d[i + 3] = d[i + 3] > 110 ? 255 : 1; } g.putImageData(D, 0, 0); return c; };
export const treeTextures = (at) => { const leaf = { mode: 'decal', surf: { rough: 0.7, metal: 0, bump: 0.35, vary: 0.1, leaf: true } }, bark = { surf: { rough: 0.95, bump: 2.4, cell: 0 } }; return [
  at('leaf_oak', 'Leaves, oak', 'Nature', pic('leaf_oak.webp', [0.82, 0.76, 0.5]), leaf), at('leaf_ash', 'Leaves, ash', 'Nature', pic('leaf_ash.webp', [0.8, 0.84, 0.5]), leaf), at('leaf_autumn', 'Leaves, autumn yellow', 'Nature', pic('leaf_aspen.webp', [1.05, 0.68, 0.22]), leaf), at('leaf_pine', 'Pine needles', 'Nature', pic('leaf_pine.webp', [0.78, 0.76, 0.66]), leaf),
  at('bark_oak', 'Bark, brown', 'Nature', pic('bark_oak.jpg', [0.92, 0.86, 0.78]), bark), at('bark_birch', 'Bark, birch', 'Nature', pic('bark_birch.jpg'), bark)]; };
export const treeParts = (n, leaf, bark, y = 0) => [['bark', bark], ['leaf', leaf]].map(([r, t]) => ({ shape: 'mesh', p: { asset: `kit_tree_${n}_${r}`, scale: 1 }, pos: [0, y, 0], rot: [0, 0, 0], mat: { tex: 'kit_real_' + t, h: 0, s: 0, v: 0, map: 'auto' }, cap: null, name: r === 'leaf' ? 'leaves' : 'trunk', tags: [] }));
