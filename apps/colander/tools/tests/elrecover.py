# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Needs the Linux Electron 33.4.11 unpacked in /tmp/el with resources/app and resources/colander copied in, and Xvfb.
import asyncio, os, subprocess, time
from playwright.async_api import async_playwright
HOME='/tmp/elhome2'
async def main():
    env = dict(os.environ, HOME=HOME); env.pop('NODE_OPTIONS', None)
    proc = subprocess.Popen(['xvfb-run','-a','-s','-screen 0 1440x900x24','/tmp/el/electron','--no-sandbox','--disable-gpu','--remote-debugging-port=9334'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(5)
    async with async_playwright() as p:
        br = await p.chromium.connect_over_cdp('http://127.0.0.1:9334')
        pg = [pg for c in br.contexts for pg in c.pages if pg.url.startswith('app://')][0]
        await pg.wait_for_timeout(1000)
        print('splash open:', await pg.evaluate("document.querySelector('#splash').classList.contains('open')"), 'recover btn:', await pg.locator('#spRecover').count())
        await pg.screenshot(path='/tmp/el-splash.png')
        await pg.click('#spRecover'); await pg.wait_for_timeout(600)
        print('resume:', await pg.evaluate("JSON.stringify(COLANDER.resume)"), 'build:', await pg.evaluate("COLANDER.build && COLANDER.build.name"), 'label:', await pg.inner_text('#runLbl'), await pg.inner_text('#startBtn'))
        await pg.screenshot(path='/tmp/el-recovered.png')
    proc.kill(); subprocess.run(['pkill','-f','/tmp/el/electron'])
asyncio.run(main())
