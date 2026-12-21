// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk's texture registry, as Whisk's fx.js expects it (TEX, texOrDefault). Filled by ../wsk.js with
// Whisk's built-in kit textures (vendor/whisk) and the textures stored inside each .wsk file.
export const TEX = {};
export function texOrDefault(id) { return TEX[id] || TEX['stone_l'] || Object.values(TEX)[0]; }
