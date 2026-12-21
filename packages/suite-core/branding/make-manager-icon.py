#!/usr/bin/env python3
"""Makes the Kitchen Suite Manager icon (branding/kitchen-suite-manager/) from the "K" logo (kitchen-k-logo.svg).

The K is drawn at the same size and stroke weight as the other program logos (about 79 px at 1024: measured, the
same as Whisk, Pan, Spatula, Diffuser and Colander) on the suite's rounded square (corner radius 18 %).
Variants (the one in use is VARIANT below; see docs/BRANDING.md):
  A  classic: dark indigo square, like the program icons
  B  spectrum ring: A plus a thin border in the five program colours
  C  inverted: indigo gradient square, white K
  D  graphite: neutral metallic dark square, indigo K
  E  suite dots: A plus five dots in the program colours
Usage:  python3 packages/suite-core/branding/make-manager-icon.py [A|B|C|D|E]
Needs: rsvg-convert (librsvg) and Pillow."""
import math, os, re, subprocess, sys
from PIL import Image

VARIANT = 'B'
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'kitchen-suite-manager')
P = re.search(r' d="([^"]+)"', open(os.path.join(HERE, 'kitchen-k-logo.svg')).read()).group(1)
W, H = 168.79, 193.37                       # the logo's own size
FG, BG, S = '#5665bf', '#0d112b', 1024     # accent, backdrop (the accent darkened like the other icons), canvas
TH, STROKE = 672, 79                       # glyph height and the suite's stroke weight at 1024
RX = S * 0.18
ACC = ['#56a3c1', '#5ebf56', '#bfa226', '#b257bc', '#bc6f57']   # Whisk, Pan, Spatula, Diffuser, Colander

def glyph(h=TH, fill=FG, dy=0):
    s = h / H; tx, ty = (S - W * s) / 2, (S - H * s) / 2 - dy
    extra = STROKE * (1 - h / TH) / s       # a smaller K gets a thicker line, so the weight stays the same
    st = f' stroke="{fill}" stroke-width="{extra:.2f}" stroke-linejoin="round"' if extra > 0.01 else ''
    return f'<g transform="translate({tx:.2f} {ty:.2f}) scale({s:.5f})"><path fill="{fill}"{st} d="{P}"/></g>'

def ring(inset=26, width=14):
    x, w, r = inset, S - 2 * inset, RX - inset
    per = 4 * (w - 2 * r) + 2 * math.pi * r; seg = per / 5
    return ''.join(f'<rect x="{x}" y="{x}" width="{w}" height="{w}" rx="{r:.2f}" fill="none" stroke="{c}" stroke-width="{width}" stroke-linecap="round" '
                   f'stroke-dasharray="{seg - 10:.2f} {per - seg + 10:.2f}" stroke-dashoffset="{-(i * seg) + (w / 2 - r):.2f}"/>' for i, c in enumerate(ACC))

def svg(v):
    back, defs, over = f'<rect width="{S}" height="{S}" rx="{RX:.2f}" fill="{BG}"/>', '', ''
    if v == 'A': g = glyph()
    elif v == 'B': g, over = glyph(TH * 0.93), ring()
    elif v == 'C':
        defs = '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6c7ad6"/><stop offset="1" stop-color="#3f4ca3"/></linearGradient>'
        back = f'<rect width="{S}" height="{S}" rx="{RX:.2f}" fill="url(#g)"/>'; g = glyph(fill='#ffffff')
    elif v == 'D':
        defs = ('<linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3d4a"/><stop offset="0.48" stop-color="#1f212a"/><stop offset="1" stop-color="#121319"/></linearGradient>'
                '<linearGradient id="hl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>')
        back = f'<rect width="{S}" height="{S}" rx="{RX:.2f}" fill="url(#m)"/>'; g = glyph()
        over = f'<rect x="6" y="6" width="{S - 12}" height="{S - 12}" rx="{RX - 6:.1f}" fill="none" stroke="url(#hl)" stroke-width="10"/>'
    elif v == 'E':
        g = glyph(TH * 0.86, dy=58); over = ''.join(f'<circle cx="{S / 2 + (i - 2) * 74:.1f}" cy="{S - 118}" r="22" fill="{c}"/>' for i, c in enumerate(ACC))
    else: raise SystemExit(f'unknown variant {v}')
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 {S} {S}"><defs>{defs}</defs>{back}{g}{over}</svg>'

def main(v=VARIANT):
    os.makedirs(OUT, exist_ok=True); f = os.path.join(OUT, 'icon.svg'); open(f, 'w').write(svg(v))
    for size in (256, 1024): subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size), '-o', os.path.join(OUT, f'icon-{size}.png'), f], check=True)
    Image.open(os.path.join(OUT, 'icon-1024.png')).save(os.path.join(OUT, 'icon.ico'), sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    print(f'Kitchen Suite Manager icon: variant {v} → {OUT}')

if __name__ == '__main__': main((sys.argv[1] if len(sys.argv) > 1 else VARIANT).upper())
