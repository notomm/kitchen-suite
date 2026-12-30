// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The document: P.doc is one plain JSON object (guide §9), pictures live beside it in ASSETS. Undo works by snapshot.
// doc   = { format, version, app, name, pieces, assets: { id: { name, ext, w, h } } }
// canvases (Raster workspace) = [{ id, name, w, h, bg, layers: [{ id, name, visible, locked, opacity, blend, lockAlpha, ver }] }], bottom layer first; ver = the
//         version of its pixels (core/raster.js). A picture node sent from there keeps src: { canvas, layer, x, y }.
// shaders = the project's shaders (core/shader.js); a node with one has fx: { shader, on, res, v } (core/fx.js).
// a fill can be a gradient: style.grad (core/gradient.js)
// piece = { id, name, x, y (on the pasteboard), w, h, bg: [r,g,b,a]|null, clip, nodes, anims }: one artboard, exported on its own
// node  = { id, name, type: rect|ellipse|path|text|image|group|use (a copy of a component: core/comp.js), x, y, w, h, pivot: [0…1, 0…1], rot, sx, sy, mod: [r,g,b,a], visible, locked,
//           style, children } with Godot's Control meaning: x, y from the parent's top-left corner, in pixels.
import { remapUi } from './act.js';
import { newId, newAnimation, PROPS, setKey, evalTrack, findKey } from './anim.js';
import { get3, set3 } from './scene3.js';
import { useSnapshots } from './raster.js';
import { ID, mul, inv, apply, trs, boundsOf, corners } from './geom.js';

export const P = { doc: null, path: null, dirty: false, cur: null, sel: [], anim: null, canvas: null, layer: null, time: 0, playing: false, keys: [] };
export const ASSETS = new Map();   // id → { bytes, img }
const subs = new Map();
export const on = (ev, f) => { for (const e of ev.split(' ')) { if (!subs.has(e)) subs.set(e, new Set()); subs.get(e).add(f); } };
export const emit = (ev, a) => { for (const f of subs.get(ev) || []) f(a); };

export const newPiece = (name, w = 1280, h = 720, x = 0, y = 0) => ({ id: newId('p'), name, x, y, w, h, bg: null, clip: false, nodes: [], anims: [newAnimation('intro')] });
export const newDoc = (name = 'Untitled', piece = newPiece('HUD')) => ({ format: 'ladle-project', version: 1, app: 'Ladle', name, pieces: piece ? [piece] : [], canvases: [], shaders: [], assets: {} });
const STYLE = { rect: { fill: [0.58, 0.455, 0.84, 1], stroke: null, strokeW: 4, radius: [0, 0, 0, 0] }, view3d: {}, ellipse: { fill: [0.58, 0.455, 0.84, 1], stroke: null, strokeW: 4 }, path: { fill: [0.58, 0.455, 0.84, 1], stroke: null, strokeW: 4 },
  text: { fill: [1, 1, 1, 1], stroke: null, strokeW: 4, font: 'Inter', size: 32, bold: false, align: 0 }, image: {}, group: {}, use: {} };
export function newNode(type, o = {}) {
  return { id: newId(), name: o.name || type[0].toUpperCase() + type.slice(1), type, x: 0, y: 0, w: 100, h: 100, pivot: [0.5, 0.5], rot: 0, sx: 1, sy: 1, mod: [1, 1, 1, 1], visible: true, locked: false,
    children: [], ...o, style: { ...structuredClone(STYLE[type]), ...(o.style || {}) } };
}

// ---- lookups
export const piece = (id = P.cur) => P.doc?.pieces.find((p) => p.id === id) || null;
export const anim = () => { const p = piece(); return p?.anims.find((a) => a.id === P.anim) || p?.anims[0] || null; };
export function walk(list, f, parent = null) { for (const n of list) { if (f(n, parent, list) === false) return false; if (walk(n.children, f, n) === false) return false; } return true; }
export function find(id, p = piece()) { let r = null; if (p) walk(p.nodes, (n, parent, list) => { if (n.id === id) { r = { node: n, parent, list, index: list.indexOf(n) }; return false; } }); return r; }
export const selected = () => P.sel.map((id) => find(id)?.node).filter(Boolean);
/** the selection without nodes whose parent is selected too */
export const topSelected = () => { const s = new Set(P.sel); return selected().filter((n) => { for (let q = find(n.id).parent; q; q = find(q.id).parent) if (s.has(q.id)) return false; return true; }); };
export function select(ids, add = false) { ids = [].concat(ids || []); P.sel = add ? (P.sel.includes(ids[0]) ? P.sel.filter((i) => !ids.includes(i)) : [...P.sel, ...ids]) : ids; P.keys = []; emit('select'); }
export function setPiece(id) { if (P.cur === id) return; P.cur = id; P.anim = piece()?.anims[0]?.id || null; P.sel = []; P.keys = []; P.time = 0; emit('piece'); emit('select'); emit('time'); }
export const uniqueName = (name, taken) => { if (!taken.has(name)) return name; const b = name.replace(/ \d+$/, ''); let i = 2; while (taken.has(`${b} ${i}`)) i++; return `${b} ${i}`; };
export const nodeNames = (p = piece()) => { const s = new Set(); walk(p.nodes, (n) => { s.add(n.name); }); return s; };

// ---- values: the node's own value, or the animation's at time t
const PIN = (n, prop) => n.puppet?.pins.find((p) => p.id === prop.slice(4));   // 'pin:<id>' (core/puppet.js)
const REST = { frame: (n) => [n.sheet?.frame || 0], position: (n) => [n.x, n.y], scale: (n) => [n.sx, n.sy], rotation: (n) => [n.rot], opacity: (n) => [n.mod[3]], tint: (n) => n.mod.slice(0, 3) };
const PUT = { frame: (n, v) => { if (n.sheet) n.sheet.frame = v[0]; }, position: (n, v) => { [n.x, n.y] = v; }, scale: (n, v) => { [n.sx, n.sy] = v; }, rotation: (n, v) => { [n.rot] = v; }, opacity: (n, v) => { n.mod[3] = v[0]; }, tint: (n, v) => { n.mod = [...v, n.mod[3]]; } };
let FX = null; export const setFxLookup = (o) => { FX = o; };   // core/fx.js: the shader's values, props 'fx:<field>'
export const rest = (n, prop) => (REST[prop] ? REST[prop](n) : prop.startsWith('3d:') ? get3(n, prop) : prop.startsWith('pin:') ? ((p) => (p ? [p.x, p.y, p.r] : [0, 0, 0]))(PIN(n, prop)) : FX.get(n, prop)); const put = (n, prop, v) => { const p = !PUT[prop] && prop.startsWith('pin:') ? PIN(n, prop) : null; if (p) [p.x, p.y, p.r] = v; else if (PUT[prop]) PUT[prop](n, v); else if (prop.startsWith('3d:')) set3(n, prop, v); else FX.set(n, prop, v); };
export const track = (n, prop, a = anim()) => a?.tracks.find((t) => t.node === n.id && t.prop === prop) || null;
/** core/act.js: a button state that is being edited, or the UI that is being tried, comes before animations and the node's own values */
export const OVER = { get: null, set: null, shown: null, text: null }; export const isShown = (n) => (OVER.shown ? OVER.shown(n) : n.visible);
/** outside Motion you see the finished layout, not the first moment of a pop-in */
export const posed = () => (P.motion ? anim() : null);
export function value(n, prop, a = posed(), t = P.time) { const o = OVER.get?.(n, prop); if (o) return o; const tr = a && track(n, prop, a); return (tr && evalTrack(tr, t)) || rest(n, prop); }
/** changes a value the way the user expects: an animated property gets a key at the playhead, any other changes the node */
export function setValue(n, prop, v) { if (OVER.set?.(n, prop, v)) return; const tr = track(n, prop); if (tr && P.motion) setKey(tr, P.time, v); else if (P.motion && P.autokey && anim() && !P.state) { const t = { id: newId('t'), node: n.id, prop, keys: [] }; anim().tracks.push(t); setKey(t, P.time, v); } else if (tr) { const d = v.map((x, i) => x - value(n, prop)[i]); for (const k of tr.keys) k.v = k.v.map((x, i) => x + d[i]); put(n, prop, rest(n, prop).map((x, i) => x + d[i])); } else put(n, prop, v); }
export function toggleTrack(n, prop) {
  const a = anim(), tr = track(n, prop); if (!a) return;
  if (tr) { put(n, prop, value(n, prop)); a.tracks.splice(a.tracks.indexOf(tr), 1); } else { const t = { id: newId('t'), node: n.id, prop, keys: [] }; a.tracks.push(t); setKey(t, P.time, rest(n, prop)); }
}
/** adds or removes the key at the playhead; removing the last one ends the animation of that property */
export function toggleKey(n, prop) { const tr = track(n, prop); if (!tr) return toggleTrack(n, prop); const i = findKey(tr, P.time); if (i < 0) setKey(tr, P.time, value(n, prop)); else if (tr.keys.length === 1) toggleTrack(n, prop); else tr.keys.splice(i, 1); P.keys = []; }
export const hasKey = (n, prop) => { const tr = track(n, prop); return !!tr && findKey(tr, P.time) >= 0; };
export function local(n, a = posed(), t = P.time) { const [x, y] = value(n, 'position', a, t), [sx, sy] = value(n, 'scale', a, t), [r] = value(n, 'rotation', a, t); return trs(x, y, r, sx, sy, n.pivot[0] * n.w, n.pivot[1] * n.h); }
/** node → piece coordinates */
export function world(n) { let m = local(n); for (let f = find(n.id); f?.parent; f = find(f.parent.id)) m = mul(local(f.parent), m); return m; }
export const parentWorld = (n) => { const p = find(n.id)?.parent; return p ? world(p) : ID; };
export const nodeBounds = (n) => boundsOf(corners(world(n), n.w, n.h));

// ---- structure
/** moves nodes under another parent (null = the piece) without moving them on screen; animated positions are converted too */
export function reparent(n, parent, index = -1) {
  if (parent && (parent === n || !walk([n], (q) => q !== parent))) return false;
  const f = find(n.id), M = mul(inv(parent ? world(parent) : ID), parentWorld(n)), ang = Math.atan2(M[1], M[0]), kx = Math.hypot(M[0], M[1]), ky = Math.hypot(M[2], M[3]);
  const px = n.pivot[0] * n.w, py = n.pivot[1] * n.h, pos = ([x, y]) => { const q = apply(M, x + px, y + py); return [q[0] - px, q[1] - py]; };
  const map = { position: pos, rotation: ([r]) => [r + ang], scale: ([x, y]) => [x * kx, y * ky] };
  for (const [prop, fn] of Object.entries(map)) { PUT[prop](n, fn(REST[prop](n))); for (const a of piece().anims) for (const k of track(n, prop, a)?.keys || []) k.v = fn(k.v); }
  f.list.splice(f.index, 1); const to = parent ? parent.children : piece().nodes; if (index < 0 || index > to.length) to.push(n); else to.splice(index, 0, n); return true;
}
export function removeNodes(nodes) { for (const n of nodes) { const f = find(n.id); if (!f) continue; const ids = new Set(); walk([n], (q) => { ids.add(q.id); }); f.list.splice(f.index, 1); for (const a of piece().anims) a.tracks = a.tracks.filter((t) => !ids.has(t.node)); } }
/** a deep copy with new ids and names, and the tracks of every animation */
export function cloneNode(n, from = piece(), to = piece()) {
  const c = structuredClone(n), ids = new Map(), names = nodeNames(to); walk([c], (q) => { const id = newId(); ids.set(q.id, id); q.id = id; q.name = uniqueName(q.name, names); names.add(q.name); }); walk([c], (q) => remapUi(q, ids));
  if (from) from.anims.forEach((a) => { const b = to.anims.find((x) => x.name === a.name); if (b) for (const t of a.tracks.filter((x) => ids.has(x.node))) b.tracks.push({ ...structuredClone(t), id: newId('t'), node: ids.get(t.node) }); });
  return c;
}
export function groupNodes(nodes, name = 'Group') {
  const order = []; walk(piece().nodes, (n) => { if (nodes.includes(n)) order.push(n); });   // bottom first: the draw order stays
  const b = boundsOf(order.flatMap((n) => { const r = nodeBounds(n); return [[r.x, r.y], [r.x + r.w, r.y + r.h]]; })), top = find(order[order.length - 1].id);
  const g = newNode('group', { name: uniqueName(name, nodeNames()), x: b.x, y: b.y, w: b.w, h: b.h }), at = top.index + 1;
  piece().nodes.push(g); reparent(g, top.parent, at); for (const n of order) reparent(n, g); return g;
}
export function ungroup(g) { const f = find(g.id); const kids = [...g.children]; kids.forEach((k, i) => reparent(k, f.parent, f.list.indexOf(g) + i)); removeNodes([g]); return kids; }

// ---- undo (about 80 steps), dirty state
const U = { past: [], future: [], tag: null, at: 0 };
const snap = () => JSON.stringify({ d: P.doc, c: P.cur, s: P.sel, a: P.anim, rc: P.canvas, rl: P.layer });
let held = 0;   // 1 = a drag has begun, 2 = it has its undo step
/** from the first to the last movement of a drag that sets a value again and again: one undo step for all */
export const gesture = (on) => { held = on ? 1 : 0; U.tag = null; };
/** call before a change; the same tag within a second (a slider, a drag) stays one step */
export function checkpoint(tag = null) { if (held === 2) return; if (held) held = 2; const now = Date.now(); if (tag && tag === U.tag && now - U.at < 1000) { U.at = now; return; } U.tag = tag; U.at = now; U.past.push(snap()); if (U.past.length > 80) U.past.shift(); U.future.length = 0; }
function restore(s) { const o = JSON.parse(s); P.doc = o.d; P.cur = o.c; P.sel = o.s; P.anim = o.a; P.canvas = o.rc; P.layer = o.rl; P.keys = []; U.tag = null; changed(); emit('piece'); emit('select'); }
useSnapshots(() => [...U.past, ...U.future, JSON.stringify(P.doc)]);
export const undo = () => { if (U.past.length) { U.future.push(snap()); restore(U.past.pop()); } };
export const redo = () => { if (U.future.length) { U.past.push(snap()); restore(U.future.pop()); } };
export const canUndo = () => [U.past.length > 0, U.future.length > 0];
export const dropCheckpoint = () => { if (held === 2) return; U.past.pop(); U.tag = null; };
export function changed() { P.dirty = true; emit('change'); }
export function openDoc(doc, path = null) { P.doc = doc; P.path = path; P.dirty = false; P.sel = []; P.keys = []; P.time = 0; doc.canvases ||= []; doc.shaders ||= []; doc.patterns ||= []; { const c = doc.canvases.find((q) => !q.pat); P.canvas = c?.id || null; P.layer = c?.layers.at(-1)?.id || null; } { const p = doc.pieces.find((q) => !q.pat); P.cur = p?.id || null; P.anim = p?.anims[0]?.id || null; } U.past.length = U.future.length = 0; for (const e of ['open', 'piece', 'select', 'time', 'saved']) emit(e); }
export function markSaved(path) { P.path = path; P.dirty = false; emit('saved'); }
