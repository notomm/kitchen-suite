// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kits: collections of sounds, organised in (nested) folders. Stored on the server (PanData/kits/*.json).
import { $, $$, esc, jget, jpost, toast, ask, confirmBox, menu, SET, setSetting } from './ui.js';
import { ic } from './icons.js';
import { linkKit, P as Proj, assetOf } from './project.js';
import { decodeAudio, encodeWav, AUDIO_EXT } from './audio/codec.js';
import { readMidi } from './audio/midifile.js';
import { busy } from './audio/shared.js';

export let KIT = null;            // the open kit {id,name,root:[...]}
export let KITS = [];             // [{id,name,sounds}]
let selId = null;                 // selected node id (folder or sound)
const open = new Set();           // expanded folder ids
let ctx = null;
export const initKits = (c) => { ctx = c; };
export const kitSelection = () => selId;

const uid = () => Math.random().toString(36).slice(2, 12);
export function find(nodes, id, parent = null) {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].id === id) return { node: nodes[i], list: nodes, i, parent };
    if (nodes[i].type === 'folder') { const r = find(nodes[i].children, id, nodes[i]); if (r) return r; }
  }
  return null;
}
const inside = (folder, id) => !!find(folder.children, id);
export function folderPaths(nodes = KIT?.root || [], prefix = '') {
  let out = [];
  for (const n of nodes) if (n.type === 'folder') { const p = prefix + n.name; out.push({ id: n.id, path: p }); out = out.concat(folderPaths(n.children, p + ' / ')); }
  return out;
}
const countSounds = (nodes) => nodes.reduce((a, n) => a + (n.type === 'sound' ? 1 : countSounds(n.children)), 0);

async function persist() {
  try { KIT = await jpost('/api/kit/save', KIT); } catch (e) { toast(e.message, 'warn'); }
  await refreshList(); render();
}
export async function refreshList() { KITS = (await jget('/api/kits')).kits; fillSelect(); }
function fillSelect() {
  const s = $('#kitSel'); if (!s) return;
  s.innerHTML = KITS.length ? KITS.map(k => `<option value="${k.id}" ${KIT?.id === k.id ? 'selected' : ''}>${esc(k.name)} (${k.sounds})</option>`).join('') : '<option value="">— no kits yet —</option>';
}
export async function openKit(id, quiet) {
  if (!id) { KIT = null; render(); return; }
  try { KIT = await jget('/api/kit?id=' + encodeURIComponent(id)); } catch (e) { KIT = null; if (!quiet) toast(e.message, 'warn'); }
  if (KIT) { setSetting('last_kit', KIT.id); linkKit(KIT.id); for (const n of KIT.root) if (n.type === 'folder' && !n.ignore) open.add(n.id); }
  fillSelect(); render();
}
export async function reloadFromServer() {       // another window / Claude changed kits
  const keep = KIT?.id; await refreshList();
  if (keep && KITS.some(k => k.id === keep)) await openKit(keep, true); else await openKit(SET.last_kit && KITS.some(k => k.id === SET.last_kit) ? SET.last_kit : KITS[0]?.id, true);
}
export async function initialKit() { await refreshList(); await openKit(SET.last_kit && KITS.some(k => k.id === SET.last_kit) ? SET.last_kit : KITS[0]?.id, true); }

export async function newKit() {
  const r = await ask('New kit', [{ label: 'Kit name', value: 'My kit' }], 'Create'); if (!r || !r[0].trim()) return null;
  KIT = await jpost('/api/kit/new', { name: r[0].trim() }); linkKit(KIT.id); await refreshList(); render(); ctx.status(`Kit “${KIT.name}” created`); return KIT;
}
async function renameKit() {
  if (!KIT) return; const r = await ask('Rename kit', [{ label: 'Name', value: KIT.name }], 'Rename'); if (!r || !r[0].trim()) return; KIT.name = r[0].trim(); await persist();
}
async function deleteKit() {
  if (!KIT || !(await confirmBox(`Delete the kit “${KIT.name}” and its ${countSounds(KIT.root)} sounds? This cannot be undone.`, 'Delete'))) return;
  await jpost('/api/kit/delete', { id: KIT.id }); KIT = null; await refreshList(); await openKit(KITS[0]?.id, true);
}

/** Add the sound currently being edited. Target = selected folder (or the folder of the selected sound). */
export async function addCurrent() {
  if (!KIT) { if (!(await newKit())) return; }
  const folders = [{ id: '', path: '(kit root)' }, ...folderPaths()];
  let target = ''; if (selId) { const f = find(KIT.root, selId); target = f ? (f.node.type === 'folder' ? f.node.id : (f.parent?.id || '')) : ''; }
  const r = await ask(`Add to “${KIT.name}”`, [{ label: 'Sound name', value: ctx.soundName() },
    { label: 'Folder', type: 'select', value: target, options: folders.map(f => ({ value: f.id, label: f.path })) }], 'Add'); if (!r || !r[0].trim()) return;
  let sound; try { sound = await ctx.getSoundForKit(KIT); } catch (e) { return toast(e.message, 'warn'); }
  const node = { type: 'sound', id: uid(), name: r[0].trim().slice(0, 60), sound };
  if (r[1]) { const f = find(KIT.root, r[1]); (f ? f.node.children : KIT.root).push(node); if (f) open.add(f.node.id); } else KIT.root.push(node);
  selId = node.id; ctx.linkTo(node.id, KIT.id, node.name); await persist(); ctx.status(`Added “${node.name}” to ${KIT.name}`); ctx.showKitsTab(); return true;
}
/** Overwrite the linked sound (Save). Returns false when the sound isn't in a kit. */
export async function updateLinked(link) {
  if (!link || !KIT || KIT.id !== link.kitId) return false;
  const f = find(KIT.root, link.nodeId); if (!f || f.node.type !== 'sound') return false;
  try { f.node.sound = await ctx.getSoundForKit(KIT); } catch (e) { toast(e.message, 'warn'); return true; } await persist(); return true;
}
async function addFolder(parentId) {
  if (!KIT) return toast('Create a kit first', 'warn');
  const r = await ask('New folder', [{ label: 'Folder name', value: 'New folder' }], 'Create'); if (!r || !r[0].trim()) return;
  const node = { type: 'folder', id: uid(), name: r[0].trim().slice(0, 60), children: [] };
  const p = parentId ? find(KIT.root, parentId) : null; (p ? p.node.children : KIT.root).push(node); if (p) open.add(p.node.id); open.add(node.id); selId = node.id; await persist();
}
async function renameNode(id) {
  const f = find(KIT.root, id); if (!f) return; const r = await ask('Rename', [{ label: 'Name', value: f.node.name }], 'Rename'); if (!r || !r[0].trim()) return;
  f.node.name = r[0].trim().slice(0, 60); await persist();
}
async function deleteNode(id) {
  const f = find(KIT.root, id); if (!f) return;
  const n = f.node.type === 'folder' ? countSounds(f.node.children) : 0;
  if (!(await confirmBox(f.node.type === 'folder' ? `Delete the folder “${f.node.name}” and its ${n} sound${n === 1 ? '' : 's'}?` : `Delete “${f.node.name}” from the kit?`, 'Delete'))) return;
  f.list.splice(f.i, 1); if (selId === id) selId = null; await persist();
}
async function duplicateNode(id) {
  const f = find(KIT.root, id); if (!f || f.node.type !== 'sound') return;
  f.list.splice(f.i + 1, 0, { ...JSON.parse(JSON.stringify(f.node)), id: uid(), name: f.node.name + ' copy' }); await persist();
}
async function moveNode(id, destId) {
  const f = find(KIT.root, id); if (!f) return;
  let dest = KIT.root;
  if (destId) { const d = find(KIT.root, destId); if (!d || d.node.type !== 'folder') return; if (d.node.id === id || (f.node.type === 'folder' && inside(f.node, destId))) return toast("A folder can't go inside itself", 'warn'); dest = d.node.children; open.add(destId); }
  if (dest === f.list) return;
  f.list.splice(f.i, 1); dest.push(f.node); await persist();
}

function rowHtml(n, depth) {
  const sel = n.id === selId ? 'sel' : '';
  if (n.type === 'folder') {
    const isOpen = open.has(n.id);
    return `<div class="tnode folder ${sel} ${isOpen ? 'open' : ''} ${n.ignore ? 'ign' : ''}" draggable="true" data-id="${n.id}" data-doc="${n.ignore ? 'ignore-folder' : 'kits'}" ${n.ignore ? 'title="Ignore folder: saved with the kit and the project, but never exported"' : ''}>${ic('chevron-right', 13)}<span class="k">${n.ignore ? ic('eye-off', 15) : ic('folder', 15)}</span><span class="nm">${esc(n.name)}</span>
      <i class="act" data-a="addsound" title="Put the sound you are editing into this folder">${ic('plus', 13)}</i><i class="act" data-a="addfolder" title="New sub-folder inside this folder">${ic('folder-plus', 13)}</i><i class="act" data-a="menu" title="More…">⋯</i></div>` +
      (isOpen ? `<div class="tkids">${n.children.map(c => rowHtml(c, depth + 1)).join('') || '<div class="empty" style="padding:2px 6px">empty</div>'}</div>` : '');
  }
  const link = ctx.getLink(); const lk = link && link.nodeId === n.id ? 'playing' : '';
  return `<div class="tnode snd ${sel} ${lk}" draggable="true" data-id="${n.id}" data-doc="kits">${{ voice: ic('mic', 14), audio: ic('volume-2', 14), midi: ic('grid-3x3', 14), sfx: ic('sparkles', 14) }[n.sound.kind] || ic('music', 14)}<span class="nm" title="${esc(n.name)}">${esc(n.name)}</span>
    <i class="act" data-a="play" title="Play this sound">${ic('play', 13)}</i><i class="act" data-a="menu" title="More…">⋯</i></div>`;
}
export function render() {
  const el = $('#kitTree'); if (!el) return;
  $('#kitInfo').textContent = KIT ? `${countSounds(KIT.root)} sound${countSounds(KIT.root) === 1 ? '' : 's'}` : '';
  ['kitRename', 'kitDelete', 'kitExport', 'kitAddFolder', 'kitAddSound'].forEach(i => { const b = $('#' + i); if (b) b.disabled = !KIT; });
  if (!KIT) { el.innerHTML = `<div class="empty" style="padding:10px">No kit open. Make one with <b>New kit</b> — a kit is a folder of sounds you can export together.</div>`; return; }
  el.innerHTML = KIT.root.length ? KIT.root.map(n => rowHtml(n, 0)).join('') : `<div class="empty" style="padding:10px">This kit is empty. Make a sound, then press <b>Add sound</b> (or Ctrl+S).</div>`;
}

function nodeMenu(e, id) {
  const f = find(KIT.root, id); if (!f) return; const isF = f.node.type === 'folder';
  menu(e, isF
    ? [['Add current sound here', () => { selId = id; addCurrent(); }], ['New sub-folder…', () => addFolder(id)], [f.node.ignore ? 'Make it a normal folder (exported)' : 'Make it an Ignore folder (never exported)', async () => { f.node.ignore = !f.node.ignore; await persist(); }], null, ['Rename…', () => renameNode(id)], ['Move to kit root', () => moveNode(id, ''), '', !f.parent], ['Delete folder…', () => deleteNode(id)]]
    : [['Open & play', () => ctx.loadNode(f.node)], ['Update from editor', () => ctx.updateNode(f.node.id), ''], ['Rename…', () => renameNode(id)], ['Duplicate', () => duplicateNode(id)], ['Move to kit root', () => moveNode(id, ''), '', !f.parent], null, ['Delete…', () => deleteNode(id)]]);
}

export function wireKits() {
  $('#kitSel').onchange = (e) => openKit(e.target.value);
  $('#kitNew').onclick = newKit; $('#kitRename').onclick = renameKit; $('#kitDelete').onclick = deleteKit;
  $('#kitAddSound').onclick = addCurrent; $('#kitAddFolder').onclick = () => { const f = selId && find(KIT?.root || [], selId); addFolder(f ? (f.node.type === 'folder' ? f.node.id : f.parent?.id) : null); };
  $('#kitExport').onclick = () => ctx.exportKit();
  const tree = $('#kitTree');
  tree.onclick = (e) => {
    const row = e.target.closest('.tnode'); if (!row) { selId = null; render(); return; }
    const id = row.dataset.id, f = find(KIT.root, id); if (!f) return; const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'menu') { e.stopPropagation(); const r = e.target.getBoundingClientRect(); return nodeMenu({ clientX: r.left, clientY: r.bottom }, id); }
    if (a === 'addsound') { selId = id; return addCurrent(); } if (a === 'addfolder') return addFolder(id);
    selId = id;
    if (f.node.type === 'folder') { if (open.has(id)) open.delete(id); else open.add(id); render(); }
    else { render(); ctx.loadNode(f.node, a === 'play' || true); }
  };
  tree.oncontextmenu = (e) => { const row = e.target.closest('.tnode'); if (!row) return; e.preventDefault(); selId = row.dataset.id; render(); nodeMenu(e, row.dataset.id); };
  tree.onkeydown = (e) => { if (e.key === 'Delete' && selId) deleteNode(selId); if (e.key === 'F2' && selId) renameNode(selId); };
  let drag = null;
  tree.ondragstart = (e) => { const row = e.target.closest('.tnode'); if (!row) return; drag = row.dataset.id; e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/plain', drag); e.dataTransfer.setData('application/x-pan-kit', JSON.stringify({ kit: KIT.id, node: drag })); };
  tree.ondragover = (e) => { if (!drag) return; e.dataTransfer.dropEffect = 'move'; e.preventDefault(); $$('.tnode.drop', tree).forEach(x => x.classList.remove('drop')); const row = e.target.closest('.tnode.folder'); if (row) row.classList.add('drop'); };
  tree.ondragleave = (e) => { if (!tree.contains(e.relatedTarget)) $$('.tnode.drop', tree).forEach(x => x.classList.remove('drop')); };
  tree.ondrop = (e) => {
    if (!drag) return; e.preventDefault(); const row = e.target.closest('.tnode'); let dest = '';
    if (row) { const f = find(KIT.root, row.dataset.id); dest = f.node.type === 'folder' ? f.node.id : (f.parent?.id || ''); }
    const id = drag; drag = null; $$('.tnode.drop', tree).forEach(x => x.classList.remove('drop')); moveNode(id, dest);
  };
  tree.ondragend = () => { drag = null; $$('.tnode.drop', tree).forEach(x => x.classList.remove('drop')); };
}


// ---------------------------------------------------------------- helpers used by importing / recording / downloading
export async function ensureKit() {
  if (KIT) return KIT;
  KIT = await jpost('/api/kit/new', { name: (Proj.doc?.name && Proj.doc.name !== 'Untitled' ? Proj.doc.name : 'Project') + ' kit' }); linkKit(KIT.id); await refreshList(); render(); return KIT;
}
export function ignoreFolder(kit = KIT) {
  let f = kit.root.find(n => n.type === 'folder' && n.ignore);
  if (!f) { f = { type: 'folder', id: uid(), name: 'Ignore', ignore: true, children: [] }; kit.root.push(f); }
  return f;
}
async function putMedia(kit, bytes, ext = 'wav') {
  const r = await (await fetch(`/api/kit/media?kit=${kit.id}&ext=${ext}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes })).json();
  if (r.error) throw new Error(r.error); return r.media;
}
/** Put project assets into the kit as audio sounds. where: 'kit' (root / selected folder) or 'ignore'. */
export async function addAssets(ids, where = 'kit') {
  const kit = await ensureKit(); let target = kit.root;
  if (where === 'ignore') target = ignoreFolder(kit).children;
  else if (selId) { const f = find(kit.root, selId); if (f?.node.type === 'folder') target = f.node.children; }
  for (const id of ids) { const a = assetOf(id); if (!a) continue;
    const media = await putMedia(kit, a.ext === 'wav' ? a.bytes : encodeWav(a.buffer, 16));
    target.push({ type: 'sound', id: uid(), name: a.name.slice(0, 60), sound: { kind: 'audio', kit: kit.id, media, meta: a.meta || {} } }); }
  await persist();
}
export async function addMidiSound(midi, instrument, bpm, name, folderId = null) {
  const kit = await ensureKit(); let target = kit.root; if (folderId) { const f = find(kit.root, folderId); if (f) target = f.node.children; }
  const node = { type: 'sound', id: uid(), name: (name || midi.name || 'MIDI').slice(0, 60), sound: { kind: 'midi', midi: { name: midi.name, beats: midi.beats, notes: midi.notes }, instrument, bpm } };
  target.push(node); await persist(); return node;
}

/** Import a folder from the computer as a new kit: audio and MIDI files only, sub-folders kept. */
export async function importFolder(files) {
  const all = [...files]; if (!all.length) return;
  const keep = all.filter(f => AUDIO_EXT.test(f.name) || /\.midi?$/i.test(f.name)), skipped = all.length - keep.length;
  const rootName = (all[0].webkitRelativePath || all[0].name).split('/')[0] || 'Imported';
  const done = busy('Importing folder as a kit…', rootName); const bad = [];
  try {
    const kit = await jpost('/api/kit/new', { name: rootName }); KIT = kit;
    for (const f of keep) {
      const parts = (f.webkitRelativePath || f.name).split('/').slice(1); const fname = parts.pop(); let nodes = kit.root;
      for (const p of parts) { let d = nodes.find(n => n.type === 'folder' && n.name === p); if (!d) { d = { type: 'folder', id: uid(), name: p, children: [], ...(p.toLowerCase() === 'ignore' ? { ignore: true } : {}) }; nodes.push(d); } nodes = d.children; }
      const base = fname.replace(/\.[^.]+$/, '');
      try {
        if (/\.midi?$/i.test(fname)) {
          const m = readMidi(new Uint8Array(await f.arrayBuffer()));
          const mk = (t) => ({ kind: 'midi', midi: { name: t.name, beats: t.beats, notes: t.notes }, bpm: m.bpm, instrument: t.drums ? { type: 'drums', p: { kit: 1, vol: -3 }, name: '808 Drums' } : null });
          if (m.tracks.length === 1) nodes.push({ type: 'sound', id: uid(), name: base, sound: mk(m.tracks[0]) });
          else if (m.tracks.length) nodes.push({ type: 'folder', id: uid(), name: base, children: m.tracks.map(t => ({ type: 'sound', id: uid(), name: t.name, sound: mk(t) })) });
        } else {
          const bytes = new Uint8Array(await f.arrayBuffer()), wav = /\.wav$/i.test(fname) ? bytes : encodeWav(await decodeAudio(bytes, fname), 16);
          nodes.push({ type: 'sound', id: uid(), name: base, sound: { kind: 'audio', kit: kit.id, media: await putMedia(kit, wav), meta: { source: 'folder' } } });
        }
      } catch (e) { bad.push(fname + ': ' + e.message); }
    }
    KIT = await jpost('/api/kit/save', kit); linkKit(KIT.id); await refreshList(); render();
  } finally { done(); }
  toast(`Kit “${rootName}” imported: ${keep.length - bad.length} sound${keep.length - bad.length === 1 ? '' : 's'}${skipped ? `, ${skipped} other file${skipped === 1 ? '' : 's'} skipped` : ''}${bad.length ? `, ${bad.length} could not be read` : ''}`, bad.length ? 'warn' : '');
}
