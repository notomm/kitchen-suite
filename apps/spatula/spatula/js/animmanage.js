// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Deleting animations: one clip, many at once (the Manage animations window), or the clips a pack gave one character.
// Clips applied from a pack carry a.pack (its name); older ones are matched by the pack's clip names.
// Data work only touches P.doc (no DOM) except manageAnimations(), the window.
import { P, anims, ownerOf, rootOf, obj, objectPath, checkpoint, markDirty, emit, resolvePath, duplicateAnim, uniqueAnimName, allTrees } from './core/doc.js';
import { renameTreeAnim } from './core/tree.js';
import { $, $$, esc, choose, ask, toast } from './ui.js';
import { ic } from './icons.js';

/** how many Animation Tree states play one of these clips (they would play nothing after a delete) */
export function treeUses(list) { const names = new Set(list.map(a => a.name)); let n = 0;
  for (const t of allTrees()) for (const st of t.states || []) if (names.has(st.anim) || (st.blend?.points || []).some(p => names.has(p.anim)) || names.has(st.mask?.base) || names.has(st.mask?.overlay)) n++; return n; }
const treeNote = (list) => { const n = treeUses(list); return n ? `<br><b>${n} Animation Tree state${n > 1 ? 's' : ''}</b> use${n > 1 ? '' : 's'} ${list.length > 1 ? 'them' : 'it'} and will play nothing until you pick another animation.` : ''; };
/** remove these clips from the project (the caller makes the undo step) */
export function deleteAnims(list) {
  const gone = new Set(list); if (!gone.size) return 0;
  P.doc.anims = anims().filter(a => !gone.has(a));
  const names = new Set([...gone].map(a => a.name));
  // other clips' "play this animation" keys that pointed at them stop pointing
  for (const a of anims()) for (const tr of a.tracks) if (tr.type === 'animation') tr.keys = tr.keys.filter(k => !names.has(k.anim) || anims().some(x => x.name === k.anim));
  if (P.doc.autoplay && !anims().some(a => a.name === P.doc.autoplay)) P.doc.autoplay = null;
  if (!anims().some(a => a.name === P.doc.current)) P.doc.current = (anims().find(a => a.name !== 'RESET') || anims()[0])?.name || null;
  markDirty('anim'); emit('keys'); return gone.size;
}
/** does this track move something of that character? */
const onChar = (tr, ch) => { const o = resolvePath(tr.path).obj; if (o) return rootOf(o)?.id === ch.id; const base = objectPath(ch); return tr.path === base || tr.path.startsWith(base + '/') || tr.path.startsWith(base + ':'); };
/** the clips of a pack on one character: tagged with a.pack, or (applied by an older version) named like the pack's clips */
export function packClips(ch, kit) {
  const names = new Set((kit.animations || []).map(a => a.name));
  return anims().filter(a => (a.pack ? a.pack === kit.name : names.has(a.name)) && a.tracks.some(tr => onChar(tr, ch)));
}
/** every clip that moves this character */
export function charClips(ch) { return anims().filter(a => a.tracks.some(tr => onChar(tr, ch))); }
/** take a character's tracks out of these clips; a clip left with no tracks goes away. Returns how many clips changed. */
export function removeCharClips(ch, list) {
  const empty = []; let n = 0;
  for (const a of list) { const before = a.tracks.length; a.tracks = a.tracks.filter(tr => !onChar(tr, ch)); if (a.tracks.length !== before) n++; if (!a.tracks.length) empty.push(a); }
  deleteAnims(empty); markDirty('anim'); emit('keys'); return n;
}
/** the current clip, after a question */
export async function deleteCurrent() {
  const a = anims().find(x => x.name === P.doc.current); if (!a) return toast('There is no animation to delete', 'warn');
  if ((await choose(`Delete the animation “${a.name}”?`, 'Its tracks and keys go away (Ctrl+Z brings it back).' + treeNote([a]), [['cancel', 'Cancel'], ['del', 'Delete', true]])) !== 'del') return;
  checkpoint('Delete animation'); deleteAnims([a]); toast(`Deleted “${a.name}”`);
}
const charName = (a) => { const id = ownerOf(a); return id ? obj(id)?.name || '?' : (a.tracks.length ? 'shared' : 'empty'); };
/** the Manage animations window: every clip with its character, length and pack; tick, then delete / duplicate / rename */
export function manageAnimations({ char = null } = {}) {
  const m = $('#bigModal'); let filter = '', who = char ? char.id : '', last = null;
  const sel = new Set();
  const list = () => anims().filter(a => (!who || ownerOf(a) === who) && (!filter || (a.name + ' ' + (a.pack || '') + ' ' + charName(a)).toLowerCase().includes(filter)));
  const chars = () => [...new Map(anims().map(a => ownerOf(a)).filter(Boolean).map(id => [id, obj(id)?.name || '?'])).entries()];
  const draw = () => {
    const L = list(), all = L.length && L.every(a => sel.has(a));
    m.innerHTML = `<div class="mini wide animman" data-doc="manage-animations"><div class="row"><b>${ic('film', 15)} Manage animations</b><span class="spacer"></span><button class="ghost icb" data-x title="Close">${ic('x', 14)}</button></div>
      <div class="row wrap"><input data-f placeholder="Search by name, character or pack" value="${esc(filter)}" style="flex:1">
        <select data-who title="Only one character's clips"><option value="">All characters</option>${chars().map(([id, n]) => `<option value="${id}" ${who === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      <div class="amlist"><label class="chk amhead"><input type="checkbox" data-all ${all ? 'checked' : ''}> <span><b>Name</b></span><span>Character</span><span>Length</span><span>From</span></label>
        ${L.map((a, i) => `<label class="chk ${a.name === P.doc.current ? 'cur' : ''}"><input type="checkbox" data-i="${i}" ${sel.has(a) ? 'checked' : ''}> <span>${esc(a.name)}${a.name === P.doc.autoplay ? ` <em class="muted">autoplay</em>` : ''}</span><span>${esc(charName(a))}</span><span>${(+a.length).toFixed(2)} s</span><span class="muted">${esc(a.pack || '')}</span></label>`).join('') || '<div class="hint">No animations here.</div>'}</div>
      <div class="row wrap"><span class="muted">${sel.size} selected of ${anims().length}</span><span class="spacer"></span>
        <button data-open ${sel.size === 1 ? '' : 'disabled'} title="Make it the animation you edit">${ic('play', 13)} Edit</button>
        <button data-ren ${sel.size === 1 ? '' : 'disabled'}>${ic('pencil', 13)} Rename…</button>
        <button data-dup ${sel.size ? '' : 'disabled'}>${ic('copy', 13)} Duplicate</button>
        <button class="danger" data-del ${sel.size ? '' : 'disabled'}>${ic('trash-2', 13)} Delete ${sel.size || ''}</button></div>
      <div class="muted small">Shift+click ticks a range. Ctrl+Z brings deleted animations back.</div></div>`;
    const g = (q) => $(q, m);
    g('[data-x]').onclick = close; g('[data-f]').oninput = (e) => { filter = e.target.value.toLowerCase(); const pos = e.target.selectionStart; draw(); const f = g('[data-f]'); f.focus(); f.setSelectionRange(pos, pos); };
    g('[data-who]').onchange = (e) => { who = e.target.value; draw(); };
    g('[data-all]').onchange = (e) => { for (const a of L) e.target.checked ? sel.add(a) : sel.delete(a); draw(); };
    // Shift+click ticks (or unticks) every row from the last one clicked
    $$('[data-i]', m).forEach(c => c.onclick = (e) => { const i = +c.dataset.i, on = c.checked; const [lo, hi] = e.shiftKey && last != null ? [Math.min(last, i), Math.max(last, i)] : [i, i];
      for (let k = lo; k <= hi; k++) on ? sel.add(L[k]) : sel.delete(L[k]); last = i; draw(); });
    g('[data-open]').onclick = () => { P.doc.current = [...sel][0].name; markDirty('anim'); emit('keys'); close(); };
    g('[data-dup]').onclick = () => { checkpoint('Duplicate animations'); for (const a of [...sel]) duplicateAnim(a); markDirty('anim'); sel.clear(); draw(); };
    g('[data-ren]').onclick = async () => { const a = [...sel][0]; const r = await ask('Rename animation', [{ label: 'Name', value: a.name }], 'Rename'); m.classList.add('open'); if (!r || !r[0].trim() || r[0].trim() === a.name) return draw();
      const n = uniqueAnimName(r[0].trim()); checkpoint('Rename animation'); for (const x of anims()) for (const tr of x.tracks) if (tr.type === 'animation') tr.keys.forEach(k => { if (k.anim === a.name) k.anim = n; });
      if (P.doc.autoplay === a.name) P.doc.autoplay = n; if (P.doc.current === a.name) P.doc.current = n; renameTreeAnim(P.doc.tree, a.name, n); a.name = n; markDirty('anim'); draw(); };
    g('[data-del]').onclick = async () => { const k = sel.size; const r = await choose(`Delete ${k} animation${k > 1 ? 's' : ''}?`, [...sel].slice(0, 12).map(a => esc(a.name)).join(', ') + (k > 12 ? `, and ${k - 12} more` : '') + '<br>Ctrl+Z brings them back.' + treeNote([...sel]), [['cancel', 'Cancel'], ['del', 'Delete', true]]);
      m.classList.add('open'); if (r !== 'del') return draw(); checkpoint(`Delete ${k} animations`); deleteAnims([...sel]); sel.clear(); toast(`Deleted ${k} animation${k > 1 ? 's' : ''}`); draw(); };
    m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  };
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
  m.classList.add('open'); draw();
}
