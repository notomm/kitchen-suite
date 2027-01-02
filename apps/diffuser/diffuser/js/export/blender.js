// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Export to Blender (and, through Blender, Alembic for Houdini and Unreal). Diffuser writes the
// scene as .glb + .vdb sequences + manifest.json, then the user's Blender (run in the background)
// builds a real .blend: lights in Blender's units, cameras with depth of field, particle caches
// with glowing materials, gas as Volume objects with Principled Volume, the World and Cycles.
// Without Blender, the same files come with build_in_blender.py to run by hand.
import { furNodes } from '../fur.js';
import { blenderFur, FUR_BLENDER_PY } from './furexport.js';
import { SCATTER_BLENDER_PY } from './scatterexport.js';
import * as THREE from 'three';
import { P, node, nodes } from '../doc.js';
import { bridge } from '../bridge.js';
import { gasFrames, liquidFrames } from '../bake.js';
import { liquidField } from '../liquidsolver.js';
import { currentLightmap } from '../viewport.js';
import { lightmapFloats } from '../lightmap.js';
import { RENDER_Q } from '../render.js';
import { OutDir, safeFile, writeEXR, worldMatrix, canvasPNG } from './common.js';
import { spriteTexture } from '../particles.js';
import { spritePNG } from '../sprites.js';
import { hdriSettings, hdriBytes } from '../hdri.js';
import { sceneGLB } from './scene3.js';
import { writeVDB } from './vdb.js';
import { instantiate, clipsOf } from '../importers.js';
import { exportable, glb } from './gltf.js';
import { cloudSettings } from '../clouds.js';

export const BLENDER_SCRIPT = String.raw`# Diffuser -> Blender. Run by Diffuser in the background, or by hand:
#   blender --background --python build_in_blender.py -- <this folder> <output folder>
# (or open Blender, Scripting tab, open this file, set IN and OUT below, Run Script)
import bpy, sys, os, json, math
try:   # some Linux packages of Blender are built without OpenImageDenoise: render without denoising there (else Cycles refuses to start)
    import _cycles; OIDN = bool(getattr(_cycles, 'with_openimagedenoise', True))
except Exception:
    OIDN = True
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
IN = argv[0] if len(argv) > 0 else os.path.dirname(os.path.abspath(__file__))
OUT = argv[1] if len(argv) > 1 else IN

def rgb(h, mul=1.0):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return [x * mul for x in lin]

try:
    M = json.load(open(os.path.join(IN, 'manifest.json')))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
    except Exception:
        pass
    sc = bpy.context.scene
    sc.render.fps = max(1, int(round(M['fps'])))
    sc.frame_start = 1
    sc.frame_end = int(M['frames'])
    bpy.ops.import_scene.gltf(filepath=os.path.join(IN, 'scene.glb'))
    # every imported action belongs to the one Diffuser animation: play it from frame 1
    for ob in bpy.data.objects:
        ad = ob.animation_data
        if ad and not ad.action and ad.nla_tracks:
            for tr in ad.nla_tracks:
                if tr.strips:
                    ad.action = tr.strips[0].action; break
        sk = ob.data.shape_keys if ob.type == 'MESH' and ob.data and ob.data.shape_keys else None
        if sk and sk.animation_data and not sk.animation_data.action and sk.animation_data.nla_tracks:
            for tr in sk.animation_data.nla_tracks:
                if tr.strips:
                    sk.animation_data.action = tr.strips[0].action; break
    # characters with several clips: each clip as an action (kept), the copy in a collection left out of the scene
    for C in M.get('characters', []):
        try:
            before = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=os.path.join(IN, C['file']))
            col = bpy.data.collections.new(C['name'] + ' (every animation)'); sc.collection.children.link(col)
            for ob in [o for o in bpy.data.objects if o not in before]:
                for c in list(ob.users_collection):
                    c.objects.unlink(ob)
                col.objects.link(ob)
            lc = bpy.context.view_layer.layer_collection.children.get(col.name)
            if lc:
                lc.exclude = True
            for a in bpy.data.actions:
                a.use_fake_user = True
        except Exception as e:
            print('Diffuser: character', C.get('name'), e)
    # lights, in Blender's units (Diffuser's path tracer units: sun = irradiance, lamps = intensity)
    for L in M['lights']:
        ob = bpy.data.objects.get(L['light'])
        if not ob or ob.type != 'LIGHT':
            continue
        d = ob.data
        A = L.get('area')
        if A:   # an AreaLight3D arrives as a wide spot (glTF has no area lights): it becomes a real rectangle Area light
            d.type = 'AREA'; d = ob.data
            d.shape = 'RECTANGLE'; d.size = A.get('width', 1); d.size_y = A.get('height', 1)
            d.color = rgb(L['color']); d.energy = L['energy'] * 6 * 16 * A.get('width', 1) * A.get('height', 1); d.use_shadow = True
            continue
        d.color = rgb(L['color'])
        if d.type == 'SUN':
            d.energy = L['energy'] * 2.75
            d.angle = math.radians(1.5)
        else:
            d.energy = L['energy'] * 48 * 4 * math.pi
            d.shadow_soft_size = 0.05
            try:
                d.use_custom_distance = True; d.cutoff_distance = L.get('range') or 40
            except Exception:
                pass
        if d.type == 'SPOT':
            d.spot_size = math.radians(min(179, (L.get('angle') or 45) * 2)); d.spot_blend = 0.15
        d.use_shadow = True
    # cameras
    for C in M['cameras']:
        ob = bpy.data.objects.get(C['camera'])
        if not ob or ob.type != 'CAMERA':
            continue
        ob.data.clip_start = C['near']; ob.data.clip_end = C['far']
        if C.get('dof'):
            ob.data.dof.use_dof = True; ob.data.dof.focus_distance = C['focus_distance']; ob.data.dof.aperture_fstop = C['f_stop']
        if C.get('current') or not sc.camera:
            sc.camera = ob
    # glowing materials stay glowing
    for E in M['emissive']:
        ob = bpy.data.objects.get(E['name'] + '_mesh')
        if ob and ob.active_material and ob.active_material.use_nodes:
            b = ob.active_material.node_tree.nodes.get('Principled BSDF')
            if b:
                b.inputs['Emission Color'].default_value = rgb(E['color']) + [1]
                b.inputs['Emission Strength'].default_value = E['energy']
    # PBR materials (Diffuser 0.9): glTF brought colour, metal/rough, normal, emission, coat, transmission;
    # here come height (Displacement node, bump or true displacement), AO strength, specular level, alpha mode
    for MD in M.get('materials', []):
      for mat in [m for m in bpy.data.materials if m.name == MD['name'] or (m.name.startswith(MD['name'] + '.') and m.name[len(MD['name']) + 1:].isdigit())]:
          if not mat.use_nodes:
              continue
          nt = mat.node_tree; V = MD.get('values', {}); T = MD.get('textures', {})
          b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
          out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
          if not b or not out:
              continue
          try:
              if 'Specular IOR Level' in b.inputs: b.inputs['Specular IOR Level'].default_value = float(V.get('specular', 0.5))
              elif 'Specular' in b.inputs: b.inputs['Specular'].default_value = float(V.get('specular', 0.5))
          except Exception:
              pass
          if T.get('height_texture'):
              try:
                  img = bpy.data.images.load(os.path.join(IN, T['height_texture'])); img.colorspace_settings.name = 'Non-Color'
                  ti = nt.nodes.new('ShaderNodeTexImage'); ti.image = img; ti.location = (b.location.x - 600, b.location.y - 500)
                  uv = V.get('uv_scale', [1, 1])
                  if uv != [1, 1]:
                      mp = nt.nodes.new('ShaderNodeMapping'); tc = nt.nodes.new('ShaderNodeTexCoord'); mp.inputs['Scale'].default_value = (uv[0], uv[1], 1)
                      nt.links.new(tc.outputs['UV'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], ti.inputs['Vector'])
                  dn = nt.nodes.new('ShaderNodeDisplacement'); dn.location = (out.location.x - 200, out.location.y - 300)
                  dn.inputs['Scale'].default_value = float(V.get('height_scale', 0.03)); dn.inputs['Midlevel'].default_value = 0.5
                  nt.links.new(ti.outputs['Color'], dn.inputs['Height']); nt.links.new(dn.outputs['Displacement'], out.inputs['Displacement'])
                  method = 'BOTH' if V.get('height_mode') == 'displace' else 'BUMP'
                  try: mat.displacement_method = method
                  except Exception: mat.cycles.displacement_method = method
              except Exception as e:
                  print('Diffuser: height map for %s: %s' % (mat.name, e))
          if V.get('transparency') == 'alpha_scissor':
              try: mat.blend_method = 'CLIP'; mat.alpha_threshold = float(V.get('alpha_scissor_threshold', 0.5))
              except Exception: pass
          elif V.get('transparency') == 'alpha_hash':
              try: mat.blend_method = 'HASHED'
              except Exception: pass
          mat.use_backface_culling = not V.get('double_sided', False)
    # cloth and hair caches (shape keys): smooth shading from the moving shape, not the first frame's normals
    for Sb in M.get('softbodies', []):
        ob = bpy.data.objects.get(Sb['name'])
        if not ob or ob.type != 'MESH':
            continue
        try:
            with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        except Exception:
            pass
        for poly in ob.data.polygons:
            poly.use_smooth = True
${FUR_BLENDER_PY}${SCATTER_BLENDER_PY}
    # particle caches: vertex colours, glow, soft alpha
    for Pt in M['particles']:
        ob = bpy.data.objects.get(Pt['name'])
        if not ob:
            continue
        mat = bpy.data.materials.new(Pt['name'] + '_mat'); mat.use_nodes = True
        nt = mat.node_tree; b = nt.nodes.get('Principled BSDF'); col = nt.nodes.new('ShaderNodeVertexColor')
        sprite = os.path.join(IN, 'sprites', (Pt.get('sprite') or '') + '.png')
        if Pt.get('sprite') and Pt['sprite'] != 'none' and os.path.exists(sprite):
            tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(sprite); tex.image.pack()
            if (Pt.get('sprite_key') or '').startswith(('px:', 'sprite:')): tex.interpolation = 'Closest'   # pixel art stays sharp
            mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
            nt.links.new(tex.outputs['Alpha'], mul.inputs[0]); nt.links.new(col.outputs['Alpha'], mul.inputs[1]); nt.links.new(mul.outputs[0], b.inputs['Alpha'])
        else:
            nt.links.new(col.outputs['Alpha'], b.inputs['Alpha'])
        nt.links.new(col.outputs['Color'], b.inputs['Base Color'])
        if Pt.get('unshaded', True):
            nt.links.new(col.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = max(1.0, Pt.get('emission', 1))
        try:
            mat.blend_method = 'BLEND'; mat.shadow_method = 'NONE'
        except Exception:
            pass
        if hasattr(mat, 'surface_render_method'):
            mat.surface_render_method = 'BLENDED'
        ob.data.materials.clear(); ob.data.materials.append(mat)
    # gas: OpenVDB sequences as Volume objects
    for G in M['gas']:
        d = os.path.join(IN, 'volumes', G['name'])
        files = sorted(f for f in os.listdir(d) if f.endswith('.vdb')) if os.path.isdir(d) else []
        if not files:
            continue
        bpy.ops.object.volume_import(filepath=os.path.join(d, files[0]), directory=d, files=[{'name': f} for f in files])
        ob = bpy.context.selected_objects[-1] if bpy.context.selected_objects else bpy.data.objects[-1]
        ob.name = G['name'] + '_volume'; ob.rotation_euler = (math.pi / 2, 0, 0)   # Diffuser is Y-up
        v = ob.data; v.frame_start = 1; v.frame_offset = 0; v.sequence_mode = 'CLIP'
        mat = bpy.data.materials.new(G['name'] + '_volume'); mat.use_nodes = True
        nt = mat.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); pv = nt.nodes.new('ShaderNodeVolumePrincipled')
        pv.inputs['Color'].default_value = rgb(G['smoke_color']) + [1]; pv.inputs['Density'].default_value = G.get('smoke_density', 4)
        if G.get('mode') == 'fire':
            pv.inputs['Blackbody Intensity'].default_value = max(0.5, G.get('fire_intensity', 6) / 4)
            pv.inputs['Blackbody Tint'].default_value = rgb(G['fire_color']) + [1]
            pv.inputs['Temperature'].default_value = 1500
            try:
                pv.inputs['Temperature Attribute'].default_value = 'temperature'
            except Exception:
                pass
        nt.links.new(pv.outputs[0], out.inputs['Volume'])
        v.materials.append(mat)
        G['_object'] = ob.name
    # world: what the camera sees, and the light the sky gives
    W = M['world']; w = bpy.data.worlds.new('Diffuser World'); sc.world = w; w.use_nodes = True
    nt = w.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputWorld'); mix = nt.nodes.new('ShaderNodeMixShader'); lp = nt.nodes.new('ShaderNodeLightPath')
    bg = nt.nodes.new('ShaderNodeBackground'); amb = nt.nodes.new('ShaderNodeBackground')
    seen = W['sky_horizon'] if W.get('background') == 'sky' else W['bg']
    bg.inputs['Color'].default_value = rgb(seen) + [1]
    amb.inputs['Color'].default_value = rgb(W.get('ambient', '#ffffff')) + [1]; amb.inputs['Strength'].default_value = max(0.02, W.get('ambient_energy', 0.4) * 1.6)
    nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs[0]); nt.links.new(amb.outputs[0], mix.inputs[1]); nt.links.new(bg.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], out.inputs['Surface'])
    # HDRI: an Environment Texture lights the scene (Blender's Mapping turns the other way: checked against renders)
    if os.path.exists(os.path.join(IN, 'hdri.json')):
        HJ = json.load(open(os.path.join(IN, 'hdri.json'))); H = HJ['settings']
        tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); et = nt.nodes.new('ShaderNodeTexEnvironment')
        img = bpy.data.images.load(os.path.join(IN, HJ['file'])); img.name = os.path.basename(HJ['file']); et.image = img
        mp.inputs['Rotation'].default_value[2] = math.radians(-H.get('rotation', 0))
        nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs[0], et.inputs['Vector'])
        nt.links.new(et.outputs['Color'], amb.inputs['Color']); amb.inputs['Strength'].default_value = H.get('energy', 1)
        if H.get('visible', True):
            nt.links.new(et.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = H.get('energy', 1) * H.get('bg_energy', 1)
        HDRI_IMG = img
    # World > Clouds: noise clouds on a plane at the cloud height, mixed over whatever the camera sees; they drift with the frame number
    if os.path.exists(os.path.join(IN, 'clouds.json')):
        CL = json.load(open(os.path.join(IN, 'clouds.json'))); N = nt.nodes.new
        ctc = N('ShaderNodeTexCoord'); sep = N('ShaderNodeSeparateXYZ'); nt.links.new(ctc.outputs['Generated'], sep.inputs[0])
        zc = N('ShaderNodeMath'); zc.operation = 'MAXIMUM'; zc.inputs[1].default_value = 0.01; nt.links.new(sep.outputs['Z'], zc.inputs[0])
        dx = N('ShaderNodeMath'); dx.operation = 'DIVIDE'; nt.links.new(sep.outputs['X'], dx.inputs[0]); nt.links.new(zc.outputs[0], dx.inputs[1])
        dy = N('ShaderNodeMath'); dy.operation = 'DIVIDE'; nt.links.new(sep.outputs['Y'], dy.inputs[0]); nt.links.new(zc.outputs[0], dy.inputs[1])
        cmb = N('ShaderNodeCombineXYZ'); nt.links.new(dx.outputs[0], cmb.inputs[0]); nt.links.new(dy.outputs[0], cmb.inputs[1])
        scl = N('ShaderNodeVectorMath'); scl.operation = 'SCALE'; scl.inputs[3].default_value = CL['height'] * CL['scale'] / 1800; nt.links.new(cmb.outputs[0], scl.inputs[0])
        wnd = N('ShaderNodeVectorMath'); wnd.operation = 'ADD'; nt.links.new(scl.outputs[0], wnd.inputs[0])
        for i, k in ((0, CL['wind'][0]), (1, -CL['wind'][2])):   # Diffuser's Z is Blender's -Y
            fc = wnd.inputs[1].driver_add('default_value', i); fc.driver.type = 'SCRIPTED'; fc.driver.expression = 'frame*%.8f' % (k / max(1, sc.render.fps))
        nz = N('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1; nz.inputs['Detail'].default_value = 5; nt.links.new(wnd.outputs[0], nz.inputs['Vector'])
        rp = N('ShaderNodeValToRGB'); cov = max(0.0, min(1.0, CL['coverage'])); lo = 0.47 + (0.5 - cov) * 0.3; rp.color_ramp.elements[0].position = lo; rp.color_ramp.elements[1].position = min(1.0, lo + 0.08)   # Blender's noise stays near 0.5
        nt.links.new(nz.outputs['Fac'], rp.inputs[0])
        fd = N('ShaderNodeMapRange'); fd.interpolation_type = 'SMOOTHSTEP'; fd.inputs['From Min'].default_value = 0.01; fd.inputs['From Max'].default_value = 0.12; nt.links.new(sep.outputs['Z'], fd.inputs['Value'])
        m1 = N('ShaderNodeMath'); m1.operation = 'MULTIPLY'; nt.links.new(rp.outputs['Color'], m1.inputs[0]); nt.links.new(fd.outputs[0], m1.inputs[1])
        m2 = N('ShaderNodeMath'); m2.operation = 'MULTIPLY'; m2.use_clamp = True; m2.inputs[1].default_value = min(1.0, CL['density']); nt.links.new(m1.outputs[0], m2.inputs[0])
        lit = N('ShaderNodeMixRGB'); lit.inputs['Color1'].default_value = rgb(CL['shadow']) + [1]; lit.inputs['Color2'].default_value = rgb(CL['color']) + [1]; lit.inputs['Fac'].default_value = 0.75
        ov = N('ShaderNodeMixRGB'); nt.links.new(m2.outputs[0], ov.inputs['Fac']); nt.links.new(lit.outputs[0], ov.inputs['Color2'])
        if bg.inputs['Color'].links: nt.links.new(bg.inputs['Color'].links[0].from_socket, ov.inputs['Color1'])
        elif W.get('background') == 'sky':   # the sky gradient behind the clouds, as in Diffuser and Godot
            gz = N('ShaderNodeMath'); gz.operation = 'SQRT'; nt.links.new(zc.outputs[0], gz.inputs[0])
            gr = N('ShaderNodeMixRGB'); nt.links.new(gz.outputs[0], gr.inputs['Fac']); gr.inputs['Color1'].default_value = rgb(W['sky_horizon']) + [1]; gr.inputs['Color2'].default_value = rgb(W['sky_top']) + [1]
            nt.links.new(gr.outputs[0], ov.inputs['Color1'])
        else: ov.inputs['Color1'].default_value = bg.inputs['Color'].default_value[:]
        nt.links.new(ov.outputs[0], bg.inputs['Color'])
    # Material-shading post: EEVEE ambient occlusion and reflections; fog as a world volume (no height falloff in Blender)
    for on, props in ((W.get('ao', {}).get('enabled'), (('use_gtao', True), ('gtao_distance', W.get('ao', {}).get('radius', 0.5) * 2), ('fast_gi_distance', W.get('ao', {}).get('radius', 0.5) * 2))),
                      (W.get('ssr', {}).get('enabled'), (('use_ssr', True), ('use_raytracing', True)))):   # EEVEE Legacy and EEVEE Next (4.2+) names
        for k, v in (props if on else ()):
            try:
                setattr(sc.eevee, k, v)
            except Exception:
                pass
    if W.get('fog', {}).get('enabled'):
        Fg = W['fog']; pv = nt.nodes.new('ShaderNodeVolumePrincipled'); pv.inputs['Color'].default_value = rgb(Fg.get('albedo', '#ffffff')) + [1]; pv.inputs['Density'].default_value = Fg.get('density', 0.03)
        pv.inputs['Anisotropy'].default_value = Fg.get('anisotropy', 0.2)
        try:
            pv.inputs['Emission Color'].default_value = rgb(Fg.get('emission', '#000000')) + [1]; pv.inputs['Emission Strength'].default_value = Fg.get('emission_energy', 1) if Fg.get('emission', '#000000') != '#000000' else 0
        except Exception:
            pass
        nt.links.new(pv.outputs[0], out.inputs['Volume'])
    # render settings
    R = M['render']; Q = {'draft': 32, 'preview': 128, 'final': 512, 'max': 2048}
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = Q.get(R.get('quality'), R.get('samples', 128)); sc.cycles.use_denoising = OIDN
    sc.render.resolution_x = R.get('width', 1920); sc.render.resolution_y = R.get('height', 1080); sc.render.resolution_percentage = R.get('scale', 100)
    sc.render.film_transparent = bool(R.get('transparent'))
    try:
        sc.view_settings.view_transform = 'Standard' if W.get('tonemap') == 'linear' else 'Filmic'
        sc.view_settings.exposure = math.log2(max(0.01, W.get('exposure', 1)))
    except Exception:
        pass
    if W.get('glow', True):
        try:
            sc.eevee.use_bloom = True
        except Exception:
            pass
    # baked light map: kept next to the .blend (meshes carry it on their second UV map)
    if M.get('lightmap') and os.path.exists(os.path.join(IN, 'lightmap.exr')):
        img = bpy.data.images.load(os.path.join(IN, 'lightmap.exr')); img.name = 'Diffuser lightmap'; img.filepath = '//lightmap.exr'
    if os.path.exists(os.path.join(IN, 'hdri.json')):
        HJ = json.load(open(os.path.join(IN, 'hdri.json'))); im = bpy.data.images.get(os.path.basename(HJ['file']))
        if im: im.filepath = '//' + HJ['file']
    # files sit next to the .blend: make the paths relative to it
    for G in M['gas']:
        ob = bpy.data.objects.get(G.get('_object', ''))
        if ob and ob.type == 'VOLUME':
            ob.data.filepath = '//volumes/' + G['name'] + '/' + os.path.basename(ob.data.filepath)
    # liquids: one mesh per frame (topology changes every frame). A frame-change handler swaps the
    # geometry; a Wave modifier at height 0 tells Blender the object changes over time, so the
    # Alembic exporter and Cycles sample it every frame.
    import struct
    LIQ = []
    def liquid_mat(L):
        lk = L['look']; mat = bpy.data.materials.new(L['name'] + '_liquid'); mat.use_nodes = True
        nt = mat.node_tree; bs = nt.nodes.get('Principled BSDF'); out = nt.nodes.get('Material Output')
        bs.inputs['Base Color'].default_value = rgb(lk.get('color', '#ffffff')) + [1]
        bs.inputs['Roughness'].default_value = lk.get('roughness', 0.02); bs.inputs['IOR'].default_value = lk.get('ior', 1.333)
        for k in ('Transmission Weight', 'Transmission'):
            if k in bs.inputs:
                bs.inputs[k].default_value = lk.get('transmission', 1); break
        if lk.get('emission_strength', 0) > 0:
            for k in ('Emission Color', 'Emission'):
                if k in bs.inputs:
                    bs.inputs[k].default_value = rgb(lk.get('emission_color', '#000000')) + [1]; break
            if 'Emission Strength' in bs.inputs:
                bs.inputs['Emission Strength'].default_value = lk['emission_strength']
        if lk.get('transmission', 1) > 0.3:   # depth colour: light is absorbed inside the liquid
            ab = nt.nodes.new('ShaderNodeVolumeAbsorption'); c = rgb(lk.get('absorption_color', '#ffffff'))
            ab.inputs['Color'].default_value = c + [1]; ab.inputs['Density'].default_value = 1.0 / max(0.01, lk.get('absorption_distance', 1))
            nt.links.new(ab.outputs[0], out.inputs['Volume'])
        return mat
    def set_geo(me, fr):
        v, t = fr; me.clear_geometry()
        nv = len(v) // 3; nt = len(t) // 3
        if not nv:
            return
        co = [0.0] * (nv * 3)
        co[0::3] = v[0::3]; co[1::3] = [-z for z in v[2::3]]; co[2::3] = v[1::3]   # Y-up -> Blender's Z-up
        me.vertices.add(nv); me.vertices.foreach_set('co', co)
        me.loops.add(nt * 3); me.loops.foreach_set('vertex_index', t)
        me.polygons.add(nt); me.polygons.foreach_set('loop_start', range(0, nt * 3, 3))
        try:
            me.polygons.foreach_set('loop_total', [3] * nt)
        except Exception:
            pass
        me.update(calc_edges=True)
        me.polygons.foreach_set('use_smooth', [True] * nt)
    for L in M.get('liquids', []):
        path = os.path.join(IN, L.get('file', ''))
        if not L.get('file') or not os.path.exists(path):
            continue
        raw = open(path, 'rb').read(); hl = struct.unpack_from('<I', raw, 0)[0]; head = json.loads(raw[4:4 + hl]); off = 4 + hl; frames = []
        for F in head['frames']:
            nv, nt = F['nv'], F['nt']
            v = struct.unpack_from('<%df' % (nv * 3), raw, off); off += nv * 12
            t = struct.unpack_from('<%dI' % (nt * 3), raw, off); off += nt * 12
            frames.append((v, t))
        if M.get('unreal'):   # Unreal skips a mesh whose first frame is empty (a tap that hasn't poured yet): a speck of a triangle stands in
            at = next((v[:3] for v, t in frames if len(v)), (0.0, 0.0, 0.0)); e = 1e-4
            speck = (tuple(at) + (at[0] + e, at[1], at[2]) + (at[0], at[1] + e, at[2]), (0, 1, 2)); frames = [f if len(f[1]) else speck for f in frames]
        me = bpy.data.meshes.new(L['name'] + '_liquid'); ob = bpy.data.objects.new(L['name'] + '_liquid', me); sc.collection.objects.link(ob)
        me.materials.append(liquid_mat(L)); set_geo(me, frames[0])
        wv = ob.modifiers.new('Diffuser time', 'WAVE'); wv.height = 0.0
        ob['diffuser_density'] = L.get('density', 1000)
        ob['diffuser_viscosity_Pa_s'] = L.get('viscosity_pas') or 0.0; ob['diffuser_surface_tension_N_m'] = L.get('surface_tension_nm') or 0.0; ob['diffuser_unit_scale'] = L.get('unit_scale') or 1.0
        LIQ.append((ob, me, frames, L))
    def liquid_frame(scene, *a):
        f = scene.frame_current - 1
        for ob, me, frames, L in LIQ:
            set_geo(me, frames[max(0, min(len(frames) - 1, f))])
    if LIQ:
        bpy.app.handlers.frame_change_pre.append(liquid_frame)
    # FBX: liquids as one object per frame, shown by stepped scale keys (FBX can't change topology)
    if M.get('fbx'):
        for ob, me, frames, L in LIQ:
            for i, fr in enumerate(frames):
                m2 = bpy.data.meshes.new('%s_f%04d' % (L['name'], i)); set_geo(m2, fr); m2.materials.append(me.materials[0])
                o2 = bpy.data.objects.new(m2.name, m2); sc.collection.objects.link(o2)
                for f, s in ((1, 1.0 if i == 0 else 0.0), (i + 1, 1.0), (i + 2, 0.0)):
                    o2.scale = (s, s, s); o2.keyframe_insert('scale', frame=f)
                for fc in o2.animation_data.action.fcurves:
                    for kp in fc.keyframe_points:
                        kp.interpolation = 'CONSTANT'
            ob.hide_render = True; ob.hide_viewport = True; ob.hide_set(True)
        fname = (M.get('file') or 'diffuser_scene') + '.fbx'
        bpy.ops.export_scene.fbx(filepath=os.path.join(OUT, fname), bake_anim=True, bake_anim_use_all_actions=False, bake_anim_use_nla_strips=False, bake_anim_force_startend_keying=True, bake_anim_step=1.0, bake_anim_simplify_factor=0.0, add_leaf_bones=False, path_mode='COPY', embed_textures=True)
        print('DIFFUSER_FBX', fname)
    # "Show in renders" off in Diffuser: Blender's own switch (the camera icon), so the object stays in the viewport
    HIDE = set(M.get('hidden_in_renders', []))
    def base(n):
        return n[:-4] if len(n) > 4 and n[-4] == '.' and n[-3:].isdigit() else n
    def hide_from_renders():
        for ob in bpy.data.objects:
            up = ob; hidden = base(ob.name) in HIDE
            while up is not None and not hidden:   # the parts of an imported model
                hidden = up.name.endswith('_model') and base(up.name) in HIDE; up = up.parent
            if hidden: ob.hide_render = True
    hide_from_renders()
    # a render job (Diffuser's Cycles engine): frames as PNG files in OUT/frames
    RJ = M.get('render_job')
    if RJ:
        dev = 'CPU'
        try:
            cp = bpy.context.preferences.addons['cycles'].preferences
            for t in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
                try:
                    cp.compute_device_type = t
                    cp.get_devices()
                    if any(d.type == t for d in cp.devices):
                        for d in cp.devices:
                            d.use = d.type == t
                        dev = t
                        break
                except Exception:
                    pass
        except Exception:
            pass
        sc.cycles.device = 'GPU' if dev != 'CPU' else 'CPU'
        print('DIFFUSER_PROGRESS 0 %d device %s' % (len(RJ['frames']), dev), flush=True)
        sc.cycles.samples = int(RJ.get('samples', 128)); sc.cycles.use_denoising = bool(RJ.get('denoise', True)) and OIDN
        sc.cycles.max_bounces = int(RJ.get('bounces', 8)); sc.cycles.transmission_bounces = int(RJ.get('transmissive', 8))
        sc.render.resolution_x = int(RJ['width']); sc.render.resolution_y = int(RJ['height']); sc.render.resolution_percentage = 100
        sc.render.film_transparent = bool(RJ.get('transparent'))
        sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA' if RJ.get('transparent') else 'RGB'
        if RJ.get('view'):
            V = RJ['view']; cd = bpy.data.cameras.new('Diffuser view'); cd.sensor_fit = 'VERTICAL'; cd.angle_y = math.radians(V['fov'])
            cd.clip_start = 0.05; cd.clip_end = 5000
            co = bpy.data.objects.new('Diffuser view', cd); sc.collection.objects.link(co)
            from mathutils import Matrix
            co.matrix_world = Matrix([V['matrix'][i * 4:i * 4 + 4] for i in range(4)])
            sc.camera = co
        os.makedirs(os.path.join(OUT, 'frames'), exist_ok=True)
        for i, f in enumerate(RJ['frames']):
            sc.frame_set(int(f))
            sc.render.filepath = os.path.join(OUT, 'frames', 'frame_%04d.png' % int(f))
            bpy.ops.render.render(write_still=True)
            print('DIFFUSER_PROGRESS %d %d frame %d' % (i + 1, len(RJ['frames']), int(f)), flush=True)
        M['blend'] = False; M['abc'] = False
    name = M.get('file') or 'diffuser_scene'
    if M.get('usd'):   # USD for Solaris / Omniverse / Unreal's USD Stage; never stops the rest
        try:
            bpy.ops.wm.usd_export(filepath=os.path.join(OUT, name + '.usda'), export_animation=True)
        except Exception as e:
            print('Diffuser: USD export', e)
    if M.get('abc'):
        KEEP = M.get('caches')   # Unreal: only what moves in a way a .glb can't hold; the rest of the scene comes from scene.glb
        if KEEP is not None:
            for o in bpy.data.objects:
                o.select_set(o.type == 'MESH' and o.name in [k + end for k in KEEP for end in ('', '_mesh', '_liquid')])
        bpy.ops.wm.alembic_export(filepath=os.path.join(OUT, name + '.abc'), selected=KEEP is not None, start=1, end=int(M['frames']), evaluation_mode='RENDER', uvs=True, normals=True, vcolors=True, face_sets=True, export_hair=False, export_particles=False)
    if M.get('blend', True):
        # liquids in the .blend: written to an Alembic cache next to it and read back natively
        # (Mesh Sequence Cache), so the file plays without scripts
        for ob, me, frames, L in LIQ:
            abc = name + '_' + L['name'] + '_liquid.abc'
            bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
            bpy.ops.wm.alembic_export(filepath=os.path.join(OUT, abc), start=1, end=len(frames), selected=True, evaluation_mode='RENDER', uvs=False, normals=True, face_sets=False)
            before = set(bpy.data.objects)
            bpy.ops.wm.alembic_import(filepath=os.path.join(OUT, abc))
            new = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
            if new:
                o2 = new[0]; o2.name = L['name'] + '_liquid_cache'; o2.data.materials.clear(); o2.data.materials.append(me.materials[0])
                for m in o2.modifiers:
                    if m.type == 'MESH_SEQUENCE_CACHE' and m.cache_file:
                        m.cache_file.filepath = '//' + abc
                for pol in o2.data.polygons:
                    pol.use_smooth = True
                bpy.data.objects.remove(ob)
        if LIQ:
            bpy.app.handlers.frame_change_pre.remove(liquid_frame)
        hide_from_renders()   # the liquid caches just made
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, name + '.blend'), compress=True, relative_remap=False)
    print('DIFFUSER_OK', bpy.app.version_string)
except Exception as e:
    import traceback; traceback.print_exc()
    print('DIFFUSER_ERROR', e)
    sys.exit(3)
`;

// gas frames as .vdb files (density + temperature), in world space
// a liquid's surface as OpenVDB level sets (signed distance, narrow band of 3 voxels), one per frame,
// rebuilt from its particles
export async function liquidVDBs(n, onProgress) {
  const lf = await liquidFrames(n.id); if (!lf?.frames?.length) return [];
  const meta = lf.meta; const s = meta.size; const M = worldMatrix(n.id, null); const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); M.decompose(pos, q, sc); const k = (sc.x + sc.y + sc.z) / 3;
  const dim = { nx: meta.nx, ny: meta.ny, nz: meta.nz, h: meta.h, ox: -s[0] / 2, oy: -s[1] / 2, oz: -s[2] / 2 }; const out = [];
  for (let f = 0; f < lf.frames.length; f++) {
    const pp = lf.frames[f].parts; const nP = pp.length / 3; const px = new Float32Array(nP), py = new Float32Array(nP), pz = new Float32Array(nP);
    for (let i = 0; i < nP; i++) { px[i] = (pp[i * 3] / 65535 - 0.5) * s[0]; py[i] = (pp[i * 3 + 1] / 65535 - 0.5) * s[1]; pz[i] = (pp[i * 3 + 2] / 65535 - 0.5) * s[2]; }
    const fl = liquidField(px, py, pz, nP, dim, meta.h * 0.45, { scale: 1, smooth: 1 });
    const data = fl.phi.map((v) => v * k); const origin = new THREE.Vector3(dim.ox, dim.oy, dim.oz).multiplyScalar(k).add(pos);
    out.push(writeVDB([{ name: 'surface', class: 'level set', data, dims: [fl.X, fl.Y, fl.Z], voxelSize: fl.hm * k, origin: origin.toArray(), band: 3 * fl.hm * k }]));
    if (f % 10 === 0) { onProgress?.(`Liquid ${n.name}: .vdb frame ${f + 1} of ${lf.frames.length}`); await new Promise((r) => setTimeout(r, 0)); }
  }
  return out;
}
export async function gasVDBs(n, onProgress) {
  const gf = await gasFrames(n.id); if (!gf) return [];
  const { nx, ny, nz, h } = gf.meta; const M = worldMatrix(n.id, null); const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); M.decompose(pos, q, s);
  const sc = (s.x + s.y + s.z) / 3; const p = n.props;
  const origin = new THREE.Vector3(-p.size[0] / 2 + h / 2, -p.size[1] / 2 + h / 2, -p.size[2] / 2 + h / 2).multiplyScalar(sc).add(pos);
  const N = nx * ny * nz; const out = [];
  for (let f = 0; f < gf.frames.length; f++) {
    const fr = gf.frames[f]; const d = new Float32Array(N), t = new Float32Array(N); const kd = fr.dmax / 255, kt = fr.tmax / 255;
    for (let a = 0; a < N; a++) { d[a] = fr.data[2 * a] * kd; t[a] = fr.data[2 * a + 1] * kt; }
    const grids = [{ name: 'density', data: d, dims: [nx, ny, nz], voxelSize: h * sc, origin: origin.toArray(), threshold: 1e-3 }];
    if (p.mode === 'fire' || fr.tmax > 0.01) grids.push({ name: 'temperature', data: t, dims: [nx, ny, nz], voxelSize: h * sc, origin: origin.toArray(), threshold: 1e-3 });
    out.push(writeVDB(grids));
    if (f % 10 === 0) onProgress?.(`Gas ${n.name}: .vdb frame ${f + 1} of ${gf.frames.length}`);
  }
  return out;
}
// everything Blender needs, as {path: bytes}
export async function blenderInputs({ abc = false, blend = true, fbx = false, usd = false, file, report = [], onProgress, renderJob = null, liquidVDB = false, furAs = 'ribbons' } = {}) {
  const files = {}; const enc = (s) => new TextEncoder().encode(s);
  onProgress?.('Building the scene');
  const hairFur = blend || !!renderJob;   // Blender grows its own hair; what it only converts gets ribbons, Unreal its layers
  const r = await sceneGLB({ report, onProgress, liquidsAsFrames: false, furAs: hairFur ? 'none' : furAs, scatterAs: fbx ? 'nodes' : 'list' });
  if (hairFur && furNodes().length) { r.manifest.fur = blenderFur(r.names); report.push(['convert', 'Fur', "Blender's own hair particles with the same length, comb, clumps and colours (still: Diffuser's wind is not carried over)."]); }
  files['scene.glb'] = r.data;
  for (const g of r.manifest.gas) {
    const n = node(g.node); const vdbs = await gasVDBs(n, onProgress);
    vdbs.forEach((v, i) => { files[`volumes/${g.name}/${g.name}_${String(i + 1).padStart(4, '0')}.vdb`] = v; });
    report.push(['bake', n.name, `Written as ${vdbs.length} OpenVDB frames (density${n.props.mode === 'fire' ? ' + temperature' : ''}).`]);
  }
  for (const pt of r.manifest.particles) if (pt.sprite && pt.sprite !== 'none' && !files[`sprites/${pt.sprite}.png`]) files[`sprites/${pt.sprite}.png`] = /^(px|sprite):/.test(pt.sprite_key || '') ? await spritePNG(pt.sprite_key) : await canvasPNG(spriteTexture(pt.sprite).image);
  const lm = currentLightmap(); if (lm) files['lightmap.exr'] = writeEXR(lm.size, lm.size, lightmapFloats(lm));
  if (P.doc.world.background === 'hdri') {
    const hb = await hdriBytes(hdriSettings().key);
    if (hb) { const f = `hdri/${safeFile(hb.name)}.${hb.ext}`; files[f] = hb.bytes; files['hdri.json'] = enc(JSON.stringify({ file: f, settings: hdriSettings() })); if (hdriSettings().blur > 0.02 && hdriSettings().visible) report.push(['convert', 'HDRI', 'Blender has no background blur for the world: the HDRI shows sharp (its light is the same).']); }
  }
  { const cs = (blend || renderJob) && cloudSettings(); if (cs) { files['clouds.json'] = enc(JSON.stringify(cs)); report.push(['convert', 'Clouds', 'A world with noise clouds at the same height, coverage, colours and wind (flat, not ray-marched: they look softer than in Diffuser).']); } }
  if (P.doc.world.fog?.enabled && P.doc.world.fog.height_falloff > 0) report.push(['convert', 'Fog', 'Blender\'s world volume has no height falloff: the fog is the same everywhere.']);
  for (const b of r.liquidBins || []) files[b.path] = b.data;
  Object.assign(files, r.materialFiles || {});   // PBR maps (height, AO) that glTF can't carry
  if (liquidVDB) for (const L of r.manifest.liquids) {
    const n = node(L.node); const vdbs = await liquidVDBs(n, onProgress);
    vdbs.forEach((v, i) => { files[`volumes/${L.name}_liquid/${L.name}_liquid_${String(i + 1).padStart(4, '0')}.vdb`] = v; });
    if (vdbs.length) report.push(['bake', n.name, `Also written as ${vdbs.length} OpenVDB level sets ("surface").`]);
  }
  // characters (imported models with several clips: Spatula, Mixamo, .blend actions): scene.glb carries only the current
  // animation, so each also comes as characters/<name>.glb with every clip (Unreal: Skeletal Mesh + Anim Sequences,
  // Blender: actions, Houdini: glTF import); Godot gets them all in its own models/*.glb
  for (const c of await characterFiles(report)) { files[c.file] = c.data; (r.manifest.characters ||= []).push({ name: c.name, node: c.node, file: c.file, clips: c.clips }); }
  r.manifest.usd = usd; r.manifest.abc = abc; r.manifest.blend = blend; r.manifest.fbx = fbx; r.manifest.file = file; if (renderJob) r.manifest.render_job = renderJob;
  files['manifest.json'] = enc(JSON.stringify(r.manifest, null, 1));
  files['build_in_blender.py'] = enc(BLENDER_SCRIPT);
  return { files, manifest: r.manifest };
}
async function characterFiles(report) {
  const out = [], seen = new Set();
  for (const n of Object.values(nodes())) {
    if (n.type !== 'Instance' || n.visible === false) continue; const a = P.doc.assets[n.props.asset]; if (!a) continue;
    const clips = clipsOf(a.id, n.props.piece); const k = a.id + '|' + (n.props.piece ?? ''); if (clips.length < 2 || seen.has(k)) continue; seen.add(k);
    const name = safeFile(a.name.replace(/\.[^.]+$/, '')) + (n.props.piece != null ? '_' + safeFile(n.props.piece) : '');
    const obj = exportable(await instantiate(a, n.props.piece)); obj.name = name;
    out.push({ name, node: n.name, file: `characters/${name}.glb`, clips: clips.map((c) => c.name), data: await glb(obj, { animations: clips }) });
    report.push(['convert', n.name, `The scene file carries its current animation only: characters/${name}.glb has all ${clips.length} clips (${clips.map((c) => c.name).join(', ')}).`]);
  }
  return out;
}
// runs Blender if it is there; returns {ok, files (outputs), error}
export async function runBlender(files) {
  if (!bridge.native) return { ok: false, error: 'Blender can only be run from the desktop app.' };
  if (!(await bridge.findBlender())) return { ok: false, error: 'Blender was not found.' };
  return bridge.blenderRun(BLENDER_SCRIPT, files, { timeout: 900000 });
}
export async function exportBlender(folder, { onProgress, report = [] } = {}) {
  const base = safeFile(P.doc.name || 'diffuser_scene'); const out = new OutDir(`${folder}/${base}_blender`);
  const { files } = await blenderInputs({ file: base, report, onProgress, usd: true });
  onProgress?.('Blender is building the .blend…');
  const res = await runBlender(files);
  // the .blend points at these, next to it
  for (const [p, d] of Object.entries(files)) if (p.startsWith('volumes/') || p.startsWith('hdri/') || p.startsWith('characters/') || p === 'lightmap.exr') out.add(p, d);
  if (res.ok) { for (const [p, d] of Object.entries(res.files)) out.add(p, d); report.push(['native', 'Blender', `Built by Blender ${res.version}.`]); }
  else {
    for (const [p, d] of Object.entries(files)) out.add(p, d);
    out.add('README - Diffuser export.txt', `Diffuser could not run Blender here (${res.error}).\n\nTo build the .blend: open Blender 3.6 or newer, go to the Scripting tab, open build_in_blender.py from this folder and press Run Script.\nOr from a terminal: blender --background --python build_in_blender.py -- "<this folder>" "<this folder>"\n\nscene.glb can also be imported directly (File › Import › glTF 2.0).\n`);
    report.push(['convert', 'Blender', `Blender didn't run (${res.error}): the folder has scene.glb and build_in_blender.py to finish in Blender.`]);
  }
  const dir = await out.flush((f) => onProgress?.(`Writing files… ${Math.round(f * 100)}%`));
  return { dir, files: out.files.size, bytes: out.size(), main: res.ok ? `${base}.blend` : 'build_in_blender.py', blender: res.ok };
}
