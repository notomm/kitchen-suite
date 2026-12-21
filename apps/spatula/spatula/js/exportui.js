// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// File ▸ Export… (Ctrl+Shift+E) and Export again (Ctrl+E): where the export files go. The files themselves come from io/export.js.
// Desktop app: a folder "<project> - <Target>" inside the folder you choose, then .fbx / .blend made by your own Blender.
// Browser: one .zip download.
import { $, $$, esc, toast, NATIVE, SET, setSetting, download } from './ui.js';
import { ic } from './icons.js';
import { P } from './core/doc.js';
import { buildExport, buildKitExport, TARGETS } from './io/export.js';
import { characters, profileOf } from './kits.js';
import { zipSync } from '../vendor/jsm/libs/fflate.module.js';

const DEF = { target: 'godot', dir: '', reset: true, bakeTree: true, convert: true, what: 'scene', withAnims: true, character: null };
const cfg = () => ({ ...DEF, ...(SET.export || {}) });
const joinPath = (dir, rel) => { const sep = dir.includes('\\') ? '\\' : '/'; return dir.replace(/[\\/]+$/, '') + sep + rel.split('/').join(sep); };
const folderName = (name, target, what = 'scene') => `${String(name || 'Spatula').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'Spatula'} - ${TARGETS[target].replace(/ \d.*$/, '')}${{ scene: '', kit: ' kit', character: ' character', library: ' libraries' }[what] || ''}`;
let busy = false;

export async function exportDialog() {
  if (!P.doc) return; const c = cfg(); const bl = NATIVE ? await NATIVE.blenderInfo() : null;
  const m = $('#bigModal'); m.innerHTML = `<div class="mini wide" data-doc="export"><b class="big">${ic('package-open', 18)} Export</b>
    <div class="opts">
      <span>For</span><div class="seg2" data-tg>${Object.entries(TARGETS).map(([k, l]) => `<button data-t="${k}" class="${c.target === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
      <span></span><div class="hint" data-what></div>
      <span>What</span><div><select data-whatsel><option value="scene" ${c.what === 'scene' ? 'selected' : ''}>The whole scene</option><option value="kit" ${c.what === 'kit' ? 'selected' : ''}>All characters (kit)</option><option value="character" ${c.what === 'character' ? 'selected' : ''}>One character</option><option value="library" ${c.what === 'library' ? 'selected' : ''}>Animation libraries only</option></select>
        <select data-char>${characters().map(o => `<option value="${o.id}" ${o.id === c.character ? 'selected' : ''}>${esc(o.name)} (${profileOf(o)})</option>`).join('')}</select>
        <label class="chk" data-wa><input type="checkbox" data-withanims ${c.withAnims ? 'checked' : ''}> <span>With animations</span></label></div>
      <span></span><div class="hint" data-whathint></div>
      <span>Folder</span>${NATIVE ? `<div class="row"><input data-dir readonly value="${esc(c.dir)}" placeholder="Choose a folder…" style="flex:1"><button data-pick>${ic('folder-open', 13)} Choose…</button></div>` : `<div class="muted">The browser downloads one .zip.</div>`}
      <span>Animations</span><label class="chk"><input type="checkbox" data-reset ${c.reset ? 'checked' : ''}> <span>Include RESET (Godot's rest pose animation)</span></label><label class="chk" title="Blender and Unreal cannot read an Animation Tree: blends between clips and Body-Mask states are also baked into clips of their own, and unreal_reconnect.json says which clip each state plays"><input type="checkbox" data-baketree ${c.bakeTree !== false ? 'checked' : ''}> <span>Blender / Unreal: bake blended and masked tree states into clips (+ a reconnect list)</span></label>
      <span class="ex-bl">Blender</span><div class="ex-bl">${NATIVE ? `<label class="chk"><input type="checkbox" data-conv ${c.convert ? 'checked' : ''}> <span data-convl></span></label>
        <div class="row"><span class="muted small" data-blinfo>${bl ? esc(`${bl.path} (${bl.how})`) : 'Blender was not found on this computer: only the .glb files are written.'}</span><button class="ghost" data-blpick>${ic('search', 13)} Blender…</button></div>` : '<div class="muted">The desktop app can also make .fbx / .blend files with your Blender.</div>'}</div>
    </div>
    <div class="row end"><button data-close>Cancel</button><button class="primary" data-go>${ic('package-open', 14)} Export</button></div></div>`;
  m.classList.add('open'); const st = { ...c };
  const what = () => { $('[data-what]', m).innerHTML = st.target === 'godot'
      ? 'A Godot 4 scene (.tscn) with the AnimationPlayer (every animation, 1:1), the AnimationTree, models as .glb, 2D puppets as Polygon2D + Skeleton2D, and a BoneMap for humanoids.'
      : `Each 3D model as a .glb with every animation baked as its own clip${st.target === 'unreal' ? ', plus an .fbx for Unreal (no leaf bones)' : ', plus a .blend with the animations as Actions'} when Blender is installed. The state machine and bone map come as JSON.`;
    $$('.ex-bl', m).forEach(e => e.style.display = st.target === 'godot' ? 'none' : ''); const cl = $('[data-convl]', m); if (cl) cl.textContent = st.target === 'unreal' ? 'Make .fbx files with Blender' : 'Make .blend files with Blender';
    $$('[data-t]', m).forEach(b => b.classList.toggle('on', b.dataset.t === st.target));
    st.what = $('[data-whatsel]', m).value; $('[data-char]', m).style.display = st.what === 'character' ? '' : 'none'; $('[data-wa]', m).style.display = st.what === 'kit' || st.what === 'character' ? '' : 'none';
    $('[data-whathint]', m).textContent = { scene: 'Everything as one scene, one AnimationPlayer for all.', kit: 'One scene per character. Characters with the same rig profile and bones share one animation library: each animation is written once.', character: 'Just this character, with its rig' + (st.target === 'godot' ? ' (and its library).' : ' (and its animations).'), library: 'Only the animations: one library per rig profile, nothing duplicated.' }[st.what]; };
  what();
  $$('[data-t]', m).forEach(b => b.onclick = () => { st.target = b.dataset.t; what(); }); $('[data-whatsel]', m).onchange = what;
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
  $('[data-close]', m).onclick = close; m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  if (NATIVE) {
    $('[data-pick]', m).onclick = async () => { const d = await NATIVE.dialog({ mode: 'folder', title: 'Export into which folder?', defaultPath: st.dir || undefined }); if (d) { st.dir = d; $('[data-dir]', m).value = d; } };
    $('[data-blpick]', m).onclick = async () => { const b = await NATIVE.blenderPick(); $('[data-blinfo]', m).textContent = b ? `${b.path} (${b.how})` : 'Blender was not found on this computer.'; };
  }
  $('[data-go]', m).onclick = async () => {
    st.reset = $('[data-reset]', m).checked; st.bakeTree = $('[data-baketree]', m)?.checked !== false; st.what = $('[data-whatsel]', m).value; st.character = $('[data-char]', m).value || null; st.withAnims = $('[data-withanims]', m).checked; const cv = $('[data-conv]', m); if (cv) st.convert = cv.checked;
    if (NATIVE && !st.dir) { const d = await NATIVE.dialog({ mode: 'folder', title: 'Export into which folder?' }); if (!d) return; st.dir = d; }
    setSetting('export', st); close(); await runExport({ ...st, reveal: true }).catch(e => toast('Export failed: ' + e.message, 'warn'));
  };
}
/** Ctrl+E: the last export again (same target and folder), or the dialog the first time */
export async function quickExport() { const c = cfg(); if (!SET.export || (NATIVE && !c.dir)) return exportDialog(); return runExport({ ...c, reveal: false }).catch(e => toast('Export failed: ' + e.message, 'warn')); }

const fileNameSafe = (n) => String(n).replace(/[^\w\- ]+/g, '_').trim() || 'Cutscene';
/** run an export. o = { target, dir, reset, convert }. Returns { folder, files, notes } (also for Claude's export_project). */
/**
 * Exporting into a Godot project: a model, picture or sound the project already has (the same bytes anywhere in it, or the very
 * model file it was imported from) is not copied again; the scene and the libraries point to the one already there.
 */
async function relinkGodot(r, dir, folder, notes) {
  const sha = async (b) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
  const media = r.files.filter(f => /\.(glb|png|jpe?g|webp|wav|ogg|mp3)$/i.test(f.path)), items = [];
  for (const f of media) items.push({ path: f.path, size: f.data.length, sha256: await sha(f.data) });
  for (const g of r.origins || []) items.push({ path: g.path, size: g.bytes.length, sha256: await sha(g.bytes) });
  if (!items.length) return r.files; const { root, found } = await NATIVE.godotFind(dir, items, folder); const hits = Object.entries(found); if (!root || !hits.length) return r.files;
  const dec = new TextDecoder(), enc = new TextEncoder();
  const out = r.files.filter(f => !found[f.path]).map(f => { if (!/\.(tscn|tres)$/i.test(f.path)) return f; let t = dec.decode(f.data), n = t;
    for (const [p, res] of hits) n = n.split(`"${p}"`).join(`"${res}"`).split(`"../${p}"`).join(`"${res}"`); return n === t ? f : { ...f, data: enc.encode(n) }; });
  notes.push(`Already in the Godot project, linked instead of copied: ${hits.map(([p, res]) => `${p} → ${res}`).join(', ')}.`);
  const rd = out.find(f => f.path === 'README.txt'); if (rd) rd.data = enc.encode(dec.decode(rd.data) + `\n\nAlready in the Godot project (linked, not copied):\n${hits.map(([p, res]) => `  ${p} -> ${res}`).join('\n')}\n`);
  return out;
}
export async function runExport(o) {
  if (busy) throw new Error('an export is already running'); busy = true; const tgt = o.target in TARGETS ? o.target : 'godot';
  toast(`Exporting for ${TARGETS[tgt]}…`);
  try {
    const kitMode = o.what && o.what !== 'scene', r = kitMode ? await buildKitExport({ target: tgt, what: o.what, character: o.character, withAnims: o.withAnims !== false, fbx: !!(NATIVE && o.convert !== false) }) : await buildExport({ target: tgt, name: o.cutscene ? fileNameSafe(o.cutscene) : P.doc.name, reset: o.reset !== false, bakeTree: o.bakeTree !== false, fbx: !!(NATIVE && o.convert !== false), cutscene: o.cutscene || null });
    const notes = [...r.notes]; let folder = null;
    if (NATIVE) {
      if (!o.dir) throw new Error('choose a folder to export into');
      folder = joinPath(o.dir, folderName(kitMode && o.what === 'character' ? characters().find(x => x.id === o.character)?.name : o.cutscene ? `${P.doc.name} ${o.cutscene}` : P.doc.name, tgt, o.what));
      if (tgt === 'godot' && !kitMode && NATIVE.godotFind) r.files = await relinkGodot(r, o.dir, folder, notes);
      for (const f of r.files) await NATIVE.writeFile(joinPath(folder, f.path), f.data);
      if (r.convert.length) {
        const bl = await NATIVE.blenderInfo();
        if (!bl) notes.push('Blender was not found, so only the .glb files were written (Export ▸ Blender… to show where it is).');
        else for (const c of r.convert) { toast(`Blender: ${c.out}…`); try { await NATIVE.blenderConvert(joinPath(folder, c.glb), joinPath(folder, c.out), c.mode); } catch (e) { notes.push(`${c.out}: ${e.message}`); } }
      }
      toast(`Exported to ${folder}` + (notes.length ? ` (${notes.length} note${notes.length > 1 ? 's' : ''}: see README.txt)` : ''));
      for (const n of notes) toast(n, 'warn');
      if (o.reveal) NATIVE.openPath(folder);
    } else {
      const z = {}; const top = folderName(P.doc.name, tgt, o.what); for (const f of r.files) z[top + '/' + f.path] = f.data;
      download(new Blob([zipSync(z, { level: 6 })], { type: 'application/zip' }), top + '.zip'); for (const n of notes) toast(n, 'warn');
    }
    return { folder, target: tgt, files: r.files.map(f => f.path), converted: r.convert.map(c => c.out), notes };
  } finally { busy = false; }
}
