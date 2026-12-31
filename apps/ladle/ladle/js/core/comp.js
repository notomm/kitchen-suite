// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Components (no DOM): an artboard with comp: true can be placed inside other artboards. Each copy is one layer:
//   { type: 'use', ref: the component's id, over: { layerIdInside: { text?, asset?, acts? } } }
// Before anything is exported, played or filmed, expandDoc() turns every copy into an ordinary group, so nothing else has to know about components.
// Ids inside a copy are '<copy>/<layer>', always the same. Animations with the same name as one of the artboard's play together with it.
import { P, find, walk, piece, newNode, newPiece, uniqueName } from './doc.js';
import { newId } from './anim.js';
import { remapUi, allButtons, codeName } from './act.js';
export const isComp = (p) => !!p?.comp, compOf = (n, doc = P.doc) => (n.type === 'use' && doc.pieces.find((p) => p.id === n.ref)) || null;
export const comps = (doc = P.doc) => doc.pieces.filter((p) => isComp(p) && !p.pat);
let fit = () => { }; /** the canvas side measures texts */ export const setFit = (f) => { fit = f; };
/** would placing component c inside piece p put it inside itself? */
export function holds(c, p, doc = P.doc, seen = new Set()) { if (c.id === p.id) return true; if (seen.has(c.id)) return false; seen.add(c.id); let r = false; walk(c.nodes, (n) => { const q = compOf(n, doc); if (q && holds(q, p, doc, seen)) r = true; }); return r; }
const actsInside = (b, ids) => b.ui.acts.filter((a) => !/play|show|hide|flip/.test(a.do) || ids.has(a.to));

/** one copy → { group, anims: [{ name, id, length, loop, tracks }] } */
export function expandNode(n, doc = P.doc, deep = 0) {
  const c = compOf(n, doc), { ref, over, ...rest } = n, group = { ...structuredClone(rest), type: 'group', style: {}, children: [] }, anims = []; if (!c || deep > 8) return { group, anims }; const id = (x) => `${n.id}/${x}`, ids = new Map(); walk(c.nodes, (q) => { ids.set(q.id, id(q.id)); }); c.anims.forEach((a) => ids.set(a.id, id(a.id)));
  const B = allButtons(c), binds = []; walk(c.nodes, (q) => { if (q.bind) binds.push(q); }); const copy = (list, parent) => list.map((q) => {
    if (q.type === 'use') { const r = expandNode({ ...q, id: id(q.id) }, doc, deep + 1); anims.push(...r.anims); return r.group; } const o = { ...structuredClone({ ...q, children: [] }), id: id(q.id) }, v = over?.[q.id]; remapUi(o, ids); if (o.ui) { o.ui.acts = v?.acts ? structuredClone(v.acts) : actsInside(q, ids).map((a) => ({ ...a, to: ids.get(a.to) || a.to })); o.name = B.length < 2 ? n.name : `${n.name} ${q.name}`; } if (o.bind) o.bind.name = `${n.name} ${o.bind.name}`;
    if (v?.asset && doc.assets[v.asset]) o.asset = v.asset; if (v?.text !== undefined && v.text !== q.text) { const w0 = q.w, mid = parent && !q.style.align && Math.abs(q.x + q.w / 2 - parent.w / 2) < Math.max(3, parent.w * 0.04); o.text = v.text; fit(o); if (o.w !== w0) o.x += (w0 - o.w) * (mid ? 0.5 : (q.style.align || 0) / 2); }
    o.children = copy(q.children, q); return o; }); group.children = copy(c.nodes, c); if (c.bg) group.children.unshift(newNode('rect', { id: id('bg'), name: 'Background', w: c.w, h: c.h, style: { fill: [...c.bg], stroke: null } })); if (B.length === 1) group.name = n.name + ' group';
  for (const a of c.anims) if (a.tracks.length) anims.push({ ...a, id: id(a.id), tracks: a.tracks.filter((t) => ids.has(t.node)).map((t) => ({ ...t, id: id(t.id), node: ids.get(t.node) })) }); return { group, anims };
}
let rev = 0, seen = new WeakMap(); export const touched = () => { rev++; };
/** the same, remembered until the document changes: for drawing */
function kept(n) { const k = seen.get(n); if (k && k.rev === rev && k.over === JSON.stringify(n.over)) return k; const r = { ...expandNode(n), rev, over: JSON.stringify(n.over), mixed: new WeakMap() }; seen.set(n, r); return r; }
export const inner = (n) => (n.type === 'use' ? kept(n).group.children : n.children);
/** the animation that plays on the artboard, with what the copy's own animation of the same name does */
export function animIn(n, an) { if (!an || n.type !== 'use') return an; const k = kept(n), own = k.anims.filter((a) => a.name === an.name); if (!own.length) return an; let m = k.mixed.get(an); if (!m) k.mixed.set(an, m = { ...an, get tracks() { return [...an.tracks, ...own.flatMap((a) => a.tracks)]; } }); return m; }
export const hasUse = (p) => { let r = false; walk(p.nodes, (n) => { if (n.type === 'use') r = true; }); return r; };
/** an artboard without copies: groups instead */
export function expandPiece(p, doc = P.doc) {
  if (!hasUse(p)) return p; const q = { ...p, anims: p.anims.map((a) => ({ ...a, tracks: [...a.tracks] })) }, extra = [], names = new Set(p.anims.map((a) => a.name)), go = (list) => list.map((n) => { if (n.type !== 'use') return n.children.length ? { ...n, children: go(n.children) } : n; const r = expandNode(n, doc); for (const a of r.anims) { const host = q.anims.find((x) => x.name === a.name); if (host) { const had = new Set(host.tracks.map((t) => t.node + t.prop)); host.tracks.push(...a.tracks.filter((t) => !had.has(t.node + t.prop))); host.length = Math.max(host.length, a.length); } extra.push(a); } return r.group; }); q.nodes = go(p.nodes);
  const used = new Set(allButtons(q).flatMap((b) => b.ui.acts.filter((a) => a.do === 'play').map((a) => a.to))); for (const a of extra) if (used.has(a.id)) { const name = uniqueName(`${codeName(a.id.split('/')[0] === a.id ? a.name : find(a.id.split('/')[0])?.node.name || 'copy')}_${a.name}`, names); names.add(name); q.anims.push({ ...a, name }); } return q;
}
export function expandDoc(doc = P.doc) { return doc.pieces.some(hasUse) ? { ...doc, pieces: doc.pieces.map((p) => expandPiece(p, doc)) } : doc; }

// ---------------------------------------------------------------- making them
/** a layer becomes a component: a new artboard with it, and a copy in its place. The copy keeps the layer's id, so its keys and actions stay */
export function makeComponent(n) {
  const p = piece(), f = find(n.id), L = P.doc.pieces, c = newPiece(uniqueName(n.name, new Set(L.map((q) => q.name))), Math.max(1, Math.round(n.w)), Math.max(1, Math.round(n.h)), Math.min(...L.map((q) => q.x)), Math.max(...L.map((q) => q.y + q.h)) + 80), ids = new Map([[n.id, newId()]]), inside = new Set(); walk(n.children, (q) => { inside.add(q.id); });
  const o = L.filter(isComp).at(-1); if (o) { c.x = o.x + o.w + 60; c.y = o.y; } c.comp = true; const root = { ...structuredClone(n), id: ids.get(n.id), x: 0, y: 0, rot: 0, sx: 1, sy: 1, mod: [1, 1, 1, 1], visible: true, locked: false }; for (const k of ['pin', 'blend']) delete root[k]; walk([root], (q) => { remapUi(q, ids); });
  if (root.type === 'group' && !root.ui && !root.fx && !root.puppet) { c.nodes = root.children; } else c.nodes = [root]; const use = newNode('use', { id: n.id, name: n.name, ref: c.id, x: n.x, y: n.y, w: n.w, h: n.h, pivot: n.pivot, rot: n.rot, sx: n.sx, sy: n.sy, mod: n.mod, visible: n.visible, locked: n.locked, ...(n.pin ? { pin: n.pin } : {}), ...(n.blend ? { blend: n.blend } : {}) });
  c.anims = p.anims.map((a) => ({ ...a, id: newId('a'), tracks: a.tracks.filter((t) => inside.has(t.node) || (t.node === n.id && /^(fx|pin|3d):/.test(t.prop))).map((t) => ({ ...t, node: ids.get(t.node) || t.node })) })).filter((a, i) => a.tracks.length || !i); p.anims.forEach((a) => { a.tracks = a.tracks.filter((t) => !inside.has(t.node) && !(t.node === n.id && /^(fx|pin|3d):/.test(t.prop))); });
  const mine = new Set([...inside, ids.get(n.id)]); walk(c.nodes, (b) => { if (!b.ui) return; if (b.ui.acts.some((a) => /play|show|hide|flip/.test(a.do) && !mine.has(a.to))) (use.over ||= {})[b.id] = { acts: structuredClone(b.ui.acts) }; b.ui.acts = b.ui.acts.filter((a) => !/play|show|hide|flip/.test(a.do) || mine.has(a.to)); }); for (const k in use.over || {}) for (const a of use.over[k].acts) if (mine.has(a.to)) a.to = `${use.id}/${a.to}`;
  L.push(c); f.list.splice(f.index, 1, use); return use;
}
/** the copy becomes ordinary layers again */
export function detach(n) { const f = find(n.id), p = piece(), { group, anims } = expandNode(n), ids = new Map(); group.name = n.name; walk(group.children, (q) => { const id = newId(); ids.set(q.id, id); q.id = id; }); walk([group], (q) => { remapUi(q, ids); }); for (const a of anims) { const h = p.anims.find((x) => x.name === a.name); if (h) for (const t of a.tracks) h.tracks.push({ ...structuredClone(t), id: newId('t'), node: ids.get(t.node) }); } f.list.splice(f.index, 1, group); walk(p.nodes, (q) => { remapUi(q, ids); }); return group; }
/** copies are as large as their component */
export function resizeCopies() { for (const p of P.doc?.pieces || []) walk(p.nodes, (n) => { const c = compOf(n); if (c && (n.w !== c.w || n.h !== c.h)) { n.w = c.w; n.h = c.h; } }); }
