# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Illustrator native data (.ai) -> SVG, one <g id="..."> per named group. Used to build the built-in mascot from the hand-made
mascot.ai, including groups that are hidden in Illustrator (they are not in the file's PDF part, e.g. a second face).
Reads the AIPrivateData streams (ZStandard or Deflate), and draws the subset a flat vector character uses: paths
(m l L c C v V y Y), fills / strokes (f F s S b B n N), compound paths (*u *U), groups (u U), RGB / CMYK / grey colours
(Xa XA k K g G), line width / caps / joins / miter / dashes (w J j M d), the winding rule (D), and group / object names
(XMLUID in the art dictionary that follows them). Usage:
    python3 tools/ai_native.py <file.ai> <out.svg> [--list]
"""
import re, sys, zlib


def private_text(path):
    import pymupdf
    doc = pymupdf.open(path)
    pi = None
    for x in range(1, doc.xref_length()):
        o = doc.xref_object(x)
        if '/AIPrivateData1' in o:
            pi = o
            break
    if not pi:
        raise SystemExit('no Illustrator native data in this file (saved without "Preserve Illustrator Editing Capabilities"?)')
    n = int(re.search(r'/NumBlock (\d+)', pi).group(1))
    data = b''.join(doc.xref_stream(int(re.search(rf'/AIPrivateData{i} (\d+) 0 R', pi).group(1))) for i in range(1, n + 1))
    if data.startswith(b'%AI24_ZStandard_Data'):
        import zstandard
        data = zstandard.ZstdDecompressor().decompressobj().decompress(data[len(b'%AI24_ZStandard_Data'):])
    elif data.startswith(b'%AI12_CompressedData'):
        data = zlib.decompress(data[len(b'%AI12_CompressedData'):])
    return data.decode('latin1')


TOKEN = re.compile(r'\((?:[^()\\]|\\.)*\)|\[[^\]]*\]|\S+')
NUMBER = re.compile(r'^-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?$')


def commands(line):
    """(operator, operands) pairs of one line of Illustrator's PostScript-like art"""
    out, args = [], []
    for t in TOKEN.findall(line):
        if NUMBER.match(t) or t[0] in '([': args.append(t)
        else: out.append((t, args)); args = []
    return out


def parse(text):
    """-> tree of {'type': 'group', 'name', 'children'} / {'type': 'path', 'd', 'fill', 'stroke', ...}"""
    body = text[text.find('%AI5_BeginLayer'):]
    lines = body.replace('\n', '\r').split('\r')
    root = {'type': 'group', 'name': 'root', 'children': []}
    stack = [root]
    st = {'fill': '#000000', 'stroke': '#000000', 'w': 1.0, 'cap': 0, 'join': 0, 'miter': 10, 'dash': None, 'evenodd': False}
    d = []
    cur = None
    compound = None
    last = None                 # the object just closed (its name may follow)
    def rgb(vals):
        return '#%02x%02x%02x' % tuple(max(0, min(255, round(float(v) * 255))) for v in vals)
    def cmyk(c, m, y, k):
        c, m, y, k = map(float, (c, m, y, k))
        return rgb([(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)])
    def fmt(x, y):
        return '%s %s' % (round(float(x), 3), round(-float(y), 3))
    def paint(op):
        nonlocal d, last
        fill = op in 'fFbB'
        stroke = op in 'sSbB'
        close = op in 'fsbn'
        path = ' '.join(d) + (' Z' if close else '')
        d = []
        if compound is not None:
            compound['d'] += ' ' + path
            if fill or stroke:
                compound.update(fill=st['fill'] if fill else None, stroke=st['stroke'] if stroke else None, **style())
            return
        if not (fill or stroke):
            return
        node = {'type': 'path', 'd': path, 'fill': st['fill'] if fill else None, 'stroke': st['stroke'] if stroke else None, **style()}
        stack[-1]['children'].append(node)
        last = node
    def style():
        return {'w': st['w'], 'cap': st['cap'], 'join': st['join'], 'miter': st['miter'], 'dash': st['dash'], 'evenodd': st['evenodd']}
    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if line.startswith('%_/XMLUID') or line.startswith('%_/ArtDictionary'):
            m = re.search(r'/XMLUID : \((.*?)\)', line)
            if m and last is not None and not last.get('name'):
                last['name'] = m.group(1)
            continue
        if line.startswith('%'):
            continue
        # a line may hold several operators ("1 J 3 w"): run them one by one, each with the operands before it
        for op, a in commands(line):
          try:
              if op == 'm':
                  d.append('M ' + fmt(a[0], a[1])); cur = (a[0], a[1])
              elif op in ('l', 'L'):
                  d.append('L ' + fmt(a[0], a[1])); cur = (a[0], a[1])
              elif op in ('c', 'C'):
                  d.append('C ' + fmt(a[0], a[1]) + ' ' + fmt(a[2], a[3]) + ' ' + fmt(a[4], a[5])); cur = (a[4], a[5])
              elif op in ('v', 'V'):
                  d.append('C ' + fmt(*cur) + ' ' + fmt(a[0], a[1]) + ' ' + fmt(a[2], a[3])); cur = (a[2], a[3])
              elif op in ('y', 'Y'):
                  d.append('C ' + fmt(a[0], a[1]) + ' ' + fmt(a[2], a[3]) + ' ' + fmt(a[2], a[3])); cur = (a[2], a[3])
              elif op in ('f', 'F', 's', 'S', 'b', 'B', 'n', 'N'):
                  paint(op)
              elif op == 'Xa' and len(a) >= 3:
                  st['fill'] = rgb(a[-3:])
              elif op == 'XA' and len(a) >= 3:
                  st['stroke'] = rgb(a[-3:])
              elif op == 'k' and len(a) == 4:
                  st['fill'] = cmyk(*a)
              elif op == 'K' and len(a) == 4:
                  st['stroke'] = cmyk(*a)
              elif op == 'g' and len(a) == 1:
                  st['fill'] = rgb([a[0]] * 3)
              elif op == 'G' and len(a) == 1:
                  st['stroke'] = rgb([a[0]] * 3)
              elif op == 'w':
                  st['w'] = float(a[0])
              elif op == 'J':
                  st['cap'] = int(a[0])
              elif op == 'j':
                  st['join'] = int(a[0])
              elif op == 'M' and len(a) == 1:
                  st['miter'] = float(a[0])
              elif op == 'd':
                  arr = line[line.find('[') + 1:line.find(']')].split() if '[' in line else []
                  st['dash'] = [float(x) for x in arr] or None
              elif op == 'D':
                  st['evenodd'] = a[0] == '1'
              elif op == '*u':
                  compound = {'type': 'path', 'd': '', 'fill': None, 'stroke': None, **style()}
              elif op == '*U':
                  if compound and compound['d'].strip():
                      stack[-1]['children'].append(compound)
                      last = compound
                  compound = None
              elif op == 'u':
                  g = {'type': 'group', 'name': None, 'children': []}
                  stack[-1]['children'].append(g)
                  stack.append(g)
              elif op == 'U':
                  if len(stack) > 1:
                      last = stack.pop()
          except (IndexError, ValueError):
            continue
    return root


CAPS = ['butt', 'round', 'square']
JOINS = ['miter', 'round', 'bevel']


def to_svg(node, ind=''):
    if node['type'] == 'path':
        a = [f'd="{node["d"].strip()}"', f'fill="{node["fill"] or "none"}"']
        if node['evenodd'] and node['fill']:
            a.append('fill-rule="evenodd"')
        if node['stroke']:
            a += [f'stroke="{node["stroke"]}"', f'stroke-width="{node["w"]}"', f'stroke-linecap="{CAPS[node["cap"]]}"', f'stroke-linejoin="{JOINS[node["join"]]}"', f'stroke-miterlimit="{node["miter"]}"']
            if node['dash']:
                a.append('stroke-dasharray="%s"' % ' '.join(str(x) for x in node['dash']))
        if node.get('name'):
            a.insert(0, f'id="{node["name"]}"')
        return f'{ind}<path {" ".join(a)}/>\n'
    inner = ''.join(to_svg(c, ind + '  ') for c in node['children'])
    if not inner:
        return ''
    nm = f' id="{node["name"]}"' if node.get('name') else ''
    return f'{ind}<g{nm}>\n{inner}{ind}</g>\n'


def bounds(svg_paths):
    xs, ys = [], []
    for d in svg_paths:
        nums = [float(v) for v in re.findall(r'-?\d+(?:\.\d+)?', d)]
        xs += nums[0::2]
        ys += nums[1::2]
    return min(xs), min(ys), max(xs), max(ys)


def names(node, out=None):
    out = out if out is not None else []
    if node.get('name'):
        out.append((node['type'], node['name']))
    for c in node.get('children', []):
        names(c, out)
    return out


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    tree = parse(private_text(sys.argv[1]))
    if '--list' in sys.argv:
        for t, n in names(tree):
            print(t, n)
    paths = []
    def collect(n):
        if n['type'] == 'path':
            paths.append(n['d'])
        for c in n.get('children', []):
            collect(c)
    collect(tree)
    x0, y0, x1, y1 = bounds(paths)
    pad = 4
    vb = f'{round(x0 - pad, 3)} {round(y0 - pad, 3)} {round(x1 - x0 + 2 * pad, 3)} {round(y1 - y0 + 2 * pad, 3)}'
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{round(x1 - x0 + 2 * pad)}" height="{round(y1 - y0 + 2 * pad)}">\n' + to_svg(tree, '') + '</svg>\n'
    open(sys.argv[2], 'w', encoding='utf-8').write(svg)
    print('written', sys.argv[2], 'viewBox', vb)


if __name__ == '__main__':
    main()
