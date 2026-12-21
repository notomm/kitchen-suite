#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds app/assets/icon.ico with every size Windows asks for (16 20 24 32 40 48 64 96 128 256 px).
Each size is drawn from app/assets/icon.svg (rsvg-convert) so small icons stay sharp; falls back to resizing icon.png.
Sizes below 256 are stored as 32-bit BMP (DIB), 256 as PNG, like Windows' own icons.
    python3 tools/make_icon.py"""
import io, os, struct, subprocess, sys
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'assets')
SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]

def render(size):
    try:
        png = subprocess.run(['rsvg-convert', '-w', str(size), '-h', str(size), os.path.join(ROOT, 'icon.svg')], check=True, capture_output=True).stdout
        return Image.open(io.BytesIO(png)).convert('RGBA')
    except Exception:
        return Image.open(os.path.join(ROOT, 'icon.png')).convert('RGBA').resize((size, size), Image.LANCZOS)

def dib(im):
    w, h = im.size
    px = im.transpose(Image.FLIP_TOP_BOTTOM).tobytes('raw', 'BGRA')
    mask_row = ((w + 31) // 32) * 4
    mask = bytearray()
    for y in range(h - 1, -1, -1):   # AND mask, bottom-up: 1 = transparent
        bits = 0; row = bytearray()
        for x in range(w):
            bits = (bits << 1) | (1 if im.getpixel((x, y))[3] == 0 else 0)
            if x % 8 == 7: row.append(bits); bits = 0
        if w % 8: row.append(bits << (8 - w % 8))
        mask += row + b'\0' * (mask_row - len(row))
    head = struct.pack('<IiiHHIIiiII', 40, w, h * 2, 1, 32, 0, len(px) + len(mask), 0, 0, 0, 0)
    return head + px + bytes(mask)

def main(out=os.path.join(ROOT, 'icon.ico')):
    blobs = []
    for s in SIZES:
        im = render(s)
        if s >= 256:
            b = io.BytesIO(); im.save(b, 'PNG'); blobs.append((s, b.getvalue()))
        else:
            blobs.append((s, dib(im)))
    off = 6 + 16 * len(blobs); data = struct.pack('<HHH', 0, 1, len(blobs)); body = b''
    for s, b in blobs:
        data += struct.pack('<BBBBHHII', s % 256, s % 256, 0, 0, 1, 32, len(b), off); off += len(b); body += b
    open(out, 'wb').write(data + body)
    print('icon.ico:', ' '.join(str(s) for s in SIZES), 'px,', len(data + body), 'bytes')

if __name__ == '__main__':
    main(*sys.argv[1:])
