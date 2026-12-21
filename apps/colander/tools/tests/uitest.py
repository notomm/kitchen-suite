# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Browser click-through of the page (no desktop bridge). Serve colander/ first: python3 -m http.server 8811 --bind 127.0.0.1 (in colander/)
# Headless click-through of the page in browser mode (no desktop bridge). Writes screenshots to /tmp/ui-*.png
import asyncio, json
from playwright.async_api import async_playwright
DROP = """async (name) => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(2048)], name)); 
 for (const t of ['dragenter','dragover','drop']) window.dispatchEvent(new DragEvent(t, {dataTransfer: dt, bubbles: true, cancelable: true})); }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width':1440,'height':860})
        errs=[]; pg.on('pageerror', lambda e: errs.append('PAGEERR '+str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://127.0.0.1:8811/index.html'); await pg.evaluate("localStorage.clear(); localStorage.setItem('colander-settings', JSON.stringify({tour_done:true, splash:false}))"); await pg.reload(); await pg.wait_for_timeout(700)
        await pg.evaluate(DROP, 'SpaceGame.exe'); await pg.wait_for_timeout(400)
        await pg.screenshot(path='/tmp/ui-1-build.png')
        await pg.click('#viewModeBtn'); await pg.wait_for_timeout(200)
        await pg.click('[data-dur=custom]'); await pg.wait_for_timeout(200)
        await pg.fill('[data-k="launch.args"]', '--windowed "--level=boss fight"'); await pg.press('[data-k="launch.args"]','Tab')
        await pg.fill('[data-k="launch.env"]', 'GODOT_DEBUG=1\nbad line'); await pg.press('[data-k="launch.env"]','Tab')
        await pg.wait_for_timeout(200); await pg.screenshot(path='/tmp/ui-2-adv.png')
        print('pill:', await pg.inner_text('#runPill'))
        await pg.fill('[data-k="launch.env"]', 'GODOT_DEBUG=1'); await pg.press('[data-k="launch.env"]','Tab'); await pg.wait_for_timeout(200)
        await pg.click('#seedDice'); await pg.wait_for_timeout(100)
        await pg.evaluate("COLANDER.startRun()"); await pg.wait_for_timeout(500)
        await pg.screenshot(path='/tmp/ui-3-started.png')
        print('start disabled in browser:', await pg.evaluate("document.querySelector('#startBtn').disabled"))
        # undo
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(200)
        print('after undo seed:', await pg.evaluate("COLANDER.opts.seed"))
        # menus
        await pg.click('#windowBtn'); await pg.wait_for_timeout(200); await pg.screenshot(path='/tmp/ui-4-window.png'); await pg.keyboard.press('Escape')
        await pg.click('#appBtn'); await pg.wait_for_timeout(200); await pg.screenshot(path='/tmp/ui-5-appmenu.png'); await pg.keyboard.press('Escape')
        # quit while running
        await pg.evaluate("COLANDER.run.active = true; setTimeout(() => COLANDER.requestClose())"); await pg.wait_for_timeout(300)
        await pg.screenshot(path='/tmp/ui-6-quit.png'); await pg.keyboard.press('Escape')
        await pg.evaluate("COLANDER.run.active = false")
        # reload: recovery

        await pg.click('[data-ws=theme]'); await pg.wait_for_timeout(300); await pg.click('[data-th="Game Boy"]'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='/tmp/ui-7-theme.png')
        await pg.click('#thDone'); await pg.wait_for_timeout(300); await pg.screenshot(path='/tmp/ui-8-gameboy.png')
        await pg.click('[data-ws=theme]'); await pg.click('[data-th="Colander Dark"]'); await pg.click('#thDone')
        await pg.keyboard.press('F1'); await pg.wait_for_timeout(500); await pg.screenshot(path='/tmp/ui-9-docs.png'); await pg.keyboard.press('Escape')
        # overflow check: any element whose text is cropped horizontally
        over = await pg.evaluate("""[...document.querySelectorAll('button, .ptab, label, h4, .chip, .pill')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map(e => e.textContent.trim().slice(0,40))""")
        print('cropped:', over)
        print('\n'.join(errs) or 'no errors')
        await b.close()
asyncio.run(main())
