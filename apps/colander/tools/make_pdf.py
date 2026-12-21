# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Prints colander/docs/manual.html to "Colander Manual.pdf" with headless Chromium (footer "Colander manual · n / total").
# Run: python3 tools/make_pdf.py [output.pdf]
import asyncio, sys, pathlib
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = sys.argv[1] if len(sys.argv) > 1 else str(ROOT / 'docs' / 'Colander Manual.pdf')
FOOT = '<div style="width:100%;font:8pt Inter,Segoe UI,sans-serif;color:#888;padding:0 18mm;text-align:right">Colander manual · <span class="pageNumber"></span> / <span class="totalPages"></span></div>'
async def main():
    pathlib.Path(OUT).parent.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page()
        await pg.goto((ROOT / 'colander/docs/manual.html').as_uri()); await pg.wait_for_timeout(800)
        await pg.pdf(path=OUT, format='A4', print_background=True, display_header_footer=True, header_template='<div></div>', footer_template=FOOT,
                     margin={'top': '18mm', 'bottom': '20mm', 'left': '18mm', 'right': '18mm'})
        await b.close()
asyncio.run(main()); print('pdf:', OUT)
