# SPDX-License-Identifier: MIT
@tool
extends Node
# Written by Ladle (Kitchen Suite): the pose of a model. Every bone gets a turn on top of its own pose, or of the animation that plays. Exporting again replaces this file.

## The model.
@export var object: NodePath
## The bones that are turned, as they are called in the model.
@export var names: PackedStringArray = []

var _turns: Dictionary = {}
var _skeleton: Skeleton3D
var _found: Array = []
var _base: Array = []
var _last: Array = []


func _ready() -> void:
	process_priority = 100
	var model := get_node_or_null(object)
	if model == null:
		return
	var all := model.find_children("*", "Skeleton3D", true, false)
	if all.is_empty():
		return
	_skeleton = all[0]
	for bone in names:
		_found.append(_find(bone))
		_base.append(null)
		_last.append(null)
	_apply()


# Godot cannot have ":" and "/" in the name of a bone.
func _find(bone: String) -> int:
	var at := _skeleton.find_bone(bone)
	return at if at >= 0 else _skeleton.find_bone(bone.replace(":", "_").replace("/", "_"))


func _process(_delta: float) -> void:
	_apply()


func _apply() -> void:
	if _skeleton == null:
		return
	for i in _found.size():
		var bone: int = _found[i]
		if bone < 0:
			continue
		var now := _skeleton.get_bone_pose_rotation(bone)
		# Something else moved the bone (its animation): that is the pose to turn from.
		if _last[i] == null or not now.is_equal_approx(_last[i]):
			_base[i] = now
		var to: Quaternion = _base[i] * Quaternion.from_euler(_turns.get(i, Vector3.ZERO))
		_skeleton.set_bone_pose_rotation(bone, to)
		_last[i] = _skeleton.get_bone_pose_rotation(bone)


func _set(property: StringName, value: Variant) -> bool:
	if not property.begins_with("bones/"):
		return false
	_turns[int(property.get_slice("/", 1))] = value
	return true


func _get(property: StringName) -> Variant:
	if not property.begins_with("bones/"):
		return null
	return _turns.get(int(property.get_slice("/", 1)), Vector3.ZERO)


func _get_property_list() -> Array[Dictionary]:
	var list: Array[Dictionary] = []
	for i in names.size():
		list.append({"name": "bones/%d" % i, "type": TYPE_VECTOR3, "usage": PROPERTY_USAGE_DEFAULT})
	return list
