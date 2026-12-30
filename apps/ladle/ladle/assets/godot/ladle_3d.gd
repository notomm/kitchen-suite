# SPDX-License-Identifier: MIT
@tool
extends SubViewport
# Written by Ladle (Kitchen Suite): a small 3D scene inside a UI. Exporting again replaces this file.
# Looks are shader materials that Ladle puts on whole models; the model's own colour and texture go into "own_colour" and "texture_albedo".

## The object → the hidden node that holds its look.
@export var looks: Dictionary = {}
## The object → the animation of its model that plays by itself.
@export var clips: Dictionary = {}

const OWN := ["own_colour", "texture_albedo"]
var _copies: Array = []


func _ready() -> void:
	for path in looks:
		var object := get_node_or_null(path)
		var look := get_node_or_null(looks[path]) as MeshInstance3D
		if object == null or look == null:
			continue
		for part in _meshes(object):
			if part.mesh == null:
				continue
			for i in part.mesh.get_surface_count():
				part.set_surface_override_material(i, _fit(look.material_override, part.mesh.surface_get_material(i)))
	if Engine.is_editor_hint():
		return
	for path in clips:
		var object := get_node_or_null(path)
		if object == null:
			continue
		for player in object.find_children("*", "AnimationPlayer", true, false):
			var clip := _clip(player, clips[path])
			if clip != "":
				player.get_animation(clip).loop_mode = Animation.LOOP_LINEAR
				player.play(clip)


# Godot changes some names when it imports a model: "mixamo.com" becomes "mixamo_com", "walk-loop" can become "walk".
func _clip(player: AnimationPlayer, wanted: String) -> String:
	if player.has_animation(wanted):
		return wanted
	for clip in player.get_animation_list():
		if _plain(clip) == _plain(wanted):
			return clip
	return ""


func _plain(clip: String) -> String:
	var text := ""
	for i in clip.length():
		text += clip[i] if clip[i].is_valid_identifier() or clip[i].is_valid_int() else "_"
	return text.to_lower().trim_suffix("loop").trim_suffix("cycle").rstrip("_")


func _meshes(object: Node) -> Array:
	var found := object.find_children("*", "MeshInstance3D", true, false)
	if object is MeshInstance3D:
		found.push_front(object)
	return found


func _fit(look: Material, own: Material) -> Material:
	var from := look as ShaderMaterial
	var base := own as BaseMaterial3D
	if from == null or base == null:
		return look
	var copy: ShaderMaterial = null
	for uniform in from.shader.get_shader_uniform_list():
		if uniform.name in OWN:
			if uniform.name == "texture_albedo" and from.get_shader_parameter("texture_albedo") != null:
				continue
			if copy == null:
				copy = from.duplicate()
			copy.set_shader_parameter(uniform.name, base.albedo_color if uniform.name == "own_colour" else base.albedo_texture)
	if copy == null:
		return look
	_copies.append([from, copy])
	return copy


# Keys change the look itself: the copies with a texture follow it.
func _process(_delta: float) -> void:
	for pair in _copies:
		for uniform in pair[0].shader.get_shader_uniform_list():
			if not uniform.name in OWN:
				var value: Variant = pair[0].get_shader_parameter(uniform.name)
				if value != null and pair[1].get_shader_parameter(uniform.name) != value:
					pair[1].set_shader_parameter(uniform.name, value)
