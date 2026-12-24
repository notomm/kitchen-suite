#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Takes the manual's screenshots automatically (guide §8): a fresh browser
profile (so a fresh data folder), 1440x860, JPEG for whole windows and PNG for
small crops of menus. Retake them whenever the UI changes.

Usage: python3 tools/shots.py [chrome executable]
Serves diffuser/ on a local port, drives the page with Playwright, writes
diffuser/docs/img/*.jpg|png. Needs: pip install playwright (and a Chrome)."""
import os, sys, threading, http.server, socketserver, functools, base64, gzip, json, io
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.path.join(ROOT, 'diffuser')
OUT = os.path.join(PAGE, 'docs', 'img')
CHROME = sys.argv[1] if len(sys.argv) > 1 else '/usr/bin/google-chrome'
os.makedirs(OUT, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=PAGE))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{port}/index.html?nostart'

def demo_wsk():
    """A small Whisk kit made on the fly (a house piece and a lamp), to show the import."""
    from PIL import Image
    im = Image.new('RGBA', (32, 32)); px = im.load()
    for y in range(32):
        for x in range(32):
            mortar = (y % 8 == 7) or ((x + (8 if (y // 8) % 2 else 0)) % 16 == 15)
            px[x, y] = (96, 70, 64, 255) if mortar else (176, 102, 78, 255) if (x * 7 + y * 3) % 5 else (160, 92, 70, 255)
    b = io.BytesIO(); im.save(b, 'PNG'); url = 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()
    col = {'name': 'Demo kit', 'textures': [{'id': 'brick', 'name': 'brick', 'png': url, 'tile': 2}],
           'pieces': [{'id': 'house', 'name': 'house', 'parts': [{'shape': 'box', 'p': {'w': 3, 'h': 2.4, 'd': 3}, 'mat': {'tex': 'brick'}}, {'shape': 'gable', 'p': {'w': 3.4, 'h': 1.3, 'd': 3.4}, 'pos': [0, 2.4, 0]}]},
                      {'id': 'lamp', 'name': 'lamp_post', 'parts': [{'shape': 'cyl', 'p': {'r': 0.07, 'h': 2.6, 'sides': 8}}, {'shape': 'sphere', 'p': {'r': 0.22}, 'pos': [0, 2.5, 0]}]}]}
    return base64.b64encode(gzip.compress(json.dumps({'format': 'whisk', 'version': 1, 'app': 'Whisk', 'collection': col}).encode())).decode()

DEMO = """async (wsk) => {
  const d = window.__diffuser; const { P } = d;
  await d.F.newProject('empty', { skipGuard: true });
  const doc = await import('./js/doc.js'); const A = await import('./js/anim.js'); const pl = await import('./js/player.js');
  const add = (t, o) => doc.addNode(t, o);
  add('DirectionalLight3D', { name: 'Sun', pos: [3, 6, 4], rot: [-48, 40, 0], props: { color: '#fff1e0', energy: 1.1, shadow: true } });
  add('Camera3D', { name: 'ShotCamera', pos: [5.5, 3, 6.5], rot: [-16, 40, 0] });
  const g = add('MeshInstance3D', { name: 'Ground', opts: { mesh: 'PlaneMesh' } }); g.props.mesh.size = [14, 14]; g.props.material.albedo = '#4a4550'; g.props.material.roughness = 0.9;
  const fx = add('Node3D', { name: 'Sparks', pos: [0, 0, 0] });
  const cols = ['#ff7ad9', '#8a7dff', '#5ee0ff'];
  const orbs = cols.map((c, i) => { const o = add('MeshInstance3D', { name: 'Spark' + (i + 1), parent: fx.id, pos: [Math.cos(i * 2.1) * 1.6, 1.2 + i * 0.35, Math.sin(i * 2.1) * 1.6], opts: { mesh: 'SphereMesh' } }); o.scl = [0.35, 0.35, 0.35]; Object.assign(o.props.material, { albedo: c, emission: c, emission_energy: 2.2, roughness: 0.3 }); return o; });
  const core = add('MeshInstance3D', { name: 'Core', parent: fx.id, pos: [0, 1.5, 0], opts: { mesh: 'TorusMesh' } }); core.scl = [0.7, 0.7, 0.7]; Object.assign(core.props.material, { albedo: '#b257bc', metallic: 0.6, roughness: 0.25, emission: '#3a0f40', emission_energy: 1 });
  const a = A.newAnimation('idle'); a.length = 2; a.loop = 'linear'; P.doc.player.autoplay = a.id;
  const r = A.addTrack(a, fx.id, 'rotation_3d'); A.setKey(r, 0, A.eulerDegToQuat([0, 0, 0])); A.setKey(r, 1, A.eulerDegToQuat([0, 180, 0])); A.setKey(r, 2, A.eulerDegToQuat([0, 359.9, 0]));
  const cp = A.addTrack(a, core.id, 'position_3d'); A.setKey(cp, 0, [0, 1.5, 0], { e: -2 }); A.setKey(cp, 1, [0, 2.1, 0], { e: -2 }); A.setKey(cp, 2, [0, 1.5, 0]);
  const ce = A.addTrack(a, core.id, 'value', 'material:emission_energy'); A.setKey(ce, 0, 1); A.setKey(ce, 0.5, 4, { e: 0.5 }); A.setKey(ce, 2, 1);
  const s1 = A.addTrack(a, orbs[0].id, 'scale_3d'); A.setKey(s1, 0, [0.35, 0.35, 0.35], { e: -2 }); A.setKey(s1, 1, [0.55, 0.55, 0.55], { e: -2 }); A.setKey(s1, 2, [0.35, 0.35, 0.35]);
  const bz = A.addTrack(a, orbs[1].id, 'bezier', 'position:y'); Object.assign(A.setKey(bz, 0, 1.55), { in: [-0.3, 0], out: [0.35, 0.6] }); Object.assign(A.setKey(bz, 1, 2.3), { in: [-0.3, 0], out: [0.3, 0] }); Object.assign(A.setKey(bz, 2, 1.55), { in: [-0.35, 0.6], out: [0.3, 0] });
  P.doc.name = 'sparks_demo';
  d.bus.emit('doc'); pl.setAnim(a.id); pl.setTime(0.6);
  const s = atob(wsk); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  window.__wskBytes = u;
  return true;
}"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 860}, device_scale_factor=1)
    pg = ctx.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(1500)
    shot = lambda name, **kw: (pg.mouse.move(700, 852), pg.wait_for_timeout(kw.pop('wait', 400)), pg.evaluate("document.getElementById('tooltip').classList.remove('show'); document.getElementById('tooltip').style.opacity='0'"), pg.screenshot(path=os.path.join(OUT, name), type='jpeg' if name.endswith('.jpg') else 'png', quality=88 if name.endswith('.jpg') else None, **kw))
    def clip(name, sel, pad=6):
        bb = pg.locator(sel).last.bounding_box(); pg.wait_for_timeout(250)
        pg.screenshot(path=os.path.join(OUT, name), clip={'x': max(0, bb['x'] - pad), 'y': max(0, bb['y'] - pad), 'width': bb['width'] + pad * 2, 'height': bb['height'] + pad * 2})
    # Inflatables: a text that fills its box
    pg.evaluate("""async () => { const d = window.__diffuser, D = await import('./js/doc.js'), V = await import('./js/viewport.js'), I = await import('./js/inflate.js'); await I.setInflatables(true); await d.F.newProject('empty', { skipGuard: true });
      const n = D.addNode('MeshInstance3D', { name: 'Text', opts: { mesh: 'TextMesh' }, pos: [0, 0.8, 0] }); Object.assign(n.props.mesh, { text: 'FULL\\nOF AIR', depth: 0.12, bevel: 0 }); Object.assign(n.props.material, { albedo: '#ff8fb8', roughness: 0.2, clearcoat: 1 }); n.props.inflate = { enabled: true, box: true, stretch: 0.2, wrinkles: 0.5, detail: 56 };
      D.addNode('DirectionalLight3D', { name: 'Sun', rot: [-45, -30, 0], pos: [0, 3, 0] }); Object.assign(D.P.doc.world, { background: 'hdri', exposure: 0.22, glow: false, hdri: { key: 'lib:studio', energy: 1 } }); D.markDirty(); await V.settleShapes(); d.VP.select([n.id]); V.setViewState({ pos: [0.7, 1.1, 2.6], target: [0, 0.8, 0], ortho: false, shading: 'material' }); }"""); pg.wait_for_timeout(2500)
    pg.evaluate("document.querySelector('[data-doc=inflatables]').scrollIntoView()"); shot('inflate-box.jpg'); pg.evaluate("import('./js/inflate.js').then(I => I.setInflatables(false))"); pg.evaluate("window.__diffuser.P.dirty=false"); pg.goto(URL); pg.wait_for_timeout(1500)
    # start window
    pg.evaluate('() => { window.__diffuser.showStart(); }'); shot('start.jpg', wait=600)
    pg.keyboard.press('Escape')
    # demo scene
    pg.evaluate(DEMO, demo_wsk()); pg.wait_for_timeout(500)
    pg.evaluate("window.__diffuser.VP.setViewState({pos:[6.8,4.2,8.2],target:[0,1.1,0],ortho:false,shading:'material'})")
    core = pg.evaluate("Object.values(window.__diffuser.P.doc.scene.nodes).find(n=>n.name==='Core').id")
    pg.evaluate(f"window.__diffuser.VP.select(['{core}'])")
    pg.evaluate("window.__diffuser.P.dirty=false")
    shot('layout.jpg', wait=900)
    # import a Whisk kit: the dialog, then the result
    pg.evaluate("() => { window.__p = window.__diffuser.F.importFiles([{path:'demo_kit.wsk',name:'demo_kit.wsk',data:window.__wskBytes}]); }"); pg.wait_for_timeout(500)
    shot('import-wsk.jpg')
    pg.locator('.mini button.primary:has-text("Import")').click(); pg.wait_for_timeout(1200)
    pg.evaluate("""(()=>{const d=window.__diffuser;const ns=Object.values(d.P.doc.scene.nodes);const h=ns.find(n=>n.name==='house');const l=ns.find(n=>n.name==='lamp_post');h.pos=[-4.2,0,-2.6];h.rot=[0,25,0];l.pos=[2.6,0,-2.2];d.bus.emit('doc');d.VP.select([h.id]);})()""")
    pg.evaluate("window.__diffuser.VP.setViewState({pos:[7.5,5,9.5],target:[-0.5,1.1,-1],ortho:false,shading:'material'})")
    pg.locator('.dock-tab[data-tab=assets]').click()
    shot('assets.jpg', wait=900)
    pg.locator('.dock-tab[data-tab=scene]').click()
    # menus (PNG crops)
    pg.locator('#mb-file').click(); clip('menu-file.png', '.menu'); pg.keyboard.press('Escape')
    vp = pg.locator('.viewport > canvas').bounding_box()
    pg.mouse.move(vp['x'] + 200, vp['y'] + 160); pg.keyboard.press('Shift+A'); pg.wait_for_timeout(200)
    pg.locator('.menu .mi:has-text("Mesh")').hover(); pg.wait_for_timeout(250)
    bbs = [pg.locator('.menu').nth(i).bounding_box() for i in range(2)]
    x0 = min(bb['x'] for bb in bbs) - 6; y0 = min(bb['y'] for bb in bbs) - 6; x1 = max(bb['x'] + bb['width'] for bb in bbs) + 6; y1 = max(bb['y'] + bb['height'] for bb in bbs) + 6
    pg.screenshot(path=os.path.join(OUT, 'menu-add.png'), clip={'x': x0, 'y': y0, 'width': x1 - x0, 'height': y1 - y0}); pg.keyboard.press('Escape')
    # viewport gizmo views
    pg.evaluate("window.__diffuser.VP.setShading('solid')"); shot('shading-solid.jpg', clip={'x': vp['x'], 'y': vp['y'] - 30, 'width': vp['width'], 'height': vp['height'] + 30})
    pg.evaluate("window.__diffuser.VP.setShading('material')")
    # animation workspace
    pg.evaluate("window.__diffuser.switchWorkspace('animation')"); pg.wait_for_timeout(500)
    pg.evaluate(f"window.__diffuser.VP.select(['{core}'])")
    pg.evaluate("window.__diffuser.VP.setViewState({pos:[5.2,3.3,6.4],target:[0,1.3,0],ortho:false,shading:'material'})")
    pg.locator('[data-a=fit]').click()
    shot('animation.jpg', wait=900)
    # select a key -> key inspector
    pg.evaluate("""(()=>{const d=window.__diffuser;const a=d.P.doc.animations[0];const t=a.tracks.find(t=>t.prop==='material:emission_energy');d.S.keySel=[{track:t.id,index:1}];d.S.trackSel=t.id;d.bus.emit('keysel');})()""")
    clip('key-inspector.png', '[data-panel=inspector] .pane-scroll', 0)
    # easing menu on a key
    cv = pg.locator('.tl-canvas-wrap canvas').bounding_box()
    pg.mouse.click(cv['x'] + cv['width'] * 0.6, cv['y'] + 300, button='right'); pg.wait_for_timeout(200)
    pg.locator('.menu .mi:has-text("Easing")').hover(); pg.wait_for_timeout(250)
    bbs = [pg.locator('.menu').nth(i).bounding_box() for i in range(2)]
    x0 = min(bb['x'] for bb in bbs) - 6; y0 = min(bb['y'] for bb in bbs) - 6; x1 = max(bb['x'] + bb['width'] for bb in bbs) + 6; y1 = max(bb['y'] + bb['height'] for bb in bbs) + 6
    pg.screenshot(path=os.path.join(OUT, 'menu-easing.png'), clip={'x': x0, 'y': y0, 'width': x1 - x0, 'height': y1 - y0}); pg.keyboard.press('Escape')
    # bezier editor (advanced view)
    pg.evaluate("window.__diffuser.SET.advanced=true;document.body.classList.add('advanced');window.__diffuser.bus.emit('settings','advanced')")
    pg.evaluate("""(()=>{const d=window.__diffuser;const a=d.P.doc.animations[0];const t=a.tracks.find(t=>t.type==='bezier');d.S.keySel=[{track:t.id,index:1}];d.S.trackSel=t.id;d.bus.emit('keysel');d.bus.emit('doc');})()""")
    pg.locator('[data-a=bez]').click(); shot('bezier.jpg', wait=500)
    pg.locator('[data-a=bez]').click()
    pg.evaluate("window.__diffuser.SET.advanced=false;document.body.classList.remove('advanced');window.__diffuser.bus.emit('settings','advanced')")
    pg.evaluate("window.__diffuser.S.keySel=[];window.__diffuser.bus.emit('keysel')")
    # theme
    pg.evaluate("window.__diffuser.switchWorkspace('theme')"); shot('theme.jpg', wait=600)
    pg.evaluate("window.__diffuser.switchWorkspace('layout')"); pg.wait_for_timeout(300)
    # preferences and the conversion warning
    pg.evaluate("() => { window.__diffuser.showPrefs('animation'); }"); shot('prefs.jpg'); pg.keyboard.press('Escape')
    pg.evaluate("import('./js/files.js').then(f=>{window.__cw=f.conversionWarning('Convert \"castle.blend\" with Blender?', ['Modifiers and Geometry Nodes are applied: you get the final mesh, not the node tree.','Materials keep base colour, metal, roughness, normal and emission maps. Procedural shader nodes become plain colours.','Particles, simulations, volumes, Grease Pencil and drivers are not brought in yet.','Object and armature animations come in as baked clips inside the model.'])})")
    pg.wait_for_timeout(300); clip('convert-warning.png', '.mini'); pg.keyboard.press('Escape')
    # tour step
    pg.evaluate('window.__diffuser.startTour()'); pg.keyboard.press('Enter'); pg.keyboard.press('Enter'); pg.keyboard.press('Enter'); shot('tour.jpg', wait=500); pg.keyboard.press('Escape')
    # effects: the campfire template, its graph, then Houdini style
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("import('./js/files.js').then(f=>f.newProject('vfx',{skipGuard:true})).then(()=>window.__diffuser.switchWorkspace('effects'))"); pg.wait_for_timeout(1200)
    pg.evaluate("window.__diffuser.VP.setViewState({pos:[2.6,1.9,3.4],target:[0,0.8,0],ortho:false,shading:'material'})")
    pg.evaluate("window.__diffuser.SET.nodeStyle='diffuser'; window.__diffuser.bus.emit('settings','nodeStyle')"); pg.wait_for_timeout(300)
    pg.locator('[data-st=diffuser]').click(); pg.wait_for_timeout(400)
    shot('effects.jpg', wait=1500)
    sp = pg.locator('.splitter.h[data-split=bottom]').bounding_box(); pg.mouse.move(sp['x'] + 300, sp['y'] + 2); pg.mouse.down(); pg.mouse.move(sp['x'] + 300, sp['y'] - 260, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
    pg.locator('[data-st=houdini]').click(); pg.wait_for_timeout(500)
    pg.locator('.nn').nth(2).click(); pg.wait_for_timeout(300)
    pg.mouse.move(700, 852); pg.evaluate("document.getElementById('tooltip').style.opacity='0'"); clip('nodes-houdini.jpg', '.ne', 0); pg.evaluate("document.getElementById('tooltip').style.opacity=''")
    pg.locator('[data-st=diffuser]').click()
    # rendering: the render template in Rendered shading
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("import('./js/files.js').then(f=>f.newProject('render',{skipGuard:true})).then(()=>window.__diffuser.switchWorkspace('rendering'))"); pg.wait_for_timeout(800)
    pg.evaluate("window.__diffuser.VP.setViewState({pos:[3.6,2.2,4.4],target:[0,0.5,0],ortho:false,shading:'rendered'})")
    shot('rendering.jpg', wait=25000)
    # baking: draft light map, shown with the Baked lighting engine
    pg.evaluate("window.__diffuser.P.doc.bake.lighting = { quality: 'draft', density: 14, max_size: 1024, bounces: true }")
    pg.locator('.dock-tab:has-text("Bake"), .tab:has-text("Bake")').first.click(); pg.wait_for_timeout(300)
    pg.locator('[data-a=bakelight]').click()
    for i in range(120):
        pg.wait_for_timeout(1000)
        if pg.locator('.bake-light').inner_text().startswith('Baked'): break
    pg.locator('[data-a=show]').click(); pg.wait_for_timeout(1500)
    shot('bake.jpg', wait=800)
    # the export plan
    pg.evaluate("() => { import('./js/export/index.js').then(m => { m.exportDialog('blender'); }); }"); pg.wait_for_timeout(600)
    clip('export.png', '.mini', 8); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.evaluate("window.__diffuser.P.doc.render.engine = 'path'")
    # gas: the campfire template, two seconds in
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("import('./js/files.js').then(f=>f.newProject('vfx',{skipGuard:true})).then(()=>window.__diffuser.switchWorkspace('layout'))"); pg.wait_for_timeout(1000)
    pg.evaluate("(()=>{ const d = window.__diffuser; const sm = Object.values(d.P.doc.scene.nodes).find(n => n.type === 'GasVolume3D'); d.VP.select([sm.id]); d.VP.setViewState({pos:[3.6,2.4,5.6],target:[0,1.7,0],ortho:false,shading:'material'}); })()")
    pg.evaluate("""() => import('./js/gas.js').then(g => { const d = window.__diffuser; const ns = Object.values(d.P.doc.scene.nodes);
        const sm = ns.find(n => n.type === 'GasVolume3D'); sm.props = { ...g.defaultGasProps('campfire'), emitting: true }; sm.pos = [0, sm.props.size[1] / 2, 0];
        for (const n of ns) if (n.name === 'Fire' || n.name === 'Sparks') n.visible = false; d.bus.emit('doc'); return true; })""")
    pg.evaluate("window.__diffuser.VP.setViewState({pos:[2.9,2.0,4.4],target:[0,1.3,0],ortho:false,shading:'material'})")
    pg.wait_for_timeout(3000)
    for i in range(60):
        pg.wait_for_timeout(1000)
        if 'Simulated' in (pg.locator('.gas-status').inner_text() if pg.locator('.gas-status').count() else ''): break
    pg.evaluate("import('./js/player.js').then(m=>m.setTime(2.4))"); pg.wait_for_timeout(1200)
    shot('gas.jpg', wait=600)
    # liquids: water poured onto the render template's gold sphere
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("import('./js/files.js').then(f=>f.newProject('render',{skipGuard:true})).then(()=>window.__diffuser.switchWorkspace('layout'))"); pg.wait_for_timeout(1500)
    pg.evaluate("""() => import('./js/doc.js').then(({ addNode }) => { const d = window.__diffuser; d.P.doc.bake.length = 2;
        const dom = addNode('FluidDomain3D', { name: 'Water', pos: [0, 1, 0], opts: { preset: 'water' } });
        addNode('FluidInflow3D', { name: 'Tap', pos: [-0.9, 1.8, 0.2], rot: [0, 0, -25], opts: { inflow: { speed: 2.2, radius: 0.1 } } });
        d.bus.emit('doc'); d.VP.select([dom.id]); d.VP.setViewState({ pos: [2.2, 1.9, 3.2], target: [-0.3, 0.6, 0], ortho: false, shading: 'material' }); })""")
    for i in range(90):
        pg.wait_for_timeout(1000)
        st = pg.evaluate("() => import('./js/bake.js').then(B => { const n = Object.values(window.__diffuser.P.doc.scene.nodes).find(x => x.type === 'FluidDomain3D'); return B.liquidStatus(n.id).text; })")
        if st.startswith('Live preview ready'): break
    pg.evaluate("import('./js/player.js').then(m=>m.setTime(1.5))"); pg.wait_for_timeout(1500)
    shot('liquid.jpg', wait=500)
    # the check before baking: the gold sphere is not a collider
    pg.evaluate("(() => { const d = window.__diffuser; const n = Object.values(d.P.doc.scene.nodes).find(x => x.name === 'Gold sphere'); n.props.collider = { mode: 'off' }; d.bus.emit('doc'); })()"); pg.wait_for_timeout(500)
    pg.evaluate("() => { import('./js/bake.js').then(B => { const n = Object.values(window.__diffuser.P.doc.scene.nodes).find(x => x.type === 'FluidDomain3D'); B.bakeLiquid(n.id); }); }"); pg.wait_for_timeout(800)
    clip('prebake.png', '.mini', 8); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    # 0.7: the HDRI browser, then reflections + AO + fog on the render template
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("import('./js/files.js').then(f=>f.newProject('render',{skipGuard:true})).then(()=>window.__diffuser.switchWorkspace('layout'))"); pg.wait_for_timeout(1500)
    pg.evaluate("() => { const d = window.__diffuser; for (const n of Object.values(d.P.doc.scene.nodes)) if (n.name === 'Floor') n.props.material.roughness = 0.08; Object.assign(d.P.doc.world, { background: 'hdri', hdri: { key: 'lib:sunset', energy: 0.7, rotation: 140 }, glow: false, ao: { enabled: true, radius: 0.6, intensity: 1, falloff: 1 }, ssr: { enabled: true, intensity: 1, max_distance: 8, thickness: 0.3 }, fog: { enabled: true, density: 0.02, albedo: '#ffffff', anisotropy: 0.3, emission: '#000000', emission_energy: 1, height: 0, height_falloff: 1, length: 64 } }); d.bus.emit('doc'); d.VP.setViewState({ pos: [3.2, 1.8, 4.2], target: [0, 0.6, 0], ortho: false, shading: 'material' }); }")
    pg.evaluate("import('./js/panels.js').then(m=>m.showPanel('world'))"); pg.wait_for_timeout(3500); shot('post.jpg', wait=300)
    pg.evaluate("import('./js/worldui.js').then(m=>m.openHdriBrowser())"); pg.wait_for_timeout(1500)
    clip('hdri.png', '.hdri-dlg', 0) if pg.locator('.hdri-dlg').count() else shot('hdri.jpg', wait=200)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    # Quick FX: the workspace with a pixel-art healing aura, then the sprite editor
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("import('./js/files.js').then(f=>f.newProject('empty',{skipGuard:true})).then(()=>window.__diffuser.switchWorkspace('quickfx'))"); pg.wait_for_timeout(1500)
    pg.evaluate("() => import('./js/quickfxui.js').then(m => { m.addQuickFX('heal', 'pixel', { replace: false }); window.__diffuser.VP.setViewState({ pos: [1.6, 1.4, 2.2], target: [0, 0.7, 0], ortho: false, shading: 'material' }); })")
    pg.wait_for_timeout(2500); shot('quickfx.jpg', wait=300)
    pg.evaluate("() => import('./js/spriteeditor.js').then(m => m.editSprite({ key: 'px:flame', node: window.__diffuser.S.sel[0] }))"); pg.wait_for_timeout(1200)
    clip('spriteeditor.png', '[data-panel=sprites]', 0) if pg.locator('[data-panel=sprites]').count() else shot('spriteeditor.jpg', wait=200)
    # video: the Particle effect template rendering to MP4 with the Material engine
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("import('./js/files.js').then(f=>f.newProject('vfx',{skipGuard:true})).then(()=>window.__diffuser.switchWorkspace('rendering'))"); pg.wait_for_timeout(1500)
    pg.evaluate("(()=>{ const d=window.__diffuser; Object.assign(d.P.doc.render,{engine:'material', width:1280, height:720, scale:100}); d.P.doc.bake.length=3; d.bus.emit('doc'); })()")
    pg.evaluate("() => import('./js/panels.js').then(m => m.showPanel('render'))"); pg.wait_for_timeout(300)
    pg.evaluate("() => { import('./js/bridge.js').then(B => { B.bridge.writeFile = async () => true; }); }")
    pg.evaluate("() => { import('./js/renderui.js').then(m => { m.renderVideo(); }); }")
    pg.wait_for_timeout(5000); shot('video.jpg', wait=200)
    for i in range(60):
        pg.wait_for_timeout(1000)
        if pg.evaluate("() => import('./js/renderui.js').then(m => !m.renderRunning())"): break
    # 0.12: the Game engine section of the Render panel (Godot, a flipbook with a see-through background)
    pg.evaluate("(()=>{ const d=window.__diffuser; d.P.doc.render.game={engine:'godot', use:'flipbook', cell:256, flip_alpha:true}; d.P.doc.bake.length=2; d.bus.emit('doc'); })()"); pg.wait_for_timeout(600)
    pg.evaluate("document.querySelector('[data-doc=game]').scrollIntoView()"); pg.wait_for_timeout(400)
    pg.mouse.move(5, 500); clip('game.png', '[data-doc=game]', 4)
    # 0.13: the World workspace: a sunset rig's world and a screen shader with its parameters
    pg.evaluate("""(async () => { const d = window.__diffuser; d.switchWorkspace('world'); const { addShader } = await import('./js/screenfx.js'); const W = d.P.doc.world; Object.assign(W, { background: 'sky', sky_top: '#3b4a7a', sky_horizon: '#f29a5c', ambient: '#e0a07a', ambient_energy: 0.35 });
      addShader('shader_type canvas_item;\\nuniform sampler2D screen_texture : hint_screen_texture, filter_linear_mipmap;\\nuniform float strength : hint_range(0.0, 1.0) = 0.6;\\nuniform vec4 tint : source_color = vec4(1.0, 0.9, 0.8, 1.0);\\nvoid fragment() {\\n\\tvec3 c = texture(screen_texture, SCREEN_UV).rgb;\\n\\tvec2 d = SCREEN_UV - 0.5;\\n\\tCOLOR = vec4(c * tint.rgb * (1.0 - strength * dot(d, d) * 2.0), 1.0);\\n}', { source: { title: 'Soft vignette', author: 'Diffuser', license: 'cc0' } }); d.bus.emit('doc'); d.SET && 0; d.S.sel = []; const vp = await import('./js/viewport.js'); vp.setViewState({ pos: [7, 5, 9], target: [0, 0.8, 0] }); vp.frameSelected(); })()"""); pg.wait_for_timeout(1500)
    pg.evaluate("document.querySelector('[data-doc=screen-shaders]').scrollIntoView()"); shot('world.jpg', wait=800)
    pg.evaluate("(() => { const d = window.__diffuser; d.P.doc.world.screen_fx = []; d.bus.emit('doc'); d.switchWorkspace('rendering'); })()"); pg.wait_for_timeout(500)
    # 0.9: PBR Maker (an add-on: turned on in the settings, then the page reloads)
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("window.__diffuser.showPrefs('addons')"); pg.wait_for_timeout(600)
    shot('addons.jpg', wait=300)
    pg.keyboard.press('Escape')
    pg.evaluate("import('./js/pbrmaker.js').then(m=>m.setPbrMaker(true))"); pg.wait_for_timeout(800)
    pg.reload(); pg.wait_for_timeout(2000); pg.keyboard.press('Escape')
    pg.evaluate("import('./js/files.js').then(f=>f.newProject('render',{skipGuard:true}))"); pg.wait_for_timeout(1500)
    pg.evaluate("""async () => { const d = window.__diffuser; const ns = Object.values(d.P.doc.scene.nodes); const by = (n) => ns.find((x) => x.name === n).id;
        const k = (await d.mcp('material_create', { preset: 'kintsugi' })).id; const m = (await d.mcp('material_create', { preset: 'marble_white' })).id;
        await d.mcp('material_set', { id: m, spec: { uv_scale: [2, 2] } });
        await d.mcp('material_assign', { material: k, nodes: [by('Clay box')] }); d.P.doc.scene.nodes[by('Neon tube')].visible = false; await d.mcp('material_assign', { material: m, nodes: [by('Floor')] });
        d.switchWorkspace('materials'); d.S.matSel = { k: 'project', id: k }; d.S.matTab = 'project'; d.bus.emit('matsel');
        d.VP.setViewState({ pos: [2.6, 1.7, 3.4], target: [0, 0.6, 0], ortho: false, shading: 'material' }); d.P.dirty = false; }""")
    pg.wait_for_timeout(7000); shot('pbrmaker.jpg', wait=500)
    pg.evaluate("import('./js/pbrmaker.js').then(m=>m.setPbrMaker(false))")
    pg.evaluate("window.__diffuser.P.dirty=false")
    pg.evaluate("window.__diffuser.switchWorkspace('layout')")
    srv.shutdown(); b.close()
    if errors: print('PAGE ERRORS:', *errors, sep='\n  '); sys.exit(1)
    print('screenshots:', ', '.join(sorted(os.listdir(OUT))))
