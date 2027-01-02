// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - UI wiring
import { store } from './store.js';
import { register as registerTexture, TEX, genTiles, saveTexture, loadBuiltins, onTexturesChanged, CATEGORIES, loadProjectTextures, deleteTexture } from './textures.js';
import { SHAPES, PARAM_INFO, INT_PARAMS, CUSTOM_SHAPES, DETAIL_PARAMS, buildFaces } from './geom.js';
import * as THREE from '../vendor/three.module.js';
import { PLUGINS, loadPlugins } from './plugins.js';
import { HOOK, standsAuto, BAKE_DEFAULTS, LOOKS, kitOf, kitsIn, withLook, bakePiece, bakedMesh } from './bake.js';
import { KITS, kitsOn, kitBadge, setKit, kitsForCollection } from './kits.js';
import { PLUGIN_PREFABS, BUILTIN_PREFABS, PREFAB_CATS, allPrefabs, prefabById, loadUserPrefabs, saveUserPrefab, deleteUserPrefab } from './prefabs.js';
import * as E from './editor.js';
import { openPixelEditor, editorOpen } from './pixeleditor.js';
import * as ME from './meshedit.js';
import { makeVariants, RULES } from './variants.js';
import { ASSETS, loadAssets, importGLB, pruneAssets } from './assets.js';
import { shaderById, convertible, setShaderLibrary, refreshFxTextures, PRESETS, onFx, effectiveShader, newShader, FX, KIT_FX, maskRef, bakeShaderFrame } from './fx.js';
import { initShading, render as renderShading, shaderSwatches, wireSwatches, newMenu as newShaderMenu, selectShader, openBrowser as openShaderBrowser, paramsHTML, wireParams, maskDialog } from './shadingui.js';
import { voxelize, estimate as voxEstimate, voxelFace } from './voxel.js';
import { addAsset } from './assets.js';
import { ic } from './icons.js';
import * as LVL from './level.js';
import * as Layout from './layout.js';
import { THEME, applyTheme, initTheme, initThemeModule, renderTheme, importThemeFile, isThemeFile, flushTheme, applySuiteChoice } from './theme.js';
import { initAnim, setActive as setAnimActive, render as renderAnim, animKey, AS } from './animui.js';
import { exportPieceGLB, exportLibraryGLB, godotScript, exportReadme, safeName, exportUnreal, exportLevelGLB, XO } from './export.js';
import { ENGINES, ENGINE_MAT, exportFate, capShader } from './fx.js';
import { encodeWsk, decodeWsk, withKitTextures, loadModel, THREE_FORMATS, BLENDER_FORMATS, EXPORT_FORMATS, buildExportScene, exportFiles, exportEach } from './fileio.js';
import { importObject } from './assets.js';
import * as K from '/kitchen-ui/kitchen-ui.js';   // the suite's shared interface kit (packages/suite-core/ui)

const $ = (s, r = document) => r.querySelector(s); const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let COL = null; let saveT = null; const thumbT = {};
const ED = E.ED;

export function toast(msg, kind = '') { const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; $('#toasts').appendChild(t); setTimeout(() => t.classList.add('out'), 3200); setTimeout(() => t.remove(), 3800); }
E.on('toast', toast);
// ---------------- beta: remember recent errors for bug reports (K.openBugReport adds them) ----------------
const ERRLOG = []; const logErr = (m) => { ERRLOG.push(new Date().toISOString().slice(11, 19) + ' ' + String(m).slice(0, 500)); if (ERRLOG.length > 40) ERRLOG.shift(); };
let errT = 0; const errToast = () => { if (Date.now() - errT < 30000) return; errT = Date.now(); try { toast('Something went wrong inside Whisk. Your work is autosaved - if it happens again, press the bug button (top right) to report it.', 'warn'); } catch (e) { } };
window.addEventListener('error', (e) => { if (!e.message) return; logErr(e.message + ' @ ' + String(e.filename || '').split('/').pop() + ':' + e.lineno); errToast(); });
window.addEventListener('unhandledrejection', (e) => { const r = e.reason; logErr('promise: ' + (r && (r.stack ? r.stack.split('\n').slice(0, 3).join(' | ') : r.message) || r)); errToast(); });
{ const ce = console.error.bind(console); console.error = (...a) => { try { logErr(a.map(x => x && x.stack ? x.stack.split('\n').slice(0, 3).join(' | ') : typeof x === 'object' ? JSON.stringify(x)?.slice(0, 200) : String(x)).join(' ')); } catch (e) { } ce(...a); }; }
function systemInfo() { let gpu = '?'; try { const gl = E.getRenderer().getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (e) { }
  const parts = COL ? COL.pieces.reduce((n, p) => n + p.parts.length, 0) : 0;
  return [`Whisk ${APP_VERSION} (${VERSION_LABEL})`, `System: ${navigator.userAgent.replace(/.*?\(([^)]*)\).*/, '$1')}`, `Electron: ${(navigator.userAgent.match(/Electron\/([\d.]+)/) || [, 'browser'])[1]} · GPU: ${gpu}`,
    `Screen: ${screen.width}x${screen.height} @${devicePixelRatio} · window ${innerWidth}x${innerHeight}`, `Workspace: ${WS.active} · mode: ${ME.editing() ? 'Edit' : ED.paint ? 'Paint' : 'Object'} · shading: ${ED.shading} · shaders for: ${FX.lang}`,
    `Collection: ${COL ? COL.pieces.length + ' pieces, ' + parts + ' parts, ' + (COL.shaders || []).length + ' shaders, ' + (COL.levels || []).length + ' levels' : '-'}`, '', 'Recent errors:', ...(ERRLOG.length ? ERRLOG : ['(none)'])].join('\n'); }
function ask(title, fields, ok = 'OK') { return new Promise((res) => { const m = $('#askModal'); m.innerHTML = `<div class="mini"><b>${esc(title)}</b>${fields.map((f, i) => f.type === 'select'
    ? `<label>${esc(f.label)}<select data-i="${i}">${f.options.map(o => `<option ${o === f.value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`
    : `<label>${esc(f.label)}<input data-i="${i}" value="${esc(f.value ?? '')}"></label>`).join('')}<div class="row end"><button data-x>Cancel</button><button class="primary" data-ok>${esc(ok)}</button></div></div>`;
  m.classList.add('open'); const first = $('input,select', m); first && first.focus(); first && first.select && first.select();
  const done = (v) => { m.classList.remove('open'); m.innerHTML = ''; res(v); };
  $('[data-x]', m).onclick = () => done(null); $('[data-ok]', m).onclick = () => done($$('[data-i]', m).map(i => i.value));
  m.onkeydown = (e) => { if (e.key === 'Enter') $('[data-ok]', m).click(); if (e.key === 'Escape') done(null); }; }); }
const confirmBox = async (msg) => (await ask(msg, [], 'Yes')) !== null;
const promptBox = async (title, value = '') => { const r = await ask(title, [{ label: '', value }]); return r ? r[0] : null; };

// ---------------- collections & pieces ----------------
function newPieceFromPrefabs(name, prefabIds) { const piece = { id: E.uid(), name, parts: [], groups: {} }; return piece; }
function starterCollection() {
  const col = { name: 'My kit', version: 1, pieces: [], textures: [], bake: { ...BAKE_DEFAULTS }, export: { unlit: true, collision: true, separate: false } };
  const piece = { id: E.uid(), name: 'floor_ottoman', parts: [], groups: {} }; col.pieces.push(piece); return col;
}
async function seedStarter(col) { // a small example piece made from prefabs
  const piece = col.pieces[0]; const prev = ED.piece; ED.piece = piece;
  E.instancePrefab(prefabById('body_plaster'), [0, 0, 0], 0, { noUndo: true, noMesh: true });
  E.instancePrefab(prefabById('cornice_4'), [0, 2.7, 2], 0, { noUndo: true, noMesh: true, forceGroup: true });
  E.instancePrefab(prefabById('plinth_4'), [0, 0, 2], 0, { noUndo: true, noMesh: true, forceGroup: true });
  for (const x of [-1, 1]) E.instancePrefab(prefabById('win_arch'), [x, 0.75, 2], 0, { noUndo: true, noMesh: true });
  for (const x of [-1.86, 1.86]) E.instancePrefab(prefabById('pilaster'), [x, 0, 2], 0, { noUndo: true, noMesh: true, forceGroup: true });
  ED.piece = prev;
}
// new projects start from a template: the Whisk default cube, the Ottoman floor example, or empty. They are kept in memory
// (not written to the library) until you change something, so opening Whisk does not pile up empty "untitled" kits.
const TEMPLATES = { cube: 'Default cube', ottoman: 'Ottoman floor', empty: 'Empty' };
function cubeParts() { return [{ id: E.uid(), shape: 'box', p: { w: 2, h: 2, d: 2, bevel: 0, top: 0 }, pos: [0, 0, 0], rot: [0, 0, 0], mat: { tex: 'stone_l', h: 0, s: 0, v: 0, map: 'auto' }, cap: null, name: 'Cube', tags: ['body'] }]; }
async function templateCollection(kind, name) {
  const col = { ...starterCollection(), name, pieces: [] };
  if (kind === 'ottoman') { col.pieces.push({ id: E.uid(), name: 'floor_ottoman', parts: [], groups: {} }); await seedStarter(col); }
  else if (kind === 'cube') col.pieces.push({ id: E.uid(), name: 'cube', parts: cubeParts(), groups: {} });
  else col.pieces.push({ id: E.uid(), name: 'piece_1', parts: [], groups: {} });
  return col; }
async function newProject(kind = 'cube') { if (!await confirmLeave()) return false; await saveNow(); const have = await store.listCollections(); let name = 'untitled', n = 2; while (have.includes(name)) name = 'untitled_' + n++;
  const col = await templateCollection(kind, name); col._fresh = true; await useCollection(col); setDirty(false); if (ED.piece.parts[0]) E.setSelection([ED.piece.parts[0].id]); E.viewPreset(9); E.frameSelection(); }
async function openCollection(name) {
  let col = name ? await store.loadCollection(name) : null; if (!col) { col = starterCollection(); await seedStarter(col); await store.saveCollection(col); }
  await useCollection(col); }
async function useCollection(col) {
  col.bake = { ...BAKE_DEFAULTS, ...(col.bake || {}) }; col.export = { unlit: true, collision: true, separate: false, ...(col.export || {}) }; col.textures = col.textures || [];
  if (COL && COL._fresh && !DIRTY) { /* an untouched new project is simply dropped */ }
  COL = col; ensureKitFx(col); setShaderLibrary(col.shaders, col.texFx); await loadAssets(col); await kitsForCollection(col); await loadProjectTextures(col); refreshFxTextures(); const s = await store.getSettings(); if (!col._fresh) { s.last = col.name; s.recentCols = [col.name, ...(s.recentCols || []).filter(x => x !== col.name)].slice(0, 8); } await store.setSettings(s);
  E.loadPiece(col.pieces[0] || addPiece('piece_1', true)); renderLibrary(); renderBake(); DIRTY = false; updateTitle(); LVL.LV.undo = []; LVL.LV.redo = []; LVL.refresh();
}
function ensureKitFx(col) { col.shaders = col.shaders || []; col.texFx = col.texFx || {}; if (col.kitFx >= 1 && col.kitHolo === undefined) col.kitHolo = 1; if (col.kitFx >= 2 && col.kitBelt === undefined) col.kitBelt = 1; // older files
  const add = (id, preset, name, params) => { if (col.shaders.some(s => s.id === id)) return; const s = newShader('preset', preset); s.id = id; s.name = name; Object.assign(s.params, params); col.shaders.push(s); };
  const usesTex = (list) => (col.pieces || []).some(pc => (pc.parts || []).some(pt => pt.mat && (list.includes(pt.mat.tex) || list.includes(pt.cap))));
  // the kit's holo textures come animated (only once, and only when the collection uses them)
  if (!col.kitHolo && usesTex([...KIT_FX.cracks, ...KIT_FX.signs])) { col.kitHolo = 1; add('kit_holo_cracks', 'glowflow', 'Holo cracks (kit)', { tint: false, base: 0.7, wave: 1.6, spacing: 2.5, width: 0.5, speed: 1.0 }); add('kit_holo_sign', 'holosign', 'Hologram sign (kit)', {});
    for (const t of KIT_FX.cracks) if (!(t in col.texFx)) col.texFx[t] = 'kit_holo_cracks'; for (const t of KIT_FX.signs) if (!(t in col.texFx)) col.texFx[t] = 'kit_holo_sign'; }
  // conveyor belts scroll, and their belt follows the ramp
  const belts = []; (col.pieces || []).forEach(pc => (pc.parts || []).forEach(pt => { if (pt.cap === 'conveyor' || (pt.mat && pt.mat.tex === 'conveyor')) belts.push(pt); }));
  if (belts.length && !col.kitBelt) { col.kitBelt = 1; add('kit_conveyor', 'scroll', 'Conveyor (kit)', { dir: 'up', speed: 0.5, glow: 1.2 }); if (!('conveyor' in col.texFx)) col.texFx.conveyor = 'kit_conveyor';
    belts.forEach(pt => { if (pt.mat && (!pt.mat.map || pt.mat.map === 'auto')) pt.mat.map = 'beltx'; }); } }
function texFxMenu(e, t) { const cur = COL.texFx?.[t.id]; menu(e, [[`— every part with “${t.name}” uses —`, null, '', true], ['Just the texture (no shader)', () => setTexFx(t.id, null), '', false, !cur],
  ...(COL.shaders || []).map(sh => [sh.name, () => setTexFx(t.id, sh.id), '', false, cur === sh.id])]); }
function setTexFx(tid, shId) { COL.texFx = COL.texFx || {}; if (shId) COL.texFx[tid] = shId; else delete COL.texFx[tid]; setShaderLibrary(COL.shaders, COL.texFx); E.rebuildAll(); renderInspector(); renderShading(); scheduleSave(); setDirty(true);
  toast(shId ? `Parts with this texture now use “${shaderById(shId)?.name}” (unless a part picks another shader)` : 'Texture without shader'); }
function addPiece(name, silent) { const p = { id: E.uid(), name, parts: [], groups: {}, added: Date.now() }; COL.pieces.push(p); if (!silent) { E.loadPiece(p); renderLibrary(); scheduleSave(); } return p; }
function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(saveNow, 900); }
async function saveNow() { if (!COL) return; clearTimeout(saveT); if (COL._fresh && !DIRTY) return; delete COL._fresh; pruneAssets(COL); await store.saveCollection(COL); }
let DIRTY = false; // changes since the project file (.wsk) was last saved
function setDirty(d) { DIRTY = d; updateTitle(); }
E.on('changed', () => { scheduleSave(); if (!DIRTY) setDirty(true); if (ED.piece) { clearTimeout(thumbT[ED.piece.id]); thumbT[ED.piece.id] = setTimeout(() => { E.dropThumb('piece:' + ED.piece.id); renderLibrary(); }, 700); } if (ED.bakePreview) E.setBakePreview(null); });

// ---------------- left: library ----------------
const LIB = { q: '', sort: 'added', sel: new Set(), last: null };
function libPieces() { let l = COL.pieces.map((p, i) => ({ p, i })); const q = LIB.q.trim().toLowerCase(); if (q) l = l.filter(x => x.p.name.toLowerCase().includes(q));
  const at = (x) => x.p.added || x.i; if (LIB.sort === 'newest') l.sort((a, b) => at(b) - at(a) || b.i - a.i); else if (LIB.sort === 'az') l.sort((a, b) => a.p.name.localeCompare(b.p.name, undefined, { numeric: true })); else if (LIB.sort === 'za') l.sort((a, b) => b.p.name.localeCompare(a.p.name, undefined, { numeric: true })); else l.sort((a, b) => a.i - b.i);
  return l.map(x => x.p); }
function bulkShader(list, shId) { let n = 0; for (const pc of list) for (const x of pc.parts) { if (x.shape === 'mesh') continue; if (shId) x.mat.shader = shId; else { x.mat.shader = 'none'; } n++; }
  if (list.includes(ED.piece)) E.rebuildAll(); list.forEach(pc => E.dropThumb('piece:' + pc.id)); renderLibrary(); scheduleSave(); setDirty(true); toast(shId ? `Shader on ${n} parts in ${list.length} pieces` : `Shaders removed from ${list.length} pieces`); }
async function renderLibrary() {
  const cols = await store.listCollections(); if (COL && !cols.includes(COL.name)) cols.unshift(COL.name); const el = $('#tab-library');
  el.innerHTML = `<div class="row"><select id="colSel">${cols.map(c => `<option ${c === COL.name ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <button title="New collection" id="colNew">＋</button><button title="Rename collection" id="colRen">✎</button><button title="Delete collection" id="colDel">🗑</button></div>
    <div class="row"><button id="colImp" title="Import a Whisk collection, merge one, or bring in .glb models">Import ▾</button><button id="openDir" title="Open the data folder">Folder</button></div>
    <div class="sect">Pieces in “${esc(COL.name)}” <span class="muted">${COL.pieces.length}</span></div>
    <div class="row libtools"><input id="libQ" placeholder="search pieces…" value="${esc(LIB.q)}" title="Find pieces by name"><select id="libSort" title="Order of the pieces">${[['added', 'Oldest first'], ['newest', 'Newest first'], ['az', 'Name A–Z'], ['za', 'Name Z–A']].map(([v, n]) => `<option value="${v}" ${LIB.sort === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    ${LIB.sel.size > 1 ? `<div class="libbulk"><b>${LIB.sel.size} selected</b><button id="lbShader" title="Put a shader material on every part of the selected pieces">Shader ▾</button><button id="lbTex" title="Replace a texture in all the selected pieces">Texture ▾</button><button id="lbDel" class="danger">Delete</button><button id="lbNone" class="ghost">✕</button></div>` : '<div class="hint tiny">Ctrl+click / Shift+click to select several pieces.</div>'}
    <div class="pieces">${libPieces().map(p => `<div class="piece ${ED.piece && p.id === ED.piece.id ? 'on' : ''} ${LIB.sel.has(p.id) ? 'msel' : ''}" data-id="${p.id}"><img alt="" data-thumb="${p.id}" src="${E.cachedThumb('piece:' + p.id) || ''}"><span>${esc(p.name)}</span>
      <i class="act" data-act="dup" title="Duplicate">${ic('copy', 14, 'data-act="dup"')}</i><i class="act" data-act="ren" title="Rename">${ic('pencil', 14, 'data-act="ren"')}</i><i class="act" data-act="del" title="Delete">${ic('trash-2', 14, 'data-act="del"')}</i></div>`).join('')}</div>
    <div class="row"><button class="primary" id="pNew">＋ New piece</button><button id="pVar" title="Generate style-consistent variants of the current piece">✨ Variants…</button></div>
    <button class="big" id="libExp">⬇ Export library for Godot…</button>`;
  queueThumbs(el);
  $('#colSel').onchange = async (e) => { if (!await confirmLeave()) { e.target.value = COL.name; return; } await saveNow(); openCollection(e.target.value); };
  $('#colNew').onclick = newCollection;
  $('#colRen').onclick = async () => { const r = await ask('Rename collection', [{ label: 'Name', value: COL.name }]); if (!r || !r[0].trim()) return; const old = COL.name; COL.name = safeName(r[0]); await store.saveCollection(COL); if (old !== COL.name) await store.deleteCollection(old); $('#colName').textContent = COL.name; updateTitle(); renderLibrary(); };
  $('#colDel').onclick = async () => { if (cols.length < 2) return toast('This is your only collection', 'warn'); if (!await confirmBox(`Delete collection “${COL.name}” and all its pieces?`)) return; await store.deleteCollection(COL.name); openCollection((await store.listCollections())[0]); };
  $('#colImp').onclick = (e) => menu(e, importItems());
  $('#openDir').onclick = async () => { if (store.desktop) store.openFolder(); else toast('Data is stored in this browser: ' + await store.userDir()); };
  const q = $('#libQ'); q.oninput = () => { LIB.q = q.value; const pos = q.selectionStart; renderLibrary().then(() => { const q2 = $('#libQ'); if (q2) { q2.focus(); q2.setSelectionRange(pos, pos); } }); };
  $('#libSort').onchange = (e) => { LIB.sort = e.target.value; renderLibrary(); };
  if ($('#lbDel')) { const chosen = () => COL.pieces.filter(p => LIB.sel.has(p.id));
    $('#lbNone').onclick = () => { LIB.sel.clear(); renderLibrary(); };
    $('#lbDel').onclick = async () => { const list = chosen(); if (!await confirmBox(`Delete ${list.length} pieces? (${list.slice(0, 6).map(p => p.name).join(', ')}${list.length > 6 ? '…' : ''})`)) return;
      COL.pieces = COL.pieces.filter(p => !LIB.sel.has(p.id)); LIB.sel.clear(); if (!COL.pieces.length) addPiece('piece_1', true); if (!COL.pieces.includes(ED.piece)) E.loadPiece(COL.pieces[0]); renderLibrary(); scheduleSave(); setDirty(true); toast(`Deleted ${list.length} pieces`); };
    $('#lbShader').onclick = (e) => { const list = chosen(); const shs = COL.shaders || [];
      menu(e, [['— on every part of ' + list.length + ' pieces —', null, '', true], ...shs.map(sh => [sh.name, () => bulkShader(list, sh.id)]), ...(shs.length ? [null] : []), ['Remove shaders', () => bulkShader(list, null)],
        ['New shader first… (Shading workspace)', () => useWorkspace('Shading')]]); };
    $('#lbTex').onclick = async () => { const list = chosen(); const used = [...new Set(list.flatMap(p => p.parts.map(x => x.mat && x.mat.tex)).filter(Boolean))];
      const names = Object.values(TEX).filter(t => t.scope !== 'temp' && !t.id.endsWith('__emis')).map(t => t.id);
      const r = await ask(`Replace a texture in ${list.length} pieces`, [{ type: 'select', label: 'Texture used now', value: used[0], options: used }, { type: 'select', label: 'Replace with', value: used[0], options: names }]); if (!r) return;
      let n = 0; for (const pc of list) for (const x of pc.parts) { if (x.mat && x.mat.tex === r[0]) { x.mat.tex = r[1]; n++; } if (x.cap === r[0]) { x.cap = r[1]; n++; } }
      if (list.includes(ED.piece)) E.rebuildAll(); list.forEach(pc => E.dropThumb('piece:' + pc.id)); renderLibrary(); scheduleSave(); setDirty(true); toast(`Replaced on ${n} parts`); }; }
  $$('.piece', el).forEach(d => d.onclick = async (e) => { const p = COL.pieces.find(x => x.id === d.dataset.id); const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act && (e.ctrlKey || e.metaKey || e.shiftKey)) { if (e.shiftKey && LIB.last) { const ids = libPieces().map(x => x.id); const a = ids.indexOf(LIB.last), b = ids.indexOf(p.id); if (a >= 0 && b >= 0) ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(i => LIB.sel.add(i)); }
      else { if (!LIB.sel.size && ED.piece) LIB.sel.add(ED.piece.id); LIB.sel.has(p.id) ? LIB.sel.delete(p.id) : LIB.sel.add(p.id); } LIB.last = p.id; renderLibrary(); return; }
    if (!act) { LIB.sel.clear(); LIB.last = p.id; }
    if (act === 'del') { if (!await confirmBox(`Delete piece “${p.name}”?`)) return; COL.pieces = COL.pieces.filter(x => x !== p); if (!COL.pieces.length) addPiece('piece_1', true); if (ED.piece === p) E.loadPiece(COL.pieces[0]); renderLibrary(); scheduleSave(); return; }
    if (act === 'ren') { const r = await ask('Rename piece', [{ label: 'Name', value: p.name }]); if (r) { p.name = safeName(r[0]); renderLibrary(); renderInspector(); scheduleSave(); } return; }
    if (act === 'dup') { const c = JSON.parse(JSON.stringify(p)); c.id = E.uid(); c.name = p.name + '_copy'; c.added = Date.now(); COL.pieces.splice(COL.pieces.indexOf(p) + 1, 0, c); E.loadPiece(c); renderLibrary(); scheduleSave(); return; }
    if (p !== ED.piece) { E.loadPiece(p); renderLibrary(); } });
  $('#pNew').onclick = async () => { const r = await ask('New piece', [{ label: 'Name', value: 'piece_' + (COL.pieces.length + 1) }, { type: 'select', label: 'Start from', value: 'Empty', options: ['Empty', ...BUILTIN_PREFABS.filter(p => /Bodies|Grid/.test(p.cat)).map(p => p.name)] }]);
    if (!r) return; const p = addPiece(safeName(r[0]), true); E.loadPiece(p); const pf = BUILTIN_PREFABS.find(x => x.name === r[1]); if (pf) E.instancePrefab(pf, [0, 0, 0], 0); renderLibrary(); scheduleSave(); };
  $('#pVar').onclick = openVariants; $('#libExp').onclick = openExportLibrary;
}
const importItems = () => [['Import a bundle (.wsk / .json kit) → your library', () => importCollection(false)], ['Merge a bundle into “' + COL.name + '”', () => importCollection(true)],
    ['3D models → new pieces (.glb .gltf .obj .fbx .blend .dae .stl .ply)', () => importModels()]];
async function readCollectionFile(f) { if (f.text != null) return decodeWsk(new TextEncoder().encode(f.text)); return decodeWsk(await (await fetch(f.dataURL)).arrayBuffer()); }
async function importCollection(merge, given = null) {
  const f = given || await store.openFile(['wsk', 'json']); if (!f) return; let c; try { c = await readCollectionFile(f); } catch (e) { return toast(e.message || 'Not a Whisk file', 'warn'); }
  if (!merge) { if (!await confirmLeave()) return; c.name = safeName(c.name || f.name.replace(/\..*$/, '')); delete c.wskPath; const have = await store.listCollections(); while (have.includes(c.name)) c.name += '_2'; await saveNow(); await store.saveCollection(c); await openCollection(c.name); toast(`Imported “${c.name}” (${c.pieces.length} pieces)`); return; }
  const names = new Set(COL.pieces.map(p => p.name)); for (const p of c.pieces) { p.id = E.uid(); while (names.has(p.name)) p.name += '_2'; names.add(p.name); COL.pieces.push(p); }
  COL.assets = { ...(COL.assets || {}), ...(c.assets || {}) }; const tids = new Set((COL.textures || []).map(t => t.id)); COL.textures = [...(COL.textures || []), ...(c.textures || []).filter(t => !tids.has(t.id))];
  await saveNow(); await openCollection(COL.name); toast(`Merged ${c.pieces.length} pieces into “${COL.name}”`);
}
const MODEL_EXT = [...THREE_FORMATS, ...BLENDER_FORMATS];
async function modelObjects(f) { const ext = (f.ext || f.name.split('.').pop()).toLowerCase();
  if (BLENDER_FORMATS.includes(ext)) { const W = window.whisk; if (!W || !f.path) throw new Error('.' + ext + ' files are opened through Blender - use the desktop app');
    toast('Converting ' + f.name + ' with Blender…'); const url = await W.blenderImport(f.path); return importObject(COL, await loadModel({ name: f.name, ext: 'glb', dataURL: url }), f.name); }
  return importObject(COL, await loadModel(f), f.name); }
async function importModels(given = null) {
  const files = given || await store.openFiles(MODEL_EXT); if (!files.length) return 0; let n = 0, first = null;
  for (const f of files) { try { const objs = await modelObjects(f);
      let nm = safeName(f.name.replace(/\.[^.]+$/, '')); const names = new Set(COL.pieces.map(p => p.name)); if (names.has(nm)) { let k = 2; while (names.has(nm + '_' + k)) k++; nm += '_' + k; }
      const piece = { id: E.uid(), name: nm, parts: [], groups: {} };
      for (const o of objs) for (const id of o.assetIds) piece.parts.push({ id: E.uid(), shape: 'mesh', p: { asset: id, scale: 1 }, pos: [0, 0, 0], rot: [0, 0, 0], mat: { tex: 'stone_l', h: 0, s: 0, v: 0, map: 'auto' }, cap: null, name: o.name, tags: [] });
      if (piece.parts.length) { COL.pieces.push(piece); first = first || piece; n++; } } catch (e) { console.error(e); toast('Could not read ' + f.name + ': ' + e.message, 'warn'); } }
  if (first) { E.loadPiece(first); renderLibrary(); await saveNow(); toast(`Imported ${n} model${n > 1 ? 's' : ''} as pieces`); }
  return n;
}
let thumbJob = 0;
function queueThumbs(el) { const job = ++thumbJob; const imgs = [...el.querySelectorAll('img[data-thumb]')].filter(i => !i.getAttribute('src'));
  const step = () => { if (job !== thumbJob) return; const t0 = performance.now(); while (imgs.length && performance.now() - t0 < 30) { const im = imgs.shift(); const p = COL.pieces.find(x => x.id === im.dataset.thumb); if (p) im.src = E.thumbnail(p.parts, 'piece:' + p.id, 96); }
    if (imgs.length) setTimeout(step, 0); }; step(); }
// ---------------- left: prefabs ----------------
let prefabCat = 'Windows';
// style filter of the Prefabs and Textures tabs: only there while a style kit is on (kits.js)
let styleF = 'all'; const styleOk = (kit) => styleF === 'all' || styleF === (kit || 'pixel');
const styleBar = () => { const on = kitsOn(); if (!on.some(k => k.id === styleF) && !(on.length && styleF === 'pixel')) styleF = 'all';
  return on.length ? `<div class="seg stylebar" data-doc="style-kits">${[['all', 'All'], ['pixel', 'Pixel'], ...on.map(k => [k.id, k.badge])].map(([v, n]) => `<button data-style="${v}" class="${styleF === v ? 'on' : ''}">${n}</button>`).join('')}</div>` : ''; };
const wireStyleBar = (el) => $$('[data-style]', el).forEach(b => b.onclick = () => { styleF = b.dataset.style; renderPrefabs(); renderTextures(); });
function renderPrefabs() {
  const bar = styleBar(), cats = styleF === 'all' ? PREFAB_CATS : PREFAB_CATS.filter(c => allPrefabs().some(p => p.cat === c && styleOk(p.kit))); if (!cats.includes(prefabCat)) prefabCat = cats[0];
  const list = allPrefabs().filter(p => p.cat === prefabCat && styleOk(p.kit)); const el = $('#tab-prefabs');
  el.innerHTML = `${bar}<select id="pfCat">${cats.map(c => `<option ${c === prefabCat ? 'selected' : ''}>${c}</option>`).join('')}</select>
   <div class="hint">Drag onto a wall: it snaps flat on the face. Click to add at the origin. Prefabs stay editable parts.</div>
   <div class="grid">${list.map(p => `<div class="sw pf" draggable="true" data-id="${p.id}" title="${esc(p.name)}"><img draggable="false" src="${E.thumbnail(p.parts, 'pf:' + p.id, 96)}">${kitBadge(p.kit)}<span>${esc(p.name)}</span>${p.user ? '<i class="act" data-del>✕</i>' : ''}</div>`).join('') || '<div class="muted">Nothing here yet. Select parts and press “Save selection as prefab”.</div>'}</div>
   <button id="pfSave">★ Save selection as prefab</button>`;
  wireStyleBar(el); $('#pfCat').onchange = (e) => { prefabCat = e.target.value; renderPrefabs(); };
  $$('.pf', el).forEach(d => { d.ondragstart = (e) => { e.dataTransfer.setData('text/whisk-prefab', d.dataset.id); e.dataTransfer.effectAllowed = 'copy'; };
    d.onclick = async (e) => { if (e.target.dataset.del !== undefined) { await deleteUserPrefab(d.dataset.id); E.dropThumb('pf:' + d.dataset.id); renderPrefabs(); return; } E.placePrefabAt(prefabById(d.dataset.id), null, null); }; });
  $('#pfSave').onclick = async () => { const parts = E.selectionAsPrefabParts(); if (!parts) return toast('Select some parts first', 'warn'); const r = await ask('Save as prefab', [{ label: 'Name', value: 'my prefab' }]); if (!r) return;
    await saveUserPrefab(r[0], parts); prefabCat = 'My prefabs'; renderPrefabs(); toast('Prefab saved in “My prefabs” (available in every collection)'); };
}
// ---------------- left: textures ----------------
let texCat = 'All', texQ = '';
function renderTextures() {
  const el = $('#tab-textures'); const all = Object.values(TEX).filter(t => !t.id.endsWith('__emis') && t.scope !== 'temp');
  const bar = styleBar(); const list = all.filter(t => styleOk(t.kit) && (texCat === 'All' || (texCat === 'This collection' ? t.scope === 'project' : t.category === texCat)) && (!texQ || (t.name + t.id).toLowerCase().includes(texQ)));
  el.innerHTML = `${bar}<div class="row"><input id="txQ" placeholder="search…" value="${esc(texQ)}"><select id="txCat">${['All', ...CATEGORIES, 'This collection'].map(c => `<option ${c === texCat ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
   <div class="hint">${document.body.classList.contains('texws') ? 'Click a texture to open it in the editor (built-in textures open as a copy).' : '<b>Drag a texture onto a part</b> in the 3D view: the part lights up orange, release to apply (Shift = whole group, Alt = top faces). Or select parts and click a texture. Right-click a texture to edit it.'}</div>
   ${document.body.classList.contains('texws') ? '' : shaderSwatches()}<div class="row"><button id="txNewSh" title="Animated textures and shader materials: conveyor, holo glow, spritesheets, gdshader code, nodes">＋ Shader ▾</button><button id="txGs" title="Find shaders on godotshaders.com">godotshaders.com…</button></div>
   ${document.body.classList.contains('texws') ? '' : '<div class="sect sm">Textures</div>'}<div class="grid tex">${list.map(t => `<div class="sw tx ${t.scope}" draggable="true" data-id="${t.id}" title="${esc(t.name)} · ${t.category} · ${t.mode === 'decal' ? 'decal' : t.tile + ' m tile'}${t.scope === 'builtin' ? '' : ' · ' + (t.scope === 'library' ? 'my library' : 'this collection')}"><img draggable="false" src="${t.thumb}">${kitBadge(t.kit)}<span>${esc(t.name)}</span></div>`).join('')}</div>
   <div class="row"><button class="primary" id="txNew">✎ New texture</button><button id="txImp">Import image…</button></div>`;
  $('#txQ').oninput = (e) => { texQ = e.target.value.toLowerCase(); const pos = e.target.selectionStart; renderTextures(); const q = $('#txQ'); q.focus(); q.setSelectionRange(pos, pos); };
  wireStyleBar(el); $('#txCat').onchange = (e) => { texCat = e.target.value; renderTextures(); };
  $$('.tx', el).forEach(d => { d.ondragstart = (e) => { e.dataTransfer.setData('text/whisk-tex', d.dataset.id); e.dataTransfer.effectAllowed = 'copy'; };
    d.onclick = (e) => { if (document.body.classList.contains('texws')) return openTexEditor(TEX[d.dataset.id]); const ids = [...ED.sel]; if (!ids.length) return toast('Select a part first, or drag the texture onto it', 'warn'); E.applyTexture(d.dataset.id, ids, e.altKey ? 'cap' : 'main'); };
    d.oncontextmenu = (e) => { e.preventDefault(); const t = TEX[d.dataset.id]; menu(e, [[t.builtin ? 'Edit a copy in the Texture Editor' : 'Edit in the Texture Editor', () => openTexEditor(t)],
      ...(t.builtin ? [] : [['Delete texture', async () => { if (await confirmBox('Delete texture “' + t.name + '”?')) { await deleteTexture(t.id, COL); scheduleSave(); } }]]),
      ['Apply to top faces of selection', () => ED.sel.size && E.applyTexture(t.id, [...ED.sel], 'cap')], ['Animate with a shader ▸ (every part using it)', () => texFxMenu(e, t)]]); }; });
  wireSwatches(el); $('#txNewSh').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); newShaderMenu({ clientX: r.left, clientY: r.bottom + 2 }); }; $('#txGs').onclick = openShaderBrowser;
  $('#txNew').onclick = () => openTexEditor(null, true);
  $('#txImp').onclick = () => { openTexEditor(null, true); setTimeout(() => $('#peImport').click(), 50); };
}
function openTexEditor(source = null, fresh = false, layer = 'base', onDone = null) { if (WS.active !== 'Texture Editor') useWorkspace('Texture Editor', { noEditor: true });
  if (source || fresh || !editorOpen()) openPixelEditor({ project: COL, source, layer, onSaved: (id, lib) => { texSaved(id, lib); if (onDone) onDone(id); }, onClose: () => useWorkspace(WS.prev && WS.prev !== 'Texture Editor' ? WS.prev : 'Layout') }); }
function texSaved(id, lib) { scheduleSave(); toast(lib ? 'Texture added to your program library' : 'Texture saved in this collection only'); texCat = 'All'; renderTextures(); }
onTexturesChanged(() => { refreshFxTextures(); renderTextures(); E.rebuildAll(); });
function menu(e, items) { $$('.menu').forEach(m => m.remove()); const m = document.createElement('div'); m.className = 'menu';
  // same rows as Pan: ✓ column, icon column, label, shortcut. If any item has an icon, every row gets the icon column so labels line up.
  const icons = items.some(it => it && it[5]);
  m.innerHTML = items.map((it, i) => it ? `<div data-i="${i}" class="${it[3] ? 'dis' : ''} ${it[4] ? 'chk' : ''} ${icons ? 'hasic' : ''}">${icons ? `<i class="mi">${it[5] ? ic(it[5], 15) : ''}</i>` : ''}<span>${esc(it[0])}</span>${it[2] ? `<kbd>${esc(it[2])}</kbd>` : ''}</div>` : '<hr>').join('');
  document.body.appendChild(m); m.style.left = e.clientX + 'px'; m.style.top = e.clientY + 'px';
  const r = m.getBoundingClientRect(); if (r.bottom > innerHeight) m.style.top = Math.max(4, innerHeight - r.height - 4) + 'px'; if (r.right > innerWidth) m.style.left = (innerWidth - r.width - 4) + 'px';
  m.onclick = (ev) => { const d = ev.target.closest('[data-i]'); if (!d) return; const it = items[+d.dataset.i]; if (it[3]) return; m.remove(); it && it[1](); };
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0); }

// ---------------- right: inspector ----------------
function num(label, val, key, step = 0.05, title = '') { return `<label class="num" title="${esc(title)}"><span>${label}</span><input type="number" step="${step}" data-k="${key}" value="${+(+val).toFixed(4)}"></label>`; }
function texSlot(label, id, slot) { const t = id ? TEX[id] : null; return `<div class="slot" data-slot="${slot}"><span>${label}</span><i style="background-image:url(${t ? t.thumb : ''})" class="${t ? '' : 'empty'}"></i><b>${t ? esc(t.name) : (slot === 'cap' ? 'same as albedo' : '—')}</b>${slot === 'cap' && t ? '<a data-clear>clear</a>' : ''}</div>`; }
// Blender-like statistics overlay: faces (polygons as you model them), triangles (what the game engine draws) and vertices
function partStats(p) { const m = E.ctx().meshes.get(p.id); const tris = m ? m.geometry.attributes.position.count / 3 : 0; let faces = 0, verts = 0;
  try { const fs = buildFaces(p.shape, p.p); faces = fs.length; const seen = new Set(); fs.forEach(f => f.v.forEach(v => seen.add(v.x.toFixed(3) + ',' + v.y.toFixed(3) + ',' + v.z.toFixed(3)))); verts = seen.size; } catch (e) { }
  return { faces, tris, verts }; }
function renderStats() { const box = $('#statsBox'); if (!box) return; const on = !!WS.cur.stats; $('#statsBtn').classList.toggle('on', on); box.style.display = on ? 'block' : 'none'; if (!on || !ED.piece) return;
  const sum = (list) => list.reduce((a, p) => { const s = partStats(p); a.faces += s.faces; a.tris += s.tris; a.verts += s.verts; a.n++; return a; }, { faces: 0, tris: 0, verts: 0, n: 0 });
  const all = sum(ED.piece.parts.filter(p => !p.hidden)), sel = sum(E.selectedParts()); const f = (n) => n.toLocaleString();
  const es = ME.editing() ? ME.stats() : null;
  box.innerHTML = `<table><tr><td></td><th>Selected</th><th>Piece</th></tr><tr><td>Objects</td><td>${sel.n}</td><td>${all.n}</td></tr><tr><td>Faces</td><td>${es ? f(es.faces) : f(sel.faces)}</td><td>${f(all.faces)}</td></tr>
   <tr><td>Triangles</td><td>${f(sel.tris)}</td><td>${f(all.tris)}</td></tr><tr><td>Vertices</td><td>${es ? f(es.verts) : f(sel.verts)}</td><td>${f(all.verts)}</td></tr></table>${all.tris > 6000 ? '<div class="warnhint">Heavy for one GridMap tile</div>' : ''}`; }
// ---------------- voxelize: extrude a flat part along its texture's visible pixels ----------------
const VOX_WARN = 20000;
async function voxelizeParts(parts, px) { const t = Math.max(1, px) / 16; let done = 0;
  for (const part of parts) { const est = voxEstimate(part); if (!est) { toast(`“${part.name || 'part'}” is not flat - voxelize works on Plane, Flat panel and Text parts`, 'warn'); continue; }
    if (est.tooBig) { toast(`The texture on “${part.name || 'part'}” covers ${est.nu} × ${est.nv} px - too big to voxelize (use a smaller part or texture)`, 'warn'); continue; }
    if (!est.opaqueCount) { toast('No visible pixels to extrude', 'warn'); continue; }
    if (est.tris > VOX_WARN && !await confirmBox(`Voxelizing “${part.name || 'part'}” makes about ${est.tris.toLocaleString()} triangles (${est.nu} × ${est.nv} px). That is heavy for a game tile and may slow your PC down. Continue?`)) continue;
    E.pushUndo(); const r = voxelize(part, t); const id = addAsset(COL, (part.name || 'voxel') + ' (voxel)', r, r.canvas);
    part.voxSrc = { shape: part.shape, p: part.p, mat: { ...part.mat }, cap: part.cap || null, px }; part.shape = 'mesh'; part.p = { asset: id, scale: 1 }; part.mat = { tex: part.mat.tex }; delete part.cap; E.rebuildPart(part); done++;
    if (!est.hasAlpha) toast('This texture has no transparent pixels, so the result is a plain slab - paint transparency with the eraser in the Texture Editor', 'warn'); }
  if (done) { E.emit('changed'); renderInspector(); renderStats(); toast(`Voxelized ${done} part${done > 1 ? 's' : ''} (${px} px thick)`); } }
function unvoxelize(part) { if (!part.voxSrc) return; E.pushUndo(); const v = part.voxSrc; part.shape = v.shape; part.p = v.p; part.mat = v.mat; if (v.cap) part.cap = v.cap; delete part.voxSrc; E.rebuildPart(part); E.emit('changed'); renderInspector(); }
function voxSection(parts) { const flat = parts.filter(p => voxelFace(p)); const vox = parts.filter(p => p.voxSrc); if (!flat.length && !vox.length) return '';
  let est = null; if (flat.length === 1) try { est = voxEstimate(flat[0]); } catch (e) { }
  return `<div class="sect sm" data-doc="voxelize">Extrude pixels (voxelize)</div>${flat.length ? `<div class="row"><label class="num" title="Thickness in pixels (1 px = 6.25 cm)"><span>Thickness px</span><input type="number" id="vxPx" min="1" max="64" step="1" value="${SET.voxPx || 2}"></label><button id="vxGo" title="Turn the flat part into a 3D pixel shape: only the visible pixels of its texture, with walls coloured like the edge pixels">Voxelize</button></div>
   <div class="hint">${est ? (est.tooBig ? 'Texture too big on this part to voxelize.' : `${est.nu} × ${est.nv} px, ${est.opaqueCount.toLocaleString()} visible → about <b>${est.tris.toLocaleString()}</b> triangles.${est.hasAlpha ? '' : ' The texture has no transparent pixels: you get a plain slab.'}`) : 'Works on flat parts (Plane, Flat panel, Text) with a texture that has transparent pixels.'}</div>` : ''}
   ${vox.length ? `<button id="vxUndo" class="ghost">Back to flat (${vox.length})</button>` : ''}`; }
// ---------------- Text tool: type with any font -> pixel text on a flat panel (voxelize it for 3D letters) ----------------
let SYSFONTS = null;
async function systemFonts() { if (SYSFONTS) return SYSFONTS; let list = [];
  try { if (window.queryLocalFonts) { const f = await window.queryLocalFonts(); list = [...new Set(f.map(x => x.family))]; } } catch (e) { }
  if (!list.length) list = ['Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Lucida Console', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
  SYSFONTS = list.sort((a, b) => a.localeCompare(b)); return SYSFONTS; }
function textCanvas(o) { const lines = (o.text || ' ').split('\n'); const fs = Math.max(4, o.size); const font = `${o.bold ? 'bold ' : ''}${o.italic ? 'italic ' : ''}${fs}px "${o.font}"`;
  const m = document.createElement('canvas').getContext('2d'); m.font = font; const ms = lines.map(l => m.measureText(l || ' '));
  const asc = Math.ceil(Math.max(fs * 0.8, ...ms.map(x => x.actualBoundingBoxAscent || 0))), desc = Math.ceil(Math.max(fs * 0.2, ...ms.map(x => x.actualBoundingBoxDescent || 0))); const lh = asc + desc + Math.ceil(fs * 0.15);
  const W = Math.ceil(Math.max(...ms.map(x => Math.max(x.width, (x.actualBoundingBoxRight || 0) + (x.actualBoundingBoxLeft || 0))))) + 6, H = lh * lines.length + 6;
  const c = document.createElement('canvas'); c.width = Math.max(1, W); c.height = Math.max(1, H); const g = c.getContext('2d'); g.font = font; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff';
  lines.forEach((l, i) => { const x = o.align === 'center' ? (W - g.measureText(l).width) / 2 : 3; g.fillText(l, x, 3 + i * lh + asc); });
  const D = g.getImageData(0, 0, W, H).data; let on = new Uint8Array(W * H); for (let k = 0; k < W * H; k++) on[k] = D[k * 4 + 3] >= 128 ? 1 : 0;
  const pad = o.outline ? 1 : 0; const ow = W + pad * 2, oh = H + pad * 2; let mask = new Uint8Array(ow * oh); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (on[y * W + x]) mask[(y + pad) * ow + x + pad] = 2;
  if (o.outline) { const m2 = mask.slice(); for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) if (!mask[y * ow + x]) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < ow && yy < oh && mask[yy * ow + xx] === 2) { m2[y * ow + x] = 1; break; } } mask = m2; }
  let x0 = ow, y0 = oh, x1 = -1, y1 = -1; for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) if (mask[y * ow + x]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  if (x1 < 0) return null; const cw = x1 - x0 + 1, ch = y1 - y0 + 1; const out = document.createElement('canvas'); out.width = cw; out.height = ch; const go = out.getContext('2d'); const img = go.createImageData(cw, ch);
  const hex = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const C1 = hex(o.color), C2 = hex(o.outlineColor || '#000000');
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const v = mask[(y + y0) * ow + x + x0]; if (!v) continue; const C = v === 2 ? C1 : C2; const k = (y * cw + x) * 4; img.data[k] = C[0]; img.data[k + 1] = C[1]; img.data[k + 2] = C[2]; img.data[k + 3] = 255; }
  go.putImageData(img, 0, 0); return out; }
async function openTextTool(at = null) { const m = $('#bigModal'); const fonts = await systemFonts(); const st = { text: 'KADIKÖY', font: fonts.includes('Arial Black') ? 'Arial Black' : fonts[0], size: 12, bold: false, italic: false, color: '#40f0ff', outline: true, outlineColor: '#10303a', px: 2, align: 'center', ...(SET.textTool || {}) };
  const draw = () => { m.innerHTML = `<div class="mini wide"><b>Text</b><div class="muted">Pixel text at 16 px per metre on a flat panel. Tick “Extrude” for 3D letters (voxelized), or extrude it later from the Inspector.</div>
    <label class="num wide"><span>Text</span><textarea id="ttT" rows="2">${esc(st.text)}</textarea></label>
    <div class="row"><label class="num wide" style="flex:1"><span>Font</span><input id="ttF" list="ttFonts" value="${esc(st.font)}"><datalist id="ttFonts">${fonts.map(f => `<option value="${esc(f)}">`).join('')}</datalist></label><button id="ttLoad" title="Use a .ttf / .otf / .woff file">Font file…</button></div>
    <div class="row"><label class="num"><span>Size px</span><input type="number" id="ttS" min="5" max="96" value="${st.size}"></label><label class="chk"><input type="checkbox" id="ttB" ${st.bold ? 'checked' : ''}> Bold</label><label class="chk"><input type="checkbox" id="ttI" ${st.italic ? 'checked' : ''}> Italic</label>
     <input type="color" id="ttC" value="${st.color}" title="Letter colour"><label class="chk"><input type="checkbox" id="ttO" ${st.outline ? 'checked' : ''}> Outline</label><input type="color" id="ttOC" value="${st.outlineColor}" title="Outline colour"></div>
    <div class="row"><label class="chk"><input type="checkbox" id="ttX" ${st.px > 0 ? 'checked' : ''}> Extrude (voxelize)</label><label class="num"><span>Thickness px</span><input type="number" id="ttP" min="1" max="32" value="${Math.max(1, st.px || 2)}"></label><span class="muted" id="ttInfo"></span></div>
    <div class="ttprev"><canvas id="ttPrev"></canvas></div>
    <div class="row end"><button data-x>Cancel</button><button class="primary" id="ttGo">Add text</button></div></div>`; m.classList.add('open'); m.onkeydown = (e) => e.stopPropagation();
    const prev = () => { const c = textCanvas(st); const pv = $('#ttPrev', m); if (!c) { pv.width = pv.height = 1; $('#ttInfo', m).textContent = ''; return; } const z = Math.max(1, Math.min(8, Math.floor(560 / c.width), Math.floor(160 / c.height)));
      pv.width = c.width * z; pv.height = c.height * z; const g = pv.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(c, 0, 0, pv.width, pv.height); $('#ttInfo', m).textContent = `${c.width} × ${c.height} px = ${(c.width / 16).toFixed(2)} × ${(c.height / 16).toFixed(2)} m`; };
    const bind = (id, k, f = (v) => v) => { $(id, m).oninput = (e) => { st[k] = f(e.target.type === 'checkbox' ? e.target.checked : e.target.value); prev(); }; };
    bind('#ttT', 'text'); bind('#ttF', 'font'); bind('#ttS', 'size', Number); bind('#ttB', 'bold'); bind('#ttI', 'italic'); bind('#ttC', 'color'); bind('#ttO', 'outline'); bind('#ttOC', 'outlineColor');
    $('#ttX', m).onchange = (e) => { st.px = e.target.checked ? +$('#ttP', m).value || 2 : 0; }; $('#ttP', m).onchange = (e) => { if ($('#ttX', m).checked) st.px = +e.target.value || 2; };
    $('#ttLoad', m).onclick = () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.ttf,.otf,.woff,.woff2'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return;
      const fam = 'WhiskFont_' + f.name.replace(/\W+/g, '_'); try { const face = new FontFace(fam, await f.arrayBuffer()); await face.load(); document.fonts.add(face); st.font = fam; draw(); toast('Font loaded: ' + f.name); } catch (e) { toast('Could not load that font', 'warn'); } }; inp.click(); };
    document.fonts.load(`${st.size}px "${st.font}"`).catch(() => {}).finally(prev);
    $('[data-x]', m).onclick = () => m.classList.remove('open');
    $('#ttGo', m).onclick = async () => { const c = textCanvas(st); if (!c) return toast('Type some text first', 'warn'); SET.textTool = { ...st }; store.setSettings(SET); m.classList.remove('open');
      const id = await saveTexture({ name: 'text ' + st.text.slice(0, 16), category: 'Signs & decals', tile: 2, mode: 'decal', canvas: c, scope: 'project' }, COL);
      E.pushUndo(); const p = E.addPart('panel', at || [0, 0, 0]); p.name = 'text ' + st.text.slice(0, 16); p.p.w = +(c.width / 16).toFixed(4); p.p.h = +(c.height / 16).toFixed(4); p.p.arch = 0; p.mat.tex = id; p.mat.map = 'fit'; E.rebuildPart(p); E.setSelection([p.id]);
      if (st.px > 0) await voxelizeParts([p], st.px); E.emit('changed'); renderInspector(); scheduleSave(); }; };
  draw(); }
let matPrevT = null;
function startMatPreview(p) { clearInterval(matPrevT); const c = $('#matPrev'); if (!c) return; const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const draw = () => { const cv = $('#matPrev'); if (!cv) { clearInterval(matPrevT); return; } const sh = effectiveShader(p); const te = TEX[p.mat.tex];
    if (sh) { try { const fr = bakeShaderFrame(E.ctx().renderer, sh, p, FX.time.value, te ? Math.min(64, te.w) : 32); if (fr) { g.clearRect(0, 0, 72, 72); g.drawImage(fr.canvas, 0, 0, 72, 72); } } catch (e) { } }
    else if (te) { g.clearRect(0, 0, 72, 72); g.drawImage(te.img, 0, 0, 72, 72); } };
  draw(); if (effectiveShader(p)) matPrevT = setInterval(() => { if (document.hasFocus()) draw(); }, 160); }
function selectMenu(btn) { const r = btn.getBoundingClientRect(); const at = { clientX: r.left, clientY: r.bottom + 2 }; const vis = () => ED.piece.parts.filter(p => !p.hidden);
  if (ME.editing()) return menu(at, [['— Edit Mode —', null, '', true], ['All', () => editOp('all'), 'A'], ['None', () => editOp('none'), 'Alt+A'], ['Invert', () => editOp('invert'), 'Ctrl+I'], ['Linked', () => editOp('linked'), 'Ctrl+L'], ['Box select', () => editOp('box'), 'B'], null, ['Hide selected', () => ME.hide(false), 'H'], ['Hide unselected', () => ME.hide(true), 'Shift+H'], ['Reveal hidden', () => ME.reveal(), 'Alt+H', !ME.hiddenCount()]]);
  const used = [...new Set(ED.piece.parts.map(p => p.mat && p.mat.tex).filter(Boolean))]; const sel = E.selectedParts(); const g = sel[0] && sel[0].group;
  menu(at, [['All', () => E.setSelection(vis().map(p => p.id)), 'A'], ['None', () => E.setSelection([]), 'Alt+A'], ['Invert', () => E.setSelection(vis().filter(p => !ED.sel.has(p.id)).map(p => p.id))], null,
    ['— like the selected part —', null, '', true], ['Same texture', () => E.selectSimilar('texture'), 'Shift+G', !sel.length], ['Same top texture', () => E.selectSimilar('top'), '', !sel.length], ['Same shader', () => E.selectSimilar('shader'), '', !sel.length], ['Whole group', () => E.setSelection(E.groupMembers(g)), 'double-click', !g], null,
    ['By texture  ▸', () => setTimeout(() => menu({ clientX: at.clientX + 180, clientY: at.clientY + 120 }, [['— parts with the texture —', null, '', true], ...used.map(t => [TEX[t]?.name || t, () => { const ids = vis().filter(p => p.mat && p.mat.tex === t).map(p => p.id); E.setSelection(ids); toast(ids.length + ' parts'); }])]), 0)], null,
    ['Click picks single parts', () => { if (ED.pick !== 'part') $('#pickBtn').click(); }, '', false, ED.pick !== 'group'], ['Click picks whole groups', () => { if (ED.pick !== 'group') $('#pickBtn').click(); }, '', false, ED.pick === 'group']]); }
function selectSimilarMenu(at) { menu(at || { clientX: innerWidth / 2, clientY: innerHeight / 2 }, [['— Select similar —', null, '', true], ['Same texture', () => E.selectSimilar('texture')], ['Same top texture', () => E.selectSimilar('top')], ['Same shader', () => E.selectSimilar('shader')]]); }
function matDesc(p) { const sh = effectiveShader(p); if (!sh) return 'Standard material: the Albedo texture as it is (face shading + pixel AO are baked on export).';
  return esc((sh.kind === 'preset' ? ((PRESETS[sh.preset]?.desc || '').split(/(?<=\.)\s/)[0]) : sh.kind === 'nodes' ? 'Node shader.' : 'gdshader code.')) + ' <b>Replaces the standard material</b> and reads the Albedo texture.'; }
const maskThumbs = new Map(); const thumbOf = (cv, key) => { if (!cv) return ''; if (!maskThumbs.has(key) || maskThumbs.get(key).cv !== cv) maskThumbs.set(key, { cv, url: cv.toDataURL() }); return maskThumbs.get(key).url; };
function maskSlot(p) { const sh = effectiveShader(p); const mr = maskRef(p); if (!sh && !(mr && mr.canvas)) return '';
  const label = !mr || !mr.canvas ? 'none yet - paint one' : mr.ref === '@part_emis' ? 'glow map of ' + esc(TEX[p.mat.tex]?.name || 'the texture') : esc(TEX[mr.texId]?.name || mr.texId);
  return `<div class="slot maskslot" title="Where the effect works: bright pixels glow / animate. It is the texture's glow map, or a separate mask texture bound to the shader."><span>Effect mask</span><i class="${mr && mr.canvas ? '' : 'empty'}" style="background-image:url(${mr && mr.canvas ? thumbOf(mr.canvas, (mr.emis ? 'e:' : 'c:') + mr.texId) : ''})"></i><b>${label}</b></div>
   <div class="row maskbtns"><button class="icb ${ED.shading === 'mask' ? 'on' : ''}" id="mkView" title="Mask view: the mask in magenta over the dimmed texture, on every part (same as the Mask button in the header)">${ic('eye', 15)}<span>Show on model</span></button><button class="icb" id="mkPaint" title="Paint the mask in the Texture Editor (its Glow mask layer)">${ic('paintbrush', 15)}<span>Paint mask</span></button>${sh && mr && mr.uniform ? `<button class="icb" id="mkMake" title="Make a mask from a colour or the bright pixels of a texture">${ic('wand-sparkles', 15)}<span>From colour…</span></button>` : ''}</div>`; }
let shadeBeforeMask = 'textured';
function toggleMaskView() { if (ED.shading === 'mask') setShading(shadeBeforeMask || 'textured'); else { shadeBeforeMask = ED.shading; setShading('mask'); } renderInspector(); }
// texture picker popover (click a texture slot)
function texPicker(anchor, cb) { $$('.popover').forEach(x => x.remove()); const r = anchor.getBoundingClientRect(); const pop = document.createElement('div'); pop.className = 'popover texpick';
  const all = Object.values(TEX).filter(t => !t.id.endsWith('__emis') && t.scope !== 'temp'); let q = '';
  const draw = () => { const l = all.filter(t => !q || (t.name + t.category).toLowerCase().includes(q)); pop.querySelector('.tpg').innerHTML = l.slice(0, 240).map(t => `<i data-t="${t.id}" title="${esc(t.name)} · ${esc(t.category)}" style="background-image:url(${t.thumb})"></i>`).join(''); };
  pop.innerHTML = `<input placeholder="search textures…"><div class="tpg"></div>`; document.body.appendChild(pop); draw();
  pop.style.left = Math.max(4, Math.min(innerWidth - 340, r.left - 40)) + 'px'; pop.style.top = Math.min(innerHeight - 320, r.bottom + 4) + 'px';
  const inp = pop.querySelector('input'); inp.focus(); inp.oninput = () => { q = inp.value.toLowerCase(); draw(); }; inp.onkeydown = (e) => e.stopPropagation();
  pop.querySelector('.tpg').onclick = (e) => { const t = e.target.dataset.t; if (t) { cb(t); pop.remove(); } };
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('pointerdown', off); } }), 0); }
function shaderSlot(p) { const auto = COL.texFx && shaderById(COL.texFx[p.mat.tex]); const own = p.mat.shader;
  const val = own === 'none' ? '' : own ? own : auto ? '__auto' : ''; const eff = effectiveShader(p);
  return `<div class="slot shslot" data-doc="shaders" title="Like a material slot in Godot: a shader replaces the standard material and still reads the Albedo texture."><span>Shader</span>
   <select id="iShader"><option value="">Standard (just the texture)</option>${auto ? `<option value="__auto">${esc(auto.name)} - from the texture</option>` : ''}${(COL.shaders || []).filter(s => !auto || s.id !== auto.id || own === s.id).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}<option value="__new">＋ New shader…</option></select>
   ${eff ? '<a data-shedit title="Edit the shader in the Shading workspace">edit</a>' : ''}</div><input type="hidden" id="iShaderVal" value="${esc(val)}">`; }

function applyMenu(e) { const r = e.currentTarget ? e.currentTarget.getBoundingClientRect() : null; const at = r ? { clientX: r.left, clientY: r.bottom + 2 } : e;
  menu(at, [['— Apply —', null, '', true], ['All transforms', () => E.applyTransforms({ loc: true, rot: true, scale: true })], ['Rotation & scale', () => E.applyTransforms({ rot: true, scale: true })],
    ['Scale', () => E.applyTransforms({ scale: true })], ['Rotation', () => E.applyTransforms({ rot: true })], ['Location', () => E.applyTransforms({ loc: true })]]); }
function renderEditPanel(el) { const st = ME.stats(); const c = ME.centroid(); const key = (k) => `<kbd>${k}</kbd>`;
  const tool = (op, label, k, tip) => `<button data-eop="${op}" title="${esc(tip)}"><span>${label}</span>${key(k)}</button>`;
  el.innerHTML = `<div class="sect" data-doc="edit-mode">Edit Mode <span class="tag">${esc(ME.EM.part.name || 'part')}</span></div>
   <div class="muted">${st.verts}/${st.total[0]} verts · ${st.edges}/${st.total[1]} edges · ${st.faces}/${st.total[2]} faces selected</div>
   <div class="sect sm">Select</div><div class="tools2">${tool('all', 'All', 'A', 'Select all / none')}${tool('none', 'None', 'Alt+A', 'Deselect all')}${tool('invert', 'Invert', 'Ctrl+I', 'Invert the selection')}${tool('linked', 'Linked', 'Ctrl+L', 'Grow the selection to everything connected')}${tool('box', 'Box select', 'B', 'Drag a rectangle to select (Shift = add)')}</div>
   <div class="sect sm">Tools</div><div class="tools2" data-doc="edit-tools">${tool('extrude', 'Extrude', 'E', 'Pull the selected faces out along their normal; move the mouse, click to confirm')}${tool('inset', 'Inset', 'I', 'Make a smaller copy of each selected face inside it')}
    ${tool('bevel', 'Bevel', 'Ctrl+B', 'Cut the selected edges (or the border of the selected faces) into a chamfer')}${tool('loopcut', 'Loop cut', 'Ctrl+R', 'Hover an edge and click to cut a ring of quads; mouse wheel = more cuts')}
    ${tool('merge', 'Merge', 'M', 'Merge the selected vertices at their centre')}${tool('fill', 'Make face', 'F', 'Create a face from 3+ selected vertices')}${tool('delete', 'Delete', 'X', 'Delete the selected vertices / edges / faces')}${tool('flip', 'Flip normals', 'Alt+N', 'Turn the selected faces inside out (fixes faces that look missing)')}</div>
   <div class="sect sm">Tool options</div><div class="topts" data-doc="edit-tools">
    <label title="Region (manifold): the selected area moves out as one piece. Along normals: like region, each vertex follows its own normal (good for curved areas). Individual faces: every face extrudes on its own.">Extrude <select data-eo="extrude"><option value="region">Region (manifold)</option><option value="normals">Along normals</option><option value="individual">Individual faces</option></select></label>
    <label title="Region: inset the outline of the whole selected area. Individual faces: every face gets its own inset.">Inset <select data-eo="inset"><option value="region">Region</option><option value="individual">Individual faces</option></select></label>
    <label title="Number of segments: 1 = flat chamfer, more = rounded edge">Bevel segments <input type="number" min="1" max="8" step="1" data-eo="bevelSegments"></label>
    <label class="chk" title="Extruding a flat part whose texture has transparent pixels follows the visible pixels (3D pixel shape) instead of making a box"><input type="checkbox" id="eoVox" ${ME.EM.opts.voxelize ? 'checked' : ''}> Voxelize transparent textures</label></div>
   ${st.verts ? `<div class="sect sm">Selection centre (m, part space)</div><div class="grid3">${['X', 'Y', 'Z'].map((a, i) => `<label class="num"><span>${a}</span><input type="number" step="0.0625" data-ec="${i}" value="${+c.getComponent(i).toFixed(4)}"></label>`).join('')}</div>` : ''}
   <div class="hint">G / R / S or the gizmo move, rotate and scale the selection. Extrude, inset and bevel follow the mouse: type a number for an exact size, Ctrl snaps to 1 px (6.25 cm), click or Enter confirms, Esc cancels.</div>
   <button id="exitEdit" class="big">Back to Object Mode (Tab)</button>`;
  $('#eoVox') && ($('#eoVox').onchange = (e) => { ME.EM.opts.voxelize = e.target.checked; });
  $$('[data-eo]', el).forEach(c => { c.value = ME.EM.opts[c.dataset.eo]; c.onchange = () => { ME.EM.opts[c.dataset.eo] = c.type === 'number' ? Math.max(1, Math.min(8, Math.round(+c.value || 1))) : c.value; const L = ME.lastOp();
    if (L && ((c.dataset.eo === 'extrude' && L.kind === 'extrude') || (c.dataset.eo === 'inset' && L.kind === 'inset') || (c.dataset.eo === 'bevelSegments' && L.kind === 'bevel'))) ME.redoLast({ opts: { [c.dataset.eo]: ME.EM.opts[c.dataset.eo] } }); renderRedo(); }; });
  $$('[data-eop]', el).forEach(b => b.onclick = () => editOp(b.dataset.eop)); $('#exitEdit').onclick = () => setInteraction('object');
  $$('[data-ec]', el).forEach(i => i.onchange = () => { const v = parseFloat(i.value); if (!isNaN(v)) ME.moveSelectionTo(+i.dataset.ec, v); }); }
// ---------------- "Adjust last operation" panel (bottom-left of the 3D view, like Blender's redo panel) ----------------
const REDO_NAMES = { extrude: { region: 'Extrude Region', normals: 'Extrude Along Normals', individual: 'Extrude Individual Faces' }, inset: { region: 'Inset Faces', individual: 'Inset Individual Faces' } };
let redoOpen = true;
function renderRedo() { let el = $('#redoPanel'); const L = ME.editing() ? ME.lastOp() : null; if (!L) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'redoPanel'; el.dataset.doc = 'adjust-last'; $('#viewport').appendChild(el); }
  const o = L.opts || {}; const title = L.kind === 'bevel' ? 'Bevel' : L.kind === 'loopcut' ? 'Loop Cut' : REDO_NAMES[L.kind][o[L.kind]] || L.kind;
  const sl = (key, label, min, max, step, val, tip = '') => `<label class="rs" title="${esc(tip)}"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-rk="${key}"><input type="number" step="${step}" value="${+(+val).toFixed(4)}" data-rn="${key}"></label>`;
  const sel = (key, label, opts, val) => `<label class="rs"><span>${label}</span><select data-ro="${key}">${opts.map(([v, n]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
  let body = '';
  if (L.kind === 'extrude') body = sl('amount', 'Amount (m)', -2, 2, 0.0625 / 4, L.amount) + sel('extrude', 'Mode', [['region', 'Region (manifold)'], ['normals', 'Along normals'], ['individual', 'Individual faces']], o.extrude);
  else if (L.kind === 'inset') body = sl('amount', 'Thickness (m)', 0, 1, 0.0625 / 4, L.amount) + sl('insetDepth', 'Depth (m)', -1, 1, 0.0625 / 4, o.insetDepth || 0, 'Moves the inner faces out (+) or in (−)') + sel('inset', 'Mode', [['region', 'Region'], ['individual', 'Individual faces']], o.inset);
  else if (L.kind === 'bevel') body = sl('amount', 'Width (m)', 0.001, 1, 0.0625 / 4, L.amount) + sl('bevelSegments', 'Segments', 1, 8, 1, o.bevelSegments || 1, '1 = flat chamfer, more = rounded');
  else if (L.kind === 'loopcut') body = sl('cuts', 'Number of cuts', 1, 16, 1, L.cuts) + (L.cuts === 1 ? sl('t', 'Position', 0.02, 0.98, 0.01, L.t, 'Where the cut sits along the edge') : '');
  el.innerHTML = `<div class="rh">${redoOpen ? '▾' : '▸'} ${esc(title)}</div>${redoOpen ? `<div class="rb">${body}</div>` : ''}`;
  $('.rh', el).onclick = () => { redoOpen = !redoOpen; renderRedo(); };
  const set = (key, v) => { if (['insetDepth', 'bevelSegments'].includes(key)) { ME.EM.opts[key] = v; ME.redoLast({ opts: { [key]: v } }); } else ME.redoLast({ [key]: v }); };
  $$('[data-rk]', el).forEach(r => { r.oninput = () => { const n = $(`[data-rn="${r.dataset.rk}"]`, el); n.value = r.value; set(r.dataset.rk, +r.value); }; r.onchange = () => renderRedo(); });
  $$('[data-rn]', el).forEach(n => n.onchange = () => { const v = parseFloat(n.value); if (!isNaN(v)) { set(n.dataset.rn, v); renderRedo(); } });
  $$('[data-ro]', el).forEach(c => c.onchange = () => { ME.EM.opts[c.dataset.ro] = c.value; ME.redoLast({ opts: { [c.dataset.ro]: c.value } }); renderRedo(); renderInspector(); });
  el.onpointerdown = (e) => e.stopPropagation(); el.onkeydown = (e) => e.stopPropagation(); }
E.on('lastop', renderRedo); E.on('editmode', renderRedo);
function editOp(op) { if (op.includes(':')) { const [o, m] = op.split(':'); ME.EM.opts[o] = m; op = o; renderInspector(); }
  if (op === 'extrude' && ME.EM.opts.voxelize && ME.EM.part) { const part = ME.EM.part; const f = voxelFace(part); const te = f && TEX[part.mat.tex];
    if (f && te && te.hasAlpha) { promptBox('Voxelize: thickness in pixels (1 px = 6.25 cm)', String(SET.voxPx || 2)).then(v => { if (v === null) return; const px = Math.max(1, Math.min(64, parseInt(v) || 2)); setSetting('voxPx', px); setInteraction('object'); E.setSelection([part.id]); voxelizeParts([part], px); }); return; } } if (op === 'all') ME.selectAll(); else if (op === 'none') ME.selectNone(); else if (op === 'invert') ME.invert(); else if (op === 'linked') ME.linked(); else if (op === 'box') E.startBoxSelect(); else ME.run(op); }
const TS = [0.5, 0.75, 1, 1.5, 2, 3, 4];
// ---------------- reference images ----------------
const AXIS_NAMES = { front: 'Front (look from +Z)', back: 'Back (from −Z)', right: 'Right (from +X)', left: 'Left (from −X)', top: 'Top (from +Y)' };
function currentAxis() { if (!E.isOrtho()) return 'front'; const d = E.ctx().camera.getWorldDirection(new THREE.Vector3()).negate(); let best = 'front', bd = 0.9;
  for (const [k, v] of Object.entries(E.REFAXES)) { const x = d.dot(new THREE.Vector3(...v)); if (x > bd) { bd = x; best = k; } } return best; }
async function addReference() { const f = await store.openFile(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif']); if (!f) return;
  const im = new Image(); await new Promise((r, j) => { im.onload = r; im.onerror = j; im.src = f.dataURL; }); const k = Math.min(1, 1024 / Math.max(im.width, im.height));
  const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  const axis = currentAxis(); const n = E.REFAXES[axis]; const size = 2; const pos = axis === 'top' ? [0, -0.01, 0] : [-n[0] * 2, size / 2, -n[2] * 2];
  const r = { id: E.uid(), name: f.name.replace(/\.[^.]+$/, ''), png: c.toDataURL('image/png'), aspect: c.width / c.height, axis, pos, size, opacity: 0.5, aligned: false, locked: false, hidden: false };
  ED.piece.refs = [...(ED.piece.refs || []), r]; E.buildRefs(); E.selectRef(r.id); E.emit('changed'); toast(`Reference added on the ${axis} axis - move it with the gizmo, set size and opacity on the right`); }
function renderRefPanel(el, r) { const k = (lbl, v, key, step = 0.05) => `<label class="num"><span>${lbl}</span><input type="number" step="${step}" data-rk="${key}" value="${+(+v).toFixed(3)}"></label>`;
  el.innerHTML = `<div class="sect" data-doc="references">Reference image <span class="tag">${esc(r.name)}</span></div>
   <label class="num wide"><span>Axis</span><select id="rAxis">${Object.entries(AXIS_NAMES).map(([a, n]) => `<option value="${a}" ${a === r.axis ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
   <div class="grid3">${k('Height (m)', r.size, 'size')}${k('X', r.pos[0], 'pos.0')}${k('Y', r.pos[1], 'pos.1')}${k('Z', r.pos[2], 'pos.2')}</div>
   <div class="sliders"><label><span>Opacity</span><input type="range" min="0.05" max="1" step="0.05" id="rOp" value="${r.opacity ?? 0.5}"><em>${Math.round((r.opacity ?? 0.5) * 100)}%</em></label></div>
   <label class="chk" title="Show it only when you look straight along its axis in orthographic (click that axis in the navigation gizmo)"><input type="checkbox" id="rAl" ${r.aligned ? 'checked' : ''}> Only in its axis view</label>
   <label class="chk" title="Locked references cannot be clicked, so they never get in the way"><input type="checkbox" id="rLk" ${r.locked ? 'checked' : ''}> Lock (not selectable)</label>
   <label class="chk" title="On: you see the drawing through the model (best for tracing). Off: the model hides it."><input type="checkbox" id="rTop" ${r.onTop !== false ? 'checked' : ''}> Draw on top of the model</label>
   <label class="chk"><input type="checkbox" id="rHd" ${r.hidden ? 'checked' : ''}> Hide</label>
   <div class="row wrap"><button id="rView" title="Look straight at it (orthographic)">View its axis</button><button data-mode="translate" id="rMove">Move</button><button id="rScale">Scale</button><button class="danger" id="rDel">Delete</button></div>
   <div class="hint">Drag the gizmo to place it; Scale changes its height. Reference images are only a guide: they are saved with the project but never exported.</div>`;
  const upd = () => E.refChanged(r);
  $('#rAxis').onchange = (e) => { const old = E.REFAXES[r.axis], n = E.REFAXES[e.target.value]; r.axis = e.target.value; if (e.target.value === 'top') r.pos = [0, -0.01, 0]; else r.pos = [-n[0] * 2, r.size / 2, -n[2] * 2]; upd(); renderInspector(); };
  $$('[data-rk]', el).forEach(i => i.onchange = () => { const v = parseFloat(i.value); if (isNaN(v)) return; const [a, b] = i.dataset.rk.split('.'); if (b !== undefined) r[a][+b] = v; else r[a] = Math.max(0.05, v); upd(); });
  $('#rOp').oninput = (e) => { r.opacity = +e.target.value; e.target.nextElementSibling.textContent = Math.round(r.opacity * 100) + '%'; upd(); };
  $('#rAl').onchange = (e) => { r.aligned = e.target.checked; upd(); }; $('#rLk').onchange = (e) => { r.locked = e.target.checked; if (r.locked) E.selectRef(null); upd(); renderInspector(); };
  $('#rHd').onchange = (e) => { r.hidden = e.target.checked; upd(); }; $('#rTop').onchange = (e) => { r.onTop = e.target.checked; upd(); }; $('#rView').onclick = () => E.viewAxis({ front: 'z', back: '-z', right: 'x', left: '-x', top: 'y' }[r.axis]);
  $('#rMove').onclick = () => E.setMode('translate'); $('#rScale').onclick = () => E.setMode('scale');
  $('#rDel').onclick = () => { ED.piece.refs = ED.piece.refs.filter(x => x !== r); E.selectRef(null); E.buildRefs(); E.emit('changed'); renderInspector(); }; }
E.on('refsel', () => renderInspector());
function refList() { if (!ED.refsOn) return ''; const refs = ED.piece?.refs || [];
  return `<div class="sect" data-doc="references">Reference images</div>${refs.map(r => `<div class="row"><button class="ghost" data-rsel="${r.id}" style="flex:1;text-align:left">${r.hidden ? '◌' : '◉'} ${esc(r.name)} <span class="muted">${r.axis}${r.locked ? ' · locked' : ''}</span></button></div>`).join('')}<button id="rAdd" title="Add a front / side drawing as a modeling guide">＋ Add reference image…</button>`; }
function renderInspector() {
  const el = $('#inspector'); if (document.body.classList.contains('levelws')) return LVL.render(); if (ME.editing()) return renderEditPanel(el);
  const rs = E.selectedRef(); const rr = rs && (ED.piece.refs || []).find(x => x.id === rs); if (rr) return renderRefPanel(el, rr); const parts = E.selectedParts(); if (ED.bakePreview) { el.innerHTML = '<div class="muted">Bake preview is on - turn it off to edit.</div>'; return; }
  if (!parts.length) { el.innerHTML = `<div class="sect">Piece</div><label class="num wide"><span>Name</span><input id="pcName" value="${esc(ED.piece?.name)}"></label>
    <div class="muted">${ED.piece?.parts.length || 0} parts · Click a part to select it (the Parts / Groups button in the header chooses single parts or whole prefab groups; double-click does the other one). A selects all, Shift+G selects parts with the same texture.</div>
    <div class="sect">Add shape</div><div class="grid shapes">${Object.entries(SHAPES).filter(([, s]) => s.cat !== 'nav').map(([k, s]) => `<button data-add="${k}">${s.label}</button>`).join('')}<button id="addText" title="Type text in any font: flat pixel letters you can extrude">Text…</button></div>
    <div class="sect sm" data-doc="navtiles" title="The exact walkable surfaces of your Godot navmesh (2 × 1 × 2 m cells): pieces built on them tile perfectly">Navmesh tiles</div><div class="grid shapes">${Object.entries(SHAPES).filter(([, s]) => s.cat === 'nav').map(([k, s]) => `<button data-add="${k}">${s.label}</button>`).join('')}</div>${refList()}`;
    $('#addText').onclick = () => openTextTool();
    $$('[data-rsel]', el).forEach(b => b.onclick = () => { const r = ED.piece.refs.find(x => x.id === b.dataset.rsel); if (r && r.locked) { r.locked = false; E.refChanged(r); } E.selectRef(b.dataset.rsel); }); $('#rAdd') && ($('#rAdd').onclick = addReference);
    $('#pcName').onchange = (e) => { ED.piece.name = safeName(e.target.value); renderLibrary(); scheduleSave(); };
    $$('[data-add]', el).forEach(b => b.onclick = () => E.addPart(b.dataset.add, [0, 0, 0])); return; }
  const p = parts[0]; const single = parts.length === 1; const grp = p.group && ED.piece.groups[p.group];
  el.innerHTML = `<div class="sect">${single ? 'Part' : parts.length + ' parts selected'} ${grp && !single ? `<span class="tag">${esc(grp.name)}</span>` : ''}</div>
  ${single ? `<label class="num wide"><span>Name</span><input id="iName" value="${esc(p.name)}"></label>
   ${SHAPES[p.shape] ? `<label class="num wide"><span>Shape</span><select id="iShape">${Object.entries(SHAPES).map(([k, s]) => `<option value="${k}" ${k === p.shape ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
   <div class="grid3">${Object.keys(SHAPES[p.shape].params).filter(k => !DETAIL_PARAMS[k]).map(k => num(PARAM_INFO[k] || k, p.p[k] ?? SHAPES[p.shape].params[k], 'p.' + k, INT_PARAMS.has(k) ? 1 : 0.05)).join('')}</div>
   ${p.shape === 'roundbox' ? `<div class="sect sm">Roundness</div><div class="sliders"><label title="0 = sharp cube, 100% = sphere (when width, height and depth are equal). Raise Segments for a smoother sphere."><span>Roundness</span><input type="range" min="0" max="100" step="1" id="iRound" value="${Math.round(Math.min(1, p.p.radius / (Math.min(p.p.w, p.p.h, p.p.d) / 2)) * 100)}"><em>${Math.round(Math.min(1, p.p.radius / (Math.min(p.p.w, p.p.h, p.p.d) / 2)) * 100)}%</em></label></div>` : ''}
   ${Object.keys(SHAPES[p.shape].params).some(k => DETAIL_PARAMS[k]) ? `<div class="sect sm">Detail (poly count)</div><div class="sliders">${Object.keys(SHAPES[p.shape].params).filter(k => DETAIL_PARAMS[k]).map(k => `<label title="More = rounder, more polygons"><span>${PARAM_INFO[k] || k}</span><input type="range" min="${DETAIL_PARAMS[k][0]}" max="${DETAIL_PARAMS[k][1]}" step="1" data-k="p.${k}" value="${p.p[k] ?? SHAPES[p.shape].params[k]}"><em>${p.p[k] ?? SHAPES[p.shape].params[k]}</em></label>`).join('')}</div>` : ''}`
   : p.shape === 'poly' ? `<div class="hint">Editable mesh (${p.p.faces.length} faces). Press <b>Tab</b> to edit its vertices, edges and faces. Textures, colours and paint work like on any part.</div>`
   : p.voxSrc ? `<div class="hint">3D pixels (voxelized from a ${esc(SHAPES[p.voxSrc.shape]?.label || 'flat part')}, ${p.voxSrc.px} px thick). “Back to flat” below turns it back. Colours come from its texture.</div><div class="grid3">${num('Scale', p.p.scale, 'p.scale', 0.05)}</div>` : `<div class="hint">Imported mesh “${esc(ASSETS.get(p.p.asset)?.name || '?')}” - keeps its own texture. Colour sliders work; texture paint and drag-and-drop textures don't.</div><div class="grid3">${num('Scale', p.p.scale, 'p.scale', 0.05)}</div>`}
   <div class="sect sm">Position (m)</div><div class="grid3">${['X', 'Y', 'Z'].map((a, i) => num(a, p.pos[i], 'pos.' + i)).join('')}</div>
   <div class="sect sm">Rotation (°)</div><div class="grid3">${['X', 'Y', 'Z'].map((a, i) => num(a, p.rot[i], 'rot.' + i, 15)).join('')}</div>
   <div class="sect sm">Scale</div><div class="grid3">${['X', 'Y', 'Z'].map((a, i) => num(a, (p.scl || [1, 1, 1])[i], 'scl.' + i, 0.1)).join('')}</div>
   ${(p.scl || [1, 1, 1]).some(v => Math.abs(v - 1) > 1e-4) ? `<div class="hint warnhint">Scale not applied: textures are stretched. <b>Apply ▸ Scale</b> (Ctrl+A) turns it into the real size so textures stay 16 px per metre.</div>` : ''}
   <label class="chk"><input type="checkbox" id="iBody" ${p.tags?.includes('body') ? 'checked' : ''}> Main body (used by Variants)</label>` : ''}
  <div class="sect" data-doc="material-slots">Material</div>
  <div class="matcard" data-doc="material-slots">${p.shape !== 'mesh' ? `<div class="mathead"><canvas id="matPrev" width="72" height="72" title="Live preview of this material on the part's texture"></canvas><div class="matmeta">${shaderSlot(p)}<div class="tiny muted">${matDesc(p)}</div></div></div>` : ''}
  ${texSlot('Albedo', p.mat.tex, 'main')}${p.shape !== 'mesh' ? texSlot('Top faces', p.cap, 'cap') : ''}
  ${p.shape !== 'mesh' ? maskSlot(p) : ''}
  ${(() => { const sh = effectiveShader(p); const ph = paramsHTML(sh); return ph ? `<details class="matopt" open><summary>Shader settings <span class="muted tiny">(${esc(sh.name)}${COL.texFx && COL.texFx[p.mat.tex] === sh.id && !p.mat.shader ? ' - shared by every part with this texture' : ''})</span></summary><div class="matparams">${ph}</div></details>` : ''; })()}
  <details class="matopt"><summary>Texture options <span class="muted tiny">size, mapping, colour</span></summary>
  ${p.shape !== 'mesh' ? `<div class="sliders"><label title="How big the texture is on this part: ×2 = tiles and pixels twice as big"><span>Texture size</span><input type="range" min="0" max="${TS.length - 1}" step="1" id="iTs" value="${Math.max(0, TS.indexOf(p.mat.ts || 1))}"><em>×${p.mat.ts || 1}</em></label></div>` : ''}
  <label class="num wide"><span>Mapping</span><select id="iMap"><option value="auto">auto</option><option value="tile">seamless tile (16 px/m)</option><option value="fit">fit to each face</option><option value="beltx">belt along X (conveyors)</option><option value="beltz">belt along Z (conveyors)</option></select></label>
  <div class="sliders">${[['h', 'Hue', -180, 180], ['s', 'Saturation', -100, 100], ['v', 'Brightness', -100, 100]].map(([k, n, a, b]) => `<label><span>${n}</span><input type="range" min="${a}" max="${b}" step="1" data-hsv="${k}" value="${p.mat[k] || 0}"><em>${p.mat[k] || 0}</em></label>`).join('')}
   <button class="ghost" id="hsvReset">reset colour</button></div><div class="hint">Hue / saturation / brightness are baked into the texture on export.</div></details>
  ${single ? '' : '<div class="hint">Changes apply to all selected parts.</div>'}</div>
  ${voxSection(parts)}
  <div class="row wrap"><button id="iApply" title="Apply transforms (Ctrl+A): bake scale, rotation and/or location into the shape, like Blender">Apply ▾</button>${!single ? '<button id="iGroup">Group</button>' : ''}${p.group ? '<button id="iUngroup">Ungroup</button>' : ''}<button id="iDup">Duplicate</button><button id="iMir">Mirror X</button><button id="iDel" class="danger">Delete</button>
   ${[...parts].some(x => x.paint) ? '<button id="iClrPaint">Clear paint</button>' : ''}</div>`;
  $('#iMap') && ($('#iMap').value = p.mat.map || 'auto');
  $('#mkView') && ($('#mkView').onclick = toggleMaskView);
  $('#mkPaint') && ($('#mkPaint').onclick = () => { const mr = maskRef(p); const ids = parts.map(x => x.id);
    if (!mr || mr.ref === '@part_emis' || !mr.texId || mr.texId === p.mat.tex) { const t = TEX[p.mat.tex]; openTexEditor(t, false, 'mask', (nid) => { if (nid !== p.mat.tex) { E.applyTexture(nid, ids); toast('The parts now use your edited copy of the texture'); } }); }
    else { const sh = effectiveShader(p); openTexEditor(TEX[mr.texId], false, 'base', (nid) => { if (sh && mr.uniform && nid !== mr.texId) { sh.bind = sh.bind || {}; sh.bind[mr.uniform] = nid; E.refreshShader(sh.id); scheduleSave(); } }); } });
  $('#mkMake') && ($('#mkMake').onclick = () => { const mr = maskRef(p); maskDialog(effectiveShader(p), mr.uniform); });
  { const mp = $('.matparams'); const sh = effectiveShader(p); if (mp && sh) wireParams(mp, sh); }
  startMatPreview(p);
  $('#vxGo') && ($('#vxGo').onclick = () => { const px = Math.max(1, Math.min(64, +$('#vxPx').value || 2)); setSetting('voxPx', px); voxelizeParts(parts.filter(x => voxelFace(x)), px); });
  $('#vxUndo') && ($('#vxUndo').onclick = () => parts.filter(x => x.voxSrc).forEach(unvoxelize));
  if (single) {
    $('#iName').onchange = (e) => { p.name = e.target.value; scheduleSave(); };
    $('#iShape') && ($('#iShape').onchange = (e) => { E.pushUndo(); p.shape = e.target.value; p.p = { ...SHAPES[p.shape].params, ...Object.fromEntries(Object.entries(p.p).filter(([k]) => k in SHAPES[p.shape].params)) }; E.rebuildPart(p); renderInspector(); E.emit('changed'); });
    $('#iBody').onchange = (e) => { p.tags = (p.tags || []).filter(t => t !== 'body'); if (e.target.checked) p.tags.push('body'); scheduleSave(); };
    $$('input[data-k]', el).forEach(inp => { inp.onfocus = () => E.pushUndo(); if (inp.type === 'range') inp.onpointerdown = () => E.pushUndo(); inp.oninput = () => { if (inp.nextElementSibling?.tagName === 'EM') inp.nextElementSibling.textContent = inp.value; const [a, b] = inp.dataset.k.split('.'); let v = parseFloat(inp.value); if (isNaN(v)) return; if (a === 'p') { if (INT_PARAMS.has(b)) v = Math.round(v); p.p[b] = v; } else { if (a === 'scl') p.scl = p.scl || [1, 1, 1]; p[a][+b] = a === 'scl' ? Math.max(0.001, v) : v; if (a === 'scl' && p.scl.every(x => Math.abs(x - 1) < 1e-6)) delete p.scl; } E.rebuildPart(p); E.emit('changed'); }; inp.onchange = () => { if (inp.dataset.k.startsWith('scl')) renderInspector(); }; }); }
  const shs = $('.shslot', el); if (shs) { shs.ondragover = (e) => e.preventDefault(); shs.ondrop = (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/whisk-shader'); if (id) E.applyShader(id, parts.map(x => x.id)); };
    const sel = $('#iShader'); sel.value = $('#iShaderVal').value; const auto = COL.texFx && shaderById(COL.texFx[p.mat.tex]);
    sel.onchange = () => { const v = sel.value; const ids = parts.map(x => x.id); if (v === '__new') { sel.value = $('#iShaderVal').value; const r = sel.getBoundingClientRect(); newShaderMenu({ clientX: r.left, clientY: r.bottom + 2 }); return; }
      if (v === '__auto') { E.pushUndo(); parts.forEach(x => { delete x.mat.shader; E.rebuildPart(x); }); E.emit('changed'); renderInspector(); return; }
      E.applyShader(v || (auto ? 'none' : null), ids); };
    const edl = $('[data-shedit]', shs); if (edl) edl.onclick = () => { const eff = effectiveShader(p); useWorkspace('Shading'); if (eff) selectShader(eff.id); }; }
  $$('.slot:not(.shslot):not(.maskslot)', el).forEach(s => { s.onclick = (e) => { if (e.target.dataset.clear !== undefined) { E.pushUndo(); parts.forEach(x => { x.cap = null; E.rebuildPart(x); }); E.emit('changed'); renderInspector(); return; }
    if (s.classList.contains('maskslot')) return; texPicker(s, (tid) => E.applyTexture(tid, parts.map(x => x.id), s.dataset.slot)); };
    s.ondragover = (e) => e.preventDefault(); s.ondrop = (e) => { e.preventDefault(); const t = e.dataTransfer.getData('text/whisk-tex'); if (t) E.applyTexture(t, parts.map(x => x.id), s.dataset.slot); }; });
  $('#iRound') && ($('#iRound').onpointerdown = () => E.pushUndo(), $('#iRound').oninput = (e) => { const v = +e.target.value; e.target.nextElementSibling.textContent = v + '%'; p.p.radius = +Math.max(0.001, v / 100 * Math.min(p.p.w, p.p.h, p.p.d) / 2).toFixed(4); E.rebuildPart(p); const ri = $('input[data-k="p.radius"]'); if (ri) ri.value = p.p.radius; }, $('#iRound').onchange = () => E.emit('changed'));
  $('#iTs') && ($('#iTs').onpointerdown = () => E.pushUndo(), $('#iTs').oninput = (e) => { const v = TS[+e.target.value]; e.target.nextElementSibling.textContent = '×' + v; parts.forEach(x => { if (x.shape === 'mesh') return; if (v === 1) delete x.mat.ts; else x.mat.ts = v; E.rebuildPart(x); }); }, $('#iTs').onchange = () => E.emit('changed'));
  $('#iMap').onchange = (e) => { E.pushUndo(); parts.forEach(x => { x.mat.map = e.target.value; E.rebuildPart(x); }); E.emit('changed'); };
  $$('[data-hsv]', el).forEach(r => { r.onpointerdown = () => E.pushUndo(); r.oninput = () => { parts.forEach(x => { x.mat[r.dataset.hsv] = +r.value; E.refreshMaterials(x); }); r.nextElementSibling.textContent = r.value; }; r.onchange = () => E.emit('changed'); });
  $('#hsvReset').onclick = () => { E.pushUndo(); parts.forEach(x => { x.mat.h = x.mat.s = x.mat.v = 0; E.refreshMaterials(x); }); renderInspector(); E.emit('changed'); };
  $('#iGroup') && ($('#iGroup').onclick = () => E.groupSelection()); $('#iUngroup') && ($('#iUngroup').onclick = () => E.ungroupSelection());
  $('#iApply').onclick = (e) => applyMenu(e); $('#iDup').onclick = () => E.duplicateSelection(); $('#iMir').onclick = () => E.mirrorSelection(0); $('#iDel').onclick = () => E.deleteSelection();
  $('#iClrPaint') && ($('#iClrPaint').onclick = () => { E.clearPaint(parts.map(x => x.id)); renderInspector(); });
}
function renderPluginPanels() { const el = $('#pluginPanels'); if (!el) return; el.innerHTML = ''; for (const pp of PLUGINS.panels) { const box = document.createElement('div'); box.innerHTML = `<div class="sect">${esc(pp.title)} <span class="tag">plugin</span></div>`; const body = document.createElement('div'); box.appendChild(body); el.appendChild(box); try { pp.render(body); } catch (e) { body.textContent = 'Error: ' + e.message; } } }
E.on('selection', renderPluginPanels); E.on('changed', () => { clearTimeout(renderPluginPanels.t); renderPluginPanels.t = setTimeout(renderPluginPanels, 300); });
E.on('selection', renderInspector); E.on('piece', () => { renderInspector(); renderBake(); }); E.on('editsel', () => { renderInspector(); syncModeSel(); });

// ---------------- right: bake & export ----------------
// AO look: 'auto' = every piece in the look of its own style. Only shown when the collection uses a style kit
const LOOK_OPTS = [['auto', 'Match each piece’s style'], ...Object.entries(LOOKS).map(([k, l]) => [k, l.label])];
const lookSelect = (attr, val) => kitsIn(COL.pieces).length || (val && val !== 'auto') ? `<label class="num wide" data-doc="ao-look" title="How baked ambient occlusion is drawn: hard pixel bands, soft retro vertex shading or smooth realistic shadows"><span>AO look</span><select ${attr}>${LOOK_OPTS.map(([v, n]) => `<option value="${v}" ${v === (val || 'auto') ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : '';
function setLook(look) { Object.assign(COL.bake, withLook(COL.bake, look)); COL.bake.lookFor = kitsIn(COL.pieces).sort().join(); scheduleSave(); renderBake(); }
// before a bake: ask once which look to use when the piece uses a style kit, and again when another kit joins the collection. false = cancelled
async function askLook(piece) { if (!kitsIn([piece]).length || piece.bake?.look || COL.bake.lookFor === kitsIn(COL.pieces).sort().join()) return true;
  const r = await ask('This piece uses a style kit. Which AO look should the bake have?', [{ type: 'select', label: 'AO look', value: LOOK_OPTS.find(o => o[0] === (COL.bake.look || 'auto'))[1], options: LOOK_OPTS.map(o => o[1]) }], 'Bake');
  if (!r) return false; setLook(LOOK_OPTS.find(o => o[1] === r[0])[0]); return true; }
function renderBake() {
  const b = COL.bake, x = COL.export; const el = $('#bakePanel');
  const look = b.look && b.look !== 'auto' ? b.look : 'pixel';
  el.innerHTML = `<div class="sect">${kitsIn(COL.pieces).length ? 'AO bake' : 'Pixel AO bake'}</div>${lookSelect('id="bkLook"', b.look)}
   ${(b.look || 'auto') === 'auto' && kitsIn(COL.pieces).length ? '<div class="hint">Kit pieces use their own look; the settings below are for the pixel-art pieces.</div>' : ''}
   <label class="chk"><input type="checkbox" data-b="ao" ${b.ao ? 'checked' : ''}> Ambient occlusion (${look === 'pixel' ? '3 clean bands' : 'smooth'})</label>
   <label class="chk"><input type="checkbox" data-b="ground" ${b.ground ? 'checked' : ''}> Ground contact band at wall feet</label>
   <label class="chk" title="Untick it for upper floors and roofs, so they don't get a dark line at the bottom. Whisk guesses it for kit pieces from your levels; click to decide yourself."><input type="checkbox" id="bkFoot" ${ED.piece?.bake?.foot ?? standsAuto(ED.piece) ? 'checked' : ''} ${b.ground ? '' : 'disabled'}> This piece stands on the ground${ED.piece?.bake?.foot === undefined ? ' <span class="muted">(auto)</span>' : ''}</label>
   <label class="chk"><input type="checkbox" data-b="shade" ${b.shade ? 'checked' : ''}> Bake face shading (top bright, back dark)</label>
   <div class="sliders"><label><span>AO strength</span><input type="range" min="0.5" max="2" step="0.1" data-b="strength" value="${b.strength}"><em>${b.strength}</em></label>
   <label><span>AO reach (m)</span><input type="range" min="0.3" max="1.5" step="0.1" data-b="radius" value="${b.radius}"><em>${b.radius}</em></label></div>
   <div class="row"><label class="color">Mid tint <input type="color" data-b="tintMid" value="${b.tintMid}"></label><label class="color">Dark tint <input type="color" data-b="tintDark" value="${b.tintDark}"></label>
   <label class="num"><span>px/m</span><select data-b="density">${LOOKS[look].ppm.map(n => `<option ${+b.density === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
   <div class="row"><button id="bkPrev" class="${ED.bakePreview ? 'on' : ''}">${ED.bakePreview ? '◼ Exit bake preview' : '◉ Preview bake'}</button><button class="primary" id="bkExp" title="Quick export .glb (Ctrl+E) - same folder as last time">⬇ Quick export .glb</button></div>
   <label class="chk"><input type="checkbox" data-x="unlit" ${x.unlit ? 'checked' : ''}> Export unshaded (baked look in Godot)</label>
   <div class="muted" id="bkStat"></div><div class="progress" id="bkProg"><i></i></div>`;
  $$('[data-b]', el).forEach(i => { i.oninput = i.onchange = () => { const k = i.dataset.b; b[k] = i.type === 'checkbox' ? i.checked : (i.type === 'range' || k === 'density') ? +i.value : i.value; if (i.nextElementSibling?.tagName === 'EM') i.nextElementSibling.textContent = i.value; scheduleSave(); if (ED.bakePreview && i.type !== 'range') runBakePreview(); }; });
  $$('[data-b][type=range]', el).forEach(i => i.onchange = () => { scheduleSave(); if (ED.bakePreview) runBakePreview(); });
  $$('[data-x]', el).forEach(i => i.onchange = () => { x[i.dataset.x] = i.checked; scheduleSave(); });
  $('#bkFoot').onchange = (e) => { ED.piece.bake = { ...(ED.piece.bake || {}), foot: e.target.checked }; scheduleSave(); if (ED.bakePreview) runBakePreview(); else renderBake(); };
  if ($('#bkLook')) $('#bkLook').onchange = (e) => { setLook(e.target.value); if (ED.bakePreview) runBakePreview(); };
  $('#bkPrev').onclick = async () => { if (ED.bakePreview) { E.setBakePreview(null); renderBake(); renderInspector(); } else if (await askLook(ED.piece)) runBakePreview(); };
  $('#bkExp').onclick = () => quickExport();
}
E.on('changed', () => { const k = kitsIn(COL.pieces).join(); if (k !== renderBake.kits) { renderBake.kits = k; renderBake(); } }); // the AO look row comes and goes with the kits
const prog = (f, label = '') => { const p = $('#bkProg'); if (!p) return; p.style.opacity = f >= 1 ? 0 : 1; $('i', p).style.width = (f * 100).toFixed(0) + '%'; if (label) $('#bkStat').textContent = label; };
async function runBakePreview() { try { prog(0, 'baking…'); const res = await bakePiece(ED.piece, { ...COL.bake, ...(ED.piece.bake || {}) }, (f) => prog(f)); E.setBakePreview(bakedMesh(res, ED.piece.name)); renderBake();
  $('#bkStat').textContent = `${res.stats.tris} triangles · atlas ${res.W}×${res.W} px`; renderInspector(); } catch (e) { prog(1); toast(e.message, 'warn'); console.error(e); } }
async function exportPiece() { if (!ED.piece.parts.length) return toast('This piece is empty', 'warn');
  try { prog(0, 'baking + exporting…'); const { glb, res } = await exportPieceGLB(ED.piece, { ...COL.bake, ...(ED.piece.bake || {}) }, COL.export, (f) => prog(f)); prog(1);
    const p = await store.saveFile(safeName(ED.piece.name) + '.glb', glb, [{ name: 'glTF binary', extensions: ['glb'] }]); if (p) toast('Exported ' + p); $('#bkStat').textContent = `${res.stats.tris} tris · atlas ${res.W}px`; }
  catch (e) { prog(1); toast(e.message, 'warn'); console.error(e); } }

// ---------------- modals: variants, export library, help ----------------
function openVariants() {
  const m = $('#bigModal'); const base = ED.piece; const st = { rules: Object.fromEntries(RULES.map(r => [r[0], !['mirror', 'colors'].includes(r[0])])), count: 6, seed: 1, list: [], keep: new Set() };
  const draw = () => { m.innerHTML = `<div class="bigwin"><div class="pe-head"><b>Variants of “${esc(base.name)}”</b><span class="muted">same style, different pieces - keep the ones you like</span><button class="ghost" data-x>✕</button></div>
    <div class="vbody"><div class="vopts">${RULES.map(([k, n, d]) => `<label class="chk" title="${esc(d)}"><input type="checkbox" data-r="${k}" ${st.rules[k] ? 'checked' : ''}> ${n}</label>`).join('')}
      <label class="num"><span>How many</span><input type="number" id="vN" min="1" max="24" value="${st.count}"></label><button class="primary" id="vGen">🎲 Generate</button>
      <div class="hint">Works best when the piece is built from prefabs (windows, doors, balconies…) and the main box is marked “Main body”.</div></div>
    <div class="vgrid">${st.list.map((v, i) => `<label class="vitem ${st.keep.has(i) ? 'on' : ''}"><input type="checkbox" data-k="${i}" ${st.keep.has(i) ? 'checked' : ''}><img src="${E.thumbnail(v.parts, 'var:' + v.id, 150)}"><span>${esc(v.name)}</span></label>`).join('') || '<div class="muted">Press Generate.</div>'}</div></div>
    <div class="row end pad"><button data-x>Close</button><button class="primary" id="vAdd" ${st.keep.size ? '' : 'disabled'}>Add ${st.keep.size} to the library</button></div></div>`;
    m.classList.add('open'); $$('[data-x]', m).forEach(b => b.onclick = () => m.classList.remove('open'));
    $$('[data-r]', m).forEach(c => c.onchange = () => st.rules[c.dataset.r] = c.checked); $('#vN').onchange = (e) => st.count = Math.max(1, Math.min(24, +e.target.value));
    $('#vGen').onclick = () => { st.seed++; st.list = makeVariants(base, st); st.keep = new Set(st.list.map((_, i) => i)); if (!st.list.length) toast('No variants possible with these options - add prefabs or enable more rules', 'warn'); draw(); };
    $$('[data-k]', m).forEach(c => c.onchange = () => { c.checked ? st.keep.add(+c.dataset.k) : st.keep.delete(+c.dataset.k); draw(); });
    $('#vAdd').onclick = () => { const add = st.list.filter((_, i) => st.keep.has(i)); add.forEach(v => v.added = Date.now()); COL.pieces.push(...add); m.classList.remove('open'); renderLibrary(); scheduleSave(); toast(`Added ${add.length} pieces to “${COL.name}”`); }; };
  draw();
}
function openExportLibrary() {
  const m = $('#bigModal'); const x = COL.export; const st = xoInit(x.lib || (x.lib = {})); st.format = 'glb'; st.scope = 'collection'; st.godot = true; const draw = () => {
  m.innerHTML = `<div class="mini wide"><b>Export “${esc(COL.name)}” for Godot</b>
   <div class="muted">${COL.pieces.filter(p => p.parts.length).length} pieces will be baked (pixel AO + colours) and written to a folder you choose:</div>
   <ul class="files"><li><b>${safeName(COL.name)}.glb</b> - every piece as its own mesh node (ready for MeshLibrary)</li><li><b>make_meshlibrary.gd</b> - Godot 4 script: File &gt; Run creates the .meshlib (with previews${x.collision ? ' and collision' : ''})</li><li><b>shaders/ + textures/</b> - your shader materials and idle animations as .gdshader files (only if the pieces use them)</li><li><b>README.txt</b> - import tips</li></ul>
   <label class="chk"><input type="checkbox" id="xSep" ${x.separate ? 'checked' : ''}> Also export every piece as its own .glb</label>
   <label class="chk"><input type="checkbox" id="xCol" ${x.collision ? 'checked' : ''}> Add trimesh collision in the MeshLibrary</label>
   <label class="chk"><input type="checkbox" id="xUnlit" ${x.unlit ? 'checked' : ''}> Unshaded materials (keeps the baked look; untick for lit + glowing neon)</label>
   ${exportBakeHTML(st)}${exportWarnHTML(st, COL.pieces)}
   <div class="progress" id="xProg"><i></i></div><div class="muted" id="xStat"></div>
   <div class="row end"><button data-x>Cancel</button><button class="primary" id="xGo">Choose folder & export</button></div></div>`;
  m.classList.add('open'); $('[data-x]', m).onclick = () => m.classList.remove('open'); wireExportBake(m, st, draw);
  $('#xGo').onclick = async () => { x.separate = $('#xSep').checked; x.collision = $('#xCol').checked; x.unlit = $('#xUnlit').checked; scheduleSave(); $('#xGo').disabled = true; XO.bake = xoFrom(st);
    try { const p = $('#xProg'); p.style.opacity = 1; const r = await exportLibraryGLB(COL, x, (f, nm) => { $('i', p).style.width = (f * 100).toFixed(0) + '%'; $('#xStat').textContent = 'baking ' + nm + '…'; });
      const n = safeName(COL.name); const files = [{ name: n + '.glb', data: r.glb }, { name: 'make_meshlibrary.gd', data: godotScript(COL.name, x.collision, r.surfaces) }, { name: 'README.txt', data: exportReadme(COL.name, r.surfaces) }, ...r.files, ...r.each];
      const dir = await store.saveFiles(n, files); m.classList.remove('open'); if (dir) toast(`Exported ${r.count} pieces to ${dir}`); }
    catch (e) { toast(e.message, 'warn'); console.error(e); $('#xGo').disabled = false; } finally { XO.bake = null; } }; }; draw();
}
function openHelp() { const m = $('#bigModal'); m.innerHTML = `<div class="mini wide help"><b>Whisk - quick guide</b>
  <div class="cols"><div><h4>Viewport</h4><p><kbd>Left drag</kbd> or <kbd>Middle drag</kbd> orbit · <kbd>Shift</kbd>+drag or <kbd>Right drag</kbd> pan · <kbd>Wheel</kbd> zoom (toward the cursor) · a click without dragging selects · in paint mode <kbd>Alt</kbd>+<kbd>Left drag</kbd> orbits</p>
  <p><kbd>1</kbd> front · <kbd>3</kbd> right · <kbd>7</kbd> top · <kbd>9</kbd> 2.5D iso · <kbd>5</kbd> perspective/orthographic · <kbd>F</kbd> or <kbd>.</kbd> frame selection</p>
  <h4>Editing</h4><p><kbd>G</kbd> move · <kbd>R</kbd> rotate · <kbd>S</kbd> scale (single part, changes its size) · <kbd>Shift</kbd>+<kbd>D</kbd> duplicate · <kbd>X</kbd>/<kbd>Del</kbd> delete · <kbd>M</kbd> mirror X · <kbd>Ctrl</kbd>+<kbd>G</kbd> group · <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> undo/redo · <kbd>A</kbd> select all · <kbd>Esc</kbd> deselect</p>
  <p>Click = select the whole prefab group, double-click = one part, Shift+click = add.</p>
  <h4>Workspace</h4><p><kbd>T</kbd> left panel · <kbd>N</kbd> right panel · drag a panel edge to resize it (double-click hides it) · <kbd>Ctrl</kbd>+<kbd>,</kbd> preferences (interface scale, accent colour, viewport background, start view). Workspace ▾ › Save workspace as… keeps the whole setup under a name; Whisk reopens with the layout you closed it with.</p></div>
  <div><h4>Textures</h4><p>Drag a texture onto a part. <kbd>Shift</kbd> = whole group, <kbd>Alt</kbd> = top faces only. Seamless textures tile at 16 px per metre; decals stretch to fit each face.</p>
  <h4>Texture paint</h4><p><kbd>B</kbd> toggles paint mode: paint pixels directly on the mesh (pen / fill face / eraser / eyedropper). Paint is a layer on top of the texture and is baked on export.</p>
  <h4>Bake & export</h4><p>Preview bake shows the final pixel AO. <kbd>Ctrl</kbd>+<kbd>E</kbd> quick export: the open piece as .glb into the same folder as last time. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> Export As: piece or whole collection as .glb, .gltf, .obj, .fbx or .blend (the last two through your installed Blender). Export library = one .glb + a Godot script that builds the MeshLibrary for your GridMap.</p>
  <h4>Files</h4><p><kbd>Ctrl</kbd>+<kbd>S</kbd> save (Whisk library + the linked .wsk) · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> save as .wsk · <kbd>Ctrl</kbd>+<kbd>O</kbd> open .wsk or models · <kbd>Ctrl</kbd>+<kbd>I</kbd> import models · <kbd>Ctrl</kbd>+<kbd>N</kbd> new collection. You can also drop files on the window. Models: .glb .gltf .obj .fbx directly; .blend .dae .stl .ply through Blender.</p>
  <p class="muted">Data folder: ${store.desktop ? 'click “Folder” in the Library tab' : 'browser storage'}</p></div></div><div class="row end"><button data-x class="primary">Got it</button></div></div>`;
  m.classList.add('open'); $('[data-x]', m).onclick = () => m.classList.remove('open'); }

// ---------------- File: .wsk work files, open anything ----------------
const W_ = () => window.whisk;
const joinPath = (dir, name) => dir.replace(/[\\/]+$/, '') + (/\\/.test(dir) ? '\\' : '/') + name;
const dirOf = (p) => p.replace(/[\\/][^\\/]*$/, '');
const baseOf = (p) => p.split(/[\\/]/).pop();
function updateTitle() { if (!COL) return; const t = (DIRTY ? '* ' : '') + 'Whisk 1.0.0-beta.12 — ' + COL.name + (COL.wskPath ? '  (' + baseOf(COL.wskPath) + ')' : ''); document.title = t; W_()?.setTitle?.(t);
  $('#colName').innerHTML = '<b>' + esc(COL.name) + '</b>' + (COL.wskPath ? ' · ' + esc(baseOf(COL.wskPath)) : '');
  $('#colName').title = COL.wskPath ? 'Project file: ' + COL.wskPath : 'Not saved to a file yet - press Save (Ctrl+S) to choose a name and place';
  const st = $('#saveState'); st.textContent = DIRTY ? (COL.wskPath ? '● unsaved changes' : '● not saved yet') : (COL.wskPath ? 'saved' : ''); st.classList.toggle('dirty', DIRTY); }
async function recentAdd(p) { const s = await store.getSettings(); s.recent = [p, ...(s.recent || []).filter(x => x !== p)].slice(0, 8); await store.setSettings(s); K.reportRecent(s.recent); }
// Save (Ctrl+S): like every other program - the first time it asks for a name, place and format (.wsk by default), then it just updates that file.
// Save As (Ctrl+Shift+S): a new file / another format (.wsk, .json, or a .blend copy made by Blender). The collection is also kept in the Whisk library.
const SAVE_FORMATS = [{ name: 'Whisk project (*.wsk)', extensions: ['wsk'] }, { name: 'Whisk collection JSON (*.json)', extensions: ['json'] }, { name: 'Blender file - a copy, made by Blender (*.blend)', extensions: ['blend'] }];
async function writeProject(p) { const bytes = /\.json$/i.test(p) ? JSON.stringify({ ...withKitTextures(COL), wskPath: undefined }) : await encodeWsk(COL); await store.writeAbs(p, bytes); return bytes.length; }
async function saveDoc() { await saveNow(); if (!store.desktop) { await store.saveFile(safeName(COL.name) + '.wsk', await encodeWsk(COL)); setDirty(false); toast('Downloaded ' + safeName(COL.name) + '.wsk'); return; }
  if (!COL.wskPath) return saveDocAs(); const n = await writeProject(COL.wskPath); setDirty(false); store.clearRecovery(); toast('Saved ' + baseOf(COL.wskPath) + ' (' + Math.round(n / 1024) + ' KB)'); }
async function saveDocAs() { await saveNow(); if (!store.desktop) return saveDoc();
  const s = await store.getSettings(); const p = await W_().savePath(safeName(COL.name) + '.wsk', SAVE_FORMATS, COL.wskPath ? dirOf(COL.wskPath) : s.wskDir); if (!p) return;
  if (/\.blend$/i.test(p)) { toast('Blender is writing ' + baseOf(p) + '…'); try { await exportAs({ scope: 'collection', format: 'blend', spread: true, unlit: COL.export.unlit }, p); toast('Saved a .blend copy: ' + baseOf(p) + ' (your project file is unchanged)'); } catch (e) { toast(e.message, 'warn'); } return; }
  const n = await writeProject(p); COL.wskPath = p; s.wskDir = dirOf(p); await store.setSettings(s); await recentAdd(p); await saveNow(); setDirty(false); toast('Saved ' + baseOf(p) + ' (' + Math.round(n / 1024) + ' KB)'); }
const saveWsk = (as) => as ? saveDocAs() : saveDoc(), saveAll = saveDoc;
// open a .wsk / .json as its own collection (re-opening the same file updates the library copy)
async function openWorkFile(f) {
  let c; try { c = await readCollectionFile(f); } catch (e) { return toast(e.message, 'warn'); }
  await saveNow(); const have = await store.listCollections(); c.name = safeName(c.name || f.name.replace(/\..*$/, ''));
  if (have.includes(c.name)) { const old = await store.loadCollection(c.name); const same = f.path && old && old.wskPath === f.path;
    if (!same) { let n = 2; while (have.includes(c.name + '_' + n)) n++; c.name = c.name + '_' + n; } }
  c.wskPath = f.path && /\.(wsk|json)$/i.test(f.path) ? f.path : undefined; await store.saveCollection(c); await openCollection(c.name); setDirty(false); if (c.wskPath) await recentAdd(c.wskPath);
  toast(`Opened “${c.name}” (${c.pieces.length} pieces)`);
}
// one entry point for every file: work files open, models become pieces of the open collection
async function openAny(files) {
  const themes = files.filter(f => isThemeFile(f.name)); files = files.filter(f => !isThemeFile(f.name));
  for (const t of themes) { await importThemeFile(t); if (WS.active === 'Customize Theme') renderThemePanel(); }
  if (themes.length && !files.length) return;
  const work = files.filter(f => /\.(wsk|json)$/i.test(f.name)); const models = files.filter(f => MODEL_EXT.includes((f.ext || f.name.split('.').pop()).toLowerCase()));
  if (work.length && !await confirmLeave()) return; for (const f of work) await openWorkFile(f); if (models.length) await importModels(models);
  if (!work.length && !models.length) toast('Whisk can open .wsk, .json, .glb, .gltf, .obj, .fbx, .blend, .dae, .stl and .ply files', 'warn');
}
async function openDialog() { const fs_ = await store.openFiles(['wsk', 'json', ...MODEL_EXT]); if (fs_.length) await openAny(fs_); }
async function openPaths(paths) { const W = W_(); const files = []; for (const p of paths) { try { files.push(await W.loadPath(p)); } catch (e) { toast('Cannot open ' + p + ': ' + e.message, 'warn'); } } if (files.length) await openAny(files); }
async function newCollection() { if (!await confirmLeave()) return; const cols = await store.listCollections(); const r = await ask('New collection', [{ label: 'Name', value: 'kit_' + (cols.length + 1) }]); if (!r) return; await saveNow();
  const col = { ...starterCollection(), name: safeName(r[0]), pieces: [] }; let n = 2; while (cols.includes(col.name)) col.name = safeName(r[0]) + '_' + n++;
  col.pieces.push({ id: E.uid(), name: 'piece_1', parts: [], groups: {} }); await store.saveCollection(col); openCollection(col.name); }
async function fileMenu(e) { const s = await store.getSettings(); const recent = (s.recent || []).slice(0, 6);
  const at = { clientX: (e.currentTarget ? e.currentTarget.getBoundingClientRect().left : e.clientX) + 230, clientY: (e.currentTarget ? e.currentTarget.getBoundingClientRect().bottom : e.clientY) + 60 };
  const lib = await store.listCollections(); const cols = (s.recentCols || []).filter(n => lib.includes(n) && n !== COL.name).slice(0, 8); const files = store.desktop ? (s.recent || []).slice(0, 10) : [];
  const recentMenu = () => menu(at, [...(files.length ? [['— files —', null, '', true], ...files.map(p => [baseOf(p) + '   ' + dirOf(p).split(/[\\/]/).slice(-2).join('/'), () => openPaths([p])])] : []),
    ...(cols.length ? [['— Whisk library —', null, '', true], ...cols.map(n => [n, async () => { if (!await confirmLeave()) return; await saveNow(); openCollection(n); }])] : []),
    ...(!files.length && !cols.length ? [['Nothing opened yet', null, '', true]] : [null, ['Clear the list', async () => { const t = await store.getSettings(); t.recent = []; t.recentCols = [COL.name]; await store.setSettings(t); toast('Recent list cleared'); }]])]);
  menu(e, [['New project…', openSplash, 'Ctrl+N'], ['New empty collection…', newCollection], ['Open…  (.wsk, models)', openDialog, 'Ctrl+O'], ['Open recent  ▸', () => setTimeout(recentMenu, 0), 'Ctrl+Shift+O'], null,
    ['Save', saveDoc, 'Ctrl+S'], ['Save As…  (.wsk, .json, .blend)', saveDocAs, 'Ctrl+Shift+S'], null,
    ['Import into “' + COL.name + '”…', () => importModels(), 'Ctrl+I'], ['Merge a .wsk into “' + COL.name + '”…', () => importCollection(true)],
    ['Import a bundle (kit) into the library…', () => importCollection(false)], null, ['Open the Whisk data folder', () => store.desktop ? store.openFolder() : toast('Browser storage')]]); }

// ---------------- Export: quick export, export as, Godot library ----------------
// Quick export (Ctrl+E, like Photoshop): open piece -> .glb in the same folder as last time, no questions
async function quickExport() { const piece = ED.piece; if (!piece.parts.length) return toast('This piece is empty', 'warn'); if (!await askLook(piece)) return;
  try { prog(0, 'baking + exporting…'); const { glb, res } = await exportPieceGLB(piece, { ...COL.bake, ...(piece.bake || {}) }, COL.export, (f) => prog(f)); prog(1); const name = safeName(piece.name) + '.glb';
    if (!store.desktop) { await store.saveFile(name, glb); toast('Downloaded ' + name); return; }
    let p; if (COL.export.quickDir) p = joinPath(COL.export.quickDir, name);
    else { p = await W_().savePath(name, [{ name: 'glTF binary', extensions: ['glb'] }], (await store.getSettings()).exportDir); if (!p) return; COL.export.quickDir = dirOf(p); scheduleSave(); }
    await store.writeAbs(p, glb); toast('Quick export → ' + p); $('#bkStat') && ($('#bkStat').textContent = `${res.stats.tris} tris · atlas ${res.W}px → ${baseOf(p)}`); }
  catch (e) { prog(1); toast(e.message, 'warn'); console.error(e); } }
async function exportMenu(e) { const q = COL.export.quickDir;
  menu(e, [['Quick export .glb' + (q ? '  → ' + baseOf(q) + '/' : ''), quickExport, 'Ctrl+E'], ['Export As…  (glb, gltf, obj, fbx, blend)', openExportAs, 'Ctrl+Shift+E'],
    ['Export library for Godot (MeshLibrary)…', openExportLibrary], null,
    ...(store.desktop ? [['Change quick export folder…', async () => { const d = await W_().pickFolder('quick export'); if (d) { COL.export.quickDir = d; scheduleSave(); toast('Quick export folder: ' + d); } }],
      ['Blender location…', blenderDialog]] : [])]); }
async function blenderDialog() { const W = W_(); const m = $('#askModal'); const draw = (bl) => { m.innerHTML = `<div class="mini wide"><b>Blender</b>
   <div class="muted">Whisk uses your installed Blender (in the background, no window) to write .blend / .fbx files and to open .blend, .dae, .stl, .ply.</div>
   <div class="lbl">${bl ? '✔ ' + esc(bl.path) + ' <span class="muted">(' + esc(bl.how) + ')</span>' : '✖ Blender not found. Install it from blender.org or point Whisk to blender.exe.'}</div>
   <div class="row end"><button id="blPick">Choose blender.exe…</button><button class="primary" data-x>Close</button></div></div>`; m.classList.add('open');
  $('[data-x]', m).onclick = () => { m.classList.remove('open'); m.innerHTML = ''; }; $('#blPick').onclick = async () => draw(await W.blenderPick()); };
  draw(await W.blenderInfo()); }
// export a list of pieces in a format: returns the main file path (desktop) or name (browser)
async function exportAs({ scope, format, spread, separate, unlit, godot }, target, progress = () => {}) {
  const pieces = scope === 'piece' ? [ED.piece] : COL.pieces.filter(p => p.parts.length); if (!pieces.length || !pieces[0].parts.length) throw new Error('Nothing to export');
  const opts = { ...COL.export, unlit }; const base = scope === 'piece' ? ED.piece.name : COL.name; const fmt = EXPORT_FORMATS.find(f => f.id === format);
  const W = W_(); if (fmt.blender && (!W || !(await W.blenderInfo()))) throw new Error('Blender not found - Export > Blender location…');
  const write = async (dir, files) => { for (const f of files) { if (f.blender) { progress(0.97, 'Blender is writing ' + f.name + '…'); await W.blenderExport(await b64(f.glb), joinPath(dir, f.name), f.blender); }
    else if (W) await store.writeAbs(joinPath(dir, f.name), f.data); else await store.saveFile(f.name, f.data); } };
  const dir = target ? dirOf(target) : null; const mainName = target ? baseOf(target).replace(/\.[^.]+$/, '') : safeName(base);
  if (format === 'unreal') { const r = await exportUnreal(pieces, COL, { ...opts, name: mainName }, progress, dir || ''); await write(dir, r.files); if (r.baked.length) toast('Baked for Unreal (first frame only): ' + r.baked.join(', '), 'warn'); return target || r.files[0].name; }
  if (scope === 'collection' && godot && format === 'glb') { // Godot: MeshLibrary-ready glb + gdshaders (keeps shader materials and idle animations)
    const r = await exportLibraryGLB({ ...COL, pieces }, { ...opts, separate }, progress); const files = [{ name: mainName + '.glb', data: r.glb }, { name: 'make_meshlibrary.gd', data: godotScript(mainName, opts.collision, r.surfaces) }, { name: 'README.txt', data: exportReadme(mainName, r.surfaces) }, ...r.files, ...r.each];
    await write(dir, files); return target || files[0].name; }
  const tgt = format === 'obj' ? 'flat' : 'gltf'; const { scene, items } = await buildExportScene(pieces, COL, { ...opts, target: tgt, spread: scope === 'collection' && spread }, progress);
  const baked = [...new Set(items.flatMap(it => it.res.baked || []))]; if (baked.length) toast(`Shaders baked into the texture (${format} can't run them): ${baked.join(', ')}`, 'warn');
  const files = await exportFiles(scene, items, mainName, format);
  if (scope === 'collection' && separate) files.push(...await exportEach(items, format));
  await write(dir, files); return target || files[0].name;
}
// ---------------- export window: bake options + material conversion warning (2.0) ----------------
const xoInit = (st) => { for (const [k, d] of [['ao', COL.bake.ao !== false], ['shade', COL.bake.shade !== false], ['ground', COL.bake.ground !== false]]) if (st[k] === undefined) st[k] = d; if (!st.mats) st.mats = 'keep'; st.look = COL.bake.look || 'auto'; return st; };
function exportBakeHTML(st) { return `<div class="sect sm">Bake</div>${lookSelect('data-xlook', st.look)}
   <label class="chk" title="Pixel ambient occlusion: 3 clean bands of shadow in corners and under overhangs"><input type="checkbox" data-xo="ao" ${st.ao ? 'checked' : ''}> Bake ambient occlusion</label>
   <label class="chk"><input type="checkbox" data-xo="ground" ${st.ground ? 'checked' : ''}> Ground contact band at wall feet</label>
   <label class="chk"><input type="checkbox" data-xo="shade" ${st.shade ? 'checked' : ''}> Face shading (top bright, back dark)</label>
   <div class="sect sm">Materials</div>
   <label class="chk"><input type="radio" name="xm" value="keep" ${st.mats !== 'bake' ? 'checked' : ''}> Keep the materials (shaders stay animated, or are converted for the target)</label>
   <label class="chk"><input type="radio" name="xm" value="bake" ${st.mats === 'bake' ? 'checked' : ''}> Bake the materials into the texture (one plain atlas, shaders frozen on their first frame - looks the same everywhere)</label>
   ${kitsOn().some(k => k.id === 'real') || kitsIn(COL.pieces).includes('real') || st.mats === 'lit' ? `<label class="chk"><input type="radio" name="xm" value="lit" ${st.mats === 'lit' ? 'checked' : ''} ${st.format === 'obj' ? 'disabled' : ''}> Lit materials for engines (tiling textures with normal, roughness, metallic, occlusion and glow maps)</label>${st.mats === 'lit' ? '<div class="hint">Nothing is baked: light, shadows and ambient occlusion come from the engine. The maps are worked out from the colours with plain filters (no AI). The Godot library and the Unreal script also rebuild the <b>Voronoi scrambler</b> that hides the texture repeat; plain .glb and Blender files get the maps only. Shader materials, texture paint and idle animations are left out.</div>' : ''}` : ''}`; }
function wireExportBake(m, st, redraw) { const lk = $('[data-xlook]', m); if (lk) lk.onchange = () => { st.look = lk.value; }; $$('[data-xo]', m).forEach(c => c.onchange = () => { st[c.dataset.xo] = c.checked; }); $$('[name=xm]', m).forEach(r => r.onchange = () => { st.mats = r.value; redraw(); }); }
const xoFrom = (st) => ({ ...(st.look !== (COL.bake.look || 'auto') ? withLook(COL.bake, st.look) : {}), ao: !!st.ao, shade: !!st.shade, ground: !!st.ground, bakeMaterials: st.mats === 'bake', lit: st.mats === 'lit' && st.format !== 'obj' });
// where a format sends the materials
const EXPORT_ENGINE = (st) => st.format === 'unreal' ? 'unreal' : st.format === 'obj' ? 'obj' : st.format === 'fbx' || st.format === 'blend' ? 'blender' : st.format === 'glb' && st.scope === 'collection' && st.godot ? 'godot' : 'gltf';
const TARGET_NAME = { godot: 'Godot ShaderMaterials (.gdshader)', blender: 'Blender PBR materials (Principled BSDF nodes)', unreal: 'Unreal materials', gltf: 'glTF PBR materials (what Blender and Godot import)', obj: 'OBJ (.mtl: one plain texture, no shaders)' };
function exportWarnHTML(st, pieces) { const shs = [...new Set(pieces.flatMap(p => p.parts).flatMap(x => [effectiveShader(x), capShader(x)]).filter(Boolean))]; if (!shs.length) return '';
  if (st.mats === 'lit') return '';
  const eng = EXPORT_ENGINE(st); const L = FX.lang || 'godot'; const names = (l) => esc(l.map(x => x.name).join(', '));
  if (st.mats === 'bake') return `<div class="hint">${shs.length} shader material${shs.length > 1 ? 's' : ''} will be baked into the texture (first frame, no animation).</div>`;
  if (eng === 'godot' && L === 'godot') return '';
  const fate = (sh) => eng === 'obj' ? 'bake' : eng === 'godot' ? 'native' : exportFate(sh, eng === 'gltf' ? 'gltf' : eng); const conv = shs.filter(x => fate(x) === 'convert'), bake = shs.filter(x => fate(x) === 'bake');
  const src = L === 'godot' ? '<b>Godot (.gdshader)</b>' : `<b>${ENGINES[L]}</b> (stored as .gdshader)`;
  return `<div class="xwarn">⚠ You chose to export ${src} material${shs.length > 1 ? 's' : ''} to <b>${TARGET_NAME[eng]}</b>. Whisk will try to convert ${shs.length > 1 ? 'them' : 'it'}, but the results may not be optimal.
    ${conv.length ? `<br>Rebuilt for the target: ${names(conv)}.` : ''}${bake.length ? `<br>Can't be converted, baked into the texture (first frame only): ${names(bake)}.` : ''}
    <br>For an exact copy of the look, choose “Bake the materials”; to keep everything live, work in the shader language of your engine (Preferences › Shaders).</div>`; }
function exportFxNote(st) { const pieces = st.scope === 'piece' ? [ED.piece] : COL.pieces; const parts = pieces.flatMap(p => p.parts); const shs = [...new Set(parts.map(x => effectiveShader(x)).filter(Boolean))];
  const anim = pieces.some(p => (p.anims || []).some(a => a.tracks.some(t => t.keys.length))); if (!shs.length && !anim) return '';
  const conv = shs.filter(convertible).map(x => x.name), bake = shs.filter(x => !convertible(x)).map(x => x.name); const f = st.format; const gd = f === 'glb' && st.godot && st.scope === 'collection';
  const lines = []; if (shs.length) lines.push(gd ? 'Shader materials are written as .gdshader files and put back by the MeshLibrary script.' : f === 'obj' ? 'Shader materials are baked into the texture (their first frame).' :
    `${conv.length ? 'Shader presets (' + esc(conv.join(', ')) + ') keep their own material' + (f === 'blend' || f === 'fbx' ? ' and are rebuilt as Blender nodes' : f === 'unreal' ? ' and are rebuilt as Unreal nodes' : '') + '. ' : ''}${bake.length ? '<b>Baked</b> (first frame only - ' + (f === 'unreal' ? 'Unreal' : 'Blender / glTF') + ' can\'t run gdshader code): ' + esc(bake.join(', ')) + '.' : ''}`);
  if (anim) lines.push(gd ? 'Idle animations become vertex-shader animations (they keep playing in a GridMap).' : f === 'obj' || f === 'unreal' ? 'Idle animations are not exported in this format (parts in their rest pose).' : 'Idle animations are exported as glTF animation clips (Blender actions, Godot AnimationPlayer).');
  return `<div class="hint">${lines.join(' ')}</div>`; }
async function openExportAs() {
  const m = $('#bigModal'); const W = W_(); const bl = W ? await W.blenderInfo() : null; const st = xoInit({ scope: 'piece', format: 'glb', spread: true, separate: false, unlit: COL.export.unlit, godot: true, ...(COL.export.as || {}) });
  const draw = () => { const fmt = EXPORT_FORMATS.find(f => f.id === st.format); const coll = st.scope === 'collection';
    m.innerHTML = `<div class="mini wide"><b>Export As</b>
     <div class="row"><label class="chk"><input type="radio" name="xs" value="piece" ${!coll ? 'checked' : ''}> This piece “${esc(ED.piece.name)}”</label><label class="chk"><input type="radio" name="xs" value="collection" ${coll ? 'checked' : ''}> Whole collection (${COL.pieces.filter(p => p.parts.length).length} pieces)</label></div>
     <label class="num wide"><span>Format</span><select id="xaFmt">${EXPORT_FORMATS.map(f => `<option value="${f.id}" ${f.id === st.format ? 'selected' : ''} ${f.blender && !bl ? 'disabled' : ''}>${esc(f.label)}${f.blender && !bl ? ' (Blender not found)' : ''}</option>`).join('')}</select></label>
     ${fmt.blender ? `<div class="hint">Uses ${esc(bl ? bl.path : 'Blender')} in the background. ${st.format === 'blend' ? 'Textures are packed into the .blend with pixel-art (Closest) filtering.' : 'Textures are embedded in the .fbx.'}</div>` : ''}
     ${!W ? '<div class="hint">.fbx and .blend need the desktop app (Blender does the conversion).</div>' : ''}
     ${st.format === 'unreal' ? '<div class="hint">Writes the .glb, the textures and <b>whisk_unreal_import.py</b>: in Unreal 5 run it with Tools ▸ Execute Python Script. It imports everything with pixel-art settings and rebuilds your materials (shader presets become Unreal nodes). Idle animations stay in Whisk / Godot.</div>' : ''}
     ${exportFxNote(st)}
     <label class="chk"><input type="checkbox" id="xaUnlit" ${st.unlit ? 'checked' : ''}> Unshaded materials (keep the baked look)</label>
     ${exportBakeHTML(st)}
     ${coll ? `<label class="chk"><input type="checkbox" id="xaSpread" ${st.spread ? 'checked' : ''}> Spread the pieces on a grid (untick to keep them all at the origin, as a Godot MeshLibrary wants)</label>
       <label class="chk"><input type="checkbox" id="xaSep" ${st.separate ? 'checked' : ''}> Also one file per piece</label>
       ${st.format === 'glb' ? `<label class="chk"><input type="checkbox" id="xaGd" ${st.godot ? 'checked' : ''}> Add the Godot MeshLibrary script + README</label>` : ''}` : ''}
     ${exportWarnHTML(st, st.scope === 'piece' ? [ED.piece] : COL.pieces)}
     <div class="progress" id="xaProg"><i></i></div><div class="muted" id="xaStat"></div>
     <div class="row end"><button data-x>Cancel</button><button class="primary" id="xaGo">Export…</button></div></div>`;
    m.classList.add('open'); $('[data-x]', m).onclick = () => m.classList.remove('open');
    $$('[name=xs]', m).forEach(r => r.onchange = () => { st.scope = r.value; if (st.scope === 'collection' && st.format === 'glb') st.spread = false; draw(); });
    $('#xaFmt').onchange = (e) => { st.format = e.target.value; if (st.scope === 'collection') st.spread = st.format !== 'glb'; draw(); };
    const sync = () => { st.unlit = $('#xaUnlit').checked; if ($('#xaSpread')) st.spread = $('#xaSpread').checked; if ($('#xaSep')) st.separate = $('#xaSep').checked; if ($('#xaGd')) st.godot = $('#xaGd').checked; };
    $$('input[type=checkbox]', m).forEach(c => c.onchange = sync); wireExportBake(m, st, () => { sync(); draw(); }); if ($('#xaGd')) $('#xaGd').onchange = () => { sync(); draw(); };
    $('#xaGo').onclick = async () => { sync(); COL.export.as = { ...st }; scheduleSave(); const fmt = EXPORT_FORMATS.find(f => f.id === st.format);
      const base = safeName(st.scope === 'piece' ? ED.piece.name : COL.name) + '.' + fmt.ext; let target = null;
      if (W) { target = await W.savePath(base, [{ name: fmt.label, extensions: [fmt.ext] }], COL.export.asDir || (await store.getSettings()).exportDir); if (!target) return; COL.export.asDir = dirOf(target); }
      $('#xaGo').disabled = true; const p = $('#xaProg'); p.style.opacity = 1;
      XO.bake = xoFrom(st); try { const out = await exportAs(st, target, (f, nm) => { $('i', p).style.width = (f * 100).toFixed(0) + '%'; $('#xaStat').textContent = nm.endsWith('…') ? nm : 'baking ' + nm + '…'; });
        m.classList.remove('open'); toast('Exported ' + out); if (W && target) { const s = await store.getSettings(); s.exportDir = dirOf(target); await store.setSettings(s); } }
      catch (e) { console.error(e); toast(e.message, 'warn'); $('#xaGo').disabled = false; $('#xaStat').textContent = e.message; } finally { XO.bake = null; } }; };
  draw();
}
// drop files from Explorer onto the window
function wireFileDrop() {
  const isFiles = (e) => { const t = [...(e.dataTransfer?.types || [])]; return t.includes('Files') && !t.some(x => x.startsWith('text/whisk')); };
  window.addEventListener('dragover', (e) => { if (isFiles(e) && !e.target.closest?.('.dropzone')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; document.body.classList.add('dropping'); } });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  window.addEventListener('drop', async (e) => { document.body.classList.remove('dropping'); if (!isFiles(e) || e.target.closest?.('.dropzone')) return; e.preventDefault(); e.stopPropagation();
    const W = W_(); const list = [...e.dataTransfer.files];
    if (W) { const paths = list.map(f => W.pathForFile(f)).filter(Boolean); if (paths.length) return openPaths(paths); }
    const files = await Promise.all(list.map(f => new Promise(r => { const fr = new FileReader(); const t = /\.(json|uitheme)$/i.test(f.name); fr.onload = () => r({ name: f.name, ext: f.name.split('.').pop().toLowerCase(), text: t ? fr.result : null, dataURL: t ? null : fr.result }); t ? fr.readAsText(f) : fr.readAsDataURL(f); })));
    openAny(files); }, true);
}

// ---------------- Workspace: panel layout + preferences, named workspaces (like Blender / Adobe) ----------------
// A workspace = its settings (snap, grid, view, zoom…) + its `space` (what the middle does) + its `panels` (layout.js: docks, tab groups, floating panels).
// Built-in workspaces keep their panels in WS.layouts[name]; your own workspaces keep everything in WS.saved[name]. Every workspace has its own panels.
const WS_DEFAULT = { leftW: 290, rightW: 300, left: true, right: true, status: true, tab: 'library', zoom: 1, grid: true, snap: 0.25, cell: 2, view: 'iso', shading: 'textured', space: 'layout',
  snapOn: true, snapMove: true, snapRotate: true, snapScale: false, rotSnap: 15, scaleSnap: 0.1, scaleSnapMode: 'abs' };
const WS_BUILTIN = { Layout: {}, Modeling: { leftW: 250, rightW: 330, tab: 'prefabs', space: 'modeling' }, 'Texture Paint': { leftW: 330, tab: 'textures', space: 'paint' },
  'Texture Editor': { leftW: 330, right: false, tab: 'textures', space: 'texture' }, Shading: { leftW: 300, rightW: 300, tab: 'textures', space: 'shading' }, Animation: { leftW: 250, rightW: 300, tab: 'library', space: 'anim' }, 'Level Tester': { left: false, right: true, rightW: 340, space: 'level' }, 'Customize Theme': { right: true, rightW: 340, space: 'theme' }, Focus: { left: false, right: false, status: false } };
// every built-in workspace has its own default panels (copied when used: never edited in place)
for (const [n, w] of Object.entries(WS_BUILTIN)) w.panels = Layout.defaultLayout(n, w.space);
const WS_LEGACY = { Default: 'Layout', Texturing: 'Texture Paint' };
const WS_DESC = { Layout: 'Build pieces from parts and prefabs (Object Mode)', Modeling: 'Edit the vertices, edges and faces of a part (Edit Mode)', 'Texture Paint': 'Paint pixels directly on the model', 'Texture Editor': 'Create and edit seamless pixel textures', 'Customize Theme': 'Colours, fonts, wallpaper and roundness of the whole interface', Shading: 'Animated textures and shader materials (Godot .gdshader): presets, code, nodes, godotshaders.com', Animation: 'Idle animations of the piece (like Godot\'s AnimationPlayer)', 'Level Tester': 'Build a test level with your pieces on a grid, like a Godot GridMap (with autotile), and export it as .glb or a Godot scene', Focus: 'Only the 3D view: no side panels, no status bar' };
const SPACE_OF = (n) => (WS.saved[n] || WS_BUILTIN[n] || {}).space || 'layout';
// what a workspace switches on: layout = Object Mode, modeling = Edit Mode on the selected part, paint = Texture Paint, texture = the Texture Editor
function applySpace(space, opts = {}) {
  const tp = $('#themePanel'); if (tp && space !== 'theme') tp.style.display = 'none';
  const wasLevel = document.body.classList.contains('levelws'); document.body.classList.toggle('levelws', space === 'level');
  if (space === 'level') { ME.exit(); if (ED.paint) E.setPaintMode(false); setAnimActive(false); document.body.classList.remove('fxws', 'animws', 'themews', 'texws'); $('#fxWS').classList.remove('open'); E.resize(); LVL.enter(); syncModeSel(); renderTabs(); return; }
  if (wasLevel) { LVL.exit(); renderInspector(); }
  document.body.classList.toggle('texws', space === 'texture');
  const wasFx = document.body.classList.contains('fxws'), wasAnim = document.body.classList.contains('animws'); document.body.classList.toggle('fxws', space === 'shading'); document.body.classList.toggle('animws', space === 'anim');
  $('#fxWS').classList.toggle('open', space === 'shading'); if (wasAnim && space !== 'anim') setAnimActive(false); if (wasFx !== (space === 'shading') || wasAnim !== (space === 'anim')) E.resize();
  if (space === 'shading') { ME.exit(); if (ED.paint) E.setPaintMode(false); renderShading(); renderTextures(); syncModeSel(); renderTabs(); return; }
  if (space === 'anim') { ME.exit(); if (ED.paint) E.setPaintMode(false); setAnimActive(true); syncModeSel(); renderTabs(); return; } const wasTheme = document.body.classList.contains('themews'); document.body.classList.toggle('themews', space === 'theme');
  if (space === 'theme') { ME.exit(); E.setPaintMode(false); renderThemePanel(); syncModeSel(); renderTabs(); Layout.render(); return; } if (wasTheme) { renderInspector(); Layout.render(); }
  if (space === 'texture') { ME.exit(); E.setPaintMode(false); if (!opts.noEditor && !editorOpen()) openPixelEditor({ project: COL, onSaved: texSaved, onClose: () => useWorkspace(WS.prev && WS.prev !== 'Texture Editor' ? WS.prev : 'Layout') }); renderTextures(); }
  else if (space === 'paint') { ME.exit(); if (!ED.paint) E.setPaintMode(true); }
  else if (space === 'modeling') { E.setPaintMode(false); if (!ME.editing()) { const p = editTarget(); if (p) ME.enter(p); } }
  else { ME.exit(); if (ED.paint) E.setPaintMode(false); }
  syncModeSel(); renderTabs(); }
const customs = () => Object.keys(WS.saved).filter(n => !WS_BUILTIN[n]);
const isCustom = (n) => !!WS.saved[n] && !WS_BUILTIN[n];
/** the workspace tabs, in order (Ctrl+1…9): visible built-ins, then yours; Customize Theme is always the last tab */
const allWorkspaces = () => [...Object.keys(WS_BUILTIN).filter(n => n !== 'Focus' && n !== 'Customize Theme' && !WS.hidden.includes(n)), ...customs()];
function renderTabs() { const el = $('#wsTabs'); if (!el) return; if (!el.onwheel) el.onwheel = (e) => { if (el.scrollWidth > el.clientWidth) { e.preventDefault(); el.scrollLeft += e.deltaY || e.deltaX; } }; const names = allWorkspaces();
  el.innerHTML = names.map((n, i) => `<button data-ws="${esc(n)}" data-doc="${isCustom(n) ? 'own-workspaces' : 'workspaces'}" class="${n === WS.active ? 'on' : ''} ${isCustom(n) ? 'mine' : ''}" title="${esc(WS_DESC[n] || `Your workspace (works like ${Layout.SPACES[SPACE_OF(n)] || 'Layout'}). Right-click to rename, duplicate or delete; double-click to rename.`)}${i < 9 ? ` (Ctrl+${i + 1})` : ''}">${esc(n)}</button>`).join('')
    + `<button class="add wsadd" data-doc="own-workspaces" title="New workspace: your own layout of panels">${ic('plus', 13)}</button><button data-ws="Customize Theme" data-doc="theme" class="${WS.active === 'Customize Theme' ? 'on' : ''}" title="${esc(WS_DESC['Customize Theme'])}">Customize Theme</button>`;
  $$('[data-ws]', el).forEach(b => { const n = b.dataset.ws; b.onclick = () => useWorkspace(n);
    b.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); const mine = isCustom(n); if (n === 'Customize Theme') return;
      menu(e, [['Rename…', () => renameWorkspace(n), '', !mine, false, 'pencil'], ['Duplicate…', () => { useWorkspace(n); newWorkspace(true); }, '', false, false, 'copy'], ['Reset panels', () => resetPanels(n), '', false, false, 'rotate-ccw'], ['Delete', () => deleteWorkspace(n), '', !mine, false, 'trash-2'],
        ...(!mine ? [null, ['Hide this tab', () => { WS.hidden = [...new Set([...WS.hidden, n])]; if (!allWorkspaces().length) WS.hidden = []; renderTabs(); wsChanged(); if (WS.active === n) useWorkspace(allWorkspaces()[0]); }, '', false, false, 'eye-off']] : [])]); };
    b.ondblclick = () => { if (isCustom(n)) renameWorkspace(n); }; });
  $('.wsadd', el).onclick = () => newWorkspace(); }
const ACCENTS_ = ['#56a3c1', '#e8873a', '#4772b3', '#6aab5b', '#9b7fd4', '#d9668f', '#d8b54a', '#cfcfcf'];
const WS = { cur: { ...WS_DEFAULT }, active: 'Default', saved: {}, layouts: {}, hidden: [], lock: false, remember: true, t: null };
// ---- panels of each workspace
/** the panels of a workspace (a fresh copy): your stored layout, else migrated from an old workspace (leftW / left / right / tab), else the defaults */
function layoutFor(name) {
  const s = WS.saved[name];
  if (s?.panels) return Layout.fix(Layout.clone(s.panels));
  if (!s && WS.layouts[name]) return Layout.fix(Layout.clone(WS.layouts[name]));
  if (s) return Layout.fix(Layout.migrate(s, name));
  return Layout.fix(Layout.defaultLayout(name, SPACE_OF(name)));
}
const defaultsFor = (name) => Layout.fix(Layout.defaultLayout(name, SPACE_OF(name)));
function storePanels(name, l) { const c = Layout.clone(l); if (WS.saved[name]) WS.saved[name].panels = c; else WS.layouts[name] = c; }
/** keep the old keys (leftW, rightW, left, right, tab) in step with the panels, so older code and settings stay valid */
function syncPanelKeys(w = WS.cur) { const l = w.panels; if (!l) return; w.leftW = l.L.w; w.rightW = l.R.w; w.left = !l.hide.L; w.right = !l.hide.R; const g = l.L.groups[0]; if (g) w.tab = g.act; }
function panelsChanged(l) { if (WS.cur.panels !== l) return; syncPanelKeys(); storePanels(WS.active, l); wsChanged(); }
function resetPanels(name = WS.active) {
  if (WS.saved[name]) WS.saved[name].panels = defaultsFor(name); else delete WS.layouts[name];
  if (name === WS.active) { WS.cur.panels = layoutFor(name); Layout.applyLayout(WS.cur.panels, WS.cur.space); syncPanelKeys(); }
  wsChanged(); toast(`Panels of “${name}” reset`); }
const mixHex = (a, b, f) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - f) + parseInt(b.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
function applyWS(w, withView = false) {
  w = { ...WS_DEFAULT, ...w }; if (!w.panels) w.panels = layoutFor(WS.active);
  WS.cur = w; Layout.applyLayout(w.panels, w.space); syncPanelKeys(w);
  document.body.classList.toggle('noStatus', !w.status);
  E.setGridVisible(w.grid); E.setSnapOptions({ snapOn: w.snapOn, snapMove: w.snapMove, snapRotate: w.snapRotate, snapScale: w.snapScale, rotSnap: w.rotSnap, scaleSnap: w.scaleSnap, scaleSnapMode: w.scaleSnapMode || 'abs' }); syncSnapBtn(); $('#gridChk').checked = w.grid; E.setSnap(w.snap); $('#snapSel').value = String(w.snap);
  if (ED.grid.cell !== w.cell) { ED.grid.cell = w.cell; E.buildGrid(); } $('#cellSel').value = String(w.cell);
  if (window.whisk?.setZoom) window.whisk.setZoom(w.zoom);
  if (withView) { E.viewPreset(9); E.setOrtho(w.view === 'iso'); E.frameSelection(); }
  if (w.pick) { ED.pick = w.pick; const pb = $('#pickBtn'); if (pb) { pb.innerHTML = ic(ED.pick === 'group' ? 'boxes' : 'box', 15) + `<span>${ED.pick === 'group' ? 'Groups' : 'Parts'}</span>`; pb.classList.toggle('on', ED.pick === 'group'); } }
  if (w.wire && ED.wire !== w.wire) { ED.wire = w.wire; }   if (ED.shading !== w.shading) E.setShading(w.shading); $$('[data-shade]').forEach(b => b.classList.toggle('on', b.dataset.shade === w.shading));
  renderStats();
}
function wsChanged() { clearTimeout(WS.t); WS.t = setTimeout(wsPersist, 600); }
async function wsPersist() { WS.t = null; const s = await store.getSettings(); s.ws = { current: WS.remember ? WS.cur : (s.ws?.current || null), active: WS.active, saved: WS.saved, layouts: WS.layouts, hidden: WS.hidden, lock: WS.lock, remember: WS.remember }; SET.ws = s.ws; await store.setSettings(s); }
async function loadWS() { const s = await store.getSettings(); const w = s.ws || {}; WS.saved = w.saved && typeof w.saved === 'object' ? w.saved : {}; WS.active = WS_LEGACY[w.active] || w.active || 'Layout'; WS.remember = w.remember !== false;
  WS.layouts = w.layouts && typeof w.layouts === 'object' ? w.layouts : {}; WS.hidden = Array.isArray(w.hidden) ? w.hidden.filter(n => WS_BUILTIN[n]) : []; WS.lock = !!w.lock;
  // migration: workspaces saved before panels existed get a layout built from their old left / right / tab settings
  let migrated = false; for (const [n, sw] of Object.entries(WS.saved)) { if (!sw || typeof sw !== 'object') { delete WS.saved[n]; continue; } if (!sw.panels) { sw.panels = Layout.fix(Layout.migrate(sw, n)); migrated = true; } else sw.panels = Layout.fix(sw.panels); }
  if (!WS.saved[WS.active] && !WS_BUILTIN[WS.active]) WS.active = 'Layout'; const base = WS.saved[WS.active] || WS_BUILTIN[WS.active] || {};
  const cur = WS.remember && w.current ? { ...WS_DEFAULT, ...w.current } : { ...WS_DEFAULT, ...base };
  if (WS.remember && w.current) { cur.panels = w.current.panels ? Layout.fix(Layout.clone(w.current.panels)) : Layout.fix(Layout.migrate(w.current, WS.active)); if (!w.current.panels) migrated = true; storePanels(WS.active, cur.panels); }
  else cur.panels = layoutFor(WS.active);
  if (cur.space === 'modeling' || cur.space === 'paint') cur.space = 'layout';
  applyWS(cur, true); applySpace(cur.space); renderTabs(); if (migrated) wsChanged(); }
function useWorkspace(name, opts = {}) { name = WS_LEGACY[name] || name; const w = WS.saved[name] || WS_BUILTIN[name]; if (!w) return; if (WS.active !== name) WS.prev = WS.active; WS.active = name;
  const nw = { ...WS_DEFAULT, ...w, panels: layoutFor(name) }; applyWS(nw); applySpace(nw.space, opts); wsChanged(); }
/** T / N / Preferences: left and right docks. The status bar is a workspace setting. */
function togglePanel(which) { if (which === 'left') return Layout.toggleDock('L'); if (which === 'right') return Layout.toggleDock('R'); WS.cur[which] = !WS.cur[which]; applyWS(WS.cur); wsChanged(); }
/** bring a panel to the front (replaces the old left-panel tabs): activates its tab, or adds it to its usual dock; nothing if it does not work in this workspace */
function setTab(t) { return showPanel(t); }
function showPanel(t) { const ok = Layout.showPanel(t, true); if (!ok && Layout.PANELS[t]) toast(`${Layout.PANELS[t].title} is not available in ${WS.active} (only in ${Layout.spacesText(t)})`); return ok; }
function panelShown(id) { if (id === 'prefabs') renderPrefabs(); else if (id === 'textures') renderTextures(); else if (id === 'inspector') { if (!document.body.classList.contains('levelws')) renderInspector(); } }
function wsMenu(e) { const d = WS.active, mine = isCustom(d), list = allWorkspaces(); const lock = WS.lock;
  menu(e, [...list.map((n, i) => [n, () => useWorkspace(n), i < 9 ? 'Ctrl+' + (i + 1) : '', false, n === WS.active, isCustom(n) ? 'layout-dashboard' : 'app-window']),
    ['Focus (3D view only)', () => useWorkspace('Focus'), '', false, WS.active === 'Focus', 'scan'], ['Customize Theme…', () => useWorkspace('Customize Theme'), '', false, WS.active === 'Customize Theme', 'palette'], null,
    ['New workspace…', () => newWorkspace(), '', false, false, 'plus'],
    [`Duplicate “${d}”…`, () => newWorkspace(true), '', false, false, 'copy'],
    [`Rename “${d}”…`, () => renameWorkspace(d), '', !mine, false, 'pencil'],
    [`Delete “${d}”`, () => deleteWorkspace(d), '', !mine, false, 'trash-2'],
    [`Reset “${d}” panels`, () => resetPanels(d), '', false, false, 'rotate-ccw'],
    ...(mine ? [[`Update “${d}” with these settings`, () => { WS.saved[d] = { ...WS.cur, panels: Layout.clone(WS.cur.panels) }; wsChanged(); toast('Workspace “' + d + '” updated'); }, '', false, false, 'save']] : []), null,
    ['Export workspace…', exportWorkspace, '', false, false, 'download'], ['Import workspace…', importWorkspace, '', false, false, 'upload'],
    ['Show built-in workspaces…', builtinChooser, '', false, false, 'eye'], null,
    ['Preferences…', () => openPrefs(), 'Ctrl+,', false, false, 'sliders-vertical'], ['Plugins…', () => openPrefs('plugins'), '', false, false, 'boxes'], ['Take the tour', startTour, '', false, false, 'graduation-cap'],
    ['Reset to factory layout', async () => { if (!await confirmBox('Put the panels of every built-in workspace back as they came, and open Layout? Your own workspaces are kept.')) return; WS.layouts = {}; WS.hidden = []; WS.active = 'Layout'; applyWS({ ...WS_DEFAULT, panels: layoutFor('Layout') }, true); applySpace('layout'); renderTabs(); wsChanged(); }, '', false, false, 'rotate-ccw']]); }
const uniqueWsName = (n) => { n = String(n || 'My workspace').trim().slice(0, 40) || 'My workspace'; let out = n, i = 2; while (WS_BUILTIN[out] || WS.saved[out] || WS_LEGACY[out]) out = n + ' ' + i++; return out; };
const SPACE_CHOICES = Object.entries(Layout.SPACES);
async function newWorkspace(dup = false) {
  const d = WS.active, sp = SPACE_OF(d) === 'theme' ? 'layout' : SPACE_OF(d);
  const PCOPY = 'Copy my current panels', PDEF = 'Start from the defaults';
  const r = await ask(dup ? `Duplicate “${d}”` : 'New workspace', [{ label: 'Name', value: dup ? d + ' copy' : '' },
    ...(dup ? [] : [{ label: 'Works like', type: 'select', value: Layout.SPACES[sp], options: SPACE_CHOICES.map(([, l]) => l) }, { label: 'Panels', type: 'select', value: PCOPY, options: [PCOPY, PDEF] }])], 'Create');
  if (!r || !r[0].trim()) return;
  const name = uniqueWsName(r[0]); const space = dup ? sp : (SPACE_CHOICES.find(([, l]) => l === r[1])?.[0] || 'layout');
  const { panels, ...settings } = WS.cur;
  const lay = (dup || r[2] !== PDEF) ? Layout.clone(WS.cur.panels) : Layout.defaultLayout(name, space);
  WS.saved[name] = { ...settings, space, panels: Layout.fix(lay) }; useWorkspace(name); renderTabs(); wsChanged();
  toast(`Workspace “${name}” created: it is a tab now. Move panels by dragging their tabs; Window ▾ shows and hides them.`); }
async function renameWorkspace(n) {
  if (!isCustom(n)) return toast('Built-in workspaces keep their names: duplicate it to make your own', 'warn');
  const r = await ask('Rename workspace', [{ label: 'Name', value: n }], 'Rename'); if (!r || !r[0].trim() || r[0].trim() === n) return;
  const nn = uniqueWsName(r[0]); const entries = Object.entries(WS.saved).map(([k, v]) => [k === n ? nn : k, v]); WS.saved = Object.fromEntries(entries);
  if (WS.active === n) WS.active = nn; if (WS.prev === n) WS.prev = nn; renderTabs(); wsChanged(); }
async function deleteWorkspace(n) {
  if (!isCustom(n) || !(await confirmBox(`Delete the workspace “${n}”? Your collections and textures are not touched.`))) return;
  const sp = SPACE_OF(n); delete WS.saved[n]; if (WS.prev === n) WS.prev = null;
  if (WS.active === n) useWorkspace(Object.keys(WS_BUILTIN).find(b => (WS_BUILTIN[b].space || 'layout') === sp && !WS.hidden.includes(b)) || 'Layout');
  renderTabs(); wsChanged(); }
async function exportWorkspace() { const name = WS.active;
  const data = { whisk_workspace: 1, name, ws: { ...WS.cur, panels: Layout.clone(WS.cur.panels) } };
  const p = await store.saveFile(safeName(name) + '.wskws.json', JSON.stringify(data, null, 1), [{ name: 'Whisk workspace', extensions: ['json'] }]); if (p) toast('Saved ' + p); }
async function importWorkspace() { const f = await store.openFile(['json']); if (!f) return; let d, src;
  try { d = JSON.parse(f.text); if (d.whisk_workspace) src = d.ws; else if (d.format === 'whisk-workspace') src = d.workspace; if (!src || typeof src !== 'object') throw 0; } catch { return toast('Not a Whisk workspace file (.wskws.json)', 'warn'); }
  const keep = {}; for (const k of [...Object.keys(WS_DEFAULT), 'pick', 'wire', 'stats']) if (src[k] !== undefined && typeof src[k] !== 'object') keep[k] = src[k];
  if (!Layout.SPACES[keep.space] && keep.space !== 'theme') keep.space = 'layout';
  const n = uniqueWsName(d.name || 'Imported'); WS.saved[n] = { ...WS_DEFAULT, ...keep, panels: src.panels ? Layout.fix(Layout.clone(src.panels)) : Layout.fix(Layout.migrate(src, n)) };
  useWorkspace(n); renderTabs(); wsChanged(); toast(`Workspace “${n}” imported`); }
function builtinChooser() { const m = $('#askModal'), list = Object.keys(WS_BUILTIN).filter(n => n !== 'Focus' && n !== 'Customize Theme');
  m.innerHTML = `<div class="mini"><b>Built-in workspaces</b><div class="muted">Untick the ones you never use to hide their tabs (they come back here any time). Customize Theme always stays.</div>${list.map(n => `<label class="chk"><input type="checkbox" data-w="${esc(n)}" ${WS.hidden.includes(n) ? '' : 'checked'}> ${esc(n)} <span class="muted">· ${esc(WS_DESC[n] || '')}</span></label>`).join('')}<div class="row end"><button class="primary" data-ok>Done</button></div></div>`;
  m.classList.add('open');
  $('[data-ok]', m).onclick = () => { let h = $$('[data-w]', m).filter(c => !c.checked).map(c => c.dataset.w); m.classList.remove('open'); m.innerHTML = ''; if (h.length === list.length && !customs().length) h = h.slice(0, -1);
    WS.hidden = h; renderTabs(); wsChanged(); if (h.includes(WS.active)) useWorkspace(allWorkspaces()[0] || 'Layout'); }; }
async function saveWorkspaceAs() { return newWorkspace(); }
function viewMenu(e) { const sh = ED.shading;
  menu(e, [['Textured', () => setShading('textured'), 'Z', false, sh === 'textured', 'image'], ['Solid', () => setShading('solid'), 'Z', false, sh === 'solid', 'circle'], ['Wireframe', () => setShading('wire'), 'Shift+Z', false, sh === 'wire', 'grid-3x3'], ['Mask (where effects work)', () => setShading('mask'), '', false, sh === 'mask', 'sparkles'], null,
    [E.isOrtho() ? 'Perspective' : 'Orthographic', () => E.setOrtho(!E.isOrtho()), '5', false, false, 'eye'], ['2.5D iso view', () => { if (!E.isOrtho()) E.setOrtho(true); E.viewPreset(9); }, '9', false, false, 'box'],
    ['Front view', () => E.viewPreset('1'), '1', false, false, 'view-front'], ['Right view', () => E.viewPreset('3'), '3', false, false, 'view-right'], ['Top view', () => E.viewPreset('7'), '7', false, false, 'view-top'], ['Frame selection', () => E.frameSelection(), 'F', false, false, 'scan'], null,
    ['Grid', () => { const c = $('#gridChk'); c.checked = !c.checked; c.onchange({ target: c }); }, '', false, WS.cur.grid, 'layout-grid'], ['Statistics', () => $('#statsBtn').click(), '', false, !!WS.cur.stats, 'chart-bar'], ['X-ray (Edit Mode)', toggleXray, 'Alt+Z', !ME.editing(), !!ME.EM.xray, 'scan-eye'], null,
    ['Status bar', () => togglePanel('status'), '', false, WS.cur.status, 'panel-bottom']]); }
function openPrefs(tab = 'interface') { const focusLang = tab === 'shaders'; if (focusLang) tab = 'interface';
  const m = $('#bigModal'); const w = WS.cur; const W = window.whisk;
  // the suite's shared Preferences frame, Add-ons (built in) and Plug-ins (installed) panes: packages/suite-core/ui
  const TABS = [{ id: 'interface', label: 'Interface' }, K.languageTab(), { id: 'addons', label: 'Add-ons' }, { id: 'plugins', label: 'Plug-ins' }];
  if (tab === 'language') { K.prefs(m, { tabs: TABS, tab, onTab: (t) => openPrefs(t), body: K.languagePane({ rerender: () => openPrefs('language') }) }); return; }
  if (tab === 'plugins') { K.prefs(m, { tabs: TABS, tab, onTab: (t) => openPrefs(t), body: K.pluginsPane({ canInstall: !!W?.pluginsList,
      list: async () => (W?.pluginsList ? W.pluginsList() : []), setEnabled: (id, on) => W.pluginEnable(id, on), remove: (id) => W.pluginRemove(id),
      rerender: () => openPrefs('plugins'), onReload: async () => { await saveNow(); location.reload(); },
      folderNote: 'Plug-ins add shapes, prefabs, textures, menu commands, panels and export formats. A plug-in is a <b>.zip</b> or a folder with a <code>plugin.json</code>, or a single <b>.js</b> file; there is a complete example (hello-whisk) in the plugin-examples folder. Changes apply after reloading Whisk.' }) }); return; }
  if (tab === 'addons') { K.prefs(m, { tabs: TABS, tab, onTab: (t) => openPrefs(t), body: K.addonsPane({ addons: [
      { id: 'refs', name: 'Reference images', icon: 'monitor', on: !!SET.refImages, summary: 'Front and side drawings placed in the 3D view as a modeling guide, like Blender\'s reference images (right-click › Add reference image).',
        toggle: (on) => { setSetting('refImages', on); E.setRefsEnabled(on); renderInspector(); toast(on ? 'Reference images on: right-click in the 3D view › Add reference image' : 'Reference images hidden'); } },
      ...KITS.map(k => ({ id: k.setting, name: k.name, icon: k.icon, on: !!SET[k.setting], summary: k.summary,
        toggle: async (on) => { await setKit(k.id, on); setSetting(k.setting, on); styleF = on ? k.id : 'all'; renderPrefabs(); renderTextures(); toast(on ? k.name + ' on: see the Prefabs and Textures tabs' : k.name + ' off: projects that use it keep their look'); } }))] }) }); return; }
  const draw = () => { K.prefs(m, { tabs: TABS, tab: 'interface', onTab: (t) => openPrefs(t), footer: '<button id="pfSave">New workspace…</button>', body: `<div class="prefs">
    <span>Interface scale</span><select id="pfZoom" ${window.whisk?.setZoom ? '' : 'disabled'}>${[0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6].map(z => `<option value="${z}" ${z === +w.zoom ? 'selected' : ''}>${Math.round(z * 100)} %</option>`).join('')}</select>
    <span>Colours &amp; fonts</span><div><button id="pfTheme">Customize Theme…</button></div>
    <span>Autosave</span><div><select id="pfAuto">${[[0, 'off'], [1, 'every minute'], [2, 'every 2 minutes'], [5, 'every 5 minutes'], [10, 'every 10 minutes']].map(([v, n]) => `<option value="${v}" ${v === (SET.autosaveMin ?? 1) ? 'selected' : ''}>${n}</option>`).join('')}</select> <span class="muted">recovery copy of unsaved work (start screen › Recover last session)</span></div>
    <span>Shaders &amp; materials</span><div><select id="pfLang">${[['godot', 'Godot (.gdshader) - default'], ['blender', 'Blender (shader nodes, PBR)'], ['unreal', 'Unreal Engine (material nodes)']].map(([v, n]) => `<option value="${v}" ${v === (SET.shaderLang || 'godot') ? 'selected' : ''}>${n}</option>`).join('')}</select> <span class="muted">the engine you make materials for: the Shading workspace uses its node names and export window warns when a material has to be converted</span></div>
    <span>At startup</span><div><label class="chk"><input type="checkbox" id="pfSplash" ${SET.showSplash !== false ? 'checked' : ''}> Show the start screen</label> <select id="pfStart"><option value="new" ${SET.startup !== 'last' ? 'selected' : ''}>New project (default cube)</option><option value="last" ${SET.startup === 'last' ? 'selected' : ''}>Reopen the last project</option></select></div>
    <span>Start view</span><select id="pfView"><option value="iso" ${w.view === 'iso' ? 'selected' : ''}>2.5D iso (orthographic)</option><option value="persp" ${w.view !== 'iso' ? 'selected' : ''}>Perspective</option></select>
    <span>Panels</span><div><label class="chk"><input type="checkbox" id="pfL" ${Layout.dockShown('L') ? 'checked' : ''}> Left dock (T)</label> <label class="chk"><input type="checkbox" id="pfR" ${Layout.dockShown('R') ? 'checked' : ''}> Right dock (N)</label> <label class="chk"><input type="checkbox" id="pfB" ${Layout.dockShown('B') ? 'checked' : ''}> Bottom dock</label> <label class="chk"><input type="checkbox" id="pfS" ${w.status ? 'checked' : ''}> Status bar</label> <button id="pfWin" title="Window ▾: which panels this workspace shows">Panels…</button></div>
    <span>On start</span><label class="chk"><input type="checkbox" id="pfRem" ${WS.remember ? 'checked' : ''}> Reopen with the layout I had when I closed Whisk</label>
    <span data-doc="desktop">Desktop</span><div class="row wrap" style="margin:0" data-doc="desktop"><button id="pfDesk" ${W?.desktopShortcut ? '' : 'disabled'} title="Put a Whisk shortcut on the desktop (or recreate it): the safe way to start Whisk from there. Don't copy Whisk.exe itself - it needs the files next to it.">${ic('app-window', 14)}Desktop shortcut</button><button id="pfAssoc" ${W?.registerFileTypes ? '' : 'disabled'} title="Double-clicking .wsk projects and .uitheme theme files in Explorer opens them in Whisk (for your Windows user only, no admin rights)">Open .wsk files with Whisk</button><button id="pfData" ${W?.openDataDir ? '' : 'disabled'} title="Open the folder where Whisk keeps your collections, textures, prefabs, settings and plugins">${ic('folder-open', 14)}Open data folder</button></div></div>
    <div class="hint">Panels: drag a panel's tab to move it (another dock, another group, or out to float); drag the edges of the docks to resize them. Snap, cell and grid from the top bar are saved in the workspace too. Workspace ▾ › New workspace… keeps this whole setup as your own tab.</div>
` });
    const upd = (k, v) => { w[k] = v; applyWS(w); wsChanged(); draw(); };
    $('[data-x]', m).onclick = () => m.classList.remove('open'); $('#pfSave').onclick = () => { m.classList.remove('open'); newWorkspace(); };
    $('#pfZoom').onchange = (e) => upd('zoom', +e.target.value); $('#pfTheme').onclick = () => { m.classList.remove('open'); useWorkspace('Customize Theme'); };
    $('#pfLang').onchange = async (e) => { await setSetting('shaderLang', e.target.value); FX.lang = e.target.value; renderShading(); toast('Shaders: ' + e.target.selectedOptions[0].textContent); };
    if (focusLang) setTimeout(() => { const l = $('#pfLang'); l.focus(); l.closest('div').classList.add('flash'); }, 60);
    $('#pfAuto').onchange = async (e) => { await setSetting('autosaveMin', +e.target.value); startAutosave(); };
    $('#pfSplash').onchange = (e) => setSetting('showSplash', e.target.checked); $('#pfStart').onchange = (e) => setSetting('startup', e.target.value);
    $('#pfView').onchange = (e) => upd('view', e.target.value);
    const dockBox = (id, k) => { $(id).onchange = (e) => { if (e.target.checked && !Layout.dockHasPanels(k)) { e.target.checked = false; return toast(k === 'B' ? 'The bottom dock is empty: drag a panel tab there first' : 'That dock has no panels: use Window ▾ to add some', 'warn'); } Layout.setDockHidden(k, !e.target.checked); draw(); }; };
    dockBox('#pfL', 'L'); dockBox('#pfR', 'R'); dockBox('#pfB', 'B'); $('#pfS').onchange = (e) => upd('status', e.target.checked);
    $('#pfWin').onclick = (e) => { e.stopPropagation(); Layout.windowMenu(e); };
    $('#pfRem').onchange = (e) => { WS.remember = e.target.checked; wsChanged(); };
    $('#pfDesk').onclick = async () => { const r = await W.desktopShortcut({ make: true }); toast(r.ok ? 'Whisk shortcut added to the desktop' : 'Could not add the shortcut: ' + r.why, r.ok ? '' : 'warn'); };
    $('#pfAssoc').onclick = async () => { const r = await W.registerFileTypes(); toast(r.ok ? '.wsk projects and .uitheme themes now open with Whisk' : 'Could not set it: ' + r.why, r.ok ? '' : 'warn'); };
    $('#pfData').onclick = () => W.openDataDir(); };
  draw();
}

// ---------------- Manual (docs/index.html inside the app) + hover tooltips with "Open in docs" ----------------
function openDocs(section = '') { const m = $('#docsModal');
  m.innerHTML = `<div class="docwin k-docwin"><div class="pe-head k-dochead"><b>Whisk manual</b><span class="muted">Help ▸ ${esc(section || 'contents')}</span><span class="k-grow"></span>${window.whisk?.openManual ? '<button id="dPdf" title="Open the PDF version of the manual">Open PDF</button>' : ''}<button class="ghost" data-x>✕ Close</button></div><iframe src="docs/index.html${section ? '#' + encodeURIComponent(section) : ''}"></iframe></div>`;
  m.classList.add('open'); const close = () => { m.classList.remove('open'); m.innerHTML = ''; }; $('[data-x]', m).onclick = close; m.onclick = (e) => { if (e.target === m) close(); };
  $('#dPdf') && ($('#dPdf').onclick = () => window.whisk.openManual()); }
function wireTips() {
  const tip = $('#tip'); let timer = null, cur = null, hideT = null;
  const hide = () => { tip.style.display = 'none'; cur = null; };
  const show = (el) => { const text = el.dataset.tip; if (!text || !document.contains(el)) return; const doc = el.dataset.doc || el.closest('[data-doc]')?.dataset.doc;
    tip.innerHTML = esc(text).replace(/\(([^)]*(Ctrl|Shift|Alt|F\d|[A-Z]\b)[^)]*)\)/g, '<span class="k">($1)</span>') + (doc ? `<br><a data-open="${esc(doc)}">Open in docs ›</a>` : '');
    tip.style.display = 'block'; const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect(); let x = Math.min(innerWidth - t.width - 6, Math.max(6, r.left)), y = r.bottom + 6; if (y + t.height > innerHeight - 4) y = r.top - t.height - 6;
    tip.style.left = x + 'px'; tip.style.top = y + 'px'; };
  document.addEventListener('mouseover', (e) => { if (tip.contains(e.target)) { clearTimeout(hideT); return; } const el = e.target.closest('[title],[data-tip]');
    if (el && el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
    if (el === cur) { clearTimeout(hideT); return; } clearTimeout(timer); clearTimeout(hideT);
    if (!el || !el.dataset.tip) { hideT = setTimeout(hide, 300); return; } cur = el; if (tip.style.display === 'block') show(el); else timer = setTimeout(() => cur === el && show(el), 650); });
  tip.addEventListener('click', (e) => { const a = e.target.closest('[data-open]'); if (a) { hide(); openDocs(a.dataset.open); } });
  for (const ev of ['mousedown', 'wheel', 'keydown']) document.addEventListener(ev, (e) => { if (!tip.contains(e.target)) { clearTimeout(timer); hide(); } }, true);
}
// ---------------- plugins ----------------
const APP_VERSION = '1.0.0-beta.12'; const VERSION_LABEL = '1.0.0-beta.12';
function pluginAPI(p) { const tag = (x) => x;
  return { version: APP_VERSION, plugin: { id: p.id, name: p.name }, THREE, toast, ask, confirm: confirmBox,
    addMenuItem: (label, run, shortcut = '') => { PLUGINS.menu.push([label, run, shortcut]); renderPluginMenu(); },
    addPrefab: (pf) => { const id = pf.id || (p.id + '_' + safeName(pf.name || 'prefab')); const cat = pf.cat || 'Plugins'; if (!PREFAB_CATS.includes(cat)) PREFAB_CATS.splice(PREFAB_CATS.length - 1, 0, cat);
      const prev = PLUGIN_PREFABS.findIndex(x => x.id === id); const rec = { ...pf, id, cat, parts: pf.parts.map(d => ({ rot: [0, 0, 0], pos: [0, 0, 0], cap: null, tags: [], name: d.shape, ...d, p: { ...(SHAPES[d.shape]?.params || {}), ...(d.p || {}) }, mat: { h: 0, s: 0, v: 0, map: 'auto', tex: 'stone_l', ...(d.mat || {}) } })) };
      if (prev >= 0) PLUGIN_PREFABS[prev] = rec; else PLUGIN_PREFABS.push(rec); return id; },
    addShape: ({ id, label, params = {}, build }) => { SHAPES[id] = { label: label || id, params }; CUSTOM_SHAPES[id] = build; return id; },
    addTexture: ({ id, name, category = 'Misc', tile = 2, mode = 'tile', canvas, glowCanvas = null }) => { const tid = id || (p.id + '_' + safeName(name || 'tex')); registerTexture({ id: tid, name: name || tid, category, tile, mode, builtin: true, scope: 'builtin', plugin: p.id }, canvas, glowCanvas); return tid; },
    genTiles, addExporter: ({ id, label, ext, run }) => { EXPORT_FORMATS.push({ id, label: label + ' (plugin)', ext, run }); },
    addPanel: ({ title, render }) => { PLUGINS.panels.push({ title, render }); renderPluginPanels(); },
    on: (ev, fn) => E.on(ev, fn), get collection() { return COL; }, get piece() { return ED.piece; }, selectedParts: () => E.selectedParts(),
    addPart: (shape, o = {}) => { const part = E.addPart(shape, o.pos || [0, 0, 0]); Object.assign(part.p, o.params || {}); if (o.rot) part.rot = o.rot; if (o.texture) part.mat.tex = o.texture; if (o.top_texture) part.cap = o.top_texture; if (o.name) part.name = o.name; E.rebuildPart(part); E.emit('changed'); return part; },
    updatePart: (part) => { E.rebuildPart(part); E.emit('changed'); }, pushUndo: () => E.pushUndo(), refresh: () => { E.rebuildAll(); renderInspector(); renderLibrary(); },
    textures: TEX, prefabs: () => allPrefabs(), bake: (piece = ED.piece) => bakePiece(piece, { ...COL.bake, ...(piece.bake || {}) }), exportAs, saveFile: (name, data) => store.saveFile(name, data) }; }
function renderPluginMenu() { const w = $('#pluginMenuWrap'); if (!w) return; if (!PLUGINS.menu.length) { w.innerHTML = ''; return; }
  w.innerHTML = '<button id="plugBtn" data-doc="plugins" title="Commands added by your plugins">Plugins ▾</button>';
  $('#plugBtn').onclick = (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); menu({ clientX: r.left, clientY: r.bottom + 2 }, [...PLUGINS.menu.map(([l, f, k]) => [l, () => { try { f(); } catch (err) { toast(err.message, 'warn'); } }, k]), null, ['Manage plugins…', () => openPrefs('plugins')]]); }; }
// ---------------- autosave (session recovery) + "save changes?" when closing ----------------
let lastSnap = 0, snapT = null;
async function writeRecovery() { if (!COL) return; lastSnap = Date.now(); const { _fresh, ...col } = COL;
  await store.saveRecovery({ time: new Date().toISOString(), name: COL.name, wskPath: COL.wskPath || null, piece: ED.piece?.id, dirty: DIRTY, collection: col }); }
function startAutosave() { clearInterval(snapT); const min = SET.autosaveMin ?? 1; if (!min) return; snapT = setInterval(() => { if (DIRTY && Date.now() - lastSnap > min * 60000 - 500) writeRecovery().catch(console.error); }, 15000); }
async function recoverSession() { if (DIRTY && !await confirmLeave(true)) return; const r = await store.loadRecovery(); if (!r || !r.collection) return toast('No session to recover', 'warn');
  const col = r.collection; col.wskPath = r.wskPath || undefined; await saveNow(); await store.saveCollection(col); await useCollection(col); const pc = col.pieces.find(x => x.id === r.piece); if (pc) { E.loadPiece(pc); renderLibrary(); }
  setDirty(true); toast(`Recovered “${col.name}” from ${new Date(r.time).toLocaleString()} - press Ctrl+S to save it`); }
function closeDialog(verb = 'closing') { return new Promise((res) => { const m = $('#askModal'); const nm = COL.wskPath ? baseOf(COL.wskPath) : COL.name;
  m.innerHTML = `<div class="mini"><b>Save changes to “${esc(nm)}” before ${verb}?</b><div class="muted">If you don't save, your changes are lost. A recovery copy is kept anyway: start screen › Recover last session.</div>
    <div class="row end"><button data-r="cancel">Cancel</button><button data-r="discard">Don't save</button><button class="primary" data-r="save">Save</button></div></div>`;
  m.classList.add('open'); const done = (v) => { m.classList.remove('open'); m.innerHTML = ''; res(v); }; $$('[data-r]', m).forEach(b => b.onclick = () => done(b.dataset.r));
  m.onkeydown = (e) => { if (e.key === 'Escape') done('cancel'); if (e.key === 'Enter') done('save'); }; setTimeout(() => $('[data-r=save]', m).focus(), 30); }); }
let closing = false;
// ---------------- Level Tester export ----------------
async function exportLevel(kind) { const L = LVL.level(); if (!Object.keys(L.cells).length) return toast('Paint some cells first', 'warn'); const cell = LVL.cellSize(); await saveNow();
  try { if (LVL.isLit()) XO.bake = { lit: true }; if (kind === 'glb') { toast('Baking the pieces of the level…'); const r = await exportLevelGLB(COL, L, cell); const p = await store.saveFile(safeName(L.name) + '.glb', r.glb, [{ name: 'glTF binary', extensions: ['glb'] }]); if (p) toast(`Exported ${r.count} cells (${r.pieces} pieces) to ${p}`); return; }
    const { skipped } = LVL.gridMapCells(L); if (skipped) toast(skipped + ' cells use pieces that are no longer in the collection and are left out', 'warn');
    toast('Baking the MeshLibrary pieces…'); const x = COL.export; const r = await exportLibraryGLB(COL, x, () => {}); const n = safeName(COL.name);
    const readme = `WHISK LEVEL - ${L.name}\n\n1. Copy this whole folder into your Godot 4 project as res://whisk/\n2. Open make_meshlibrary.gd and run it (File > Run, Ctrl+Shift+X): it creates res://whisk/${n}.meshlib\n3. Open ${safeName(L.name)}.tscn: the GridMap is already filled in (cell size ${cell.join(' x ')} m, centred X/Z).\n\nThe GridMap item ids follow the order of the pieces in the collection, so re-export the level after adding, removing or reordering pieces.\n\n` + exportReadme(COL.name, r.surfaces);
    const files = [{ name: safeName(L.name) + '.tscn', data: LVL.levelTscn(L, n) }, { name: n + '.glb', data: r.glb }, { name: 'make_meshlibrary.gd', data: godotScript(COL.name, x.collision, r.surfaces) }, { name: 'README.txt', data: readme }, ...r.files];
    const dir = await store.saveFiles(n + '_level', files); if (dir) toast(`Exported ${safeName(L.name)}.tscn + the MeshLibrary to ${dir}`); }
  catch (e) { console.error(e); toast(e.message, 'warn'); } finally { XO.bake = null; } }
// before switching to another project / collection: Save / Don't save / Cancel (true = go on)
async function confirmLeave(noRecovery = false) { if (!COL || !DIRTY || (COL._fresh && !COL.pieces.some(p => p.parts.length))) return true;
  const r = await closeDialog('opening another project'); if (r === 'cancel') return false;
  if (r === 'save') { await saveDoc(); return !DIRTY; }
  if (!noRecovery) await writeRecovery().catch(console.error); setDirty(false); return true; }
async function onCloseRequest() { if (closing) return; closing = true; try { await flushTheme(); if (WS.t) { clearTimeout(WS.t); await wsPersist(); } } catch (e) { }
  try { if (DIRTY && !(COL._fresh && !COL.pieces.some(p => p.parts.length))) { const r = await closeDialog(); if (r === 'cancel') { closing = false; return; }
      if (r === 'save') { await saveDoc(); if (DIRTY) { closing = false; return; } }
      if (r === 'discard') await writeRecovery(); }
    else await store.clearRecovery();
    await saveNow(); } catch (e) { console.error(e); }
  window.whisk.closeNow(); }
// ---------------- settings helper ----------------
let SET = {}; async function setSetting(k, v) { const s = await store.getSettings(); s[k] = v; SET = s; await store.setSettings(s); }
// ---------------- start screen (like Blender / After Effects) ----------------
async function openSplash() { const m = $('#splash'); const s = await store.getSettings(); SET = s; const W = W_(); const rec = await store.loadRecovery().catch(() => null);
  const recentFiles = W ? (s.recent || []).slice(0, 8) : []; const lib = await store.listCollections(); const rc = (s.recentCols || []).filter(n => lib.includes(n)); const recentCols = [...rc, ...lib.filter(n => !rc.includes(n))].slice(0, 8);
  const thumbs = {}; for (const k of Object.keys(TEMPLATES)) { const c = await templateCollection(k, 't'); thumbs[k] = c.pieces[0].parts.length ? E.thumbnail(c.pieces[0].parts, 'tpl:' + k, 92) : ''; }
  m.innerHTML = `<div class="splash"><div class="l"><div class="brand"><img src="assets/icon.svg" alt=""><div><b>Whisk</b><br><span>version ${VERSION_LABEL}<br>low-poly pixel-art kits for Godot, Unreal Engine and Blender</span></div></div>
    <div class="sect">New project</div><div class="tpl">${Object.entries(TEMPLATES).map(([k, n]) => `<button data-tpl="${k}" title="Start a new project from: ${esc(n)}">${thumbs[k] ? `<img src="${thumbs[k]}" alt="">` : '<img alt="" style="visibility:hidden">'}<b>${esc(n)}</b><i>${{ cube: '2 m cube, ready to edit', ottoman: '4×4 m floor built from prefabs', empty: 'nothing in it' }[k]}</i></button>`).join('')}</div>
    <div class="row"><button id="spOpen" title="Open a .wsk project or a model (Ctrl+O)">Open…</button><button id="spTour" title="A one-minute guided tour of the interface">Take the tour</button><button id="spDocs">Manual</button></div>
    <div class="dropzone" id="spDrop" title="A bundle is a kit saved as .wsk or .json (for example a kit a friend sent you). It is copied into your Whisk library."><b>Import a bundle</b><span>drop a kit (.wsk / .json) here, or click to browse</span></div>
    <label class="chk" style="margin-top:12px"><input type="checkbox" id="spShow" ${s.showSplash !== false ? 'checked' : ''}> Show this window at startup</label></div>
    <div class="r">${rec && rec.collection ? `<button class="primary" id="spRec" title="Reopen the work from the last session, including changes that were never saved" style="text-align:left;margin-bottom:6px">⟲ Recover last session<br><span style="font-size:11px;opacity:.85">${esc(rec.wskPath ? baseOf(rec.wskPath) : rec.name)} · ${esc(new Date(rec.time).toLocaleString())}${rec.dirty ? ' · unsaved changes' : ''}</span></button>` : ''}<div class="sect" style="margin-top:0">Recent files</div><div class="recent">${recentFiles.map(p => `<button data-rf="${esc(p)}" title="${esc(p)}"><b>${esc(baseOf(p))}</b><span>${esc(dirOf(p))}</span></button>`).join('') || '<div class="muted">Projects you save appear here.</div>'}</div>
    <div class="sect">In the Whisk library</div><div class="recent">${recentCols.map(n => `<button data-rc="${esc(n)}"><b>${esc(n)}</b><span>auto-saved collection</span></button>`).join('') || '<div class="muted">-</div>'}</div>
    <div class="row end" style="margin-top:auto"><button class="primary" data-x title="Keep working on the new default cube (Esc)">Close</button></div></div></div>`;
  m.classList.add('open'); const close = () => { m.classList.remove('open'); m.innerHTML = ''; maybeTour(); };
  $('[data-x]', m).onclick = close; m.onclick = (e) => { if (e.target === m) close(); }; m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $$('[data-tpl]', m).forEach(b => b.onclick = async () => { close(); if (await newProject(b.dataset.tpl) !== false) toast('New project: ' + TEMPLATES[b.dataset.tpl]); });
  $$('[data-rf]', m).forEach(b => b.onclick = async () => { close(); await openPaths([b.dataset.rf]); });
  $$('[data-rc]', m).forEach(b => b.onclick = async () => { close(); if (!await confirmLeave()) return; await saveNow(); await openCollection(b.dataset.rc); });
  $('#spOpen').onclick = async () => { close(); await openDialog(); }; $('#spRec') && ($('#spRec').onclick = async () => { close(); await recoverSession(); }); const dz = $('#spDrop', m); dz.onclick = async () => { close(); await importCollection(false); };
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = async (e) => { e.preventDefault(); dz.classList.remove('over'); const f = e.dataTransfer.files[0]; if (!f) return; let file; const W = W_(); const pth = W && W.pathForFile(f);
    if (pth) file = await W.loadPath(pth); else file = await new Promise(r => { const fr = new FileReader(); const t = /\.json$/i.test(f.name); fr.onload = () => r({ name: f.name, text: t ? fr.result : null, dataURL: t ? null : fr.result }); t ? fr.readAsText(f) : fr.readAsDataURL(f); });
    close(); await importCollection(false, file); };
  $('#spTour').onclick = () => { m.classList.remove('open'); m.innerHTML = ''; startTour(); }; $('#spDocs').onclick = () => { close(); openDocs(); };
  $('#spShow').onchange = (e) => setSetting('showSplash', e.target.checked); setTimeout(() => $('[data-tpl=cube]', m)?.focus(), 50); }
// ---------------- guided tour (first start) ----------------
const TOUR = [
  { t: 'Welcome to Whisk 👋', x: 'A one-minute tour of the interface. Press OK to continue, or Skip - you can start it again from Workspace ▾ › Take the tour.' },
  { s: '#viewport', t: 'The 3D view', x: 'Left-drag orbits, right-drag pans, the wheel zooms. Press 9 for the 2.5D iso view and F to frame the selection. Click a part to select it.' },
  { s: '#vbar', t: 'Viewport header', x: 'Pick Object Mode or Edit Mode (Tab), the transform gizmo, the view, snapping and shading (Textured / Solid / Wire, Z). G, R, S move, rotate and scale like in Blender: press X, Y or Z to lock an axis.' },
  { panel: 'prefabs', s: 'aside.left', t: 'Prefabs', x: 'Windows, doors, trims, bodies and props. Drag one onto a wall: it snaps flat onto the face.' },
  { panel: 'textures', s: 'aside.left', t: 'Textures', x: 'Drag a texture onto a part in the 3D view - the part lights up orange - and release. Shift = whole group, Alt = top faces only.' },
  { panel: 'inspector', s: 'aside.right', t: 'Inspector', x: 'Exact sizes, position and rotation, texture size, colour sliders and the detail (poly count) of round shapes. In Edit Mode it shows the modeling tools.' },
  { s: '#viewport', t: 'Right-click menu', x: 'Right-click on an empty spot to add a shape (cube, sphere, round cube, cylinder…) or a prefab right there. Right-click a part for its commands.' },
  { tabs: true, s: 'aside.left', t: 'Panels you can move', x: 'Every panel has a tab. Drag a tab onto another panel to join its group, onto the top or bottom edge of a panel to split the dock, to the bottom of the window for the bottom dock, or out over the 3D view to make it float. Right-click a tab (or ⋯) to move, float or close it.' },
  { s: '#windowBtn', t: 'Window menu', x: 'Window ▾ lists every panel: tick one to show it, untick to hide it. Panels that do not work in this workspace are greyed out. T and N hide or show the left and right docks; Lock panels stops accidental dragging.' },
  { s: '#wsTabs', t: 'Workspaces', x: 'Layout to build, Modeling to edit vertices and faces, Texture Paint and Texture Editor for textures, Shading for animated textures and shaders, Animation for idle animations, Level Tester, Customize Theme to style Whisk. Ctrl+1…9 switch tabs. Each workspace remembers its own panels.' },
  { s: '#wsBtn', t: 'Your own workspaces', x: 'Workspace ▾ (or ＋ next to the tabs) › New workspace… keeps your panels as a tab of your own; duplicate, rename, delete, reset, export or import workspaces from the same menu. Right-click a tab for the same commands.' },
  { s: '#exportBtn', t: 'Export', x: 'Ctrl+E quick-exports the piece as .glb for Godot. Export As (Ctrl+Shift+E) writes .gltf, .obj, .fbx or .blend, or the whole collection.' },
  { s: '#saveBtn', t: 'Save', x: 'Ctrl+S asks for a name the first time (.wsk), then just updates the file.' },
  { s: '#helpBtn', t: 'Help is everywhere', x: 'Hover any button for a moment: a tooltip explains it, with an “Open in docs” link. F1 opens the manual. Have fun!' }];
let TI = 0;
async function maybeTour() { const s = await store.getSettings(); if (!s.tourDone) { setTimeout(startTour, 300); } }
function startTour() { TI = 0; $('#tour').classList.add('on'); drawTour(); }
function endTour() { $('#tour').classList.remove('on'); $('#tour').innerHTML = ''; setSetting('tourDone', true); }
function drawTour() { const st = TOUR[TI]; const el = $('#tour'); if (st.panel) Layout.showPanel(st.panel, true); const tgt = st.panel ? (Layout.panelBox(st.panel) || $(st.s)) : st.tabs ? ($('.pdock .gtabs') || $(st.s)) : st.s && $(st.s); const r = tgt ? tgt.getBoundingClientRect() : null;
  el.innerHTML = `<div class="spot"></div><div class="card"><h3>${esc(st.t)}</h3><p>${esc(st.x)}</p><div class="row"><span class="n">${TI + 1} / ${TOUR.length}</span>${TI ? '<button id="tBack">Back</button>' : ''}<button id="tSkip">Skip</button><button class="primary" id="tOk">${TI === TOUR.length - 1 ? 'Finish' : 'OK'}</button></div></div>`;
  const spot = $('.spot', el), card = $('.card', el);
  if (r) { Object.assign(spot.style, { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' }); const cw = 340, ch = card.offsetHeight;
    let x = r.right + 14, y = r.top; if (x + cw > innerWidth - 8) x = r.left - cw - 14; if (x < 8) { x = Math.min(innerWidth - cw - 8, Math.max(8, r.left + r.width / 2 - cw / 2)); y = r.bottom + 14; if (y + ch > innerHeight - 8) y = Math.max(8, r.top - ch - 14); }
    if (r.width > innerWidth * 0.45 && r.height > innerHeight * 0.5) { x = r.left + r.width / 2 - cw / 2; y = r.top + r.height / 2 - ch / 2; }
    Object.assign(card.style, { left: x + 'px', top: Math.max(8, Math.min(innerHeight - ch - 8, y)) + 'px' }); }
  else { Object.assign(spot.style, { left: innerWidth / 2 + 'px', top: innerHeight / 2 + 'px', width: '0px', height: '0px' }); Object.assign(card.style, { left: innerWidth / 2 - 170 + 'px', top: innerHeight / 2 - 90 + 'px' }); }
  $('#tOk').onclick = () => { if (TI === TOUR.length - 1) { Layout.showPanel('library', false); endTour(); } else { TI++; drawTour(); } }; $('#tSkip').onclick = () => { Layout.showPanel('library', false); endTour(); };
  $('#tBack') && ($('#tBack').onclick = () => { TI--; drawTour(); }); $('#tOk').focus(); }
// ---------------- right-click menu in the 3D view ----------------
const SHAPE_ORDER = ['box', 'roundbox', 'sphere', 'cyl', 'cone', 'pyramid', 'torus', 'wedge', 'stairs', 'roofHip', 'roofGable', 'arch', 'dome', 'panel', 'plane'];
function addShapeAt(shape, at) { const p = E.addPart(shape, at); if (shape === 'box') { p.p.w = 2; p.p.h = 2; p.p.d = 2; E.rebuildPart(p); } E.emit('changed'); renderInspector(); return p; }
function viewportMenu({ e, hit, ground }) {
  if (document.body.classList.contains('texws')) return; const snap = (v) => { const st = ED.snapOn && ED.snap ? ED.snap : 0.0625; return +(Math.round(v / st) * st).toFixed(4); };
  const at = [snap(ground.x), 0, snap(ground.z)];
  if (ME.editing()) return menu(e, [['— Edit Mode —', null, '', true], ['Extrude region', () => editOp('extrude:region'), 'E'], ['Extrude along normals', () => editOp('extrude:normals')], ['Extrude individual faces', () => editOp('extrude:individual')], ['Inset', () => editOp('inset:region'), 'I'], ['Inset individual faces', () => editOp('inset:individual')], ['Bevel', () => editOp('bevel'), 'Ctrl+B'], ['Loop cut', () => editOp('loopcut'), 'Ctrl+R'],
    ['Merge', () => editOp('merge'), 'M'], ['Make face', () => editOp('fill'), 'F'], ['Delete', () => editOp('delete'), 'X'], ['Flip normals', () => editOp('flip'), 'Alt+N'], null, ['Hide selected', () => ME.hide(false), 'H'], ['Hide unselected', () => ME.hide(true), 'Shift+H'], ['Reveal hidden', () => ME.reveal(), 'Alt+H', !ME.hiddenCount()], null, ['Select all', () => editOp('all'), 'A'], ['Back to Object Mode', () => setInteraction('object'), 'Tab']]);
  if (ED.paint) return;
  const refItem = ED.refsOn ? [null, ['Add reference image…', () => addReference()]] : [];
  const shapes = SHAPE_ORDER.filter(k => SHAPES[k]).concat(Object.keys(SHAPES).filter(k => !SHAPE_ORDER.includes(k) && SHAPES[k].cat !== 'nav')); const navs = Object.keys(SHAPES).filter(k => SHAPES[k].cat === 'nav');
  const addMenu = [['— Add shape here —', null, '', true], ...shapes.map(k => [SHAPES[k].label, () => addShapeAt(k, at)]), ['Text…', () => openTextTool(at)], ['Navmesh tiles  ▸', () => menu(e, [['— Navmesh tiles (fit your Godot navmesh) —', null, '', true], ...navs.map(k => [SHAPES[k].label, () => addShapeAt(k, at)])])], null, ['— Add prefab here —', null, '', true],
    ...PREFAB_CATS.filter(c => allPrefabs().some(p => p.cat === c)).map(c => [c + '  ▸', () => menu(e, [['— ' + c + ' —', null, '', true], ...allPrefabs().filter(p => p.cat === c).map(pf => [pf.name, () => E.placePrefabAt(pf, null, e)])])]), ...refItem];
  if (hit) { if (!ED.sel.has(hit.part.id)) E.setSelection(ED.pick === 'group' && hit.part.group ? E.groupMembers(hit.part.group) : [hit.part.id]);
    return menu(e, [['— ' + (hit.part.name || 'part') + ' —', null, '', true], ['Edit Mode', () => setInteraction('edit'), 'Tab'], ['Move', () => E.xfStart('translate', e), 'G'], ['Rotate', () => E.xfStart('rotate', e), 'R'], ['Scale', () => E.xfStart('scale', e), 'S'],
      ['Apply transforms  ▸', () => applyMenu(e), 'Ctrl+A'], ['Select same texture', () => E.selectSimilar('texture'), 'Shift+G'], ...(effectiveShader(hit.part) ? [['Select same shader', () => E.selectSimilar('shader')]] : []), ...(hit.part.group ? [['Select whole group', () => E.setSelection(E.groupMembers(hit.part.group)), 'double-click']] : []), ['Duplicate', () => E.duplicateSelection(), 'Shift+D'], ['Mirror X', () => E.mirrorSelection(0), 'M'], [hit.part.group ? 'Ungroup' : 'Group', () => hit.part.group ? E.ungroupSelection() : E.groupSelection(), 'Ctrl+G'],
      ['Save as prefab…', () => $('#pfSave') ? (setTab('prefabs'), $('#pfSave').click()) : null], ['Delete', () => E.deleteSelection(), 'X'], null, ['Add shape / prefab here  ▸', () => menu(e, addMenu)]]); }
  menu(e, addMenu); }
E.on('contextmenu', viewportMenu);
// ---------------- snapping options ----------------
function syncSnapBtn() { const b = $('#snapBtn'); if (b) b.classList.toggle('on', ED.snapOn); }
function setSnapOpt(o) { E.setSnapOptions(o); Object.assign(WS.cur, o); wsChanged(); syncSnapBtn(); }
function snapPopover(btn) { $$('.popover').forEach(x => x.remove()); const r = btn.getBoundingClientRect(); const pop = document.createElement('div'); pop.className = 'popover';
  pop.innerHTML = `<b>Snapping ${ED.snapOn ? '(on)' : '(off)'} - hold Ctrl while transforming to invert</b>
   <label class="chk"><input type="checkbox" data-so="snapMove" ${ED.snapMove ? 'checked' : ''}> Move</label><select data-sv="snap">${[[0.0625, '1 px (6.25 cm)'], [0.125, '12.5 cm'], [0.25, '25 cm'], [0.5, '50 cm'], [1, '1 m'], [2, '2 m']].map(([v, n]) => `<option value="${v}" ${v === ED.snap ? 'selected' : ''}>${n}</option>`).join('')}</select>
   <label class="chk"><input type="checkbox" data-so="snapRotate" ${ED.snapRotate ? 'checked' : ''}> Rotate</label><select data-sv="rotSnap">${[5, 15, 45, 90].map(v => `<option value="${v}" ${v === ED.rotSnap ? 'selected' : ''}>${v}°</option>`).join('')}</select>
   <label class="chk"><input type="checkbox" data-so="snapScale" ${ED.snapScale ? 'checked' : ''}> Scale</label><select data-sv="scaleSnap">${[0.05, 0.1, 0.25, 0.5].map(v => `<option value="${v}" ${v === ED.scaleSnap ? 'selected' : ''}>${ED.scaleSnapMode === 'factor' ? '×' : ''}${v}</option>`).join('')}</select>
   <span class="muted" style="grid-column:1/-1;font-size:11px">Scale snaps to</span><select data-ss="scaleSnapMode" style="grid-column:1/-1">${[['abs', 'Scale value (1.0, 1.1, 1.2 …)'], ['size', 'Size in metres (on the move grid)'], ['factor', 'Steps of change (old)']].map(([v, n]) => `<option value="${v}" ${v === ED.scaleSnapMode ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  document.body.appendChild(pop); pop.style.left = Math.min(innerWidth - pop.offsetWidth - 6, r.left) + 'px'; pop.style.top = r.bottom + 4 + 'px';
  $$('[data-so]', pop).forEach(c => c.onchange = () => setSnapOpt({ [c.dataset.so]: c.checked, snapOn: true }));
  $$('[data-ss]', pop).forEach(c => c.onchange = () => setSnapOpt({ [c.dataset.ss]: c.value, snapOn: true, snapScale: true }));
  $$('[data-sv]', pop).forEach(c => c.onchange = () => { setSnapOpt({ [c.dataset.sv]: +c.value }); if (c.dataset.sv === 'snap') $('#snapSel').value = c.value; });
  setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('pointerdown', off); } }), 0); }
// ---------------- first start of the desktop app (Windows): desktop shortcut and .wsk files (same as Pan) ----------------
// Asked once: WhiskData/desktop.json = {"asked": true} after the answer. Preferences › Desktop has the same buttons any time.
async function firstRunQuestions(force = false) {
  const W = W_(); if (!W?.info) return; const info = await W.info(); if (!force && (!info.firstRun || info.platform !== 'win32')) return;
  for (let i = 0; i < 900 && document.querySelector('#splash.open, .modal.open, #tour.on'); i++) await new Promise(r => setTimeout(r, 400));
  const m = $('#askModal');
  m.innerHTML = `<div class="mini" data-doc="desktop" style="max-width:540px"><b>Welcome to Whisk</b><div class="muted">Whisk is ready to use from this folder. A <b>Whisk</b> shortcut was added to the Start menu, so searching “Whisk” finds it.</div>
    <label class="chk big"><input type="checkbox" id="frDesk" checked> Add a Whisk shortcut to the desktop</label>
    <label class="chk big"><input type="checkbox" id="frAssoc"> Open .wsk files with Whisk (double-click in Explorer; .uitheme theme files too)</label>
    <div class="hint">Keep the Whisk folder together: Whisk.exe needs the files next to it, so start Whisk from the shortcut instead of copying Whisk.exe somewhere else. You can do both later in Preferences › Desktop.</div>
    <div class="row end"><button class="primary" data-ok>OK</button></div></div>`;
  m.classList.add('open'); $('[data-ok]', m).focus();
  await new Promise(r => { $('[data-ok]', m).onclick = r; m.onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'Escape') r(); }; });
  const desk = $('#frDesk').checked, assoc = $('#frAssoc').checked; m.classList.remove('open'); m.innerHTML = ''; m.onkeydown = null;
  if (desk) { const r = await W.desktopShortcut({ make: true }); toast(r.ok ? 'Desktop shortcut added' : 'Could not add the desktop shortcut: ' + r.why, r.ok ? '' : 'warn'); }
  if (assoc) { const r = await W.registerFileTypes(); toast(r.ok ? '.wsk files now open with Whisk' : 'Could not set the file type: ' + r.why, r.ok ? '' : 'warn'); }
  await W.firstRunDone();
  return { desk, assoc };
}
// ---------------- Customize Theme workspace (js/theme.js, shared with Pan: .uitheme files) ----------------
// The theme editor replaces the right dock while the Customize Theme workspace is open; the rest of the window is the live preview.
function renderThemePanel() { const el = $('#themePanel'); if (!el) return; el.style.display = ''; const back = WS.prev && WS.prev !== 'Customize Theme' ? WS.prev : 'Layout';
  renderTheme(el, { doneLabel: 'Done - back to ' + back, onDone: () => useWorkspace(WS.prev && WS.prev !== 'Customize Theme' ? WS.prev : 'Layout'),
    zoom: { enabled: !!window.whisk?.setZoom, value: WS.cur.zoom, set: (z) => { WS.cur.zoom = z; window.whisk?.setZoom(z); wsChanged(); } } }); }

// ---------------- toolbar, paint bar, shortcuts ----------------
function wireToolbar() {
  $$('[data-mode]').forEach(b => b.onclick = () => { if (ED.paint) setInteraction('object'); E.setMode(b.dataset.mode); });
  E.on('mode', (m) => $$('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m && !ED.paint)));
  E.on('paintmode', (on) => { $('#paintBar').classList.toggle('open', on); $$('[data-mode]').forEach(b => b.classList.toggle('on', !on && b.dataset.mode === ED.mode)); if (on && ED.bakePreview) { E.setBakePreview(null); renderBake(); } syncModeSel(); });
  $('#modeSel').onchange = (e) => setInteraction(e.target.value);
  new ResizeObserver(() => document.documentElement.style.setProperty('--vbarH', $('#vbar').offsetHeight + 'px')).observe($('#vbar'));
  E.on('editmode', () => { syncModeSel(); renderInspector(); }); E.on('status', (t) => { $('#status').textContent = t || hint(); });
  $$('[data-sm]').forEach(b => b.onclick = () => { ME.setSelectMode(b.dataset.sm); syncModeSel(); });
  $$('[data-shade]').forEach(b => b.onclick = () => setShading(b.dataset.shade)); const syncWireBtn = () => { const b = $('#wireMode'); b.style.display = ED.shading === 'wire' || ED.shading === 'solid' ? '' : 'none'; b.innerHTML = ic(ED.wire === 'tris' ? 'triangle' : 'square', 14) + '<span>' + (ED.wire === 'tris' ? 'Tris' : 'Quads') + '</span>'; }; $('#wireMode').onclick = () => { E.setWireMode(ED.wire === 'tris' ? 'quads' : 'tris'); WS.cur.wire = ED.wire; wsChanged(); syncWireBtn(); }; E.on('shading', syncWireBtn); syncWireBtn(); $('#xrayBtn').onclick = toggleXray;
  $('#viewBtn').onclick = () => E.setOrtho(!E.isOrtho()); E.on('view', (o) => { const sp = $('#viewBtn span'); if (sp) sp.textContent = o ? 'Ortho' : 'Persp'; else $('#viewBtn').textContent = o ? 'Ortho' : 'Persp'; });
  $('#isoBtn').onclick = () => { if (!E.isOrtho()) E.setOrtho(true); E.viewPreset(9); };
  $('#snapSel').onchange = (e) => { E.setSnap(+e.target.value); WS.cur.snap = +e.target.value; wsChanged(); };
  for (const [sel, n] of [['[data-mode="translate"]', 'move'], ['[data-mode="rotate"]', 'rotate-cw'], ['[data-mode="scale"]', 'scale-3d'], ['#snapBtn', 'magnet'], ['#statsBtn', 'chart-bar'], ['#xrayBtn', 'scan-eye'], ['[data-shade="textured"]', 'image'], ['[data-shade="solid"]', 'circle'], ['[data-shade="wire"]', 'grid-3x3'], ['[data-shade="mask"]', 'sparkles'], ['#selBtn', 'mouse-pointer-2'], ['#viewBtn', 'eye'], ['#isoBtn', 'box']]) { const b = $(sel); if (b && !b.querySelector('svg')) { b.innerHTML = ic(n, 15) + `<span>${esc(b.textContent)}</span>`; b.classList.add('icb'); } }
  const syncPick = () => { $('#pickBtn').innerHTML = ic(ED.pick === 'group' ? 'boxes' : 'box', 15) + `<span>${ED.pick === 'group' ? 'Groups' : 'Parts'}</span>`; $('#pickBtn').classList.add('icb'); $('#pickBtn').classList.toggle('on', ED.pick === 'group'); };
  $('#pickBtn').onclick = () => { ED.pick = ED.pick === 'group' ? 'part' : 'group'; syncPick(); WS.cur.pick = ED.pick; wsChanged(); toast(ED.pick === 'group' ? 'Click selects whole prefab groups (double-click = one part)' : 'Click selects single parts (double-click = the whole group)'); }; syncPick();
  $('#selBtn').onclick = (e) => selectMenu(e.currentTarget);
  $('#statsBtn').onclick = () => { WS.cur.stats = !WS.cur.stats; wsChanged(); renderStats(); }; E.on('selection', renderStats); E.on('changed', () => { clearTimeout(renderStats.t); renderStats.t = setTimeout(renderStats, 200); }); E.on('piece', renderStats); E.on('editsel', renderStats);
  $('#snapBtn').onclick = () => setSnapOpt({ snapOn: !ED.snapOn }); $('#snapOpt').onclick = (e) => { e.stopPropagation(); snapPopover(e.currentTarget); };
  document.addEventListener('change', (e) => { if (e.target.matches('select, input[type=checkbox], input[type=range], input[type=color], input[type=radio]') && !e.target.closest('.modal, #texWS, .popover')) e.target.blur(); });
  window.addEventListener('mousemove', (e) => { LASTM = e; }, { passive: true }); window.addEventListener('keyup', (e) => E.xfKeyUp(e)); $('#gridChk').onchange = (e) => { E.setGridVisible(e.target.checked); WS.cur.grid = e.target.checked; wsChanged(); };
  $('#cellSel').onchange = (e) => { ED.grid.cell = +e.target.value; E.buildGrid(); WS.cur.cell = +e.target.value; wsChanged(); };
  $('#wsBtn').onclick = (e) => { e.stopPropagation(); wsMenu(below(e.currentTarget)); }; $('#windowBtn').onclick = (e) => { e.stopPropagation(); Layout.windowMenu(below(e.currentTarget)); }; $('#viewMenuBtn').onclick = (e) => { e.stopPropagation(); viewMenu(below(e.currentTarget)); }; Layout.setupSplitters(); $('#helpBtn').onclick = () => openDocs(); $('#helpBtn').innerHTML = ic('circle-help', 15) + '<span>Help</span>'; $('#mcpBtn').innerHTML = ic('bot', 15) + '<span>Claude Code</span>'; $('#saveBtn').innerHTML = ic('save', 15) + '<span>Save</span>'; $('#mcpBtn').onclick = openMcpDialog; $('#saveBtn').onclick = saveDoc;
  // Claude · Report a bug · Help, as in every Kitchen program; bug reports include Whisk's system information and recent errors
  K.init({ id: 'whisk', name: 'Whisk', version: APP_VERSION, toast, bugExtra: () => systemInfo(), i18nRoots: ['header', '#wsTabs', '.menu', '#splash', '#bigModal', '#askModal', '#docsModal .pe-head', '#tip', '#tour'] }); K.syncSuiteTheme(applySuiteChoice); K.topbar({ claude: $('#mcpBtn'), help: $('#helpBtn'), bug: $('#fbBtn') });
  const below = (b) => { const r = b.getBoundingClientRect(); return { clientX: r.left, clientY: r.bottom + 2 }; };
  $('#fileBtn').onclick = (e) => { e.stopPropagation(); fileMenu(below(e.currentTarget)); }; $('#exportBtn').onclick = (e) => { e.stopPropagation(); exportMenu(below(e.currentTarget)); };
  $('#paintBar').innerHTML = `<b>Paint</b><div class="seg">${[['pen', 'paintbrush', 'Brush: paint pixels (P)'], ['fill', 'paint-bucket', 'Fill the whole face (F)'], ['erase', 'eraser', 'Eraser: remove paint, show the texture again (E)'], ['pick', 'pipette', 'Eyedropper: pick a colour from the model (I)']].map(([k, i, t]) => `<button class="icb" data-ptool="${k}" title="${t}">${ic(i, 17)}</button>`).join('')}</div>
    <div class="seg" title="Brush shape">${[['square', 'square'], ['circle', 'circle'], ['diamond', 'diamond'], ['tri', 'triangle'], ['star', 'star'], ['cross', 'plus']].map(([k, i]) => `<button class="icb" data-pshape="${k}" title="${{ square: 'Square', circle: 'Circle', diamond: 'Diamond', tri: 'Triangle', star: 'Star', cross: 'Cross' }[k]} brush">${ic(i, 16)}</button>`).join('')}</div>
    <label title="Brush size in pixels (1 = one pixel)">Size <input type="range" id="pSize" min="1" max="8" value="1"><em id="pSizeV">1</em></label>
    <input type="color" id="pColor" value="#d84c36" title="Brush colour"><button class="icb" id="pCut" title="Transparent: paint / fill holes (see-through pixels, cut out in the export)">${ic('square-dashed', 16)}<span>Transparent</span></button>
    <span class="muted">the white outline shows the exact pixels · Alt+drag orbits · Esc exits</span>`;
  $$('#paintBar [data-ptool]').forEach(b => b.onclick = () => { ED.brush.tool = b.dataset.ptool; syncBrush(); });
  $$('#paintBar [data-pshape]').forEach(b => b.onclick = () => { ED.brush.shape = b.dataset.pshape; if (ED.brush.size < 3 && b.dataset.pshape !== 'square') ED.brush.size = 3; syncBrush(); });
  $('#pCut').onclick = () => { ED.brush.cut = !ED.brush.cut; if (ED.brush.cut && ED.brush.tool === 'erase') ED.brush.tool = 'pen'; syncBrush(); };
  $('#pColor').oninput = (e) => { ED.brush.color = e.target.value; ED.brush.cut = false; syncBrush(); }; $('#pSize').oninput = (e) => { ED.brush.size = +e.target.value; $('#pSizeV').textContent = e.target.value; };
  E.on('brush', syncBrush); syncBrush();
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F1') { e.preventDefault(); openDocs(); return; }
    if (E.xfActive()) { e.preventDefault(); E.xfKey(e); return; }
    if (e.target.closest('input:not([type=checkbox]):not([type=range]):not([type=radio]):not([type=color]),select,textarea') || $('.modal.open') || $('#tour.on')) return; const k = e.key.toLowerCase();
    if (e.ctrlKey && k === 's') { e.preventDefault(); e.shiftKey ? saveDocAs() : saveDoc(); return; }
    if (e.ctrlKey && !e.altKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) { const n = allWorkspaces()[+e.code.slice(5) - 1]; if (n) { e.preventDefault(); useWorkspace(n); } return; }
    if (document.body.classList.contains('texws')) return; // the Texture Editor has its own keys
    if (document.body.classList.contains('levelws')) { if (LVL.levelKey(e)) { e.preventDefault(); return; } if (e.ctrlKey || !['1', '3', '5', '7', '9', 'f', '.', 't', 'n', 'home'].includes(k)) return; }
    if (document.body.classList.contains('fxws') && e.target.closest('#fxWS')) return;
    if (!e.ctrlKey && !e.altKey && animKey(e)) { e.preventDefault(); return; }
    if (ME.EM.modal) { e.preventDefault(); ME.modalKey(e); return; }
    if (ME.EM.hover) { if (k === 'escape') ME.cancelModal(); return; }
    if (k === 'escape' && E.cancelBoxSelect) E.cancelBoxSelect();
    if (e.key === 'Tab') { e.preventDefault(); if (e.shiftKey) { setSnapOpt({ snapOn: !ED.snapOn }); toast('Snapping ' + (ED.snapOn ? 'on' : 'off')); } else setInteraction(ME.editing() ? 'object' : 'edit'); return; }
    if (e.ctrlKey && k === 'z') { e.preventDefault(); e.shiftKey ? E.doRedo() : E.doUndo(); return; } if (e.ctrlKey && k === 'y') { e.preventDefault(); E.doRedo(); return; }
    if (e.ctrlKey && k === 'e') { e.preventDefault(); e.shiftKey ? openExportAs() : quickExport(); return; } if (e.ctrlKey && k === 'o') { e.preventDefault(); if (e.shiftKey) fileMenu({ clientX: 60, clientY: 40 }).then(() => setTimeout(() => $$('.menu [data-i]').find(d => /Open recent/.test(d.textContent))?.click(), 20)); else openDialog(); return; }
    if (e.ctrlKey && k === 'n') { e.preventDefault(); openSplash(); return; } if (e.ctrlKey && k === ',') { e.preventDefault(); openPrefs(); return; }
    if (k === 'z' && !e.ctrlKey) { if (e.altKey) { e.preventDefault(); toggleXray(); return; } const order = ['textured', 'solid', 'wire']; setShading(e.shiftKey ? (ED.shading === 'wire' ? 'textured' : 'wire') : order[(order.indexOf(ED.shading) + 1) % 3]); return; }
    if (/^Numpad[13579]$/.test(e.code)) { const n = e.code.slice(-1); if (n === '5') E.setOrtho(!E.isOrtho()); else E.viewPreset(e.ctrlKey ? '-' + n : n); return; }
    if (ME.editing()) { if (editKey(e, k)) e.preventDefault(); return; }
    if (e.ctrlKey && k === 'g') { e.preventDefault(); E.groupSelection(); return; } if (e.ctrlKey && k === 'i') { e.preventDefault(); importModels(); return; }
    if (e.ctrlKey && k === 'a') { e.preventDefault(); applyMenu(LASTM || { clientX: innerWidth / 2, clientY: innerHeight / 2 }); return; }
    if (e.ctrlKey) return;
    if (ED.paint && !e.ctrlKey && !e.altKey) { const t = { p: 'pen', f: 'fill', e: 'erase', i: 'pick' }[k]; if (t) { ED.brush.tool = t; syncBrush(); return; }
      if (k === '[' || k === ']') { ED.brush.size = Math.max(1, Math.min(8, ED.brush.size + (k === ']' ? 1 : -1))); syncBrush(); return; } }
    if (k === 'g' && !e.shiftKey) E.xfStart('translate', LASTM); else if (k === 'r') E.xfStart('rotate', LASTM); else if (k === 's') E.xfStart('scale', LASTM); else if (k === 'b') setInteraction(ED.paint ? 'object' : 'paint');
    else if (k === 'x' || k === 'delete') E.deleteSelection(); else if (k === 'd' && e.shiftKey) E.duplicateSelection(); else if (k === 'm') E.mirrorSelection(0);
    else if (k === 'a') E.setSelection(e.altKey ? [] : ED.piece.parts.filter(p => !p.hidden).map(p => p.id));
    else if (k === 'g' && e.shiftKey) selectSimilarMenu(LASTM); else if (k === 'escape') { E.setSelection([]); if (ED.paint) setInteraction('object'); }
    else if (k === 'f' || k === '.') E.frameSelection(); else if (k === '5') E.setOrtho(!E.isOrtho()); else if (['1', '3', '7', '9'].includes(k)) E.viewPreset(k);
    else if (k === 't') togglePanel('left'); else if (k === 'n') togglePanel('right');
    else if (k === 'h') { E.pushUndo(); E.selectedParts().forEach(p => { p.hidden = !p.hidden; }); E.rebuildAll(); } });
  E.on('hover', (h) => { $('#status').textContent = h ? `painting on: ${h.part.name} (${h.part.mat.tex})` : hint(); });
}
// Edit Mode keys (Blender layout). Returns true when the key was used.
function editKey(e, k) {
  if (!e.ctrlKey && !e.altKey && /^Digit[123]$/.test(e.code)) { ME.setSelectMode(['vert', 'edge', 'face'][+e.code.slice(-1) - 1]); syncModeSel(); return true; }
  if (e.ctrlKey) { if (k === 'b') { editOp('bevel'); return true; } if (k === 'r') { editOp('loopcut'); return true; } if (k === 'l') { editOp('linked'); return true; } if (k === 'i') { editOp('invert'); return true; } return false; }
  if (e.altKey) { if (k === 'h') { ME.reveal(); return true; } if (k === 'a') { editOp('none'); return true; } if (k === 'n') { editOp('flip'); return true; } return false; }
  if (k === 'h') { ME.hide(e.shiftKey); return true; }
  const map = { e: 'extrude', i: 'inset', m: 'merge', f: 'fill', x: 'delete', delete: 'delete', b: 'box' }; if (map[k]) { editOp(map[k]); return true; }
  if (k === 'a') { editOp('all'); return true; } if (k === 'g') { E.xfStart('translate', LASTM); return true; } if (k === 'r') { E.xfStart('rotate', LASTM); return true; } if (k === 's') { E.xfStart('scale', LASTM); return true; }
  if (k === '.') { E.frameSelection(); return true; } if (k === 't') { togglePanel('left'); return true; } if (k === 'n') { togglePanel('right'); return true; }
  if (k === 'escape') { ME.selectNone(); return true; } return false;
}
// the part to edit: the selected one, else the last one you selected, else the first editable part of the piece
function editTarget() { const ok = (p) => p && p.shape !== 'mesh'; const sel = E.selectedParts().find(ok); if (sel) return sel;
  const last = ED.lastSel && E.partById(ED.lastSel); if (ok(last)) { E.setSelection([last.id]); toast(`No part selected - editing the last selected one, “${last.name || 'part'}”`); return last; }
  const first = ED.piece.parts.find(ok); if (first) { E.setSelection([first.id]); toast(`No part selected - editing the first part of the piece, “${first.name || 'part'}”`); return first; }
  toast('This piece has no editable parts yet - right-click in the 3D view to add a shape', 'warn'); return null; }
function setInteraction(m) {
  if (m === 'edit') { if (ED.paint) E.setPaintMode(false); if (!ME.editing()) { const p = editTarget(); if (p) ME.enter(p); } }
  else if (m === 'paint') { ME.exit(); if (!ED.paint) E.setPaintMode(true); } else { ME.exit(); if (ED.paint) E.setPaintMode(false); }
  syncModeSel(); }
function syncModeSel() { const m = ME.editing() ? 'edit' : ED.paint ? 'paint' : 'object'; if ($('#modeSel')) $('#modeSel').value = m; document.body.classList.toggle('editmode', m === 'edit');
  $$('[data-sm]').forEach(b => b.classList.toggle('on', b.dataset.sm === ME.EM.mode)); $('#xrayBtn')?.classList.toggle('on', ME.EM.xray); $('#status').textContent = hint(); }
function setShading(m) { E.setShading(m); WS.cur.shading = m; wsChanged(); $$('[data-shade]').forEach(b => b.classList.toggle('on', b.dataset.shade === m)); }
function toggleXray() { if (!ME.editing()) return toast('X-ray works in Edit Mode (select and see through the mesh)'); ME.setXray(!ME.EM.xray); syncModeSel(); }
function hint() { if (ME.editing()) return 'Edit Mode · 1/2/3 vertex/edge/face · click select (Shift add) · B box · E extrude · I inset · Ctrl+B bevel · Ctrl+R loop cut · G/R/S transform · Tab back';
  if (ED.paint) return 'Texture Paint · left-drag paints · Alt+drag orbits · pick a tool and colour above · Esc to exit';
  return HINT; }
let LASTM = null;
function syncBrush() { $$('#paintBar [data-ptool]').forEach(b => b.classList.toggle('on', b.dataset.ptool === ED.brush.tool)); $$('#paintBar [data-pshape]').forEach(b => b.classList.toggle('on', b.dataset.pshape === (ED.brush.shape || 'square'))); $('#pColor').value = ED.brush.color; $('#pCut').classList.toggle('on', !!ED.brush.cut); $('#pSize').value = ED.brush.size; $('#pSizeV').textContent = ED.brush.size; }
const HINT = 'Left-drag orbit · Right-drag pan · Wheel zoom · G/R/S move/rotate/scale · Tab Edit Mode · B paint · Z shading · 9 iso view · hover any button for help (F1 = manual)';

// ---------------- Claude Code (MCP) ----------------
async function openMcpDialog() {
  const m = $('#bigModal'); const W = window.whisk;
  if (!W) { m.innerHTML = `<div class="mini wide"><b>Claude Code (MCP)</b><div class="muted">Available in the desktop app only.</div><div class="row end"><button data-x class="primary">OK</button></div></div>`; m.classList.add('open'); $('[data-x]', m).onclick = () => m.classList.remove('open'); return; }
  const info = await W.mcpInfo(); const q = (s) => /\s/.test(s) ? `"${s}"` : s;
  const cmdExe = `claude mcp add --env ELECTRON_RUN_AS_NODE=1 --transport stdio --scope user whisk -- ${q(info.exe)} ${q(info.script)}`;
  const cmdNode = `claude mcp add --transport stdio --scope user whisk -- node ${q(info.script)}`;
  m.innerHTML = `<div class="mini wide"><b>Claude Code (MCP)</b>
   <div class="muted">With this, Claude Code can build and edit pieces in the open Whisk window: add parts and prefabs, change textures and colours, make variants, take screenshots, bake and export to Godot.</div>
   <label class="chk"><input type="checkbox" id="mcpOn" ${info.enabled ? 'checked' : ''}> Allow Claude Code to control Whisk (local only, port ${info.port}) - ${info.running ? '<b style="color:#56a3c1">listening</b>' : '<b>off</b>'}</label>
   <div class="lbl">1. Run once in a terminal (uses Whisk itself, no Node needed)</div><textarea readonly rows="3" id="mcpCmd">${esc(cmdExe)}</textarea>
   <div class="row"><button id="mcpCopy">Copy command</button><span class="muted">If you have Node 18+ you can use: <code>${esc(cmdNode)}</code></span></div>
   <div class="lbl">2. Keep Whisk open, start <code>claude</code> and ask things like</div>
   <div class="muted">“In Whisk, make a 3-floor sci-fi building piece with neon window bands and a dish on the roof, show me a screenshot, then export the collection to C:\\Godot\\mygame\\whisk”</div>
   <div class="row end"><button data-x class="primary">Close</button></div></div>`;
  m.classList.add('open'); $('[data-x]', m).onclick = () => m.classList.remove('open');
  K.claudeChat($('.mini', m), $('.row.end', m));
  $('#mcpCopy').onclick = () => { navigator.clipboard.writeText(cmdExe).then(() => toast('Command copied')); };
  $('#mcpOn').onchange = async (e) => { await W.mcpSet(e.target.checked); openMcpDialog(); };
}
const b64 = async (data) => { const buf = data instanceof ArrayBuffer ? data : ArrayBuffer.isView(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : (typeof data === 'string' ? new TextEncoder().encode(data).buffer : await data.arrayBuffer()); let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
const findPiece = (name) => { const p = name ? COL.pieces.find(x => x.name === name || x.id === name) : ED.piece; if (!p) throw new Error('No piece called ' + name + ' (see list_pieces)'); return p; };
const partInfo = (p) => ({ scale: p.scl || [1, 1, 1], id: p.id, name: p.name, shape: p.shape, params: p.shape === 'poly' ? { faces: p.p.faces.length } : p.p, pos: p.pos, rot: p.rot, texture: p.shape === 'mesh' ? '(own texture)' : p.mat.tex, top_texture: p.cap || null,
  hue: p.mat.h || 0, saturation: p.mat.s || 0, brightness: p.mat.v || 0, group: p.group ? (ED.piece.groups[p.group]?.name || p.group) : null, main_body: !!p.tags?.includes('body') });
const MCP = {
  whisk_status: async () => ({ collection: COL.name, pieces: COL.pieces.length, open_piece: ED.piece.name, parts: ED.piece.parts.length, grid: { cell_m: ED.grid.cell, level_m: 1, cell_centered: ED.grid.centered }, snap_m: ED.snap,
    conventions: 'metres, Y up, piece front = +Z, origin of a 1-cell piece = cell centre at ground level; building modules are 4x4 m (2x2 cells) and 3 m per floor' }),
  list_collections: async () => ({ collections: await store.listCollections(), open: COL.name }),
  open_collection: async ({ name, create }) => { const have = await store.listCollections(); await saveNow();
    if (!have.includes(name)) { if (!create) throw new Error('No collection ' + name); const col = { ...starterCollection(), name: safeName(name), pieces: [{ id: E.uid(), name: 'piece_1', parts: [], groups: {} }] }; await store.saveCollection(col); }
    await openCollection(have.includes(name) ? name : safeName(name)); return { opened: COL.name, pieces: COL.pieces.map(p => p.name) }; },
  list_pieces: async () => ({ collection: COL.name, pieces: COL.pieces.map(p => ({ name: p.name, parts: p.parts.length })), open: ED.piece.name }),
  open_piece: async ({ name }) => { const p = findPiece(name); E.loadPiece(p); renderLibrary(); return { opened: p.name, parts: p.parts.length }; },
  new_piece: async ({ name, from_prefab }) => { const p = addPiece(safeName(name), true); E.loadPiece(p); if (from_prefab) { const pf = prefabById(from_prefab); if (!pf) throw new Error('Unknown prefab ' + from_prefab); E.instancePrefab(pf, [0, 0, 0], 0); }
    renderLibrary(); await saveNow(); return { created: p.name, parts: p.parts.map(partInfo) }; },
  piece_action: async ({ name, action, new_name }) => { const p = findPiece(name);
    if (action === 'rename') { p.name = safeName(new_name || p.name); } else if (action === 'duplicate') { const c = JSON.parse(JSON.stringify(p)); c.id = E.uid(); c.name = safeName(new_name || p.name + '_copy'); COL.pieces.push(c); }
    else if (action === 'delete') { COL.pieces = COL.pieces.filter(x => x !== p); if (!COL.pieces.length) addPiece('piece_1', true); if (ED.piece === p) E.loadPiece(COL.pieces[0]); }
    renderLibrary(); await saveNow(); return { ok: true, pieces: COL.pieces.map(x => x.name) }; },
  get_piece: async ({ name }) => { const p = findPiece(name); return { name: p.name, parts: p.parts.map(partInfo) }; },
  list_prefabs: async ({ category }) => ({ categories: PREFAB_CATS, prefabs: allPrefabs().filter(p => !category || p.cat.toLowerCase().includes(category.toLowerCase())).map(p => ({ id: p.id, name: p.name, category: p.cat, ...(p.kit ? { kit: p.kit } : {}) })) }),
  list_textures: async ({ category, search }) => ({ textures: Object.values(TEX).filter(t => (!category || t.category.toLowerCase().includes(category.toLowerCase())) && (!search || (t.id + t.name).toLowerCase().includes(search.toLowerCase())))
    .map(t => ({ id: t.id, category: t.category, mode: t.mode, tile_m: t.tile, size: t.w + 'x' + t.h, glows: !!t.edata, source: t.scope })) }),
  add_part: async ({ shape, params, pos, rot, texture, top_texture, name, main_body }) => { if (!SHAPES[shape]) throw new Error('Unknown shape ' + shape + '. Shapes: ' + Object.keys(SHAPES).join(', '));
    if (texture && !TEX[texture]) throw new Error('Unknown texture ' + texture); const p = E.addPart(shape, pos || [0, 0, 0]); Object.assign(p.p, params || {}); if (rot) p.rot = rot; if (texture) p.mat.tex = texture; if (top_texture) p.cap = top_texture; if (name) p.name = name; if (main_body) p.tags = ['body'];
    E.rebuildPart(p); E.emit('changed'); return partInfo(p); },
  add_prefab: async ({ prefab, pos, rot_y }) => { const pf = prefabById(prefab); if (!pf) throw new Error('Unknown prefab ' + prefab + ' (see list_prefabs)'); const r = E.instancePrefab(pf, pos || [0, 0, 0], rot_y || 0); return { added: pf.name, parts: r.ids.map(id => partInfo(E.partById(id))) }; },
  update_parts: async ({ ids, changes: c }) => { E.pushUndo(); const out = [];
    for (const id of ids) { const p = E.partById(id); if (!p) throw new Error('No part ' + id); if (c.params) Object.assign(p.p, c.params); if (c.pos) p.pos = c.pos; if (c.rot) p.rot = c.rot; if (c.scale) p.scl = c.scale;
      if (c.texture) { if (!TEX[c.texture]) throw new Error('Unknown texture ' + c.texture); p.mat.tex = c.texture; } if ('top_texture' in c) p.cap = c.top_texture || null;
      if ('hue' in c) p.mat.h = c.hue; if ('saturation' in c) p.mat.s = c.saturation; if ('brightness' in c) p.mat.v = c.brightness; if (c.name) p.name = c.name; if (c.map) p.mat.map = c.map; if ('hidden' in c) p.hidden = !!c.hidden;
      E.rebuildPart(p); out.push(partInfo(p)); }
    E.emit('changed'); renderInspector(); return out; },
  delete_parts: async ({ ids }) => { E.setSelection(ids); E.deleteSelection(); return { remaining: ED.piece.parts.length }; },
  undo: async ({ redo }) => { redo ? E.doRedo() : E.doUndo(); return { parts: ED.piece.parts.length }; },
  make_variants: async ({ count = 6, rules, seed = 1, add = true }) => { const r = Object.fromEntries(RULES.map(x => [x[0], rules ? rules.includes(x[0]) : !['mirror', 'colors'].includes(x[0])]));
    const list = makeVariants(ED.piece, { count, rules: r, seed }); if (add) { COL.pieces.push(...list); renderLibrary(); await saveNow(); } return { variants: list.map(v => v.name), added: add }; },
  create_texture: async ({ name, category = 'My textures', tile_m = 2, mode = 'tile', glow = false, add_to_library = true, generator, png_base64 }) => {
    let c; if (generator) { const { genTiles } = await import('./textures.js'); c = genTiles({ size: 32, bw: 16, bh: 8, stagger: true, round: true, seed: 31, fills: ['#a9a193', '#9d9588', '#938c80', '#b2ac9e'], gaps: ['#6f6a60', '#7c776c', '#8a857a', '#989388'], ...generator }); }
    else if (png_base64) { const im = new Image(); await new Promise((r, j) => { im.onload = r; im.onerror = j; im.src = 'data:image/png;base64,' + png_base64; }); c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); }
    else throw new Error('Give generator or png_base64');
    const { saveTexture } = await import('./textures.js'); const id = await saveTexture({ name, category, tile: tile_m, mode, canvas: c, emisCanvas: glow ? c : null, scope: add_to_library ? 'library' : 'project' }, COL); scheduleSave(); return { texture: id, size: c.width + 'x' + c.height }; },
  screenshot: async ({ view = 'iso', baked = false }) => { E.setSelection([]); if (baked) await runBakePreview(); else if (ED.bakePreview) { E.setBakePreview(null); renderBake(); }
    const k = { iso: 9, front: 1, right: 3, top: 7, back: '-1', left: '-3' }[view]; if (k !== undefined) { if (view === 'iso' && !E.isOrtho()) E.setOrtho(true); E.viewPreset(k); } if (view !== 'current') E.frameSelection();
    await frame(); const url = E.getRenderer().domElement.toDataURL('image/png'); return { image: url.split(',')[1], piece: ED.piece.name, view, baked }; },
  export_piece: async ({ path, name }) => { const p = findPiece(name); const { glb, res } = await exportPieceGLB(p, { ...COL.bake, ...(p.bake || {}) }, COL.export, () => {}); await window.whisk.writeFileAbs(path, await b64(glb)); return { written: path, triangles: res.stats.tris, atlas_px: res.W }; },
  export_library: async ({ folder, separate = false, collision = true, unlit = true }) => { const x = { ...COL.export, separate, collision, unlit }; const r = await exportLibraryGLB(COL, x, () => {}); const n = safeName(COL.name); const sep = /\\/.test(folder) ? '\\' : '/';
    const files = [{ name: n + '.glb', data: r.glb }, { name: 'make_meshlibrary.gd', data: godotScript(COL.name, x.collision, r.surfaces) }, { name: 'README.txt', data: exportReadme(COL.name, r.surfaces) }, ...r.files, ...r.each];
    for (const f of files) await window.whisk.writeFileAbs(folder.replace(/[\\/]$/, '') + sep + f.name, await b64(f.data)); return { folder, files: files.map(f => f.name), pieces: r.count }; },
  import_models: async ({ paths }) => { const files = []; for (const p of paths) files.push(await window.whisk.readFileAbs(p)); const n = await importModels(files); return { imported: n, pieces: COL.pieces.map(p => p.name).slice(-n) }; },
  save_wsk: async ({ path }) => { await saveNow(); const bytes = await encodeWsk(COL); const p = path || COL.wskPath; if (!p) throw new Error('Give a path ending in .wsk'); if (!/\.wsk$/i.test(p)) throw new Error('path must end in .wsk');
    await window.whisk.writeFileAbs(p, await b64(bytes)); COL.wskPath = p; await saveNow(); updateTitle(); return { written: p, kb: Math.round(bytes.length / 1024) }; },
  open_file: async ({ path }) => { await openPaths([path]); return { collection: COL.name, pieces: COL.pieces.length, open_piece: ED.piece.name }; },
  export_as: async ({ path, format, scope = 'piece', name, spread, separate = false, unlit = true, godot = true }) => { if (name) { const p = findPiece(name); if (p !== ED.piece) E.loadPiece(p); }
    const fmt = format || path.split('.').pop().toLowerCase(); if (!EXPORT_FORMATS.find(f => f.id === fmt)) throw new Error('format must be one of ' + EXPORT_FORMATS.map(f => f.id).join(', '));
    const out = await exportAs({ scope, format: fmt, spread: spread ?? (fmt !== 'glb'), separate, unlit, godot }, path); return { written: out, format: fmt, scope }; },
  import_collection: async ({ path, merge = false }) => { const f = await window.whisk.readFileAbs(path); await importCollection(!!merge, f); return { collection: COL.name, pieces: COL.pieces.length }; },
};
function wireMcp() { const W = window.whisk; if (!W || !W.onMcpCall) return;
  let queue = Promise.resolve(); // one tool at a time, in order
  W.onMcpCall((m) => { queue = queue.then(async () => { try { const f = MCP[m.name]; if (!f) throw new Error('Unknown tool ' + m.name); const result = await f(m.args || {}); W.mcpResult({ id: m.id, ok: true, result }); }
    catch (e) { console.error(e); W.mcpResult({ id: m.id, ok: false, error: e.message }); } }); }); }
// ---------------- boot ----------------
// ---------------------------------------------------------------- export job (docs/EXPORT_JOBS.md)
// what: "library" = the MeshLibrary source (the same files as Export ▸ Godot MeshLibrary), "levels" = every level as GridMap cells
// (needs the library: its items are the library's pieces, in order). Runs in a throw-away library, never the user's.
async function exportJob(spec, io) {
  let c = await decodeWsk(await io.read());
  c.name = safeName(c.name || baseOf(spec.input).replace(/\..*$/, '')); c.wskPath = undefined;
  await store.saveCollection(c); await openCollection(c.name);
  const what = new Set(spec.what.length ? spec.what : ['library', 'levels']); if (what.has('levels')) what.add('library');
  const o = spec.options || {}; const x = { ...COL.export, separate: false, collision: o.collision ?? COL.export?.collision ?? true, unlit: o.unlit ?? COL.export?.unlit ?? true };
  const n = safeName(COL.name), libId = 'whisk:library:' + n, items = [], warnings = [], written = [];
  const put = async (rel, data) => { await io.write(rel, data); written.push(rel); };
  if (o.engine === 'unreal') return unrealJob(x, n, libId, what, put, written, io);
  const r = await exportLibraryGLB(COL, x, (f, nm) => io.progress(`baking ${nm} (${Math.round(f * 100)}%)`));
  await put(`library/${n}.glb`, r.glb);
  for (const f of r.files) await put(`library/${f.name}`, f.data);
  await put(`library/make_meshlibrary.gd`, godotScript(COL.name, x.collision, r.surfaces));
  const pieces = COL.pieces.filter(p => p.parts.length).map(p => p.name);
  items.push({ id: libId, kind: 'meshlib', name: COL.name, main: `library/${n}.glb`, files: written.slice(),
    meta: { surfaces: r.surfaces, collision: x.collision, unlit: x.unlit, pieces, glb_name: `${n}.glb` } });
  if (what.has('levels')) {
    const keep = COL.levelIdx;
    for (const [i, L] of (COL.levels || []).entries()) {
      if (!Object.keys(L.cells || {}).length) continue;
      COL.levelIdx = i; const { cells, under, skipped } = LVL.gridMapCells(L); const lv = safeName(L.name) || 'level_' + (i + 1);
      if (skipped) warnings.push(`Level “${L.name}”: ${skipped} cell(s) use pieces with no parts and were left out.`);
      const meta = { name: L.name, cells, cell_size: LVL.cellSize(), cell_center_y: false, library: libId, ...(under.length ? { under } : {}) };
      await put(`levels/${lv}.json`, JSON.stringify(meta));
      items.push({ id: `whisk:level:${n}:${L.id || lv}`, kind: 'level', name: L.name, main: `levels/${lv}.json`, files: [`levels/${lv}.json`], deps: [libId], meta });
    }
    COL.levelIdx = keep;
  }
  return { items, warnings };
}

/** the same for Unreal (options.engine = "unreal"): the files of Export ▸ Unreal, and each level as the places of its pieces */
async function unrealJob(x, n, libId, what, put, written, io) {
  const pieces = COL.pieces.filter(p => p.parts.length), items = [], warnings = []; if (!pieces.length) throw new Error('This collection has no pieces to export.');
  const r = await exportUnreal(pieces, COL, { ...x, name: n }, (f, nm) => io.progress(`baking ${nm} (${Math.round(f * 100)}%)`));
  for (const f of r.files) if (!/^README/.test(f.name)) await put(`library/${f.name}`, f.data instanceof Blob ? await f.data.arrayBuffer() : f.data);
  if (r.baked.length) warnings.push(`Unreal can't run these, so they show their first frame: ${r.baked.join(', ')}.`);
  items.push({ id: libId, kind: 'unreal-library', name: COL.name, main: 'library/whisk_unreal.json', files: written.slice(), meta: { pieces: r.names, glb: `library/${n}.glb`, script: 'library/whisk_unreal_import.py', collision: x.collision, unlit: x.unlit } });
  if (what.has('levels')) for (const [i, L] of (COL.levels || []).entries()) {
    const cells = LVL.placed(L); if (!cells.length) continue; const lv = safeName(L.name) || 'level_' + (i + 1), keep = COL.levelIdx; COL.levelIdx = i; const [cx, cy, cz] = LVL.cellSize(); COL.levelIdx = keep; let skipped = 0; const at = [];
    for (const [k, c] of cells) { const q = pieces.findIndex(p => p.id === c.p); if (q < 0) { skipped++; continue; } const [a, b, d] = k.split(',').map(Number); at.push([q, +((a + .5) * cx).toFixed(4), +(b * cy).toFixed(4), +((d + .5) * cz).toFixed(4), c.r || 0]); }
    if (skipped) warnings.push(`Level “${L.name}”: ${skipped} cell(s) use pieces with no parts and were left out.`);
    const meta = { name: L.name, library: libId, pieces: r.names, units: 'metres, Y up', instances: at };   // [piece, x, y, z, quarter turns around Y]
    await put(`levels/${lv}.json`, JSON.stringify(meta)); items.push({ id: `whisk:level:${n}:${L.id || lv}`, kind: 'unreal-level', name: L.name, main: `levels/${lv}.json`, files: [`levels/${lv}.json`], deps: [libId], meta: { instances: at.length } });
  }
  return { items, warnings };
}

async function boot() {
  E.initViewport($('#viewport'));
  Layout.setLayoutHooks({ menu, toast, docs: (d) => openDocs(d), resized: () => E.resize(), shown: panelShown, changed: panelsChanged, defaults: () => defaultsFor(WS.active), wsName: () => WS.active,
    locked: () => WS.lock, setLocked: (v) => { WS.lock = !!v; wsChanged(); toast(v ? 'Panels locked: tabs can no longer be dragged (Window ▾ › Lock panels)' : 'Panels unlocked'); }, reset: () => resetPanels(WS.active) });
  initThemeModule({ setSetting, settings: () => SET, toast, ask, saveFile: (n, d, f) => store.saveFile(n, d, f), openFile: (a) => store.openFile(a), setView: (c) => E.setBackground(c), changed: () => { } });
  wireToolbar(); $('#status').textContent = HINT;
  const deps = { openPrefs, settings: () => SET, setSetting, esc, toast, menu, E, ED, COL: () => COL, scheduleSave, useWorkspace, confirmBox, promptBox, safeName, setTab, renderInspector,
    saveText: async (name, text) => { const W = W_(); if (W) { const p = await W.savePath(name, [{ name: 'Godot shader', extensions: ['gdshader'] }], (await store.getSettings()).exportDir); if (p) { await store.writeAbs(p, text); toast('Saved ' + p); } } else { await store.saveFile(name, text); toast('Downloaded ' + name); } },
    openExternal: (u) => window.whisk?.openUrl ? window.whisk.openUrl(u) : window.open(u, '_blank') };
  HOOK.stands = LVL.stands; initShading(deps); initAnim(deps); LVL.initLevel({ COL: () => COL, changed: () => { setDirty(true); scheduleSave(); }, toast, ask, confirmBox, exportLevel, hasLit: () => kitsOn().some(k => k.id === 'real') || kitsIn(COL.pieces).includes('real') }); onFx(() => { if (!document.body.classList.contains('texws')) renderTextures(); });
  $('#loading').textContent = 'loading textures…'; await loadBuiltins(); await loadUserPrefabs();
  const s = await store.getSettings(); SET = s; FX.lang = s.shaderLang || 'godot'; initTheme(s.theme); E.setRefsEnabled(!!s.refImages); const cols = await store.listCollections();
  for (const k of KITS) if (s[k.setting]) await setKit(k.id, true).catch(e => console.error(e));
  if (s.startup === 'last' && cols.includes(s.last)) await openCollection(s.last); else await newProject('cube');
  await loadPlugins(pluginAPI, toast); renderPluginPanels(); await loadWS(); wireMcp(); wireFileDrop(); wireTips();
  let files = []; if (window.whisk?.startupFiles) { files = await window.whisk.startupFiles(); window.whisk.onOpenPaths(openPaths); } $('#loading').remove();
  if (await K.exportJob()) { await K.runExportJob(exportJob); return; }   // started by Kitchen Easy Import (docs/EXPORT_JOBS.md): no start window
  if (files.length) setTimeout(() => openPaths(files), 300); else if (s.showSplash !== false) openSplash(); else maybeTour();
  firstRunQuestions();
  window.addEventListener('beforeunload', (e) => { if (COL && !(COL._fresh && !DIRTY)) store.saveCollection(COL); if (DIRTY) writeRecovery(); if (!window.whisk && DIRTY) { e.preventDefault(); e.returnValue = ''; } });
  if (window.whisk?.onCloseRequest) window.whisk.onCloseRequest(onCloseRequest); startAutosave();
  window.__whisk = { Layout, WS: () => WS, THEME: () => THEME, importThemeFile, showPanel, firstRunQuestions, newWorkspace, renameWorkspace, deleteWorkspace, resetPanels, allWorkspaces, useCollection, recoverSession, writeRecovery, onCloseRequest, newProject, openSplash, startTour, applyTheme, ME, openDocs, setInteraction, useWorkspace, openTexEditor, saveDoc, saveDocAs, PLUGINS, pluginAPI, E, COL: () => COL, openAny, saveWsk, exportAs, quickExport, encodeWsk, decodeWsk, TEX, bakePiece, exportPieceGLB, exportLibraryGLB, makeVariants, openPixelEditor, prefabById, toast, setKit, setLook, askLook };
}
boot().catch(e => { console.error(e); const l = $('#loading'); if (l) l.textContent = 'Error: ' + e.message; });
