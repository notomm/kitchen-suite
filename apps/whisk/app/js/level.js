// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk 2.0 - Level Tester: paint pieces of the open collection on a grid like Godot's GridMap, with autotile sets.
// Data (saved in the collection): col.levels = [{ id, name, cells: { "x,y,z": { p: pieceId, r: 0..3, s?: setId, u?: { p, r, s? } } } }], col.levelIdx,
// u = the ground under the piece: a flat tile and something that stands on it share a cell, so both are at the same height
// col.tileSets = [{ id, name, roles: { center, edge, outer, inner, line, end, single }, turn: { role: 0..3 } }]
// A cell (x, y, z) sits at ((x + .5) * cx, y * cy, (z + .5) * cz) - the same as a GridMap with cell_center_x/z on and cell_center_y off.
import * as THREE from '../vendor/three.module.js';
import * as E from './editor.js';
import { ED, buildPartMesh } from './editor.js';
import { ic } from './icons.js';
import { effectiveShader, capShader } from './fx.js';

export const ROLES = [['center', 'Centre', 'surrounded on all 4 sides'], ['edge', 'Edge', 'open side faces +Z (towards you in the front view)'], ['outer', 'Outer corner', 'open sides +Z and +X'], ['inner', 'Inner corner', 'all 4 sides closed, the +X+Z diagonal open'],
  ['line', 'Line', 'open sides +Z and -Z (a 1-wide strip)'], ['end', 'End', 'only the -Z side closed'], ['single', 'Single', 'alone, open on all sides']];
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // S(+Z) E(+X) N(-Z) W(-X): rotating a piece by k * 90° turns S into DIRS[k]
export const GODOT_ROT = [0, 16, 10, 22]; // GridMap orthogonal index of a k * 90° turn around Y

export const LV = { active: false, tool: 'paint', brush: null, rot: 0, floor: 0, hover: null, drag: null, undo: [], redo: [], q: '' };
let api = null, G = null, ghost = null, cursor = null, rectBox = null, layerGrid = null; const objs = new Map(); const tpls = new Map();
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);

export function initLevel(a) { api = a; }
const col = () => api.COL();
export function cellSize() { const c = ED.grid.cell || 2; return [c, 1, c]; }
export function level() { const c = col(); c.levels = c.levels || []; if (!c.levels.length) c.levels.push({ id: uid(), name: 'level_1', cells: {} }); c.levelIdx = Math.min(c.levelIdx || 0, c.levels.length - 1); return c.levels[c.levelIdx]; }
// is a piece used at street level? A cell counts as an upper storey when another piece stands 2 or more levels below it in the same column
export function stands(piece) { let seen = false; for (const L of (api && col() && col().levels) || []) { const low = new Map(), mine = []; for (const [k, c] of placed(L)) { const [x, y, z] = unK(k), q = x + ',' + z; if (!low.has(q) || y < low.get(q)) low.set(q, y); if (c.p === piece.id) mine.push([q, y]); }
  for (const [q, y] of mine) { seen = true; if (y - low.get(q) < 2) return true; } } return seen ? false : null; }
const sets = () => { const c = col(); c.tileSets = c.tileSets || []; return c.tileSets; };
const pieceById = (id) => col().pieces.find(p => p.id === id);
/** every piece of a level: [key, { p, r, s }], the ground under another piece included */
export const placed = (L) => Object.entries(L.cells || {}).flatMap(([k, c]) => (c.u ? [[k, c.u], [k, c]] : [[k, c]]));
const K = (x, y, z) => x + ',' + y + ',' + z; const unK = (k) => k.split(',').map(Number);

// ---------- scene ----------
// lit preview: the tiling materials with their maps under a sun and a sky (what "Lit materials" exports), instead of the flat pixel view
let rig = null, LIT = null;
export const isLit = () => !!LV.lit;
export async function setLit(on) { LV.lit = on; const { scene, renderer } = E.ctx(); if (on && LV.active && !rig) { LIT = { ...await import('./kits/pbr.js'), ...await import('./kits/litview.js') }; if (!LV.active || !LV.lit || rig) return; rig = LIT.lightRig(scene, renderer); } else if (!on && rig) { rig.off(); rig = null; } tpls.clear(); if (LV.active) { rebuild(); makeGhost(); if (rig) rig.fit(new THREE.Box3().setFromObject(G)); E.invalidate(); } }
function tpl(piece) { let t = tpls.get(piece.id); if (t) return t; t = new THREE.Group(); let fx = false;
  if (rig) { const m = LIT.litMesh(piece, piece.name); m.castShadow = m.receiveShadow = true; for (const x of [].concat(m.material)) x.emissiveIntensity = rig.glow; t.add(m); tpls.set(piece.id, t); return t; }
  for (const part of piece.parts) { if (part.hidden) continue; try { const m = buildPartMesh(part); m.userData.uw = null; t.add(m); /* paint data: clone() would copy whole textures as text */ if (effectiveShader(part) || capShader(part)) fx = true; } catch (e) { console.warn(e); } }
  t.userData.fx = fx; tpls.set(piece.id, t); return t; }
function cellPos(x, y, z, out = new THREE.Vector3()) { const [cx, cy, cz] = cellSize(); return out.set((x + 0.5) * cx, y * cy, (z + 0.5) * cz); }
function makeObj(x, y, z, cell) { const pc = pieceById(cell.p); if (!pc) return null; const o = tpl(pc).clone(); cellPos(x, y, z, o.position); o.rotation.y = cell.r * Math.PI / 2; o.updateMatrixWorld(true); return o; }
function setObj(k, cell) { const [x, y, z] = unK(k); for (const [q, c] of [[k, cell], [k + ',u', cell?.u]]) { const old = objs.get(q); if (old) { G.remove(old); objs.delete(q); } const o = c && makeObj(x, y, z, c); if (o) { G.add(o); objs.set(q, o); } } }
/** is this piece ground: flat, with its top at the height of the floor, and about as large as a cell? */
function isGround(piece) { if (!piece) return false; const t = tpl(piece); if (t.userData.ground === undefined) { const b = new THREE.Box3().setFromObject(t), [cx, , cz] = cellSize(); t.userData.ground = !b.isEmpty() && b.max.y <= 0.25 && b.max.x - b.min.x >= cx * 0.9 && b.max.z - b.min.z >= cz * 0.9; } return t.userData.ground; }
const groundCell = (c) => !!c && isGround(pieceById(c.p || setById(c.s)?.roles.center));
/** the piece of autotile set s in this cell, also when something stands on it */
const ofSet = (c, s) => (c?.s === s ? c : c?.u?.s === s ? c.u : null);
function rebuild() { if (!G) return; for (const o of objs.values()) G.remove(o); objs.clear(); const L = level(); for (const [k, c] of Object.entries(L.cells)) setObj(k, c); updateLive(); E.invalidate(); }
function updateLive() { let fx = false; const L = level(); const seen = new Set(); for (const [, c] of placed(L)) { if (seen.has(c.p)) continue; seen.add(c.p); const pc = pieceById(c.p); if (pc && tpl(pc).userData.fx) { fx = true; break; } } E.setAnimating(fx); }

export function enter() { if (LV.active) return; LV.active = true; const { scene, root } = E.ctx(); E.setSelection([]); root.visible = false; tpls.clear();
  G = new THREE.Group(); G.name = 'whisk_level'; scene.add(G);
  const [cx, cy, cz] = cellSize(); cursor = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(cx, cy, cz)), new THREE.LineBasicMaterial({ color: 0x56a3c1, depthTest: false, transparent: true }));
  cursor.renderOrder = 10; cursor.visible = false; scene.add(cursor);
  rectBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x56a3c1, transparent: true, opacity: 0.18, depthWrite: false })); rectBox.visible = false; scene.add(rectBox);
  layerGrid = new THREE.GridHelper(80, 40, 0x56a3c1, 0x2b4a57); layerGrid.material.transparent = true; layerGrid.material.opacity = 0.55; layerGrid.position.set(0, 0, 0); scene.add(layerGrid);
  if (!LV.brush) { const first = col().pieces.find(p => p.parts.length); if (first) LV.brush = { p: first.id }; }
  E.setLevelHook({ down, move, up, rclick, leave, nav: () => LV.tool === 'nav' || LV.space }); window.addEventListener('keyup', spaceUp); window.addEventListener('blur', spaceUp); rebuild(); setFloor(LV.floor); makeGhost(); render(); frameLevel(); if (LV.lit) setLit(true); }
export function exit() { if (!LV.active) return; LV.active = false; if (rig) { rig.off(); rig = null; } const { scene, root } = E.ctx(); root.visible = true; E.setLevelHook(null); window.removeEventListener('keyup', spaceUp); window.removeEventListener('blur', spaceUp); LV.space = false;
  for (const o of [G, cursor, rectBox, layerGrid, ghost]) if (o) scene.remove(o); G = cursor = rectBox = layerGrid = ghost = null; objs.clear(); tpls.clear(); E.setAnimating(false); E.invalidate(); }
export function refresh() { if (!LV.active) return; tpls.clear(); rebuild(); makeGhost(); render(); }

function makeGhost() { const { scene } = E.ctx(); if (ghost) scene.remove(ghost); ghost = null; const b = LV.brush; if (!b || LV.tool === 'erase' || LV.tool === 'pick' || LV.tool === 'nav') return E.invalidate();
  const pid = b.p || (setById(b.s)?.roles.center); const pc = pid && pieceById(pid); if (!pc) return;
  ghost = tpl(pc).clone(true); ghost.traverse(o => { if (o.isMesh) { o.material = (Array.isArray(o.material) ? o.material : [o.material]).map(m => { const g = new THREE.MeshBasicMaterial({ color: 0x9fdcf0, transparent: true, opacity: 0.45, depthWrite: false }); return g; }); } });
  ghost.visible = false; scene.add(ghost); placeGhost(); }
function placeGhost() { if (!ghost) return; const h = LV.hover; ghost.visible = !!h && !LV.drag?.rect; if (!h) return; cellPos(h[0], h[1], h[2], ghost.position); ghost.rotation.y = LV.rot * Math.PI / 2; ghost.updateMatrixWorld(true); }
function setFloor(f) { LV.floor = f; if (layerGrid) { const [cx, cy] = cellSize(); layerGrid.position.y = f * cy + 0.002; layerGrid.visible = true; } if (LV.hover) LV.hover[1] = f; showCursor(); E.invalidate(); const el = $('#lvFloor'); if (el) el.textContent = f; }
function showCursor() { if (!cursor) return; const h = LV.hover; cursor.visible = !!h; if (h) { const [cx, cy] = cellSize(); cellPos(h[0], h[1], h[2], cursor.position); cursor.position.y += cy / 2; } placeGhost(); }

export function frameLevel() { const box = new THREE.Box3(); if (G && G.children.length) box.setFromObject(G); else box.set(new THREE.Vector3(-8, 0, -8), new THREE.Vector3(8, 2, 8)); E.frameBox(box); E.invalidate(); }
// ---------- picking ----------
function hoverCell(e) { const { camera, renderer } = E.ctx(); const r = renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const [cx, cy, cz] = cellSize(); const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LV.floor * cy); const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(pl, p)) return null;
  return [Math.floor(p.x / cx), LV.floor, Math.floor(p.z / cz)]; }

// ---------- editing ----------
function snapshot() { return JSON.stringify(level().cells); }
function pushUndo() { LV.undo.push(snapshot()); if (LV.undo.length > 100) LV.undo.shift(); LV.redo.length = 0; }
export function undo() { if (!LV.undo.length) return; LV.redo.push(snapshot()); level().cells = JSON.parse(LV.undo.pop()); rebuild(); changed(); }
export function redo() { if (!LV.redo.length) return; LV.undo.push(snapshot()); level().cells = JSON.parse(LV.redo.pop()); rebuild(); changed(); }
function changed() { api.changed(); const n = $('#lvCount'); if (n) n.textContent = placed(level()).length; }
const setById = (id) => sets().find(s => s.id === id);

// ground goes under what stands there, and anything else goes on the ground that is there. Erasing takes the top one first
function putCell(x, y, z, cell) { const L = level(), k = K(x, y, z), was = L.cells[k]; if (!cell) cell = was?.u || null; else if (was) { if (groundCell(cell)) { if (!groundCell(was)) { was.u = cell; cell = was; } } else { const u = groundCell(was) ? was : was.u; if (u) cell.u = u; } } if (cell) L.cells[k] = cell; else delete L.cells[k]; setObj(k, cell); }
function paintCell(x, y, z) { const b = LV.brush; if (!b) return;
  if (b.s) { putCell(x, y, z, { p: '', r: 0, s: b.s }); retileAround([[x, y, z]]); }
  else { const was = level().cells[K(x, y, z)]; putCell(x, y, z, { p: b.p, r: LV.rot }); if (was && was.s && !ofSet(level().cells[K(x, y, z)], was.s)) retileAround([[x, y, z]]); } }
function eraseCell(x, y, z) { const was = level().cells[K(x, y, z)]; if (!was) return; const s = was.s; putCell(x, y, z, null); if (s) retileAround([[x, y, z]]); }

// autotile: choose piece + rotation from the 8 neighbours on the same floor that use the same set
export function resolveTile(set, has) { // has(dx, dz) -> neighbour filled
  const R = set.roles, T = set.turn || {}; const pick = (role, k) => { const p = R[role] || R.center; const used = R[role] ? role : 'center'; return { p, r: ((k + (T[used] || 0)) % 4 + 4) % 4 }; };
  const open = DIRS.map(([dx, dz]) => !has(dx, dz)); const n = open.filter(Boolean).length;
  if (n === 0) { // the open diagonal is SE at k = 0, turned by k: NE, NW, SW
    const order = [[1, 1], [1, -1], [-1, -1], [-1, 1]]; for (let k = 0; k < 4; k++) { const [dx, dz] = order[k]; if (!has(dx, dz) && R.inner) return pick('inner', k); } return pick('center', 0); }
  if (n === 1) return pick('edge', open.indexOf(true));
  if (n === 2) { for (let k = 0; k < 4; k++) if (open[k] && open[(k + 1) % 4]) return R.outer ? pick('outer', k) : pick('edge', k);
    const k = open[0] ? 0 : 1; return R.line ? pick('line', k) : pick('edge', k); }
  if (n === 3) { const closed = open.indexOf(false); const k = (closed + 2) % 4; return R.end ? pick('end', k) : R.line ? pick('line', closed % 2) : pick('edge', k); } // end: the closed side is N (index 2) at k = 0
  return R.single ? pick('single', 0) : pick('center', 0); }
function retileAround(list) { const L = level(); const todo = new Set(); for (const [x, y, z] of list) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) todo.add(K(x + dx, y, z + dz));
  for (const k of todo) for (const c of [L.cells[k], L.cells[k]?.u]) { if (!c || !c.s) continue; const set = setById(c.s); if (!set) continue; const [x, y, z] = unK(k);
    const res = resolveTile(set, (dx, dz) => !!ofSet(L.cells[K(x + dx, y, z + dz)], c.s)); if (!res.p) continue; if (res.p !== c.p || res.r !== c.r) { c.p = res.p; c.r = res.r; setObj(k, L.cells[k]); } } }
export function retileAll() { const L = level(); const list = placed(L).filter(([, c]) => c.s).map(([k]) => unK(k)); if (!list.length) return api.toast('No autotile cells in this level', 'warn'); pushUndo(); retileAround(list); changed(); E.invalidate(); }

function rectCells(a, b) { const out = []; for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) for (let z = Math.min(a[2], b[2]); z <= Math.max(a[2], b[2]); z++) out.push([x, a[1], z]); return out; }
function showRect(a, b) { if (!rectBox) return; if (!a) { rectBox.visible = false; return; } const [cx, cy, cz] = cellSize(); const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]) + 1, z0 = Math.min(a[2], b[2]), z1 = Math.max(a[2], b[2]) + 1;
  rectBox.visible = true; rectBox.scale.set((x1 - x0) * cx, cy * 0.2, (z1 - z0) * cz); rectBox.position.set((x0 + x1) / 2 * cx, a[1] * cy + cy * 0.1, (z0 + z1) / 2 * cz); E.invalidate(); }

function down(e) { const h = hoverCell(e); if (!h) return; LV.hover = h; const tool = e.ctrlKey ? 'erase' : LV.tool;
  if (tool === 'pick') { const c = level().cells[K(...h)]; if (c) { LV.brush = c.s ? { s: c.s } : { p: c.p }; LV.rot = c.r || 0; LV.tool = 'paint'; makeGhost(); render(); } return; }
  pushUndo(); if (e.shiftKey || tool === 'rect') { LV.drag = { rect: true, a: h, erase: tool === 'erase' }; showRect(h, h); placeGhost(); return; }
  LV.drag = { erase: tool === 'erase', last: K(...h) }; tool === 'erase' ? eraseCell(...h) : paintCell(...h); E.invalidate(); }
function move(e) { const h = hoverCell(e); const same = h && LV.hover && K(...h) === K(...LV.hover); LV.hover = h; if (!same) showCursor(); if (!h) return;
  const d = LV.drag; if (!d) return; if (d.rect) { showRect(d.a, h); return; } const k = K(...h); if (k === d.last) return; d.last = k; d.erase ? eraseCell(...h) : paintCell(...h); E.invalidate(); }
function up(e) { const d = LV.drag; LV.drag = null; if (!d) return; if (d.rect) { const h = LV.hover || d.a; const cells = rectCells(d.a, h); showRect(null);
    if (d.erase) { cells.forEach(c => { const was = level().cells[K(...c)]; if (was) putCell(...c, null); }); retileAround(cells); }
    else if (LV.brush?.s) { cells.forEach(c => putCell(...c, { p: '', r: 0, s: LV.brush.s })); retileAround(cells); } else if (LV.brush) cells.forEach(c => putCell(...c, { p: LV.brush.p, r: LV.rot })); placeGhost(); }
  changed(); E.invalidate(); }
function rclick(e) { const h = hoverCell(e); if (!h) return; if (!level().cells[K(...h)]) return; pushUndo(); eraseCell(...h); changed(); E.invalidate(); }
function leave() { LV.hover = null; showCursor(); E.invalidate(); }
export function rotate(dir = 1) { LV.rot = (LV.rot + dir + 4) % 4; placeGhost(); E.invalidate(); const el = $('#lvRot'); if (el) el.textContent = LV.rot * 90 + '°'; }
export function setTool(t) { LV.tool = t; makeGhost(); $$('#lvTools [data-lt]').forEach(b => b.classList.toggle('on', b.dataset.lt === t)); }

// keys while the Level Tester is open (returns true when used)
function spaceUp(e) { if (!e || e.type === 'blur' || e.key === ' ') { if (LV.space) { LV.space = false; E.ctx().renderer.domElement.style.cursor = ''; } } }
export function levelKey(e) { if (!LV.active) return false; const k = e.key.toLowerCase();
  if (k === ' ' && !e.ctrlKey) { if (!LV.space) { LV.space = true; E.ctx().renderer.domElement.style.cursor = 'grab'; } return true; } // hold Space = look around with the left mouse
  if (k === 'tab' && !e.ctrlKey) { if (LV.tool === 'nav') setTool(LV.prevTool || 'paint'); else { LV.prevTool = LV.tool; setTool('nav'); } return true; }
  if (e.ctrlKey && k === 'z') { e.shiftKey ? redo() : undo(); return true; } if (e.ctrlKey && k === 'y') { redo(); return true; } if (e.ctrlKey) return false;
  if (k === 'r') { rotate(e.shiftKey ? -1 : 1); return true; } if (k === 'q' || k === 'pagedown') { setFloor(LV.floor - 1); return true; } if (k === 'e' || k === 'pageup') { setFloor(LV.floor + 1); return true; }
  if (k === 'v' || k === 'h') { LV.prevTool = LV.tool === 'nav' ? LV.prevTool : LV.tool; setTool('nav'); return true; } if (k === 'f' || k === '.') { frameLevel(); return true; } if (k === 'b') { setTool('paint'); return true; } if (k === 'd' || k === 'x' || k === 'delete') { setTool('erase'); return true; } if (k === 'i') { setTool('pick'); return true; } if (k === 'm') { setTool('rect'); return true; }
  return false; }

// ---------- export helpers ----------
export function levelPieces(L = level()) { return [...new Set(placed(L).map(([, c]) => c.p).filter(Boolean))].map(pieceById).filter(Boolean); }
// Godot GridMap "cells" (x | y << 16, z, item | rot << 16) - item = index among the collection pieces that have parts (the MeshLibrary order)
export function gridMapCells(L = level()) { const ids = col().pieces.filter(p => p.parts.length).map(p => p.id); const out = [], under = []; let skipped = 0;
  for (const [k, top] of Object.entries(L.cells)) for (const c of [top, top.u]) { if (!c) continue; const item = ids.indexOf(c.p); if (item < 0) { skipped++; continue; } const [x, y, z] = unK(k);
    (c === top ? out : under).push(((x & 0xffff) | ((y & 0xffff) << 16)) | 0, z & 0xffff, item | (GODOT_ROT[c.r || 0] << 16)); }
  return { cells: out, under, skipped }; } // a GridMap has one piece in a cell: under = the ground below other pieces, for a second GridMap
export function levelTscn(L, libName) { const n = libName.replace(/[^A-Za-z0-9_\-]/g, '_'); const { cells, under } = gridMapCells(L); const [cx, cy, cz] = cellSize(); const nm = String(L.name).replace(/[^A-Za-z0-9_]/g, '_') || 'Level';
  const keys = Object.keys(L.cells).map(unK); const bb = keys.length ? keys.reduce((b, [x, y, z]) => [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], z), Math.max(b[3], z)], [1e9, -1e9, 1e9, -1e9]) : [0, 0, 0, 0];
  const mid = [((bb[0] + bb[1] + 1) / 2) * cx, ((bb[2] + bb[3] + 1) / 2) * cz]; const span = Math.max((bb[1] - bb[0] + 1) * cx, (bb[3] - bb[2] + 1) * cz, 8);
  const d = span * 1.2; const camPos = [mid[0] + d * 0.6, d * 0.6, mid[1] + d * 0.6]; // 2.5D iso-ish view
  return `[gd_scene load_steps=2 format=3]

[ext_resource type="MeshLibrary" path="res://whisk/${n}.meshlib" id="1_whisk"]

[node name="${nm}" type="Node3D"]

[node name="GridMap" type="GridMap" parent="."]
mesh_library = ExtResource("1_whisk")
cell_size = Vector3(${cx}, ${cy}, ${cz})
cell_center_y = false
data = {
"cells": PackedInt32Array(${cells.join(', ')})
}
metadata/_editor_floor_ = Vector3(0, 0, 0)
${under.length ? `
[node name="Ground" type="GridMap" parent="."]
mesh_library = ExtResource("1_whisk")
cell_size = Vector3(${cx}, ${cy}, ${cz})
cell_center_y = false
data = {
"cells": PackedInt32Array(${under.join(', ')})
}
` : ''}
[node name="Sun" type="DirectionalLight3D" parent="."]
transform = Transform3D(0.866025, -0.353553, 0.353553, 0, 0.707107, 0.707107, -0.5, -0.612372, 0.612372, 0, 10, 0)
shadow_enabled = true

[node name="Camera3D" type="Camera3D" parent="."]
transform = Transform3D(0.707107, -0.408248, 0.57735, 0, 0.816497, 0.57735, -0.707107, -0.408248, 0.57735, ${camPos[0].toFixed(3)}, ${camPos[1].toFixed(3)}, ${camPos[2].toFixed(3)})
projection = 1
size = ${(span * 0.9).toFixed(2)}
far = 400.0
`; }

// ---------- panel ----------
function guessSet(prefix) { const P = col().pieces.filter(p => p.parts.length && p.name.startsWith(prefix)); const find = (...words) => (P.find(p => words.some(w => new RegExp('(^|_)' + w + '(_|$)').test(p.name.slice(prefix.length)))) || {}).id || '';
  return { center: find('center', 'centre', 'fill', 'full', 'middle', 'deck', 'tile') || (P.find(p => p.name === prefix.replace(/_$/, '')) || {}).id || (P[0] || {}).id || '', edge: find('edge', 'edges', 'side', 'rail', 'straight'), outer: find('corner', 'convex', 'outer'),
    inner: find('inner', 'concave', 'inside'), line: find('line', 'both', 'strip', 'bridge'), end: find('end', 'tip', 'cap'), single: find('single', 'solo', 'island') }; }
let thumbJob = 0;
export function render() { const el = $('#inspector'); if (!el || !LV.active) return; const L = level(); const c = col(); const S = sets(); const b = LV.brush || {};
  const pieces = c.pieces.filter(p => p.parts.length && (!LV.q || p.name.toLowerCase().includes(LV.q.toLowerCase())));
  const opt = (sel) => `<option value="">-</option>` + c.pieces.filter(p => p.parts.length).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  el.innerHTML = `<div class="sect" data-doc="level">${ic('map', 15)} Level Tester</div>
  <div class="row"><select id="lvSel" title="Levels of this collection">${c.levels.map((l, i) => `<option value="${i}" ${i === c.levelIdx ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
   <button class="icb" id="lvNew" title="New level">${ic('plus', 15)}</button><button class="icb" id="lvRen" title="Rename level">${ic('pencil', 15)}</button><button class="icb" id="lvDel" title="Delete level">${ic('trash-2', 15)}</button></div>
  <div class="lvtools" id="lvTools">${[['nav', 'hand', 'Look around (V, Tab toggles, or hold Space): left-drag orbits, right-drag pans - no painting'], ['paint', 'paintbrush', 'Paint cells (B) - drag to paint, Shift+drag fills a rectangle'], ['rect', 'square-dashed', 'Rectangle fill (M)'], ['erase', 'eraser', 'Erase (D) - right-click erases too, Ctrl+click erases'], ['pick', 'pipette', 'Pick a piece from the level (I)']].map(([t, i, tt]) => `<button class="icb ${LV.tool === t ? 'on' : ''}" data-lt="${t}" title="${tt}">${ic(i, 17)}</button>`).join('')}
   <span class="sep"></span><button class="icb" id="lvRotB" title="Rotate the brush 90° (R, Shift+R the other way)">${ic('rotate-cw', 17)}<span id="lvRot">${LV.rot * 90}°</span></button>
   <span style="flex-basis:100%;height:0"></span><span class="lvfloor">Floor</span><button class="icb" id="lvDn" title="Floor down (Q)">${ic('arrow-big-down', 16)}</button><b id="lvFloor" class="lvfloor" title="Current floor (cell layer)">${LV.floor}</b><button class="icb" id="lvUp" title="Floor up (E)">${ic('arrow-big-up', 16)}</button></div>
  <div class="hint"><b>Building:</b> left-drag paints · <b>right-drag orbits</b> (Shift+right pans) · right-click erases · wheel zooms · hold <kbd>Space</kbd> or press <kbd>Tab</kbd> to look around with the left mouse · cells ${cellSize().join(' × ')} m like a GridMap · <span id="lvCount">${placed(L).length}</span> pieces · ground tiles and what stands on them share a cell</div>
  ${api.hasLit() || LV.lit ? `<label class="chk" title="Sun, sky, reflections and the normal / roughness / metallic maps. The level exports below then write lit materials too."><input type="checkbox" id="lvLit" ${LV.lit ? 'checked' : ''}> Lit preview and export (normal maps, scrambled tiling)</label>` : ''}
  <div class="sect">Pieces</div><div class="row"><input id="lvQ" placeholder="Search pieces…" value="${esc(LV.q)}"></div>
  <div class="lvpal">${pieces.map(p => `<button data-pc="${p.id}" class="${b.p === p.id ? 'on' : ''}" title="${esc(p.name)}"><img data-th="${p.id}" alt=""><span>${esc(p.name)}</span></button>`).join('') || '<div class="muted">No pieces with parts in this collection.</div>'}</div>
  <div class="sect">Autotile sets ${ic('wand-sparkles', 14)}</div>
  <div class="hint">An autotile set paints one “material” (a floor, a pier, a wall) and picks centre, edge and corner pieces by itself from the neighbours. Set the pieces once; if a piece faces the wrong way, turn it with ⟳.</div>
  ${S.map(s => `<div class="lvset ${b.s === s.id ? 'on' : ''}"><div class="row"><button class="lvsetb" data-set="${s.id}" title="Paint with this autotile set">${ic('wand-sparkles', 14)} ${esc(s.name)}</button><button class="icb" data-setx="${s.id}" title="Delete this set">${ic('trash-2', 14)}</button></div>
    <details ${s._open ? 'open' : ''} data-setd="${s.id}"><summary>Pieces for each role</summary>${ROLES.map(([r, rn, rd]) => `<label class="lvrole" title="${esc(rd)}"><span>${rn}</span><select data-role="${r}" data-sid="${s.id}">${opt(s.roles[r])}</select><button class="icb" data-turn="${r}" data-sid="${s.id}" title="Turn this piece 90° inside the set (fixes pieces modelled facing another way)">⟳${(s.turn?.[r] || 0) * 90}°</button></label>`).join('')}</details></div>`).join('')}
  <div class="row"><button id="lvSetNew" title="New autotile set; the pieces are guessed from the names (…_center, …_edge, …_corner, …_inner, …_end)">${ic('plus', 14)} New autotile set</button><button id="lvRetile" title="Re-run the autotile on every autotile cell of this level">${ic('repeat', 14)} Retile</button></div>
  <div class="sect">Export</div>
  <div class="row"><button id="lvGlb" title="The whole level as one .glb (every cell an instance of its baked piece)">${ic('download', 14)} Level .glb…</button><button id="lvTscn" class="primary" title="A Godot 4 scene with a GridMap already filled in, plus the MeshLibrary export it uses">${ic('download', 14)} Godot scene (.tscn)…</button></div>
  <div class="row"><button id="lvClear" title="Remove every cell of this level">${ic('trash-2', 14)} Clear level</button></div>`;
  // thumbnails, a few per frame
  const job = ++thumbJob; const imgs = $$('img[data-th]', el); const step = () => { if (job !== thumbJob) return; const t0 = performance.now(); while (imgs.length && performance.now() - t0 < 30) { const im = imgs.shift(); const p = pieceById(im.dataset.th); if (p) im.src = E.thumbnail(p.parts, 'piece:' + p.id, 96); } if (imgs.length) requestAnimationFrame(step); }; step();
  if ($('#lvLit')) $('#lvLit').onchange = (e) => setLit(e.target.checked);
  $('#lvSel').onchange = (e) => { c.levelIdx = +e.target.value; LV.undo = []; LV.redo = []; rebuild(); render(); api.changed(); };
  $('#lvNew').onclick = async () => { const r = await api.ask('New level', [{ label: 'Name', value: 'level_' + (c.levels.length + 1) }]); if (!r) return; c.levels.push({ id: uid(), name: r[0] || 'level', cells: {} }); c.levelIdx = c.levels.length - 1; rebuild(); render(); api.changed(); };
  $('#lvRen').onclick = async () => { const r = await api.ask('Rename level', [{ label: 'Name', value: L.name }]); if (!r) return; L.name = r[0] || L.name; render(); api.changed(); };
  $('#lvDel').onclick = async () => { if (!await api.confirmBox(`Delete level “${L.name}”?`)) return; c.levels.splice(c.levelIdx, 1); c.levelIdx = 0; level(); rebuild(); render(); api.changed(); };
  $$('[data-lt]', el).forEach(bt => bt.onclick = () => setTool(bt.dataset.lt)); $('#lvRotB').onclick = () => rotate(1); $('#lvDn').onclick = () => setFloor(LV.floor - 1); $('#lvUp').onclick = () => setFloor(LV.floor + 1);
  $('#lvQ').oninput = (e) => { LV.q = e.target.value; const pos = e.target.selectionStart; render(); const q = $('#lvQ'); q.focus(); q.setSelectionRange(pos, pos); };
  $$('[data-pc]', el).forEach(bt => bt.onclick = () => { LV.brush = { p: bt.dataset.pc }; if (LV.tool === 'erase' || LV.tool === 'pick' || LV.tool === 'nav') LV.tool = 'paint'; makeGhost(); render(); });
  $$('[data-set]', el).forEach(bt => bt.onclick = () => { const s = setById(bt.dataset.set); if (!s.roles.center) return api.toast('Choose at least the Centre piece of this set', 'warn'); LV.brush = { s: s.id }; LV.rot = 0; if (LV.tool === 'erase' || LV.tool === 'pick' || LV.tool === 'nav') LV.tool = 'paint'; makeGhost(); render(); });
  $$('[data-setx]', el).forEach(bt => bt.onclick = async () => { const s = setById(bt.dataset.setx); if (!await api.confirmBox(`Delete autotile set “${s.name}”? Cells already placed keep their pieces.`)) return; c.tileSets = S.filter(x => x !== s); Object.values(c.levels).forEach(l => placed(l).forEach(([, cl]) => { if (cl.s === s.id) delete cl.s; })); if (LV.brush?.s === s.id) LV.brush = null; render(); api.changed(); });
  $$('[data-setd]', el).forEach(d => d.ontoggle = () => { const s = setById(d.dataset.setd); if (s) s._open = d.open; });
  $$('[data-role]', el).forEach(se => se.onchange = () => { const s = setById(se.dataset.sid); s.roles[se.dataset.role] = se.value; api.changed(); if (LV.brush?.s === s.id) makeGhost(); });
  $$('[data-turn]', el).forEach(bt => bt.onclick = () => { const s = setById(bt.dataset.sid); s.turn = s.turn || {}; s.turn[bt.dataset.turn] = ((s.turn[bt.dataset.turn] || 0) + 1) % 4; render(); retileAllQuiet(); api.changed(); });
  $('#lvSetNew').onclick = async () => { const cur = b.p ? pieceById(b.p) : null; const pre = cur ? cur.name.replace(/_(center|centre|fill|edge|edges|side|corner|convex|concave|inner|end|tip|line|both|single)(_.*)?$/, '_') : '';
    const r = await api.ask('New autotile set', [{ label: 'Name', value: (pre.replace(/_$/, '') || 'set') }, { label: 'Guess pieces from names starting with', value: pre }]); if (!r) return;
    const s = { id: uid(), name: r[0] || 'set', roles: r[1] ? guessSet(r[1]) : { center: b.p || '' }, turn: {}, _open: true }; S.push(s); LV.brush = s.roles.center ? { s: s.id } : LV.brush; render(); makeGhost(); api.changed();
    const got = ROLES.filter(([k]) => s.roles[k]).map(([, n]) => n); api.toast(got.length ? 'Guessed: ' + got.join(', ') + ' - check the roles below' : 'Choose the pieces for each role below'); };
  $('#lvRetile').onclick = retileAll;
  $('#lvClear').onclick = async () => { if (!Object.keys(L.cells).length) return; if (!await api.confirmBox(`Remove all ${Object.keys(L.cells).length} cells of “${L.name}”?`)) return; pushUndo(); L.cells = {}; rebuild(); changed(); };
  $('#lvGlb').onclick = () => api.exportLevel('glb'); $('#lvTscn').onclick = () => api.exportLevel('tscn'); }
function retileAllQuiet() { const L = level(); const list = placed(L).filter(([, c]) => c.s).map(([k]) => unK(k)); if (list.length) { retileAround(list); E.invalidate(); } }
