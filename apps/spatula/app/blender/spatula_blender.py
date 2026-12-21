# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Spatula -> Blender bridge. Spatula runs it headless with your own Blender (3.6 or newer):
   blender -b --factory-startup --python spatula_blender.py -- <mode> <input.glb> <output>
modes:  to_fbx    .glb -> .fbx    rig + every animation as its own take (Unreal 5 / Unity / Maya friendly:
                                  no leaf bones, baked keys, embedded textures, Y-forward axis conversion done by the exporter)
        to_blend  .glb -> .blend  armature + meshes + every animation as an Action (with a fake user, so none is lost),
                                  each Action also pushed to its own NLA track so the Action Editor lists them
Prints SPATULA_OK when the output was written."""
import sys, os
import bpy


def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(a) < 3 or a[0] not in ('to_fbx', 'to_blend'):
        raise SystemExit('usage: -- <to_fbx|to_blend> <in.glb> <out>')
    return a[0], os.path.abspath(a[1]), os.path.abspath(a[2])


def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)


def curves(act):
    # Blender 4.4+ keeps keys in layers / strips / channel bags (Action.fcurves is gone in 5.0)
    if hasattr(act, 'fcurves'):
        return list(act.fcurves)
    out = []
    for layer in getattr(act, 'layers', []):
        for strip in layer.strips:
            for bag in getattr(strip, 'channelbags', []):
                out.extend(bag.fcurves)
    return out


def keep_actions():
    # glTF import makes one Action per clip; make sure every one survives the save and shows up in the NLA
    for act in bpy.data.actions:
        act.use_fake_user = True
    for ob in bpy.data.objects:
        if ob.type != 'ARMATURE' and not (ob.animation_data and ob.animation_data.nla_tracks):
            continue
        ad = ob.animation_data or ob.animation_data_create()
        names = {s.action.name for t in ad.nla_tracks for s in t.strips if s.action}
        for act in bpy.data.actions:
            if act.name in names:
                continue
            # only actions that animate this object's bones / properties
            if ob.type == 'ARMATURE' and not any(fc.data_path.startswith('pose.bones') for fc in curves(act)):
                continue
            tr = ad.nla_tracks.new(); tr.name = act.name
            tr.strips.new(act.name, int(act.frame_range[0]), act)
            tr.mute = True
        if ad.action is None and bpy.data.actions:
            first = next((s.action for t in ad.nla_tracks for s in t.strips if s.action), None)
            ad.action = first


def main():
    mode, src, dst = args()
    load(src)
    keep_actions()
    if mode == 'to_blend':
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=dst, compress=True)
    else:
        bpy.ops.export_scene.fbx(filepath=dst, use_selection=False, object_types={'ARMATURE', 'MESH', 'EMPTY'},
                                 add_leaf_bones=False, bake_anim=True, bake_anim_use_all_actions=True,
                                 bake_anim_use_nla_strips=False, bake_anim_force_startend_keying=True,
                                 bake_anim_simplify_factor=0.0, path_mode='COPY', embed_textures=True,
                                 mesh_smooth_type='FACE', use_armature_deform_only=True,
                                 axis_forward='-Z', axis_up='Y')
    if not os.path.exists(dst):
        raise SystemExit('Error: nothing was written')
    print('SPATULA_OK')


main()
