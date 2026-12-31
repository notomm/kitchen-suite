// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Scatter3D's interface: the Add menu's ready-made mixes, the library window, the Inspector section and the brush that
// paints where things grow. The placing itself is in scatter.js.
import * as THREE from 'three';
import { $, $$, h, esc, icon, toast, openDialog, section, menu } from './ui.js';
import { bus, S } from './state.js';
import { P, node, nodes, addNode, checkpoint, markDirty } from './doc.js';
import { SCATTER_PRESETS, SCATTER_FIELDS, SCATTER_WHERE, defaultScatterProps, scatterLibrary, scatterView, sourceName, LIB_BY_ID, MAX_COPIES } from './scatter.js';
import { select, setBrush, brushOn, surfaceAt, touchScatter, shownBounds, vpContainer } from './viewport.js';

const GREEN = '#7cc36a'; const isSurface = (n) => n && (n.type === 'MeshInstance3D' || n.type === 'Instance');
const KIND_ICON = { grass: 'sprout', flower: 'flower-2', plant: 'leaf', bush: 'shrub', tree: 'trees', rock: 'mountain', wood: 'axe', own: 'package' };
const KINDS = [['', 'All'], ['grass', 'Grass'], ['flower', 'Flowers'], ['plant', 'Plants'], ['bush', 'Bushes'], ['tree', 'Trees'], ['rock', 'Rocks'], ['wood', 'Wood']];
/** what to scatter on when nobody said: the selected meshes, or the widest one, or a new ground */
function targets(ids) {
  const sel = (ids || S.sel).filter((id) => isSurface(node(id))); if (sel.length) return sel;
  let best = null, area = 0; for (const n of Object.values(nodes())) { if (!isSurface(n) || n.visible === false) continue; const b = shownBounds(n.id); if (!b) continue; const s = b.getSize(new THREE.Vector3()), a = s.x * s.z; if (a > area) { area = a; best = n.id; } } if (best && area > 1) return [best];
  const g = addNode('MeshInstance3D', { name: 'Ground', opts: { mesh: 'PlaneMesh' }, pos: [0, 0, 0] }); g.props.mesh.size = [16, 16]; Object.assign(g.props.material, { albedo: '#6f7d4a', roughness: 1 }); return [g.id];
}
/** adds a ready-made mix (one Scatter3D per layer, in a folder) or an empty Scatter3D; returns the new Scatter3D ids */
export function addScatter(key = null, ids = null, { painted = false } = {}) {
  checkpoint(); const surfaces = targets(ids); const X = key && SCATTER_PRESETS[key]; const made = [];
  if (!X) made.push(addNode('Scatter3D', { name: 'Scatter', props: defaultScatterProps({ surfaces, fill: !painted }) }).id);
  else { const layers = X[2], parent = layers.length > 1 ? addNode('Node3D', { name: X[0] }).id : P.doc.scene.root; layers.forEach(({ name, items, ...o }, i) => made.push(addNode('Scatter3D', { parent, name: layers.length > 1 ? name : X[0], props: defaultScatterProps({ surfaces, fill: !painted, seed: 1 + i * 17, ...o, items: JSON.parse(JSON.stringify(items)) }) }).id)); }
  markDirty(); select(made); return made;
}
export function scatterMenu(ids = null) {
  const set = (s) => Object.entries(SCATTER_PRESETS).filter(([, x]) => x[1] === s).map(([k, x]) => [x[0], () => addScatter(k, ids), '', 0, 0, x[2].length > 1 ? 'trees' : KIND_ICON[LIB_BY_ID[x[2][0].items[0].src.slice(4)]?.kind] || 'sprout', GREEN]);
  return [{ head: 'Low-poly' }, ...set('low'), null, { head: 'High-poly' }, ...set('high'), null, ['Choose what to scatter…', () => pickItems((srcs) => { const [id] = addScatter(null, ids); node(id).props.items = srcs.map((src) => ({ src, weight: 1, scale: 1 })); suit(node(id).props); markDirty(); }), '', 0, 0, 'layout-grid', GREEN]];
}
/** sensible numbers for what was picked: trees far apart, grass thick */
function suit(p) {
  const L = p.items.map((x) => LIB_BY_ID[x.src.slice(4)]); if (!L.length || L.some((x) => !x)) { Object.assign(p, { density: 0.3, spacing: 0.8, wind: 0 }); return; } const big = Math.max(...L.map((x) => x.radius));
  if (L.some((x) => x.kind === 'tree')) Object.assign(p, { density: 0.08, spacing: Math.min(3.5, big), align: 0, tilt: 2, collision: true }); else if (L.every((x) => ['rock', 'wood'].includes(x.kind))) Object.assign(p, { density: 0.25, spacing: Math.min(1.5, big * 0.6), align: 0.8, tilt: 12, slope: 70, collision: true }); else if (L.every((x) => x.kind === 'grass')) Object.assign(p, { density: L[0].set === 'high' ? 8 : 6 }); else Object.assign(p, { density: 0.8, spacing: 0.2 });
}
const thumb = (src) => (src.startsWith('lib:') && LIB_BY_ID[src.slice(4)] ? `<img src="vendor/scatter/thumbs/${esc(src.slice(4))}.webp" alt="" draggable="false">` : `<span class="sc-own">${icon(src.startsWith('node:') ? 'box' : 'package')}</span>`);
/** the library window: everything that can be scattered, several at once */
export async function pickItems(done, { have = [] } = {}) {
  const lib = await scatterLibrary(); const st = { tab: pickItems.tab || 'low', kind: '', q: '', on: new Set() };
  const d = openDialog(`<h3>What to scatter</h3><div class="row sc-tabs"><button data-t="low" data-tip="Flat colours and few triangles, for stylised games and phones.">Low-poly</button><button data-t="high" data-tip="Photo-scanned rocks and wood, plants with leaf pictures, full trees.">High-poly</button><button data-t="own" data-tip="Models you imported and objects of this scene.">Your models</button><span class="grow"></span><input type="search" placeholder="Search" style="width:150px"></div>
    <div class="row sc-kinds">${KINDS.map(([k, l]) => `<button data-k="${k}">${l}</button>`).join('')}</div><div class="sc-grid" data-doc="scatter-library"></div>
    <div class="btns"><span class="grow muted sc-note"></span><button data-a="no">Cancel</button><button class="primary" data-a="ok" disabled>Add</button></div>`, { wide: true, onKey: (e) => { if (e.key === 'Escape') d.close(); } });
  const own = () => [...Object.values(P.doc.assets).filter((a) => !['image', 'hdri', 'font'].includes(a.kind)).flatMap((a) => (a.kind === 'wsk' && a.meta?.pieces?.length ? a.meta.pieces.map((pc) => ({ src: `asset:${a.id}|${pc.id}`, name: pc.name, sub: a.name })) : [{ src: 'asset:' + a.id, name: a.name.replace(/\.[^.]+$/, ''), sub: 'Imported model' }])), ...Object.values(nodes()).filter(isSurface).map((n) => ({ src: 'node:' + n.id, name: n.name, sub: 'In this scene (you can hide it)' }))];
  const draw = () => {
    pickItems.tab = st.tab; $$('[data-t]', d.card).forEach((b) => b.classList.toggle('on', b.dataset.t === st.tab)); $$('[data-k]', d.card).forEach((b) => b.classList.toggle('on', b.dataset.k === st.kind)); $('.sc-kinds', d.card).style.display = st.tab === 'own' ? 'none' : '';
    const L = (st.tab === 'own' ? own() : lib.filter((x) => x.set === st.tab && (!st.kind || x.kind === st.kind)).map((x) => ({ src: 'lib:' + x.id, name: x.name, sub: `${x.height < 1 ? Math.round(x.height * 100) + ' cm' : x.height.toFixed(1) + ' m'} · ${x.tris.toLocaleString('en')} triangles${x.variants > 1 ? ` · ${x.variants} kinds` : ''}` }))).filter((x) => x.name.toLowerCase().includes(st.q));
    const g = $('.sc-grid', d.card); g.innerHTML = L.length ? L.map((x) => `<button class="sc-card ${st.on.has(x.src) ? 'on' : ''}" data-src="${esc(x.src)}">${thumb(x.src)}<b>${esc(x.name)}</b><span class="muted">${esc(x.sub)}</span></button>`).join('') : `<div class="empty-note">${st.tab === 'own' ? 'Import a model (Ctrl+I) or add a mesh to the scene: it shows here, ready to scatter.' : 'Nothing found.'}</div>`;
    $('[data-a=ok]', d.card).disabled = !st.on.size; $('[data-a=ok]', d.card).textContent = st.on.size > 1 ? `Add ${st.on.size}` : 'Add'; $('.sc-note', d.card).textContent = st.tab === 'low' ? 'Kenney’s Nature Kit, CC0: free for any game.' : st.tab === 'high' ? 'Poly Haven (CC0) and Whisk’s trees: free for any game.' : '';
  };
  d.card.addEventListener('click', (e) => { const t = e.target.closest('[data-t]'), k = e.target.closest('[data-k]'), c = e.target.closest('.sc-card'); if (t) { st.tab = t.dataset.t; draw(); } else if (k) { st.kind = k.dataset.k; draw(); } else if (c) { const s = c.dataset.src; st.on.has(s) ? st.on.delete(s) : st.on.add(s); draw(); } });
  d.card.addEventListener('dblclick', (e) => { const c = e.target.closest('.sc-card'); if (!c) return; st.on.add(c.dataset.src); d.close(); done([...st.on].filter((s) => !have.includes(s))); });
  $('input', d.card).oninput = (e) => { st.q = e.target.value.toLowerCase().trim(); draw(); }; $('[data-a=no]', d.card).onclick = () => d.close(); $('[data-a=ok]', d.card).onclick = () => { d.close(); done([...st.on].filter((s) => !have.includes(s))); }; draw();
}

// ---------- the brush ----------
let brush = null; const BR = { radius: 1.5, erase: false };
export const painting = () => brush;
export function stopPainting() { if (!brush) return; const b = brush; brush = null; setBrush(null); window.removeEventListener('keydown', b.keys, true); b.ring.geometry.dispose(); b.bar.remove(); bus.emit('sel'); }
export function startPainting(ids, erase = false) {
  if (brush) stopPainting(); ids = ids.filter((id) => node(id)?.type === 'Scatter3D'); if (!ids.length) return; const surf = [...new Set(ids.flatMap((id) => node(id).props.surfaces))].filter((id) => node(id)); if (!surf.length) { toast('Choose a surface first (Inspector ▸ Surfaces).', 'warn'); return; }
  BR.erase = erase; const first = ids.map(node); if (!erase && first.every((n) => n.props.fill !== false && !n.props.strokes.length)) { checkpoint(); first.forEach((n) => { n.props.fill = false; }); markDirty(); }
  const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 64 }, (_, i) => new THREE.Vector3(Math.cos(i / 32 * Math.PI), 0, Math.sin(i / 32 * Math.PI)))), new THREE.LineBasicMaterial({ color: 0x7cff8a, depthTest: false, transparent: true })); ring.userData.helper = true; ring.renderOrder = 999; ring.visible = false;
  const bar = h(`<div class="sc-bar"><button data-b="paint">${icon('paintbrush')}Paint</button><button data-b="erase">${icon('eraser')}Erase</button><span>Size</span><input type="range" min="0.1" max="15" step="0.1"><b></b><span class="muted"><kbd>Shift</kbd> swaps · <kbd>[</kbd> <kbd>]</kbd> size</span><button data-b="done" class="primary">Done</button></div>`);
  const B = brush = { ids, ring, bar, last: null, on: false };
  const show = () => { $('[data-b=paint]', bar).classList.toggle('on', !BR.erase); $('[data-b=erase]', bar).classList.toggle('on', BR.erase); $('input', bar).value = BR.radius; $('b', bar).textContent = BR.radius.toFixed(1) + ' m'; ring.scale.setScalar(BR.radius); ring.material.color.set(BR.erase !== !!B.swap ? 0xff7a6a : 0x7cff8a); touchBrush(); };
  const touchBrush = () => bus.emit('scatter-brush'); const size = (k) => { BR.radius = Math.round(Math.min(50, Math.max(0.1, BR.radius * k)) * 100) / 100; show(); };
  const dab = (pt) => { const s = [pt.x, pt.y, pt.z].map((v) => Math.round(v * 100) / 100).concat(Math.round(BR.radius * 100) / 100, BR.erase !== !!B.swap ? 0 : 1); for (const id of ids) node(id)?.props.strokes.push(s); B.last = pt; touchScatter(); };
  const at = (e) => { const t = surfaceAt(e, surf); ring.visible = !!t; if (t) { ring.position.copy(t.point).addScaledVector(t.normal, 0.02); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t.normal); } touchScatterView(); return t; };
  const touchScatterView = () => bus.emit('vp-request');
  Object.assign(B, {
    down(e) { B.swap = e.shiftKey; show(); const t = at(e); if (!t) return; checkpoint(); B.on = true; dab(t.point); },
    move(e) { if (!B.on && B.swap !== e.shiftKey) { B.swap = e.shiftKey; show(); } const t = at(e); if (B.on && t && t.point.distanceTo(B.last) > BR.radius * 0.35) dab(t.point); },
    up() { if (!B.on) return; B.on = false; for (const id of ids) tidy(node(id)); markDirty(); },
    keys(e) { if (e.target.matches?.('input:not([type=range]), textarea, select')) return; if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); stopPainting(); } else if (e.key === '[' || e.key === '-') size(1 / 1.2); else if (e.key === ']' || e.key === '+') size(1.2); },
  });
  bar.onclick = (e) => { const b = e.target.closest('[data-b]')?.dataset.b; if (b === 'done') stopPainting(); else if (b) { BR.erase = b === 'erase'; show(); } }; $('input', bar).oninput = (e) => { BR.radius = +e.target.value; show(); };
  vpContainer().appendChild(bar); window.addEventListener('keydown', B.keys, true); setBrush(B); show(); bus.emit('sel');
}
/** strokes hidden under a later, larger one say nothing any more */
function tidy(n) { const s = n?.props.strokes; if (!s || s.length < 40) return; const out = []; for (let i = 0; i < s.length; i++) { let hid = false; for (let j = i + 1; j < s.length && !hid; j++) hid = Math.hypot(s[i][0] - s[j][0], s[i][1] - s[j][1], s[i][2] - s[j][2]) + s[i][3] <= s[j][3] + 1e-6; if (!hid) out.push(s[i]); } n.props.strokes = out; }
bus.on('sel', () => { if (brush && !brush.ids.every((id) => S.sel.includes(id))) stopPainting(); }); bus.on('doc', () => { if (brush && !brush.ids.every((id) => node(id))) stopPainting(); });

// ---------- Inspector ----------
export function scatterSections(ids, n, host, { fieldRow }) {
  const set = (fn, soft) => { checkpoint(); ids.forEach((id) => fn(node(id).props)); markDirty(soft); }; const p = n.props;
  // what
  const what = h('<div></div>'); p.items.forEach((it, i) => {
    const r = h(`<div class="sc-item">${thumb(it.src)}<span class="grow"><b>${esc(sourceName(it.src))}</b><span class="row"><label data-tip="How often it is chosen, compared with the others.">Share<input type="number" step="0.1" min="0" value="${it.weight ?? 1}" data-f="weight"></label><label data-tip="Its own size, on top of the Size below.">Size<input type="number" step="0.05" min="0.01" value="${it.scale ?? 1}" data-f="scale"></label></span></span><button class="icon" data-a="x" data-tip="Remove it from the mix.">${icon('x')}</button></div>`);
    $$('input', r).forEach((inp) => { inp.onkeydown = (e) => e.stopPropagation(); inp.onchange = () => { const v = Math.max(inp.dataset.f === 'scale' ? 0.01 : 0, +inp.value || 0); checkpoint(); n.props.items[i][inp.dataset.f] = v; markDirty(); }; }); $('[data-a=x]', r).onclick = () => { checkpoint(); n.props.items.splice(i, 1); markDirty(); }; what.appendChild(r); });
  if (!p.items.length) what.appendChild(h('<div class="muted">Nothing yet: add something to scatter.</div>'));
  const add = h(`<button class="wide" data-doc="scatter-library">${icon('plus')}Add plants, rocks, your models…</button>`); add.onclick = () => pickItems((srcs) => { if (srcs.length) set((q) => q.items.push(...srcs.map((src) => ({ src, weight: 1, scale: 1 })))); }, { have: p.items.map((x) => x.src) }); what.appendChild(add); host.appendChild(section(ids.length > 1 ? `What grows (${esc(n.name)})` : 'What grows', what, { doc: 'scatter' }));
  // where
  const where = h('<div></div>'); const surf = h('<div class="sc-surf"></div>'); for (const id of p.surfaces) { const s = node(id); const c = h(`<span class="chip">${icon('box')}${esc(s?.name || 'Missing')}<button class="icon" data-tip="Nothing grows on it any more.">${icon('x')}</button></span>`); $('button', c).onclick = () => set((q) => { q.surfaces = q.surfaces.filter((x) => x !== id); }); surf.appendChild(c); }
  const plus = h(`<button data-tip="Another floor, hill or roof to grow on.">${icon('plus')}Surface</button>`); plus.onclick = (e) => { const L = Object.values(nodes()).filter((x) => isSurface(x) && !p.surfaces.includes(x.id)); menu(e, L.length ? L.map((x) => [x.name, () => set((q) => { if (!q.surfaces.includes(x.id)) q.surfaces.push(x.id); }), '', 0, 0, 'box']) : [['No other meshes in the scene', () => {}, '', 1]]); }; surf.appendChild(plus);
  where.appendChild(h('<div class="muted" style="margin-bottom:3px">Surfaces</div>')); where.appendChild(surf);
  const seg = h(`<div class="seg sc-seg"><button data-v="1" class="${p.fill !== false ? 'on' : ''}" data-tip="The whole surface. Erase with the brush to keep paths free.">Everywhere</button><button data-v="0" class="${p.fill === false ? 'on' : ''}" data-tip="Only where you paint.">Where I paint</button></div>`); $$('button', seg).forEach((b) => { b.onclick = () => set((q) => { q.fill = b.dataset.v === '1'; }); }); where.appendChild(seg);
  const br = h(`<div class="row sc-brush"><button data-b="paint" class="${brushOn() && painting() ? 'on' : ''}" data-tip="Paint in the viewport where things grow. The right and middle buttons still move the view.">${icon('paintbrush')}Paint</button><button data-b="erase" data-tip="Take them away under the brush: paths, clearings, the space of a house.">${icon('eraser')}Erase</button><button data-b="clear" ${p.strokes.length ? '' : 'disabled'} data-tip="Forgets everything painted and erased.">${icon('rotate-ccw')}Clear</button></div>`);
  $('[data-b=paint]', br).onclick = () => (painting() ? stopPainting() : startPainting(ids)); $('[data-b=erase]', br).onclick = () => startPainting(ids, true); $('[data-b=clear]', br).onclick = () => set((q) => { q.strokes = []; }); where.appendChild(br);
  for (const f of SCATTER_WHERE) { const r = fieldRow(ids, f); if (r) where.appendChild(r); } host.appendChild(section('Where', where, { doc: 'scatter-where' }));
  // how
  const how = h('<div></div>'); for (const f of SCATTER_FIELDS) { const r = fieldRow(ids, f); if (r) how.appendChild(r); } const cl = fieldRow(ids, { k: 'collision', label: 'Solid in the game', type: 'bool', tip: 'Godot: trees get a trunk to bump into and rocks their shape, so the player cannot walk through them.' }); if (cl) how.appendChild(cl);
  const info = h('<div class="muted sc-info"></div>'); const count = () => { const L = ids.map((id) => scatterView(id)).filter(Boolean), t = L.reduce((s, v) => s + v.total, 0), q = L.reduce((s, v) => s + (v.tris || 0), 0); info.textContent = `${t.toLocaleString('en')} placed, ${Math.round(q).toLocaleString('en')} triangles.${L.some((v) => v.full) ? ` That is the most one Scatter3D holds (${MAX_COPIES.toLocaleString('en')}): lower the density or split the surface.` : ''}`; }; count();
  const off = bus.on('scatter', () => { if (!info.isConnected) { off?.(); return; } count(); }); how.appendChild(info); host.appendChild(section('How', how, { doc: 'scatter-how' }));
}
