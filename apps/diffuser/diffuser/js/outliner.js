// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Scene panel: the node tree, like Godot's Scene dock and Blender's Outliner.
import { $, $$, h, esc, icon, menu, T } from './ui.js';
import { bus, S } from './state.js';
import { P, node, NODE_TYPES, MESHES, checkpoint, markDirty, reparent, walkNodes, addNode, setRendered } from './doc.js';
import { select, isCollider } from './viewport.js';
import { currentAnim } from './doc.js';

const collapsed = new Set();
let filter = '', renaming = null, ACT = {};
export function setOutlinerActions(a) { ACT = a; }

export function createOutliner(el) {
  el.innerHTML = '';
  const tb = h(`<div class="toolbar">
    <button data-a="add" data-tip="Add a node: shapes, an empty Node3D, a camera or a light." data-sc="Shift+A" data-doc="scene-add">${icon('plus')}Add</button>
    <button data-a="import" data-tip="Import a model or scene: .blend, .wsk, .glb, .gltf, .obj, .fbx…" data-sc="Ctrl+I" data-doc="import">${icon('file-input')}Import</button>
    <button data-a="folder" data-tip="New folder: groups nodes in the Scene panel (Ctrl+G puts the selected nodes in one). A folder is an empty Node3D with no transform, so it moves nothing and exports as an empty node." data-doc="scene-folders">${icon('folder-input')}</button>
    <input class="grow" placeholder="Filter nodes…" data-a="filter" data-tip="Show only nodes whose name contains this text.">
  </div>`);
  const tree = h('<div class="tree pane-scroll" style="padding:4px 0"></div>');
  el.append(tb, tree);
  $('[data-a=add]', tb).onclick = (e) => ACT.addMenu && ACT.addMenu({ clientX: 0, clientY: 0 }, e.currentTarget);
  $('[data-a=import]', tb).onclick = () => ACT.importDialog && ACT.importDialog();
  $('[data-a=filter]', tb).oninput = (e) => { filter = e.target.value.toLowerCase(); draw(); };
  $('[data-a=folder]', tb).onclick = () => newFolder(S.sel.length ? S.sel.slice() : null);
  tree.addEventListener('contextmenu', (e) => { if (!e.target.closest('.tnode')) { e.preventDefault(); ACT.addMenu && ACT.addMenu(e); } });
  tree.addEventListener('click', (e) => { if (!e.target.closest('.tnode')) select([]); });

  const animated = () => { const a = currentAnim(); return new Set(a ? a.tracks.map((t) => t.node) : []); };
  function draw() {
    const an = animated();
    tree.innerHTML = '';
    const frag = document.createDocumentFragment();
    const match = (n) => !filter || n.name.toLowerCase().includes(filter);
    const anyChildMatch = (n) => match(n) || n.children.some((c) => anyChildMatch(node(c)));
    const sims = Object.values(P.doc.scene.nodes).some((x) => x.type === 'FluidDomain3D' || x.type === 'GasVolume3D' || (x.type === 'GPUParticles3D' && x.props.process?.collision_mode && x.props.process.collision_mode !== 'disabled'));
    const colBadge = (n) => {
      if (n.type !== 'MeshInstance3D' && n.type !== 'Instance') return '';
      const mode = n.props.collider?.mode || 'auto'; if (!sims && mode === 'auto') return '';
      const eff = isCollider(n);
      return `<span class="col ${eff ? 'collider-badge' : 'muted'}" data-tip="Collider: ${mode === 'auto' ? 'Auto' : mode === 'on' ? 'On' : 'Off'} (${eff ? 'liquids, gas and particles bounce off it' : 'simulations pass through it'}). Click: Auto → On → Off." data-doc="colliders">${icon(eff ? 'shield' : 'shield-off')}</span>`;
    };
    const rowFor = (n, depth) => {
      const t = NODE_TYPES[n.type] || NODE_TYPES.Node3D;
      const isRoot = n.id === P.doc.scene.root;
      const hasKids = n.children.length > 0;
      const fold = isFolder(n);
      const ic = fold ? (isCollapsed(n) ? 'folder' : 'folder-open') : n.type === 'MeshInstance3D' ? MESHES[n.props.mesh?.type]?.icon || 'box' : t.icon;
      const r = h(`<div class="tnode ${S.sel.includes(n.id) ? 'sel' : ''} ${n.visible ? '' : 'hidden'}" draggable="${!isRoot}" data-id="${n.id}" style="padding-left:${6 + depth * 14}px" data-tip="${esc(t.label)}${isRoot ? ' (scene root)' : ''}${n.type === 'Instance' ? ': ' + esc(P.doc.assets[n.props.asset]?.name || 'missing file') : ''}" data-doc="scene">
        <span class="tw">${hasKids ? icon(isCollapsed(n) && !filter ? 'chevron-right' : 'chevron-down') : ''}</span>
        <span class="${fold ? 'ic-folder' : t.cls}">${icon(ic)}</span>
        <span class="name">${esc(n.name)}</span>
        ${an.has(n.id) ? `<span class="ic-anim" data-tip="Animated by the current animation.">${icon('diamond')}</span>` : ''}
        ${colBadge(n)}
        ${isRoot ? '' : `<span class="rend ${n.render === false ? 'off' : ''}" data-tip="${esc(T(n.render === false ? 'render.off_tip' : 'render.on_tip'))}" data-doc="render-hidden">${icon(n.render === false ? 'camera-off' : 'camera')}</span>`}
        ${isRoot ? '' : `<span class="vis" data-tip="Show or hide in the viewport (H)." data-doc="scene">${icon(n.visible ? 'eye' : 'eye-off')}</span>`}
      </div>`);
      frag.appendChild(r);
      if (renaming === n.id) {
        const nm = $('.name', r); const inp = h(`<input value="${esc(n.name)}">`); nm.replaceWith(inp);
        setTimeout(() => { inp.focus(); inp.select(); }, 0);
        const done = (ok) => { if (renaming !== n.id) return; renaming = null; const v = inp.value.trim().replace(/[/:]/g, '_'); if (ok && v && v !== n.name) { checkpoint(); n.name = v; markDirty(); } else draw(); };
        inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
        inp.onblur = () => done(true);
      }
    };
    const walk = (id, depth) => {
      const n = node(id); if (!n || !anyChildMatch(n)) return;
      if (match(n) || filter === '') rowFor(n, depth); else rowFor(n, depth);
      if (!isCollapsed(n) || filter) n.children.forEach((c) => walk(c, depth + 1));
    };
    walk(P.doc.scene.root, 0);
    tree.appendChild(frag);
  }
  tree.addEventListener('click', (e) => {
    const r = e.target.closest('.tnode'); if (!r) return;
    const id = r.dataset.id, n = node(id);
    if (e.target.closest('.tw') && n.children.length) { setCollapsed(n, !isCollapsed(n)); draw(); return; }
    if (e.target.closest('.rend')) { checkpoint(); setRendered(S.sel.includes(id) ? S.sel : [id], n.render === false); markDirty(); return; }   // with several selected: all of them
    if (e.target.closest('.vis')) { checkpoint(); n.visible = !n.visible; markDirty(); return; }
    if (e.target.closest('.col')) { checkpoint(); const m = n.props.collider?.mode || 'auto'; n.props.collider = { ...(n.props.collider || {}), mode: m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto' }; markDirty(); return; }
    if (e.shiftKey && S.sel.length) {   // range select in tree order
      const order = []; walkNodes((x) => order.push(x.id));
      const a = order.indexOf(S.sel[S.sel.length - 1]), b = order.indexOf(id);
      select(order.slice(Math.min(a, b), Math.max(a, b) + 1).filter((x) => x !== P.doc.scene.root));
    } else select([id], e.ctrlKey);
  });
  tree.addEventListener('dblclick', (e) => { const r = e.target.closest('.tnode'); if (r && !e.target.closest('.vis,.tw,.col')) startRename(r.dataset.id); });
  tree.addEventListener('contextmenu', (e) => {
    const r = e.target.closest('.tnode'); if (!r) return;
    const id = r.dataset.id; if (!S.sel.includes(id)) select([id]);
    ACT.nodeMenu && ACT.nodeMenu(e, id);
  });
  // drag to re-parent (drop on a node = make it the parent)
  let dragId = null;
  tree.addEventListener('dragstart', (e) => { const r = e.target.closest('.tnode'); dragId = r?.dataset.id; e.dataTransfer.setData('text/x-node', dragId || ''); });
  // where a drop lands: the top or bottom quarter of a row puts the nodes before or after it (same parent),
  // the middle puts them inside it (a folder takes them in anywhere but its very edges)
  const zone = (e, r) => { const b = r.getBoundingClientRect(); const y = (e.clientY - b.top) / b.height; const n = node(r.dataset.id); const edge = isFolder(n) ? 0.2 : 0.3;
    return n.id === P.doc.scene.root ? 'in' : y < edge ? 'before' : y > 1 - edge ? 'after' : 'in'; };
  const clearMarks = () => $$('.drop-in, .drop-before, .drop-after', tree).forEach((x) => x.classList.remove('drop-in', 'drop-before', 'drop-after'));
  tree.addEventListener('dragover', (e) => { const r = e.target.closest('.tnode'); if (!dragId || !r) return; e.preventDefault(); clearMarks(); r.classList.add('drop-' + zone(e, r)); });
  tree.addEventListener('drop', (e) => {
    const r = e.target.closest('.tnode'); const z = r ? zone(e, r) : null; clearMarks();
    if (!dragId || !r) return; e.preventDefault(); e.stopPropagation();
    const target = r.dataset.id; const ids = (S.sel.includes(dragId) ? S.sel.slice() : [dragId]).filter((id) => id !== target);
    checkpoint(); let ok = false;
    if (z === 'in') { for (const id of ids) ok = reparent(id, target) || ok; if (ok) setCollapsed(node(target), false); }
    else {
      // several nodes keep their order: each goes right after the previous one (or before the target)
      const parent = node(target).parent; let anchor = target;
      if (parent) for (const id of ids) {
        const sib = node(parent).children.filter((c) => c !== id); const at = z === 'after' ? sib.indexOf(anchor) + 1 : sib.indexOf(target);
        if (reparent(id, parent, at)) { ok = true; if (z === 'after') anchor = id; }
      }
    }
    dragId = null; if (ok) markDirty();
  });
  tree.addEventListener('dragend', () => { dragId = null; });

  bus.on('doc', draw); bus.on('sel', draw); bus.on('anim', draw);
  draw();
  return { onShow: draw };
}
// ---------- folders ----------
// a folder is a Node3D with props.folder (and no transform of its own); its open/closed state is saved with it
export const isFolder = (n) => !!(n && n.type === 'Node3D' && n.props?.folder);
const isCollapsed = (n) => (isFolder(n) ? !!n.props.collapsed : collapsed.has(n.id));
function setCollapsed(n, v) { if (isFolder(n)) { if (!!n.props.collapsed !== v) { n.props.collapsed = v; P.dirty = true; bus.emit('dirty'); } } else if (v) collapsed.add(n.id); else collapsed.delete(n.id); }
// new folder: empty in the root (or next to the selection), or holding the given nodes (Ctrl+G)
export function newFolder(ids = null) {
  checkpoint(); const nodes = (ids || []).map(node).filter((n) => n && n.id !== P.doc.scene.root);
  // the folder goes where the first node was, so moved nodes keep their place in the tree
  const first = nodes[0]; const parent = first ? first.parent : P.doc.scene.root; const at = first ? node(parent).children.indexOf(first.id) : -1;
  const f = addNode('Node3D', { name: 'Folder', parent, pos: [0, 0, 0] }); f.props.folder = true;
  if (at >= 0) { const p = node(parent); p.children = p.children.filter((c) => c !== f.id); p.children.splice(at, 0, f.id); }
  for (const n of nodes) if (n.parent === parent) reparent(n.id, f.id);   // same parent and a folder has no transform: nothing moves
  markDirty(); select([f.id]); startRename(f.id); return f;
}
export function startRename(id) { if (!id || id === P.doc.scene.root) return; renaming = id; bus.emit('sel'); }
