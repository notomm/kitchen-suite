// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Inflatables (add-on, off by default: Preferences ▸ Add-ons): any closed shape made in Diffuser, or a 3D text, blown up like a
// foil balloon, a rubber balloon or a pool toy. The solver (inflatesolver.js) runs in a Worker; the result replaces the node's
// geometry, after its booleans, so everything else sees a normal mesh: materials, fur, colliders, liquids, renders, and every
// export, which gets the inflated shape baked into the mesh. No engine inflates anything at run time.
// Props: MeshInstance3D props.inflate = { enabled, air, stretch, wrinkles, detail, box, box_auto, box_size, box_fill, box_vary }. With `box`
// the pieces (letters) swell together inside a box until they press against its walls and each other. They work in a project whatever the add-on's
// switch says (a file looks the same on every computer): the switch only shows the tools.
import * as THREE from 'three';
import { $, h, esc, T } from './ui.js';
import { SET, setSetting, flushSettings, bus } from './state.js';
import { P, node, nodes, addNode, checkpoint, markDirty } from './doc.js';
import { fieldRow } from './fields.js';
import { boxAround } from './inflatesolver.js';

export const inflatablesOn = () => !!SET.addons?.inflatables;
export function setInflatables(on) { setSetting('addons', { ...(SET.addons || {}), inflatables: !!on }); return flushSettings(); }
export const INFLATE_DEFAULTS = { enabled: false, air: 1, stretch: 0.08, wrinkles: 0.75, detail: 48, box: false, box_auto: true, box_size: [2, 2, 0.5], box_fill: 1, box_vary: 0.3 };
/** ready-made looks: how the skin behaves, and its material */
export const INFLATE_LOOKS = {
  foil: [{ stretch: 0.02, wrinkles: 0.85 }, { metallic: 1, roughness: 0.16, clearcoat: 0 }],
  latex: [{ stretch: 0.9, wrinkles: 0.05 }, { metallic: 0, roughness: 0.18, clearcoat: 0.6 }],
  pool: [{ stretch: 0.3, wrinkles: 0.25 }, { metallic: 0, roughness: 0.32, clearcoat: 1 }],
  fabric: [{ stretch: 0.1, wrinkles: 0.65 }, { metallic: 0, roughness: 0.85, clearcoat: 0 }],
};
export const inflateOn = (n) => n?.type === 'MeshInstance3D' && !!n.props.inflate?.enabled;
export const inflateBoxed = (n) => inflateOn(n) && !!n.props.inflate.box;
const settings = (n) => ({ ...INFLATE_DEFAULTS, ...(n.props.inflate || {}) });

// ---------- the shapes ----------
const state = new Map();   // nodeId -> { input, key, res, out, air, asked, error }
const drop = (id, st) => { st.stop?.(); st.out?.dispose(); state.delete(id); };
let worker = null, jobs = 0; const waiting = new Map();   // job -> nodeId
export const inflateListeners = new Set();
const answer = (w, r) => { const st = state.get(w.id); if (st && st.asked === w.key) { st.key = w.key; st.res = r.error ? null : r; st.error = r.error || null; st.air = null; } };
const tell = () => { for (const f of inflateListeners) f(); };
function hire(done) {
  const k = new Worker(new URL('./inflateworker.js', import.meta.url), { type: 'module' }); k.jobs = new Set();
  const over = () => { k.jobs.clear(); k.terminate(); done?.(); if (worker === k) worker = null; };
  k.onmessage = (e) => { const { job, ...r } = e.data, w = waiting.get(job); waiting.delete(job); k.jobs.delete(job); if (w) answer(w, r); if (done) over(); tell(); };
  k.onerror = (e) => { console.warn('inflatables', e.message); for (const j of k.jobs) { const w = waiting.get(j); waiting.delete(j); if (w) answer(w, { error: e.message || 'worker' }); } over(); tell(); };
  return k;
}
function ask(id, key, tris, opts) {
  const st = state.get(id); st.stop?.(); st.stop = null; const job = ++jobs; waiting.set(job, { id, key });
  const go = (k) => { k.jobs.add(job); k.postMessage({ job, tris, opts }, [tris.buffer]); };
  if (!opts.box) { go(worker ||= hire()); return; }
  // filling a box takes seconds: it has a worker of its own, which stops as soon as a newer shape is wanted, and waits for the end of a drag
  let k = null; const start = () => { clearTimeout(t); if (k || !waiting.has(job)) return; k = hire(() => { if (st.stop === stop) st.stop = null; }); go(k); }; const t = setTimeout(start, 220); const stop = () => { clearTimeout(t); waiting.delete(job); k?.terminate(); }; st.stop = stop; st.start = start;
}
function loose(g) { const p = g.attributes.position, ix = g.index?.array, n = ix ? ix.length : p.count; const t = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const j = ix ? ix[i] : i; t[3 * i] = p.getX(j); t[3 * i + 1] = p.getY(j); t[3 * i + 2] = p.getZ(j); } return t; }
function build(st, air, colors) {
  const { flat, full, idx } = st.res, k = Math.max(0, Math.min(1, air)), n = flat.length; const pos = new Float32Array(n), uv = new Float32Array(n / 3 * 2); for (let i = 0; i < n; i++) pos[i] = flat[i] + (full[i] - flat[i]) * k;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals(); const N = g.attributes.normal.array;
  for (let i = 0; i < n; i += 3) { const ax = Math.abs(N[i]), ay = Math.abs(N[i + 1]), az = Math.abs(N[i + 2]); const j = i / 3 * 2; if (az >= ax && az >= ay) { uv[j] = flat[i]; uv[j + 1] = flat[i + 1]; } else if (ay >= ax) { uv[j] = flat[i]; uv[j + 1] = -flat[i + 2]; } else { uv[j] = flat[i + 2]; uv[j + 1] = flat[i + 1]; } }   // textures: projected from the front, the top or the side, one repeat a metre
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (colors) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n).fill(1), 3)); g.userData.closed = true; return g;
}
const meshOf = (c) => c?.children.find((o) => o.isMesh && !o.userData.pick && !o.userData.glyph);
/** before the booleans look at a mesh: its own shape back in place */
export function deflateForBooleans(contentOf) { for (const [id, st] of state) { if (!node(id)?.props.booleans?.length && !node(id)?.props.inflate?.enabled) continue; const m = meshOf(contentOf(id)); if (m && st.out && m.geometry === st.out && (node(id).props.booleans?.length || m.userData.base)) m.geometry = st.input; } }
/** brings every inflated shape up to date; returns the ids whose geometry changed */
export function updateInflate(contentOf) {
  const out = [];
  for (const n of Object.values(nodes())) {
    if (n.type !== 'MeshInstance3D' || !(n.props.inflate?.enabled || state.has(n.id))) continue;
    const m = meshOf(contentOf(n.id)); if (!m) continue; let st = state.get(n.id); const g = st && m.geometry === st.out ? st.input : m.geometry;
    if (!inflateOn(n)) { if (st.out && m.geometry === st.out) { m.geometry = g; out.push(n.id); } drop(n.id, st); continue; }
    if (g.userData.empty) continue;   // a text whose font is still loading
    const p = settings(n); if (!st) state.set(n.id, (st = {}));
    if (st.input !== g) { st.input = g; st.fresh = true; }
    const key = JSON.stringify([g.uuid, p.stretch, p.wrinkles, p.detail, Math.max(0, p.air - 1), ...(p.box ? [p.box_auto ? 0 : p.box_size, p.box_fill, p.box_vary] : [])]);
    if (st.key !== key && st.asked !== key) { st.asked = key; ask(n.id, key, loose(g), { stretch: p.stretch, wrinkles: p.wrinkles, detail: Math.max(16, Math.min(96, p.detail)), over: Math.max(0, p.air - 1), ...(p.box ? { box: { size: p.box_auto ? null : p.box_size, fill: p.box_fill, vary: p.box_vary } } : {}) }); }
    if (st.key === key && st.error) { if (m.geometry !== g) { m.geometry = g; out.push(n.id); } continue; }
    // while a new shape is on its way the last one stays, so that typing and dragging don't flicker
    if (st.res && st.air !== p.air) { st.out?.dispose(); st.out = build(st, p.air, !!(g.attributes.color || n.props.material?.shader)); st.air = p.air; }
    if (st.out && m.geometry !== st.out) { m.geometry = st.out; out.push(n.id); }
  }
  for (const [id, st] of state) if (!node(id)) drop(id, st);
  return out;
}
export const inflateBusy = () => waiting.size > 0;
/** resolves when nothing is being computed any more (renders, exports) */
export async function inflateReady() { const t0 = performance.now(); for (const st of state.values()) st.start?.(); while (waiting.size && performance.now() - t0 < 300000) await new Promise((r) => setTimeout(r, 15)); }
/** the box a node's shape fills, in the node's own space: { c: centre, s: size }, or null */
export function inflateBox(id) {
  const n = node(id); if (!inflateBoxed(n)) return null; const p = settings(n), st = state.get(id); if (p.box_auto && st?.res?.box) { const { lo, hi } = st.res.box; return { c: lo.map((v, d) => (v + hi[d]) / 2), s: hi.map((v, d) => v - lo[d]) }; }
  const g = st?.input; if (!g) return null; if (!g.boundingBox) g.computeBoundingBox(); const b = boxAround(g.boundingBox.min.toArray(), g.boundingBox.max.toArray(), p.box_auto ? null : p.box_size); return { c: b.lo.map((v, d) => (v + b.hi[d]) / 2), s: b.hi.map((v, d) => v - b.lo[d]) };
}
/** gives the box a size of its own */
export function setInflateBox(n, size) { n.props.inflate = { ...settings(n), box_auto: false, box_size: size.map((v) => +v.toFixed(4)) }; }
export function inflateStatus(id) {
  const st = state.get(id); if (!st) return { text: '', state: '' }; if (st.asked !== st.key) return { text: T(inflateBoxed(node(id)) ? 'inflate.busy_box' : 'inflate.busy'), state: 'run' };
  if (st.error) return { text: st.error === 'open' || st.error === 'empty' ? T('inflate.open') : T('inflate.failed', { message: st.error }), state: 'warn' }; return { text: T('inflate.ready', { triangles: ((st.out?.index.count || 0) / 3).toLocaleString('en-US') }), state: 'ok' };
}

// ---------- the tools ----------
const FIELDS = () => [
  { k: 'inflate.air', label: T('inflate.air'), tip: T('inflate.air_tip'), type: 'float', min: 0, max: 2, step: 0.01, def: INFLATE_DEFAULTS.air },
  { k: 'inflate.stretch', label: T('inflate.stretch'), tip: T('inflate.stretch_tip'), type: 'float', min: 0, max: 1, step: 0.01, def: INFLATE_DEFAULTS.stretch },
  { k: 'inflate.wrinkles', label: T('inflate.wrinkles'), tip: T('inflate.wrinkles_tip'), type: 'float', min: 0, max: 1, step: 0.01, def: INFLATE_DEFAULTS.wrinkles },
  { k: 'inflate.detail', label: T('inflate.detail'), tip: T('inflate.detail_tip'), type: 'int', min: 16, max: 96, def: INFLATE_DEFAULTS.detail },
];
const BOX_FIELDS = () => [
  { k: 'inflate.box_size', label: T('inflate.box_size'), tip: T('inflate.box_size_tip'), type: 'vec3', step: 0.05, min: 0.02, def: INFLATE_DEFAULTS.box_size, show: (p) => p.inflate?.box_auto === false },
  { k: 'inflate.box_fill', label: T('inflate.box_fill'), tip: T('inflate.box_fill_tip'), type: 'float', min: 0, max: 2, step: 0.05, def: INFLATE_DEFAULTS.box_fill },
  { k: 'inflate.box_vary', label: T('inflate.box_vary'), tip: T('inflate.box_vary_tip'), type: 'float', min: 0, max: 1, step: 0.05, def: INFLATE_DEFAULTS.box_vary },
];
function applyLook(x, k) { const L = INFLATE_LOOKS[k]; if (!L) return; x.props.inflate = { ...settings(x), ...L[0], enabled: true }; const m = x.props.material; if (m && !m.shader) { delete m.link; Object.assign(m, L[1]); } }
/** the Inspector's Inflate section, or null when it has nothing to show */
export function inflateBody(ids) {
  const list = ids.filter((id) => node(id)?.type === 'MeshInstance3D'); const n = node(list[list.length - 1]); if (!n || !(inflatablesOn() || inflateOn(n))) return null;
  const on = inflateOn(n), body = h('<div></div>');
  const tog = h(`<div class="prop"><label data-tip="${esc(T('inflate.tip'))}" data-doc="inflatables">${esc(T('inflate.title'))}</label><label><input type="checkbox" ${on ? 'checked' : ''}>${esc(T('inflate.on'))}</label><span></span></div>`);
  $('input', tog).onchange = (e) => { checkpoint(); for (const id of list) node(id).props.inflate = { ...settings(node(id)), enabled: e.target.checked }; markDirty(); }; body.appendChild(tog); if (!on) return body;
  const st = h('<div class="muted gas-status" style="font-size:.9em;margin:2px 0 6px"></div>'); body.appendChild(st); const upd = () => { if (!st.isConnected) { inflateListeners.delete(upd); off(); return; } const r = inflateStatus(n.id); st.textContent = r.text; st.className = 'muted gas-status ' + r.state; }; const off = bus.on('shapes', upd); inflateListeners.add(upd); setTimeout(upd, 30);
  const lk = h(`<div class="prop"><label data-tip="${esc(T('inflate.look_tip'))}">${esc(T('inflate.look'))}</label><select><option value="">${esc(T('inflate.choose'))}</option>${Object.keys(INFLATE_LOOKS).map((k) => `<option value="${k}">${esc(T('inflate.look_' + k))}</option>`).join('')}</select><span></span></div>`);
  $('select', lk).onchange = (e) => { if (!e.target.value) return; checkpoint(); for (const id of list) applyLook(node(id), e.target.value); markDirty(); }; body.appendChild(lk);
  for (const f of FIELDS()) { const r = fieldRow(list, f); if (r) body.appendChild(r); }
  const sw = (key, checked, change) => { const r = h(`<div class="prop"><label data-tip="${esc(T(`inflate.${key}_tip`))}" data-doc="inflatables-box">${esc(T('inflate.' + key))}</label><label><input type="checkbox" ${checked ? 'checked' : ''}>${esc(T('inflate.on'))}</label><span></span></div>`); $('input', r).onchange = (e) => { checkpoint(); for (const id of list) change(node(id), e.target.checked); markDirty(); }; body.appendChild(r); };
  const boxed = inflateBoxed(n); sw('box', boxed, (x, v) => { x.props.inflate = { ...settings(x), box: v }; });
  if (boxed) { sw('box_auto', settings(n).box_auto, (x, v) => { const b = inflateBox(x.id); if (v || !b) x.props.inflate = { ...settings(x), box_auto: v }; else setInflateBox(x, b.s); }); for (const f of BOX_FIELDS()) { const r = fieldRow(list, f); if (r) body.appendChild(r); } }
  body.appendChild(h(`<div class="muted" style="font-size:.9em;margin-top:4px">${esc(T('inflate.export_note'))}</div>`)); return body;
}
/** Add ▸ Inflatables */
export function inflatableItems(parentId, { select, addText }) {
  const add = (name, mesh, props, look, color, pos) => () => {
    checkpoint(); const n = addNode('MeshInstance3D', { name, parent: parentId && node(parentId) ? parentId : P.doc.scene.root, pos: parentId && parentId !== P.doc.scene.root ? [0, 0, 0] : pos, opts: { mesh } }); Object.assign(n.props.mesh, props); n.props.material.albedo = color; applyLook(n, look); markDirty(); select([n.id]);
  };
  const c = '#ff8fb8';
  return [
    [T('inflate.add_text'), () => addText(parentId, (n) => { Object.assign(n.props.mesh, { bevel: 0, depth: 0.12 }); n.props.material.albedo = '#e8b8d0'; applyLook(n, 'foil'); }), '', 0, 0, 'type', c],
    [T('inflate.add_box'), () => addText(parentId, (n) => { Object.assign(n.props.mesh, { text: 'FULL\nOF AIR', bevel: 0, depth: 0.12 }); n.props.material.albedo = '#e9e9ec'; applyLook(n, 'pool'); Object.assign(n.props.inflate, { box: true, stretch: 0.2, wrinkles: 0.5 }); }), '', 0, 0, 'square', c],
    [T('inflate.add_balloon'), add('Balloon', 'SphereMesh', { radius: 0.35, height: 0.8 }, 'latex', '#d8344a', [0, 0.8, 0]), '', 0, 0, 'circle', c],
    [T('inflate.add_ring'), add('SwimRing', 'TorusMesh', { inner_radius: 0.42, outer_radius: 0.8 }, 'pool', '#ff9a3c', [0, 0.25, 0]), '', 0, 0, 'donut', c],
    [T('inflate.add_cushion'), add('Cushion', 'BoxMesh', { size: [1, 0.12, 1] }, 'fabric', '#6f8fd8', [0, 0.3, 0]), '', 0, 0, 'square', c],
  ];
}
