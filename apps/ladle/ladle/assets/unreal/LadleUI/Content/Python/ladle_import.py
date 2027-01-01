# SPDX-License-Identifier: MIT
# Written by Ladle (Kitchen Suite). Reads <project>/Ladle/*/ladle.json and makes Widget Blueprints in /Game/Ladle.
# Needs Unreal Engine 5.9 or newer (WidgetBlueprintEditorSubsystem).
import glob
import json
import os

import unreal

PROBLEMS = []


def attempt(what, do, default=None):
    """One step that fails must not stop the others: it goes into the report."""
    try:
        return do()
    except Exception as error:  # noqa: BLE001
        text = "%s: %s" % (what, str(error).strip().splitlines()[-1] if str(error).strip() else type(error).__name__)
        if text not in PROBLEMS:
            PROBLEMS.append(text)
            unreal.log_warning("Ladle: " + text)
        return default


def prop(thing, name):
    return thing.get_editor_property(name)


def run():
    del PROBLEMS[:]
    found = sorted(glob.glob(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), "Ladle", "*", "ladle.json")))
    sub = unreal.get_editor_subsystem(unreal.WidgetBlueprintEditorSubsystem) if hasattr(unreal, "WidgetBlueprintEditorSubsystem") else None
    if not sub:
        return say("This needs Unreal Engine 5.9 or newer.")
    if not found:
        return say("Nothing to import yet. In Ladle, use File > Export to Unreal and choose this project's folder.")
    made = []
    for path in found:
        with open(path, encoding="utf-8") as file:
            data = json.load(file)
        made += project(sub, data, os.path.dirname(path))
    say("%d UI%s ready in /Game/Ladle.%s" % (len(made), "" if len(made) == 1 else "s", "\n\nSome steps did not work:\n- " + "\n- ".join(PROBLEMS[:12]) if PROBLEMS else ""))
    return made


def say(text):
    unreal.log("Ladle: " + text)
    attempt("message", lambda: unreal.EditorDialog.show_message("Ladle", text, unreal.AppMsgType.OK))


def project(sub, data, folder, base=None):
    """base: where the UIs go; Kitchen Easy Import chooses it."""
    base = base or "/Game/Ladle/" + data["name"]
    textures = pictures(data, folder, base + "/Textures")
    textures.update(materials(data, base + "/Materials", textures))
    textures.update(looks(data, base + "/Materials", textures))
    parent = getattr(unreal, "LadleWidget", None)
    if parent is None:
        PROBLEMS.append("The LadleUI plugin is not built, so buttons do nothing yet: close Unreal, open the project again and answer Yes to build it, then import again")
        parent = unreal.UserWidget
    made = {}
    for ui in data["ui"]:
        blueprint = attempt("Make " + ui["name"], lambda ui=ui: make(sub, ui, base, textures, parent))
        if blueprint:
            made[ui["name"]] = blueprint
    for ui in data["ui"]:
        if ui["name"] in made and parent is not unreal.UserWidget:
            attempt("Buttons of " + ui["name"], lambda ui=ui: behaviour(sub, ui, made))
    for blueprint in made.values():
        attempt("Save", lambda blueprint=blueprint: unreal.EditorAssetLibrary.save_loaded_asset(blueprint))
    return list(made.values())


def pictures(data, folder, target):
    tasks = []
    for name, file in data["textures"].items():
        task = unreal.AssetImportTask()
        for key, value in {"filename": os.path.join(folder, file), "destination_path": target, "destination_name": name, "automated": True, "replace_existing": True, "save": True}.items():
            task.set_editor_property(key, value)
        tasks.append(task)
    if tasks:
        unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)
    out = {}
    for name in data["textures"]:
        texture = unreal.EditorAssetLibrary.load_asset("%s/%s" % (target, name))
        if not texture:
            PROBLEMS.append("The picture %s could not be imported" % name)
            continue
        attempt("Settings of a picture", lambda: texture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_EDITOR_ICON))
        attempt("Settings of a picture", lambda: texture.set_editor_property("mip_gen_settings", unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS))
        attempt("Settings of a picture", lambda: texture.set_editor_property("lod_group", unreal.TextureGroup.TEXTUREGROUP_UI))
        if name in data.get("nearest", []):  # pixel art stays sharp
            attempt("Settings of a picture", lambda: texture.set_editor_property("filter", unreal.TextureFilter.TF_NEAREST))
        attempt("Settings of a picture", lambda: texture.set_editor_property("srgb", True))
        attempt("Save", lambda: unreal.EditorAssetLibrary.save_loaded_asset(texture))
        out[name] = texture
    return out


def asset(name, folder, kind, factory):
    """The asset with this name, made new when it is not there: what already uses it keeps working."""
    path = "%s/%s" % (folder, name)
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.EditorAssetLibrary.load_asset(path)
    made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, folder, kind, factory())
    if not made:
        raise RuntimeError("it could not be created")
    return made


def materials(data, folder, textures):
    """One material for each shader, one instance for each layer that uses it. Returns the instances by name."""
    parents, out = {}, {}
    for name, shader in data.get("shaders", {}).items():
        parents[name] = attempt("Material " + name, lambda name=name, shader=shader: material(name, shader, folder, textures))
    for name, item in data.get("materials", {}).items():
        if parents.get(item["shader"]):
            made = attempt("Material " + name, lambda name=name, item=item: instance(name, item, folder, parents[item["shader"]], textures, data["shaders"][item["shader"]]))
            if made:
                out[name] = made
    return out


def looks(data, folder, textures):
    """The materials of 3D views: one for each look, one instance for each surface."""
    parents, out = {}, {}
    for name, shader in data.get("looks", {}).items():
        parents[name] = attempt("Look " + name, lambda name=name, shader=shader: material(name, dict(shader, stage=True), folder, textures))
    for name, item in data.get("surfaces", {}).items():
        if parents.get(item["shader"]):
            made = attempt("Look " + name, lambda name=name, item=item: surface(name, item, folder, parents[item["shader"]], textures, data["looks"][item["shader"]]))
            if made:
                out[name] = made
    return out


def surface(name, item, folder, parent, textures, shader):
    lib = unreal.MaterialEditingLibrary
    made = asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew)
    lib.set_material_instance_parent(made, parent)
    if item["picture"] in textures:
        lib.set_material_instance_texture_parameter_value(made, "Picture", textures[item["picture"]])
    lib.set_material_instance_vector_parameter_value(made, "LadleOwn", unreal.LinearColor(*item["own"]))
    shader_values(made, item, shader)
    lib.update_material_instance(made)
    unreal.EditorAssetLibrary.save_loaded_asset(made)
    return made


def shader_values(made, item, shader):
    lib = unreal.MaterialEditingLibrary
    for value in shader["params"]:
        now = item["values"][value["name"]]
        if value["colour"]:
            lib.set_material_instance_vector_parameter_value(made, value["name"], unreal.LinearColor(*now, 1))
        else:
            lib.set_material_instance_scalar_parameter_value(made, value["name"], now[0])


def material(name, shader, folder, textures):
    lib = unreal.MaterialEditingLibrary
    mat = asset(name, folder, unreal.Material, unreal.MaterialFactoryNew)
    lib.delete_all_material_expressions(mat)
    stage = shader.get("stage")
    if stage:  # on a mesh of a 3D view: it works out its light by itself
        mat.set_editor_property("material_domain", unreal.MaterialDomain.MD_SURFACE)
        mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
        mat.set_editor_property("blend_mode", {"solid": unreal.BlendMode.BLEND_MASKED, "clear": unreal.BlendMode.BLEND_TRANSLUCENT, "add": unreal.BlendMode.BLEND_ADDITIVE}[shader["blend"]])
        mat.set_editor_property("two_sided", True)
        if shader["front"] and shader["blend"] != "solid":
            attempt("In front of everything", lambda: mat.set_editor_property("disable_depth_test", True))
    else:
        mat.set_editor_property("material_domain", unreal.MaterialDomain.MD_UI)
        mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MODULATE if shader["add"] == "mul" else unreal.BlendMode.BLEND_ALPHA_COMPOSITE if shader["add"] else unreal.BlendMode.BLEND_TRANSLUCENT)
    code = lib.create_material_expression(mat, unreal.MaterialExpressionCustom, -400, 0)
    pins = []

    def pin(name, kind, output="", **values):
        node = lib.create_material_expression(mat, kind, -900, -400 + 140 * len(pins))
        for key, value in values.items():
            node.set_editor_property(key, value)
        pins.append((name, node, output))

    pin("UV", unreal.MaterialExpressionTextureCoordinate)
    pin("Tex", unreal.MaterialExpressionTextureObjectParameter, parameter_name="Picture")
    if stage:
        pin("Rel", unreal.MaterialExpressionWorldPosition, world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_CAMERA_RELATIVE)
        pin("Nor", unreal.MaterialExpressionVertexNormalWS)
        pin("Lights", unreal.MaterialExpressionScalarParameter, parameter_name="LadleLights", group="Written by Ladle", default_value=0.0)
        for title in ("CamX", "CamY", "CamZ", "CamP", "Lens", "Screen", "Amb", "ObX", "ObY", "ObZ", "ObP"):
            pin(title, unreal.MaterialExpressionVectorParameter, parameter_name="Ladle" + title, group="Written by Ladle", default_value=unreal.LinearColor(1, 1, 1, 1))
        for title in ["Own"] + ["L%d%s" % (index, part) for index in range(8) for part in "PCS"]:
            pin(title, unreal.MaterialExpressionVectorParameter, "RGBA", parameter_name="Ladle" + title, group="Written by Ladle", default_value=unreal.LinearColor(1, 1, 1, 1))
    else:
        pin("Size", unreal.MaterialExpressionVectorParameter, parameter_name="LadleSize", group="Written by Ladle", default_value=unreal.LinearColor(100, 100, 0, 0))
        pin("Area", unreal.MaterialExpressionVectorParameter, "RGBA", parameter_name="LadleArea", group="Written by Ladle", default_value=unreal.LinearColor(0, 0, 100, 100))
        pin("Tint", unreal.MaterialExpressionVectorParameter, parameter_name="LadleTint", group="Written by Ladle", default_value=unreal.LinearColor(1, 1, 1, 1))
        pin("Pre", unreal.MaterialExpressionScalarParameter, parameter_name="LadleRetainer", group="Written by Ladle", default_value=0.0)
    pin("Vertex", unreal.MaterialExpressionVertexColor, "RGBA")
    pin("Seconds", unreal.MaterialExpressionTime, ignore_pause=True)
    if shader.get("albedo"):  # the picture of the model's own material, under the name the look gives it
        pin("T_texture_albedo", unreal.MaterialExpressionTextureObjectParameter, parameter_name="Picture")
    if shader.get("mask"):
        pin("Mask", unreal.MaterialExpressionTextureObjectParameter, parameter_name="Mask", group="Written by Ladle")
    for item in shader.get("textures", []):
        pin("T_" + item["name"], unreal.MaterialExpressionTextureObjectParameter, parameter_name="Texture " + item["name"], group="Shader", **({"texture": textures[item["texture"]]} if item["texture"] in textures else {}))
    for value in shader["params"]:
        if value["colour"]:
            pin("P_" + value["name"], unreal.MaterialExpressionVectorParameter, parameter_name=value["name"], group="Shader", default_value=unreal.LinearColor(*value["value"], 1))
        else:
            pin("P_" + value["name"], unreal.MaterialExpressionScalarParameter, parameter_name=value["name"], group="Shader", default_value=value["value"][0], slider_min=value["min"], slider_max=value["max"])
    inputs = []
    for title, _node, _output in pins:
        one = unreal.CustomInput()
        one.set_editor_property("input_name", title)
        inputs.append(one)
    code.set_editor_property("inputs", inputs)
    code.set_editor_property("output_type", unreal.CustomMaterialOutputType.CMOT_FLOAT4)
    code.set_editor_property("description", name)
    code.set_editor_property("code", shader["code"])
    for title, node, output in pins:
        # A colour and its opacity are separate outputs: where the code needs both, they go together again.
        if output == "RGBA":
            both = lib.create_material_expression(mat, unreal.MaterialExpressionAppendVector, -650, -400 + 140 * len(pins))
            connected = lib.connect_material_expressions(node, "", both, "A") and lib.connect_material_expressions(node, "A", both, "B") and lib.connect_material_expressions(both, "", code, title)
        else:
            connected = lib.connect_material_expressions(node, output, code, title)
        if not connected:
            raise RuntimeError("the input %s could not be connected" % title)
    for x, parts, target in ((0, "rgb", unreal.MaterialProperty.MP_EMISSIVE_COLOR), (200, "a", unreal.MaterialProperty.MP_OPACITY_MASK if stage and shader["blend"] == "solid" else unreal.MaterialProperty.MP_OPACITY)):
        mask = lib.create_material_expression(mat, unreal.MaterialExpressionComponentMask, -100, x)
        for part in "rgba":
            mask.set_editor_property(part, part in parts)
        lib.connect_material_expressions(code, "", mask, "")
        if not lib.connect_material_property(mask, "", target):
            raise RuntimeError("its result could not be connected")
    lib.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)
    return mat


def instance(name, item, folder, parent, textures, shader):
    lib = unreal.MaterialEditingLibrary
    made = asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew)
    lib.set_material_instance_parent(made, parent)
    if item["texture"] in textures:
        lib.set_material_instance_texture_parameter_value(made, "Picture", textures[item["texture"]])
    if item.get("mask") in textures:
        lib.set_material_instance_texture_parameter_value(made, "Mask", textures[item["mask"]])
    lib.set_material_instance_scalar_parameter_value(made, "LadleRetainer", 0.0 if item["texture"] else 1.0)
    for key, value in (("LadleSize", item["size"] + [0, 0]), ("LadleArea", item["area"]), ("LadleTint", item["tint"] + [1])):
        lib.set_material_instance_vector_parameter_value(made, key, unreal.LinearColor(*value))
    shader_values(made, item, shader)
    lib.update_material_instance(made)
    unreal.EditorAssetLibrary.save_loaded_asset(made)
    return made


def make(sub, ui, base, textures, parent):
    path = "%s/%s" % (base, ui["name"])
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        # Same asset, new content: what you added in its Graph, and references to it, stay.
        blueprint = unreal.EditorAssetLibrary.load_asset(path)
        if parent is not unreal.UserWidget:  # made before the LadleUI plug-in was built: its buttons can work now
            attempt("Parent of " + ui["name"], lambda: unreal.MathLibrary.class_is_child_of(blueprint.generated_class(), parent) or unreal.BlueprintEditorLibrary.reparent_blueprint(blueprint, parent))
        for info in list(sub.list_widget_animations(blueprint)):
            sub.remove_widget_animation(blueprint, prop(info, "animation"))
        for info in list(prop(sub.get_widgets(blueprint), "widgets")):
            if prop(info, "parent") is None and prop(info, "widget"):
                sub.remove_widget(blueprint, prop(info, "widget"))
                break
    else:
        blueprint = sub.create_widget_blueprint(base, ui["name"], parent)
        for info in list(prop(sub.get_widgets(blueprint), "widgets")):
            if prop(info, "parent") is None and prop(info, "widget"):
                sub.remove_widget(blueprint, prop(info, "widget"))
                break
    if not blueprint:
        raise RuntimeError("the Widget Blueprint could not be created")
    widgets = {}

    def add(kind, name, holder):
        widget = prop(sub.create_and_add_widget(blueprint, kind, name, holder, -1), "widget")
        if widget is None:
            raise RuntimeError("the widget %s could not be added" % name)
        widgets[name] = widget
        return widget

    root = add(unreal.CanvasPanel, "Root", None)
    see_through(root)
    if ui.get("bg"):
        back = add(unreal.Image, "Background", root)
        back.set_color_and_opacity(unreal.LinearColor(*ui["bg"]))
        slot = back.get_editor_property("slot")
        slot.set_anchors(unreal.Anchors(unreal.Vector2D(0, 0), unreal.Vector2D(1, 1)))
        slot.set_offsets(unreal.Margin(0, 0, 0, 0))
        back.set_visibility(unreal.SlateVisibility.HIT_TEST_INVISIBLE)
    for group in ui["groups"]:
        holder = add(unreal.CanvasPanel, group["name"], root)
        see_through(holder)
        slot = holder.get_editor_property("slot")
        x, y = group["anchor"]
        width, height = ui["size"]
        slot.set_anchors(unreal.Anchors(unreal.Vector2D(x, y), unreal.Vector2D(x, y)))
        slot.set_position(unreal.Vector2D(-width * x, -height * y))
        slot.set_size(unreal.Vector2D(width, height))
        if ui.get("scale", 1) != 1:  # a whole screen drawn at another size: it grows from the corner or edge that holds it, so it fills the screen
            holder.set_render_transform_pivot(unreal.Vector2D(x, y))
            holder.set_render_scale(unreal.Vector2D(ui["scale"], ui["scale"]))
        for node in group["nodes"]:
            attempt("Layer " + node["name"], lambda node=node, holder=holder: layer(add, node, holder, textures))
    sub.compile_widget_blueprint(blueprint)
    for animation in ui["anims"]:
        attempt("Animation " + animation["name"], lambda animation=animation: animate(sub, blueprint, animation, widgets))
    sub.compile_widget_blueprint(blueprint)
    return blueprint


def see_through(widget):
    widget.set_visibility(unreal.SlateVisibility.SELF_HIT_TEST_INVISIBLE)


def stretch(widget, node):
    """9-slice: the corners keep their size when the widget is made larger or smaller."""
    brush = widget.get_editor_property("brush")
    brush.set_editor_property("draw_as", unreal.SlateBrushDrawType.BOX)
    brush.set_editor_property("margin", unreal.Margin(*node["slice"]))
    brush.set_editor_property("image_size", unreal.DeprecateSlateVector2D(x=node["w"], y=node["h"]) if hasattr(unreal, "DeprecateSlateVector2D") else unreal.Vector2D(node["w"], node["h"]))
    widget.set_brush(brush)


def layer(add, node, holder, textures):
    kind = {"panel": unreal.CanvasPanel, "image": unreal.Image, "text": unreal.TextBlock, "button": unreal.Button, "retainer": unreal.RetainerBox, "inside": unreal.CanvasPanel, "puppet": getattr(unreal, "LadlePuppet", unreal.Image), "view": getattr(unreal, "LadleView", unreal.Image)}[node["kind"]]
    widget = add(kind, node["name"], holder)
    if node["kind"] == "inside":  # fills the Retainer Box around it
        see_through(widget)
        for child in node["kids"]:
            attempt("Layer " + child["name"], lambda child=child: layer(add, child, widget, textures))
        return
    slot = widget.get_editor_property("slot")
    slot.set_auto_size(False)
    slot.set_position(unreal.Vector2D(node["x"], node["y"]))
    slot.set_size(unreal.Vector2D(node["w"], node["h"]))
    widget.set_render_transform_pivot(unreal.Vector2D(*node["pivot"]))
    transform = unreal.WidgetTransform()
    transform.set_editor_property("scale", unreal.Vector2D(*node["scale"]))
    transform.set_editor_property("angle", node["angle"])
    widget.set_render_transform(transform)
    widget.set_render_opacity(node["opacity"])
    if node["kind"] == "panel":
        see_through(widget)
    elif node["kind"] == "image":
        widget.set_visibility(unreal.SlateVisibility.HIT_TEST_INVISIBLE)
        if node.get("material") in textures:
            widget.set_brush_from_material(textures[node["material"]])
        elif node["texture"] in textures:
            widget.set_brush_from_texture(textures[node["texture"]], False)
        if node.get("slice"):
            attempt("Stretching of " + node["name"], lambda: stretch(widget, node))
    elif node["kind"] == "puppet":
        widget.set_visibility(unreal.SlateVisibility.HIT_TEST_INVISIBLE)
        if hasattr(unreal, "LadlePuppet"):
            widget.set_editor_property("mesh", json.dumps(node["mesh"], separators=(",", ":")))
            if node["texture"] in textures:
                widget.set_editor_property("picture", textures[node["texture"]])
        elif node["texture"] in textures:  # the plugin is not built yet: the picture, not bent
            widget.set_brush_from_texture(textures[node["texture"]], False)
    elif node["kind"] == "view":
        widget.set_visibility(unreal.SlateVisibility.HIT_TEST_INVISIBLE)
        if hasattr(unreal, "LadleView"):
            widget.set_editor_property("scene", json.dumps(node["scene"], separators=(",", ":")))
            widget.set_editor_property("materials", [textures.get(name) for name in node["materials"]])
            widget.set_editor_property("film", textures.get(node["material"]))
            if node["texture"] in textures:
                widget.set_editor_property("picture", textures[node["texture"]])
        elif node["texture"] in textures:  # the plugin is not built yet: a still picture
            widget.set_brush_from_texture(textures[node["texture"]], False)
    elif node["kind"] == "retainer":
        see_through(widget)
        widget.set_texture_parameter("Picture")
        if node["material"] in textures:
            widget.set_effect_material(textures[node["material"]])
    elif node["kind"] == "text":
        widget.set_visibility(unreal.SlateVisibility.HIT_TEST_INVISIBLE)
        widget.set_text(node["text"])
        widget.set_color_and_opacity(unreal.SlateColor(unreal.LinearColor(*node["colour"])))
        font = widget.get_editor_property("font")
        font.set_editor_property("size", node["size"])
        if node.get("outline"):
            def outlined():
                line = unreal.FontOutlineSettings()
                line.set_editor_property("outline_size", node["outline"]["size"])
                line.set_editor_property("outline_color", unreal.LinearColor(*node["outline"]["colour"]))
                font.set_editor_property("outline_settings", line)
            attempt("Outline of a text", outlined)
        attempt("Weight of a text", lambda: font.set_editor_property("typeface_font_name", "Bold" if node["bold"] else "Regular"))
        widget.set_editor_property("font", font)
        attempt("Alignment of a text", lambda: widget.set_editor_property("justification", [unreal.TextJustify.LEFT, unreal.TextJustify.CENTER, unreal.TextJustify.RIGHT][node["align"]]))
    else:
        clear = unreal.SlateBrush()
        clear.set_editor_property("draw_as", unreal.SlateBrushDrawType.NO_DRAW_TYPE)
        style = widget.get_editor_property("widget_style")
        for state in ("normal", "hovered", "pressed", "disabled"):
            style.set_editor_property(state, clear)
        for padding in ("normal_padding", "pressed_padding"):
            style.set_editor_property(padding, unreal.Margin(0, 0, 0, 0))
        widget.set_editor_property("widget_style", style)
    if not node["visible"]:
        widget.set_visibility(unreal.SlateVisibility.COLLAPSED)
    for child in node.get("kids", []):
        attempt("Layer " + child["name"], lambda child=child: layer(add, child, widget, textures))


def animate(sub, blueprint, animation, widgets):
    movie = prop(sub.create_widget_animation(blueprint, animation["name"], animation["length"]), "animation")
    rate = movie.get_tick_resolution()
    ticks = float(prop(rate, "numerator")) / float(prop(rate, "denominator"))
    bindings = {}
    for track in animation["tracks"]:
        if track["widget"] not in widgets:
            continue
        if track["widget"] not in bindings:
            bindings[track["widget"]] = (sub.add_widget_to_animation(blueprint, movie, widgets[track["widget"]]), {})
        binding, sections = bindings[track["widget"]]
        section = sections.get(track["kind"])
        if section is None:
            kind, name = {"transform": (unreal.MovieScene2DTransformTrack, "RenderTransform"), "opacity": (unreal.MovieSceneFloatTrack, "RenderOpacity"), "tint": (unreal.MovieSceneColorTrack, "ColorAndOpacity")}[track["kind"]]
            line = binding.add_track(kind)
            line.set_property_name_and_path(name, name)
            section = line.add_section()
            section.set_start_frame_bounded(False)
            section.set_end_frame_bounded(False)
            sections[track["kind"]] = section
        # The order never changes: move X, move Y, angle, scale X, scale Y, shear X, shear Y; for colours red, green, blue, alpha.
        for index, channel in enumerate(section.get_all_channels()):
            keys = track["channels"].get(str(index))
            if keys:
                for time, value, held in keys:
                    channel.add_key(unreal.FrameNumber(int(round(time * ticks))), value, 0.0, _unit(), unreal.MovieSceneKeyInterpolation.CONSTANT if held else unreal.MovieSceneKeyInterpolation.LINEAR)
            elif index < len(track["rest"]) and not channel.get_keys():
                channel.set_default(track["rest"][index])


def _unit():
    unit = getattr(unreal, "MovieSceneTimeUnit", None) or unreal.SequenceTimeUnit
    return unit.TICK_RESOLUTION


def behaviour(sub, ui, made):
    blueprint = made[ui["name"]]
    defaults = unreal.get_default_object(blueprint.generated_class())
    defaults.set_editor_property("ladle_data", json.dumps(ui["data"], ensure_ascii=False))
    screens = {name: made[name].generated_class() for name in ui["screens"] if name in made}
    if screens:
        defaults.set_editor_property("screens", screens)
    sub.compile_widget_blueprint(blueprint)
