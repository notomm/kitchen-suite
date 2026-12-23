// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Diffuser - Electron main process (Kitchen Suite guide §4).
// One window, no browser behaviour, a single instance, Windows integration
// without an installer, the hub registry, the user's Blender, and the Claude
// (MCP) bridge on 127.0.0.1.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, Menu, screen, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const APP_NAME = 'Diffuser', APP_ID = 'io.github.notomm.diffuser', VERSION = PKG.version;
const MCP_PORT = 47830;          // fixed default (guide §4); next free port if busy
const PAGE_ROOT = path.join(__dirname, '..', 'diffuser');   // resources/diffuser in the build
const ARGS = process.argv.slice(app.isPackaged ? 1 : 2);

// --version prints and quits (for the hub)
if (ARGS.includes('--version')) { process.stdout.write(`${APP_NAME} ${VERSION}\n`); app.exit(0); }

app.setName(APP_NAME);
const ROAMING = app.getPath('appData');
app.setPath('userData', path.join(ROAMING, APP_NAME));            // Chromium's own cache lives here
const DATA = require('./suite').exportjob.jobDataDir(APP_NAME + 'Data') || path.join(ROAMING, APP_NAME, APP_NAME + 'Data');     // %APPDATA%\Diffuser\DiffuserData
const PLUGINS = path.join(DATA, 'plugins');
fs.mkdirSync(PLUGINS, { recursive: true });
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
// suite-core (packages/suite-core): the behaviour every Kitchen Suite program shares on Windows, macOS and Linux
// (shortcuts, file types, the hub registry, Blender lookup, the macOS menu). Edit it there, not here.
const kitchen = require('./suite').install({ electron: require('electron'), id: 'diffuser', name: APP_NAME, version: VERSION, appUserModelId: APP_ID,
  description: `${APP_NAME}: real-time VFX for games`, categories: ['Graphics', '3DGraphics', 'Development'],
  fileTypes: [{ ext: '.dfsr', progId: 'Diffuser.Project', description: 'Diffuser project' }, { ext: '.uitheme', progId: 'Diffuser.UITheme', description: 'Kitchen Suite theme' }],
  onOpenFiles: (files) => { if (win) win.webContents.send('open-paths', files); else pendingPaths.push(...files); } });

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

if (!kitchen.exportJob && !app.requestSingleInstanceLock()) { app.quit(); }   // an export job runs next to an open Diffuser

let win = null, allowClose = false;
const pendingPaths = [];
function filesFrom(argv) {
  const out = []; const a = argv.slice();
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--theme' && a[i + 1]) { out.push(path.resolve(a[++i])); continue; }
    if (a[i].startsWith('-') || a[i] === '.' || /electron(\.exe)?$/i.test(a[i]) || /main\.js$/.test(a[i])) continue;
    try { const p = path.resolve(a[i]); if (fs.statSync(p).isFile()) out.push(p); } catch { /* not a file */ }
  }
  return out;
}
pendingPaths.push(...filesFrom(ARGS));
app.on('second-instance', (_e, argv) => {
  const files = filesFrom(argv.slice(1));
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); if (files.length) win.webContents.send('open-paths', files); }
});

// ---------- small JSON helpers ----------
const readJSON = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const writeJSON = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o, null, 1)); };
const safeName = (n) => { if (!/^[\w.\-]+$/.test(n) || n.includes('..')) throw new Error('bad data file name'); return path.join(DATA, n); };

// ---------- window ----------
function createWindow() {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const small = wa.width < 1500 || wa.height < 900;
  const settings = readJSON(path.join(DATA, 'settings.json'), {});
  const bg = settings?.theme?.colors?.bg || '#1d1d1d';
  win = new BrowserWindow({
    width: small ? wa.width : Math.min(1680, Math.round(wa.width * 0.9)), height: small ? wa.height : Math.min(1020, Math.round(wa.height * 0.9)),
    minWidth: 900, minHeight: 600, show: false, backgroundColor: bg, title: `${APP_NAME} ${VERSION}`,
    icon: path.join(__dirname, 'icons', process.platform === 'win32' ? 'icon.ico' : 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false, additionalArguments: [`--diffuser-version=${VERSION}`] },
  });
  Menu.setApplicationMenu(null); kitchen.applyPlatformMenu();   // macOS keeps a minimal menu bar (Cmd+C/V, Quit)
  if (small) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'loading.html')).then(() => win.loadURL('app://diffuser/index.html'));
  // no browser behaviour: no navigation, no new windows, external links in the default browser
  const ext = (url) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); };
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://diffuser/')) { e.preventDefault(); ext(url); } });
  win.webContents.on('will-frame-navigate', (e) => { if (!e.url.startsWith('app://') && !e.url.startsWith('file://') && !e.url.startsWith('about:')) { e.preventDefault(); ext(e.url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { ext(url); return { action: 'deny' }; });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12') { win.webContents.toggleDevTools(); e.preventDefault(); }
    if (input.control && ['+', '-', '=', '0'].includes(input.key)) e.preventDefault(); // no browser zoom
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) e.preventDefault(); // no reload
  });
  win.webContents.on('zoom-changed', () => win.webContents.setZoomFactor(1));
  win.on('close', (e) => { if (!allowClose) { e.preventDefault(); win.webContents.send('close-request'); } });
  win.on('closed', () => { win = null; });
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') { dialog.showErrorBox(APP_NAME, `The window stopped (${d.reason}). Your last recovery copy is offered on the start window.`); allowClose = true; } });
}

// ---------- the app:// protocol (page files and plug-ins) ----------
function serve(root, rel) {
  const p = path.normalize(path.join(root, decodeURIComponent(rel)));
  if (!p.startsWith(path.normalize(root))) return new Response('forbidden', { status: 403 });
  return net.fetch(pathToFileURL(p).toString()).then((r) => {
    const h = new Headers(r.headers); h.set('Access-Control-Allow-Origin', 'app://diffuser'); h.set('Cache-Control', 'no-cache');   // after an update, never run last version's scripts from the cache
    const ext = path.extname(p).toLowerCase();
    const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' };
    if (types[ext]) h.set('Content-Type', types[ext]);
    return new Response(r.body, { status: r.status, headers: h });
  }).catch(() => new Response('not found', { status: 404 }));
}

// ---------- OS integration (suite-core: Windows .lnk + HKCU, macOS bundle, Linux .desktop + xdg-mime) ----------
async function setAssociation(on) { const r = await kitchen.associateFiles(on); if (!r.ok) throw new Error(r.why); return true; }

// ---------- the Kitchen hub registry (guide §10) ----------
function writeHubRegistry() {
  const s = readJSON(path.join(DATA, 'settings.json'), {});
  kitchen.writeHubRegistry({ dataDir: DATA, fileTypes: ['.dfsr', '.uitheme'], projectExt: '.dfsr',
    recent: (s.recent || []).slice(0, 10).map((r) => ({ path: r.path, name: r.name, time: r.time })),
    mcp: { transport: 'http', url: mcpUrl(), tokenFile: path.join(DATA, 'mcp.json') } });
}

// ---------- Blender ----------
// the user's choice (blender.json) first, then the usual places on Windows, macOS and Linux (suite-core)
function findBlender() { return kitchen.findBlender(readJSON(path.join(DATA, 'blender.json'), {}).path); }
const BLENDER_SCRIPT = `
import bpy, sys, json
argv = sys.argv[sys.argv.index('--') + 1:]
src, out, ext = argv[0], argv[1], argv[2]
TRANSFORM = ('location', 'rotation_euler', 'rotation_quaternion', 'rotation_axis_angle', 'scale', 'delta_location', 'delta_rotation_euler', 'delta_rotation_quaternion', 'delta_scale')
def fcurves(a):
    try:
        return list(a.fcurves)
    except Exception:
        out = []
        for l in getattr(a, 'layers', []):
            for st in l.strips:
                for cb in getattr(st, 'channelbags', []):
                    out += list(cb.fcurves)
        return out
def inspect():
    sc = bpy.context.scene
    rep = {'scene': sc.name, 'fps': sc.render.fps / (sc.render.fps_base or 1), 'frame_start': sc.frame_start, 'frame_end': sc.frame_end,
           'markers': [{'name': m.name, 'frame': m.frame} for m in sc.timeline_markers], 'actions': [], 'objects': [], 'armatures': [], 'unsupported': [], 'nla': False}
    for a in bpy.data.actions:
        kinds = set()
        for fc in fcurves(a):
            p = fc.data_path
            if p.startswith('pose.bones'): kinds.add('bones')
            elif p.startswith('key_blocks'): kinds.add('shape keys')
            elif p in TRANSFORM: kinds.add('transform')
            else: kinds.add('other: ' + p.split('.')[-1].split('[')[0])
        rep['actions'].append({'name': a.name, 'range': [float(a.frame_range[0]), float(a.frame_range[1])], 'kinds': sorted(kinds), 'fake_user': a.use_fake_user, 'root': getattr(a, 'id_root', 'OBJECT')})
    for ob in sc.objects:
        ad = ob.animation_data; o = {'name': ob.name, 'type': ob.type, 'parent': ob.parent.name if ob.parent else None}
        if ad:
            o['action'] = ad.action.name if ad.action else None
            o['nla'] = [{'track': t.name, 'mute': t.mute, 'strips': [{'name': s.name, 'action': s.action.name if s.action else None, 'start': s.frame_start, 'end': s.frame_end, 'repeat': s.repeat} for s in t.strips]} for t in ad.nla_tracks]
            if any(t['strips'] for t in o['nla']): rep['nla'] = True
            o['drivers'] = [d.data_path for d in ad.drivers]
        if ob.type == 'ARMATURE': rep['armatures'].append({'name': ob.name, 'bones': len(ob.data.bones)})
        cons = [c.type for c in ob.constraints] + ([c.type for b in ob.pose.bones for c in b.constraints] if ob.pose else [])
        if cons: o['constraints'] = sorted(set(cons))
        sk = ob.data.shape_keys if ob.type == 'MESH' else None
        if sk and sk.animation_data and (sk.animation_data.action or sk.animation_data.drivers): o['shape_keys'] = True
        sims = sorted(set(m.type for m in ob.modifiers if m.type in ('CLOTH', 'SOFT_BODY', 'FLUID', 'DYNAMIC_PAINT', 'OCEAN', 'PARTICLE_SYSTEM', 'NODES', 'WAVE', 'EXPLODE', 'MESH_CACHE', 'MESH_SEQUENCE_CACHE')))
        if sims: o['modifiers'] = sims
        if ob.type in ('LIGHT', 'CAMERA', 'GPENCIL', 'GREASEPENCIL', 'CURVES', 'POINTCLOUD', 'VOLUME') and ad: rep['unsupported'].append({'what': ob.type.lower() + ' "' + ob.name + '"', 'why': 'its animation is not carried (only meshes and armatures come in)'})
        if len(o) > 3: rep['objects'].append(o)
    for coll, label in ((bpy.data.materials, 'material'), (bpy.data.lights, 'light settings'), (bpy.data.cameras, 'camera lens'), (bpy.data.worlds, 'world')):
        for d in coll:
            ads = [x for x in (d.animation_data, getattr(getattr(d, 'node_tree', None), 'animation_data', None)) if x]
            if any(x.action or len(x.drivers) for x in ads): rep['unsupported'].append({'what': label + ' "' + d.name + '"', 'why': 'animated values here are not carried'})
    return rep
# Principled BSDF materials: what glTF can't carry (displacement, specular level, coat, transmission) for Diffuser's PBR materials
def materials(outdir):
    import os
    res = []
    for m in bpy.data.materials:
        if not m.use_nodes or not m.users: continue
        nt = m.node_tree; pb = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not pb: continue
        def val(*names):
            for nm in names:
                i = pb.inputs.get(nm)
                if i is not None and not i.is_linked:
                    v = i.default_value
                    return list(v)[:3] if hasattr(v, '__len__') else float(v)
            return None
        e = {'name': m.name, 'specular': val('Specular IOR Level', 'Specular'), 'coat': val('Coat Weight', 'Clearcoat'), 'coat_roughness': val('Coat Roughness', 'Clearcoat Roughness'),
             'transmission': val('Transmission Weight', 'Transmission'), 'ior': val('IOR'), 'alpha': val('Alpha'), 'blend': getattr(m, 'blend_method', None), 'backface': not getattr(m, 'use_backface_culling', False)}
        out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None)
        disp = out and out.inputs['Displacement'].is_linked and out.inputs['Displacement'].links[0].from_node
        if disp and disp.type == 'DISPLACEMENT':
            e['height_scale'] = float(disp.inputs['Scale'].default_value); h = disp.inputs['Height']
            src = h.links[0].from_node if h.is_linked else None
            while src is not None and src.type != 'TEX_IMAGE' and src.inputs and any(i.is_linked for i in src.inputs):
                src = next(i for i in src.inputs if i.is_linked).links[0].from_node
            if src is not None and src.type == 'TEX_IMAGE' and src.image:
                try:
                    fn = (bpy.path.clean_name(m.name) + '_height.png'); img = src.image.copy(); img.filepath_raw = os.path.join(outdir, fn); img.file_format = 'PNG'; img.save(); e['height_texture'] = fn
                except Exception as ex:
                    e['height_error'] = str(ex)
        res.append(e)
    return res
def export(path, mode):
    keys = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    opts = dict(filepath=path, export_format='GLB', export_apply=True, export_animations=True, export_yup=True)
    for k, v in (('export_animation_mode', mode), ('export_force_sampling', True), ('export_skins', True), ('export_morph', True), ('export_morph_animation', True), ('export_anim_single_armature', False), ('export_nla_strips', mode != 'SCENE')):
        if k in keys: opts[k] = v
    bpy.ops.export_scene.gltf(**opts)
try:
    if ext != 'blend':
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if ext == 'abc': bpy.ops.wm.alembic_import(filepath=src)
        elif ext == 'dae': bpy.ops.wm.collada_import(filepath=src)
        elif ext in ('usd', 'usda', 'usdc', 'usdz'): bpy.ops.wm.usd_import(filepath=src)
        elif ext == '3ds': bpy.ops.import_scene.max3ds(filepath=src)
        elif ext == 'x3d': bpy.ops.import_scene.x3d(filepath=src)
    rep = inspect()
    import os
    md = out[:-4] + '_mats'; os.makedirs(md, exist_ok=True)
    try:
        rep['materials'] = materials(md)
    except Exception as e:
        rep['materials_error'] = str(e)
    # every action as its own clip; with NLA strips or several animated objects, also the scene's timeline as one clip
    export(out, 'ACTIONS')
    animated = [o for o in rep['objects'] if o.get('action') or o.get('nla')]
    if (rep['nla'] or len(animated) > 1) and 'export_animation_mode' in bpy.ops.export_scene.gltf.get_rna_type().properties.keys():
        try:
            export(out[:-4] + '_timeline.glb', 'SCENE'); rep['timeline'] = True
        except Exception as e:
            rep['timeline_error'] = str(e)
    json.dump(rep, open(out[:-4] + '.json', 'w'))
    print('DIFFUSER_OK', bpy.app.version_string)
except Exception as e:
    print('DIFFUSER_ERROR', e)
    sys.exit(3)
`;
// ---------- LuxCoreRender (0.10): the bundled renderer ----------
// resources/luxcore holds a Python (python-build-standalone) with pyluxcore; app/luxcore/diffuser_luxcore.py
// drives it over stdin/stdout (one JSON object per line). One process per render job keeps LuxCore
// loaded between the frames of a video; the job's folder keeps meshes and textures that don't change.
const LUX_DIR = path.join(__dirname, '..', 'luxcore');
const LUX_DRIVER = path.join(__dirname, 'luxcore', 'diffuser_luxcore.py');
function luxPython() {
  if (process.env.DIFFUSER_LUXCORE_PYTHON) return process.env.DIFFUSER_LUXCORE_PYTHON;
  const exe = (d) => process.platform === 'win32' ? path.join(d, 'python', 'python.exe') : path.join(d, 'python', 'bin', 'python3');
  // running from the source folder: the copy `npm run prepare:components -- diffuser` downloaded
  const os_ = { win32: 'windows', darwin: 'macos' }[process.platform] || 'linux';
  const dev = path.join(__dirname, '..', '..', '..', 'dist', 'components', `${os_}-${process.arch}`, 'luxcore', 'luxcore');
  return [exe(LUX_DIR), exe(dev)].find((p) => fs.existsSync(p)) || null;
}
const luxJobs = new Map();   // job id -> { proc, dir, waiting: Map(frame id -> {resolve, reject, out}), ready }
function luxStart(job) {
  if (luxJobs.has(job)) return luxJobs.get(job);
  const py = luxPython(); if (!py) throw new Error(app.isPackaged ? 'LuxCoreRender is not installed with this copy of Diffuser.' : 'LuxCoreRender is not in this source folder yet: run  npm run prepare:components -- diffuser  once, then restart Diffuser.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diffuser-lux-'));
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1' };
  if (luxNoCuda) {   // LuxCore 2.11 only uses CUDA when it finds the CUDA compiler library (nvrtc): hiding the CUDA Toolkit leaves it on OpenCL
    env.DIFFUSER_LUX_NO_CUDA = '1';   // the driver also makes Windows skip nvrtc wherever it is installed
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
    if (key) env[key] = env[key].split(path.delimiter).filter((d) => !/NVIDIA GPU Computing Toolkit|[\\/]cuda[\\/]/i.test(d)).join(path.delimiter);
    for (const k of Object.keys(env)) if (/^CUDA_(PATH|HOME|BIN_PATH)/i.test(k)) delete env[k];
  }
  const proc = spawn(py, ['-u', LUX_DRIVER], { cwd: dir, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const J = { proc, dir, waiting: new Map(), err: '', info: null };
  J.ready = new Promise((resolve, reject) => { J.readyOk = resolve; J.readyFail = reject; });
  let buf = '';
  proc.stdout.on('data', (d) => {
    buf += d.toString('utf8'); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1); let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.type === 'ready') { J.info = m; J.readyOk(m); }
      else if (m.type === 'fatal') J.readyFail(new Error(/DLL load failed|\.dll/i.test(m.message) && process.platform === 'win32'
        ? `${m.message}\nWindows is missing the Microsoft Visual C++ Redistributable that LuxCoreRender needs: install "vc_redist.x64.exe" from https://aka.ms/vs/17/release/vc_redist.x64.exe, then restart Diffuser.` : m.message));
      else if (m.type === 'progress' || m.type === 'warn') win?.webContents.send('lux-progress', { job, ...m });
      else if (m.type === 'done' || m.type === 'error') {
        const w = J.waiting.get(m.id); if (!w) continue; J.waiting.delete(m.id);
        if (m.type === 'error') w.reject(new Error(m.message + (m.log?.length ? '\n' + m.log.slice(-4).join('\n') : '')));
        else { try { const data = fs.readFileSync(w.out); fs.rmSync(w.out, { force: true }); w.resolve({ ...m, data }); } catch (e) { w.reject(e); } }
      }
    }
  });
  proc.stderr.on('data', (d) => { J.err = (J.err + d.toString('utf8')).slice(-4000); });
  proc.stdin.on('error', () => { /* the renderer has quit: 'exit' below reports why (an unhandled EPIPE would crash Diffuser) */ });
  proc.on('exit', (code) => {
    const e = new Error(`LuxCoreRender stopped (code ${code}).${J.err ? '\n' + J.err.trim().split('\n').slice(-4).join('\n') : ''}`);
    J.readyFail(e); for (const w of J.waiting.values()) w.reject(e); J.waiting.clear(); if (luxJobs.get(job) === J) luxJobs.delete(job);
    fs.rm(dir, { recursive: true, force: true }, () => {});
  });
  luxJobs.set(job, J); return J;
}
const luxSend = (J, o) => J.proc.stdin.writable && J.proc.stdin.write(JSON.stringify(o) + '\n');
let luxInfoCache = null;
async function luxInfo(force) {
  if (luxInfoCache && !force) return luxInfoCache;
  const py = luxPython(); if (!py) return (luxInfoCache = { ok: false, error: app.isPackaged ? 'LuxCoreRender is not installed with this copy of Diffuser.' : 'Not in this source folder yet: run npm run prepare:components -- diffuser once, then restart Diffuser.' });
  const id = 'info-' + Date.now();
  try { const J = luxStart(id); const info = await Promise.race([J.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('LuxCoreRender did not start in 60 s.')), 60000))]); luxSend(J, { cmd: 'quit' }); return (luxInfoCache = { ok: true, version: info.version, devices: info.devices || [] }); }
  catch (e) { luxJobs.get(id)?.proc.kill(); return (luxInfoCache = { ok: false, error: e.message }); }
}
let luxFrameId = 0;
// Some systems (seen with an RTX 50 card on a CUDA 13 driver) fail inside LuxCore's CUDA start-up
// (CUDA_ERROR_NOT_INITIALIZED) before anything renders, even on the CPU. Then the renderer starts again without
// CUDA, on OpenCL (NVIDIA, AMD and Intel GPUs all have it), for the rest of the session.
let luxNoCuda = false;
async function luxRender(job, frame) {
  if (frame?.noCuda && !luxNoCuda) { luxNoCuda = true; luxInfoCache = null; }   // known from an earlier session: skip the failing try
  try { return await luxRenderOnce(job, frame); }
  catch (e) {
    if (luxNoCuda || !/CUDA/.test(e.message)) throw e;
    luxNoCuda = true; luxInfoCache = null;
    const J = luxJobs.get(job); if (J) { luxJobs.delete(job); try { J.proc.kill(); } catch { /* gone */ } }
    win?.webContents.send('lux-progress', { job, type: 'warn', message: 'LuxCoreRender could not start CUDA on this graphics card: rendering again on OpenCL.' });
    try { return await luxRenderOnce(job, frame); }
    catch (e2) {
      if (!/CUDA/.test(e2.message)) throw e2;
      throw new Error(`LuxCoreRender 2.11 can't start CUDA with this graphics driver, and turning CUDA off didn't help. Render with the Path tracer or Cycles for now.\n${e2.message}`);
    }
  }
}
async function luxRenderOnce(job, frame) {
  const J = luxStart(job); await J.ready;
  for (const f of frame.files || []) fs.writeFileSync(path.join(J.dir, f.name), Buffer.from(f.bytes));
  const sub = (t) => t.split('$DIR/').join(J.dir.replace(/\\/g, '/') + '/');
  const id = ++luxFrameId; const out = path.join(J.dir, `frame_${id}.f32`);
  return new Promise((resolve, reject) => {
    J.waiting.set(id, { resolve, reject, out });
    luxSend(J, { cmd: 'render', id, cfg: sub(frame.cfg), scn: sub(frame.scn), w: frame.w, h: frame.h, out, spp: frame.spp, denoise: frame.denoise });
  });
}
function luxEnd(job) { const J = luxJobs.get(job); if (!J) return; try { luxSend(J, { cmd: 'quit' }); } catch { /* gone */ } setTimeout(() => { try { J.proc.kill(); } catch { /* gone */ } }, 3000); }
app.on('will-quit', () => { for (const J of luxJobs.values()) try { J.proc.kill(); } catch { /* gone */ } });

// ---------- FFmpeg (0.12): video formats game engines play that the browser can't write ----------
// Ogg Theora for Godot's VideoStreamPlayer, HAP (with alpha) for Unreal's HAP Media. The page sends
// raw RGBA frames; the arguments are built here from a short spec, never passed through.
const FF_DIR = path.join(__dirname, '..', 'ffmpeg');
function ffPath() {
  if (process.env.DIFFUSER_FFMPEG) return process.env.DIFFUSER_FFMPEG;
  const p = path.join(FF_DIR, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  // bundled copy first; on macOS (no bundled build) a system ffmpeg, e.g. from Homebrew
  return fs.existsSync(p) ? p : require('./suite').platform.which('ffmpeg');
}
let ffInfoCache = null;
function ffInfo(force) {
  if (ffInfoCache && !force) return Promise.resolve(ffInfoCache);
  const ff = ffPath(); if (!ff) return Promise.resolve(ffInfoCache = { ok: false, error: 'FFmpeg is not installed with this copy of Diffuser.' });
  const run = (args) => new Promise((res) => execFile(ff, args, { windowsHide: true, timeout: 20000, maxBuffer: 8 << 20 }, (e, out) => res(e ? '' : String(out))));
  return Promise.all([run(['-hide_banner', '-version']), run(['-hide_banner', '-encoders'])]).then(([v, enc]) => {
    if (!v) return (ffInfoCache = { ok: false, error: 'FFmpeg did not start.' });
    const has = (n) => new RegExp(`^\\s*V\\S*\\s+${n}\\s`, 'm').test(enc);
    return (ffInfoCache = { ok: true, version: (/ffmpeg version (\S+)/.exec(v) || [])[1] || '?', theora: has('libtheora'), hap: has('hap'), vp9: has('libvpx-vp9') });
  });
}
const FF_CODECS = {
  // Godot recommends -q:v 6 (its docs); 8 and 10 for cleaner gradients
  theora: (s) => ['-c:v', 'libtheora', '-q:v', String({ standard: 6, high: 8, max: 10 }[s.quality] || 8), '-pix_fmt', 'yuv420p', '-g', String(Math.max(1, Math.round(s.fps * 2)))],
  hap: (s) => ['-c:v', 'hap', '-format', 'hap_q', '-compressor', 'snappy', '-chunks', '4'],
  hap_alpha: (s) => ['-c:v', 'hap', '-format', 'hap_alpha', '-compressor', 'snappy', '-chunks', '4'],
};
const ffJobs = new Map();   // job id -> { proc, out, log, done: Promise }
function ffStart(job, s) {
  const ff = ffPath(); if (!ff) throw new Error('FFmpeg is not installed with this copy of Diffuser.');
  const codec = FF_CODECS[s.codec]; if (!codec) throw new Error('Unknown video format: ' + s.codec);
  const w = s.width | 0, h = s.height | 0, fps = +s.fps;
  if (!(w >= 16 && h >= 16 && w <= 8192 && h <= 8192 && fps > 0 && fps <= 240)) throw new Error('Bad video size or frame rate.');
  if (typeof s.out !== 'string' || !path.isAbsolute(s.out)) throw new Error('The video needs a full file path.');
  fs.mkdirSync(path.dirname(s.out), { recursive: true });
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-framerate', String(fps), '-i', 'pipe:0', '-an', ...codec(s), '-r', String(fps), s.out];
  const proc = spawn(ff, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  const J = { proc, out: s.out, log: '', frameBytes: w * h * 4 };
  proc.stderr.on('data', (d) => { J.log = (J.log + d).slice(-4000); });
  proc.stdin.on('error', () => { /* reported by the exit code */ });
  J.done = new Promise((res) => { proc.on('error', (e) => res({ code: -1, error: e.message })); proc.on('close', (code) => res({ code })); });
  ffJobs.set(job, J); return true;
}
async function ffFrame(job, data) {
  const J = ffJobs.get(job); if (!J) throw new Error('This video was closed.');
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (b.length !== J.frameBytes) throw new Error('A frame has the wrong size.');
  if (J.proc.exitCode !== null) throw new Error('FFmpeg stopped: ' + (J.log.trim() || 'exit ' + J.proc.exitCode));
  if (!J.proc.stdin.write(b)) await new Promise((res) => { const f = () => { J.proc.stdin.off('drain', f); J.proc.off('close', f); res(); }; J.proc.stdin.on('drain', f); J.proc.on('close', f); });
  return true;
}
async function ffFinish(job) {
  const J = ffJobs.get(job); if (!J) throw new Error('This video was closed.');
  J.proc.stdin.end(); const r = await J.done; ffJobs.delete(job);
  if (r.code !== 0) { try { fs.rmSync(J.out, { force: true }); } catch { /* none */ } throw new Error('FFmpeg could not write the video: ' + (J.log.trim().split('\n').pop() || r.error || 'exit ' + r.code)); }
  return { path: J.out, bytes: fs.statSync(J.out).size };
}
function ffAbort(job) { const J = ffJobs.get(job); if (!J) return true; ffJobs.delete(job); try { J.proc.kill(); } catch { /* gone */ } J.done.then(() => { try { fs.rmSync(J.out, { force: true }); } catch { /* none */ } }); return true; }
app.on('will-quit', () => { for (const J of ffJobs.values()) try { J.proc.kill(); } catch { /* gone */ } });

// ---------- godotshaders.com (0.13): pages for the shader browser, only when the user browses ----------
// The page can't fetch other sites (CORS, CSP); this fetches only godotshaders.com (and its images on WordPress's CDN).
const GS_HOSTS = /^(godotshaders\.com|i[0-3]\.wp\.com)$/;
async function gsFetch(url) {
  let u; try { u = new URL(url); } catch { throw new Error('Not a web address.'); }
  if (u.protocol !== 'https:' || !GS_HOSTS.test(u.hostname)) throw new Error('The shader browser only opens godotshaders.com.');
  const res = await net.fetch(u.toString(), { headers: { 'User-Agent': `Diffuser/${app.getVersion()} (Godot shader browser; one page per click)`, Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`godotshaders.com answered ${res.status} ${res.statusText || ''}`.trim());
  const ct = (res.headers.get('content-type') || '').split(';')[0].trim();
  const buf = Buffer.from(await res.arrayBuffer());
  if (/^image\//.test(ct)) { if (buf.length > 3e6) throw new Error('Image too big.'); return { image: `data:${ct};base64,${buf.toString('base64')}` }; }
  if (buf.length > 6e6) throw new Error('Page too big.');
  return { html: buf.toString('utf8'), url: res.url };
}

function blenderConvert(src, ext) {
  return new Promise((resolve) => {
    const bl = findBlender(); if (!bl) return resolve({ ok: false, error: 'Blender was not found.' });
    if (!fs.existsSync(src)) return resolve({ ok: false, error: 'The file is not there any more.' });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'diffuser-'));
    const script = path.join(tmp, 'convert.py'), out = path.join(tmp, 'out.glb');
    fs.writeFileSync(script, BLENDER_SCRIPT);
    const args = ext === 'blend' ? ['-b', src, '--python', script, '--', src, out, ext] : ['-b', '--factory-startup', '--python', script, '--', src, out, ext];
    let log = '';
    const p = spawn(bl, args, { windowsHide: true });
    const kill = setTimeout(() => p.kill(), 240000);
    p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
    p.on('error', (e) => { clearTimeout(kill); resolve({ ok: false, error: `Blender did not start: ${e.message}`, log }); });
    p.on('close', (code) => {
      clearTimeout(kill);
      const m = /DIFFUSER_OK (\S+)/.exec(log);
      if (m && fs.existsSync(out)) {
        const data = fs.readFileSync(out); const rj = out.replace(/\.glb$/, '.json'), tl = out.replace(/\.glb$/, '_timeline.glb');
        const report = fs.existsSync(rj) ? readJSON(rj, null) : null; const timeline = fs.existsSync(tl) ? fs.readFileSync(tl) : null;
        const md = out.replace(/\.glb$/, '_mats'); const matFiles = {}; try { for (const f of fs.readdirSync(md)) matFiles[f] = fs.readFileSync(path.join(md, f)); } catch { /* none */ }
        fs.rmSync(tmp, { recursive: true, force: true }); resolve({ ok: true, data, version: m[1], report, timeline, matFiles });
      }
      else { const er = /DIFFUSER_ERROR (.*)/.exec(log); fs.rmSync(tmp, { recursive: true, force: true }); resolve({ ok: false, error: er ? er[1] : `Blender stopped (code ${code}).`, log }); }
    });
  });
}

// Runs a Diffuser-made Python script in the user's Blender. files: {name: bytes} written next to
// the script; the script writes its results into OUT (argv after --) and prints DIFFUSER_OK.
// Returns the files it made as {name: bytes}.
// What went wrong with Blender, in words the user can act on (the first line of a Python traceback says nothing)
function blenderProblem(bl, { err = null, log = '' } = {}) {
  const where = `Preferences ▸ Blender`, isWin = process.platform === 'win32';
  if (err) {
    if (err.code === 'ENOENT') return `Diffuser can't find Blender at ${bl}. Choose blender.exe again in ${where}.`;
    if (err.code === 'EACCES' || err.code === 'EPERM' || err.code === 'UNKNOWN') return isWin
      ? `Windows did not let Diffuser start Blender (${bl}). If it is the Microsoft Store version, choose blender.exe from a blender.org install in ${where}. If Windows Security blocked it: Windows Security ▸ Virus & threat protection ▸ Manage ransomware protection ▸ Allow an app through Controlled folder access ▸ add Diffuser.`
      : `Your system did not let Diffuser start Blender (${bl}): make the file executable (chmod +x) or choose another Blender in ${where}.`;
    return `Blender did not start (${bl}): ${err.message}`;
  }
  const v = /Blender (\d+)\.(\d+)/.exec(log); if (v && (+v[1] < 3 || (+v[1] === 3 && +v[2] < 6))) return `This Blender is ${v[1]}.${v[2]}: Diffuser needs Blender 3.6 or newer (blender.org). Choose it in ${where}.`;
  if (/No module named 'numpy'/.test(log)) return `This Blender has no NumPy (a Linux distribution package): install it (Debian/Ubuntu: sudo apt install python3-numpy) or use Blender from blender.org, then choose it in ${where}.`;
  const last = log.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[A-Za-z_.]*(Error|Exception)\b.*:/.test(l)).pop();
  return last || null;   // the caller says "Blender stopped: …"
}
let blenderProc = null;
function blenderRun(script, files, { timeout = 600000 } = {}) {
  return new Promise((resolve) => {
    const bl = findBlender(); if (!bl) return resolve({ ok: false, error: 'Blender was not found.' });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'diffuser-'));
    const inDir = path.join(tmp, 'in'), outDir = path.join(tmp, 'out'); fs.mkdirSync(inDir); fs.mkdirSync(outDir);
    for (const [n, d] of Object.entries(files || {})) { const f = path.join(inDir, n.replace(/\.\.[\\/]/g, '')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(d)); }
    const sp = path.join(tmp, 'run.py'); fs.writeFileSync(sp, script);
    let log = '';
    const p = spawn(bl, ['-b', '--factory-startup', '--python', sp, '--', inDir, outDir], { windowsHide: true });
    const kill = setTimeout(() => p.kill(), timeout); blenderProc = p;
    // progress lines from Diffuser's scripts: DIFFUSER_PROGRESS <done> <total> <text>
    let part = '';
    p.stdout.on('data', (d) => {
      log += d; if (log.length > 2e6) log = log.slice(-1e6);
      part += d; const lines = part.split(/\r?\n/); part = lines.pop();
      for (const l of lines) { const m = /^DIFFUSER_PROGRESS (\d+) (\d+) ?(.*)$/.exec(l); if (m) win?.webContents.send('blender-progress', { done: +m[1], total: +m[2], text: m[3] }); }
    });
    p.stderr.on('data', (d) => { log += d; });
    p.on('error', (e) => { clearTimeout(kill); blenderProc = null; resolve({ ok: false, error: blenderProblem(bl, { err: e }), log }); });
    p.on('close', (code) => {
      clearTimeout(kill); if (blenderProc === p) blenderProc = null;
      const m = /DIFFUSER_OK (\S+)/.exec(log);
      const out = {};
      const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f, rel + e.name + '/'); else out[rel + e.name] = fs.readFileSync(f); } };
      try { walk(outDir, ''); } catch { /* nothing */ }
      fs.rmSync(tmp, { recursive: true, force: true });
      if (m) resolve({ ok: true, files: out, version: m[1], log: log.slice(-4000) });
      else { const er = /DIFFUSER_ERROR (.*)/.exec(log); resolve({ ok: false, error: blenderProblem(bl, { log }) || (er ? er[1] : `Blender stopped (code ${code}).`), log: log.slice(-4000) }); }
    });
  });
}

// ---------- Claude (MCP over HTTP, 127.0.0.1 only, bearer token) ----------
let mcpServer = null, mcpPort = MCP_PORT, mcpTools = [], mcpRunning = false;
const pending = new Map();
const mcpFile = () => path.join(DATA, 'mcp.json');
const mcpUrl = () => `http://127.0.0.1:${mcpPort}/mcp`;
function mcpConf() {
  const c = readJSON(mcpFile(), {});
  if (!c.token) c.token = crypto.randomBytes(24).toString('hex');
  if (c.enabled === undefined) c.enabled = false;
  return c;
}
function saveMcpConf(c) { writeJSON(mcpFile(), { url: mcpUrl(), port: mcpPort, token: c.token, enabled: c.enabled }); }
function callRenderer(name, args) {
  return new Promise((resolve) => {
    if (!win) return resolve({ isError: true, content: [{ type: 'text', text: 'Diffuser has no window open.' }] });
    const id = crypto.randomUUID();
    const long = ['export', 'bake', 'render_image', 'render_video'].includes(name);   // these can take minutes
    const t = setTimeout(() => { pending.delete(id); resolve({ isError: true, content: [{ type: 'text', text: long ? 'Diffuser is still working on it: check the Diffuser window.' : 'Diffuser did not answer in time (it may be waiting for you in a dialog).' }] }); }, name === 'render_video' ? 6 * 3600 * 1000 : long ? 1800000 : 120000);
    pending.set(id, (r) => { clearTimeout(t); resolve(r); });
    win.webContents.send('mcp-call', { id, name, args });
  });
}
async function handleRpc(msg) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null;          // notification
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  try {
    if (method === 'initialize') return ok({ protocolVersion: params?.protocolVersion || '2025-03-26', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'diffuser', version: VERSION }, instructions: 'Diffuser builds real-time VFX scenes for Godot, Unreal and Blender: nodes like Godot (Node3D, MeshInstance3D, Camera3D, lights, GPUParticles3D with attractors and colliders), animations like Godot\'s AnimationPlayer, gas and fire simulations, liquids (add_liquid: FLIP with inflows, outflows and automatic colliders; set_collider), one-click game effects (quickfx_add in pixel or hi-bit style, also rain, snow and hail; kits for the user\'s saved effects, scene presets and rendered media; import_file also reads Spatula .spat characters, sprite_create for pixel-art sprites, quickfx_export for a ready Godot GPUParticles3D/2D scene), the world (set_world: HDRI from the built-in library or a file, ambient occlusion, reflections, fog; depth of field is on Camera3D), light-map baking, exports (Godot, Unreal, Blender, Houdini, glTF, FBX), and renders: render_image for a still, render_video for MP4/WebM/GIF/PNG sequences/flipbooks with the Material, Baked lighting, Path tracer or Cycles engine. Call get_scene and list_animations first. Rotations are in degrees.' });
    if (method === 'ping') return ok({});
    if (method === 'tools/list') return ok({ tools: mcpTools });
    if (method === 'tools/call') {
      if (win) { if (win.isMinimized()) win.restore(); }
      return ok(await callRenderer(params?.name, params?.arguments || {}));
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  } catch (e) { return { jsonrpc: '2.0', id, error: { code: -32603, message: e.message } }; }
}
function startMcp() {
  const conf = mcpConf();
  if (mcpServer) { mcpServer.close(); mcpServer = null; mcpRunning = false; }
  if (!conf.enabled) { saveMcpConf(conf); return; }
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) { res.writeHead(403).end(); return; }
    if (!req.url.startsWith('/mcp')) { res.writeHead(404).end(); return; }
    if (req.headers.authorization !== `Bearer ${conf.token}`) { res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'bad token: run the command from Diffuser\'s Claude button again' })); return; }
    if (req.method === 'GET') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
    if (req.method === 'DELETE') { res.writeHead(200).end(); return; }
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 20e6) req.destroy(); });
    req.on('end', async () => {
      let msg; try { msg = JSON.parse(body); } catch { res.writeHead(400).end(); return; }
      const batch = Array.isArray(msg) ? msg : [msg];
      const out = (await Promise.all(batch.map(handleRpc))).filter(Boolean);
      const headers = { 'Content-Type': 'application/json' };
      if (batch.some((m) => m.method === 'initialize')) headers['Mcp-Session-Id'] = crypto.randomUUID();
      if (!out.length) { res.writeHead(202, headers).end(); return; }
      res.writeHead(200, headers).end(JSON.stringify(Array.isArray(msg) ? out : out[0]));
    });
  });
  server.requestTimeout = 0; server.timeout = 0;   // exports and bakes can take minutes
  let tries = 0;
  server.on('error', (e) => { if (e.code === 'EADDRINUSE' && tries++ < 20) { mcpPort++; server.listen(mcpPort, '127.0.0.1'); } else console.warn('mcp', e.message); });
  server.on('listening', () => { mcpRunning = true; saveMcpConf(conf); writeHubRegistry(); });
  mcpPort = MCP_PORT; server.listen(mcpPort, '127.0.0.1');
  mcpServer = server;
}

// ---------- IPC ----------
function ipc() {
  const H = (ch, fn) => ipcMain.handle(ch, (_e, ...a) => fn(...a));
  H('open-dialog', async (o) => { const r = await dialog.showOpenDialog(win, { title: o.title, filters: o.filters?.length ? [...o.filters, { name: 'All files', extensions: ['*'] }] : undefined, properties: ['openFile', ...(o.multiple ? ['multiSelections'] : [])] }); return r.canceled ? null : r.filePaths; });
  H('save-dialog', async (o) => { const r = await dialog.showSaveDialog(win, { title: o.title, defaultPath: o.defaultPath, filters: o.filters }); return r.canceled ? null : r.filePath; });
  H('folder-dialog', async (o) => { const r = await dialog.showOpenDialog(win, { title: o.title, properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
  H('read-file', (p) => fs.promises.readFile(p));
  H('exists', (p) => fs.existsSync(p));
  H('write-file', async (p, data) => { await fs.promises.mkdir(path.dirname(p), { recursive: true }); const tmp = p + '.tmp-' + process.pid; await fs.promises.writeFile(tmp, Buffer.from(data)); await fs.promises.rename(tmp, p); return true; });
  H('read-data', (n) => { try { return fs.readFileSync(safeName(n), 'utf8'); } catch { return null; } });
  H('write-data', (n, t) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(safeName(n), t); if (n === 'settings.json') writeHubRegistry(); return true; });
  H('read-data-bin', (n) => { try { return fs.readFileSync(safeName(n)); } catch { return null; } });
  H('write-data-bin', (n, d) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(safeName(n), Buffer.from(d)); return true; });
  // My library of PBR Maker materials: DiffuserData/materials/*.dmat (0.9)
  const MATS = path.join(DATA, 'materials'); const safeMat = (n) => { if (!/^[\w .\-()]+\.dmat$/.test(n) || n.includes('..')) throw new Error('bad material file name'); return path.join(MATS, n); };
  H('mat-list', () => { try { return fs.readdirSync(MATS).filter((f) => f.endsWith('.dmat')).map((f) => ({ name: f, mtime: fs.statSync(path.join(MATS, f)).mtimeMs })); } catch { return []; } });
  H('mat-read', (n) => { try { return fs.readFileSync(safeMat(n)); } catch { return null; } });
  H('mat-write', (n, d) => { fs.mkdirSync(MATS, { recursive: true }); fs.writeFileSync(safeMat(n), Buffer.from(d)); return true; });
  H('mat-delete', (n) => { try { fs.rmSync(safeMat(n), { force: true }); } catch { /* gone */ } return true; });
  H('mat-folder', () => { fs.mkdirSync(MATS, { recursive: true }); return shell.openPath(MATS); });
  H('remove-data', (n) => { try { fs.rmSync(safeName(n), { force: true }); } catch { /* gone */ } return true; });
  H('data-dir', () => DATA);
  H('show-in-folder', (p) => shell.showItemInFolder(p));
  H('open-path', (p) => (typeof p === 'string' && fs.existsSync(p) ? shell.openPath(p) : 'missing'));   // Kits › Media: open a render's folder
  H('open-external', (u) => { if (/^https:\/\//i.test(u)) shell.openExternal(u); });
  H('open-data-folder', () => shell.openPath(DATA));
  // next to Diffuser.exe (Windows folder build), in resources/docs (macOS / Linux packages) or in docs/ (source)
  H('open-manual-pdf', () => { const n = `${APP_NAME} Manual.pdf`; const p = [path.join(path.dirname(process.execPath), n), path.join(process.resourcesPath || '', n), path.join(__dirname, '..', 'docs', n), path.join(__dirname, '..', '..', n)].find((f) => fs.existsSync(f)); return shell.openPath(p || path.join(__dirname, '..', 'docs', n)); });
  H('desktop-shortcut', (on) => { const r = kitchen.desktopShortcut(on ? true : 'remove'); if (!r.ok) throw new Error(r.why); return true; });
  H('has-desktop-shortcut', () => !!kitchen.desktopShortcut(false).exists);
  H('file-association', (on) => setAssociation(on));
  H('find-blender', () => findBlender());
  H('set-blender', (p) => { writeJSON(path.join(DATA, 'blender.json'), { path: p }); return true; });
  H('lux-info', (force) => luxInfo(force));
  H('lux-render', async (job, frame) => { const r = await luxRender(job, frame); return { ...r, data: new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength) }; });
  H('lux-stop', (job) => { const J = luxJobs.get(job); if (J) luxSend(J, { cmd: 'stop' }); return true; });
  H('lux-end', (job) => { luxEnd(job); return true; });
  H('ff-info', (force) => ffInfo(force));
  H('ff-start', (job, spec) => ffStart(job, spec));
  H('ff-frame', (job, data) => ffFrame(job, data));
  H('ff-finish', (job) => ffFinish(job));
  H('ff-abort', (job) => ffAbort(job));
  H('gs-fetch', (url) => gsFetch(url));
  H('blender-convert', (p, o) => blenderConvert(p, (o?.ext || path.extname(p).slice(1)).toLowerCase()));
  H('blender-run', (script, files, opts) => blenderRun(script, files, opts || {}));
  // a quick look before a long scene build: does this Blender start, and is it new enough?
  H('blender-check', () => new Promise((resolve) => { const bl = findBlender(); if (!bl) return resolve({ ok: false, error: 'Blender was not found. Choose it in Preferences ▸ Blender, or choose another engine.' });
    execFile(bl, ['-b', '--factory-startup', '--version'], { windowsHide: true, timeout: 60000 }, (e, so) => { const log = String(so || ''), ver = /Blender (\d+\.\d+(?:\.\d+)?)/.exec(log);
      if (!ver) return resolve({ ok: false, error: e ? blenderProblem(bl, { err: e }) : `${bl} did not answer like Blender. Choose blender.exe in Preferences ▸ Blender.` });
      const old = blenderProblem(bl, { log: ver[0] }); resolve(old ? { ok: false, error: old } : { ok: true, path: bl, version: ver[1] }); }); }));
  H('blender-stop', () => { if (blenderProc) { blenderProc.kill(); return true; } return false; });
  H('mkdir', (p) => { fs.mkdirSync(p, { recursive: true }); return true; });
  H('startup-files', () => pendingPaths.splice(0));
  H('close-now', () => { allowClose = true; win?.close(); });
  H('set-title', (t) => win?.setTitle(t));
  H('toggle-devtools', () => win?.webContents.toggleDevTools());
  H('mcp-info', () => { const c = mcpConf(); return { url: mcpUrl(), port: mcpPort, token: c.token, enabled: c.enabled, running: mcpRunning }; });
  H('mcp-enable', (on) => { const c = mcpConf(); c.enabled = !!on; saveMcpConf(c); startMcp(); return true; });
  ipcMain.on('mcp-tools', (_e, tools) => { mcpTools = tools; });
  ipcMain.on('mcp-reply', (_e, { id, result }) => { const f = pending.get(id); if (f) { pending.delete(id); f(result); } });
  H('list-plugins', () => {
    const out = [];
    for (const id of fs.existsSync(PLUGINS) ? fs.readdirSync(PLUGINS) : []) {
      const dir = path.join(PLUGINS, id); const man = readJSON(path.join(dir, 'plugin.json'), null);
      if (!man) continue;
      out.push({ id, name: man.name || id, version: man.version || '', description: man.description || '', author: man.author || '', url: `app://plugins/${encodeURIComponent(id)}/${man.main || 'main.js'}` });
    }
    return out;
  });
  H('install-plugin', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Install a plug-in folder (with plugin.json)', properties: ['openDirectory'] });
    if (r.canceled) return null;
    const src = r.filePaths[0]; if (!fs.existsSync(path.join(src, 'plugin.json'))) return { ok: false, error: 'That folder has no plugin.json.' };
    const id = path.basename(src).replace(/[^\w.\-]/g, '_'); fs.cpSync(src, path.join(PLUGINS, id), { recursive: true }); return { ok: true, id };
  });
  H('open-plugins-folder', () => shell.openPath(PLUGINS));
}

app.whenReady().then(() => {
  if (process.env.DIFFUSER_LOG) app.on('web-contents-created', (_e, wc) => wc.on('console-message', (_ev, level, msg) => { if (level >= 2) console.log('[page]', msg); }));
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    if (u.host === 'diffuser') return kitchen.serveUi(decodeURIComponent(u.pathname).replace(/^\/+/, '')) || serve(PAGE_ROOT, u.pathname);   // /kitchen-ui/: suite-core's shared interface kit
    if (u.host === 'plugins') return serve(PLUGINS, u.pathname);
    return new Response('not found', { status: 404 });
  });
  // 'media': camera and microphone (getUserMedia) for plug-ins such as VJing inputs. It covers every plug-in and the page
  // alike: Electron can't tell them apart. The OS still asks the user once (macOS: Privacy & Security ▸ Camera/Microphone;
  // Windows: Settings ▸ Privacy ▸ Camera/Microphone ▸ "Let desktop apps access…"), and nothing opens a device unless asked.
  const allowed = new Set(['clipboard-read', 'clipboard-sanitized-write', 'local-fonts', 'fileSystem', 'fullscreen', 'media']);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allowed.has(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allowed.has(perm));
  ipc();
  kitchen.ensureLauncherEntry();   // Start Menu (Windows) / app menu (Linux)
  if (!kitchen.exportJob) startMcp();
  writeHubRegistry();
  createWindow();
});
app.on('window-all-closed', () => { if (mcpServer) mcpServer.close(); app.quit(); });
