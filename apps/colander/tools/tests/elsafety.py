# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# 0.5.2 safety checks in the real Electron shell: already-open program, quick clean exit explained, app warning, Ctrl+Alt+S stop. Needs Xvfb on :77 with openbox, and /tmp/el (Linux Electron).
import asyncio, json, os, subprocess, time
from playwright.async_api import async_playwright
HOME = '/tmp/elhome9'
async def main():
    os.makedirs(HOME, exist_ok=True)
    env = dict(os.environ, HOME=HOME, DISPLAY=':77'); env.pop('NODE_OPTIONS', None)
    proc = subprocess.Popen(['/tmp/el/electron', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9339'], env=env, stdout=open('/tmp/el-out9.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True)
    async with async_playwright() as p:
        for _ in range(60):
            try: br = await p.chromium.connect_over_cdp('http://127.0.0.1:9339'); break
            except Exception: await asyncio.sleep(0.5)
        for _ in range(40):
            pages = [x for c in br.contexts for x in c.pages if x.url.startswith('app://')]
            if pages: break
            await asyncio.sleep(0.5)
        pg = pages[0]; await pg.wait_for_timeout(1200)
        for sel in ['#wOk', '#spClose', '#tSkip']:
            if await pg.locator(sel).count(): await pg.click(sel); await pg.wait_for_timeout(400)
        async def modal(): return await pg.evaluate("(document.querySelector('#askModal.open b') || {}).textContent || ''")
        async def report(): return await pg.evaluate("JSON.stringify(COLANDER.report && {r: COLANDER.report.result, s: COLANDER.report.summary.slice(0, 120)})")
        base = "COLANDER.opts.capture.outDir = '/tmp/runs-el9'; COLANDER.opts.fuzz.rate = 10; COLANDER.opts.duration = {mode: 'untilCrash'};"
        # 1. already open
        g = subprocess.Popen(['/tmp/games/xgame'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.5)
        await pg.evaluate("COLANDER.loadBuild('/tmp/games/xgame')"); await pg.wait_for_timeout(300); await pg.evaluate(base)
        await pg.evaluate("setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(1500)
        print('ALREADY OPEN dialog:', await modal(), '| active:', await pg.evaluate("COLANDER.run.active"))
        await pg.evaluate("setTimeout(() => document.querySelector('#askModal [data-r=force]').click())"); await pg.wait_for_timeout(3000)
        print('  start anyway -> active:', await pg.evaluate("COLANDER.run.active"))
        # 4. Ctrl+Alt+S from the X server (global hotkey)
        # like a person: press it, and once more if the run is still going (random input can release Ctrl or Alt at the same instant)
        subprocess.run(['xdotool', 'key', 'ctrl+alt+s'], env=env); await pg.wait_for_timeout(1500)
        if await pg.evaluate("COLANDER.run.active && COLANDER.run.state !== 'stopping'"): print('  (pressed twice)'); subprocess.run(['xdotool', 'key', 'ctrl+alt+s'], env=env)
        await pg.wait_for_timeout(4000)
        print('CTRL+ALT+S ->', await report(), '| active:', await pg.evaluate("COLANDER.run.active"))
        g.kill()
        # 2. quick clean exit without a window
        await pg.evaluate("COLANDER.loadBuild('/tmp/games/quick.sh')"); await pg.wait_for_timeout(300); await pg.evaluate(base)
        await pg.evaluate("setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(5000)
        print('QUICK EXIT ->', await report())
        # 3. app warning for an Electron app
        await pg.evaluate("COLANDER.loadBuild('/tmp/el/electron')"); await pg.wait_for_timeout(400); await pg.evaluate(base)
        await pg.evaluate("setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(1000)
        print('APP WARNING:', await modal()); await pg.screenshot(path='/tmp/app-warning.png')
        await pg.evaluate("setTimeout(() => document.querySelector('#askModal [data-r=cancel]').click())"); await pg.wait_for_timeout(500)
        print('  cancel -> active:', await pg.evaluate("COLANDER.run.active"))
    proc.kill(); subprocess.run(['pkill', '-f', 'el/electro[n]']); subprocess.run(['pkill', '-f', 'games/xgam[e]'])
asyncio.run(main())
