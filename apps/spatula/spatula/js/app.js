// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spatula - wiring: start-up, menus, shortcuts, files (new, open, save, import, recovery), workspaces, drag and drop,
// right-click menus, the Claude (MCP) tools and plug-ins. The document lives in core/doc.js; the UI re-renders from it.
import { MIRRORED, setInstanceGetter } from './mirrorpose.js';
import { $, $$, esc, toast, menu, menuAt, ask, choose, saveChangesDialog, fileDialog, openDocs, wireTips, download, safeName, SET, setSetting, NATIVE } from './ui.js';
import { loadSettings, info, onSetting } from './bridge.js';
import { ic } from './icons.js';
import { initTheme, renderTheme, importThemeFile, onThemeChange, applySuiteChoice } from './theme.js';
import * as LY from './layout.js';
import { maybeTour, startTour } from './tour.js';
import { P, on, emit, BLOBS, clipsFor, newDoc, setDoc, markSaved, markDirty, checkpoint, undo, redo, select, selected, obj, objectPath, byPath, resolvePath, is2D, currentAnim, animByName, addAnim, setTime, makeObject, addObject, uniqueAnimName, renameObject, rootOf, useCharacter, charTree } from './core/doc.js';
import { newTrack, setKey, findKey, coerce, eulerToQuat, quatToEuler, clone, TRACK_TYPES } from './core/anim.js';
import { encodeSpat, decodeSpat } from './io/spat.js';
import { importFiles, addAssetNode, extOf, IMPORT_EXT, IMAGE_EXT } from './io/import.js';
import { clearModelCache, clearTextureCache } from './io/models.js';
import { initViewport, VP, setDim, setTool, setOrtho, frameSelected, viewAxis, invalidate, screenshot, sync as syncViewport, innerIndex, spriteImage, refreshSprite, renamePaths } from './viewport.js';
import * as R2 from './rig2d.js';
import { syncLinks } from './core/cutscene.js';
import { initTimeline, transport, togglePlay, stop, gotoKey, newAnimDialog, deleteKeys, zoomToFit, TL, fpsOf } from './timeline.js';
import { initInspector } from './inspector.js';
import { initKitPanel, openKitBytes } from './kitpanel.js';
import { initRigPanel, importAndRetarget, retargetDialog, mixamoDialog } from './rigpanel.js';
import * as R3 from './rig3d.js';
import { autoLoop } from './core/anim.js';
import { entryOf, startMarkers, getViewState, setViewState, startGrab, startModal, BONE_STYLES, cycleBoneStyle, SOLO, grabbing as grabbingNow, viewportEl, groundPoint, jointState as jointStateNow, setSolo as setSoloNow } from './viewport.js';
import { newId } from './core/anim.js';
import { initScene, initAssets, initHistory, duplicateNode, deleteNodeAsk, nodeMenu, addMenu } from './scene.js';
import { insertTransformKeys, writeValue, effectiveValue, propsOf, baseValue, parseTrack } from './edit.js';
import { startWindow, welcome, preferences, claudeDialog } from './dialogs.js';
import { MOCAP, refreshMocap, mocapAvailable, onMocap, initMocapEditor } from './mocap.js';
import { renameTreeAnim, newTree, addState, addTransition, syncParams } from './core/tree.js';
import { treeData } from './io/export.js';
import { exportDialog, quickExport, runExport } from './exportui.js';
const sheetDialog = async () => (await import('./sheetui.js')).spritesheetDialog();
import { initTreeEditor, stopPreview, frameAll as frameTree, treeShown } from './treeeditor.js';
import { loadPlugins, PLUGINS } from './plugins.js';
import { initFacePanel } from './facewin.js';
import { initDirector } from './director.js';
import * as K from '/kitchen-ui/kitchen-ui.js';   // the suite's shared interface kit (packages/suite-core/ui)

const A = {};          // actions shared with the dialogs and the tour
let ws = 'layout', themeOn = false, prevWs = 'layout';
const typing = (e) => { const t = e.target; return t && (t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'color'].includes(t.type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };
window.addEventListener('error', (e) => { window.SPATULA_ERR = String(e.message); });

// ---------------------------------------------------------------- start
async function boot() {
  await loadSettings(); initTheme(); onThemeChange(() => emit('theme'));
  document.body.classList.toggle('advanced', !!SET.advanced); document.body.classList.toggle('noStatus', SET.status_bar === false); document.body.classList.toggle('noTips', SET.tooltips === false);
  wireTips(); header();
  // panels (moved into docks by the layout) and the two centre editors
  const store = $('#panelStore'); const mk = (id) => { const d = document.createElement('div'); d.className = 'pnl'; d.dataset.panel = id; store.appendChild(d); return d; };
  setDoc(newDoc(SET.last_template || '3d'));
  initScene(mk('scene')); initAssets(mk('assets')); initInspector(mk('inspector')); initTimeline(mk('animation')); initHistory(mk('history')); initRigPanel(mk('rig')); initKitPanel(mk('kits')); initFacePanel(mk('face')); initDirector(mk('director'));
  initViewport($('#vp')); initMocapEditor($('#mocapEd')); initTreeEditor($('#treeEd')); viewportBar(); setTimeout(zoomToFit, 300);
  LY.setLayoutHooks({ use: (id) => useWorkspace(id), theme: () => openTheme(), tour: () => A.tour(), tabs: () => LY.renderTabs(ws, themeOn), docs: (d) => openDocs(d), gateOk: () => mocapAvailable(),
    resized: () => { invalidate(); }, changed: () => { invalidate(); }, shown: () => { } });
  LY.setupSplitters(); await refreshMocap(); onMocap(() => LY.renderTabs(ws, themeOn));
  useWorkspace(SET.last_ws && SET.last_ws !== 'mocap' ? SET.last_ws : 'layout', true);
  wireEvents(); wireKeys(); wireDrop(); wireClose(); wireMcp(); recoveryTimer();
  onSetting((k) => { if (k === 'autokey') emit('keys'); });
  window.SPATULA_READY = true;
  if (location.protocol.startsWith('http')) window.spatulaDebug = { A, P, MCP, importBytes, setDim, select, stashSession, openBytes, encodeSpat };   // development in a browser only
  // what to show first: files given to the exe, the last project, the start window
  if (await K.exportJob()) { await K.runExportJob(exportJob); return; }   // started by Kitchen Easy Import (docs/EXPORT_JOBS.md)
  const inf = await info(); const files = NATIVE ? await NATIVE.startupFiles() : [];
  if (inf.firstRun) await welcome();
  if (files.length) await openPaths(files);
  else if (SET.reopen_last && SET.recent?.[0] && NATIVE && (await NATIVE.statFile(SET.recent[0].path)).exists) await openPath(SET.recent[0].path);
  else if (SET.show_start !== false) await startWindow(A);
  maybeTour(tourCtx()); loadPlugins().then(() => emit('props'));
  if (NATIVE) NATIVE.onOpenPaths((p) => openPaths(p));
}
// ---------------------------------------------------------------- export job (docs/EXPORT_JOBS.md)
// The same files as File ▸ Export… ▸ Godot: what = "scene" (the whole scene with its cutscenes), "kit" (every character, each with its
// animations), "character" (options.character = its name or id), "library" (animation libraries only). Blender conversion is never run.
async function exportJob(spec, io) {
  const { doc, blobs, missing } = decodeSpat(await io.read()); loadDoc(doc, blobs, null);
  if (missing.length) io.progress('missing inside the project: ' + missing.join(', '));
  await new Promise(r => setTimeout(r, 400));
  const { buildExport, buildKitExport } = await import('./io/export.js'); const KITS = await import('./kits.js');
  const what = spec.what.length ? spec.what : ['scene'], o = spec.options || {}, items = [], warnings = missing.map(m => 'Missing inside the project: ' + m);
  const chars = KITS.characters().map(c => ({ id: c.id, name: c.name }));
  if (o.engine === 'unreal') {   // every model with its animations, and each cutscene with the script that builds its Level Sequence
    const want = new Set(spec.what.length ? spec.what : ['characters', 'cutscenes']), cuts = P.doc.anims.filter(a => a.cutscene), put = async (dir, r) => { const files = []; for (const f of r.files) if (!/^README/.test(f.path)) { await io.write(`${dir}/${f.path}`, f.data); files.push(`${dir}/${f.path}`); } return files; };
    const opt = { target: 'unreal', fbx: false, reset: false, name: P.doc.name }, info = (r) => JSON.parse(new TextDecoder().decode(r.files.find(f => f.path === 'spatula_export.json').data));
    if (want.has('characters') && P.doc.objects.some(x => x.type === 'model' && x.asset)) { io.progress('characters'); const r = await buildExport(opt), files = await put('characters', r); warnings.push(...r.notes);
      items.push({ id: `spatula:unreal:${P.doc.name}`, kind: 'unreal-characters', name: P.doc.name, main: 'characters/spatula_export.json', files, meta: { folder: 'characters', models: info(r).models.map(m => ({ name: m.name, file: m.file, clips: m.clips })), fps: P.doc.fps || 30 } }); }
    if (want.has('cutscenes')) for (const c of cuts) { io.progress(`cutscene ${c.name}`); const dir = 'cutscene_' + safeDir(c.name), r = await buildExport({ ...opt, cutscene: c.name, bakeTree: false }), files = await put(dir, r); warnings.push(...r.notes.filter(n => !warnings.includes(n)));
      items.push({ id: `spatula:unreal:${P.doc.name}:${c.name}`, kind: 'unreal-cutscene', name: c.name, main: `${dir}/spatula_unreal_cutscene.py`, files, meta: { script: `${dir}/spatula_unreal_cutscene.py` } }); }
    if (!items.length) warnings.push('There are no 3D models or cutscenes in this project. 2D characters are for Godot.');
    return { items, warnings };
  }
  for (const w of what) {
    let opt = { target: 'godot', fbx: false, onProgress: (m) => io.progress(`${w}: ${m}`) }, r, character = null, charName = null;
    if (w === 'scene') r = await buildExport({ ...opt, name: P.doc.name, reset: o.reset !== false, bakeTree: o.bakeTree !== false });
    else {
      if (w === 'character') { const c = chars.find(c => c.id === o.character || c.name === o.character) || (chars.length === 1 ? chars[0] : null); if (!c) throw new Error(`Spatula: choose a character (${chars.map(c => c.name).join(', ') || 'the project has none'}).`); charName = c.name; character = c.id; }
      r = await buildKitExport({ ...opt, what: w, character, withAnims: o.withAnims !== false });
    }
    const dir = w === 'character' ? 'character_' + safeDir(charName) : w;
    const files = [];
    for (const f of r.files) { await io.write(`${dir}/${f.path}`, f.data); files.push(`${dir}/${f.path}`); }
    warnings.push(...(r.notes || []));
    const main = (w === 'kit' || w === 'library') ? `${dir}/spatula_export.json` : files.find(f => /\.tscn$/i.test(f) && !/\/models\//.test(f)) || files[0];
    items.push({ id: `spatula:${w}:${P.doc.name}${w === 'character' ? ':' + charName : ''}`, kind: 'spatula-' + w, name: P.doc.name, main, folder: dir, files,
      meta: { characters: chars.map(c => c.name), cutscenes: P.doc.anims.filter(a => a.cutscene).map(a => a.name), animations: P.doc.anims.filter(a => !a.cutscene && a.name !== 'RESET').map(a => a.name), fps: P.doc.fps || 30 } });
  }
  return { items, warnings };
}
const safeDir = (s) => String(s || 'character').replace(/[^\w\-]+/g, '_');
const tourCtx = () => ({ current: () => ws, use: (id) => useWorkspace(id), closeTheme: () => { if (themeOn) closeTheme(); } });
A.tour = () => startTour(tourCtx());

// ---------------------------------------------------------------- header + menus
function header() {
  $('#fileBtn').onclick = (e) => fileMenu(e.currentTarget); $('#animBtn').onclick = (e) => animMenu(e.currentTarget); $('#viewBtn').onclick = (e) => viewMenu(e.currentTarget);
  $('#windowBtn').onclick = (e) => LY.windowMenu(e.currentTarget); $('#workspaceBtn').onclick = (e) => LY.workspaceMenu(e.currentTarget);
  $('#saveBtn').onclick = () => save(); $('#mcpBtn').onclick = () => claudeDialog(); $('#helpBtn').onclick = () => openDocs('start');
  K.init({ id: 'spatula', name: 'Spatula', toast, i18nRoots: ['header', '#wsTabs', '.menu', '.modal', '#tip', '#tour'] }); K.syncSuiteTheme(applySuiteChoice); K.topbar({ claude: $('#mcpBtn'), help: $('#helpBtn') });   // Claude · Report a bug · Help, as in every Kitchen program
  $('#advBtn').onclick = () => A.setAdvanced(!SET.advanced);
}
function fileMenu(btn) {
  const rec = (SET.recent || []).slice(0, 6);
  menuAt(btn, [
    ['New project…', () => startWindow(A), 'Ctrl+N', false, false, 'file-plus'], ['Open…', () => open(), 'Ctrl+O', false, false, 'folder-open'],
    ...rec.map(r => [`  ${r.name}`, () => openPath(r.path), '', false, false, 'history']), null,
    ['Save', () => save(), 'Ctrl+S', false, false, 'save'], ['Save As…', () => save(true), 'Ctrl+Shift+S', false, false, 'save-all'], null,
    ['Import…', () => importDialog(), 'Ctrl+I', false, false, 'file-input'], ['Import a folder of PNG layers…', () => importFolder(), '', !NATIVE, false, 'folder-input'], null,
    ['Export…', () => exportDialog(), 'Ctrl+Shift+E', false, false, 'package-open'], ['Export again', () => quickExport(), 'Ctrl+E', !SET.export, false, 'repeat'], ['Export spritesheet…', () => sheetDialog(), 'Ctrl+Alt+E', false, false, 'grid-3x3'],
    ...(PLUGINS.menu.length ? [null, ...PLUGINS.menu.map(([l, f]) => [l, f, '', false, false, 'puzzle'])] : []), null,
    ['Preferences…', () => preferences(A), 'Ctrl+,', false, false, 'settings'], ['Open data folder', () => NATIVE?.openDataDir(), '', !NATIVE, false, 'folder-cog']]);
}
function animMenu(btn) {
  const a = currentAnim();
  menuAt(btn, [
    [TL.playing ? 'Pause' : 'Play', () => togglePlay(), 'Space', !a, false, TL.playing ? 'pause' : 'play'], ['Play from the start', () => transport('start'), 'Shift+D', !a, false, 'skip-back'], ['Play backwards', () => transport('rev'), 'A', !a, false, 'rewind'], ['Stop', () => stop(), 'S', !a, false, 'square'], null,
    ['Insert keys for the selection', () => emit('insert-keys'), 'K', !a || !P.sel, false, 'key-round'], ['Auto-key', () => { setSetting('autokey', !SET.autokey); emit('keys'); TL.root && $('#tlRec', TL.root).classList.toggle('on', !!SET.autokey); }, '', false, !!SET.autokey, 'circle-dot'], null,
    ['Go to the start', () => setTime(0), 'Home', false, false, 'chevrons-left'], ['Go to the end', () => a && setTime(a.length), 'End', !a, false, 'chevrons-right'], ['Previous key', () => gotoKey(-1), ',', !a, false, 'chevron-left'], ['Next key', () => gotoKey(1), '.', !a, false, 'chevron-right'], null,
    ['New animation…', () => newAnimDialog(), '', false, false, 'plus'], ['Delete this animation…', async () => (await import('./animmanage.js')).deleteCurrent(), '', !a, false, 'trash-2'],
    ['Manage animations…', async () => (await import('./animmanage.js')).manageAnimations(), '', !P.doc?.anims?.length, false, 'list-checks'], ['Zoom the timeline to fit', () => zoomToFit(), '', !a, false, 'scan'], null,
    ['Undo', () => doUndo(), 'Ctrl+Z', !P.undo.length, false, 'undo-2'], ['Redo', () => doRedo(), 'Ctrl+Shift+Z', !P.redo.length, false, 'redo-2']]);
}
function viewMenu(btn) {
  menuAt(btn, [
    ['3D view', () => setDim('3d'), 'Ctrl+F2', false, VP.dim === '3d', 'box'], ['2D view', () => setDim('2d'), 'Ctrl+F1', false, VP.dim === '2d', 'image'], null,
    ['Simple view', () => A.setAdvanced(false), '', false, !SET.advanced, 'circle'], ['Advanced view', () => A.setAdvanced(true), '', false, !!SET.advanced, 'circle-dot'], null,
    ['Frame the selection', () => frameSelected(), 'F', false, false, 'scan'], ['Front view', () => viewAxis('front'), '1', VP.dim !== '3d', false, 'square'], ['Right view', () => viewAxis('right'), '3', VP.dim !== '3d', false, 'square'], ['Top view', () => viewAxis('top'), '7', VP.dim !== '3d', false, 'square'],
    ['Orthographic', () => setOrtho(!VP.ortho), '5', VP.dim !== '3d', VP.ortho, 'grid-3x3'], ['Grid', () => { VP.grid = !VP.grid; invalidate(); }, '', false, VP.grid, 'grid-2x2'], ['Bones', () => { VP.bones = !VP.bones; invalidate(); }, '', false, VP.bones, 'bone'], ...BONE_STYLES.map(([k, l]) => ['Bones: ' + l, () => { VP.boneStyle = k; VP.bones = true; invalidate(); }, '', false, VP.boneStyle === k, 'bone']), null,
    ['Status bar', () => { setSetting('status_bar', SET.status_bar === false); document.body.classList.toggle('noStatus', SET.status_bar === false); invalidate(); }, '', false, SET.status_bar !== false, 'panel-bottom'],
    ['Start window', () => startWindow(A), '', false, false, 'app-window'], ['Manual', () => openDocs('start'), 'F1', false, false, 'book-open'], ['Preferences…', () => preferences(A), 'Ctrl+,', false, false, 'settings']]);
}
A.setAdvanced = (on) => { setSetting('advanced', !!on); document.body.classList.toggle('advanced', !!on); $('#advBtn').classList.toggle('on', !!on); $('#advBtn span').textContent = on ? 'Advanced' : 'Simple'; emit('props'); emit('change', 'view'); toast(on ? 'Advanced view: every property and track option' : 'Simple view'); };
A.settingsChanged = (k) => { if (k === 'status_bar') document.body.classList.toggle('noStatus', SET.status_bar === false); if (k === 'tooltips') document.body.classList.toggle('noTips', SET.tooltips === false); if (/^snap/.test(k)) setTool(VP.tool); emit('props'); };
A.theme = () => openTheme(); A.reload = () => location.reload();

// ---------------------------------------------------------------- the viewport bar
function viewportBar() {
  setInstanceGetter((o) => entryOf(o)?.inst); MIRRORED.on = !!SET.mirror_pose;
  const bar = $('.vtbar');
  bar.innerHTML = `<div class="seg dimseg" data-doc="view-2d"><button data-dim="2d" title="2D view: pictures and puppets in pixels, Y down, like Godot's 2D editor (Ctrl+F1)">2D</button><button data-dim="3d" title="3D view: models and bones (Ctrl+F2)">3D</button></div>
    <div class="seg toolseg" data-doc="tools"><button class="icb" data-tool="select" title="Select (Q): click nodes without a gizmo">${ic('mouse-pointer-2', 15)}</button><button class="icb" data-tool="move" title="Move (W)">${ic('move', 15)}</button><button class="icb" data-tool="rotate" title="Rotate (E)">${ic('rotate-cw', 15)}</button><button class="icb" data-tool="scale" title="Scale (R)">${ic('scaling', 15)}</button><button class="icb" data-tool="bone" data-doc="rig-2d" title="Bone tool (B). 3D: build or edit the selected model\'s skeleton (Edit skeleton). 2D: draw bones on the selected picture; it becomes a puppet mesh that the bones bend. Drag from a bone's tail to chain the next bone (like Blender's extrude); Alt+drag a joint to move it.">${ic('bone', 15)}</button></div>
    <span class="rig2d" data-doc="rig-2d"><button class="icb" data-ik title="IK: dragging the tail of a bone bends the whole chain to reach the mouse (Ctrl while dragging = the opposite). Off: the tail rotates only that bone.">IK</button><input type="number" min="2" max="6" step="1" data-chain title="IK chain length: how many bones the IK bends (the bone and its parents)"><button class="icb" data-mesh title="Show the puppet mesh of the selected picture">${ic('grid-2x2', 15)}</button><button class="icb" data-weights title="Weights: colour the selected picture by the selected bone's influence (blue = none, red = full)">${ic('flame', 15)}</button></span>
    <button class="icb" data-space title="Gizmo axes: Local (the node's own) or Global (the world's)" data-doc="tools"></button>
    <button class="icb" data-snap title="Snap the gizmo to steps (set them in Preferences ▸ Animation)" data-doc="snap">${ic('magnet', 15)}</button><button class="icb" data-wpaint data-doc="weight-paint" title="Weight painting (3D): see the selected bone's influence and paint it (Ctrl subtracts, Shift smooths). Ctrl+A over the view selects the whole skeleton">${ic('paintbrush', 15)}</button><button class="icb" data-mirror data-doc="mirror-pose" title="Mirror posing: turning a bone also turns its partner on the other side the mirrored way (LeftArm ↔ RightArm, UpperArmL ↔ UpperArmR), and keys it too">${ic('flip-horizontal-2', 15)}</button>
    <button class="icb" data-vmenu title="View: frame the selection, front / right / top views, orthographic" data-doc="viewport">${ic('eye', 15)} View ▾</button>
    <button class="icb" data-grid title="Show the grid">${ic('grid-2x2', 15)}</button><button class="icb" data-rest title="Rest view: show the bind pose (no animation) / Posed view (the animation at the playhead)" data-doc="bones">${ic('person-standing', 15)}</button><button class="icb" data-bstyle title="Bone style: Classic (chunky) → Lean → High-visibility joints → Lines (2D and 3D)" data-doc="bones">${ic('diamond', 15)}</button><button class="icb" data-bones title="Show the bones of models (click near a joint to select its bone)" data-doc="bones">${ic('bone', 15)}</button>
    <span class="spacer"></span><span class="tiny vtime" title="Playhead time and animation"></span>`;
  $$('[data-dim]', bar).forEach(b => b.onclick = () => setDim(b.dataset.dim)); $$('[data-tool]', bar).forEach(b => b.onclick = () => (b.dataset.tool === 'bone' && VP.dim === '3d') ? editSkeleton3D() : setTool(b.dataset.tool));
  $('[data-space]', bar).onclick = () => { VP.space = VP.space === 'local' ? 'world' : 'local'; setTool(VP.tool); paintBar(); };
  $('[data-snap]', bar).onclick = () => { VP.snap = !VP.snap; setTool(VP.tool); paintBar(); };
  $('[data-vmenu]', bar).onclick = (e) => viewMenu(e.currentTarget);
  $('[data-grid]', bar).onclick = () => { VP.grid = !VP.grid; invalidate(); paintBar(); };
  $('[data-wpaint]', bar).onclick = () => { VP.paint = !VP.paint; if (VP.paint) { VP.weights = true; if (VP.tool !== 'select') setTool('select'); if (!P.sel?.inner && !VP.allBones) toast('Weight painting: click a bone (or Ctrl+A for the whole skeleton), then paint on the skin'); } else VP.weights = false; invalidate(); paintBar(); emit('props'); };
  $('[data-mirror]', bar).onclick = () => { MIRRORED.on = !MIRRORED.on; setSetting('mirror_pose', MIRRORED.on); paintBar(); toast(MIRRORED.on ? 'Mirror posing on: bones with a partner on the other side move it too' : 'Mirror posing off'); };
  $('[data-ik]', bar).onclick = () => { VP.ik = !VP.ik; paintBar(); }; $('[data-chain]', bar).onchange = (e) => { VP.ikChain = Math.max(2, Math.min(6, +e.target.value || 2)); };
  $('[data-bstyle]', bar).onclick = () => toast('Bones: ' + cycleBoneStyle());
  $('[data-rest]', bar).onclick = () => { VP.rest = !VP.rest; invalidate(); paintBar(); toast(VP.rest ? 'Rest view: the bind pose (animation hidden, keys are not changed)' : 'Posed view: the animation at the playhead'); };
  $('[data-mesh]', bar).onclick = () => { VP.mesh = !VP.mesh; invalidate(); paintBar(); emit('props'); }; $('[data-weights]', bar).onclick = () => { VP.weights = !VP.weights; invalidate(); paintBar(); emit('props'); }; $('[data-bones]', bar).onclick = () => { VP.bones = !VP.bones; invalidate(); paintBar(); };
  on('dim', paintBar); on('tool', paintBar); on('time', paintBar); on('change', paintBar); on('joints', paintBar); on('select', paintBar); paintBar();
}
function paintBar() {
  const bar = $('.vtbar'); if (!bar) return; $$('[data-dim]', bar).forEach(b => b.classList.toggle('on', VP.dim === b.dataset.dim)); const editing3 = VP.dim === '3d' && !!jointStateNow();   /* 3D: the bone tool is Edit skeleton, which does not change VP.tool */
  $$('[data-tool]', bar).forEach(b => b.classList.toggle('on', b.dataset.tool === 'bone' ? VP.tool === 'bone' || editing3 : VP.tool === b.dataset.tool && !editing3));
  const sp = $('[data-space]', bar); sp.innerHTML = `${ic(VP.space === 'local' ? 'locate-fixed' : 'globe', 15)} ${VP.space === 'local' ? 'Local' : 'Global'}`; sp.style.display = VP.dim === '3d' ? '' : 'none';
  $('[data-snap]', bar).classList.toggle('on', VP.snap); $('[data-grid]', bar).classList.toggle('on', VP.grid); $('[data-bones]', bar).classList.toggle('on', VP.bones); $('[data-rest]', bar).classList.toggle('on', !!VP.rest); $('[data-bones]', bar).style.display = ''; $('[data-tool=bone]', bar).style.display = ''; $('.rig2d', bar).style.display = VP.dim === '2d' ? '' : 'none';
  $('[data-mirror]', bar).classList.toggle('on', MIRRORED.on); $('[data-wpaint]', bar).classList.toggle('on', !!VP.paint); $('[data-wpaint]', bar).style.display = VP.dim === '3d' ? '' : 'none'; $('[data-ik]', bar).classList.toggle('on', VP.ik); $('[data-chain]', bar).value = VP.ikChain; $('[data-mesh]', bar).classList.toggle('on', VP.mesh); $('[data-weights]', bar).classList.toggle('on', VP.weights);
  const a = currentAnim(); $('.vtime', bar).textContent = a ? `${a.name} · ${TL.frames ? Math.round(P.time * fpsOf()) + ' f' : P.time.toFixed(2) + ' s'}` : 'no animation'; status();
}

// ---------------------------------------------------------------- workspaces + Customize Theme
function useWorkspace(id, first = false) {
  const w = LY.wsDef(id) || LY.wsDef('layout');
  if ((w.gated || w.editor === 'mocap') && !mocapAvailable()) {
    if (!first) choose('Mocap is disabled', `The local motion-capture model is not installed, so the Mocap workspace is not available. Install it in Preferences ▸ Motion capture: it runs on this computer, with no API calls.`, [['c', 'Cancel'], ['p', 'Open Preferences', true]]).then(r => { if (r === 'p') preferences(A, 'mocap'); });
    if (!first) return; id = 'layout';
  }
  if (themeOn) closeTheme(true);
  ws = (LY.wsDef(id) || LY.wsDef('layout')).id; const ed = LY.wsDef(ws).editor; document.body.classList.toggle('ed-mocap', ed === 'mocap'); document.body.classList.toggle('ed-tree', ed === 'tree'); if (ed !== 'tree') stopPreview(); else requestAnimationFrame(() => { treeShown(); frameTree(); });
  // the Director works on a cutscene; every other workspace on a character's own clip (a cutscene never stays open there)
  const was = P.ws; P.ws = ws; if (P.doc) { const cur = P.doc.anims.find(a => a.name === P.doc.current);
    if (ws === 'director' && was !== 'director') { if (SOLO.id) { P.soloBefore = SOLO.id; setSoloNow(null); }   /* a cutscene shows every actor: no kit view there */
      if (cur && !cur.cutscene) P.lastClip = cur.name; const cs = P.doc.anims.filter(a => a.cutscene), to = cs.find(a => a.name === P.lastCut) || cs[0]; if (to) { P.doc.current = to.name; emit('change', 'anim'); } }
    if (ws !== 'director' && was === 'director') import('./director.js').then(Dm => Dm.leaveDirector());
    if (ws !== 'director' && was === 'director' && P.soloBefore) { if (P.doc.objects.some(o => o.id === P.soloBefore)) setSoloNow(P.soloBefore); P.soloBefore = null; }
    if (ws !== 'director' && cur?.cutscene) { P.lastCut = cur.name; const L = clipsFor(), to = L.find(a => a.name === P.lastClip) || L.find(a => /idle/i.test(a.name)) || L[0]; P.doc.current = to?.name || null; emit('change', 'anim'); } }
  LY.applyLayout(ws, ed); LY.renderTabs(ws, false); setSetting('last_ws', ws); status(); invalidate(); requestAnimationFrame(() => { invalidate(); emit('change', 'view'); });
}
function openTheme() { if (themeOn) return; prevWs = ws; themeOn = true; document.body.classList.add('themews'); document.body.classList.remove('noRight'); const el = $('#themePanel'); el.hidden = false; renderTheme(el, () => closeTheme()); LY.renderTabs(ws, true); invalidate(); }
function closeTheme(silent) { themeOn = false; document.body.classList.remove('themews'); $('#themePanel').hidden = true; $('#themePanel').innerHTML = ''; if (!silent) { LY.applyLayout(prevWs, LY.wsDef(prevWs)?.editor || 'stage'); LY.renderTabs(ws, false); } invalidate(); emit('theme'); }

// ---------------------------------------------------------------- status bar + title
const HINTS = { layout: 'Left drag orbit · right drag pan · wheel zoom · click select · double-click a part or bone · Q W E R tools · F frame · K keys · Ctrl+I import',
  rigging: 'Select a model › Auto-rig… · double-click a joint to pick a bone · W + IK drags a hand or foot with its limb · Weights shows the skin',
  animate: 'Space play · Shift+D from the start · S stop · K insert keys · drag keys · Ctrl+wheel zoom the timeline · right-click a key for easing',
  mocap: 'Open a video: it follows the playhead · Space play · Home start' };
let msgT = null;
export function status(msg) { const f = $('footer'); if (!f) return; if (msg) { f.textContent = msg; clearTimeout(msgT); msgT = setTimeout(() => status(), 4000); return; } if (!msgT || f.dataset.hold) f.textContent = themeOn ? 'Pick a theme or change any colour: the whole window updates live' : (HINTS[ws] || HINTS.layout) + (VP.dim === '2d' ? ' · 2D: middle/right drag pan, wheel zoom' : ''); msgT = null; }
function title() { const n = P.doc?.name || 'Untitled'; $('#projName').textContent = n; $('#saveState').textContent = P.dirty ? '●' : ''; $('#saveState').classList.toggle('dirty', P.dirty); $('#saveState').dataset.tip = P.dirty ? 'Unsaved changes (Ctrl+S saves)' : 'Saved';
  const t = `${P.dirty ? '* ' : ''}${n} — Spatula`; document.title = t; NATIVE?.setTitle(t); }

// ---------------------------------------------------------------- events from the panels
const audioCache = new Map(); let actx = null;
const SOUNDS = new Set();
async function playSound(track, key, from) { if (!key.stream || !BLOBS.get(key.stream)) return; try { actx ||= new AudioContext(); if (actx.state === 'suspended') actx.resume(); let buf = audioCache.get(key.stream); if (!buf) { buf = await actx.decodeAudioData(BLOBS.get(key.stream).slice().buffer); audioCache.set(key.stream, buf); }
  if (!TL.playing) return; const s = actx.createBufferSource(); s.buffer = buf; s.connect(actx.destination); const st = (key.start || 0) + from, end = key.end ? buf.duration - key.end : buf.duration; if (end - st <= 0.01) return;
  s.start(0, st, end - st); SOUNDS.add(s); s.onended = () => SOUNDS.delete(s); } catch (err) { status('Cannot play the sound: ' + err.message); } }
function wireEvents() {
  on('dirty', title); on('change', title); on('title', title);
  on('toast', (m, k) => toast(m, k));
  on('open-prefs', (tab) => preferences(A, tab));
  // the starter animation libraries that ship with the program go into the library once (no download)
  if (NATIVE) setTimeout(() => import('./packs.js').then(m => m.installStarters()).then(n => { if (n) emit('library'); if (n) toast(`${n} starter animation librar${n > 1 ? 'ies' : 'y'} added to your library (Kits panel ▸ Library)`); }).catch(() => { }), 3000);
  // selecting a part of another character makes it the working one: its own clips and Animation Tree come in
  on('select', () => { const r = rootOf(selected()); if (r && (r.type === 'model' || r.type === 'sprite' || P.doc.objects.some(x => x.parent === r.id)) && useCharacter(r.id)) { emit('change', 'tree'); emit('change', 'anim'); } });
  on('import', () => importDialog()); on('add-asset', async (id) => { const o = await addAssetNode(id); if (o) { setDim(is2D(o) ? '2d' : '3d'); } });
  on('insert-keys', () => { const o = selected(); if (!o) return toast('Select a node first'); if (!currentAnim()) return toast('Make an animation first (Animation panel › Animation ▾ › New)', 'warn');
    checkpoint('Insert keys'); const n = insertTransformKeys({ obj: o, inner: P.sel.inner || '' }); markDirty('anim'); emit('keys'); status(`${n} keys inserted at ${P.time.toFixed(2)} s`); });
  on('delete-keys', () => deleteKeys());
  // right-click in the viewport: how bones are shown (with the node's own menu when something is under the mouse)
  const boneItems = () => { const set = (f) => () => { f(); invalidate(); paintBar(); }; return [['Bones: Blender-style (classic)', set(() => { VP.boneStyle = 'octa'; VP.bones = true; }), '', false, VP.boneStyle === 'octa', 'diamond'], ['Bones: Stick', set(() => { VP.boneStyle = 'stick'; VP.bones = true; }), '', false, VP.boneStyle === 'stick', 'minus'],
      ['Bones: High-visibility joints', set(() => { VP.boneStyle = 'joints'; VP.bones = true; }), '', false, VP.boneStyle === 'joints', 'circle-dot'], ['Bones: Lines', set(() => { VP.boneStyle = 'lines'; VP.bones = true; }), '', false, VP.boneStyle === 'lines', 'slash'], null,
      [VP.bones ? 'Hide bones' : 'Show bones', set(() => { VP.bones = !VP.bones; }), '', false, false, VP.bones ? 'eye-off' : 'eye'],
      ['In Front (X-Ray): bones over the mesh', set(() => { VP.boneFront = !VP.boneFront; }), '', false, VP.boneFront, 'scan-eye'],
      [VP.rest ? 'Posed view' : 'Rest view (bind pose)', set(() => { VP.rest = !VP.rest; }), '', false, false, 'person-standing']]; };
  on('viewport-menu', (e) => { const o = selected(); if (o) return nodeMenu(e, o, P.sel.inner || '', boneItems()); menu(e, [...boneItems(), null, ['Import a model or picture…', () => importDialog(), 'Ctrl+I', false, false, 'file-input'], ['Add a Node3D', () => { checkpoint('Add node'); const n = addObject(makeObject('node3d', 'Node3D')); markDirty('objects'); select(n.id); }, '', false, false, 'axis-3d'], ['Add a Node2D', () => { checkpoint('Add node'); const n = addObject(makeObject('node2d', 'Node2D')); markDirty('objects'); select(n.id); setDim('2d'); }, '', false, false, 'circle-dot'], null, ['Frame everything', () => frameSelected(), 'F', false, false, 'scan']]); });
  on('prefs', (tab) => preferences(A, tab));
  // events of method / audio / animation tracks while playing
  on('anim-event', async ({ track, key }) => {
    if (track.type === 'method') status(`▶ ${track.path}.${key.method}(${(key.args || []).map(a => JSON.stringify(a)).join(', ')})`);
    if (track.type === 'animation') status(`▶ ${track.path} plays “${key.anim}” (Godot plays it on that AnimationPlayer)`);
    if (track.type === 'audio') playSound(track, key, 0);
  });
  // pausing stops every sound at once; playing from the middle of a sound starts it at that point
  on('playing', (on_) => { if (on_ && VP.rest) toast('Rest view is on: the characters stay in their rest pose while the animation plays. Switch to Posed view (the person button in the viewport bar) to see it move.', 'warn'); for (const s of SOUNDS) { try { s.stop(); } catch { /* already over */ } } SOUNDS.clear(); if (!on_) return;
    const a = currentAnim(); for (const tr of a?.tracks || []) { if (tr.type !== 'audio' || tr.enabled === false) continue; for (const k of tr.keys) { const len = (P.doc.assets[k.stream]?.meta?.duration || 0) - (k.start || 0) - (k.end || 0); if (P.time > k.t + 1e-3 && P.time < k.t + len) playSound(tr, k, P.time - k.t); } } });
  // a sound moved or trimmed: the keys bound to it (face capture, lip-sync, a clip placed with its sound) follow; keys that were
  // dragged along with it (selected) are not moved twice
  let syncing = false; on('change', (what) => { if (what !== 'anim' || syncing || P.restoring) return; const a = currentAnim(); if (!a?.links?.length) return;
    const sel = new Set((P.selKeys || []).map(k => k.track + '|' + (+k.t).toFixed(4))); syncing = true;
    try { if (syncLinks(a, (tr, k) => sel.has(tr.id + '|' + k.t.toFixed(4)))) { markDirty('anim'); emit('keys'); } } finally { syncing = false; } });
  on('dim-for', (o) => setDim(is2D(o) ? '2d' : '3d'));
  on('set-tool', (t) => { if (t === 'bone') setDim('2d'); setTool(t); });
}

// ---------------------------------------------------------------- keyboard (standard programs + Godot's animation keys)
function wireKeys() {
  addEventListener('keydown', (e) => {
    if ($('#askModal.open, #bigModal.open, #splash.open, #tour.on, #docsModal.open')) return;
    if (grabbingNow()) return;   // a grab / rotate / scale owns the keyboard (typed numbers, Backspace, Delete)
    const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
    if (k === 'f1' && !c) { e.preventDefault(); openDocs('start'); return; }
    if (c && k === 'f1') { e.preventDefault(); setDim('2d'); return; } if (c && k === 'f2') { e.preventDefault(); setDim('3d'); return; }
    if (c && k === 's') { e.preventDefault(); save(e.shiftKey); return; } if (c && k === 'o') { e.preventDefault(); open(); return; } if (c && k === 'n') { e.preventDefault(); startWindow(A); return; }
    if (c && k === 'i') { e.preventDefault(); importDialog(); return; } if (c && k === 'e') { e.preventDefault(); if (e.altKey) sheetDialog(); else if (e.shiftKey) exportDialog(); else quickExport(); return; } if (c && k === ',') { e.preventDefault(); preferences(A); return; }
    if (c && /^[1-9]$/.test(k)) { const w = LY.allWorkspaces()[+k - 1]; if (w) { e.preventDefault(); useWorkspace(w.id); } return; }
    if (c && k === '[') { e.preventDefault(); LY.toggleDock('L'); return; } if (c && k === ']') { e.preventDefault(); LY.toggleDock('R'); return; }
    if (typing(e)) return;
    if (c && (k === 'z' || k === 'y')) { e.preventDefault(); if (k === 'y' || e.shiftKey) doRedo(); else doUndo(); return; }
    if (c && k === 'd') { e.preventDefault(); const o = selected(); if (o && !P.sel.inner) duplicateNode(o); return; }
    // Ctrl+A over the 3D view: the whole skeleton of the character being worked on (its Kits piece, else the selected one), to see
    // every bone's weights at once and paint or smooth them without picking bones one by one
    if (c && k === 'a' && VP.dim === '3d' && VP.hover) { e.preventDefault(); let o = (SOLO.id && obj(SOLO.id)) || selected(); while (o && o.type !== 'model' && o.parent) o = obj(o.parent);
      if (!o?.rig3d?.bones?.length) return toast('Ctrl+A selects the whole skeleton of a rigged character (auto-rig or Edit skeleton): select or isolate one first', 'warn');
      select(o.id); VP.allBones = true; VP.weights = true; invalidate(); paintBar(); emit('props'); return toast(`All ${o.rig3d.bones.length} bones of ${o.name}: each bone has its own colour. Paint: a stroke paints the bone leading where it starts, Shift smooths every bone at once. Click a bone or anything else to leave.`); }
    if (c) return;
    if (k === ' ') { e.preventDefault(); if (e.shiftKey) transport('start'); else togglePlay(); return; }
    if (k === 'd' && e.shiftKey) return transport('start'); if (k === 'a' && e.shiftKey) return transport('revend');
    // Blender keys over the viewport: R rotate, S scale (elsewhere R is the Scale tool and S stops, as in Godot); X deletes
    if ((k === 'r' || k === 's') && !e.shiftKey && !e.altKey && VP.hover && P.sel && startModal(k === 'r' ? 'rotate' : 'scale')) return;
    if (k === 'x' && !e.shiftKey && !e.altKey) { if (P.selKeys.length) return deleteKeys(); const o = selected(); if (o && !P.sel.inner) deleteNodeAsk(o); return; }
    if (k === 'd') return transport('play'); if (k === 'a') return transport('rev'); if (k === 's') return stop();
    if (k === 'k' || k === 'i') return emit('insert-keys');
    if (k === 'g' && !e.ctrlKey && !e.metaKey && !e.altKey) { if (!startGrab()) toast('Select something to grab first (a node, or a joint in the 3D view)'); return; }
    if (k === 'q') return setTool('select'); if (k === 'w') return setTool('move'); if (k === 'e') return setTool('rotate'); if (k === 'r') return setTool('scale');
    if (k === 'b' && !e.ctrlKey && !e.metaKey) return VP.dim === '2d' ? setTool('bone') : editSkeleton3D();
    if (k === 't') return toolMenu(); if (k === 'f') return frameSelected();
    if (k === 'home') return setTime(0); if (k === 'end') { const a = currentAnim(); if (a) setTime(a.length); return; }
    if (k === ',') return gotoKey(-1); if (k === '.') return gotoKey(1);
    if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); stop(); const st = currentAnim()?.step || 1 / fpsOf(); setTime(Math.max(0, +(P.time + (k === 'arrowleft' ? -st : st)).toFixed(6))); return; }
    if (VP.dim === '3d' && ['1', '3', '7'].includes(k)) return viewAxis({ 1: 'front', 3: 'right', 7: 'top' }[k], e.altKey); if (k === '5' && VP.dim === '3d') return setOrtho(!VP.ortho);
    if (k === 'f2') { const o = selected(); if (o && !P.sel.inner) ask('Rename node', [{ label: 'Name', value: o.name }], 'Rename').then(r => { if (r && r[0].trim()) { checkpoint('Rename'); renameObject(o, r[0].trim()); markDirty('objects'); } }); return; }
    if (k === 'delete' || k === 'backspace') { if (P.selKeys.length) return deleteKeys(); const o = selected(); if (o && !P.sel.inner) deleteNodeAsk(o); else if (o && R2.boneByPath(o.rig, P.sel.inner)) deleteBone2D(o, P.sel.inner); return; }
    if (k === 'escape') { if (P.selKeys.length) { P.selKeys = []; emit('keysel'); emit('keys'); } else if (P.sel) select(null); }
  });
}
// the bone tool in 3D: Edit skeleton for the selected model (build one by hand, or fix the auto-rig's)
async function editSkeleton3D() { { const V = await import('./viewport.js'); if (V.jointState()) { V.stopJoints(); return toast('Left Edit skeleton: the bones stay as a draft until you bind them (Rig panel), B comes back'); } } let o = selected(); while (o && o.type !== 'model' && o.parent) o = obj(o.parent);
  if (!o || o.type !== 'model') return toast('Select a 3D model first: the bone tool then builds or edits its skeleton', 'warn');
  const V = await import('./viewport.js'); if (!V.startJoints(o)) return toast(`${o.name} came with its own skeleton (or is still loading): its bones are edited in the program that made it`, 'warn');
  (await import('./layout.js')).showPanel('rig', true); toast('Edit skeleton: drag on the body to draw a bone, click a dot to select a joint (G or the gizmo moves it), E extrudes · B leaves · Rig panel ▸ Bind with automatic weights'); }
function toolMenu() { const r = $('#vp').getBoundingClientRect(); menu({ clientX: r.left + 40, clientY: r.top + 40 }, [['Select', () => setTool('select'), 'Q', false, VP.tool === 'select', 'mouse-pointer-2'], ['Move', () => setTool('move'), 'W', false, VP.tool === 'move', 'move'], ['Rotate', () => setTool('rotate'), 'E', false, VP.tool === 'rotate', 'rotate-cw'], ['Scale', () => setTool('scale'), 'R', false, VP.tool === 'scale', 'scaling'], ...(VP.dim === '2d' ? [['Bone (2D rigging)', () => setTool('bone'), 'B', false, VP.tool === 'bone', 'bone']] : []), null, ['Snap', () => { VP.snap = !VP.snap; setTool(VP.tool); }, '', false, VP.snap, 'magnet']]); }
/** delete a 2D bone (its children stay where they are) and the tracks that moved it */
function deleteBone2D(o, inner) {
  const rig = o.rig, b = R2.boneByPath(rig, inner); if (!b) return; checkpoint('Delete bone'); const before = R2.allBonePaths(rig), base = objectPath(o) + '/' + inner;
  R2.deleteBone(o, b); renamePaths(o, before); for (const a of P.doc.anims) a.tracks = a.tracks.filter(tr => !(tr.path === base || tr.path.startsWith(base + ':'))); if (o.nodes) delete o.nodes[inner];
  select(o.id); markDirty('rig'); toast(`Bone “${b.name}” deleted`);
}
function doUndo() { stop(); const l = undo(); if (l) status('Undo: ' + l); else toast('Nothing to undo'); }
function doRedo() { stop(); const l = redo(); if (l) status('Redo: ' + l); else toast('Nothing to redo'); }

// ---------------------------------------------------------------- files
function addRecent(path, name) { if (!path) return; setSetting('recent', [{ path, name, time: Date.now() }, ...(SET.recent || []).filter(r => r.path !== path)].slice(0, 15)); }
/** true when it is fine to replace the open project */
async function confirmDiscard(verb) {
  if (!P.dirty) return true; const r = await saveChangesDialog(P.doc.name, verb);
  if (r === 'cancel') return false; if (r === 'save') return await save();
  await writeRecovery(); return true;            // "Don't save" still keeps a recovery copy
}
/** the working state that goes into the project file with the scene: workspace, view, selection, playhead, and the Mocap clip */
const mocapAsset = new WeakMap();
async function stashSession() {
  if (!P.doc) return; const M = await import('./mocap.js'); const snap = M.mocapSnapshot();
  P.doc.session = { workspace: ws, dim: VP.dim, selection: P.sel || null, time: +(+P.time || 0).toFixed(4), current: P.doc.current, view: getViewState() };
  const old = P.doc.mocap?.video;
  if (!snap) { if (old) { delete P.doc.assets[old]; BLOBS.delete(old); } delete P.doc.mocap; return; }
  let id = mocapAsset.get(snap.blob); if (!id || !P.doc.assets[id]) { if (old) { delete P.doc.assets[old]; BLOBS.delete(old); } id = newId('a'); const ext = (snap.name.match(/\.(\w+)$/) || [, 'webm'])[1].toLowerCase();
    const bytes = new Uint8Array(await snap.blob.arrayBuffer()); P.doc.assets[id] = { name: snap.name, kind: 'video', file: `assets/${id}.${ext}`, size: bytes.length, meta: { mocap: true } }; BLOBS.set(id, bytes); mocapAsset.set(snap.blob, id); }
  const { blob, ...rest } = snap; void blob; P.doc.mocap = { ...rest, video: id };
}
/** after opening a project: back to the workspace, view, selection, playhead and Mocap clip it was saved with */
async function restoreSession(doc) {
  const s = doc.session, M = await import('./mocap.js');
  const mv = doc.mocap?.video && BLOBS.get(doc.mocap.video); M.mocapRestore(mv ? doc.mocap : null, mv ? new Blob([mv]) : null);
  if (!s) return; if (s.workspace && LY.wsDef(s.workspace)) useWorkspace(s.workspace); if (s.dim) setDim(s.dim);
  if (s.current && doc.anims.some(a => a.name === s.current)) doc.current = s.current; if (s.selection?.id && obj(s.selection.id)) select(s.selection.id, s.selection.inner || '');
  if (typeof s.time === 'number') setTime(s.time); setTimeout(() => setViewState(s.view), 450);
}
function loadDoc(doc, blobs, path, dirty = false) {
  stop(); BLOBS.clear(); for (const [k, v] of blobs) BLOBS.set(k, v); clearModelCache(); clearTextureCache(); audioCache.clear();
  setDoc(doc, path); if (dirty) markDirty('all'); setDim(doc.dim || '3d'); syncViewport(); setTimeout(() => { if (!doc.session?.view) { frameSelected(); zoomToFit(); } }, 400); title(); restoreSession(doc);
}
A.newProject = async (template = '3d') => {
  if (!(await confirmDiscard('starting a new project'))) return false; stop(); BLOBS.clear(); clearModelCache(); clearTextureCache();
  setDoc(newDoc(template)); import('./mocap.js').then(M => M.mocapRestore(null)); setSetting('last_template', template); setDim(template === '2d' ? '2d' : '3d'); setTimeout(() => { frameSelected(); zoomToFit(); }, 100); title();
  toast(template === '2d' ? 'New 2D puppet: import pictures (.png, layered .psd .procreate .ai .ora) with Ctrl+I' : template === '3d' ? 'New 3D project: import a model (.glb, .gltf, .fbx, .wsk) with Ctrl+I' : 'New empty project'); return true;
};
async function open() {
  const f = await fileDialog({ mode: 'open', title: 'Open a project or import files', filters: [['Spatula projects and files', ['spat', ...IMPORT_EXT, 'skit', 'sanim', 'uitheme']], ['Spatula projects', ['spat']], ['Kits and animation packs', ['skit', 'sanim']]] });
  if (f.cancel) return; if (f.file) return dropFiles([f.file]); return openPaths([f.path]);
}
A.open = open; A.openPath = (p) => openPath(p); A.openBytes = (n, b) => openBytes(n, b);
async function openPath(path) {
  let bytes; try { bytes = await NATIVE.readFile(path); } catch (e) { toast(`Could not open ${path}: ${e.message}`, 'warn'); setSetting('recent', (SET.recent || []).filter(r => r.path !== path)); return; }
  return openBytes(path.split(/[\\/]/).pop(), bytes, path);
}
async function openBytes(name, bytes, path = null) {
  const ext = extOf(name);
  if (ext === 'uitheme' || (ext === 'json' && /theme/i.test(name))) { await importThemeFile(new File([bytes], name)); return; }
  if (ext === 'skit' || ext === 'sanim') return openKitBytes(bytes, name);
  if (ext !== 'spat') return importBytes([{ name, bytes }]);
  if (!(await confirmDiscard('opening another project'))) return;
  try { const { doc, blobs, missing } = decodeSpat(bytes); loadDoc(doc, blobs, path); if (path) addRecent(path, doc.name); if (missing.length) toast(`Some files are missing inside the project: ${missing.join(', ')}`, 'warn'); else toast(`Opened “${doc.name}”`); }
  catch (e) { toast(e.message, 'warn'); }
}
async function openPaths(paths) { const spat = paths.filter(p => /\.spat$/i.test(p)), themes = paths.filter(p => /\.uitheme$/i.test(p)), rest = paths.filter(p => !/\.(spat|uitheme)$/i.test(p));
  for (const t of themes) await openPath(t); if (spat[0]) await openPath(spat[0]); if (rest.length) { const files = []; for (const p of rest) { try { files.push({ name: p.split(/[\\/]/).pop(), bytes: await NATIVE.readFile(p), path: p }); } catch (e) { toast(e.message, 'warn'); } } importBytes(files); } }
/** Ctrl+S: asks for a name and place the first time, then updates the same file. Resolves true when saved. */
async function save(as = false) {
  if (!P.doc) return false; let path = P.path;
  if (!path || as) {
    await stashSession(); if (!NATIVE) { download(new Blob([encodeSpat(P.doc)]), safeName(P.doc.name) + '.spat'); markSaved(null); title(); toast('Project downloaded'); return true; }
    const f = await fileDialog({ mode: 'save', title: as ? 'Save the project as' : 'Save the project', name: safeName(P.doc.name) + '.spat', filters: [['Spatula project', ['spat']]] }); if (!f.path) return false;
    path = /\.spat$/i.test(f.path) ? f.path : f.path + '.spat';
    if (!P.path || as) { const base = path.split(/[\\/]/).pop().replace(/\.spat$/i, ''); if (P.doc.name === 'Untitled' || as) P.doc.name = base; }
  }
  try { await stashSession(); await NATIVE.writeFile(path, encodeSpat(P.doc)); } catch (e) { toast('Could not save: ' + e.message, 'warn'); return false; }
  markSaved(path); addRecent(path, P.doc.name); NATIVE.recoveryClear(); title(); status('Saved ' + path); return true;
}
A.save = save;
async function importDialog() {
  const f = await fileDialog({ mode: 'open', title: 'Import models, pictures, layered pictures or sounds', multi: true, filters: [['Models, pictures and sounds', [...IMPORT_EXT, 'bin']], ['3D models', ['glb', 'gltf', 'bin', 'fbx', 'wsk']], ['Pictures', [...IMAGE_EXT, 'ora']], ['Sounds', ['wav', 'ogg', 'mp3']]] });
  if (f.cancel || f.unsupported) return;
  if (f.files) return dropFiles(f.files);
  const files = []; for (const p of f.paths || []) { try { files.push({ name: p.split(/[\\/]/).pop(), bytes: await NATIVE.readFile(p), path: p }); } catch (e) { toast(e.message, 'warn'); } } return importBytes(files);
}
A.importDialog = importDialog;
async function importFolder() {
  const dir = await NATIVE.dialog({ mode: 'folder', title: 'A folder of PNG layers (one picture per body part)' }); if (!dir) return;
  const paths = (await NATIVE.listDir(dir)).filter(p => /\.png$/i.test(p)).sort(); if (!paths.length) return toast('That folder has no .png files', 'warn');
  const files = []; for (const p of paths) files.push({ name: p.split(/[\\/]/).pop(), bytes: await NATIVE.readFile(p) }); return importBytes(files, { groupName: dir.split(/[\\/]/).pop() });
}
async function importBytes(files, opts = {}) {
  for (const f of files.filter(f => /\.(skit|sanim)$/i.test(f.name))) await openKitBytes(f.bytes, f.name);
  if (files.length && files.every(f => /\.(skit|sanim)$/i.test(f.name))) return;
  // files a .gltf points to (its .bin, its textures) come with it, not as pictures of their own
  const siblings = files, used = new Set();
  for (const g of files.filter(f => extOf(f.name) === 'gltf')) try { const j = JSON.parse(new TextDecoder().decode(g.bytes)); for (const x of [...(j.buffers || []), ...(j.images || [])]) if (x.uri && !x.uri.startsWith('data:')) used.add(decodeURIComponent(x.uri).split(/[\\/]/).pop().toLowerCase()); } catch { }
  files = files.filter(f => IMPORT_EXT.includes(extOf(f.name)) && !used.has(f.name.toLowerCase())); opts = { siblings, ...opts }; if (!files.length) return toast('Spatula imports .glb .gltf .fbx .wsk models, .png .jpg .webp pictures, layered .psd .psb .procreate .ai .ora files and .wav .ogg .mp3 sounds', 'warn');
  checkpoint('Import'); status('Importing…');
  try { const { made, msgs } = await importFiles(files, opts); markDirty('objects'); msgs.forEach(m => typeof m === 'string' && toast(m)); const warns = msgs.filter(m => typeof m !== 'string').map(m => m.warn);
    if (warns.length) ask('Import notes', [{ type: 'note', label: 'Spatula imported the file, but some things could not be kept exactly:' }, ...warns.map(w => ({ type: 'note', label: '• ' + w }))], 'OK');
    if (made.length) { const o = obj(made[0]); select(o.id); setDim(is2D(o) ? '2d' : '3d'); toast(`Imported ${files.length} file${files.length > 1 ? 's' : ''}`);
      // frame it once the model is loaded (models load in the background)
      if (o.type === 'model') { let done = false; const off = on('instance', (id) => { if (id === o.id && !done) { done = true; off(); setTimeout(() => { frameSelected(); zoomToFit(); }, 50); } }); setTimeout(() => { if (!done) { done = true; off(); frameSelected(); zoomToFit(); } }, 3000); }
      else setTimeout(() => { frameSelected(); zoomToFit(); }, 200); }
    if (!P.doc.current && P.doc.anims[0]) P.doc.current = P.doc.anims[0].name; }
  catch (e) { toast(e.message, 'warn'); console.error(e); }
  status();
}
async function dropFiles(list) {
  const files = []; let spat = null;
  for (const f of list) { const ext = extOf(f.name); const bytes = new Uint8Array(await f.arrayBuffer());
    if (ext === 'spat') spat = { name: f.name, bytes, path: NATIVE?.pathForFile(f) || null }; else if (ext === 'uitheme') await importThemeFile(f); else files.push({ name: f.name, bytes, path: NATIVE?.pathForFile(f) || null }); }
  if (spat) await openBytes(spat.name, spat.bytes, spat.path); if (files.length) await importBytes(files);
}
A.dropFiles = dropFiles;
function wireDrop() {
  let n = 0; addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { n++; document.body.classList.add('dropping'); } });
  addEventListener('dragleave', () => { if (--n <= 0) { n = 0; document.body.classList.remove('dropping'); } });
  const overVP = (e) => { const v = viewportEl(); return v && v.contains(e.target); };
  addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files') || e.dataTransfer?.types.includes('text/spatula-asset') || (e.dataTransfer?.types.includes('text/spatula-node') && overVP(e))) e.preventDefault(); });
  addEventListener('drop', (e) => { n = 0; document.body.classList.remove('dropping');
    // a 2D actor dragged from the Scene panel onto the 3D view: placed in the 3D scene where it is dropped
    const nid = overVP(e) && e.dataTransfer?.getData('text/spatula-node'); if (nid) { e.preventDefault(); const o = obj(nid); if (!o) return; if (VP.dim !== '3d') return toast('Switch the viewport to 3D, then drop the 2D actor where it should stand', 'warn');
      import('./director.js').then(D => D.placeIn3D(o, false, groundPoint(e.clientX, e.clientY))); return; }
    const aid = e.dataTransfer?.getData('text/spatula-asset'); if (aid) { e.preventDefault(); addAssetNode(aid).then(o => o && setDim(is2D(o) ? '2d' : '3d')); return; }
    if (e.dataTransfer?.files?.length) { e.preventDefault(); dropFiles([...e.dataTransfer.files]); } });
  // it is a program: no browser menu anywhere; text fields get Cut / Copy / Paste / Select all
  addEventListener('contextmenu', (e) => { if (e.defaultPrevented) return; e.preventDefault(); const t = e.target; if (!(t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const sel = t.selectionStart !== t.selectionEnd; menu(e, [['Cut', () => { t.focus(); document.execCommand('cut'); }, 'Ctrl+X', !sel, false, 'scissors'], ['Copy', () => { t.focus(); document.execCommand('copy'); }, 'Ctrl+C', !sel, false, 'copy'], ['Paste', async () => { t.focus(); try { const s = await navigator.clipboard.readText(); document.execCommand('insertText', false, s); } catch { document.execCommand('paste'); } }, 'Ctrl+V', false, false, 'clipboard-paste'], null, ['Select all', () => { t.focus(); t.select(); }, 'Ctrl+A', false, false, 'text-select']]); });
  addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
}
// ---------------------------------------------------------------- recovery + closing
async function writeRecovery() { if (!NATIVE || !P.doc) return; try { await stashSession(); await NATIVE.recoveryWrite(encodeSpat(P.doc), { name: P.doc.name, path: P.path }); } catch (e) { console.warn('recovery', e); } }
function recoveryTimer() { let last = 0; setInterval(() => { if (!P.dirty) return; const s = (+SET.autosave_s || 10) * 1000; if (Date.now() - last < s) return; last = Date.now(); writeRecovery(); }, 1000); }
A.recover = async () => { const bytes = await NATIVE?.recoveryRead(); if (!bytes) return toast('There is no recovery copy', 'warn'); const meta = await NATIVE.recoveryInfo();
  if (!(await confirmDiscard('recovering the last session'))) return; try { const { doc, blobs } = decodeSpat(bytes); loadDoc(doc, blobs, meta?.path || null, true); toast(`Recovered “${doc.name}”: press Ctrl+S to keep it`); } catch (e) { toast('The recovery copy cannot be read: ' + e.message, 'warn'); } };
function wireClose() {
  if (!NATIVE) return; NATIVE.onCloseRequest(async () => {
    if (!P.dirty) { NATIVE.recoveryClear(); return NATIVE.closeNow(); }
    const r = await saveChangesDialog(P.doc.name, 'closing'); if (r === 'cancel') return; if (r === 'save' && !(await save())) return; if (r === 'discard') await writeRecovery(); NATIVE.closeNow(); });
}

// ---------------------------------------------------------------- Claude (MCP): the tools run here, on the open project
async function fxArg(list) { if (!Array.isArray(list)) return []; const F = await import('./sheetfx.js'); return list.filter(e => F.FX[e?.type]).map(e => ({ ...F.newEffect(e.type), ...e, on: e.on !== false })); }
const nodeByPath = (p) => { const r = resolvePath(String(p || '')); if (!r.obj) throw new Error(`no node “${p}” (list_nodes shows the paths)`); return { obj: r.obj, inner: r.inner + (r.sub ? ':' + r.sub : '') }; };
const animArg = (n) => { const a = n ? animByName(n) : currentAnim(); if (!a) throw new Error(n ? `no animation “${n}”` : 'there is no current animation: make one with new_animation'); return a; };
const MCP = {
  spatula_status: async () => ({ data: { app: 'Spatula', version: (await info()).version, project: P.doc.name, file: P.path, unsaved: P.dirty, view: VP.dim, nodes: P.doc.objects.length, current_animation: P.doc.current, autoplay: P.doc.autoplay, time: +P.time.toFixed(4), playing: TL.playing,
    animations: P.doc.anims.map(a => ({ name: a.name, length: a.length, loop: a.loop, tracks: a.tracks.length })), mocap_model_installed: MOCAP.installed, selected: P.sel ? objectPath(obj(P.sel.id)) + (P.sel.inner ? '/' + P.sel.inner : '') : null } }),
  list_nodes: ({ include_inner }) => { const out = P.doc.objects.map(o => ({ path: objectPath(o), type: o.type, godot_type: { node3d: 'Node3D', model: 'Node3D', node2d: 'Node2D', sprite: 'Sprite2D' }[o.type], parent: o.parent ? objectPath(obj(o.parent)) : null, file: o.asset ? P.doc.assets[o.asset]?.name : undefined }));
    if (include_inner) for (const o of P.doc.objects) { const idx = innerIndex(o); if (idx) for (const [k, e] of idx) out.push({ path: objectPath(o) + '/' + k, type: e.kind, inside: objectPath(o) }); } return { data: out }; },
  get_node: ({ path }) => { const t = nodeByPath(path); const props = {}; for (const p of propsOf(t)) props[p] = { value: effectiveValue(t, p), rest: baseValue(t, p) }; if (props.quaternion) props.rotation_degrees = { value: quatToEuler(props.quaternion.value) }; return { data: { path, props } }; },
  set_property: ({ path, property, value, key }) => { const t = nodeByPath(path); let prop = property, v = value; if (prop === 'rotation_degrees' && (t.inner || !is2D(t.obj))) { prop = 'quaternion'; v = eulerToQuat(coerce('vec3', value)); } else if (prop === 'rotation_degrees') { prop = 'rotation'; v = (+value || 0) * Math.PI / 180; }
    if (!propsOf(t).includes(prop)) throw new Error(`“${property}” is not a property of ${path}: ${propsOf(t).join(', ')}`); checkpoint('Claude: ' + prop); const how = writeValue(t, prop, v, { forceKey: !!key }); markDirty('props'); emit('props'); emit('keys'); return { text: how === 'key' ? `Key written at ${P.time.toFixed(3)} s` : 'Rest value changed' }; },
  import_file: async ({ path }) => { if (!NATIVE) throw new Error('desktop app only'); const bytes = await NATIVE.readFile(path); const before = P.doc.objects.length; await importBytes([{ name: path.split(/[\\/]/).pop(), bytes, path }]); return { data: { added: P.doc.objects.slice(before).map(o => objectPath(o)), animations: P.doc.anims.map(a => a.name) } }; },
  list_animations: () => ({ data: P.doc.anims.map(a => ({ name: a.name, length: a.length, loop: a.loop, step: a.step, autoplay: P.doc.autoplay === a.name, current: P.doc.current === a.name, tracks: a.tracks.map(t => ({ type: t.type, path: t.path, interp: t.interp, keys: t.keys.length })) })) }),
  get_animation: ({ name }) => ({ data: clone(animArg(name)) }),
  new_animation: ({ name, length, loop, step }) => { checkpoint('Claude: new animation'); const a = addAnim(name || 'animation', { length: Math.max(0.001, +length || 1), loop: loop || 'none', step: step ?? 0.05 }); setTime(0); markDirty('anim'); return { text: `Animation “${a.name}” created and made current` }; },
  set_animation: ({ name, new_name, length, loop, step, current, autoplay }) => { const a = animArg(name); checkpoint('Claude: animation'); if (new_name) { const n = uniqueAnimName(new_name); if (P.doc.current === a.name) P.doc.current = n; if (P.doc.autoplay === a.name) P.doc.autoplay = n; renameTreeAnim(P.doc.tree, a.name, n); a.name = n; }
    if (length) a.length = Math.max(0.001, +length); if (loop) a.loop = loop; if (step !== undefined) a.step = Math.max(0, +step); if (current) P.doc.current = a.name; if (autoplay !== undefined) P.doc.autoplay = autoplay ? a.name : (P.doc.autoplay === a.name ? null : P.doc.autoplay); markDirty('anim'); return { data: clone({ name: a.name, length: a.length, loop: a.loop, step: a.step }) }; },
  delete_animation: ({ name }) => { const a = animArg(name); checkpoint('Claude: delete animation'); P.doc.anims = P.doc.anims.filter(x => x !== a); if (P.doc.current === a.name) P.doc.current = P.doc.anims[0]?.name || null; if (P.doc.autoplay === a.name) P.doc.autoplay = null; markDirty('anim'); return { text: 'Deleted' }; },
  add_track: ({ animation, type, path, value_type, interpolation, update }) => { const a = animArg(animation); if (!TRACK_TYPES[type]) throw new Error('unknown track type ' + type); if (a.tracks.some(t => t.type === type && t.path === path)) throw new Error('that track already exists');
    checkpoint('Claude: add track'); const tr = newTrack(type, path, value_type || guessVt(type, path), { interp: interpolation, update }); a.tracks.push(tr); markDirty('anim'); return { data: clone(tr) }; },
  insert_keys: ({ animation, type, path, keys }) => { const a = animArg(animation); checkpoint('Claude: keys'); let tr = a.tracks.find(t => t.type === type && t.path === path); if (!tr) { if (!TRACK_TYPES[type]) throw new Error('unknown track type ' + type); tr = newTrack(type, path, guessVt(type, path)); a.tracks.push(tr); }
    for (const k of keys || []) { const t = Math.max(0, +k.t || 0); if (['method', 'audio', 'animation'].includes(type)) { const { t: _, ...rest } = k; setKey(tr, t, undefined, rest); } else if (type === 'bezier') setKey(tr, t, +k.v || 0, { ...(k.in ? { in: k.in } : {}), ...(k.out ? { out: k.out } : {}) }); else { const kk = setKey(tr, t, coerce(tr.vt, tr.vt === 'quat' && Array.isArray(k.v) && k.v.length === 3 ? eulerToQuat(k.v) : k.v)); if (k.e !== undefined) kk.e = +k.e; } if (t > a.length) a.length = t; }
    markDirty('anim'); emit('keys'); return { text: `${(keys || []).length} key(s) on ${type} ${path} (${tr.keys.length} in total)` }; },
  remove_keys: ({ animation, type, path, from, to, all }) => { const a = animArg(animation); const tr = a.tracks.find(t => t.type === type && t.path === path); if (!tr) throw new Error('no such track'); checkpoint('Claude: remove keys');
    if (all) a.tracks = a.tracks.filter(t => t !== tr); else { const lo = +from || 0, hi = to === undefined ? Infinity : +to; tr.keys = tr.keys.filter(k => k.t < lo - 1e-6 || k.t > hi + 1e-6); } markDirty('anim'); return { text: 'Done' }; },
  set_time: ({ time, play }) => { if (time !== undefined) setTime(+time || 0); if (play === 'play') transport('play'); if (play === 'backwards') transport('rev'); if (play === 'stop') stop(); return { text: `Playhead at ${P.time.toFixed(3)} s` }; },
  screenshot: async ({ view, time, frame_selected }) => { if (view) setDim(view); if (time !== undefined) setTime(+time); if (frame_selected) frameSelected(); await new Promise(r => setTimeout(r, 120)); const url = screenshot(); return { image: url.split(',')[1], text: `${VP.dim.toUpperCase()} view at ${P.time.toFixed(2)} s` }; },
  select_node: ({ path }) => { const t = nodeByPath(path); select(t.obj.id, t.inner); return { text: 'Selected ' + path }; },
  add_node: ({ type, name, parent }) => { const par = parent ? nodeByPath(parent).obj : null; checkpoint('Claude: add node'); const o = addObject(makeObject(type === 'node2d' ? 'node2d' : 'node3d', name || (type === 'node2d' ? 'Node2D' : 'Node3D')), par ? par.id : null); markDirty('objects'); return { text: 'Added ' + objectPath(o) }; },
  puppet_make: ({ path, cell, expand }) => { const t = nodeByPath(path); if (t.obj.type !== 'sprite') throw new Error(path + ' is not a Sprite2D'); const im = spriteImage(t.obj); if (!im) throw new Error('the picture is still loading');
    checkpoint('Claude: puppet mesh'); const m = R2.makePuppet(t.obj, im, cell, expand); refreshSprite(t.obj); markDirty('rig'); return { text: `Puppet mesh: ${m.verts.length / 2} points, ${m.tris.length / 3} triangles (cell ${m.cell} px)` }; },
  bone_add: ({ path, name, parent, head, tail }) => { const t = nodeByPath(path); if (t.obj.type !== 'sprite') throw new Error(path + ' is not a Sprite2D');
    checkpoint('Claude: add bone'); if (!R2.hasMesh(t.obj)) { const im = spriteImage(t.obj); if (!im) throw new Error('the picture is still loading'); R2.makePuppet(t.obj, im); refreshSprite(t.obj); }
    const par = parent ? t.obj.rig.bones.find(b => b.name === parent) : null; if (parent && !par) throw new Error('no bone named ' + parent);
    let h = coerce('vec2', head); if (par && !head) { const M = R2.worldMats(t.obj.rig).get(par.id); h = R2.M2.pt(M, par.length, 0); }
    const b = R2.addBone(t.obj, h, coerce('vec2', tail), par ? par.id : null, name); markDirty('rig'); return { text: `Bone added: ${objectPath(t.obj)}/${R2.bonePath(t.obj.rig, b)} (animate its rotation with set_property or insert_keys on that path)` }; },
  bones_list: ({ path }) => { const t = nodeByPath(path); const rig = t.obj.rig; if (!rig) return { data: { mesh: null, bones: [] } }; const W = R2.worldMats(rig);
    return { data: { mesh: rig.mesh ? { points: rig.mesh.verts.length / 2, triangles: rig.mesh.tris.length / 3, cell: rig.mesh.cell } : null, bones: rig.bones.map(b => ({ name: b.name, path: objectPath(t.obj) + '/' + R2.bonePath(rig, b), parent: rig.bones.find(x => x.id === b.parent)?.name || null, head: R2.M2.pt(W.get(b.id), 0, 0), tail: R2.M2.pt(W.get(b.id), b.length, 0), length: b.length, rest_rotation: b.rotation })) } }; },
  bind_weights: ({ path, smooth }) => { const t = nodeByPath(path); if (!t.obj.rig?.mesh) throw new Error('no puppet mesh on ' + path); checkpoint('Claude: weights'); if (smooth !== undefined) t.obj.rig.smooth = Math.max(0, Math.min(12, +smooth)); R2.bindWeights(t.obj); markDirty('rig'); return { text: 'Weights bound' }; },
  auto_rig: ({ path, markers, fingers }) => { const t = nodeByPath(path); const e = entryOf(t.obj); if (t.obj.type !== 'model' || !e?.inst) throw new Error(path + ' is not a loaded model');
    R3.poseAt(e, null, 0); const m = { ...R3.guessMarkers(R3.localBox(e.inst.root), e.inst.root), ...(markers || {}) }; const bones = R3.skeletonFromMarkers(e.inst.root, m, { fingers: fingers !== false });
    checkpoint('Claude: auto-rig'); t.obj.rig3d = { markers: m, sym: true, fingers: fingers !== false, fingerChoice: true, smooth: t.obj.rig3d?.smooth ?? 2, bones, ver: (t.obj.rig3d?.ver || 0) + 1 }; markDirty('rig');
    return { text: `Skeleton made with ${bones.length} bones (${bones.map(b => b.name).join(', ')}). Bone paths: ${objectPath(t.obj)}/Armature/Skeleton3D:<Bone>. Markers used: ${JSON.stringify(m)}` }; },
  auto_loop: ({ animation, blend, in_place_path }) => { const a = animArg(animation); checkpoint('Claude: Auto-Loop'); const n = autoLoop(a, { blend: blend ?? Math.min(0.3, a.length / 4), inPlace: in_place_path ? [in_place_path] : [] }); markDirty('anim'); return { text: `${n} tracks adjusted, loop mode set to Loop` }; },
  floor_lock: ({ path, animation, snap, lock, contact_height }) => { const t = nodeByPath(path); const e = entryOf(t.obj); if (!e?.inst) throw new Error('not a loaded model'); const a = animArg(animation); checkpoint('Claude: floor lock');
    try { const r = R3.floorLock(e, a, { fps: P.doc.fps || 30, snap: snap !== false, lock: lock !== false, height: contact_height || 0.06 }); markDirty('anim'); return { data: r }; } catch (err) { P.undo.pop(); throw err; } },
  retarget: ({ source, target, animations, in_place }) => { const s = nodeByPath(source).obj, t = nodeByPath(target).obj, se = entryOf(s), te = entryOf(t); if (!se?.inst || !te?.inst) throw new Error('both models must be loaded');
    const list = P.doc.anims.filter(a => (!animations || animations.includes(a.name)) && a.tracks.some(tr => parseTrack(tr)?.obj?.id === s.id)); if (!list.length) throw new Error('no animation moves ' + source);
    checkpoint('Claude: retarget'); const out = []; for (const a of list) { const r = R3.retarget(se, te, a, { name: uniqueAnimName(a.name), fps: P.doc.fps || 30, inPlace: !!in_place }); P.doc.anims.push(r); out.push(r.name); } P.doc.current = out.at(-1); markDirty('anim'); return { data: { created: out } }; },
  import_mixamo: async ({ target, paths, remove_sources }) => { const t = nodeByPath(target).obj; const files = []; for (const p of paths || []) files.push({ name: p.split(/[\\/]/).pop(), bytes: await NATIVE.readFile(p) }); const n = await importAndRetarget(t, files, remove_sources !== false); return { text: `${n} animation(s) retargeted onto ${target}` }; },
  mocap_track: async ({ video_path, target, from, to, smoothing, root_motion, fix_feet, mirror, flip, crop }) => {
    if (!MOCAP.installed) throw new Error('the local motion-capture model is not installed: the user can install it in Preferences ▸ Motion capture');
    const t = nodeByPath(target).obj; const M = await import('./mocap.js'); useWorkspace('mocap'); M.setVideoBlob(new Blob([await NATIVE.readFile(video_path)]), video_path.split(/[\\/]/).pop());
    const v = document.querySelector('#mocapEd video'); for (let i = 0; i < 100 && !(v?.duration > 0); i++) await new Promise(r => setTimeout(r, 100)); if (!(v?.duration > 0)) throw new Error('the video cannot be played');
    if (mirror || flip || crop) M.setPrep({ mirror: !!mirror, flip: !!flip, crop: crop && crop.w > 0 && crop.h > 0 ? { x: +crop.x || 0, y: +crop.y || 0, w: +crop.w, h: +crop.h } : null });
    const S = M.mocapState(); Object.assign(S, { target: t.id, from: Math.max(0, +from || 0), to: Math.min(v.duration, to ? +to : v.duration), smooth: smoothing ?? 3, root: root_motion !== false, feet: fix_feet !== false });
    const before = P.doc.anims.length; await M.trackNow(); if (P.doc.anims.length === before) throw new Error('no animation was made (no person found, or tracking failed)'); return { text: `Animation “${P.doc.current}” made from ${video_path}` }; },
  undo: ({ steps }) => { let n = 0; for (let i = 0; i < Math.max(1, +steps || 1); i++) if (undo()) n++; return { text: `${n} step(s) undone` }; },
  save_project: async ({ path }) => { if (path) { await stashSession(); await NATIVE.writeFile(path, encodeSpat(P.doc)); markSaved(path); addRecent(path, P.doc.name); title(); return { text: 'Saved ' + path }; } if (!P.path) throw new Error('the project was never saved: give a path'); await save(); return { text: 'Saved ' + P.path }; },
  open_project: async ({ path }) => { if (P.dirty) await writeRecovery(); P.dirty = false; await openPath(path); return { text: `Opened ${P.doc.name}` }; },
  add_mascot: async ({ dim = '3d', animations = true }) => { if (!['2d', '3d'].includes(dim)) throw new Error('dim is 2d or 3d'); const { addMascot } = await import('./mascot.js'); const o = await addMascot(dim, { animations }); setDim(dim);
    const F = await import('./faces.js'), face = F.faceSlots().find(f => f.path.startsWith(objectPath(o) + '/'));
    return { text: `Added Spat, the Spatula mascot (${dim}), as ${objectPath(o)}` + (dim === '2d' ? ` (a puppet with Body and Head bones under ${objectPath(o)}/Skeleton2D; the limbs ArmL/ArmR/LegL/LegR are puppets that follow the Body bone)` : ` (model auto-rigged with Mixamo bone names: ${objectPath(o)}/Armature/Skeleton3D:Hips …)`) + (face ? `; its face is ${face.kind === 'swap_group' ? 'the swap group' : 'the face plane'} ${face.path} (expressions: ${face.expressions.join(', ')})` : '') + (animations ? '; animations Spat Idle, Spat Wave, Spat Walk, Spat Run' + (P.doc.tree?.states?.length ? ' and the tutorial Animation Tree (conditions moving, running, walking, stopped, wave).' : '.') : '.') }; },
  list_expressions: async () => { const F = await import('./faces.js'); const list = F.faceSlots(); return { text: list.length ? JSON.stringify(list, null, 1) : 'No swap groups or face planes yet (set_swap_group / set_face_plane make them).' }; },
  set_swap_group: async ({ node, enabled = true }) => { const F = await import('./faces.js'); const t = nodeByPath(node); if (t.inner) throw new Error('a swap group is a 2D node of the scene, not a node inside one');
    checkpoint('Swap group'); F.makeSwapGroup(t.obj, enabled !== false); markDirty('objects'); emit('objects'); emit('props');
    return { text: enabled !== false ? `${objectPath(t.obj)} is a swap group: ${F.faceSlots().find(f => f.path === objectPath(t.obj)).expressions.join(', ')} (one visible at a time; set_expression picks and keys it)` : `${objectPath(t.obj)} is no longer a swap group` }; },
  set_face_plane: async ({ mesh, pictures = [], current_name }) => { const F = await import('./faces.js'); const t = nodeByPath(mesh); if (!t.inner) throw new Error('give the path of a mesh inside a model, like Spatula/Body/FacePlane');
    const files = []; for (const p of pictures) files.push({ name: p.name || p.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''), bytes: await NATIVE.readFile(p.path) });
    checkpoint('Face plane'); const slot = t.obj.faces?.[t.inner] ? (await F.addFacePictures(t.obj, t.inner, files), t.obj.faces[t.inner]) : await F.makeFacePlane(t.obj, t.inner, { first: current_name, pictures: files });
    markDirty('objects'); emit('props'); return { text: `${mesh} is a face plane: ${slot.options.map(x => x.name).join(', ')}` }; },
  set_expression: async ({ node, expression, key = false }) => { const F = await import('./faces.js'); const t = nodeByPath(node);
    checkpoint('Expression'); const { how, value } = F.setExpression(t, expression, { key }); markDirty('props'); emit('props'); emit('keys');
    return { text: how === 'key' ? `Expression “${value}” keyed at ${(+P.time).toFixed(3)} s in “${P.doc.current}”` : `Expression set to “${value}” (not animated: key it with key=true)` }; },
  export_spritesheet: async ({ effects, animations, view, subject, frame_width = 128, frame_height, fps = 12, directions = 1, filter = 'bilinear', pixel_size = 1, layout = 'grid', columns = 0, padding = 0, projection, elevation, base_angle, zoom, folder }) => {
    const names = (animations?.length ? animations : [P.doc.current]).filter(Boolean); for (const n of names) if (!animByName(n)) throw new Error(`there is no animation “${n}”`);
    const dim = view === '2d' || view === '3d' ? view : VP.dim, only = subject ? nodeByPath(subject).obj.id : null; const S = await import('./spritesheet.js'); const U = await import('./sheetui.js');
    const cam = { ...S.renderCam() }; if (projection) cam.proj = projection === 'perspective' ? 'persp' : 'ortho'; if (elevation !== undefined) cam.pitch = +elevation; if (base_angle !== undefined) cam.yaw = +base_angle; if (zoom) cam.zoom = +zoom; if (dim === '3d') P.doc.renderCam = cam;
    const sheet = { ...S.DEFAULT_SHEET, frameW: Math.max(8, +frame_width), frameH: Math.max(8, +(frame_height || frame_width)), fps: Math.max(1, +fps), dirs: [1, 4, 8].includes(+directions) ? +directions : 1, filter: filter === 'nearest' ? 'nearest' : 'bilinear', pixel: Math.max(1, +pixel_size | 0), layout: layout === 'strip' ? 'strip' : 'grid', columns: +columns | 0, padding: +padding | 0, effects: await fxArg(effects) };
    const dir = folder || SET.sheet_dir; if (NATIVE && !dir) throw new Error('give a folder to write the spritesheets into');
    const r = await U.exportSheets({ dim, only, anims: names, sheet, cam, dir }); return { text: `Spritesheets for ${names.join(', ')} written${r.folder ? ' to ' + r.folder : ' (downloaded as a .zip)'}: ${r.files.join(', ')}`, data: r }; },
  set_rig_profile: async ({ path, profile }) => { const K = await import('./kits.js'); const o = nodeByPath(path).obj; if (profile && !K.PROFILES.includes(profile)) throw new Error('profile is one of ' + K.PROFILES.join(', '));
    checkpoint('Claude: rig profile'); if (profile) o.profile = profile; else delete o.profile; markDirty('objects'); return { text: `${o.name}: ${K.profileOf(o)}${profile ? '' : ' (detected)'}` }; },
  save_character_kit: async ({ paths, file, with_animations = true, name }) => { const K = await import('./kits.js'); const chars = (paths?.length ? paths.map(p => nodeByPath(p).obj) : K.characters()); if (!file) throw new Error('give the .skit file path');
    await NATIVE.writeFile(file, K.makeCharacterKit(chars, { name, withAnims: with_animations })); return { text: `Saved ${chars.length} character(s) to ${file}` }; },
  save_animation_pack: async ({ path, file, animations, include_model = true, name }) => { const K = await import('./kits.js'); const o = nodeByPath(path).obj; if (!file) throw new Error('give the .sanim file path');
    await NATIVE.writeFile(file, K.makeAnimPack(o, { name, anims: animations?.length ? animations : null, withSource: include_model })); return { text: `Saved the animations of ${o.name} (${K.profileOf(o)}) to ${file}` }; },
  import_kit: async ({ file, target, mode = 'auto', with_animations = true }) => { const K = await import('./kits.js'); const kit = K.readKit(await NATIVE.readFile(file));
    if (kit.format === 'spatula-kit') { checkpoint('Claude: add kit'); const r = K.importCharacterKit(kit, { withAnims: with_animations }); markDirty('objects'); markDirty('anim'); return { text: `Added ${r.roots.map(o => objectPath(o)).join(', ')} (${r.anims} animations)` }; }
    const o = target ? nodeByPath(target).obj : null; if (!o) throw new Error('give the target character for an animation pack'); const c = K.compat(kit, o);
    checkpoint('Claude: apply pack'); try { const r = await K.applyPack(kit, o, { mode }); markDirty('anim'); emit('keys'); return { text: `Applied ${r.names.join(', ')} to ${o.name} (${r.how}; pack ${kit.profile}, character ${c.profile}, ${Math.round(c.coverage * 100)}% of the bones)` }; } catch (e) { P.undo.pop(); throw e; } },
  export_spritesheet_kit: async ({ effects, animations, view, characters, shared_camera = true, reference, frame_width = 128, frame_height, fps = 12, directions = 1, filter = 'bilinear', pixel_size = 1, projection, elevation, base_angle, zoom, folder }) => {
    const S = await import('./spritesheet.js'), U = await import('./sheetui.js'), K = await import('./kits.js'); const dim = view === '2d' || view === '3d' ? view : VP.dim;
    const chars = (characters?.length ? characters.map(p => nodeByPath(p).obj) : K.characters().filter(o => is2D(o) === (dim === '2d'))).map(o => o.id);
    const cam = { ...S.renderCam() }; if (projection) cam.proj = projection === 'perspective' ? 'persp' : 'ortho'; if (elevation !== undefined) cam.pitch = +elevation; if (base_angle !== undefined) cam.yaw = +base_angle; if (zoom) cam.zoom = +zoom; if (dim === '3d') P.doc.renderCam = cam;
    const sheet = { ...S.DEFAULT_SHEET, frameW: Math.max(8, +frame_width), frameH: Math.max(8, +(frame_height || frame_width)), fps: Math.max(1, +fps), dirs: [1, 4, 8].includes(+directions) ? +directions : 1, filter: filter === 'nearest' ? 'nearest' : 'bilinear', pixel: Math.max(1, +pixel_size | 0), effects: await fxArg(effects) };
    const dir = folder || SET.sheet_dir; if (NATIVE && !dir) throw new Error('give a folder');
    const r = await U.exportSheetKit({ dim, chars, anims: animations?.length ? animations : [P.doc.current], sheet, cam, shared: shared_camera, ref: reference ? nodeByPath(reference).obj.id : null, dir });
    return { text: `Spritesheet kit written${r.folder ? ' to ' + r.folder : ''}: ${r.files.length} files.${r.notes.length ? ' Notes: ' + r.notes.join(' ') : ''}`, data: r }; },
  set_easy_tree: async ({ preset = 'loco', idle, walk, run, walk_speed, speed_parameter, crossfade, keep_step = true, one_shots = [] }) => {
    const T = await import('./core/tree.js'); for (const n of [idle, walk, run, ...one_shots.map(o => o.animation)].filter(Boolean)) if (!animByName(n)) throw new Error(`there is no animation “${n}”`);
    const cfg = { ...T.EASY_DEFAULT, mode: preset === 'blend' ? 'blend' : 'states', idle: idle || null, walk: walk || null, run: run || null, walkPos: walk_speed ?? 0.5, param: (speed_parameter || 'speed').replace(/[^\w]/g, '_'), xfade: crossfade ?? 0.2, sync: keep_step !== false,
      oneshots: one_shots.map(o => ({ anim: o.animation, cond: (o.condition || T.condName(o.animation)).replace(/[^\w]/g, '_'), back: o.return !== false })) };
    checkpoint('Claude: Easy Mode'); charTree(); const r = T.compileEasy(P.doc.tree, cfg); markDirty('tree');
    return { text: `Animation Tree built from the simple setup: ${r.states} states, ${r.transitions} transitions; parameters ${r.params.join(', ')}. States made by hand were kept.`, data: treeData(P.doc.tree) }; },
  get_animation_tree: () => { const T = P.doc.tree || newTree(); return { data: treeData(T) }; },
  set_animation_tree: ({ states, transitions = [], start, parameters = {} }) => {
    if (!Array.isArray(states) || !states.length) throw new Error('give at least one state'); const T = newTree(); const byName = new Map();
    states.forEach((s, i) => { const nm = String(s.name || s.animation || 'State'); const blend = s.blend;
      if (!blend && s.animation && !animByName(s.animation)) throw new Error(`there is no animation “${s.animation}”: ${P.doc.anims.map(a => a.name).join(', ')}`);
      for (const p of blend?.points || []) if (!animByName(p.animation)) throw new Error(`there is no animation “${p.animation}”`);
      const st = addState(T, blend ? { type: 'blend1d', name: nm, param: String(blend.parameter || 'blend').replace(/[^\w]/g, '_'), points: (blend.points || []).map(p => ({ anim: p.animation, pos: +p.position || 0 })), x: s.x ?? 220 + (i % 4) * 200, y: s.y ?? 80 + Math.floor(i / 4) * 120 }
        : { name: nm, anim: s.animation || null, x: s.x ?? 220 + (i % 4) * 200, y: s.y ?? 80 + Math.floor(i / 4) * 120 });
      if (blend) { st.blend.min = +(blend.min ?? 0); st.blend.max = +(blend.max ?? 1); } byName.set(nm, st); byName.set(st.name, st); });
    for (const t of transitions) { const a = byName.get(String(t.from)), b = byName.get(String(t.to)); if (!a || !b) throw new Error(`transition ${t.from} → ${t.to}: unknown state`);
      const x = addTransition(T, a.id, b.id, { switch: ['immediate', 'sync', 'at_end'].includes(t.switch_mode) ? t.switch_mode : 'immediate', xfade: Math.max(0, +(t.xfade_time ?? 0.2)), advance: ['auto', 'enabled', 'disabled'].includes(t.advance_mode) ? t.advance_mode : 'enabled', condition: String(t.condition || '').replace(/[^\w]/g, '_') });
      if (x && t.priority !== undefined) x.priority = Math.max(0, Math.round(+t.priority || 0)); }
    if (start) { const s = byName.get(String(start)); if (!s) throw new Error(`unknown start state “${start}”`); T.start = s.id; }
    syncParams(T); for (const [k, v] of Object.entries(parameters)) if (T.params[k]) T.params[k].value = T.params[k].type === 'bool' ? !!v : +v || 0;
    checkpoint('Claude: Animation Tree'); if (P.char && obj(P.char)) T.owner = P.char; P.doc.tree = T; markDirty('tree'); return { text: `Animation Tree: ${T.states.length} states, ${T.transitions.length} transitions. Open the Animation Tree workspace to see it.`, data: treeData(T) }; },
  export_project: async ({ target = 'godot', folder, include_reset = true, blender_conversion = true, what = 'scene', character, with_animations = true }) => {
    const dir = folder || SET.export?.dir; if (NATIVE && !dir) throw new Error('give a folder to export into (no earlier export folder is known)');
    const r = await runExport({ target, dir, reset: include_reset, convert: blender_conversion, reveal: false, what, character: character ? nodeByPath(character).obj.id : null, withAnims: with_animations }); return { text: `Exported ${r.files.length} files for ${target}${r.folder ? ' into ' + r.folder : ' (downloaded as a .zip)'}.${r.notes.length ? ' Notes: ' + r.notes.join(' ') : ''}`, data: r }; },
  new_project: async ({ template, name }) => { if (P.dirty) await writeRecovery(); P.dirty = false; await A.newProject(template || '3d'); if (name) { P.doc.name = name; title(); } return { text: 'New project' }; },
};
function guessVt(type, path) { if (type === 'position_3d' || type === 'scale_3d') return 'vec3'; if (type === 'rotation_3d') return 'quat'; if (type !== 'value') return 'float';
  const prop = (path.split(':')[1] || ''); const r = resolvePath(path); const two = r.obj && is2D(r.obj) && !r.inner;
  return { position: two ? 'vec2' : 'vec3', scale: two ? 'vec2' : 'vec3', offset: 'vec2', modulate: 'color', self_modulate: 'color', visible: 'bool', flip_h: 'bool', flip_v: 'bool', z_index: 'int', quaternion: 'quat' }[prop] || 'float'; }
function wireMcp() {
  if (!NATIVE) return;
  NATIVE.onMcpCall(async (id, name, args) => { let r; try { const f = MCP[name]; if (!f) throw new Error('unknown tool ' + name); r = await f(args || {}); status('Claude: ' + name); } catch (e) { r = { error: e.message }; } NATIVE.mcpReply(id, r); });
}

boot().catch(e => { console.error(e); window.SPATULA_ERR = e.message; document.body.insertAdjacentHTML('beforeend', `<div class="fatal">Spatula could not start: ${esc(e.message)}</div>`); });
