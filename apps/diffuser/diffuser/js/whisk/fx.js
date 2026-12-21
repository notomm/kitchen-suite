// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Whisk (app/js/fx.js): Whisk shader presets, node graphs and the gdshader -> WebGL translator.
// Diffuser uses it for Whisk kits and for its own .gdshader materials, so both programs preview shaders the same way.
// Whisk - shader materials (Godot .gdshader) for parts: presets (scroll / spritesheet / glow flow / hologram / pulse / flicker / colour cycle),
// hand-written gdshader code and visual node graphs. The viewport previews them live by translating gdshader to WebGL GLSL.
// A shader record lives in collection.shaders:
//   { id, name, kind: 'preset'|'code'|'nodes', preset, params:{}, code, graph:{nodes,links}, bind:{ uniformName: texRef }, unlit, source:{site,url,author,license} }
// texRef: '@part' = the part's own texture, '@part_emis' = its glow (emission) map, or a texture id from the library.
import * as THREE from 'three';
import { TEX, texOrDefault } from './textures.js';

export const FX = { lib: [], time: { value: 0 }, paused: false, t0: performance.now(), listeners: new Set(), lang: 'godot' };
// 2.0: the engine you work for (Preferences › Shaders). The graph is the same; the node editor speaks that engine's words.
export const ENGINES = { godot: 'Godot', blender: 'Blender', unreal: 'Unreal Engine' };
export const ENGINE_MAT = { godot: 'Godot .gdshader', blender: 'Blender PBR (Principled BSDF)', unreal: 'Unreal material' };
const NODE_ALIAS = {
  blender: { output: ['Material Output', { albedo: 'Base Color', alpha: 'Alpha', emission: 'Emission' }], uv: ['Texture Coordinate (UV)', { uv: 'UV' }], time: ['Scene Time (seconds)', { time: 'Seconds' }], color_in: ['Color Attribute (face shading)', { rgb: 'Color' }],
    worldpos: ['Geometry › Position', { pos: 'Position' }], normal: ['Geometry › Normal', { n: 'Normal' }], view: ['Geometry › Incoming', { view: 'Incoming' }], float: ['Value', { x: 'Value' }], vec2c: ['Combine XY'], colorc: ['RGB', { rgb: 'Color' }],
    fparam: ['Value (exposed)', { x: 'Value' }], cparam: ['RGB (exposed)', { rgb: 'Color' }], texture: ['Image Texture', { uv: 'Vector', rgb: 'Color', alpha: 'Alpha' }], panner: ['Mapping (scroll over time)', { uv: 'Vector', speed: 'Speed' }],
    tiling: ['Mapping', { uv: 'Vector', tiling: 'Scale', offset: 'Location' }], add: ['Vector Math › Add'], sub: ['Vector Math › Subtract'], mul: ['Vector Math › Multiply'], mulf: ['Math › Multiply'], mix: ['Mix Color', { t: 'Factor', a: 'A', b: 'B', out: 'Result' }],
    sin: ['Math › Sine (0-1 wave)'], fract: ['Math › Fraction'], step: ['Math › Greater Than', { edge: 'Threshold', x: 'Value' }], smooth: ['Map Range (Smooth Step)'], oneminus: ['Invert'], posterize: ['Math › Snap (pixel steps)'], maxc: ['RGB to BW (max)'], split: ['Separate XYZ'], join: ['Combine XYZ'] },
  unreal: { output: ['Material Result', { albedo: 'Base Color', alpha: 'Opacity Mask', emission: 'Emissive Color' }], uv: ['TexCoord'], time: ['Time'], color_in: ['VertexColor'], worldpos: ['AbsoluteWorldPosition'], normal: ['VertexNormalWS'], view: ['CameraVector'],
    float: ['Constant'], vec2c: ['Constant2Vector'], colorc: ['Constant3Vector'], fparam: ['ScalarParameter'], cparam: ['VectorParameter'], texture: ['TextureSample', { uv: 'UVs', rgb: 'RGB', alpha: 'A' }], panner: ['Panner', { uv: 'Coordinate', speed: 'Speed' }],
    tiling: ['TexCoord tiling (Multiply + Add)'], add: ['Add'], sub: ['Subtract'], mul: ['Multiply'], mulf: ['Multiply (scalar)'], mix: ['LinearInterpolate (Lerp)', { t: 'Alpha' }], sin: ['Sine (0-1)'], fract: ['Frac'], step: ['Step'], smooth: ['SmoothStep'],
    oneminus: ['OneMinus'], posterize: ['Floor (posterize)'], maxc: ['ComponentMax (brightness)'], split: ['BreakOutFloat3Components'], join: ['MakeFloat3'] } };
export const nodeLabel = (type) => (NODE_ALIAS[FX.lang]?.[type]?.[0]) || NODE_TYPES[type]?.name || type;
export const portLabel = (type, k) => (NODE_ALIAS[FX.lang]?.[type]?.[1]?.[k]) || k;
// what an export to another engine does with a shader: 'native' (same engine), 'convert' (rebuilt as that engine's nodes, may differ), 'bake' (can't convert: baked to a texture)
export function exportFate(sh, target) { if (!sh) return null; const t = target === 'gltf' || target === 'fbx' || target === 'blend' || target === 'obj' ? 'blender' : target; if (t === 'godot') return 'native'; return convertible(sh, t === 'unreal' ? 'unreal' : 'blender') ? 'convert' : 'bake'; }
export const setShaderLibrary = (list, texFx) => { FX.lib = list || []; if (texFx) FX.texFx = texFx; };
export const shaderById = (id) => (id && id !== 'none' && FX.lib.find(s => s.id === id)) || null;
// the shader a part really uses (like a Godot material slot): its own shader, else the one its texture brings (collection.texFx), 'none' = plain texture
FX.texFx = {};
// the Top-faces texture can have its own shader (texture default), e.g. a conveyor belt on top of a steel ramp
export function capShader(part) { if (!part || !part.cap || !part.mat || part.shape === 'mesh') return null; const own = part.mat.shader; if (own === 'none') return null; if (own) return shaderById(own); return shaderById(FX.texFx[part.cap]); }
export const capPart = (part) => ({ ...part, mat: { ...part.mat, tex: part.cap } });
export function effectiveShader(part) { if (!part || !part.mat || part.shape === 'mesh') return null; const own = part.mat.shader; if (own === 'none') return null; if (own) return shaderById(own); return shaderById(FX.texFx[part.mat.tex]); }
export const onFx = (f) => FX.listeners.add(f); export const fxChanged = (what) => FX.listeners.forEach(f => f(what));
export function tickTime() { if (!FX.paused) FX.time.value = ((performance.now() - FX.t0) / 1000) % 3600; return FX.time.value; }

// ---------------------------------------------------------------- presets ----------------------------------------------------------------
const P = (k, label, type, def, extra = {}) => ({ k, label, type, def, ...extra });
const f1 = (x) => { const s = (+x).toString(); return /[.eE]/.test(s) ? s : s + '.0'; };
const v3 = (h) => { const c = new THREE.Color(h); return `vec3(${f1(+c.r.toFixed(4))}, ${f1(+c.g.toFixed(4))}, ${f1(+c.b.toFixed(4))})`; };
const v4 = (h, a = 1) => { const c = new THREE.Color(h); return `vec4(${f1(+c.r.toFixed(4))}, ${f1(+c.g.toFixed(4))}, ${f1(+c.b.toFixed(4))}, ${f1(a)})`; };
const DIRS = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }; // sample offset: UV.y grows downwards (Godot), so +y offset moves the picture up
const HEAD = (o, extra = '') => `shader_type spatial;\nrender_mode ${o.unlit ? 'unshaded, ' : ''}cull_back${extra};\n// made with Whisk${o.name ? ' - ' + o.name : ''}\n`;
const SHADE = `\n\t// COLOR = the face shading Whisk bakes into vertex colours (top bright, sides darker)\n`;

export const PRESETS = {
  scroll: { name: 'Scroll (conveyor belt)', icon: '⇡', desc: 'Slides the texture in one direction on a loop: conveyor belts, flowing water, moving screens. Moves in whole pixels so the pixel art stays crisp.',
    params: [P('dir', 'Direction', 'select', 'up', { options: [['up', 'Up / forward'], ['down', 'Down / back'], ['left', 'Left'], ['right', 'Right']] }), P('speed', 'Speed (tiles / s)', 'float', 0.5, { min: 0, max: 4, step: 0.05 }),
      P('pixel', 'Move in whole pixels', 'bool', true), P('glow', 'Glow strength', 'float', 1, { min: 0, max: 4, step: 0.1 })],
    bind: { albedo_tex: '@part', emission_tex: '@part_emis' },
    code: (p, o) => { const d = DIRS[p.dir] || DIRS.up; return `${HEAD(o)}
uniform sampler2D albedo_tex : source_color, filter_nearest, repeat_enable;
uniform sampler2D emission_tex : source_color, filter_nearest, repeat_enable, hint_default_black;
uniform vec2 direction = vec2(${f1(d[0])}, ${f1(d[1])});
uniform float speed : hint_range(0.0, 4.0) = ${f1(p.speed)};      // texture repeats per second
uniform bool pixel_steps = ${p.pixel ? 'true' : 'false'};             // move one texture pixel at a time
uniform float glow_strength : hint_range(0.0, 4.0) = ${f1(p.glow)};

void fragment() {
	vec2 size = vec2(textureSize(albedo_tex, 0));
	vec2 off = direction * speed * TIME;
	if (pixel_steps) { off = floor(off * size) / size; }
	vec2 uv = UV + off;
	vec3 glow = texture(emission_tex, uv).rgb * glow_strength;${SHADE}	ALBEDO = texture(albedo_tex, uv).rgb * COLOR.rgb${o.unlit ? ' + glow * max(glow_strength - 1.0, 0.0)' : ''};
	EMISSION = glow;
}
`; } },
  spritesheet: { name: 'Spritesheet animation', icon: '▦', desc: 'Plays an animated texture from a spritesheet (frames in a grid). Each face shows one cell of the sheet, cycling through the frames.',
    params: [P('cols', 'Columns', 'int', 4, { min: 1, max: 32, step: 1 }), P('rows', 'Rows', 'int', 1, { min: 1, max: 32, step: 1 }), P('frames', 'Frames (0 = all)', 'int', 0, { min: 0, max: 256, step: 1 }),
      P('fps', 'Frames per second', 'float', 8, { min: 0.5, max: 60, step: 0.5 }), P('pingpong', 'Ping-pong', 'bool', false), P('glow', 'Glow (emission)', 'float', 0, { min: 0, max: 4, step: 0.1 })],
    bind: { sheet: '@part' },
    code: (p, o) => `${HEAD(o)}
uniform sampler2D sheet : source_color, filter_nearest, repeat_enable;
uniform int columns = ${p.cols | 0};
uniform int rows = ${p.rows | 0};
uniform int frames = ${p.frames | 0};             // 0 = columns x rows
uniform float fps : hint_range(0.5, 60.0) = ${f1(p.fps)};
uniform bool pingpong = ${p.pingpong ? 'true' : 'false'};
uniform float glow : hint_range(0.0, 4.0) = ${f1(p.glow)};

void fragment() {
	int count = frames > 0 ? frames : columns * rows;
	int f = int(floor(TIME * fps));
	if (pingpong && count > 1) { int c2 = count * 2 - 2; f = f % c2; if (f >= count) { f = c2 - f; } } else { f = f % max(count, 1); }
	vec2 cell = vec2(1.0 / float(columns), 1.0 / float(rows));
	vec2 uv = (fract(UV) + vec2(float(f % columns), float(f / columns))) * cell;
	vec4 c = texture(sheet, uv);${SHADE}	ALBEDO = c.rgb * COLOR.rgb${o.unlit ? ' * (1.0 + glow)' : ''};
	EMISSION = c.rgb * glow;
}
` },
  glowflow: { name: 'Glow flow (holo cracks)', icon: '≋', desc: 'The glowing parts of the texture (its glow map, or a mask) light up in waves that travel across the object, with a little flicker. Made for sci-fi panels, holo cracks and circuits.',
    params: [P('color', 'Glow colour', 'color', '#40f0ff'), P('base', 'Resting glow', 'float', 0.55, { min: 0, max: 2, step: 0.05 }), P('wave', 'Wave brightness', 'float', 1.4, { min: 0, max: 4, step: 0.05 }),
      P('speed', 'Wave speed (m / s)', 'float', 1.2, { min: -6, max: 6, step: 0.1 }), P('spacing', 'Wave spacing (m)', 'float', 3, { min: 0.25, max: 12, step: 0.25 }), P('width', 'Wave width (m)', 'float', 0.6, { min: 0.05, max: 4, step: 0.05 }),
      P('dir', 'Wave direction', 'select', 'up', { options: [['up', 'Upwards'], ['down', 'Downwards'], ['x', 'Along X'], ['z', 'Along Z'], ['diag', 'Diagonal']] }),
      P('steps', 'Brightness steps (0 = smooth)', 'int', 3, { min: 0, max: 8, step: 1 }), P('flicker', 'Flicker', 'float', 0.1, { min: 0, max: 1, step: 0.01 }), P('tint', 'Tint the glow pixels', 'bool', true)],
    bind: { albedo_tex: '@part', mask_tex: '@part_emis' },
    code: (p, o) => { const dv = { up: [0, 1, 0], down: [0, -1, 0], x: [1, 0, 0], z: [0, 0, 1], diag: [0.5, 1, 0.3] }[p.dir] || [0, 1, 0]; return `${HEAD(o)}
uniform sampler2D albedo_tex : source_color, filter_nearest, repeat_enable;
uniform sampler2D mask_tex : filter_nearest, repeat_enable, hint_default_black;  // where it glows (bright = glow)
uniform vec4 glow_color : source_color = ${v4(p.color)};
uniform float resting_glow : hint_range(0.0, 2.0) = ${f1(p.base)};
uniform float wave_glow : hint_range(0.0, 4.0) = ${f1(p.wave)};
uniform float wave_speed = ${f1(p.speed)};          // metres per second
uniform float wave_spacing = ${f1(p.spacing)};      // metres between waves
uniform float wave_width = ${f1(p.width)};          // metres
uniform vec3 wave_direction = vec3(${dv.map(f1).join(', ')});
uniform int steps = ${p.steps | 0};                 // pixel-art brightness bands (0 = smooth)
uniform float flicker : hint_range(0.0, 1.0) = ${f1(p.flicker)};
uniform bool tint_glow = ${p.tint ? 'true' : 'false'};
uniform float pixel_size = 0.0625;                  // 1 px = 6.25 cm: the waves move in whole pixels

varying vec3 world_pos;

void vertex() {
	world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

float whisk_hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

void fragment() {
	vec3 p = floor(world_pos / pixel_size) * pixel_size;
	float d = dot(p, normalize(wave_direction)) - TIME * wave_speed;
	float k = abs(fract(d / wave_spacing) - 0.5) * wave_spacing;   // distance to the nearest wave front
	float w = 1.0 - smoothstep(0.0, wave_width, k);
	if (steps > 0) { w = floor(w * float(steps) + 0.5) / float(steps); }
	vec4 m4 = texture(mask_tex, UV);
	float m = max(m4.r, max(m4.g, m4.b));
	float fl = 1.0 - flicker * whisk_hash(floor(TIME * 14.0));
	float b = (resting_glow + wave_glow * w) * fl;
	vec3 base = texture(albedo_tex, UV).rgb;
	vec3 lit = (tint_glow ? glow_color.rgb : base) * b;${SHADE}	ALBEDO = ${o.unlit ? 'mix(base * COLOR.rgb, lit, m)' : 'base * COLOR.rgb * (1.0 - m)'};
	EMISSION = lit * m;
}
`; } },
  hologram: { name: 'Hologram projection', icon: '◍', desc: 'See-through glowing hologram with moving scan lines, a bright rim and a little jitter. Great on bull / logo projections.',
    params: [P('color', 'Colour', 'color', '#3ee8ff'), P('opacity', 'Opacity', 'float', 0.6, { min: 0, max: 1, step: 0.01 }), P('lines', 'Scan lines per metre', 'float', 8, { min: 0, max: 32, step: 0.5 }),
      P('speed', 'Scan speed', 'float', 0.6, { min: -4, max: 4, step: 0.05 }), P('rim', 'Rim glow', 'float', 1.2, { min: 0, max: 4, step: 0.05 }), P('jitter', 'Jitter', 'float', 0.15, { min: 0, max: 1, step: 0.01 }), P('texmix', 'Use the texture', 'float', 0.7, { min: 0, max: 1, step: 0.05 })],
    bind: { albedo_tex: '@part' },
    code: (p, o) => `shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled;
// made with Whisk${o.name ? ' - ' + o.name : ''}
uniform sampler2D albedo_tex : source_color, filter_nearest, repeat_enable;
uniform vec4 holo_color : source_color = ${v4(p.color)};
uniform float opacity : hint_range(0.0, 1.0) = ${f1(p.opacity)};
uniform float lines_per_metre = ${f1(p.lines)};
uniform float scan_speed = ${f1(p.speed)};
uniform float rim_glow : hint_range(0.0, 4.0) = ${f1(p.rim)};
uniform float jitter : hint_range(0.0, 1.0) = ${f1(p.jitter)};
uniform float texture_mix : hint_range(0.0, 1.0) = ${f1(p.texmix)};

varying vec3 world_pos;

float whisk_hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

void vertex() {
	world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float j = step(0.92, whisk_hash(floor(TIME * 10.0))) * jitter * 0.08;
	VERTEX.x += j * sin(world_pos.y * 40.0 + TIME * 30.0);
}

void fragment() {
	float line = lines_per_metre > 0.0 ? step(0.5, fract(world_pos.y * lines_per_metre - TIME * scan_speed)) : 1.0;
	float rim = pow(1.0 - clamp(abs(dot(NORMAL, VIEW)), 0.0, 1.0), 2.0) * rim_glow;
	vec3 tex = texture(albedo_tex, UV).rgb;
	vec3 c = mix(holo_color.rgb, tex * holo_color.rgb * 1.6, texture_mix);
	float fl = 0.85 + 0.15 * whisk_hash(floor(TIME * 20.0));
	ALBEDO = (c * (0.55 + 0.45 * line) + holo_color.rgb * rim) * opacity * fl;
}
` },
  holosign: { name: 'Hologram sign', icon: '▤', desc: 'Neon signs and billboards as holograms: moving scan lines, a cyan holo tint, flicker and now and then a glitch that shifts a band of pixels. Stays solid (no see-through), pixel-perfect.',
    params: [P('tint', 'Holo tint', 'color', '#8cf2ff'), P('tintAmt', 'Tint amount', 'float', 0.35, { min: 0, max: 1, step: 0.05 }), P('lines', 'Scan lines per metre', 'float', 8, { min: 0, max: 32, step: 0.5 }),
      P('speed', 'Scan speed', 'float', 0.6, { min: -4, max: 4, step: 0.05 }), P('dim', 'Scan line darkness', 'float', 0.35, { min: 0, max: 1, step: 0.05 }), P('glow', 'Brightness', 'float', 1.25, { min: 0.5, max: 3, step: 0.05 }),
      P('flicker', 'Flicker', 'float', 0.12, { min: 0, max: 1, step: 0.01 }), P('glitch', 'Glitches', 'float', 0.5, { min: 0, max: 1, step: 0.05 }), P('whole', 'Whole texture (not only glow pixels)', 'bool', true)],
    bind: { albedo_tex: '@part', emission_tex: '@part_emis' },
    code: (p, o) => `${HEAD(o)}
uniform sampler2D albedo_tex : source_color, filter_nearest, repeat_enable;
uniform sampler2D emission_tex : source_color, filter_nearest, repeat_enable, hint_default_black;
uniform vec4 holo_tint : source_color = ${v4(p.tint)};
uniform float tint_amount : hint_range(0.0, 1.0) = ${f1(p.tintAmt)};
uniform float lines_per_metre = ${f1(p.lines)};
uniform float scan_speed = ${f1(p.speed)};
uniform float scan_darkness : hint_range(0.0, 1.0) = ${f1(p.dim)};
uniform float brightness = ${f1(p.glow)};
uniform float flicker : hint_range(0.0, 1.0) = ${f1(p.flicker)};
uniform float glitches : hint_range(0.0, 1.0) = ${f1(p.glitch)};
uniform bool whole_texture = ${p.whole ? 'true' : 'false'};
uniform float pixel_size = 0.0625;

varying vec3 world_pos;

void vertex() {
	world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

float whisk_hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

void fragment() {
	vec2 size = vec2(textureSize(albedo_tex, 0));
	float gt = floor(TIME * 9.0);
	float row = floor(UV.y * size.y / 2.0);
	float on = step(1.0 - glitches * 0.25, whisk_hash(gt)) * step(0.75, whisk_hash(row * 3.17 + gt));
	vec2 uv = UV + vec2(floor((whisk_hash(row + gt * 1.7) - 0.5) * 6.0) / size.x * on, 0.0);
	vec3 base = texture(albedo_tex, uv).rgb;
	vec3 e = texture(emission_tex, uv).rgb;
	float m = whole_texture ? 1.0 : (max(e.r, max(e.g, e.b)) > 0.02 ? 1.0 : 0.0);
	vec3 p = floor(world_pos / pixel_size) * pixel_size;
	float line = lines_per_metre > 0.0 ? step(0.5, fract(p.y * lines_per_metre - TIME * scan_speed)) : 1.0;
	float fl = 1.0 - flicker * whisk_hash(floor(TIME * 15.0));
	vec3 holo = mix(base, base * holo_tint.rgb * 1.5, tint_amount) * (1.0 - scan_darkness * (1.0 - line)) * fl * brightness;${SHADE}	ALBEDO = mix(base * COLOR.rgb, ${o.unlit ? 'holo' : 'holo * 0.4'}, m);
	EMISSION = ${o.unlit ? 'vec3(0.0)' : 'holo * m * 0.8'};
}
` },
  pulse: { name: 'Pulse (breathing glow)', icon: '◉', desc: 'The glowing pixels fade in and out slowly, like a breathing neon light or a standby LED.',
    params: [P('period', 'Period (s)', 'float', 2, { min: 0.1, max: 10, step: 0.1 }), P('min', 'Dimmest', 'float', 0.35, { min: 0, max: 2, step: 0.05 }), P('max', 'Brightest', 'float', 1.4, { min: 0, max: 4, step: 0.05 }), P('steps', 'Brightness steps (0 = smooth)', 'int', 4, { min: 0, max: 8, step: 1 })],
    bind: { albedo_tex: '@part', emission_tex: '@part_emis' },
    code: (p, o) => `${HEAD(o)}
uniform sampler2D albedo_tex : source_color, filter_nearest, repeat_enable;
uniform sampler2D emission_tex : source_color, filter_nearest, repeat_enable, hint_default_black;
uniform float period = ${f1(p.period)};
uniform float dimmest = ${f1(p.min)};
uniform float brightest = ${f1(p.max)};
uniform int steps = ${p.steps | 0};

void fragment() {
	float s = 0.5 + 0.5 * sin(TIME * 6.2831853 / period);
	if (steps > 0) { s = floor(s * float(steps) + 0.5) / float(steps); }
	float b = mix(dimmest, brightest, s);
	vec3 e = texture(emission_tex, UV).rgb;
	float m = max(e.r, max(e.g, e.b)) > 0.02 ? 1.0 : 0.0;
	vec3 base = texture(albedo_tex, UV).rgb;${SHADE}	ALBEDO = ${o.unlit ? 'mix(base * COLOR.rgb, e * b, m)' : 'base * COLOR.rgb * (1.0 - m)'};
	EMISSION = e * b * m;
}
` },
  flicker: { name: 'Neon flicker', icon: '⚡', desc: 'Glowing pixels mostly stay on but stutter off now and then, like an old neon sign.',
    params: [P('rate', 'Flickers per second', 'float', 9, { min: 1, max: 30, step: 0.5 }), P('chance', 'How often it fails', 'float', 0.12, { min: 0, max: 1, step: 0.01 }), P('off', 'Brightness when off', 'float', 0.15, { min: 0, max: 1, step: 0.05 })],
    bind: { albedo_tex: '@part', emission_tex: '@part_emis' },
    code: (p, o) => `${HEAD(o)}
uniform sampler2D albedo_tex : source_color, filter_nearest, repeat_enable;
uniform sampler2D emission_tex : source_color, filter_nearest, repeat_enable, hint_default_black;
uniform float rate = ${f1(p.rate)};
uniform float fail_chance : hint_range(0.0, 1.0) = ${f1(p.chance)};
uniform float off_brightness : hint_range(0.0, 1.0) = ${f1(p.off)};

float whisk_hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

void fragment() {
	float on = step(fail_chance, whisk_hash(floor(TIME * rate)));
	float b = mix(off_brightness, 1.0, on);
	vec3 e = texture(emission_tex, UV).rgb;
	float m = max(e.r, max(e.g, e.b)) > 0.02 ? 1.0 : 0.0;
	vec3 base = texture(albedo_tex, UV).rgb;${SHADE}	ALBEDO = ${o.unlit ? 'mix(base * COLOR.rgb, base * b, m)' : 'base * COLOR.rgb * mix(1.0, b, m)'};
	EMISSION = e * b * m;
}
` },
  huecycle: { name: 'Colour cycle', icon: '🌈', desc: 'Slowly cycles the hue of the glowing pixels (or the whole texture): arcade signs, RGB lights.',
    params: [P('period', 'Period (s)', 'float', 6, { min: 0.5, max: 30, step: 0.5 }), P('whole', 'Whole texture (not only glow)', 'bool', false), P('steps', 'Colour steps (0 = smooth)', 'int', 12, { min: 0, max: 64, step: 1 })],
    bind: { albedo_tex: '@part', emission_tex: '@part_emis' },
    code: (p, o) => `${HEAD(o)}
uniform sampler2D albedo_tex : source_color, filter_nearest, repeat_enable;
uniform sampler2D emission_tex : source_color, filter_nearest, repeat_enable, hint_default_black;
uniform float period = ${f1(p.period)};
uniform bool whole_texture = ${p.whole ? 'true' : 'false'};
uniform int steps = ${p.steps | 0};

vec3 whisk_hue(vec3 c, float h) {
	vec3 k = vec3(0.57735);
	float ca = cos(h * 6.2831853);
	return c * ca + cross(k, c) * sin(h * 6.2831853) + k * dot(k, c) * (1.0 - ca);
}

void fragment() {
	float h = fract(TIME / period);
	if (steps > 0) { h = floor(h * float(steps)) / float(steps); }
	vec3 e = texture(emission_tex, UV).rgb;
	float m = whole_texture ? 1.0 : (max(e.r, max(e.g, e.b)) > 0.02 ? 1.0 : 0.0);
	vec3 base = texture(albedo_tex, UV).rgb;
	vec3 c = mix(base, clamp(whisk_hue(base, h), 0.0, 1.0), m);${SHADE}	ALBEDO = c * COLOR.rgb;
	EMISSION = whisk_hue(e, h) * (whole_texture ? 0.0 : 1.0);
}
` },
};
export const presetDefaults = (id) => Object.fromEntries(PRESETS[id].params.map(p => [p.k, p.def]));
export function newShader(kind, preset = 'scroll', extra = {}) {
  const id = 'sh_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  if (kind === 'preset') return { id, name: PRESETS[preset].name, kind, preset, params: presetDefaults(preset), bind: { ...PRESETS[preset].bind }, ...extra };
  if (kind === 'nodes') return { id, name: 'Node shader', kind, graph: defaultGraph(), bind: {}, ...extra };
  return { id, name: 'Code shader', kind: 'code', code: CODE_TEMPLATE, bind: {}, ...extra };
}
export const CODE_TEMPLATE = `shader_type spatial;
render_mode unshaded;

// The part's texture is bound to the first sampler2D (change it in "Textures" on the right).
uniform sampler2D albedo_tex : source_color, filter_nearest, repeat_enable;
uniform vec4 tint : source_color = vec4(1.0, 1.0, 1.0, 1.0);
uniform float speed = 1.0;

void fragment() {
	vec3 c = texture(albedo_tex, UV).rgb * tint.rgb;
	// COLOR holds Whisk's face shading (top bright, sides darker)
	ALBEDO = c * COLOR.rgb * (0.8 + 0.2 * sin(TIME * speed));
}
`;

// gdshader text of a shader record. o = { unlit } (export setting)
export function shaderCode(sh, o = {}) {
  if (!sh) return '';
  const unlit = o.unlit !== undefined ? o.unlit : sh.unlit !== false;
  if (sh.kind === 'preset') { const pr = PRESETS[sh.preset]; return pr ? pr.code({ ...presetDefaults(sh.preset), ...sh.params }, { unlit, name: sh.name }) : ''; }
  if (sh.kind === 'nodes') return compileGraph(sh.graph, { unlit, name: sh.name });
  return sh.code || '';
}

// ---------------------------------------------------------------- gdshader parsing ----------------------------------------------------------------
// find `void name(...) { ... }` with brace matching; returns {start, bodyStart, end} or null
export function findFunction(code, name) {
  const re = new RegExp('\\bvoid\\s+' + name + '\\s*\\(\\s*\\)\\s*\\{', 'g'); const m = re.exec(code); if (!m) return null;
  let depth = 0, i = m.index + m[0].length - 1;
  for (; i < code.length; i++) { const c = code[i]; if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) return { start: m.index, bodyStart: m.index + m[0].length, end: i + 1 }; } }
  return null;
}
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
// -> { type: 'spatial', modes: Set, uniforms: [{ name, type, array, hints: [], def, defText, line }], varyings }
export function parseGdshader(code) {
  const clean = stripComments(code); const out = { type: 'spatial', modes: new Set(), uniforms: [] };
  const st = /\bshader_type\s+(\w+)\s*;/.exec(clean); if (st) out.type = st[1];
  const rm = /\brender_mode\s+([^;]+);/.exec(clean); if (rm) rm[1].split(',').map(s => s.trim()).filter(Boolean).forEach(m => out.modes.add(m));
  const re = /(?:^|[;{}\s])((?:global\s+|instance\s+)?uniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*(\[[^\]]*\])?\s*(?::\s*([^=;]+?))?\s*(?:=\s*([^;]+))?;)/g; let m;
  while ((m = re.exec(clean))) { const hints = m[5] ? splitTop(m[5]).map(s => s.trim()).filter(Boolean) : []; const idx = m.index + m[0].indexOf(m[1]);
    out.uniforms.push({ name: m[3], type: m[2], array: !!m[4], hints, defText: m[6] ? m[6].trim() : null, def: m[6] ? evalConst(m[2], m[6].trim()) : null, line: clean.slice(0, idx).split('\n').length, index: idx, length: m[1].length }); }
  return out;
}
function splitTop(s) { const out = []; let d = 0, cur = ''; for (const c of s) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && d === 0) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
// evaluate a uniform default: numbers, booleans, vecN(...), ivecN, -x
export function evalConst(type, t) {
  t = t.trim(); if (t === 'true' || t === 'false') return t === 'true';
  const num = (x) => { x = x.trim().replace(/[fu]$/i, ''); const v = Number(x); return isNaN(v) ? 0 : v; };
  const vm = /^[iu]?vec([234])\s*\(([\s\S]*)\)$/.exec(t); const cm = /^(?:vec|color)\s*\(/.test(t);
  if (vm) { const n = +vm[1]; let a = splitTop(vm[2]).map(num); if (a.length === 1) a = Array(n).fill(a[0]); while (a.length < n) a.push(n === 4 && a.length === 3 ? 1 : 0); return a.slice(0, n); }
  if (/^(float|int|uint)$/.test(type)) return num(t);
  if (cm) return null;
  const n = Number(t); return isNaN(n) ? null : n;
}
const UNIFORM_SAMPLERS = /^(sampler2D|isampler2D|usampler2D|sampler2DArray|sampler3D|samplerCube|samplerCubeArray|samplerExternalOES)$/;
// the uniforms the user can bind textures to
export const textureUniforms = (code) => parseGdshader(code).uniforms.filter(u => /^sampler2D$/.test(u.type) && !u.hints.some(h => /hint_(screen|depth|normal_roughness)_texture/.test(h)));
// default binding guesses for a code shader: first colour sampler = the part's texture, *emis* / *mask* / *glow* = its glow map
export function guessBindings(code, bind = {}) { const out = { ...bind }; const tus = textureUniforms(code); let first = true;
  for (const u of tus) { if (out[u.name]) { first = false; continue; } if (/emis|mask|glow|light/i.test(u.name)) out[u.name] = '@part_emis'; else if (first) { out[u.name] = '@part'; first = false; } }
  return out; }

// ---------------------------------------------------------------- gdshader -> WebGL2 GLSL (viewport preview) ----------------------------------------------------------------
export const FRAG_OUT = ['vec3 ALBEDO', 'float ALPHA', 'vec3 EMISSION', 'float METALLIC', 'float ROUGHNESS', 'float SPECULAR', 'vec3 NORMAL_MAP', 'float NORMAL_MAP_DEPTH', 'float RIM', 'float RIM_TINT', 'float CLEARCOAT', 'float CLEARCOAT_ROUGHNESS', 'float CLEARCOAT_GLOSS',
  'float ANISOTROPY', 'vec2 ANISOTROPY_FLOW', 'float SSS_STRENGTH', 'float SSS_TRANSMITTANCE_DEPTH', 'float SSS_TRANSMITTANCE_BOOST', 'vec4 SSS_TRANSMITTANCE_COLOR', 'vec3 BACKLIGHT', 'float AO', 'float AO_LIGHT_AFFECT', 'float ALPHA_SCISSOR_THRESHOLD', 'float ALPHA_HASH_SCALE',
  'float ALPHA_ANTIALIASING_EDGE', 'vec2 ALPHA_TEXTURE_COORDINATE', 'float DEPTH', 'vec3 TANGENT', 'vec3 BINORMAL', 'vec3 LIGHT_VERTEX', 'float FOG', 'float RADIANCE', 'float IRRADIANCE', 'vec3 BENT_NORMAL_MAP'];
export const COMMON_HDR = `#define PI 3.141592653589793
#define TAU 6.283185307179586
#define E 2.718281828459045
uniform float TIME;
uniform vec2 _gdRes;
mat4 MODEL_MATRIX; mat4 VIEW_MATRIX; mat4 INV_VIEW_MATRIX; mat4 PROJECTION_MATRIX; mat4 INV_PROJECTION_MATRIX; mat4 MODELVIEW_MATRIX; mat3 MODEL_NORMAL_MATRIX; mat3 MODELVIEW_NORMAL_MATRIX;
vec3 CAMERA_POSITION_WORLD; vec3 CAMERA_DIRECTION_WORLD; vec3 NODE_POSITION_WORLD; vec3 NODE_POSITION_VIEW; vec2 VIEWPORT_SIZE; int INSTANCE_ID; vec4 INSTANCE_CUSTOM; float EXPOSURE; uint CAMERA_VISIBLE_LAYERS; bool OUTPUT_IS_SRGB; int VIEW_INDEX; int VIEW_MONO_LEFT; int VIEW_RIGHT; vec3 EYE_OFFSET;
`;
const SET_MATS = `MODEL_MATRIX = modelMatrix; VIEW_MATRIX = viewMatrix; INV_VIEW_MATRIX = inverse(viewMatrix); PROJECTION_MATRIX = projectionMatrix; INV_PROJECTION_MATRIX = inverse(projectionMatrix); MODELVIEW_MATRIX = modelViewMatrix;
  MODEL_NORMAL_MATRIX = mat3(transpose(inverse(modelMatrix))); MODELVIEW_NORMAL_MATRIX = normalMatrix; CAMERA_POSITION_WORLD = cameraPosition; CAMERA_DIRECTION_WORLD = -normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
  NODE_POSITION_WORLD = modelMatrix[3].xyz; NODE_POSITION_VIEW = (viewMatrix * vec4(modelMatrix[3].xyz, 1.0)).xyz; VIEWPORT_SIZE = _gdRes; INSTANCE_ID = 0; INSTANCE_CUSTOM = vec4(0.0); EXPOSURE = 1.0; OUTPUT_IS_SRGB = true; VIEW_INDEX = 0; VIEW_MONO_LEFT = 0; VIEW_RIGHT = 1; EYE_OFFSET = vec3(0.0);`;
// user code -> declarations shared by both stages (uniforms without hints, helper functions, structs, consts) + the two processor bodies
export function prepareUserCode(code) {
  let c = stripComments(code);
  c = c.replace(/\bshader_type\s+\w+\s*;/, (m) => ' '.repeat(m.length)).replace(/\brender_mode\s+[^;]+;/, (m) => m.replace(/[^\n]/g, ' '));
  c = c.replace(/\bgroup_uniforms\s*[\w.]*\s*;/g, (m) => ' '.repeat(m.length));
  // uniforms: drop hints / defaults / global / instance qualifiers
  c = c.replace(/(?:\b(?:global|instance)\s+)?\buniform\s+((?:(?:lowp|mediump|highp)\s+)?\w+)\s+(\w+)\s*(\[[^\]]*\])?\s*(?::\s*[^=;]+?)?\s*(?:=\s*[^;]+)?;/g, (m, t, n, arr) => { const r = `uniform ${t} ${n}${arr || ''};`; return r + m.replace(/[^\n]/g, '').padEnd(0); });
  // Godot array initialisers {a, b} -> T[](a, b)
  c = c.replace(/\b((?:const\s+)?)((?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*\[(\s*\d*\s*)\]\s*=\s*\{([^{}]*)\}/g, (m, k, pr, t, n, sz, body) => `${k}${pr || ''}${t} ${n}[${sz.trim()}] = ${t}[${sz.trim()}](${body})`);
  c = c.replace(/\bvarying\s+(flat|smooth)\s+/g, '$1 varying ');
  // hint_screen_texture & co: give them a plain black texture in the preview
  const lightF = findFunction(c, 'light'); if (lightF) c = c.slice(0, lightF.start) + c.slice(lightF.start, lightF.end).replace(/[^\n]/g, ' ') + c.slice(lightF.end);
  const vf = findFunction(c, 'vertex'), ff = findFunction(c, 'fragment');
  return { c, hasV: !!vf, hasF: !!ff };
}
// -> { vertexShader, fragmentShader, info } ; throws on unsupported shader types
export function toThreeGLSL(code) {
  const info = parseGdshader(code); const type = info.type;
  if (!['spatial', 'canvas_item'].includes(type)) throw new Error(`"shader_type ${type}" shaders can't be used on a part (only spatial and canvas_item)`);
  const { c, hasV, hasF } = prepareUserCode(code); const canvas = type === 'canvas_item';
  let body = c.replace(/\bvoid\s+vertex\s*\(\s*\)/, 'void _gdVertex()').replace(/\bvoid\s+fragment\s*\(\s*\)/, 'void _gdFragment()');
  const worldV = info.modes.has('world_vertex_coords'), skipV = info.modes.has('skip_vertex_transform');
  // in the vertex stage the fragment function must not exist (it writes fragment-only built-ins) and vice versa
  const cut = (src, name) => { const f = findFunction(src, name); return f ? src.slice(0, f.start) + src.slice(f.start, f.end).replace(/[^\n]/g, ' ') + src.slice(f.end) : src; };
  const vBody = cut(body, '_gdFragment'), fBody = cut(body, '_gdVertex');
  const vHdr = `${COMMON_HDR}vec3 VERTEX; vec3 NORMAL; vec3 TANGENT; vec3 BINORMAL; vec2 UV; vec2 UV2; vec4 COLOR; vec4 POSITION; float POINT_SIZE; float ROUGHNESS; int VERTEX_ID; vec4 CUSTOM0; vec4 CUSTOM1; vec4 CUSTOM2; vec4 CUSTOM3; vec4 BONE_INDICES; vec4 BONE_WEIGHTS; float Z_CLIP_SCALE;
${canvas ? 'vec2 TEXTURE_PIXEL_SIZE; uniform sampler2D TEXTURE;' : ''}
out vec2 vGdUV; out vec2 vGdUV2; out vec4 vGdColor; out vec3 vGdViewPos; out vec3 vGdNormal; out vec3 vGdWorldN;
`;
  const vMain = `
void main() {
  ${SET_MATS}
  VERTEX = ${worldV ? '(modelMatrix * vec4(position, 1.0)).xyz' : 'position'}; NORMAL = ${worldV ? 'normalize(mat3(modelMatrix) * normal)' : 'normal'}; TANGENT = vec3(1.0, 0.0, 0.0); BINORMAL = vec3(0.0, 1.0, 0.0);
  UV = vec2(uv.x, 1.0 - uv.y); UV2 = UV; COLOR = ${'vec4(color.rgb, 1.0)'}; POSITION = vec4(-12345.0); POINT_SIZE = 1.0; VERTEX_ID = gl_VertexID; ${canvas ? 'TEXTURE_PIXEL_SIZE = vec2(1.0 / 32.0);' : ''}
  ${hasV ? '_gdVertex();' : ''}
  vGdUV = UV; vGdUV2 = UV2; vGdColor = COLOR;
  vec4 mv = ${worldV ? 'viewMatrix * vec4(VERTEX, 1.0)' : skipV ? 'vec4(VERTEX, 1.0)' : 'modelViewMatrix * vec4(VERTEX, 1.0)'};
  vGdViewPos = mv.xyz; vGdNormal = normalize(${worldV ? 'mat3(viewMatrix) * NORMAL' : skipV ? 'NORMAL' : 'normalMatrix * NORMAL'}); vGdWorldN = normalize(${worldV ? 'NORMAL' : 'mat3(modelMatrix) * NORMAL'});
  gl_Position = POSITION.x != -12345.0 ? POSITION : projectionMatrix * mv;
}`;
  const fHdr = `${COMMON_HDR}layout(location = 0) out highp vec4 _gdOut;
uniform mat4 modelMatrix; uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix; uniform mat3 normalMatrix;
vec2 UV; vec2 UV2; vec4 COLOR; vec3 VERTEX; vec3 NORMAL; vec3 VIEW; vec4 FRAGCOORD; vec2 SCREEN_UV; vec2 POINT_COORD; bool FRONT_FACING; vec3 LIGHT; vec3 SPECULAR_LIGHT; vec3 DIFFUSE_LIGHT;
${FRAG_OUT.map(d => d + ';').join(' ')}
${canvas ? 'vec2 TEXTURE_PIXEL_SIZE; vec2 SCREEN_PIXEL_SIZE; uniform sampler2D TEXTURE; vec4 _gdCanvasColor;' : ''}
in vec2 vGdUV; in vec2 vGdUV2; in vec4 vGdColor; in vec3 vGdViewPos; in vec3 vGdNormal; in vec3 vGdWorldN;
`;
  const unshaded = canvas || info.modes.has('unshaded');
  const fMain = `
void main() {
  ${SET_MATS}
  UV = vGdUV; UV2 = vGdUV2; COLOR = vGdColor; VERTEX = vGdViewPos; NORMAL = normalize(vGdNormal) * (gl_FrontFacing ? 1.0 : -1.0); VIEW = normalize(-vGdViewPos); FRAGCOORD = gl_FragCoord; SCREEN_UV = gl_FragCoord.xy / max(_gdRes, vec2(1.0)); POINT_COORD = vec2(0.5); FRONT_FACING = gl_FrontFacing;
  ALBEDO = vec3(1.0); ALPHA = 1.0; EMISSION = vec3(0.0); METALLIC = 0.0; ROUGHNESS = 1.0; SPECULAR = 0.5; NORMAL_MAP = vec3(0.5, 0.5, 1.0); ALPHA_SCISSOR_THRESHOLD = 0.0; AO = 1.0; DEPTH = gl_FragCoord.z;
  ${canvas ? 'TEXTURE_PIXEL_SIZE = 1.0 / vec2(textureSize(TEXTURE, 0)); SCREEN_PIXEL_SIZE = 1.0 / max(_gdRes, vec2(1.0)); COLOR = texture(TEXTURE, UV) * vGdColor;' : ''}
  ${hasF ? '_gdFragment();' : ''}
  vec3 col;
  ${canvas ? 'col = COLOR.rgb; ALPHA = COLOR.a;' : unshaded ? 'col = ALBEDO;' : 'vec3 n = normalize(vGdWorldN); float sh = n.y > 0.7 ? 1.0 : (n.y < -0.7 ? 0.62 : (abs(n.x) > abs(n.z) ? 0.80 : 0.88)); col = ALBEDO * sh + EMISSION;'}
  if (ALPHA_SCISSOR_THRESHOLD > 0.0 && ALPHA < ALPHA_SCISSOR_THRESHOLD) discard;
  _gdOut = vec4(col, clamp(ALPHA, 0.0, 1.0));
}`;
  const vertexShader = vHdr + vBody + vMain, fragmentShader = fHdr + fBody + fMain;
  return { vertexShader, fragmentShader, info, headerLines: { v: vHdr.split('\n').length - 1, f: fHdr.split('\n').length - 1 } };
}

// ---------------------------------------------------------------- live preview materials ----------------------------------------------------------------
const texCache = new Map(); let BLACK = null, WHITE = null;
const solidTex = (v) => { const t = new THREE.DataTexture(new Uint8Array([v, v, v, 255]), 1, 1); t.needsUpdate = true; t.magFilter = t.minFilter = THREE.NearestFilter; return t; };
function fxTexture(canvas, key) { // Godot convention: UV (0,0) = top-left of the image -> flipY false
  let t = texCache.get(key); if (t && t.image === canvas) return t;
  t = new THREE.CanvasTexture(canvas); t.flipY = false; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; texCache.set(key, t); return t; }
export function refreshFxTextures() { for (const [k, t] of texCache) { const id = k.replace(/^(e|c):/, ''); const te = TEX[id]; if (!te) continue; const cv = k.startsWith('e:') ? te.emis : te.img; if (cv && cv !== t.image) { t.image = cv; t.needsUpdate = true; } else t.needsUpdate = true; } }
// texRef -> { canvas, texId, emis } (null = black)
export function resolveRef(ref, part) {
  const pt = part ? texOrDefault((part.mat && part.mat.tex) || null) : null;
  if (ref === '@part') return pt ? { canvas: pt.img, texId: pt.id, emis: false } : null;
  if (ref === '@part_emis') return pt && pt.emis ? { canvas: pt.emis, texId: pt.id, emis: true } : null;
  const te = TEX[ref]; return te ? { canvas: te.img, texId: te.id, emis: false } : null;
}
function threeTexFor(ref, part) { const r = resolveRef(ref, part); if (!r) return BLACK || (BLACK = solidTex(0)); return fxTexture(r.canvas, (r.emis ? 'e:' : 'c:') + r.texId); }
const uniformValue = (u) => { const d = u.def;
  if (u.type === 'bool') return !!d; if (/^(float|int|uint)$/.test(u.type)) return typeof d === 'number' ? d : 0;
  const n = { vec2: 2, ivec2: 2, vec3: 3, ivec3: 3, vec4: 4, ivec4: 4 }[u.type]; if (n) { const a = Array.isArray(d) ? d : Array(n).fill(0); return n === 2 ? new THREE.Vector2(...a) : n === 3 ? new THREE.Vector3(...a) : new THREE.Vector4(...a); }
  if (u.type === 'mat4') return new THREE.Matrix4(); if (u.type === 'mat3') return new THREE.Matrix3(); return 0; };
// compile cache: code -> program parts
const glslCache = new Map();
function glslFor(code) { let g = glslCache.get(code); if (!g) { try { g = toThreeGLSL(code); } catch (e) { g = { error: e.message }; } glslCache.set(code, g); if (glslCache.size > 60) glslCache.delete(glslCache.keys().next().value); } return g; }
// the effect mask of a part: the texture a shader reads as its mask / glow (2nd sampler), else the part's glow map -> { canvas, texId, emis } | null
export function maskRef(part) { const sh = effectiveShader(part); if (sh) { const bind = sh.kind === 'preset' ? { ...(PRESETS[sh.preset]?.bind || {}), ...(sh.bind || {}) } : sh.kind === 'nodes' ? graphBindings(sh.graph) : guessBindings(sh.code || '', sh.bind);
    const refs = Object.entries(bind); const m = refs.find(([u, r]) => /mask|emis|glow/i.test(u) || r === '@part_emis') || refs[1]; if (m) return { ...(resolveRef(m[1], part) || {}), ref: m[1], uniform: m[0] }; }
  const r = resolveRef('@part_emis', part); return r ? { ...r, ref: '@part_emis', uniform: null } : null; }
// "Mask" viewport shading: the texture dimmed + the effect mask in bright magenta, so you see exactly where an effect works
export function makeMaskViewMaterial(part, te) { const mr = maskRef(part); let mtex = null;
  if (mr && mr.canvas) { mtex = new THREE.CanvasTexture(mr.canvas); mtex.magFilter = mtex.minFilter = THREE.NearestFilter; mtex.generateMipmaps = false; mtex.wrapS = mtex.wrapT = THREE.RepeatWrapping; }
  const m = new THREE.ShaderMaterial({ uniforms: { map: { value: te.tex }, mask: { value: mtex || (BLACK || (BLACK = solidTex(0))) } }, vertexColors: true,
    vertexShader: 'varying vec2 vUv; varying vec3 vC; void main(){ vUv = uv; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D map; uniform sampler2D mask; varying vec2 vUv; varying vec3 vC; void main(){ vec4 a = texture2D(map, vUv); if (a.a < 0.5) discard; vec3 m = texture2D(mask, vUv).rgb; float k = max(m.r, max(m.g, m.b)) > 0.02 ? 1.0 : 0.0; gl_FragColor = vec4(mix(a.rgb * vC * 0.3, vec3(1.0, 0.24, 0.86), k), 1.0); }' });
  m.side = te.hasAlpha ? THREE.DoubleSide : THREE.FrontSide; return m; }
export const LAST_ERRORS = new Map(); // shader id -> message
// a THREE material that previews shader `sh` on `part` (null when it can't be built: the caller falls back to the texture)
export function makeFxMaterial(sh, part, opts = {}) {
  const code = shaderCode(sh, { unlit: sh.unlit !== false }); const g = glslFor(code); if (g.error) { LAST_ERRORS.set(sh.id, g.error); return null; }
  const uniforms = { TIME: FX.time, _gdRes: { value: new THREE.Vector2(1024, 768) } }; const bind = sh.kind === 'code' || sh.kind === 'nodes' ? guessBindings(code, sh.bind) : { ...((PRESETS[sh.preset] || {}).bind || {}), ...sh.bind };
  for (const u of g.info.uniforms) { if (u.array) continue;
    if (UNIFORM_SAMPLERS.test(u.type)) { const screen = u.hints.some(h => /hint_(screen|depth|normal_roughness)_texture/.test(h));
      uniforms[u.name] = { value: screen ? (BLACK || (BLACK = solidTex(0))) : bind[u.name] ? threeTexFor(bind[u.name], part) : (u.hints.includes('hint_default_white') || (!u.hints.includes('hint_default_black') && u.hints.includes('source_color') && false) ? (WHITE || (WHITE = solidTex(255))) : (BLACK || (BLACK = solidTex(0)))) }; }
    else uniforms[u.name] = { value: uniformValue(u) }; }
  if (g.info.type === 'canvas_item') uniforms.TEXTURE = { value: threeTexFor('@part', part) };
  const modes = g.info.modes;
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: g.vertexShader, fragmentShader: g.fragmentShader, vertexColors: true });
  m.side = modes.has('cull_disabled') ? THREE.DoubleSide : modes.has('cull_front') ? THREE.BackSide : THREE.FrontSide;
  const writesAlpha = /\bALPHA\s*[-+*/]?=(?!=)/.test(stripComments(code)) || g.info.type === 'canvas_item';
  if (modes.has('blend_add')) { m.blending = THREE.AdditiveBlending; m.transparent = true; m.depthWrite = false; }
  else if (modes.has('blend_mul')) { m.blending = THREE.MultiplyBlending; m.transparent = true; }
  else if (modes.has('blend_sub')) { m.blending = THREE.SubtractiveBlending; m.transparent = true; }
  else if (writesAlpha && !/ALPHA_SCISSOR_THRESHOLD/.test(code)) { m.transparent = true; }
  if (modes.has('depth_draw_never')) m.depthWrite = false; if (modes.has('depth_test_disabled')) m.depthTest = false;
  m.userData.fx = { id: sh.id, code }; LAST_ERRORS.delete(sh.id); return m;
}

// compile check with a renderer: returns null or { message, line } (line = line in the user's gdshader)
export function checkCompile(renderer, sh, part = null) {
  const code = shaderCode(sh); const g = glslFor(code); if (g.error) return { message: g.error, line: 0 };
  const mat = makeFxMaterial(sh, part); if (!mat) return { message: LAST_ERRORS.get(sh.id) || 'error', line: 0 };
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
  const sc = new THREE.Scene(); const mesh = new THREE.Mesh(geo, mat); sc.add(mesh); const cam = new THREE.PerspectiveCamera();
  const prev = renderer.debug.onShaderError; let err = null; const wasCheck = renderer.debug.checkShaderErrors; renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = (gl, program, vs, fs) => { const fl = gl.getShaderInfoLog(fs) || '', vl = gl.getShaderInfoLog(vs) || '', pl = gl.getProgramInfoLog(program) || '';
    const which = fl.trim() ? 'f' : 'v'; const log = (fl.trim() ? fl : vl.trim() ? vl : pl).trim(); const src = which === 'f' ? gl.getShaderSource(fs) : gl.getShaderSource(vs);
    const mm = /ERROR:\s*\d+:(\d+):\s*(.*)/.exec(log); let line = 0, msg = log.split('\n')[0] || 'Shader error';
    if (mm) { const ln = +mm[1]; msg = mm[2]; const lines = src.split('\n'); const hdrIdx = lines.findIndex(l => l.startsWith('#define PI 3.14159')); const userStart = hdrIdx + (which === 'f' ? g.headerLines.f : g.headerLines.v); line = ln - userStart; if (line < 1 || line > code.split('\n').length) line = 0; }
    err = { message: msg.replace(/'_gd(Vertex|Fragment)'/g, "'$1'").replace(/vGd\w+/g, 'built-in'), line }; };
  try { renderer.compile(sc, cam); const prog = renderer.properties.get(mat).currentProgram; if (prog && prog.getUniforms) prog.getUniforms(); }
  catch (e) { err = err || { message: e.message, line: 0 }; }
  finally { renderer.debug.onShaderError = prev; renderer.debug.checkShaderErrors = wasCheck; geo.dispose(); mat.dispose(); }
  return err;
}

// ---------------------------------------------------------------- masks ----------------------------------------------------------------
// make a black/white mask canvas from a texture: source 'emission' (its glow map), 'color' (pixels close to a colour), 'bright' (brighter than a threshold)
export function makeMask(te, { source = 'emission', color = '#40f0ff', tol = 60, thr = 0.6, grow = 0 } = {}) {
  const w = te.w, h = te.h; const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const img = g.createImageData(w, h); const D = img.data; const S = te.data.data, EM = te.edata ? te.edata.data : null;
  const [cr, cg, cb] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)); let on = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) { const i = k * 4;
    if (source === 'emission') on[k] = EM ? (EM[i] + EM[i + 1] + EM[i + 2] > 24 ? 1 : 0) : 0;
    else if (source === 'color') on[k] = Math.hypot(S[i] - cr, S[i + 1] - cg, S[i + 2] - cb) <= tol ? 1 : 0;
    else on[k] = (0.299 * S[i] + 0.587 * S[i + 1] + 0.114 * S[i + 2]) / 255 >= thr ? 1 : 0; }
  for (let r = 0; r < grow; r++) { const n = on.slice(); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!on[y * w + x]) { for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = (x + dx + w) % w, yy = (y + dy + h) % h; if (on[yy * w + xx]) { n[y * w + x] = 1; break; } } } on = n; }
  for (let k = 0; k < w * h; k++) { const v = on[k] ? 255 : 0; D[k * 4] = D[k * 4 + 1] = D[k * 4 + 2] = v; D[k * 4 + 3] = 255; }
  g.putImageData(img, 0, 0); return c;
}

// ---------------------------------------------------------------- bake a shader frame into a texture (for exports that can't run gdshader) ----------------------------------------------------------------
// renders the shader over one texture tile (UV 0..1) at time t -> { canvas, emis } at the texture's pixel size
export function bakeShaderFrame(renderer, sh, part, t = 0, size = null) {
  const te = texOrDefault(part && part.mat ? part.mat.tex : null); const w = size || te.w, h = size || te.h;
  const mat = makeFxMaterial({ ...sh, unlit: true }, part); if (!mat) return null; const savedT = FX.time.value; FX.time.value = t;
  mat.side = THREE.DoubleSide; mat.blending = THREE.NormalBlending; mat.transparent = false; mat.depthTest = false;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 1, 0]).flat(), 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(Array(18).fill(1), 3));
  const sc = new THREE.Scene(); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1); sc.add(new THREE.Mesh(geo, mat));
  const rt = new THREE.WebGLRenderTarget(w, h, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter }); const prevRT = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(sc, cam); const buf = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf); renderer.setRenderTarget(prevRT);
  FX.time.value = savedT; rt.dispose(); geo.dispose(); mat.dispose();
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = ((h - 1 - y) * w + x) * 4, d = (y * w + x) * 4; img.data[d] = buf[s]; img.data[d + 1] = buf[s + 1]; img.data[d + 2] = buf[s + 2]; img.data[d + 3] = 255; }
  g.putImageData(img, 0, 0); return { canvas: c };
}
// shaders that can't be converted to Blender / Unreal node setups are baked
export const convertible = (sh) => sh && sh.kind === 'preset' && ['scroll', 'spritesheet', 'glowflow', 'pulse', 'flicker', 'hologram', 'huecycle'].includes(sh.preset);
// kit textures that come animated (collection.texFx defaults): glowing cracks flow, signs / billboards become holograms
export const KIT_FX = { cracks: ['bull_holo', 'dome_scifi', 'plaza_glow', 'crystal'], signs: ['bull_scan', 'holo', 'bill_a', 'bill_b', 'art_slot', 'sign_cafe', 'sign_cay', 'sign_cyber', 'sign_depo', 'sign_iskele', 'sign_kadikoy', 'sign_kebab', 'sign_metro', 'sign_moda', 'sign_pazari', 'sign_raili', 'sign_siber', 'sign_tekno', 'sign_vert'] };

// ---------------------------------------------------------------- visual node graph (like Godot's VisualShader) -> gdshader ----------------------------------------------------------------
// graph = { nodes: [{ id, type, x, y, v: {...} }], links: [{ from: [nodeId, outPort], to: [nodeId, inPort] }] }
const T = { f: 'float', v2: 'vec2', v3: 'vec3', v4: 'vec4' };
export const NODE_TYPES = {
  output: { cat: 'Output', name: 'Output', ins: [['albedo', 'v3', 'vec3(1.0)'], ['alpha', 'f', '1.0'], ['emission', 'v3', 'vec3(0.0)']], outs: [], unique: true },
  uv: { cat: 'Input', name: 'UV', outs: [['uv', 'v2']], gen: () => ['UV'] },
  time: { cat: 'Input', name: 'Time', outs: [['time', 'f']], gen: () => ['TIME'] },
  color_in: { cat: 'Input', name: 'Face shading (COLOR)', outs: [['rgb', 'v3']], gen: () => ['COLOR.rgb'] },
  worldpos: { cat: 'Input', name: 'World position', outs: [['pos', 'v3']], gen: () => ['world_pos'], needs: 'world_pos' },
  normal: { cat: 'Input', name: 'Normal (view)', outs: [['n', 'v3']], gen: () => ['NORMAL'] },
  view: { cat: 'Input', name: 'View direction', outs: [['view', 'v3']], gen: () => ['VIEW'] },
  float: { cat: 'Constant', name: 'Number', outs: [['x', 'f']], fields: [['x', 'num', 1]], gen: (n) => [f1(n.v.x ?? 1)] },
  vec2c: { cat: 'Constant', name: 'Vector2', outs: [['v', 'v2']], fields: [['x', 'num', 0], ['y', 'num', 0]], gen: (n) => [`vec2(${f1(n.v.x ?? 0)}, ${f1(n.v.y ?? 0)})`] },
  colorc: { cat: 'Constant', name: 'Colour', outs: [['rgb', 'v3']], fields: [['c', 'color', '#40f0ff']], gen: (n) => [v3(n.v.c || '#ffffff')] },
  fparam: { cat: 'Parameter', name: 'Number parameter', outs: [['x', 'f']], fields: [['name', 'text', 'amount'], ['x', 'num', 1]], uniform: (n) => `uniform float ${pname(n)} = ${f1(n.v.x ?? 1)};`, gen: (n) => [pname(n)] },
  cparam: { cat: 'Parameter', name: 'Colour parameter', outs: [['rgb', 'v3']], fields: [['name', 'text', 'tint'], ['c', 'color', '#ffffff']], uniform: (n) => `uniform vec4 ${pname(n)} : source_color = ${v4(n.v.c || '#ffffff')};`, gen: (n) => [pname(n) + '.rgb'] },
  texture: { cat: 'Texture', name: 'Texture', ins: [['uv', 'v2', 'UV']], outs: [['rgb', 'v3'], ['alpha', 'f']], fields: [['name', 'text', 'albedo_tex'], ['bind', 'tex', '@part']],
    uniform: (n) => `uniform sampler2D ${pname(n)} : source_color, filter_nearest, repeat_enable;`, gen: (n, i) => { const s = `texture(${pname(n)}, ${i.uv})`; return [`${s}.rgb`, `${s}.a`]; }, temp: true },
  panner: { cat: 'UV', name: 'Scroll UV (panner)', ins: [['uv', 'v2', 'UV'], ['speed', 'v2', 'vec2(0.0, 0.5)']], outs: [['uv', 'v2']], fields: [['pixels', 'num', 32]],
    gen: (n, i) => [(+n.v.pixels || 0) > 0 ? `(${i.uv} + floor(${i.speed} * TIME * ${f1(+n.v.pixels)}) / ${f1(+n.v.pixels)})` : `(${i.uv} + ${i.speed} * TIME)`] },
  tiling: { cat: 'UV', name: 'Tiling & offset', ins: [['uv', 'v2', 'UV'], ['tiling', 'v2', 'vec2(1.0)'], ['offset', 'v2', 'vec2(0.0)']], outs: [['uv', 'v2']], gen: (n, i) => [`(${i.uv} * ${i.tiling} + ${i.offset})`] },
  add: { cat: 'Math', name: 'Add', ins: [['a', 'v3', 'vec3(0.0)'], ['b', 'v3', 'vec3(0.0)']], outs: [['out', 'v3']], gen: (n, i) => [`(${i.a} + ${i.b})`] },
  sub: { cat: 'Math', name: 'Subtract', ins: [['a', 'v3', 'vec3(0.0)'], ['b', 'v3', 'vec3(0.0)']], outs: [['out', 'v3']], gen: (n, i) => [`(${i.a} - ${i.b})`] },
  mul: { cat: 'Math', name: 'Multiply', ins: [['a', 'v3', 'vec3(1.0)'], ['b', 'v3', 'vec3(1.0)']], outs: [['out', 'v3']], gen: (n, i) => [`(${i.a} * ${i.b})`] },
  mulf: { cat: 'Math', name: 'Multiply (number)', ins: [['a', 'f', '1.0'], ['b', 'f', '1.0']], outs: [['out', 'f']], gen: (n, i) => [`(${i.a} * ${i.b})`] },
  mix: { cat: 'Math', name: 'Mix', ins: [['a', 'v3', 'vec3(0.0)'], ['b', 'v3', 'vec3(1.0)'], ['t', 'f', '0.5']], outs: [['out', 'v3']], gen: (n, i) => [`mix(${i.a}, ${i.b}, ${i.t})`] },
  sin: { cat: 'Math', name: 'Sine wave', ins: [['x', 'f', 'TIME'], ['speed', 'f', '1.0']], outs: [['out', 'f']], gen: (n, i) => [`(0.5 + 0.5 * sin(${i.x} * ${i.speed}))`] },
  fract: { cat: 'Math', name: 'Fract', ins: [['x', 'f', '0.0']], outs: [['out', 'f']], gen: (n, i) => [`fract(${i.x})`] },
  step: { cat: 'Math', name: 'Step', ins: [['edge', 'f', '0.5'], ['x', 'f', '0.0']], outs: [['out', 'f']], gen: (n, i) => [`step(${i.edge}, ${i.x})`] },
  smooth: { cat: 'Math', name: 'Smoothstep', ins: [['e0', 'f', '0.0'], ['e1', 'f', '1.0'], ['x', 'f', '0.5']], outs: [['out', 'f']], gen: (n, i) => [`smoothstep(${i.e0}, ${i.e1}, ${i.x})`] },
  oneminus: { cat: 'Math', name: 'One minus', ins: [['x', 'f', '0.0']], outs: [['out', 'f']], gen: (n, i) => [`(1.0 - ${i.x})`] },
  posterize: { cat: 'Math', name: 'Pixel steps (posterize)', ins: [['x', 'f', '0.0']], outs: [['out', 'f']], fields: [['steps', 'num', 4]], gen: (n, i) => [`(floor(${i.x} * ${f1(+n.v.steps || 4)} + 0.5) / ${f1(+n.v.steps || 4)})`] },
  maxc: { cat: 'Vector', name: 'Brightness (max RGB)', ins: [['rgb', 'v3', 'vec3(0.0)']], outs: [['out', 'f']], gen: (n, i) => [`max(${i.rgb}.r, max(${i.rgb}.g, ${i.rgb}.b))`], temp: true },
  split: { cat: 'Vector', name: 'Split XYZ', ins: [['v', 'v3', 'vec3(0.0)']], outs: [['x', 'f'], ['y', 'f'], ['z', 'f']], gen: (n, i) => [`${i.v}.x`, `${i.v}.y`, `${i.v}.z`], temp: true },
  join: { cat: 'Vector', name: 'Join XYZ', ins: [['x', 'f', '0.0'], ['y', 'f', '0.0'], ['z', 'f', '0.0']], outs: [['v', 'v3']], gen: (n, i) => [`vec3(${i.x}, ${i.y}, ${i.z})`] },
};
const pname = (n) => (String(n.v.name || 'p' + n.id).replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1')) || 'p' + n.id;
const conv = (expr, from, to) => { if (from === to) return expr; const F = T[from], Tt = T[to];
  if (from === 'f') return `${Tt}(${expr})`; if (to === 'f') return `(${expr}).x`;
  const nf = +F.slice(3), nt = +Tt.slice(3); if (nf > nt) return `(${expr}).${'xyzw'.slice(0, nt)}`; return `${Tt}(${expr}${nt - nf === 1 ? (nt === 4 ? ', 1.0' : ', 0.0') : ', 0.0, ' + (nt === 4 ? '1.0' : '0.0')})`; };
export function defaultGraph() { return { nodes: [{ id: 1, type: 'output', x: 520, y: 30, v: {} }, { id: 2, type: 'texture', x: 150, y: 14, v: { name: 'albedo_tex', bind: '@part' } }, { id: 3, type: 'uv', x: 12, y: 40, v: {} }, { id: 4, type: 'color_in', x: 150, y: 190, v: {} }, { id: 5, type: 'mul', x: 360, y: 90, v: {} }],
  links: [{ from: [3, 0], to: [2, 0] }, { from: [2, 0], to: [5, 0] }, { from: [4, 0], to: [5, 1] }, { from: [5, 0], to: [1, 0] }] }; }
export function compileGraph(graph, o = {}) {
  const nodes = new Map((graph?.nodes || []).map(n => [n.id, n])); const links = graph?.links || []; const out = [...nodes.values()].find(n => n.type === 'output');
  const uniforms = []; const lines = []; const done = new Map(); let needWorld = false; const seenU = new Set();
  const visit = (id, stack = new Set()) => { if (done.has(id)) return done.get(id); const n = nodes.get(id); const def = n && NODE_TYPES[n.type]; if (!def || stack.has(id)) return null; stack.add(id);
    const ins = {}; (def.ins || []).forEach(([nm, ty, dflt], k) => { const l = links.find(x => x.to[0] === id && x.to[1] === k); let e = null;
      if (l) { const src = visit(l.from[0], stack); const sd = NODE_TYPES[nodes.get(l.from[0])?.type]; if (src && sd) e = conv(src[l.from[1]], sd.outs[l.from[1]][1], ty); }
      ins[nm] = e || (dflt === 'UV' || dflt === 'TIME' ? dflt : dflt); });
    if (def.needs === 'world_pos') needWorld = true; if (def.uniform) { const u = def.uniform(n); if (!seenU.has(pname(n))) { uniforms.push(u); seenU.add(pname(n)); } }
    let res = def.gen ? def.gen(n, ins) : []; if (n.type !== 'output' && res.length) { res = res.map((e, k) => { const ty = T[def.outs[k][1]]; const nm = `n${id}_${k}`; lines.push(`\t${ty} ${nm} = ${e};`); return nm; }); }
    done.set(id, res); stack.delete(id); return res; };
  let albedo = 'vec3(1.0)', alpha = null, emis = 'vec3(0.0)';
  if (out) { const def = NODE_TYPES.output; def.ins.forEach(([nm, ty], k) => { const l = links.find(x => x.to[0] === out.id && x.to[1] === k); if (!l) return; const src = visit(l.from[0]); const sd = NODE_TYPES[nodes.get(l.from[0])?.type]; if (!src || !sd) return; const e = conv(src[l.from[1]], sd.outs[l.from[1]][1], ty);
    if (nm === 'albedo') albedo = e; else if (nm === 'alpha') alpha = e; else emis = e; }); }
  const unlit = o.unlit !== false;
  return `shader_type spatial;
render_mode ${unlit ? 'unshaded, ' : ''}cull_back${alpha ? ', blend_mix' : ''};
// made with Whisk's node editor${o.name ? ' - ' + o.name : ''}
${uniforms.join('\n')}
${needWorld ? 'varying vec3 world_pos;\n\nvoid vertex() {\n\tworld_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;\n}\n' : ''}
void fragment() {
${lines.join('\n')}
	ALBEDO = ${albedo};${alpha ? `\n\tALPHA = ${alpha};` : ''}
	${unlit ? `ALBEDO += ${emis};` : `EMISSION = ${emis};`}
}
`;
}
// node-graph texture bindings: the texture nodes carry their own binding
export function graphBindings(graph) { const b = {}; for (const n of graph?.nodes || []) if (n.type === 'texture') b[pname(n)] = n.v.bind || '@part'; return b; }
export const nodeParamName = pname;

// ---------------------------------------------------------------- godotshaders.com ----------------------------------------------------------------
const decodeHtml = (s) => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
// search / tag page -> [{ url, title, thumb }]
export function parseGodotShadersList(html) {
  const out = new Map(); const re = /<a[^>]+href="(https:\/\/godotshaders\.com\/shader\/[a-z0-9\-_%]+\/?)"[^>]*>([\s\S]*?)<\/a>/gi; let m;
  while ((m = re.exec(html))) { const url = m[1].endsWith('/') ? m[1] : m[1] + '/'; const inner = m[2]; const title = decodeHtml(inner).replace(/\s+/g, ' ').trim(); const img = /<img[^>]+(?:data-src|src)="([^"]+)"/i.exec(inner);
    const cur = out.get(url) || { url, title: '', thumb: null }; if (title && title.length > cur.title.length && title.length < 90) cur.title = title; if (img && !cur.thumb && !/data:image/.test(img[1])) cur.thumb = img[1]; out.set(url, cur); }
  return [...out.values()].map(r => ({ ...r, title: r.title || decodeURIComponent(r.url.split('/shader/')[1].replace(/\/$/, '')).replace(/-/g, ' ') }));
}
// shader page -> { code, title, author, license, type } | null
export function parseGodotShaderPage(html, url = '') {
  const blocks = []; const re = /<(pre|code|textarea)\b[^>]*>([\s\S]*?)<\/\1>/gi; let m; while ((m = re.exec(html))) blocks.push(decodeHtml(m[2]));
  const code = blocks.filter(b => /\bshader_type\s+\w+\s*;/.test(b)).sort((a, b) => b.length - a.length)[0]; if (!code) return null;
  const title = decodeHtml((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || /<title>([\s\S]*?)<\/title>/i.exec(html) || [, ''])[1]).replace(/\s*[-–|]\s*Godot Shaders.*$/i, '').trim();
  const author = decodeHtml((/rel="author"[^>]*>([\s\S]*?)<\/a>/i.exec(html) || /class="[^"]*author[^"]*"[^>]*>([\s\S]*?)<\//i.exec(html) || [, ''])[1]).trim();
  const lic = /(CC0|MIT|GNU GPL v3|GPL\s?v?3|CC BY(?:-SA)?(?: 4\.0)?)/i.exec(decodeHtml(html)); const st = /shader_type\s+(\w+)/.exec(code);
  return { code: code.replace(/\r\n/g, '\n').replace(/^\n+/, '').trimEnd() + '\n', title: title || 'godotshaders.com shader', author, license: lic ? lic[1] : 'see the page', type: st ? st[1] : '?', url };
}
