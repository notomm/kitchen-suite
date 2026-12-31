// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Scatter3D in the other programs. Godot: one node per kind with diffuser_scatter.gd, which makes MultiMeshes (one draw call
// for thousands), wind and trunks to bump into. Blender: collection-like instances (one small face per copy). Unreal:
// Hierarchical Instanced Static Meshes. glTF: a node per copy, all sharing the same meshes.
import * as THREE from 'three';
import { scatterNodes, scatterCopies, variantObject, SWAY } from '../scatter.js';
import { scatterCtx } from '../viewport.js';
import { steadyWind } from '../softbody.js';
import { exportable, glb } from './gltf.js';
import { worldMatrix, safeFile } from './common.js';

export const SCATTER_GDSHADER = `// Plants from Diffuser: they sway in the wind, and both sides of a leaf are lit alike.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

uniform sampler2D albedo_texture : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec4 albedo : source_color = vec4(1.0);
uniform float cutoff : hint_range(0.0, 1.0) = 0.35;     // 0: no holes in the picture
uniform float roughness : hint_range(0.0, 1.0) = 0.9;
uniform float root_shade : hint_range(0.0, 1.0) = 0.5;  // darker between the stems
uniform float height = 1.0;                              // of the plant, in metres
uniform float sway = 1.0;
uniform vec3 wind = vec3(1.7, 0.0, 0.8);                 // metres per second, world space
varying float v_up;
${SWAY}
void vertex() {
  v_up = VERTEX.y / max(height, 0.001);
  vec3 root = MODEL_MATRIX[3].xyz; vec3 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
  w += scatter_sway(w, root, height * length(MODEL_MATRIX[1].xyz), wind, sway, TIME);
  VERTEX = (inverse(MODEL_MATRIX) * vec4(w, 1.0)).xyz;
}
void fragment() {
  vec4 t = texture(albedo_texture, UV) * albedo * vec4(COLOR.rgb, 1.0);
  ALBEDO = t.rgb * mix(1.0 - root_shade, 1.0, smoothstep(0.0, 0.7, v_up)); ROUGHNESS = roughness; SPECULAR = 0.25;
  ALPHA = t.a; ALPHA_SCISSOR_THRESHOLD = cutoff;
  if (!FRONT_FACING) { NORMAL = -NORMAL; }
  BACKLIGHT = t.rgb * 0.25;
}
`;
export const SCATTER_GD = `@tool
## Grass, trees and rocks from Diffuser's Scatter3D, drawn with MultiMesh: thousands of copies for a few draw calls.
## Change the settings here; to move, add or remove copies, do it in Diffuser and export again.
class_name DiffuserScatter
extends Node3D

@export var models: PackedScene: ## One child per variant (v0, v1…).
	set(v): models = v; _dirty()
@export var counts: PackedInt32Array: ## How many copies each variant has.
	set(v): counts = v; _dirty()
@export var copies: PackedFloat32Array: ## 16 numbers per copy: its transform (3 rows of 4), then its colour.
	set(v): copies = v; _dirty()
@export var heights: PackedFloat32Array
@export var radii: PackedFloat32Array
@export_range(0.0, 4.0) var sway := 0.0: ## How much they move in the wind.
	set(v): sway = v; _dirty()
@export var wind := Vector3(1.7, 0.0, 0.8): ## Metres per second, in world space.
	set(v): wind = v; _dirty()
@export_range(0.0, 1.0) var root_shade := 0.5
@export var cast_shadows := true:
	set(v): cast_shadows = v; _dirty()
@export var visible_distance := 0.0: ## Farther away than this (metres) they are not drawn. 0: always. Set it for grass on big levels.
	set(v): visible_distance = v; _dirty()
@export_enum("None", "Trunk", "Shape") var solid := 0 ## What bodies bump into: nothing, a tree's trunk, or the whole shape. Made when the game starts.
@export_flags_3d_physics var collision_layer := 1

const CELL := 24.0 # copies are grouped in squares this wide, so what is behind the camera is not drawn
var _wait := false

func _ready() -> void:
	_build()
	if not Engine.is_editor_hint() and solid > 0:
		_make_solid()

func _dirty() -> void:
	if is_inside_tree() and not _wait:
		_wait = true
		_build.call_deferred()

func _parts(v: Node) -> Array:
	var out: Array = [v] if v is MeshInstance3D else []
	out.append_array(v.find_children("*", "MeshInstance3D", true, false))
	return out

func _build() -> void:
	_wait = false
	for c in get_children(true):
		if c.has_meta("diffuser_scatter"):
			remove_child(c)
			c.queue_free()
	if models == null:
		return
	var src := models.instantiate()
	var at := 0
	for i in counts.size():
		var v := src.find_child("v%d" % i, true, false)
		var n := counts[i]
		if v and n > 0:
			var groups := {}
			for k in range(at, at + n):
				var o := k * 16
				var key := Vector2i(floori(copies[o + 3] / CELL), floori(copies[o + 11] / CELL))
				if not groups.has(key):
					groups[key] = PackedInt32Array()
				groups[key].append(k)
			for p: MeshInstance3D in _parts(v):
				var mesh := _dress(p.mesh, i)
				for key in groups:
					var ids: PackedInt32Array = groups[key]
					var buf := PackedFloat32Array()
					buf.resize(0)
					for k in ids:
						buf.append_array(copies.slice(k * 16, k * 16 + 16))
					var mm := MultiMesh.new()
					mm.transform_format = MultiMesh.TRANSFORM_3D
					mm.use_colors = true
					mm.mesh = mesh
					mm.instance_count = ids.size()
					mm.buffer = buf
					var node := MultiMeshInstance3D.new()
					node.multimesh = mm
					node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if cast_shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
					node.visibility_range_end = visible_distance
					node.set_meta("diffuser_scatter", true)
					add_child(node, false, Node.INTERNAL_MODE_BACK)
		at += n
	src.free()

## Leaves get the plant shader; stones and wood keep their material and take each copy's colour.
func _dress(mesh: Mesh, variant: int) -> Mesh:
	var m: Mesh = mesh.duplicate()
	for s in m.get_surface_count():
		var mat := m.surface_get_material(s)
		if not (mat is BaseMaterial3D):
			continue
		var b := mat as BaseMaterial3D
		var leaf := b.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED
		if sway > 0.0 or leaf:
			var sm := ShaderMaterial.new()
			sm.shader = load("SHADER_PATH")
			sm.set_shader_parameter("albedo_texture", b.albedo_texture)
			sm.set_shader_parameter("albedo", b.albedo_color)
			sm.set_shader_parameter("cutoff", 0.35 if leaf else 0.0)
			sm.set_shader_parameter("roughness", b.roughness)
			sm.set_shader_parameter("root_shade", root_shade)
			sm.set_shader_parameter("height", heights[variant] if variant < heights.size() else 1.0)
			sm.set_shader_parameter("sway", sway)
			sm.set_shader_parameter("wind", wind)
			m.surface_set_material(s, sm)
		else:
			b = b.duplicate()
			b.vertex_color_use_as_albedo = true
			m.surface_set_material(s, b)
	return m

func _make_solid() -> void:
	var body := StaticBody3D.new()
	body.collision_layer = collision_layer
	body.set_meta("diffuser_scatter", true)
	var src := models.instantiate()
	var at := 0
	for i in counts.size():
		var v := src.find_child("v%d" % i, true, false)
		var shape: Shape3D = null
		var h: float = heights[i] if i < heights.size() else 1.0
		if solid == 1:
			var cyl := CylinderShape3D.new()
			cyl.radius = maxf(0.08, h * 0.035)
			cyl.height = h * 0.6
			shape = cyl
		elif v:
			var pts := PackedVector3Array()
			for p: MeshInstance3D in _parts(v):
				pts.append_array(p.mesh.get_faces())
			if pts.size() > 0:
				var am := ArrayMesh.new()
				var arr := []
				arr.resize(Mesh.ARRAY_MAX)
				arr[Mesh.ARRAY_VERTEX] = pts
				am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
				shape = am.create_convex_shape(true, true)
		if shape:
			for k in range(at, at + counts[i]):
				var o := k * 16
				var t := Transform3D(Vector3(copies[o], copies[o + 4], copies[o + 8]), Vector3(copies[o + 1], copies[o + 5], copies[o + 9]), Vector3(copies[o + 2], copies[o + 6], copies[o + 10]), Vector3(copies[o + 3], copies[o + 7], copies[o + 11]))
				var s: Shape3D = shape.duplicate() if solid == 1 else shape
				var size := t.basis.get_scale().y
				var cs := CollisionShape3D.new()
				if solid == 1:
					(s as CylinderShape3D).radius *= size
					(s as CylinderShape3D).height *= size
					cs.transform = Transform3D(t.basis.orthonormalized(), t.origin + t.basis.orthonormalized().y * h * 0.3 * size)
				else:
					cs.transform = t
				cs.shape = s
				body.add_child(cs)
		at += counts[i]
	src.free()
	add_child(body, false, Node.INTERNAL_MODE_BACK)
`;
const f5 = (v) => { const x = Math.round(v * 1e5) / 1e5; return Object.is(x, -0) ? 0 : x; };
/** the variants of one kind as one file: v0, v1… */
async function modelsGLB(it) { const g = new THREE.Group(); g.name = 'models'; it.variants.forEach((v, i) => g.add(variantObject(v, 'v' + i))); const o = exportable(g); return glb(o); }
const windOf = (n) => { const s = steadyWind(n, [0, 0, 0], 0).v; return Math.hypot(...s) > 0.01 ? s : [1.7, 0, 0.8]; };
const solidOf = (it, p) => (!p.collision ? 0 : it.kind === 'tree' ? 1 : ['rock', 'wood', 'own'].includes(it.kind) ? 2 : 0);

/** the lines of a Scatter3D in a .tscn: its Node3D is written by the caller, these are the kinds inside it */
export async function godotScatter(n, { E1, out, str, nodePath, names, num, V3, report }) {
  const C = await scatterCopies(n, scatterCtx); const lines = []; if (!C.total) { report.push(['skip', n.name, 'Nothing grows there yet.']); return lines; }
  const shader = 'diffuser/shaders/diffuser_scatter.gdshader', script = 'diffuser/scripts/diffuser_scatter.gd'; out.add(shader, SCATTER_GDSHADER); out.add(script, SCATTER_GD.replace('SHADER_PATH', 'res://' + shader)); const S = E1('Script', script);
  const inv = new THREE.Matrix4().copy(worldMatrix(n.id, null)).invert(), M = new THREE.Matrix4(); const used = new Set();
  for (const it of C.items) {
    const lib = it.src.startsWith('lib:'); const file = `diffuser/scatter/${lib ? it.src.slice(4) + '_' + it.variants.map((v) => v.name.split('_').pop()).join('') : safeFile(it.name) + '_' + it.src.replace(/\W+/g, '_')}.glb`; if (!out.files?.has(file)) out.add(file, await modelsGLB(it));
    const buf = []; for (const v of it.variants) for (const x of v.list) { const e = M.fromArray(x.m).premultiply(inv).elements; buf.push(e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14], x.tint[0], x.tint[1], x.tint[2], 1); }
    let name = it.name.replace(/[^\w ]+/g, '') || 'Copies'; while (used.has(name)) name += '2'; used.add(name); const green = ['grass', 'flower', 'plant'].includes(it.kind);
    lines.push(`[node name=${str(name)} type="Node3D" parent=${str(nodePath(n.id, names))}]`, `script = ${S}`, `models = ${E1('PackedScene', file)}`, `counts = PackedInt32Array(${it.variants.map((v) => v.list.length).join(', ')})`, `copies = PackedFloat32Array(${buf.map(f5).join(', ')})`, `heights = PackedFloat32Array(${it.variants.map((v) => num(v.height)).join(', ')})`, `radii = PackedFloat32Array(${it.variants.map((v) => num(v.radius)).join(', ')})`, `sway = ${num(it.sway * C.props.wind)}`, `wind = ${V3(windOf(n))}`, `root_shade = ${green ? '0.5' : '0.0'}`, `cast_shadows = ${green ? 'false' : 'true'}`, `solid = ${solidOf(it, C.props)}`, '');
  }
  report.push(['native', n.name, `${C.total.toLocaleString('en')} copies as MultiMeshes (diffuser_scatter.gd), with the same wind${C.props.collision ? ' and shapes to bump into' : ''}. For big levels set "Visible Distance" on the grass.`]); return lines;
}

// ---------- the glTF scene that Blender, Unreal and the others read ----------
/** as 'nodes': a node per copy. As 'list': only the models, off to the side, and their places in manifest.scatter for the script to spread */
export async function sceneScatter(sc, names, manifest, report, as = 'nodes') {
  manifest.scatter = []; const M = new THREE.Matrix4(); const cache = new Map();
  for (const n of scatterNodes()) {
    if (!n.visible) continue; const C = await scatterCopies(n, scatterCtx); if (!C.total) continue; const base = names.get(n.id); const G = new THREE.Group(); G.name = base + '_scatter'; sc.add(G);
    for (const it of C.items) for (const v of it.variants) {
      const key = it.src + '|' + v.name; if (!cache.has(key)) { const id = 'scatter_' + safeFile(it.src.replace(/^\w+:/, '') + '_' + it.variants.indexOf(v)).replace(/\W+/g, '_') + '_' + cache.size; cache.set(key, { id, obj: exportable(variantObject(v, id)) }); }
      const { id, obj } = cache.get(key);
      if (as === 'list') { if (!obj.parent) { let H = sc.getObjectByName('scatter_models'); if (!H) { H = new THREE.Group(); H.name = 'scatter_models'; sc.add(H); } H.add(obj); } manifest.scatter.push({ name: `${base}_${id}`, node: base, model: id, parts: obj.children.map((c) => c.name), kind: it.kind, solid: solidOf(it, C.props) > 0, height: v.height, m: v.list.map((x) => x.m.map(f5)), tint: v.list.map((x) => x.tint.map((t) => Math.round(t * 1000) / 1000)) }); }
      else v.list.forEach((x, i) => { const o = new THREE.Group(); o.name = `${base}_${id}_${i}`; M.fromArray(x.m).decompose(o.position, o.quaternion, o.scale); for (const c of obj.children) { const m = new THREE.Mesh(c.geometry, c.material); m.name = `${o.name}_${c.name}`; o.add(m); } G.add(o); });
    }
    report.push(as === 'list' ? ['native', n.name, `${C.total.toLocaleString('en')} copies as instances: one model of each kind in memory, still (no wind).`] : ['convert', n.name, `${C.total.toLocaleString('en')} copies, a node each, sharing their meshes. Still: glTF has no wind.${C.total > 5000 ? ' That is a lot of nodes: some programs open it slowly.' : ''}`]);
  }
}
export const hasScatter = () => scatterNodes().length > 0;

export const SCATTER_BLENDER_PY = String.raw`
    # scattered plants and rocks: one model of each kind, copied by a mesh with one small face per copy (Instancing: Faces)
    SC = M.get('scatter', [])
    if SC:
        try:
            from mathutils import Matrix, Vector
            Y2Z = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
            col = bpy.data.collections.new('Scatter'); sc.collection.children.link(col)
            holder = bpy.data.objects.get('scatter_models')
            for S in SC:
                parts = [bpy.data.objects.get(x) for x in S['parts']]
                parts = [p for p in parts if p and p.type == 'MESH']
                if not parts:
                    continue
                verts, faces = [], []
                for m in S['m']:
                    # Diffuser's matrix is Y up and column by column; the copy of a face looks along its normal (Z) with X towards its first edge
                    W = Y2Z @ Matrix([[m[c * 4 + r] for c in range(4)] for r in range(4)]) @ Y2Z.inverted()
                    s = W.to_scale().x; q = s * 0.5; i = len(verts)
                    verts += [W @ Vector(v) for v in ((-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0))]
                    faces.append((i, i + 1, i + 2, i + 3))
                me = bpy.data.meshes.new(S['name']); me.from_pydata(verts, [], faces); me.update()
                ob = bpy.data.objects.new(S['name'], me); col.objects.link(ob)
                ob.instance_type = 'FACES'; ob.use_instance_faces_scale = True; ob.instance_faces_scale = 1.0
                ob.show_instancer_for_render = False; ob.show_instancer_for_viewport = False
                for p in parts:
                    c = p.copy(); c.name = S['name'] + '_' + p.name; c.parent = ob; c.matrix_parent_inverse = Matrix.Identity(4); c.matrix_basis = Matrix.Identity(4); col.objects.link(c)
            if holder:
                for o in list(holder.children_recursive) + [holder]:
                    bpy.data.objects.remove(o, do_unlink=True)
        except Exception as e:
            print('Diffuser: scatter', e)
`;
export const SCATTER_UNREAL_PY = String.raw`
# ---------- scattered plants and rocks: Hierarchical Instanced Static Meshes ----------
def diffuser_scatter():
    SC = M.get('scatter', [])
    if not SC:
        return
    meshes = {}
    for a in unreal.EditorAssetLibrary.list_assets(DEST + '/Scene', recursive=True):
        o = unreal.load_asset(a)
        if isinstance(o, unreal.StaticMesh):
            meshes[str(o.get_name())] = o
    def find(part):
        for k, o in meshes.items():
            if k == part or k.endswith('_' + part) or k.startswith(part):
                return o
    sub = unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem); fl = unreal.SubobjectDataBlueprintFunctionLibrary
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for S in SC:
        ts = []
        for m in S['m']:
            # glTF is Y up in metres, Unreal Z up in centimetres: X stays, Y and Z swap
            def ax(c):
                return unreal.Vector(m[c * 4], m[c * 4 + 2], m[c * 4 + 1])
            x, z, y = ax(0), ax(1), ax(2)
            k = x.length()
            t = unreal.Transform(); t.translation = unreal.Vector(m[12] * 100, m[14] * 100, m[13] * 100)
            t.rotation = unreal.MathLibrary.make_rot_from_xz(x, z).quaternion(); t.scale3d = unreal.Vector(k, k, k); ts.append(t)
        for part in S['parts']:
            sm = find(part)
            if not sm:
                unreal.log_warning('Diffuser: scatter: no mesh %s' % part); continue
            actor = actors.spawn_actor_from_class(unreal.Actor, unreal.Vector(0, 0, 0)); actor.set_actor_label('%s_%s' % (S['node'], part)); actor.set_folder_path('Diffuser/' + S['node'])
            root = sub.k2_gather_subobject_data_for_instance(actor)[0]
            h, why = sub.add_new_subobject(unreal.AddNewSubobjectParams(parent_handle=root, new_class=unreal.HierarchicalInstancedStaticMeshComponent))
            comp = fl.get_object(fl.get_data(h))
            comp.set_static_mesh(sm); comp.set_mobility(unreal.ComponentMobility.STATIC)
            comp.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS if S['solid'] else unreal.CollisionEnabled.NO_COLLISION)
            if S['kind'] in ('grass', 'flower', 'plant'):
                comp.set_cast_shadow(False); comp.set_cull_distances(4000, 6000)
            comp.add_instances(ts, False)
    unreal.log('Diffuser: scattered %d kinds into the open level (folder Diffuser in the Outliner).' % len(SC))
`;
