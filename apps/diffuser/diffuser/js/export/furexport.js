// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Real-time fur in the engines. Godot: diffuser_fur.gdshader (fur.js's own maths and lighting) drawn in layers that
// diffuser_fur.gd sets up. Unreal: the layers as one mesh and a masked material with the same maths in HLSL. Blender: its
// hair particles (FUR_BLENDER_PY).
import * as THREE from 'three';
import { contentOf } from '../viewport.js';
import { fur, furOn, furNodes, furSources, furGeometry, FUR_BEND, FUR_STRAND } from '../fur.js';
import { steadyWind } from '../softbody.js';
import { worldMatrix, evalAt, exportAnim } from './common.js';
import { clipsOf } from '../importers.js';

export const FUR_GDSHADER = `// Fur from Diffuser: one layer ("shell") of many. diffuser_fur.gd makes a material per layer and chains them.
shader_type spatial;
render_mode cull_disabled, depth_draw_opaque, ambient_light_disabled;

uniform float layer : hint_range(0.0, 1.0) = 0.5;      // height of this layer: 0 skin, 1 tips
uniform float layer_step = 0.03;
uniform float fur_length = 0.1;
uniform float density = 110.0;                          // strands along one metre
uniform float thickness : hint_range(0.0, 1.0) = 0.6;
uniform float length_random : hint_range(0.0, 1.0) = 0.45;
uniform float angle = 0.7;                              // radians from straight out
uniform vec3 comb = vec3(0.0, -1.0, 0.0);
uniform float sag = 0.35;
uniform float clump : hint_range(0.0, 1.0) = 0.45;
uniform float frizz : hint_range(0.0, 1.0) = 0.25;
uniform vec3 root_color : source_color = vec3(0.3, 0.17, 0.1);
uniform vec3 tip_color : source_color = vec3(0.85, 0.63, 0.4);
uniform float color_random : hint_range(0.0, 1.0) = 0.3;
uniform float shine = 0.5;
uniform sampler2D base_texture : source_color, hint_default_white;   // the mesh's own colours, when "Mesh colours" is on
uniform vec4 base_color : source_color = vec4(1.0);
uniform vec3 wind = vec3(0.0);                          // metres per second, world space
uniform float gusts = 0.6;
uniform float wind_response = 1.0;
uniform float swing = 1.0;
uniform mat4 lag = mat4(1.0);                           // where the mesh was a moment ago (set by the script)
uniform bool own_normals = false;                       // true: smooth normals from the mesh (skinned models)
uniform float ambient_boost = 1.0;

varying vec3 v_root;
varying vec3 v_n;
varying vec3 v_t;
varying float v_mask;
varying float v_rel;
varying float v_rnd;
varying float v_ao;
${FUR_BEND}
${FUR_STRAND}

void vertex() {
  // CUSTOM0: rest position in metres, how much fur grows. CUSTOM1: smooth rest normal, how freely the coat lies there
  v_root = CUSTOM0.xyz; v_mask = CUSTOM0.w; v_n = CUSTOM1.xyz;
  vec3 n = normalize((MODEL_MATRIX * vec4(own_normals ? NORMAL : CUSTOM1.xyz, 0.0)).xyz);
  vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; float len = fur_length * v_mask;
  vec3 back = ((lag * vec4(VERTEX, 1.0)).xyz - w) * swing / max(len, 0.02) * 0.35; back *= min(1.0, 1.5 / max(length(back), 0.0001));
  vec3 t; w += len * fur_bend(n, v_root, CUSTOM1.w, comb, angle, sag, wind, gusts, wind_response, back, TIME, layer, t);
  v_t = (VIEW_MATRIX * vec4(t, 0.0)).xyz;
  VERTEX = (inverse(MODEL_MATRIX) * vec4(w, 1.0)).xyz; NORMAL = normalize((inverse(MODEL_MATRIX) * vec4(n, 0.0)).xyz);
}

void fragment() {
  if (v_mask < 0.03) { discard; }
  bool under = layer < layer_step * 1.6;               // the lowest layer: undercoat, no skin shows
  vec4 s = fur_strand(v_root, v_n, layer, max(length(dFdx(v_root)), length(dFdy(v_root))), density, thickness, length_random, clump, frizz);
  if (!under && s.x < 0.5) { discard; }
  v_rel = under ? 0.0 : s.y; v_rnd = s.z; v_ao = mix(0.22, 1.0, smoothstep(0.0, 0.85, layer));
  vec3 base = texture(base_texture, UV).rgb * base_color.rgb;
  ALBEDO = base * mix(root_color, tip_color, pow(v_rel, 1.15)) * (1.0 + color_random * (s.w - 0.5) * 1.2);
  NORMAL = normalize(FRONT_FACING ? NORMAL : -NORMAL); ROUGHNESS = 1.0; SPECULAR = 0.0;
  EMISSION = ALBEDO * v_ao * FUR_AMBIENT;
}

// hair lighting (Kajiya-Kay with two highlights), as in Diffuser
void light() {
  vec3 T = normalize(v_t); vec3 H = normalize(LIGHT + VIEW); float tl = dot(T, LIGHT);
  float wrap = clamp((dot(NORMAL, LIGHT) + 0.35) / 1.35, 0.0, 1.0); vec3 e = LIGHT_COLOR * ATTENUATION * v_ao / PI;
  DIFFUSE_LIGHT += e * wrap * mix(1.0, sqrt(max(0.0, 1.0 - tl * tl)), 0.65);
  DIFFUSE_LIGHT += e * PI * v_rel * 0.35 * pow(clamp(dot(-LIGHT, VIEW) * 0.5 + 0.5, 0.0, 1.0), 6.0) * smoothstep(-0.9, 0.2, dot(NORMAL, LIGHT));
  float sh = (v_rnd - 0.5) * 0.25; float a1 = dot(normalize(T + NORMAL * (0.08 + sh)), H); float a2 = dot(normalize(T - NORMAL * (0.18 - sh)), H);
  SPECULAR_LIGHT += LIGHT_COLOR * ATTENUATION * v_ao * wrap * shine * (0.10 * pow(max(0.0, 1.0 - a1 * a1), 45.0) * smoothstep(-1.0, 0.0, a1) + ALBEDO * 0.55 * v_rel * pow(max(0.0, 1.0 - a2 * a2), 12.0));
}
`.replace('render_mode cull_disabled, depth_draw_opaque, ambient_light_disabled;', 'render_mode cull_disabled, depth_draw_opaque;').replace('uniform float ambient_boost = 1.0;\n', '').replace("  EMISSION = ALBEDO * v_ao * FUR_AMBIENT;\n", '  AO = v_ao; AO_LIGHT_AFFECT = 0.0;\n');

export const FUR_GD = `@tool
# Fur from Diffuser, in real time: draws the surface in many thin layers with diffuser_fur.gdshader. It bends with the
# wind and swings when the object moves. Change wind while the game runs (a storm, a passing train): it is just a property.
# Speed: every layer draws the mesh once more. Lower "layers" on small or distant objects.
extends Node3D

@export var wind := Vector3.ZERO: set = _set_wind   ## metres per second, world space
@export var gusts := 0.6: set = _set_gusts
@export_range(4, 96) var layers := 32
@export var swing := 1.0
@export var settings := {}                          ## the shader's parameters
@export var use_mesh_colors := false
# the surface, for still meshes (Diffuser rounded its edges for the fur); empty: the parent's own meshes, skinned or not
@export var points: PackedVector3Array
@export var uvs: PackedVector2Array
@export var roots: PackedFloat32Array               ## per point: rest position in metres, how much fur grows
@export var normals: PackedFloat32Array             ## per point: smooth normal, how freely the coat lies
@export var indices: PackedInt32Array
@export var region := 1.0                           ## parent's own meshes: the part from the top down that grows fur
@export var facing := -1.0

const SHADER := preload("diffuser_fur.gdshader")
var _mats: Array = []       # [node that moves, its materials, spring position, spring speed]

func _ready() -> void:
	_mats.clear()
	for c in get_children(true):
		if c.has_meta("diffuser_fur"):
			c.queue_free()
	if points.size() > 0:
		var a := []
		a.resize(Mesh.ARRAY_MAX)
		a[Mesh.ARRAY_VERTEX] = points
		var n := PackedVector3Array()
		n.resize(points.size())
		for i in points.size():
			n[i] = Vector3(normals[4 * i], normals[4 * i + 1], normals[4 * i + 2])
		a[Mesh.ARRAY_NORMAL] = n
		if uvs.size() == points.size():
			a[Mesh.ARRAY_TEX_UV] = uvs
		a[Mesh.ARRAY_CUSTOM0] = roots
		a[Mesh.ARRAY_CUSTOM1] = normals
		a[Mesh.ARRAY_INDEX] = indices
		var m := MeshInstance3D.new()
		m.set_meta("diffuser_fur", true)
		m.mesh = _array_mesh([a], [null])
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		m.extra_cull_margin = float(settings.get("fur_length", 0.1)) * 1.5
		add_child(m, false, Node.INTERNAL_MODE_BACK)
		var src := get_parent() as MeshInstance3D
		m.material_override = _chain(m, src.get_active_material(0) if src else null, false)
	else:
		for mi in _meshes(get_parent()):
			_grow_on(mi)

func _meshes(n: Node) -> Array[MeshInstance3D]:
	var out: Array[MeshInstance3D] = []
	if n is MeshInstance3D and not n.has_meta("diffuser_fur"):
		out.append(n)
	for c in n.get_children():
		if c != self and c is Node3D:
			out.append_array(_meshes(c))
	return out

func _array_mesh(surfaces: Array, mats: Array) -> ArrayMesh:
	var am := ArrayMesh.new()
	var f := (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT) | (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT)
	for i in surfaces.size():
		var bones = surfaces[i][Mesh.ARRAY_BONES]
		var g := f
		if bones != null and bones.size() == surfaces[i][Mesh.ARRAY_VERTEX].size() * 8:
			g |= Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS
		am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, surfaces[i], [], {}, g)
		am.surface_set_material(i, mats[i])
	return am

# a model's own mesh: the same mesh with the rest position added to every vertex, and the layers over its materials
func _grow_on(mi: MeshInstance3D) -> void:
	if mi.mesh == null or mi.mesh.get_surface_count() == 0:
		return
	if not mi.mesh.has_meta("diffuser_fur"):
		var gt := mi.global_transform
		var s := gt.basis.get_scale().x
		var top := -INF
		var bot := INF
		for i in mi.mesh.get_surface_count():
			for v: Vector3 in mi.mesh.surface_get_arrays(i)[Mesh.ARRAY_VERTEX]:
				var y := (gt * v).y
				top = maxf(top, y)
				bot = minf(bot, y)
		var cut := top - (top - bot) * region
		var surf := []
		var mats := []
		for i in mi.mesh.get_surface_count():
			var a: Array = mi.mesh.surface_get_arrays(i)
			var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX]
			var n: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
			var c0 := PackedFloat32Array()
			var c1 := PackedFloat32Array()
			c0.resize(v.size() * 4)
			c1.resize(v.size() * 4)
			for k in v.size():
				var grow := 1.0
				if region < 1.0 and ((gt * v[k]).y < cut or (gt.basis * n[k]).normalized().y < facing):
					grow = 0.0
				c0[4 * k] = v[k].x * s
				c0[4 * k + 1] = v[k].y * s
				c0[4 * k + 2] = v[k].z * s
				c0[4 * k + 3] = grow
				c1[4 * k] = n[k].x
				c1[4 * k + 1] = n[k].y
				c1[4 * k + 2] = n[k].z
				c1[4 * k + 3] = 1.0
			a[Mesh.ARRAY_CUSTOM0] = c0
			a[Mesh.ARRAY_CUSTOM1] = c1
			surf.append(a)
			mats.append(mi.mesh.surface_get_material(i))
		var am := _array_mesh(surf, mats)
		am.set_meta("diffuser_fur", true)
		mi.mesh = am
	mi.extra_cull_margin = float(settings.get("fur_length", 0.1)) * 1.5
	mi.material_overlay = _chain(mi, mi.get_active_material(0), true)

func _chain(moves: Node3D, base: Material, own_normals: bool) -> ShaderMaterial:
	var first: ShaderMaterial = null
	var list: Array[ShaderMaterial] = []
	for i in range(1, layers + 1):   # from the tips down: what is in front hides the rest cheaply
		var m := ShaderMaterial.new()
		m.shader = SHADER
		for k in settings:
			m.set_shader_parameter(k, settings[k])
		m.set_shader_parameter("layer", 1.0 - float(i - 1) / layers)
		m.set_shader_parameter("layer_step", 1.0 / layers)
		m.set_shader_parameter("own_normals", own_normals)
		m.set_shader_parameter("wind", wind)
		m.set_shader_parameter("gusts", gusts)
		m.set_shader_parameter("swing", swing)
		m.set_shader_parameter("lag", Projection(moves.global_transform))
		if use_mesh_colors and base is BaseMaterial3D:
			m.set_shader_parameter("base_color", base.albedo_color)
			if base.albedo_texture:
				m.set_shader_parameter("base_texture", base.albedo_texture)
		if list.size() > 0:
			list[-1].next_pass = m
		else:
			first = m
		list.append(m)
	_mats.append([moves, list, moves.global_transform, Transform3D(Basis(Vector3.ZERO, Vector3.ZERO, Vector3.ZERO), Vector3.ZERO)])
	return first

func _process(delta: float) -> void:   # a damped spring follows the object: the fur trails behind it and settles
	var h := minf(delta, 0.05) / 4.0
	for e in _mats:
		if not is_instance_valid(e[0]):
			continue
		var g: Transform3D = e[0].global_transform
		var x: Transform3D = e[2]
		var v: Transform3D = e[3]
		if x.is_equal_approx(g) and v.basis.x.length() + v.basis.y.length() + v.basis.z.length() + v.origin.length() < 0.001:
			continue
		for i in 4:
			for c in 3:
				v.basis[c] += ((g.basis[c] - x.basis[c]) * 170.0 - v.basis[c] * 11.0) * h
				x.basis[c] += v.basis[c] * h
			v.origin += ((g.origin - x.origin) * 170.0 - v.origin * 11.0) * h
			x.origin += v.origin * h
		e[2] = x
		e[3] = v
		for m: ShaderMaterial in e[1]:
			m.set_shader_parameter("lag", Projection(x))

func _set_wind(w: Vector3) -> void:
	wind = w
	for e in _mats:
		for m: ShaderMaterial in e[1]:
			m.set_shader_parameter("wind", w)

func _set_gusts(g: float) -> void:
	gusts = g
	for e in _mats:
		for m: ShaderMaterial in e[1]:
			m.set_shader_parameter("gusts", g)
`;

const windNow = (n) => steadyWind(n, fur(n).wind, 0);
/** Godot: the .tscn lines of a node's fur: a child running diffuser_fur.gd */
export function godotFur(n, ctx) {
  if (!furOn(n)) return []; const { E1, out, names, str, nodePath, num, V3, C, report } = ctx; const p = fur(n), W = windNow(n); const src = furSources(contentOf(n.id)); if (!src.length) return [];
  out.add('diffuser/fur/diffuser_fur.gd', FUR_GD); out.add('diffuser/fur/diffuser_fur.gdshader', FUR_GDSHADER);
  const layers = Math.max(8, Math.round(p.layers * 0.67)); const moving = n.type === 'Instance' && (src.some((o) => o.isSkinnedMesh) || clipsOf(n.props.asset, n.props.piece).length > 0);
  const set = { fur_length: p.length, density: p.density, thickness: p.thickness, length_random: p.length_random, angle: p.angle * Math.PI / 180, sag: p.sag, clump: p.clump, frizz: p.frizz, color_random: p.color_random, shine: p.shine, wind_response: p.wind_response };
  const lines = [`[node name="Fur" type="Node3D" parent=${str(nodePath(n.id, names))}]`, `script = ${E1('Script', 'diffuser/fur/diffuser_fur.gd')}`, `wind = ${V3(W.v)}`, `gusts = ${num(W.gust ?? p.turbulence)}`, `layers = ${layers}`, `swing = ${num(p.swing)}`, `use_mesh_colors = ${p.use_base ? 'true' : 'false'}`,
    `settings = {\n${Object.entries(set).map(([k, v]) => `"${k}": ${num(v)}`).join(',\n')},\n"comb": ${V3(p.comb)},\n"root_color": ${C(p.root_color)},\n"tip_color": ${C(p.tip_color)}\n}`];
  if (moving) { if (p.cover === 'top') lines.push(`region = ${num(p.region)}`, `facing = ${num(p.facing)}`); }
  else {
    const pos = [], uv = [], root = [], nor = [], idx = []; const v = new THREE.Vector3(); const w0 = worldMatrix(n.id, evalAt(0, exportAnim())); void w0;
    for (const o of src) {
      const g = furGeometry(n, o, { maxTris: 5000, detail: 18 }); if (!g) continue; let x = o; while (x && x.name !== '__content') x = x.parent; const rel = new THREE.Matrix4().copy(x.parent.matrixWorld).invert().multiply(o.matrixWorld), N3 = new THREE.Matrix3().getNormalMatrix(rel); const A = g.attributes, base = pos.length / 3;
      for (let i = 0; i < A.position.count; i++) { v.fromBufferAttribute(A.position, i).applyMatrix4(rel); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(A.normal, i).applyMatrix3(N3).normalize(); nor.push(v.x, v.y, v.z, A.furRest.getW(i)); root.push(A.furRoot.getX(i), A.furRoot.getY(i), A.furRoot.getZ(i), A.furRoot.getW(i)); uv.push(A.uv ? A.uv.getX(i) : 0, A.uv ? A.uv.getY(i) : 0); }
      for (let t = 0; t < g.index.count; t += 3) idx.push(base + g.index.getX(t), base + g.index.getX(t + 2), base + g.index.getX(t + 1));   // Godot's front faces are clockwise
    }
    const s = (a) => a.map((x) => String(+x.toFixed(4))).join(', ');
    lines.push(`points = PackedVector3Array(${s(pos)})`, `uvs = PackedVector2Array(${s(uv)})`, `roots = PackedFloat32Array(${s(root)})`, `normals = PackedFloat32Array(${s(nor)})`, `indices = PackedInt32Array(${idx.join(', ')})`);
  }
  report.push(['native', `${n.name}: fur`, `Live: diffuser_fur.gd draws it in ${layers} layers with Diffuser's own shader (wind, swing, lighting)${moving ? ", on the model's own animated mesh" : ''}. Its "wind" can change while the game runs.`]);
  return [...lines, ''];
}

// ---------------------------------------------------------------- Unreal
const hlsl = (s) => s.replace(/\bvec([234])\(0\.0\)/g, (_, k) => `((float${k})0)`).replace(/\bvec([234])\b/g, 'float$1').replace(/\bfract\b/g, 'frac').replace(/\bmix\b/g, 'lerp').replace(/int\(/g, '(int)(');
export function furHLSL() {
  const lib = `struct DiffuserFur {\n${hlsl(FUR_BEND)}\n${hlsl(FUR_STRAND)}\n}; DiffuserFur F;\n`;
  return {
    // rgb: base colour, a: opacity mask
    pixel: `${lib}float3 root = float3(UV1.x, UV1.y, UV2.x); float h = UV2.y; float3 n = N * 2.0 - 1.0;
float4 s = F.fur_strand(root, n, h, max(length(ddx(root)), length(ddy(root))), Density, Thickness, LengthRandom, Clumps, Frizz);
bool under = h < Step * 1.6; float rel = under ? 0.0 : s.y; float3 c = lerp(RootColor, TipColor, pow(rel, 1.15)) * (1.0 + ColorRandom * (s.w - 0.5) * 1.2);
return float4(c * lerp(0.22, 1.0, smoothstep(0.0, 0.85, h)), (under || s.x >= 0.5) ? 1.0 : 0.0);`,
    // world position offset: where the wind takes this layer from where the mesh has it (centimetres, Z up)
    offset: `${lib}float3 root = float3(UV1.x, UV1.y, UV2.x); float h = UV2.y; float3 n = normalize(N * 2.0 - 1.0); float3 t; float3 z = float3(0, 0, 0);
float3 a = F.fur_bend(n, root, 1.0, Comb, Angle, Sag, Wind, Gusts, WindResponse, z, T, h, t);
float3 b = F.fur_bend(n, root, 1.0, Comb, Angle, Sag, z, 0.0, 0.0, z, 0.0, h, t);
float3 d = (a - b) * Length * Mask * 100.0; return float3(d.x, d.z, d.y);`,
  };
}
export function unrealFur() {
  const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
  return furNodes().map((n) => { const p = fur(n), W = windNow(n); return { node: n.name, slot: furSlot(n), scalars: { Density: p.density, Thickness: p.thickness, LengthRandom: p.length_random, Clumps: p.clump, Frizz: p.frizz, ColorRandom: p.color_random, Step: 1 / UNREAL_LAYERS, Angle: p.angle * Math.PI / 180, Sag: p.sag, Gusts: W.gust ?? p.turbulence, WindResponse: p.wind_response, Length: p.length }, vectors: { RootColor: lin(p.root_color), TipColor: lin(p.tip_color), Comb: p.comb, Wind: W.v } }; });
}
export const UNREAL_LAYERS = 28;
export const furSlot = (n) => `Fur_${n.id}`;
export const FUR_PY = String.raw`
# fur: a masked material for the layered fur meshes, with Diffuser's strand maths (its parameters stay editable)
def diffuser_fur():
    FS = M.get('unreal_fur', [])
    if not FS:
        return
    MEL = unreal.MaterialEditingLibrary; MP = unreal.MaterialProperty; made = {}
    code = {k: open(os.path.join(HERE, 'fur', k + '.hlsl'), encoding='utf-8').read() for k in ('pixel', 'offset')}
    for FD in FS:
        try:
            m = tools.create_asset('M_' + FD['slot'], DEST + '/Fur', unreal.Material, unreal.MaterialFactoryNew())
            m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED); m.set_editor_property('two_sided', True)
            y = [0]; src = {}
            def node(cls, x=-900):
                y[0] += 140; return MEL.create_material_expression(m, cls, x, y[0])
            for k, i in (('UV1', 1), ('UV2', 2)):
                e = node(unreal.MaterialExpressionTextureCoordinate); e.set_editor_property('coordinate_index', i); src[k] = (e, '')
            vc = node(unreal.MaterialExpressionVertexColor); src['N'] = (vc, ''); src['Mask'] = (vc, 'A')
            src['T'] = (node(unreal.MaterialExpressionTime), '')
            for k, v in FD['scalars'].items():
                e = node(unreal.MaterialExpressionScalarParameter); e.set_editor_property('parameter_name', k); e.set_editor_property('default_value', float(v)); src[k] = (e, '')
            for k, v in FD['vectors'].items():
                e = node(unreal.MaterialExpressionVectorParameter); e.set_editor_property('parameter_name', k); e.set_editor_property('default_value', unreal.LinearColor(float(v[0]), float(v[1]), float(v[2]), 1.0)); src[k] = (e, '')
            def custom(body, names, kind, desc):
                c = node(unreal.MaterialExpressionCustom, -400); c.set_editor_property('code', body); c.set_editor_property('description', desc); c.set_editor_property('output_type', kind); ins = []
                for n in names:
                    ci = unreal.CustomInput(); ci.set_editor_property('input_name', n); ins.append(ci)
                c.set_editor_property('inputs', ins)
                for n in names:
                    MEL.connect_material_expressions(src[n][0], src[n][1], c, n)
                return c
            px = custom(code['pixel'], ['UV1', 'UV2', 'N', 'Density', 'Thickness', 'LengthRandom', 'Clumps', 'Frizz', 'ColorRandom', 'Step', 'RootColor', 'TipColor'], unreal.CustomMaterialOutputType.CMOT_FLOAT4, 'Diffuser fur strands')
            def mask(r, g, b, a):
                e = node(unreal.MaterialExpressionComponentMask, -150)
                for k, v in (('r', r), ('g', g), ('b', b), ('a', a)): e.set_editor_property(k, v)
                MEL.connect_material_expressions(px, '', e, ''); return e
            MEL.connect_material_property(mask(True, True, True, False), '', MP.MP_BASE_COLOR); MEL.connect_material_property(mask(False, False, False, True), '', MP.MP_OPACITY_MASK)
            r = node(unreal.MaterialExpressionConstant); r.set_editor_property('r', 0.75); MEL.connect_material_property(r, '', MP.MP_ROUGHNESS)
            wo = custom(code['offset'], ['UV1', 'UV2', 'N', 'Mask', 'T', 'Comb', 'Wind', 'Angle', 'Sag', 'Gusts', 'WindResponse', 'Length'], unreal.CustomMaterialOutputType.CMOT_FLOAT3, 'Diffuser fur wind')
            MEL.connect_material_property(wo, '', MP.MP_WORLD_POSITION_OFFSET)
            MEL.recompile_material(m); unreal.EditorAssetLibrary.save_loaded_asset(m); made[FD['slot']] = m
        except Exception as e:
            unreal.log_warning('Diffuser: fur of %s: %s' % (FD['node'], e))
    for a in unreal.EditorAssetLibrary.list_assets(DEST + '/Scene', recursive=True):
        mesh = unreal.load_asset(a)
        if not isinstance(mesh, unreal.StaticMesh):
            continue
        slots = mesh.get_editor_property('static_materials'); hit = False
        for sl in slots:
            nm = str(sl.get_editor_property('material_slot_name'))
            if nm in made:
                sl.set_editor_property('material_interface', made[nm]); hit = True
        if hit:
            mesh.set_editor_property('static_materials', slots)
            try:   # strand positions live in the UVs: they need all their digits
                sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem); bs = sub.get_lod_build_settings(mesh, 0); bs.set_editor_property('use_full_precision_u_vs', True); sub.set_lod_build_settings(mesh, 0, bs)
            except Exception as e:
                unreal.log_warning('Diffuser: fur UV precision: %s' % e)
            unreal.EditorAssetLibrary.save_loaded_asset(mesh)
`;

// ---------------------------------------------------------------- Blender: hair particles
export function blenderFur(names) {
  const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
  return furNodes().map((n) => { const p = fur(n); return { object: names.get(n.id), node: n.name, length: p.length, length_random: p.length_random, density: p.density, thickness: p.thickness, angle: p.angle * Math.PI / 180, comb: [p.comb[0], -p.comb[2], p.comb[1]], sag: p.sag, clump: p.clump, frizz: p.frizz, root: lin(p.root_color), tip: lin(p.tip_color), random: p.color_random, shine: p.shine, top: p.cover === 'top' ? [p.region, p.facing] : null }; });
}
export const FUR_BLENDER_PY = String.raw`
    # fur: Blender's own hair particles with the same length, comb, clumps and colours
    for F in M.get('fur', []):
        try:
            top = bpy.data.objects.get(F['object'])
            obs = [o for o in ([top] + list(top.children_recursive) if top else []) if o.type == 'MESH']
            for ob in obs:
                me = ob.data; mw = ob.matrix_world; sc3 = max(1e-6, sum(mw.to_scale()) / 3)
                area = sum(p.area for p in me.polygons) * sc3 * sc3
                mat = bpy.data.materials.new(F['node'] + '_fur'); mat.use_nodes = True; nt = mat.node_tree
                for nd in list(nt.nodes):
                    nt.nodes.remove(nd)
                out = nt.nodes.new('ShaderNodeOutputMaterial'); hb = nt.nodes.new('ShaderNodeBsdfHairPrincipled'); info = nt.nodes.new('ShaderNodeHairInfo'); mix = nt.nodes.new('ShaderNodeValToRGB')
                hb.parametrization = 'COLOR'; mix.color_ramp.elements[0].color = F['root'] + [1]; mix.color_ramp.elements[1].color = F['tip'] + [1]
                nt.links.new(info.outputs['Intercept'], mix.inputs[0]); nt.links.new(mix.outputs[0], hb.inputs['Color']); nt.links.new(hb.outputs[0], out.inputs['Surface'])
                for sock in hb.inputs:
                    if sock.name == 'Roughness': sock.default_value = 0.45 - 0.15 * min(1, F['shine'])
                    elif sock.name == 'Random Color': sock.default_value = min(1, F['random'])
                if not F.get('top'):   # the undercoat: the skin takes the colour of the roots, as in Diffuser
                    skin = bpy.data.materials.new(F['node'] + '_undercoat'); skin.use_nodes = True
                    for nd in skin.node_tree.nodes:
                        if nd.type == 'BSDF_PRINCIPLED':
                            nd.inputs['Base Color'].default_value = [x * 0.8 for x in F['root']] + [1]; nd.inputs['Roughness'].default_value = 1
                    for i in range(len(me.materials)): me.materials[i] = skin
                me.materials.append(mat)
                mod = ob.modifiers.new('Fur', 'PARTICLE_SYSTEM'); ps = mod.particle_system; st = ps.settings; st.name = F['node'] + ' fur'
                st.type = 'HAIR'; st.use_advanced_hair = True; st.material = len(me.materials)
                want = area * F['density'] ** 2; kids = 30; st.count = int(max(200, min(20000, want / kids))); st.hair_step = 6; st.render_step = 5; st.display_step = 3; st.emit_from = 'FACE'; st.use_modifier_stack = True
                v = F['length'] / 4 / sc3   # Blender's hair is 4 times its starting velocity
                ang = min(F['angle'], 0.7); st.normal_factor = v * math.cos(ang); c = F['comb']; cl = math.sqrt(sum(x * x for x in c)) or 1
                k = v * math.sin(ang) / cl; dirs = [c[0] * k, c[1] * k, c[2] * k - v * 0.35 * F['sag']]; dl = math.sqrt(sum(x * x for x in dirs)); lim = 0.75 * st.normal_factor   # never into the skin of a face turned the other way
                st.object_align_factor = tuple(x * min(1, lim / dl) if dl > 0 else 0 for x in dirs)
                st.factor_random = v * 0.12
                st.child_type = 'INTERPOLATED'; st.rendered_child_count = kids
                for a in ('child_percent', 'child_nbr'):
                    if hasattr(st, a): setattr(st, a, 6); break
                st.clump_factor = 0.7 * F['clump']; st.roughness_2 = 0.02 + 0.08 * F['frizz'] * F['length'] / 0.1; st.roughness_endpoint = 0.02
                st.child_length = 1.0; st.child_length_threshold = F['length_random'] * 0.5
                st.root_radius = 1.0; st.tip_radius = 0.2; st.radius_scale = F['thickness'] / F['density'] * 0.8
                if F.get('top'):
                    zs = [(mw @ x.co).z for x in me.vertices]; cut = max(zs) - (max(zs) - min(zs)) * F['top'][0]; nm = mw.to_3x3()
                    g = ob.vertex_groups.new(name='Fur'); keep = [x.index for x, z in zip(me.vertices, zs) if z >= cut - 1e-5 and (nm @ x.normal).normalized().z >= F['top'][1]]
                    if keep: g.add(keep, 1.0, 'REPLACE')
                    ps.vertex_group_density = 'Fur'
        except Exception as e:
            print('Diffuser: fur', F.get('node'), e)
`;
