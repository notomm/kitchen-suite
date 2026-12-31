// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Export to Godot 4: a project folder that opens as is. The scene is a .tscn written by hand in
// Godot's text format: Diffuser's nodes are Godot's nodes, so particles, lights, cameras, primitive
// meshes, materials, .gdshader shaders, the AnimationPlayer and the WorldEnvironment are 1:1.
// Imported models go in as .glb; gas simulations become a flipbook volume; baked lighting a light map.
import { giSettings, sceneBounds } from '../lightingui.js';
import { adjustOn, SHADER_LICENSES, creditLine } from '../screenfx.js';
import { imageBytes } from '../pbr.js';
import * as THREE from 'three';
import { godotStandardMaterial } from '../pbrio.js';
import { applyOverrides } from '../pbr.js';
import { P, node, nodes } from '../doc.js';
import { PROPS, splitBezierProp, clipNames } from '../anim.js';
import { effectiveProps } from '../graph.js';
import { spriteTexture } from '../particles.js';
import { spritePNG, projectSprites } from '../sprites.js';
import { hdriSettings, hdriBytes } from '../hdri.js';
import { postSettings } from '../post.js';
// Godot's panorama faces -Z at its centre, three.js's +X: the same picture needs this extra yaw
export const HDRI_YAW_GODOT = 90;
import { shaderCode, parseGdshader } from '../whisk/fx.js';
import { TEX } from '../whisk/textures.js';
import { instantiate, clipsOf } from '../importers.js';
import { customShape, isCutter, shapeOBJ } from '../text3d.js';
import { settleShapes, contentOf as shapeContent, lightmapTargets, currentLightmap, colliderNodes, colliderTris } from '../viewport.js';
import { gasFrames, liquidFrames } from '../bake.js';
import { liquidFrameGroup } from './scene3.js';
import { OutDir, safeFile, exportNames, nodePath, localMatrix, godotTransform, canvasPNG, rgbaPNG, writeEXR } from './common.js';
import { glb, exportable } from './gltf.js';
import { lightmapFloats } from '../lightmap.js';
import { cloudSettings, godotSkyShader } from '../clouds.js';
import { godotFur } from './furexport.js';
import { godotScatter } from './scatterexport.js';
import { godotSoftExtras, godotClothProps, godotSoftScene, godotBakedSoft } from './godotsoft.js';
import { clothOn, cloth } from '../softbody.js';

const num = (v) => { const r = +(+v).toFixed(6); return Number.isInteger(r) ? r + '.0' : String(r); };
const V3 = (a) => `Vector3(${a.map(num).join(', ')})`;
const V2 = (a) => `Vector2(${a.map(num).join(', ')})`;
const str = (s) => JSON.stringify(String(s));
function rgba(hex, a = 1, mul = 1) { const c = new THREE.Color(hex || '#ffffff'); return `Color(${[c.r * mul, c.g * mul, c.b * mul, a].map(num).join(', ')})`; }
// THREE.Color stores linear values; Godot colours in .tscn are sRGB, so read hex directly
function srgb(hex) { const h = (hex || '#ffffff').replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); }
const C = (hex, a = 1, mul = 1) => { const c = srgb(hex); return `Color(${[c[0] * mul, c[1] * mul, c[2] * mul, a].map(num).join(', ')})`; };

const LIGHTMAP_SHADER = `// Diffuser: baked lighting (light map on UV2). The light of the scene is inside the light map.
shader_type spatial;
render_mode unshaded, cull_back;
uniform sampler2D lightmap : filter_linear, repeat_disable, hint_default_black;
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap, hint_default_white;
uniform vec4 albedo : source_color = vec4(1.0);
uniform vec3 emission : source_color = vec3(0.0);
uniform float emission_energy = 1.0;
uniform float energy = 1.0;
void fragment() {
\tvec4 a = texture(albedo_tex, UV) * albedo;
\tvec3 irradiance = texture(lightmap, UV2).rgb;
\tALBEDO = a.rgb * irradiance * energy / PI + emission * emission_energy;
}
`;
const LIGHTMAP_SCRIPT = `@tool
extends Node3D
## Diffuser: gives every mesh under this node the baked light map (UV2), keeping its colour and texture.
@export var lightmap: Texture2D
@export var energy := 1.0
const SHADER = preload("res://diffuser/shaders/diffuser_lightmap.gdshader")

func _ready() -> void:
\t_apply(self)

func _apply(n: Node) -> void:
\tfor c in n.get_children():
\t\tif c is MeshInstance3D and c.mesh:
\t\t\tfor i in c.mesh.get_surface_count():
\t\t\t\tvar src = c.get_active_material(i)
\t\t\t\tvar m := ShaderMaterial.new()
\t\t\t\tm.shader = SHADER
\t\t\t\tm.set_shader_parameter("lightmap", lightmap)
\t\t\t\tm.set_shader_parameter("energy", energy)
\t\t\t\tif src is BaseMaterial3D:
\t\t\t\t\tm.set_shader_parameter("albedo", src.albedo_color)
\t\t\t\t\tm.set_shader_parameter("albedo_tex", src.albedo_texture)
\t\t\t\t\tif src.emission_enabled:
\t\t\t\t\t\tm.set_shader_parameter("emission", src.emission)
\t\t\t\t\t\tm.set_shader_parameter("emission_energy", src.emission_energy_multiplier)
\t\t\t\tc.set_surface_override_material(i, m)
\t\t_apply(c)
`;
const VOLUME_SHADER = `// Diffuser: a baked gas simulation (smoke and fire), ray marched through flipbook atlases.
shader_type spatial;
render_mode unshaded, blend_premul_alpha, cull_front, depth_draw_never;
uniform sampler2D atlas : filter_linear, repeat_disable;
uniform vec3 grid = vec3(32.0);
uniform vec2 tiles = vec2(6.0);
uniform vec3 box_size = vec3(1.0);
uniform float dmax = 1.0;
uniform float tmax = 1.0;
uniform vec3 smoke_color : source_color = vec3(0.5);
uniform vec3 fire_color : source_color = vec3(1.0, 0.5, 0.1);
uniform float density_scale = 4.0;
uniform float fire_intensity = 0.0;
uniform vec3 light_dir = vec3(0.3, 1.0, 0.2);
uniform vec3 light_color = vec3(1.0);
uniform vec3 ambient = vec3(0.4);
uniform float steps = 72.0;
varying vec3 cam_local;
varying vec3 pos_local;
void vertex() {
\tpos_local = VERTEX / box_size;
\tcam_local = (inverse(MODEL_MATRIX) * vec4(INV_VIEW_MATRIX[3].xyz, 1.0)).xyz / box_size;
}
vec2 tile(vec2 xy, float z) {
\tfloat cx = mod(z, tiles.x), cy = floor(z / tiles.x);
\tvec2 px = vec2(cx * grid.x + clamp(xy.x * grid.x, 0.5, grid.x - 0.5), cy * grid.y + clamp((1.0 - xy.y) * grid.y, 0.5, grid.y - 0.5));
\treturn texture(atlas, px / (tiles * grid.xy)).rg;
}
vec2 vol(vec3 p) {
\tfloat zf = p.z * grid.z - 0.5; float z0 = clamp(floor(zf), 0.0, grid.z - 1.0); float z1 = min(z0 + 1.0, grid.z - 1.0);
\treturn mix(tile(p.xy, z0), tile(p.xy, z1), clamp(zf - z0, 0.0, 1.0));
}
vec3 flame(float t) {
\tvec3 c = mix(vec3(0.0), fire_color * 0.6, smoothstep(0.0, 0.35, t));
\tc = mix(c, fire_color, smoothstep(0.3, 0.6, t));
\treturn mix(c, vec3(1.0, 0.85, 0.55), smoothstep(0.6, 1.0, t));
}
void fragment() {
\tvec3 ro = cam_local, rd = normalize(pos_local - cam_local);
\tvec3 inv = 1.0 / rd; vec3 t0 = (-0.5 - ro) * inv, t1 = (0.5 - ro) * inv;
\tvec3 mn = min(t0, t1), mx = max(t0, t1);
\tfloat ta = max(max(max(mn.x, mn.y), mn.z), 0.0), tb = min(min(mx.x, mx.y), mx.z);
\tif (tb <= ta) discard;
\tfloat dt = (tb - ta) / steps; float wlen = length(rd * box_size) * dt;
\tvec3 p = ro + rd * (ta + dt * fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453));
\tvec3 col = vec3(0.0); float T = 1.0; vec3 ld = normalize(light_dir / box_size);
\tfor (int i = 0; i < 160; i++) {
\t\tif (float(i) >= steps) break;
\t\tvec2 s = vol(p + 0.5); float d = s.r * dmax * density_scale; float heat = s.g * tmax;
\t\tif (d > 0.002 || heat > 0.01) {
\t\t\tfloat a = 1.0 - exp(-d * wlen);
\t\t\tfloat acc = 0.0; for (int j = 1; j <= 3; j++) acc += vol(p + 0.5 + ld * 0.08 * float(j)).r;
\t\t\tfloat sh = exp(-acc * dmax * density_scale * 0.08 * length(ld * box_size) * 3.0);
\t\t\tvec3 lit = smoke_color * (ambient + light_color * sh);
\t\t\tvec3 emit = fire_intensity > 0.0 ? flame(clamp(heat, 0.0, 1.0)) * fire_intensity * smoothstep(0.05, 0.4, heat) : vec3(0.0);
\t\t\tcol += T * (lit * a + emit * (1.0 - exp(-max(d, 0.6) * wlen * 1.5)));
\t\t\tT *= 1.0 - a;
\t\t\tif (T < 0.01) break;
\t\t}
\t\tp += rd * dt;
\t}
\tALBEDO = col;
\tALPHA = 1.0 - T;
}
`;
const LIQUID_SHADER = `// Diffuser: a liquid surface. Refracts what is behind it (screen texture), tints it by depth
// (thicker = closer to depth_color), reflects with Fresnel; clarity 0 makes it opaque (mud, lava).
shader_type spatial;
render_mode blend_mix, cull_back, depth_draw_always, specular_schlick_ggx;
uniform vec4 tint : source_color = vec4(1.0);
uniform vec4 depth_color : source_color = vec4(0.23, 0.63, 0.85, 1.0);
uniform float depth_distance = 1.6;
uniform float ior = 1.333;
uniform float clarity : hint_range(0.0, 1.0) = 1.0;
uniform float roughness_value : hint_range(0.0, 1.0) = 0.02;
uniform vec4 glow_color : source_color = vec4(0.0, 0.0, 0.0, 1.0);
uniform float glow = 0.0;
uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap;
uniform sampler2D depth_tex : hint_depth_texture, filter_linear_mipmap;
void fragment() {
	float cosv = clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	float f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
	float fres = f0 + (1.0 - f0) * pow(1.0 - cosv, 5.0);
	vec2 suv = clamp(SCREEN_UV + NORMAL.xy * (ior - 1.0) * 0.06, vec2(0.0), vec2(1.0));
	float d = texture(depth_tex, suv).r;
	vec4 behind_v = INV_PROJECTION_MATRIX * vec4(suv * 2.0 - 1.0, d, 1.0); behind_v.xyz /= behind_v.w;
	float thick = max(0.0, VERTEX.z - behind_v.z);
	vec3 absorb = mix(vec3(1.0), depth_color.rgb, clamp(thick / max(depth_distance, 0.001), 0.0, 1.0));
	vec3 behind = textureLod(screen_tex, suv, roughness_value * 6.0).rgb;
	ALBEDO = tint.rgb * (1.0 - clarity);
	EMISSION = behind * absorb * tint.rgb * clarity * (1.0 - fres) + glow_color.rgb * glow;
	ROUGHNESS = roughness_value; METALLIC = 0.0; SPECULAR = mix(0.5, 1.0, clarity);
	ALPHA = 1.0;
}
`;
const LIQUID_SCRIPT = `@tool
extends Node3D
## Diffuser: a liquid exported as one mesh per frame. Shows one frame at a time (looping, in the
## editor too) and gives every frame the liquid material.
@export var material: Material
@export var fps := 30.0
@export var playing := true
@export var loop := true
var time := 0.0
var frames: Array[Node3D] = []
var shown := -1

func _ready() -> void:
\tvar holder := find_child("*_frames", true, false)
\tif holder:
\t\tfor c in holder.get_children():
\t\t\tif c is Node3D:
\t\t\t\tframes.append(c)
\tfor f in frames:
\t\tf.scale = Vector3.ONE
\t\tf.visible = false
\t\tif f is MeshInstance3D and material:
\t\t\t(f as MeshInstance3D).material_override = material
\tvar ap := find_child("AnimationPlayer", true, false) as AnimationPlayer
\tif ap:
\t\tap.stop()
\t_show(0)

func _process(delta: float) -> void:
\tif frames.is_empty() or not playing:
\t\treturn
\ttime += delta
\tvar i := int(time * fps)
\ti = i % frames.size() if loop else mini(i, frames.size() - 1)
\t_show(i)

func _show(i: int) -> void:
\tif i == shown or frames.is_empty():
\t\treturn
\tif shown >= 0 and shown < frames.size():
\t\tframes[shown].visible = false
\tframes[i].visible = true
\tshown = i
`;
const VOLUME_SCRIPT = `@tool
extends MeshInstance3D
## Diffuser: plays a baked gas simulation (one atlas texture per frame).
@export var frames: Array[Texture2D] = []
@export var dmax := PackedFloat32Array()
@export var tmax := PackedFloat32Array()
@export var fps := 30.0
@export var playing := true
@export var loop := true
var time := 0.0

func _process(delta: float) -> void:
\tif frames.is_empty():
\t\treturn
\tif playing:
\t\ttime += delta
\tvar i := int(time * fps)
\tif loop:
\t\ti = i % frames.size()
\telse:
\t\ti = mini(i, frames.size() - 1)
\tvar m := get_surface_override_material(0) as ShaderMaterial
\tif m:
\t\tm.set_shader_parameter("atlas", frames[i])
\t\tm.set_shader_parameter("dmax", dmax[i])
\t\tm.set_shader_parameter("tmax", tmax[i])
`;
const EMISSION_SHAPE = { point: 0, sphere: 1, sphere_surface: 2, box: 3, ring: 6 };
const COLLISION = { disabled: 0, rigid: 1, hide_on_contact: 2 };
const DRAW_ORDER = { index: 0, lifetime: 1, reverse_lifetime: 2, view_depth: 3 };
const TONEMAP = { linear: 0, reinhard: 1, filmic: 2, aces: 3, agx: 4 };
const INTERP = { nearest: 0, linear: 1, cubic: 2, linear_angle: 3, cubic_angle: 4 };
const UPDATE = { continuous: 0, discrete: 1, capture: 2 };
const LOOP = { none: 0, linear: 1, pingpong: 2 };
const HANDLE = { free: 0, linear: 1, balanced: 2, mirrored: 3 };

// sprites: soft ones are drawn on a canvas, pixel-art and project sprites come as their PNG
export const spriteFile = (kind) => safeFile(kind.startsWith('sprite:') ? (projectSprites()[kind.slice(7)]?.name || kind.slice(7)) : kind.replace(/^px:/, 'pixel_'));
export async function spriteBytes(kind) { return /^(px|sprite):/.test(kind) ? spritePNG(kind) : canvasPNG(spriteTexture(kind).image); }
// pixel snap for 3D particles: a billboard that lands on a grid of pixels_per_meter, with sprite-sheet frames
// (INSTANCE_CUSTOM.z, the same as StandardMaterial3D's Particles Anim) and nearest filtering.
export const PIXEL_PARTICLE_SHADER = `// Diffuser: crisp pixel-art particles. Each particle faces the camera and snaps to a grid of
// pixels_per_meter, so sprite pixels stay square and sharp. Sprite sheets play like StandardMaterial3D's
// Particles Anim (set Animation › Speed in the ParticleProcessMaterial).
shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_opaque, BLEND_MODE;
uniform sampler2D sprite : source_color, filter_nearest;
uniform vec4 albedo : source_color = vec4(1.0);
uniform float pixels_per_meter = 32.0;
uniform int h_frames = 1;
uniform int v_frames = 1;
uniform bool anim_loop = true;
uniform bool align_y = false;
uniform float energy = 1.0;
void vertex() {
\tvec3 center = MODEL_MATRIX[3].xyz;
\tvec3 right = normalize(INV_VIEW_MATRIX[0].xyz);
\tvec3 up = normalize(INV_VIEW_MATRIX[1].xyz);
\tif (align_y) {
\t\tvec3 y = normalize(MODEL_MATRIX[1].xyz + vec3(0.0, 1e-5, 0.0));
\t\tvec3 to_cam = normalize(INV_VIEW_MATRIX[3].xyz - center);
\t\tright = normalize(cross(y, to_cam)); up = y;
\t}
\tvec2 sz = vec2(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[1].xyz));
\tfloat a = align_y ? 0.0 : INSTANCE_CUSTOM.x;
\tvec2 v = VERTEX.xy * sz;
\tv = vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a));
\tvec3 wp = center + right * v.x + up * v.y;
\tif (pixels_per_meter > 0.0) wp = floor(wp * pixels_per_meter + 0.5) / pixels_per_meter;
\tVERTEX = wp;
\tMODELVIEW_MATRIX = VIEW_MATRIX;
\tfloat total = float(h_frames * v_frames);
\tfloat fr = floor(INSTANCE_CUSTOM.z * total);
\tfr = anim_loop ? mod(fr, total) : clamp(fr, 0.0, total - 1.0);
\tUV = (UV + vec2(mod(fr, float(h_frames)), floor((fr + 0.5) / float(h_frames)))) / vec2(float(h_frames), float(v_frames));
}
void fragment() {
\tvec4 t = texture(sprite, UV) * albedo * COLOR;
\tALBEDO = t.rgb * energy;
\tALPHA = t.a;
\tALPHA_SCISSOR_THRESHOLD = 0.02;
}
`;
export const pixelShader = (add) => PIXEL_PARTICLE_SHADER.replace('BLEND_MODE', add ? 'blend_add' : 'blend_mix').replace(add ? '\tALPHA_SCISSOR_THRESHOLD = 0.02;\n' : '\u0000', '');
// the draw pass material of a particle system: StandardMaterial3D, or the pixel shader when Pixel snap is on
export function particleMaterial(p, { S, E1, tex, shaderPath, addShader }) {
  const M = p.process; const D = p.draw || {}; const MA = p.material || {}; const e = MA.emission_energy ?? 1;
  const quad = D.mesh === 'QuadMesh' || !D.mesh; const hf = MA.particles_anim_h_frames || 1, vf = MA.particles_anim_v_frames || 1; const sheet = quad && hf * vf > 1;
  const nearest = MA.texture_filter === 'nearest' || /^(px|sprite):/.test(MA.texture || '');
  if (quad && MA.pixel_snap > 0 && MA.billboard !== 'disabled') {
    const path = MA.blend === 'add' ? shaderPath.replace('.gdshader', '_add.gdshader') : shaderPath; addShader(path, MA.blend === 'add');
    return S('ShaderMaterial', { render_priority: '0', shader: E1('Shader', path), 'shader_parameter/sprite': tex || undefined, 'shader_parameter/albedo': C(MA.albedo || '#ffffff'),
      'shader_parameter/pixels_per_meter': num(MA.pixel_snap), 'shader_parameter/h_frames': hf, 'shader_parameter/v_frames': vf, 'shader_parameter/anim_loop': MA.particles_anim_loop === false ? 'false' : 'true',
      'shader_parameter/align_y': M.particle_flag_align_y ? 'true' : 'false', 'shader_parameter/energy': num(Math.max(1, e)) });
  }
  return S('StandardMaterial3D', {
    transparency: nearest && MA.blend !== 'add' ? '2' : '1', alpha_scissor_threshold: nearest && MA.blend !== 'add' ? '0.02' : undefined, blend_mode: MA.blend === 'add' ? '1' : undefined, cull_mode: '2', shading_mode: MA.unshaded !== false ? '0' : undefined,
    vertex_color_use_as_albedo: MA.vertex_color_use_as_albedo !== false ? 'true' : undefined, albedo_color: C(MA.albedo || '#ffffff', 1, MA.unshaded !== false ? Math.max(1, e) : 1), albedo_texture: tex || undefined,
    texture_filter: nearest ? '0' : undefined,
    // mesh particles with their own surface (water blobs); left out when unset, so older effects export as before
    roughness: !quad && MA.roughness !== undefined ? num(MA.roughness) : undefined, metallic: !quad && MA.metallic !== undefined ? num(MA.metallic) : undefined,
    refraction_enabled: !quad && MA.refraction > 0 ? 'true' : undefined, refraction_scale: !quad && MA.refraction > 0 ? num(0.05 * MA.refraction) : undefined,
    billboard_mode: quad && MA.billboard !== 'disabled' ? (M.particle_flag_align_y && !sheet ? '2' : '3') : undefined, billboard_keep_scale: quad ? 'true' : undefined,
    particles_anim_h_frames: sheet ? hf : undefined, particles_anim_v_frames: sheet ? vf : undefined, particles_anim_loop: sheet && MA.particles_anim_loop !== false ? 'true' : undefined,
  });
}
// ParticleProcessMaterial fields of a particle system (also used by the Quick FX export).
// S(type, props) adds a sub-resource and returns its reference.
export function processMaterial(p, S) {
  const M = p.process; const MA = p.material || {};
  const pm = {
    emission_shape: EMISSION_SHAPE[M.emission_shape] ?? 0, emission_shape_offset: V3(M.emission_shape_offset || [0, 0, 0]),
    emission_sphere_radius: /sphere/.test(M.emission_shape) ? num(M.emission_sphere_radius) : undefined, emission_box_extents: M.emission_shape === 'box' ? V3(M.emission_box_extents) : undefined,
    emission_ring_axis: M.emission_shape === 'ring' ? V3(M.emission_ring_axis) : undefined, emission_ring_height: M.emission_shape === 'ring' ? num(M.emission_ring_height) : undefined, emission_ring_radius: M.emission_shape === 'ring' ? num(M.emission_ring_radius) : undefined, emission_ring_inner_radius: M.emission_shape === 'ring' ? num(M.emission_ring_inner_radius) : undefined,
    particle_flag_align_y: M.particle_flag_align_y ? 'true' : undefined,
    direction: V3(M.direction), spread: num(M.spread), flatness: num(M.flatness || 0), initial_velocity_min: num(M.initial_velocity_min), initial_velocity_max: num(M.initial_velocity_max),
    angular_velocity_min: num(M.angular_velocity_min), angular_velocity_max: num(M.angular_velocity_max), gravity: V3(M.gravity),
    linear_accel_min: num(M.linear_accel_min), linear_accel_max: num(M.linear_accel_max), radial_accel_min: num(M.radial_accel_min), radial_accel_max: num(M.radial_accel_max),
    tangential_accel_min: num(M.tangential_accel_min), tangential_accel_max: num(M.tangential_accel_max), damping_min: num(M.damping_min), damping_max: num(M.damping_max),
    angle_min: num(M.angle_min), angle_max: num(M.angle_max), scale_min: num(M.scale_min), scale_max: num(M.scale_max), color: C(M.color),
    hue_variation_min: num(M.hue_variation_min || 0), hue_variation_max: num(M.hue_variation_max || 0),
    turbulence_enabled: M.turbulence_enabled ? 'true' : undefined, turbulence_noise_strength: M.turbulence_enabled ? num(M.turbulence_noise_strength) : undefined, turbulence_noise_scale: M.turbulence_enabled ? num(M.turbulence_noise_scale) : undefined,
    turbulence_noise_speed: M.turbulence_enabled ? V3(M.turbulence_noise_speed || [0, 0, 0]) : undefined, turbulence_noise_speed_random: M.turbulence_enabled ? num(M.turbulence_noise_speed_random) : undefined,
    turbulence_influence_min: M.turbulence_enabled ? num(M.turbulence_influence_min) : undefined, turbulence_influence_max: M.turbulence_enabled ? num(M.turbulence_influence_max) : undefined,
    collision_mode: COLLISION[M.collision_mode] || undefined, collision_friction: M.collision_mode !== 'disabled' ? num(M.collision_friction) : undefined, collision_bounce: M.collision_mode !== 'disabled' ? num(M.collision_bounce) : undefined,
    attractor_interaction_enabled: M.attractor_interaction_enabled === false ? 'false' : undefined,
  };
  // pixel-art sprite sheets: frames over each particle's life
  if ((MA.particles_anim_h_frames || 1) * (MA.particles_anim_v_frames || 1) > 1) Object.assign(pm, { anim_speed_min: num(M.anim_speed_min || 0), anim_speed_max: num(M.anim_speed_max || 0), anim_offset_min: num(M.anim_offset_min || 0), anim_offset_max: num(M.anim_offset_max || 0) });
  if (M.scale_curve?.length) {
    const mx = Math.max(1, ...M.scale_curve.map((q) => q[1]));
    const curve = S('Curve', { max_value: mx > 1 ? num(mx) : undefined, _data: `[${M.scale_curve.map(([x, y]) => `${V2([x, y])}, 0.0, 0.0, 0, 0`).join(', ')}]`, point_count: M.scale_curve.length });
    pm.scale_curve = S('CurveTexture', { curve });
  }
  if (M.color_ramp?.length) {
    const st = [...M.color_ramp].sort((a, b) => a.t - b.t);
    const grad = S('Gradient', { offsets: `PackedFloat32Array(${st.map((s) => num(s.t)).join(', ')})`, colors: `PackedColorArray(${st.map((s) => { const c = srgb(s.c); return [...c, s.a ?? 1].map(num).join(', '); }).join(', ')})` });
    pm.color_ramp = S('GradientTexture1D', { gradient: grad });
  }
  return pm;
}
export async function exportGodot(folder, { onProgress, report = [] } = {}) {
  await settleShapes();
  const base = safeFile(P.doc.name || 'diffuser_scene'); const out = new OutDir(`${folder}/${base}_godot`);
  const names = exportNames(); const ext = [], sub = []; let rid = 0;
  const E = (type, path) => { const id = `${++rid}_${type.toLowerCase()}`; ext.push(`[ext_resource type="${type}" path="res://${path}" id="${id}"]`); return `ExtResource("${id}")`; };
  const extCache = new Map(); const E1 = (type, path) => { const k = type + path; if (!extCache.has(k)) extCache.set(k, E(type, path)); return extCache.get(k); };
  const S = (type, props) => { const id = `${type}_${++rid}`; sub.push(`[sub_resource type="${type}" id="${id}"]\n${Object.entries(props).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k} = ${v}`).join('\n')}\n`); return `SubResource("${id}")`; };
  const nodesOut = []; const step = (msg) => onProgress?.(msg);
  // 0.13: global illumination; Godot's own LightmapGI replaces Diffuser's light map when chosen
  const GI = giSettings(); const godotLM = GI.mode === 'lightmap' && GI.lightmap_engine === 'godot';
  const credits = [];   // imported shaders: who made them and under which license
  const withCredit = (sh, code) => { if (!sh?.source) return code; const L = SHADER_LICENSES[sh.source.license] || SHADER_LICENSES.other; credits.push(creditLine(sh)); return `// ${creditLine(sh)}\n// License: ${L.label}. Added to the project with Diffuser.\n${code}`; };
  const lm = godotLM ? null : currentLightmap(); const lmKeys = new Map();   // nodeId -> [keys]
  if (lm) for (const t of lightmapTargets()) if (lm.uvs[t.key]) { if (!lmKeys.has(t.nodeId)) lmKeys.set(t.nodeId, []); lmKeys.get(t.nodeId).push(t); }
  let lmRes = null;
  if (lm && lmKeys.size) {
    out.add('diffuser/lightmap.exr', writeEXR(lm.size, lm.size, lightmapFloats(lm)));
    out.add('diffuser/shaders/diffuser_lightmap.gdshader', LIGHTMAP_SHADER); out.add('diffuser/scripts/diffuser_baked_light.gd', LIGHTMAP_SCRIPT);
    lmRes = { tex: E('Texture2D', 'diffuser/lightmap.exr'), script: E('Script', 'diffuser/scripts/diffuser_baked_light.gd') };
  }
  const sprites = new Map();
  const sprite = async (kind) => { if (!kind || kind === 'none') return null; if (!sprites.has(kind)) { const f = `diffuser/sprites/${spriteFile(kind)}.png`; out.add(f, await spriteBytes(kind)); sprites.set(kind, E('Texture2D', f)); } return sprites.get(kind); };
  const texPng = async (id) => { const t = TEX[id]; if (!t?.img) return null; const k = 'tex:' + id; if (!extCache.has(k)) { out.add(`diffuser/textures/${safeFile(id)}.png`, await canvasPNG(t.img)); extCache.set(k, E('Texture2D', `diffuser/textures/${safeFile(id)}.png`)); } return extCache.get(k); };

  // ---------- nodes ----------
  const nodeLine = (n, type, extra = '') => `[node name=${str(names.get(n.id))}${type ? ` type="${type}"` : ''} parent=${str(n.parent === P.doc.scene.root ? '.' : nodePath(n.parent, names))}${extra}]`;
  const common = (n) => { const l = [`transform = ${godotTransform(localMatrix(n, null))}`]; if (!n.visible) l.push('visible = false');
    // "Show in renders" off: hidden in the game too. A mesh with nodes inside it only leaves every render layer, so that those still show
    else if (n.render === false) { const own = n.children.length && ['MeshInstance3D', 'GPUParticles3D'].includes(n.type); l.push(own ? 'layers = 0' : 'visible = false');
      report.push(['convert', n.name, `Left out of renders in Diffuser, so it is hidden in Godot (${own ? 'layers = 0' : 'visible = false'}). Baked liquids, cloth and collision shapes keep the effect it had on them; if live particles must collide with it, show it while you press "Bake SDF".${!own && n.children.length ? ' The nodes inside it are hidden with it: move them out to keep them visible.' : ''}`]); }
    return l; };
  const walk = async (id) => {
    for (const cid of node(id).children) { const n = node(cid); if (!n) continue; step(`Node ${n.name}`); await writeNode(n); await walk(cid); }
  };
  const writeNode = async (n) => {
    const p = n.props; let lines = [];
    if (lmKeys.has(n.id)) {
      // light-mapped: the mesh travels as .glb with its UV2, and a small script applies the light map
      const g = new THREE.Group(); g.name = names.get(n.id);
      for (const t of lmKeys.get(n.id)) {
        const m = exportable(t.mesh); m.geometry = (t.mesh.geometry.index ? t.mesh.geometry.toNonIndexed() : t.mesh.geometry.clone()); m.geometry.setAttribute('uv1', new THREE.BufferAttribute(lm.uvs[t.key], 2));
        const w = t.mesh.matrixWorld.clone().premultiply(new THREE.Matrix4().copy(worldOf(n.id)).invert()); m.matrixAutoUpdate = false; m.matrix.copy(w); m.matrix.decompose(m.position, m.quaternion, m.scale); m.matrixAutoUpdate = true;
        g.add(m);
      }
      const file = `diffuser/baked/${safeFile(names.get(n.id))}_${n.id}.glb`; out.add(file, await glb(g));
      nodesOut.push(nodeLine(n, null, ` instance=${E('PackedScene', file)}`), ...common(n), `script = ${lmRes.script}`, `lightmap = ${lmRes.tex}`, '', ...godotFur(n, { E1, out, names, str, nodePath, num, V3, C, report }), ...godotSoftExtras(n, { S, E1, out, names, str, nodePath, num, V3, C, report }));
      return;
    }
    if (isCutter(n)) { nodesOut.push(nodeLine(n, 'Node3D'), ...common(n), ''); return; }   // it only shapes another mesh
    switch (n.type) {
      case 'Node3D': nodesOut.push(nodeLine(n, 'Node3D'), ...common(n), ''); return;
      case 'MeshInstance3D': {
        const m = p.mesh; const mp = { ...m }; delete mp.type;
        const meshProps = {};
        for (const [k, v] of Object.entries(mp)) meshProps[k] = Array.isArray(v) ? (v.length === 2 ? V2(v) : V3(v)) : (Number.isInteger(v) && /segments|rings|subdivide/.test(k) ? String(v) : num(v));
        if (godotLM) meshProps.add_uv2 = 'true';   // LightmapGI bakes onto UV2
        // text and booleans: their finished shape, as a mesh file Godot imports
        let mesh; if (customShape(n)) { const file = `diffuser/meshes/${safeFile(names.get(n.id))}_${n.id}.obj`; out.add(file, shapeOBJ(shapeContent(n.id), safeFile(names.get(n.id)))); mesh = E('ArrayMesh', file); report.push(['convert', n.name, `The finished ${n.props.inflate?.enabled ? 'inflated ' : ''}shape as a mesh (.obj)${n.props.inflate?.enabled ? ': it doesn\'t inflate or deflate in the game' : ''}. To change it, edit it in Diffuser and export again.`]); }
        else mesh = S(m.type, meshProps);
        const mat = p.material || {}; let matRes;
        if (mat.shader) {
          const sh = mat.shader; const code = shaderCode(sh, { unlit: !!sh.unlit });
          const file = `diffuser/shaders/${safeFile(names.get(n.id))}_${n.id}.gdshader`; out.add(file, withCredit(sh, code));
          const props = { shader: E('Shader', file) };
          if (sh.texture) { const tx = await texPng(sh.texture); const u = parseGdshader(code).uniforms.find((x) => x.type === 'sampler2D' && !x.hints.includes('hint_default_black')); if (tx && u) props[`shader_parameter/${u.name}`] = tx; }
          matRes = S('ShaderMaterial', props);
        } else {
          // PBR (0.9): every map and setting of the material; a library material is written once and shared
          const ck = 'mat:' + JSON.stringify(mat);
          if (!extCache.has(ck)) extCache.set(ck, await godotStandardMaterial(mat, { S, E: E1, add: (f, b) => out.add(f, b), C, num, V3, name: safeFile(mat.link ? P.doc.materials?.[mat.link]?.name || names.get(n.id) : names.get(n.id)), report }));
          matRes = extCache.get(ck);
        }
        if (clothOn(n) && cloth(n).godot === 'baked') nodesOut.push(nodeLine(n, 'Node3D'), ...common(n), '');   // the baked cloth comes as its own .glb (godotBakedSoft)
        else if (clothOn(n)) { nodesOut.push(nodeLine(n, 'SoftBody3D'), ...common(n), `mesh = ${mesh}`, `surface_material_override/0 = ${matRes}`, ...godotClothProps(n, { S, E1, out, names, str, nodePath, num, V3, C, report }), ''); report.push(['native', `${n.name}: cloth`, 'A SoftBody3D (Godot simulates it live; diffuser_cloth.gd pins it like Diffuser). Godot\'s solver is not Diffuser\'s, so the folds differ, and falling cloth can slip through objects: choose In Godot ▸ Baked for the exact motion.']); }
        else nodesOut.push(nodeLine(n, 'MeshInstance3D'), ...common(n), `mesh = ${mesh}`, `surface_material_override/0 = ${matRes}`, '');
        nodesOut.push(...godotFur(n, { E1, out, names, str, nodePath, num, V3, C, report }), ...godotSoftExtras(n, { S, E1, out, names, str, nodePath, num, V3, C, report }));
        return;
      }
      case 'Instance': {
        const a = P.doc.assets[p.asset]; if (!a) { report.push(['skip', n.name, 'Its file is missing from the project.']); return; }
        const k = `model:${a.id}:${p.piece ?? ''}:${p.material_overrides ? JSON.stringify(p.material_overrides) + JSON.stringify(Object.values(p.material_overrides).map((id) => P.doc.materials?.[id])) : ''}`;
        if (!extCache.has(k)) {
          const raw = await instantiate(a, p.piece); if (p.material_overrides) applyOverrides(raw, n);   // library materials over the file's own
          const obj = exportable(raw); obj.name = safeFile(a.name.replace(/\.[^.]+$/, ''));
          const file = `diffuser/models/${safeFile(a.name.replace(/\.[^.]+$/, ''))}${p.piece != null ? '_' + safeFile(p.piece) : ''}${p.material_overrides ? '_' + n.id : ''}.glb`;
          out.add(file, await glb(obj, { animations: clipsOf(a.id, p.piece) })); extCache.set(k, E('PackedScene', file));
        }
        nodesOut.push(nodeLine(n, null, ` instance=${extCache.get(k)}`), ...common(n), '', ...godotFur(n, { E1, out, names, str, nodePath, num, V3, C, report }), ...godotSoftExtras(n, { S, E1, out, names, str, nodePath, num, V3, C, report }));
        return;
      }
      case 'Camera3D': nodesOut.push(nodeLine(n, 'Camera3D'), ...common(n), `fov = ${num(p.fov)}`, `near = ${num(p.near)}`, `far = ${num(p.far)}`, p.current ? 'current = true' : '', p.dof ? `attributes = ${cameraDof(n)}` : '', ''); return;
      case 'DirectionalLight3D': nodesOut.push(nodeLine(n, 'DirectionalLight3D'), ...common(n), `light_color = ${C(p.color)}`, `light_energy = ${num(p.energy)}`, p.shadow ? 'shadow_enabled = true' : '', ''); return;
      case 'OmniLight3D': nodesOut.push(nodeLine(n, 'OmniLight3D'), ...common(n), `light_color = ${C(p.color)}`, `light_energy = ${num(p.energy)}`, `omni_range = ${num(p.range)}`, ''); return;
      // Godot 4 has no area light: a hemisphere SpotLight3D whose Light Size (soft shadows, PCSS) matches the rectangle
      case 'AreaLight3D': nodesOut.push(nodeLine(n, 'SpotLight3D'), ...common(n), `light_color = ${C(p.color)}`, `light_energy = ${num(p.energy)}`, `light_size = ${num(Math.max(p.width ?? 1, p.height ?? 1) / 2)}`, 'shadow_enabled = true', `spot_range = ${num(Math.max(5, 6 * Math.max(p.width ?? 1, p.height ?? 1)))}`, 'spot_angle = 89.0', 'spot_attenuation = 0.5', `metadata/diffuser_area_size = Vector2(${num(p.width ?? 1)}, ${num(p.height ?? 1)})`, '');
        report.push(['convert', n.name, 'Godot has no area light: written as a SpotLight3D (89°, soft shadows from Light Size); the rectangle size is kept as metadata.']); return;
      case 'SpotLight3D': nodesOut.push(nodeLine(n, 'SpotLight3D'), ...common(n), `light_color = ${C(p.color)}`, `light_energy = ${num(p.energy)}`, `spot_range = ${num(p.range)}`, `spot_angle = ${num(p.angle)}`, ''); return;
      case 'GPUParticles3D': { await writeParticles(n); return; }
      case 'Scatter3D': nodesOut.push(nodeLine(n, 'Node3D'), ...common(n), '', ...await godotScatter(n, { E1, out, names, str, nodePath, num, V3, report })); return;
      case 'GasVolume3D': { await writeGas(n); return; }
      case 'FluidDomain3D': { await writeLiquid(n); return; }
      case 'FluidInflow3D': case 'FluidOutflow3D': nodesOut.push(nodeLine(n, 'Node3D'), ...common(n), ''); return;
      case 'GPUParticlesAttractorSphere3D': nodesOut.push(nodeLine(n, n.type), ...common(n), `strength = ${num(p.strength)}`, `attenuation = ${num(p.attenuation)}`, `directionality = ${num(p.directionality)}`, `radius = ${num(p.radius)}`, ''); return;
      case 'GPUParticlesAttractorBox3D': nodesOut.push(nodeLine(n, n.type), ...common(n), `strength = ${num(p.strength)}`, `attenuation = ${num(p.attenuation)}`, `directionality = ${num(p.directionality)}`, `size = ${V3(p.size)}`, ''); return;
      case 'GPUParticlesCollisionSphere3D': nodesOut.push(nodeLine(n, n.type), ...common(n), `radius = ${num(p.radius)}`, ''); return;
      case 'GPUParticlesCollisionBox3D': case 'GPUParticlesCollisionHeightField3D': nodesOut.push(nodeLine(n, n.type), ...common(n), `size = ${V3(p.size)}`, ''); return;
      case 'Wind3D': {   // Godot's soft bodies feel the wind of the areas they are in: blowing along the -Z of its Source child
        const here = str(nodePath(n.id, names)); const big = p.shape === 'box' ? p.size : [400, 400, 400];
        nodesOut.push(nodeLine(n, 'Area3D'), ...common(n), `wind_force_magnitude = ${num(p.strength)}`, 'wind_attenuation_factor = 0.0', 'wind_source_path = NodePath("Source")', '',
          `[node name="Source" type="Node3D" parent=${here}]`, '', `[node name="Shape" type="CollisionShape3D" parent=${here}]`, `shape = ${S('BoxShape3D', { size: V3(big) })}`, '');
        report.push(['convert', n.name, `An Area3D with wind (${num(p.strength)} m/s): Godot's SoftBody3D cloth feels it (its own solver, so the motion differs a little; gusts are not kept). Set cloth to "Baked" to get Diffuser's exact motion.`]);
        return;
      }
      default: nodesOut.push(nodeLine(n, 'Node3D'), ...common(n), ''); report.push(['convert', n.name, `${n.type} has no Godot equivalent: exported as a Node3D.`]);
    }
  };
  // depth of field: CameraAttributesPractical (Godot blurs from a distance over a transition; the lens maths is converted)
  const cameraDof = (n) => {
    const p = n.props; const F = Math.max(0.05, p.focus_distance ?? 5); const far = p.dof_far_transition > 0 ? p.dof_far_transition : F; const near = p.dof_near_transition > 0 ? p.dof_near_transition : F * 0.5;
    report.push(['convert', n.name, 'Depth of field: Godot\'s CameraAttributesPractical blurs from distances instead of an f-stop; Diffuser set them from the focus distance and f-stop.' + (p.focus_node ? ' The focus target is not kept: the focus distance is.' : '')]);
    return S('CameraAttributesPractical', { dof_blur_far_enabled: 'true', dof_blur_far_distance: num(F), dof_blur_far_transition: num(far), dof_blur_near_enabled: 'true', dof_blur_near_distance: num(Math.max(0.01, F - near)), dof_blur_near_transition: num(near), dof_blur_amount: num(Math.min(1, 0.28 / Math.max(0.3, p.f_stop ?? 2.8))) });
  };
  const writeParticles = async (n) => {
    const p = effectiveProps(n.props); const M = p.process; const D = p.draw || {}; const MA = p.material || {};
    const pm = processMaterial(p, S);
    const ppm = S('ParticleProcessMaterial', pm);
    const tex = MA.texture && D.mesh !== 'SphereMesh' && D.mesh !== 'BoxMesh' ? await sprite(MA.texture) : null;
    const mat = particleMaterial(p, { S, E1, tex, shaderPath: 'diffuser/shaders/diffuser_pixel_particles.gdshader', addShader: (f, add) => out.add(f, pixelShader(add)) });
    const meshType = D.mesh === 'SphereMesh' ? 'SphereMesh' : D.mesh === 'BoxMesh' ? 'BoxMesh' : 'QuadMesh';
    const mesh = S(meshType, meshType === 'QuadMesh' ? { material: mat, size: V2(D.size || [0.2, 0.2]) } : meshType === 'SphereMesh' ? { material: mat, radius: num(D.radius || 0.1), height: num((D.radius || 0.1) * 2), radial_segments: '12', rings: '6' } : { material: mat, size: V3([D.radius * 2 || 0.2, D.radius * 2 || 0.2, D.radius * 2 || 0.2]) });
    nodesOut.push(nodeLine(n, 'GPUParticles3D'), ...common(n), `emitting = ${n.props.emitting === false ? 'false' : 'true'}`, `amount = ${p.amount}`, `lifetime = ${num(p.lifetime)}`,
      p.one_shot ? 'one_shot = true' : '', `preprocess = ${num(p.preprocess || 0)}`, `speed_scale = ${num(p.speed_scale ?? 1)}`, `explosiveness = ${num(p.explosiveness || 0)}`, `randomness = ${num(p.randomness || 0)}`,
      `amount_ratio = ${num(p.amount_ratio ?? 1)}`, p.fixed_fps ? `fixed_fps = ${p.fixed_fps}` : 'fixed_fps = 0', p.local_coords ? 'local_coords = true' : '', `draw_order = ${DRAW_ORDER[p.draw_order] ?? 0}`, p.seed ? `seed = ${p.seed}\nuse_fixed_seed = true` : '',
      'visibility_aabb = AABB(-8, -8, -8, 16, 16, 16)', `process_material = ${ppm}`, `draw_pass_1 = ${mesh}`, '');
  };
  const writeGas = async (n) => {
    const p = n.props; step(`Gas ${n.name}: frames`);
    const gf = await gasFrames(n.id); if (!gf) { report.push(['skip', n.name, 'The simulation is not ready.']); return; }
    const { nx, ny, nz } = gf.meta; const cols = Math.ceil(Math.sqrt(nz)), rows = Math.ceil(nz / cols); const W = cols * nx, H = rows * ny;
    const dir = `diffuser/volumes/${safeFile(names.get(n.id))}_${n.id}`; const frames = [];
    for (let f = 0; f < gf.frames.length; f++) {
      const fr = gf.frames[f]; const px = new Uint8Array(W * H * 4);
      for (let z = 0; z < nz; z++) { const cx = z % cols, cy = Math.floor(z / cols); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        const a = x + nx * (y + ny * z); const o = 4 * ((cy * ny + (ny - 1 - y)) * W + cx * nx + x); px[o] = fr.data[2 * a]; px[o + 1] = fr.data[2 * a + 1]; px[o + 3] = 255; } }
      const file = `${dir}/frame_${String(f).padStart(4, '0')}.png`; out.add(file, await rgbaPNG(W, H, px)); frames.push(E('Texture2D', file));
      if (f % 10 === 0) step(`Gas ${n.name}: frame ${f + 1} of ${gf.frames.length}`);
    }
    out.add('diffuser/shaders/diffuser_volume.gdshader', VOLUME_SHADER); out.add('diffuser/scripts/diffuser_volume.gd', VOLUME_SCRIPT);
    const sun = Object.values(nodes()).find((x) => x.type === 'DirectionalLight3D' && x.visible); const ld = new THREE.Vector3(0, 1, 0); let lc = [0.8, 0.8, 0.8];
    if (sun) { ld.set(0, 0, 1).transformDirection(worldOf(sun.id)); const c = srgb(sun.props.color); lc = c.map((v) => v * sun.props.energy * 1.2); }
    const W2 = P.doc.world; const amb = srgb(W2.ambient).map((v) => v * (W2.ambient_energy ?? 0.4) * 1.3);
    const mat = S('ShaderMaterial', { render_priority: '1', shader: E1('Shader', 'diffuser/shaders/diffuser_volume.gdshader'), 'shader_parameter/atlas': frames[0], 'shader_parameter/grid': V3([nx, ny, nz]), 'shader_parameter/tiles': V2([cols, rows]), 'shader_parameter/box_size': V3(p.size),
      'shader_parameter/dmax': num(gf.frames[0].dmax), 'shader_parameter/tmax': num(gf.frames[0].tmax), 'shader_parameter/smoke_color': C(p.smoke_color), 'shader_parameter/fire_color': C(p.fire_color),
      'shader_parameter/density_scale': num(p.smoke_density ?? 4), 'shader_parameter/fire_intensity': num(p.mode === 'fire' ? p.fire_intensity ?? 6 : 0), 'shader_parameter/light_dir': V3(ld.toArray()), 'shader_parameter/light_color': V3(lc), 'shader_parameter/ambient': V3(amb) });
    const box = S('BoxMesh', { size: V3(p.size) });
    nodesOut.push(nodeLine(n, 'MeshInstance3D'), ...common(n), `mesh = ${box}`, `surface_material_override/0 = ${mat}`, 'cast_shadow = 0', `script = ${E1('Script', 'diffuser/scripts/diffuser_volume.gd')}`,
      `frames = Array[Texture2D]([${frames.join(', ')}])`, `dmax = PackedFloat32Array(${gf.frames.map((f) => num(f.dmax)).join(', ')})`, `tmax = PackedFloat32Array(${gf.frames.map((f) => num(f.tmax)).join(', ')})`, `fps = ${num(gf.fps)}`, '');
    report.push(['bake', n.name, `Baked into ${gf.frames.length} flipbook frames (${nx}×${ny}×${nz}), played by diffuser_volume.gd.`]);
  };
  const writeLiquid = async (n) => {
    const p = n.props; step(`Liquid ${n.name}: frames`);
    const lf = await liquidFrames(n.id); if (!lf?.frames?.length) { report.push(['skip', n.name, 'The liquid has no frames yet.']); nodesOut.push(nodeLine(n, 'Node3D'), ...common(n), ''); return; }
    const { group, tracks } = liquidFrameGroup(safeFile(names.get(n.id)), lf.meta, lf.frames, p, lf.fps);
    const clip = new THREE.AnimationClip('liquid', (lf.frames.length) / lf.fps, tracks);
    const file = `diffuser/liquids/${safeFile(names.get(n.id))}_${n.id}.glb`; out.add(file, await glb(group, { animations: [clip] }));
    out.add('diffuser/shaders/diffuser_liquid.gdshader', LIQUID_SHADER); out.add('diffuser/scripts/diffuser_liquid.gd', LIQUID_SCRIPT);
    const smat = p.surface_material && P.doc.materials?.[p.surface_material];   // a library Surface material: StandardMaterial3D, triplanar (the surface has no UVs)
    const mat = smat ? await godotStandardMaterial(smat.spec, { S, E: E1, add: (f, b) => out.add(f, b), C, num, V3, name: safeFile(smat.name), report, triplanar: true }) : S('ShaderMaterial', { shader: E1('Shader', 'diffuser/shaders/diffuser_liquid.gdshader'), 'shader_parameter/tint': C(p.color || '#ffffff'), 'shader_parameter/depth_color': C(p.absorption_color || '#ffffff'),
      'shader_parameter/depth_distance': num(p.absorption_distance ?? 1), 'shader_parameter/ior': num(p.ior ?? 1.333), 'shader_parameter/clarity': num(p.transmission ?? 1), 'shader_parameter/roughness_value': num(p.roughness ?? 0.02),
      'shader_parameter/glow_color': C(p.emission_color || '#000000'), 'shader_parameter/glow': num(p.emission_strength || 0) });
    nodesOut.push(nodeLine(n, null, ` instance=${E1('PackedScene', file)}`), ...common(n), `script = ${E1('Script', 'diffuser/scripts/diffuser_liquid.gd')}`, `material = ${mat}`, `fps = ${num(lf.fps)}`, '');
    report.push(['bake', n.name, `${lf.frames.length} liquid frames in ${file} (one mesh per frame), shown frame by frame by diffuser_liquid.gd with a refracting .gdshader.${lf.baked ? '' : ' From the live preview: bake it for the smooth surface.'}`]);
  };
  const worldOf = (id) => { const m = new THREE.Matrix4(); for (let x = node(id); x; x = node(x.parent)) m.premultiply(localMatrix(x, null)); return m; };

  // ---------- root, environment, animations ----------
  const root = node(P.doc.scene.root);
  await walk(root.id);
  // collider meshes for particles: one GPUParticlesCollisionSDF3D around them (bake it in Godot)
  if (Object.values(nodes()).some((n) => n.type === 'GPUParticles3D' && n.props.process?.collision_mode && n.props.process.collision_mode !== 'disabled')) {
    const box = new THREE.Box3();
    for (const c of colliderNodes()) { const t = colliderTris(c); if (!t?.tris.length) continue; const m = worldOf(c.id); const v = new THREE.Vector3(); for (let i = 0; i < t.tris.length; i += 3) box.expandByPoint(v.set(t.tris[i], t.tris[i + 1], t.tris[i + 2]).applyMatrix4(m)); }
    if (!box.isEmpty()) {
      box.expandByScalar(0.2); const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      nodesOut.push('[node name="DiffuserColliders" type="GPUParticlesCollisionSDF3D" parent="."]', `transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${num(c.x)}, ${num(c.y)}, ${num(c.z)})`, `size = ${V3(sz.toArray())}`, 'resolution = 2', '');
      report.push(['convert', 'Colliders', 'Particles collide with the collider meshes through a GPUParticlesCollisionSDF3D named DiffuserColliders: select it in Godot and press "Bake SDF" once.']);
    }
  }
  const W = P.doc.world;
  // HDRI: a PanoramaSkyMaterial with the original .hdr / .exr (Godot imports both), light and reflections from the sky
  const H = hdriSettings(); let hdriSky = null;
  if (W.background === 'hdri') {
    const hb = await hdriBytes(H.key);
    if (hb) {
      const f = `diffuser/hdri/${safeFile(hb.name)}.${hb.ext}`; out.add(f, hb.bytes);
      hdriSky = S('Sky', { sky_material: S('PanoramaSkyMaterial', { panorama: E('Texture2D', f), energy_multiplier: num(H.energy) }) });
      if (H.visible && H.blur > 0.02) report.push(['convert', 'HDRI', 'Godot has no background blur for a panorama sky: the HDRI shows sharp behind the scene (its light is the same).']);
    } else report.push(['skip', 'HDRI', 'The HDRI file is missing: the background colour is used.']);
  }
  const PS = postSettings(W);
  const env = {
    background_mode: W.background === 'sky' || (hdriSky && H.visible) ? '2' : '1', background_color: W.background === 'sky' || (hdriSky && H.visible) ? undefined : C(W.bg),
    background_energy_multiplier: hdriSky && H.visible ? num(H.bg_energy ?? 1) : undefined,
    sky_rotation: hdriSky ? V3([0, ((H.rotation || 0) + HDRI_YAW_GODOT) * Math.PI / 180, 0]) : undefined,
    sky: hdriSky || (W.background === 'sky' ? S('Sky', { sky_material: S('ProceduralSkyMaterial', { sky_top_color: C(W.sky_top), sky_horizon_color: C(W.sky_horizon || '#b9c6d6'), ground_horizon_color: C(W.sky_horizon || '#b9c6d6') }) }) : undefined),
    ambient_light_source: hdriSky ? '3' : '2', reflected_light_source: hdriSky ? '2' : undefined, ambient_light_color: hdriSky ? undefined : C(W.ambient), ambient_light_energy: hdriSky ? undefined : num(W.ambient_energy ?? 0.4),
    tonemap_mode: String(TONEMAP[W.tonemap] ?? 3), tonemap_exposure: num(W.exposure ?? 1),
    glow_enabled: W.glow !== false ? 'true' : undefined, glow_intensity: W.glow !== false ? num(W.glow_intensity ?? 0.8) : undefined, glow_hdr_threshold: W.glow !== false ? num(W.glow_threshold ?? 0.9) : undefined,
    // Material-shading post: SSAO, SSR, volumetric fog (Diffuser's names follow Godot's)
    ssao_enabled: PS.ao.enabled ? 'true' : undefined, ssao_radius: PS.ao.enabled ? num(PS.ao.radius * 2) : undefined, ssao_intensity: PS.ao.enabled ? num(PS.ao.intensity * 2) : undefined, ssao_power: PS.ao.enabled ? num(1 + (1 - PS.ao.falloff)) : undefined,
    ssr_enabled: PS.ssr.enabled ? 'true' : undefined, ssr_max_steps: PS.ssr.enabled ? '64' : undefined, ssr_depth_tolerance: PS.ssr.enabled ? num(PS.ssr.thickness) : undefined,
    volumetric_fog_enabled: PS.fog.enabled ? 'true' : undefined, volumetric_fog_density: PS.fog.enabled ? num(PS.fog.height_falloff > 0 ? 0 : PS.fog.density) : undefined,
    volumetric_fog_albedo: PS.fog.enabled ? C(PS.fog.albedo) : undefined, volumetric_fog_emission: PS.fog.enabled ? C(PS.fog.emission) : undefined, volumetric_fog_emission_energy: PS.fog.enabled ? num(PS.fog.emission_energy) : undefined,
    volumetric_fog_anisotropy: PS.fog.enabled ? num(PS.fog.anisotropy) : undefined, volumetric_fog_length: PS.fog.enabled ? num(PS.fog.length) : undefined,
  };
  // 0.13: Adjustments, SDFGI, a sky shader
  if (adjustOn(W)) Object.assign(env, { adjustment_enabled: 'true', adjustment_brightness: num(W.adjust.brightness ?? 1), adjustment_contrast: num(W.adjust.contrast ?? 1), adjustment_saturation: num(W.adjust.saturation ?? 1) });
  if (GI.mode === 'sdfgi') Object.assign(env, { sdfgi_enabled: 'true', sdfgi_cascades: String(Math.round(GI.sdfgi_cascades)), sdfgi_min_cell_size: num(GI.sdfgi_min_cell), sdfgi_use_occlusion: GI.sdfgi_occlusion ? 'true' : undefined, sdfgi_energy: num(GI.energy) });
  if (W.sky_shader?.code) {
    const f = `diffuser/shaders/sky_${safeFile(W.sky_shader.name || 'sky')}.gdshader`; out.add(f, withCredit(W.sky_shader, W.sky_shader.code));
    Object.assign(env, { background_mode: '2', background_color: undefined, sky: S('Sky', { sky_material: S('ShaderMaterial', { shader: E1('Shader', f) }) }), sky_rotation: undefined, ambient_light_source: '3', reflected_light_source: '2', ambient_light_color: undefined, ambient_light_energy: undefined });
    report.push(['native', 'Sky shader', `${W.sky_shader.name}: the sky (a Sky with its ShaderMaterial), lighting and reflections from it.${hdriSky ? ' It replaces the HDRI in Godot.' : ''}`]);
  }
  else if (cloudSettings()) {   // World ▸ Clouds: the same ray-marched clouds as Diffuser's viewport, as a sky shader
    const f = 'diffuser/shaders/sky_clouds.gdshader'; out.add(f, godotSkyShader(W));
    Object.assign(env, { background_mode: '2', background_color: undefined, sky: S('Sky', { sky_material: S('ShaderMaterial', { shader: E1('Shader', f) }) }), sky_rotation: undefined, ambient_light_source: hdriSky ? '3' : '2', reflected_light_source: '2' });
    report.push(['native', 'Clouds', `A sky shader (${f}) with the same clouds, drifting with TIME and lit by the first DirectionalLight3D.${hdriSky ? ' It replaces the HDRI as the background in Godot.' : ''}`]);
  }
  if (PS.ao.enabled) report.push(['convert', 'Ambient occlusion', 'Godot SSAO: radius and intensity are converted (Godot\'s scale differs), so it may look slightly different.']);
  nodesOut.push(`[node name="WorldEnvironment" type="WorldEnvironment" parent="."]`, `environment = ${S('Environment', env)}`, '');
  nodesOut.push(...godotSoftScene({ S, E1, out, names, str, nodePath, num, V3, C, report }));
  nodesOut.push(...await godotBakedSoft({ E1, out, names, str, report }));
  // height fog: a world-wide FogVolume whose FogMaterial thins out with height
  if (PS.fog.enabled && PS.fog.height_falloff > 0) nodesOut.push('[node name="DiffuserFog" type="FogVolume" parent="."]', `transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, ${num(PS.fog.height || 0)}, 0)`, 'shape = 4',
    `material = ${S('FogMaterial', { density: num(PS.fog.density), albedo: C(PS.fog.albedo), emission: C(PS.fog.emission, 1, PS.fog.emission_energy ?? 1), height_falloff: num(PS.fog.height_falloff) })}`, '');
  // 0.13: GI nodes
  if (GI.mode === 'voxelgi') {
    const b = sceneBounds();
    nodesOut.push('[node name="VoxelGI" type="VoxelGI" parent="."]', `transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${b.center.map(num).join(', ')})`, `size = ${V3(b.size)}`, `subdiv = ${{ 64: 0, 128: 1, 256: 2, 512: 3 }[GI.voxel_subdiv] ?? 1}`, '');
    report.push(['convert', 'Global illumination', `A VoxelGI node around the scene (${b.size.map((v) => v.toFixed(1)).join(' × ')} m): select it in Godot and press Bake. Its energy is set on the baked data (Energy ${GI.energy}).`]);
  } else if (godotLM) {
    nodesOut.push('[node name="LightmapGI" type="LightmapGI" parent="."]', 'quality = 1', 'bounces = 3', '');
    report.push(['convert', 'Global illumination', 'A LightmapGI node: select it in Godot and press Bake Lightmaps. Diffuser\'s primitives get UV2 (add_uv2); imported models need Light Baking › Static Lightmaps in their Godot import settings.']);
  } else if (GI.mode === 'sdfgi') report.push(['native', 'Global illumination', 'Environment › SDFGI (Forward+ renderer), computed by Godot as the game runs.']);
  // 0.13: screen shaders: 2D ones as full-screen ColorRects on a CanvasLayer (a BackBufferCopy before each
  // one after the first, so it reads the picture with the previous effect), 3D ones as full-screen quads
  const fxList = (W.screen_fx || []).filter((e) => e.enabled !== false);
  const shaderParams = async (e) => {
    const props = {}; const info = parseGdshader(e.code);
    for (const u of info.uniforms) {
      const v = e.params?.[u.name]; if (v === undefined || v === null || /hint_(screen|depth|normal_roughness)_texture/.test(u.hints.join(','))) continue;
      const color = u.hints.some((x) => /source_color/.test(x)); const key = `shader_parameter/${u.name}`;
      if (u.type === 'sampler2D') { const ib = typeof v === 'string' && imageBytes(v); if (ib?.bytes) { const f = `diffuser/textures/${safeFile(ib.name.replace(/\.\w+$/, ''))}${/\.\w+$/.exec(ib.name)?.[0] || '.png'}`; out.add(f, ib.bytes); props[key] = E1('Texture2D', f); } continue; }
      if (u.type === 'bool') props[key] = v ? 'true' : 'false';
      else if (/^(int|uint)$/.test(u.type)) props[key] = String(Math.round(+v || 0));
      else if (u.type === 'float') props[key] = num(+v || 0);
      else if (Array.isArray(v)) { const n2 = +u.type.slice(-1); const a = v.slice(0, n2).map((x) => (/^[iu]vec/.test(u.type) ? String(Math.round(x)) : num(x))); props[key] = color && n2 >= 3 ? `Color(${[...a.slice(0, 3), n2 === 4 ? a[3] : '1'].join(', ')})` : `${/^ivec/.test(u.type) ? 'Vector' + n2 + 'i' : 'Vector' + n2}(${a.join(', ')})`; }
    }
    return props;
  };
  const canvasFx = fxList.filter((e) => e.role !== 'screen-spatial'), quadFx = fxList.filter((e) => e.role === 'screen-spatial');
  for (const [i, e] of quadFx.entries()) {
    const f = `diffuser/shaders/screen_${safeFile(e.name)}_${e.id}.gdshader`; out.add(f, withCredit(e, e.code));
    const mat = S('ShaderMaterial', { render_priority: String(i), shader: E1('Shader', f), ...(await shaderParams(e)) });
    nodesOut.push(`[node name=${str('Screen ' + e.name)} type="MeshInstance3D" parent="."]`, 'cast_shadow = 0', 'extra_cull_margin = 16384.0', `mesh = ${S('QuadMesh', { flip_faces: 'true', size: 'Vector2(2, 2)' })}`, `material_override = ${mat}`, '');
  }
  if (canvasFx.length) {
    nodesOut.push('[node name="ScreenShaders" type="CanvasLayer" parent="."]', 'layer = 100', '');
    for (const [i, e] of canvasFx.entries()) {
      const f = `diffuser/shaders/screen_${safeFile(e.name)}_${e.id}.gdshader`; out.add(f, withCredit(e, e.code));
      if (i > 0) nodesOut.push(`[node name="BackBufferCopy${i}" type="BackBufferCopy" parent="ScreenShaders"]`, 'copy_mode = 2', '');
      nodesOut.push(`[node name=${str(e.name)} type="ColorRect" parent="ScreenShaders"]`, 'anchors_preset = 15', 'anchor_right = 1.0', 'anchor_bottom = 1.0', 'grow_horizontal = 2', 'grow_vertical = 2', 'mouse_filter = 2',
        `material = ${S('ShaderMaterial', { shader: E1('Shader', f), ...(await shaderParams(e)) })}`, '');
    }
  }
  if (fxList.length) report.push(['native', `${fxList.length} screen shader(s)`, `${canvasFx.length ? `${canvasFx.length} on a CanvasLayer (full-screen ColorRects${canvasFx.length > 1 ? ' with BackBufferCopy between them' : ''})` : ''}${canvasFx.length && quadFx.length ? '; ' : ''}${quadFx.length ? `${quadFx.length} on full-screen quads (MeshInstance3D)` : ''}.`]);
  if (credits.length) out.add('diffuser/shaders/CREDITS.txt', `Shaders in this project made by others (kept with their licenses):\n\n${[...new Set(credits)].map((c) => '- ' + c).join('\n')}\n`);
  // animations
  const anims = P.doc.animations.slice(); const lib = [];
  const autoClips = Object.values(nodes()).filter((x) => x.type === 'Instance' && x.props.clip && x.props.clip !== '__auto');
  for (const a of anims.length ? anims : (autoClips.length ? [{ id: '_idle', name: 'idle', length: 1, loop: 'linear', tracks: [] }] : [])) {
    const props = { resource_name: str(a.name), length: num(a.length), loop_mode: LOOP[a.loop] ?? 0, step: num(a.step || 0.1) };
    const tracks = a.tracks.filter((t) => t.enabled !== false && node(t.node));
    // imported clips that play on their own become Animation Playback keys at 0 s
    for (const x of autoClips) if (!tracks.some((t) => t.node === x.id && t.type === 'animation')) tracks.push({ type: 'animation', node: x.id, keys: [{ t: 0, v: x.props.clip }], _auto: true });
    let ti = 0;
    for (const t of tracks) {
      const n = node(t.node); const path = nodePath(t.node, names); const pre = `tracks/${ti}/`;
      if (lmKeys.has(t.node) && t.type === 'value' && /^material:/.test(t.prop)) { report.push(['skip', `${a.name}: ${n.name} ${t.prop}`, 'Material tracks on light-mapped meshes are left out (the light map replaces the material).']); continue; }
      const kv = [];
      if (['position_3d', 'rotation_3d', 'scale_3d'].includes(t.type)) {
        const arr = []; for (const k of t.keys) arr.push(num(k.t), num(k.e ?? 1), ...k.v.map(num));
        kv.push(`${pre}type="${t.type}"`, `${pre}imported=false`, `${pre}enabled=true`, `${pre}path=NodePath(${str(path)})`, `${pre}interp=${INTERP[t.interp] ?? 1}`, `${pre}loop_wrap=${t.wrap === false ? 'false' : 'true'}`, `${pre}keys=PackedFloat32Array(${arr.join(', ')})`);
      } else if (t.type === 'value') {
        const pr = PROPS[t.prop]; if (!pr) continue;
        const fmt = (v) => (pr.kind === 'color' ? C(v) : pr.kind === 'bool' ? (v ? 'true' : 'false') : pr.kind === 'vec3' ? V3(v) : num(v));
        const gp = pr.godot;
        kv.push(`${pre}type="value"`, `${pre}imported=false`, `${pre}enabled=true`, `${pre}path=NodePath(${str(path + ':' + gp)})`, `${pre}interp=${INTERP[t.interp] ?? 1}`, `${pre}loop_wrap=${t.wrap === false ? 'false' : 'true'}`,
          `${pre}keys={\n"times": PackedFloat32Array(${t.keys.map((k) => num(k.t)).join(', ')}),\n"transitions": PackedFloat32Array(${t.keys.map((k) => num(k.e ?? 1)).join(', ')}),\n"update": ${UPDATE[t.update] ?? (pr.kind === 'bool' ? 1 : 0)},\n"values": [${t.keys.map((k) => fmt(k.v)).join(', ')}]\n}`);
      } else if (t.type === 'bezier') {
        const [pp, c] = splitBezierProp(t.prop); const gp = (PROPS[pp]?.godot || pp) + (c >= 0 ? ':' + 'xyz'[c] : '');
        const pts = []; for (const k of t.keys) pts.push(num(k.v), num(k.in?.[0] ?? -0.25), num(k.in?.[1] ?? 0), num(k.out?.[0] ?? 0.25), num(k.out?.[1] ?? 0));
        kv.push(`${pre}type="bezier"`, `${pre}imported=false`, `${pre}enabled=true`, `${pre}path=NodePath(${str(path + ':' + gp)})`, `${pre}interp=1`, `${pre}loop_wrap=true`,
          `${pre}keys={\n"handle_modes": PackedInt32Array(${t.keys.map((k) => HANDLE[k.mode] ?? 2).join(', ')}),\n"points": PackedFloat32Array(${pts.join(', ')}),\n"times": PackedFloat32Array(${t.keys.map((k) => num(k.t)).join(', ')})\n}`);
      } else if (t.type === 'animation') {
        const clips = t.keys.map((k) => (k.v === '[stop]' ? '[stop]' : k.v));
        kv.push(`${pre}type="animation"`, `${pre}imported=false`, `${pre}enabled=true`, `${pre}path=NodePath(${str(path + '/AnimationPlayer')})`,
          `${pre}keys={\n"clips": PackedStringArray(${clips.map(str).join(', ')}),\n"end_offsets": PackedFloat32Array(${clips.map(() => '0.0').join(', ')}),\n"start_offsets": PackedFloat32Array(${clips.map(() => '0.0').join(', ')}),\n"times": PackedFloat32Array(${t.keys.map((k) => num(k.t)).join(', ')})\n}`);
      } else continue;
      props[`__t${ti}`] = kv.join('\n'); ti++;
    }
    // write the animation with its tracks as raw lines
    const id = `Animation_${++rid}`;
    sub.push(`[sub_resource type="Animation" id="${id}"]\n${Object.entries(props).map(([k, v]) => (k.startsWith('__t') ? v : `${k} = ${v}`)).join('\n')}\n`);
    lib.push([a.name, id]);
  }
  if (lib.length) {
    const libId = S('AnimationLibrary', { _data: `{\n${lib.map(([nm, id]) => `${str(nm)}: SubResource("${id}")`).join(',\n')}\n}` });
    const auto = P.doc.animations.find((a) => a.id === P.doc.player.autoplay)?.name || (anims.length ? null : 'idle');
    nodesOut.push(`[node name="AnimationPlayer" type="AnimationPlayer" parent="."]`, `libraries = {\n"": ${libId}\n}`, auto ? `autoplay = ${str(auto)}` : '', '');
  }
  // the scene file
  const tscn = [`[gd_scene load_steps=${ext.length + sub.length + 1} format=3]`, '', ...ext, '', ...sub, `[node name=${str(names.get(root.id))} type="Node3D"]`, '', ...nodesOut.filter((l, i, a) => !(l === '' && a[i - 1] === ''))].join('\n').replace(/\n{3,}/g, '\n\n');
  out.add(`${base}.tscn`, tscn.split('\n').filter((l) => l !== '' || true).join('\n'));
  out.add('project.godot', `; Exported by Diffuser ${P.doc.app || ''}\nconfig_version=5\n\n[application]\n\nconfig/name=${str(P.doc.name || base)}\nrun/main_scene="res://${base}.tscn"\nconfig/features=PackedStringArray("4.3", "Forward Plus")\n\n[rendering]\n\nanti_aliasing/quality/msaa_3d=2\n`);
  out.add('README - Diffuser export.txt', `This Godot 4 project was exported by Diffuser.\n\nOpen it with Godot 4.2 or newer (Project Manager › Import › this folder) and run the main scene ${base}.tscn.\nThe scene uses Godot's own nodes: GPUParticles3D, lights, cameras, meshes, materials, .gdshader shaders, AnimationPlayer and WorldEnvironment.\n${lmRes ? 'Baked lighting: diffuser/lightmap.exr on UV2, applied by diffuser/scripts/diffuser_baked_light.gd.\n' : ''}${[...nodesOut].some((l) => l.includes('diffuser_volume')) ? 'Gas simulations: flipbook frames in diffuser/volumes, drawn by diffuser/shaders/diffuser_volume.gdshader and played by diffuser/scripts/diffuser_volume.gd.\n' : ''}`);
  step('Writing files');
  const dir = await out.flush((f) => onProgress?.(`Writing files… ${Math.round(f * 100)}%`));
  return { dir, files: out.files.size, bytes: out.size(), main: `${base}.tscn` };
}
