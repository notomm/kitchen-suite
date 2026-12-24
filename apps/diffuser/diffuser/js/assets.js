// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Assets panel (the files imported into the project) and World panel (Godot's
// WorldEnvironment: background, ambient light, tone mapping).
import { $, $$, h, esc, icon, menu, section, numField, confirmBox, toast } from './ui.js';
import { bus, S } from './state.js';
import { bridge } from './bridge.js';
import { P, addNode, assetUsers, deleteNodes, checkpoint, markDirty } from './doc.js';
import { select } from './viewport.js';
import { kindLabel } from './inspector.js';
import { hdriSection, postSections } from './worldui.js';
import { screenSections } from './screenui.js';

let ACT = {};
export function setAssetActions(a) { ACT = a; }
let highlight = null;
export function showAsset(id) { highlight = id; bus.emit('assets-focus'); }

// textures (0.9) are used by materials, not by nodes
const imgRef = (id) => 'img:' + id;
function imageUses(id) { const r = imgRef(id); let n = 0; for (const m of Object.values(P.doc.materials || {})) if (Object.values(m.spec || {}).includes(r)) n++; for (const x of Object.values(P.doc.scene.nodes)) if (x.props?.material && !x.props.material.link && Object.values(x.props.material).includes(r)) n++; return n; }
const fontUses = (id) => Object.values(P.doc.scene.nodes).filter((x) => x.props?.mesh?.font === 'asset:' + id);
const KIND_ICON = { image: 'image', glb: 'box', gltf: 'box', obj: 'shapes', fbx: 'boxes', stl: 'triangle', ply: 'triangle', wsk: 'package', hdri: 'sun', font: 'type' };
export function createAssets(el) {
  const tb = h(`<div class="toolbar"><button data-a="import" data-tip="Import a model or scene (.blend, .wsk, .glb, .gltf, .obj, .fbx…). You can also drop files on the window." data-sc="Ctrl+I" data-doc="import">${icon('file-input')}Import…</button><span class="grow"></span><span class="muted" data-a="n"></span></div>`);
  const list = h('<div class="pane-scroll" data-doc="assets"></div>');
  el.append(tb, list);
  $('[data-a=import]', tb).onclick = () => ACT.importDialog();
  const draw = () => {
    const as = Object.values(P.doc.assets);
    $('[data-a=n]', tb).textContent = as.length ? `${as.length} file${as.length > 1 ? 's' : ''}` : '';
    list.innerHTML = '';
    if (!as.length) { list.appendChild(h(`<div class="empty-note">No imported files yet.<br>Import a <b>.blend</b>, a Whisk <b>.wsk</b> kit or a <b>.glb/.fbx/.obj</b> model, or drop it on the window.</div>`)); return; }
    for (const a of as) {
      const users = a.kind === 'image' ? imageUses(a.id) : a.kind === 'font' ? fontUses(a.id).length : assetUsers(a.id).length; const size = [...(P.blobs.get(a.id)?.values() || [])].reduce((s, d) => s + d.length, 0);
      const r = h(`<div class="tnode ${highlight === a.id ? 'sel' : ''}" data-id="${a.id}" style="height:auto;padding:5px 6px;align-items:flex-start" data-tip="Double-click to add another copy to the scene. Right-click for more." data-doc="assets">
        <span class="ic-scene" style="margin-top:1px">${icon(KIND_ICON[a.kind] || 'file')}</span>
        <span class="grow" style="min-width:0"><div class="name" style="overflow:hidden;text-overflow:ellipsis">${esc(a.name)}</div><div class="muted" style="font-size:.88em">${esc(kindLabel(a))} · ${(size / 1024).toFixed(0)} KB · ${a.kind === 'image' ? `in ${users} material${users === 1 ? '' : 's'}` : `used by ${users}`}</div></span>
      </div>`);
      list.appendChild(r);
      // a Whisk kit library: its pieces, each ready to drag into the viewport (Whisk's own workflow) or double-click
      if (a.kind === 'wsk' && a.meta?.pieces?.length > 1 || (a.kind === 'wsk' && a.meta?.library)) {
        const open = openKits.has(a.id);
        const head = h(`<div class="kit-head" data-kit="${a.id}">${icon(open ? 'chevron-down' : 'chevron-right')}Kit library · ${a.meta.pieces.length} piece${a.meta.pieces.length > 1 ? 's' : ''}</div>`);
        head.onclick = () => { open ? openKits.delete(a.id) : openKits.add(a.id); draw(); };
        list.appendChild(head);
        if (open) {
          const grid = h(`<div class="kit-pieces">${a.meta.pieces.map((pc) => `<div class="kit-piece" draggable="true" data-asset="${a.id}" data-piece="${esc(pc.id)}" data-tip="Drag into the viewport to place it on the ground, or double-click to add it at the centre.${pc.anims?.length ? ' Animations: ' + esc(pc.anims.join(', ')) : ''}">${icon('box')}<span>${esc(pc.name)}</span>${pc.anims?.length ? icon('clapperboard') : ''}</div>`).join('')}</div>`);
          grid.addEventListener('dragstart', (e) => { const t = e.target.closest('.kit-piece'); if (!t) return; e.dataTransfer.setData('application/x-diffuser-piece', JSON.stringify({ asset: t.dataset.asset, piece: t.dataset.piece })); e.dataTransfer.effectAllowed = 'copy'; });
          grid.addEventListener('dblclick', (e) => { const t = e.target.closest('.kit-piece'); if (t) placePiece(t.dataset.asset, t.dataset.piece); });
          list.appendChild(grid);
        }
      }
    }
  };
  list.addEventListener('click', (e) => { const r = e.target.closest('.tnode'); if (!r) return; highlight = r.dataset.id; select(assetUsers(r.dataset.id).map((n) => n.id)); draw(); });
  list.addEventListener('dblclick', (e) => { const r = e.target.closest('.tnode'); if (r) addCopy(r.dataset.id); });
  list.addEventListener('contextmenu', (e) => {
    const r = e.target.closest('.tnode'); if (!r) return; const a = P.doc.assets[r.dataset.id];
    menu(e, [
      [a.kind === 'hdri' ? 'Use as the world\'s HDRI' : 'Add to scene', () => addCopy(a.id), '', 0, 0, a.kind === 'hdri' ? 'sun' : 'plus'],
      ['Select the nodes that use it', () => select(assetUsers(a.id).map((n) => n.id)), '', !assetUsers(a.id).length, 0, 'mouse-pointer-2'],
      ['Reimport from the original file', () => ACT.reimport(a.id), '', !a.src || !bridge.native, 0, 'refresh-cw'],
      ['Show original file in folder', () => bridge.showInFolder(a.src), '', !a.src || !bridge.native, 0, 'folder-open'],
      ...(a.meta?.anim ? [['Animation report…', () => import('./files.js').then((F) => F.animationReport(a.name, a.meta.anim)), '', 0, 0, 'clapperboard']] : []),
      null,
      ['Remove from project', () => removeAsset(a.id), '', 0, 0, 'trash-2'],
    ]);
  });
  bus.on('doc', draw); bus.on('assets-focus', draw);
  draw();
  return { onShow: draw };
}
const openKits = new Set();
// a piece of a Whisk kit as a new node (at pos, or the centre)
export function placePiece(assetId, pieceId, pos = [0, 0, 0]) {
  const a = P.doc.assets[assetId]; const pc = a?.meta?.pieces?.find((p) => String(p.id) === String(pieceId)); if (!pc) return null;
  checkpoint(); const n = addNode('Instance', { name: pc.name.replace(/[/:]/g, '_'), pos, opts: { asset: assetId, piece: pc.id } });
  n.props.whisk = { collection: a.meta.collection || '', piece: pc.id };
  markDirty(); select([n.id]); return n;
}
function addCopy(id) {
  const a = P.doc.assets[id]; if (!a) return;
  if (a.kind === 'hdri') { import('./worldui.js').then((m) => m.useHdri('asset:' + id)); return; }   // an HDRI becomes the world's light
  if (a.kind === 'image') { toast('Textures go into materials: pick them in a material\'s texture slots (Inspector or PBR Maker).'); return; }
  checkpoint();
  const piece = a.kind === 'wsk' ? a.meta?.pieces?.[0]?.id ?? null : null;
  const n = addNode('Instance', { name: (piece != null ? a.meta.pieces[0].name : a.name.replace(/\.[^.]+$/, '')).replace(/[/:]/g, '_'), opts: { asset: id, piece } });
  markDirty(); select([n.id]);
}
async function removeAsset(id) {
  if (P.doc.assets[id]?.kind === 'image') {
    const u = imageUses(id); if (u && !(await confirmBox('Remove this texture?', `${u} material${u > 1 ? 's use' : ' uses'} it and will lose this map. You can undo this with Ctrl+Z.`, 'Remove'))) return;
    checkpoint(); const r = imgRef(id); const clear = (m) => { for (const [k, v] of Object.entries(m || {})) if (v === r) m[k] = null; };
    for (const m of Object.values(P.doc.materials || {})) clear(m.spec); for (const x of Object.values(P.doc.scene.nodes)) clear(x.props?.material);
    delete P.doc.assets[id]; markDirty(); bus.emit('materials'); toast('Texture removed from the project.'); return;
  }
  if (P.doc.assets[id]?.kind === 'font') {
    const u = fontUses(id); if (u.length && !(await confirmBox('Remove this font?', `${u.length} text${u.length > 1 ? 's use' : ' uses'} it and will change to Inter. You can undo this with Ctrl+Z.`, 'Remove'))) return;
    checkpoint(); for (const x of u) x.props.mesh.font = 'Inter-700'; delete P.doc.assets[id]; markDirty(); toast('Font removed from the project.'); return;
  }
  const users = assetUsers(id);
  if (users.length && !(await confirmBox('Remove this file from the project?', `${users.length} node(s) use it and will be deleted too. You can undo this with Ctrl+Z.`, 'Remove'))) return;
  checkpoint(); deleteNodes(users.map((n) => n.id)); delete P.doc.assets[id]; markDirty(); bus.emit('sel');
  toast('File removed from the project.');
}

// ---------- World ----------
export function createWorld(el) {
  const host = h('<div class="pane-scroll" data-doc="world"></div>'); el.appendChild(host);
  const draw = () => {
    const w = P.doc.world; host.innerHTML = '';
    const set = (k, v, soft) => { w[k] = v; markDirty(soft ? 'doc-soft' : 'doc'); };
    const bg = h(`<div>
      <div class="prop"><label data-tip="What is behind the scene in Material shading and in renders.">Background</label><select data-k="background"><option value="color" ${w.background === 'color' ? 'selected' : ''}>Colour</option><option value="sky" ${w.background === 'sky' ? 'selected' : ''}>Sky gradient</option><option value="hdri" ${w.background === 'hdri' ? 'selected' : ''}>HDRI</option></select><span></span></div>
      ${w.background === 'hdri' ? '' : w.background === 'sky' ? `<div class="prop"><label>Sky top</label><input type="color" data-k="sky_top" value="${w.sky_top}"><span></span></div><div class="prop"><label>Horizon</label><input type="color" data-k="sky_horizon" value="${w.sky_horizon}"><span></span></div>` : `<div class="prop"><label>Colour</label><input type="color" data-k="bg" value="${w.bg}"><span></span></div>`}
    </div>`);
    const amb = h(`<div><div class="prop"><label data-tip="Light that comes from everywhere, so shadows are never black.">Ambient colour</label><input type="color" data-k="ambient" value="${w.ambient}"><span></span></div>
      <div class="prop"><label>Ambient energy</label><input data-n="ambient_energy" value="${w.ambient_energy}"><span></span></div></div>`);
    const tm = h(`<div><div class="prop"><label data-tip="How bright colours are squeezed into the screen's range. ACES and AgX look like film; Linear is raw.">Tone mapping</label><select data-k="tonemap">${[['linear', 'Linear'], ['filmic', 'Filmic (neutral)'], ['aces', 'ACES'], ['agx', 'AgX']].map(([v, l]) => `<option value="${v}" ${w.tonemap === v ? 'selected' : ''}>${l}</option>`).join('')}</select><span></span></div>
      <div class="prop"><label>Exposure</label><input data-n="exposure" value="${w.exposure}"><span></span></div>
      <div class="muted" style="font-size:.9em;margin-top:4px">The background and lights show in <b>Material</b> shading (viewport header).</div></div>`);
    if (w.background === 'hdri') bg.appendChild(hdriSection());
    host.appendChild(section('Background', bg, { doc: w.background === 'hdri' ? 'world-hdri' : 'world' }));
    if (w.background === 'hdri') host.appendChild(section('Ambient light', '<div class="muted" style="font-size:.92em">The HDRI lights the scene: its Energy is the ambient light.</div>', { doc: 'world-hdri' }));
    else host.appendChild(section('Ambient light', amb, { doc: 'world' }));
    host.appendChild(section('Tone mapping', tm, { doc: 'world' }));
    const gl = h(`<div><div class="prop"><label data-tip="Bright pixels bleed light around them, like Godot's Environment › Glow. Shows in Material and Rendered shading and in renders.">Glow</label><label><input type="checkbox" data-c="glow" ${w.glow !== false ? 'checked' : ''}>On</label><span></span></div>
      <div class="prop"><label data-tip="How strong the glow is.">Intensity</label><input data-n="glow_intensity" value="${w.glow_intensity ?? 0.8}"><span></span></div>
      <div class="prop"><label data-tip="Only pixels brighter than this glow (Godot's HDR Threshold). Lower = more things glow.">Threshold</label><input data-n="glow_threshold" value="${w.glow_threshold ?? 0.9}"><span></span></div>
      <div class="prop"><label data-tip="How far the glow spreads.">Radius</label><input data-n="glow_radius" value="${w.glow_radius ?? 0.4}"><span></span></div></div>`);
    host.appendChild(section('Glow', gl, { doc: 'glow' }));
    postSections(host);
    screenSections(host);
    $('[data-c=glow]', gl).onchange = (e) => { checkpoint(); w.glow = e.target.checked; markDirty(); };
    for (const el2 of $$('[data-k]', host)) {
      const k = el2.dataset.k; let started = false;
      el2.addEventListener(el2.type === 'color' ? 'input' : 'change', () => { if (!started) { checkpoint(); started = true; } set(k, el2.value, el2.type === 'color'); if (el2.tagName === 'SELECT') draw(); });
      el2.addEventListener('change', () => { started = false; markDirty(); });
    }
    for (const el2 of $$('[data-n]', host)) numField(el2, { step: 0.02, min: 0, max: 16, decimals: 3, onStart: () => checkpoint(), onChange: (v) => set(el2.dataset.n, v, true), onEnd: () => markDirty() });
  };
  bus.on('project-loaded', draw); bus.on('doc', () => { const ae = document.activeElement; if (!(host.contains(ae) && ae.matches('input:not([type]), input[type=text], input[type=number], textarea'))) draw(); });
  draw();
  return { onShow: draw };
}
