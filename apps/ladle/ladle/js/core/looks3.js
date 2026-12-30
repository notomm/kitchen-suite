// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// How a 3D object looks: every look is a Godot spatial shader (no DOM). The preview (stage.js) turns the code into WebGL, Godot gets it as it is, Unreal gets it as HLSL
// that does its own light, so the three show the same picture. A look = { look: 'model' (the materials of its file) | a name below | 'code', code, v: { uniform: value } }.
import { info, fields } from './gdshader.js';
const HEAD = 'shader_type spatial;\n';
export const LOOKS = {
  std: { code: HEAD + `uniform vec4 colour : source_color = vec4(0.58, 0.455, 0.84, 1.0);
uniform float metallic : hint_range(0, 1) = 0.0;
uniform float roughness : hint_range(0, 1) = 0.5;
uniform vec4 glow : source_color = vec4(1.0, 0.6, 0.3, 1.0);
uniform float glow_strength : hint_range(0, 8) = 0.0;
uniform vec4 own_colour : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, hint_default_white;
void fragment() {
	vec4 t = texture(texture_albedo, UV);
	ALBEDO = colour.rgb * own_colour.rgb * t.rgb * COLOR.rgb;
	METALLIC = metallic;
	ROUGHNESS = roughness;
	EMISSION = glow.rgb * glow_strength;
}
` },
  flat: { code: HEAD + `render_mode unshaded;
uniform vec4 colour : source_color = vec4(0.58, 0.455, 0.84, 1.0);
uniform vec4 own_colour : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, hint_default_white;
void fragment() {
	ALBEDO = colour.rgb * own_colour.rgb * texture(texture_albedo, UV).rgb * COLOR.rgb;
}
` },
  toon: { code: HEAD + `render_mode specular_disabled, ambient_light_disabled;
uniform vec4 colour : source_color = vec4(0.9, 0.2, 0.25, 1.0);
uniform vec4 shade : source_color = vec4(0.45, 0.25, 0.55, 1.0);
uniform float edge : hint_range(0, 1) = 0.5;
uniform float softness : hint_range(0, 0.5) = 0.02;
uniform float rim : hint_range(0, 1) = 0.3;
uniform vec4 rim_colour : source_color = vec4(1.0, 0.9, 0.8, 1.0);
uniform vec4 own_colour : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, hint_default_white;
void fragment() {
	ALBEDO = colour.rgb * own_colour.rgb * texture(texture_albedo, UV).rgb * COLOR.rgb;
	float f = 1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	float r = step(1.0 - rim, f) * step(0.001, rim);
	EMISSION = mix(ALBEDO * shade.rgb, rim_colour.rgb, r);
	ALBEDO *= 1.0 - r;
}
void light() {
	// colours are in linear light in Forward+ and Mobile, and not in Compatibility
	vec3 dark = OUTPUT_IS_SRGB ? pow(shade.rgb, vec3(2.2)) : shade.rgb;
	float l = dot(NORMAL, LIGHT) * 0.5 + 0.5;
	DIFFUSE_LIGHT += (1.0 - dark) * smoothstep(edge - softness, edge + softness + 0.0001, l) * min(ATTENUATION, 1.0) * LIGHT_COLOR / PI;
}
` },
  halftone: { code: HEAD + `render_mode specular_disabled, ambient_light_disabled;
uniform vec4 colour : source_color = vec4(0.95, 0.1, 0.15, 1.0);
uniform vec4 ink : source_color = vec4(0.03, 0.02, 0.05, 1.0);
uniform float dots : hint_range(10, 200) = 70.0;
uniform float dark : hint_range(0, 2) = 0.9;
uniform vec4 own_colour : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, hint_default_white;
varying float grid;
void fragment() {
	vec2 p = mat2(vec2(0.866, 0.5), vec2(-0.5, 0.866)) * vec2(SCREEN_UV.x * VIEWPORT_SIZE.x / VIEWPORT_SIZE.y, SCREEN_UV.y) * dots;
	grid = length(fract(p) - 0.5);
	ALBEDO = colour.rgb * own_colour.rgb * texture(texture_albedo, UV).rgb;
	EMISSION = ink.rgb;
}
void light() {
	float l = clamp(dot(NORMAL, LIGHT), 0.0, 1.0) * ATTENUATION;
	DIFFUSE_LIGHT += smoothstep(-0.05, 0.05, grid - (1.0 - l) * 0.7 * dark) / PI * LIGHT_COLOR;
}
` },
  threshold: { code: HEAD + `render_mode specular_disabled, ambient_light_disabled;
uniform vec4 light_colour : source_color = vec4(0.97, 0.95, 0.88, 1.0);
uniform vec4 dark_colour : source_color = vec4(0.04, 0.03, 0.07, 1.0);
uniform float level : hint_range(0, 1) = 0.45;
uniform float softness : hint_range(0, 0.5) = 0.005;
uniform float picture : hint_range(0, 1) = 0.7;
uniform vec4 own_colour : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, hint_default_white;
varying float tone;
void fragment() {
	vec3 t = own_colour.rgb * texture(texture_albedo, UV).rgb;
	float b = dot(t, vec3(0.299, 0.587, 0.114));
	tone = mix(1.0, OUTPUT_IS_SRGB ? b : pow(b, 0.4545), picture);
	ALBEDO = max(light_colour.rgb - dark_colour.rgb, vec3(0.0));
	EMISSION = dark_colour.rgb;
}
void light() {
	float l = (dot(NORMAL, LIGHT) * 0.5 + 0.5) * min(ATTENUATION, 1.0) * tone;
	DIFFUSE_LIGHT += smoothstep(level - softness, level + softness + 0.0001, l) * LIGHT_COLOR / PI;
}
` },
  glow: { code: HEAD + `render_mode unshaded, cull_disabled, depth_draw_never;
uniform vec4 colour : source_color = vec4(0.25, 0.85, 1.0, 1.0);
uniform float power : hint_range(0.5, 8) = 2.0;
uniform float strength : hint_range(0, 4) = 1.2;
uniform float core : hint_range(0, 1) = 0.1;
void fragment() {
	float f = pow(1.0 - abs(dot(NORMAL, VIEW)), power);
	ALBEDO = colour.rgb;
	ALPHA = clamp(f * strength + core, 0.0, 1.0);
}
` },
  hologram: { code: HEAD + `render_mode unshaded, depth_draw_never;
uniform vec4 colour : source_color = vec4(0.2, 0.9, 1.0, 1.0);
uniform float lines : hint_range(5, 200) = 60.0;
uniform float speed : hint_range(-4, 4) = 0.6;
uniform float flicker : hint_range(0, 1) = 0.15;
uniform vec4 own_colour : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, hint_default_white;
void fragment() {
	float f = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 1.5);
	float s = step(0.5, fract(SCREEN_UV.y * lines - TIME * speed));
	ALBEDO = colour.rgb;
	ALPHA = clamp((0.2 + f + 0.25 * dot(own_colour.rgb * texture(texture_albedo, UV).rgb, vec3(0.333))) * mix(0.45, 1.0, s) * (1.0 - flicker * step(0.92, fract(sin(floor(TIME * 24.0) * 91.7) * 437.5))), 0.0, 1.0);
}
` },
  dissolve: { code: HEAD + `render_mode cull_disabled;
uniform vec4 colour : source_color = vec4(0.58, 0.455, 0.84, 1.0);
uniform float amount : hint_range(0, 1) = 0.35;
uniform float size : hint_range(0.5, 20) = 4.0;
uniform vec4 edge_colour : source_color = vec4(1.0, 0.45, 0.1, 1.0);
uniform float edge : hint_range(0, 0.3) = 0.06;
uniform vec4 own_colour : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, hint_default_white;
varying vec3 at;
float hash(vec3 p) {
	p = fract(p * 0.3183099 + 0.1);
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
	vec3 i = floor(x);
	vec3 f = fract(x);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void vertex() {
	at = VERTEX;
}
void fragment() {
	float n = noise(at * size) * 0.98 + 0.01;
	if (n < amount) {
		discard;
	}
	float e = step(n, amount + edge) * step(0.001, amount);
	ALBEDO = colour.rgb * own_colour.rgb * texture(texture_albedo, UV).rgb * COLOR.rgb * (1.0 - e);
	EMISSION = edge_colour.rgb * e;
}
` },
};
/** the materials of a model's own file, for Unreal: kind = 'solid' | 'cut' (holes) | 'clear' (glass), both = seen from behind too */
export const fileLook = (kind, both = false) => HEAD + `${both ? 'render_mode cull_disabled;\n' : ''}uniform float metal = 0.0;
uniform float rough = 1.0;
uniform vec4 emit : source_color = vec4(0.0);
uniform float cut = 0.5;
uniform vec4 own_colour : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, hint_default_white;
void fragment() {
	vec4 t = texture(texture_albedo, UV) * own_colour * COLOR;
	ALBEDO = t.rgb;
	METALLIC = metal;
	ROUGHNESS = rough;
	EMISSION = emit.rgb;${kind === 'solid' ? '' : '\n\tALPHA = t.a;'}${kind === 'cut' ? '\n\tALPHA_SCISSOR_THRESHOLD = cut;' : ''}
}
`;
export const START = `shader_type spatial;

uniform vec4 colour : source_color = vec4(0.58, 0.455, 0.84, 1.0);

void fragment() {
	ALBEDO = colour.rgb;
}
`;
export const codeOf = (m) => (m?.look === 'code' ? m.code || START : LOOKS[m?.look]?.code || null);
export const lookFields = (m) => (codeOf(m) ? fields(codeOf(m)).filter((f) => !f.pk.startsWith('u.own_colour')) : []);
export const lookValue = (m, pk) => { const e = lookFields(m).find((f) => f.pk === pk); const v = m.v?.[pk] ?? e?.f.d ?? 0; return Array.isArray(v) ? v : [v]; };
/** own_colour and texture_albedo are filled in by themselves, with what the model's own material has */
/** the uniforms whole: [{ u, v: [numbers] }] with get(pk) → [numbers] */
export const uniformValues = (code, get) => info(code).uniforms.filter((u) => u.kind === 'value' && u.name !== 'own_colour').map((u) => { const k = 'u.' + u.name; return { u, v: u.colour ? [...get(k), ...(u.type === 'vec4' ? get(k + '.a') : [])] : u.def.length > 1 ? u.def.map((_, i) => get(`${k}.${'xyzw'[i]}`)[0]) : get(k) }; });
export const modes = (code) => { const c = code.replace(/\/\/[^\n]*/g, ''), m = /\brender_mode\s+([^;]*);/.exec(c)?.[1] || ''; const has = (w) => new RegExp(`\\b${w}\\b`).test(m); return { unshaded: has('unshaded'), add: has('blend_add'), mul: has('blend_mul'), both: has('cull_disabled'), back: has('cull_front'), noDepthWrite: has('depth_draw_never'), noDepth: has('depth_test_disabled'), noSpec: has('specular_disabled'), noAmbient: has('ambient_light_disabled'), world: has('world_vertex_coords'), alpha: /\bALPHA\b/.test(c), light: /\bvoid\s+light\s*\(/.test(c), time: /\bTIME\b/.test(c), vertex: /\bvoid\s+vertex\s*\(/.test(c) }; };
/** Godot 3 names; throws the type when the code is not for 3D */
export function adapt3(code) { let c = code.replace(/\r\n?/g, '\n').trim(); const t = info(c).type; if (t !== 'spatial') throw new Error(t || 'none'); return c.replace(/\bhint_(color|albedo)\b/g, 'source_color').replace(/\bhint_white\b/g, 'hint_default_white').replace(/\bhint_black(_albedo)?\b/g, 'hint_default_black').replace(/\bCAMERA_MATRIX\b/g, 'INV_VIEW_MATRIX').replace(/\bINV_CAMERA_MATRIX\b/g, 'VIEW_MATRIX').replace(/\bWORLD_MATRIX\b/g, 'MODEL_MATRIX').replace(/\bNORMALMAP\b/g, 'NORMAL_MAP').replace(/\bTRANSMISSION\b/g, 'BACKLIGHT'); }
