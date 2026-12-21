// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// VST3 plug-ins (Valhalla, Native Instruments, AIR Hybrid / Mini Grand…) in the Mixer.
// The plug-ins run in Pan's engine (pan_vst_host.py, with the pedalboard library). A track with plug-ins is rendered
// through them ("frozen", like Logic) and the Mixer plays the render; it re-renders by itself after every change.
// Opening a plug-in's window plays the track through it live, so you hear every knob you turn.
import { $, $$, esc, toast, choose, ask, menu } from './ui.js';
import { P, ASSETS, addBufferAsset, markDirty, newId, checkpoint } from './project.js';
import { RES, engine } from './audio/shared.js';
import { renderMix, clipNotes } from './audio/engine.js';
import { encodeWav, decodeAudio } from './audio/codec.js';
import { vstActive, vstInst, vstFx, vstKey, vstFresh } from './audio/vstfreeze.js';
import { velAt } from './audio/automation.js';
import { ic } from './icons.js';

export const VST = { status: null, plugins: [], failed: {}, busy: new Set(), errors: new Map(), onChange: () => { } };
const api = async (path, opts) => { const r = await fetch(path, opts); const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || r.statusText); return j; };

export async function refreshVst() {
  try { VST.status = await api('/api/vst/status'); if (VST.status.installed) { const l = await api('/api/vst/list'); VST.plugins = l.plugins || []; VST.failed = l.failed || {}; } }
  catch { VST.status = null; }
  VST.onChange(); return VST.status;
}
const instruments = () => VST.plugins.filter(p => p.instrument);
const effects = () => VST.plugins.filter(p => p.effect || !p.instrument);
const slotOf = (p) => ({ id: newId('v'), path: p.path, plugin: p.plugin || '', name: p.name, vendor: p.vendor || '', on: true, state: null });

// ---------------------------------------------------------------- setup: install + scan
export async function ensureVst() {
  const st = VST.status || await refreshVst();
  if (!st) { toast('Pan\'s engine is not answering', 'warn'); return false; }
  if (!st.installed) {
    if (!st.can_install) { toast('This build of Pan cannot install VST support by itself. Use the Pan desktop app.', 'warn'); return false; }
    const ok = await choose('Set up VST3 plug-ins?', `To use your own VST3 plug-ins (reverbs, synths, pianos…), Pan needs a small add-on, <b>pedalboard</b>. If it is not installed it will be installed locally on your device, do you want to proceed?<br><br><span class="muted">About 20 MB, downloaded once into Pan's data folder (<code>pylib_vst</code>; delete it to remove it). Then Pan looks for your plug-ins in the VST3 folders.</span>`,
      [['no', 'Cancel'], ['yes', 'Install', true]]);
    if (ok !== 'yes') return false;
    if (!(await progress('Installing VST support', '/api/vst/install', (s) => s.install))) return false;
    await refreshVst();
  }
  if (!VST.plugins.length && !VST.status.scanned) await scanDialog();
  return VST.status?.installed;
}
async function progress(title, start, pick, body = '') {
  const m = $('#bigModal');
  m.innerHTML = `<div class="mini" data-doc="vst"><b>${ic('download', 16)} ${esc(title)}</b><div class="muted" id="vpLog" style="min-height:2.6em;word-break:break-all">Starting…</div><div class="progress"><i id="vpBar" style="width:2%"></i></div><div class="row end"><button data-x>Hide</button></div></div>`;
  m.classList.add('open'); let hidden = false; $('[data-x]', m).onclick = () => { hidden = true; m.classList.remove('open'); };
  await fetch(start, { method: 'POST', body });
  for (;;) {
    await new Promise(r => setTimeout(r, 900));
    let s; try { s = pick(await api('/api/vst/status')); } catch (e) { s = { state: 'error', log: e.message }; }
    const pct = s.pct ?? (s.total ? Math.round(100 * s.done / s.total) : 5), log = s.log ?? (s.total ? `${s.done} of ${s.total}${s.now ? ' · ' + s.now : ''}` : 'Looking for plug-ins…');
    if (!hidden) { $('#vpLog').textContent = log; $('#vpBar').style.width = Math.max(2, pct) + '%'; }
    if (s.state === 'done') { m.classList.remove('open'); m.innerHTML = ''; return true; }
    if (s.state === 'error') { m.classList.remove('open'); m.innerHTML = ''; toast(title + ' failed: ' + s.log, 'warn'); return false; }
  }
}
/** Choose the folders and scan them; also shows which plug-ins could not be loaded. */
export async function scanDialog() {
  const st = await refreshVst(); if (!st?.installed) return ensureVst();
  const failed = Object.entries(VST.failed || {});
  const r = await ask('VST3 plug-ins', [{ label: 'Folders to look in (one per line). Windows keeps VST3 plug-ins in C:\\Program Files\\Common Files\\VST3.', value: (st.folders || []).join('\n'), type: 'textarea' },
    { label: 'Scan every plug-in again (not only new or updated ones)', value: false, type: 'checkbox' }],
    { ok: 'Scan', wide: true, note: `${VST.plugins.length} plug-in${VST.plugins.length === 1 ? '' : 's'} found so far${failed.length ? ` · ${failed.length} could not be loaded: ${failed.slice(0, 6).map(([f]) => esc(f.split(/[\\/]/).pop())).join(', ')}${failed.length > 6 ? '…' : ''}` : ''}. VST2 (.dll) plug-ins are not supported: install the VST3 version.` });
  if (!r) return;
  const folders = String(r[0]).split(/\n+/).map(s => s.trim()).filter(Boolean);
  await progress('Scanning plug-ins', '/api/vst/scan', (s) => s.scan, JSON.stringify({ folders, all: !!r[1] }));
  await refreshVst();
  toast(`${VST.plugins.length} VST3 plug-in${VST.plugins.length === 1 ? '' : 's'} ready (${instruments().length} instrument${instruments().length === 1 ? '' : 's'}, ${effects().length} effect${effects().length === 1 ? '' : 's'})`);
}

// ---------------------------------------------------------------- menus
const byVendor = (list, onPick, cur) => {
  const out = []; let v = null;
  for (const p of list) { if (p.vendor !== v) { v = p.vendor; out.push(null); } out.push([`${p.name}${p.vendor ? ' — ' + p.vendor : ''}`, () => onPick(p), '', false, cur === p.path + '|' + (p.plugin || ''), p.instrument ? 'piano' : 'plug']); }
  return out.slice(1);
};
/** menu items to add a VST3 effect (for "+ effect" menus) */
export function vstFxItems(onPick) {
  if (!VST.status?.installed) return [['VST3 plug-ins…', async () => { if (await ensureVst()) toast('Your VST3 effects are now in this menu'); }, '', false, false, 'plug']];
  if (!effects().length) return [['No VST3 effects found · scan…', scanDialog, '', false, false, 'plug']];
  return [['VST3 effects ▸', (e) => menu(e, byVendor(effects(), onPick)), '', false, false, 'plug']];
}
export function vstInstItems(t, onPick) {
  if (!VST.status?.installed) return [['VST3 instruments…', async () => { if (await ensureVst()) toast('Your VST3 instruments are now in the instrument menu'); }, '', false, false, 'plug']];
  if (!instruments().length) return [['No VST3 instruments found · scan…', scanDialog, '', false, false, 'plug']];
  const cur = vstInst(t); return [['VST3 instruments ▸', (e) => menu(e, byVendor(instruments(), onPick, cur ? cur.path + '|' + (cur.plugin || '') : null)), '', false, !!cur, 'plug']];
}
export function addVstFx(targets, p) { checkpoint(); for (const t of targets) { t.vst ||= { inst: null, fx: [] }; t.vst.fx = [...(t.vst.fx || []), slotOf(p)]; } markDirty(); VST.onChange(); kick(); }
export function setVstInst(t, p) { checkpoint(); t.vst ||= { inst: null, fx: [] }; t.vst.inst = p ? slotOf(p) : null; if (!vstActive(t)) dropRender(t); markDirty(); VST.onChange(); kick(); }
export function removeSlot(t, slot) { checkpoint(); if (t.vst.inst === slot) t.vst.inst = null; t.vst.fx = (t.vst.fx || []).filter(s => s !== slot); if (!vstActive(t)) dropRender(t); markDirty(); VST.onChange(); kick(); }
export function toggleSlot(t, slot) { checkpoint(); slot.on = slot.on === false; if (!vstActive(t)) dropRender(t); markDirty(); VST.onChange(); kick(); }
export function moveSlot(t, slot, d) { const a = t.vst.fx, i = a.indexOf(slot), j = i + d; if (i < 0 || j < 0 || j >= a.length) return; checkpoint(); [a[i], a[j]] = [a[j], a[i]]; markDirty(); VST.onChange(); kick(); }
function dropRender(t) { if (t.vstRender) { ASSETS.delete(t.vstRender.asset); t.vstRender = null; } engine.setProject?.(P.doc.mixer); }

/** the Inspector section for a track's plug-ins */
export function vstHtml(t) {
  const inst = t.type === 'midi' ? t.vst?.inst : null, fx = t.vst?.fx || [], busy = VST.busy.has(t.id), err = VST.errors.get(t.id);
  const row = (s, kind) => `<div class="vslot ${s.on === false ? 'off' : ''}" data-vs="${s.id}"><button class="ms ${s.on === false ? '' : 'on'}" data-vact="on" title="On / off">${ic('power', 12)}</button><span class="vname" title="${esc(s.path)}">${esc(s.name)}<em>${esc(s.vendor || '')}</em></span>
    <button class="icb" data-vact="open" title="Open the plug-in's own window (the track plays through it live while it is open)">${ic('app-window', 13)}</button>${kind === 'fx' ? `<button class="icb" data-vact="up" title="Move up">${ic('arrow-up', 12)}</button>` : ''}<button class="icb" data-vact="del" title="Remove">${ic('x', 12)}</button></div>`;
  return `<div class="sect sm" data-doc="vst">VST3 plug-ins ${busy ? `<span class="vbusy">${ic('loader', 12)} rendering…</span>` : ''}<span class="spacer"></span><button class="ghost" data-vadd title="Add a VST3 effect (it plays before Pan's own effects)">+ VST</button></div>
    ${t.type === 'midi' ? (inst ? row(inst, 'inst') : '') : ''}${fx.map(s => row(s, 'fx')).join('')}
    ${err ? `<div class="hint warn">${esc(err)}</div>` : ''}${!inst && !fx.length ? `<div class="hint">Your own plug-ins (Valhalla, Native Instruments, AIR…): <b>+ VST</b> for effects${t.type === 'midi' ? ', or pick a VST3 instrument in the instrument menu' : ''}. Order: ${t.type === 'midi' ? 'instrument → ' : ''}VST effects → Pan's effects → pan and volume.</div>` : ''}`;
}
export function wireVst(el, t, rerender) {
  $('[data-vadd]', el)?.addEventListener('click', async (e) => {
    const at = { clientX: e.clientX, clientY: e.clientY };
    if (!VST.status?.installed && !(await ensureVst())) return;
    if (!effects().length) return scanDialog();
    menu(at, [...byVendor(effects(), (p) => { addVstFx([t], p); rerender(); }), null, ['Scan for plug-ins…', scanDialog, '', false, false, 'refresh-cw']]);
  });
  $$('[data-vs]', el).forEach(row => {
    const slot = t.vst.inst?.id === row.dataset.vs ? t.vst.inst : t.vst.fx.find(s => s.id === row.dataset.vs);
    $$('[data-vact]', row).forEach(b => b.onclick = () => { const a = b.dataset.vact;
      if (a === 'on') toggleSlot(t, slot); else if (a === 'del') removeSlot(t, slot); else if (a === 'up') moveSlot(t, slot, -1); else if (a === 'open') openEditor(t, slot); rerender(); });
    row.ondblclick = (e) => { if (!e.target.closest('button')) openEditor(t, slot); };
  });
}

// ---------------------------------------------------------------- rendering (freeze)
const mx = () => P.doc?.mixer;
const trackEnd = (t) => Math.max(0, ...t.clips.filter(c => !c.mute).map(c => c.start + Math.max(c.len, c.loopLen || 0)));
/** the plug-in-free input of a track: its audio, or (MIDI without a VST instrument) Pan's instrument playing it */
async function dryInput(t) {
  const m = mx(), solo = { ...t, fx: [], sends: [], out: undefined, vol: 0, pan: 0, auto: undefined, mute: false, solo: false, vstRender: null };
  const dm = { ...m, buses: [], master: { vol: 0, pan: 0, fx: [] }, tracks: [solo] };
  return renderMix(dm, RES, { from: 0, to: Math.max(0.05, trackEnd(t)), tail: t.type === 'midi' ? 2 : 0, master: false, noVst: true });
}
function midiEvents(t) {
  const m = mx(), spb = 60 / (m.bpm || 120), ev = [];
  for (const c of t.clips) { if (c.mute) continue; for (const n of clipNotes(c, RES.midi(c.midi), spb, 0, 1e7)) { const v = Math.max(1, Math.min(127, Math.round(127 * Math.min(1, n.v * velAt(t, n.t))))); ev.push([n.t, 0x90, n.p, v], [n.t + n.d, 0x80, n.p, 0]); } }
  return ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
const slotJson = (s) => ({ id: s.id, path: s.path, plugin: s.plugin || '', state: s.state || null });
async function job(t) {
  const inst = vstInst(t), fx = vstFx(t), head = { inst: inst ? slotJson(inst) : null, fx: fx.map(slotJson), tail: 4 };
  let wav = null;
  if (inst) { head.events = midiEvents(t); head.duration = Math.max(0.1, trackEnd(t)); }
  else { const buf = await dryInput(t); head.duration = buf.duration; wav = encodeWav(buf, 32); }
  return { head, wav };
}
const frame = (head, wav) => { const h = new TextEncoder().encode(JSON.stringify(head) + '\n'); if (!wav) return h; const w = wav instanceof Uint8Array ? wav : new Uint8Array(wav.buffer || wav); const u = new Uint8Array(h.length + w.length); u.set(h); u.set(w, h.length); return u; };
export async function renderTrack(t) {
  const m = mx(), key = vstKey(t, m, RES); VST.busy.add(t.id); VST.errors.delete(t.id); VST.onChange();
  try {
    if (!t.clips.some(c => !c.mute)) { dropRender(t); return; }
    const { head, wav } = await job(t);
    const r = await fetch('/api/vst/render', { method: 'POST', body: frame(head, wav) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || r.statusText); }
    const buf = await decodeAudio(new Uint8Array(await r.arrayBuffer()), 'vst.wav');
    if (vstKey(t, m, RES) !== key) return;          // changed again while rendering: the next pass picks it up
    const old = t.vstRender?.asset; t.vstRender = { asset: addBufferAsset(buf, `${t.name} (VST render)`, { vst: true }, 24), key };
    if (old && old !== t.vstRender.asset) ASSETS.delete(old);
    markDirty(); engine.playing ? engine.play(engine.position()) : engine.setProject?.(m);
  } catch (e) { VST.errors.set(t.id, 'The plug-ins could not render this track: ' + e.message); }
  finally { VST.busy.delete(t.id); VST.onChange(); }
}
const last = new Map(); let running = false;
async function tick() {
  if (running || !P.doc?.mixer || !VST.status?.installed || document.body.classList.contains('scrubbing') || document.body.matches(':active')) return;
  running = true;
  try { for (const t of mx().tracks) { if (!vstActive(t) || EDIT.has(t.id)) continue; const k = vstKey(t, mx(), RES); if (vstFresh(t, mx(), RES)) { last.delete(t.id); continue; }
    if (last.get(t.id) === k) { last.delete(t.id); await renderTrack(t); } else last.set(t.id, k); } }   // render once the track stopped changing for a moment
  finally { running = false; }
}
export function kick() { setTimeout(tick, 50); }
setInterval(tick, 600);
/** before a bounce or export: wait until every track's render is up to date */
globalThis.panBeforeRender = async () => {
  if (!VST.status?.installed || !P.doc?.mixer) return;
  for (const t of mx().tracks) if (vstActive(t) && !vstFresh(t, mx(), RES)) await renderTrack(t);
};

// ---------------------------------------------------------------- plug-in windows with live preview
const EDIT = new Map();         // track id -> job
export async function openEditor(t, slot) {
  if (!(await ensureVst())) return;
  const all = [vstInst(t), ...vstFx(t)].filter(Boolean), i = all.indexOf(slot), before = i > 0 ? all.slice(0, i).map(slotJson) : [];
  const head = { slot: slotJson(slot), before, preview: true }; let wav = null;
  try {
    if (vstInst(t)) { head.events = midiEvents(t); head.duration = trackEnd(t); }
    else if (t.clips.some(c => !c.mute)) { const b = await dryInput(t); wav = encodeWav(b, 16); head.duration = b.duration; }
    else head.preview = false;
  } catch { head.preview = false; }
  if (engine.playing) engine.stop();
  let j; try { j = await api('/api/vst/editor', { method: 'POST', body: frame(head, wav) }); } catch (e) { return toast('Could not open the plug-in: ' + e.message, 'warn'); }
  EDIT.set(t.id, j.job); toast(`${slot.name} is open in its own window${head.preview ? ', playing this track through it (loops)' : ''}. Close the window when you are done.`);
  VST.onChange();
  const poll = setInterval(async () => {
    let s; try { s = await api('/api/vst/editor/status?job=' + j.job); } catch { s = { open: false }; }
    if (s.state && s.state !== slot.state) { slot.state = s.state; markDirty(); }
    if (!s.open) { clearInterval(poll); EDIT.delete(t.id); if (s.error && !s.state) toast(`${slot.name}: ${s.error}`, 'warn'); VST.onChange(); kick(); }
  }, 1000);
}
export const editorOpen = (t) => EDIT.has(t.id);
export async function closeEditors() { for (const j of EDIT.values()) fetch('/api/vst/editor/close?job=' + j, { method: 'POST' }); }
