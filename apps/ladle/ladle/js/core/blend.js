// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Blending modes: the same sums (W3C Compositing, as in Photoshop) for the canvas, Godot's shaders and the pictures for Unreal. No DOM.
/** in Photoshop's order, null = a line in the menu. '' and 'normal' are the same */
export const MODES = ['normal', null, 'darken', 'multiply', 'color-burn', null, 'lighten', 'screen', 'color-dodge', 'add', null, 'overlay', 'soft-light', 'hard-light', null, 'difference', 'exclusion', null, 'hue', 'saturation', 'color', 'luminosity'];
/** mode → the canvas' name for it */
export const BLENDS = Object.fromEntries(MODES.filter(Boolean).map((m) => [m, m === 'normal' ? 'source-over' : m === 'add' ? 'lighter' : m]));
export const modeOf = (n) => (n.blend && n.blend !== 'normal' && Object.hasOwn(BLENDS, n.blend) ? n.blend : null);
/** the layer is mixed as one picture with everything inside it: groups, and layers with others inside. Add on a shape is only its own look */
export const asOne = (n) => { const m = modeOf(n); return !!m && (n.type === 'group' || n.type === 'use' || (m !== 'add' && n.children.length > 0)); };

const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], sat = (c) => Math.max(...c) - Math.min(...c);
const setLum = (c, l) => { const d = l - lum(c); let r = c.map((v) => v + d); const L = lum(r), n = Math.min(...r), x = Math.max(...r); if (n < 0) r = r.map((v) => L + (v - L) * L / Math.max(L - n, 1e-6)); if (x > 1) r = r.map((v) => L + (v - L) * (1 - L) / Math.max(x - L, 1e-6)); return r; };
const setSat = (c, s) => { const n = Math.min(...c), d = Math.max(...c) - n; return d > 0 ? c.map((v) => (v - n) * s / d) : [0, 0, 0]; };
const hard = (b, s) => (s <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s));
const ONE = {
  darken: Math.min, lighten: Math.max, multiply: (b, s) => b * s, screen: (b, s) => b + s - b * s, add: (b, s) => Math.min(1, b + s), overlay: (b, s) => hard(s, b), 'hard-light': hard, difference: (b, s) => Math.abs(b - s), exclusion: (b, s) => b + s - 2 * b * s,
  'color-dodge': (b, s) => (b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s))), 'color-burn': (b, s) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s)),
  'soft-light': (b, s) => (s <= 0.5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * ((b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)) - b)),
};
const ALL = { hue: (b, s) => setLum(setSat(s, sat(b)), lum(b)), saturation: (b, s) => setLum(setSat(b, sat(s)), lum(b)), color: (b, s) => setLum(s, lum(b)), luminosity: (b, s) => setLum(b, lum(s)) };
/** b = the colour behind, s = the layer's (0…1) → the mixed colour, both opaque */
export const mix = (m, b, s) => (ALL[m] ? ALL[m](b, s) : ONE[m] ? s.map((v, i) => ONE[m](b[i], v)) : s);
/** pixels of a layer → pixels that look the same with Normal, on top of what was behind (both RGBA, 0…255, same size) */
export function bake(m, S, B) { for (let i = 0; i < S.length; i += 4) { if (!S[i + 3] || !B[i + 3]) continue; const s = [S[i] / 255, S[i + 1] / 255, S[i + 2] / 255], r = mix(m, [B[i] / 255, B[i + 1] / 255, B[i + 2] / 255], s), a = B[i + 3] / 255; for (let k = 0; k < 3; k++) S[i + k] = Math.round(255 * (s[k] + (r[k] - s[k]) * a)); } return S; }

// ---------------------------------------------------------------- Godot
const LUM = 'float ladle_lum(vec3 c) {\n\treturn dot(c, vec3(0.3, 0.59, 0.11));\n}\n\nvec3 ladle_set_lum(vec3 c, float l) {\n\tc += l - ladle_lum(c);\n\tfloat m = ladle_lum(c);\n\tfloat n = min(c.r, min(c.g, c.b));\n\tfloat x = max(c.r, max(c.g, c.b));\n\tif (n < 0.0) c = m + (c - m) * m / max(m - n, 0.000001);\n\tif (x > 1.0) c = m + (c - m) * (1.0 - m) / max(x - m, 0.000001);\n\treturn c;\n}\n\n', SAT = 'float ladle_sat(vec3 c) {\n\treturn max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));\n}\n\nvec3 ladle_set_sat(vec3 c, float s) {\n\treturn (c - min(c.r, min(c.g, c.b))) * s / max(ladle_sat(c), 0.000001);\n}\n\n';
const each = (e) => `return vec3(${['r', 'g', 'b'].map((c) => `ladle_one(b.${c}, s.${c})`).join(', ')});|float ladle_one(float b, float s) {\n\t${e}\n}\n\n`, HARD = (b, s) => `return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, ${s}));`;
const GD = { darken: 'return min(b, s);', lighten: 'return max(b, s);', multiply: 'return b * s;', screen: 'return b + s - b * s;', add: 'return min(b + s, vec3(1.0));', difference: 'return abs(b - s);', exclusion: 'return b + s - 2.0 * b * s;', overlay: HARD('b', 'b'), 'hard-light': HARD('b', 's'),
  'color-dodge': each('return b <= 0.0 ? 0.0 : s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s));'), 'color-burn': each('return b >= 1.0 ? 1.0 : s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s);'), 'soft-light': each('float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);\n\treturn s <= 0.5 ? b - (1.0 - 2.0 * s) * b * (1.0 - b) : b + (2.0 * s - 1.0) * (d - b);'),
  hue: `return ladle_set_lum(ladle_set_sat(s, ladle_sat(b)), ladle_lum(b));|${LUM}${SAT}`, saturation: `return ladle_set_lum(ladle_set_sat(b, ladle_sat(s)), ladle_lum(b));|${LUM}${SAT}`, color: `return ladle_set_lum(s, ladle_lum(b));|${LUM}`, luminosity: `return ladle_set_lum(b, ladle_lum(s));|${LUM}` };
export const MARK = 'ladle_blend:';
/** what a canvas_item shader needs in front of its functions */
export const godotHead = (m) => { const [r, more = ''] = GD[m].split('|'); return `// ${MARK} ${m}\n// The colour is mixed with what is behind the layer. The BackBufferCopy in front of the node keeps what is behind up to date.\nuniform sampler2D ladle_behind : hint_screen_texture, repeat_disable, filter_nearest;\n\n${more}vec3 ladle_blend(vec3 b, vec3 s) {\n\t${r}\n}\n\n`; };
/** the last lines of its fragment() */
export const GODOT_END = '\tvec4 ladle_back = textureLod(ladle_behind, SCREEN_UV, 0.0);\n\tCOLOR.rgb = mix(COLOR.rgb, ladle_blend(min(ladle_back.rgb / max(ladle_back.a, 0.0001), vec3(1.0)), clamp(COLOR.rgb, vec3(0.0), vec3(1.0))), ladle_back.a);\n';
/** for a node that draws itself: picture, box, text */
export const godotShader = (m) => `// Written by Ladle (Kitchen Suite): blending like in Photoshop.\nshader_type canvas_item;\n\n${godotHead(m)}void fragment() {\n${GODOT_END}}\n`;
/** adds the mixing to a shader Ladle wrote for a layer */
export function godotAdd(code, m) { const clean = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (x) => ' '.repeat(x.length)), f = /\bvoid\s+fragment\s*\(\s*\)\s*\{/.exec(clean); if (!f) return code; let d = 1, i = f.index + f[0].length; for (; i < clean.length && d; i++) d += clean[i] === '{' ? 1 : clean[i] === '}' ? -1 : 0; const at = Math.max(...[/\bshader_type\s+\w+\s*;/, /\brender_mode\s+[^;]*;/].map((r) => { const q = r.exec(clean); return q ? q.index + q[0].length : 0; })); return `${code.slice(0, at)}\n\n${godotHead(m)}${code.slice(at, i - 1).replace(/^\n+/, '')}\n${GODOT_END}${code.slice(i - 1)}`; }
/** a shader file of a scene → its mode, when Ladle (or the same kind of file) made it */
export const godotMode = (code) => { const m = new RegExp(`${MARK} ([a-z-]+)`).exec(code || '')?.[1]; return m && GD[m] ? m : null; };
/** the shader without the mixing Ladle added */
export const godotStrip = (code) => { const m = godotMode(code); return m ? code.replace(/\r/g, '').replace(godotHead(m), '').replace(GODOT_END, '') : code; };
