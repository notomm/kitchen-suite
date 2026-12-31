// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// What a new Scatter3D starts with (apart, so that doc.js can load it before everything else).
export const SCATTER_DEFAULTS = { surfaces: [], items: [{ src: 'lib:low_grass', weight: 1, scale: 1 }], fill: true, strokes: [], density: 4, seed: 1, spacing: 0, scale_min: 0.8, scale_max: 1.25, turn: 360, tilt: 4, align: 0.4, sink: 0,
  slope: 45, height_limit: false, height_min: 0, height_max: 10, patches: 0, patch_size: 3, clear: false, color_random: 0.2, wind: 1, collision: false };
export const defaultScatterProps = (o = {}) => ({ ...JSON.parse(JSON.stringify(SCATTER_DEFAULTS)), ...o });
