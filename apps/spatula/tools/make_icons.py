# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds the Windows .ico (16..256 px, every size rendered from the SVG, not scaled down) and the PNG icons.
import subprocess, struct, sys, os
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
pngs = []
for s in sizes:
    p = os.path.join(out, f'icon-{s}.png')
    subprocess.run(['rsvg-convert', '-w', str(s), '-h', str(s), src, '-o', p], check=True)
    pngs.append(open(p, 'rb').read())
hdr = struct.pack('<HHH', 0, 1, len(sizes)); off = 6 + 16 * len(sizes); ents = b''
for s, d in zip(sizes, pngs):
    ents += struct.pack('<BBBBHHII', s % 256, s % 256, 0, 0, 1, 32, len(d), off); off += len(d)
open(os.path.join(out, 'icon.ico'), 'wb').write(hdr + ents + b''.join(pngs))
subprocess.run(['rsvg-convert', '-w', '512', '-h', '512', src, '-o', os.path.join(out, 'icon.png')], check=True)
for s in sizes: os.remove(os.path.join(out, f'icon-{s}.png'))
print('icons ok')
