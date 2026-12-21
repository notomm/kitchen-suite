// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kits (Kitchen Suite guide §11 Diffuser): the user's own reusable pieces, kept in DiffuserData so every project sees them.
//   kit-effects.json  Effect kit: saved effect setups (any nodes but imported models, with the project sprites they use);
//                     shown in Quick FX › My effects and Kits › Effects
//   kit-worlds.json   Scene / World kit: the World (sky, HDRI, exposure, fog, AO, reflections, GI, tone mapping…),
//                     the viewing camera's depth of field and, optionally, a floor that collides; HDRIs of the project
//                     itself are kept beside it as kit-hdri-<id>.bin
//   kit-media.json    Exported media: every still, video, sequence, flipbook and game-engine render Diffuser saved
// A kit file (.dfkit, JSON: { format: 'diffuser-kit', kind, items }) moves kits between computers.
import { P, node, addNode, checkpoint, markDirty } from './doc.js';
import { bus } from './state.js';
import { bridge, toB64, fromB64 } from './bridge.js';

const FILES = { effects: 'kit-effects.json', worlds: 'kit-worlds.json', media: 'kit-media.json' };
const cache = {};
const deep = (o) => JSON.parse(JSON.stringify(o));
const id = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const loading = {};
export async function kitList(kind) {   // one load per kind, even when two saves arrive together
  if (!cache[kind]) { loading[kind] ||= bridge.readJSON(FILES[kind], []).then((v) => (cache[kind] = Array.isArray(v) ? v : [])); await loading[kind]; }
  return cache[kind];
}
async function store(kind) { await bridge.writeJSON(FILES[kind], cache[kind] || []); bus.emit('kits', kind); }
export async function kitRemove(kind, itemId) {
  const L = await kitList(kind); const i = L.findIndex((x) => x.id === itemId); if (i < 0) return false;
  const [it] = L.splice(i, 1); if (it.hdriBin) await bridge.removeData(it.hdriBin); await store(kind); return true;
}
export async function kitRename(kind, itemId, name) { const it = (await kitList(kind)).find((x) => x.id === itemId); if (!it || !name.trim()) return; it.name = name.trim().slice(0, 60); await store(kind); }

// ---------- Effect kit ----------
const SKIP_TYPES = new Set(['Instance']);   // they need their file: import it again in the other project
function serial(n) { return { type: n.type, name: n.name, pos: n.pos, rot: n.rot, scl: n.scl, visible: n.visible, props: deep(n.props), children: n.children.map(node).filter((c) => c && !SKIP_TYPES.has(c.type)).map(serial) }; }
const walk = (list, fn) => { for (const n of list) { fn(n); walk(n.children || [], fn); } };
/** the selected nodes (whole subtrees) as an Effect kit item; returns the item or throws */
export async function saveEffect(ids, name, thumb = null) {
  const sel = ids.map(node).filter(Boolean); const set = new Set(sel.map((n) => n.id));
  const top = sel.filter((n) => { let p = n.parent; while (p) { if (set.has(p)) return false; p = node(p)?.parent; } return true; }).filter((n) => n.id !== P.doc.scene.root);
  const skipped = top.filter((n) => SKIP_TYPES.has(n.type)).length; const keep = top.filter((n) => !SKIP_TYPES.has(n.type));
  if (!keep.length) throw new Error(skipped ? 'Imported models can\'t go in a kit (they need their file): select the effects themselves.' : 'Select the effect (or the group holding its layers) first.');
  const nodes = keep.map(serial); const o = nodes[0].pos.slice(); for (const n of nodes) n.pos = [n.pos[0] - o[0], n.pos[1], n.pos[2] - o[2]];
  // project sprites travel with the effect
  const sprites = {}; walk(nodes, (n) => { const t = n.props?.material?.texture; if (typeof t === 'string' && t.startsWith('sprite:') && P.doc.sprites?.[t.slice(7)]) sprites[t.slice(7)] = deep(P.doc.sprites[t.slice(7)]); });
  const kinds = new Set(); walk(nodes, (n) => kinds.add(n.type));
  const item = { id: id('fx'), name: (name || keep[0].name).slice(0, 60), saved: new Date().toISOString(), thumb, nodes, sprites, types: [...kinds], color: firstColor(nodes) };
  const L = await kitList('effects'); L.unshift(item); await store('effects');
  return { item, skipped };
}
function firstColor(nodes) { let c = null; walk(nodes, (n) => { if (c) return; const r = n.props?.process?.color_ramp; if (r?.length) c = r[Math.floor(r.length / 2)].c; else if (n.props?.process?.color && n.props.process.color !== '#ffffff') c = n.props.process.color; }); return c || '#8aa0c8'; }
/** adds a saved effect to the scene (at pos, or under the selected node's position) */
export function applyEffect(item, { pos = null } = {}) {
  checkpoint(); const root = P.doc.scene.root; const made = [];
  for (const [k, s] of Object.entries(item.sprites || {})) if (!P.doc.sprites?.[k]) { (P.doc.sprites ||= {})[k] = deep(s); bus.emit('sprites'); }
  const add = (n, parent, top) => {
    const m = addNode(n.type, { parent, name: n.name, pos: top && pos ? [n.pos[0] + pos[0], n.pos[1] + pos[1], n.pos[2] + pos[2]] : n.pos, rot: n.rot, scl: n.scl, props: deep(n.props) });
    if (n.visible === false) m.visible = false; if (top) made.push(m);
    for (const c of n.children || []) add(c, m.id, false);
  };
  for (const n of item.nodes) add(n, root, true);
  markDirty(); return made;
}

// ---------- Scene / World kit ----------
const WORLD_SKIP = new Set(['__proto__']);
/** the World as it is now (+ the viewing camera's focus, + an optional floor) as a World kit item */
export async function saveWorld(name, { floor = false, thumb = null, camera = null } = {}) {
  const w = deep(P.doc.world); for (const k of WORLD_SKIP) delete w[k];
  const item = { id: id('w'), name: (name || 'Scene').slice(0, 60), saved: new Date().toISOString(), thumb, world: w };
  if (camera) { const c = camera.props; item.dof = { dof: !!c.dof, focus_distance: c.focus_distance, f_stop: c.f_stop, dof_near_transition: c.dof_near_transition, dof_far_transition: c.dof_far_transition }; }
  if (floor) {
    const f = Object.values(P.doc.scene.nodes).find((n) => n.type === 'MeshInstance3D' && n.props.mesh?.type === 'PlaneMesh' && /floor|ground/i.test(n.name));
    item.floor = f ? { name: f.name, pos: f.pos, rot: f.rot, scl: f.scl, props: deep(f.props) } : { name: 'Floor', pos: [0, 0, 0], props: null };
  }
  // an HDRI from this project's files travels beside the kit (the library ones are built in)
  const key = w.hdri?.key || '';
  if (key.startsWith('asset:')) {
    const a = P.doc.assets[key.slice(6)]; const bytes = a && P.blobs.get(a.id)?.get(a.main);
    if (bytes) { item.hdriBin = `kit-hdri-${item.id}.bin`; item.hdriName = a.main; await bridge.writeDataBin(item.hdriBin, bytes); }
  }
  const L = await kitList('worlds'); L.unshift(item); await store('worlds'); return item;
}
/** one-click apply: the World, the camera focus, the floor (one undo step) */
export async function applyWorld(item, { camera = null } = {}) {
  checkpoint(); const notes = [];
  const w = deep(item.world);
  if (w.hdri?.key?.startsWith('asset:') && !P.doc.assets[w.hdri.key.slice(6)]) {
    const bytes = item.hdriBin && await bridge.readDataBin(item.hdriBin);
    if (bytes) { const { addHdriFile } = await import('./hdri.js'); w.hdri.key = await addHdriFile(item.hdriName || 'kit.hdr', bytes); }
    else { notes.push('its HDRI file is missing: the built-in Studio HDRI is used'); w.hdri.key = 'lib:studio'; }
  }
  P.doc.world = w;
  if (item.dof && camera) Object.assign(camera.props, item.dof);
  else if (item.dof?.dof) notes.push('it has a depth of field, but there is no camera to put it on');
  if (item.floor) {
    const have = Object.values(P.doc.scene.nodes).some((n) => n.type === 'MeshInstance3D' && n.props.mesh?.type === 'PlaneMesh' && /floor|ground/i.test(n.name));
    if (!have) { const f = item.floor; const n = addNode('MeshInstance3D', { name: f.name || 'Floor', pos: f.pos, rot: f.rot, scl: f.scl, opts: { mesh: 'PlaneMesh' } }); if (f.props) n.props = deep(f.props); else n.props.mesh.size = [20, 20]; }
  }
  markDirty(); bus.emit('doc'); return notes;
}

// ---------- Exported media ----------
const MEDIA_MAX = 400;
export function effectsInScene() {
  const out = [];
  for (const n of Object.values(P.doc.scene.nodes)) {
    if (n.type === 'GPUParticles3D' || n.type === 'GasVolume3D' || n.type === 'FluidDomain3D') out.push(n.name);
  }
  return [...new Set(out)].slice(0, 6);
}
export function thumbOf(canvas, max = 160) {
  if (!canvas?.width) return null; const k = Math.min(1, max / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(canvas.width * k)); c.height = Math.max(1, Math.round(canvas.height * k));
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); try { return c.toDataURL('image/jpeg', 0.75); } catch { return null; }
}
/** one saved render: { path, kind: image|video|gif|sequence|flipbook|engine, format, width, height, fps, frames, engine, canvas } */
export async function recordMedia(m) {
  if (!m?.path) return;
  const L = await kitList('media');
  const it = { id: id('m'), path: m.path, kind: m.kind || 'image', format: m.format || '', width: m.width || 0, height: m.height || 0, fps: m.fps || 0, frames: m.frames || 0, engine: m.engine || '', bytes: m.bytes || 0,
    project: P.doc.name || '', effects: effectsInScene(), time: new Date().toISOString(), thumb: m.thumb || thumbOf(m.canvas), native: bridge.native, target: m.target || '' };
  const i = L.findIndex((x) => x.path === it.path); if (i >= 0) L.splice(i, 1);
  L.unshift(it); if (L.length > MEDIA_MAX) L.length = MEDIA_MAX; await store('media');
}
bus.on('media-saved', (m) => { recordMedia(m).catch((e) => console.warn('media kit', e)); });
bus.on('game-rendered', (r) => { if (!r || r.cancelled || !r.dir) return; recordMedia({ path: r.dir, kind: 'engine', format: r.format, width: r.width, height: r.height, fps: r.fps, frames: r.frames, bytes: r.bytes, target: r.engine, engine: r.renderer || '' }).catch(() => {}); });

// ---------- kit files (.dfkit) ----------
export async function exportKit(kind) {
  const items = deep(await kitList(kind));
  for (const it of items) if (it.hdriBin) { const b = await bridge.readDataBin(it.hdriBin); if (b) it.hdriData = toB64(b); delete it.hdriBin; }
  const text = JSON.stringify({ format: 'diffuser-kit', version: 1, kind, saved: new Date().toISOString(), items });
  return new TextEncoder().encode(text);
}
export async function importKit(bytes) {
  let k; try { k = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error('This is not a Diffuser kit (.dfkit).'); }
  if (k?.format !== 'diffuser-kit' || !FILES[k.kind] || !Array.isArray(k.items)) throw new Error('This is not a Diffuser kit (.dfkit).');
  const L = await kitList(k.kind); let n = 0;
  for (const it of k.items) {
    if (!it || typeof it !== 'object') continue; it.id = id(k.kind[0]);
    if (it.hdriData) { it.hdriBin = `kit-hdri-${it.id}.bin`; await bridge.writeDataBin(it.hdriBin, fromB64(it.hdriData)); delete it.hdriData; }
    if (k.kind === 'media' && L.some((x) => x.path === it.path)) continue;
    L.push(it); n++;
  }
  await store(k.kind); return { kind: k.kind, added: n };
}
