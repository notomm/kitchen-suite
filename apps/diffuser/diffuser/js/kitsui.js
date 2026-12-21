// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Kits panel (Effects · Scenes · Media) and the "My effects" slots of the Quick FX gallery. Compact slots like Whisk's
// and Spatula's kit panels: a small thumbnail and a name, right-click for Rename / Delete; the data lives in kits.js.
import { $, $$, h, esc, icon, toast, ask, menu, openDialog, confirmBox } from './ui.js';
import { bus, S } from './state.js';
import { P, node } from './doc.js';
import { bridge } from './bridge.js';
import { kitList, kitRemove, kitRename, saveEffect, applyEffect, saveWorld, applyWorld, exportKit, importKit, thumbOf } from './kits.js';
import { select, viewportApi } from './viewport.js';
import { spriteThumb } from './sprites.js';
import { spriteTexture } from './particles.js';

const TYPE_ICON = { GPUParticles3D: 'sparkles', GasVolume3D: 'flame', FluidDomain3D: 'droplets', Node3D: 'boxes' };
const viewportThumb = () => { const c = viewportApi.renderer?.domElement; return c ? thumbOf(c, 128) : null; };
async function effectThumb(ids) {
  for (const id of ids) { const n = node(id); const all = n ? [n, ...n.children.map(node)] : [];
    for (const m of all) { const t = m?.props?.material?.texture; if (m?.type === 'GPUParticles3D' && t) { try { const c = await spriteThumb(t, 48, spriteTexture); return c.toDataURL(); } catch { /* next */ } } } }
  return null;
}
const slotThumb = (it, fallbackIcon) => it.thumb ? `<img src="${esc(it.thumb)}" alt="">` : `<span style="color:${esc(it.color || 'var(--acc)')}">${icon(TYPE_ICON[(it.types || []).find((t) => t !== 'Node3D')] || TYPE_ICON[it.types?.[0]] || fallbackIcon)}</span>`;
function slotMenu(e, kind, it, extra = []) {
  e.preventDefault();
  menu(e, [...extra, ['Rename…', async () => { const r = await ask('Rename', [{ key: 'name', label: 'Name', type: 'text', value: it.name }]); if (r?.name) kitRename(kind, it.id, r.name); }, '', 0, 0, 'pencil'],
    ['Delete', async () => { if (await confirmBox('Delete from the kit?', `<b>${esc(it.name)}</b> leaves the kit on this computer. Scenes that used it keep their copy.`, 'Delete')) kitRemove(kind, it.id); }, '', 0, 0, 'trash-2']]);
}

// ---------- Effect kit slots (Quick FX gallery and Kits › Effects) ----------
export async function saveSelectionAsEffect() {
  const ids = S.sel.slice(); if (!ids.length) { toast('Select an effect (or the group holding its layers) first.', 'warn'); return; }
  const first = node(ids[0]); const r = await ask('Save to the Effect kit', [{ key: 'name', label: 'Name', type: 'text', value: first?.name || 'Effect' }], { expl: 'The selected nodes, their layers and the project sprites they use are kept on this computer, for every project.', ok: 'Save' });
  if (!r) return;
  try { const { item, skipped } = await saveEffect(ids, r.name, await effectThumb(ids)); toast(`“${esc(item.name)}” is in your Effect kit (Quick FX › My effects).${skipped ? ' Imported models were left out.' : ''}`); }
  catch (e) { toast(esc(e.message), 'warn'); }
}
export function effectSlots(host) {
  const draw = async () => {
    const L = await kitList('effects');
    host.innerHTML = L.length ? `<div class="kit-grid">${L.map((it) => `<button class="kit-slot" data-id="${it.id}" data-tip="${esc(it.name)}: click to add it to the scene. Right-click to rename or delete."><span class="kit-th">${slotThumb(it, 'wand-sparkles')}</span><span class="kit-name">${esc(it.name)}</span></button>`).join('')}</div>`
      : '<div class="muted kit-empty">No saved effects yet. Select an effect you tuned and press <b>Save selection</b>.</div>';
    $$('.kit-slot', host).forEach((b) => {
      const it = L.find((x) => x.id === b.dataset.id);
      b.onclick = () => { const made = applyEffect(it); if (made.length) select(made.map((n) => n.id)); toast(`${esc(it.name)} added.`); };
      b.oncontextmenu = (e) => slotMenu(e, 'effects', it);
    });
  };
  draw(); return draw;   // the callers redraw on bus 'kits'
}

// ---------- the Kits panel ----------
const fmtTime = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const baseName = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || p;
const dirName = (p) => String(p).replace(/[\\/][^\\/]*$/, '');
const KIND_LABEL = { image: 'Still', video: 'Video', gif: 'GIF', sequence: 'PNG frames', flipbook: 'Flipbook', engine: 'Game render' };
export function createKitsPanel(el) {
  const host = h('<div class="kits" data-doc="kits"></div>'); el.appendChild(host);
  let tab = 'effects';
  const draw = async () => {
    host.innerHTML = `<div class="kits-top"><div class="seg"><button data-t="effects" class="${tab === 'effects' ? 'on' : ''}" data-tip="Effect setups you saved: click one to add it.">${icon('wand-sparkles')}Effects</button><button data-t="worlds" class="${tab === 'worlds' ? 'on' : ''}" data-tip="Lighting and environment presets: click one to apply it.">${icon('sun-medium')}Scenes</button><button data-t="media" class="${tab === 'media' ? 'on' : ''}" data-tip="Every still, video and game render Diffuser saved.">${icon('images')}Media</button></div><span class="grow"></span><button class="icon" data-a="more" data-tip="Export or import a kit file (.dfkit)">${icon('ellipsis')}</button></div><div class="kits-body"></div>`;
    $$('[data-t]', host).forEach((b) => (b.onclick = () => { tab = b.dataset.t; draw(); }));
    $('[data-a=more]', host).onclick = (e) => menu(e, [
      [`Export the ${tab === 'worlds' ? 'Scene' : tab === 'media' ? 'Media' : 'Effect'} kit…`, () => doExport(tab), '', 0, 0, 'upload'],
      ['Import a kit file…', doImport, '', 0, 0, 'download']]);
    const body = $('.kits-body', host);
    if (tab === 'effects') drawEffects(body); else if (tab === 'worlds') drawWorlds(body); else drawMedia(body);
  };
  const drawEffects = (body) => {
    body.appendChild(h(`<div class="kits-bar"><button data-a="save" data-tip="Keep the selected effect (with its layers and sprites) for every project.">${icon('plus')}Save selection</button></div>`));
    $('[data-a=save]', body).onclick = saveSelectionAsEffect;
    const g = h('<div></div>'); body.appendChild(g); effectSlots(g);
  };
  const drawWorlds = async (body) => {
    body.appendChild(h(`<div class="kits-bar"><button data-a="save" data-tip="Keep the World as it is now: sky or HDRI, exposure and rotation, fog, ambient occlusion, reflections, GI, glow, tone mapping, plus the camera's focus.">${icon('plus')}Save current scene</button></div>`));
    $('[data-a=save]', body).onclick = async () => {
      const r = await ask('Save to the Scene kit', [{ key: 'name', label: 'Name', type: 'text', value: P.doc.name ? P.doc.name + ' light' : 'Scene' }, { key: 'floor', label: 'Floor', type: 'check', value: false, text: 'Include the floor (it collides)' }], { expl: 'Saved on this computer, for every project.', ok: 'Save' });
      if (!r) return; const it = await saveWorld(r.name, { floor: r.floor, thumb: viewportThumb(), camera: viewportApi.currentCameraNode() }); toast(`“${esc(it.name)}” is in your Scene kit.`);
    };
    const L = await kitList('worlds');
    const g = h(L.length ? `<div class="kit-grid">${L.map((it) => `<button class="kit-slot" data-id="${it.id}" data-tip="${esc(it.name)}: ${esc(worldSummary(it))}. Click to apply (one undo step)."><span class="kit-th wide">${slotThumb(it, 'sun-medium')}</span><span class="kit-name">${esc(it.name)}</span></button>`).join('')}</div>`
      : '<div class="muted kit-empty">No saved scenes yet. Light a scene, then press <b>Save current scene</b>.</div>');
    body.appendChild(g);
    $$('.kit-slot', g).forEach((b) => { const it = L.find((x) => x.id === b.dataset.id);
      b.onclick = async () => { const notes = await applyWorld(it, { camera: viewportApi.currentCameraNode() }); toast(`${esc(it.name)} applied${notes.length ? ': ' + esc(notes.join('; ')) : ''}.`, notes.length ? 'warn' : ''); };
      b.oncontextmenu = (e) => slotMenu(e, 'worlds', it); });
  };
  const drawMedia = async (body) => {
    const L = await kitList('media');
    if (!L.length) { body.appendChild(h('<div class="muted kit-empty">Renders you save (F12 › Save, videos, frames, flipbooks and game-engine renders) are listed here.</div>')); return; }
    const rows = h(`<div class="kit-list">${L.map((m) => `<div class="kit-row" data-id="${m.id}">
      <button class="kit-th media" data-a="view" data-tip="Preview">${m.thumb ? `<img src="${esc(m.thumb)}" alt="">` : icon(m.kind === 'video' ? 'film' : 'image')}</button>
      <div class="kit-meta"><b title="${esc(m.path)}">${esc(baseName(m.path))}</b><span class="muted">${esc([KIND_LABEL[m.kind] || m.kind, m.width ? `${m.width}×${m.height}` : '', m.fps && m.kind !== 'image' ? `${m.fps} fps` : '', m.frames > 1 ? `${m.frames} frames` : ''].filter(Boolean).join(' · '))}</span><span class="muted">${esc(fmtTime(m.time))}${m.effects?.length ? ' · ' + esc(m.effects.join(', ')) : ''}</span></div>
      <div class="kit-acts"><button class="icon" data-a="reveal" data-tip="Show the file in Explorer">${icon('file-search')}</button><button class="icon" data-a="folder" data-tip="Open its folder">${icon('folder-open')}</button><button class="icon" data-a="drop" data-tip="Remove from the list (the file stays)">${icon('x')}</button></div></div>`).join('')}</div>`);
    body.appendChild(rows);
    $$('.kit-row', rows).forEach((r) => { const m = L.find((x) => x.id === r.dataset.id);
      $('[data-a=view]', r).onclick = () => preview(m);
      $('[data-a=reveal]', r).onclick = async () => { if (!bridge.native) return toast('Showing files needs the desktop app.', 'warn'); if (!(await bridge.exists(m.path))) return toast('The file is not there any more (moved or deleted).', 'warn'); bridge.showInFolder(m.path); };
      $('[data-a=folder]', r).onclick = async () => { if (!bridge.native) return toast('Opening folders needs the desktop app.', 'warn'); const d = m.kind === 'sequence' || m.kind === 'engine' ? m.path : dirName(m.path); const res = await bridge.openPath(d); if (res === 'missing') toast('That folder is not there any more.', 'warn'); };
      $('[data-a=drop]', r).onclick = () => kitRemove('media', m.id); });
  };
  bus.on('kits', () => draw()); bus.on('project-loaded', () => { if (tab === 'worlds') draw(); });
  draw(); return { onShow: draw };
}
function worldSummary(it) {
  const w = it.world || {}; const p = [];
  p.push(w.background === 'hdri' ? 'HDRI' + (w.hdri?.rotation ? ` ${Math.round(w.hdri.rotation)}°` : '') : w.background === 'sky' ? 'sky' : 'colour background');
  if ((w.exposure ?? 1) !== 1) p.push(`exposure ${w.exposure}`); p.push((w.tonemap || 'aces').toUpperCase());
  for (const [k, l] of [['fog', 'fog'], ['ao', 'AO'], ['ssr', 'reflections']]) if (w[k]?.enabled) p.push(l);
  if (w.gi?.mode && w.gi.mode !== 'none') p.push(w.gi.mode.toUpperCase()); if (it.dof?.dof) p.push('depth of field'); if (it.floor) p.push('floor');
  return p.join(', ');
}
async function preview(m) {
  let body = m.thumb ? `<img src="${esc(m.thumb)}" style="max-width:100%">` : '<div class="muted">No preview.</div>'; let url = null;
  if (bridge.native && ['image', 'video', 'gif', 'flipbook'].includes(m.kind) && await bridge.exists(m.path)) {
    try { const b = await bridge.readFile(m.path); url = URL.createObjectURL(new Blob([b], { type: m.kind === 'video' ? (m.format === 'webm' ? 'video/webm' : 'video/mp4') : m.kind === 'gif' ? 'image/gif' : 'image/png' }));
      body = m.kind === 'video' ? `<video src="${url}" controls autoplay loop style="max-width:100%;max-height:60vh"></video>` : `<img src="${url}" style="max-width:100%;max-height:60vh;image-rendering:${m.width <= 512 ? 'pixelated' : 'auto'}">`; } catch { /* the thumbnail */ }
  }
  const d = openDialog(`<h3>${esc(baseName(m.path))}</h3><div class="kit-preview">${body}</div><div class="muted" style="margin:6px 0">${esc(m.path)}</div><div class="btns"><button class="primary" data-a="close">Close</button></div>`, { wide: true, onKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } } });
  const close = () => { d.close(); if (url) URL.revokeObjectURL(url); };
  $('[data-a=close]', d.card).onclick = close;
}
async function doExport(kind) {
  const data = await exportKit(kind); const label = kind === 'worlds' ? 'Scene' : kind === 'media' ? 'Media' : 'Effect';
  const p = await bridge.saveDialog({ title: `Export the ${label} kit`, defaultPath: `Diffuser ${label} kit.dfkit`, filters: [{ name: 'Diffuser kit', extensions: ['dfkit'] }] });
  if (!p) return; await bridge.writeFile(/\.dfkit$/i.test(p) ? p : p + '.dfkit', data); toast(`${label} kit exported.`);
}
async function doImport() {
  const f = await bridge.openFiles({ title: 'Import a kit', multiple: false, filters: [{ name: 'Diffuser kit', extensions: ['dfkit'] }] }); if (!f?.length) return;
  try { const r = await importKit(f[0].data); toast(`${r.added} item(s) added to your ${r.kind === 'worlds' ? 'Scene' : r.kind === 'media' ? 'Media' : 'Effect'} kit.`); } catch (e) { toast(esc(e.message), 'warn'); }
}
