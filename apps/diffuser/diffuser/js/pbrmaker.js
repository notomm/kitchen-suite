// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// PBR Maker (0.9): an optional add-on (Preferences › Add-ons) for authoring PBR materials. It adds a
// "Materials" workspace with two panels: the Material Library (presets, the project's materials and
// My library on disk, with search and categories; drag a material onto a mesh in the viewport, like
// Whisk's material assignment) and the Material Editor (a studio preview and every map and setting).
import { $, $$, h, esc, icon, toast, menu, ask, confirmBox, debounce } from './ui.js';
import { P, node, checkpoint, markDirty } from './doc.js';
import { bus, S, SET, setSetting, flushSettings } from './state.js';
import { bridge } from './bridge.js';
import { library, spec, addLibraryMaterial, assignMaterial, updateLibraryMaterial, materialUsers, dmatBytes, importDmat, MAT_DEFAULTS } from './pbr.js';
import { PRESETS, presetById, presetCategories, addPresetToProject } from './matpresets.js';
import { presetThumb, specThumb, renderPreview, presetMaterial, specMaterial, dmatThumb } from './matpreview.js';
import { materialEditor } from './matui.js';

export const pbrMakerOn = () => !!SET.addons?.pbrmaker;
export function setPbrMaker(on) { setSetting('addons', { ...(SET.addons || {}), pbrmaker: !!on }); return flushSettings(); }   // written now: a reload follows
export const MATERIALS_WORKSPACE = { id: 'materials', name: 'Materials', builtin: true, tip: 'PBR Maker: make and edit materials, then drag them onto meshes.', layout: {
  left: { tabs: ['matlib', 'scene'], active: 'matlib', size: 300 }, centre: { tabs: ['viewport'], active: 'viewport' },
  right: { tabs: ['mateditor', 'inspector'], active: 'mateditor', size: 340 }, bottom: { tabs: ['assets', 'animation'], active: 'assets', size: 200 } } };

// the selected material: { k: 'preset' | 'project' | 'user', id }
const sel = () => S.matSel || null;
function select(k, id) { S.matSel = { k, id }; bus.emit('matsel'); }

// ---------- My library (DiffuserData/materials) ----------
let userCache = null;   // [{ file, name, category, tags, thumb(url), liquid }]
async function userList(force = false) {
  if (userCache && !force) return userCache;
  const { zipRead, text } = await import('./zip.js'); const out = [];
  for (const f of await bridge.matList()) {
    try {
      const z = await zipRead(await bridge.matRead(f.name)); const j = JSON.parse(text(z.get('material.json')));
      const t = z.get('thumb.png'); out.push({ file: f.name, name: j.name || f.name.replace(/\.dmat$/, ''), category: j.category || 'My materials', tags: j.tags || [], liquid: j.liquid, thumb: t ? URL.createObjectURL(new Blob([t], { type: 'image/png' })) : null });
    } catch { out.push({ file: f.name, name: f.name.replace(/\.dmat$/, ''), category: 'Unreadable', tags: [], thumb: null, bad: true }); }
  }
  userCache = out.sort((a, b) => a.name.localeCompare(b.name)); return userCache;
}
// a My library file without thumb.png gets one drawn by the Material Editor's preview (kept for this session)
async function userThumb(u) {
  if (u.thumb) return u.thumb;
  u.thumbJob ||= bridge.matRead(u.file).then((b) => (b ? dmatThumb(b, 128) : null)).then((url) => { if (url) u.thumb = url; return url; }).catch(() => null);
  return u.thumbJob;
}
const thumbPNG = (url) => { const b = atob(url.split(',')[1]); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
export async function saveToMyLibrary(id) {
  const L = library()[id]; if (!L) return;
  const file = L.name.replace(/[^\w .\-()]/g, '_').trim() + '.dmat';
  const exists = (await bridge.matList()).some((f) => f.name === file);
  if (exists && !(await confirmBox(`Replace "${L.name}" in My library?`, 'A material with this name is already there.', 'Replace'))) return;
  await bridge.matWrite(file, await dmatBytes(id, { thumb: thumbPNG(renderPreview(specMaterial('save', L.spec), { size: 128 })) }));
  userCache = null; bus.emit('matlib'); toast(`"${esc(L.name)}" is in My library: every project can use it.`);
}
async function userToProject(file) {
  const u8 = await bridge.matRead(file); if (!u8) throw new Error('The file is gone from My library.');
  checkpoint(); const id = await importDmat(u8, file.replace(/\.dmat$/, '')); library()[id].source = 'user:' + file; markDirty(); return id;
}
// any library entry -> a material of this project (presets and My library materials are copied in once)
export async function toProject(k, id) {
  if (k === 'project') return id;
  if (k === 'preset') { const ex = Object.values(library()).find((m) => m.source === 'preset:' + id); if (ex) return ex.id; checkpoint(); const mid = await addPresetToProject(id); markDirty(); return mid; }
  if (k === 'user') { const ex = Object.values(library()).find((m) => m.source === 'user:' + id); if (ex) return ex.id; return userToProject(id); }
  return null;
}
// dropped on a mesh in the viewport (or picked with Assign)
export async function dropMaterial(d, hit) {
  if (!hit) { toast('Drop the material on a mesh, an imported model or a liquid.', 'warn'); return; }
  const n = node(hit.nodeId); if (!['MeshInstance3D', 'Instance', 'FluidDomain3D'].includes(n?.type)) { toast(`${esc(n?.name || 'This')} can't take a material.`, 'warn'); return; }
  const mid = await toProject(d.k, d.id); if (!mid) return;
  checkpoint(); assignMaterial(n.id, mid, { meshPath: hit.meshPath });
  // a liquid material on a liquid brings the real liquid's physics too (one undo step)
  let phys = '';
  const lq = n.type === 'FluidDomain3D' && library()[mid].liquid?.preset; const { LIQUID_PRESETS } = await import('./liquid.js'); const L = lq && LIQUID_PRESETS[lq];
  if (L) { Object.assign(n.props, { mu: L.mu, density: L.density, sigma: L.sigma, flip_ratio: L.flip_ratio, damping: L.damping, preset: lq }); phys = ` and ${esc(L.label)}'s physics (${L.mu} Pa·s, ${L.density} kg/m³): Ctrl+Z undoes both`; }
  markDirty();
  toast(`${esc(library()[mid].name)} on ${esc(n.name)}${n.type === 'Instance' && hit.meshPath !== '*' ? ` (${esc(hit.name || hit.meshPath)})` : ''}${phys}.`);
}
async function assignToSelected(k, id) {
  const ids = (S.sel || []).filter((x) => ['MeshInstance3D', 'Instance', 'FluidDomain3D'].includes(node(x)?.type));
  if (!ids.length) { toast('Select meshes, models or liquids in the Scene panel first.', 'warn'); return; }
  const mid = await toProject(k, id); checkpoint(); ids.forEach((x) => assignMaterial(x, mid)); markDirty(); toast(`${esc(library()[mid].name)} on ${ids.length} node${ids.length > 1 ? 's' : ''}.`);
}
export async function newMaterial(name = 'Material') { checkpoint(); const id = addLibraryMaterial(name, { ...MAT_DEFAULTS, albedo: '#cccccc', roughness: 0.5 }, { category: 'Project' }); markDirty(); select('project', id); return id; }

// ---------- Material Library panel ----------
export function createMaterialLibrary(el) {
  const root = h(`<div class="matlib"><div class="matlib-top"><div class="seg" data-a="tabs"><button data-k="preset">Presets</button><button data-k="project">Project</button><button data-k="user">My library</button></div>
    <button class="icon flat" data-a="more" data-tip="New material, materials from pictures, import and export." data-doc="pbr-maker">${icon('ellipsis')}</button></div>
    <input class="matlib-search" data-a="q" placeholder="Search materials" data-tip="Name, category or tag: gold, stone, liquid…">
    <div class="matlib-cats" data-a="cats"></div><div class="mat-grid pane-scroll" data-a="grid"></div></div>`);
  el.appendChild(root);
  let tab = S.matTab || 'preset', cat = '', q = '';
  const grid = $('[data-a=grid]', root);
  const queue = []; let pumping = false;
  // one thumbnail per tick; a thumbnail that fails must not stop the ones after it (it used to stop them all)
  const pump = () => { if (pumping) return; pumping = true; const step = async () => { const job = queue.shift(); if (!job) { pumping = false; return; }
    if (job.img.isConnected) { try { const u = await job.fn(); if (u && job.img.isConnected) job.img.src = u; else if (!u) job.img.classList.add('nothumb'); } catch (e) { console.warn('material thumbnail', e); job.img.classList.add('nothumb'); } }
    setTimeout(step, 0); }; setTimeout(step, 0); };
  const items = async () => {
    if (tab === 'preset') return PRESETS.map((p) => ({ k: 'preset', id: p.id, name: p.name, category: p.category, tags: p.tags, liquid: p.liquid, thumb: () => presetThumb(p.id) }));
    if (tab === 'project') return Object.values(library()).map((m) => ({ k: 'project', id: m.id, name: m.name, category: m.category || 'Project', tags: m.tags || [], liquid: m.liquid, users: materialUsers(m.id).length, thumb: () => specThumb(m.id, m.spec) }));
    return (await userList()).map((u) => ({ k: 'user', id: u.file, name: u.name, category: u.category, tags: u.tags, liquid: u.liquid, bad: u.bad, thumbUrl: u.thumb, thumb: u.thumb || u.bad ? null : () => userThumb(u) }));
  };
  const render = async () => {
    $$('[data-k]', $('[data-a=tabs]', root)).forEach((b) => b.classList.toggle('on', b.dataset.k === tab));
    const all = await items(); const cats = [...new Set(all.map((x) => x.category))];
    if (cat && !cats.includes(cat)) cat = '';
    $('[data-a=cats]', root).innerHTML = cats.length > 1 ? [`<button class="chip ${cat ? '' : 'on'}" data-c="">All</button>`, ...cats.map((c) => `<button class="chip ${cat === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`)].join('') : '';
    $$('[data-c]', root).forEach((b) => (b.onclick = () => { cat = b.dataset.c; render(); }));
    const ql = q.toLowerCase(); const list = all.filter((x) => (!cat || x.category === cat) && (!ql || [x.name, x.category, ...(x.tags || []), x.liquid ? 'liquid' : ''].join(' ').toLowerCase().includes(ql)));
    const s = sel(); queue.length = 0;
    grid.innerHTML = list.length ? '' : `<div class="empty muted">${tab === 'project' ? 'No materials in this project yet. Drag a preset onto a mesh, or use ⋯ › New material.' : tab === 'user' ? 'My library is empty. Right-click a project material › Save to My library: it is then in every project.' : 'Nothing matches.'}</div>`;
    for (const x of list) {
      const c = h(`<div class="mat-card ${s && s.k === x.k && s.id === x.id ? 'on' : ''}" draggable="true" data-tip="${esc(x.name)}${x.users ? ` · on ${x.users} node${x.users > 1 ? 's' : ''}` : ''}. Drag onto a mesh; double-click to ${x.k === 'project' ? 'put it on the selected nodes' : 'add it to the project'}."><img alt=""><span>${esc(x.name)}</span>${x.liquid ? `<i class="mat-badge" title="Liquid surface">${icon('droplet')}</i>` : ''}</div>`);
      const img = $('img', c); if (x.thumbUrl) img.src = x.thumbUrl; else if (x.thumb) queue.push({ img, fn: x.thumb });
      c.onclick = () => { select(x.k, x.id); $$('.mat-card.on', grid).forEach((e) => e.classList.remove('on')); c.classList.add('on'); };
      c.ondblclick = async () => { if (x.k === 'project') assignToSelected('project', x.id); else { const id = await toProject(x.k, x.id); select('project', id); toast(`${esc(library()[id].name)} is in the project: edit it on the right.`); } };
      c.ondragstart = (e) => { e.dataTransfer.setData('application/x-diffuser-material', JSON.stringify({ k: x.k, id: x.id })); e.dataTransfer.effectAllowed = 'copy'; };
      c.oncontextmenu = (e) => { e.preventDefault(); menu(e, cardMenu(x)); };
      grid.appendChild(c);
    }
    pump();
  };
  const cardMenu = (x) => {
    const items = [['Put on selected nodes', () => assignToSelected(x.k, x.id), '', 0, 0, 'paintbrush']];
    if (x.k !== 'project') items.push(['Add to project', async () => { const id = await toProject(x.k, x.id); select('project', id); }, '', 0, 0, 'plus']);
    if (x.k === 'preset') items.push(['Add a fresh copy', async () => { checkpoint(); const id = await addPresetToProject(x.id, { fresh: true }); markDirty(); select('project', id); }, '', 0, 0, 'copy']);
    if (x.k === 'project') {
      const L = library()[x.id];
      items.push(null, ['Rename…', async () => { const r = await ask('Rename material', [{ key: 'n', label: 'Name', value: L.name }, { key: 'c', label: 'Category', value: L.category || 'Project' }]); if (r) { checkpoint(); L.name = r.n || L.name; L.category = r.c || L.category; markDirty(); bus.emit('materials'); } }, '', 0, 0, 'pencil'],
        ['Duplicate', () => { checkpoint(); const id = addLibraryMaterial(L.name + ' copy', JSON.parse(JSON.stringify(L.spec)), { category: L.category, tags: L.tags }); markDirty(); select('project', id); }, '', 0, 0, 'copy'],
        ['Save to My library', () => saveToMyLibrary(x.id), '', 0, 0, 'library'],
        ['Export .dmat…', async () => { const { exportDmat } = await import('./pbrio.js'); exportDmat(x.id); }, '', 0, 0, 'upload'], null,
        ['Delete', async () => { const u = materialUsers(x.id); if (u.length && !(await confirmBox(`Delete "${L.name}"?`, `${u.length} node${u.length > 1 ? 's use' : ' uses'} it: meshes keep a copy of its values, imported models go back to their own materials.`, 'Delete'))) return;
          checkpoint(); for (const n of u) { if (n.props.material?.link === x.id) delete n.props.material.link; if (n.props.material_overrides) { for (const [k, v] of Object.entries(n.props.material_overrides)) if (v === x.id) delete n.props.material_overrides[k]; if (!Object.keys(n.props.material_overrides).length) delete n.props.material_overrides; } if (n.props.surface_material === x.id) delete n.props.surface_material; }
          delete library()[x.id]; if (sel()?.id === x.id) S.matSel = null; markDirty(); bus.emit('materials'); bus.emit('matsel'); }, '', 0, 0, 'trash-2']);
    }
    if (x.k === 'user') items.push(null, ['Delete from My library', async () => { if (await confirmBox(`Delete "${x.name}" from My library?`, 'The .dmat file is deleted from the data folder. Projects that already use it keep their copy.', 'Delete')) { await bridge.matDelete(x.id); userCache = null; render(); } }, '', 0, 0, 'trash-2']);
    return items;
  };
  $$('[data-k]', $('[data-a=tabs]', root)).forEach((b) => (b.onclick = () => { tab = S.matTab = b.dataset.k; cat = ''; render(); }));
  $('[data-a=q]', root).oninput = debounce((e) => { q = e.target.value; render(); }, 120);
  $('[data-a=more]', root).onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); menu({ clientX: r.left, clientY: r.bottom }, [
    ['New material', () => { tab = S.matTab = 'project'; newMaterial(); render(); }, '', 0, 0, 'plus'],
    ['Material from pictures…', () => fromPictures().then(() => { tab = S.matTab = 'project'; render(); }), '', 0, 0, 'images'],
    ['Import .dmat…', () => importDmatFiles().then(() => { tab = S.matTab = 'project'; render(); }), '', 0, 0, 'download'], null,
    ['Refresh My library', () => { userCache = null; render(); }, '', 0, 0, 'refresh-cw'],
    ['Open My library folder', () => bridge.matFolder(), '', !bridge.native, 0, 'folder-open'],
  ]); };
  const rerender = debounce(() => { if (root.isConnected) render(); }, 150);
  bus.on('materials', () => { if (tab === 'project') rerender(); }); bus.on('tex-ready', () => { if (tab === 'project') rerender(); });
  bus.on('project-loaded', () => { S.matSel = null; rerender(); }); bus.on('matlib', rerender); bus.on('doc', () => { if (tab === 'project') rerender(); });
  render();
}
async function pickFiles(accept, multiple) {
  return new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.onchange = async () => res(await Promise.all([...i.files].map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))); i.click(); });
}
export async function fromPictures(files) {
  files ||= await pickFiles('image/png,image/jpeg,image/webp', true); if (!files?.length) return;
  const { importImageSet } = await import('./pbrio.js'); const id = await importImageSet(files); if (id) select('project', id);
}
async function importDmatFiles() {
  const files = await pickFiles('.dmat', true); let last = null;
  for (const f of files || []) { try { checkpoint(); last = await importDmat(f.data, f.name.replace(/\.dmat$/i, '')); markDirty(); } catch (e) { toast(`${esc(f.name)}: ${esc(e.message)}`, 'warn'); } }
  if (last) { select('project', last); toast('Imported into the project\'s materials.'); }
}

// ---------- Material Editor panel ----------
export function createMaterialEditor(el) {
  const root = h('<div class="mateditor pane-scroll"></div>'); el.appendChild(root);
  let shape = S.matShape || 'sphere'; let cv = null; let lastSig = null;
  const draw = () => {
    const s = sel(); if (!cv || !s) return;
    if (s.k === 'preset') renderPreview(presetMaterial(s.id), { size: 256, shape, canvas: cv });
    else if (s.k === 'project' && library()[s.id]) renderPreview(specMaterial('editor', library()[s.id].spec), { size: 256, shape, canvas: cv });
  };
  const redraw = (() => { let q = false; return () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; draw(); }); }; })();
  const render = async () => {
    root.innerHTML = ''; cv = null; const s = sel();
    if (!s || (s.k === 'project' && !library()[s.id])) {
      root.appendChild(h(`<div class="mat-empty"><p>Pick a material in the Material Library to edit it here, or start a new one.</p><button class="primary" data-a="new">${icon('plus')}New material</button> <button data-a="pics">${icon('images')}From pictures…</button></div>`));
      $('[data-a=new]', root).onclick = () => newMaterial(); $('[data-a=pics]', root).onclick = () => fromPictures(); return;
    }
    const head = h(`<div class="mat-preview"><canvas width="256" height="256"></canvas><div class="seg">${['sphere', 'cube', 'plane'].map((k) => `<button data-shape="${k}" class="${shape === k ? 'on' : ''}" data-tip="Preview on a ${k}">${icon(k === 'sphere' ? 'circle' : k === 'cube' ? 'box' : 'square')}</button>`).join('')}</div></div>`);
    root.appendChild(head); cv = $('canvas', head);
    $$('[data-shape]', head).forEach((b) => (b.onclick = () => { shape = S.matShape = b.dataset.shape; $$('[data-shape]', head).forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
    if (s.k !== 'project') {
      const p = s.k === 'preset' ? presetById(s.id) : (await userList()).find((u) => u.file === s.id);
      if (s.k === 'user' && p && !p.bad) { const c0 = cv; userThumb(p).then((url) => { if (!url || cv !== c0) return; const g = c0.getContext('2d'); const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, 256, 256); im.src = url; }); }
      const box = h(`<div class="mat-info"><h3>${esc(p?.name || s.id)}</h3><p class="muted">${esc(p?.category || '')}${p?.liquid ? ' · liquid surface' : ''}${s.k === 'preset' ? ' · preset (its maps are made procedurally and tile seamlessly)' : ' · My library'}</p>
        <button class="primary" data-a="add">${icon('plus')}Add to project to edit</button> <button data-a="put">${icon('paintbrush')}Put on selected</button></div>`);
      $('[data-a=add]', box).onclick = async () => { const id = await toProject(s.k, s.id); select('project', id); };
      $('[data-a=put]', box).onclick = () => assignToSelected(s.k, s.id);
      root.appendChild(box); draw(); return;
    }
    const L = library()[s.id]; const users = materialUsers(s.id).length; lastSig = JSON.stringify(L);
    const info = h(`<div class="mat-info"><div class="prop"><label>Name</label><input data-a="name" value="${esc(L.name)}"><span></span></div>
      <div class="prop"><label data-tip="Groups materials in the library.">Category</label><input data-a="cat" value="${esc(L.category || 'Project')}" list="mat-cats"><span></span></div>
      <datalist id="mat-cats">${[...new Set([...presetCategories(), ...Object.values(library()).map((m) => m.category || 'Project')])].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <div class="row"><span class="muted grow" data-tip="${users ? 'Edits here change every node that uses this material.' : 'Drag it from the library onto a mesh, or use Put on selected.'}">${users ? `Used by ${users} node${users > 1 ? 's' : ''}` : 'Not used yet'}</span><button data-a="put" data-tip="Put this material on the nodes selected in the Scene panel.">${icon('paintbrush')}Put on selected</button><button class="icon" data-a="save" data-tip="Save to My library (every project can use it).">${icon('library')}</button></div></div>`);
    root.appendChild(info);
    $('[data-a=name]', info).onchange = (e) => { checkpoint(); L.name = e.target.value || L.name; markDirty(); bus.emit('materials'); };
    $('[data-a=cat]', info).onchange = (e) => { checkpoint(); L.category = e.target.value || 'Project'; markDirty(); bus.emit('materials'); };
    $('[data-a=put]', info).onclick = () => assignToSelected('project', s.id);
    $('[data-a=save]', info).onclick = () => saveToMyLibrary(s.id);
    const ed = h('<div></div>'); root.appendChild(ed);
    materialEditor(ed, () => library()[s.id]?.spec || {}, (patch, soft, start) => {
      if (start) { checkpoint(); return; }
      if (Object.keys(patch).length) { if (!soft) checkpoint(); updateLibraryMaterial(s.id, patch); lastSig = JSON.stringify(library()[s.id]); }
      markDirty(soft ? 'doc-soft' : 'doc'); redraw();
      if (!soft && Object.keys(patch).length) rebuild();   // sections that depend on a value (normal map → its strength)
    });
    draw();
  };
  const rebuild = debounce(() => { const y = root.scrollTop; render().then(() => { root.scrollTop = y; }); }, 30);
  bus.on('matsel', rebuild); bus.on('project-loaded', rebuild); bus.on('tex-ready', redraw); bus.on('materials', redraw);
  bus.on('doc', () => { const s = sel(); const sig = s && JSON.stringify(library()[s.id] || null); if (s?.k === 'project' && sig !== lastSig) rebuild(); });   // undo, redo, renames from elsewhere
  render();
}
export { spec };
