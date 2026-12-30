// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Shaders (no DOM). A shader is a small node graph that belongs to the project; any layer can use it, a group too (then it works on
// everything inside the group, as one picture). Graph → neutral list of steps (compile) → code for one engine (emitGLSL, emitGodot; Unreal comes later).
//   shader = { id, name, nodes: [{ id, type, x, y, v: { field: value }, ex: { field: label } }], links: [{ from, to, in }] }
//   layer.fx = { shader, on, res: 1|2, v: { 'node.field': value } }: the layer's own values for the exposed fields (ex), each can be animated (track prop 'fx:node.field')
// Types: p = picture (colour + alpha), c = colour, f = number, v = position (0…1 across the layer's box).
// The code in LIB is plain GLSL that also is Godot's shading language: no globals but `size` (the layer's box in px); src(tex, at) reads the layer.
import * as GD from './gdshader.js';
import { toUnreal } from './gd2hlsl.js';
import { reachOf, partOf } from './effects.js';
const N = (d, min, max, step = 1, o = {}) => ({ t: 'f', d, min, max, step, ...o }), C = (d) => ({ t: 'c', d }), AT = { t: 'v' }, PIC = { t: 'p' };
export const LIB = {
  output: { cat: 'output', in: { picture: PIC }, fixed: true },
  picture: { cat: 'input', in: { at: AT }, out: 'p', src: true, code: 'vec4 c = src(tex, at); return vec4(c.rgb / max(c.a, 0.0001), c.a);' },
  position: { cat: 'input', in: {}, out: 'v', uv: true },
  time: { cat: 'input', in: { speed: N(1, -10, 10, 0.1) }, out: 'f', time: true, code: 'return time * speed;' },
  number: { cat: 'input', in: { value: N(1, -1000, 1000, 0.1) }, out: 'f', code: 'return value;' },
  colour: { cat: 'input', in: { colour: C([1, 1, 1]) }, out: 'c', code: 'return colour;' },
  // ---- position: change where the picture is read
  wave: { cat: 'position', in: { at: AT, amount: N(8, 0, 200), length: N(80, 2, 1000), speed: N(1, -10, 10, 0.1), angle: N(0, -180, 180) }, out: 'v', time: true, ext: (k) => Math.abs(k('amount')), code: 'float a = radians(angle); vec2 d = vec2(cos(a), sin(a)), p = at * size; float w = sin((dot(p, d) / max(length, 1.0) + time * speed) * 6.2831853); return (p + vec2(-d.y, d.x) * w * amount) / size;' },
  shift: { cat: 'position', in: { at: AT, x: N(0, -2000, 2000), y: N(0, -2000, 2000) }, out: 'v', ext: (k) => Math.max(Math.abs(k('x')), Math.abs(k('y'))), code: 'return at - vec2(x, y) / size;' },
  scroll: { cat: 'position', in: { at: AT, x: N(0.2, -5, 5, 0.05), y: N(0, -5, 5, 0.05) }, out: 'v', time: true, code: 'return fract(at - vec2(x, y) * time);' },
  turn: { cat: 'position', in: { at: AT, angle: N(0, -360, 360), zoom: N(1, 0.05, 10, 0.05) }, out: 'v', ext: (k, b) => Math.max(0, k('zoom') - 1) * Math.max(b[0], b[1]) / 2 + (k('angle') ? Math.max(b[0], b[1]) / 4 : 0), code: 'float a = radians(-angle), c = cos(a), s = sin(a); vec2 p = (at - 0.5) * size; return vec2(c * p.x - s * p.y, s * p.x + c * p.y) / max(zoom, 0.001) / size + 0.5;' },
  swirl: { cat: 'position', in: { at: AT, strength: N(90, -720, 720), radius: N(0.5, 0.01, 2, 0.01) }, out: 'v', code: 'vec2 p = (at - 0.5) * size; float r = max(radius * max(size.x, size.y), 1.0), k = clamp(1.0 - length(p) / r, 0.0, 1.0), a = radians(strength) * k * k, c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y) / size + 0.5;' },
  ripple: { cat: 'position', in: { at: AT, amount: N(10, 0, 200), scale: N(60, 2, 1000), speed: N(0.5, -10, 10, 0.1) }, out: 'v', time: true, use: ['noise'], ext: (k) => Math.abs(k('amount')), code: 'vec2 p = at * size, q = p / max(scale, 1.0) + vec2(0.0, time * speed); return (p + (vec2(noise(q), noise(q + 37.7)) - 0.5) * 2.0 * amount) / size;' },
  pixels: { cat: 'position', in: { at: AT, block: N(8, 1, 200) }, out: 'v', ext: (k) => k('block'), code: 'float b = max(block, 1.0); return (floor(at * size / b) + 0.5) * b / size;' },
  // ---- effects: they read the layer around each point
  blur: { cat: 'effect', in: { at: AT, radius: N(8, 0, 200) }, out: 'p', src: true, use: ['soft'], ext: (k) => k('radius'), code: 'vec4 c = soft(tex, at, radius); return vec4(c.rgb / max(c.a, 0.0001), c.a);' },
  outline: { cat: 'effect', in: { picture: PIC, at: AT, width: N(4, 0, 60, 0.5), colour: C([0.1, 0.06, 0.2]) }, out: 'p', src: true, use: ['over'], ext: (k) => k('width') + 1, code: 'float a = src(tex, at).a; for (int i = 0; i < 32; i++) { float t = float(i) * 0.19634954; vec2 d = vec2(cos(t), sin(t)) / size; a = max(a, max(src(tex, at + d * width).a, src(tex, at + d * width * 0.5).a)); } return over(picture, vec4(colour, width > 0.0 ? a : 0.0));' },
  glow: { cat: 'effect', in: { picture: PIC, at: AT, radius: N(24, 0, 200), strength: N(1.5, 0, 10, 0.1), colour: C([0.58, 0.455, 0.84]) }, out: 'p', src: true, use: ['soft', 'over'], ext: (k) => k('radius'), code: 'return over(picture, vec4(colour, clamp(soft(tex, at, radius).a * strength, 0.0, 1.0)));' },
  shadow: { cat: 'effect', in: { picture: PIC, at: AT, x: N(6, -200, 200), y: N(8, -200, 200), blur: N(10, 0, 200), opacity: N(0.5, 0, 1, 0.05), colour: C([0, 0, 0]) }, out: 'p', src: true, use: ['soft', 'over'], ext: (k) => k('blur') + Math.max(Math.abs(k('x')), Math.abs(k('y'))), code: 'return over(picture, vec4(colour, soft(tex, at - vec2(x, y) / size, blur).a * opacity));' },
  split: { cat: 'effect', in: { at: AT, amount: N(4, -100, 100, 0.5), angle: N(0, -180, 180) }, out: 'p', src: true, ext: (k) => Math.abs(k('amount')), code: 'float t = radians(angle); vec2 d = vec2(cos(t), sin(t)) * amount / size; vec4 r = src(tex, at - d), g = src(tex, at), b = src(tex, at + d); float a = max(g.a, max(r.a, b.a)); return vec4(vec3(r.r, g.g, b.b) / max(a, 0.0001), a);' },
  dissolve: { cat: 'effect', in: { picture: PIC, at: AT, amount: N(0.5, 0, 1, 0.01), scale: N(24, 1, 500), edge: N(0.08, 0, 1, 0.01), colour: C([1, 0.7, 0.25]) }, out: 'p', use: ['noise'], code: 'vec2 q = at * size / max(scale, 1.0); float n = clamp((noise(q) * 0.65 + noise(q * 2.3 + 11.0) * 0.35 - 0.12) / 0.76, 0.0, 1.0), k = amount * (1.0 + edge + 0.02) - 0.01 - edge; float a = smoothstep(k, k + 0.02, n), e = 1.0 - smoothstep(k + edge, k + edge + 0.02, n); return vec4(mix(picture.rgb, colour, edge > 0.0 ? e : 0.0), picture.a * a);' },
  wipe: { cat: 'effect', in: { picture: PIC, at: AT, amount: N(0.5, 0, 1, 0.01), angle: N(0, -180, 180), softness: N(0, 0, 1, 0.01) }, out: 'p', code: 'float t = radians(angle); vec2 d = vec2(cos(t), sin(t)); float r = (abs(d.x) + abs(d.y)) * 0.5, k = dot(at - 0.5, d) / r * 0.5 + 0.5, s = max(softness, 0.0015), e = amount * (1.0 + s); return vec4(picture.rgb, picture.a * (1.0 - smoothstep(e - s, e, k)));' },
  dial: { cat: 'effect', in: { picture: PIC, at: AT, amount: N(0.75, 0, 1, 0.01), start: N(0, -360, 360) }, out: 'p', code: 'vec2 p = (at - 0.5) * size; float k = fract(atan(p.x, -p.y) / 6.2831853 - start / 360.0 + 1.0), w = 0.7 / (6.2831853 * max(length(p), 1.0)); float a = amount >= 1.0 ? 1.0 : amount <= 0.0 ? 0.0 : clamp((amount - k) / w + 0.5, 0.0, 1.0) * clamp(k / w + 0.5, 0.0, 1.0) + clamp((k - 1.0) / w + 0.5, 0.0, 1.0); return vec4(picture.rgb, picture.a * a);' },
  shine: { cat: 'effect', in: { picture: PIC, at: AT, where: N(0.5, 0, 1, 0.01), width: N(0.15, 0.01, 1, 0.01), angle: N(20, -180, 180), strength: N(0.8, 0, 3, 0.05), colour: C([1, 1, 1]) }, out: 'p', code: 'float t = radians(angle); vec2 d = vec2(cos(t), sin(t)); float r = (abs(d.x) + abs(d.y)) * 0.5, k = dot(at - 0.5, d) / r * 0.5 + 0.5, c = mix(-width, 1.0 + width, where), g = 1.0 - smoothstep(0.0, max(width, 0.001), abs(k - c)); return vec4(picture.rgb + colour * g * strength, picture.a);' },
  scanlines: { cat: 'effect', in: { picture: PIC, at: AT, spacing: N(6, 2, 100), strength: N(0.4, 0, 1, 0.05), speed: N(2, -50, 50, 0.5) }, out: 'p', time: true, code: 'float k = 0.5 + 0.5 * cos((at.y * size.y / max(spacing, 1.0) - time * speed) * 6.2831853); return vec4(picture.rgb, picture.a * (1.0 - strength * (1.0 - k)));' },
  rim: { cat: 'effect', in: { picture: PIC, at: AT, width: N(14, 0, 200), strength: N(1.4, 0, 5, 0.1), colour: C([1, 1, 1]) }, out: 'p', src: true, use: ['soft'], code: 'float a = soft(tex, at, width).a; return vec4(mix(picture.rgb, colour, clamp((1.0 - a) * strength, 0.0, 1.0)), picture.a);' },
  vignette: { cat: 'effect', in: { picture: PIC, at: AT, amount: N(0.6, 0, 1, 0.01), radius: N(0.45, 0, 2, 0.01), colour: C([0, 0, 0]) }, out: 'p', code: 'float d = length(at - 0.5); return vec4(mix(picture.rgb, colour, smoothstep(radius, radius + 0.45, d) * amount), picture.a);' },
  grain: { cat: 'effect', in: { picture: PIC, at: AT, amount: N(0.15, 0, 1, 0.01), speed: N(12, 0, 60) }, out: 'p', time: true, use: ['noise'], code: 'float n = hash(floor(at * size) + floor(time * speed) * 17.13); return vec4(clamp(picture.rgb + (n - 0.5) * 2.0 * amount, 0.0, 1.0), picture.a);' },
  dither: { cat: 'effect', in: { picture: PIC, at: AT, block: N(2, 1, 40), levels: N(3, 2, 32) }, out: 'p', code: 'vec2 q = floor(at * size / max(block, 1.0)), h = floor(q * 0.5); float a = fract(q.x * 0.5 + q.y * q.y * 0.75), b = fract(h.x * 0.5 + h.y * h.y * 0.75), n = max(levels, 2.0) - 1.0; return vec4(clamp(floor(picture.rgb * n + b * 0.25 + a + 0.03) / n, 0.0, 1.0), picture.a);' },
  // ---- colour
  posterize: { cat: 'colour', in: { picture: PIC, levels: N(4, 2, 32) }, out: 'p', code: 'float n = max(levels, 2.0) - 1.0; return vec4(floor(picture.rgb * n + 0.5) / n, picture.a);' },
  flow: { cat: 'colour', in: { at: AT, start: C([0.58, 0.455, 0.84]), middle: C([0.2, 0.75, 1]), end: C([1, 0.45, 0.7]), angle: N(20, -180, 180), bands: N(1, 0.1, 10, 0.1), speed: N(0.15, -5, 5, 0.01) }, out: 'c', time: true, code: 'float t = radians(angle); vec2 d = vec2(cos(t), sin(t)); float k = fract(dot(at - 0.5, d) / (abs(d.x) + abs(d.y)) * bands - time * speed) * 3.0; vec3 c = mix(start, middle, smoothstep(0.0, 1.0, clamp(k, 0.0, 1.0))); c = mix(c, end, smoothstep(0.0, 1.0, clamp(k - 1.0, 0.0, 1.0))); return mix(c, start, smoothstep(0.0, 1.0, clamp(k - 2.0, 0.0, 1.0)));' },
  rainbow: { cat: 'colour', in: { at: AT, angle: N(20, -180, 180), bands: N(1, 0.1, 20, 0.1), speed: N(0.2, -5, 5, 0.01) }, out: 'c', time: true, code: 'float t = radians(angle), k = dot(at - 0.5, vec2(cos(t), sin(t))) * bands - time * speed; return 0.5 + 0.5 * cos(6.2831853 * (vec3(k) + vec3(0.0, 0.333, 0.667)));' },
  ramp: { cat: 'colour', in: { value: N(0.5, 0, 1, 0.01), start: C([0.1, 0.02, 0.05]), middle: C([1, 0.35, 0.1]), end: C([1, 0.95, 0.6]) }, out: 'c', code: 'float k = clamp(value, 0.0, 1.0) * 2.0; return mix(mix(start, middle, clamp(k, 0.0, 1.0)), end, clamp(k - 1.0, 0.0, 1.0));' },
  adjust: { cat: 'colour', in: { picture: PIC, hue: N(0, -180, 180), saturation: N(1, 0, 4, 0.05), brightness: N(1, 0, 4, 0.05), contrast: N(1, 0, 4, 0.05) }, out: 'p', code: 'float a = radians(hue), c = cos(a), s = sin(a); vec3 k = vec3(0.57735), v = picture.rgb; v = v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); v = mix(vec3(dot(v, vec3(0.299, 0.587, 0.114))), v, saturation) * brightness; return vec4(clamp((v - 0.5) * contrast + 0.5, 0.0, 1.0), picture.a);' },
  recolour: { cat: 'colour', in: { picture: PIC, colour: C([1, 1, 1]), amount: N(1, 0, 1, 0.01) }, out: 'p', code: 'return vec4(mix(picture.rgb, colour, amount), picture.a);' },
  gradient: { cat: 'colour', in: { at: AT, start: C([0.58, 0.455, 0.84]), end: C([0.2, 0.75, 1]), angle: N(90, -180, 180) }, out: 'c', code: 'float t = radians(angle); vec2 d = vec2(cos(t), sin(t)); return mix(start, end, clamp(dot(at - 0.5, d) / (abs(d.x) + abs(d.y)) + 0.5, 0.0, 1.0));' },
  duotone: { cat: 'colour', in: { picture: PIC, dark: C([0.15, 0.08, 0.35]), light: C([1, 0.85, 0.6]) }, out: 'p', code: 'return vec4(mix(dark, light, dot(picture.rgb, vec3(0.299, 0.587, 0.114))), picture.a);' },
  mixer: { cat: 'colour', in: { a: C([0, 0, 0]), b: C([1, 1, 1]), amount: N(0.5, 0, 1, 0.01) }, out: 'c', code: 'return mix(a, b, amount);' },
  fade: { cat: 'colour', in: { picture: PIC, amount: N(1, 0, 1, 0.01) }, out: 'p', code: 'return vec4(picture.rgb, picture.a * clamp(amount, 0.0, 1.0));' },
  layer: { cat: 'colour', in: { front: PIC, back: PIC }, out: 'p', use: ['over'], code: 'return over(front, back);' },
  // ---- numbers
  tones: { cat: 'number', in: { picture: PIC, level: N(0.5, 0, 1, 0.01), softness: N(0.2, 0, 1, 0.01) }, pick: { op: ['dark', 'light'] }, out: 'f', code: (v) => `float l = dot(picture.rgb, vec3(0.299, 0.587, 0.114)), s = softness * 0.5 + 0.002, k = smoothstep(level - s, level + s, l); return ${v.op === 'light' ? 'k' : '1.0 - k'};` },
  cycle: { cat: 'number', in: { speed: N(0.4, -10, 10, 0.05), rest: N(1, 0, 10, 0.1) }, out: 'f', time: true, code: 'return clamp(fract(time * speed) * (1.0 + rest), 0.0, 1.0);' },
  stripes: { cat: 'number', in: { at: AT, width: N(24, 1, 500), angle: N(45, -180, 180), speed: N(0.5, -20, 20, 0.1), softness: N(0.05, 0, 1, 0.01) }, out: 'f', time: true, code: 'float t = radians(angle), k = abs(fract(dot(at * size, vec2(cos(t), sin(t))) / max(width * 2.0, 1.0) - time * speed) - 0.5) * 2.0, s = max(softness, 0.01); return smoothstep(0.5 - s, 0.5 + s, k);' },
  checker: { cat: 'number', in: { at: AT, block: N(24, 1, 500), x: N(0.5, -20, 20, 0.1), y: N(0.5, -20, 20, 0.1) }, out: 'f', time: true, code: 'vec2 q = floor(at * size / max(block, 1.0) - vec2(x, y) * time); return fract((q.x + q.y) * 0.5) * 2.0;' },
  dots: { cat: 'number', in: { at: AT, value: N(0.5, 0, 1, 0.01), spacing: N(12, 2, 200), angle: N(30, -180, 180) }, out: 'f', code: 'float t = radians(angle), c = cos(t), s = sin(t); vec2 p = at * size, q = fract(vec2(c * p.x - s * p.y, s * p.x + c * p.y) / max(spacing, 1.0)) - 0.5; float r = sqrt(clamp(value, 0.0, 1.0)) * 0.72, w = 0.7 / max(spacing, 1.0); return 1.0 - smoothstep(r - w, r + w, length(q));' },
  rays: { cat: 'number', in: { at: AT, x: N(0.5, -1, 2, 0.01), y: N(0.5, -1, 2, 0.01), count: N(12, 1, 60), speed: N(0.05, -5, 5, 0.01), softness: N(0.15, 0, 1, 0.01) }, out: 'f', time: true, code: 'vec2 p = (at - vec2(x, y)) * size; float k = abs(fract(atan(p.y, p.x) / 6.2831853 * floor(count + 0.5) - time * speed * count) - 0.5) * 2.0, s = max(softness, 0.01); return smoothstep(0.5 - s, 0.5 + s, k);' },
  runner: { cat: 'number', in: { at: AT, speed: N(0.35, -5, 5, 0.01), tail: N(0.35, 0.01, 1, 0.01) }, out: 'f', time: true, code: 'vec2 p = (at - 0.5) * size; float k = fract(atan(p.x, -p.y) / 6.2831853 - time * speed); return smoothstep(1.0 - tail, 1.0, k);' },
  flames: { cat: 'number', in: { at: AT, scale: N(40, 2, 500), speed: N(1.2, 0, 10, 0.1), height: N(0.9, 0.05, 3, 0.05) }, out: 'f', time: true, use: ['noise'], code: 'vec2 q = at * size / max(scale, 1.0) + vec2(0.0, time * speed); float n = noise(q) * 0.55 + noise(q * 2.1 + vec2(3.1, time * speed)) * 0.3 + noise(q * 4.3 + 7.7) * 0.15; return clamp(n * 1.5 - (1.0 - at.y) / max(height, 0.05) * 0.9 + 0.25, 0.0, 1.0);' },
  cells: { cat: 'number', in: { at: AT, scale: N(50, 2, 1000), speed: N(0.5, -10, 10, 0.1) }, out: 'f', time: true, use: ['noise'], code: 'vec2 q = at * size / max(scale, 1.0), i = floor(q), f = fract(q); float m = 1.0; for (int y = -1; y <= 1; y++) { for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); float h = hash(i + g), k = hash(i + g + 31.7); m = min(m, length(g + 0.5 + 0.4 * vec2(sin(6.28 * h + time * speed), cos(6.28 * k + time * speed)) - f)); } } return clamp(m, 0.0, 1.0);' },
  sparkles: { cat: 'number', in: { at: AT, scale: N(26, 4, 500), speed: N(0.6, 0, 10, 0.1), amount: N(0.4, 0, 1, 0.01) }, out: 'f', time: true, use: ['noise'], code: 'vec2 q = at * size / max(scale, 1.0), i = floor(q), f = fract(q); float h = hash(i), k = hash(i + 19.3), b = hash(i + 7.7); vec2 d = abs(f - 0.3 - 0.4 * vec2(h, k)); float t = pow(max(0.0, sin((time * speed + b) * 6.2831853)), 6.0), s = 0.012 / (d.x * d.y * 14.0 + 0.012) * (1.0 - smoothstep(0.1, 0.32, length(d))); return h < amount ? clamp(s * t, 0.0, 1.0) : 0.0;' },
  math: { cat: 'number', in: { a: N(1, -1000, 1000, 0.1), b: N(1, -1000, 1000, 0.1) }, pick: { op: ['add', 'subtract', 'multiply', 'divide', 'min', 'max', 'power'] }, out: 'f', code: (v) => `return ${{ add: 'a + b', subtract: 'a - b', multiply: 'a * b', divide: 'a / (abs(b) < 0.0001 ? 0.0001 : b)', min: 'min(a, b)', max: 'max(a, b)', power: 'pow(max(a, 0.0), b)' }[v.op || 'add']};` },
  pulse: { cat: 'number', in: { low: N(0, -1000, 1000, 0.1), high: N(1, -1000, 1000, 0.1), speed: N(1, -20, 20, 0.1) }, out: 'f', time: true, code: 'return mix(low, high, 0.5 - 0.5 * cos(time * speed * 6.2831853));' },
  step: { cat: 'number', in: { value: N(0.5, -1000, 1000, 0.05), from: N(0, -1000, 1000, 0.05), to: N(1, -1000, 1000, 0.05) }, out: 'f', code: 'float k = clamp((value - from) / (abs(to - from) < 0.0001 ? 0.0001 : to - from), 0.0, 1.0); return k * k * (3.0 - 2.0 * k);' },
  clouds: { cat: 'number', in: { at: AT, scale: N(40, 1, 1000), speed: N(0, -10, 10, 0.1) }, out: 'f', time: true, use: ['noise'], code: 'vec2 q = at * size / max(scale, 1.0) + vec2(time * speed, 0.0); return noise(q) * 0.6 + noise(q * 2.1 + 5.2) * 0.3 + noise(q * 4.3 + 9.1) * 0.1;' },
  circle: { cat: 'number', in: { at: AT, x: N(0.5, -1, 2, 0.01), y: N(0.5, -1, 2, 0.01), radius: N(0.5, 0, 3, 0.01), softness: N(0.1, 0, 1, 0.01) }, out: 'f', code: 'float m = max(size.x, size.y), d = length((at - vec2(x, y)) * size) / m; return 1.0 - smoothstep(radius - max(softness, 0.002), radius, d);' },
};
const HELP = {
  over: 'vec4 over(vec4 a, vec4 b) { float k = a.a + b.a * (1.0 - a.a); return vec4((a.rgb * a.a + b.rgb * b.a * (1.0 - a.a)) / max(k, 0.0001), k); }',
  noise: 'float hash(vec2 p) { vec3 q = fract(vec3(p.x, p.y, p.x) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }\nfloat noise(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }',
  soft: 'vec4 soft(sampler2D tex, vec2 at, float far) { vec4 s = src(tex, at); float n = 1.0; for (int i = 1; i < 64; i++) { float r = sqrt(float(i) / 63.0), t = float(i) * 2.3999632, w = exp(-3.5 * r * r); s += src(tex, at + vec2(cos(t), sin(t)) * r * far / size) * w; n += w; } return s / n; }',
};
const TY = { p: 'vec4', c: 'vec3', f: 'float', v: 'vec2' };
/** how a value of one type is used where another is expected */
export const CONV = { pp: (x) => x, cc: (x) => x, ff: (x) => x, vv: (x) => x, pc: (x) => x + '.rgb', pf: (x) => x + '.a', cp: (x) => `vec4(${x}, 1.0)`, fp: (x) => `vec4(vec3(${x}), 1.0)`, fc: (x) => `vec3(${x})`, cf: (x) => `dot(${x}, vec3(0.299, 0.587, 0.114))`, fv: (x) => `vec2(${x})`, vf: (x) => x + '.x' };
export const canLink = (from, to) => !!(LIB[from]?.out && CONV[LIB[from].out + to]);

// ---------------------------------------------------------------- graph
export const gnode = (sh, id) => sh.nodes.find((n) => n.id === id);
export const linkTo = (sh, id, k) => sh.links.find((l) => l.to === id && l.in === k);
const codeField = (sh, pk) => GD.fields(sh.code).find((e) => e.pk === pk)?.f || null;
export const fieldOf = (sh, pk) => { if (sh.code) return codeField(sh, pk); const [id, k] = pk.split('.'), n = gnode(sh, id); return n ? LIB[n.type]?.in[k] || null : null; };
export const defaultOf = (sh, pk) => { if (sh.code) return sh.v?.[pk] ?? codeField(sh, pk)?.d; const [id, k] = pk.split('.'), n = gnode(sh, id); return n?.v[k] ?? fieldOf(sh, pk)?.d; };
/** the fields a layer can set on its own: [{ pk, label, f }] */
let stackLabel = (s, k) => `${s.fx} ${k}`; /** names for the fields of an effect stack */ export const labelStacks = (f) => { stackLabel = f; };
export const exposed = (sh) => sh.code ? GD.fields(sh.code).map((e) => { const q = sh.stack && partOf(sh, e.pk); return q ? { ...e, label: stackLabel(q.step, q.field), f: { ...e.f, ...(e.f.t === 'f' ? { step: q.f.step } : {}) } } : e; }) : sh.nodes.flatMap((n) => Object.entries(n.ex || {}).filter(([k]) => LIB[n.type]?.in[k]?.d !== undefined && !linkTo(sh, n.id, k)).map(([k, label]) => ({ pk: `${n.id}.${k}`, label, f: LIB[n.type].in[k] })));
export const nextId = (sh) => 'g' + (1 + Math.max(0, ...sh.nodes.map((n) => +n.id.slice(1))));
/** would this link make a loop? */
export function loops(sh, from, to) { const seen = new Set(), go = (id) => id === to || (!seen.has(id) && (seen.add(id), sh.links.some((l) => l.to === id && go(l.from)))); return go(from); }
export function connect(sh, from, to, k) { if (!canLink(gnode(sh, from).type, LIB[gnode(sh, to).type].in[k].t) || loops(sh, from, to)) return false; sh.links = sh.links.filter((l) => !(l.to === to && l.in === k)); sh.links.push({ from, to, in: k }); return true; }
/** lines the nodes up in columns, from the inputs to the output */
export function tidy(sh) { if (sh.code) return;
  const depth = new Map(), d = (id) => { if (depth.has(id)) return depth.get(id); depth.set(id, 0); const v = Math.max(-1, ...sh.links.filter((l) => l.from === id).map((l) => d(l.to))) + 1; depth.set(id, v); return v; }; sh.nodes.forEach((n) => d(n.id)); const max = Math.max(...depth.values()), y = {};
  for (const n of [...sh.nodes].sort((a, b) => depth.get(b.id) - depth.get(a.id))) { const c = depth.get(n.id); n.x = 20 + (max - c) * 236; n.y = y[c] ?? 20; y[c] = n.y + 62 + 26 * (Object.keys(LIB[n.type].in).length + (LIB[n.type].pick ? 1 : 0)); }
}

// ---------------------------------------------------------------- graph → steps
/** → { steps: [{ id, type, node, args: [{ ref, t, as } | { param, t } | { at: true }] }], out: ref | null, params: Map pk → field, time, help } : what every engine's writer starts from */
export function compile(sh) {
  if (sh.code) return { steps: [], out: null, params: new Map(GD.fields(sh.code).map((e) => [e.pk, e.f])), time: GD.info(sh.code).time, help: new Set(), code: true };   // code from Godot, not nodes
  const steps = [], done = new Map(), params = new Map(), help = new Set(); let time = false;
  const arg = (n, k, f) => { const l = linkTo(sh, n.id, k), from = l && gnode(sh, l.from); if (from && LIB[from.type]?.out && CONV[LIB[from.type].out + f.t]) return { ref: visit(from), t: LIB[from.type].out, as: f.t }; if (f.t === 'v') return { at: true }; if (f.t === 'p') return { ref: visit(null), t: 'p', as: 'p' }; const pk = `${n.id}.${k}`; params.set(pk, f); return { param: pk, t: f.t }; };
  const visit = (n) => { const id = n?.id || 'base'; if (done.has(id)) return done.get(id); if (!n) n = { id: 'base', type: 'picture', v: {} }; const L = LIB[n.type], args = Object.entries(L.in).map(([k, f]) => arg(n, k, f)), name = 'v_' + id; done.set(id, name); if (L.time) time = true; (L.use || []).forEach((h) => help.add(h)); steps.push({ id: name, type: n.type, node: n, args }); return name; };
  const o = sh.nodes.find((n) => n.type === 'output'), a = o ? arg(o, 'picture', LIB.output.in.picture) : { ref: visit(null), t: 'p', as: 'p' }; return { steps, out: a, params, time, help };
}
/** how far (px) the shader can paint outside the layer. get(pk) = the largest value of a field */
export function reach(sh, get, box) { if (sh.stack) return reachOf(sh, get); if (sh.code) return 0; let m = 0; for (const s of compile(sh).steps) { const L = LIB[s.type]; if (L.ext) m += Math.max(0, L.ext((k) => { const i = Object.keys(L.in).indexOf(k), a = s.args[i]; return a.param ? get(a.param)[0] : Math.min(64, L.in[k].max); }, box)); } return Math.min(512, Math.ceil(m)); }
const num = (v) => { const s = String(+(+v).toFixed(5)); return /[.e]/.test(s) ? s : s + '.0'; };
export const lit = (f, v) => (f.t === 'c' ? `vec3(${v.slice(0, 3).map(num).join(', ')})` : num(v));
const fnName = (s) => (s.type === 'math' ? 'math_' + (s.node.v.op || 'add') : 'fx_' + s.type + (LIB[s.type].pick ? '_' + (s.node.v.op || LIB[s.type].pick.op[0]) : ''));
function code(ir, param, tex, time, declared = '') {
  const fns = new Map(); for (const s of ir.steps) { const L = LIB[s.type]; if (L.uv || fns.has(fnName(s))) continue; const a = [...(L.src ? ['sampler2D tex'] : []), ...(L.time ? ['float time'] : []), ...Object.entries(L.in).map(([k, f]) => `${TY[f.t]} in_${k}`)], raw = typeof L.code === 'function' ? L.code(s.node.v) : L.code, own = new RegExp(`(?<!\\.)\\b(${Object.keys(L.in).join('|') || '-'})\\b`, 'g'); fns.set(fnName(s), `${TY[L.out]} ${fnName(s)}(${a.join(', ')}) { ${raw.replace(own, 'in_$1')} }`); }
  const val = (a) => (a.at ? 'at' : a.param ? param(a.param) : CONV[a.t + a.as](a.ref)), body = ir.steps.map((s) => { const L = LIB[s.type]; return `${TY[L.out]} ${s.id} = ${L.uv ? 'at' : `${fnName(s)}(${[...(L.src ? [tex] : []), ...(L.time ? [time] : []), ...s.args.map(val)].join(', ')})`};`; });
  return { fns: [`vec4 src(sampler2D tex, vec2 at) { vec2 t = (at * size - area.xy) / area.zw; if (t.x < 0.0 || t.y < 0.0 || t.x > 1.0 || t.y > 1.0) return vec4(0.0); return textureLod(tex, t, 0.0); }`, ...['over', 'noise', 'soft'].filter((h) => ir.help.has(h)).map((h) => HELP[h]), ...fns.values()], body, out: val(ir.out) };
}
export const uniformOf = (pk) => 'p_' + pk.replace(/\./g, '_');
/** WebGL 2 fragment shader for the preview and the video: every field is a uniform, so changing a value never rebuilds it */
export function emitGLSL(sh) {
  if (sh.code) return { ir: compile(sh), ...GD.toGLSL(sh, uniformOf) };
  const ir = compile(sh), c = code(ir, uniformOf, 'tex', 'time');
  return { ir, code: `#version 300 es\nprecision highp float; precision highp sampler2D;\nuniform sampler2D tex; uniform vec2 size; uniform vec4 area, tint; uniform float time;\n${[...ir.params].map(([pk, f]) => `uniform ${TY[f.t]} ${uniformOf(pk)};`).join('\n')}\nin vec2 uv; out vec4 result;\n${c.fns.join('\n')}\nvoid main() {\n  vec2 at = (uv * area.zw + area.xy) / size;\n  ${c.body.join('\n  ')}\n  vec4 o = ${c.out}; o = clamp(o, 0.0, 1.0) * tint; result = vec4(o.rgb * o.a, o.a);\n}\n` };
}
const RESERVED = /^(size|area|tex|at|time|src|over|noise|soft|hash|far|tint|uniform|varying|const|void|bool|int|float|vec[234]|mat[234]|sampler2D|if|else|for|while|return|true|false|in|out|inout|fract|mix|sin|cos|texture|discard|v_\w+|in_\w+|\w{1,2}|fx_\w+|math_\w+)$/;
/** the names of the exposed fields in Godot: Map pk → name */
export function godotNames(sh) { if (sh.code) return new Map(GD.fields(sh.code).map(({ pk }) => [pk, pk.slice(2).replace('.', ':').replace(/:a$/, ':a')])); const m = new Map(), taken = new Set(); for (const { pk, label } of exposed(sh)) { let b = label.normalize('NFKD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'value'; if (/^\d/.test(b)) b = 'v' + b; if (RESERVED.test(b)) b += '_value'; let s = b, i = 2; while (taken.has(s)) s = `${b}_${i++}`; taken.add(s); m.set(pk, s); } return m; }
/** Godot 4 canvas_item shader, for a SubViewportContainer: its TEXTURE is the layer (with everything inside it), colours already multiplied by alpha */
export function emitGodot(sh, { add = false } = {}) {
  if (sh.code) return GD.toGodot(sh, GD.credit(sh.source), add);
  const ir = compile(sh), names = godotNames(sh), c = code(ir, (pk) => names.get(pk) || lit(ir.params.get(pk), defaultOf(sh, pk)), 'TEXTURE', 'TIME');
  const U = exposed(sh).filter(({ pk }) => ir.params.has(pk)).map(({ pk, f }) => `uniform ${TY[f.t]} ${names.get(pk)}${f.t === 'c' ? ' : source_color' : ` : hint_range(${num(f.min)}, ${num(f.max)}, ${num(f.step / 10)})`} = ${lit(f, defaultOf(sh, pk))};`);
  return `// ${sh.name.replace(/[\r\n]/g, ' ')} - made with Ladle (Kitchen Suite)\nshader_type canvas_item;\n${add ? 'render_mode blend_add;\n' : ''}\n${U.join('\n')}${U.length ? '\n\n' : ''}// set by Ladle: the layer's box, and the area of the picture around it, in pixels\nuniform vec2 size = vec2(100.0);\nuniform vec4 area = vec4(0.0, 0.0, 100.0, 100.0);\n\n${c.fns.map(pretty).join('\n\n')}\n\nvarying vec4 tint;\n\nvoid vertex() {\n\ttint = COLOR;\n}\n\nvoid fragment() {\n\tvec2 at = (UV * area.zw + area.xy) / size;\n\t${c.body.join('\n\t')}\n\tCOLOR = clamp(${c.out}, 0.0, 1.0) * tint;\n}\n`;
}

/** the common shading language → HLSL */
function hlsl(s) {
  s = s.replace(/\bsampler2D tex\b/g, 'Texture2D tex, SamplerState texS').replace(/\b(src|soft)\(tex,/g, '$1(tex, texS,').replace(/\b(fx_\w+)\(tex\b/g, '$1(tex, texS').replace(/\bmix\(/g, 'lerp(').replace(/\bfract\(/g, 'frac(').replace(/\batan\(/g, 'atan2(').replace(/textureLod\(tex, /g, 'Texture2DSampleLevel(tex, texS, ').replace(/\bvec([234])\b/g, 'float$1');
  for (let i = 0; (i = s.indexOf('float', i)) >= 0; i++) { const m = /^float([234])\(/.exec(s.slice(i, i + 7)); if (!m) continue; let d = 0, j = i + 6, one = true; for (; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')' && !--d) break; else if (s[j] === ',' && d === 1) one = false; } if (one) s = `${s.slice(0, i)}((float${m[1]})(${s.slice(i + 7, j)}))${s.slice(j + 1)}`; }   // vec3(x) is a cast there
  return s;
}
/** Unreal: the code of a Custom node in a User Interface material. Ladle works with sRGB colours and Unreal with linear ones, so it converts on the way in and out.
 *  → { code, params: [{ name, pk, colour, min, max }] }; inputs: UV, Tex, Size, Area, Tint, Pre (1 = the picture comes from a Retainer Box), Vertex, Seconds and P_<name> */
export function emitUnreal(sh, { add = false } = {}) {
  if (sh.code) { const u = toUnreal(sh, GD.fields(sh.code).map(({ pk, f }) => ({ name: pk.slice(2).replace(/\./g, '_').replace(/_a$/, pk.endsWith('.a') ? '_opacity' : '_a'), pk, colour: f.t === 'c', min: f.min, max: f.max })), add); return { ...u, code: `// ${sh.name.replace(/[\r\n]/g, ' ')} - made with Ladle (Kitchen Suite)${sh.source ? '\n// ' + GD.credit(sh.source).replace(/[\r\n]/g, ' ') : ''}\n${u.code}` }; }
  const ir = compile(sh), names = godotNames(sh), c = code(ir, (pk) => (names.has(pk) ? 'P_' + names.get(pk) : lit(ir.params.get(pk), defaultOf(sh, pk))), 'tex', 'time'), P = exposed(sh).filter(({ pk }) => ir.params.has(pk)).map(({ pk, f }) => ({ name: names.get(pk), pk, colour: f.t === 'c', min: f.min, max: f.max }));
  const fns = c.fns.map((f, i) => (i ? hlsl(f) : 'float4 src(Texture2D tex, SamplerState texS, float2 at) { float2 t = (at * size - area.xy) / area.zw; if (t.x < 0.0 || t.y < 0.0 || t.x > 1.0 || t.y > 1.0) return ((float4)(0.0)); float4 c = Texture2DSampleLevel(tex, texS, t, 0.0); return float4(toScreen(c.rgb) * (pre > 0.5 ? 1.0 : c.a), c.a); }'));
  return { params: P, time: ir.time, code: `// ${sh.name.replace(/[\r\n]/g, ' ')} - made with Ladle (Kitchen Suite)
struct FLadle {
  float2 size; float4 area; float pre;
  float3 toScreen(float3 c) { c = max(c, 0.0); return lerp(c * 12.92, 1.055 * pow(max(c, 0.00001), 0.4166667) - 0.055, step(0.0031308, c)); }
  float3 toLight(float3 c) { c = max(c, 0.0); return lerp(c / 12.92, pow((c + 0.055) / 1.055, 2.4), step(0.04045, c)); }
${fns.map((f) => '  ' + f.replace(/\n/g, '\n  ')).join('\n')}
  float4 run(Texture2D tex, SamplerState texS, float2 at, float time${P.map((p) => `, float${p.colour ? 3 : ''} P_${p.name}`).join('')}) {
    ${c.body.map(hlsl).join('\n    ')}
    return ${hlsl(c.out)};
  }
};
FLadle L; L.size = Size.xy; L.area = Area; L.pre = Pre;
float4 o = L.run(Tex, TexSampler, (UV * Area.zw + Area.xy) / Size.xy, Seconds${P.map((p) => (p.colour ? `, L.toScreen(P_${p.name}.rgb)` : `, P_${p.name}`)).join('')});
o = clamp(o, 0.0, 1.0); o.rgb *= Tint.rgb;
float3 light = L.toLight(o.rgb) * Vertex.rgb; float alpha = o.a * Vertex.a;
return ${add === 'mul' ? 'float4(L.toLight(lerp((float3)(1.0), L.toScreen(light), alpha)), 1.0)' : add ? 'float4(L.toLight(L.toScreen(light) * alpha), 0.0)' : 'float4(light, alpha)'};
` };
}

/** one statement for each line, for people who open the file */
function pretty(fn) { let o = '', d = 0, ind = 0; for (let i = 0; i < fn.length; i++) { const c = fn[i]; if (c === '(') d++; if (c === ')') d--; if (c === '{') { ind++; o += '{\n' + '\t'.repeat(ind); while (fn[i + 1] === ' ') i++; } else if (c === '}') { ind--; o = o.replace(/\s+$/, '') + '\n' + '\t'.repeat(ind) + '}'; if (ind && !/^\s*\}/.test(fn.slice(i + 1))) o += '\n' + '\t'.repeat(ind); while (fn[i + 1] === ' ') i++; } else if (c === ';' && !d) { o += ';\n' + '\t'.repeat(ind); while (fn[i + 1] === ' ') i++; } else o += c; } return o; }

// ---------------------------------------------------------------- ready-made shaders: chains of [type, values, exposed fields]
const X = (...k) => k;
export const PRESETS = {
  outline: [['outline', { width: 6 }, X('width', 'colour')]], glow: [['glow', {}, X('radius', 'strength', 'colour')]], shadow: [['shadow', {}, X('x', 'y', 'blur', 'opacity', 'colour')]], blur: [['blur', {}, X('radius')]],
  gradient: [['gradient', {}, X('start', 'end', 'angle')], ['recolour', {}, X('amount')]], shine: [['shine', {}, X('where', 'angle', 'strength', 'colour')]], dissolve: [['dissolve', {}, X('amount', 'scale', 'colour')]],
  wipe: [['wipe', {}, X('amount', 'angle', 'softness')]], dial: [['dial', {}, X('amount', 'start')]], wave: [['wave', {}, X('amount', 'length', 'speed')], ['picture']], pixelate: [['pixels', {}, X('block')], ['picture']],
  glitch: [['ripple', { amount: 6, scale: 12, speed: 6 }, X('amount')], ['split', { amount: 5 }, X('amount')]], hologram: [['wave', { amount: 2, length: 40, angle: 90 }], ['picture'], ['recolour', { colour: [0.35, 0.9, 1], amount: 0.7 }, X('colour', 'amount')], ['scanlines', {}, X('strength', 'speed')], ['glow', { radius: 16, strength: 0.6, colour: [0.35, 0.9, 1] }]], adjust: [['adjust', {}, X('hue', 'saturation', 'brightness', 'contrast')]],
  // more than a chain: { g: [[name, type, values, exposed fields]], l: [[from, to, input]] }; the last node goes to the output
  flow_dark: { g: [['p', 'picture'], ['f', 'flow', {}, X('start', 'middle', 'end', 'angle', 'bands', 'speed')], ['t', 'tones', { op: 'dark' }, X('level', 'softness')], ['r', 'recolour']], l: [['p', 't', 'picture'], ['p', 'r', 'picture'], ['f', 'r', 'colour'], ['t', 'r', 'amount']] },
  flow_light: { g: [['p', 'picture'], ['f', 'flow', {}, X('start', 'middle', 'end', 'angle', 'bands', 'speed')], ['t', 'tones', { op: 'light' }, X('level', 'softness')], ['r', 'recolour']], l: [['p', 't', 'picture'], ['p', 'r', 'picture'], ['f', 'r', 'colour'], ['t', 'r', 'amount']] },
  flow: { g: [['p', 'picture'], ['f', 'flow', {}, X('start', 'middle', 'end', 'angle', 'bands', 'speed')], ['r', 'recolour', {}, X('amount')]], l: [['p', 'r', 'picture'], ['f', 'r', 'colour']] },
  rainbow: { g: [['p', 'picture'], ['f', 'rainbow', {}, X('angle', 'bands', 'speed')], ['r', 'recolour', { amount: 0.6 }, X('amount')]], l: [['p', 'r', 'picture'], ['f', 'r', 'colour']] },
  duotone: [['duotone', {}, X('dark', 'light')]], grey: [['adjust', { saturation: 0 }, X('saturation', 'brightness', 'contrast')]], rim: [['rim', { colour: [0.58, 0.455, 0.84] }, X('width', 'strength', 'colour')]], vignette: [['vignette', {}, X('amount', 'radius', 'colour')]],
  shine_loop: { g: [['p', 'picture'], ['c', 'cycle', {}, X('speed', 'rest')], ['s', 'shine', {}, X('angle', 'width', 'strength', 'colour')]], l: [['p', 's', 'picture'], ['c', 's', 'where']] },
  border_run: { g: [['p', 'picture'], ['n', 'runner', {}, X('speed', 'tail')], ['m', 'math', { op: 'multiply', b: 3 }], ['r', 'rim', { width: 10, colour: [0.5, 0.95, 1] }, X('width', 'colour')]], l: [['p', 'r', 'picture'], ['n', 'm', 'a'], ['m', 'r', 'strength']] },
  pulse_glow: { g: [['p', 'picture'], ['u', 'pulse', { low: 0.3, high: 2 }, X('low', 'high', 'speed')], ['g', 'glow', { radius: 30 }, X('radius', 'colour')]], l: [['p', 'g', 'picture'], ['u', 'g', 'strength']] },
  sparkle: { g: [['p', 'picture'], ['s', 'sparkles', {}, X('scale', 'speed', 'amount')], ['r', 'recolour', { colour: [1, 0.8, 0.25] }, X('colour')]], l: [['p', 'r', 'picture'], ['s', 'r', 'amount']] },
  rays: { g: [['p', 'picture'], ['s', 'rays', {}, X('count', 'speed', 'softness')], ['m', 'mixer', { a: [0.35, 0.2, 0.6], b: [0.58, 0.455, 0.84] }, X('a', 'b')], ['r', 'recolour', {}, X('amount')]], l: [['p', 'r', 'picture'], ['s', 'm', 'amount'], ['m', 'r', 'colour']] },
  ripple: [['ripple', { amount: 6 }, X('amount', 'scale', 'speed')], ['picture']], swirl: [['swirl', {}, X('strength', 'radius')], ['picture']], heat: [['ripple', { amount: 3, scale: 24, speed: 2.5 }, X('amount', 'scale', 'speed')], ['picture']],
  flag: { g: [['w', 'wave', { amount: 10, length: 220, speed: 0.6 }, X('amount', 'length', 'speed')], ['p', 'picture']], l: [['w', 'p', 'at']] },
  crt: { g: [['s', 'split', { amount: 1.5 }, X('amount')], ['l', 'scanlines', { spacing: 4, strength: 0.35, speed: 1 }, X('spacing', 'strength')], ['g', 'grain', { amount: 0.08 }], ['v', 'vignette', { amount: 0.7 }]], l: [['s', 'l', 'picture'], ['l', 'g', 'picture'], ['g', 'v', 'picture']] },
  dither: { g: [['x', 'pixels', { block: 2 }], ['p', 'picture'], ['d', 'dither', {}, X('block', 'levels')]], l: [['x', 'p', 'at'], ['p', 'd', 'picture']] }, posterize: [['posterize', {}, X('levels')]], grain: [['grain', {}, X('amount', 'speed')]],
  halftone: { g: [['p', 'picture'], ['t', 'tones', { op: 'dark', softness: 1 }], ['d', 'dots', {}, X('spacing', 'angle')], ['m', 'mixer', { a: [1, 0.96, 0.88], b: [0.12, 0.1, 0.2] }, X('a', 'b')], ['r', 'recolour']], l: [['p', 't', 'picture'], ['t', 'd', 'value'], ['d', 'm', 'amount'], ['p', 'r', 'picture'], ['m', 'r', 'colour']] },
  stripes: { g: [['p', 'picture'], ['s', 'stripes', {}, X('width', 'angle', 'speed')], ['m', 'mixer', { a: [0.35, 0.2, 0.6], b: [0.58, 0.455, 0.84] }, X('a', 'b')], ['r', 'recolour', {}, X('amount')]], l: [['p', 'r', 'picture'], ['s', 'm', 'amount'], ['m', 'r', 'colour']] },
  checker: { g: [['p', 'picture'], ['s', 'checker', {}, X('block', 'x', 'y')], ['m', 'mixer', { a: [0.13, 0.12, 0.2], b: [0.25, 0.22, 0.4] }, X('a', 'b')], ['r', 'recolour', {}, X('amount')]], l: [['p', 'r', 'picture'], ['s', 'm', 'amount'], ['m', 'r', 'colour']] },
  fire: { g: [['p', 'picture'], ['s', 'flames', {}, X('scale', 'speed', 'height')], ['m', 'ramp', {}, X('start', 'middle', 'end')], ['r', 'recolour', {}, X('amount')]], l: [['p', 'r', 'picture'], ['s', 'm', 'value'], ['m', 'r', 'colour']] },
  plasma: { g: [['p', 'picture'], ['w', 'ripple', { amount: 60, scale: 90, speed: 0.4 }], ['f', 'flow', { bands: 2, speed: 0.1 }, X('start', 'middle', 'end', 'speed')], ['r', 'recolour', {}, X('amount')]], l: [['p', 'r', 'picture'], ['w', 'f', 'at'], ['f', 'r', 'colour']] },
  smoke: { g: [['p', 'picture'], ['s', 'clouds', { scale: 60, speed: 0.3 }, X('scale', 'speed')], ['m', 'ramp', { start: [0.1, 0.1, 0.16], middle: [0.3, 0.3, 0.42], end: [0.75, 0.75, 0.85] }, X('start', 'middle', 'end')], ['r', 'recolour', {}, X('amount')]], l: [['p', 'r', 'picture'], ['s', 'm', 'value'], ['m', 'r', 'colour']] },
  water: { g: [['w', 'ripple', { amount: 4, scale: 50, speed: 0.5 }], ['p', 'picture'], ['s', 'cells', { scale: 46, speed: 1 }, X('scale', 'speed')], ['k', 'step', { from: 0.45, to: 0.95 }], ['m', 'mixer', { a: [0.1, 0.45, 0.8], b: [0.75, 0.97, 1] }, X('a', 'b')], ['r', 'recolour', { amount: 0.85 }, X('amount')]], l: [['w', 'p', 'at'], ['w', 's', 'at'], ['p', 'r', 'picture'], ['s', 'k', 'value'], ['k', 'm', 'amount'], ['m', 'r', 'colour']] },
};
/** the library window's groups */
export const LIBRARY = { colour: X('flow_dark', 'flow_light', 'flow', 'gradient', 'rainbow', 'duotone', 'adjust', 'grey'), light: X('glow', 'pulse_glow', 'shine', 'shine_loop', 'border_run', 'rim', 'sparkle', 'outline', 'shadow'), move: X('wave', 'flag', 'ripple', 'heat', 'swirl', 'blur', 'glitch'), show: X('dissolve', 'wipe', 'dial'), pattern: X('stripes', 'checker', 'rays', 'fire', 'water', 'smoke', 'plasma'), retro: X('pixelate', 'dither', 'crt', 'halftone', 'posterize', 'grain', 'vignette', 'hologram') };
/** label(type, field) gives the exposed fields their name */
export function fromPreset(key, name, id, label = (t, k) => k) {
  const sh = { id, name, nodes: [], links: [] }, add = (type, v = {}, ex = []) => { const n = { id: nextId(sh), type, x: 0, y: 0, v: structuredClone(v), ex: Object.fromEntries(ex.map((k) => { const b = label(type, k), taken = new Set(exposed(sh).map((e) => e.label)); let l = b, i = 2; while (taken.has(l)) l = `${b} ${i++}`; return [k, l]; })) }; sh.nodes.push(n); return n; }; let last = null, at = null; const G = PRESETS[key];
  if (G?.g) { const N = new Map(); for (const [k, ...a] of G.g) N.set(k, add(...a)); for (const [a, b, k] of G.l) sh.links.push({ from: N.get(a).id, to: N.get(b).id, in: k }); const end = N.get(G.g.at(-1)[0]), o = add('output'); sh.links.push({ from: end.id, to: o.id, in: 'picture' }); tidy(sh); return sh; }
  for (const s of PRESETS[key] || []) { const n = add(...s), L = LIB[n.type]; if (last && L.in.picture && LIB[last.type].out === 'p') sh.links.push({ from: last.id, to: n.id, in: 'picture' }); if (last && L.in.colour && LIB[last.type].out === 'c') sh.links.push({ from: last.id, to: n.id, in: 'colour' }); if (at && L.in.at) sh.links.push({ from: at.id, to: n.id, in: 'at' }); if (L.out === 'v') at = n; else last = n; }
  if (!last || !sh.nodes.some((n) => LIB[n.type].src || LIB[n.type].in.picture)) { const p = add('picture'); last = last || p; }
  const first = sh.nodes.find((n) => LIB[n.type].in.picture && !linkTo(sh, n.id, 'picture')); if (first) { const p = add('picture'); if (at) sh.links.push({ from: at.id, to: p.id, in: 'at' }); sh.links.push({ from: p.id, to: first.id, in: 'picture' }); }
  const o = add('output'); sh.links.push({ from: last.id, to: o.id, in: 'picture' }); tidy(sh); return sh;
}
