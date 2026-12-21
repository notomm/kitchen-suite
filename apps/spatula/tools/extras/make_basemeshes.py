#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds the CC0 male and female base meshes shipped in spatula/assets/extras/ from MakeHuman's CC0 assets.

    python3 make_basemeshes.py <makehuman checkout> tools/extras/build   (then make_extras.txt turns them into rigged .skit files)

MakeHuman's base mesh (data/3dobjs/base.obj) and its targets were released as CC0 (LICENSE.ASSETS.md of
github.com/makehumancommunity/makehuman). A body = the base mesh + the "macro" targets for a young adult of average muscle and
weight (universal-<gender>-young-averagemuscle-averageweight) + the three race targets at a third each, MakeHuman's defaults.
Only the skin (group "body") and the eyes are kept (no helper geometry); metres, feet on the floor, facing +Z; one GLB each.
"""
import sys, os, struct, json
import numpy as np

mh, out = sys.argv[1], sys.argv[2]
D = os.path.join(mh, 'makehuman', 'data')

def read_obj(path):
    V, F, G, g = [], [], [], None
    for line in open(path):
        if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('g '): g = line.split(None, 1)[1].strip()
        elif line.startswith('f '): F.append([int(t.split('/')[0]) - 1 for t in line.split()[1:]]); G.append(g)
    return np.array(V, np.float64), F, G

def target(name):
    d = {}
    for line in open(os.path.join(D, 'targets', 'macrodetails', name + '.target')):
        if line[0] == '#' or not line.strip(): continue
        p = line.split(); d[int(p[0])] = [float(x) for x in p[1:4]]
    return d

def body(V, gender):
    V = V.copy()
    for name, w in [(f'universal-{gender}-young-averagemuscle-averageweight', 1.0)] + [(f'{r}-{gender}-young', 1 / 3) for r in ('african', 'asian', 'caucasian')]:
        for i, dv in target(name).items(): V[i] += w * np.array(dv)
    return V

def mesh(V, F, G, keep):
    tris = []
    for f, g in zip(F, G):
        if not keep(g): continue
        for k in range(1, len(f) - 1): tris.append([f[0], f[k], f[k + 1]])
    T = np.array(tris); used = np.unique(T); remap = -np.ones(len(V), int); remap[used] = np.arange(len(used))
    P = V[used].astype(np.float32); I = remap[T].astype(np.uint32)
    N = np.zeros_like(P); fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    for k in range(3): np.add.at(N, I[:, k], fn)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    return P, N.astype(np.float32), I.reshape(-1)

def glb(path, parts, name):
    bin_, views, acc, meshes, nodes = b'', [], [], [], []
    def add(arr, target, comp, typ, minmax=False):
        nonlocal bin_
        data = arr.tobytes(); off = len(bin_); bin_ += data + b'\0' * ((4 - len(data) % 4) % 4)
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(data), 'target': target})
        a = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(arr), 'type': typ}
        if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        acc.append(a); return len(acc) - 1
    mats = []
    for pname, (P, N, I), color, rough in parts:
        mats.append({'name': pname, 'pbrMetallicRoughness': {'baseColorFactor': color, 'metallicFactor': 0, 'roughnessFactor': rough}})
        prim = {'attributes': {'POSITION': add(P, 34962, 5126, 'VEC3', True), 'NORMAL': add(N, 34962, 5126, 'VEC3')}, 'indices': add(I, 34963, 5125, 'SCALAR'), 'material': len(mats) - 1}
        meshes.append({'name': pname, 'primitives': [prim]}); nodes.append({'name': pname, 'mesh': len(meshes) - 1})
    j = {'asset': {'version': '2.0', 'generator': 'Spatula make_basemeshes.py (MakeHuman CC0 assets)', 'copyright': 'CC0 1.0 (MakeHuman base mesh and targets)'},
         'scene': 0, 'scenes': [{'nodes': [len(nodes)]}], 'nodes': nodes + [{'name': name, 'children': list(range(len(nodes)))}],
         'meshes': meshes, 'materials': mats, 'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
    js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_), 0x004E4942) + bin_)

V0, F, G = read_obj(os.path.join(D, '3dobjs', 'base.obj'))
os.makedirs(out, exist_ok=True)
for gender, skin in (('male', [0.80, 0.66, 0.57, 1]), ('female', [0.84, 0.70, 0.62, 1])):
    V = body(V0, gender) * 0.1                                # MakeHuman units are decimetres
    bodyIdx = np.unique([i for f, g in zip(F, G) if g == 'body' for i in f]); V[:, 1] -= V[bodyIdx, 1].min()   # feet on the floor
    parts = [('Body', mesh(V, F, G, lambda g: g == 'body'), skin, 0.7), ('Eyes', mesh(V, F, G, lambda g: g in ('helper-l-eye', 'helper-r-eye')), [0.12, 0.1, 0.09, 1], 0.2)]
    glb(os.path.join(out, f'base-mesh-{gender}.glb'), parts, f'Base mesh ({gender})')
    print(gender, 'height %.3f m' % (V[bodyIdx, 1].max()), 'tris', len(parts[0][1][2]) // 3)
