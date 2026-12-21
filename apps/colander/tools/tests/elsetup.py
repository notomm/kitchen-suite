# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# First-time project drop in the real Electron shell: nothing configured, a Godot editor in ~/Downloads (a stand-in),
# the setup dialog must find it, "Use this Godot" must make the project runnable, and the run must start through it.
import asyncio, json, os, subprocess, time
from playwright.async_api import async_playwright
HOME = '/tmp/elhome7'
async def main():
    d = HOME + '/.config/Colander/ColanderData'; os.makedirs(d, exist_ok=True)
    json.dump({'tour_done': True, 'splash': False}, open(d + '/settings.json', 'w')); json.dump({'asked': True}, open(d + '/desktop.json', 'w'))
    env = dict(os.environ, HOME=HOME, DISPLAY=':77'); env.pop('NODE_OPTIONS', None)
    proc = subprocess.Popen(['/tmp/el/electron', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9339'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    async with async_playwright() as p:
        for _ in range(60):
            try: br = await p.chromium.connect_over_cdp('http://127.0.0.1:9339'); break
            except Exception: await asyncio.sleep(0.5)
        for _ in range(40):
            pages = [x for c in br.contexts for x in c.pages if x.url.startswith('app://')]
            if pages: break
            await asyncio.sleep(0.5)
        pg = pages[0]; await pg.wait_for_timeout(1500)
        await pg.evaluate("setTimeout(() => COLANDER.loadBuild('/tmp/proj/godot'))"); await pg.wait_for_timeout(1500)
        print('dialog:', await pg.evaluate("document.querySelector('#askModal b')?.textContent"), flush=True)
        print('found:', await pg.evaluate("[...document.querySelectorAll('#psEng option')].map(o => o.textContent.slice(0, 80))"), flush=True)
        await pg.screenshot(path='/tmp/m6-setup.png')
        await pg.click('#psUse'); await pg.wait_for_timeout(500)
        print('ready pill:', await pg.inner_text('#runPill'), '| info:', await pg.evaluate("document.querySelector('#psChange')?.parentElement.textContent.trim().slice(0, 80)"), flush=True)
        await pg.evaluate("COLANDER.opts.capture.outDir = '/tmp/runs-el7'; COLANDER.opts.duration = {mode: 'fixed', minutes: 0.08}; setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(9000)
        print('ran with:', [l for l in await pg.evaluate("COLANDER.logs.map(l => l.text)") if 'fake godot args' in l], '| result:', await pg.evaluate("COLANDER.report && COLANDER.report.result"), flush=True)
    proc.kill(); proc.wait(); subprocess.run(['pkill', '-f', 'games/xgam[e]'])
asyncio.run(main())
