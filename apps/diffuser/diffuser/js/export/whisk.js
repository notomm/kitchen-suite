// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Export to Whisk (.wsk): the way back from Diffuser to Whisk, so a kit can travel both ways.
//  - Pieces that came from a .wsk are written back exactly as Whisk saved them (parts, groups,
//    textures, shaders, imported meshes, animations): nothing is lost on a round trip.
//  - Levels imported from a .wsk are written back from their tiles as they are now (moved, added
//    or deleted tiles included), snapped to Whisk's grid.
//  - Other meshes (Diffuser primitives, glTF/FBX/.blend models) become Whisk pieces of imported-mesh
//    parts, the same records Whisk makes when it imports a model (triangles, UVs, one texture each).
//  - A node's own animation (the current Diffuser animation) becomes a Whisk animation of its piece,
//    sampled at 30 fps.
import * as THREE from 'three';
import { P, node, nodes } from '../doc.js';
import { instantiate, clipsOf } from '../importers.js';
import { contentOf } from '../viewport.js';
import { parseWsk } from '../wsk.js';
import { offsetsFromMatrix } from '../whisk/anim.js';
import { OutDir, safeFile } from './common.js';
import { evalAt, localTRS, exportAnim } from './common.js';

const D2R = Math.PI / 180;
const rnd = (a, k = 4) => Array.from(a, (v) => +v.toFixed(k));
const uid = () => Math.random().toString(36).slice(2, 10);
async function gzip(bytes) { const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')); return new Uint8Array(await new Response(s).arrayBuffer()); }
function imageToCanvas(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d');
  if (img.data) { const d = new ImageData(img.width, img.height); const src = img.data; const n = src.length / (img.width * img.height);
    for (let i = 0; i < img.width * img.height; i++) { for (let k = 0; k < 3; k++) { const v = src[i * n + Math.min(k, n - 1)]; d.data[i * 4 + k] = src instanceof Float32Array || src instanceof Uint16Array ? Math.min(255, v * 255) : v; } d.data[i * 4 + 3] = n === 4 ? src[i * 4 + 3] : 255; }
    g.putImageData(d, 0, 0); }
  else g.drawImage(img, 0, 0);
  return c;
}
// meshes under root (in root's space) -> Whisk mesh records (Whisk's own importObject, assets.js)
function meshRecords(root, name, report) {
  const out = []; root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    if (!o.isMesh || o.visible === false || o.userData.pick || o.userData.glyph || o.userData.helper) return;
    if (o.isSkinnedMesh) report.skinned = (report.skinned || 0) + 1;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const g = o.geometry.clone(); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    const pos = g.attributes.position.array; const uv = g.attributes.uv ? Float32Array.from(g.attributes.uv.array) : new Float32Array(g.attributes.position.count * 2);
    // one record per material (geometry groups that share a material are merged, like a box's six faces)
    const byMat = new Map(); for (const gr of g.groups.length ? g.groups : [{ start: 0, count: g.index.count, materialIndex: 0 }]) { const k = mats[gr.materialIndex || 0] ? gr.materialIndex || 0 : 0; if (!byMat.has(k)) byMat.set(k, []); byMat.get(k).push(...g.index.array.slice(gr.start, gr.start + gr.count)); }
    for (const [mi, idx] of byMat) {
      const m = mats[mi] || mats[0];
      const img = m?.map?.image; let c, uvs = uv;
      if (img && img.width) { c = imageToCanvas(img); if (m.map.flipY) { uvs = Float32Array.from(uv); for (let i = 1; i < uvs.length; i += 2) uvs[i] = 1 - uvs[i]; } }
      else { c = document.createElement('canvas'); c.width = c.height = 4; const ctx = c.getContext('2d'); ctx.fillStyle = '#' + (m?.color ? m.color.getHexString() : 'cccccc'); ctx.fillRect(0, 0, 4, 4); }
      if (m && (m.isShaderMaterial || m.emissiveMap || (m.emissive && m.emissive.getHex()) || m.normalMap || m.metalness > 0.5 || m.transparent)) report.matLoss = (report.matLoss || 0) + 1;
      out.push({ name: o.name || name, pos: rnd(pos), uv: rnd(uvs, 5), idx, png: c.toDataURL('image/png') });
    }
  });
  return out;
}
// the node's own animation, relative to its rest transform, as Whisk part offsets (sampled at 30 fps)
function nodeAnim(n, anim, partIds) {
  if (!anim || !anim.tracks.some((t) => t.node === n.id && t.enabled !== false && ['position', 'rotation', 'scale'].some((p) => (t.prop || '').startsWith(p)))) return null;
  const fps = 30; const len = Math.max(1 / fps, anim.length); const N = Math.round(len * fps) + 1;
  const M = (pos, rot, scl) => new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R, 'YXZ')), new THREE.Vector3(...scl));
  const rest = M(n.pos, n.rot, n.scl); const restInv = rest.clone().invert(); const part = { pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] };
  const keys = { pos: [], rot: [], scl: [] }; let near = null;
  for (let i = 0; i < N; i++) {
    const t = Math.min(len, i / fps); const { pos, rot, scl } = localTRS(n, evalAt(Math.min(t, len - 1e-4), anim)); /* the last frame, not the loop's start */ const o = offsetsFromMatrix(part, restInv.clone().multiply(M(pos, rot, scl)), near); near = o.rot;
    for (const k of ['pos', 'rot', 'scl']) keys[k].push({ t: +t.toFixed(4), v: o[k].map((v) => +v.toFixed(5)), ease: 'linear' });
  }
  // drop keys that lie on the line between their neighbours
  const thin = (ks) => ks.filter((k, i) => { if (i === 0 || i === ks.length - 1) return true; const a = ks[i - 1], b = ks[i + 1]; const f = (k.t - a.t) / (b.t - a.t); return k.v.some((v, j) => Math.abs(a.v[j] + (b.v[j] - a.v[j]) * f - v) > 1e-3); });
  const rest0 = { pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] };
  const tracks = [];
  for (const pid of partIds) for (const k of ['pos', 'rot', 'scl']) { const ks = thin(keys[k]); if (ks.every((x) => x.v.every((v, j) => Math.abs(v - rest0[k][j]) < 1e-4))) continue; tracks.push({ id: 't' + uid(), part: pid, prop: k, keys: ks }); }
  return tracks.length ? { id: 'a' + uid(), name: anim.name || 'animation', length: +len.toFixed(4), loop: anim.loop !== 'none' && anim.loop !== false, autoplay: true, tracks } : null;
}

export async function exportWhisk(folder, { report = [], onProgress } = {}) {
  const base = safeFile(P.doc.name || 'diffuser_kit'); const col = { name: base, version: 1, pieces: [], textures: [], assets: {}, shaders: [], levels: [], levelIdx: 0, tileSets: [], export: { unlit: false, collision: false, separate: false } };
  const N = Object.values(nodes()); const anim = exportAnim(); const R = {};
  // 1) Whisk kits used by the project, written back as they were
  const kits = new Map();   // assetId -> { col, pieceIds:Map(old->new) }
  const levelOrder = []; let curLevel = null;
  for (const a of Object.values(P.doc.assets).filter((x) => x.kind === 'wsk')) {
    onProgress?.(`Reading ${a.name}…`);
    const src = await parseWsk(P.blobs.get(a.id).get(a.main)); const ids = new Map(); const taken = new Set(col.pieces.map((p) => p.id));
    for (const p of src.pieces) { const id = taken.has(String(p.id)) ? 'p' + uid() : String(p.id); ids.set(String(p.id), id); col.pieces.push({ ...JSON.parse(JSON.stringify(p)), id }); }
    const texIds = new Set(col.textures.map((t) => t.id)); for (const t of src.textures || []) if (!texIds.has(t.id)) col.textures.push(t);
    Object.assign(col.assets, src.assets || {}); const shIds = new Set(col.shaders.map((s) => s.id)); for (const s of src.shaders || []) if (!shIds.has(s.id)) col.shaders.push(s);
    for (const k of ['tileSets', 'variants']) if (src[k]?.length) col[k] = [...(col[k] || []), ...src[k]];
    if (src.texFx) col.texFx = { ...(col.texFx || {}), ...src.texFx }; if (src.bake && !col.bake) col.bake = src.bake;
    // levels that were not loaded into the scene go back untouched
    const loaded = new Set(N.filter((n) => n.props?.whisk?.level).map((n) => n.props.whisk.level)); let kept = 0;
    for (const L of src.levels || []) if (!loaded.has(String(L.id)) && ++kept) col.levels.push({ ...L, cells: Object.fromEntries(Object.entries(L.cells || {}).map(([k, c]) => [k, { ...c, p: ids.get(String(c.p)) || c.p }])) });
    kits.set(a.id, { ids, name: src.name }); for (const L of src.levels || []) levelOrder.push(String(L.id)); if (curLevel == null && src.levels?.length) curLevel = String(src.levels[Math.min(src.levelIdx || 0, src.levels.length - 1)].id);
    report.push(['native', a.name, `${src.pieces.length} Whisk piece(s), ${(src.textures || []).length} texture(s)${kept ? ` and ${kept} level(s) not loaded in the scene` : ''} written back as Whisk saved them.`]);
  }
  // 2) levels in the scene, rebuilt from their tiles as they are now
  for (const lv of N.filter((n) => n.props?.whisk?.level)) {
    const cell = lv.props.whisk.cell || [2, 1, 2]; const cells = {}; let off = 0, other = 0;
    for (const cid of lv.children) {
      const t = node(cid); const kit = t?.type === 'Instance' && kits.get(t.props.asset); if (!kit) { other++; continue; }
      const x = t.pos[0] / cell[0] - 0.5, y = t.pos[1] / cell[1], z = t.pos[2] / cell[2] - 0.5; const r = ((Math.round(t.rot[1] / 90) % 4) + 4) % 4;
      if ([x, y, z].some((v) => Math.abs(v - Math.round(v)) > 0.01) || Math.abs(t.rot[1] - r * 90) % 360 > 0.5 || Math.abs(t.rot[0]) + Math.abs(t.rot[2]) > 0.5 || t.scl.some((s) => Math.abs(s - 1) > 1e-3)) off++;
      cells[`${Math.round(x)},${Math.round(y)},${Math.round(z)}`] = { p: kit.ids.get(String(t.props.piece)) || t.props.piece, r, ...(t.props.whisk?.set ? { s: t.props.whisk.set } : {}) };
    }
    col.levels.push({ id: String(lv.props.whisk.level), name: lv.name, cells });
    report.push([off || other ? 'convert' : 'native', `Level "${lv.name}"`, `${Object.keys(cells).length} tile(s) on a ${cell[0]} m grid.${off ? ` ${off} tile(s) were off the grid, turned or scaled: snapped to the nearest cell and quarter turn.` : ''}${other ? ` ${other} other node(s) under it are not Whisk tiles: left out of the level.` : ''}`]);
  }
  // keep Whisk's level order (and its current level): rebuilt levels take their original place
  if (levelOrder.length) { const byId = new Map(col.levels.map((L) => [String(L.id), L])); const ordered = levelOrder.map((id) => byId.get(id)).filter(Boolean); col.levels = [...ordered, ...col.levels.filter((L) => !ordered.includes(L))]; }
  col.levelIdx = Math.max(0, col.levels.findIndex((L) => String(L.id) === curLevel));
  // 3) other meshes become pieces of imported-mesh parts
  const piecesFrom = []; let animated = 0;
  for (const n of N) {
    if (n.id === P.doc.scene.root || n.visible === false) continue;
    const isKit = n.type === 'Instance' && P.doc.assets[n.props.asset]?.kind === 'wsk';
    if (isKit || !(n.type === 'MeshInstance3D' || n.type === 'Instance')) continue;
    onProgress?.(`Converting ${n.name}…`);
    let obj;
    if (n.type === 'MeshInstance3D') { obj = contentOf(n.id)?.clone(true); if (obj) { obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0); obj.scale.set(1, 1, 1); } }
    else { const a = P.doc.assets[n.props.asset]; if (a) obj = await instantiate(a, n.props.piece); }
    if (!obj) continue;
    const g = new THREE.Group(); g.add(obj); const recs = meshRecords(g, n.name, R); if (!recs.length) continue;
    const piece = { id: 'p' + uid(), name: n.name.replace(/[^\w\- .]/g, '_'), parts: [], groups: {} };
    for (const rec of recs) { const id = 'a_' + uid(); col.assets[id] = rec; piece.parts.push({ id: 'm' + uid(), shape: 'mesh', p: { asset: id, scale: 1 }, pos: [0, 0, 0], rot: [0, 0, 0], mat: { tex: 'stone_l', h: 0, s: 0, v: 0, map: 'auto' }, cap: null, name: rec.name, tags: [] }); }
    const A = nodeAnim(n, anim, piece.parts.map((p) => p.id)); if (A) { piece.anims = [A]; animated++; }
    col.pieces.push(piece); piecesFrom.push(n.name);
  }
  if (piecesFrom.length) report.push(['convert', `${piecesFrom.length} mesh node(s)`, `Whisk pieces of imported-mesh parts (${piecesFrom.slice(0, 6).join(', ')}${piecesFrom.length > 6 ? '…' : ''}), centred on their own origin as Whisk kits are. Each material becomes its colour or base texture.`]);
  if (R.matLoss) report.push(['convert', 'Materials', `${R.matLoss} material(s) use glow, normal maps, metal, transparency or a shader: Whisk keeps the base colour/texture only.`]);
  if (R.skinned) report.push(['convert', 'Skinned meshes', `${R.skinned} skinned mesh(es) go in at their rest pose: Whisk has no skeletons.`]);
  const withClips = N.filter((n) => n.type === 'Instance' && P.doc.assets[n.props.asset]?.kind !== 'wsk' && clipsOf(n.props.asset, n.props.piece).length);
  if (withClips.length) report.push(['skip', 'Imported animations', `${withClips.map((n) => n.name).join(', ')}: the clips inside imported models (skeletal or per-object) have no Whisk equivalent; the models go in at rest.`]);
  if (animated) report.push(['convert', 'Animation', `${animated} piece(s) carry "${anim.name}" as a Whisk animation (whole-piece movement, sampled at 30 fps).`]);
  const skipped = N.filter((n) => ['GPUParticles3D', 'GasVolume3D', 'FluidDomain3D', 'DirectionalLight3D', 'OmniLight3D', 'SpotLight3D', 'AreaLight3D', 'Camera3D'].includes(n.type));
  if (skipped.length) report.push(['skip', `${skipped.length} effect, light or camera node(s)`, 'Whisk is a kit and level editor: particles, gas, liquids, lights and cameras have no place in a .wsk.']);
  if (!col.pieces.length) throw new Error('Nothing to write: the scene has no meshes and no Whisk pieces.');
  const doc = { format: 'whisk', version: 1, app: 'Diffuser', saved: new Date().toISOString(), collection: col };
  const out = new OutDir(folder); out.add(`${base}.wsk`, await gzip(new TextEncoder().encode(JSON.stringify(doc))));
  const dir = await out.flush();
  return { dir, files: 1, bytes: out.size(), main: `${base}.wsk`, pieces: col.pieces.length, levels: col.levels.length };
}
