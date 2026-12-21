# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# 0.5 checks in the real Electron shell: a Godot project run through a stand-in editor (/tmp/fakegodot), the Preview panel,
# Text/Logs only, and the Record video toggle. Needs Xvfb :77 + openbox, /tmp/el (Linux Electron), /tmp/games/xgame, /tmp/proj/godot.
import asyncio, json, os, subprocess, time
from playwright.async_api import async_playwright
HOME = '/tmp/elhome5'
async def main():
    d = HOME + '/.config/Colander/ColanderData'; os.makedirs(d, exist_ok=True)
    json.dump({'tour_done': True, 'splash': False, 'projects': True, 'engines': {'godot': '/tmp/fakegodot'}}, open(d + '/settings.json', 'w'))
    json.dump({'asked': True}, open(d + '/desktop.json', 'w'))
    env = dict(os.environ, HOME=HOME, DISPLAY=':77'); env.pop('NODE_OPTIONS', None)
    proc = subprocess.Popen(['/tmp/el/electron', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9337'], env=env, stdout=open('/tmp/el-out5.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True)
    async with async_playwright() as p:
        for _ in range(60):
            try: br = await p.chromium.connect_over_cdp('http://127.0.0.1:9337'); break
            except Exception: await asyncio.sleep(0.5)
        for _ in range(40):
            pages = [x for c in br.contexts for x in c.pages if x.url.startswith('app://')]
            if pages: break
            await asyncio.sleep(0.5)
        pg = pages[0]; await pg.wait_for_timeout(1500)
        await pg.evaluate("COLANDER.loadBuild('/tmp/proj/godot')"); await pg.wait_for_timeout(400)
        await pg.evaluate("COLANDER.opts.launch.projectMode = 'lowgpu'; COLANDER.opts.capture.outDir = '/tmp/runs-el5'; COLANDER.opts.duration = {mode: 'fixed', minutes: 0.12}; COLANDER.opts.fuzz.rate = 15")
        await pg.screenshot(path='/tmp/m5-project.png')
        await pg.evaluate("setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(4500)
        print('preview img:', await pg.evaluate("!!document.querySelector('#pvImg') && document.querySelector('#pvImg').src.length > 1000"), '| status:', await pg.evaluate("document.querySelector('#pvStatus')?.textContent"))
        await pg.screenshot(path='/tmp/m5-preview.png')
        await pg.click('#pvText'); await pg.wait_for_timeout(800)
        print('text only shows log:', await pg.evaluate("document.querySelectorAll('#pvLog .l').length"))
        await pg.screenshot(path='/tmp/m5-text.png')
        await pg.click('#pvText'); await pg.wait_for_timeout(5000)
        logs = await pg.evaluate("COLANDER.logs.map(l => l.text)")
        print('editor args:', [l for l in logs if 'fake godot args' in l])
        print('report:', await pg.evaluate("JSON.stringify({r: COLANDER.report && COLANDER.report.result, mode: COLANDER.report && COLANDER.report.mode, files: Object.keys((COLANDER.report && COLANDER.report.files) || {})})"))
        # Record video toggle off -> no video.mp4 in the next bundle
        await pg.click('#recTog'); await pg.wait_for_timeout(300)
        print('record toggle:', await pg.evaluate("COLANDER.opts.capture.video"), await pg.inner_text('#recTog'))
        await pg.evaluate("setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(10000)
        print('report 2 files:', await pg.evaluate("Object.keys((COLANDER.report && COLANDER.report.files) || {}).join(',')"))
        # projects switched off -> clear message
        await pg.evaluate("window.colander.setSettings({projects: false})")
    proc.kill(); subprocess.run(['pkill', '-f', 'el/electro[n]']); subprocess.run(['pkill', '-f', 'games/xgam[e]'])
asyncio.run(main())
