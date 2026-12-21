# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Needs the Linux Electron 33.4.11 unpacked in /tmp/el with resources/app and resources/colander copied in, and Xvfb.
# Drives the real Electron shell over the DevTools protocol (Linux Electron 33.4.11 under Xvfb).
import asyncio, json, os, subprocess, time, sys
from playwright.async_api import async_playwright
HOME='/tmp/elhome2'
async def main():
    os.makedirs(HOME, exist_ok=True)
    env = dict(os.environ, HOME=HOME); env.pop('NODE_OPTIONS', None)
    proc = subprocess.Popen(['xvfb-run','-a','-s','-screen 0 1440x900x24','/tmp/el/electron','--no-sandbox','--disable-gpu','--remote-debugging-port=9333','/home/claude/dl'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(5)
    async with async_playwright() as p:
        br = await p.chromium.connect_over_cdp('http://127.0.0.1:9333')
        pg = [pg for c in br.contexts for pg in c.pages if pg.url.startswith('app://')][0]
        await pg.wait_for_timeout(800)
        print('url', pg.url)
        # first run: welcome
        if await pg.locator('#wOk').count(): await pg.click('#wOk'); await pg.wait_for_timeout(500)
        await pg.wait_for_timeout(1200)
        if await pg.locator('#tSkip').count(): await pg.click('#tSkip'); await pg.wait_for_timeout(300)
        # a folder with no programs -> friendly toast; then a real ELF and a Windows exe
        print('toast:', await pg.evaluate("[...document.querySelectorAll('.toast')].map(t=>t.textContent).join(' | ')"))
        await pg.evaluate("COLANDER.loadBuild('/tmp/ew/electron.exe')"); await pg.wait_for_timeout(500)
        print('build:', await pg.evaluate("JSON.stringify({n:COLANDER.build.name, k:COLANDER.build.kindLabel, a:COLANDER.build.arch, native:COLANDER.build.native})"))
        await pg.screenshot(path='/tmp/el-1.png')
        await pg.evaluate("COLANDER.loadBuild('/usr/bin/ls')"); await pg.wait_for_timeout(400)
        print('build2:', await pg.evaluate("COLANDER.build.kindLabel + ' native=' + COLANDER.build.native"))
        await pg.click('#startBtn'); await pg.wait_for_timeout(600)
        print('lastrun.json:', json.load(open(HOME+'/.config/Colander/ColanderData/lastrun.json'))['status'])
        await pg.evaluate("COLANDER.run.active = true; COLANDER.run.startedAt = Date.now() - 5000"); 
        # real window close -> close-request -> our dialog
        await pg.evaluate("setTimeout(() => COLANDER.requestClose(), 10)"); await pg.wait_for_timeout(500)
        cs = pg.context.browser
        await pg.screenshot(path='/tmp/el-2.png')
        print('dialog:', await pg.evaluate("document.querySelector('#askModal b')?.textContent"))
        await pg.click('text=Cancel'); await pg.wait_for_timeout(300)
        print('still open after cancel:', proc.poll() is None)
        await pg.evaluate("COLANDER.requestClose()") if False else None
        await pg.evaluate("setTimeout(() => COLANDER.requestClose(), 10)"); await pg.wait_for_timeout(400)
        print('dialog2:', await pg.evaluate("document.querySelector('#askModal b')?.textContent"), await pg.evaluate("[...document.querySelectorAll('#askModal button')].map(b=>b.textContent)"))
        try: await pg.evaluate("setTimeout(() => document.querySelector('#askModal [data-r=stop]').click(), 10)")
        except Exception as e: print('click err', e)
    time.sleep(3)
    print('exited after Stop & Quit:', proc.poll() is not None)
    lr = json.load(open(HOME+'/.config/Colander/ColanderData/lastrun.json')); print('lastrun after quit:', lr['status'], 'elapsed', lr['elapsed'])
    print('settings keys:', sorted(json.load(open(HOME+'/.config/Colander/ColanderData/settings.json')).keys()))
    print('registry:', open(HOME+'/.config/Kitchen/apps/colander.json').read()[:400])
    proc.kill()
asyncio.run(main())
