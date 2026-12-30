# SPDX-License-Identifier: MIT
# Written by Ladle (Kitchen Suite). The same file for every UI: do not change it, exporting again replaces it.
extends Control
## The base of every UI made with Ladle: buttons with states, what they do, and values that change in the game.

## A button was pressed. The name is the layer's name in Ladle.
signal button_pressed(button: String)
## A toggle was switched on or off.
signal button_toggled(button: String, on: bool)
## An action “Send a signal”. Every one is also a signal of its own, with its name.
signal sent(signal_name: String)

var _player: AnimationPlayer
var _buttons: Dictionary = {}
var _rest: Dictionary = {}
var _keys := false


# The script of each UI fills these in.
func _data() -> Dictionary:
	return {}


func _apply_values() -> void:
	pass


func _ready() -> void:
	_player = get_node_or_null("AnimationPlayer")
	var data := _data()
	for button: String in data.get("buttons", {}):
		var b: Dictionary = data["buttons"][button]
		var click: Button = get_node(b["click"])
		_buttons[button] = {"click": click, "data": b, "over": false, "down": false, "on": false, "tween": null}
		for state: String in b["states"]:
			for key: String in b["states"][state]:
				if not _rest.has(key):
					_rest[key] = _get_value(key)
		click.disabled = b["off"]
		click.mouse_entered.connect(_over.bind(button, true))
		click.mouse_exited.connect(_over.bind(button, false))
		click.focus_entered.connect(_refresh.bind(button))
		click.focus_exited.connect(_refresh.bind(button))
		click.button_down.connect(_down.bind(button, true))
		click.button_up.connect(_down.bind(button, false))
		click.pressed.connect(_press.bind(button))
		_refresh(button, true)
	_apply_values()
	if _player:
		if data.get("open", "") != "":
			_player.play(data["open"])
			if data.get("idle", "") != "":
				_player.queue(data["idle"])
		elif data.get("idle", "") != "":
			_player.play(data["idle"])


# The keyboard and gamepads can use the buttons too: the first arrow key gives the focus to the first button.
func _input(event: InputEvent) -> void:
	if event is InputEventMouse:
		if _keys and (event is InputEventMouseButton or event.relative.length() > 2.0):
			_keys = false
			for button: String in _buttons:
				_refresh(button)
	elif not _buttons.is_empty() and is_visible_in_tree():
		for action: String in ["ui_up", "ui_down", "ui_left", "ui_right", "ui_focus_next"]:
			if event.is_action_pressed(action):
				_keys = true
				if get_viewport().gui_get_focus_owner() == null and not _buttons.values().any(func(b: Dictionary) -> bool: return b["click"].has_focus()):
					for button: String in _buttons:
						if not _buttons[button]["click"].disabled and _buttons[button]["click"].is_visible_in_tree():
							_buttons[button]["click"].grab_focus()
							get_viewport().set_input_as_handled()
							break
				else:
					for button: String in _buttons:
						_refresh(button)
				return


## Plays an animation by its name in Ladle.
func play(animation: String) -> void:
	if _player and _player.has_animation(animation):
		_player.play(animation)


## Turns a button on or off for the player.
func set_button_disabled(button: String, disabled: bool) -> void:
	if _buttons.has(button):
		_buttons[button]["click"].disabled = disabled
		_refresh(button)


## Is this toggle on?
func is_button_on(button: String) -> bool:
	return _buttons.has(button) and _buttons[button]["on"]


## Switches a toggle without running its actions.
func set_button_on(button: String, on: bool) -> void:
	if _buttons.has(button):
		_buttons[button]["on"] = on
		_refresh(button)


# ---------------------------------------------------------------- states
func _over(button: String, over: bool) -> void:
	_buttons[button]["over"] = over
	_refresh(button)
	if not _buttons[button]["click"].disabled:
		_fire(button, "hover" if over else "leave")


func _down(button: String, down: bool) -> void:
	_buttons[button]["down"] = down
	_refresh(button)


func _press(button: String) -> void:
	if not _can_see(_buttons[button]["click"]):
		return
	var b: Dictionary = _buttons[button]
	button_pressed.emit(button)
	if b["data"]["toggle"]:
		b["on"] = not b["on"]
		_refresh(button)
		button_toggled.emit(button, b["on"])
		await _fire(button, "on" if b["on"] else "off")
	_fire(button, "press")


func _refresh(button: String, now := false) -> void:
	var b: Dictionary = _buttons[button]
	var click: Button = b["click"]
	var states: Dictionary = b["data"]["states"]
	var use: Array[String] = []
	if b["on"]:
		use.append("on")
	if click.disabled:
		use.append("disabled")
	elif b["down"]:
		use.append("pressed")
	elif b["over"] or (_keys and click.has_focus()):
		use.append("hover")
	var goal := {}
	for state: String in states:
		for key: String in states[state]:
			goal[key] = _rest[key]
	for state in use:
		if states.has(state):
			goal.merge(states[state], true)
	if b["tween"]:
		b["tween"].kill()
		b["tween"] = null
	if goal.is_empty():
		return
	var tween: Tween
	for key: String in goal:
		if now or b["data"]["time"] <= 0.0:
			_set_value(key, goal[key])
		elif not is_same(_get_value(key), goal[key]):
			if not tween:
				tween = create_tween().set_parallel().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
			tween.tween_property(get_node(key.get_slice("|", 0)), NodePath(key.get_slice("|", 1)), goal[key], b["data"]["time"])
	b["tween"] = tween


func _get_value(key: String) -> Variant:
	return get_node(key.get_slice("|", 0)).get_indexed(NodePath(key.get_slice("|", 1)))


func _set_value(key: String, value: Variant) -> void:
	get_node(key.get_slice("|", 0)).set_indexed(NodePath(key.get_slice("|", 1)), value)


# A button that faded out cannot be pressed.
func _can_see(item: CanvasItem) -> bool:
	var alpha := 1.0
	var node: Node = item
	while node and node != get_parent():
		if node is CanvasItem:
			alpha *= node.modulate.a
		node = node.get_parent()
	return alpha > 0.05


# ---------------------------------------------------------------- actions
func _fire(button: String, event: String) -> void:
	var list: Array = _buttons[button]["data"]["acts"].get(event, [])
	for action: Array in list:
		match action[0]:
			"play":
				play(action[1])
				if action[2] and _player and _player.has_animation(action[1]) and _player.get_animation(action[1]).loop_mode == Animation.LOOP_NONE:
					await _player.animation_finished
			"show":
				get_node(action[1]).show()
			"hide":
				get_node(action[1]).hide()
			"flip":
				get_node(action[1]).visible = not get_node(action[1]).visible
			"signal":
				sent.emit(action[1])
				emit_signal(action[1])
			"recipe":
				_recipe(action[1])
			"quit":
				get_tree().quit()
			"go":
				_go(action[1])
				return
		if not is_inside_tree():
			return


# Calls a function of the UI's Recipe script. Its node has to be in the game, on or under a 3D node.
func _recipe(function: String) -> void:
	var recipe: String = _data().get("recipe", "")
	var answered := false
	for node: Node in get_tree().root.find_children("*", "", true, false):
		var script := node.get_script() as Script
		if script and script.resource_path.get_file().get_basename() in [recipe.to_snake_case() + "_recipe", recipe + "Recipe"]:
			for method: String in [function, function.to_pascal_case()]:
				if node.has_method(method):
					node.call(method)
					answered = true
					break
	if not answered:
		push_warning("Nothing answers “%s”: build %s.recp with Recipe and add its node to your level." % [function, recipe.to_snake_case()])


# Opens another UI in the place of this one.
func _go(scene: String) -> void:
	var path: String = (get_script() as Script).resource_path.get_base_dir().path_join(scene)
	if get_tree().current_scene == self:
		get_tree().change_scene_to_file(path)
		return
	var next: Node = (load(path) as PackedScene).instantiate()
	add_sibling(next)
	queue_free()


# ---------------------------------------------------------------- values
func _show_text(path: String, value: Variant) -> void:
	if has_node(path):
		(get_node(path) as Label).text = str(value)


func _show_bar(path: String, value: float) -> void:
	if has_node(path):
		if not _rest.has("bar|" + path):
			_rest["bar|" + path] = get_node(path).scale.x
		get_node(path).scale.x = _rest["bar|" + path] * clampf(value, 0.0, 1.0)
