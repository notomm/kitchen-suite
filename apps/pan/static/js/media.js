// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Getting sounds into Pan: files from the computer, the online libraries (Freesound, Wikimedia Commons),
// kits, and the project's own audio ("Files" tab). Also resolves anything dropped on the Mixer or Quick FX.
import { $, $$, esc, api, jget, toast, ask, SET, setSetting, menu } from './ui.js';
import { ASSETS, addFileAsset, usedAssets, P, checkpoint, markDirty, DEFAULT_PREFS, newId } from './project.js';
import { AUDIO_EXT } from './audio/codec.js';
import { busy, engine } from './audio/shared.js';
import { ic } from './icons.js';
import * as Kits from './kits.js';

export const fmtDur = (s) => s == null ? '' : s < 60 ? s.toFixed(s < 10 ? 1 : 0) + ' s' : Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
let onAssetsChange = () => { };
export const onFilesChanged = (f) => { onAssetsChange = f; };

/** Files from the computer -> asset ids (unsupported files are reported, not thrown). */
export async function importFiles(files, opts = {}) {
  const ids = [], bad = [];
  const list = [...files].filter(f => AUDIO_EXT.test(f.name) || f.type.startsWith('audio/'));
  if (!list.length) { toast('No audio files there (WAV, MP3, OGG, FLAC, AIFF, M4A…)', 'warn'); return ids; }
  const done = list.length > 1 || list[0].size > 4e6 ? busy('Importing audio…', list.map(f => f.name).slice(0, 4).join(', ') + (list.length > 4 ? '…' : '')) : () => { };
  try {
    for (const f of list) {
      try { ids.push(await addFileAsset(new Uint8Array(await f.arrayBuffer()), f.name, { source: 'file' })); }
      catch (e) { bad.push(f.name + ': ' + e.message); }
    }
  } finally { done(); }
  if (bad.length) toast(bad.join('\n'), 'warn');
  if (ids.length && !opts.noPrompt) await rawPrompt(ids, 'imported file');
  return ids;
}

/** Ask whether the raw (unedited) sounds should also go into the kit: normal folder, Ignore folder, or not at all.
 *  The answer can be remembered per project ("don't ask again"); a new project always asks again. */
export async function rawPrompt(ids, what = 'sound') {
  if (!ids.length || !P.doc) return; const pr = (P.doc.prefs ||= DEFAULT_PREFS()); let choice = pr.rawDefault || 'kit';
  if (pr.rawPrompt !== false) {
    const res = await new Promise((resolve) => {
      const m = $('#askModal'), n = ids.length;
      m.innerHTML = `<div class="mini" data-doc="ignore-folder"><b>Keep the raw ${esc(what)}${n > 1 ? 's' : ''} in your kit?</b>
        <div class="muted">The original, unedited audio${n > 1 ? ` (${n} files)` : ''} can also be kept in the open kit${Kits.KIT ? ` “${esc(Kits.KIT.name)}”` : ' (a kit is created for this project)'}.</div>
        <label class="chk"><input type="radio" name="rw" value="kit" ${choice === 'kit' ? 'checked' : ''}> <span><b>Add to the kit</b> — exported with the kit</span></label>
        <label class="chk"><input type="radio" name="rw" value="ignore" ${choice === 'ignore' ? 'checked' : ''}> <span><b>Add to the kit's Ignore folder</b> — kept in the kit and the project, never exported</span></label>
        <label class="chk"><input type="radio" name="rw" value="none" ${choice === 'none' ? 'checked' : ''}> <span><b>Don't add</b> — keep it only in this project (Files tab)</span></label>
        <label class="chk" style="margin-top:6px"><input type="checkbox" id="rwNo"> <span>Don't show this again in this project <span class="muted">(Preferences ▸ This project turns it back on)</span></span></label>
        <div class="row end"><button class="primary" data-ok>OK</button></div></div>`;
      m.classList.add('open');
      const done = (v) => { m.classList.remove('open'); m.innerHTML = ''; resolve(v); };
      $('[data-ok]', m).onclick = () => done({ c: $('input[name=rw]:checked', m).value, stop: $('#rwNo', m).checked });
      m.onkeydown = (e) => { if (e.key === 'Escape') done({ c: 'none', stop: false }); if (e.key === 'Enter') $('[data-ok]', m).click(); };
    });
    choice = res.c; if (res.stop) { pr.rawPrompt = false; pr.rawDefault = choice; markDirty(); }
  }
  if (choice === 'none') return;
  try { await Kits.addAssets(ids, choice); toast(`Raw ${what}${ids.length > 1 ? 's' : ''} added to ${choice === 'ignore' ? 'the Ignore folder of ' : ''}“${Kits.KIT.name}”`); }
  catch (e) { toast(e.message, 'warn'); }
}
export function pickFiles(multiple = true) {
  return new Promise((resolve) => { const i = $('#audioFile'); i.multiple = multiple; i.value = ''; i.onchange = () => resolve([...i.files]); i.click(); });
}

/** A kit sound -> asset id (cries/voices are rendered at 44.1 kHz; audio sounds are copied). */
export async function kitSoundToAsset(node) {
  const s = node.sound;
  if (s.kind === 'midi') { const id = newId('m'); P.doc.midis[id] = { id, name: node.name, beats: s.midi.beats, notes: JSON.parse(JSON.stringify(s.midi.notes)), instrument: s.instrument || null }; return { midi: id }; }
  if (s.kind === 'audio') {
    const r = await api(`/api/kit/media?kit=${encodeURIComponent(s.kit)}&m=${encodeURIComponent(s.media)}`);
    return addFileAsset(new Uint8Array(await r.arrayBuffer()), node.name + '.wav', { ...(s.meta || {}), source: s.meta?.source || 'kit' });
  }
  const r = await api('/api/export/render', { sound: s, options: { sample_rate: 44100, normalize: true, peak_db: -1 } });
  return addFileAsset(new Uint8Array(await r.arrayBuffer()), node.name + '.wav', { source: 'pan-' + s.kind, patch: s });
}
export async function libraryToAsset(item) {
  const done = busy('Downloading…', item.name);
  try {
    const r = await api('/api/library/fetch?url=' + encodeURIComponent(item.file));
    const id = await addFileAsset(new Uint8Array(await r.arrayBuffer()), item.name.replace(/\.[a-z0-9]+$/i, '') + '.' + (item.ext || 'mp3'),
      { source: item.source, author: item.author, license: item.license, license_url: item.license_url, url: item.url });
    done(); await rawPrompt([id], 'download'); return id;
  } finally { done(); }
}

export const DRAG_TYPES = ['application/x-pan-asset', 'application/x-pan-kit', 'application/x-pan-lib', 'Files'];
export const canDrop = (dt) => [...(dt?.types || [])].some(t => DRAG_TYPES.includes(t));
/** Anything dropped -> list of asset ids. */
export async function resolveDrop(dt) {
  try {
    if (dt.types.includes('application/x-pan-asset')) return [dt.getData('application/x-pan-asset')];
    if (dt.types.includes('application/x-pan-kit')) {
      const { node } = JSON.parse(dt.getData('application/x-pan-kit')); const n = Kits.KIT && Kits.find(Kits.KIT.root, node)?.node;
      if (!n) return [];
      if (n.type === 'folder') { const ids = []; const walk = async (ns) => { for (const x of ns) { if (x.type === 'folder') await walk(x.children); else ids.push(await kitSoundToAsset(x)); } }; const done = busy('Rendering kit sounds…'); try { await walk(n.children); } finally { done(); } return ids; }
      const done = busy('Rendering…', n.name); try { return [await kitSoundToAsset(n)]; } finally { done(); }
    }
    if (dt.types.includes('application/x-pan-lib')) return [await libraryToAsset(JSON.parse(dt.getData('application/x-pan-lib')))];
    if (dt.files?.length) return importFiles(dt.files);
  } catch (e) { toast(e.message, 'warn'); }
  return [];
}

// ---------------------------------------------------------------- "Files" tab: the project's audio
let preview = null;
async function play(id) {
  await engine.init(); stopPreview(); const a = ASSETS.get(id); if (!a) return;
  const s = engine.ctx.createBufferSource(); s.buffer = a.buffer; s.connect(engine.out); s.start(); preview = s;
}
export function stopPreview() { if (preview) { try { preview.stop(); } catch { } preview = null; } if (libAudio) { libAudio.pause(); libAudio = null; } }
export function renderFiles() {
  const el = $('#filesList'); if (!el) return; const used = usedAssets();
  const list = [...ASSETS.values()];
  el.innerHTML = list.length ? list.map(a => `<div class="frow" draggable="true" data-id="${a.id}" title="Drag onto a track or into Quick FX${a.meta?.license ? ' · ' + esc(a.meta.license) + (a.meta.author ? ' by ' + esc(a.meta.author) : '') : ''}">
      <i class="act" data-a="play" title="Listen">${ic('play', 13)}</i><span class="nm">${esc(a.name)}</span><span class="muted">${fmtDur(a.duration)}</span>${a.meta?.license ? `<span class="chip">${esc(a.meta.license)}</span>` : ''}
      <i class="act" data-a="menu" title="More…">⋯</i></div>`).join('')
    : '<div class="empty" style="padding:8px">No audio in this project yet. Import files, record, or drag sounds from Kits and Library.</div>';
  $$('.frow', el).forEach(r => {
    const id = r.dataset.id;
    r.ondragstart = (e) => { e.dataTransfer.setData('application/x-pan-asset', id); e.dataTransfer.effectAllowed = 'copy'; };
    $('[data-a=play]', r).onclick = () => play(id);
    $('[data-a=menu]', r).onclick = (e) => { const b = e.currentTarget.getBoundingClientRect(); menu({ clientX: b.left, clientY: b.bottom }, [
      ['Open in Quick FX', () => window.pan?.openInQfx(id)], ['Add to the Mixer (new track)', () => window.pan?.addToMixer([id])], ['Rename…', async () => { const v = await ask('Rename', [{ label: 'Name', value: ASSETS.get(id).name }]); if (v?.[0]) { ASSETS.get(id).name = v[0]; renderFiles(); } }],
      null, ['Remove from project', () => { ASSETS.delete(id); renderFiles(); }, '', used.has(id)]]); };
  });
  onAssetsChange();
}
export function wireFiles() {
  $('#filesImport').onclick = async () => { const ids = await importFiles(await pickFiles()); if (ids.length) toast(`${ids.length} file${ids.length > 1 ? 's' : ''} added to the project`); };
  const el = $('#filesList');
  el.ondragover = (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
  el.ondrop = async (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); await importFiles(e.dataTransfer.files); };
}

// ---------------------------------------------------------------- "Library" tab: online sound libraries
let libState = { src: 'freesound', q: '', page: 1, results: [], next: false }, libAudio = null;
export function renderLibrary() {
  const el = $('#tab-library'); if (!el) return;
  const s = libState, needKey = s.src === 'freesound' && !SET.freesound_key;
  el.innerHTML = `<div class="sect" style="margin-top:2px" data-doc="library">Sound library</div>
    <div class="row"><select id="libSrc" title="Where to search. Freesound has the most sound effects (free key needed); Wikimedia Commons needs no key.">
      <option value="freesound" ${s.src === 'freesound' ? 'selected' : ''}>Freesound</option><option value="commons" ${s.src === 'commons' ? 'selected' : ''}>Wikimedia Commons</option></select></div>
    ${needKey ? `<div class="keybox" data-doc="library"><b>Freesound needs a free API key</b><span>1. Make a free account and get a key at <a href="https://freesound.org/apiv2/apply" target="_blank" rel="noopener">freesound.org/apiv2/apply</a><br>2. Paste the key here:</span>
      <div class="row"><input id="fsKey" placeholder="your Freesound API key"><button id="fsSave" class="primary">Save</button></div></div>` : `
    <div class="row"><input id="libQ" placeholder="search: thunder, footsteps, laser…" value="${esc(s.q)}" title="Search the library (Enter)"><button id="libGo" class="icb">${ic('search', 14)}</button></div>
    ${s.src === 'freesound' ? `<label class="chk" title="Only sounds you can use anywhere without credit"><input type="checkbox" id="libCc0" ${SET.lib_cc0 ? 'checked' : ''}> CC0 only (no credit needed)</label><label class="chk" title="Short sounds are usually sound effects"><input type="checkbox" id="libShort" ${SET.lib_short !== false ? 'checked' : ''}> Shorter than 30 s</label>` : ''}
    <div id="libRes" class="libres">${s.results.map((r, i) => `<div class="lrow" draggable="true" data-i="${i}" title="${esc(r.name)} — by ${esc(r.author)} · ${esc(r.license)}. Drag onto a track or into Quick FX; ＋ adds it to the project.">
      <i class="act" data-a="play" title="Listen">${ic('play', 13)}</i><div class="ln"><span class="nm">${esc(r.name)}</span><span class="muted">${esc(r.author)}${r.duration ? ' · ' + fmtDur(r.duration) : ''}</span></div><span class="chip ${/CC0|Public/i.test(r.license) ? 'live' : ''}">${esc(r.license)}</span><i class="act" data-a="add" title="Add to the project (Files)">${ic('plus', 13)}</i></div>`).join('') || `<div class="empty" style="padding:6px 2px">${s.q ? 'Nothing found.' : 'Search for a sound. Results are free to use under their licence; Pan keeps the author and licence with the sound so you can credit it.'}</div>`}
    ${s.next ? '<button id="libMore" class="big">More results</button>' : ''}</div>`}
    <p class="hint">Previews from Freesound are high-quality MP3s. Respect each sound's licence: CC BY needs credit, NC means no commercial use.</p>`;
  $('#libSrc').onchange = (e) => { libState = { src: e.target.value, q: s.q, page: 1, results: [], next: false }; renderLibrary(); if (libState.q) search(); };
  if (needKey) { $('#fsSave').onclick = async () => { const k = $('#fsKey').value.trim(); if (!k) return; await setSetting('freesound_key', k); renderLibrary(); }; return; }
  $('#libGo').onclick = () => { libState.q = $('#libQ').value.trim(); libState.page = 1; libState.results = []; search(); };
  $('#libQ').onkeydown = (e) => { if (e.key === 'Enter') $('#libGo').click(); };
  $('#libCc0') && ($('#libCc0').onchange = (e) => setSetting('lib_cc0', e.target.checked));
  $('#libShort') && ($('#libShort').onchange = (e) => setSetting('lib_short', e.target.checked));
  $('#libMore') && ($('#libMore').onclick = () => { libState.page++; search(true); });
  $$('.lrow', el).forEach(r => {
    const it = s.results[+r.dataset.i];
    r.ondragstart = (e) => { e.dataTransfer.setData('application/x-pan-lib', JSON.stringify(it)); e.dataTransfer.effectAllowed = 'copy'; };
    $('[data-a=play]', r).onclick = () => { stopPreview(); libAudio = new Audio('/api/library/fetch?url=' + encodeURIComponent(it.file)); libAudio.play().catch(e => toast("Can't play this preview: " + e.message, 'warn')); };
    $('[data-a=add]', r).onclick = async () => { try { await libraryToAsset(it); toast(`“${it.name}” added to the project (Files tab)`); } catch (e) { toast(e.message, 'warn'); } };
  });
}
async function search(more = false) {
  const s = libState; if (!s.q) return;
  $('#libRes') && ($('#libRes').innerHTML = '<div class="muted" style="padding:6px">searching…</div>');
  try {
    const r = await (await fetch(`/api/library/search?src=${s.src}&q=${encodeURIComponent(s.q)}&page=${s.page}&cc0=${SET.lib_cc0 ? 1 : 0}&maxdur=${SET.lib_short !== false ? 30 : 0}`)).json();
    if (r.error === 'freesound-key') { await setSetting('freesound_key', ''); toast('Freesound did not accept the API key. Paste it again.', 'warn'); renderLibrary(); return; }
    if (r.error) throw new Error(r.error);
    s.results = more ? s.results.concat(r.results) : r.results; s.next = r.next;
  } catch (e) { toast(e.message, 'warn'); }
  renderLibrary();
}
