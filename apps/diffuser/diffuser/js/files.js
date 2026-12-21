// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Files: .dfsr save/load (a ZIP like Pan's .pan), recovery copies, recent files
// and every import. The document format is described in the manual and in the
// Kitchen Suite guide (section 11, Diffuser).
import { migrateLiquid } from './liquid.js';
import { $, h, esc, icon, toast, choose, saveChangesDialog, openDialog, info, status } from './ui.js';
import { bus, S, SET, setSetting, APP } from './state.js';
import { bridge } from './bridge.js';
import { P, emptyDoc, FORMAT, FORMAT_VERSION, clearUndo, checkpoint, markDirty, addNode, addAsset, node, MESHES } from './doc.js';
import { zipWrite, zipRead, isZip, text, bytes } from './zip.js';
import { newAnimation, addTrack, setKey, eulerDegToQuat } from './anim.js';
import { setAnim, setTime, stop } from './player.js';
import { MODEL_EXTS, BLENDER_EXTS, LATER_EXTS, forgetAsset } from './importers.js';
import { parseWsk, wskPieces, inspectWsk, levelCells } from './wsk.js';
import { info as uiInfo } from './ui.js';
import { loadThemeBytes } from './theme.js';
import { importWorkspaceBytes } from './panels.js';

let VIEW = { get: () => null, set: () => {}, frame: () => {}, select: () => {} };
export function setViewHooks(v) { VIEW = v; }
const extOf = (name) => { const n = name.toLowerCase(); if (n.endsWith('.bgeo.sc')) return 'bgeo.sc'; if (n.endsWith('.diffuser-workspace.json')) return 'workspace'; return n.split('.').pop(); };
const baseName = (p) => p.split(/[\\/]/).pop();
const dirOf = (p) => p.replace(/[\\/][^\\/]*$/, '');
const sep = (p) => (p.includes('\\') ? '\\' : '/');

// ---------- title and dirty state ----------
export function updateTitle() {
  const nm = P.file ? baseName(P.file) : P.doc.name + APP.ext;
  bridge.setTitle(`${P.dirty ? '* ' : ''}${nm} - ${APP.name} ${APP.short}`);
  const el = $('#proj-name'); if (el) el.innerHTML = `${esc(nm)}${P.dirty ? '<span class="dot" title="Unsaved changes">●</span>' : ''}`;
}
bus.on('dirty', updateTitle);

// ---------- serialise ----------
export function serialize() {
  const editor = { view: VIEW.get(), anim: S.anim, time: S.time };
  const doc = { ...P.doc, saved: new Date().toISOString(), view: editor };
  const files = [{ name: 'project.json', data: JSON.stringify(doc, null, 1) }];
  for (const id of Object.keys(P.doc.assets)) {
    const fm = P.blobs.get(id); if (!fm) continue;
    for (const [name, data] of fm) files.push({ name: `assets/${id}/${name}`, data });
  }
  // baked simulations and light maps (only those still described in doc.bake.items)
  for (const [key, data] of P.bakes) if (P.doc.bake?.items?.[key]) files.push({ name: `bake/${key}`, data });
  return zipWrite(files);
}
export async function deserialize(u8, name = 'file') {
  if (!isZip(u8)) throw new Error(`"${name}" is not a Diffuser project.`);
  let m; try { m = await zipRead(u8); } catch { throw new Error(`"${name}" is damaged: it could not be opened.`); }
  const pj = m.get('project.json'); if (!pj) throw new Error(`"${name}" is not a Diffuser project.`);
  let doc; try { doc = JSON.parse(text(pj)); } catch { throw new Error(`"${name}" is damaged: its project.json can't be read.`); }
  if (doc.format !== FORMAT) throw new Error(`"${name}" is not a Diffuser project.`);
  if (doc.version > FORMAT_VERSION) throw new Error(`"${name}" was saved by a newer Diffuser (format ${doc.version}). Update Diffuser to open it.`);
  const base = emptyDoc(); const out = { ...base, ...doc, world: { ...base.world, ...(doc.world || {}) }, player: { ...base.player, ...(doc.player || {}) } };
  if (!out.scene?.nodes?.[out.scene.root]) throw new Error(`"${name}" has no scene inside.`);
  for (const n of Object.values(out.scene.nodes)) { n.children ||= []; n.pos ||= [0, 0, 0]; n.rot ||= [0, 0, 0]; n.scl ||= [1, 1, 1]; n.props ||= {}; if (n.visible === undefined) n.visible = true; }
  for (const a of out.animations || []) for (const t of a.tracks) { t.keys ||= []; t.keys.sort((x, y) => x.t - y.t); }
  for (const n of Object.values(out.scene.nodes)) if (n.type === 'FluidDomain3D') migrateLiquid(n.props);   // 0.11: real units (the same simulation)
  const blobs = new Map(), bakes = new Map();
  for (const [path, data] of m) {
    const bm = /^bake\/(.+)$/.exec(path); if (bm) { bakes.set(bm[1], data); continue; }
    const mm = /^assets\/([^/]+)\/(.+)$/.exec(path); if (!mm) continue;
    if (!blobs.has(mm[1])) blobs.set(mm[1], new Map()); blobs.get(mm[1]).set(mm[2], data);
  }
  out.bake = { fps: 30, length: 0, items: {}, ...(doc.bake || {}) }; out.bake.items ||= {};
  return { doc: out, blobs, bakes };
}
function load({ doc, blobs, bakes }, file) {
  stop();
  const editor = doc.view; doc.view = null;
  P.doc = doc; P.blobs = blobs; P.bakes = bakes || new Map(); P.file = file; P.dirty = false;
  for (const id of Object.keys(doc.assets)) forgetAsset(id);
  clearUndo(); S.sel = []; S.keySel = []; S.trackSel = null;
  bus.emit('doc'); bus.emit('sel');
  setAnim(editor?.anim || doc.player.current || doc.animations[0]?.id || null);
  setTime(editor?.time || 0);
  if (editor?.view) VIEW.set(editor.view);
  updateTitle(); bus.emit('project-loaded');
}

// ---------- guard: unsaved changes ----------
export async function guard(verb) {
  if (!P.dirty) return true;
  const r = await saveChangesDialog(P.file ? baseName(P.file) : P.doc.name, verb);
  if (r === 'cancel') return false;
  if (r === 'save') return await save();
  await writeRecovery(); // "Don't save" still keeps a recovery copy
  return true;
}

// ---------- new ----------
export const TEMPLATES = [
  { id: 'default', name: 'Default scene', icon: 'box', desc: 'A box, a sun and a camera, like Blender\'s start file.' },
  { id: 'empty', name: 'Empty scene', icon: 'square-dashed', desc: 'Only the scene root. Start from scratch or import.' },
  { id: 'animation', name: 'Animation', icon: 'film', desc: 'A box with a looping idle animation, opens the Animation workspace.' },
  { id: 'vfx', name: 'Particle effect', icon: 'sparkles', desc: 'A campfire: particle fire and sparks, simulated smoke. Opens Effects.' },
  { id: 'render', name: 'Render scene', icon: 'aperture', desc: 'A few materials under a sky. Opens the path-traced Rendering workspace.' },
  { id: 'blender', name: 'From a Blender file', icon: 'file-input', desc: 'Pick a .blend: Diffuser converts it with your Blender.' },
];
export async function newProject(tpl = 'default', { skipGuard = false } = {}) {
  if (!skipGuard && !(await guard('starting a new project'))) return false;
  stop();
  const doc = emptyDoc('untitled'); doc.target = SET.defaultTarget || 'godot';
  P.doc = doc; P.blobs = new Map(); P.bakes = new Map(); P.file = null; P.dirty = false;
  clearUndo(); S.sel = []; S.keySel = []; S.anim = null; S.time = 0;
  if (tpl !== 'empty') {
    addNode('DirectionalLight3D', { name: 'Sun', pos: [3, 6, 4], rot: [-50, 35, 0], props: { color: '#fff6e8', energy: 1, shadow: true } });
    addNode('Camera3D', { name: 'Camera3D', pos: [4.2, 2.6, 5.4], rot: [-18, 38, 0] });
  }
  if (tpl === 'default' || tpl === 'animation') {
    const box = addNode('MeshInstance3D', { name: 'Box', pos: [0, 0.5, 0], opts: { mesh: 'BoxMesh' } });
    box.props.material.albedo = '#c9a3d0';
    if (tpl === 'animation') {
      const a = newAnimation('idle'); a.length = 2; a.loop = 'linear';
      const p = addTrack(a, box.id, 'position_3d'); setKey(p, 0, [0, 0.5, 0], { e: -2 }); setKey(p, 1, [0, 1.1, 0], { e: -2 }); setKey(p, 2, [0, 0.5, 0], { e: -2 });
      const r = addTrack(a, box.id, 'rotation_3d'); setKey(r, 0, eulerDegToQuat([0, 0, 0])); setKey(r, 1, eulerDegToQuat([0, 180, 0])); setKey(r, 2, eulerDegToQuat([0, 359.9, 0]));
      P.doc.player.autoplay = a.id; S.anim = a.id;
    }
  }
  if (tpl === 'vfx' || tpl === 'render') {
    const fl = addNode('MeshInstance3D', { name: 'Floor', opts: { mesh: 'PlaneMesh' } }); fl.props.mesh.size = [10, 10]; fl.props.material.albedo = tpl === 'vfx' ? '#3a3440' : '#cfcac4';
  }
  if (tpl === 'vfx') {
    P.doc.world.bg = '#15121a'; P.doc.world.ambient_energy = 0.25;
    const fire = addNode('GPUParticles3D', { name: 'Fire', pos: [0, 0.05, 0], opts: { preset: 'fire' } });
    const sm = addNode('GasVolume3D', { name: 'Smoke', pos: [0, 1.6, 0], opts: { preset: 'smoke' } }); Object.assign(sm.props, { resolution: 32, smoke_color: '#6a6662', smoke_density: 4 }); sm.props.source.offset = [0, -1.1, 0]; sm.props.source.radius = 0.28;
    addNode('GPUParticles3D', { name: 'Sparks', pos: [0, 0.2, 0], opts: { preset: 'sparks' } });
    addNode('OmniLight3D', { name: 'Firelight', pos: [0, 0.8, 0], props: { color: '#ff9a4a', energy: 2.5, range: 6, shadow: true } });
    S.sel = [fire.id];
    Object.assign(Object.values(P.doc.scene.nodes).find((n) => n.type === 'Camera3D'), { pos: [2.4, 1.9, 3.4], rot: [-11, 35, 0] });
  }
  if (tpl === 'render') {
    Object.assign(P.doc.world, { background: 'sky', ambient_energy: 0.6 });
    Object.assign(P.doc.render, { viewport: 'balanced', quality: 'preview' });
    const mk = (name, mesh, pos, mat) => { const n = addNode('MeshInstance3D', { name, pos, opts: { mesh } }); Object.assign(n.props.material, mat); return n; };
    mk('Gold sphere', 'SphereMesh', [-1.2, 0.5, 0], { albedo: '#e8c070', metallic: 1, roughness: 0.2 });
    mk('Clay box', 'BoxMesh', [0.2, 0.5, -0.6], { albedo: '#c9a3d0', roughness: 0.8 });
    mk('Neon tube', 'CylinderMesh', [1.4, 0.5, 0.3], { albedo: '#111111', emission: '#3fc8ff', emission_energy: 4 });
    const t = Object.values(P.doc.scene.nodes).find((n) => n.name === 'Neon tube'); t.props.mesh.height = 1; t.props.mesh.top_radius = t.props.mesh.bottom_radius = 0.15;
    Object.assign(Object.values(P.doc.scene.nodes).find((n) => n.type === 'Camera3D'), { pos: [2.6, 1.7, 3.6], rot: [-14.5, 36, 0] });
  }
  bus.emit('doc'); bus.emit('sel'); setAnim(S.anim); setTime(0);
  updateTitle(); bus.emit('project-loaded', tpl);
  if (tpl === 'blender') importDialog(['blend']);
  return true;
}

// ---------- open ----------
export async function openDialogFiles() {
  const files = await bridge.openFiles({ title: 'Open', multiple: false, filters: [{ name: 'Diffuser project', extensions: ['dfsr'] }, { name: 'Everything Diffuser can open', extensions: ['dfsr', ...MODEL_EXTS, ...BLENDER_EXTS, 'wsk', 'spat', 'uitheme'] }] });
  if (files.length) await openFiles(files);
}
export async function openPath(path) {
  if (!bridge.native) return;
  if (!(await bridge.exists(path))) { toast(`"${esc(baseName(path))}" is no longer there. It was removed from Recent projects.`, 'warn'); setSetting('recent', SET.recent.filter((r) => r.path !== path)); bus.emit('recent'); return; }
  const data = await bridge.readFile(path);
  await openFiles([{ path, name: baseName(path), data }]);
}
async function openProjectBytes(f) {
  if (!(await guard('opening another project'))) return;
  try { load(await deserialize(f.data, f.name), bridge.native ? f.path : null); addRecent(f.path, f.name); toast(`Opened ${esc(f.name)}.`); }
  catch (e) { toast(esc(e.message), 'warn'); }
}
// anything: projects open, themes load, models import
export async function openFiles(files) {
  const projects = files.filter((f) => extOf(f.name) === 'dfsr');
  if (projects.length) { await openProjectBytes(projects[0]); if (projects.length > 1) toast('Only one project can be open at a time: opened the first one.'); }
  const rest = files.filter((f) => extOf(f.name) !== 'dfsr');
  if (rest.length) await importFiles(rest);
}

// ---------- save ----------
export async function save() {
  if (!P.file || !bridge.native) return saveAs();
  return writeTo(P.file);
}
export async function saveAs() {
  const p = await bridge.saveDialog({ title: 'Save project as', defaultPath: (P.file ? baseName(P.file) : P.doc.name + APP.ext), filters: [{ name: 'Diffuser project', extensions: ['dfsr'] }] });
  if (!p) return false;
  const path = /\.dfsr$/i.test(p) ? p : p + APP.ext;
  return writeTo(path);
}
export const saveTo = (path) => writeTo(/\.dfsr$/i.test(path) ? path : path + APP.ext);
async function writeTo(path) {
  try {
    P.doc.name = baseName(path).replace(/\.dfsr$/i, '');
    const data = serialize();
    await bridge.writeFile(path, data);
    P.file = bridge.native ? path : null; P.dirty = false; P.savedAt = Date.now();
    await clearRecovery(); addRecent(path, baseName(path)); updateTitle(); bus.emit('saved');
    toast(`Saved ${esc(baseName(path))} (${(data.length / 1024).toFixed(0)} KB).`);
    return true;
  } catch (e) { toast(`Couldn't save: ${esc(e.message)}. Try Save As… in another folder.`, 'warn'); return false; }
}

// ---------- recent ----------
function addRecent(path, name) {
  if (!path || !bridge.native) return;
  setSetting('recent', [{ path, name, time: Math.round(Date.now() / 1000) }, ...SET.recent.filter((r) => r.path !== path)].slice(0, 12));
  bus.emit('recent');
}
export function clearRecent() { setSetting('recent', []); bus.emit('recent'); }

// ---------- recovery (autosave of unsaved work) ----------
let autosaveTimer = 0;
export function startAutosave() {
  clearInterval(autosaveTimer);
  const sec = Math.max(5, +SET.autosaveSec || 30);
  if (SET.autosaveSec === 0) return;
  autosaveTimer = setInterval(() => { if (P.dirty) writeRecovery(); }, sec * 1000);
}
bus.on('settings', (k) => { if (k === 'autosaveSec') startAutosave(); });
export async function writeRecovery() {
  try {
    await bridge.writeDataBin('recovery.dfsr', serialize());
    await bridge.writeJSON('recovery.json', { name: P.file ? baseName(P.file) : P.doc.name + APP.ext, file: P.file, time: Date.now() });
  } catch (e) { console.warn('recovery', e); }
}
export async function clearRecovery() { await bridge.removeData('recovery.dfsr'); await bridge.removeData('recovery.json'); }
export async function recoveryInfo() { const i = await bridge.readJSON('recovery.json', null); return i && i.time ? i : null; }
export async function recover() {
  const data = await bridge.readDataBin('recovery.dfsr'); const i = await recoveryInfo();
  if (!data) { toast('There is no recovery copy any more.', 'warn'); return; }
  try { const d = await deserialize(data, 'recovery copy'); load(d, i?.file || null); P.dirty = true; updateTitle(); toast(`Recovered "${esc(i?.name || 'last session')}". Press Ctrl+S to save it.`); }
  catch (e) { toast(esc(e.message), 'warn'); }
}

// ---------- import ----------
const IMPORT_FILTERS = [
  { name: 'Everything Diffuser can import', extensions: ['blend', 'wsk', 'spat', ...MODEL_EXTS, 'abc', 'dae', 'vdb', 'hdr', 'exr'] },
  { name: 'Blender (.blend)', extensions: ['blend'] }, { name: 'Whisk kit (.wsk)', extensions: ['wsk'] }, { name: 'Spatula project (.spat)', extensions: ['spat'] },
  { name: 'glTF (.glb, .gltf)', extensions: ['glb', 'gltf'] }, { name: 'Wavefront (.obj)', extensions: ['obj'] }, { name: 'FBX (.fbx)', extensions: ['fbx'] },
  { name: 'Alembic through Blender (.abc)', extensions: ['abc'] }, { name: 'OpenVDB volume (.vdb)', extensions: ['vdb'] }, { name: 'HDRI environment (.hdr, .exr)', extensions: ['hdr', 'exr'] },
];
export async function importDialog(only) {
  const files = await bridge.openFiles({ title: 'Import into the scene', filters: only ? [{ name: only.join(', '), extensions: only }] : IMPORT_FILTERS });
  if (files.length) await importFiles(files);
}
export const CONVERT_WARNING = "I will convert it, but I can't assure it will work.";
// MCP imports answer the dialogs themselves: IMPORT_OPTS = { accept: true, wsk: {kit, place:[names], level, cell} }
export let IMPORT_OPTS = null;
export async function withImportOptions(o, fn) { IMPORT_OPTS = o; try { return await fn(); } finally { IMPORT_OPTS = null; } }
export async function conversionWarning(title, lines, okLabel = 'Convert') {
  if (IMPORT_OPTS?.accept) return true;
  return (await choose(title, `<div class="warnbox"><b>${esc(CONVERT_WARNING)}</b></div><ul style="margin:6px 0 0 18px;padding:0;line-height:1.55">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>`, [[false, 'Cancel'], [true, okLabel, true]])) === true;
}
export async function importFiles(files) {
  const added = [];
  // OpenVDB files arrive together: a numbered set is one animated volume
  const vdbs = files.filter((f) => extOf(f.name) === 'vdb'); files = files.filter((f) => extOf(f.name) !== 'vdb');
  if (vdbs.length) { try { const n = await importVDB(vdbs); if (n) added.push(n); } catch (e) { console.error(e); toast(`Couldn't import the .vdb: ${esc(e.message)}`, 'warn'); } }
  for (const f of files) {
    const ext = extOf(f.name);
    try {
      if (ext === 'uitheme') { loadThemeBytes(f.data, f.name); continue; }
      if (ext === 'workspace') { importWorkspaceBytes(f.data, f.name); continue; }
      if (ext === 'dfsr') { await openProjectBytes(f); continue; }
      if (LATER_EXTS.includes(ext)) { toast(`Diffuser can't read Houdini's own <b>.${esc(ext)}</b> files. From Houdini, write volumes as .vdb and geometry as .abc (or .glb), then import those.`, 'warn'); continue; }
      if (ext === 'hdr' || (ext === 'exr' && !/lightmap/i.test(f.name))) { const { loadHdriFile } = await import('./worldui.js'); await loadHdriFile(f.name, f.data); continue; }
      if (ext === 'wsk') { added.push(...(await importWsk(f))); continue; }
      if (ext === 'spat') { const n = await importSpat(f); if (n) added.push(n); continue; }
      if (BLENDER_EXTS.includes(ext)) { const n = await importViaBlender(f, ext); if (n) added.push(n); continue; }
      if (MODEL_EXTS.includes(ext)) { const n = await importModel(f, ext); if (n) added.push(n); continue; }
      toast(`Diffuser can't import <b>${esc(f.name)}</b>. It reads .blend, .wsk, .spat, .glb, .gltf, .obj, .fbx, .stl, .ply, .vdb, HDRIs (.hdr, .exr) and (through Blender) .abc and .dae.`, 'warn');
    } catch (e) { if (IMPORT_OPTS) throw e; console.error(e); toast(`Couldn't import ${esc(f.name)}: ${esc(e.message)}`, 'warn'); }
  }
  if (added.length) { VIEW.select(added.map((n) => n.id)); setTimeout(() => VIEW.frame(), 300); }
  return added;
}
async function gatherSidecars(f, ext) {
  const files = new Map([[baseName(f.name), f.data]]);
  if (!bridge.native || !f.path || !/[\\/]/.test(f.path)) return { files, missing: [] };
  const dir = dirOf(f.path), s = sep(f.path), missing = [];
  const want = new Set();
  if (ext === 'gltf') {
    try { const j = JSON.parse(text(f.data)); for (const b of [...(j.buffers || []), ...(j.images || [])]) if (b.uri && !b.uri.startsWith('data:')) want.add(decodeURIComponent(b.uri)); } catch { throw new Error('this .gltf file could not be read'); }
  }
  if (ext === 'obj') {
    const t = text(f.data); for (const m of t.matchAll(/^mtllib\s+(.+)$/gm)) want.add(m[1].trim());
  }
  for (const rel of want) {
    const p = dir + s + rel.replace(/[\\/]/g, s);
    if (await bridge.exists(p)) {
      const d = await bridge.readFile(p); files.set(baseName(rel), d);
      if (/\.mtl$/i.test(rel)) for (const m of text(d).matchAll(/^\s*(?:map_\w+|bump|disp|norm)\s+(?:-\S+\s+\S+\s+)*(.+)$/gim)) {
        const tp = dir + s + m[1].trim().replace(/[\\/]/g, s); if (await bridge.exists(tp)) files.set(baseName(m[1].trim()), await bridge.readFile(tp)); else missing.push(m[1].trim());
      }
    } else missing.push(rel);
  }
  return { files, missing };
}
// ---------- OpenVDB volumes (Houdini, Blender, EmberGen…) ----------
async function importVDB(list) {
  list = list.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const { readVDB } = await import('./export/vdb.js'); const { packGas } = await import('./gas.js');
  const frames = []; let warnRot = false;
  for (let i = 0; i < list.length; i++) {
    if (i % 5 === 0) status(`Reading ${list[i].name} (${i + 1} of ${list.length})…`);
    const grids = await readVDB(list[i].data, { maxDim: 128 });
    const pick = (re) => grids.find((g) => re.test(g.name));
    const den = pick(/^(density|smoke|density_?\d*|soot)$/i) || grids.find((g) => !/temp|heat|flame|fire|vel/i.test(g.name)) || grids[0];
    const flame = pick(/^(flame|flames|fire)$/i), heat = flame || pick(/^(temperature|heat|temp)$/i);
    frames.push(den ? { den, heat, flame: !!flame || (!!heat && heat.data.reduce((m, v) => Math.max(m, v), 0) > 0.6) } : null);   // an empty frame keeps the timing
  }
  status('');
  if (!frames.some(Boolean)) throw new Error('no float grid (density) in it');
  // one grid for every frame: the union of their boxes
  const vs = frames.find(Boolean).den.voxelSize; const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const f of frames.filter(Boolean)) for (const g of [f.den, f.heat].filter(Boolean)) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], g.origin[a] - g.voxelSize / 2); mx[a] = Math.max(mx[a], g.origin[a] + (g.dims[a] - 0.5) * g.voxelSize); }
  const size = mx.map((v, a) => Math.max(vs, v - mn[a])); let h = vs; let dims = size.map((s) => Math.ceil(s / h));
  const big = Math.max(...dims); if (big > 128) { h *= big / 128; dims = size.map((s) => Math.max(2, Math.ceil(s / h))); }
  const [nx, ny, nz] = dims; const N = nx * ny * nz;
  const sampleInto = (g, out) => { for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const wx = mn[0] + (x + 0.5) * h, wy = mn[1] + (y + 0.5) * h, wz = mn[2] + (z + 0.5) * h;
    const i = Math.round((wx - g.origin[0]) / g.voxelSize), j = Math.round((wy - g.origin[1]) / g.voxelSize), k = Math.round((wz - g.origin[2]) / g.voxelSize);
    if (i < 0 || j < 0 || k < 0 || i >= g.dims[0] || j >= g.dims[1] || k >= g.dims[2]) continue;
    out[x + nx * (y + ny * z)] = g.data[i + g.dims[0] * (j + g.dims[1] * k)]; } };
  const out = frames.map((f) => {
    const d = new Float32Array(N), t = new Float32Array(N); if (f) { sampleInto(f.den, d); if (f.heat) sampleInto(f.heat, t); }
    let dm = 1e-6, tm = 1e-6; for (let a = 0; a < N; a++) { if (d[a] > dm) dm = d[a]; if (t[a] > tm) tm = t[a]; }
    const data = new Uint8Array(N * 2); for (let a = 0; a < N; a++) { data[2 * a] = Math.min(255, d[a] * 255 / dm + 0.5); data[2 * a + 1] = Math.min(255, t[a] * 255 / tm + 0.5); }
    return { data, dmax: dm, tmax: tm };
  });
  const fire = frames.some((f) => f?.flame);
  checkpoint();
  const name = list[0].name.replace(/[._-]?\d*\.vdb$/i, '') || 'Volume';
  const fps = P.doc.bake?.fps || 30;
  const n = addNode('GasVolume3D', { parent: P.doc.scene.root, name: name.replace(/[/:]/g, '_'), pos: size.map((s, a) => mn[a] + s / 2), opts: { preset: fire ? 'campfire' : 'smoke' } });
  Object.assign(n.props, { size: [nx * h, ny * h, nz * h], mode: fire ? 'fire' : 'smoke', smoke_density: 4, imported: { file: list[0].name, frames: out.length, fps, grid: [nx, ny, nz] } });
  const key = 'imported:' + n.id; const meta = { nx, ny, nz, h, fps };
  const blob = await packGas(meta, out, key); P.bakes.set('gas/' + n.id, blob);
  P.doc.bake.items['gas/' + n.id] = { kind: 'gas', node: n.id, key, frames: out.length, fps, grid: [nx, ny, nz], bytes: blob.length, imported: true, at: new Date().toISOString() };
  markDirty();
  toast(`Imported ${esc(list.length > 1 ? `${list.length} .vdb frames` : list[0].name)}: ${nx}×${ny}×${nz} voxels${fire ? ', with heat (fire)' : ''}. Volumes from Blender are Z-up: rotate X by -90° if it lies on its side.`);
  return n;
}
function place(asset, { piece = null, name, offset = [0, 0, 0] } = {}) {
  const parent = P.doc.scene.root;
  return addNode('Instance', { parent, name: (name || asset.name.replace(/\.[^.]+$/, '')).replace(/[/:]/g, '_'), pos: offset, opts: { asset: asset.id, piece } });
}
async function importModel(f, ext) {
  const { files, missing } = await gatherSidecars(f, ext);
  checkpoint();
  const asset = addAsset({ name: f.name, kind: ext, files, main: baseName(f.name), src: f.path || '' });
  const n = place(asset); markDirty();
  toast(`Imported ${esc(f.name)}.${missing.length ? ` Missing next to it: ${esc(missing.slice(0, 3).join(', '))}${missing.length > 3 ? '…' : ''}` : ''}`, missing.length ? 'warn' : '');
  return n;
}
// Spatula project: one Instance whose clips are its animations (js/spat.js); what stays behind is listed once
async function importSpat(f) {
  const { readSpat, spatSummary } = await import('./spat.js');
  const sum = spatSummary((await readSpat(f.data)).doc);
  if (!sum.nodes) throw new Error('this Spatula project has no 3D models or nodes (Diffuser imports 3D characters, not 2D puppets)');
  checkpoint();
  const asset = addAsset({ name: f.name, kind: 'spat', files: new Map([[baseName(f.name), f.data]]), main: baseName(f.name), src: f.path || '', meta: { spatula: sum } });
  const n = place(asset); if (sum.animations.length && !n.props.clip) n.props.clip = sum.animations[0];
  markDirty();
  toast(`Imported the Spatula project ${esc(f.name)}: ${sum.models} model(s)${sum.rigged ? ` (${sum.rigged} auto-rigged)` : ''}, ${sum.animations.length} animation(s) as clips.${sum.notes.length ? ' Not imported: ' + esc(sum.notes.join(' ')) : ''}`, sum.notes.length ? 'warn' : '');
  return n;
}
async function importViaBlender(f, ext) {
  if (!bridge.native) { toast(`Opening .${esc(ext)} files needs the Diffuser desktop app and Blender.`, 'warn'); return null; }
  const lines = ext === 'blend' ? [
    'Modifiers and Geometry Nodes are applied: you get the final mesh, not the node tree.',
    'Materials keep base colour, metal, roughness, normal and emission maps. Procedural shader nodes become plain colours.',
    'Particles, simulations, volumes, Grease Pencil and drivers are not brought in yet.',
    'Object, armature (skeletal) and shape-key animations come in as clips, each action on its own and, with NLA strips or several animated objects, the whole scene timeline as one clip. Constraints and drivers that move objects or bones are baked in.',
  ] : [`Blender reads the .${esc(ext)} file and passes Diffuser a glTF copy.`, ext === 'abc' ? 'Alembic: the first frame comes in as a mesh. Animated caches arrive in a later version.' : 'Materials and animations may not survive the trip.'];
  if (!(await conversionWarning(`Convert "${f.name}" with Blender?`, lines))) return null;
  const blender = await bridge.findBlender();
  if (!blender) { await blenderMissing(); return null; }
  toast(`Blender is converting ${esc(f.name)}… (this can take a few seconds)`);
  const r = await bridge.blenderConvert(f.path, { ext });
  if (!r.ok) { await info('Blender could not convert the file', `<p>${esc(r.error || 'Unknown error.')}</p>${r.log ? `<pre style="max-height:200px;overflow:auto">${esc(r.log.slice(-2500))}</pre>` : ''}`); return null; }
  checkpoint();
  const gname = baseName(f.name).replace(/\.[^.]+$/, '') + '.glb';
  const fl = new Map([[gname, new Uint8Array(r.data)]]); if (r.timeline) fl.set(gname.replace(/\.glb$/, '_timeline.glb'), new Uint8Array(r.timeline));
  for (const [k, v] of Object.entries(r.matFiles || {})) fl.set('mats/' + k, new Uint8Array(v));   // Blender material maps glTF can't carry (height)
  const asset = addAsset({ name: f.name, kind: 'glb', files: fl, main: gname, src: f.path, meta: { from: ext, blender: r.version || '', anim: r.report ? animSummary(r.report) : null, materials: r.report?.materials || null } });
  const n = place(asset); markDirty();
  toast(`Imported ${esc(f.name)} through Blender ${esc(r.version || '')}.`);
  if (r.report && !IMPORT_OPTS) animationReport(f.name, asset.meta.anim);
  return n;
}
// what Blender found about animation, kept with the asset (Inspector) and shown once after the import
export function animSummary(R) {
  const fps = R.fps || 24; const sec = (fr) => +(fr / fps).toFixed(3);
  const carried = R.actions.filter((a) => a.kinds.some((k) => k === 'transform' || k === 'bones' || k === 'shape keys'));
  const notCarried = R.actions.filter((a) => !carried.includes(a) && (!a.root || a.root === 'OBJECT')).map((a) => ({ what: `action "${a.name}"`, why: `animates ${a.kinds.join(', ').replace(/other: /g, '')}, which glTF can't carry` }));
  const consts = R.objects.filter((o) => o.constraints?.length).map((o) => `${o.name} (${o.constraints.join(', ').toLowerCase()})`);
  const drivers = R.objects.filter((o) => o.drivers?.length).map((o) => o.name);
  const sims = R.objects.filter((o) => o.modifiers?.length).map((o) => ({ what: `${o.name}: ${o.modifiers.join(', ').toLowerCase().replace(/_/g, ' ')}`, why: 'simulations and animated modifiers come in at the current frame only (bake them to shape keys or Alembic in Blender)' }));
  return {
    scene: R.scene, fps, start: R.frame_start, end: R.frame_end, seconds: sec(R.frame_end - R.frame_start + 1),
    clips: carried.map((a) => ({ name: a.name, frames: a.range, from: sec(a.range[0]), to: sec(a.range[1]), kinds: a.kinds.filter((k) => !k.startsWith('other')) })),
    timeline: !!R.timeline, armatures: R.armatures, markers: R.markers, baked: [...consts.map((c) => 'constraints on ' + c), ...drivers.map((d) => 'drivers on ' + d)],
    lost: [...notCarried, ...(R.unsupported || []), ...sims, ...(R.markers?.length ? [{ what: `${R.markers.length} timeline marker${R.markers.length > 1 ? 's' : ''} (${R.markers.map((m) => `${m.name} @ ${m.frame}`).join(', ')})`, why: "Diffuser's timeline has no markers: they are listed here and kept with the file in Assets" }] : [])],
  };
}
export function animationReport(name, A) {
  if (!A || (!A.clips.length && !A.lost.length)) return;
  const li = (x) => `<li>${x}</li>`;
  info(`Animation in ${esc(name)}`, `<p class="expl">Scene "${esc(A.scene)}": frames ${A.start}–${A.end} at ${+A.fps.toFixed(3)} fps (${A.seconds} s). Times are kept exactly: Diffuser works in seconds.</p>
    ${A.clips.length ? `<b>Came in as clips</b> (Inspector › Animation, or an Animation Playback Track):<ul>${A.clips.map((c) => li(`${esc(c.name)}: frames ${c.frames[0]}–${c.frames[1]} (${c.from}–${c.to} s) · ${esc(c.kinds.join(', '))}`)).join('')}${A.timeline ? li('<b>Scene timeline</b>: the whole timeline as Blender plays it (NLA strips, every object together): it plays on the timeline.') : ''}</ul>` : ''}
    ${A.armatures.length ? `<p>Armatures: ${A.armatures.map((a) => `${esc(a.name)} (${a.bones} bones)`).join(', ')}, with their skinning.</p>` : ''}
    ${A.baked.length ? `<p class="muted">Baked frame by frame: ${esc(A.baked.join('; '))}.</p>` : ''}
    ${A.lost.length ? `<div class="warnbox"><b>Not carried</b><ul style="margin:4px 0 0 16px">${A.lost.map((l) => li(`${esc(l.what)}: ${esc(l.why)}`)).join('')}</ul></div>` : ''}`);
}
export async function blenderMissing() {
  const v = await choose('Blender was not found', `Diffuser uses your own Blender (3.6 or newer) to read .blend files. It looked in Program Files\\Blender Foundation and in Steam.<br><br>Install Blender from blender.org, or show Diffuser where <b>blender.exe</b> is.`, [[null, 'Cancel'], ['site', 'Open blender.org'], ['pick', 'Choose blender.exe…', true]]);
  if (v === 'site') bridge.openExternal('https://www.blender.org/download/');
  if (v === 'pick') { const p = await bridge.pickPath({ title: 'Choose blender.exe', filters: [{ name: 'Blender', extensions: ['exe'] }] }); if (p) { await bridge.setBlender(p); setSetting('blenderPath', p); toast('Blender location saved. Try the import again.'); } }
}
// Smart .wsk import: the file is read first; then the kit library (its pieces in the Assets panel,
// optionally placed) and the level (rebuilt from its grid cells) can be brought in independently.
async function importWsk(f) {
  const col = await parseWsk(f.data);
  const info = inspectWsk(col);
  if (!info.hasMeshes) { if (IMPORT_OPTS) throw new Error("This .wsk file doesn't have any meshes to import."); await uiInfo('Nothing to import', "This .wsk file doesn't have any meshes to import."); return []; }
  if (IMPORT_OPTS) {   // MCP: the choices come with the call
    const W = IMPORT_OPTS.wsk || {}; const pcs = info.pieces.filter((p) => p.meshParts > 0);
    const lv = W.level === false || !info.levels.length ? null : (info.levels.find((l) => l.name === W.level) || info.levels.find((l) => l.index === info.levelIdx) || info.levels[0]);
    return importWskChoices(f, col, info, { kit: W.kit !== false, sel: (W.place || []).map((nm) => pcs.find((p) => p.name === nm || p.id === nm)).filter(Boolean), row: true, level: lv, cell: W.cell || 2 });
  }
  const pieces = info.pieces.filter((p) => p.meshParts > 0);
  const L = info.levels; const lvDefault = Math.max(0, L.findIndex((l) => l.index === info.levelIdx));
  const anims = info.animations;
  const found = [
    `<li><b>${info.meshPieces}</b> piece${info.meshPieces > 1 ? 's' : ''} with meshes${info.pieces.length > info.meshPieces ? ` (${info.pieces.length - info.meshPieces} empty, skipped)` : ''}, ${info.textures} texture${info.textures === 1 ? '' : 's'}${info.meshAssets ? `, ${info.meshAssets} imported mesh${info.meshAssets > 1 ? 'es' : ''}` : ''}${info.shaders ? `, ${info.shaders} shader${info.shaders > 1 ? 's' : ''}` : ''}: the <b>kit library</b></li>`,
    L.length ? `<li><b>${L.length}</b> level${L.length > 1 ? 's' : ''} (${L.map((l) => `${esc(l.name)}: ${l.tiles} tile${l.tiles > 1 ? 's' : ''}`).join(', ')})</li>` : '<li>No level</li>',
    anims ? `<li><b>${anims}</b> animation${anims > 1 ? 's' : ''} on ${info.animatedPieces} piece${info.animatedPieces > 1 ? 's' : ''}: they come in as clips the timeline can play</li>` : '<li>No animations</li>',
  ];
  const chosen = await new Promise((res) => {
    const d = openDialog(`<h3>Import "${esc(info.name || f.name)}"</h3>
      <p class="expl">Diffuser read the Whisk file. It contains:</p><ul class="wsk-found">${found.join('')}</ul>
      <label class="row wsk-opt"><input type="checkbox" data-a="kit" checked><span><b>Import the kit library</b><br><span class="muted">Its pieces go to the Assets panel, ready to place (drag one into the viewport, or Add to scene).</span></span></label>
      <div class="wsk-sub" data-sub="kit">
        <label class="row"><input type="checkbox" data-a="place" ${L.length ? '' : 'checked'}>Also place pieces in the scene</label>
        <div data-sub="place" ${L.length ? 'hidden' : ''}>
          <div class="row" style="margin:4px 0"><button data-a="all">Select all</button><button data-a="none">None</button><span class="grow"></span><label><input type="checkbox" data-a="row" checked>Spread in a row (6 m apart)</label></div>
          <div class="wsk-list">${pieces.map((p, i) => `<label class="row" style="padding:3px 4px"><input type="checkbox" data-i="${i}" ${i < 12 ? 'checked' : ''}>${esc(p.name)}${p.anims.length ? ` <span class="muted">· ${p.anims.length} anim</span>` : ''}</label>`).join('')}</div>
        </div>
      </div>
      <label class="row wsk-opt ${L.length ? '' : 'dim'}"><input type="checkbox" data-a="level" ${L.length ? 'checked' : 'disabled'}><span><b>Load the level</b><br><span class="muted">${L.length ? 'Every tile becomes a piece in the scene, where Whisk\'s grid put it, under one node.' : 'This file has no level.'}</span></span></label>
      ${L.length ? `<div class="wsk-sub" data-sub="level">
        ${L.length > 1 ? `<div class="prop"><label>Level</label><select data-a="lv">${L.map((l, i) => `<option value="${i}" ${i === lvDefault ? 'selected' : ''}>${esc(l.name)} (${l.tiles} tiles)</option>`).join('')}</select><span></span></div>` : ''}
        <div class="prop"><label data-tip="Whisk's grid cell (Whisk › grid menu). Whisk doesn't save it in the file: 2 m unless you changed it.">Cell size</label><select data-a="cell">${[0.5, 1, 2, 4, 8].map((c) => `<option ${c === 2 ? 'selected' : ''}>${c}</option>`).join('')}</select><span class="muted">m (height 1 m)</span></div>
        ${L.some((l) => l.missing) ? `<div class="muted" style="font-size:.9em">${L.reduce((a, l) => a + l.missing, 0)} tile(s) use pieces that are missing or empty: they are skipped.</div>` : ''}
      </div>` : ''}
      <div class="warnbox"><b>${esc(CONVERT_WARNING)}</b><br>Whisk shapes, edited meshes, groups, pixel textures (with their hue shifts), shaders and idle animations are rebuilt with Whisk's own code. The pixel AO bake, autotile rules and variants stay in Whisk (the file is kept in the project, so exporting back to .wsk loses nothing).</div>
      <div class="btns"><button data-a="cancel">Cancel</button><button class="primary" data-a="ok">Import</button></div>`, { cls: 'wsk-dlg', onKey: (e) => { if (e.key === 'Escape') { d.close(); res(null); } } });
    const q = (s) => d.card.querySelector(s); const boxes = [...d.card.querySelectorAll('[data-i]')];
    const sync = () => {
      q('[data-sub=kit]').hidden = !q('[data-a=kit]').checked; const pl = q('[data-sub=place]'); pl.hidden = !q('[data-a=place]').checked;
      const lv = q('[data-sub=level]'); if (lv) lv.hidden = !q('[data-a=level]').checked;
      q('[data-a=ok]').disabled = !q('[data-a=kit]').checked && !q('[data-a=level]').checked;
    };
    for (const k of ['kit', 'place', 'level']) q(`[data-a=${k}]`).onchange = sync; sync();
    q('[data-a=all]').onclick = () => boxes.forEach((b) => (b.checked = true));
    q('[data-a=none]').onclick = () => boxes.forEach((b) => (b.checked = false));
    q('[data-a=cancel]').onclick = () => { d.close(); res(null); };
    q('[data-a=ok]').onclick = () => {
      const kit = q('[data-a=kit]').checked, place = kit && q('[data-a=place]').checked, level = q('[data-a=level]').checked;
      const sel = place ? boxes.filter((b) => b.checked).map((b) => pieces[+b.dataset.i]) : [];
      const lv = L.length ? L[+(q('[data-a=lv]')?.value ?? lvDefault)] : null; const cell = +(q('[data-a=cell]')?.value || 2);
      d.close(); res({ kit, sel, row: q('[data-a=row]').checked, level: level ? lv : null, cell });
    };
  });
  if (!chosen) return [];
  return importWskChoices(f, col, info, chosen);
}
// also used by MCP: { kit, sel:[{id,name}], row, level:{index,name}|null, cell }
export async function importWskChoices(f, col, info, { kit = true, sel = [], row = true, level = null, cell = 2 }) {
  checkpoint();
  const meta = { pieces: info.pieces.filter((p) => p.meshParts > 0).map((p) => ({ id: p.id, name: p.name, anims: p.anims.map((a) => a.name) })), collection: info.name, version: info.version, levels: info.levels.map((l) => ({ id: l.id, name: l.name, tiles: l.tiles })), library: !!kit };
  const asset = addAsset({ name: f.name, kind: 'wsk', files: new Map([[baseName(f.name), f.data]]), main: baseName(f.name), src: f.path || '', meta });
  const out = sel.map((p, i) => { const n = place(asset, { piece: p.id, name: p.name, offset: row ? [i * 6 - (sel.length - 1) * 3, 0, 0] : [0, 0, 0] }); n.props.whisk = { collection: info.name, piece: p.id }; return n; });
  let lvNode = null, tiles = 0;
  if (level) {
    const byId = new Map(info.pieces.map((p) => [p.id, p]));
    lvNode = addNode('Node3D', { name: level.name || 'level', props: {} }); lvNode.props.whisk = { collection: info.name, level: level.id, levelName: level.name, cell: [cell, 1, cell] };
    for (const c of levelCells(col, level.index, [cell, 1, cell])) {
      const pc = byId.get(c.piece); if (!pc || !pc.meshParts) continue;
      const n = addNode('Instance', { parent: lvNode.id, name: pc.name, pos: c.pos, rot: [0, c.rotY, 0], opts: { asset: asset.id, piece: pc.id } });
      // tiles play their autoplay animation (as in Whisk's level tester), and don't each announce it
      const auto = pc.anims.find((a) => a.autoplay); n.props.clip = auto ? auto.name : '[stop]';
      n.props.whisk = { collection: info.name, piece: pc.id, cell: [c.x, c.y, c.z], r: c.r, ...(c.set ? { set: c.set } : {}) };
      tiles++;
    }
    out.push(lvNode);
    // animated tiles need a timeline to play on: an "idle" animation as long as the longest autoplay clip
    const autos = [...byId.values()].flatMap((p) => p.anims.filter((a) => a.autoplay));
    if (autos.length && !P.doc.animations.length) { const a = newAnimation('idle'); a.length = Math.max(...autos.map((x) => x.length)); a.loop = 'linear'; setAnim(a.id); }
  }
  markDirty();
  const bits = [kit ? `the kit library (${meta.pieces.length} pieces, in Assets)` : '', sel.length ? `${sel.length} piece${sel.length > 1 ? 's' : ''} placed` : '', lvNode ? `level "${esc(level.name)}" (${tiles} tiles)` : ''].filter(Boolean);
  toast(`Imported from ${esc(f.name)}: ${bits.join(', ')}.`);
  if (lvNode) { S.sel = [lvNode.id]; bus.emit('sel'); }
  return out;
}
export async function reimport(assetId) {
  const a = P.doc.assets[assetId]; if (!a) return;
  if (!bridge.native || !a.src) { toast('The original file location is unknown, so it can\'t be read again.', 'warn'); return; }
  if (!(await bridge.exists(a.src))) { toast(`"${esc(a.src)}" is no longer there.`, 'warn'); return; }
  const f = { path: a.src, name: baseName(a.src), data: await bridge.readFile(a.src) };
  let files;
  if (a.meta?.from) {
    if (!(await conversionWarning(`Convert "${f.name}" again with Blender?`, ['Blender converts the file again; the nodes that use it update.']))) return;
    const r = await bridge.blenderConvert(a.src, { ext: a.meta.from }); if (!r.ok) { toast(esc(r.error), 'warn'); return; }
    files = new Map([[a.main, new Uint8Array(r.data)]]); if (r.timeline) files.set(a.main.replace(/\.glb$/, '_timeline.glb'), new Uint8Array(r.timeline));
    for (const [k, v] of Object.entries(r.matFiles || {})) files.set('mats/' + k, new Uint8Array(v));
    if (r.report) a.meta = { ...a.meta, anim: animSummary(r.report), materials: r.report.materials || null };
  } else files = (await gatherSidecars(f, a.kind)).files;
  checkpoint();
  // a new asset id, so undo can still go back to the old bytes (blobs are never deleted while the project is open)
  const nid = assetId.replace(/_r\w+$/, '') + '_r' + Date.now().toString(36);
  P.blobs.set(nid, files); P.doc.assets[nid] = { ...a, id: nid, files: [...files.keys()], added: new Date().toISOString() };
  for (const n of Object.values(P.doc.scene.nodes)) if (n.type === 'Instance' && n.props.asset === assetId) n.props.asset = nid;
  delete P.doc.assets[assetId];
  markDirty(); toast(`Reimported ${esc(f.name)}.`);
}
