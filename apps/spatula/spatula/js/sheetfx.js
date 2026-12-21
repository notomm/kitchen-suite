// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spritesheet effects: a stack of post-process steps applied to every frame, in order (top first), on straight-alpha RGBA.
// Each effect is { type, on, ...settings }. The same stack is used by the preview, a single export and a batch-rendered kit.
// Pixel art (Nearest) runs the stack at art-pixel size, before the frame is enlarged, so a 1 px outline is one art pixel.

/** effect types: their name, default settings and the controls the dialog builds for them */
export const FX = {
  outline: { name: 'Outline', make: () => ({ color: '#000000', size: 1, round: true, alpha: 1 }),
    ui: [['color', 'Colour', 'color'], ['size', 'Thickness', 'range', 1, 8, 1, 'px'], ['round', 'Round corners', 'check'], ['alpha', 'Opacity', 'range', 0.1, 1, 0.05]] },
  dither: { name: 'Dithering', make: () => ({ levels: 4, strength: 1, matrix: 4 }),
    ui: [['levels', 'Colours per channel', 'range', 2, 16, 1], ['strength', 'Strength', 'range', 0, 1.5, 0.05], ['matrix', 'Pattern', 'select', [[2, 'Bayer 2×2'], [4, 'Bayer 4×4'], [8, 'Bayer 8×8']]]] },
  posterize: { name: 'Posterize', make: () => ({ levels: 6 }), ui: [['levels', 'Colour levels', 'range', 2, 32, 1]] },
  palette: { name: 'Palette', make: () => ({ palette: 'pico8', custom: '#1a1c2c #5d275d #b13e53 #ef7d57 #ffcd75 #a7f070 #38b764 #257179', dither: 0 }),
    ui: [['palette', 'Palette', 'select', [['pico8', 'PICO-8 (16)'], ['gameboy', 'Game Boy (4)'], ['nes', 'NES-like (24)'], ['onebit', '1-bit (2)'], ['custom', 'Custom…']]], ['custom', 'Colours (hex)', 'text'], ['dither', 'Dither', 'range', 0, 1, 0.05]] },
  adjust: { name: 'Contrast / colour', make: () => ({ contrast: 1.15, brightness: 0, saturation: 1.1 }),
    ui: [['contrast', 'Contrast', 'range', 0, 2.5, 0.05], ['brightness', 'Brightness', 'range', -0.5, 0.5, 0.02], ['saturation', 'Saturation', 'range', 0, 2.5, 0.05]] },
  alpha: { name: 'Hard edges (alpha)', make: () => ({ cutoff: 0.5 }), ui: [['cutoff', 'Cut-off', 'range', 0.05, 0.95, 0.05]] },
};
const PALETTES = {
  pico8: '000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa',
  gameboy: '0f380f 306230 8bac0f 9bbc0f', onebit: '000000 ffffff',
  nes: '000000 fcfcfc f8f8f8 bcbcbc 7c7c7c a4e4fc 3cbcfc 0078f8 0000fc b8b8f8 6888fc 0058f8 0000bc d8b8f8 9878f8 6844fc 4428bc f8b8f8 f878f8 d800cc 940084 f8a4c0 f85898 e40058',
};
export const newEffect = (type) => ({ type, on: true, ...FX[type].make() });
const hex = (s) => { const m = /^#?([0-9a-f]{6})$/i.exec(s.trim()); return m ? [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4), 16)] : null; };
const paletteOf = (e) => (e.palette === 'custom' ? e.custom : PALETTES[e.palette] || PALETTES.pico8).split(/[\s,;]+/).map(hex).filter(Boolean);
/** Bayer matrix of size n (2, 4, 8) as thresholds in 0..1 */
function bayer(n) { let m = [[0]]; while (m.length < n) { const s = m.length, k = []; for (let y = 0; y < s * 2; y++) { k.push([]); for (let x = 0; x < s * 2; x++) { const b = m[y % s][x % s] * 4; k[y].push(b + [[0, 2], [3, 1]][y < s ? 0 : 1][x < s ? 0 : 1]); } } m = k; }
  const N = n * n; return m.map(r => r.map(v => (v + 0.5) / N)); }

/** run the enabled effects in order; returns new RGBA (the input is not changed) */
export function applyEffects(rgba, w, h, effects) {
  let px = rgba; const list = (effects || []).filter(e => e.on && FX[e.type]); if (!list.length) return rgba;
  px = new Uint8ClampedArray(rgba);
  for (const e of list) px = RUN[e.type](px, w, h, e) || px;
  return px;
}
const RUN = {
  outline(px, w, h, e) {
    const [r, g, b] = hex(e.color) || [0, 0, 0], a = Math.round(255 * (e.alpha ?? 1)), n = Math.max(1, Math.min(16, e.size | 0));
    // distance from the opaque pixels (alpha > 50 %), grown one ring at a time; round = 8-neighbour on odd rings only (a circle-ish shape)
    let solid = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) solid[i] = px[i * 4 + 3] > 127 ? 1 : 0; const ring = new Uint8Array(w * h);
    for (let k = 1; k <= n; k++) { const next = solid.slice(), diag = !e.round || k % 2 === 1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (solid[i]) continue;
        const hit = (x > 0 && solid[i - 1]) || (x < w - 1 && solid[i + 1]) || (y > 0 && solid[i - w]) || (y < h - 1 && solid[i + w]) || (diag && ((x > 0 && y > 0 && solid[i - w - 1]) || (x < w - 1 && y > 0 && solid[i - w + 1]) || (x > 0 && y < h - 1 && solid[i + w - 1]) || (x < w - 1 && y < h - 1 && solid[i + w + 1])));
        if (hit) { next[i] = 1; ring[i] = 1; } }
      solid = next; }
    for (let i = 0; i < w * h; i++) if (ring[i]) { const o = i * 4, src = px[o + 3] / 255, k = a / 255; const out = src + k * (1 - src);   // the outline goes behind soft edges
      if (out > 0) { px[o] = (px[o] * src + r * k * (1 - src)) / out; px[o + 1] = (px[o + 1] * src + g * k * (1 - src)) / out; px[o + 2] = (px[o + 2] * src + b * k * (1 - src)) / out; } px[o + 3] = out * 255; }
    return px;
  },
  dither(px, w, h, e) {
    const m = bayer(+e.matrix || 4), n = m.length, L = Math.max(2, e.levels | 0) - 1, step = 255 / L, s = e.strength ?? 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; if (!px[o + 3]) continue; const d = (m[y % n][x % n] - 0.5) * step * s;
      for (let c = 0; c < 3; c++) px[o + c] = Math.round(Math.max(0, Math.min(255, px[o + c] + d)) / step) * step; }
    return px;
  },
  posterize(px, w, h, e) { const L = Math.max(2, e.levels | 0) - 1, step = 255 / L; for (let i = 0; i < w * h * 4; i += 4) { if (!px[i + 3]) continue; for (let c = 0; c < 3; c++) px[i + c] = Math.round(px[i + c] / step) * step; } return px; },
  palette(px, w, h, e) {
    const pal = paletteOf(e); if (!pal.length) return px; const m = bayer(4), cache = new Map(), amt = (e.dither || 0) * 48;
    const near = (r, g, b) => { const k = (r >> 2) << 12 | (g >> 2) << 6 | (b >> 2); let c = cache.get(k); if (c) return c; let best = 1e9; for (const p of pal) { const dr = r - p[0], dg = g - p[1], db = b - p[2], d = 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db; if (d < best) { best = d; c = p; } } cache.set(k, c); return c; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; if (!px[o + 3]) continue; const d = amt ? (m[y % 4][x % 4] - 0.5) * amt : 0;
      const p = near(Math.max(0, Math.min(255, px[o] + d)), Math.max(0, Math.min(255, px[o + 1] + d)), Math.max(0, Math.min(255, px[o + 2] + d))); px[o] = p[0]; px[o + 1] = p[1]; px[o + 2] = p[2]; }
    return px;
  },
  adjust(px, w, h, e) { const C = e.contrast ?? 1, B = (e.brightness ?? 0) * 255, S = e.saturation ?? 1;
    for (let i = 0; i < w * h * 4; i += 4) { if (!px[i + 3]) continue; let r = px[i], g = px[i + 1], b = px[i + 2]; const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = l + (r - l) * S; g = l + (g - l) * S; b = l + (b - l) * S; px[i] = (r - 128) * C + 128 + B; px[i + 1] = (g - 128) * C + 128 + B; px[i + 2] = (b - 128) * C + 128 + B; }
    return px; },
  alpha(px, w, h, e) { const c = (e.cutoff ?? 0.5) * 255; for (let i = 3; i < w * h * 4; i += 4) px[i] = px[i] >= c ? 255 : 0; return px; },
};
