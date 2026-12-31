// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pan projects (.pan files): the mixer session, the Quick FX sound, the Cries and Voice sounds and all the audio they use,
// zipped into one file. Save / Save As / Open / recent files / start screen / crash recovery / undo.
import { ic } from './icons.js';
import * as K from '/kitchen-ui/kitchen-ui.js';
import { $, $$, esc, api, jget, jpost, toast, ask, confirmBox, SET, setSetting, openDocs, saveChangesDialog, fileDialog } from './ui.js';
import { decodeAudio, encodeWav, makeZip, readZip, peaks as mkPeaks, reversed, SR } from './audio/codec.js';

export const P = { doc: null, path: null, dirty: false, startup: null };
export const ASSETS = new Map();
let app = null;                          // hooks set by app.js
export const bindApp = (a) => { app = a; };
const uid = (p = 'a') => p + Math.random().toString(36).slice(2, 10);
export const newId = uid;

export function emptyMixer() {
  return { bpm: 120, sig: 4, tracks: [newTrack('Audio 1', 0)], master: { vol: 0, pan: 0, fx: [] }, buses: [], loop: { on: false, a: 0, b: 8 }, metro: false, zoom: 60, th: 72, snap: 'beat', pos: 0 };
}
export const COLORS = ['#5ebf56', '#56a3c1', '#e0a33a', '#c36bd6', '#e06a5a', '#4fc7b0', '#d6c74f', '#8a8ff0'];
export function newTrack(name, i = 0, type = 'audio', instrument = null) { return { id: uid('t'), type, name, color: COLORS[i % COLORS.length], vol: 0, pan: 0, mute: false, solo: false, arm: false, monitor: false, inCh: 0, fx: [], clips: [], ...(type === 'midi' ? { instrument } : {}) }; }
export const DEFAULT_PREFS = () => ({ rawPrompt: true, rawDefault: 'kit' });
export function newDoc(name = 'Untitled') {
  return { format: 'pan-project', version: 2, name, created: Date.now(), mixer: emptyMixer(), qfx: { asset: null, chain: [], amount: 1, rate: 1, reverse: false, gain: 0, sel: null }, synth: {}, midis: {}, midiEdit: null, prefs: DEFAULT_PREFS(), kits: [], workspace: 'voice' };
}

// ---------------------------------------------------------------- assets
export const assetOf = (id) => ASSETS.get(id);
function wrap(a) {
  a.peaks = mkPeaks(a.buffer); a.duration = a.buffer.duration;
  let rev = null; a.rev = () => (rev ||= reversed(a.buffer)); return a;
}
/** Add an encoded file (wav/mp3/...). Returns the asset id. */
export async function addFileAsset(bytes, name, meta = {}, id = null) {
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] || 'wav').toLowerCase();
  const buffer = await decodeAudio(bytes, name);
  const a = wrap({ id: id || uid(), name: name.replace(/\.[a-z0-9]+$/i, ''), ext, bytes: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), buffer, meta });
  ASSETS.set(a.id, a); app?.assetsChanged(); return a.id;
}
/** Add a rendered/recorded AudioBuffer (stored as WAV). */
export function addBufferAsset(buffer, name, meta = {}, bits = 16) {
  const a = wrap({ id: uid(), name, ext: 'wav', bytes: encodeWav(buffer, bits), buffer, meta });
  ASSETS.set(a.id, a); app?.assetsChanged(); return a.id;
}
export function usedAssets(doc = P.doc) {
  const u = new Set(); for (const t of doc.mixer.tracks) for (const c of t.clips) u.add(c.asset);
  if (doc.qfx?.asset) u.add(doc.qfx.asset);
  const inst = (i) => { if (i?.source?.asset) u.add(i.source.asset); };
  for (const t of doc.mixer.tracks) { inst(t.instrument); if (t.vstRender?.asset) u.add(t.vstRender.asset); for (const c of t.clips) if (c.edit?.src?.asset) u.add(c.edit.src.asset); }
  for (const m of Object.values(doc.midis || {})) inst(m.instrument);
  for (const x of Object.values(doc.plugins || {})) for (const id of x?.assets || []) u.add(id);      // a plug-in lists the audio it needs, so it is saved even while the plug-in is off
  return u;
}

// ---------------------------------------------------------------- dirty / title / undo
export function markDirty() { if (!P.dirty) { P.dirty = true; updateTitle(); } scheduleRecovery(); }
export function updateTitle() {
  const name = P.doc?.name || 'Untitled', file = P.path ? P.path.replace(/^.*[\\/]/, '') : '';
  document.title = (P.dirty ? '* ' : '') + 'Pan — ' + name;
  const c = $('#colName'); if (c) { c.innerHTML = '<b>' + esc(name) + '</b>' + (file ? ' · ' + esc(file) : ''); c.title = P.path ? 'Project file: ' + P.path : 'Not saved to a file yet: press Save (Ctrl+S) to choose a name and place'; }
  const st = $('#saveState'); if (st) { st.textContent = P.dirty ? (P.path ? '● unsaved changes' : '● not saved yet') : (P.path ? 'saved' : ''); st.classList.toggle('dirty', P.dirty); }
}
const UNDO = [], REDO = [];
const snap = () => JSON.stringify({ mixer: P.doc.mixer, qfx: P.doc.qfx, midis: P.doc.midis, plugins: P.doc.plugins || {} });
/** Call BEFORE changing the project. */
export function checkpoint() { UNDO.push(snap()); if (UNDO.length > 80) UNDO.shift(); REDO.length = 0; markDirty(); }
export function undo() { if (!UNDO.length) return toast('Nothing to undo'); REDO.push(snap()); Object.assign(P.doc, JSON.parse(UNDO.pop())); markDirty(); app?.docChanged('undo'); }
export function redo() { if (!REDO.length) return toast('Nothing to redo'); UNDO.push(snap()); Object.assign(P.doc, JSON.parse(REDO.pop())); markDirty(); app?.docChanged('undo'); }

// ---------------------------------------------------------------- serialize
export async function toZip(doc = P.doc) {
  app?.collect(doc);
  const used = usedAssets(doc), files = [], assets = {};
  for (const id of used) { const a = ASSETS.get(id); if (!a) continue; const path = `media/${id}.${a.ext}`; assets[id] = { name: a.name, file: path, meta: a.meta || {} }; files.push({ path, data: a.bytes }); }
  // the kits used by this project travel inside the .pan (with their audio)
  for (const kid of doc.kits || []) { try { const r = await fetch('/api/kit/pack?id=' + encodeURIComponent(kid)); if (r.ok) files.push({ path: `kits/${kid}.zip`, data: new Uint8Array(await r.arrayBuffer()) }); } catch { } }
  const json = JSON.stringify({ ...doc, assets, saved: Date.now(), app: 'Pan' }, null, 1);
  return new Uint8Array(await makeZip([{ path: 'project.json', data: json }, ...files]).arrayBuffer());
}
export async function fromZip(bytes, path = null) {
  const z = readZip(bytes); if (!z['project.json']) throw new Error('This is not a Pan project');
  const doc = JSON.parse(new TextDecoder().decode(await z['project.json']()));
  if (doc.format !== 'pan-project') throw new Error('This is not a Pan project');
  ASSETS.clear(); const missing = [];
  for (const [id, a] of Object.entries(doc.assets || {})) {
    try { const f = z[a.file]; if (!f) throw 0; await addFileAsset(await f(), a.name + '.' + a.file.split('.').pop(), a.meta, id); ASSETS.get(id).name = a.name; }
    catch { missing.push(a.name); }
  }
  delete doc.assets;
  for (const [name, f] of Object.entries(z)) if (/^kits\/[a-z0-9_-]+\.zip$/.test(name)) { try { await fetch('/api/kit/unpack', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: await f() }); } catch { } }
  const base = newDoc(doc.name); P.doc = { ...base, ...doc, mixer: { ...base.mixer, ...doc.mixer }, qfx: { ...base.qfx, ...doc.qfx }, prefs: { ...DEFAULT_PREFS(), ...(doc.prefs || {}) }, midis: doc.midis || {}, kits: doc.kits || [] };
  for (const t of P.doc.mixer.tracks) { t.type ||= 'audio'; t.inCh ??= 0; }
  P.path = path; P.dirty = false; UNDO.length = 0; REDO.length = 0; updateTitle(); app?.docChanged('load');
  if (missing.length) toast('Some audio could not be read: ' + missing.join(', '), 'warn');
  import('./plugins.js').then(m => m.warnMissing()).catch(() => { });
}

// ---------------------------------------------------------------- save / open
async function pickSavePath() {
  const name = (P.doc.name || 'Untitled').replace(/[<>:"/\\|?*]/g, '_') + '.pan';
  const r = await fileDialog({ mode: 'save', name, title: 'Save Pan project', dir: P.path ? P.path.replace(/[\\/][^\\/]*$/, '') : '', filters: [['Pan project', ['pan']]] });
  if (r.unsupported) {                       // no native dialog here: ask for the place in Pan
    const v = await ask('Save project as', [{ label: 'File (full path, ending in .pan)', value: (r.default_dir + '/' + name).replace(/\\/g, '/') }], 'Save');
    return v && v[0].trim() ? (v[0].trim().endsWith('.pan') ? v[0].trim() : v[0].trim() + '.pan') : null;
  }
  return r.cancel ? null : r.path;
}
export async function save(as = false) {
  let path = P.path;
  if (!path || as) { path = await pickSavePath(); if (!path) return false; P.doc.name = path.replace(/^.*[\\/]/, '').replace(/\.pan$/i, ''); }
  try {
    const bytes = await toZip();
    const r = await (await fetch('/api/project/write?path=' + encodeURIComponent(path), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes })).json();
    if (r.error) throw new Error(r.error);
    P.path = r.path; P.dirty = false; updateTitle(); toast(`Saved ${P.doc.name}.pan (${Math.max(1, Math.round(r.size / 1024))} KB)`); return true;
  } catch (e) { toast('Could not save: ' + e.message, 'warn'); return false; }
}
/** before switching to another project: Save / Don't save / Cancel, like Whisk (true = go on) */
export async function confirmLeave(verb = 'opening another project') {
  if (!P.dirty || !hasContent()) return true;
  const r = await saveChangesDialog(P.doc.name || 'Untitled', verb);
  if (r === 'cancel') return false; if (r === 'save') return save();
  try { await writeRecoveryNow?.(); } catch { } P.dirty = false; return true;
}
let writeRecoveryNow = null;
export const hasContent = () => P.doc.mixer.tracks.some(t => t.clips.length) || P.doc.qfx.asset || Object.keys(P.doc.midis || {}).length || (P.doc.kits || []).length || P.touchedSynth || Object.values(P.doc.plugins || {}).some(x => x?.assets?.length);
export function linkKit(id) { if (id && P.doc && !P.doc.kits.includes(id)) { P.doc.kits.push(id); markDirty(); } }
export async function openPath(path) {
  try { const r = await api('/api/project/read', { path }); await fromZip(new Uint8Array(await r.arrayBuffer()), path); toast('Opened ' + P.doc.name); return true; }
  catch (e) { toast(e.message, 'warn'); return false; }
}
export async function openDialog() {
  if (!(await confirmLeave())) return;
  const r = await fileDialog({ mode: 'open', title: 'Open Pan project', filters: [['Pan project', ['pan']]] });
  if (r.unsupported) { $('#panFile').click(); return; }     // fall back to the browser's file picker
  if (r.path) await openPath(r.path);
}
export async function openFileObject(file) {
  if (!(await confirmLeave())) return;
  try { await fromZip(new Uint8Array(await file.arrayBuffer()), null); P.doc.name = file.name.replace(/\.pan$/i, ''); updateTitle(); toast('Opened ' + file.name + ' — use Save As to choose where it is saved'); }
  catch (e) { toast(e.message, 'warn'); }
}
export function newProject(ws = 'mix', name = 'Untitled') {
  ASSETS.clear(); P.doc = newDoc(name); P.doc.workspace = ws; P.path = null; P.dirty = false; UNDO.length = 0; REDO.length = 0; updateTitle(); app?.docChanged('new');
}

// ---------------------------------------------------------------- recovery (autosave of unsaved work)
let recT = null;
export async function writeRecovery() { if (!hasContent()) return; const bytes = await toZip(); await fetch(`/api/project/recovery?name=${encodeURIComponent(P.doc.name)}&path=${encodeURIComponent(P.path || '')}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes }); }
writeRecoveryNow = writeRecovery;
function scheduleRecovery() {
  if (SET.autosave === false) return; clearTimeout(recT);
  recT = setTimeout(async () => {
    if (!P.dirty || !hasContent()) return;
    try { const bytes = await toZip(); await fetch(`/api/project/recovery?name=${encodeURIComponent(P.doc.name)}&path=${encodeURIComponent(P.path || '')}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes }); } catch { }
  }, 45000);
}
async function recover() {
  const r = await api('/api/project/recovery'); const rec = P.startup?.recovery;
  await fromZip(new Uint8Array(await r.arrayBuffer()), rec?.path || null); P.dirty = true; updateTitle(); toast('Recovered your last session — save it to keep it');
}

// ---------------------------------------------------------------- start screen
const TEMPLATES = [
  ['voice', 'Voice', 'Text-to-speech voices', 'mic-vocal'], ['sfx', 'Sound effects', 'Coins, lasers, explosions…', 'tb-boom'], ['qfx', 'Quick FX', 'Effect one sound fast', 'sparkles'],
  ['midi', 'MIDI / music', 'Notes, instruments, generator', 'piano'], ['mix', 'Mixer project', 'Tracks, recording, layering', 'sliders-horizontal'], ['cry', 'Creature cries', 'Animal sounds', 'paw-print']];
export async function openStart() {
  const s = P.startup = await jget('/api/startup'); const m = $('#splash');
  K.reportRecent((s.recent || []).filter((r) => r.exists).map((r) => ({ path: r.path, name: r.name, time: r.time })));   // for the Kitchen Suite Manager
  const ago = (t) => { const d = (Date.now() / 1000 - t) / 86400; return d < 1 ? 'today' : d < 2 ? 'yesterday' : Math.round(d) + ' days ago'; };
  m.innerHTML = `<div class="splash" data-doc="projects"><div class="l"><div class="brand"><img src="/static/assets/icon.svg" alt=""><div><b>Pan</b><br><span>sound effects, voices and mixing for games</span></div></div>
    <div class="sect">New project</div><div class="tpl">${TEMPLATES.map(([k, n, d, i]) => `<button data-tpl="${k}" title="Start a new project in the ${esc(n)} workspace"><i class="big">${ic(i, 28)}</i><b>${esc(n)}</b><i>${esc(d)}</i></button>`).join('')}</div>
    <div class="row wrap"><button id="spOpen" title="Open a .pan project (Ctrl+O)">Open…</button><button id="spDaw" title="Bring in an Ableton Live, Logic Pro or GarageBand project (simplified)">Import Ableton / Logic / GarageBand…</button><button id="spDocs">Manual</button><button id="spTour" title="A two-minute guided tour of Pan">Take the tour</button></div>
    <div class="dropzone" id="spDrop" title="Drop a .pan project, or audio files to start a mixer project with them"><b>Drop files here</b><span>a .pan project, or audio files (WAV, MP3, OGG, FLAC, AIFF…)</span></div>
    <label class="chk" style="margin-top:12px"><input type="checkbox" id="spShow" ${SET.show_start !== false ? 'checked' : ''}> Show this window at startup</label></div>
    <div class="r">${s.recovery ? `<button class="primary" id="spRec" style="text-align:left;margin-bottom:6px" title="Reopen the work from the last session, including changes that were never saved">${ic('rotate-ccw', 14)} Recover last session<br><span style="font-size:11px;opacity:.85">${esc(s.recovery.name)} · ${esc(new Date(s.recovery.time * 1000).toLocaleString())}</span></button>` : ''}
    <div class="sect" style="margin-top:0">Recent projects</div><div class="recent">${s.recent.map(r => `<div class="rrow ${r.exists ? '' : 'gone'}"><button data-rf="${esc(r.path)}" ${r.exists ? '' : 'disabled'} title="${esc(r.path)}"><b>${esc(r.name)}</b><span>${r.exists ? esc(r.dir) + ' · ' + ago(r.time) : 'moved or deleted'}</span></button><i data-rx="${esc(r.path)}" title="Remove from this list">✕</i></div>`).join('') || '<div class="muted">Projects you save appear here.</div>'}</div>
    <div class="row end" style="margin-top:auto"><button class="primary" data-x title="Close and keep working (Esc)">Close</button></div></div></div>`;
  m.classList.add('open');
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
  $('[data-x]', m).onclick = close; m.onmousedown = (e) => { if (e.target === m) close(); }; m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $$('[data-tpl]', m).forEach(b => b.onclick = async () => { if (!(await confirmLeave())) return; close(); newProject(b.dataset.tpl); });
  $$('[data-rf]', m).forEach(b => b.onclick = async () => { if (!(await confirmLeave())) return; if (await openPath(b.dataset.rf)) close(); });
  $$('[data-rx]', m).forEach(x => x.onclick = async () => { await jpost('/api/recent/remove', { path: x.dataset.rx }); openStart(); });
  $('#spOpen').onclick = async () => { close(); await openDialog(); };
  $('#spDaw').onclick = () => { close(); app?.importDaw(); };
  $('#spTour').onclick = () => { close(); app?.tour?.(); };
  $('#spDocs').onclick = () => openDocs('projects');
  $('#spShow').onchange = (e) => setSetting('show_start', e.target.checked);
  $('#spRec') && ($('#spRec').onclick = async () => { close(); await recover(); });
  const dz = $('#spDrop');
  dz.onclick = () => $('#panFile').click();
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = async (e) => {
    e.preventDefault(); e.stopPropagation(); dz.classList.remove('over'); const files = [...e.dataTransfer.files]; if (!files.length) return;
    close(); const pan = files.find(f => /\.pan$/i.test(f.name));
    if (pan) await openFileObject(pan); else { newProject('mix'); app?.importFiles(files); }
  };
}
