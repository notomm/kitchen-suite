// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Using 3D text and booleans (text3d.js): the text settings and the Boolean section of the Inspector, typing straight in the
// viewport, and the two one-click jobs: carve a text into a surface, fill a carving with liquid.
import * as THREE from 'three';
import { $, h, esc, icon, toast } from './ui.js';
import { S, bus } from './state.js';
import { bridge } from './bridge.js';
import { P, node, nodes, addNode, checkpoint, markDirty } from './doc.js';
import { select, contentOf, viewportApi, vpContainer, setTypingHelper, rayAt, settleShapes, touchLiquid } from './viewport.js';
import { TEXT_FONTS, BOOL_OPS, isText, isCutter, textLayout, shapesReady, addFont, fontError, boolState } from './text3d.js';

// ---------- typing in the viewport ----------
let T = null;   // { id, ta, group, blink, fresh }
export const typing = () => T?.id || null;
export async function typeText(id, { fresh = false } = {}) {
  endTyping(); const n = node(id); if (!isText(n)) return; await shapesReady(); if (!isText(node(id))) return; select([id]); checkpoint();
  const ta = document.createElement('textarea'); ta.value = n.props.mesh.text; ta.spellcheck = false; ta.setAttribute('aria-label', 'Text'); ta.className = 'type3d'; Object.assign(ta.style, { position: 'absolute', left: '50%', bottom: '8px', width: '2px', height: '18px', opacity: '0', border: '0', padding: '0', resize: 'none', pointerEvents: 'none', whiteSpace: 'pre', overflow: 'hidden' });
  vpContainer().appendChild(ta); const group = new THREE.Group(); group.userData.helper = true; T = { id, ta, group, fresh, on: true }; setTypingHelper(group);
  const changed = () => { const x = node(id); if (!x) return endTyping(); if (x.props.mesh.text !== ta.value) { x.props.mesh.text = ta.value; markDirty('doc-soft'); } T.on = true; caret(); };
  ta.addEventListener('input', changed);
  ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); endTyping(); } });
  for (const k of ['keyup', 'select', 'selectionchange']) ta.addEventListener(k, (e) => { e.stopPropagation(); T && (T.on = true); caret(); });
  ta.addEventListener('blur', () => setTimeout(() => { if (T?.ta === ta && document.activeElement !== ta) endTyping(); }, 0));
  T.blink = setInterval(() => { if (T) { T.on = !T.on; caret(); } }, 530);
  ta.focus({ preventScroll: true }); if (fresh) ta.select(); else ta.setSelectionRange(ta.value.length, ta.value.length); caret();
  toast('<b>Typing</b>: the text changes as you write. <kbd>Enter</kbd> new line, <kbd>Esc</kbd> or a click elsewhere when done.');
}
export function endTyping() {
  if (!T) return; const t = T; T = null; clearInterval(t.blink); setTypingHelper(null); t.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); t.ta.remove();
  const n = node(t.id); if (n && !n.props.mesh.text.trim()) { n.props.mesh.text = 'Text'; } markDirty(); viewportApi.request();
}
// the caret and the selection, drawn on the front of the letters
function caret() {
  if (!T) return; const n = node(T.id), c = n && contentOf(T.id); const L = c && textLayout(n.props.mesh); const g = T.group; for (const o of [...g.children]) { g.remove(o); o.geometry.dispose(); o.material.dispose(); } if (!L) return;
  c.updateWorldMatrix(true, false); g.matrixAutoUpdate = false; g.matrix.copy(c.matrixWorld); g.matrixWorldNeedsUpdate = true; const z = n.props.mesh.depth / 2 + L.cap * 0.02, col = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--acc').trim() || '#b45ac0');
  const quad = (x0, y0, x1, y1, op) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(1e-4, x1 - x0), y1 - y0), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); m.renderOrder = 1000; m.userData.helper = true; m.raycast = () => {}; g.add(m); };
  const a = T.ta.selectionStart, b = T.ta.selectionEnd, lo = -L.cap * 0.25, hi = L.cap * 1.15; const C = L.carets;
  if (a !== b) for (let i = a; i < b; i++) { if (!C[i] || !C[i + 1]) continue; if (C[i][2] === C[i + 1][2]) quad(C[i][0], C[i][1] + lo, C[i + 1][0], C[i][1] + hi, 0.35); }
  else if (T.on && C[a]) quad(C[a][0] - L.cap * 0.025, C[a][1] + lo, C[a][0] + L.cap * 0.025, C[a][1] + hi, 1);
  viewportApi.request();
}
/** a click in the viewport while typing: on the text it moves the caret (true), elsewhere it ends the typing */
export function typingClick(e) {
  if (!T) return false; const n = node(T.id), c = contentOf(T.id), L = n && textLayout(n.props.mesh); if (!L) return false; const r = rayAt(e).clone().applyMatrix4(new THREE.Matrix4().copy(c.matrixWorld).invert());
  const t = (n.props.mesh.depth / 2 - r.origin.z) / r.direction.z; const x = r.origin.x + r.direction.x * t, y = r.origin.y + r.direction.y * t; const pad = L.cap * 0.6; if (!(t > 0) || Math.abs(x) > L.width / 2 + pad || Math.abs(y) > L.height / 2 + pad) { endTyping(); return false; }
  let best = 0, d = Infinity; L.carets.forEach(([cx, cy], i) => { const q = Math.abs(cy + L.cap / 2 - y) * 50 + Math.abs(cx - x); if (q < d) { d = q; best = i; } }); T.ta.setSelectionRange(best, best); T.on = true; caret(); e.preventDefault(); return true;
}
export async function addText(parent, setup = null) {
  checkpoint(); const n = addNode('MeshInstance3D', { name: 'Text', parent: parent || P.doc.scene.root, pos: [0, 0.35, 0], opts: { mesh: 'TextMesh' } }); const x = node(n.id || n); x.props.material.roughness = 0.4; setup?.(x); markDirty(); await typeText(x.id, { fresh: true });
}

// ---------- booleans ----------
const canCut = (n) => n && (n.type === 'MeshInstance3D' || n.type === 'Instance');
/** `ids` shape the mesh `target` */
export function addBooleans(target, ids, op = 'subtract') {
  const n = node(target); if (n?.type !== 'MeshInstance3D') { toast('The shape that is changed must be a mesh made in Diffuser (a box, a text…). An imported model can be the one that cuts.', 'warn'); return false; }
  const list = ids.filter((id) => id !== target && canCut(node(id)) && !node(id).props.booleans?.some((b) => b.id === target)); if (!list.length) return false;
  checkpoint(); n.props.booleans = [...(n.props.booleans || []).filter((b) => !list.includes(b.id) && node(b.id)), ...list.map((id) => ({ id, op, hide: true }))]; markDirty(); select([target]); return true;
}
/** Ctrl+click several, the one to change last (as in Blender) */
export function booleanSelection(op) { const ids = S.sel.filter((id) => canCut(node(id))); if (ids.length < 2) { toast('Select two or more shapes: first the ones that cut, last (Ctrl+click) the one to change.'); return; } const t = ids[ids.length - 1]; if (addBooleans(t, ids.slice(0, -1), op)) toast(`Done on "${esc(node(t).name)}". Move or edit the outlined shape and it follows; the Boolean section of the Inspector has the list.`); }
const worldBoxOf = (id, base = false) => { const b = new THREE.Box3(); contentOf(id)?.traverse((o) => { if (!o.isMesh || o.userData.pick || o.userData.glyph) return; o.updateWorldMatrix(true, false); const g = (base && o.userData.base) || o.geometry; b.union(new THREE.Box3().setFromBufferAttribute(g.attributes.position).applyMatrix4(o.matrixWorld)); }); return b; };
/** a text lying on the top of the mesh, cut into it */
export async function carveText(target) {
  const n = node(target); await shapesReady(); const mesh = contentOf(target)?.children.find((o) => o.isMesh); if (!mesh) return; const g = mesh.userData.base || mesh.geometry; g.computeBoundingBox(); const b = g.boundingBox, s = b.getSize(new THREE.Vector3());
  if (s.y < 1e-3) { toast('A plane has no thickness to carve into: use a Box (Mesh ▸ Box) and make it flat.', 'warn'); return; }
  checkpoint(); const t = node(addNode('MeshInstance3D', { name: 'Carving', parent: target, opts: { mesh: 'TextMesh' } }).id); const m = t.props.mesh; m.text = 'Text'; const depth = Math.max(0.01, Math.min(s.y * 0.5, 0.12 * Math.min(s.x, s.z))); const over = Math.max(0.01, depth * 0.1);
  await settleShapes(); const L = textLayout({ ...m, size: 1 }); m.size = +(L ? Math.min(s.x * 0.8 / L.width, s.z * 0.55 / L.height) : 0.3).toFixed(3); m.depth = +(depth + over).toFixed(4); m.bevel = 0;
  t.pos = [(b.min.x + b.max.x) / 2, b.max.y + over - m.depth / 2, (b.min.z + b.max.z) / 2].map((v) => +v.toFixed(4)); t.rot = [-90, 0, 0];
  n.props.booleans = [...(n.props.booleans || []), { id: t.id, op: 'subtract', hide: true }]; markDirty(); await typeText(t.id, { fresh: true });
}
/** liquid in what was cut out of the mesh: a block of it in every cavity, and a box just big enough to simulate it finely */
export async function fillCavity(target) {
  const n = node(target); await settleShapes(); const cuts = (n.props.booleans || []).filter((b) => b.op === 'subtract' && node(b.id)); const solid = worldBoxOf(target, true); const all = new THREE.Box3(); let fine = Infinity; const boxes = [];
  for (const c of cuts) { const b = worldBoxOf(c.id).intersect(solid); if (b.isEmpty()) continue; boxes.push(b); all.union(b); const s = b.getSize(new THREE.Vector3()); const x = node(c.id); fine = Math.min(fine, isText(x) ? x.props.mesh.size * 0.15 * new THREE.Vector3().setFromMatrixScale(contentOf(c.id).matrixWorld).x : Math.min(s.x, s.y, s.z) / 3); }
  if (!boxes.length) { toast('Nothing to fill yet: cut something out of this mesh first (Boolean ▸ Cut out).', 'warn'); return; }
  const s = all.getSize(new THREE.Vector3()), deep = s.y, m = Math.max(0.04, Math.min(0.1, Math.max(s.x, s.z) * 0.05)); const lo = all.min.clone().sub(new THREE.Vector3(m, m, m)), hi = all.max.clone().add(new THREE.Vector3(m, Math.max(m, deep * 0.6), m)); const size = hi.clone().sub(lo), mid = lo.clone().add(hi).multiplyScalar(0.5), long = Math.max(size.x, size.y, size.z);
  checkpoint(); const root = P.doc.scene.root; const d = node(addNode('FluidDomain3D', { name: n.name + 'Liquid', parent: root, pos: mid.toArray().map((v) => +v.toFixed(4)) }).id);
  const res = Math.round(Math.max(48, Math.min(96, long / fine * 4))); Object.assign(d.props, { auto_size: false, caustics: 0, size: size.toArray().map((v) => +v.toFixed(4)), resolution: res, bake_resolution: Math.min(200, Math.round(res * 1.7)) });
  for (const b of boxes) { const z = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()); const hh = z.y * 0.9; const f = node(addNode('FluidInflow3D', { name: n.name + 'Fill', parent: root, pos: [c.x, b.min.y + hh / 2, c.z].map((v) => +v.toFixed(4)), opts: { inflow: { mode: 'fill', shape: 'box', size: [z.x, hh, z.z].map((v) => +v.toFixed(4)), speed: 0 } } }).id); f.props.start = 0; }
  markDirty(); touchLiquid(); select([d.id]); toast('The cavity is filled with liquid. Its look (water, honey, lava…), detail and bake are in the Inspector.');
}

// ---------- the Inspector ----------
async function loadFont(ids) {
  const [f] = await bridge.openFiles({ title: 'Choose a font', multiple: false, filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff'] }] }); if (!f) return;
  try { const k = await addFont(f.name, f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data)); checkpoint(); ids.forEach((id) => { node(id).props.mesh.font = k; }); markDirty(); } catch (e) { toast(`"${esc(f.name)}": ${esc(e.message)}`, 'warn'); }
}
async function installedFonts(ids) {
  let list = []; try { list = await window.queryLocalFonts(); } catch (e) { toast('The list of installed fonts is not available here: ' + esc(e.message) + '. Use "Font file…" instead.', 'warn'); return; } if (!list.length) { toast('No installed fonts were found. Use "Font file…" instead.', 'warn'); return; }
  const { openDialog } = await import('./ui.js'); const d = openDialog(`<h3>Installed fonts</h3><p class="expl">The font you choose is copied into the project, so the text looks the same on any computer. Check its license before you share the project file.</p><input class="grow" placeholder="Search ${list.length} fonts…" style="width:100%;margin-bottom:8px"><div class="font-list" style="max-height:46vh;overflow:auto"></div><div class="btns"><button data-a="close">Cancel</button></div>`);
  const box = $('.font-list', d.card), q = $('input', d.card); const draw = () => { const s = q.value.trim().toLowerCase(); const l = list.filter((f) => !s || f.fullName.toLowerCase().includes(s)).slice(0, 200); box.innerHTML = l.map((f) => `<div class="tnode" data-i="${list.indexOf(f)}" style="cursor:pointer;height:auto;padding:5px 8px;font:16px '${f.family.replace(/['"\\<>&]/g, '')}'">${esc(f.fullName)}</div>`).join('') || '<div class="muted">Nothing found.</div>'; };
  q.oninput = draw; draw(); q.focus(); $('[data-a=close]', d.card).onclick = () => d.close();
  box.onclick = async (e) => { const r = e.target.closest('[data-i]'); if (!r) return; const f = list[+r.dataset.i]; d.close(); try { const k = await addFont(f.postscriptName + '.ttf', new Uint8Array(await (await f.blob()).arrayBuffer())); checkpoint(); ids.forEach((id) => { node(id).props.mesh.font = k; }); markDirty(); } catch (x) { toast(`"${esc(f.fullName)}": ${esc(x.message)}`, 'warn'); } };
}
export function textRows(ids, host, plainNum) {
  const n = node(ids[ids.length - 1]), m = n.props.mesh; const set = (k) => (x, v) => { x.props.mesh[k] = v; };
  const ta = h(`<div class="prop" style="grid-template-columns:1fr"><textarea rows="2" spellcheck="false" data-tip="The words. Double-click the text in the viewport to type there instead." style="width:100%;resize:vertical"></textarea></div>`); const inp = $('textarea', ta); inp.value = m.text; let open = false;
  inp.onfocus = () => { open = false; }; inp.oninput = () => { if (!open) { checkpoint(); open = true; } ids.forEach((id) => { node(id).props.mesh.text = inp.value; }); markDirty('doc-soft'); }; inp.onchange = () => markDirty(); inp.onkeydown = (e) => e.stopPropagation();
  const own = Object.values(P.doc.assets).filter((a) => a.kind === 'font'); const f = h(`<div class="prop"><label data-tip="Fonts that come with Diffuser, or your own.">Font</label><select>${TEXT_FONTS.map(([k, l]) => `<option value="${k}" ${k === m.font ? 'selected' : ''}>${l}</option>`).join('')}${own.map((a) => `<option value="asset:${a.id}" ${m.font === 'asset:' + a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select><span></span></div>`);
  $('select', f).onchange = (e) => { checkpoint(); ids.forEach((id) => { node(id).props.mesh.font = e.target.value; }); markDirty(); };
  const btn = h(`<div class="row" style="gap:6px;margin:2px 0 6px"><button class="grow" data-a="type">${icon('type')}Type in the viewport</button></div>`), more = h('<div class="row" style="gap:6px;margin:2px 0 6px"><button class="grow" data-a="inst" data-tip="Choose a font installed on this computer. It is copied into the project.">Installed fonts…</button><button class="grow" data-a="file" data-tip="A .ttf, .otf or .woff file.">Font file…</button></div>');
  $('[data-a=type]', btn).onclick = () => typeText(n.id); $('[data-a=file]', more).onclick = () => loadFont(ids); $('[data-a=inst]', more).onclick = () => installedFonts(ids);
  host.append(ta, btn, f, more); if (fontError(m.font)) host.append(h(`<div class="muted">This font can't be used (${esc(fontError(m.font))}): shown in Inter.</div>`));
  const al = h(`<div class="prop"><label>Align</label><select>${[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']].map(([k, l]) => `<option value="${k}" ${k === m.align ? 'selected' : ''}>${l}</option>`).join('')}</select><span></span></div>`); $('select', al).onchange = (e) => { checkpoint(); ids.forEach((id) => { node(id).props.mesh.align = e.target.value; }); markDirty(); };
  const N = (k, l, o) => plainNum(ids, l, (x) => x.props.mesh[k], set(k), o);
  host.append(N('size', 'Size', { step: 0.02, min: 0.01, tip: 'Height of the letters\' line, in metres.' }), N('depth', 'Extrude', { step: 0.01, min: 0.001, tip: 'Thickness, in metres. In the viewport: drag the square on the front of the text.' }), N('bevel', 'Bevel', { step: 0.002, min: 0, max: 0.5, tip: 'Rounds the edges. Limited by the size and the thickness.' }), al,
    N('letter_spacing', 'Letter spacing', { step: 0.01, min: -0.5, max: 3 }), N('line_spacing', 'Line spacing', { step: 0.05, min: 0.3, max: 5 }), N('curve', 'Curve detail', { step: 1, min: 1, max: 24, decimals: 0, tip: 'Segments of every curve. Pixel fonts need only 1.' }));
}
export function booleanBody(ids) {
  const n = node(ids[ids.length - 1]); const b = h('<div></div>'); const list = (n.props.booleans || []).filter((x) => node(x.id)); const st = boolState(n.id);
  const users = Object.values(nodes()).filter((x) => x.props?.booleans?.some((q) => q.id === n.id)); if (users.length) b.append(h(`<div class="muted" style="margin-bottom:6px">Shapes ${users.map((x) => `"${esc(x.name)}"`).join(', ')}${isCutter(n) ? ': only its outline shows, and it is not rendered or exported' : ''}.</div>`));
  if (ids.length > 1) { const r = h(`<div class="row" style="gap:6px">${BOOL_OPS.map(([k, l]) => `<button class="grow" data-op="${k}">${l}</button>`).join('')}</div>`); r.onclick = (e) => { const o = e.target.closest('[data-op]'); if (o) booleanSelection(o.dataset.op); }; b.append(h(`<div class="muted" style="margin-bottom:6px">The other selected shapes change "${esc(n.name)}" (the last one selected).</div>`), r); return b; }
  for (const x of list) {
    const r = h(`<div class="prop" style="grid-template-columns:minmax(0,1fr) auto auto auto"><label data-act="go" style="cursor:pointer;overflow:hidden;text-overflow:ellipsis" data-tip="Click to select it.">${esc(node(x.id).name)}</label><select>${BOOL_OPS.map(([k, l]) => `<option value="${k}" ${k === x.op ? 'selected' : ''}>${l}</option>`).join('')}</select><button class="icon" data-act="eye" data-tip="${x.hide !== false ? 'Hidden: only its outline shows. Click to show it as an object too.' : 'Shown as an object too. Click to hide it.'}">${icon(x.hide !== false ? 'eye-off' : 'eye')}</button><button class="icon" data-act="del" data-tip="Remove from the list (the object stays).">${icon('x')}</button></div>`);
    $('select', r).onchange = (e) => { checkpoint(); x.op = e.target.value; markDirty(); }; $('[data-act=go]', r).onclick = () => select([x.id]); $('[data-act=eye]', r).onclick = () => { checkpoint(); x.hide = x.hide === false; markDirty(); }; $('[data-act=del]', r).onclick = () => { checkpoint(); n.props.booleans = n.props.booleans.filter((q) => q !== x); markDirty(); }; b.append(r);
  }
  if (st?.error) b.append(h(`<div class="muted" style="color:var(--warn,#e5c07b)">${esc(st.error)}</div>`)); else if (list.length && st?.tris) b.append(h(`<div class="muted">${st.tris.toLocaleString()} triangles</div>`));
 
  const cand = Object.values(nodes()).filter((x) => canCut(x) && x.id !== n.id && !list.some((q) => q.id === x.id) && !x.props.booleans?.some((q) => q.id === n.id) && !x.props.cloth?.enabled);
  const add = h(`<div class="prop"><label data-tip="Another object cuts this mesh, joins it, or keeps only what they share. It stays editable: move it and the result follows.">Shape with</label><select><option value="">Choose an object…</option>${cand.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select><span></span></div>`); $('select', add).onchange = (e) => { if (e.target.value) addBooleans(n.id, [e.target.value]); }; b.append(add);
  const act = h(`<div class="row" style="gap:6px;margin-top:4px"><button class="grow" data-a="carve" data-tip="Adds a text on top of this mesh, cut into it, ready to type.">${icon('type')}Carve text</button>${list.some((x) => x.op === 'subtract') ? `<button class="grow" data-a="fill" data-tip="Adds a liquid that fills what was cut out.">${icon('droplets')}Fill with liquid</button>` : ''}</div>`);
  $('[data-a=carve]', act).onclick = () => carveText(n.id); const fl = $('[data-a=fill]', act); if (fl) fl.onclick = () => fillCavity(n.id); if (!isText(n)) b.append(act); return b;
}
bus.on('sel', () => { if (T && !S.sel.includes(T.id)) endTyping(); });
