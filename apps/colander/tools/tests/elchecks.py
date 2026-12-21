# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# 0.6 checks in the real Electron shell: Run All (every check queued, one Run Bundle each), Asset / Log Audit finding problems,
# Pause / Resume keeping time and the action stream, deleting run files, engine favourite + version warnings, MCP critique.
# Needs Xvfb :77 + openbox, /tmp/el (Linux Electron with app + colander in resources), /tmp/games/{xgame,testgame}.
import asyncio, json, os, subprocess, time, shutil, urllib.request
from playwright.async_api import async_playwright
HOME = '/tmp/elhome11'; RUNS = '/tmp/runs-el11'

def fixtures():
    shutil.rmtree(HOME, ignore_errors=True); shutil.rmtree(RUNS, ignore_errors=True)
    d = HOME + '/.config/Colander/ColanderData'; os.makedirs(d); os.makedirs(HOME + '/Downloads')
    json.dump({'tour_done': True, 'splash': False}, open(d + '/settings.json', 'w')); json.dump({'asked': True}, open(d + '/desktop.json', 'w'))
    g = HOME + '/Downloads/Godot_v4.2.2-stable_linux.x86_64'
    open(g, 'w').write('#!/bin/sh\nif [ "$1" = "--version" ]; then echo 4.2.2.stable.official.15073afe3; exit 0; fi\necho "fake godot args: $*"\nexec /tmp/games/xgame\n'); os.chmod(g, 0o755)
    for name, ver in (('godot42', '4.2'), ('godot43', '4.3'), ('godot41', '4.1')):
        p = f'/tmp/proj/{name}'; os.makedirs(p, exist_ok=True)
        open(p + '/project.godot', 'w').write(f'config_version=5\n[application]\nconfig/name="{name}"\nrun/main_scene="res://main.tscn"\nconfig/features=PackedStringArray("{ver}", "Forward Plus")\n')

def mcp(url, token, method, params=None, i=1):
    req = urllib.request.Request(url, data=json.dumps({'jsonrpc': '2.0', 'id': i, 'method': method, 'params': params or {}}).encode(), headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(req, timeout=30).read() or b'null')

async def main():
    subprocess.run(['pkill', '-f', 'el/electro[n]']); time.sleep(1)
    fixtures()
    env = dict(os.environ, HOME=HOME, DISPLAY=':77'); env.pop('NODE_OPTIONS', None)
    proc = subprocess.Popen(['/tmp/el/electron', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9341'], env=env, stdout=open('/tmp/el-out11.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True)
    async with async_playwright() as p:
        for _ in range(60):
            try: br = await p.chromium.connect_over_cdp('http://127.0.0.1:9341'); break
            except Exception: await asyncio.sleep(0.5)
        for _ in range(40):
            pages = [x for c in br.contexts for x in c.pages if x.url.startswith('app://')]
            if pages: break
            await asyncio.sleep(0.5)
        pg = pages[0]; await pg.wait_for_timeout(1500)
        ev = pg.evaluate
        async def wait_idle(limit=400):
            for _ in range(limit):
                if not await ev("COLANDER.run.active || !!COLANDER.queue"): return
                await pg.wait_for_timeout(500)
        # ---- 1. Run All: every check, one after another
        await ev("COLANDER.loadBuild('/tmp/games/xgame')"); await pg.wait_for_timeout(300)
        await ev(f"""COLANDER.opts.capture.outDir = '{RUNS}'; COLANDER.opts.fuzz.rate = 10; COLANDER.opts.seed = '42'; COLANDER.opts.duration = {{mode: 'fixed', minutes: 0.25}};
          COLANDER.opts.checkCfg = {{smokeSec: 5, auditSec: 10, soakMin: 1, leakMin: 1, leakMbPerMin: 10}}; Object.keys(COLANDER.opts.checks).forEach(k => COLANDER.opts.checks[k] = true);""")
        await ev("COLANDER.useWorkspace('main')"); t0 = time.time()
        await ev("setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(2500)
        await pg.screenshot(path='/tmp/m6-queue.png')
        await wait_idle()
        res = await ev("COLANDER.lastQueue && COLANDER.lastQueue.results.map(r => [r.check, r.result, (r.bundle || '').split('/').pop(), r.findings.length])")
        print('RUN ALL (%.0f s):' % (time.time() - t0)); [print('   ', r) for r in res or []]
        print('   bundles:', sorted(os.listdir(RUNS)))
        await ev("COLANDER.useWorkspace('main')"); await pg.wait_for_timeout(300)
        await pg.screenshot(path='/tmp/m6-report.png')
        # ---- 2. Asset / Log Audit on a game that prints a missing texture
        await ev("COLANDER.loadBuild('/tmp/games/testgame')"); await pg.wait_for_timeout(300)
        await ev("Object.keys(COLANDER.opts.checks).forEach(k => COLANDER.opts.checks[k] = k === 'audit'); setTimeout(() => COLANDER.startRun())"); await wait_idle()
        print('AUDIT:', await ev("JSON.stringify({r: COLANDER.report.result, s: COLANDER.report.summary, f: COLANDER.report.findings.slice(0, 2)})"))
        # ---- 3. Pause / Resume
        await ev("COLANDER.loadBuild('/tmp/games/xgame')"); await pg.wait_for_timeout(300)
        await ev("Object.keys(COLANDER.opts.checks).forEach(k => COLANDER.opts.checks[k] = k === 'monkey'); COLANDER.opts.duration = {mode: 'untilCrash'}; setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(4000)
        await ev("COLANDER.pauseRun(true)"); await pg.wait_for_timeout(800)
        a1 = await ev("[COLANDER.run.actions, document.querySelector('#runTimer').textContent, document.querySelector('#runLbl').textContent]"); await pg.wait_for_timeout(2500)
        a2 = await ev("[COLANDER.run.actions, document.querySelector('#runTimer').textContent]")
        await pg.screenshot(path='/tmp/m6-paused.png')
        await ev("COLANDER.pauseRun(false)"); await pg.wait_for_timeout(2500)
        a3 = await ev("COLANDER.run.actions")
        print('PAUSE: paused', a1, '-> 2.5 s later', a2, '| resumed ->', a3)
        await ev("COLANDER.stopRun('user')"); await wait_idle()
        print('   pausedMs in report:', await ev("COLANDER.report.pausedMs"), '| summary.txt has pause:', 'Paused for' in open(await ev("COLANDER.report.bundle") + '/summary.txt').read())
        # ---- 4. delete the video (Trash, or permanent when no Trash), then a whole bundle
        dirp = await ev("COLANDER.report.bundle")
        await ev("setTimeout(() => COLANDER.deleteAssets(COLANDER.report.bundle, 'video', (r) => { COLANDER.report.files = r.files || {}; }))"); await pg.wait_for_timeout(600)
        print('DELETE dialog:', await ev("document.querySelector('#askModal.open b')?.textContent"))
        await ev("document.querySelector('#askModal [data-r=trash]').click()"); await pg.wait_for_timeout(1200)
        if await ev("!!document.querySelector('#askModal.open [data-r=perm]')"): print('   no Trash here: asked for permanent delete'); await ev("document.querySelector('#askModal [data-r=perm]').click()"); await pg.wait_for_timeout(800)
        print('   video left:', os.path.exists(dirp + '/video.mp4'), '| summary deleted note:', json.load(open(dirp + '/summary.json')).get('deleted'))
        n0 = len(os.listdir(RUNS))
        await ev("setTimeout(() => COLANDER.deleteAssets(COLANDER.report.bundle, 'all'))"); await pg.wait_for_timeout(500)
        await ev("document.querySelector('#askModal [data-r=trash]').click()"); await pg.wait_for_timeout(1200)
        if await ev("!!document.querySelector('#askModal.open [data-r=perm]')"): await ev("document.querySelector('#askModal [data-r=perm]').click()"); await pg.wait_for_timeout(800)
        print('   whole bundle gone:', not os.path.exists(dirp), n0, '->', len(os.listdir(RUNS)))
        refuse = await ev("colander.bundleDelete('/tmp', 'all', true)")
        print('   refuses a non-bundle folder:', refuse)
        # ---- 5. engines: favourite, newer project blocked, older project warned, missing favourite asks again
        await ev("setTimeout(() => COLANDER.loadBuild('/tmp/proj/godot42'))"); await pg.wait_for_timeout(1800)
        print('ENGINE dialog:', await ev("document.querySelector('#askModal b')?.textContent"), await ev("[...document.querySelectorAll('#psEng option')].map(o => o.textContent.slice(0, 60))"))
        await pg.click('#psUse'); await pg.wait_for_timeout(1200)
        print('   favourite:', await ev("SET_ENG = JSON.stringify(Object.values(COLANDER.engineVer || {})[0]?.compare)") if False else await ev("JSON.stringify(Object.values(COLANDER.engineVer || {}).map(v => v.compare.level))"))
        await ev("COLANDER.loadBuild('/tmp/proj/godot43')"); await pg.wait_for_timeout(1500)
        print('   4.3 project with Godot 4.2:', await ev("[...document.querySelectorAll('#dock-right .callout.err')].map(e => e.textContent.trim().slice(0, 110))"), '| start disabled:', await ev("document.querySelector('#startBtn').disabled"))
        await pg.screenshot(path='/tmp/m6-version.png')
        await ev("COLANDER.loadBuild('/tmp/proj/godot41')"); await pg.wait_for_timeout(1500)
        print('   4.1 project:', await ev("[...document.querySelectorAll('#dock-right .callout')].map(e => e.textContent.trim().slice(0, 90)).filter(t => /4\\.1/.test(t))"))
        await ev("COLANDER.opts.checks.monkey = true; COLANDER.opts.duration = {mode: 'fixed', minutes: 0.05}; setTimeout(() => COLANDER.startRun())"); await pg.wait_for_timeout(2500)
        print('   start -> question:', await ev("document.querySelector('#askModal.open b')?.textContent"))
        await ev("document.querySelector('#askModal [data-r=cancel]')?.click()"); await pg.wait_for_timeout(300)
        os.rename(HOME + '/Downloads/Godot_v4.2.2-stable_linux.x86_64', HOME + '/Godot-moved')
        await ev("COLANDER.scanEngines(true)"); await pg.wait_for_timeout(800)
        await ev("setTimeout(() => COLANDER.loadBuild('/tmp/proj/godot42'))"); await pg.wait_for_timeout(1500)
        print('   favourite deleted -> dialog:', await ev("[...document.querySelectorAll('#askModal .callout')].map(e => e.textContent.trim().slice(0, 80))"))
        await ev("document.querySelector('#askModal [data-x]')?.click()"); await pg.wait_for_timeout(300)
        # ---- 6. Claude over MCP: switch on, list runs, frames, submit a critique -> Report
        st = await ev("colander.mcpEnable(true)")
        tok = json.load(open(HOME + '/.config/Colander/ColanderData/mcp.json'))['token']
        print('MCP:', st['listening'], st['url'])
        init = mcp(st['url'], tok, 'initialize', {'protocolVersion': '2025-03-26'})
        tools = [t['name'] for t in mcp(st['url'], tok, 'tools/list')['result']['tools']]
        runs = json.loads(mcp(st['url'], tok, 'tools/call', {'name': 'list_runs', 'arguments': {'limit': 20}})['result']['content'][0]['text'])
        print('   init:', init['result']['serverInfo'], '| tools:', tools, '| runs:', len(runs))
        try: urllib.request.urlopen(urllib.request.Request(st['url'], data=b'{}', headers={'Authorization': 'Bearer nope'})); print('   bad token accepted!')
        except urllib.error.HTTPError as e: print('   bad token ->', e.code)
        mon = next(r['run'] for r in runs if r['check'] == 'Monkey test')
        fr = mcp(st['url'], tok, 'tools/call', {'name': 'get_run_frames', 'arguments': {'run': mon, 'count': 3}})['result']['content']
        print('   frames:', [c['type'] + (':' + c.get('mimeType', '') if c['type'] == 'image' else '') for c in fr])
        esc = mcp(st['url'], tok, 'tools/call', {'name': 'get_run', 'arguments': {'run': '../../etc'}})['result']
        print('   path escape refused:', esc.get('isError'), esc['content'][0]['text'][:60])
        print('   ai ready in page:', await ev("COLANDER.ai && COLANDER.ai.ready"))
        sub = mcp(st['url'], tok, 'tools/call', {'name': 'submit_critique', 'arguments': {'run': mon, 'summary': 'A test critique.', 'scores': {'onboarding': {'score': 6, 'confidence': 'low', 'notes': 'Only random input.'}, 'fun_pacing': {'score': 15}}, 'bugs': [{'title': 'Window flickers', 'evidence': 'frame 2', 'severity': 'low'}], 'ideas': [{'title': 'Add a pause menu', 'why': 'Esc did nothing'}]}})
        await pg.wait_for_timeout(800)
        c = json.load(open(RUNS + '/' + mon + '/ai-critique.json'))
        print('   critique saved:', c['format'], c['scores']['fun_pacing'], '| disclaimer:', c['disclaimer'][:40], '| page told:', await ev("COLANDER.logs.some(l => /AI critique saved/.test(l.text))"))
        await ev(f"setTimeout(() => colander.readCritique({json.dumps(RUNS + '/' + mon)}).then(c => {{ COLANDER.report.critique = c; COLANDER.report.bundle = {json.dumps(RUNS + '/' + mon)}; }}))"); await pg.wait_for_timeout(500)
        await ev("COLANDER.useWorkspace('main')"); await pg.wait_for_timeout(200)
        await ev("document.querySelector('[data-ptab=report]')?.click()"); await pg.wait_for_timeout(400)
        print('   critique in Report:', await ev("!!document.querySelector('.critique .callout.ai')"))
        await ev("COLANDER.useWorkspace('main')"); await pg.wait_for_timeout(300); await pg.screenshot(path='/tmp/m6-critique.png')
    proc.kill(); subprocess.run(['pkill', '-f', 'el/electro[n]']); subprocess.run(['pkill', '-f', 'games/xgam[e]']); subprocess.run(['pkill', '-f', 'games/testgam[e]'])
asyncio.run(main())
