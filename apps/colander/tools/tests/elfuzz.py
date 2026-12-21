# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Milestone 3 checks in the real Electron shell: random input into an X11 test game (tools/tests/xgame.c built as /tmp/games/xgame),
# freeze detection, and continuing a stopped run from the same action. Needs Xvfb on :77 with openbox, and /tmp/el (Linux Electron).
import asyncio, json, os, subprocess, time
from playwright.async_api import async_playwright
HOME = '/tmp/elhome4'
async def main():
    os.makedirs(HOME, exist_ok=True)
    env = dict(os.environ, HOME=HOME, DISPLAY=':77'); env.pop('NODE_OPTIONS', None)
    proc = subprocess.Popen(['/tmp/el/electron', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9336'], env=env, stdout=open('/tmp/el-out4.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True)
    async with async_playwright() as p:
        for _ in range(60):
            try: br = await p.chromium.connect_over_cdp('http://127.0.0.1:9336'); break
            except Exception: await asyncio.sleep(0.5)
        for _ in range(40):
            pages = [x for c in br.contexts for x in c.pages if x.url.startswith('app://')]
            if pages: break
            await asyncio.sleep(0.5)
        pg = pages[0]; await pg.wait_for_timeout(1200)
        for sel in ['#wOk', '#spClose', '#tSkip']:
            if await pg.locator(sel).count(): await pg.click(sel); await pg.wait_for_timeout(400)
        async def run(args='', minutes=None, wait=6, stop=0, cont=None, shot=None):
            if cont is None:
                await pg.evaluate("COLANDER.loadBuild('/tmp/games/xgame')"); await pg.wait_for_timeout(300)
                await pg.evaluate(f"""COLANDER.opts.launch.args = {json.dumps(args)}; COLANDER.opts.seed = '777'; COLANDER.opts.hang.timeout = 4; COLANDER.opts.fuzz.rate = 20; COLANDER.opts.capture.outDir = '/tmp/runs-el'; COLANDER.opts.capture.telemetry = true; COLANDER.opts.capture.telemetryEvery = 1;
                  COLANDER.opts.duration = {json.dumps({'mode': 'untilCrash'} if minutes is None else {'mode': 'fixed', 'minutes': minutes})}""")
            else: await pg.evaluate(f"COLANDER.recoverLastRun({'true' if cont else 'false'})"); await pg.wait_for_timeout(600)
            await pg.evaluate("COLANDER.logs.length = 0; setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(int(wait * 1000))
            if shot: await pg.screenshot(path=shot)
            if stop: await pg.evaluate("COLANDER.stopRun('user')"); await pg.wait_for_timeout(int(stop * 1000))
            await pg.wait_for_timeout(2500)
            rep = await pg.evaluate("JSON.stringify(COLANDER.report && {r: COLANDER.report.result, s: COLANDER.report.summary.slice(0, 50), a: [COLANDER.report.firstAction, COLANDER.report.actions], b: (COLANDER.report.bundle || '').split('/').pop(), f: Object.keys(COLANDER.report.files || {}).join(','), t: COLANDER.report.telemetry})")
            logs = await pg.evaluate("COLANDER.logs.map(l => l.src + ': ' + l.text)")
            return rep, logs
        rep, logs = await run(minutes=0.1, wait=8, shot='/tmp/m3-run.png')
        print('FUZZ', rep, '| game input lines:', len([l for l in logs if l.startswith('out:') and ('key' in l or 'button' in l)]))
        rep, logs = await run('--deadlock 2', wait=9)
        print('FREEZE', rep)
        rep, logs = await run(wait=3, stop=2)
        lr = json.load(open(HOME + '/.config/Colander/ColanderData/lastrun.json')); print('STOPPED', rep, '| lastrun', lr['status'], 'actions', lr['actions'])
        rep, logs = await run(cont=True, wait=3, stop=2)
        print('CONTINUE', rep, [l for l in logs if 'continuing from action' in l][:1])
        await pg.evaluate("COLANDER.useWorkspace('main')"); await pg.wait_for_timeout(300)
        await pg.screenshot(path='/tmp/m4-report.png')
        # quit during a run: the bundle must still be finished
        await pg.evaluate("COLANDER.loadBuild('/tmp/games/xgame')"); await pg.wait_for_timeout(300)
        await pg.evaluate("COLANDER.opts.launch.args = ''; COLANDER.opts.duration = {mode: 'untilCrash'}; setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(4000)
        await pg.evaluate("setTimeout(() => COLANDER.requestClose(), 10)"); await pg.wait_for_timeout(400)
        try: await pg.evaluate("setTimeout(() => document.querySelector('#askModal [data-r=stop]').click(), 10)")
        except Exception: pass
    for _ in range(30):
        if proc.poll() is not None: break
        time.sleep(0.5)
    if True:
        print('QUIT exited:', proc.poll() is not None, '| bundles:', sorted(os.listdir('/tmp/runs-el')))
        last = sorted(os.listdir('/tmp/runs-el'))[-1]; print('   last bundle files:', sorted(os.listdir('/tmp/runs-el/' + last)))
    proc.kill(); subprocess.run(['pkill', '-f', 'el/electro[n]']); subprocess.run(['pkill', '-f', 'games/xgam[e]'])
asyncio.run(main())
