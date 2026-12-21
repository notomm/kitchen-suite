#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Prints diffuser/docs/manual.html to "Diffuser Manual.pdf" with headless Chromium
(guide §8), with "Diffuser manual · n / N" at the foot of every page.
Usage: python3 tools/make_pdf.py <output.pdf> [chrome executable]"""
import os, sys, pathlib
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'dist', 'Diffuser Manual.pdf')
chrome = sys.argv[2] if len(sys.argv) > 2 else '/usr/bin/google-chrome'
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=chrome)
    pg = b.new_page()
    pg.goto(pathlib.Path(ROOT, 'diffuser', 'docs', 'manual.html').as_uri()); pg.wait_for_timeout(800)
    pg.emulate_media(media='print')
    pg.pdf(path=out, format='A4', print_background=True, display_header_footer=True,
           header_template='<span></span>',
           footer_template='<div style="font:8px Inter,Segoe UI,sans-serif;width:100%;text-align:center;color:#555">Diffuser manual · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
           margin={'top': '16mm', 'bottom': '18mm', 'left': '16mm', 'right': '16mm'})
    b.close()
print('PDF written:', out)
