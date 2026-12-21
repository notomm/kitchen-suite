# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# 0.6.2 in the real Electron shell: the Claude Code and Feedback buttons in the top bar, and finding an Unreal Engine that
# is not in the usual places (as when the Epic Games Launcher put it somewhere else): Search my drives, engine folder, drop.
import asyncio, json, os, subprocess, time, shutil
from playwright.async_api import async_playwright
HOME = '/tmp/elhome12'

def fixtures():
    shutil.rmtree(HOME, ignore_errors=True)
    d = HOME + '/.config/Colander/ColanderData'; os.makedirs(d)
    json.dump({'tour_done': True, 'splash': False}, open(d + '/settings.json', 'w')); json.dump({'asked': True}, open(d + '/desktop.json', 'w'))
    ue = HOME + '/Games/Epic/UE_5.3'; os.makedirs(ue + '/Engine/Binaries/Linux'); os.makedirs(ue + '/Engine/Build')
    json.dump({'MajorVersion': 5, 'MinorVersion': 3, 'PatchVersion': 2}, open(ue + '/Engine/Build/Build.version', 'w'))
    e = ue + '/Engine/Binaries/Linux/UnrealEditor'; open(e, 'w').write('#!/bin/sh\necho "fake unreal args: $*"\nexec /tmp/games/xgame\n'); os.chmod(e, 0o755)
    p = '/tmp/proj/bazaar'; shutil.rmtree(p, ignore_errors=True); os.makedirs(p)
    json.dump({'FileVersion': 3, 'EngineAssociation': '5.3', 'Modules': []}, open(p + '/Bazaar.uproject', 'w'))

async def main():
    subprocess.run(['pkill', '-f', 'el/electro[n]']); time.sleep(1); fixtures()
    env = dict(os.environ, HOME=HOME, DISPLAY=':77'); env.pop('NODE_OPTIONS', None)
    proc = subprocess.Popen(['/tmp/el/electron', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9342'], env=env, stdout=open('/tmp/el-out12.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True)
    async with async_playwright() as p:
        for _ in range(60):
            try: br = await p.chromium.connect_over_cdp('http://127.0.0.1:9342'); break
            except Exception: await asyncio.sleep(0.5)
        for _ in range(40):
            pages = [x for c in br.contexts for x in c.pages if x.url.startswith('app://')]
            if pages: break
            await asyncio.sleep(0.5)
        pg = pages[0]; await pg.wait_for_timeout(1500); ev = pg.evaluate
        print('TOPBAR:', await ev("[...document.querySelectorAll('.topbar .ibtn')].map(b => b.textContent.trim() || b.id)"))
        await pg.screenshot(path='/tmp/m62-top.png', clip={'x': 900, 'y': 0, 'width': 700, 'height': 40})
        # Claude Code
        await pg.click('#mcpBtn'); await pg.wait_for_timeout(400)
        print('CLAUDE dialog:', await ev("document.querySelector('#askModal b').textContent"), '| switch:', await ev("document.querySelector('#cMcp').checked"))
        await pg.click('#cMcp'); await pg.wait_for_timeout(800)
        print('   after switching on:', await ev("document.querySelector('#askModal label.ck').textContent.trim().slice(-40)"), '| command shown:', await ev("(document.querySelector('#askModal .cmd')||{}).textContent?.slice(0, 60)"))
        print('   topbar dot:', await ev("!!document.querySelector('#mcpBtn .sdot')"))
        await pg.screenshot(path='/tmp/m62-claude.png')
        await ev("document.querySelector('#askModal [data-x]').click()")
        # Feedback
        await pg.click('#fbBtn'); await pg.wait_for_timeout(800)
        await pg.fill('#fbText', 'Test report'); await ev("console.error('test error from the page')")
        await pg.click('#fbCopy'); await pg.wait_for_timeout(500)
        clip = await ev("navigator.clipboard.readText().catch(e => 'ERR ' + e.message)")
        print('FEEDBACK copied:', clip.split('\n')[:2], '| has system:', 'System:' in clip, '| has error:', 'test error from the page' in clip, '| lines:', len(clip.split('\n')))
        await pg.screenshot(path='/tmp/m62-feedback.png')
        await ev("document.querySelector('#askModal [data-x]').click()")
        # Unreal not in the usual places
        await ev("setTimeout(() => COLANDER.loadBuild('/tmp/proj/bazaar/Bazaar.uproject'))"); await pg.wait_for_timeout(1800)
        print('UNREAL dialog:', await ev("document.querySelector('#askModal b')?.textContent"), '|', await ev("document.querySelector('#psList').textContent.trim().slice(0, 80)"), '| Use disabled:', await ev("document.querySelector('#psUse').disabled"))
        await pg.screenshot(path='/tmp/m62-unreal-none.png')
        await pg.click('#psSearch'); t0 = time.time()
        for _ in range(120):
            await pg.wait_for_timeout(500)
            if not await ev("document.querySelector('#psSearch').disabled"): break
        print('   search took %.1f s ->' % (time.time() - t0), await ev("[...document.querySelectorAll('#psEng option')].map(o => o.textContent.slice(0, 90))"))
        await pg.screenshot(path='/tmp/m62-unreal-found.png')
        r = await ev(f"colander.resolveEditor('unreal', '{HOME}/Games/Epic/UE_5.3')"); r2 = await ev(f"colander.resolveEditor('unreal', '{HOME}/Games/Epic/UE_5.3/Engine/Build/Build.version')")
        print('   folder ->', r.split('/')[-1], '| file inside ->', r2.split('/')[-1], '| not an engine ->', repr(await ev("colander.resolveEditor('unreal', '/tmp')")))
        await pg.click('#psUse'); await pg.wait_for_timeout(1500)
        await ev("COLANDER.opts.capture.outDir = '/tmp/runs-el12'; COLANDER.opts.duration = {mode: 'fixed', minutes: 0.08}; setTimeout(() => COLANDER.startRun())")
        for _ in range(60):
            await pg.wait_for_timeout(500)
            if await ev("!COLANDER.run.active && !COLANDER.queue && !!COLANDER.report"): break
        print('   run:', await ev("JSON.stringify({r: COLANDER.report.result, mode: COLANDER.report.mode})"), '|', await ev("COLANDER.logs.filter(l => /fake unreal/.test(l.text)).map(l => l.text.slice(0, 70))[0]"))
        # the favourite is used straight away next time
        await ev("setTimeout(() => COLANDER.loadBuild('/tmp/proj/bazaar/Bazaar.uproject'))"); await pg.wait_for_timeout(1500)
        print('   second drop asks again:', await ev("!!document.querySelector('#askModal.open #psUse')"))
    proc.kill(); subprocess.run(['pkill', '-f', 'el/electro[n]']); subprocess.run(['pkill', '-f', 'games/xgam[e]'])
asyncio.run(main())
