#!/usr/bin/env python3
"""Makes the document icons of the Kitchen Suite file types (packages/suite-core/branding/file-icons/).

Each icon is the same document silhouette (a page with a folded corner) in the program's dark colour, its logo in
its accent colour, and the extension written on an accent band: like .psd / .ai files. Output per type:
  <ext>.svg (master), <ext>-<size>.png (16…1024), <ext>.ico (Windows), <ext>.icns (macOS).
Run again after changing a logo:  python3 packages/suite-core/branding/make-file-icons.py
Needs: rsvg-convert (librsvg), Pillow, fontTools + brotli (pip install pillow fonttools brotli)."""
import os, re, subprocess, sys, tempfile
from PIL import Image
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..', '..'))
OUT = os.path.join(HERE, 'file-icons')
FONT = os.path.join(ROOT, 'apps', 'whisk', 'app', 'assets', 'fonts', 'space-grotesk-latin-700-normal.woff2')
SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024]

# ext → (program, accent, dark backdrop, logo source)
TYPES = {
    'wsk':     ('whisk',    '#56a3c1', '#0a2532', 'whisk/icon.svg'),
    'pan':     ('pan',      '#5ebf56', '#0d2a12', 'pan/icon.svg'),
    'spat':    ('spatula',  '#bfa226', '#2a0e12', 'spatula/icon.svg'),
    'dfsr':    ('diffuser', '#b257bc', '#280a2b', 'diffuser/icon.svg'),
    'ladl':    ('ladle',    '#9474d6', '#190f33', 'ladle/icon.svg'),
    'recp':    ('recipe',   '#bf5670', '#300a15', 'recipe/icon.svg'),
    'uitheme': ('kitchen',  '#5665bf', '#0d112b', 'kitchen-k-logo.svg'),
}

def mix(a, b, t):
    x = [int(a[i:i + 2], 16) for i in (1, 3, 5)]; y = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return '#' + ''.join(f'{round(p + (q - p) * t):02x}' for p, q in zip(x, y))

def logo_group(src, box):
    """The logo artwork of an icon (without its rounded backdrop), fitted into box = (x, y, w, h)."""
    svg = open(os.path.join(HERE, src), encoding='utf-8').read()
    vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', svg).group(1).split()]
    body = re.sub(r'<\?xml[^>]*>|<svg[^>]*>|</svg>|<metadata>.*?</metadata>|<defs>.*?</defs>', '', svg, flags=re.S)
    body = re.sub(r'<rect[^>]*/>', '', body, count=1) if 'rx=' in svg.split('<rect', 1)[-1][:120] else body
    body = re.sub(r'class="cls-1"', '', body)
    # measure the artwork's bounding box by rendering it alone
    with tempfile.TemporaryDirectory() as d:
        probe = f'<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="{1000 * vb[3] / vb[2]:.0f}" viewBox="{" ".join(map(str, vb))}">{body}</svg>'
        open(os.path.join(d, 'p.svg'), 'w').write(probe); subprocess.run(['rsvg-convert', '-o', os.path.join(d, 'p.png'), os.path.join(d, 'p.svg')], check=True)
        im = Image.open(os.path.join(d, 'p.png')).getchannel('A'); bb = im.getbbox(); k = vb[2] / 1000
    bx, by, bw, bh = vb[0] + bb[0] * k, vb[1] + bb[1] * k, (bb[2] - bb[0]) * k, (bb[3] - bb[1]) * k
    s = min(box[2] / bw, box[3] / bh); tx = box[0] + (box[2] - bw * s) / 2 - bx * s; ty = box[1] + (box[3] - bh * s) / 2 - by * s
    return f'<g transform="translate({tx:.2f} {ty:.2f}) scale({s:.5f})">{body}</g>'

def text_path(txt, cx, baseline, size, max_w):
    f = TTFont(FONT); gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f['head'].unitsPerEm; hm = f['hmtx']
    names = [cmap[ord(c)] for c in txt]; width = sum(hm[n][0] for n in names) * size / upm
    if width > max_w: size *= max_w / width; width = max_w
    x = cx - width / 2; out = []
    for n in names:
        pen = SVGPathPen(gs); gs[n].draw(TransformPen(pen, (size / upm, 0, 0, -size / upm, x, baseline))); out.append(pen.getCommands()); x += hm[n][0] * size / upm
    return ' '.join(out)

def doc_svg(ext, accent, dark, src):
    # page 1024 × 1024 canvas: body x 172…852, y 52…972, folded corner 210
    L, T, R, B, F, r = 172, 52, 852, 972, 210, 56
    page = f'M{L + r},{T} H{R - F} L{R},{T + F} V{B - r} Q{R},{B} {R - r},{B} H{L + r} Q{L},{B} {L},{B - r} V{T + r} Q{L},{T} {L + r},{T} Z'
    fold = f'M{R - F},{T} V{T + F - 40} Q{R - F},{T + F} {R - F + 40},{T + F} H{R} Z'
    band_t, band_b = 708, 900
    band = f'M{L},{band_t} H{R} V{B - r} Q{R},{B} {R - r},{B} H{L + r} Q{L},{B} {L},{B - r} Z'
    label = text_path('.' + ext.upper() if len(ext) <= 4 else '.' + ext.upper(), (L + R) / 2, band_t + 168 if len(ext) <= 4 else band_t + 160, 150 if len(ext) <= 4 else 112, R - L - 90)
    top, bot = mix(dark, accent, 0.10), mix(dark, '#000000', 0.15)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{top}"/><stop offset="1" stop-color="{bot}"/></linearGradient>
<clipPath id="c"><path d="{page}"/></clipPath></defs>
<path d="{page}" fill="url(#b)"/>
<g clip-path="url(#c)"><path d="{band}" fill="{accent}"/></g>
<path d="{fold}" fill="{mix(accent, '#ffffff', 0.25)}"/>
<path d="{page}" fill="none" stroke="{mix(dark, accent, 0.45)}" stroke-width="10"/>
{logo_group(src, (L + 150, T + 150, R - L - 300, band_t - T - 225)).replace('fill="' + accent + '"', 'fill="' + accent + '"')}
<path d="{label}" fill="{mix(dark, '#000000', 0.35)}"/>
</svg>'''

def main():
    os.makedirs(OUT, exist_ok=True)
    for ext, (app, accent, dark, src) in TYPES.items():
        svg = doc_svg(ext, accent, dark, src)
        if app == 'kitchen': svg = svg.replace('<path  d=', f'<path fill="{accent}" d=')   # the K logo file has its colour in a class
        p = os.path.join(OUT, f'{ext}.svg'); open(p, 'w', encoding='utf-8').write(svg)
        ims = {}
        for s in SIZES:
            png = os.path.join(OUT, f'{ext}-{s}.png'); subprocess.run(['rsvg-convert', '-w', str(s), '-h', str(s), '-o', png, p], check=True); ims[s] = Image.open(png).convert('RGBA')
        ims[256].save(os.path.join(OUT, f'{ext}.ico'), sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
        ims[1024].save(os.path.join(OUT, f'{ext}.icns'))
        for s in SIZES:   # keep only the sizes Linux icon themes use, to keep the repository small
            if s not in (16, 32, 48, 64, 128, 256, 512): os.remove(os.path.join(OUT, f'{ext}-{s}.png'))
        print('file icon:', ext)

if __name__ == '__main__': main()
