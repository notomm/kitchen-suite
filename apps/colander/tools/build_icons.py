# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds Colander's logo files from the mark (tools/colander-mark.svg):
#   app/assets/icon.svg, icon.png (256), icon.ico (16..256, each size rendered from the SVG, not scaled down),
#   colander/assets/logo.svg (the rounded square, for the top bar) and mark.svg (the bare mark).
# Run: python3 tools/build_icons.py      (needs: pip install cairosvg)
import re, struct, io, pathlib, cairosvg
ROOT = pathlib.Path(__file__).resolve().parent.parent
ACC, BACK = '#bc6f57', '#2d1710'   # copper mark on a very dark copper-brown square, like Whisk's and Pan's Adobe-style tiles
src = (ROOT / 'tools/colander-mark.svg').read_text()
path = re.search(r'<path[^>]*\sd="([^"]+)"', src).group(1)
W, H = 196.81, 192.0
S = 512 * 0.60 / max(W, H)          # the mark fills about 60 % of the square
tx, ty = (512 - W * S) / 2, (512 - H * S) / 2
icon = (f'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">'
        f'<rect width="512" height="512" rx="92" fill="{BACK}"/>'
        f'<path fill="{ACC}" transform="translate({tx:.2f} {ty:.2f}) scale({S:.4f})" d="{path}"/></svg>')
mark = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}"><path fill="{ACC}" d="{path}"/></svg>'
for p in [ROOT / 'app/assets/icon.svg', ROOT / 'colander/assets/logo.svg']: p.write_text(icon)
(ROOT / 'colander/assets/mark.svg').write_text(mark)
png = lambda n: cairosvg.svg2png(bytestring=icon.encode(), output_width=n, output_height=n)
(ROOT / 'app/assets/icon.png').write_bytes(png(256))
(ROOT / 'colander/assets/icon.png').write_bytes(png(256))
sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
imgs = [png(n) for n in sizes]
head = struct.pack('<HHH', 0, 1, len(sizes)); off = 6 + 16 * len(sizes); dirs = b''
for n, d in zip(sizes, imgs):
    dirs += struct.pack('<BBBBHHII', n % 256, n % 256, 0, 0, 1, 32, len(d), off); off += len(d)
(ROOT / 'app/assets/icon.ico').write_bytes(head + dirs + b''.join(imgs))
print('icons:', sizes)
