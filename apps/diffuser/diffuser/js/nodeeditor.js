// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Nodes panel. A GPUParticles3D shows its module graph (Emitter → … → Render); a mesh with a
// node shader shows its shader graph (Whisk's shader nodes, named in the target engine's words).
// Two looks: Diffuser (Blender-like, left to right) and Houdini (a POP network flowing top to
// bottom, with bypass and display flags). A parameter pane on the right edits the selected node.
import { $, $$, h, esc, icon, menu, toast } from './ui.js';
import { bus, S, SET, setSetting } from './state.js';
import { P, node, TARGETS, checkpoint, markDirty } from './doc.js';
import { MODULES, MODULE_ORDER, activeModules, moduleName, exportNote, STYLE } from './graph.js';
import { fieldRow } from './fields.js';
import { NODE_TYPES as SH_NODES, nodeLabel, portLabel, FX, compileGraph } from './whisk/fx.js';
import { TEX } from './whisk/textures.js';

let root, canvasEl, worldEl, svg, pane, tb, emptyEl;
let view = { x: 40, y: 40, z: 1 }, selNode = null, ACT = {}, lastTarget = null;
export function setNodeActions(a) { ACT = a; }
const style = () => SET.nodeStyle || 'diffuser';
const houdini = () => style() === 'houdini';

function target() {
  const id = S.sel[S.sel.length - 1]; const n = id && node(id);
  if (!n) return null;
  if (n.type === 'GPUParticles3D') return { n, kind: 'particles', graph: n.props.graph };
  if (n.type === 'MeshInstance3D' && n.props.material?.shader?.kind === 'nodes') return { n, kind: 'shader', graph: n.props.material.shader.graph };
  return { n, kind: null };
}

export function createNodeEditor(el) {
  root = h('<div class="ne" data-doc="nodes"></div>'); el.appendChild(root);
  tb = h('<div class="toolbar"></div>'); root.appendChild(tb);
  const body = h('<div class="ne-body"></div>'); root.appendChild(body);
  canvasEl = h('<div class="ne-canvas"></div>'); body.appendChild(canvasEl);
  svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.classList.add('ne-wires'); canvasEl.appendChild(svg);
  worldEl = h('<div class="ne-world"></div>'); canvasEl.appendChild(worldEl);
  emptyEl = h('<div class="ne-empty"></div>'); canvasEl.appendChild(emptyEl);
  pane = h('<div class="ne-pane pane-scroll"></div>'); body.appendChild(pane);
  bindCanvas();
  for (const ev of ['sel', 'doc', 'project-loaded']) bus.on(ev, draw);
  bus.on('doc-soft', () => { drawNodes(); });
  bus.on('settings', (k) => { if (k === 'nodeStyle' || k === 'advanced') draw(); });
  draw();
  return { onShow: draw };
}

// ---------- drawing ----------
function draw() {
  if (!root) return;
  const t = target();
  const st = style();
  tb.innerHTML = `<b style="margin-right:6px">${t?.kind === 'particles' ? esc(t.n.name) + ' · particle graph' : t?.kind === 'shader' ? esc(t.n.name) + ' · shader graph' : 'Nodes'}</b>
    <div class="seg" data-tip="How the graph looks: Diffuser flows left to right like Blender's nodes; Houdini flows top to bottom like a POP network, with bypass (yellow) and display (blue) flags." data-doc="nodes">
      <button data-st="diffuser" class="${st === 'diffuser' ? 'on' : ''}">Blender style</button><button data-st="houdini" class="${st === 'houdini' ? 'on' : ''}">Houdini style</button></div>
    <button data-a="add" ${t?.kind ? '' : 'disabled'} data-tip="Add a node (or right-click the canvas)." data-doc="nodes">${icon('plus')}Add ▾</button>
    <button data-a="layout" ${t?.kind ? '' : 'disabled'} data-tip="Line the nodes up.">${icon('layout-grid')}Tidy</button>
    <button data-a="frame" class="icon" ${t?.kind ? '' : 'disabled'} data-tip="Frame all nodes." data-sc="Home">${icon('maximize-2')}</button>
    <span class="grow"></span>
    <span class="tag" data-tip="${esc(TARGETS[P.doc.target || 'godot'].tip)} Change it in the Inspector (nothing selected › Project)." data-doc="target">Build for ${esc(TARGETS[P.doc.target || 'godot'].short)}</span>`;
  $$('[data-st]', tb).forEach((b) => (b.onclick = () => { setSetting('nodeStyle', b.dataset.st); const t2 = target(); if (t2?.kind === 'particles') tidy(t2); draw(); requestAnimationFrame(frameAll); }));
  $('[data-a=add]', tb).onclick = (e) => addMenu(e, null);
  $('[data-a=layout]', tb).onclick = () => { const t2 = target(); if (t2?.kind) { checkpoint(); tidy(t2); markDirty(); } };
  $('[data-a=frame]', tb).onclick = frameAll;
  canvasEl.classList.toggle('houdini', houdini());
  if (!t || !t.kind) {
    worldEl.innerHTML = ''; svg.innerHTML = ''; pane.innerHTML = '';
    emptyEl.style.display = 'flex';
    emptyEl.innerHTML = `<div>${t ? `<b>${esc(t.n.name)}</b> has no node graph.<br>` : ''}Select a <b>GPUParticles3D</b> to see its effect graph,<br>or a mesh whose Material is <b>Shader nodes</b> (Inspector › Shader).<br><br><button data-a="newfx" class="primary">${icon('sparkles')}Add a particle effect</button></div>`;
    $('[data-a=newfx]', emptyEl).onclick = () => ACT.addParticles && ACT.addParticles();
    return;
  }
  emptyEl.style.display = 'none';
  if (lastTarget !== t.n.id) { lastTarget = t.n.id; selNode = null; if (t.kind === 'particles' || overlapping(t.graph)) tidy(t); drawNodes(); drawPane(); requestAnimationFrame(frameAll); return; }
  drawNodes(); drawPane();
}
function nodeTitle(t, gn) {
  if (t.kind === 'particles') return moduleName(gn.type, style());
  return nodeLabel(gn.type);
}
function drawNodes() {
  const t = target(); if (!t?.kind) return;
  worldEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
  worldEl.innerHTML = '';
  const act = t.kind === 'particles' ? activeModules(t.graph) : null;
  for (const gn of t.graph.nodes) {
    let html;
    if (t.kind === 'particles') {
      const m = MODULES[gn.type]; if (!m) continue;
      const [fate, note] = exportNote(gn.type, P.doc.target);
      const sub = style() === 'houdini' ? `Godot: ${m.names[2]}` : P.doc.target === 'unreal' ? `Niagara: ${m.names[3]}` : `Godot: ${m.names[2]}`;
      html = `<div class="nn ${selNode === gn.id ? 'sel' : ''} ${act.has(gn.type) ? '' : 'off'}" data-id="${gn.id}" style="left:${gn.x}px;top:${gn.y}px;--nc:${m.colour}">
        <div class="nh">${icon(m.icon)}<span class="grow">${esc(nodeTitle(t, gn))}</span>
          ${m.fixed ? '' : `<span class="flag byp ${gn.bypass ? 'on' : ''}" data-flag="bypass" data-tip="Bypass: the node is skipped and its settings go back to Godot's defaults.">${houdini() ? '' : icon('power')}</span>`}
          ${m.output ? `<span class="flag disp on" data-tip="Display flag: this is what you see.">${houdini() ? '' : icon('eye')}</span>` : ''}</div>
        <div class="nb"><div class="ns">${esc(m.summary(t.n.props))}</div><div class="nsub">${esc(sub)} <span class="badge ${fate}" data-tip="${esc(note)}">${fate === 'native' ? '1:1' : fate}</span></div></div>
        ${gn.type !== 'emitter' ? '<i class="port in" data-port="in" data-k="0"></i>' : ''}${!m.output ? '<i class="port out" data-port="out" data-k="0"></i>' : ''}</div>`;
    } else {
      const d = SH_NODES[gn.type]; if (!d) continue;
      const ins = (d.ins || []).map(([nm, ty], k) => `<div class="pr in"><i class="port in" data-port="in" data-k="${k}" data-ty="${ty}"></i><span>${esc(portLabel(gn.type, nm))}</span></div>`).join('');
      const outs = (d.outs || []).map(([nm, ty], k) => `<div class="pr out"><span>${esc(portLabel(gn.type, nm))}</span><i class="port out" data-port="out" data-k="${k}" data-ty="${ty}"></i></div>`).join('');
      const fields = (d.fields || []).map(([fk, ft, def]) => {
        const v = gn.v?.[fk] ?? def;
        if (ft === 'color') return `<label class="nf">${esc(fk)} <input type="color" data-f="${fk}" value="${esc(v)}"></label>`;
        if (ft === 'tex') return `<label class="nf">texture <select data-f="${fk}"><option value="@part" ${v === '@part' ? 'selected' : ''}>Mesh texture</option>${Object.keys(TEX).sort().map((x) => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
        return `<label class="nf">${esc(fk)} <input data-f="${fk}" value="${esc(v)}" ${ft === 'num' ? 'inputmode="decimal"' : ''}></label>`;
      }).join('');
      html = `<div class="nn sh ${selNode === gn.id ? 'sel' : ''}" data-id="${gn.id}" style="left:${gn.x}px;top:${gn.y}px;--nc:${catColour(d.cat)}"><div class="nh"><span class="grow">${esc(nodeTitle(t, gn))}</span></div><div class="nb">${outs}${fields}${ins}</div></div>`;
    }
    worldEl.insertAdjacentHTML('beforeend', html);
  }
  // shader node fields edit in place
  for (const inp of $$('.nn [data-f]', worldEl)) {
    inp.addEventListener('mousedown', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    inp.addEventListener('change', () => { const gn = t.graph.nodes.find((x) => x.id === +inp.closest('.nn').dataset.id); checkpoint(); gn.v = { ...(gn.v || {}), [inp.dataset.f]: inp.type === 'color' || inp.tagName === 'SELECT' || isNaN(+inp.value) ? inp.value : +inp.value }; markDirty(); });
  }
  requestAnimationFrame(() => drawWires());
}
const catColour = (c) => ({ Output: '#b257bc', Input: '#e06c75', Constant: '#98c379', Parameter: '#e5c07b', Texture: '#61afef', UV: '#56b6c2', Math: '#a0a0a0', Vector: '#c678dd' }[c] || '#888');
function portPos(id, dir, k) {
  const el = worldEl.querySelector(`.nn[data-id="${id}"] .port.${dir}[data-k="${k}"]`); if (!el) return null;
  const r = el.getBoundingClientRect(), c = canvasEl.getBoundingClientRect();
  return [r.left + r.width / 2 - c.left, r.top + r.height / 2 - c.top];
}
function wirePath(a, b) {
  if (houdini() && target()?.kind === 'particles') { const dy = Math.max(30, Math.abs(b[1] - a[1]) / 2); return `M${a[0]},${a[1]} C${a[0]},${a[1] + dy} ${b[0]},${b[1] - dy} ${b[0]},${b[1]}`; }
  const dx = Math.max(40, Math.abs(b[0] - a[0]) / 2); return `M${a[0]},${a[1]} C${a[0] + dx},${a[1]} ${b[0] - dx},${b[1]} ${b[0]},${b[1]}`;
}
function drawWires(temp) {
  const t = target(); if (!t?.kind) return; let html = '';
  t.graph.links.forEach((l, i) => { const a = portPos(l.from[0], 'out', l.from[1]), b = portPos(l.to[0], 'in', l.to[1]); if (a && b) html += `<path data-link="${i}" d="${wirePath(a, b)}"/>`; });
  if (temp) html += `<path class="temp" d="${wirePath(temp[0], temp[1])}"/>`;
  svg.innerHTML = html;
}

// ---------- parameter pane (Houdini's parameter editor) ----------
function drawPane() {
  const t = target(); pane.innerHTML = '';
  const gn = t.graph.nodes.find((x) => x.id === selNode);
  if (!gn) { pane.innerHTML = `<div class="empty-note" style="text-align:left">${t.kind === 'particles' ? 'Click a node to edit it here. Drag from a node\'s output to another node\'s input to change the order; click a wire to cut it. A node that is not connected between Emitter and Render is skipped.' : 'Click a node to select it. Drag between ports to connect, click a wire to cut it, right-click the canvas to add nodes.'}</div>`; return; }
  if (t.kind === 'particles') {
    const m = MODULES[gn.type];
    pane.appendChild(h(`<div class="row" style="margin-bottom:6px">${icon(m.icon, '', m.colour)}<b class="grow">${esc(moduleName(gn.type, style()))}</b></div>`));
    pane.appendChild(h(`<div class="muted" style="font-size:.9em;margin-bottom:8px">${esc(m.tip)}<br>Godot: ${esc(m.names[2])} · Houdini: ${esc(m.names[1])} · Unreal: ${esc(m.names[3])}</div>`));
    for (const f of m.fields) { const r = fieldRow([t.n.id], f); if (r) pane.appendChild(r); }
  } else {
    const d = SH_NODES[gn.type];
    pane.appendChild(h(`<div><b>${esc(nodeLabel(gn.type))}</b><div class="muted" style="font-size:.9em;margin-top:4px">${esc(d.cat)} node. Edit its values on the node itself.</div></div>`));
    const code = compileGraph(t.graph, { unlit: !!t.n.props.material.shader.unlit, name: t.n.name });
    pane.appendChild(h(`<div style="margin-top:10px"><div class="muted" style="font-size:.85em;margin-bottom:4px">Generated .gdshader</div><pre class="codebox" style="max-height:340px;overflow:auto;font-size:11px">${esc(code)}</pre></div>`));
  }
}

// ---------- editing ----------
function addMenu(e, at) {
  const t = target(); if (!t?.kind) return;
  const c = canvasEl.getBoundingClientRect();
  const pos = at || [(c.width / 2 - view.x) / view.z - 80, (c.height / 2 - view.y) / view.z - 30];
  if (t.kind === 'particles') {
    const have = new Set(t.graph.nodes.map((x) => x.type));
    menu(e, [{ head: 'Add a module' }, ...MODULE_ORDER.filter((m) => !MODULES[m].fixed).map((m) => [moduleName(m, style()), () => addModule(t, m, pos), '', have.has(m), 0, MODULES[m].icon, MODULES[m].colour])], at ? {} : { below: e.currentTarget });
  } else {
    const cats = {}; for (const [k, d] of Object.entries(SH_NODES)) if (k !== 'output') (cats[d.cat] ||= []).push([nodeLabel(k), () => addShaderNode(t, k, pos)]);
    menu(e, Object.entries(cats).map(([cat, items]) => ({ sub: cat, items })), at ? {} : { below: e.currentTarget });
  }
}
function addModule(t, type, pos) {
  checkpoint(); const g = t.graph; const id = Math.max(0, ...g.nodes.map((x) => x.id)) + 1;
  g.nodes.push({ id, type, x: pos[0], y: pos[1], bypass: false });
  // splice it into the chain before Size (or Render) so it is active right away
  const before = g.nodes.find((x) => x.type === 'size') || g.nodes.find((x) => x.type === 'render');
  const into = g.links.find((l) => l.to[0] === before.id);
  if (into) { g.links = g.links.filter((l) => l !== into); g.links.push({ from: into.from, to: [id, 0] }, { from: [id, 0], to: [before.id, 0] }); }
  if (type === 'turbulence') t.n.props.process.turbulence_enabled = true;
  if (type === 'collision' && t.n.props.process.collision_mode === 'disabled') t.n.props.process.collision_mode = 'rigid';
  selNode = id; tidy(t); markDirty();
}
function addShaderNode(t, type, pos) {
  checkpoint(); const g = t.graph; const id = Math.max(0, ...g.nodes.map((x) => x.id)) + 1;
  const v = {}; for (const [fk, , def] of SH_NODES[type].fields || []) v[fk] = def;
  g.nodes.push({ id, type, x: pos[0], y: pos[1], v }); selNode = id; markDirty();
}
function deleteNode(id) {
  const t = target(); if (!t?.kind) return; const gn = t.graph.nodes.find((x) => x.id === id); if (!gn) return;
  if (t.kind === 'particles' && MODULES[gn.type].fixed) { toast('The Emitter and Render nodes are always there.'); return; }
  if (t.kind === 'shader' && gn.type === 'output') { toast('The Output node is always there.'); return; }
  checkpoint(); const g = t.graph;
  if (t.kind === 'particles') { const inL = g.links.find((l) => l.to[0] === id), outL = g.links.find((l) => l.from[0] === id); if (inL && outL) g.links.push({ from: inL.from, to: outL.to }); }
  g.links = g.links.filter((l) => l.from[0] !== id && l.to[0] !== id); g.nodes = g.nodes.filter((x) => x.id !== id);
  if (selNode === id) selNode = null; markDirty();
}
export function tidy(t = target()) {
  if (!t?.kind) return; const g = t.graph;
  if (t.kind === 'particles') {
    const chain = []; let cur = g.nodes.find((x) => x.type === 'emitter'); const seen = new Set();
    while (cur && !seen.has(cur.id)) { seen.add(cur.id); chain.push(cur); const l = g.links.find((x) => x.from[0] === cur.id); cur = l ? g.nodes.find((x) => x.id === l.to[0]) : null; }
    const rest = g.nodes.filter((x) => !seen.has(x.id));
    const per = Math.max(4, Math.floor((canvasEl.clientWidth || 1200) / 215));
    chain.forEach((n, i) => { if (houdini()) { n.x = 60; n.y = 20 + i * 70; } else { n.x = 20 + (i % per) * 210; n.y = 20 + Math.floor(i / per) * 120; } });
    const rows = Math.ceil(chain.length / per);
    rest.forEach((n, i) => { if (houdini()) { n.x = 330; n.y = 20 + i * 70; } else { n.x = 20 + i * 210; n.y = 20 + rows * 120 + 30; } });
  } else {
    // shader graphs: columns by depth from the output
    const depth = new Map(); const out = g.nodes.find((x) => x.type === 'output'); const visit = (id, d) => { if ((depth.get(id) ?? -1) >= d) return; depth.set(id, d); g.links.filter((l) => l.to[0] === id).forEach((l) => visit(l.from[0], d + 1)); };
    if (out) visit(out.id, 0); const maxD = Math.max(0, ...depth.values()); const rows = {};
    for (const n of g.nodes) { const d = depth.get(n.id) ?? maxD + 1; rows[d] = (rows[d] || 0) + 1; n.x = 20 + (maxD + 1 - d) * 220; n.y = 20 + (rows[d] - 1) * 170; }
  }
  drawNodes();
}
function frameAll() {
  const t = target(); if (!t?.kind || !t.graph.nodes.length) return;
  const xs = t.graph.nodes.map((n) => n.x), ys = t.graph.nodes.map((n) => n.y);
  const c = canvasEl.getBoundingClientRect(); const w = Math.max(...xs) - Math.min(...xs) + 220, hh = Math.max(...ys) - Math.min(...ys) + 140;
  view.z = Math.min(1.1, Math.max(0.45, Math.min(c.width / w, c.height / hh) * 0.9)); view.x = (c.width - w * view.z) / 2 - Math.min(...xs) * view.z; view.y = (c.height - hh * view.z) / 2 - Math.min(...ys) * view.z;
  drawNodes();
}
function bindCanvas() {
  canvasEl.addEventListener('wheel', (e) => { e.preventDefault(); const c = canvasEl.getBoundingClientRect(); const mx = e.clientX - c.left, my = e.clientY - c.top; const z2 = Math.min(2, Math.max(0.25, view.z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); view.x = mx - (mx - view.x) * z2 / view.z; view.y = my - (my - view.y) * z2 / view.z; view.z = z2; drawNodes(); }, { passive: false });
  canvasEl.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); const nn = e.target.closest('.nn'); const t = target(); if (!t?.kind) return;
    if (nn) { const id = +nn.dataset.id; const gn = t.graph.nodes.find((x) => x.id === id); menu(e, [...(t.kind === 'particles' && !MODULES[gn.type].fixed ? [[gn.bypass ? 'Un-bypass' : 'Bypass', () => { checkpoint(); gn.bypass = !gn.bypass; markDirty(); }, '', 0, gn.bypass, 'power']] : []), ['Delete node', () => deleteNode(id), 'X / Del', 0, 0, 'trash-2']]); return; }
    const c = canvasEl.getBoundingClientRect(); addMenu(e, [(e.clientX - c.left - view.x) / view.z, (e.clientY - c.top - view.y) / view.z]); });
  canvasEl.addEventListener('mousedown', (e) => {
    const t = target(); if (!t?.kind) return;
    const port = e.target.closest('.port'); const nn = e.target.closest('.nn'); const flag = e.target.closest('.flag');
    if (flag && flag.dataset.flag === 'bypass') { const gn = t.graph.nodes.find((x) => x.id === +nn.dataset.id); checkpoint(); gn.bypass = !gn.bypass; markDirty(); return; }
    if (port && port.dataset.port === 'out' && e.button === 0) { // drag a wire
      const from = [+nn.dataset.id, +port.dataset.k]; const c = canvasEl.getBoundingClientRect(); const a = portPos(from[0], 'out', from[1]);
      const mv = (ev) => drawWires([a, [ev.clientX - c.left, ev.clientY - c.top]]);
      const up = (ev) => {
        removeEventListener('mousemove', mv); removeEventListener('mouseup', up);
        const tgt = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.port.in'); const tn = tgt?.closest('.nn');
        if (tgt && tn && +tn.dataset.id !== from[0]) {
          checkpoint(); const to = [+tn.dataset.id, +tgt.dataset.k]; const g = t.graph;
          g.links = g.links.filter((l) => !(l.to[0] === to[0] && l.to[1] === to[1]));
          if (t.kind === 'particles') g.links = g.links.filter((l) => l.from[0] !== from[0]);   // a chain: one way out
          g.links.push({ from, to }); markDirty();
        } else drawWires();
      };
      addEventListener('mousemove', mv); addEventListener('mouseup', up); e.preventDefault(); return;
    }
    if (nn && e.button === 0) { // select and drag a node
      const id = +nn.dataset.id; const gn = t.graph.nodes.find((x) => x.id === id); if (selNode !== id) { selNode = id; drawNodes(); drawPane(); }
      const sx = e.clientX, sy = e.clientY, ox = gn.x, oy = gn.y; let moved = false;
      const mv = (ev) => { const dx = (ev.clientX - sx) / view.z, dy = (ev.clientY - sy) / view.z; if (!moved && Math.hypot(dx, dy) > 3) { moved = true; checkpoint(); } if (moved) { gn.x = Math.round(ox + dx); gn.y = Math.round(oy + dy); const el = worldEl.querySelector(`.nn[data-id="${id}"]`); el.style.left = gn.x + 'px'; el.style.top = gn.y + 'px'; drawWires(); } };
      const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); if (moved) markDirty('doc-soft'); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up); return;
    }
    const path = e.target.closest('path[data-link]');
    if (path) { checkpoint(); t.graph.links.splice(+path.dataset.link, 1); markDirty(); return; }
    // pan the canvas
    if (selNode != null && e.button === 0) { selNode = null; drawNodes(); drawPane(); }
    const sx = e.clientX, sy = e.clientY, ox = view.x, oy = view.y;
    const mv = (ev) => { view.x = ox + ev.clientX - sx; view.y = oy + ev.clientY - sy; worldEl.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`; drawWires(); };
    const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  });
  addEventListener('keydown', (e) => { if (!root?.isConnected || !root.closest('.panel.shown') || !root.matches(':hover')) return; if ((e.key === 'Delete' || e.key === 'x') && selNode != null && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); e.stopImmediatePropagation(); deleteNode(selNode); } if (e.key === 'Home') { e.preventDefault(); e.stopImmediatePropagation(); frameAll(); } }, true);
}
function overlapping(g) { const N = g.nodes; for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) if (Math.abs(N[i].x - N[j].x) < 170 && Math.abs(N[i].y - N[j].y) < 90) return true; return false; }
