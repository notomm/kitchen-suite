// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Kits panel: the project's characters as slots (thumbnail + name, like Whisk's piece list: click one to work on it alone),
// the selected character's rig profile, saving character kits (.skit) and animation packs (.sanim), and your kit library
// (SpatulaData\Library, kept outside the program and the projects, so updates and other projects keep it; in the browser: IndexedDB),
// where packs are filtered to the ones that fit the selected character.
import { $, $$, esc, toast, NATIVE, ask, choose, fileDialog, download, safeName } from './ui.js';
import { ic } from './icons.js';
import { P, on, obj, selected, select, checkpoint, markDirty, emit, is2D, children } from './core/doc.js';
import { entryOf, captureFrame, SOLO, setSolo, VP } from './viewport.js';
import * as S from './spritesheet.js';
import { info } from './bridge.js';
import { unzipSync, strFromU8 } from '../vendor/jsm/libs/fflate.module.js';
import * as K from './kits.js';
import * as R3 from './rig3d.js';
import { PACKS, refreshPacks, packModels, packFiles, onPacks } from './packs.js';

let host = null, showAll = false, libDir = null, lastScan = 0; const LIB = new Map();   // path -> { kit header, mtime }; in the browser: name -> header + bytes
const charOf = (o) => { while (o?.parent) o = obj(o.parent); return o && K.characters().includes(o) ? o : null; };
export function initKitPanel(el) { host = el; if (NATIVE) setInterval(() => { if (host?.offsetParent) scanLib(); }, 4000);   // files copied into the library folder show up by themselves
  on('change', (k) => { if (k !== 'time') render(); }); on('select', render); on('solo', render); on('dim', render); if (!NATIVE) webLoad(); else refreshPacks().then(render); onPacks(() => { if (!PACKS.busy) render(); });
  let shown = false; new ResizeObserver(() => { const v = !!host.offsetParent; if (v && !shown) { render(); scanLib(); } shown = v; }).observe(host); on('library', () => scanLib(true)); render(); }   // thumbnails are made when the panel is on screen
const BADGE = { ok: ['check', 'Fits', 'Same rig profile and the same bones: applies directly'], retarget: ['refresh-cw', 'Retarget', 'Same kind of body, other bone names: humanoids are retargeted, others are copied by bone name'], other: ['x', 'Other body', 'Made for another rig profile: only by override'] };
async function render() {
  if (!host || !P.doc) return; const ch = charOf(selected()), prof = ch ? K.profileOf(ch) : null, auto = ch ? K.detectProfile(ch) : null;
  const packs = [...LIB.entries()].filter(([, v]) => v.kit.format === 'spatula-anim-pack'), kits = [...LIB.entries()].filter(([, v]) => v.kit.format === 'spatula-kit');
  const rows = packs.map(([p, v]) => ({ p, v, c: ch ? K.compat(v.kit, ch) : null })).sort((a, b) => ['ok', 'retarget', 'other'].indexOf(a.c?.level) - ['ok', 'retarget', 'other'].indexOf(b.c?.level));
  // the workspace decides: 2D packs in 2D, 3D packs in 3D (the override shows everything)
  const shown = rows.filter(r => showAll || ((!r.v.kit.dim || r.v.kit.dim === VP.dim) && (!ch || r.c.level !== 'other'))), hidden = rows.length - shown.length;
  HAS.clear(); if (ch) { const AM = await import('./animmanage.js'); for (const { p, v } of rows) { const n = AM.packClips(ch, v.kit).length; if (n) HAS.set(p, n); } }
  PHAS.clear(); if (ch?.type === 'model') for (const p of PACKS.list) if (p.kind === 'animations') { const n = (await installedClips(ch, p, null, true)).length; if (n) PHAS.set(p.id, n);
    const todo = packModels(p).filter(f => !PNAMES.has(p.id + '|' + f) && !READING.has(p.id + '|' + f));   // read the clip names once, in the background, then draw again
    if (todo.length) { todo.forEach(f => READING.add(p.id + '|' + f)); Promise.all(todo.map(f => packClipNames(p, f))).then(() => { if (PHAS.size || ch) render(); }); } }
  const chars = K.characters();
  host.innerHTML = `<div class="kitp" data-doc="kits">
    <div class="sect" data-doc="kit-slots">${ic('users', 14)} Characters <span class="muted">${chars.length}</span><span class="spacer"></span>${SOLO.id ? `<button class="ghost icb" data-soloall title="Show every character in the viewport again">${ic('eye', 13)} Show all</button>` : ''}</div>
    ${chars.length ? `<div class="slots">${chars.map(c => `<div class="slot ${SOLO.id === c.id ? 'on' : ''} ${ch === c ? 'sel' : ''}" data-slot="${c.id}" title="Work on ${esc(c.name)} alone: the other characters are hidden in the viewport (exports still include them)"><img alt="" ${thumbOf(c) ? `src="${thumbOf(c)}"` : ''} data-th="${c.id}"><span><b>${esc(c.name)}</b><em>${is2D(c) ? '2D' : '3D'} · ${esc(K.profileOf(c))} · ${K.animsOf(c).length} anim.</em></span><i class="act" data-slotsave title="Save ${esc(c.name)} to your kit library (.skit with its animations)">${ic('library', 13)}</i></div>`).join('')}</div>
      <div class="row wrap"><button data-kexp title="Export every character of the project (Godot / glTF / FBX): pick “All characters” in What">${ic('download', 13)} Export kit…</button><button data-ksheet title="Spritesheets for every character with the same camera (Batch… in the spritesheet window)">${ic('grid-3x3', 13)} Spritesheets…</button></div>` : `<div class="hint">No characters yet: add a model, a picture or puppet, or Spat (Add ▾).</div>`}
    <div class="sect">${ic('person-standing', 14)} ${ch ? esc(ch.name) : 'No character selected'}</div>
    ${ch ? `<div class="props"><label class="prop" title="The kind of body: animation packs are matched to characters with the same profile"><span>Rig profile</span><select data-prof><option value="">Auto (${auto})</option>${K.PROFILES.map(p => `<option ${ch.profile === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label></div>
      <div class="hint">${K.bonesOf(ch).length} bones · ${K.animsOf(ch).length} animation${K.animsOf(ch).length === 1 ? '' : 's'} move it.</div>
      ${starterRow(ch)}
      <div class="row wrap"><button data-skit title="Save this character (its nodes, files and rig) as a .skit kit, with or without its animations">${ic('package', 13)} Save kit…</button><button data-sanim title="Save the animations that move this character as a .sanim pack, for other characters with the same rig profile">${ic('film', 13)} Save animation pack…</button></div>`
      : `<div class="hint">Select a character (a model, a picture or puppet, or a group) to see its rig profile and the packs that fit it.</div>`}
    <div class="row wrap"><button data-allkit title="Save every character of the project as one .skit kit">${ic('boxes', 13)} Save all as kit…</button><button data-imp title="Import a .skit kit (characters) or apply a .sanim pack (animations)">${ic('file-input', 13)} Import kit or pack…</button></div>
    <div class="sect sm">${ic('library', 13)} Library <span class="spacer"></span>${NATIVE ? `<button class="ghost icb" data-libopen title="Open the library folder: put .skit and .sanim files there">${ic('folder-open', 13)}</button><button class="ghost icb" data-libre title="Look for new files">${ic('refresh-cw', 13)}</button>` : ''}</div>
    ${ch ? `<label class="chk"><input type="checkbox" data-all ${showAll ? 'checked' : ''}> <span>Show packs for other rig profiles (override)</span></label>` : ''}
    <div class="kitlist">${shown.map(({ p, v, c }) => { const b = c && BADGE[c.level]; return `<div class="kitrow" data-path="${esc(p)}"><div class="kn">${ic('film', 13)} <b>${esc(v.kit.name)}</b>${b ? `<span class="chip ${c.level}" title="${esc(b[2])}">${ic(b[0], 11)} ${b[1]}</span>` : ''}${isStarter(p) ? '' : `<span class="spacer"></span><i class="act" data-libdel title="Remove this pack from the library">${ic('x', 12)}</i>`}</div>
        <div class="muted small">${esc(v.kit.profile)} · ${v.kit.animations?.length || 0} animation${v.kit.animations?.length === 1 ? '' : 's'}${c && c.level !== 'ok' ? ` · ${Math.round(c.coverage * 100)}% of its bones` : ''}</div>
        ${ch ? `<div class="row"><button class="ghost" data-apply title="Add these animations to ${esc(ch.name)} now (kept on the floor; humanoids are retargeted)">${ic('plus', 12)} Apply to ${esc(ch.name)}</button><button class="ghost icb" data-applyopt title="Apply with options: another character, floor, copy by bone name…">${ic('ellipsis', 13)}</button>${HAS.get(p) ? `<button class="ghost icb danger" data-unapply title="Remove the ${HAS.get(p)} animation${HAS.get(p) > 1 ? 's' : ''} this pack gave ${esc(ch.name)} (Ctrl+Z brings them back)">${ic('trash-2', 13)}</button>` : ''}</div>` : ''}</div>`; }).join('')}
      ${kits.map(([p, v]) => `<div class="kitrow" data-path="${esc(p)}"><div class="kn">${ic('package', 13)} <b>${esc(v.kit.name)}</b>${isStarter(p) ? '' : `<span class="spacer"></span><i class="act" data-libdel title="Remove this kit from the library">${ic('x', 12)}</i>`}</div><div class="muted small">${(v.kit.characters || []).map(c => esc(c.name) + ' (' + esc(c.profile) + ')').join(', ')}</div><button class="ghost" data-add>${ic('plus', 12)} Add to scene</button></div>`).join('')}
      ${!LIB.size ? `<div class="hint">${NATIVE ? 'Your library is empty. Save kits and packs into it, or copy .skit / .sanim files into its folder.' : 'Imported kits and packs appear here for this session.'}</div>` : ''}
      ${hidden ? `<div class="hint">${hidden} pack${hidden > 1 ? 's' : ''} for other rig profiles hidden.</div>` : ''}</div>
    <div class="sect sm" data-doc="packs">${ic('package-open', 13)} Packs <span class="spacer"></span><button class="ghost icb" data-pkprefs title="Install more packs (Preferences ▸ Libraries)">${ic('download', 13)} Get packs…</button></div>
    ${PACKS.list.some(p => showAll || (p.dim || '3d') === VP.dim) ? `<div class="kitlist">${PACKS.list.filter(p => showAll || (p.dim || '3d') === VP.dim).map(p => { const ms = packModels(p), anim = p.kind === 'animations', can = anim && ch && ch.type === 'model';   // the retarget itself checks the humanoid bones
      return `<div class="kitrow" data-pack="${esc(p.id)}"><div class="kn">${ic(anim ? 'film' : 'users', 13)} <b>${esc(p.name)}</b> <span class="muted small">${esc(p.by)} · ${esc(p.license)}</span></div>
        <select data-pkm title="The models in this pack">${ms.map(f => `<option value="${esc(f)}">${esc(f.split('/').pop())}</option>`).join('')}</select>
        <div class="row wrap">${anim ? `<button class="ghost" data-pkapply ${can ? '' : 'disabled'} title="${can ? `Retarget this file's animations onto ${esc(ch.name)} (its humanoid bones are matched by name, like the Mixamo helper)` : 'Select a rigged humanoid model (3D) to retarget onto (2D packs and puppets: use .sanim packs, 2D → 2D)'}">${ic('wand-sparkles', 12)} Apply to ${ch ? esc(ch.name) : 'the selection'}</button>` : ''}<button class="ghost" data-pkadd title="Add this model (with its own animations) to the project">${ic('plus', 12)} Add to project</button>${PHAS.get(p.id) ? `<button class="ghost icb danger" data-pkdel title="Remove the ${PHAS.get(p.id)} animation${PHAS.get(p.id) > 1 ? 's' : ''} of ${esc(p.name)} from ${esc(ch.name)} (Ctrl+Z brings them back)">${ic('trash-2', 13)}</button>` : ''}</div></div>`; }).join('')}</div>`
      : PACKS.list.length ? `<div class="hint">The installed packs are 3D: they show in a 3D project. For 2D characters, the Library has the <b>2D Side-scroller</b> starter (Jump, Fall, Land, Crouch, Attack, Hurt for Spat-like puppets).</div>`
      : `<div class="hint">${NATIVE ? 'No packs yet. <b>Get packs…</b> installs free libraries such as the two Universal Animation Libraries (Starter), KayKit and Kenney characters.' : 'Packs are installed in the desktop app.'}</div>`}</div>`;
  const g = (q) => $(q, host);
  g('[data-prof]') && (g('[data-prof]').onchange = (e) => { checkpoint('Rig profile'); if (e.target.value) ch.profile = e.target.value; else delete ch.profile; markDirty('objects'); });
  g('[data-skit]') && (g('[data-skit]').onclick = () => saveKit([ch]));
  g('[data-sanim]') && (g('[data-sanim]').onclick = () => savePack(ch));
  g('[data-allkit]').onclick = () => saveKit(K.characters()); g('[data-imp]').onclick = importKitFile;
  g('[data-pkprefs]') && (g('[data-pkprefs]').onclick = () => emit('open-prefs', 'packs'));
  $$('[data-pack]', host).forEach(row => { const p = PACKS.list.find(x => x.id === row.dataset.pack), sel = () => $('[data-pkm]', row).value; if (!p) return;
    const add = $('[data-pkadd]', row); add && (add.onclick = async () => { try { const files = await packFiles(p, sel()); const { importFiles } = await import('./io/import.js'); checkpoint('Add from ' + p.name); const r = await importFiles(files); markDirty('objects'); toast(`${p.name}: ${files[0].name} added${r?.made?.length ? '' : ' (nothing new)'}`); } catch (e) { toast(e.message, 'warn'); } });
    const ap = $('[data-pkapply]', row); ap && (ap.onclick = async () => { const c = ch; try { const f = sel(), had = await installedClips(c, p, f); let replace = null;
        if (had.length) { const r = await choose(`${c.name} already has ${had.length} animation${had.length > 1 ? 's' : ''} from “${p.name}”`, `<b>Replace</b> makes them again for ${esc(c.name)}'s current skeleton (for example after adding finger bones; the names stay, so Animation Trees keep working); <b>Keep both</b> adds new copies.`, [['cancel', 'Cancel'], ['keep', 'Keep both'], ['rep', 'Replace', true]]);
          if (!r || r === 'cancel') return; if (r === 'rep') replace = had; }
        ap.disabled = true; ap.textContent = 'Retargeting…'; const files = await packFiles(p, f); const n = await (await import('./rigpanel.js')).importAndRetarget(c, files, true, { floor: true, tag: p.name, tagFile: f, replace }); if (n) toast(`${n} animation${n > 1 ? 's' : ''} from ${p.name} retargeted onto ${c.name}`); } catch (e) { toast(e.message, 'warn'); } render(); });
    const pd = $('[data-pkdel]', row); pd && (pd.onclick = async () => { const had = await installedClips(ch, p); if (!had.length) return;
      if ((await choose(`Remove “${p.name}” from ${ch.name}?`, `${had.length} animation${had.length > 1 ? 's' : ''}: ${had.slice(0, 15).map(a => esc(a.name)).join(', ')}${had.length > 15 ? ` and ${had.length - 15} more` : ''}.<br>Other characters keep theirs. Ctrl+Z brings them back.`, [['cancel', 'Cancel'], ['del', 'Remove', true]])) !== 'del') return;
      const AM = await import('./animmanage.js'); checkpoint('Remove animation pack'); AM.removeCharClips(ch, had); toast(`Removed ${had.length} animation${had.length > 1 ? 's' : ''} of “${p.name}” from ${ch.name}`); render(); });
  });
  $$('[data-slot]', host).forEach(el => el.onclick = (e) => { const c = obj(el.dataset.slot); if (!c) return;
    if (e.target.closest('[data-slotsave]')) { quickSave(c); return; }
    if (SOLO.id === c.id && P.sel?.id === c.id) { setSolo(null); return; } setSolo(c.id); select(c.id); emit('dim-for', c); });
  g('[data-soloall]') && (g('[data-soloall]').onclick = () => setSolo(null));
  g('[data-kexp]') && (g('[data-kexp]').onclick = async () => (await import('./exportui.js')).exportDialog());
  g('[data-ksheet]') && (g('[data-ksheet]').onclick = async () => (await import('./sheetui.js')).spritesheetDialog());
  const missing = chars.filter(c => !thumbOf(c) && (TRIES.set(c.id, (TRIES.get(c.id) || 0) + 1), TRIES.get(c.id) <= 8)); if (missing.length) setTimeout(() => { if (host?.offsetParent && missing.map(c => thumbOf(c, true)).some(Boolean)) render(); }, 600);
  g('[data-all]') && (g('[data-all]').onchange = (e) => { showAll = e.target.checked; render(); });
  g('[data-libopen]') && (g('[data-libopen]').onclick = async () => { await ensureLib(); NATIVE.openPath(libDir); });
  g('[data-libre]') && (g('[data-libre]').onclick = () => scanLib(true));
  $$('[data-apply]', host).forEach(b => b.onclick = async () => { const p = b.closest('[data-path]').dataset.path, bytes = await kitBytes(p), kit = K.readKit(bytes);
    if (ch && K.compat(kit, ch).level !== 'other') await applyPackNow(kit, ch); else await applyPackUI(bytes, ch, kit); });
  g('[data-updpacks]') && (g('[data-updpacks]').onclick = async (e) => { e.currentTarget.disabled = true; await updateCharPacks(ch); });
  $$('[data-libdel]', host).forEach(b => b.onclick = () => libRemove(b.closest('[data-path]').dataset.path));
  $$('[data-unapply]', host).forEach(b => b.onclick = async () => { const p = b.closest('[data-path]').dataset.path; await unapply(K.readKit(await kitBytes(p)), ch); });
  $$('[data-unstarter]', host).forEach(b => b.onclick = async () => { const p = starterPath(b.dataset.unstarter); if (p) await unapply(K.readKit(await kitBytes(p)), ch); });
  $$('[data-applyopt]', host).forEach(b => b.onclick = async () => { const p = b.closest('[data-path]').dataset.path; await applyPackUI(await kitBytes(p), ch); });
  $$('[data-starter]', host).forEach(b => b.onclick = async () => { const p = starterPath(b.dataset.starter); if (!p || !ch) return; b.disabled = true; try { await applyPackNow(K.readKit(await kitBytes(p)), ch); } finally { b.disabled = false; } });
  $$('[data-add]', host).forEach(b => b.onclick = async () => { const p = b.closest('[data-path]').dataset.path; await addKitUI(await kitBytes(p)); });
  if (NATIVE && !lastScan) { lastScan = 1; scanLib(); }
}
// ---------------------------------------------------------------- slot thumbnails: the character alone, front view, rendered once per change
const THUMBS = new Map(), TRIES = new Map();
function ready(o) { const e = entryOf(o); if (!e || (o.type === 'model' && !e.inst) || (o.type === 'sprite' && !e.mesh?.material?.map?.image)) return false; return children(o.id).every(ready); }
export const nodeThumb = (o, make) => thumbOf(o, make);
function thumbOf(c, make) {
  const sig = JSON.stringify([c.name, c.asset, c.piece, c.rig3d?.ver, c.rig3d?.pv, c.applied, c.props?.scale, P.doc.objects.filter(x => x.parent === c.id).map(x => [x.asset, x.follow, x.props?.visible])]);
  const t = THUMBS.get(c.id); if (t?.sig === sig) return t.url; if (!make || !ready(c)) return t?.url || '';
  try { const dim = is2D(c) ? '2d' : '3d', W = 88, box = S.subjectBox(dim, c.id, []), { camera, target } = S.makeCamera(dim, box, { ...S.DEFAULT_CAM, pitch: 8, margin: 0.1 }, 'S', 1);
    const rgba = captureFrame({ dim, camera, w: W, h: W, only: c.id, target, msaa: true, bg: null }), cv = document.createElement('canvas'); cv.width = cv.height = W; cv.getContext('2d').putImageData(new ImageData(rgba, W, W), 0, 0);
    THUMBS.set(c.id, { sig, url: cv.toDataURL() }); return THUMBS.get(c.id).url; } catch { return ''; }
}
async function quickSave(c) {
  try { const bytes = K.makeCharacterKit([c], { name: c.name, withAnims: true }); const p = await keepInLibrary(bytes, c.name, 'skit', true); toast(`${c.name} saved to your kit library${p ? ': ' + p : ''}`); }
  catch (e) { toast(e.message, 'warn'); }
}
// ---------------------------------------------------------------- library
/**
 * A copy of a kit or pack in the library, so it is there in every project and after updating Spatula (the library lives in the data
 * folder, not in the program or the project). Same name and same bytes = already there; same name, other bytes = "name (2)" unless
 * `replace`. Returns the path (desktop) or the name (browser).
 */
async function keepInLibrary(bytes, name, ext, replace = false) {
  const base = safeName(name) || 'kit';
  if (!NATIVE) { const key = base + '.' + ext; let kit; try { kit = K.readKit(bytes); } catch { return null; } const { files, ...head } = kit; void files; LIB.set(key, { kit: head, bytes }); await webPut(key, bytes); render(); return key; }
  await ensureLib(); const sep = libDir.includes('\\') ? '\\' : '/', have = await NATIVE.listDir(libDir).catch(() => []);
  for (let i = 1; i < 100; i++) { const p = libDir + sep + base + (i > 1 ? ` (${i})` : '') + '.' + ext; if (!have.includes(p) || replace) { await NATIVE.writeFile(p, bytes); scanLib(); return p; }
    const old = await NATIVE.readFile(p); if (old.length === bytes.length && old.every((v, j) => v === bytes[j])) return p; }
  return null;
}
// the browser keeps the library in IndexedDB (per site), the desktop program in SpatulaData\Library
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('spatula-library', 1); r.onupgradeneeded = () => r.result.createObjectStore('kits'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function webPut(key, bytes) { try { const db = await idb(); await new Promise((res, rej) => { const t = db.transaction('kits', 'readwrite'); t.objectStore('kits').put(bytes, key); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch { } }
async function webDel(key) { try { const db = await idb(); await new Promise((res, rej) => { const t = db.transaction('kits', 'readwrite'); t.objectStore('kits').delete(key); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch { } }
const isStarter = (p) => ['human', 'spat', '2d', 'side'].some(w => p === starterPath(w));
/** a kit or pack out of the library (desktop: to the Recycle Bin); the projects that used it keep their animations */
async function libRemove(p) {
  const v = LIB.get(p); if (!v) return; if (isStarter(p)) return toast('The starter packs come with Spatula and are put back at every start', 'warn');
  if ((await choose(`Remove “${v.kit.name}” from the library?`, `It is no longer offered in any project${NATIVE ? ' (the file goes to the Recycle Bin)' : ''}. Characters that already have its animations keep them.`, [['cancel', 'Cancel'], ['del', 'Remove', true]])) !== 'del') return;
  try { if (NATIVE) await NATIVE.libRemove(p); else await webDel(p); LIB.delete(p); toast(`Removed “${v.kit.name}” from the library`); render(); } catch (e) { toast('Could not remove it: ' + e.message, 'warn'); }
}
async function webLoad() { try { const db = await idb(); const st = db.transaction('kits').objectStore('kits'), keys = await new Promise(r => { const q = st.getAllKeys(); q.onsuccess = () => r(q.result); }), vals = await new Promise(r => { const q = st.getAll(); q.onsuccess = () => r(q.result); });
  keys.forEach((k, i) => { try { const { files, ...head } = K.readKit(vals[i]); void files; LIB.set(k, { kit: head, bytes: vals[i] }); } catch { } }); if (keys.length) render(); } catch { } }
async function ensureLib() { if (!libDir) { const inf = await info(); libDir = (inf.data || '').replace(/[\\/]+$/, '') + (inf.data?.includes('\\') ? '\\' : '/') + 'Library'; } return libDir; }
async function scanLib(force) {
  if (!NATIVE) return; await ensureLib(); const paths = await NATIVE.listDir(libDir); let changed = false;
  for (const p of [...LIB.keys()]) if (!paths.includes(p)) { LIB.delete(p); changed = true; }
  for (const p of paths.filter(x => /\.(skit|sanim)$/i.test(x))) { const st = await NATIVE.statFile(p); if (!force && LIB.get(p)?.mtime === st.mtime) continue;
    try { const files = unzipSync(await NATIVE.readFile(p), { filter: (f) => f.name === 'kit.json' }); const kit = JSON.parse(strFromU8(files['kit.json'])); LIB.set(p, { kit, mtime: st.mtime }); changed = true; } catch { } }
  if (changed || force) render();
}
const kitBytes = async (p) => LIB.get(p)?.bytes || NATIVE.readFile(p);
// ---------------------------------------------------------------- save
async function writeKit(bytes, name, ext) {
  const file = safeName(name) + '.' + ext;
  if (!NATIVE) { download(new Blob([bytes]), file); await keepInLibrary(bytes, name, ext); return; }
  await ensureLib(); const f = await fileDialog({ mode: 'save', title: ext === 'skit' ? 'Save the character kit' : 'Save the animation pack', name: file, defaultPath: libDir + (libDir.includes('\\') ? '\\' : '/') + file, filters: [[ext === 'skit' ? 'Spatula character kit' : 'Spatula animation pack', [ext]]] });
  if (!f.path) return; await NATIVE.writeFile(f.path, bytes); const inLib = f.path.toLowerCase().startsWith(libDir.toLowerCase());
  if (!inLib) await keepInLibrary(bytes, name, ext); toast('Saved ' + f.path + (inLib ? '' : ' (and a copy in your kit library)')); scanLib();
}
async function saveKit(chars) {
  if (!chars.length) return toast('There are no characters to save', 'warn');
  const r = await ask(chars.length > 1 ? `Save ${chars.length} characters as a kit` : `Save ${chars[0].name} as a kit`, [{ label: 'Kit name', value: chars.length > 1 ? P.doc.name : chars[0].name }, { type: 'check', label: 'Include their animations', value: true }, { type: 'note', label: 'A .skit holds the characters\' nodes, models / pictures and rigs. Add it to any project from the Kits panel or with Import.' }], 'Save…');
  if (!r) return; try { await writeKit(K.makeCharacterKit(chars, { name: r[0], withAnims: r[1] }), r[0], 'skit'); } catch (e) { toast(e.message, 'warn'); }
}
async function savePack(ch) {
  const list = K.animsOf(ch); if (!list.length) return toast(`No animation moves ${ch.name} yet`, 'warn');
  const r = await ask(`Animation pack from ${ch.name}`, [{ label: 'Pack name', value: `${ch.name} animations` }, { type: 'note', label: `Rig profile: ${K.profileOf(ch)}. Characters with this profile get these animations directly; others only by override.` }, ...list.map(a => ({ type: 'check', label: a.name, value: true })), ...(ch.type === 'model' ? [{ type: 'check', label: 'Include the model, so humanoids with other bone names can be retargeted', value: true }] : [])], 'Save…');
  if (!r) return; const picked = list.filter((a, i) => r[1 + i]).map(a => a.name); if (!picked.length) return toast('Pick at least one animation', 'warn');
  try { await writeKit(K.makeAnimPack(ch, { name: r[0], anims: picked, withSource: ch.type === 'model' ? !!r[1 + list.length] : false }), r[0], 'sanim'); } catch (e) { toast(e.message, 'warn'); }
}
// ---------------------------------------------------------------- import / apply
async function importKitFile() {
  const f = await fileDialog({ mode: 'open', title: 'Import a kit or an animation pack', filters: [['Spatula kits and packs', ['skit', 'sanim']]] }); if (f.cancel || f.unsupported) return;
  const bytes = f.file ? new Uint8Array(await f.file.arrayBuffer()) : await NATIVE.readFile(f.path); await openKitBytes(bytes, f.file ? f.file.name : f.path.split(/[\\/]/).pop());
}
/** a .skit / .sanim opened, imported or dropped */
export async function openKitBytes(bytes, name) {
  let kit; try { kit = K.readKit(bytes); } catch (e) { return toast(`${name}: ${e.message}`, 'warn'); }
  keepInLibrary(bytes, kit.name || name.replace(/\.(skit|sanim)$/i, ''), kit.format === 'spatula-kit' ? 'skit' : 'sanim').catch(() => { });   // imported once = in every project from now on
  if (kit.format === 'spatula-kit') return addKitUI(bytes, kit);
  const ch = charOf(selected()); return applyPackUI(bytes, ch, kit);
}
async function addKitUI(bytes, kit) {
  kit ||= K.readKit(bytes); const n = kit.characters?.length || 0, hasAnims = (kit.characters || []).some(c => c.animations?.length);
  const r = hasAnims ? await ask(`Add “${kit.name}” to the scene`, [{ type: 'note', label: `${n} character${n === 1 ? '' : 's'}: ${(kit.characters || []).map(c => c.name).join(', ')}` }, { type: 'check', label: 'With their animations (merged by name: a “Walk” already in the project gets their Walk tracks too)', value: true }], 'Add') : [false];
  if (!r) return; checkpoint('Add kit');
  try { const res = K.importCharacterKit(kit, { withAnims: !!r[0] }); markDirty('objects'); markDirty('anim'); if (res.roots[0]) { select(res.roots[0].id); emit('dim-for', res.roots[0]); }
    toast(`Added ${res.roots.length} character${res.roots.length === 1 ? '' : 's'}${res.anims ? ` and ${res.anims} animation${res.anims === 1 ? '' : 's'}` : ''} from “${kit.name}”`); }
  catch (e) { P.undo.pop(); toast(e.message, 'warn'); }
}
const HAS = new Map();   // library path -> how many of the selected character's clips came from that pack
const PHAS = new Map();  // installed pack id -> the same
// installed packs (Universal Animation Library…): clips retargeted from them carry a.pack / a.packFile (since 1.12); older ones are
// found by the clip names inside the pack's files (read from the .glb's JSON, cached)
const PNAMES = new Map(), READING = new Set();
async function packClipNames(p, f) {
  const k = p.id + '|' + f; if (PNAMES.has(k)) return PNAMES.get(k); let names = new Set();
  try { const [x] = await packFiles(p, f), b = x.bytes; let j = null;
    if (/\.glb$/i.test(f) && b.length > 20) { const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = dv.getUint32(12, true); j = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + n))); }
    else if (/\.gltf$/i.test(f)) j = JSON.parse(new TextDecoder().decode(b));
    names = new Set((j?.animations || []).map(a => a.name).filter(Boolean)); } catch { }
  PNAMES.set(k, names); return names;
}
/** a character's clips from an installed pack (one file of it, or any); quick = only tagged clips and names already read */
async function installedClips(ch, p, f = null, quick = false) {
  const AM = await import('./animmanage.js'), files = f ? [f] : packModels(p), names = new Set();
  for (const x of files) { const k = p.id + '|' + x; if (quick && !PNAMES.has(k)) continue; for (const n of await packClipNames(p, x)) names.add(n); }
  return AM.charClips(ch).filter(a => a.pack ? a.pack === p.name && (!f || !a.packFile || a.packFile === f) : names.has(a.name));
}
/** after a new skeleton (say, finger bones added): make every pack's animations again for it, keeping their names */
export async function updateCharPacks(ch) {
  const AM = await import('./animmanage.js'); let n = 0, packs = 0;
  for (const [, v] of LIB) if (AM.packClips(ch, v.kit).length) { const r = await applyPackNow(v.kit, ch, { ask: false }); if (r) { n += r.names.length; packs++; } }
  for (const p of PACKS.list) if (p.kind === 'animations') for (const f of packModels(p)) { const had = await installedClips(ch, p, f); if (!had.length) continue;
    const files = await packFiles(p, f); const m = await (await import('./rigpanel.js')).importAndRetarget(ch, files, true, { floor: true, tag: p.name, tagFile: f, replace: had }); if (m) { n += m; packs++; } }
  toast(packs ? `${n} animation${n > 1 ? 's' : ''} from ${packs} pack${packs > 1 ? 's' : ''} made again for ${ch.name}'s skeleton` : `${ch.name} has no animations from packs to update`); render(); return n;
}
/** take a pack's clips off a character (other characters keep theirs) */
async function unapply(kit, ch) {
  const AM = await import('./animmanage.js'), had = AM.packClips(ch, kit); if (!had.length) return toast(`${ch.name} has no animations from “${kit.name}”`);
  if ((await choose(`Remove “${kit.name}” from ${ch.name}?`, `${had.length} animation${had.length > 1 ? 's' : ''}: ${had.map(a => esc(a.name)).join(', ')}.<br>Other characters keep theirs. Ctrl+Z brings them back.`, [['cancel', 'Cancel'], ['del', 'Remove', true]])) !== 'del') return;
  checkpoint('Remove animation pack'); AM.removeCharClips(ch, had); toast(`Removed ${had.length} animation${had.length > 1 ? 's' : ''} of “${kit.name}” from ${ch.name}`); render();
}
// the two packs that come with Spatula, by file name (they are in the library from the first start)
const SNAME = { spat: /^(Starter: Spat Cartoon|Spat Starter)/, '2d': /^Starter: 2D Side-scroller/, side: /^Starter: 2D Side-view Humanoid/, human: /^(Starter: Realistic Humanoid|Spatula Starter Humanoid)/ };
const starterPath = (which) => { const file = new RegExp(`spatula-starter-${{ spat: 'spat', '2d': '2d', side: 'side' }[which] || 'humanoid'}\\.sanim$`, 'i'), name = SNAME[which] || SNAME.human;
  return [...LIB.keys()].find(p => file.test(p)) || [...LIB.entries()].find(([, v]) => name.test(v.kit?.name || ''))?.[0]; };
function starterRow(ch) {
  if (ch && ch.type !== 'model' && is2D(ch) && (starterPath('2d') || starterPath('side'))) { const side = !!ch.rig?.bones?.some(b => /^(Thigh|UpperArm)[FB]$/.test(b.name));
    return `<div class="startr" data-doc="starter-packs"><div class="muted small">${ic('film', 12)} Starter animations: one click adds them to ${esc(ch.name)}</div><div class="row wrap">
    ${starterPath('side') ? `<button class="${side ? '' : 'ghost'}" data-starter="side" title="Idle, Walk, Run, Jump, Fall, Land, Crouch, Punch and Hurt for side-view characters made with Auto-rig 2D (Side): bones matched by name">${ic('person-standing', 13)} Side-view humanoid</button>${HAS.get(starterPath('side')) ? `<button class="ghost icb danger" data-unstarter="side" title="Remove these animations from ${esc(ch.name)}">${ic('trash-2', 13)}</button>` : ''}` : ''}
    ${starterPath('2d') ? `<button class="${side ? 'ghost' : ''}" data-starter="2d" title="Side-scroller moves for Spat-like 2D puppets: Jump, Fall, Land, Crouch, Attack, Hurt (bones matched by name)">${ic('footprints', 13)} 2D Side-scroller (Spat)</button>${HAS.get(starterPath('2d')) ? `<button class="ghost icb danger" data-unstarter="2d" title="Remove these animations from ${esc(ch.name)}">${ic('trash-2', 13)}</button>` : ''}` : ''}</div></div>`; }
  if (!ch || ch.type !== 'model' || K.profileOf(ch) !== 'Humanoid' || !(starterPath('human') || starterPath('spat'))) return '';
  return `<div class="startr" data-doc="starter-packs"><div class="muted small">${ic('film', 12)} Starter animations: one click adds them to ${esc(ch.name)}</div><div class="row wrap">
    ${starterPath('human') ? `<button data-starter="human" title="Idle, Walk, Run, Wave and Sit on the Floor with human proportions and natural arms: for realistic characters">${ic('person-standing', 13)} Realistic humanoid</button>${HAS.get(starterPath('human')) ? `<button class="ghost icb danger" data-unstarter="human" title="Remove the realistic starter animations from ${esc(ch.name)}">${ic('trash-2', 13)}</button>` : ''}` : ''}
    ${starterPath('spat') ? `<button class="ghost" data-starter="spat" title="Spat's cartoon Idle, Wave, Walk and Run: big, stylised moves (arms held out)">${ic('party-popper', 13)} Cartoon (Spat)</button>${HAS.get(starterPath('spat')) ? `<button class="ghost icb danger" data-unstarter="spat" title="Remove Spat's cartoon starter animations from ${esc(ch.name)}">${ic('trash-2', 13)}</button>` : ''}` : ''}</div>
    <div class="muted small">Applied before? Pressing again asks to replace them with the current version.</div>
    <button class="ghost" data-updpacks title="After a new skeleton (say, finger bones added): make the animations of every pack ${esc(ch.name)} uses again, for the bones it has now (names stay)">${ic('refresh-cw', 12)} Update pack animations for this skeleton</button></div>`;
}
/** apply a pack to a character with the usual settings (kept on the floor, automatic: humanoids are retargeted) */
async function applyPackNow(kit, tgt, { floor = true, mode = 'auto', ask = true } = {}) {
  // applied before (maybe by an older version): replace those clips, or keep them and add the new ones next to them
  const AM = await import('./animmanage.js'), had = AM.packClips(tgt, kit); let fresh = false;
  if (had.length && ask) { const r = await choose(`${tgt.name} already has ${had.length} animation${had.length > 1 ? 's' : ''} from “${kit.name}”`, `${had.map(a => esc(a.name)).join(', ')}.<br><b>Replace</b> swaps them for the pack's current version; <b>Keep both</b> adds the new ones with new names.`, [['cancel', 'Cancel'], ['keep', 'Keep both'], ['rep', 'Replace', true]]);
    if (!r || r === 'cancel') return null; fresh = r === 'keep'; }
  checkpoint('Apply animation pack');
  try { if (had.length && !fresh) AM.removeCharClips(tgt, had);
    const res = await K.applyPack(kit, tgt, { mode, fresh }); P.doc.current = res.names[0];
    if (floor && tgt.type === 'model') { const e = entryOf(tgt); if (e?.inst) for (const n of res.names) { const a = P.doc.anims.find(x => x.name === n); if (a) R3.groundClip(e, a); } } markDirty('anim'); emit('keys'); toast(`${res.names.length} animation${res.names.length === 1 ? '' : 's'} applied to ${tgt.name} (${res.how === 'retarget' ? 'retargeted' : 'by bone name'}): ${res.names.join(', ')}`); render(); return res; }
  catch (e) { P.undo.pop(); toast('Could not apply the pack: ' + e.message, 'warn'); return null; }
}
async function applyPackUI(bytes, ch, kit) {
  kit ||= K.readKit(bytes); const chars = K.characters(); if (!chars.length) return toast('Add a character to the scene first', 'warn');
  ch ||= chars.find(c => K.compat(kit, c).level === 'ok') || chars[0];
  const opts = chars.map(c => { const k = K.compat(kit, c); return { value: c.id, label: `${c.name} · ${K.profileOf(c)} · ${BADGE[k.level][1]}` }; });
  const r = await ask(`Apply “${kit.name}”`, [{ type: 'note', label: `${kit.animations.length} animation${kit.animations.length === 1 ? '' : 's'} for the ${kit.profile} profile: ${kit.animations.map(a => a.name).join(', ')}` },
    { type: 'select', label: 'Character', value: ch.id, options: opts }, { type: 'check', label: 'Keep on the floor (3D: no floating or sinking; the rest of the pose stays as it is)', value: true },
    { type: 'select', label: 'How', value: 'auto', options: [{ value: 'auto', label: 'Automatic (direct when the bones fit, otherwise retarget humanoids)' }, { value: 'names', label: 'Override: copy by bone name' }, { value: 'retarget', label: 'Override: retarget (humanoids, needs the pack\'s model)' }] }], 'Apply');
  if (!r) return; const tgt = obj(r[0]), floor = r[1], mode = r[2]; const c = K.compat(kit, tgt);
  if (c.level === 'other' && mode === 'auto') { const ok = await ask('Different rig profile', [{ type: 'note', label: `This pack was made for ${kit.profile} characters and ${tgt.name} is ${K.profileOf(tgt)}. Apply it anyway by bone name (${Math.round(c.coverage * 100)}% of its bones exist on ${tgt.name})?` }], 'Apply anyway'); if (!ok) return; }
  await applyPackNow(kit, tgt, { floor, mode });
}
export { scanLib as rescanLibrary };
