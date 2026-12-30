# SPDX-License-Identifier: MIT
# Written by Ladle (Kitchen Suite). Saving to the game again replaces this file.
class_name LadlePen extends RefCounted
## The Ladle pen: a screen that a script draws (draw_rect, draw_string, …) can be opened in Ladle, changed there, and saved back.
##
## One line for each screen. Instead of drawing on the node, draw on the pen:
##     pen = LadlePen.on(self, "title")        # then: pen.draw_rect(…), or give the pen to your own helper functions
##
## Run the game from the editor and press F7 when the screen is there: it is written to res://ladle/screens.ladlepen, and Ladle opens it.
## When you save in Ladle, the changes go to res://ladle/looks.gd and the calls that have one get a tag: pen.at("t1").draw_rect(…).
## The rest of the script stays as it is. In an exported game the pen only draws.
const LOOKS := "res://ladle/looks.gd"
const SCREENS := "res://ladle/screens.ladlepen"
static var _all := {}
static var _all_time := -1
static var _first := {}

var screen := ""
var size: Vector2: get = _size
var modulate: Color: get = _modulate
var _cv: CanvasItem          # what is drawn on; null = only written down
var _top: LadlePen           # the pen that this one belongs to (at)
var _key := ""
var _i := 0                  # number of the drawing call after at()
var _now = null              # the change for the call that is being drawn
var _m := Transform2D.IDENTITY
var _at := Transform2D.IDENTITY
var _kids := {}
var _drew := false
var _extra: CanvasItem
var _rec = null              # Array while the screen is written down
var _file := ""              # the script that draws
var _name := "pen"           # what the pen is called in it
var _lines: PackedStringArray
var _call := {}
var _dry := Vector2.ZERO

static func on(canvas: CanvasItem, name_: String) -> LadlePen:
	if canvas.has_meta("_ladle_pen"): return canvas.get_meta("_ladle_pen")
	var p := LadlePen.new()
	p._cv = canvas
	p._top = null
	p.screen = name_
	canvas.set_meta("_ladle_pen", p)
	_read_looks()
	canvas.draw.connect(p._begin)
	var extra := "res://ladle/extra_%s.tscn" % name_.to_snake_case().validate_filename()
	var first = _first.get(name_)
	if ResourceLoader.exists(extra) and (first == null or first.get_ref() == null):      # two nodes can draw one screen: what is on top comes once
		_first[name_] = weakref(canvas)
		p._extra = load(extra).instantiate()
		if p._extra is Control: p._extra.mouse_filter = Control.MOUSE_FILTER_IGNORE
		p._extra.visible = false
		canvas.add_child.call_deferred(p._extra)
	if OS.has_feature("editor"):
		p._owner(_stack())
		var w := Watch.new()
		w.pen = p
		w.name = "LadleWatch"
		w.process_mode = Node.PROCESS_MODE_ALWAYS
		canvas.add_child.call_deferred(w, false, Node.INTERNAL_MODE_BACK)
	return p

## the changes that Ladle made to the calls after it
func at(key: String) -> LadlePen:
	var t := _root()
	if not t._kids.has(key):
		var k := LadlePen.new()
		k._top = t
		k._cv = t._cv
		k._key = key
		k.screen = t.screen
		t._kids[key] = k
	t._kids[key]._i = 0
	return t._kids[key]

func _root() -> LadlePen: return _top if _top else self
func _size() -> Vector2: return _cv.size if _cv is Control else get_viewport_rect().size
func _modulate() -> Color: return _cv.modulate if _cv else Color.WHITE
func get_viewport_rect() -> Rect2: return _cv.get_viewport_rect() if _cv else Rect2(Vector2.ZERO, _root()._dry)
func get_canvas_item() -> RID: return _cv.get_canvas_item() if _cv else RID()
func queue_redraw() -> void: if _cv: _cv.queue_redraw()
func _get(what: StringName): return _cv.get(what) if _cv else null

# ---------------------------------------------------------------- drawing

func _begin() -> void:
	_m = Transform2D.IDENTITY
	_drew = false
	if _rec != null:      # one picture, not two
		_rec = []
		_call = {}
	if _extra: _show_extra.call_deferred()
func _show_extra() -> void: if is_instance_valid(_extra): _extra.visible = _drew

## before a call: false when Ladle hid it. o = the place that the call is about
func _in(o: Vector2) -> bool:
	var t := _root()
	t._drew = true
	_now = null
	_at = t._m
	if _key != "":
		var L = _all.get(screen, {}).get(_key)
		if L: _now = L.get(str(_i), L.get("all"))
		_i += 1
		if _now:
			if _now.get("h", false): return false
			if _now.has("d") or _now.has("l"):
				var d: Array = _now.get("d", [0.0, 0.0])
				var l: Array = _now.get("l", [1.0, 0.0, 0.0, 1.0])
				var A := Transform2D(Vector2(l[0], l[1]), Vector2(l[2], l[3]), Vector2.ZERO)
				var w: Vector2 = t._m * o
				A.origin = w - A.basis_xform(w) + Vector2(d[0], d[1])
				_at = A * t._m
				if _cv: _cv.draw_set_transform_matrix(_at)
	return true
func _out() -> void: if _cv and _at != _root()._m: _cv.draw_set_transform_matrix(_root()._m)
func _col(c: Color) -> Color:
	if _now and _now.has("c"):
		for q in _now.c:
			var f: Array = q[0]
			var to: Array = q[1]
			if absf(f[0] - c.r) + absf(f[1] - c.g) + absf(f[2] - c.b) < 0.012: return Color(to[0], to[1], to[2], c.a * to[3])
	return c
func _cols(L: PackedColorArray) -> PackedColorArray:
	if not (_now and _now.has("c")): return L
	var r := L.duplicate()
	for i in r.size(): r[i] = _col(r[i])
	return r
func _say(s: String) -> String:
	if _now and _now.has("t"): for q in _now.t: if q[0] == s: return q[1]
	return s
func _face(f: Font) -> Font: return load(_now.f) if _now and _now.has("f") else f
func _pic(t: Texture2D) -> Texture2D: return load(_now.x) if _now and _now.has("x") else t
## letters are drawn at their real size, not stretched: → [size, how much]
func _letters(p: Vector2, s: int) -> Array:
	if not _now or not _now.has("l"): return [s, 1.0]
	var k := sqrt(absf(_at.determinant() / maxf(0.000001, absf(_root()._m.determinant()))))
	var n := maxi(1, roundi(s * k))
	if n == s: return [s, 1.0]
	var q := float(s) / n
	if _cv: _cv.draw_set_transform_matrix(_at * Transform2D(0.0, Vector2(q, q), 0.0, p * (1.0 - q)))
	return [n, 1.0 / q]

func draw_set_transform(p: Vector2, r := 0.0, s := Vector2.ONE) -> void: draw_set_transform_matrix(Transform2D(r, s, 0.0, p))
func draw_set_transform_matrix(m: Transform2D) -> void:
	_root()._m = m
	if _cv: _cv.draw_set_transform_matrix(m)
func draw_rect(r: Rect2, c: Color, filled := true, w := -1.0, aa := false) -> void:
	if not _in(r.position): return
	c = _col(c)
	if _cv: _cv.draw_rect(r, c, filled, w, aa)
	if _root()._rec != null: _note("rect", {"r": _r(r), "c": _c(c), "fill": filled, "w": w})
	_out()
func draw_circle(p: Vector2, r: float, c: Color, filled := true, w := -1.0, aa := false) -> void:
	if not _in(p): return
	c = _col(c)
	if _cv: _cv.draw_circle(p, r, c, filled, w, aa)
	if _root()._rec != null:
		if filled: _note("circle", {"p": _p(p), "r": r, "c": _c(c)})
		else: _note("arc", {"p": _p(p), "r": r, "a": 0.0, "b": TAU, "c": _c(c), "w": w})
	_out()
func draw_arc(p: Vector2, r: float, a: float, b: float, n: int, c: Color, w := -1.0, aa := false) -> void:
	if not _in(p): return
	c = _col(c)
	if _cv: _cv.draw_arc(p, r, a, b, n, c, w, aa)
	if _root()._rec != null: _note("arc", {"p": _p(p), "r": r, "a": a, "b": b, "c": _c(c), "w": w})
	_out()
func draw_line(a: Vector2, b: Vector2, c: Color, w := -1.0, aa := false) -> void:
	if not _in(a): return
	c = _col(c)
	if _cv: _cv.draw_line(a, b, c, w, aa)
	if _root()._rec != null: _note("line", {"pts": [_p(a), _p(b)], "c": _c(c), "w": w})
	_out()
func draw_dashed_line(a: Vector2, b: Vector2, c: Color, w := -1.0, dash := 2.0, al := true, aa := false) -> void:
	if not _in(a): return
	c = _col(c)
	if _cv: _cv.draw_dashed_line(a, b, c, w, dash, al, aa)
	if _root()._rec != null: _note("dash", {"pts": [_p(a), _p(b)], "c": _c(c), "w": w, "dash": dash})
	_out()
func draw_polyline(pts: PackedVector2Array, c: Color, w := -1.0, aa := false) -> void:
	if pts.is_empty() or not _in(pts[0]): return
	c = _col(c)
	if _cv: _cv.draw_polyline(pts, c, w, aa)
	if _root()._rec != null: _note("line", {"pts": _pp(pts), "c": _c(c), "w": w})
	_out()
func draw_polyline_colors(pts: PackedVector2Array, cs: PackedColorArray, w := -1.0, aa := false) -> void:
	if pts.is_empty() or not _in(pts[0]): return
	cs = _cols(cs)
	if _cv: _cv.draw_polyline_colors(pts, cs, w, aa)
	if _root()._rec != null: _note("line", {"pts": _pp(pts), "c": _c(cs[0]), "w": w})
	_out()
func draw_multiline(pts: PackedVector2Array, c: Color, w := -1.0, aa := false) -> void: for i in range(0, pts.size() - 1, 2): draw_line(pts[i], pts[i + 1], c, w, aa)
func draw_colored_polygon(pts: PackedVector2Array, c: Color, uv := PackedVector2Array(), tex: Texture2D = null) -> void: draw_polygon(pts, PackedColorArray([c]), uv, tex)
func draw_polygon(pts: PackedVector2Array, cs: PackedColorArray, uv := PackedVector2Array(), tex: Texture2D = null) -> void:
	if pts.is_empty() or not _in(pts[0]): return
	cs = _cols(cs)
	if tex: tex = _pic(tex)
	if _cv: _cv.draw_polygon(pts, cs, uv, tex)
	if _root()._rec != null: _note("poly", {"pts": _pp(pts), "cs": Array(cs).map(_c), "uv": _pp(uv) if tex and not uv.is_empty() else null, "tex": _path(tex) if tex else null, "ts": _p(tex.get_size()) if tex else null})
	_out()
func draw_primitive(pts: PackedVector2Array, cs: PackedColorArray, uv: PackedVector2Array, tex: Texture2D = null) -> void: draw_polygon(pts, cs, uv, tex)
func draw_texture(t: Texture2D, p: Vector2, c := Color.WHITE) -> void: draw_texture_rect(t, Rect2(p, t.get_size()), false, c)
func draw_texture_rect(t: Texture2D, r: Rect2, tile: bool, c := Color.WHITE, turned := false) -> void:
	if t == null or not _in(r.position): return
	c = _col(c)
	t = _pic(t)
	if _cv: _cv.draw_texture_rect(t, r, tile, c, turned)
	if _root()._rec != null: _note("pic", {"tex": _path(t), "r": _r(r), "c": _c(c)})
	_out()
func draw_texture_rect_region(t: Texture2D, r: Rect2, part: Rect2, c := Color.WHITE, turned := false, clip := true) -> void:
	if t == null or not _in(r.position): return
	c = _col(c)
	t = _pic(t)
	if _cv: _cv.draw_texture_rect_region(t, r, part, c, turned, clip)
	if _root()._rec != null: _note("pic", {"tex": _path(t), "r": _r(r), "part": _r(part), "c": _c(c)})
	_out()
func draw_string(f: Font, p: Vector2, t: String, al := HORIZONTAL_ALIGNMENT_LEFT, w := -1.0, s := 16, c := Color.WHITE, j := 3, d := 0, o := 0) -> void:
	if not _in(p): return
	c = _col(c)
	f = _face(f)
	t = _say(t)
	var q := _letters(p, s)
	if _cv: _cv.draw_string(f, p, t, al, w * q[1] if w > 0.0 else w, q[0], c, j, d, o)
	if _root()._rec != null: _note("text", {"font": f.resource_path, "p": _p(p), "text": t, "al": al, "w": w, "s": s, "c": _c(c)})
	_out()
func draw_string_outline(f: Font, p: Vector2, t: String, al := HORIZONTAL_ALIGNMENT_LEFT, w := -1.0, s := 16, out := 1, c := Color.WHITE, j := 3, d := 0, o := 0) -> void:
	if not _in(p): return
	c = _col(c)
	f = _face(f)
	t = _say(t)
	var q := _letters(p, s)
	if _cv: _cv.draw_string_outline(f, p, t, al, w * q[1] if w > 0.0 else w, q[0], roundi(out * q[1]), c, j, d, o)
	if _root()._rec != null: _note("outline", {"font": f.resource_path, "p": _p(p), "text": t, "s": s, "o": out, "c": _c(c)})
	_out()
func draw_multiline_string(f: Font, p: Vector2, t: String, al := HORIZONTAL_ALIGNMENT_LEFT, w := -1.0, s := 16, most := -1, c := Color.WHITE, br := 3, j := 3, d := 0, o := 0) -> void:
	if not _in(p): return
	c = _col(c)
	f = _face(f)
	t = _say(t)
	var q := _letters(p, s)
	if _cv: _cv.draw_multiline_string(f, p, t, al, w * q[1] if w > 0.0 else w, q[0], most, c, br, j, d, o)
	if _root()._rec != null: _note("text", {"font": f.resource_path, "p": _p(p), "text": _broken(f, t, s, w, most), "all": t, "al": al, "w": -1, "s": s, "c": _c(c)})
	_out()
func draw_style_box(b: StyleBox, r: Rect2) -> void:
	if not _in(r.position): return
	if b is StyleBoxFlat and _now and _now.has("c"):
		b = b.duplicate()
		b.bg_color = _col(b.bg_color)
		b.border_color = _col(b.border_color)
	if _cv: _cv.draw_style_box(b, r)
	if _root()._rec != null and b is StyleBoxFlat: _note("box", {"r": _r(r), "c": _c(b.bg_color), "bc": _c(b.border_color), "bw": b.border_width_left, "rad": b.corner_radius_top_left})
	_out()
## what Ladle has no layer for: only drawn
func draw_mesh(mesh: Mesh, tex: Texture2D, tr := Transform2D.IDENTITY, c := Color.WHITE) -> void: if _cv and _in(tr.origin):
	_cv.draw_mesh(mesh, tex, tr, _col(c))
	_out()

## A word seen in perspective. For helpers that draw one with triangles of their own: `if c.has_method("op_title"): c.op_title(…); return`. The class that has the helper
## draws it (it is given the node instead of the pen); here it is moved and coloured, and written down as a word.
static var _helper: Script
func op_title(p: Vector2, t: String, s: int, col: Color, back: Color, a: float, slope: float, shrink: float) -> void:
	if not _in(p): return
	col = _col(col)
	back = _col(back)
	t = _say(t)
	if _helper == null: for q in ProjectSettings.get_global_class_list(): if q.language == "GDScript" and q["class"] != "LadlePen" and FileAccess.file_exists(q.path) and "op_title" in FileAccess.get_file_as_string(q.path): _helper = load(q.path)
	if _helper == null: _helper = _with_title()
	if _helper:
		if _cv: _helper.title(_cv, p, t, s, col, back, a, slope, shrink)
		if _root()._rec != null and _helper.has_method("warp"):
			var w: Dictionary = _helper._word(t)
			if not w.is_empty():
				var h = _helper.warp(p, w.wide, w.tall, s, slope, shrink)
				_note("title", {"p": _p(p), "text": t, "s": s, "col": _c(Color(col, a)), "back": _c(Color(back, a)), "quad": [Vector2(0, -1), Vector2(w.wide, -1), Vector2(w.wide, 0), Vector2.ZERO].map(func(v): return _p(_helper.bend(h, v))), "out": [s * 0.085, s * 0.070], "font": _helper.lean().resource_path})
	_out()
## in an exported game there is no source text to look in: the class that has a static title()
static func _with_title() -> Script:
	for q in ProjectSettings.get_global_class_list():
		if q["class"] == "LadlePen": continue
		var sc = load(q.path)
		if sc is GDScript: for m in sc.get_script_method_list(): if m.name == "title" and m.flags & METHOD_FLAG_STATIC and m.args.size() == 9: return sc
	return null

# ---------------------------------------------------------------- the changes

static func _read_looks() -> void:
	if not OS.has_feature("editor"):
		if _all_time < 0 and ResourceLoader.exists(LOOKS): _all = load(LOOKS).ALL
		_all_time = 0
		return
	var t := FileAccess.get_modified_time(LOOKS) if FileAccess.file_exists(LOOKS) else 0
	if t == _all_time: return
	_all_time = t
	_all = {}
	if t:
		var s := FileAccess.get_file_as_string(LOOKS)
		var d = JSON.parse_string(s.substr(s.find("const ALL := ") + 13))
		if d is Dictionary: _all = d

class Watch extends Node:
	var pen: LadlePen
	var _was := false
	var _wait := 0.0
	func _process(delta: float) -> void:
		var key := Input.is_physical_key_pressed(KEY_F7)
		if key and not _was and pen._cv.is_visible_in_tree(): pen.write_down()
		_was = key
		_wait += delta
		if _wait > 0.5:
			_wait = 0.0
			var t := LadlePen._all_time
			LadlePen._read_looks()
			if t != LadlePen._all_time or pen.has_meta("t") and pen.get_meta("t") != LadlePen._all_time: pen.queue_redraw()
			pen.set_meta("t", LadlePen._all_time)

# ---------------------------------------------------------------- writing a screen down

## the screen as it is now → res://ladle/screens.ladlepen
func write_down() -> void:
	_rec = []
	_call = {}
	_cv.queue_redraw()
	await _cv.get_tree().process_frame
	await _cv.get_tree().process_frame
	var ops := done()
	if ops.is_empty(): return
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("res://ladle"))
	var d := {}
	if FileAccess.file_exists(SCREENS):
		var q = JSON.parse_string(FileAccess.get_file_as_string(SCREENS))
		if q is Dictionary: d = q
	if not d.has("screens"): d = {"format": "ladle-drawn", "version": 2, "size": _p(size), "screens": {}}
	var mine := _calls(ops)
	var name_ := screen
	var n := 2
	while d.screens.has(name_) and _alike(mine, _calls(d.screens[name_].ops)) < 0.6:      # the same script draws another picture now
		name_ = "%s %d" % [screen, n]
		n += 1
	d.screens[name_] = {"screen": screen, "file": _file, "pen": _name, "ops": ops}
	var f := FileAccess.open(SCREENS, FileAccess.WRITE)
	f.store_string(JSON.stringify(d))
	f.close()
	print("Ladle: \"%s\" is written down" % name_)
func done() -> Array:
	_close()
	var r: Array = _rec if _rec else []
	_rec = null
	return r
static func _calls(ops: Array) -> Dictionary:
	var r := {}
	for o in ops: if o.has("l"): r[int(o.l)] = true
	return r
static func _alike(a: Dictionary, b: Dictionary) -> float:
	var both := 0
	for k in a: if b.has(k): both += 1
	return float(both) / maxi(1, a.size() + b.size() - both)
## a pen that draws nothing, to write down a screen without showing it. f = the script, n = the name of the pen in it
static func dry(f: String, n: String, size_: Vector2) -> LadlePen:
	var p := LadlePen.new()
	p._dry = size_
	p._rec = []
	p._from(f, n)
	return p
func _from(f: String, n: String) -> void:
	_file = f
	_name = n
	_lines = FileAccess.get_file_as_string(f).split("\n")
## who called: [[file, line, function], …], the nearest first
static func _stack() -> Array:
	if Engine.has_method("capture_script_backtraces"):
		for b in Engine.call("capture_script_backtraces", false):
			if b.get_frame_count() > 0 and b.get_frame_file(0).ends_with(".gd"): return range(b.get_frame_count()).map(func(i): return [b.get_frame_file(i), b.get_frame_line(i), b.get_frame_function(i)])
	return get_stack().map(func(f): return [f.source, f.line, f.function])
func _owner(L: Array) -> void:
	for f in L: if not f[0].ends_with("/ladle_pen.gd"):
		_from(f[0], "pen")
		var r := RegEx.create_from_string("(\\w+)\\s*(:\\s*\\w*\\s*)?=\\s*LadlePen")
		var m := r.search(_lines[f[1] - 1]) if f[1] > 0 and f[1] <= _lines.size() else null
		if m: _name = m.get_string(1)
		return

## one call. l = line in the script, t = its text, i = number of the drawing call in it; what a helper function draws is one group
func _note(op: String, d: Dictionary) -> void:
	var t := _root()
	d.op = op
	d.m = [_at.x.x, _at.x.y, _at.y.x, _at.y.y, _at.origin.x, _at.origin.y]
	var L := _stack().filter(func(f): return not f[0].ends_with("/ladle_pen.gd"))
	var k := -1
	var r := RegEx.create_from_string("\\b%s\\b" % t._name)
	for i in L.size(): if L[i][0] == t._file and L[i][1] > 0 and L[i][1] <= t._lines.size() and r.search(t._lines[L[i][1] - 1]):
		k = i
		break
	if k < 0:
		t._close()
		t._rec.append(d)
		return
	var fn: String = L[k - 1][2] if k > 0 else ""
	var line: int = L[k][1]
	var way := []      # the lines inside the helper that lead to this call, from the outside in
	for i in range(k - 1, -1, -1): way.append([L[i][0], L[i][1]])
	var c := t._call
	if fn == "" or c.is_empty() or c.l != line or c.f != fn or _again(c.way, way, c.last, d):
		t._close()
		t._call = {"l": line, "f": fn, "i": 0, "way": way, "ops": [], "last": d}
		c = t._call
	c.way = way
	c.last = d
	d.l = line
	d.t = t._lines[line - 1].strip_edges()
	d.f = fn
	d.i = c.i
	c.i += 1
	c.ops.append(d)
## is it the next call of the same helper? Inside one call the lines go down, unless a loop of the helper goes round
static func _again(a: Array, b: Array, was: Dictionary, now: Dictionary) -> bool:
	for i in mini(a.size(), b.size()):
		var x: Array = a[i]
		var y: Array = b[i]
		if x[0] == y[0] and y[1] > x[1]: return false
		if x == y: continue
		var r := _loop(y[0], y[1])
		return not (x[0] == y[0] and x[1] >= r.x and x[1] <= r.y)
	for q in b: if _loop(q[0], q[1]).x > 0: return false
	return was.op == now.op and (now.op not in ["text", "outline"] or was.get("text") != now.get("text"))
static var _sources := {}
## the outermost loop round a line of a function: first and last line, or 0, 0
static func _loop(f: String, line: int) -> Vector2i:
	if not _sources.has(f): _sources[f] = FileAccess.get_file_as_string(f).split("\n")
	var S: PackedStringArray = _sources[f]
	if line < 1 or line > S.size(): return Vector2i.ZERO
	var deep := func(i: int) -> int: return S[i].length() - S[i].lstrip("\t ").length()
	var is_loop := RegEx.create_from_string("^\\s*((if|elif|else)\\b.*:\\s*)?(for|while)\\b")
	var r := Vector2i.ZERO
	var d: int = deep.call(line - 1) + 1
	for i in range(line - 1, -1, -1):
		if S[i].strip_edges() == "" or deep.call(i) >= d: continue
		d = deep.call(i)
		if is_loop.search(S[i]):
			var e := i + 1
			while e < S.size() and (S[e].strip_edges() == "" or deep.call(e) > d): e += 1
			r = Vector2i(i + 1, e)
		if d == 0 or S[i].strip_edges().begins_with("func ") or S[i].strip_edges().begins_with("static func "): break
	return r
func _close() -> void:
	if _call.is_empty(): return
	if _call.f != "" and _call.ops.size() > 1: _rec.append({"op": "begin", "name": _call.f})
	_rec.append_array(_call.ops)
	if _call.f != "" and _call.ops.size() > 1: _rec.append({"op": "end"})
	_call = {}

## a texture that is no file (made while the game runs) is kept as a picture
func _path(t: Texture2D) -> String:
	if t.resource_path.begins_with("res://") and not "::" in t.resource_path: return t.resource_path
	if t is AtlasTexture and t.atlas: return _path(t.atlas)
	var im := t.get_image()
	if im == null: return ""
	if im.is_compressed(): im.decompress()
	var b := im.save_png_to_buffer()
	var p := "res://ladle/seen/%s.png" % str(hash(b))
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("res://ladle/seen"))
	if not FileAccess.file_exists(p): im.save_png(ProjectSettings.globalize_path(p))
	return p
static func _broken(f: Font, t: String, s: int, w: float, most: int) -> String:
	var tp := TextParagraph.new()
	tp.add_string(t, f, s)
	tp.width = w
	tp.break_flags = TextServer.BREAK_MANDATORY | TextServer.BREAK_WORD_BOUND
	var l := []
	for i in tp.get_line_count(): if most < 0 or i < most: l.append(t.substr(tp.get_line_range(i).x, tp.get_line_range(i).y - tp.get_line_range(i).x).strip_edges())
	return "\n".join(l)
static func _c(c: Color) -> Array: return [snappedf(c.r, 0.0001), snappedf(c.g, 0.0001), snappedf(c.b, 0.0001), snappedf(c.a, 0.0001)]
static func _p(v: Vector2) -> Array: return [snappedf(v.x, 0.001), snappedf(v.y, 0.001)]
static func _pp(a: PackedVector2Array) -> Array: return Array(a).map(func(v): return [snappedf(v.x, 0.001), snappedf(v.y, 0.001)])
static func _r(r: Rect2) -> Array: return [r.position.x, r.position.y, r.size.x, r.size.y]
