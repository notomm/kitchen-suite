#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds Diffuser's icons from the logo mark (tools/logo-mark.svg).

Why every size is rendered from the SVG: Windows picks the closest size for the
taskbar, Explorer and the Start Menu, and a 256 px picture scaled down to 16 px
looks blurry. The guide asks for 16-256 px, each rendered on its own.

Outputs:
  app/icons/icon.svg, icon.png (512), icon.ico (10 sizes)
  diffuser/icons/logo.svg (used inside the page: top bar, start window, tour)
Needs: rsvg-convert (librsvg).
"""
import os, re, struct, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG = "#280a2b"      # dark purple: the accent's hue at about 10 % lightness, like Whisk and Pan
MARK = "#b257bc"    # the logo's own colour = Diffuser's accent
SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]

mark_svg = open(os.path.join(ROOT, "tools", "logo-mark.svg"), encoding="utf-8").read()
path_d = re.search(r'<path[^>]*\sd="([^"]+)"', mark_svg).group(1)

# The mark is 162.6 x 191.05. Like Whisk's "W" it fills about two thirds of the
# square's height, centred (a hair higher, so it looks centred to the eye).
MW, MH = 162.6, 191.05

def icon_svg(size=256, pad_scale=0.66):
    s = size * pad_scale / MH
    x = (size - MW * s) / 2
    y = (size - MH * s) / 2 - size * 0.005
    r = size * 0.18
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">'
            f'<rect width="{size}" height="{size}" rx="{r:.2f}" fill="{BG}"/>'
            f'<path transform="translate({x:.3f} {y:.3f}) scale({s:.5f})" fill="{MARK}" d="{path_d}"/></svg>')

def small_svg(size):
    # Tiny sizes get a slightly bigger mark so the stroke survives at 16-24 px.
    return icon_svg(size, 0.74 if size <= 24 else 0.70 if size <= 48 else 0.66)

def render(svg, size, out):
    p = subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), "-o", out], input=svg.encode(), check=True)

def main():
    app_icons = os.path.join(ROOT, "app", "icons")
    page_icons = os.path.join(ROOT, "diffuser", "icons")
    os.makedirs(app_icons, exist_ok=True); os.makedirs(page_icons, exist_ok=True)
    big = icon_svg(256)
    open(os.path.join(app_icons, "icon.svg"), "w").write(big)
    open(os.path.join(page_icons, "logo.svg"), "w").write(big)
    # bare mark (for places where the square is drawn by CSS)
    open(os.path.join(page_icons, "mark.svg"), "w").write(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {MW} {MH}"><path fill="{MARK}" d="{path_d}"/></svg>')
    render(big, 512, os.path.join(app_icons, "icon.png"))
    render(big, 256, os.path.join(page_icons, "logo-256.png"))
    tmp = os.path.join(app_icons, "_tmp.png")
    entries = []
    for sz in SIZES:
        render(small_svg(sz), sz, tmp)
        entries.append((sz, open(tmp, "rb").read()))
    os.remove(tmp)
    # ICO with PNG-compressed entries (valid since Windows Vista)
    head = struct.pack("<HHH", 0, 1, len(entries))
    off = 6 + 16 * len(entries)
    dirs, blobs = b"", b""
    for sz, data in entries:
        dirs += struct.pack("<BBBBHHII", sz % 256, sz % 256, 0, 0, 1, 32, len(data), off + len(blobs))
        blobs += data
    open(os.path.join(app_icons, "icon.ico"), "wb").write(head + dirs + blobs)
    print("icons written:", ", ".join(str(s) for s in SIZES))

if __name__ == "__main__":
    main()
