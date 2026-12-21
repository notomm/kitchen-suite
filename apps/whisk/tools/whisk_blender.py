# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Whisk <-> Blender bridge. Whisk runs it headless with your Blender:
   blender -b --factory-startup --python whisk_blender.py -- <mode> <input> <output>
modes:  to_blend  .glb -> .blend  (images packed, pixel-art 'Closest' filtering, one object per piece)
        to_fbx    .glb -> .fbx    (textures embedded)
        to_glb    .blend/.fbx/.obj/.dae/.stl/.ply/.gltf -> .glb (for importing into Whisk)"""
import sys, os, json
import bpy

def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    if len(a) < 3: raise SystemExit('usage: -- <to_blend|to_fbx|to_glb> <in> <out>')
    return a[0], os.path.abspath(a[1]), os.path.abspath(a[2])

def empty_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def import_any(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == '.blend': bpy.ops.wm.open_mainfile(filepath=path); return
    empty_scene()
    if ext in ('.glb', '.gltf'): bpy.ops.import_scene.gltf(filepath=path)
    elif ext == '.fbx': bpy.ops.import_scene.fbx(filepath=path)
    elif ext == '.obj': bpy.ops.wm.obj_import(filepath=path)
    elif ext == '.stl': bpy.ops.wm.stl_import(filepath=path)
    elif ext == '.ply': bpy.ops.wm.ply_import(filepath=path)
    elif ext == '.dae':
        if not hasattr(bpy.ops.wm, 'collada_import'): raise SystemExit('This Blender version has no Collada (.dae) importer')
        bpy.ops.wm.collada_import(filepath=path)
    else: raise SystemExit('unsupported file type ' + ext)

def pixel_art_materials():
    for mat in bpy.data.materials:
        if mat.use_nodes and mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == 'TEX_IMAGE': n.interpolation = 'Closest'

def principled_materials():
    # glTF 'unlit' materials import as an emission/lightpath setup that FBX cannot store -> rebuild as Principled BSDF with the atlas as Base Color
    for mat in bpy.data.materials:
        if not (mat.use_nodes and mat.node_tree): continue
        imgs = [n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
        if not imgs: continue
        nt = mat.node_tree; nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial'); bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); tex = nt.nodes.new('ShaderNodeTexImage')
        img = imgs[0]
        if not os.path.splitext(img.name)[1]: img.name = img.name + '.png'   # FBX readers need a real file name/extension for embedded textures
        img.file_format = 'PNG'; img.filepath_raw = '//' + bpy.path.clean_name(os.path.splitext(img.name)[0]) + '.png'
        tex.image = img; tex.interpolation = 'Closest'; bsdf.inputs['Roughness'].default_value = 1.0
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color']); nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
        out.location = (300, 0); tex.location = (-400, 0)

# ---------------- Whisk shader presets -> Blender node trees ----------------
# Whisk writes the preset + its settings into the glTF material extras ("whisk_fx"); Blender imports them as a custom property.
def _img_links(mat):
    """(base image, glow image) of an imported glTF material"""
    base = glow = None
    nt = mat.node_tree
    for l in nt.links:
        if l.from_node.type == 'TEX_IMAGE' and l.from_node.image:
            name = l.to_socket.name
            if name.startswith('Emission') and glow is None: glow = l.from_node.image
            elif base is None and not name.startswith('Emission'): base = l.from_node.image
    imgs = [n.image for n in nt.nodes if n.type == 'TEX_IMAGE' and n.image]
    if base is None and imgs: base = imgs[0]
    return base, glow

def _time(nt, fps, x, y):
    v = nt.nodes.new('ShaderNodeValue'); v.label = 'Whisk time (s)'; v.location = (x, y)
    d = v.outputs[0].driver_add('default_value').driver; d.type = 'SCRIPTED'; d.expression = 'frame / %s' % float(fps)
    return v.outputs[0]

def _math(nt, op, a, b=None, x=0, y=0, clamp=False):
    m = nt.nodes.new('ShaderNodeMath'); m.operation = op; m.location = (x, y); m.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): m.inputs[i].default_value = v
        else: nt.links.new(v, m.inputs[i])
    return m.outputs[0]

def _hex(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)) + (1.0,)

def build_fx(mat, fx, fps):
    base, glow = _img_links(mat)
    p = fx.get('params', {}); preset = fx.get('preset'); size = fx.get('size') or [32, 32]
    nt = mat.node_tree; nt.nodes.clear(); L = nt.links.new
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (900, 0)
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); bsdf.location = (600, 0); bsdf.inputs['Roughness'].default_value = 1.0
    L(bsdf.outputs['BSDF'], out.inputs['Surface'])
    emis_in = bsdf.inputs.get('Emission Color') or bsdf.inputs.get('Emission')
    if 'Emission Strength' in bsdf.inputs: bsdf.inputs['Emission Strength'].default_value = 1.0
    t = _time(nt, fps, -1400, -300)
    uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.location = (-1400, 0); uv = uvn.outputs['UV']
    def tex(img, vec, x, y):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = img; n.interpolation = 'Closest'; n.location = (x, y)
        if vec is not None: L(vec, n.inputs['Vector'])
        return n
    if preset == 'scroll':
        d = {'up': (0, -1), 'down': (0, 1), 'left': (1, 0), 'right': (-1, 0)}.get(p.get('dir', 'up'), (0, -1))   # sample offset, Blender UV: v up
        off = _math(nt, 'MULTIPLY', t, float(p.get('speed', 0.5)), -1200, -300)
        if p.get('pixel', True): off = _math(nt, 'DIVIDE', _math(nt, 'FLOOR', _math(nt, 'MULTIPLY', off, float(size[1]), -1050, -300), None, -900, -300), float(size[1]), -750, -300)
        cx = nt.nodes.new('ShaderNodeCombineXYZ'); cx.location = (-600, -300)
        L(_math(nt, 'MULTIPLY', off, float(d[0]), -600, -150), cx.inputs[0]); L(_math(nt, 'MULTIPLY', off, float(d[1]), -600, -450), cx.inputs[1])
        add = nt.nodes.new('ShaderNodeVectorMath'); add.operation = 'ADD'; add.location = (-400, 0); L(uv, add.inputs[0]); L(cx.outputs[0], add.inputs[1])
        b = tex(base, add.outputs[0], -200, 100); L(b.outputs['Color'], bsdf.inputs['Base Color'])
        if glow is not None and emis_in is not None: g = tex(glow, add.outputs[0], -200, -200); L(g.outputs['Color'], emis_in)
    elif preset == 'spritesheet':
        cols, rows = int(p.get('cols', 4)), int(p.get('rows', 1)); count = int(p.get('frames', 0)) or cols * rows
        fr = _math(nt, 'MODULO', _math(nt, 'FLOOR', _math(nt, 'MULTIPLY', t, float(p.get('fps', 8)), -1200, -300), None, -1050, -300), float(count), -900, -300)
        col = _math(nt, 'MODULO', fr, float(cols), -750, -200); row = _math(nt, 'FLOOR', _math(nt, 'DIVIDE', fr, float(cols), -750, -400), None, -600, -400)
        sep = nt.nodes.new('ShaderNodeSeparateXYZ'); sep.location = (-1200, 0); L(uv, sep.inputs[0])
        u = _math(nt, 'DIVIDE', _math(nt, 'ADD', _math(nt, 'FRACT', sep.outputs[0], None, -1000, 100), col, -800, 100), float(cols), -600, 100)
        v = _math(nt, 'DIVIDE', _math(nt, 'ADD', _math(nt, 'FRACT', sep.outputs[1], None, -1000, -50), _math(nt, 'SUBTRACT', float(rows - 1), row, -800, -500), -650, -50), float(rows), -500, -50)
        cx = nt.nodes.new('ShaderNodeCombineXYZ'); cx.location = (-350, 0); L(u, cx.inputs[0]); L(v, cx.inputs[1])
        b = tex(base, cx.outputs[0], -150, 0); L(b.outputs['Color'], bsdf.inputs['Base Color'])
    elif preset in ('glowflow', 'pulse', 'flicker', 'huecycle'):
        b = tex(base, uv, -400, 200); L(b.outputs['Color'], bsdf.inputs['Base Color'])
        g = tex(glow, uv, -400, -100) if glow is not None else None
        if preset == 'glowflow':
            geo = nt.nodes.new('ShaderNodeNewGeometry'); geo.location = (-1400, -600)
            dx, dy, dz = {'up': (0, 1, 0), 'down': (0, -1, 0), 'x': (1, 0, 0), 'z': (0, 0, 1), 'diag': (0.5, 1, 0.3)}.get(p.get('dir', 'up'), (0, 1, 0))
            dot = nt.nodes.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; dot.location = (-1200, -600); L(geo.outputs['Position'], dot.inputs[0])
            n = (dx * dx + dy * dy + dz * dz) ** 0.5; dot.inputs[1].default_value = (dx / n, -dz / n, dy / n)   # Whisk Y-up -> Blender Z-up
            sp = float(p.get('spacing', 3)); dd = _math(nt, 'SUBTRACT', dot.outputs['Value'], _math(nt, 'MULTIPLY', t, float(p.get('speed', 1.2)), -1200, -800), -1000, -650)
            k = _math(nt, 'MULTIPLY', _math(nt, 'ABSOLUTE', _math(nt, 'SUBTRACT', _math(nt, 'FRACT', _math(nt, 'DIVIDE', dd, sp, -850, -650), None, -700, -650), 0.5, -550, -650), None, -400, -650), sp, -250, -650)
            w = _math(nt, 'SUBTRACT', 1.0, _math(nt, 'DIVIDE', k, float(p.get('width', 0.6)), -100, -650, True), 50, -650, True)
            steps = int(p.get('steps', 3))
            if steps > 0: w = _math(nt, 'DIVIDE', _math(nt, 'ROUND', _math(nt, 'MULTIPLY', w, float(steps), 200, -650), None, 350, -650), float(steps), 500, -650)
            amt = _math(nt, 'ADD', float(p.get('base', 0.55)), _math(nt, 'MULTIPLY', w, float(p.get('wave', 1.4)), 650, -650), 800, -650)
            color = _hex(p.get('color', '#40f0ff')) if p.get('tint', True) else None
        elif preset == 'pulse':
            s = _math(nt, 'ADD', 0.5, _math(nt, 'MULTIPLY', 0.5, _math(nt, 'SINE', _math(nt, 'MULTIPLY', t, 6.2831853 / float(p.get('period', 2)), -1200, -600), None, -1050, -600), -900, -600), -750, -600)
            amt = _math(nt, 'ADD', float(p.get('min', 0.35)), _math(nt, 'MULTIPLY', s, float(p.get('max', 1.4)) - float(p.get('min', 0.35)), -600, -600), -450, -600); color = None
        elif preset == 'flicker':
            r = _math(nt, 'FRACT', _math(nt, 'MULTIPLY', _math(nt, 'SINE', _math(nt, 'MULTIPLY', _math(nt, 'FLOOR', _math(nt, 'MULTIPLY', t, float(p.get('rate', 9)), -1200, -600), None, -1050, -600), 12.9898, -900, -600), None, -750, -600), 43758.5453, -600, -600), None, -450, -600)
            on = _math(nt, 'GREATER_THAN', r, float(p.get('chance', 0.12)), -300, -600)
            amt = _math(nt, 'ADD', float(p.get('off', 0.15)), _math(nt, 'MULTIPLY', on, 1.0 - float(p.get('off', 0.15)), -150, -600), 0, -600); color = None
        else:
            hs = nt.nodes.new('ShaderNodeHueSaturation'); hs.location = (-100, 200)
            L(_math(nt, 'FRACT', _math(nt, 'DIVIDE', t, float(p.get('period', 6)), -400, -500), None, -250, -500), hs.inputs['Hue'])
            L(b.outputs['Color'], hs.inputs['Color']); L(hs.outputs['Color'], bsdf.inputs['Base Color']); amt = None; color = None
            if g is not None and emis_in is not None: hs2 = nt.nodes.new('ShaderNodeHueSaturation'); hs2.location = (-100, -100); L(hs.inputs['Hue'].links[0].from_socket, hs2.inputs['Hue']); L(g.outputs['Color'], hs2.inputs['Color']); L(hs2.outputs['Color'], emis_in)
        if amt is not None and emis_in is not None:
            src = g.outputs['Color'] if g is not None else None
            if color is not None and src is not None:
                bw = nt.nodes.new('ShaderNodeRGBToBW'); bw.location = (-200, -300); L(src, bw.inputs[0])
                cm = nt.nodes.new('ShaderNodeMix'); cm.data_type = 'RGBA'; cm.blend_type = 'MULTIPLY'; cm.location = (0, -300); cm.inputs['Factor'].default_value = 1.0
                L(bw.outputs[0], cm.inputs[6]); cm.inputs[7].default_value = color; src = cm.outputs[2]
            if src is not None:
                mm = nt.nodes.new('ShaderNodeMix'); mm.data_type = 'RGBA'; mm.blend_type = 'MULTIPLY'; mm.location = (250, -300); mm.inputs['Factor'].default_value = 1.0
                L(src, mm.inputs[6]); cv = nt.nodes.new('ShaderNodeCombineColor'); cv.location = (100, -500); L(amt, cv.inputs[0]); L(amt, cv.inputs[1]); L(amt, cv.inputs[2]); L(cv.outputs[0], mm.inputs[7]); L(mm.outputs[2], emis_in)
    elif preset == 'hologram':
        col = _hex(p.get('color', '#3ee8ff'))
        b = tex(base, uv, -700, 200)
        em = nt.nodes.new('ShaderNodeEmission'); em.location = (300, 100); em.inputs['Strength'].default_value = 1.5 * float(p.get('opacity', 0.6))
        mixc = nt.nodes.new('ShaderNodeMix'); mixc.data_type = 'RGBA'; mixc.location = (-300, 200); mixc.inputs['Factor'].default_value = float(p.get('texmix', 0.7)); mixc.inputs[6].default_value = col; L(b.outputs['Color'], mixc.inputs[7])
        geo = nt.nodes.new('ShaderNodeNewGeometry'); geo.location = (-1200, -400); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); sep.location = (-1000, -400); L(geo.outputs['Position'], sep.inputs[0])
        line = _math(nt, 'GREATER_THAN', _math(nt, 'FRACT', _math(nt, 'SUBTRACT', _math(nt, 'MULTIPLY', sep.outputs[2], float(p.get('lines', 8)), -850, -400), _math(nt, 'MULTIPLY', t, float(p.get('speed', 0.6)), -850, -600), -700, -400), None, -550, -400), 0.5, -400, -400)
        lw = nt.nodes.new('ShaderNodeLayerWeight'); lw.location = (-400, -150); lw.inputs['Blend'].default_value = 0.6
        rim = _math(nt, 'MULTIPLY', lw.outputs['Facing'], float(p.get('rim', 1.2)), -200, -150)
        fac = _math(nt, 'ADD', _math(nt, 'ADD', 0.55, _math(nt, 'MULTIPLY', line, 0.45, -250, -400), -100, -400), rim, 50, -300)
        mm = nt.nodes.new('ShaderNodeMix'); mm.data_type = 'RGBA'; mm.blend_type = 'MULTIPLY'; mm.location = (100, 150); mm.inputs['Factor'].default_value = 1.0
        L(mixc.outputs[2], mm.inputs[6]); cv = nt.nodes.new('ShaderNodeCombineColor'); cv.location = (-50, -50); L(fac, cv.inputs[0]); L(fac, cv.inputs[1]); L(fac, cv.inputs[2]); L(cv.outputs[0], mm.inputs[7]); L(mm.outputs[2], em.inputs['Color'])
        tr = nt.nodes.new('ShaderNodeBsdfTransparent'); tr.location = (300, -100); ad = nt.nodes.new('ShaderNodeAddShader'); ad.location = (600, 0)
        L(em.outputs[0], ad.inputs[0]); L(tr.outputs[0], ad.inputs[1]); L(ad.outputs[0], out.inputs['Surface']); nt.nodes.remove(bsdf)
        try: mat.blend_method = 'BLEND'
        except Exception: pass
        try: mat.surface_render_method = 'BLENDED'
        except Exception: pass

def whisk_fx_materials():
    fps = bpy.context.scene.render.fps / bpy.context.scene.render.fps_base
    n = 0
    for mat in bpy.data.materials:
        raw = mat.get('whisk_fx')
        if not raw or not (mat.use_nodes and mat.node_tree): continue
        try: build_fx(mat, json.loads(raw) if isinstance(raw, str) else dict(raw), fps); n += 1
        except Exception as e: print('Whisk: could not rebuild', mat.name, e)
    if n: print('Whisk: rebuilt %d shader material(s) as nodes' % n)

def whisk_animations():
    # idle animations come in as glTF clips; "*_loop" ones get a Cycles modifier and the scene range covers them
    end = 0
    for act in bpy.data.actions:
        rng = act.frame_range; end = max(end, int(rng[1]))
        if act.name.split('|')[0].endswith('_loop') or '_loop' in act.name:
            for fc in act.fcurves:
                if not any(m.type == 'CYCLES' for m in fc.modifiers): fc.modifiers.new('CYCLES')
    if end > 1: bpy.context.scene.frame_start = 0; bpy.context.scene.frame_end = end

def main():
    mode, src, dst = args()
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if mode == 'to_blend':
        import_any(src); pixel_art_materials(); whisk_fx_materials(); whisk_animations()
        try: bpy.ops.file.pack_all()
        except Exception as e: print('pack failed', e)
        bpy.ops.wm.save_as_mainfile(filepath=dst, compress=True)
    elif mode == 'to_fbx':
        import_any(src); principled_materials(); whisk_animations(); bpy.ops.export_scene.fbx(filepath=dst, path_mode='COPY', embed_textures=True, apply_unit_scale=True, bake_space_transform=False)
    elif mode == 'to_glb':
        import_any(src)
        for o in bpy.data.objects:  # make sure everything gets exported (hidden helpers stay hidden)
            if o.type == 'MESH': o.hide_set(False); o.hide_viewport = False
        bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_apply=True, use_selection=False)
    else: raise SystemExit('unknown mode ' + mode)
    print('WHISK_OK', dst)

main()
