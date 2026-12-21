// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Import: models (.glb .gltf .fbx .wsk), pictures (.png .jpg .webp), layered pictures (.ora, a folder of PNGs) and sounds.
// Every file is copied into the project (so a .spat is self-contained). A model's own animations become Spatula animations
// with Godot tracks (3D position/rotation/scale per node and bone, blend shapes), ready to edit.
import { unzipSync, strFromU8 } from '../../vendor/jsm/libs/fflate.module.js';
import { P, BLOBS, checkpoint, markDirty, makeObject, addObject, select, obj, is2D, objectPath, uniqueAnimName, emit } from '../core/doc.js';
import { newAnimation, newTrack, setKey, newId } from '../core/anim.js';
import { loadAsset, instance, clearModelCache } from './models.js';
import { decodeWsk } from './wsk.js';
import { gltfToGlb } from './gltfpack.js';
import { NATIVE } from '../bridge.js';
import { ask } from '../ui.js';

export const MODEL_EXT = ['glb', 'gltf', 'fbx', 'wsk'], IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp'], AUDIO_EXT = ['wav', 'ogg', 'mp3'], LAYERED_EXT = ['ora', 'psd', 'psb', 'procreate', 'ai'];
export const IMPORT_EXT = [...MODEL_EXT, ...IMAGE_EXT, ...LAYERED_EXT, ...AUDIO_EXT];
export const extOf = (n) => String(n).split('.').pop().toLowerCase();
const baseName = (n) => String(n).split(/[\\/]/).pop();
const stem = (n) => baseName(n).replace(/\.[^.]+$/, '');

export function addAsset(name, kind, bytes, meta = {}) {
  const id = newId('a'), ext = kind === 'audio' ? extOf(name) : kind === 'png' ? (IMAGE_EXT.includes(extOf(name)) ? extOf(name) : 'png') : kind;
  P.doc.assets[id] = { name: baseName(name), kind, file: `assets/${id}.${ext}`, size: bytes.length, meta }; BLOBS.set(id, bytes); return id;
}
export function imageSize(bytes) {
  return new Promise((res, rej) => { const url = URL.createObjectURL(new Blob([bytes])); const i = new Image(); i.onload = () => { res([i.width, i.height]); URL.revokeObjectURL(url); }; i.onerror = () => { rej(new Error('cannot read this picture')); URL.revokeObjectURL(url); }; i.src = url; });
}
const parent2D = () => { const s = P.sel && !P.sel.inner ? obj(P.sel.id) : null; return s && s.type === 'node2d' ? s.id : null; };
const canvasCentre = () => { const c = P.doc.view?.canvas || [1152, 648]; return [Math.round(c[0] / 2), Math.round(c[1] / 2)]; };

/**
 * files: [{ name, bytes }]. Returns the ids of the new nodes. The caller has made a checkpoint.
 * Pictures imported together become layers of one Node2D (like a layered file).
 */
/** a file a .gltf points to: one chosen together with it (by name), or (desktop) the file at that place next to it */
async function sibling(f, uri, siblings = []) {
  const name = uri.split(/[\\/]/).pop().toLowerCase(), hit = siblings.find(s => s.name.toLowerCase() === name); if (hit) return hit.bytes;
  if (NATIVE && f.path && !/^[a-z]+:\/\//i.test(uri)) return NATIVE.readFile(f.path.replace(/[^\\/]*$/, '') + uri.replace(/^\.\//, '')).catch(() => null);
  return null;
}
export async function importFiles(files, opts = {}) {
  const made = [], pics = files.filter(f => IMAGE_EXT.includes(extOf(f.name))), msgs = [];
  for (const f of files) {
    const ext = extOf(f.name);
    if (MODEL_EXT.includes(ext)) made.push(...await importModel(f, msgs, opts));
    else if (LAYERED_EXT.includes(ext)) made.push(await importLayered(f, msgs));
    else if (AUDIO_EXT.includes(ext)) { const d = await audioDuration(f.bytes); addAsset(f.name, 'audio', f.bytes, { duration: d }); msgs.push(`Sound “${baseName(f.name)}” added: use it in an Audio Playback track`); }
  }
  if (pics.length) {
    let parent = parent2D();
    if (pics.length > 1 && !opts.flat) { const g = addObject(makeObject('node2d', opts.groupName || stem(pics[0].name) + ' layers'), parent); g.props.position = canvasCentre(); parent = g.id; made.push(g.id); }
    for (const f of pics) { const [w, h] = await imageSize(f.bytes); const id = addAsset(f.name, 'png', f.bytes, { w, h, pixel: w <= 256 && h <= 256 });
      const s = addObject(makeObject('sprite', stem(f.name), { asset: id }), parent); s.props.position = parent ? [0, 0] : canvasCentre(); made.push(s.id); }
  }
  return { made, msgs };
}
// ---------------------------------------------------------------- models
async function importModel(f, msgs, opts = {}) {
  const ext = extOf(f.name), made = [];
  if (ext === 'wsk') {
    const col = await decodeWsk(f.bytes); const pieces = col.pieces.map(p => ({ id: p.id, name: p.name || 'piece' }));
    if (!pieces.length) throw new Error('this Whisk file has no pieces');
    // Whisk levels (Level Tester: pieces painted on a grid) come in as GridMap nodes (Director: the set of a cutscene)
    const levels = (col.levels || []).filter(L => L && Object.keys(L.cells || {}).length);
    let chosen = levels.length ? [] : pieces.slice(0, 1), lv = levels.slice(0, 1);
    if (pieces.length > 1 || levels.length) { const r = await ask(`What to bring in from “${col.name || stem(f.name)}”?`, [{ type: 'note', label: 'Each piece becomes a model in the scene (each of its parts can be animated on its own). Each level becomes a GridMap of those pieces, a set for the Director.' },
        ...levels.slice(0, 10).map((L, i) => ({ type: 'check', label: `Level: ${L.name || 'level'} (${Object.keys(L.cells).length} cells)`, value: i === 0 })), ...pieces.slice(0, 40).map((p, i) => ({ type: 'check', label: p.name, value: !levels.length && i === 0 })), ...(levels.length ? [{ type: 'number', label: 'Level cell size (m): Whisk keeps it in its workspace (top bar ▸ cell), not in the file', value: +(col.grid?.cell || 2), step: 0.5, min: 0.25 }] : [])], 'Import');
      if (!r) return []; const nl = Math.min(10, levels.length); if (levels.length) col.grid = { cell: +r[nl + Math.min(40, pieces.length)] || 2 }; lv = levels.slice(0, nl).filter((L, i) => r[i]); chosen = pieces.slice(0, 40).filter((p, i) => r[nl + i]); if (!chosen.length && !lv.length) return []; }
    const id = addAsset(f.name, 'wsk', f.bytes, { pieces, collection: col.name || stem(f.name) });
    chosen.forEach((p, i) => { const o = addObject(makeObject('model', p.name, { asset: id, piece: p.id })); o.props.position = [i * 5, 0, 0]; made.push(o.id); });
    const c = +(col.grid?.cell || col.cell || 2) || 2;   // Whisk's default grid: 2 × 1 × 2 m cells, centred on X and Z (GridMap cell_center_y off)
    for (const L of lv) { const o = addObject(makeObject('gridmap', L.name || 'Level', { asset: id, level: L.id, cell: [c, 1, c], cells: JSON.parse(JSON.stringify(L.cells)) })); made.push(o.id); }
    return made;
  }
  // a .gltf and the files it points to (its .bin, its textures) become one self-contained .glb
  let kind = ext, bytes = f.bytes;
  if (ext === 'gltf') { let r; try { r = await gltfToGlb(new TextDecoder().decode(f.bytes), (uri) => sibling(f, uri, opts.siblings)); bytes = r.glb; kind = 'glb'; }
    catch (e) { throw new Error(`“${baseName(f.name)}” could not be read: ${e.message}.`); }
    if (r.missing.length) msgs.push({ warn: `“${baseName(f.name)}”: the picture${r.missing.length > 1 ? 's' : ''} ${r.missing.map(n => '“' + n + '”').join(', ')} could not be found next to it, so ${r.missing.length > 1 ? 'they show' : 'it shows'} plain grey. Import the .gltf again with ${r.missing.length > 1 ? 'them' : 'it'} beside it (or chosen together).` }); }
  const id = addAsset(f.name, kind, bytes, {});
  let src; try { src = await loadAsset(id); } catch (e) { delete P.doc.assets[id]; BLOBS.delete(id); clearModelCache(id); throw new Error(`“${baseName(f.name)}” could not be read (${e.message}).`); }
  P.doc.assets[id].meta.clips = src.clips.length;
  const o = addObject(makeObject('model', stem(f.name), { asset: id })); made.push(o.id);
  if (src.clips.length) { const n = await clipsToAnims(o, src.clips); if (n) msgs.push(`${n} animation${n > 1 ? 's' : ''} from “${baseName(f.name)}” imported as Godot tracks`); }
  return made;
}
/** three.js animation clips -> Godot animations (position_3d / rotation_3d / scale_3d / blend_shape tracks) */
export async function clipsToAnims(o, clips) {
  const inst = await instance(o.asset, o.piece, o.applied); const base = objectPath(o); let n = 0;
  for (const clip of clips) {
    const nm = !clip.name || /^(mixamo\.com|take ?\d*|default|anim|Armature\|.*)$/i.test(clip.name) ? o.name : clip.name;   // Mixamo files: name the animation after the file
    const a = newAnimation(uniqueAnimName(nm), { length: +Math.max(0.001, clip.duration).toFixed(4), loop: /loop|cycle|idle|walk|run/i.test(nm) ? 'linear' : 'none', step: 1 / (P.doc.fps || 30) });
    for (const kt of clip.tracks) {
      const dot = kt.name.lastIndexOf('.'), nodeName = kt.name.slice(0, dot), prop = kt.name.slice(dot + 1);
      const node = inst.root.getObjectByName(nodeName) || inst.root.getObjectByProperty('uuid', nodeName) || (inst.root.name === nodeName ? inst.root : null); if (!node) continue;
      const key = node === inst.root ? '' : inst.index.byNode.get(node); if (key === undefined) continue;
      const path = base + (key ? '/' + key : ''); const times = kt.times, vals = kt.values, isz = vals.length / times.length;
      const cubicSpline = kt.createInterpolant && kt.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline;
      const size = cubicSpline ? isz / 3 : isz, off = cubicSpline ? size : 0, stride = cubicSpline ? size * 3 : size;
      const interp = kt.getInterpolation?.() === 2300 ? 'nearest' : cubicSpline || kt.getInterpolation?.() === 2302 ? 'cubic' : 'linear';
      const at = (i) => Array.from(vals.slice(i * stride + off, i * stride + off + size));
      if (prop === 'position' || prop === 'quaternion' || prop === 'scale') {
        const type = { position: 'position_3d', quaternion: 'rotation_3d', scale: 'scale_3d' }[prop]; const tr = newTrack(type, path, null, { interp: interp === 'cubic' && prop === 'quaternion' ? 'linear' : interp });
        for (let i = 0; i < times.length; i++) tr.keys.push({ t: +times[i].toFixed(5), v: at(i), e: 1 }); tr.imported = true; a.tracks.push(tr);
      } else if (prop === 'morphTargetInfluences') {
        const mesh = node.isMesh ? node : node.children.find(c => c.morphTargetDictionary); const names = mesh?.morphTargetDictionary ? Object.entries(mesh.morphTargetDictionary).sort((x, y) => x[1] - y[1]).map(x => x[0]) : [];
        names.forEach((nm, mi) => { const tr = newTrack('blend_shape', path + ':' + nm, 'float', { interp }); for (let i = 0; i < times.length; i++) tr.keys.push({ t: +times[i].toFixed(5), v: vals[i * stride + off + mi], e: 1 }); tr.imported = true; a.tracks.push(tr); });
      }
    }
    if (a.tracks.length) { P.doc.anims.push(a); n++; if (!P.doc.current || P.doc.current === 'RESET' || !P.doc.anims.find(x => x.name === P.doc.current)?.tracks.length) P.doc.current = a.name; }
  }
  return n;
}
// ---------------------------------------------------------------- OpenRaster (.ora: Krita, GIMP, MyPaint): one sprite per layer, in a Node2D
/** OpenRaster: stack.xml (top first, <stack> = group) -> the layered tree */
async function readOra(f) {
  let files; try { files = unzipSync(f.bytes); } catch { throw new Error(`“${baseName(f.name)}” is not an OpenRaster file`); }
  const xml = files['stack.xml'] && new DOMParser().parseFromString(strFromU8(files['stack.xml']), 'application/xml'); if (!xml) throw new Error('the .ora has no stack.xml');
  const img = xml.querySelector('image'); const W = +img?.getAttribute('w') || 0, H = +img?.getAttribute('h') || 0;
  const walk = async (el) => { const out = []; for (const c of [...el.children].reverse()) {
    const common = { name: c.getAttribute('name') || '', visible: c.getAttribute('visibility') !== 'hidden', opacity: +(c.getAttribute('opacity') ?? 1) };
    if (c.tagName === 'stack') out.push({ type: 'group', ...common, name: common.name || 'Group', children: await walk(c) });
    else if (c.tagName === 'layer') { const src = c.getAttribute('src'), bytes = files[src]; if (!bytes) continue; const [w, h] = await imageSize(bytes);
      out.push({ type: 'layer', ...common, name: common.name || stem(src), blend: 'normal', x: +c.getAttribute('x') || 0, y: +c.getAttribute('y') || 0, w, h, png: bytes }); } }
    return out; };
  const top = xml.querySelector('image > stack'); return { W, H, children: top ? await walk(top) : [], warnings: [] };
}
/**
 * Layered pictures (.ora .psd .psb .procreate .ai) -> a 2D rig hierarchy: the file is a Node2D, each group a Node2D whose pivot is
 * the middle of what it holds (so it rotates like a limb), each layer a Sprite2D cropped to its pixels. Hidden layers stay hidden,
 * opacity becomes modulate. Returns the root's id.
 */
async function importLayered(f, msgs) {
  const ext = extOf(f.name), L = await import('./layered.js');
  const doc = ext === 'ora' ? await readOra(f) : ext === 'procreate' ? await L.readProcreate(f.bytes) : ext === 'ai' ? await L.readAI(f.bytes) : L.readPSD(f.bytes);
  const name = stem(f.name); let n = 0, empty = 0;
  const root = addObject(makeObject('node2d', name), parent2D()); const c = canvasCentre(); root.props.position = [Math.round(c[0] - doc.W / 2), Math.round(c[1] - doc.H / 2)];
  // absolute (document px) boxes first, so groups know their middle
  const prep = (node) => { if (node.type === 'layer') { if (!node.png) { const k = L.cropLayer(node); if (!k) { empty++; return null; } node = k; } node.box = [node.x, node.y, node.x + node.w, node.y + node.h]; return node; }
    node.children = node.children.map(prep).filter(Boolean); if (!node.children.length) return null;
    node.box = node.children.reduce((b, k) => [Math.min(b[0], k.box[0]), Math.min(b[1], k.box[1]), Math.max(b[2], k.box[2]), Math.max(b[3], k.box[3])], [Infinity, Infinity, -Infinity, -Infinity]); return node; };
  const kids = doc.children.map(prep).filter(Boolean);
  const mid = (b) => [Math.round((b[0] + b[2]) / 2), Math.round((b[1] + b[3]) / 2)];
  const add = async (node, parentId, at) => {
    const pos = mid(node.box), local = [pos[0] - at[0], pos[1] - at[1]];
    if (node.type === 'group') { const g = addObject(makeObject('node2d', node.name), parentId); g.props.position = local; if (!node.visible) g.props.visible = false; if (node.opacity < 1) g.props.modulate = [1, 1, 1, +node.opacity.toFixed(3)];
      for (const k of node.children) await add(k, g.id, pos); return; }
    const bytes = node.png || await L.rgbaToPNG(node.rgba, node.w, node.h);
    const id = addAsset(`${name} - ${node.name}.png`, 'png', bytes, { w: node.w, h: node.h, pixel: node.w <= 256 && node.h <= 256 && ext !== 'ai' });
    const s = addObject(makeObject('sprite', node.name, { asset: id }), parentId); s.props.position = local; n++;
    if (node.opacity < 1) s.props.modulate = [1, 1, 1, +node.opacity.toFixed(3)]; if (!node.visible) s.props.visible = false;
  };
  for (const k of kids) await add(k, root.id, [0, 0]);
  if (!n) throw new Error(`“${baseName(f.name)}” has no visible pixels in any layer`);
  if (empty) doc.warnings.push(`${empty} empty layer${empty > 1 ? 's were' : ' was'} skipped.`);
  if (ext !== 'ora') msgs.push(`“${baseName(f.name)}”: ${n} layer${n > 1 ? 's' : ''} imported as Sprite2D nodes; groups became Node2D pivots`);
  for (const w of doc.warnings) msgs.push({ warn: `${baseName(f.name)}: ${w}` });
  return root.id;
}
async function audioDuration(bytes) { try { const ctx = new OfflineAudioContext(1, 1, 44100); const b = await ctx.decodeAudioData(bytes.slice().buffer); return +b.duration.toFixed(3); } catch { return 0; } }

/** add a node for an asset that is already in the project (Assets panel: double-click or drag) */
export async function addAssetNode(id, at = null) {
  const a = P.doc.assets[id]; if (!a) return null; checkpoint('Add ' + a.name);
  let o;
  if (a.kind === 'png') { o = addObject(makeObject('sprite', stem(a.name), { asset: id }), parent2D()); o.props.position = at || (o.parent ? [0, 0] : canvasCentre()); }
  else if (a.kind === 'wsk') { const pieces = a.meta.pieces || []; let pid = pieces[0]?.id; if (pieces.length > 1) { const r = await ask('Which piece?', [{ label: 'Piece', type: 'select', value: pid, options: pieces.map(p => ({ value: p.id, label: p.name })) }]); if (!r) { P.undo.pop(); return null; } pid = r[0]; }
    o = addObject(makeObject('model', pieces.find(p => p.id === pid)?.name || stem(a.name), { asset: id, piece: pid })); }
  else if (MODEL_EXT.includes(a.kind)) o = addObject(makeObject('model', stem(a.name), { asset: id }));
  else { P.undo.pop(); return null; }
  markDirty('objects'); select(o.id); emit('dim-for', o); return o;
}
export const nodesAre2D = (ids) => ids.map(obj).filter(Boolean).every(is2D);
