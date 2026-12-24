// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Cloth and hair for Godot, live as a game needs them: cloth is a SoftBody3D (Godot's own solver) pinned like Diffuser's,
// with collision bodies for the meshes it can land on; hair is a strand script running Diffuser's solver at run time.
import * as THREE from 'three';
import { node, nodes } from '../doc.js';
import { isCollider, contentOf, colliderTris } from '../viewport.js';
import { customShape } from '../text3d.js';
import { clothOn, hairOn, cloth, hair, hairRest, softNodes, softFrames, softCacheMesh, windForGodot } from '../softbody.js';
import { glb, exportable } from './gltf.js';
import { safeFile } from './common.js';

// "In Godot: Baked": the exact motion of Diffuser as a .glb whose blend shapes are the frames, played in a loop
export const BAKED_GD = `# Cloth or hair baked by Diffuser: plays the simulated motion (blend shapes) in a loop.
extends Node3D

@export var loop := true

func _ready() -> void:
	var ap := find_child("AnimationPlayer", true, false) as AnimationPlayer
	if ap == null or ap.get_animation_list().is_empty():
		return
	var anim_name: StringName = ap.get_animation_list()[0]
	if loop:
		ap.get_animation(anim_name).loop_mode = Animation.LOOP_LINEAR
	ap.play(anim_name)
`;
const liveCloth = (n) => clothOn(n) && cloth(n).godot !== 'baked';
const liveHair = (n) => hairOn(n) && hair(n).godot !== 'baked';
/** the .tscn lines (and files) of every cloth and hair set to "Baked" in Godot: one instanced .glb each, at the scene root (its frames are in world space) */
export async function godotBakedSoft(ctx) {
  const { E1, out, names, str, report } = ctx; const lines = [];
  for (const n of softNodes()) for (const kind of ['cloth', 'hair']) {
    if (!(kind === 'cloth' ? clothOn(n) && cloth(n).godot === 'baked' : hairOn(n) && hair(n).godot === 'baked')) continue;
    const e = await softFrames(n.id); if (!e || e.sim.kind !== kind) continue;
    const name = `${names.get(n.id)}_${kind}`; let mat;
    if (kind === 'cloth') { let src = null; contentOf(n.id)?.traverse((o) => { if (!src && o.isMesh && !o.userData.pick && !o.userData.glyph && !o.userData.helper && !o.userData.soft) src = o; }); mat = src ? exportable(src).material : new THREE.MeshStandardMaterial(); if (mat && !Array.isArray(mat)) mat.side = THREE.DoubleSide; }
    else mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(e.sim.p.root_color).lerp(new THREE.Color(e.sim.p.tip_color), 0.5), roughness: 0.55, side: THREE.DoubleSide, name: name + '_mat' });
    const cm = softCacheMesh(e, name, mat); const g = new THREE.Group(); g.name = name; g.add(cm.mesh);
    const clip = new THREE.AnimationClip(kind, (e.frames.length - 1) / e.fps, [new THREE.NumberKeyframeTrack(`${cm.mesh.uuid}.morphTargetInfluences`, cm.times, cm.vals)]);
    const file = `diffuser/soft/${safeFile(name)}_${n.id}.glb`; out.add(file, await glb(g, { animations: [clip] }));
    out.add('diffuser/scripts/diffuser_baked_play.gd', BAKED_GD);
    lines.push(`[node name=${str(name)} parent="." instance=${E1('PackedScene', file)}]`, `script = ${E1('Script', 'diffuser/scripts/diffuser_baked_play.gd')}`, '');
    report.push(['bake', `${n.name}: ${kind}`, `Baked: ${e.frames.length} simulated frames as ${cm.targets} blend shapes in ${file}, played in a loop by diffuser_baked_play.gd (exactly Diffuser's motion, wind included; it no longer reacts in the game).`]);
  }
  return lines;
}

export const CLOTH_GD = `# Cloth from Diffuser: Godot's SoftBody3D, pinned like Diffuser pins it
# (the top edge, or its two corners, as the mesh stands when the scene starts).
extends SoftBody3D

@export_enum("top", "corners", "none") var pin := "top"

func _ready() -> void:
	if pin == "none" or mesh == null:
		return
	var verts: PackedVector3Array = mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
	var top := -INF
	var bot := INF
	for v: Vector3 in verts:
		var y: float = (global_transform * v).y
		top = maxf(top, y)
		bot = minf(bot, y)
	if top - bot < 0.0001:
		return
	var band := maxf(0.001, (top - bot) * 0.01)
	var ids: Array[int] = []
	for i in verts.size():
		if (global_transform * verts[i]).y >= top - band:
			ids.append(i)
	if pin == "corners" and ids.size() >= 2:
		var lo: Vector3 = global_transform * verts[ids[0]]
		var hi := lo
		for i: int in ids:
			var p: Vector3 = global_transform * verts[i]
			lo = lo.min(p)
			hi = hi.max(p)
		var axis := 0 if hi.x - lo.x >= hi.z - lo.z else 2
		var a := ids[0]
		var b := ids[0]
		for i: int in ids:
			var p: Vector3 = global_transform * verts[i]
			if p[axis] < (global_transform * verts[a])[axis]:
				a = i
			if p[axis] > (global_transform * verts[b])[axis]:
				b = i
		ids = [a, b]
	for i in ids:
		set_point_pinned(i, true)
`;

export const HAIR_GD = `# Hair from Diffuser: the same strands, simulated at run time like Diffuser's preview (Verlet integration with
# length, bend and shape constraints) and drawn as ribbons. They follow the parent node, so a moving head swings them.
# GDScript handles a few hundred strands; for thousands, port _physics_process to C# or a GDExtension.
extends MeshInstance3D

@export var rest: PackedVector3Array      ## every strand's points (segments + 1 each), in the parent's space
@export var normals: PackedVector3Array   ## each strand's root normal, in the parent's space
@export var segments := 10
@export var width := 0.006
@export var stiffness := 0.5
@export var damping := 0.06
@export var gravity := 1.0
@export var wind := Vector3.ZERO
@export var turbulence := 0.4
@export var head_center := Vector3.ZERO   ## a sphere under the scalp that strands lie on
@export var head_radius := 0.0
@export var floor_at_zero := true
@export var root_color := Color(0.23, 0.14, 0.09)
@export var tip_color := Color(0.54, 0.38, 0.25)
@export var substeps := 2
@export var iterations := 3

var _x := PackedVector3Array()
var _o := PackedVector3Array()
var _len := PackedFloat32Array()
var _bend := PackedFloat32Array()
var _im: ImmediateMesh
var _t := 0.0

func _ready() -> void:
	top_level = true
	global_transform = Transform3D.IDENTITY
	_im = ImmediateMesh.new()
	mesh = _im
	var m := StandardMaterial3D.new()
	m.vertex_color_use_as_albedo = true
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	m.roughness = 0.55
	material_override = m
	var P := _parent()
	var S := segments + 1
	_x.resize(rest.size())
	_o.resize(rest.size())
	_len.resize(rest.size())
	_bend.resize(rest.size())
	for i in rest.size():
		_x[i] = P * rest[i]
		_o[i] = _x[i]
		var q := i % S
		_len[i] = rest[i].distance_to(rest[i + 1]) if q < S - 1 else 0.0
		_bend[i] = rest[i].distance_to(rest[i + 2]) if q < S - 2 else 0.0

func _parent() -> Transform3D:
	var p := get_parent() as Node3D
	return p.global_transform if p else Transform3D.IDENTITY

func _gust(p: Vector3) -> float:
	return 1.0 + turbulence * (0.6 * sin(1.7 * _t + 1.3 * p.x + 0.4 * p.z) * cos(2.3 * _t + 1.1 * p.z + 0.7 * p.y) + 0.4 * sin(4.1 * _t + 2.9 * p.x - 1.7 * p.y))

func _dist(a: int, b: int, rest_len: float, k: float, a_root: bool) -> void:
	var d := _x[b] - _x[a]
	var L := d.length()
	if L < 1e-9:
		return
	var wa := 0.0 if a_root else 1.0
	var s := (L - rest_len) / (L * (wa + 1.0)) * k
	_x[a] += d * (wa * s)
	_x[b] -= d * s

func _physics_process(delta: float) -> void:
	var P := _parent()
	var sc := P.basis.get_scale().x
	var S := segments + 1
	var h := delta / substeps
	var damp := pow(1.0 - clampf(damping, 0.0, 0.99), h * 30.0)
	var g := Vector3(0.0, -9.81 * gravity, 0.0)
	var ks := (0.002 + 0.06 * stiffness * stiffness) * 8.0 / substeps
	var kb := 1.0 - pow(1.0 - minf(0.999, 0.15 + 0.6 * stiffness), 1.0 / iterations)
	var hc := P * head_center
	var hr := head_radius * sc
	for k in substeps:
		_t += h
		for i in _x.size():
			var q := i % S
			var tgt := P * rest[i]
			if q == 0:
				_o[i] = _x[i]
				_x[i] = tgt
				continue
			var v := (_x[i] - _o[i]) * damp
			_o[i] = _x[i]
			var a := g
			if wind != Vector3.ZERO:
				a += wind * _gust(_x[i]) * 0.8
			_x[i] += v + a * h * h
			_x[i] += (tgt - _x[i]) * ks * (1.0 - 0.75 * float(q) / segments)
		for it in iterations:
			for i in _x.size():
				var q := i % S
				if q < S - 1:
					_dist(i, i + 1, _len[i] * sc, 1.0, q == 0)
				if q < S - 2:
					_dist(i, i + 2, _bend[i] * sc, kb, q == 0)
		for i in _x.size():
			if i % S == 0:
				continue
			if floor_at_zero and _x[i].y < 0.002:
				_x[i].y = 0.002
			if hr > 0.0:
				var d := _x[i] - hc
				var L := d.length()
				if L < hr and L > 1e-6:
					_x[i] = hc + d / L * hr

func _process(_delta: float) -> void:
	if _x.is_empty():
		return
	var P := _parent()
	var sc := P.basis.get_scale().x
	var S := segments + 1
	_im.clear_surfaces()
	_im.surface_begin(Mesh.PRIMITIVE_TRIANGLES)
	var N := _x.size() / S
	for s in N:
		var nn := (P.basis * normals[s]).normalized()
		var prev_l := Vector3.ZERO
		var prev_r := Vector3.ZERO
		for q in S:
			var i := s * S + q
			var t := (_x[s * S + mini(S - 1, q + 1)] - _x[s * S + maxi(0, q - 1)]).normalized()
			var ref := nn if absf(t.y) > 0.95 else Vector3.UP
			var side := t.cross(ref).normalized() * width * sc * 0.5 * (1.0 - 0.85 * float(q) / segments)
			var l := _x[i] - side
			var r := _x[i] + side
			if q > 0:
				var c0 := root_color.lerp(tip_color, float(q - 1) / segments)
				var c1 := root_color.lerp(tip_color, float(q) / segments)
				var n := side.cross(t).normalized()
				for v in [[prev_l, c0], [prev_r, c0], [l, c1], [prev_r, c0], [r, c1], [l, c1]]:
					_im.surface_set_normal(n)
					_im.surface_set_color(v[1])
					_im.surface_add_vertex(v[0])
			prev_l = l
			prev_r = r
	_im.surface_end()
`;

/**
 * extra .tscn lines for a node: hair (a child running diffuser_hair.gd) and, when the scene has cloth, a collision
 * body for each collider mesh so the SoftBody3D can land on it. `ctx`: the Godot writer's helpers.
 */
export function godotSoftExtras(n, ctx) {
  const { S, E1, out, names, str, nodePath, num, V3, C, report } = ctx; const lines = []; const path = str(nodePath(n.id, names));
  if (liveHair(n)) {
    const H = hairRest(n); const p = hair(n);
    if (H?.strands) {
      out.add('diffuser/scripts/diffuser_hair.gd', HAIR_GD);
      const v3s = (a) => `PackedVector3Array(${Array.from(a, (v) => num(v)).join(', ')})`;
      lines.push(`[node name="Hair" type="MeshInstance3D" parent=${path}]`, `script = ${E1('Script', 'diffuser/scripts/diffuser_hair.gd')}`,
        `rest = ${v3s(H.rest)}`, `normals = ${v3s(H.nrm)}`, `segments = ${H.S}`, `width = ${num(p.width)}`, `stiffness = ${num(p.stiffness)}`, `damping = ${num(p.damping)}`, `gravity = ${num(p.gravity)}`,
        `wind = ${V3(windForGodot(n))}`, `turbulence = ${num(p.turbulence)}`, H.head ? `head_center = ${V3(H.head.c)}` : '', H.head ? `head_radius = ${num(H.head.r)}` : '', `floor_at_zero = ${p.floor ? 'true' : 'false'}`,
        `root_color = ${C(p.root_color)}`, `tip_color = ${C(p.tip_color)}`, '');
      report.push(['native', `${n.name}: hair`, `${H.strands} strands simulated live by diffuser_hair.gd (the same solver as Diffuser), following ${n.name}.`]);
    }
  }
  const anyCloth = softNodes().some(liveCloth);
  if (anyCloth && !clothOn(n) && isCollider(n) && n.type === 'MeshInstance3D') {
    const m = n.props.mesh; let shape = null;
    if (customShape(n)) { const t = colliderTris(n); if (t?.tris.length) shape = S('ConcavePolygonShape3D', { data: `PackedVector3Array(${Array.from(t.tris, (v) => +v.toFixed(5)).join(', ')})` }); }
    else if (m.type === 'SphereMesh') shape = S('SphereShape3D', { radius: num(m.radius) });
    else if (m.type === 'BoxMesh') shape = S('BoxShape3D', { size: V3(m.size) });
    else if (m.type === 'PlaneMesh') shape = S('BoxShape3D', { size: V3([m.size[0], 0.02, m.size[1]]) });
    else if (m.type === 'CapsuleMesh') shape = S('CapsuleShape3D', { radius: num(m.radius), height: num(m.height) });
    else if (m.type === 'CylinderMesh') shape = S('CylinderShape3D', { radius: num(Math.max(m.top_radius ?? 0.5, m.bottom_radius ?? 0.5)), height: num(m.height) });
    if (shape) lines.push(`[node name="ClothCollider" type="StaticBody3D" parent=${path}]`, '', `[node name="Shape" type="CollisionShape3D" parent=${str(nodePath(n.id, names) + '/ClothCollider')}]`, `shape = ${shape}`, '');
  }
  return lines.filter((l, i, a) => l !== '' || a[i - 1] !== '');
}
/** what a cloth MeshInstance3D becomes: SoftBody3D settings (the mesh and material lines stay the writer's) */
export function godotClothProps(n, ctx) {
  const { E1, out, num } = ctx; const p = cloth(n); const m = n.props.mesh; const area = m.type === 'PlaneMesh' ? m.size[0] * m.size[1] : 1;
  out.add('diffuser/scripts/diffuser_cloth.gd', CLOTH_GD);
  return [`script = ${E1('Script', 'diffuser/scripts/diffuser_cloth.gd')}`, `pin = ${JSON.stringify(p.pin)}`, `simulation_precision = ${{ draft: 5, normal: 8, high: 14 }[p.quality] || 8}`, `total_mass = ${num(Math.max(0.01, p.mass * area))}`,
    `linear_stiffness = ${num(p.stiffness)}`, `damping_coefficient = ${num(Math.min(1, p.damping))}`, `drag_coefficient = ${num(0.02)}`, ...(p.pressure > 0 ? [`pressure_coefficient = ${num(p.pressure)}`] : [])];
}
/** scene-wide lines: the floor the cloth lands on, and the wind (an Area3D: Godot's soft bodies feel area wind) */
export function godotSoftScene(ctx) {
  const { S, V3, num } = ctx; const cl = softNodes().filter(liveCloth); if (!cl.length) return [];
  const lines = [];
  if (cl.some((n) => cloth(n).floor)) lines.push('[node name="DiffuserFloor" type="StaticBody3D" parent="."]', 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, -0.5, 0)', '', '[node name="Shape" type="CollisionShape3D" parent="DiffuserFloor"]', `shape = ${S('BoxShape3D', { size: V3([400, 1, 400]) })}`, '');
  const w = cloth(cl.find((n) => (cloth(n).wind || []).some((v) => v)) || cl[0]).wind || [0, 0, 0]; const mag = Math.hypot(...w);
  if (mag > 0) {
    const d = w.map((v) => -v / mag * 50);
    lines.push('[node name="DiffuserWindSource" type="Node3D" parent="."]', `transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${d.map(num).join(', ')})`, '',
      '[node name="DiffuserWind" type="Area3D" parent="."]', `wind_force_magnitude = ${num(mag)}`, 'wind_source_path = NodePath("../DiffuserWindSource")', '',
      '[node name="Shape" type="CollisionShape3D" parent="DiffuserWind"]', `shape = ${S('BoxShape3D', { size: V3([400, 400, 400]) })}`, '');
  }
  return lines;
}
export const godotHasSoft = () => Object.values(nodes()).some((n) => clothOn(n) || hairOn(n));
void node;
