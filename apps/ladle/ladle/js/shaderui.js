// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Shaders workspace: the node graph under the canvas, and the Shader part of the Inspector.
import { $, $$, esc, ask, choose, toast, menu, menuAt } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, selected, checkpoint, changed, uniqueName, setValue } from './core/doc.js';
import { newId } from './core/anim.js';
import { openGallery } from './gallery.js';
import { judge } from './core/gd2hlsl.js';
import { openLibrary } from './shaderlib.js';
import { check } from './gl.js';
import { credit, textures, texOf } from './core/gdshader.js';
import { LIB, LIBRARY, fromPreset, gnode, linkTo, exposed, connect, canLink, tidy, nextId, loops } from './core/shader.js';
import { shaderOf, setShader, prune, usersOf, hasClock } from './core/fx.js';
import { CLOCK } from './render.js';
import { available, problems } from './gl.js';
import { hexOf, rgbOf } from './panels.js';
import { redraw } from './canvas.js';
import { T } from './text.js';
const COL = { output: '#9474d6', input: '#56a3c1', position: '#5ebf56', effect: '#b257bc', colour: '#bfa226', number: '#bc6f57' }, TYPE = { p: '#c38cff', c: '#e8c44a', f: '#a0a0a0', v: '#7fd37a' }, CATS = ['input', 'position', 'effect', 'colour', 'number'];
const V = { x: 30, y: 20, z: 1 }; let el, cur = null, sel = null, drag = null, shown = false;
export const shader = () => P.doc.shaders.find((s) => s.id === cur) || null;
export const typeName = (t) => T('sh.n.' + t), fieldName = (k) => T('sh.f.' + k), layerNow = () => selected().at(-1) || null;
const change = (f) => { checkpoint(); f(); prune(); changed(); };
const frame = () => requestAnimationFrame(fit);

// ---------------------------------------------------------------- shaders of the project
export const library = (tab = null) => openLibrary({ tab, use: (k) => create(k), useCode: createCode });
/** a shader that is Godot code (from godotshaders.com or pasted) */
export function createCode({ code, name, source = null }) { const sh = { id: newId('s'), name: uniqueName(name, new Set(P.doc.shaders.map((s) => s.name))), code, nodes: [], links: [], ...(source ? { source } : {}) }; change(() => { P.doc.shaders.push(sh); for (const n of selected()) setShader(n, sh.id); cur = sh.id; }); warn(); return sh; }
export const presetMenu = (then) => Object.values(LIBRARY).flat().map((k) => [T('sh.p.' + k), () => create(k, then), '', false, false, 'sparkles']);
export function create(key, then = null) { const sh = fromPreset(key, uniqueName(T('sh.p.' + key), new Set(P.doc.shaders.map((s) => s.name))), newId('s'), (t, k) => fieldName(k)); change(() => { P.doc.shaders.push(sh); for (const n of selected()) setShader(n, sh.id); cur = sh.id; then?.(sh); }); frame(); warn(); return sh; }
function warn() { if (!available()) toast(T('sh.no_gl'), 'warn'); }
async function rename(sh) { const r = await ask(T('dlg.rename'), [{ label: T('f.name'), value: sh.name }]); if (r?.[0].trim()) change(() => { sh.name = r[0].trim(); }); }
function duplicate(sh) { const c = { ...structuredClone(sh), id: newId('s'), name: uniqueName(sh.name, new Set(P.doc.shaders.map((s) => s.name))) }; change(() => { P.doc.shaders.push(c); const n = layerNow(); if (n?.fx?.shader === sh.id) n.fx.shader = c.id; cur = c.id; }); }
async function remove(sh) { const u = usersOf(sh).length; if (await choose(T('sh.delete_q', { name: sh.name }), u ? esc(T('sh.delete_used', { n: u })) : '', [['x', T('b.cancel')], ['y', T('b.delete'), true]]) !== 'y') return; change(() => { P.doc.shaders.splice(P.doc.shaders.indexOf(sh), 1); }); }

// ---------------------------------------------------------------- the graph
const SVG = 'http://www.w3.org/2000/svg';
function bar() {
  const sh = shader(), n = layerNow(), tb = $('.gbar', el), used = sh && n?.fx?.shader === sh.id; tb.innerHTML = `<select data-sh title="${esc(T('sh.which'))}">${sh ? '' : `<option value="">${esc(T('sh.none'))}</option>`}${P.doc.shaders.map((s) => `<option value="${s.id}" ${s === sh ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select><button data-new>${ic('plus', 14)} ${esc(T('sh.new'))} ▾</button>${sh ? `<button data-more>${ic('pencil', 14)} ${esc(T('sh.shader'))} ▾</button>${sh.code ? '' : `<button data-add>${ic('plus', 14)} ${esc(T('sh.add_node'))} ▾</button>`}<button class="icb" ${sh.code ? 'hidden' : ''} data-tidy title="${esc(T('sh.tidy'))}">${ic('layout-grid', 14)}</button><button class="icb" ${sh.code ? 'hidden' : ''} data-fit title="${esc(T('m.fit'))}">${ic('maximize', 14)}</button>` : ''}<span class="grow"></span>${sh ? (used ? `<span class="muted">${esc(T('sh.on', { name: n.name }))}</span>` : `<button class="primary" data-use ${n ? '' : 'disabled'}>${esc(n ? T('sh.use', { name: n.name }) : T('sh.use_none'))}</button>`) : ''}`;
  const q = (s, f) => { const b = $(s, tb); if (b) b.onclick = (e) => f(e.currentTarget, e); }; $('[data-sh]', tb).onchange = (e) => { cur = e.target.value || null; sel = null; draw(); frame(); }; q('[data-new]', (b) => menuAt(b, [[T('lib.title') + '…', () => library('ready'), '', false, false, 'layout-grid'], [T('lib.web') + '…', () => library('web'), '', false, false, 'download'], [T('lib.code') + '…', () => library('code'), '', false, false, 'clipboard-paste'], null, [T('sh.empty'), () => create('empty'), '', false, false, 'plus']]));
  q('[data-more]', (b) => menuAt(b, [[T('m.rename'), () => rename(sh), '', false, false, 'pencil'], [T('m.duplicate'), () => duplicate(sh), '', false, false, 'copy'], [T('m.delete'), () => remove(sh), '', false, false, 'trash-2']])); q('[data-add]', (b) => menuAt(b, addMenu())); q('[data-tidy]', () => { change(() => tidy(sh)); fit(); }); q('[data-fit]', fit); q('[data-use]', () => change(() => selected().forEach((x) => setShader(x, sh.id))));
}
/** nodes grouped by kind; at = where it goes, wire = { id, out } to connect it to */
function addMenu(at = null, wire = null) {
  const sh = shader(), out = []; for (const c of CATS) { const L = Object.keys(LIB).filter((t) => LIB[t].cat === c && (!wire || Object.values(LIB[t].in).some((f) => canLink(wire.type, f.t)))); if (!L.length) continue; if (out.length) out.push(null); out.push(...L.map((t) => [T('sh.c.' + c) + ': ' + typeName(t), () => addNode(t, at, wire)])); } return sh ? out : [];
}
function addNode(type, at, wire) { const sh = shader(), r = $('.gview', el).getBoundingClientRect(), [x, y] = at || [(r.width / 2 - V.x) / V.z - 90, (r.height / 2 - V.y) / V.z - 40]; change(() => { const n = { id: nextId(sh), type, x: Math.round(x), y: Math.round(y), v: {}, ex: {} }; sh.nodes.push(n); if (wire) { const k = Object.keys(LIB[type].in).find((q) => canLink(wire.type, LIB[type].in[q].t)); if (k) connect(sh, wire.id, n.id, k); } sel = n.id; }); }
function fieldHtml(sh, n, k, f) {
  const l = linkTo(sh, n.id, k), v = n.v[k] ?? f.d, ex = k in (n.ex || {}), can = f.d !== undefined;
  return `<div class="gf" data-in="${k}"><i class="port in ${l ? 'full' : ''}" style="--pc:${TYPE[f.t]}" data-port="in" data-k="${k}"></i><span>${esc(fieldName(k))}</span>${!can || l ? '' : f.t === 'c' ? `<input type="color" data-v="${k}" value="${hexOf(v)}">` : `<input type="number" data-v="${k}" value="${+(+v).toFixed(4)}" step="${f.step}">`}${can && !l ? `<button class="exb ${ex ? 'on' : ''}" data-ex="${k}" title="${esc(T(ex ? 'sh.hide_field' : 'sh.show_field'))}">${ic('sliders-horizontal', 12)}</button>` : ''}</div>`;
}
/** what Unreal will make of Godot code */
export const unrealSays = (sh) => { const j = judge(sh); return j.ok ? T(j.notes.length ? 'lib.unreal_mostly' : 'lib.unreal_yes', { what: j.notes.map((k) => T(k + '.short')).join('; ') }) : T('lib.unreal_no', { why: T(j.key, j.vars) }); };
/** a shader that is code: the code instead of nodes */
function codeView(sh) {
  let d = $('.gcode', el); $('.gview', el).hidden = !!sh?.code; if (!sh?.code) { d?.remove(); return; } if (d?.dataset.id === sh.id && $('textarea', d) === document.activeElement) return; if (!d) { d = document.createElement('div'); d.className = 'gcode'; el.appendChild(d); } d.dataset.id = sh.id; const S = textures(sh.code);
  d.innerHTML = `${sh.source ? `<div class="hint">${esc(credit(sh.source))}</div>` : ''}${S.length ? `<div class="row">${S.map((n) => `<label class="muted">${esc(n)} <select data-tx="${esc(n)}">${['noise', 'white', 'black'].map((k) => `<option value="${k}" ${texOf(sh, n) === k ? 'selected' : ''}>${esc(T('lib.t.' + k))}</option>`).join('')}</select></label>`).join('')}</div>` : ''}<textarea spellcheck="false" data-doc="shader-library"></textarea><div class="hint" data-msg></div>`;
  const t = $('textarea', d), msg = () => { const e = check({ ...sh, code: t.value }); const q = $('[data-msg]', d); q.className = 'hint' + (e ? ' warn-t' : ''); q.textContent = e ? T('lib.error', { line: e.line || '?', why: e.text }) : T('lib.edit_tip') + ' ' + unrealSays({ ...sh, code: t.value }); return !e; }; t.value = sh.code; msg(); let soon = 0; t.oninput = () => { clearTimeout(soon); soon = setTimeout(msg, 250); }; t.onchange = () => { if (t.value !== sh.code) { msg(); problems.delete(sh.name); change(() => { sh.code = t.value; delete sh.stack; }); } }; $$('[data-tx]', d).forEach((i) => { i.onchange = () => change(() => { (sh.tex ||= {})[i.dataset.tx] = i.value; }); });
}
export function draw() {
  if (!shown) return; const sh = shader(); bar(); codeView(sh); if (sh?.code) return; const w = $('.gworld', el), em = $('.gempty', el); em.hidden = !!sh; if (!sh) { w.innerHTML = ''; $('svg.gwires', el).innerHTML = ''; em.textContent = T(P.doc.shaders.length ? 'sh.pick' : 'sh.start'); return; }
  w.innerHTML = sh.nodes.map((n) => { const L = LIB[n.type]; return `<div class="gn ${sel === n.id ? 'sel' : ''}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px;--nc:${COL[L.cat]}"><div class="gh"><span class="grow">${esc(typeName(n.type))}</span>${L.out ? `<i class="port out" style="--pc:${TYPE[L.out]}" data-port="out"></i>` : ''}</div>${Object.entries(L.pick || {}).map(([k, o]) => `<div class="gf"><span></span><select data-pick="${k}">${o.map((x) => `<option value="${x}" ${(n.v[k] || o[0]) === x ? 'selected' : ''}>${esc(T('sh.o.' + x))}</option>`).join('')}</select></div>`).join('')}${Object.entries(L.in).map(([k, f]) => fieldHtml(sh, n, k, f)).join('')}</div>`; }).join(''); place();
  $$('[data-v]', w).forEach((i) => { const n = gnode(sh, i.closest('.gn').dataset.id), k = i.dataset.v, pk = n.id + '.' + k, put = (v) => { n.v[k] = v; const l = layerNow(); if (l?.fx?.shader === sh.id && l.fx.v) delete l.fx.v[pk]; }; if (i.type === 'color') { i.oninput = () => { checkpoint('shc' + pk); put(rgbOf(i.value)); P.dirty = true; redraw(); }; i.onchange = () => changed(); } else i.onchange = () => { const v = +i.value; if (Number.isFinite(v)) change(() => put(v)); else draw(); }; });
  $$('[data-pick]', w).forEach((i) => { i.onchange = () => change(() => { gnode(sh, i.closest('.gn').dataset.id).v[i.dataset.pick] = i.value; }); });
  $$('[data-ex]', w).forEach((b) => { b.onclick = async () => { const n = gnode(sh, b.closest('.gn').dataset.id), k = b.dataset.ex; n.ex ||= {}; if (k in n.ex) return change(() => { delete n.ex[k]; }); const taken = new Set(exposed(sh).map((e) => e.label)), r = await ask(T('sh.show_field'), [{ label: T('f.name'), value: uniqueName(fieldName(k), taken) }]); if (r?.[0].trim()) change(() => { n.ex[k] = r[0].trim(); }); }; });
}
function place() { $('.gworld', el).style.transform = `translate(${V.x}px, ${V.y}px) scale(${V.z})`; const g = $('.gview', el); g.style.backgroundPosition = `${V.x}px ${V.y}px`; g.style.backgroundSize = `${24 * V.z}px ${24 * V.z}px`; wires(); }
const at = (e) => { const r = $('.gview', el).getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, centre = (p) => { const r = p.getBoundingClientRect(), b = $('.gview', el).getBoundingClientRect(); return [r.left + r.width / 2 - b.left, r.top + r.height / 2 - b.top]; };
const portOf = (id, k = null) => $(`.gn[data-id="${id}"] ${k ? `.port.in[data-k="${k}"]` : '.port.out'}`, el), bend = ([a, b], [c, d]) => { const k = Math.max(30, Math.abs(c - a) / 2) * Math.min(1, V.z + 0.3); return `M${a} ${b}C${a + k} ${b} ${c - k} ${d} ${c} ${d}`; };
function wires() {
  const s = $('svg.gwires', el), sh = shader(); s.innerHTML = ''; if (!sh) return; const add = (d, cls, col, l) => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); if (col) p.style.stroke = col; if (l) { p.dataset.l = l; } s.appendChild(p); };
  sh.links.forEach((l, i) => { const a = portOf(l.from), b = portOf(l.to, l.in); if (a && b && !(drag?.link === l)) add(bend(centre(a), centre(b)), '', TYPE[LIB[gnode(sh, l.from).type].out], String(i)); }); if (drag?.kind === 'wire') add(drag.back ? bend(drag.p, centre(portOf(drag.id, drag.k))) : bend(centre(portOf(drag.id)), drag.p), 'temp');
}
export function fit() { const sh = shader(); if (!shown || !sh?.nodes.length) return; const r = $('.gview', el).getBoundingClientRect(), B = $$('.gn', el).map((d) => [d.offsetLeft, d.offsetTop, d.offsetLeft + d.offsetWidth, d.offsetTop + d.offsetHeight]); if (!B.length || !r.width) return; const x0 = Math.min(...B.map((b) => b[0])), y0 = Math.min(...B.map((b) => b[1])), x1 = Math.max(...B.map((b) => b[2])), y1 = Math.max(...B.map((b) => b[3])); V.z = Math.max(0.3, Math.min(1, (r.width - 40) / (x1 - x0), (r.height - 30) / (y1 - y0))); V.x = (r.width - (x1 - x0) * V.z) / 2 - x0 * V.z; V.y = (r.height - (y1 - y0) * V.z) / 2 - y0 * V.z; place(); }
const zoom = (k, x, y) => { const z = Math.max(0.2, Math.min(2, V.z * k)), r = z / V.z; V.x = x - (x - V.x) * r; V.y = y - (y - V.y) * r; V.z = z; place(); };
export function deleteNode() { const sh = shader(), n = sh && sel && gnode(sh, sel); if (!n || LIB[n.type].fixed) return !!n; change(() => { const i = sh.links.find((l) => l.to === n.id && LIB[n.type].in[l.in].t === LIB[n.type].out), outs = sh.links.filter((l) => l.from === n.id); sh.nodes.splice(sh.nodes.indexOf(n), 1); sh.links = sh.links.filter((l) => l.from !== n.id && l.to !== n.id); if (i) for (const o of outs) connect(sh, i.from, o.to, o.in); sel = null; }); return true; }
export function duplicateNode() { const sh = shader(), n = sh && sel && gnode(sh, sel); if (!n || LIB[n.type].fixed) return; change(() => { const c = { ...structuredClone(n), id: nextId(sh), x: n.x + 30, y: n.y + 30, ex: {} }; sh.nodes.push(c); sel = c.id; }); }
function wire() {
  const g = $('.gview', el);
  g.onpointerdown = (e) => {
    if (e.target.closest('input,select,button')) return; const [x, y] = at(e), sh = shader(); document.activeElement?.blur(); if (!sh) return; const port = e.target.closest('.port'), nd = e.target.closest('.gn');
    g.setPointerCapture(e.pointerId); if (port && e.button === 0) { const id = nd.dataset.id; if (port.dataset.port === 'out') drag = { kind: 'wire', id, p: [x, y] }; else { const l = linkTo(sh, id, port.dataset.k); drag = l ? { kind: 'wire', id: l.from, link: l, p: [x, y] } : { kind: 'wire', back: true, id, k: port.dataset.k, p: [x, y] }; } return wires(); }
    if (nd && e.button === 0) { sel = nd.dataset.id; $$('.gn', el).forEach((d) => d.classList.toggle('sel', d === nd)); const n = gnode(sh, sel); drag = { kind: 'node', n, d: nd, x, y, nx: n.x, ny: n.y }; return; } if (e.button === 0) { sel = null; $$('.gn.sel', el).forEach((d) => d.classList.remove('sel')); } drag = { kind: 'pan', x, y, vx: V.x, vy: V.y, right: e.button === 2 };
  };
  g.onpointermove = (e) => { if (!drag) return; const [x, y] = at(e); if (drag.kind === 'pan') { if (Math.hypot(x - drag.x, y - drag.y) > 3) drag.moved = true; V.x = drag.vx + x - drag.x; V.y = drag.vy + y - drag.y; place(); } else if (drag.kind === 'node') { drag.to = [Math.round(drag.nx + (x - drag.x) / V.z), Math.round(drag.ny + (y - drag.y) / V.z)]; drag.d.style.left = drag.to[0] + 'px'; drag.d.style.top = drag.to[1] + 'px'; wires(); } else { drag.p = [x, y]; wires(); } };
  g.onpointerup = (e) => {
    const d = drag; drag = null; if (!d) return; if (d.right) { if (!d.moved) ctxMenu(e); return; } const sh = shader(); if (d.kind === 'node') { if (d.to && (d.to[0] !== d.nx || d.to[1] !== d.ny)) change(() => { [d.n.x, d.n.y] = d.to; }); return; } if (d.kind !== 'wire') return;
    const over = document.elementFromPoint(e.clientX, e.clientY), row = over?.closest('.gf[data-in]'), nd = over?.closest('.gn'), un = () => { if (d.link) sh.links.splice(sh.links.indexOf(d.link), 1); };
    if (d.back) { if (nd && LIB[gnode(sh, nd.dataset.id).type].out && nd.dataset.id !== d.id) link(nd.dataset.id, d.id, d.k); else wires(); return; }
    if (nd && nd.dataset.id !== d.id) { const to = gnode(sh, nd.dataset.id), k = row?.dataset.in || Object.keys(LIB[to.type].in).find((q) => canLink(gnode(sh, d.id).type, LIB[to.type].in[q].t)); if (k && d.link?.to === to.id && d.link.in === k) return wires(); if (k) return link(d.id, to.id, k, un); return wires(); }
    if (d.link) return change(un); if (over?.closest('.gview')) { const [x, y] = at(e), n = gnode(sh, d.id); menu(e, addMenu([(x - V.x) / V.z, (y - V.y) / V.z], { id: n.id, type: n.type })); } wires();
  };
  const link = (from, to, k, before = null) => { const sh = shader(); if (!canLink(gnode(sh, from).type, LIB[gnode(sh, to).type].in[k].t)) { toast(T('sh.cant'), 'warn'); return wires(); } if (loops(sh, from, to)) { toast(T('sh.loop'), 'warn'); return wires(); } change(() => { before?.(); connect(sh, from, to, k); }); };
  g.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e); zoom(Math.exp(-e.deltaY * 0.0015), x, y); }, { passive: false }); g.ondblclick = (e) => { const p = e.target.closest('.gwires path[data-l]'); if (p) change(() => shader().links.splice(+p.dataset.l, 1)); };
  g.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); }; const ctxMenu = (e) => { const nd = document.elementFromPoint(e.clientX, e.clientY)?.closest('.gn'), sh = shader(); if (!sh) return; if (nd) { sel = nd.dataset.id; draw(); const f = LIB[gnode(sh, sel).type].fixed; return menu(e, [[T('m.duplicate'), duplicateNode, 'Ctrl+D', f, false, 'copy'], [T('m.delete'), deleteNode, 'Del', f, false, 'trash-2']]); } const [x, y] = at(e); menu(e, addMenu([(x - V.x) / V.z, (y - V.y) / V.z])); };
}
let t0 = 0, raf = 0;
/** while you are here, shaders with a clock run by themselves */
function tick() { raf = 0; if (!shown) return; const p = P.doc?.pieces.find((q) => q.id === P.cur); if (p && !document.hidden && hasClock(p)) { CLOCK.t = (performance.now() - t0) / 1000; redraw(); } raf = requestAnimationFrame(tick); }
export function show(v) { shown = v; if (v) { follow(); draw(); frame(); t0 ||= performance.now(); if (!raf) raf = requestAnimationFrame(tick); } else CLOCK.t = null; }
/** the graph shows the shader of the selected layer */
function follow() { const s = shaderOf(layerNow()); if (s) { if (cur !== s.id) { cur = s.id; sel = null; frame(); } } else if (!shader()) cur = P.doc.shaders[0]?.id || null; }
export function init(host) { el = host; el.innerHTML = '<div class="gbar"></div><div class="gview"><svg class="gwires"></svg><div class="gworld"></div><div class="gempty"></div></div>'; wire(); on('select change open', () => { if (!shown) return; follow(); if (!drag) draw(); }); on('open', () => { cur = null; sel = null; problems.clear(); if (shown) { follow(); draw(); frame(); } }); }
export const nodeSelected = () => shown && !!sel;

// ---------------------------------------------------------------- Inspector
/** the rows of the layer's shader; row and numF come from panels.js */
export function inspectorHtml(n, S, row, numF, value) {
  const sh = shaderOf(n), opts = `<option value="">${esc(T('sh.none'))}</option>${P.doc.shaders.map((s) => `<option value="${s.id}" ${s === sh ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}${Object.entries(LIBRARY).map(([c, L]) => `<optgroup label="${esc(T('lib.c.' + c))}">${L.map((k) => `<option value="+${k}">${esc(T('sh.p.' + k))}</option>`).join('')}</optgroup>`).join('')}`;
  return `<div class="sect sm" data-doc="shaders">${esc(T('sh.shader'))}</div><div class="ir" data-doc="shaders"><select data-fx class="fxs" title="${esc(n.type === 'group' ? T('sh.tip_group') : T('sh.tip_layer'))}">${opts}</select><button class="icb" data-fxlib title="${esc(T('lib.title'))}">${ic('layout-grid', 14)}</button>${sh ? `<button class="icb" data-fxon title="${esc(T('sh.onoff'))}">${ic(n.fx.on ? 'eye' : 'eye-off', 14)}</button>${sh.stack ? `<button class="icb" data-fxgal title="${esc(T('fxg.title'))}">${ic('blend', 14)}</button>` : ''}<button class="icb" data-fxed title="${esc(T('sh.edit'))}">${ic('workflow', 14)}</button>` : ''}</div><button class="wide" data-fxall data-doc="effect-gallery" title="Ctrl+Shift+F">${ic('blend', 14)} ${esc(T('fxg.title'))}…</button>${sh && problems.has(sh.name) ? `<div class="hint">${esc(T('sh.problem'))}</div>` : ''}${sh ? exposed(sh).map((e) => { const v = value(n, 'fx:' + e.pk); return row(e.label, e.f.sw ? `<label class="ck"><input type="checkbox" data-fsw="${e.pk}" ${v[0] > 0.5 ? 'checked' : ''}></label>` : e.f.t === 'c' ? `<div class="cf"><input type="color" data-fc="${e.pk}" value="${hexOf(v)}"></div>` : numF('fx:' + e.pk, '', v[0], { step: e.f.step }), 'fx:' + e.pk, n); }).join('') + row(T('sh.detail'), `<select data-fxres title="${esc(T('sh.detail_tip'))}"><option value="1">1×</option><option value="2" ${n.fx.res === 2 ? 'selected' : ''}>2×</option></select>`) : ''}`;
}
export function wireInspector(box, n, S, toWorkspace) {
  const same = () => S.filter((q) => q.fx?.shader === n.fx.shader), q = (s, f, ev = 'onclick') => { const b = $(s, box); if (b) b[ev] = () => f(b); };
  q('[data-fx]', (b) => { const v = b.value; if (v[0] === '+') return create(v.slice(1)); change(() => S.forEach((x) => setShader(x, v || null))); if (v) { cur = v; warn(); } }, 'onchange'); q('[data-fxlib]', () => library()); q('[data-fxall]', () => openGallery()); q('[data-fxgal]', () => openGallery()); q('[data-fxon]', () => { const on_ = !n.fx.on; change(() => same().forEach((x) => { x.fx.on = on_; })); }); q('[data-fxed]', () => { cur = n.fx.shader; toWorkspace(); }); q('[data-fxres]', (b) => change(() => same().forEach((x) => { x.fx.res = +b.value; })), 'onchange');
  $$('[data-fsw]', box).forEach((i) => { i.onchange = () => change(() => same().forEach((x) => setValue(x, 'fx:' + i.dataset.fsw, [i.checked ? 1 : 0]))); });
  $$('[data-fc]', box).forEach((i) => { const prop = 'fx:' + i.dataset.fc; i.oninput = () => { checkpoint('fxc' + prop); same().forEach((x) => setValue(x, prop, rgbOf(i.value))); P.dirty = true; redraw(); }; i.onchange = () => changed(); });
  $$('[data-f^="fx:"]', box).forEach((i) => { i.onchange = () => { const v = +i.value; if (!Number.isFinite(v)) return emit('select'); change(() => same().forEach((x) => setValue(x, i.dataset.f, [v]))); }; });
}
