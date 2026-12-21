// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Scene panel (Godot's scene tree / Blender's outliner / After Effects' layers), the Assets panel and the History panel.
import { $, $$, esc, menu, menuAt, toast, ask, choose, SET } from './ui.js';
import { menu as menuUI } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, obj, children, roots, select, is2D, GODOT_TYPE, checkpoint, markDirty, makeObject, addObject, deleteObject, renameObject, reparent, objectPath, BLOBS, jumpHistory, currentAnim } from './core/doc.js';
import { clone, newId } from './core/anim.js';
import { innerIndex, SOLO, setSolo, isCharacter } from './viewport.js';
import { writeValue, effectiveValue, insertTransformKeys } from './edit.js';

const open = new Set();      // expanded rows: object ids and "id|innerKey"
// ---------------------------------------------------------------- Scene
export function initScene(host) {
  host.innerHTML = `<div class="ptool"><button class="icb" data-add title="Add a node: an empty Node3D or Node2D to group and move things together, or import files">${ic('plus', 14)}<span>Add</span> ▾</button><input class="pfilter" placeholder="Filter nodes" title="Show only the nodes whose name contains this text"></div><div class="tree" data-doc="scene-panel"></div>`;
  $('[data-add]', host).onclick = (e) => addMenu(e.currentTarget);
  $('.pfilter', host).oninput = () => renderScene(host);
  const re = () => renderScene(host); on('change', re); on('select', re); on('instance', re); on('solo', re);
  renderScene(host);
}
export function addMenu(btn) {
  menuAt(btn, [
    ['Node3D (empty 3D group)', () => addEmpty('node3d'), '', false, false, 'axis-3d'], ['Node2D (empty 2D group)', () => addEmpty('node2d'), '', false, false, 'circle-dot'], null,
    ['Camera3D (Director)', () => addEmpty('camera3d'), '', false, false, 'video'], ['Camera2D (Director)', () => addEmpty('camera2d'), '', false, false, 'scan'], null,
    ['Spat (mascot) 3D: low-poly, rigged', () => addMascotUI('3d'), '', false, false, 'person-standing'], ['Spat (mascot) 2D: vector puppets', () => addMascotUI('2d'), '', false, false, 'image'], ['Spat 2D placed in the 3D scene', async () => { const o = await addMascotUI('2d'); if (o) (await import('./director.js')).placeIn3D(o); }, '', false, false, 'box'],
    ...EXTRAS.filter(x => SET['extra_' + x[0]] ?? (x[0] === 'faber' && SET.extra_ratchet)).map(([k, label, icon]) => [label, () => addExtra(k), '', false, false, icon]), null,
    ['Import a model or picture…', () => emit('import'), 'Ctrl+I', false, false, 'file-input']]);
}
// extra characters, unlocked in Preferences ▸ General (files in assets/extras/, CC0)
const EXTRAS = [['faber', 'Faber 2D: side-scroller test character', 'image'], ['male', 'Base mesh 3D: male (MakeHuman)', 'person-standing'], ['female', 'Base mesh 3D: female (MakeHuman)', 'person-standing']];
async function addExtra(k) {
  try { const file = k === 'faber' ? 'faber.skit' : `base-mesh-${k}.skit`, bytes = new Uint8Array(await (await fetch(new URL('../assets/extras/' + file, import.meta.url))).arrayBuffer());
    const K = await import('./kits.js'), { setDim } = await import('./viewport.js'), { easyTree } = await import('./mascot.js'); setDim(k === 'faber' ? '2d' : '3d'); checkpoint('Add ' + (k === 'faber' ? 'Faber' : 'base mesh'));
    const r = K.importCharacterKit(K.readKit(bytes), { withAnims: true }), o = r.roots[0]; if (!o) throw new Error('the file is empty');
    const mine = (n) => P.doc.anims.filter(a => a.owner === o.id || a.tracks.some(t => t.path.startsWith(objectPath(o)))).map(a => a.name).find(x => x === n || x.replace(/ \d+$/, '') === n) || n;
    P.doc.anims.filter(a => a.tracks.some(t => t.path.startsWith(objectPath(o) + '/') || t.path.startsWith(objectPath(o) + ':'))).forEach(a => { a.owner = o.id; });
    easyTree(o.id, k === 'faber' ? { idle: mine('Idle'), walk: mine('Walk'), run: mine('Run'), oneshots: [{ anim: mine('Punch'), cond: 'attack', back: true }, { anim: mine('Jump'), cond: 'jump', back: true }] } : { idle: mine('Idle'), walk: mine('Walk'), run: mine('Run'), oneshots: [{ anim: mine('Wave'), cond: 'wave', back: true }] });
    markDirty('objects'); markDirty('anim'); select(o.id);
    toast(k === 'faber' ? 'Faber is in the scene, rigged, with the Side-view Humanoid animations and an Animation Tree. Its body parts are separate pictures named after their bones: Assets ▸ … ▸ Replace with another file swaps one for your own drawing.'
      : `The ${k} base mesh is in the scene, rigged (fingers included) with Idle, Walk, Run, Wave and Sit Floor and an Animation Tree: press Space to play.`); }
  catch (e) { toast('Could not add it: ' + e.message, 'warn'); }
}
async function addMascotUI(dim) {
  try { const { addMascot } = await import('./mascot.js'); const o = await addMascot(dim); toast(`Spat (${dim.toUpperCase()}) is in the scene with Spat Idle, Wave, Walk and Run, and an Animation Tree to learn with: press Space to play. Its face is ${dim === '2d' ? 'the Face swap group' : 'Body/FacePlane'}: pick Happy or Smiley in the Inspector`); return o; }
  catch (e) { toast('Could not add the mascot: ' + e.message, 'warn'); }
}
export { addMascotUI };
export function addEmpty(type) {
  checkpoint('Add node'); const sel = P.sel && !P.sel.inner ? obj(P.sel.id) : null; const parent = sel && is2D(sel) === (type === 'node2d' || type === 'camera2d') && !/model|camera|gridmap/.test(sel.type) ? sel.id : null;
  const o = addObject(makeObject(type, { node2d: 'Node2D', camera3d: 'Camera3D', camera2d: 'Camera2D' }[type] || 'Node3D'), parent); if (parent) open.add(parent);
  if (type === 'camera3d') { o.props.position = [0, 1.6, 6]; } if (type === 'camera2d') { const [cw, ch] = P.doc.view?.canvas || [1152, 648]; o.props.position = [cw / 2, ch / 2]; }
  markDirty('objects'); select(o.id);
}
function renderScene(host) {
  const tree = $('.tree', host); if (!tree || !P.doc) return; const f = ($('.pfilter', host).value || '').toLowerCase(); const rows = [];
  const walk = (list, depth) => { for (const o of list) {
    const kids = children(o.id), idx = innerIndex(o), hasInner = !!(idx && idx.size), exp = open.has(o.id);
    if (!f || o.name.toLowerCase().includes(f)) rows.push({ o, depth, expandable: kids.length || hasInner, exp });
    if (exp || f) { walk(kids, depth + 1); if (hasInner && exp) innerRows(o, idx, depth + 1, rows, f); }
  } };
  // a kit slot picked in the Kits panel scopes the scene to that character: the others are not listed (nor selectable)
  const solo = SOLO.id && obj(SOLO.id); walk(solo ? roots().filter(o => o.id === solo.id || !isCharacter(o)) : roots(), 0);
  if (!rows.length) { tree.innerHTML = `<div class="hint pad">${P.doc.objects.length ? 'No node matches the filter.' : 'The scene is empty. Import a model (.glb, .gltf, .fbx, .wsk) or a picture (.png, .ora) with File ▾ › Import, or drop files on the window.'}</div>`; return; }
  const anim = currentAnim(); const animated = new Set(); if (anim) for (const tr of anim.tracks) animated.add(tr.path.split(':')[0]);
  tree.innerHTML = rows.map((r, i) => {
    if (r.inner) { const sel = P.sel?.id === r.o.id && P.sel.inner === r.key; const ap = animated.has(objectPath(r.o) + '/' + r.key);
      return `<div class="trow inner ${sel ? 'sel' : ''}" data-i="${i}" style="--d:${r.depth}"><i class="tw ${r.expandable ? '' : 'none'}" data-tw>${r.expandable ? ic(r.exp ? 'chevron-down' : 'chevron-right', 12) : ''}</i>${ic(r.icon, 13)}<span class="nm">${esc(r.label)}</span>${ap ? `<span class="dot" title="Animated in “${esc(anim.name)}”"></span>` : ''}<span class="ty">${esc(r.type)}</span></div>`; }
    const o = r.o, sel = (P.sel?.id === o.id && !P.sel.inner) || MULTI.has(o.id), vis = effectiveValue({ obj: o, inner: '' }, 'visible') !== false, ap = animated.has(objectPath(o));
    const icon = { model: 'box', sprite: 'image', node2d: 'circle-dot', camera3d: 'video', camera2d: 'scan', gridmap: 'grid-3x3', audio: 'volume-2' }[o.type] || 'axis-3d';
    return `<div class="trow ${sel ? 'sel' : ''}" data-i="${i}" style="--d:${r.depth}" draggable="true"><i class="tw ${r.expandable ? '' : 'none'}" data-tw>${r.expandable ? ic(r.exp ? 'chevron-down' : 'chevron-right', 12) : ''}</i>${ic(icon, 14, `style="color:${is2D(o) ? '#8fb6ff' : '#e8a16a'}"`)}<span class="nm">${esc(o.name)}</span>${ap ? `<span class="dot" title="Animated in “${esc(anim.name)}”"></span>` : ''}<span class="ty">${esc(GODOT_TYPE[o.type])}</span><i class="eye ${vis ? '' : 'off'}" data-eye title="Show or hide (the visible property: keyed if it is animated)">${ic(vis ? 'eye' : 'eye-off', 13)}</i></div>`;
  }).join('');
  if (solo) { tree.insertAdjacentHTML('afterbegin', `<div class="solobar" title="The Kits panel shows only this character (other characters are hidden in the viewport and here; exports still include them)">${ic('users', 13)} Kit: <b>${esc(solo.name)}</b><span class="spacer"></span><button class="ghost icb" data-soloall>${ic('eye', 12)} Show all</button></div>`); $('[data-soloall]', tree).onclick = () => setSolo(null); }
  $$('.trow', tree).forEach(el => {
    const r = rows[+el.dataset.i];
    el.onclick = (e) => { if (e.target.closest('[data-tw]')) { const k = r.inner ? r.o.id + '|' + r.key : r.o.id; open.has(k) ? open.delete(k) : open.add(k); renderScene(host); return; }
      if (e.target.closest('[data-eye]')) { checkpoint('Visibility'); const t = { obj: r.o, inner: '' }; writeValue(t, 'visible', !(effectiveValue(t, 'visible') !== false)); markDirty('props'); emit('props'); return; }
      // Ctrl / Shift + click picks several nodes (for Paste 3D flags); a plain click picks one
      if (!r.inner && (e.ctrlKey || e.metaKey || e.shiftKey)) { if (P.sel?.id && !P.sel.inner) MULTI.add(P.sel.id); MULTI.has(r.o.id) && MULTI.size > 1 ? MULTI.delete(r.o.id) : MULTI.add(r.o.id); select(r.o.id); return; }
      MULTI.clear(); kitFollow(r.o); select(r.o.id, r.inner ? r.key : ''); };
    el.ondblclick = (e) => { if (!r.inner && e.target.closest('.nm')) renameDialog(r.o); };
    el.oncontextmenu = (e) => { e.preventDefault(); if (!r.inner && MULTI.size > 1 && MULTI.has(r.o.id)) return multiMenu(e); MULTI.clear(); select(r.o.id, r.inner ? r.key : ''); nodeMenu(e, r.o, r.inner ? r.key : ''); };
    if (!r.inner) {
      el.ondragstart = (e) => { e.dataTransfer.setData('text/spatula-node', r.o.id); e.dataTransfer.effectAllowed = 'move'; };
      el.ondragover = (e) => { if (e.dataTransfer.types.includes('text/spatula-node')) { e.preventDefault(); el.classList.add('over'); } };
      el.ondragleave = () => el.classList.remove('over');
      el.ondrop = (e) => { el.classList.remove('over'); const id = e.dataTransfer.getData('text/spatula-node'); if (!id || id === r.o.id) return; e.preventDefault(); const o = obj(id); checkpoint('Move node');
        if (!reparent(o, r.o.type === 'model' ? r.o.parent : r.o.id)) { P.undo.pop(); return toast(is2D(o) !== is2D(r.o) ? '2D nodes go under 2D nodes, 3D nodes under 3D nodes (as in Godot)' : 'A node cannot go inside itself', 'warn'); } open.add(r.o.id); markDirty('objects'); };
    }
  });
  tree.ondragover = (e) => { if (e.dataTransfer.types.includes('text/spatula-node') && e.target === tree) e.preventDefault(); };
  tree.ondrop = (e) => { if (e.target !== tree) return; const o = obj(e.dataTransfer.getData('text/spatula-node')); if (!o || !o.parent) return; e.preventDefault(); checkpoint('Move node'); reparent(o, null); markDirty('objects'); };
}
function innerRows(o, idx, depth, rows, f) {
  // a model's own nodes and bones, as Godot would show them after importing the file
  const byParent = new Map(); for (const [k, e] of idx) { const p = e.parent || ''; if (!byParent.has(p)) byParent.set(p, []); byParent.get(p).push([k, e]); }
  const walk = (parent, d) => { for (const [k, e] of byParent.get(parent) || []) {
    const kids = byParent.has(k), id = o.id + '|' + k, exp = open.has(id); const icon = e.kind === 'bone' || e.kind === 'bone2d' ? 'bone' : e.kind === 'mesh' ? 'box' : e.kind === 'skeleton' ? 'person-standing' : 'circle-dot';
    if (!f || e.label.toLowerCase().includes(f)) rows.push({ o, inner: true, key: k, label: e.label, depth: d, icon, expandable: kids, exp, type: e.kind === 'bone2d' ? 'Bone2D' : e.kind === 'bone' ? 'Bone' : e.kind === 'mesh' ? 'MeshInstance3D' : e.kind === 'skeleton' ? 'Skeleton3D' : 'Node3D' });
    if (exp || f) walk(k, d + 1);
  } };
  walk('', depth);
}
async function renameDialog(o) { const r = await ask('Rename node', [{ label: 'Name', value: o.name }], 'Rename'); if (r && r[0].trim()) { checkpoint('Rename'); renameObject(o, r[0].trim()); markDirty('objects'); } }
export function duplicateNode(o) {
  checkpoint('Duplicate'); const map = new Map(); const copyTree = (src, parent) => { const c = clone(src); c.id = newId('o'); map.set(src.id, c.id); addObject(c, parent); for (const k of children(src.id)) copyTree(k, c.id); return c; };
  const c = copyTree(o, o.parent); markDirty('objects'); select(c.id); return c;
}
/** picking a character in the Scene panel while the kit view shows another one: the kit view follows (only here, never from a viewport click) */
function kitFollow(o) { if (!SOLO.id) return; let t = o; while (t?.parent) t = obj(t.parent); if (t && t.id !== SOLO.id && isCharacter(t)) setSolo(t.id); }
const MULTI = new Set(); let FLAGS_MOD = null; import('./director.js').then(m => { FLAGS_MOD = m; }); const FLAGS_COPIED = () => !!FLAGS_MOD?.flagClip();
/** right-click on several picked nodes: the 3D flags go to the 2D actors among them (3D characters are skipped) */
async function multiMenu(e) { const D = await import('./director.js'), list = [...MULTI].map(obj).filter(Boolean), two = list.filter(o => is2D(o) && !/camera/.test(o.type)), c = D.flagClip();
  menuUI(e, [[c ? `Paste 3D flags of ${c.from} (${two.length} 2D actor${two.length === 1 ? '' : 's'})` : 'Paste 3D flags (copy them first: right-click a 2D actor ▸ Copy 3D flags)', () => D.pasteFlags(list), '', !c || !two.length, false, 'clipboard-paste'],
    [`Place in 3D Scene (${two.filter(o => !o.in3d).length} 2D actor${two.filter(o => !o.in3d).length === 1 ? '' : 's'})`, async () => { checkpoint('Place in 3D scene'); for (const o of two) if (!o.in3d) await D.placeIn3D(o, true); }, '', !two.some(o => !o.in3d), false, 'box'], null,
    ['Pick only this one', () => { MULTI.clear(); emit('select'); }, '', false, false, 'mouse-pointer']]); }
export function nodeMenu(e, o, inner, extra = []) {
  const menu = (ev, items) => menuUI(ev, extra.length ? [...items, null, ...extra] : items);   // extra: the viewport's bone display items
  if (inner) return menu(e, [['Insert keys (position, rotation, scale)', () => { checkpoint('Insert keys'); insertTransformKeys({ obj: o, inner }); markDirty('anim'); emit('keys'); }, 'K', !currentAnim(), false, 'key-round'],
    ['Reset pose', () => { checkpoint('Reset pose'); if (o.nodes) delete o.nodes[inner]; markDirty('props'); }, '', !o.nodes?.[inner], false, 'rotate-ccw'],
    ['Copy path', () => navigator.clipboard?.writeText(objectPath(o) + '/' + inner).then(() => toast('Path copied')), '', false, false, 'clipboard-copy']]);
  const top = (() => { let c = o; while (c.parent && obj(c.parent)) c = obj(c.parent); return c; })();
  menu(e, [
    [`Show only ${top.name} (Kits view)`, async () => { const V = await import('./viewport.js'); V.setSolo(top.id); select(o.id); }, '', false, false, 'focus'],
    ...(is2D(top) && !/camera/.test(top.type) ? (top.in3d ? [['3D flags… (billboard, depth, alpha cut…)', async () => (await import('./director.js')).flagsDialog(top), '', false, false, 'sliders-horizontal'],
      ['Copy 3D flags', async () => (await import('./director.js')).copyFlags(top), '', false, false, 'clipboard-copy'], ['Paste 3D flags', async () => (await import('./director.js')).pasteFlags([top]), '', !FLAGS_COPIED(), false, 'clipboard-paste'],
      ['Back to the 2D canvas only', async () => (await import('./director.js')).removeFrom3D(top), '', false, false, 'undo-2']]
      : [['Add to the 3D scene (Sprite3D; or drag it onto the 3D view)', async () => (await import('./director.js')).placeIn3D(top), '', false, false, 'box'], ['Paste 3D flags (places it in 3D)', async () => (await import('./director.js')).pasteFlags([top]), '', !FLAGS_COPIED(), false, 'clipboard-paste']]) : []),
    ['Rename…', () => renameDialog(o), 'F2', false, false, 'pencil'], ['Duplicate', () => duplicateNode(o), 'Ctrl+D', false, false, 'copy'],
    ['Insert keys (position, rotation, scale)', () => { checkpoint('Insert keys'); insertTransformKeys({ obj: o, inner: '' }); markDirty('anim'); emit('keys'); }, 'K', !currentAnim(), false, 'key-round'],
    ['Reset pose of the bones', () => { checkpoint('Reset pose'); delete o.nodes; markDirty('props'); }, '', !o.nodes, false, 'rotate-ccw'],
    ['Move to the top level', () => { checkpoint('Move node'); reparent(o, null); markDirty('objects'); }, '', !o.parent, false, 'arrow-up-to-line'],
    ['Copy path', () => navigator.clipboard?.writeText(objectPath(o)).then(() => toast('Path copied: ' + objectPath(o))), '', false, false, 'clipboard-copy'], null,
    ['Delete', () => deleteNodeAsk(o), 'Del', false, false, 'trash-2']]);
}
export async function deleteNodeAsk(o) {
  const base = objectPath(o), mine = (t) => t.path === base || t.path.startsWith(base + '/') || t.path.startsWith(base + ':'), whole = P.doc.anims.filter(a => a.tracks.length && a.tracks.every(mine)).length;
  const kids = children(o.id).length, tracks = P.doc.anims.reduce((n, a) => n + a.tracks.filter(t => t.path === objectPath(o) || t.path.startsWith(objectPath(o) + '/') || t.path.startsWith(objectPath(o) + ':')).length, 0);
  // a model or a whole character always asks (a stray Delete key must not throw away an imported, rigged character)
  const big = o.type === 'model' || (!o.parent && kids) || o.rig3d || o.rig?.bones?.length;
  if ((kids || tracks || big) && (await choose(`Delete “${o.name}”?`, `${o.type === 'model' ? 'The model leaves the scene (its file stays in Assets). ' : ''}${kids ? `Its ${kids} child node${kids > 1 ? 's go' : ' goes'} too. ` : ''}${tracks ? `${tracks} animation track${tracks > 1 ? 's' : ''} that move it will be removed${whole ? `, and ${whole} animation${whole > 1 ? 's' : ''} that only move${whole > 1 ? '' : 's'} it will be deleted` : ''}. ` : ''}Ctrl+Z brings everything back.`, [['cancel', 'Cancel'], ['del', 'Delete', true]])) !== 'del') return;
  checkpoint('Delete'); const gone = deleteObject(o); markDirty('objects'); if (gone) { markDirty('anim'); toast(`Deleted “${o.name}” and ${gone} animation${gone > 1 ? 's' : ''} that only moved it (Ctrl+Z brings them back)`); } emit('select');
}

// ---------------------------------------------------------------- Assets
export function initAssets(host) {
  host.innerHTML = `<div class="ptool"><button class="icb" data-imp title="Import files into the project (Ctrl+I): .glb .gltf .fbx .wsk models, .png pictures, layered .psd .procreate .ai .ora pictures (layers and groups kept), .wav .ogg .mp3 sounds">${ic('file-input', 14)}<span>Import…</span></button><span class="spacer"></span><button class="icb" data-unused title="Remove every file that nothing in the scene or the animations uses (makes the project file smaller)">${ic('brush-cleaning', 14)}<span>Remove unused</span></button></div><div class="afilt" data-doc="assets-panel"><select data-afilt title="Show every file of the project, or only the files the selected character uses (its pictures, model and face pictures)"><option value="all">All files</option><option value="char">Files of the selected character</option></select></div><div class="alist" data-doc="assets-panel"></div><div class="dropzone small" data-drop>${ic('upload', 14)} <b>Drop files here</b><span>models, pictures, layered .ora, sounds</span></div>`;
  $('[data-imp]', host).onclick = () => emit('import'); $('[data-drop]', host).onclick = () => emit('import');
  $('[data-unused]', host).onclick = async () => { const ids = Object.entries(P.doc?.assets || {}).filter(([id, a]) => a.kind !== 'video' && !usedBy(id).total).map(([id]) => id);
    if (!ids.length) return toast('Every file is in use');
    if ((await choose(`Remove ${ids.length} unused file${ids.length > 1 ? 's' : ''}?`, ids.map(id => esc(P.doc.assets[id].name)).join(', ') + '<br>Ctrl+Z brings them back.', [['cancel', 'Cancel'], ['del', 'Remove', true]])) !== 'del') return;
    checkpoint('Remove unused files'); for (const id of ids) delete P.doc.assets[id]; markDirty('assets'); toast(`Removed ${ids.length} file${ids.length > 1 ? 's' : ''}`); };
  $('[data-afilt]', host).onchange = (e) => { AFILT = e.target.value; renderAssets(host); };
  const re = () => renderAssets(host); on('change', re); on('select', re); on('instance', () => setTimeout(re, 300)); renderAssets(host);
}
let AFILT = 'all'; const PICS = new Map();
// the character a node belongs to: its top node (a Kits panel slot)
const charOf = (o) => { let c = o; while (c?.parent && obj(c.parent)) c = obj(c.parent); return c; };
const assetsOf = (o) => { const ids = new Set(), walk = (x) => { if (x.asset) ids.add(x.asset); for (const f of Object.values(x.faces || {})) for (const op of f.options || []) ids.add(op.asset); children(x.id).forEach(walk); }; walk(o); return ids; };
// a small picture of each file: the picture itself, or a model as it stands in the scene (rendered by the Kits panel's slot renderer)
function thumbHTML(id, a, nodes) {
  if (a.kind === 'png') { const bytes = BLOBS.get(id); if (!bytes) return ''; let u = PICS.get(id); if (!u || u.n !== bytes.length) { if (u) URL.revokeObjectURL(u.url); u = { n: bytes.length, url: URL.createObjectURL(new Blob([bytes], { type: 'image/png' })) }; PICS.set(id, u); }
    return `<img class="athumb" src="${u.url}" alt="">`; }
  if (['glb', 'gltf', 'fbx', 'wsk'].includes(a.kind) && nodes[0] && THUMB) { const url = THUMB(nodes[0], true); if (url) return `<img class="athumb" src="${url}" alt="">`; }
  return '';
}
let THUMB = null; import('./kitpanel.js').then(m => { THUMB = m.nodeThumb; });
const KIND = { glb: ['box', 'glTF binary'], gltf: ['box', 'glTF'], fbx: ['box', 'FBX'], wsk: ['box', 'Whisk kit'], png: ['image', 'Picture'], audio: ['audio-lines', 'Sound'] };
const size = (n) => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' kB';
function renderAssets(host) {
  const list = $('.alist', host); if (!list || !P.doc) return; const A = Object.entries(P.doc.assets).filter(([, a]) => a.kind !== 'video');   // the Mocap clip is kept with the project, not listed
  if (!A.length) { list.innerHTML = `<div class="hint pad">No files yet. Everything you import is kept inside the project file, so a .spat can be sent to a friend.</div>`; return; }
  const sel = P.sel && obj(P.sel.id), ch = sel && charOf(sel), mine = AFILT === 'char' && ch ? assetsOf(ch) : null;
  const fs = list.parentElement.querySelector('[data-afilt]'); if (fs) { fs.value = AFILT; fs.options[1].textContent = ch ? `Files of ${ch.name}` : 'Files of the selected character (select one)'; }
  const shown = mine ? A.filter(([id]) => mine.has(id)) : A;
  if (!shown.length) { list.innerHTML = `<div class="hint pad">${ch ? `${esc(ch.name)} uses no files.` : 'Select a character to see its files.'}</div>`; return; }
  list.innerHTML = shown.map(([id, a]) => { const k = KIND[a.kind] || ['file', a.kind]; const nodes = usedBy(id).nodes, u = nodes.length, owners = [...new Set(nodes.map(n => charOf(n)?.name).filter(Boolean))], th = thumbHTML(id, a, nodes);
    return `<div class="lrow" data-id="${id}" draggable="true" title="${esc(a.name)}${owners.length ? ` (used by ${esc(owners.join(', '))})` : ''}: drag it onto the viewport, or double-click, to add it to the scene">${th || ic(k[0], 15)}<span class="ln"><b class="nm">${esc(a.name)}</b><span class="muted">${k[1]} · ${size(a.size || BLOBS.get(id)?.length || 0)}${a.meta?.pieces ? ` · ${a.meta.pieces.length} piece${a.meta.pieces.length > 1 ? 's' : ''}` : ''}${a.meta?.clips ? ` · ${a.meta.clips} animation${a.meta.clips > 1 ? 's' : ''}` : ''}${u ? ` · ${owners.length === 1 && owners[0] !== a.name.replace(/\.[^.]+$/, '') ? `in ${esc(owners[0])}` : owners.length > 1 ? `in ${owners.length} characters` : `used ${u}×`}` : ' · unused'}</span></span><i class="act" data-del title="Remove from the project">${ic('trash-2', 14)}</i><i class="act" data-more title="More">${ic('ellipsis', 14)}</i></div>`; }).join('');
  $$('.lrow', list).forEach(el => { const id = el.dataset.id, a = P.doc.assets[id];
    el.ondblclick = () => emit('add-asset', id);
    el.ondragstart = (e) => { e.dataTransfer.setData('text/spatula-asset', id); e.dataTransfer.effectAllowed = 'copy'; };
    const m = (e) => { e.preventDefault(); menu(e, [['Add to the scene', () => emit('add-asset', id), '', a.kind === 'audio', false, 'plus'], ['Replace with another file…', () => replaceAsset(id), '', !['png', 'glb', 'gltf', 'fbx'].includes(a.kind), false, 'replace'], ['Rename…', async () => { const r = await ask('Rename file', [{ label: 'Name', value: a.name }]); if (r && r[0].trim()) { checkpoint('Rename file'); a.name = r[0].trim(); markDirty('assets'); } }, '', false, false, 'pencil'], null,
      ['Remove from the project', () => removeAsset(id), '', false, false, 'trash-2']]); };
    el.oncontextmenu = m; $('[data-more]', el).onclick = m; $('[data-del]', el).onclick = (e) => { e.stopPropagation(); removeAsset(id); }; });
}
/** swap a file's contents for another file (say, a redrawn body part from Illustrator): every node using it updates, bones and animations stay */
async function replaceAsset(id) {
  const a = P.doc.assets[id], { fileDialog, NATIVE } = await import('./ui.js'), ext = a.kind === 'png' ? ['png'] : a.kind === 'fbx' ? ['fbx'] : ['glb'];
  const r = await fileDialog({ title: `Replace “${a.name}”`, filters: [[a.kind === 'png' ? 'PNG picture' : '3D model', ext]] }); if (r.cancel || r.unsupported) return;
  const f = { bytes: r.path ? await NATIVE.readFile(r.path) : new Uint8Array(await r.file.arrayBuffer()) };
  checkpoint('Replace file'); BLOBS.set(id, f.bytes); a.size = f.bytes.length;
  if (a.kind === 'png') { const im = await createImageBitmap(new Blob([f.bytes], { type: 'image/png' })), was = [a.meta?.w, a.meta?.h]; a.meta = { ...(a.meta || {}), w: im.width, h: im.height };
    if (was[0] && (was[0] !== im.width || was[1] !== im.height)) toast(`The new picture is ${im.width}×${im.height} (the old one was ${was[0]}×${was[1]}): a puppet mesh fits the old outline until you press Bind weights / Make puppet mesh again`, 'warn'); }
  a.rev = (a.rev || 0) + 1; if (a.kind !== 'png') (await import('./io/models.js')).clearModelCache(id); markDirty('objects'); markDirty('assets'); emit('asset-replaced', id); toast(`“${a.name}” replaced: every node using it shows the new file`);
}
/** what uses a file: nodes made from it, and sound keys that play it */
function usedBy(id) { const nodes = P.doc.objects.filter(o => o.asset === id); let keys = 0; for (const a of P.doc.anims) for (const tr of a.tracks) if (tr.type === 'audio') keys += tr.keys.filter(k => k.stream === id).length; return { nodes, keys, total: nodes.length + keys }; }
/** remove a file; when nodes use it, offer to delete them too (with their animations' tracks) */
async function removeAsset(id) {
  const a = P.doc.assets[id]; if (!a) return; const u = usedBy(id), roots = u.nodes.filter(o => !o.parent || !u.nodes.some(x => x.id === o.parent));
  if (u.total) { const what = [roots.length ? `${roots.length} node${roots.length > 1 ? 's' : ''} (${roots.slice(0, 5).map(o => esc(o.name)).join(', ')}${roots.length > 5 ? '…' : ''})` : '', u.keys ? `${u.keys} sound key${u.keys > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ');
    if ((await choose(`“${a.name}” is in use`, `${what} use${u.total === 1 ? 's' : ''} it. Remove ${u.total === 1 ? 'that' : 'them'} too? Ctrl+Z brings everything back.`, [['cancel', 'Cancel'], ['del', 'Remove all', true]])) !== 'del') return; }
  else if ((await choose(`Remove “${a.name}” from the project?`, 'Ctrl+Z brings it back.', [['cancel', 'Cancel'], ['del', 'Remove', true]])) !== 'del') return;
  checkpoint('Remove file'); for (const o of roots) if (obj(o.id)) deleteObject(o);
  for (const x of P.doc.anims) for (const tr of x.tracks) if (tr.type === 'audio') tr.keys = tr.keys.filter(k => k.stream !== id);
  delete P.doc.assets[id]; markDirty('objects'); markDirty('anim'); markDirty('assets'); toast(`Removed “${a.name}”`);
}

// ---------------------------------------------------------------- History (every step you can undo, like Photoshop)
export function initHistory(host) {
  host.innerHTML = `<div class="hlist" data-doc="history"></div>`; const re = () => {
    const L = $('.hlist', host); const items = [...P.undo.map((s, i) => ({ label: s.label, i })), { label: 'Now', i: P.undo.length, now: true }];
    L.innerHTML = `<div class="hint">Click a step to go back to it (Ctrl+Z / Ctrl+Shift+Z step by step). The list keeps the last 80 steps.</div>` + items.map(s => `<div class="hrow ${s.now ? 'now' : ''}" data-h="${s.i}">${ic(s.now ? 'circle-dot' : 'history', 12)} ${esc(s.label)}</div>`).join('') + P.redo.slice().reverse().map(s => `<div class="hrow redo">${ic('redo-2', 12)} ${esc(s.label)}</div>`).join('');
    $$('[data-h]', L).forEach(r => r.onclick = () => { if (!r.classList.contains('now')) jumpHistory(+r.dataset.h); }); L.scrollTop = L.scrollHeight; };
  on('history', re); re();
}
