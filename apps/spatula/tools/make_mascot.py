# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds the built-in Spatula mascot from the hand-made source files in tools/mascot/ (mascot.ai, mascot.glb):
#   spatula/assets/mascot/spatula-2d.svg   every named Illustrator group of mascot.ai (body, arms, legs, happy_face, normal_face),
#                                          the hidden one included (read from the native data: tools/ai_native.py)
#   spatula/assets/mascot/spatula-3d.glb   mascot.glb turned to face +Z (Godot / glTF front), its nodes named Body / FacePlane,
#                                          the face plane marked to follow the Head bone (glTF extras "spatula_bones")
#   spatula/assets/mascot/face-smiley.png  the face texture of mascot.glb (open eyes, smile)
#   spatula/assets/mascot/face-happy.png   the same layout drawn from the happy_face group (laughing), lined up on the eyes
#   examples/spatula-mascot.ai / .glb / .svg / .png   the samples (the .ai is the original; .png = the 2D picture, happy face)
# Usage: python3 tools/make_mascot.py <chrome executable>        (needs: pymupdf, zstandard, numpy, scipy, pillow, playwright)
import asyncio, io, json, math, os, re, shutil, struct, sys
import numpy as np
from PIL import Image
from scipy import ndimage
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ai_native

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, OUT, EX = os.path.join(ROOT, 'tools', 'mascot'), os.path.join(ROOT, 'spatula', 'assets', 'mascot'), os.path.join(ROOT, 'examples')
FACES = ('happy_face', 'normal_face')


# ---------------------------------------------------------------- 2D: the .ai's groups as one SVG
def build_svg():
    tree = ai_native.parse(ai_native.private_text(os.path.join(SRC, 'mascot.ai')))
    want = {'right_arm', 'left_arm', 'right_leg', 'left_leg', 'body', *FACES}
    found = {n for t, n in ai_native.names(tree) if t == 'group'}
    if want - found: raise SystemExit('mascot.ai is missing the groups: ' + ', '.join(sorted(want - found)))
    paths = []
    def collect(n):
        if n['type'] == 'path': paths.append(n['d'])
        for c in n.get('children', []): collect(c)
    collect(tree)
    x0, y0, x1, y1 = ai_native.bounds(paths); pad = 2
    vb = [round(x0 - pad, 3), round(y0 - pad, 3), round(x1 - x0 + 2 * pad, 3), round(y1 - y0 + 2 * pad, 3)]
    body = ai_native.to_svg(tree, '').replace('<g id="root">', '<g id="mascot">', 1)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{" ".join(map(str, vb))}" width="{vb[2]}" height="{vb[3]}">\n{body}</svg>\n', vb


def only(svg, keep):
    """the SVG with every named part hidden but `keep` (a set of group ids)"""
    for g in ('right_arm', 'left_arm', 'right_leg', 'left_leg', 'body', *FACES):
        if g not in keep: svg = svg.replace(f'<g id="{g}">', f'<g id="{g}" display="none">', 1)
    return svg


def group_text(svg, gid):
    i = svg.find(f'<g id="{gid}">'); d = 0
    for m in re.finditer(r'<g\b|</g>', svg[i:]):
        d += 1 if m.group(0) == '<g' else -1
        if d == 0: return svg[i:i + m.end()]


# ---------------------------------------------------------------- 3D: the glb, turned and named
def read_glb(path):
    b = open(path, 'rb').read(); jl = struct.unpack('<I', b[12:16])[0]
    J = json.loads(b[20:20 + jl]); bl = struct.unpack('<I', b[20 + jl:24 + jl])[0]
    return J, b[28 + jl:28 + jl + bl]


def write_glb(J, binary):
    js = json.dumps(J, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); binary = binary + b'\0' * (-len(binary) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    return struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(binary)) + b'BIN\0' + binary


def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]


def build_glb():
    J, binary = read_glb(os.path.join(SRC, 'mascot.glb'))
    scene = J['scenes'][J.get('scene', 0)]
    face_i = next(i for i, n in enumerate(J['nodes']) if 'mesh' in n and any('baseColorTexture' in J['materials'][p.get('material', 0)].get('pbrMetallicRoughness', {}) for p in J['meshes'][n['mesh']]['primitives']))
    body_i = next(i for i, n in enumerate(J['nodes']) if face_i in n.get('children', []))
    # only the body (with the face plane inside it) stays in the scene: the empty helper node goes
    scene['nodes'] = [body_i]
    # the face is on the model's +X side: turn the model -90 degrees around Y so it looks down +Z (x, y, z) -> (-z, y, x)
    turn = [0, -math.sin(math.pi / 4), 0, math.cos(math.pi / 4)]; n = J['nodes'][body_i]
    n['rotation'] = [round(v, 7) for v in qmul(turn, n.get('rotation', [0, 0, 0, 1]))]
    t = n.get('translation', [0, 0, 0]); n['translation'] = [round(-t[2], 7), t[1], round(t[0], 7)]
    n['name'] = 'Body'; J['meshes'][n['mesh']]['name'] = 'Body'
    f = J['nodes'][face_i]; f['name'] = 'FacePlane'; J['meshes'][f['mesh']]['name'] = 'FacePlane'
    f['extras'] = {**f.get('extras', {}), 'spatula_bones': ['Head']}
    mat = J['materials'][J['meshes'][f['mesh']]['primitives'][0].get('material', 0)]; mat['name'] = 'Face'
    tex = J['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]; img = J['images'][tex['source']]
    img['name'] = 'Smiley'
    bv = J['bufferViews'][img['bufferView']]; face_png = binary[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
    J['asset']['extras'] = {'spatula': 'the built-in Spatula mascot, made from mascot.glb by tools/make_mascot.py'}
    return write_glb(J, binary), face_png


def blobs(rgba, test, min_area):
    """centres (x, y) of the connected areas where test(rgba) holds, biggest first"""
    lab, n = ndimage.label(test(rgba)); out = []
    for i in range(1, n + 1):
        ys, xs = np.nonzero(lab == i)
        if len(xs) >= min_area: out.append((len(xs), xs.mean(), ys.mean()))
    return [(x, y) for _, x, y in sorted(out, reverse=True)]


async def main():
    if len(sys.argv) < 2: raise SystemExit('usage: python3 tools/make_mascot.py <chrome executable>')
    os.makedirs(OUT, exist_ok=True)
    svg, vb = build_svg(); open(os.path.join(OUT, 'spatula-2d.svg'), 'w', encoding='utf-8').write(svg)
    glb, smiley = build_glb(); open(os.path.join(OUT, 'spatula-3d.glb'), 'wb').write(glb); open(os.path.join(OUT, 'face-smiley.png'), 'wb').write(smiley)
    tex = Image.open(io.BytesIO(smiley)).convert('RGBA'); T = tex.width; ta = np.array(tex).astype(int)
    brown = lambda a: (a[..., 3] > 128) & (a[..., 0] < 140) & (a[..., 2] < 90)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=sys.argv[1])
        async def shot(markup, dsf):
            pg = await b.new_page(device_scale_factor=dsf); await pg.set_content('<html><body style="margin:0;background:transparent">' + markup + '</body></html>')
            el = await pg.query_selector('svg'); im = Image.open(io.BytesIO(await el.screenshot(omit_background=True))).convert('RGBA'); await pg.close(); return im
        # line the vector faces up with the texture on the eyes: the two biggest brown areas of each
        k = 8; ai = np.array(await shot(only(svg, {'normal_face'}), k)).astype(int)
        e_ai = sorted(blobs(ai, brown, 400)[:2]); e_tx = sorted(blobs(ta, brown, 2000)[:2])
        e_ai = [(vb[0] + x / k, vb[1] + y / k) for x, y in e_ai]
        S = (e_tx[1][0] - e_tx[0][0]) / (e_ai[1][0] - e_ai[0][0])
        tx = (e_tx[0][0] + e_tx[1][0]) / 2 - (e_ai[0][0] + e_ai[1][0]) / 2 * S; ty = (e_tx[0][1] + e_tx[1][1]) / 2 - (e_ai[0][1] + e_ai[1][1]) / 2 * S
        happy = group_text(svg, 'happy_face')     # its own 3 pt round lines match the texture's (both drawn by hand)
        lines = await shot(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {T} {T}" width="{T}" height="{T}"><g transform="translate({tx:.3f} {ty:.3f}) scale({S:.5f})">{happy}</g></svg>', 1)
        # the blush stays where the texture has it (the vector art keeps it on the body, under both faces)
        blush = (ta[..., 3] > 0) & (ta[..., 0] > 200) & (ta[..., 1] > 120) & (ta[..., 2] < 140)
        lab, n = ndimage.label(blush); sizes = ndimage.sum(blush, lab, range(1, n + 1))
        keep = ndimage.binary_dilation(np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s > 3000]), iterations=3)
        base = ta.copy(); base[~keep] = 0; face = Image.fromarray(base.astype('uint8'), 'RGBA'); face.alpha_composite(lines)
        face.save(os.path.join(OUT, 'face-happy.png'))
        # the 2D sample picture (happy face), for the examples folder and the manual's motion-capture sample
        pic = await shot(only(svg, {'right_arm', 'left_arm', 'right_leg', 'left_leg', 'body', 'happy_face'}), 2)
        pic.save(os.path.join(EX, 'spatula-mascot.png'))
        await b.close()
    open(os.path.join(EX, 'spatula-mascot.svg'), 'w', encoding='utf-8').write(only(svg, {'right_arm', 'left_arm', 'right_leg', 'left_leg', 'body', 'happy_face'}))
    shutil.copyfile(os.path.join(OUT, 'spatula-3d.glb'), os.path.join(EX, 'spatula-mascot.glb')); shutil.copyfile(os.path.join(SRC, 'mascot.ai'), os.path.join(EX, 'spatula-mascot.ai'))
    print(f'face lined up: scale {S:.3f}, eyes {e_tx}')
    print('written: spatula/assets/mascot/spatula-2d.svg, spatula-3d.glb, face-smiley.png, face-happy.png; examples/spatula-mascot.ai, .glb, .svg, .png')


asyncio.run(main())
