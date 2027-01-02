// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Wiring: top bar and menus, panels, shortcuts, drag and drop, closing.
import { addText, typeText, typingClick, booleanSelection, carveText, fillCavity } from './shapesui.js';
import { $, $$, h, esc, icon, menu, closeMenus, toast, status, openDialog, anyDialogOpen, initTooltips, initTextFieldMenus, setDocsOpener, info, T } from './ui.js';
import { bus, S, SET, setSetting, loadSettings, flushSettings, APP } from './state.js';
import { bridge } from './bridge.js';
import { TARGETS } from './doc.js';
import { scatterMenu, startPainting } from './scatterui.js';
import { P, node, nodes, NODE_TYPES, MESHES, addNode, defaultProps, deleteNodes, duplicateNodes, checkpoint, markDirty, undo, redo, canUndo, canRedo, currentAnim, defaultParticleGraph, setRendered } from './doc.js';
import { initTheme, renderThemeEditor, applySuiteChoice } from './theme.js';
import { inflatablesOn, inflatableItems } from './inflate.js';
import { pbrMakerOn, createMaterialLibrary, createMaterialEditor, MATERIALS_WORKSPACE, dropMaterial } from './pbrmaker.js';
import { BUILTIN, registerPanel, initWorkspaces, initSplitters, switchWorkspace, leaveTheme, workspaceMenuItems, windowMenuItems, showPanel, resetAllLayouts, activeWorkspace, isPanelShown } from './panels.js';
import * as VPm from './viewport.js';
import { createOutliner, setOutlinerActions, startRename, newFolder } from './outliner.js';
import { createInspector, setInspectorActions } from './inspector.js';
import { createTimeline, newAnimDialog, deleteKeys, duplicateKeys, copyKeys, pasteKeys, selectAllKeys, nudgeTime, fitView, refresh as refreshTimeline } from './timeline.js';
import { createAssets, createWorld, setAssetActions, showAsset, placePiece } from './assets.js';
import { PL, setTime, togglePlay, play, stop } from './player.js';
import { keyTransforms } from './edit.js';
import * as F from './files.js';
import { showStart, closeStart, setStartActions, firstRunWelcome } from './start.js';
import { startTour } from './tour.js';
import { showPrefs } from './prefs.js';
import { initMcp, showClaude } from './mcp.js';
import { createNodeEditor, setNodeActions } from './nodeeditor.js';
import { createLighting } from './lightingui.js';
import { createRenderPanel, createResultPanel, renderImage, renderVideo, preloadDenoiser } from './renderui.js';
import { createBakePanel } from './bakeui.js';
import { createFXGallery, createQuickFXPanel, addQuickFX } from './quickfxui.js';
import { createKitsPanel } from './kitsui.js';
import { createSpritePanel } from './spriteeditor.js';
import { QUICKFX_LIST } from './quickfx.js';
import { EXPORTS, exportDialog } from './export/index.js';
import { PRESET_LIST, COMPOUNDS, COMPOUND_LIST, compoundLayer } from './particles.js';
import { GAS_PRESET_LIST } from './gas.js';
import { LIQUID_PRESETS, LIQUID_PRESET_LIST } from './liquid.js';
import { loadWhiskBuiltins } from './wsk.js';
import { FX, shaderCode, checkCompile } from './whisk/fx.js';
import { loadPlugins, REG } from './plugins.js';
import * as K from '/kitchen-ui/kitchen-ui.js';   // the suite's shared interface kit (packages/suite-core/ui)

const { VP } = VPm;

// ---------- manual (F1) ----------
export function openDocs(anchor = '') {
  // the suite's one manual-window look (k-docwin / k-dochead in packages/suite-core/ui/kitchen-ui.css)
  const d = openDialog(`<div class="dochead k-dochead"><b>${APP.name} manual</b><span class="muted">Help ▸ ${esc(anchor || 'contents')}</span><span class="k-grow"></span>${bridge.native ? '<button data-a="pdf">Open PDF</button>' : ''}<button class="ghost" data-a="close">✕ Close</button></div><iframe class="manual-frame" src="docs/manual.html${anchor ? '#' + esc(anchor) : ''}"></iframe>`,
    { wide: true, cls: 'k-docwin', onKey: (e) => { if (e.key === 'Escape' || e.key === 'F1') { e.preventDefault(); e.stopPropagation(); d.close(); } } });
  $('[data-a=close]', d.card).onclick = () => d.close();
  const pdf = $('[data-a=pdf]', d.card); if (pdf) pdf.onclick = () => bridge.openManualPdf();
}
setDocsOpener(openDocs);

// ---------- Add menu (Shift+A) ----------
function addItems(parentId) {
  const mk = (type, opts = {}) => () => {
    checkpoint();
    const parent = parentId && node(parentId) ? parentId : P.doc.scene.root;
    const child = parent !== P.doc.scene.root;
    const n = addNode(type, { parent, opts, name: opts.preset ? (type === 'GasVolume3D' ? GAS_PRESET_LIST : PRESET_LIST).find((x) => x[0] === opts.preset)?.[1].replace(/\(.*\)/, '').trim().split(/\s+/).map((w) => w[0].toUpperCase() + w.slice(1)).join('') : undefined, pos: child ? [0, 0, 0] : type === 'MeshInstance3D' ? [0, opts.mesh === 'PlaneMesh' ? 0 : 0.5, 0] : type.includes('Light') ? [0, 3, 0] : type === 'Camera3D' ? [0, 1.5, 5] : type.includes('Attractor') ? [0, 1.5, 0] : type === 'GasVolume3D' ? [0, defaultProps('GasVolume3D', opts).size[1] / 2, 0] : type === 'FluidInflow3D' ? [0, opts.inflow?.mode === 'fill' ? 0.6 : 2, 0] : type === 'FluidDomain3D' ? [0, 1, 0] : [0, 0, 0],
      rot: type === 'DirectionalLight3D' ? [-50, 35, 0] : type === 'SpotLight3D' || type === 'AreaLight3D' ? [-90, 0, 0] : [0, 0, 0] });
    if (type === 'Camera3D') { const v = VPm.cameraFromView(parent); n.pos = v.pos; n.rot = v.rot; n.props.fov = v.fov; toast('The camera shows what you see now. <kbd>Numpad 0</kbd> looks through it, <kbd>Shift</kbd>+<kbd>C</kbd> flies it.'); }
    if (type === 'Camera3D' && Object.values(P.doc.scene.nodes).some((x) => x.type === 'Camera3D' && x.id !== n.id && x.props.current)) n.props.current = false;
    markDirty(); VPm.select([n.id]);
  };
  // a liquid: the domain (auto-sized) and an inflow already pouring
  const mkLiquid = (preset) => () => {
    checkpoint(); const L = LIQUID_PRESETS[preset];
    const name = L.label.split(/[ /]/)[0].replace(/^./, (c) => c.toUpperCase());
    const d = addNode('FluidDomain3D', { parent: P.doc.scene.root, opts: { preset }, name, pos: [0, 1, 0] });
    const fill = preset === 'honey' || preset === 'mud' || preset === 'lava';
    const i = addNode('FluidInflow3D', { parent: P.doc.scene.root, opts: { inflow: { speed: L.inflow_speed || (fill ? 1.2 : 2.5), radius: fill ? 0.1 : 0.12 } }, name: name + 'Inflow', pos: preset === 'splash' ? [-0.6, 2.2, 0] : [0, 2, 0], rot: preset === 'splash' ? [0, 0, -40] : [0, 0, 0] });
    void i; markDirty(); VPm.select([d.id]);
  };
  // a layered particle effect: a Node3D holding one GPUParticles3D per layer (each with its normal node graph)
  const mkCompound = (key) => () => {
    checkpoint(); const C = COMPOUNDS[key]; const parent = parentId && node(parentId) ? parentId : P.doc.scene.root;
    const g = addNode('Node3D', { parent, name: C.label.split(' (')[0].replace(/[^A-Za-z]/g, ''), pos: parent === P.doc.scene.root ? [0, key === 'water_burst' ? 0.1 : 0.15, 0] : [0, 0, 0] });
    for (const [name, preset, pos, over] of C.layers) { const props = compoundLayer(preset, over); props.graph = defaultParticleGraph(props); addNode('GPUParticles3D', { parent: g.id, name, pos, props }); }
    markDirty(); VPm.select([g.id]);
  };
  return [
    { head: 'Add' },
    { sub: 'Mesh', icon: 'box', items: Object.entries(MESHES).filter(([k]) => k !== 'TextMesh').map(([k, m]) => [m.label + '  (' + k + ')', mk('MeshInstance3D', { mesh: k }), '', 0, 0, m.icon, '#e2a05a']) },
    { sub: 'Particles (GPUParticles3D)', id: 'particles', icon: 'sparkles', items: [...PRESET_LIST.map(([k, l]) => [l, mk('GPUParticles3D', { preset: k }), '', 0, 0, 'sparkles', '#ff9f43']), null, { head: 'Layered effects' }, ...COMPOUND_LIST.map(([k, l]) => [l, mkCompound(k), '', 0, 0, 'boxes', '#ff9f43'])] },
    { sub: 'Quick FX (game effect)', icon: 'wand-sparkles', items: QUICKFX_LIST.flatMap(([k, l]) => [[l + '  (Pixel)', () => addQuickFX(k, 'pixel', { replace: false }), '', 0, 0, 'wand-sparkles', '#ffcf4a'], [l + '  (Hi-bit)', () => addQuickFX(k, 'hibit', { replace: false }), '', 0, 0, 'sparkle', '#ffcf4a']]) },
    { sub: 'Gas and fire (GasVolume3D)', icon: 'flame', items: GAS_PRESET_LIST.map(([k, l]) => [l, mk('GasVolume3D', { preset: k }), '', 0, 0, 'flame', '#ff9f43']) },
    { sub: 'Liquid (FLIP)', icon: 'droplets', items: [...LIQUID_PRESET_LIST.map(([k, l]) => [l, mkLiquid(k), '', 0, 0, 'droplets', '#3fa9f5']), null,
      ['FluidDomain3D (empty liquid)', mk('FluidDomain3D'), '', 0, 0, 'droplets', '#3fa9f5'], ['FluidInflow3D (pours)', mk('FluidInflow3D'), '', 0, 0, 'droplet', '#3fa9f5'], ['FluidInflow3D (fill: a block of liquid)', mk('FluidInflow3D', { inflow: { mode: 'fill', shape: 'box', size: [0.8, 0.6, 0.8] } }), '', 0, 0, 'box', '#6fd3ff'], ['FluidOutflow3D (drain)', mk('FluidOutflow3D'), '', 0, 0, 'circle-arrow-down', '#ff7a59']] },
    ['Text (type it in 3D)', () => addText(parentId), '', 0, 0, 'type', '#e2a05a'],
    ...(inflatablesOn() ? [{ sub: T('inflate.menu'), icon: 'donut', items: inflatableItems(parentId, { select: VPm.select, addText }) }] : []),
    { sub: 'Scatter: grass, trees, rocks', id: 'scatter', icon: 'trees', items: scatterMenu(parentId && ['MeshInstance3D', 'Instance'].includes(node(parentId)?.type) ? [parentId] : null) },
    { sub: 'Forces and colliders', icon: 'magnet', items: [['GPUParticlesAttractorSphere3D', mk('GPUParticlesAttractorSphere3D'), '', 0, 0, 'magnet', '#e5c07b'], ['GPUParticlesAttractorBox3D', mk('GPUParticlesAttractorBox3D'), '', 0, 0, 'magnet', '#e5c07b'], null,
      ['GPUParticlesCollisionSphere3D', mk('GPUParticlesCollisionSphere3D'), '', 0, 0, 'shield', '#56b6c2'], ['GPUParticlesCollisionBox3D', mk('GPUParticlesCollisionBox3D'), '', 0, 0, 'shield', '#56b6c2'], ['GPUParticlesCollisionHeightField3D (floor)', mk('GPUParticlesCollisionHeightField3D'), '', 0, 0, 'shield', '#56b6c2'], null,
      ['Wind3D (liquids, cloth, hair)', mk('Wind3D'), '', 0, 0, 'wind', '#e5c07b']] },
    ['Node3D (empty)', mk('Node3D'), '', 0, 0, 'move-3d', '#e06c75'],
    ['Camera3D', mk('Camera3D'), '', 0, 0, 'video', '#c678dd'],
    { sub: 'Light', icon: 'lightbulb', items: [['DirectionalLight3D (sun)', mk('DirectionalLight3D'), '', 0, 0, 'sun', '#e5c07b'], ['OmniLight3D (bulb)', mk('OmniLight3D'), '', 0, 0, 'lightbulb', '#e5c07b'], ['SpotLight3D (torch)', mk('SpotLight3D'), '', 0, 0, 'flashlight', '#e5c07b'], ['AreaLight3D (soft box)', mk('AreaLight3D'), '', 0, 0, 'square', '#e5c07b']] },
    null,
    ...(parentId ? [] : [['Import a file…', () => F.importDialog(), 'Ctrl+I', 0, 0, 'file-input', '#61afef']]),
  ];
}
function addMenu(ev, below) { menu(ev, addItems(), below ? { below } : {}); }

// ---------- node commands ----------
const selIds = () => S.sel.filter((id) => id !== P.doc.scene.root && node(id));
function deleteSelected() {
  const ids = selIds(); if (!ids.length) return;
  checkpoint(); const n = deleteNodes(ids); markDirty(); bus.emit('sel'); status(`Deleted ${n} node${n > 1 ? 's' : ''}.`);
}
function duplicateSelected() {
  const ids = selIds(); if (!ids.length) return;
  checkpoint(); const out = duplicateNodes(ids); markDirty(); VPm.select(out); status(`Duplicated ${out.length} node${out.length > 1 ? 's' : ''}. Press G to move them.`);
}
function hideSelected(show) {
  checkpoint();
  if (show) Object.values(P.doc.scene.nodes).forEach((n) => (n.visible = true)); else selIds().forEach((id) => (node(id).visible = false));
  markDirty();
}
function toggleRendered(ids) {
  const on = ids.some((id) => node(id)?.render === false); checkpoint(); setRendered(ids, on); markDirty();
  toast(on ? T('render.on_toast') : T('render.off_toast'));
}
function nodeMenu(ev, id) {
  menu(ev, [
    ['Rename', () => startRename(id), 'F2', 0, 0, 'pencil'],
    ['Duplicate', duplicateSelected, 'Ctrl+D', 0, 0, 'copy-plus'],
    ['Put in a new folder', () => newFolder(S.sel.length ? S.sel.slice() : [id]), 'Ctrl+G', 0, 0, 'folder-input'],
    ['Insert keys (position, rotation, scale)', () => keyTransforms(), 'I', 0, 0, 'key-round'],
    ['Frame in viewport', () => VPm.frameSelected(), 'F', 0, 0, 'focus'],
    ['Hide', () => hideSelected(false), 'H', 0, 0, 'eye-off'],
    [T('render.show'), () => toggleRendered(selIds().includes(id) ? selIds() : [id]), '', 0, node(id)?.render !== false, 'camera'],
    ...(node(id)?.type === 'MeshInstance3D' || node(id)?.type === 'Instance' ? [{ sub: 'Boolean', icon: 'scissors', items: [['Cut the others out of the last one', () => booleanSelection('subtract'), '', selIds().length < 2, 0, 'scissors'], ['Join into the last one', () => booleanSelection('union'), '', selIds().length < 2, 0, 'plus'], ['Keep only the overlap', () => booleanSelection('intersect'), '', selIds().length < 2, 0, 'boxes'], ...(node(id).type === 'MeshInstance3D' && node(id).props.mesh.type !== 'TextMesh' ? [null, ['Carve text into it', () => carveText(id), '', 0, 0, 'type'], ['Fill what was cut out with liquid', () => fillCavity(id), '', !node(id).props.booleans?.length, 0, 'droplets']] : [])] }] : []),
    ...(['MeshInstance3D', 'Instance'].includes(node(id)?.type) ? [{ sub: 'Scatter on it', icon: 'trees', items: scatterMenu(selIds().includes(id) ? selIds() : [id]) }] : []),
    ...(node(id)?.type === 'Scatter3D' ? [['Paint where it grows', () => startPainting(selIds()), '', 0, 0, 'paintbrush']] : []),
    { sub: 'Add child', icon: 'plus', items: addItems(id).slice(1).filter(Boolean) },
    null,
    ['Delete', deleteSelected, 'X / Del', 0, 0, 'trash-2'],
  ]);
}

// ---------- .gdshader code ----------
function meshShader(id) { return node(id)?.props.material?.shader || null; }
function showShaderCode(id) {
  const sh = meshShader(id); if (!sh) return;
  const code = shaderCode({ id: 'x', bind: {}, ...sh }, { unlit: !!sh.unlit });
  const d = openDialog(`<h3>.gdshader of "${esc(node(id).name)}"</h3><p class="expl">This is exactly what Godot gets. Copy it into a .gdshader file, or use File › Export when exporting arrives.</p><pre class="codebox" style="max-height:60vh;overflow:auto">${esc(code)}</pre><div class="btns"><button data-a="copy">Copy</button><button class="primary" data-a="close">Close</button></div>`, { wide: true, onKey: (e) => { if (e.key === 'Escape') d.close(); } });
  $('[data-a=close]', d.card).onclick = () => d.close();
  $('[data-a=copy]', d.card).onclick = async () => { try { await navigator.clipboard.writeText(code); toast('Copied.'); } catch { toast('Select the text and press Ctrl+C.', 'warn'); } };
}
function editShaderCode(id) {
  const sh = meshShader(id); if (!sh || sh.kind !== 'code') return;
  const d = openDialog(`<h3>Godot shader: "${esc(node(id).name)}"</h3><p class="expl">Normal Godot 4 spatial shader code (vertex(), fragment(), uniforms, render_mode). It previews live in the viewport. <kbd>Ctrl</kbd>+<kbd>Enter</kbd> applies.</p>
    <div class="code-ed"><pre class="ln"></pre><textarea spellcheck="false" class="codebox"></textarea></div><div class="code-err muted"></div>
    <div class="btns"><button data-a="cancel">Cancel</button><button data-a="apply">Apply</button><button class="primary" data-a="ok">OK</button></div>`, { wide: true });
  const ta = $('textarea', d.card), ln = $('.ln', d.card), err = $('.code-err', d.card); ta.value = sh.code || '';
  const lines = () => { ln.textContent = ta.value.split('\n').map((_, i) => i + 1).join('\n'); ln.scrollTop = ta.scrollTop; };
  const check = () => { const r = checkCompile(VPm.getRenderer(), { id: 'chk', kind: 'code', code: ta.value, bind: {}, unlit: false }, { mat: { tex: sh.texture } }); err.innerHTML = r ? `<span class="danger-t">${r.line ? 'Line ' + r.line + ': ' : ''}${esc(r.message)}</span>` : '<span class="acc">No errors.</span>'; return !r; };
  const apply = () => { checkpoint(); node(id).props.material.shader = { ...node(id).props.material.shader, code: ta.value }; markDirty(); check(); };
  ta.addEventListener('input', lines); ta.addEventListener('scroll', lines); lines(); check();
  ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Tab') { e.preventDefault(); ta.setRangeText('\t', ta.selectionStart, ta.selectionEnd, 'end'); lines(); } if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); apply(); } if (e.key === 'Escape') d.close(); });
  $('[data-a=cancel]', d.card).onclick = () => d.close(); $('[data-a=apply]', d.card).onclick = apply; $('[data-a=ok]', d.card).onclick = () => { apply(); d.close(); };
}

// ---------- top bar ----------
function topbar() {
  const tb = $('#topbar');
  tb.innerHTML = `<div class="logo" data-tip="${APP.name} ${APP.short}"><img src="icons/mark.svg" alt=""><b>${APP.name}</b></div>
    <div class="menus">
      <button class="mbtn" id="mb-file" data-tip="New, open, save, import, preferences." data-doc="projects">File ▾</button>
      <button class="mbtn" id="mb-app" data-tip="Edit the scene: undo, add, duplicate, keys." data-doc="editing">${APP.name} ▾</button>
      <button class="mbtn" id="mb-view" data-tip="Shading, views, Simple or Advanced view." data-doc="viewport">View ▾</button>
      <button class="mbtn" id="mb-window" data-tip="Show or hide panels." data-doc="panels">Window ▾</button>
      <button class="mbtn" id="mb-ws" data-tip="Switch, save, export and reset workspaces." data-doc="workspaces">Workspace ▾</button>
    </div>
    <div id="ws-tabs"></div>
    <div class="right">
      <span id="proj-name" data-tip="The open project. A dot means unsaved changes." data-doc="projects"></span>
      <button id="btn-save" data-tip="Save the project as a .dfsr file." data-sc="Ctrl+S" data-doc="projects">${icon('save')}Save</button>
      <button id="btn-claude" class="icon" data-tip="Claude Code: let Claude drive Diffuser (MCP). Shows the command and the on/off switch." data-doc="claude">${icon('bot')}</button>
      <button id="btn-help" class="icon" data-tip="Manual, shortcuts, tour and more." data-sc="F1" data-doc="welcome">${icon('circle-help')}</button>
    </div>`;
  const open = (id, items) => { const b = $(id); b.onclick = (e) => { const was = b.classList.contains('open'); closeMenus(); if (was) return; b.classList.add('open'); menu(e, typeof items === 'function' ? items() : items, { below: b }); b.classList.add('open'); }; };
  open('#mb-file', fileMenu); open('#mb-app', appMenu); open('#mb-view', viewMenu);
  open('#mb-window', () => [...windowMenuItems(), null, ['Reset all layouts', resetAllLayouts, '', 0, 0, 'history'], ['Developer tools', () => bridge.toggleDevTools(), 'Ctrl+Shift+I', !bridge.native, 0, 'code']]);
  open('#mb-ws', () => [...workspaceMenuItems(), null, ['Take the tour', startTour, '', 0, 0, 'compass'], ['Plug-ins…', () => showPrefs('plugins'), '', 0, 0, 'plug']]);
  $('#btn-save').onclick = () => F.save();
  $('#btn-claude').onclick = showClaude;
  $('#btn-help').onclick = (e) => menu(e, helpMenu(), { below: e.currentTarget });
  K.init({ id: 'diffuser', name: 'Diffuser', version: APP.version, toast, i18nRoots: ['#topbar', '.menu', '#overlay-host', '#tooltip'] }); K.syncSuiteTheme(applySuiteChoice); K.topbar({ claude: $('#btn-claude'), help: $('#btn-help') });   // Claude · Report a bug · Help, as in every Kitchen program
  F.updateTitle();
}
function fileMenu() {
  return [
    { sub: 'New project', icon: 'file-plus', items: F.TEMPLATES.map((t) => [t.name, () => F.newProject(t.id).then((ok) => ok && t.id === 'animation' && switchWorkspace('animation')), '', 0, 0, t.icon]) },
    ['Start window…', showStart, 'Ctrl+N', 0, 0, 'layout-grid'],
    ['Open…', F.openDialogFiles, 'Ctrl+O', 0, 0, 'folder-open'],
    { sub: 'Open recent', icon: 'history', items: SET.recent.length ? [...SET.recent.map((r) => [r.name, () => F.openPath(r.path), '', 0, 0, 'file-box']), null, ['Clear the list', F.clearRecent, '', 0, 0, 'x']] : [['No recent projects', null, '', 1]] },
    ['Recover last session…', F.recover, '', 0, 0, 'archive-restore'],
    null,
    ['Save', F.save, 'Ctrl+S', 0, 0, 'save'],
    ['Save As…', F.saveAs, 'Ctrl+Shift+S', 0, 0, 'save-all'],
    null,
    ['Import…', () => F.importDialog(), 'Ctrl+I', 0, 0, 'file-input'],
    ['Import a Blender file…', () => F.importDialog(['blend']), '', 0, 0, 'file-input'],
    ['Import a Whisk kit…', () => F.importDialog(['wsk']), '', 0, 0, 'package'],
    null,
    [`Export to ${TARGETS[P.doc.target || 'godot'].label}…`, () => exportDialog(P.doc.target || 'godot'), 'Ctrl+E', 0, 0, 'download'],
    { sub: 'Export', icon: 'download', items: Object.entries(EXPORTS).map(([k, e]) => [e.label, () => exportDialog(k), '', 0, 0, e.icon]) },
    null,
    ['Render image', () => renderImage(), 'F12', 0, 0, 'aperture'],
    ['Render animation…', () => renderVideo(), 'Ctrl+F12', 0, 0, 'clapperboard'],
    null,
    ['Preferences…', () => showPrefs(), 'Ctrl+,', 0, 0, 'settings'],
    ['Quit', () => (bridge.native ? closeRequest() : toast('Close the browser tab to quit.')), 'Alt+F4', 0, 0, 'log-out'],
  ];
}
function appMenu() {
  const hasSel = selIds().length > 0;
  return [
    ['Undo', undo, 'Ctrl+Z', !canUndo(), 0, 'undo-2'],
    ['Redo', redo, 'Ctrl+Shift+Z', !canRedo(), 0, 'redo-2'],
    null,
    { sub: 'Add', icon: 'plus', items: addItems().slice(1) },
    ['Duplicate', duplicateSelected, 'Ctrl+D', !hasSel, 0, 'copy-plus'],
    ['Delete', deleteSelected, 'X / Del', !hasSel, 0, 'trash-2'],
    ['Rename', () => startRename(S.sel[S.sel.length - 1]), 'F2', !hasSel, 0, 'pencil'],
    ['Select all', () => VPm.select(Object.keys(P.doc.scene.nodes).filter((id) => id !== P.doc.scene.root)), 'A', 0, 0, 'square-dashed-mouse-pointer'],
    ['Hide selected', () => hideSelected(false), 'H', !hasSel, 0, 'eye-off'],
    ['Show everything', () => hideSelected(true), 'Alt+H', 0, 0, 'eye'],
    null,
    { head: 'Animation' },
    ['New animation…', newAnimDialog, '', 0, 0, 'film'],
    ['Insert keys on selection', () => keyTransforms(), 'I', !hasSel, 0, 'key-round'],
    [S.playing ? 'Pause' : 'Play', togglePlay, 'Space', !currentAnim(), 0, S.playing ? 'pause' : 'play'],
    ['Auto-key', () => { setSetting('autoKey', !SET.autoKey); refreshTimeline(); }, '', 0, SET.autoKey],
  ];
}
function viewMenu() {
  return [
    { head: 'Shading' },
    ['Solid', () => VPm.setShading('solid'), 'Z', 0, VP.shading === 'solid', 'circle'],
    ['Material preview', () => VPm.setShading('material'), 'Z', 0, VP.shading === 'material', 'palette'],
    ['Wireframe', () => VPm.setShading('wire'), 'Shift+Z', 0, VP.shading === 'wire', 'box'],
    ['Rendered (path tracer)', () => VPm.setShading('rendered'), 'Z', 0, VP.shading === 'rendered', 'aperture'],
    null,
    ['Front', () => VPm.viewAxis('z'), 'Numpad 1', 0, 0, 'square'], ['Right', () => VPm.viewAxis('x'), 'Numpad 3', 0, 0, 'square'], ['Top', () => VPm.viewAxis('y'), 'Numpad 7', 0, 0, 'square'],
    ['Look through the camera', VPm.toggleCameraView, 'Numpad 0', 0, 0, 'video'],
    ['Pilot the camera', () => VPm.pilotCamera(), 'Shift+C', 0, VPm.piloting(), 'lock'],
    ['Perspective / Orthographic', VPm.toggleOrtho, 'Numpad 5', 0, VP.ortho, 'scan'],
    ['Frame selected', VPm.frameSelected, 'F', 0, 0, 'focus'],
    ['Home view', VPm.viewHome, 'Home', 0, 0, 'house'],
    ['Grid', () => VPm.setGrid(!VP.grid), '', 0, VP.grid, 'grid-3x3'],
    ['Clean preview (only the effect)', () => VPm.setClean(!VP.clean), 'Shift+Alt+Z', 0, VP.clean, 'eye'],
    ['Pause simulations', () => VPm.setSimPaused(!VP.simPaused), 'Shift+Alt+P', 0, VP.simPaused, 'pause'],
    null,
    ['Simple view', () => setAdvanced(false), '', 0, !SET.advanced, 'circle'],
    ['Advanced view', () => setAdvanced(true), '', 0, SET.advanced, 'sliders-horizontal'],
  ];
}
function helpMenu() {
  return [
    ['Manual', () => openDocs(), 'F1', 0, 0, 'book-open'],
    ['Manual (PDF)', () => bridge.openManualPdf(), '', !bridge.native, 0, 'file-text'],
    ['Keyboard shortcuts', () => openDocs('shortcuts'), '', 0, 0, 'keyboard'],
    ['Take the tour', startTour, '', 0, 0, 'compass'],
    ['Start window', showStart, 'Ctrl+N', 0, 0, 'layout-grid'],
    null,
    ['Open data folder', () => bridge.openDataFolder(), '', !bridge.native, 0, 'folder-open'],
    ['About Diffuser', () => info(`About ${APP.name}`, `<p><b>${APP.name} ${esc(bridge.version)}</b>: real-time VFX authoring for games, part of the Kitchen Suite.</p><p class="muted">Free and open. Built with Electron, three.js, Lucide icons and Fontsource fonts (see THIRD-PARTY LICENSES.txt).</p>`), '', 0, 0, 'info'],
  ];
}
function setAdvanced(v) { setSetting('advanced', v); document.body.classList.toggle('advanced', v); bus.emit('settings', 'advanced'); vpHeader(); }

// ---------- viewport panel with its header ----------
let vpHead;
function vpHeader() {
  if (!vpHead) return;
  const on = (c) => (c ? 'on' : '');
  vpHead.innerHTML = `
    <div class="seg" data-doc="viewport-shading">
      <button data-s="solid" class="${on(VP.shading === 'solid')}" data-tip="Solid: grey clay with a studio light, to judge shapes." data-sc="Z">${icon('circle')}</button>
      <button data-s="material" class="${on(VP.shading === 'material')}" data-tip="Material preview: real materials, your lights and the World background." data-sc="Z">${icon('palette')}</button>
      <button data-s="wire" class="${on(VP.shading === 'wire')}" data-tip="Wireframe: polygon outlines only." data-sc="Shift+Z">${icon('box')}</button>
      <button data-s="rendered" class="${on(VP.shading === 'rendered')}" data-tip="Rendered: the path tracer (light bounces, reflections, glass, soft shadows) with the AI denoiser. Speed in Render › Viewport." data-sc="Z" data-doc="render-viewport">${icon('aperture')}</button>
    </div>
    <button data-a="live" class="${on(VP.liveParticles)}" data-tip="Live particles: effects keep running like in Godot's editor. While the timeline plays or you scrub, they follow the playhead exactly." data-doc="particles">${icon('sparkles')}Live</button>
    <button data-a="sim" class="${VP.simPaused ? 'warn-on' : 'on'}" data-tip="${VP.simPaused ? 'Simulations are paused: particles, gas and liquids keep their last frame and use no CPU or GPU. Click to resume.' : 'Simulations are running: particles, gas and liquids evaluate live. Click to pause them all and free the CPU and GPU (like TouchDesigner\'s cook switch). Bakes, renders and exports still work.'}" data-sc="Shift+Alt+P" data-doc="viewport-sims">${icon(VP.simPaused ? 'play' : 'pause')}${VP.simPaused ? 'Sims off' : 'Sims'}</button>
    <span class="sep"></span>
    <div class="seg" data-doc="viewport-transform">
      <button data-g="select" class="${on(VP.gizmo === 'select')}" data-tip="Select only (no gizmo)." data-sc="T">${icon('mouse-pointer-2')}</button>
      <button data-g="move" class="${on(VP.gizmo === 'move')}" data-tip="Move gizmo. Or press G and move the mouse." data-sc="G">${icon('move')}</button>
      <button data-g="rotate" class="${on(VP.gizmo === 'rotate')}" data-tip="Rotate gizmo. Or press R." data-sc="R">${icon('rotate-cw')}</button>
      <button data-g="scale" class="${on(VP.gizmo === 'scale')}" data-tip="Scale gizmo. Or press S." data-sc="S">${icon('scale-3d')}</button>
    </div>
    <button data-a="space" class="flat" data-tip="Gizmo axes: Global (the world's) or Local (the node's own)." data-doc="viewport-transform">${VP.space === 'local' ? 'Local' : 'Global'}</button>
    <div class="seg" data-doc="viewport-snap"><button data-a="snap" class="${on(VP.snap)}" data-tip="Snapping for the gizmo and G/R/S (hold Ctrl to invert)." data-sc="Shift+Tab">${icon('magnet')}</button><button data-a="snapmenu" data-tip="Snap steps.">▾</button></div>
    <span class="sep"></span>
    <button data-a="grid" class="${on(VP.grid && !VP.clean)}" data-tip="Show the ground grid and the X/Z axes." data-doc="viewport">${icon('grid-3x3')}</button>
    <button data-a="clean" class="${on(VP.clean)}" data-tip="Clean preview: hide the grid, simulation boxes, gizmos, icons and the overlay text, so only the effect is left. Nothing in the project changes." data-sc="Shift+Alt+Z" data-doc="viewport-clean">${icon('eye')}</button>
    <button data-a="ortho" class="${on(VP.ortho)}" data-tip="Perspective or orthographic view." data-sc="Numpad 5" data-doc="viewport-nav">${VP.ortho ? 'Ortho' : 'Persp'}</button>
    <button data-a="viewmenu" data-tip="Front, side, top and camera views." data-doc="viewport-nav">${icon('scan-eye')}View ▾</button>
    <span class="grow"></span>
    <button data-a="add" data-tip="Add a shape, an empty, a camera or a light." data-sc="Shift+A" data-doc="scene-add">${icon('plus')}Add ▾</button>`;
  $$('[data-s]', vpHead).forEach((b) => (b.onclick = () => VPm.setShading(b.dataset.s)));
  $$('[data-g]', vpHead).forEach((b) => (b.onclick = () => VPm.setGizmo(b.dataset.g)));
  const A = (k) => $(`[data-a=${k}]`, vpHead);
  A('space').onclick = () => VPm.setSpace(VP.space === 'local' ? 'global' : 'local');
  A('live').onclick = () => { VP.liveParticles = !VP.liveParticles; vpHeader(); };
  A('sim').onclick = () => VPm.setSimPaused(!VP.simPaused);
  A('snap').onclick = () => VPm.setSnap(!VP.snap);
  A('snapmenu').onclick = (e) => menu(e, [
    { head: 'Move step' }, ...[0.0625, 0.1, 0.25, 0.5, 1, 2].map((v) => [v + ' m', () => { VP.moveStep = v; VPm.setSnap(VP.snap); }, '', 0, VP.moveStep === v]),
    { head: 'Rotate step' }, ...[5, 15, 45, 90].map((v) => [v + '°', () => { VP.rotStep = v; VPm.setSnap(VP.snap); }, '', 0, VP.rotStep === v]),
    { head: 'Scale step' }, ...[0.05, 0.1, 0.25, 0.5].map((v) => ['×' + v, () => { VP.scaleStep = v; VPm.setSnap(VP.snap); }, '', 0, VP.scaleStep === v]),
  ], { below: e.currentTarget });
  A('grid').onclick = () => VPm.setGrid(!VP.grid);
  A('clean').onclick = () => VPm.setClean(!VP.clean);
  A('ortho').onclick = VPm.toggleOrtho;
  A('viewmenu').onclick = (e) => menu(e, viewMenu().slice(6, 14), { below: e.currentTarget });
  A('add').onclick = (e) => addMenu(e, e.currentTarget);
}

function registerPanels() {
  registerPanel({ id: 'viewport', title: 'Viewport', icon: 'box', dock: 'centre', doc: 'viewport', tip: 'The 3D view of your scene.', create: (el) => {
    vpHead = h('<div class="toolbar"></div>'); el.appendChild(vpHead);
    const body = h('<div style="flex:1;min-height:0;display:flex"></div>'); el.appendChild(body);
    VPm.createViewport(body); vpHeader(); bus.on('vp-state', vpHeader);
    return {};
  } });
  registerPanel({ id: 'scene', title: 'Scene', icon: 'list-tree', dock: 'left', doc: 'scene', tip: 'The node tree of your scene, like Godot\'s Scene dock.', create: createOutliner });
  registerPanel({ id: 'assets', title: 'Assets', icon: 'package', dock: 'left', doc: 'assets', tip: 'The files imported into this project.', create: createAssets });
  registerPanel({ id: 'inspector', title: 'Inspector', icon: 'sliders-horizontal', dock: 'right', doc: 'inspector', tip: 'Properties of the selected node or keys.', create: createInspector });
  registerPanel({ id: 'world', title: 'World', icon: 'globe', dock: 'right', doc: 'world', tip: 'Background, ambient light and tone mapping (Godot\'s WorldEnvironment).', create: createWorld });
  registerPanel({ id: 'lighting', title: 'Lighting', icon: 'lightbulb', dock: 'left', doc: 'lighting', tip: 'Every light of the scene, light rigs and global illumination (VoxelGI, SDFGI, light maps).', create: createLighting });
  registerPanel({ id: 'animation', title: 'Animation', icon: 'film', dock: 'bottom', doc: 'timeline', tip: 'The AnimationPlayer timeline: animations, tracks and keys.', create: createTimeline });
  registerPanel({ id: 'nodes', title: 'Nodes', icon: 'workflow', dock: 'bottom', doc: 'nodes', tip: 'The node graph of the selected effect or shader.', create: createNodeEditor });
  registerPanel({ id: 'render', title: 'Render', icon: 'aperture', dock: 'right', doc: 'render', tip: 'Render settings: engine, quality, output size.', create: createRenderPanel });
  registerPanel({ id: 'bake', title: 'Bake', icon: 'flame', dock: 'right', doc: 'bake', tip: 'Bake simulations and lighting so renders are instant and exports carry them.', create: createBakePanel });
  registerPanel({ id: 'fxgallery', title: 'Effects', icon: 'wand-sparkles', dock: 'left', doc: 'quickfx', tip: 'Game-ready effects: click one to add it (Pixel or Hi-bit style).', create: createFXGallery });
  registerPanel({ id: 'quickfx', title: 'Quick FX', icon: 'sliders-vertical', dock: 'right', doc: 'quickfx', tip: 'The few settings that matter, the sprite, and Export to Godot.', create: createQuickFXPanel });
  registerPanel({ id: 'sprites', title: 'Sprite Editor', icon: 'brush', dock: 'bottom', doc: 'sprite-editor', tip: 'Draw particle sprites pixel by pixel, with animation frames.', create: createSpritePanel });
  bus.on('show-panel', (id) => showPanel(id));
  registerPanel({ id: 'kits', title: 'Kits', icon: 'package-open', dock: 'left', doc: 'kits', tip: 'Your saved effects, scene (World) presets and the renders Diffuser saved, for every project.', create: createKitsPanel });
  registerPanel({ id: 'result', title: 'Render Result', icon: 'image', dock: 'centre', doc: 'render-result', tip: 'The last rendered picture.', create: createResultPanel });
  registerPanel({ id: 'theme', title: 'Customize Theme', icon: 'palette', dock: 'right', doc: 'theme', tip: 'Theme editor.', create: (el) => { renderThemeEditor(el, { onDone: leaveTheme }); return {}; } });
}

// ---------- shortcuts ----------
let hoverPanel = '';
document.addEventListener('mouseover', (e) => { const p = e.target.closest?.('[data-panel]'); hoverPanel = p ? p.dataset.panel : ''; });
const typing = (e) => { const t = e.target; return t instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'color'].includes(t.type) || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable; };
function onKey(e) {
  if (e.key === 'Escape' && $$('.menu').length) { closeMenus(); e.preventDefault(); return; }
  if (anyDialogOpen() || $('.tour-card')) return;
  if (VPm.inModal() && VPm.modalKey(e)) return;
  const k = e.key, c = e.ctrlKey || e.metaKey, sh = e.shiftKey, alt = e.altKey, code = e.code;
  const run = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
  if (k === 'F1') return run(() => openDocs());
  if (k === 'F12') return run(() => (c ? renderVideo() : renderImage()));
  if (c && sh && k.toLowerCase() === 'i') return run(() => bridge.toggleDevTools());
  if (c && k.toLowerCase() === 's') return run(() => (sh ? F.saveAs() : F.save()));
  if (c && k.toLowerCase() === 'o') return run(F.openDialogFiles);
  if (c && k.toLowerCase() === 'n') return run(showStart);
  if (c && k.toLowerCase() === 'i') return run(() => F.importDialog());
  if (c && k.toLowerCase() === 'e') return run(() => exportDialog(P.doc.target || 'godot'));
  if (c && k === ',') return run(() => showPrefs());
  if (typing(e)) return;
  if (c && !sh && k.toLowerCase() === 'z') return run(() => { if (!undo()) status('Nothing to undo.'); });
  if ((c && sh && k.toLowerCase() === 'z') || (c && k.toLowerCase() === 'y')) return run(() => { if (!redo()) status('Nothing to redo.'); });
  const inTimeline = hoverPanel === 'animation';
  if (c && !sh && k.toLowerCase() === 'g' && selIds().length) return run(() => newFolder(selIds()));   // put the selection in a new folder
  if (c && k.toLowerCase() === 'd') return run(() => (S.keySel.length && inTimeline ? duplicateKeys() : S.keySel.length && !selIds().length ? duplicateKeys() : duplicateSelected()));
  if (c && k.toLowerCase() === 'c' && S.keySel.length) return run(copyKeys);
  if (c && k.toLowerCase() === 'v' && inTimeline) return run(pasteKeys);
  if (k === 'Delete' || (k.toLowerCase() === 'x' && !c && !alt && hoverPanel !== 'animation')) return run(() => { if (S.keySel.length && (inTimeline || k === 'Delete' && hoverPanel !== 'viewport' && hoverPanel !== 'scene')) deleteKeys(); else if (selIds().length) deleteSelected(); else if (S.keySel.length) deleteKeys(); });
  if (k === ' ' && !c) return run(() => (sh ? play(1, true) : togglePlay()));
  if (k === 'F2') return run(() => startRename(S.sel[S.sel.length - 1]));
  if (alt && sh && !c && k.toLowerCase() === 'z') return run(() => VPm.setClean(!VP.clean));
  if (alt && sh && !c && k.toLowerCase() === 'p') return run(() => VPm.setSimPaused(!VP.simPaused));
  if (c || alt && !['h', 'a'].includes(k.toLowerCase())) return;
  if (inTimeline) {
    if (k.toLowerCase() === 'a' && !alt) return run(selectAllKeys);
    if (k === 'Home') return run(() => { fitView(); refreshTimeline(); });
  }
  if (k === 'ArrowLeft') return run(() => (sh ? setTime(0) : nudgeTime(-1)));
  if (k === 'ArrowRight') return run(() => (sh ? setTime(currentAnim()?.length || 0) : nudgeTime(1)));
  if (k.toLowerCase() === 'i') return run(() => keyTransforms());
  if (sh && k.toLowerCase() === 'a') return run(() => addMenu({ clientX: lastMouse.x, clientY: lastMouse.y }));
  if (k.toLowerCase() === 'a' && alt) return run(() => VPm.select([]));
  if (k.toLowerCase() === 'a') return run(() => VPm.select(Object.keys(P.doc.scene.nodes).filter((id) => id !== P.doc.scene.root)));
  if (k.toLowerCase() === 'h') return run(() => hideSelected(alt));
  if (sh && k.toLowerCase() === 'c') return run(() => VPm.pilotCamera(undefined, S.sel.find((id) => node(id)?.type === 'Camera3D') || null));
  if (sh && k === 'Tab') return run(() => VPm.setSnap(!VP.snap));
  if (k.toLowerCase() === 'z' && sh) return run(() => VPm.setShading(VP.shading === 'wire' ? 'material' : 'wire'));
  if (k.toLowerCase() === 'z') return run(() => VPm.setShading({ solid: 'material', material: 'rendered', rendered: 'solid', wire: 'solid' }[VP.shading] || 'material'));
  if (k.toLowerCase() === 't') return run(() => menu({ clientX: lastMouse.x, clientY: lastMouse.y }, [{ head: 'Tool' }, ['Select', () => VPm.setGizmo('select'), '', 0, VP.gizmo === 'select', 'mouse-pointer-2'], ['Move', () => VPm.setGizmo('move'), 'G', 0, VP.gizmo === 'move', 'move'], ['Rotate', () => VPm.setGizmo('rotate'), 'R', 0, VP.gizmo === 'rotate', 'rotate-cw'], ['Scale', () => VPm.setGizmo('scale'), 'S', 0, VP.gizmo === 'scale', 'scale-3d']]));
  if (['g', 'r', 's'].includes(k.toLowerCase()) && (hoverPanel === 'viewport')) return run(() => VPm.modalStart(k.toUpperCase()));
  if (k.toLowerCase() === 'f' || code === 'NumpadDecimal') return run(VPm.frameSelected);
  if (k === 'Home') return run(VPm.viewHome);
  const num = code.startsWith('Numpad') ? code.slice(6) : (hoverPanel === 'viewport' && /^Digit[013579]$/.test(code) ? code.slice(5) : null);
  if (num === '1') return run(() => VPm.viewAxis('z', e.ctrlKey));
  if (num === '3') return run(() => VPm.viewAxis('x', e.ctrlKey));
  if (num === '7') return run(() => VPm.viewAxis('y', e.ctrlKey));
  if (num === '5') return run(VPm.toggleOrtho);
  if (num === '9') return run(VPm.viewHome);
  if (num === '0') return run(VPm.toggleCameraView);
}
let lastMouse = { x: 300, y: 300 };
addEventListener('mousemove', (e) => { lastMouse = { x: e.clientX, y: e.clientY }; }, { passive: true });

// ---------- drag and drop ----------
export async function readDropped(e) {
  const out = [];
  for (const f of [...(e.dataTransfer?.files || [])]) out.push({ path: bridge.pathForFile(f) || f.name, name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
  return out;
}
function initDrop() {
  // The "Drop to import" hint must always go away: panels that take their own drops (the Material
  // Editor's texture slots, the viewport's material/piece drops) stop the event before it reaches
  // window, so the hint is also cleared in the capture phase, on dragend, and when dragover stops.
  let dragTimer = 0;
  const clearDrag = () => { clearTimeout(dragTimer); VPm.vpContainer()?.classList.remove('drag-over'); };
  addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; VPm.vpContainer()?.classList.add('drag-over'); clearTimeout(dragTimer); dragTimer = setTimeout(clearDrag, 300); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) clearDrag(); });
  addEventListener('drop', clearDrag, true);
  addEventListener('dragend', clearDrag, true);
  addEventListener('drop', async (e) => {
    clearDrag();
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault(); const files = await readDropped(e); if (files.length) { closeStart(); await F.openFiles(files); }
  });
}

// ---------- closing ----------
async function closeRequest() {
  if (await F.guard('closing')) { await flushSettings(); await bridge.closeNow(); }
}

// ---------- status bar hints ----------
const HINTS = {
  viewport: () => (SET.navStyle === 'blender' ? 'Middle-drag orbit · Shift+middle pan' : 'Left-drag orbit · Right-drag pan') + ' · Wheel zoom · Click select · G/R/S move/rotate/scale · I key · Shift+A add · F frame · Numpad 1/3/7 views · Space play',
  animation: () => 'Click ruler: scrub · Drag keys · Double-click: insert key · Right-click: easing · Ctrl+wheel zoom · Del delete keys · Space play',
  scene: () => 'Click select · Ctrl+click add · Drag onto a node: make child · Double-click rename · Right-click for more',
  inspector: () => 'Drag a number left/right to change it, click to type · Key icon: insert a key at the playhead',
  assets: () => 'Double-click: add another copy to the scene · Right-click: reimport, remove',
  world: () => 'Background and lights show in Material shading',
  theme: () => 'Changes apply live and are saved automatically',
};
document.addEventListener('mouseover', (e) => { const p = e.target.closest?.('[data-panel]')?.dataset.panel; const el = $('#status-hint'); if (el) el.textContent = p && HINTS[p] ? HINTS[p]() : 'Hover any control for help · F1 manual'; });
function statusRight() {
  const st = VPm.sceneStats(); const a = currentAnim();
  const pc = VPm.particleCount(); const el = $('#status-right'); if (el) el.textContent = `Nodes ${st.nodes} · Tris ${st.tris.toLocaleString()}${pc ? ` · Particles ${pc.toLocaleString()}` : ''}${a ? ` · ${a.name} ${S.time.toFixed(2)} / ${a.length.toFixed(2)} s` : ''} · ${APP.name} ${APP.short}`;
}

// ---------- start ----------
async function main() {
  await loadSettings();
  initTheme();
  document.body.classList.toggle('advanced', !!SET.advanced);
  initTooltips(); initTextFieldMenus();
  topbar();
  registerPanels();
  setOutlinerActions({ addMenu, importDialog: () => F.importDialog(), nodeMenu });
  setInspectorActions({ reimport: F.reimport, showAssets: (id) => { showPanel('assets'); showAsset(id); }, deleteKeys, viewCamera: VPm.viewCamera,
    restartParticles: VPm.restartParticles, openNodes: (id) => { VPm.select([id]); if (!isPanelShown('nodes')) switchWorkspace('effects'); showPanel('nodes'); }, editCode: editShaderCode, showCode: showShaderCode });
  setNodeActions({ addParticles: () => { addItems().find((x) => x?.id === 'particles').items[0][1](); } });
  VPm.setTypeTool({ type: typeText, click: typingClick });
  setAssetActions({ importDialog: () => F.importDialog(), reimport: F.reimport });
  setStartActions({ tour: startTour, switchWorkspace, readDropped });
  F.setViewHooks({ get: VPm.getViewState, set: VPm.setViewState, frame: VPm.frameSelected, select: VPm.select });
  // PBR Maker add-on (Preferences › Add-ons): its panels and its Materials workspace
  if (pbrMakerOn()) {
    registerPanel({ id: 'matlib', title: 'Material Library', icon: 'palette', dock: 'left', doc: 'pbr-maker', tip: 'PBR Maker: presets, this project\'s materials and My library. Drag one onto a mesh.', create: createMaterialLibrary });
    registerPanel({ id: 'mateditor', title: 'Material Editor', icon: 'paintbrush', dock: 'right', doc: 'pbr-maker', tip: 'PBR Maker: preview and edit the selected material.', create: createMaterialEditor });
    BUILTIN.materials = MATERIALS_WORKSPACE;
  }
  initWorkspaces(); initSplitters();
  bus.on('vp-context', ({ ev, id }) => (id ? nodeMenu(ev, id) : addMenu(ev)));
  let shadingBefore = null;
  bus.on('workspace', (w) => {
    if (w === 'animation') setTimeout(() => { fitView(); refreshTimeline(); }, 30);
    // like Blender, the Rendering workspace opens in Rendered shading
    if (w === 'rendering' && VP.shading !== 'rendered') { shadingBefore = VP.shading; VPm.setShading('rendered'); }
    else if (w !== 'rendering' && w !== 'theme' && shadingBefore && VP.shading === 'rendered') { VPm.setShading(shadingBefore); shadingBefore = null; }
  });
  for (const ev of ['doc', 'time', 'anim', 'vp-loaded']) bus.on(ev, statusRight);
  addEventListener('keydown', onKey);
  initDrop(); VPm.initPieceDrop(placePiece); if (pbrMakerOn()) VPm.initMaterialDrop(dropMaterial);
  bridge.onCloseRequest(closeRequest);
  bridge.onOpenPaths(async (paths) => { for (const p of paths) { closeStart(); await F.openPath(p); } });
  await F.newProject('default', { skipGuard: true });
  setTimeout(() => { fitView(); refreshTimeline(); }, 50);
  initMcp();
  await loadPlugins();
  if (REG.menuItems.length) {
    const b = h(`<button class="mbtn" id="mb-plugins">Plug-ins ▾</button>`); $('#mb-ws').after(b);
    b.onclick = (e) => menu(e, REG.menuItems.map((m) => [m.label, () => { try { m.run(); } catch (err) { toast(esc(m.plugin + ': ' + err.message), 'warn'); } }, m.sc, 0, 0, 'puzzle']), { below: b });
  }
  F.startAutosave();
  bus.on('shader-error', ({ id, msg }) => { if (!$('.code-ed')) toast(`The shader of "${esc(node(id)?.name || '')}" has an error, so it shows its plain material: ${esc(msg || '')}`, 'warn'); });
  loadWhiskBuiltins().then(() => VPm.refreshShaders()).catch(() => {});
  bus.on('project-loaded', () => { FX.lang = P.doc.target || 'godot'; });
  FX.lang = P.doc.target || 'godot';
  setTimeout(preloadDenoiser, 4000);
  setInterval(statusRight, 1000);
  const startup = await bridge.startupFiles();
  if (await K.exportJob()) {   // started by Kitchen Easy Import (docs/EXPORT_JOBS.md): open, export for Godot, quit
    window.__diffuser = { P, S, SET, bus, VP: VPm, F };
    await K.runExportJob(exportJob); return;
  }
  const noStart = new URLSearchParams(location.search).has('nostart'); // screenshots and tests start without the start window
  if (startup?.length) { for (const p of startup) await F.openPath(p); }
  else if (SET.showStart && !noStart) await showStart();
  await firstRunWelcome();
  if (!SET.tourDone && !noStart && bridge.native) { closeStart(); startTour(); }
  statusRight();
  window.__diffuser = { P, S, SET, bus, VP: VPm, F, switchWorkspace, openDocs, showPrefs, showStart, startTour, showClaude, mcp: (n, a) => import('./mcp.js').then((m) => m.mcpCall(n, a)) };
  bus.emit('ready');
}
// ---------------------------------------------------------------- export job (docs/EXPORT_JOBS.md)
// The project goes through File ▸ Export ▸ Godot 4 project, exactly as when the user does it; the add-on then takes the parts it
// was asked for (effects, world, meshes) out of that scene. Runs with a throw-away data folder, never the user's.
async function exportJob(spec, io) {
  await F.openPath(spec.input);
  if (!P.file) throw new Error('Diffuser could not open ' + spec.input);
  await new Promise((r) => setTimeout(r, 600));   // let the viewport build the scene once (shaders, models, liquids)
  const { runExport } = await import('./export/index.js');
  if (spec.options?.engine === 'unreal') {   // the files of Export ▸ Unreal Engine 5, and its import script
    io.progress('exporting for Unreal'); const r = await runExport('unreal', spec.out.replace(/[\\/]+$/, ''), { quiet: true }); if (!r) throw new Error('The Unreal export stopped (see the messages above).');
    const dir = r.dir.replace(/\\/g, '/').split('/').pop(), notes = (r.report || []).filter((x) => x[0] === 'skip' || x[0] === 'convert').map((x) => `${x[1]}: ${x[2]}`);
    return { items: [{ id: 'diffuser:unreal:' + (P.doc.id || P.doc.name), kind: 'unreal-scene', name: P.doc.name, main: `${dir}/${r.main}`, folder: dir, files: [], meta: { script: `${dir}/${r.main}`, manifest: `${dir}/manifest.json`, glb: `${dir}/scene.glb` } }], warnings: notes };
  }
  io.progress('exporting for Godot 4');
  const res = await runExport('godot', spec.out.replace(/[\\/]+$/, ''), { quiet: true });
  if (!res) throw new Error('The Godot export stopped (see the messages above).');
  const folder = res.dir.replace(/\\/g, '/').split('/').pop();
  const types = {}; for (const n of Object.values(P.doc.scene?.nodes || {})) types[n.type] = (types[n.type] || 0) + 1;
  const warnings = (res.report || []).filter((r) => r[0] === 'skip' || r[0] === 'convert').map((r) => `${r[1]}: ${r[2]}`);
  return { items: [{ id: 'diffuser:scene:' + (P.doc.id || P.doc.name), kind: 'godot-project', name: P.doc.name, main: `${folder}/${res.main}`, folder,
    files: [], meta: { node_types: types, fps: P.doc.fps || null, target: P.doc.target || 'godot' } }], warnings };
}
main().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:auto 10px 30px auto;background:#600;color:#fff;padding:10px;z-index:9999">Diffuser could not start: ${esc(e.message)}</div>`); });
