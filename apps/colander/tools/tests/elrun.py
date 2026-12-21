# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Milestone 2 checks in the real Electron shell (Linux Electron 33.4.11 in /tmp/el, Xvfb), with the test games in /tmp/games
# (tools/tests/game.c) and a stand-in "wine" in /tmp/fakebin. Usage: python3 tools/tests/elrun.py [--wine]
import asyncio, json, os, subprocess, sys, time
from playwright.async_api import async_playwright
WINE = '--wine' in sys.argv
HOME = '/tmp/elhome3'
async def main():
    os.makedirs(HOME, exist_ok=True)
    env = dict(os.environ, HOME=HOME); env.pop('NODE_OPTIONS', None)
    if WINE: env['PATH'] = '/tmp/fakebin:' + env['PATH']
    proc = subprocess.Popen(['xvfb-run', '-a', '-s', '-screen 0 1440x900x24', '/tmp/el/electron', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9335'], env=env, stdout=open('/tmp/el-out.log','w'), stderr=subprocess.STDOUT, start_new_session=True)
    time.sleep(5)
    async with async_playwright() as p:
        br = await p.chromium.connect_over_cdp('http://127.0.0.1:9335')
        for _ in range(40):
            pages = [x for c in br.contexts for x in c.pages if x.url.startswith('app://')]
            if pages: break
            await asyncio.sleep(0.5)
        pg = pages[0]
        await pg.wait_for_timeout(900)
        for sel in ['#wOk', '#spClose', '#tSkip']:
            if await pg.locator(sel).count(): await pg.click(sel); await pg.wait_for_timeout(400)
        async def run(path, args='', minutes=None, wait=6, stop=False, mode='auto', shot=None):
            await pg.evaluate(f"COLANDER.loadBuild({json.dumps(path)})"); await pg.wait_for_timeout(300)
            await pg.evaluate(f"""COLANDER.opts.launch.args = {json.dumps(args)}; COLANDER.opts.launch.env = 'LEVEL=boss'; COLANDER.opts.platformMode = {json.dumps(mode)};
              COLANDER.opts.duration = {json.dumps({'mode': 'untilCrash'} if minutes is None else {'mode': 'fixed', 'minutes': minutes})}; COLANDER.logs.length = 0""")
            await pg.evaluate("setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(int(wait * 1000))
            if shot: await pg.screenshot(path=shot)
            if stop: await pg.evaluate("COLANDER.stopRun('user')"); await pg.wait_for_timeout(int(stop * 1000))
            st = await pg.evaluate("JSON.stringify({active: COLANDER.run.active, report: COLANDER.report && {r: COLANDER.report.result, exit: COLANDER.report.exit, s: COLANDER.report.summary}, blocked: COLANDER.blocked && COLANDER.blocked.why})")
            logs = await pg.evaluate("COLANDER.logs.map(l => l.src + ': ' + l.text)")
            return json.loads(st), logs
        if WINE:
            st, logs = await run('/tmp/ew/electron.exe', '--windowed', wait=2.5, stop=1.5, shot='/tmp/m2-wine.png')
            print('WINE', st); print('   ', [l for l in logs if 'wine' in l.lower() or 'Launch' in l][:5])
        else:
            st, logs = await run('/tmp/games/testgame', '--level 3', minutes=0.05, wait=5, shot=None)
            print('TIMEOUT', st); print('   ', [l for l in logs if l.startswith(('out', 'err'))][:3], logs[-1])
            st, logs = await run('/tmp/games/testgame', '--crash', wait=3)
            print('CRASH', st)
            st, logs = await run('/tmp/games/testgame', '--stubborn', wait=1.5, stop=4.5)
            print('STUBBORN', st, [l for l in logs if 'did not close' in l])
            st, logs = await run('/tmp/games/testgame-noexec', '', wait=1.5, stop=1.5)
            print('NOEXEC', st, [l for l in logs if 'chmod' in l])
            st, logs = await run('/tmp/ew/electron.exe', '', wait=1.5)
            print('NOWINE', st, 'dialog:', await pg.evaluate("document.querySelector('#askModal b')?.textContent"))
            await pg.screenshot(path='/tmp/m2-nowine.png'); await pg.keyboard.press('Escape')
            await pg.evaluate("COLANDER.openPrefs()"); await pg.wait_for_timeout(1500); await pg.screenshot(path='/tmp/m2-prefs.png'); await pg.keyboard.press('Escape')
            # quit during a run: the game must not outlive Colander
            await run('/tmp/games/testgame', '', wait=1.5)
            pid = subprocess.run(['pgrep', '-f', '/tmp/games/testgame$'], capture_output=True, text=True).stdout.split()
            print('game pid while running:', pid)
            await pg.evaluate("setTimeout(() => COLANDER.requestClose(), 10)"); await pg.wait_for_timeout(400)
            try: await pg.evaluate("setTimeout(() => document.querySelector('#askModal [data-r=stop]').click(), 10)")
            except Exception: pass
    time.sleep(3)
    if not WINE:
        print('colander exited:', proc.poll() is not None, '| game still alive:', subprocess.run(['pgrep', '-f', '/tmp/games/testgame$'], capture_output=True, text=True).stdout.split())
        print('lastrun:', json.load(open(HOME + '/.config/Colander/ColanderData/lastrun.json'))['status'])
    proc.kill(); subprocess.run(['pkill', '-f', '/tmp/el/electro[n]'])
asyncio.run(main())
