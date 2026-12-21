# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Manual screenshots (Playwright + Chrome), from a fresh data folder at 1440x860, saved as JPEG (PNG for small crops).
# Usage: python3 tools/shots.py <chrome executable>   (serves the source folder on a local port; Electron-only shots are made by tools/shots_electron.sh)
import asyncio, sys, os, threading, http.server, functools
from playwright.async_api import async_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'spatula', 'docs', 'img'); os.makedirs(OUT, exist_ok=True)
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_port}/spatula/index.html'
FRESH = "localStorage.clear(); localStorage.setItem('spatula-first','1'); localStorage.setItem('spatula-settings', JSON.stringify({tour_done:true, show_start:false}));"
IMPORT = "async (names) => { const D = window.spatulaDebug; const fs = []; for (const n of names) fs.push({ name: n, bytes: new Uint8Array(await (await fetch('../examples/' + n)).arrayBuffer()) }); await D.importBytes(fs); await new Promise(r => setTimeout(r, 1500)); }"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=sys.argv[1], args=['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 1440, 'height': 860}); await ctx.add_init_script(FRESH if False else "if (!sessionStorage.getItem('init')) { " + FRESH + " sessionStorage.setItem('init','1'); }")
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        async def click(sel):   # a tooltip left by the last hover must not catch the click
            await pg.evaluate("document.querySelector('#tip').style.display = 'none'"); await pg.click(sel, force=True)
        async def shot(name, clip=None, png=False):
            await pg.mouse.move(700, 858); await pg.evaluate("document.querySelectorAll('#toasts > *').forEach(t => t.remove()); document.querySelector('#tip').style.display = 'none'"); await pg.wait_for_timeout(500); path = os.path.join(OUT, name + ('.png' if png else '.jpg'))
            await pg.screenshot(path=path, type='png' if png else 'jpeg', quality=None if png else 85, clip=clip); print('shot', name)
        async def box(sel, pad=0):
            r = await pg.evaluate("(s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }", sel)
            return {'x': max(0, r[0] - pad), 'y': max(0, r[1] - pad), 'width': r[2] + 2 * pad, 'height': r[3] + 2 * pad}
        await pg.goto(URL); await pg.wait_for_timeout(1500)
        # start window
        await pg.evaluate("window.spatulaDebug.A && document.querySelector('#fileBtn') && 0"); await pg.evaluate("import('./js/dialogs.js').then(d => d.startWindow(window.spatulaDebug.A))"); await shot('start-window')
        await pg.keyboard.press('Escape')
        # Layout, 3D: the arm model with its bones
        await pg.evaluate(IMPORT, ['arm.glb']); await pg.evaluate("(async () => { const D = window.spatulaDebug; const o = D.P.doc.objects.find(o => o.name === 'arm'); D.select(o.id, 'Armature/Skeleton3D:Elbow'); D.P.time = 0.6; (await import('./js/core/doc.js')).setTime(0.6); document.querySelectorAll('.trow [data-tw]').forEach(t => t.click()); })()")
        await pg.evaluate("document.querySelectorAll('.trow [data-tw]').forEach(t => t.click())"); await pg.wait_for_timeout(300); await pg.evaluate("document.querySelectorAll('.trow [data-tw]').forEach(t => { if (t.innerHTML.includes('chevron-right')) t.click(); })")
        await shot('layout-3d'); await shot('scene-panel', await box('#dockL'), True)
        await click('#fileBtn'); await shot('file-menu', await box('.menu', 6), True); await pg.keyboard.press('Escape')
        # Animation workspace with a key selected
        await click('[data-wsid=animate]'); await pg.evaluate("(async () => { const D = window.spatulaDebug; const a = D.P.doc.anims.find(a => a.name === D.P.doc.current); D.P.selKeys = [{ track: a.tracks[0].id, t: a.tracks[0].keys[1].t }]; const M = await import('./js/core/doc.js'); M.emit('keysel'); M.emit('keys'); (await import('./js/timeline.js')).zoomToFit(); })()")
        await shot('animation-ws'); await shot('timeline', await box('#dockB'), False)
        await click('#tlAdd'); await shot('add-track', await box('.menu', 6), True); await pg.keyboard.press('Escape')
        await pg.evaluate("window.spatulaDebug.MCP.insert_keys({ type: 'bezier', path: 'arm/Armature/Skeleton3D/ArmMesh:Fat', keys: [{ t: 0, v: 0 }, { t: 1, v: 1, in: [-0.4, 0], out: [0.4, 0] }, { t: 2, v: 0 }] })")
        await click('#tlBez'); await shot('bezier', await box('#dockB'), False); await click('#tlBez')
        # 2D puppet
        await pg.evaluate("window.spatulaDebug.P.dirty = false, window.spatulaDebug.A.newProject('2d')"); await pg.wait_for_timeout(400); await pg.evaluate(IMPORT, ['puppet.ora'])
        await pg.evaluate("(async () => { const D = window.spatulaDebug; await D.MCP.insert_keys({ type: 'value', path: 'puppet/Arm:rotation', keys: [{ t: 0, v: 0 }, { t: 0.5, v: 0.6, e: -2 }, { t: 1, v: 0 }] }); const arm = D.P.doc.objects.find(o => o.name === 'Arm'); D.select(arm.id); (await import('./js/core/doc.js')).setTime(0.5); (await import('./js/timeline.js')).zoomToFit(); })()")
        await click('[data-wsid=layout]'); await shot('view-2d'); await shot('inspector', await box('#dockR'), False)
        # 2D puppet: one picture, two bones, the elbow bent
        await pg.evaluate("window.spatulaDebug.P.dirty = false, window.spatulaDebug.A.newProject('2d')"); await pg.wait_for_timeout(400); await pg.evaluate(IMPORT, ['arm.png'])
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; await D.MCP.bone_add({ path: 'arm', name: 'Upper', head: [0, -115], tail: [0, 0] }); await D.MCP.bone_add({ path: 'arm', name: 'Lower', parent: 'Upper', tail: [0, 125] });
          await D.MCP.set_property({ path: 'arm/Skeleton2D/Upper', property: 'rotation', value: 1.35 }); await D.MCP.set_property({ path: 'arm/Skeleton2D/Upper/Lower', property: 'rotation', value: -1.25 });
          const o = D.P.doc.objects.find(o => o.name === 'arm'); D.select(o.id); const V = await import('./js/viewport.js'); V.VP.mesh = true; V.frameSelected(); V.invalidate(); })()""")
        await pg.wait_for_timeout(500); await shot('rig-2d')
        # 3D rigging: auto-rig markers, weights, retarget, Mixamo
        await pg.evaluate("window.spatulaDebug.P.dirty = false, window.spatulaDebug.A.newProject('3d')"); await pg.wait_for_timeout(400); await pg.evaluate(IMPORT, ['figure.glb'])
        await click('[data-wsid=rigging]'); await pg.wait_for_timeout(300); await click('[data-ar]'); await pg.wait_for_timeout(700); await shot('auto-rig')
        await pg.evaluate("document.querySelector('[data-mkgo]').click()"); await pg.wait_for_timeout(2500)
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; await D.MCP.set_property({ path: 'figure/Armature/Skeleton3D:LeftArm', property: 'rotation_degrees', value: [0, 0, -55] }); await D.MCP.set_property({ path: 'figure/Armature/Skeleton3D:LeftForeArm', property: 'rotation_degrees', value: [0, -60, 0] });
          const o = D.P.doc.objects.find(o => o.name === 'figure'); D.select(o.id, 'Armature/Skeleton3D:LeftArm'); const V = await import('./js/viewport.js'); V.VP.weights = true; V.invalidate(); })()""")
        await pg.wait_for_timeout(600); await shot('rig-weights')
        await pg.evaluate("(async () => { const D = window.spatulaDebug; const V = await import('./js/viewport.js'); V.VP.weights = false; const o = D.P.doc.objects.find(o => o.name === 'figure'); delete o.nodes; D.select(o.id); })()")
        await pg.evaluate(IMPORT, ['Walking.glb']); await pg.evaluate("(async () => { const D = window.spatulaDebug; const o = D.P.doc.objects.find(o => o.name === 'figure'); D.select(o.id); (await import('./js/rigpanel.js')).retargetDialog(o); })()")
        await pg.wait_for_timeout(500); await pg.evaluate("document.querySelector('#bigModal details').open = true"); await shot('retarget')
        await pg.evaluate("document.querySelector('#bigModal [data-x]').click()"); await pg.evaluate("(async () => { const D = window.spatulaDebug; const o = D.P.doc.objects.find(o => o.name === 'figure'); (await import('./js/rigpanel.js')).mixamoDialog(o); })()")
        await pg.wait_for_timeout(400); await shot('mixamo', await box('#bigModal .mini', 4), True); await pg.evaluate("document.querySelector('#bigModal [data-x]').click()")
        # Animation Tree (with the preview running) and the Export dialog
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; const A = D.P.doc.anims.map(a => a.name).filter(n => n !== 'RESET'); const idle = A.find(n => /idle/i.test(n)) || A[0], walk = A.find(n => /walk/i.test(n)) || A[A.length - 1];
          await D.MCP.set_animation_tree({ states: [{ name: 'Idle', animation: idle, x: 40, y: 60 }, { name: 'Locomotion', blend: { parameter: 'speed', min: 0, max: 1, points: [{ animation: idle, position: 0 }, { animation: walk, position: 1 }] }, x: 260, y: 60 }, { name: 'Wave', animation: idle, x: 260, y: 190 }],
            transitions: [{ from: 'Idle', to: 'Locomotion', advance_mode: 'auto', condition: 'moving', xfade_time: 0.3 }, { from: 'Locomotion', to: 'Idle', advance_mode: 'auto', condition: 'stopped', xfade_time: 0.3 }, { from: 'Idle', to: 'Wave' }, { from: 'Wave', to: 'Idle', switch_mode: 'at_end', advance_mode: 'auto' }], parameters: { speed: 0.6 } }); })()""")
        await click('[data-wsid=tree]'); await pg.wait_for_timeout(500); await pg.evaluate("(async () => { const D = window.spatulaDebug; const o = D.P.doc.objects.find(o => o.name === 'figure'); D.select(o.id); (await import('./js/viewport.js')).frameSelected(); })()"); await click('.tree-ed [data-prev]'); await pg.wait_for_timeout(300); await click('.tree-props [data-pv=moving]'); await pg.wait_for_timeout(1800); await shot('animation-tree')
        await click('.tree-ed [data-prev]'); await pg.evaluate("import('./js/exportui.js').then(m => m.exportDialog())"); await pg.wait_for_timeout(500); await shot('export', await box('#bigModal .mini', 4), True); await pg.evaluate("document.querySelector('#bigModal [data-close]').click()")
        # Spat, the mascot, 3D and 2D, waving
        await click('[data-wsid=animate]')
        for dim in ('3d', '2d'):
            await pg.evaluate(f"""(async () => {{ const D = window.spatulaDebug; D.P.dirty = false; await D.A.newProject('{dim}'); await D.MCP.add_mascot({{ dim: '{dim}' }}); }})()"""); await pg.wait_for_timeout(2500)
            await pg.evaluate("""(async () => { const D = window.spatulaDebug; const V = await import('./js/viewport.js'); const o = D.P.doc.objects.find(o => o.type === 'model' || o.type === 'sprite'); D.select(o.id); V.VP.bones = false; V.VP.mesh = false; V.frameSelected(); await D.MCP.set_time({ time: 0.4 }); V.invalidate(); })()""")
            await pg.wait_for_timeout(700); await shot('mascot-' + dim)
        # Facial elements: the 2D swap group and the 3D face plane in the Inspector (expression keys in the timeline), and the swap over time
        await pg.evaluate("(async () => { const D = window.spatulaDebug, V = await import('./js/viewport.js'); const f = D.P.doc.objects.find(o => o.swap); D.select(f.parent); V.frameSelected(); D.select(f.id); V.setTool('select'); await D.MCP.set_time({ time: 0.5 }); })()"); await pg.wait_for_timeout(500)
        for name in ('Spat', 'Face'):    # open the mascot and its face group in the Scene panel
            await pg.evaluate("(n) => { for (const r of document.querySelectorAll('.trow:not(.inner)')) { const t = r.querySelector('[data-tw]'); if (t && !t.classList.contains('none') && r.textContent.trim().startsWith(n)) { t.click(); return; } } }", name); await pg.wait_for_timeout(300)
        await shot('expressions-2d'); await pg.evaluate("import('./js/viewport.js').then(V => V.setTool('move'))")
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; D.P.dirty = false; await D.A.newProject('3d'); D.P.doc.objects.splice(0); await D.MCP.add_mascot({ dim: '3d' }); })()"""); await pg.wait_for_timeout(2500)
        await pg.evaluate("(async () => { const D = window.spatulaDebug; const o = D.P.doc.objects[0]; D.select(o.id, Object.keys(o.faces)[0]); await D.MCP.set_time({ time: 0.5 }); })()"); await pg.wait_for_timeout(700)
        r = await box('#dockR'); r['height'] = min(r['height'], 520); await shot('expressions-3d', r, True)
        b64 = await pg.evaluate("""(async () => { const D = window.spatulaDebug, V = await import('./js/viewport.js'), THREE = await import('./vendor/three.module.js'); const W = 190, H = 260, T3 = [0, 0.5, 1.4], T = T3, out = document.createElement('canvas');
          out.width = W * T.length * 2 + 24; out.height = H; const g = out.getContext('2d'); g.fillStyle = '#e9e4da'; g.fillRect(0, 0, out.width, H);
          const strip = async (dim, x0) => { const a = D.P.doc.anims.find(a => a.name === 'Spat Wave'), T = dim === '3d' ? T3 : [0, 0.7, 2.2]; await V.facesReady(); const b = V.captureBounds({ dim, anim: a, times: T }), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); let cam;
            if (dim === '3d') { cam = new THREE.PerspectiveCamera(30, W / H, 0.01, 100); const d = Math.max(s.y, s.x * H / W) / (2 * Math.tan(15 * Math.PI / 180)) * 1.12; cam.position.set(c.x + d * 0.25, c.y + d * 0.08, c.z + d); cam.lookAt(c); }
            else { const h = Math.max(s.y, s.x * H / W) * 0.56; cam = new THREE.OrthographicCamera(-h * W / H, h * W / H, h, -h, -100, 100); cam.position.set(c.x, c.y, 10); cam.lookAt(c.x, c.y, 0); }
            cam.updateMatrixWorld(); for (const [i, t] of T.entries()) { const px = V.captureFrame({ dim, camera: cam, w: W, h: H, anim: a, t, target: c }); const tc = document.createElement('canvas'); tc.width = W; tc.height = H; tc.getContext('2d').putImageData(new ImageData(px, W, H), 0, 0); g.drawImage(tc, x0 + i * W, 0); } };
          await strip('3d', 0); D.P.dirty = false; await D.A.newProject('2d'); D.P.doc.objects.splice(0); await D.MCP.add_mascot({ dim: '2d' }); await new Promise(r => setTimeout(r, 1500)); await strip('2d', W * T.length + 24);
          const u8 = new Uint8Array(await (await new Promise(r => out.toBlob(r, 'image/png'))).arrayBuffer()); let st = ''; for (let i = 0; i < u8.length; i += 32768) st += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(st); })()""")
        import base64; open(os.path.join(OUT, 'expressions-swap.png'), 'wb').write(base64.b64decode(b64)); print('shot expressions-swap')
        # Export spritesheet: the dialog (3D mascot, 8 directions) and an example sheet
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; D.P.dirty = false; await D.A.newProject('3d'); await D.MCP.add_mascot({ dim: '3d' }); })()"""); await pg.wait_for_timeout(2500)
        await pg.evaluate("""(async () => { const ui = await import('./js/ui.js'); await ui.setSetting('sheet', { frameW: 128, frameH: 128, fps: 12, dirs: 8, filter: 'bilinear', layout: 'grid' }); const U = await import('./js/sheetui.js'); U.spritesheetDialog(); })()"""); await pg.wait_for_timeout(1800)
        await shot('spritesheet', await box('#bigModal .mini', 4), True); await pg.evaluate("document.querySelector('#bigModal [data-x]').click()")
        b64 = await pg.evaluate("""(async () => { const S = await import('./js/spritesheet.js'); const D = window.spatulaDebug; const o = D.P.doc.objects.find(o => o.type === 'model');
          const r = await S.makeSheets({ dim: '3d', only: o.id, anims: ['Spat Wave'], sheet: { frameW: 72, frameH: 72, fps: 6, dirs: 8, filter: 'bilinear', layout: 'grid', bg: '#e9e4da' }, cam: { proj: 'ortho', pitch: 30, yaw: 0, zoom: 1.15 } });
          let s = ''; const u8 = r[0].png; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); })()""")
        open(os.path.join(OUT, 'sheet-8dir.png'), 'wb').write(base64.b64decode(b64)); print('shot sheet-8dir')
        # Kits: two mascots (one with animations) and a Mixamo skeleton; a pack in the library; the Kits panel, the kit export, a spritesheet kit
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; D.P.dirty = false; await D.A.newProject('3d'); D.P.doc.objects.splice(0); D.P.doc.name = 'Kitchen crew'; await D.MCP.add_mascot({ dim: '3d' }); await D.MCP.add_mascot({ dim: '3d', animations: false }); })()"""); await pg.wait_for_timeout(2500)
        await pg.evaluate(IMPORT, ['Walking.glb']); await pg.wait_for_timeout(1500)
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open')); const K = await import('./js/kits.js'); const ch = K.characters(); const A = ch.find(o => o.name === 'Spat'), B = ch.find(o => o.name === 'Spat 3D'), W = ch.find(o => o.name === 'Walking');
          A.name = 'Spat'; B.props.position = [1.2, 0, 0]; B.props.scale = [0.7, 0.7, 0.7]; W.props.position = [-1.4, 0, 0];
          const pack = K.makeAnimPack(A, { name: 'Mascot moves' }); const kp = await import('./js/kitpanel.js'); kp.openKitBytes(pack, 'Mascot moves.sanim'); await new Promise(r => setTimeout(r, 300)); document.querySelector('#askModal [data-x]')?.click();
          const arm = K.makeAnimPack(W, { name: 'Mixamo walk' }); kp.openKitBytes(arm, 'Mixamo walk.sanim'); await new Promise(r => setTimeout(r, 300)); document.querySelector('#askModal [data-x]')?.click();
          D.select(B.id); })()"""); await pg.wait_for_timeout(600)
        await click('[data-wsid=rigging]'); await pg.wait_for_timeout(300); await click('.gtab[data-p=kits]'); await pg.wait_for_timeout(500)
        await shot('kits-panel', await box('.pnl[data-panel=kits]', 2), True)
        await pg.evaluate("""(async () => { const ui = await import('./js/ui.js'); await ui.setSetting('export', { target: 'godot', what: 'kit', withAnims: true }); (await import('./js/exportui.js')).exportDialog(); })()"""); await pg.wait_for_timeout(700)
        await shot('export-kit', await box('#bigModal .mini', 4), True); await pg.evaluate("document.querySelector('#bigModal [data-close]').click()")
        b64 = await pg.evaluate("""(async () => { const D = window.spatulaDebug; const K = await import('./js/kits.js'), U = await import('./js/sheetui.js'); const ch = K.characters().filter(o => o.name.startsWith('Spat'));
          let url = null; const orig = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { url = this.href; };
          await U.exportSheetKit({ dim: '3d', chars: ch.map(o => o.id), anims: ['Spat Wave'], sheet: { frameW: 80, frameH: 80, fps: 6, dirs: 1, filter: 'bilinear', bg: '#e9e4da' }, cam: { proj: 'ortho', pitch: 20, yaw: 0, zoom: 1 }, shared: true, ref: ch[0].id });
          HTMLAnchorElement.prototype.click = orig; const { unzipSync } = await import('./vendor/jsm/libs/fflate.module.js'); const z = unzipSync(new Uint8Array(await (await fetch(url)).arrayBuffer()));
          const pngs = Object.keys(z).filter(k => k.endsWith('.png')).sort(); const imgs = await Promise.all(pngs.map(k => createImageBitmap(new Blob([z[k]]))));
          const c = document.createElement('canvas'); c.width = Math.max(...imgs.map(i => i.width)); c.height = imgs.reduce((h, i) => h + i.height, 0); const x = c.getContext('2d'); let y = 0; for (const i of imgs) { x.drawImage(i, 0, y); y += i.height; }
          const u8 = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer()); let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); })()""")
        open(os.path.join(OUT, 'sheet-kit.png'), 'wb').write(base64.b64decode(b64)); print('shot sheet-kit')
        # Easy Mode and the spritesheet effects stack
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; const ui = await import('./js/ui.js'); D.P.dirty = false; await D.A.newProject('3d'); D.P.doc.objects.splice(0); await D.MCP.add_mascot({ dim: '3d' }); })()"""); await pg.wait_for_timeout(2500)
        await pg.evaluate(IMPORT, ['Walking.glb']); await pg.wait_for_timeout(1500)
        await pg.evaluate("""(async () => { document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open')); const D = window.spatulaDebug; D.select(D.P.doc.objects.find(o => o.name === 'Spat').id); await D.MCP.set_easy_tree({ preset: 'loco', idle: 'Spat Idle', walk: 'Spat Walk', run: 'Spat Run', one_shots: [{ animation: 'Spat Wave', condition: 'wave' }] }); })()""")
        await click('[data-wsid=tree]'); await pg.wait_for_timeout(700); await shot('tree-easy', await box('#treeEd', 0), False)
        # Graph view with a Body-Mask state (walk + wave split at Spine1), previewing: the live parameters with their badges
        await pg.evaluate("""(async () => { const D = window.spatulaDebug, T = D.P.doc.tree, TR = await import('./js/core/tree.js'); const s = TR.addState(T, { type: 'mask', name: 'Walk and wave', mask: { base: 'Spat Walk', overlay: 'Spat Wave', bone: 'Spine1' } }); s.x = 420; s.y = 330; T.params.moving.value = true; T.params.wave.value = true; D.P.doc.view = D.P.doc.view || {}; const ui = await import('./js/ui.js'); await ui.setSetting('tree_view', 'graph'); D.MCP.set_time({ time: 0 }); })()""")
        await click('[data-wsid=layout]'); await pg.wait_for_timeout(300); await click('[data-wsid=tree]'); await pg.wait_for_timeout(600)
        await pg.evaluate("""(async () => { const D = window.spatulaDebug, T = D.P.doc.tree; const s = T.states.find(x => x.type === 'mask'); document.querySelector('[data-prev]').click(); })()"""); await pg.wait_for_timeout(2600)
        await shot('tree-params')
        await click('[data-wsid=layout]'); await pg.evaluate("""(async () => { const F = await import('./js/sheetfx.js'); const ui = await import('./js/ui.js'); const D = window.spatulaDebug; const K = await import('./js/kits.js'); D.select(K.characters().find(o => o.name === 'Spat').id);
          await ui.setSetting('sheet', { frameW: 96, frameH: 96, fps: 8, dirs: 1, filter: 'nearest', pixel: 2, layout: 'grid', effects: [F.newEffect('outline'), F.newEffect('adjust'), F.newEffect('palette'), { ...F.newEffect('dither'), on: false }] });
          (await import('./js/sheetui.js')).spritesheetDialog(); await new Promise(r => setTimeout(r, 1500)); document.querySelector('.fxlist').scrollIntoView({ block: 'start' }); })()"""); await pg.wait_for_timeout(800)
        await shot('sheet-effects', await box('#bigModal .mini', 4), True); await pg.evaluate("document.querySelector('#bigModal [data-x]').click()")
        # 3D viewport: octahedral bones, the orientation gizmo and weight painting on Spat's left forearm
        await pg.evaluate("""(async () => { const D = window.spatulaDebug; D.P.dirty = false; await D.A.newProject('3d'); D.P.doc.objects.splice(0); await D.MCP.add_mascot({ dim: '3d' }); })()"""); await pg.wait_for_timeout(2500)
        await click('[data-wsid=rigging]'); await pg.wait_for_timeout(400)
        await pg.evaluate("""(async () => { document.querySelectorAll('.modal.open').forEach(m => m.classList.remove('open')); const D = window.spatulaDebug, V = await import('./js/viewport.js'); (await import('./js/layout.js')).showPanel('rig'); const o = D.P.doc.objects.find(o => o.type === 'model'); D.select(o.id); V.frameSelected(); V.VP.bones = true; V.VP.boneStyle = 'octa';
          const e = V.entryOf(o), key = [...e.inst.index].find(([k, x]) => x.kind === 'bone' && x.node.name === 'LeftForeArm')[0]; D.select(o.id, key); await new Promise(r => setTimeout(r, 300)); document.querySelector('[data-wp]').click(); await D.MCP.set_time({ time: 0 }); V.invalidate(); })()"""); await pg.wait_for_timeout(900)
        await shot('weight-paint')
        # Manage animations: Spat's clips, two ticked
        await pg.evaluate("(async () => { (await import('./js/animmanage.js')).manageAnimations(); await new Promise(r => setTimeout(r, 300)); const r = document.querySelectorAll('#bigModal [data-i]'); r[2]?.click(); await new Promise(r => setTimeout(r, 100)); document.querySelectorAll('#bigModal [data-i]')[3]?.click(); })()"); await pg.wait_for_timeout(500)
        await shot('manage-animations', await box('#bigModal .mini', 4), True); await pg.evaluate("document.querySelector('#bigModal [data-x]').click()")
        # Customize Theme
        await click('[data-ws=theme]'); await shot('theme')
        print('errors:', errs[:5]); await b.close()
asyncio.run(main())
