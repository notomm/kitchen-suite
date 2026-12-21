// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pan - main application: workspaces (Cries, Voice, Quick FX, Mixer, Customize Theme), presets, qualities, parameters,
// kits, projects (.pan), export and the Claude connection.
import { $, $$, esc, fmt, api, jget, jpost, SET, loadSettings, setSetting, toast, ask, confirmBox, menu, menuAt, openDocs, wireTips, download, safeName, NATIVE, saveChangesDialog, choose } from './ui.js';
import { ic } from './icons.js';
import { THEME, applyTheme, initTheme, renderTheme, onThemeChange, mixHex, importThemeFile, applySuiteChoice } from './theme.js';
import * as Kits from './kits.js';
import { initExport, quickExportWav, exportSoundDialog, exportKitDialog, quickExportBuffer, exportBufferDialog, encodeBuffer } from './export.js';
import * as Proj from './project.js';
import * as Mixer from './mixer.js';
import * as Qfx from './quickfx.js';
import * as Media from './media.js';
import { importDaw } from './daw.js';
import * as Midi from './midi.js';
import * as Layout from './layout.js';
import * as Panels from './panels.js';
import { startTour, maybeTour } from './tour.js';
import { openPitchEditor, pitchCorrectDialog } from './pitched.js';
import { exportDaw } from './dawexport.js';
import { VST, refreshVst, scanDialog, ensureVst } from './vst.js';
import { loadPlugins } from './plugins.js';
import { cloneInstrument } from './audio/instruments.js';
import * as K from '/kitchen-ui/kitchen-ui.js';   // the suite's shared interface kit (packages/suite-core/ui)
import { engine, busy, RES, initAudioPrefs, setLowLatency } from './audio/shared.js';
import { renderMix, projectEnd } from './audio/engine.js';
import { encodeWav, slice as sliceBuf } from './audio/codec.js';

let META = null, mode = 'cry', ws = 'cry', themeOpen = false, kitTrack = null;
const mk = () => ({ params: {}, base: {}, qualities: {}, seed: 1, mix: {}, label: '—', text: '', lang: 'en', buffer: null, link: null, dirty: false, hist: [], playNext: false });
const S = { cry: mk(), voice: mk(), sfx: mk() };
const P = () => S[mode];
const M = () => META[mode];
const ctrls = {};
let audioCtx = null, current = null, playStart = 0, renderTimer = null, seq = 0;
const userActive = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;
const status = (t) => { $('#status').textContent = t; };
const synthWs = () => ws === 'cry' || ws === 'voice' || ws === 'sfx';
let wsId = 'voice';   // the workspace (tab): a built-in one or one the user made; ws is the editor it shows
const WS_NAME = { voice: 'Voice', sfx: 'SFX', cry: 'Cries', qfx: 'Quick FX', midi: 'MIDI', mix: 'Mixer' };

// ================================================================ sound <-> state
export function getSound() {
  const s = P(); const o = { kind: mode, params: { ...s.params }, qualities: { ...s.qualities }, seed: s.seed };
  if (mode === 'voice') { o.text = $('#text').value; o.lang = $('#lang').value; }
  return o;
}
function synthName() { const s = P(); return (s.link?.name) || (s.label || 'sound').replace(/\*$/, '').replace(/ \+ /g, '-') || 'sound'; }
function soundName() { return ws === 'midi' ? (Midi.currentPart()?.name || 'midi') : ws === 'qfx' ? Qfx.resultName() : ws === 'mix' ? (kitTrack?.name || Proj.P.doc.name || 'mix') : synthName(); }
function setSound(snd, o = {}) {
  if (snd.kind && (snd.kind !== mode || !synthWs())) switchMode(snd.kind);
  const s = P();
  s.mix = o.mix || {}; s.qualities = { ...(snd.qualities || {}) }; s.seed = snd.seed || 1; $('#seed').value = s.seed;
  if (mode === 'voice') { if (snd.text !== undefined) $('#text').value = snd.text; if (snd.lang) $('#lang').value = snd.lang; s.text = $('#text').value; s.lang = $('#lang').value; countChars(); }
  setParams(snd.params || {}, true);
  s.link = o.link || null; s.dirty = false;
  syncQualities(); renderMixer(); markPresets(); updateLabel(o.label || s.link?.name || 'custom'); updateHeader();
  if (o.play) s.playNext = true;
  scheduleRender(o.history !== false, 0);
}
const touched = () => { const s = P(); if (!s.dirty) { s.dirty = true; updateHeader(); } Proj.markDirty(); };
function updateHeader() {
  const s = P(), k = $('#kitLink'); if (!k) return;
  k.textContent = s.link ? `${s.link.kitName || ''} ▸ ${s.link.name}${s.dirty ? ' · changed' : ''}` : '';
  k.classList.toggle('dirty', !!s.link && s.dirty);
}

// ================================================================ build UI
function buildPresets() {
  const el = $('#presets'); el.innerHTML = '';
  for (const [name, p] of Object.entries(M().presets)) {
    const d = document.createElement('div'); d.className = 'preset'; d.dataset.name = name;
    d.innerHTML = `<button class="load" title="Load “${esc(name)}” (replaces what you are editing)">${ic(p.icon, 15)} ${esc(name.replace('my:', ''))}</button><button class="add" title="Add to the mixer to blend it with other presets">＋</button>` +
      (p.user ? `<button class="del" title="Delete this preset of yours">${ic('x', 12)}</button>` : '');
    d.querySelector('.load').onclick = () => loadPreset(name); d.querySelector('.add').onclick = () => addToMix(name);
    if (p.user) d.querySelector('.del').onclick = async () => { if (!(await confirmBox(`Delete preset “${name}”?`, 'Delete'))) return; await jpost('/api/preset/delete', { kind: mode, name }); await reloadMeta(); };
    el.appendChild(d);
  }
  markPresets();
}
function markPresets() {
  const names = Object.keys(P().mix);
  $$('.preset').forEach(d => { d.classList.toggle('active', names.length === 1 && names[0] === d.dataset.name); d.classList.toggle('inmix', names.length > 1 && d.dataset.name in P().mix); });
}
function buildQualities() {
  const el = $('#quals'); el.innerHTML = '';
  for (const [name, q] of Object.entries(M().qualities)) {
    const d = document.createElement('div'); d.className = 'q'; d.dataset.name = name; d.dataset.doc = mode === 'cry' ? 'cry-qualities' : 'voice-qualities';
    d.innerHTML = `<div class="nm">${ic(q.icon, 16)} <b>${esc(name)}</b></div><div class="ds">${esc(q.desc)}</div><input type="range" min="0" max="1" step="0.05" value="0" title="How strong this quality is">`;
    const r = d.querySelector('input'); r.oninput = () => setQuality(name, +r.value, false); r.onchange = () => scheduleRender(true); r.onclick = e => e.stopPropagation();
    d.onclick = () => setQuality(name, (P().qualities[name] || 0) > 0 ? 0 : 0.6, true);
    d.title = q.desc + ' — click to switch on/off, drag the slider for the amount';
    el.appendChild(d);
  }
}
function setQuality(name, v, render) {
  const s = P(); if (v > 0) s.qualities[name] = v; else delete s.qualities[name];
  syncQualities(); updateLabel(); touched(); scheduleRender(render);
}
function syncQualities() { $$('.q').forEach(d => { const v = P().qualities[d.dataset.name] || 0; d.classList.toggle('on', v > 0); d.querySelector('input').value = v; }); }

function buildParams() {
  const el = $('#params'); el.innerHTML = ''; for (const k of Object.keys(ctrls)) delete ctrls[k];
  const groups = {}; for (const p of M().params) (groups[p.group] ||= []).push(p);
  for (const [g, list] of Object.entries(groups)) {
    const det = document.createElement('details'); det.open = true; det.innerHTML = `<summary data-doc="${list[0].doc}" title="${esc(g)} parameters — click to fold">${g}</summary>`;
    for (const p of list) {
      const row = document.createElement('div'); row.className = 'prow'; row.dataset.doc = p.doc;
      row.innerHTML = `<label title="${esc(p.help)}  (double-click to reset)">${esc(p.label)}</label><input type="range" min="${p.min}" max="${p.max}" step="${p.step}"><input type="number" min="${p.min}" max="${p.max}" step="${p.step}">`;
      const [range, num] = row.querySelectorAll('input');
      const set = (v, commit) => { v = Math.min(p.max, Math.max(p.min, +v)); if (Number.isNaN(v)) return; const s = P(); s.params[p.name] = v; range.value = v; num.value = fmt(v, p.step);
        row.classList.toggle('changed', Math.abs(v - (s.base[p.name] ?? v)) > 1e-9); touched(); drawContour(); scheduleRender(commit); };
      range.oninput = () => set(range.value, false); range.onchange = () => scheduleRender(true); num.onchange = () => set(num.value, true);
      row.querySelector('label').ondblclick = () => set(P().base[p.name] ?? p.default, true);
      ctrls[p.name] = { range, num, row, p }; det.appendChild(row);
    }
    el.appendChild(det);
  }
}
function setParams(params, asBase = true) {
  const s = P();
  for (const p of M().params) {
    const v = params[p.name] ?? p.default; s.params[p.name] = v; if (asBase) s.base[p.name] = v;
    const c = ctrls[p.name]; if (!c) continue; c.range.value = v; c.num.value = fmt(v, p.step); c.row.classList.toggle('changed', Math.abs(v - (s.base[p.name] ?? v)) > 1e-9);
  }
  drawContour();
}

// ================================================================ presets / mixer
function loadPreset(name) {
  const p = M().presets[name], s = P();
  s.mix = { [name]: 1 }; s.link = null; setParams(p.params);
  s.qualities = { ...(p.qualities || {}) }; syncQualities(); renderMixer(); markPresets(); updateLabel(); updateHeader(); s.dirty = false; scheduleRender(true, 0);
}
function addToMix(name) { const s = P(); if (!(name in s.mix)) s.mix[name] = Object.keys(s.mix).length ? 0.5 : 1; renderMixer(); applyMix(); }
async function applyMix() {
  const s = P(); markPresets(); updateLabel(); if (!Object.keys(s.mix).length) return;
  try {
    const res = await jpost('/api/blend', { kind: mode, mix: s.mix }); setParams(res.params);
    for (const [q, a] of Object.entries(res.qualities)) s.qualities[q] = Math.max(s.qualities[q] || 0, a);
    syncQualities(); touched(); scheduleRender(true);
  } catch (e) { status(e.message); }
}
function renderMixer() {
  const el = $('#mixer'); el.innerHTML = ''; const s = P(), names = Object.keys(s.mix);
  if (!names.length) { el.innerHTML = '<span class="empty">empty — press ＋ on a preset</span>'; return; }
  for (const n of names) {
    const row = document.createElement('div'); row.className = 'mixrow';
    row.innerHTML = `<span title="${esc(n)}">${ic(M().presets[n]?.icon, 14)} ${esc(n.replace('my:', ''))}</span><input type="range" min="0" max="1" step="0.05" value="${s.mix[n]}" title="How much of this preset is in the blend"><span>${(+s.mix[n]).toFixed(2)}</span><button class="x" title="Remove from the mixer">${ic('x', 12)}</button>`;
    const r = row.querySelector('input'), lbl = row.querySelectorAll('span')[1];
    r.oninput = () => { s.mix[n] = +r.value; lbl.textContent = (+r.value).toFixed(2); }; r.onchange = applyMix;
    row.querySelector('.x').onclick = () => { delete s.mix[n]; renderMixer(); applyMix(); }; el.appendChild(row);
  }
}
function updateLabel(lbl) {
  const s = P(), q = Object.keys(s.qualities).filter(k => s.qualities[k] > 0);
  s.label = lbl || [...Object.keys(s.mix).map(n => n.replace('my:', '')), ...q].join(' + ') || 'custom';
  $('#lcdName').textContent = s.label.length > 40 ? s.label.slice(0, 38) + '…' : s.label;
}

// ================================================================ render & play
function scheduleRender(addHistory = false, delay = 160) { clearTimeout(renderTimer); renderTimer = setTimeout(() => doRender(addHistory), delay); }
async function doRender(addHistory) {
  const my = ++seq, s = P(), snd = getSound(), m = mode; const t0 = performance.now();
  if (m === 'voice' && !snd.text.trim()) { status('type some text first'); return; }
  status('rendering…');
  try {
    const r = await api('/api/render', snd); const ph = r.headers.get('X-Phonemes') || ''; const buf = await r.arrayBuffer();
    if (my !== seq || m !== mode) return;
    await engine.init(); audioCtx = engine.ctx;
    s.buffer = await audioCtx.decodeAudioData(buf.slice(0));
    $('#lcdInfo').textContent = `${s.buffer.duration.toFixed(2)}s #${s.seed}`; drawWave();
    if (m === 'voice') $('#phon').innerHTML = ph ? '<b>phonemes</b> ' + esc(ph) : '';
    status(`rendered in ${Math.round(performance.now() - t0)} ms`);
    if (s.playNext || ($('#autoplay').checked && userActive())) { s.playNext = false; play(); }
    if (addHistory) pushHistory();
  } catch (e) { status('error: ' + e.message); if (m === 'voice') toast(e.message, 'warn'); }
}
function play() {
  const s = P(); if (!s.buffer) { s.playNext = true; doRender(false); return; }
  audioCtx = engine.ctx; if (!audioCtx) { engine.init().then(play); return; }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  stopPlay();
  const src = audioCtx.createBufferSource(); src.buffer = s.buffer; src.connect(engine.out); src.start();
  current = src; playStart = audioCtx.currentTime; $('#led').classList.add('on');
  src.onended = () => { if (current === src) { current = null; $('#led').classList.remove('on'); drawWave(); } };
  requestAnimationFrame(tick);
}
function stopPlay() { if (current) { try { current.stop(); } catch (_) { } current = null; $('#led').classList.remove('on'); } }
function tick() { if (!current) return; drawWave((audioCtx.currentTime - playStart) / P().buffer.duration); requestAnimationFrame(tick); }

// ================================================================ drawing
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function fitCanvas(c) {
  const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); return [g, r.width, r.height];
}
function drawWave(pos = -1) {
  const c = $('#wave'); const [g, W, H] = fitCanvas(c); const sc = css('--scope') || css('--acc'), scr = css('--screen');
  g.clearRect(0, 0, W, H); g.fillStyle = mixHex(scr.length === 7 ? scr : '#0b1a0d', sc.length === 7 ? sc : '#5ebf56', 0.22);
  for (let x = 0; x < W; x += 4) for (let y = 0; y < H; y += 4) if ((x + y) % 16 === 0) g.fillRect(x, y, 1, 1);
  const mid = H / 2 + 8; g.fillStyle = sc; g.globalAlpha = .4; g.fillRect(0, mid, W, 1); g.globalAlpha = 1;
  const buf = P().buffer; if (!buf) return;
  const d = buf.getChannelData(0), step = d.length / W, amp = (H - 34) / 2;
  for (let x = 0; x < W; x += 2) {
    let mn = 1, mx = -1; const a = Math.floor(x * step), b = Math.min(d.length, Math.floor((x + 2) * step));
    for (let i = a; i < b; i++) { const v = d[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    if (mx < mn) continue; const y1 = Math.round(mid - mx * amp), y2 = Math.round(mid - mn * amp); g.fillRect(x, y1, 2, Math.max(2, y2 - y1));
  }
  if (pos >= 0 && pos <= 1) { g.globalAlpha = .8; g.fillRect(Math.round(pos * W), 22, 2, H - 26); g.globalAlpha = 1; }
}
const seg = (t, a, b, c, p) => { const s = u => u * u * (3 - 2 * u); if (t < p) return a + (b - a) * s(t / p); const d = 1 - p; return b + (c - b) * s(d > 1e-9 ? (t - p) / d : 1); };
function envAt(t, P_) {
  let a = P_.attack, d = P_.decay, r = P_.release; const s = a + d + r; if (s > 1) { a /= s; d /= s; r /= s; }
  if (t < a) return a > 0 ? t / a : 1; if (t < a + d) return 1 - (1 - P_.sustain) * (t - a) / d; if (t < 1 - r) return P_.sustain;
  return P_.sustain * (1 - (t - (1 - r)) / Math.max(r, 1e-6));
}
function drawContour() {
  if (mode !== 'cry') return; const c = $('#contour'); const [g, W, H] = fitCanvas(c); const Q = P().params; g.clearRect(0, 0, W, H);
  if (Q.syllables === undefined) return;
  const syl = []; let t = 0, dur = Q.syl_dur, amp = 1, po = 0;
  for (let i = 0; i < Q.syllables; i++) { syl.push([t, dur, po, amp]); t += dur + Q.syl_gap; dur *= Q.syl_dur_mult; amp *= Q.syl_amp_mult; po += Q.syl_pitch_step; }
  const total = t - Q.syl_gap, X = s => 6 + s / total * (W - 12); const ps = [];
  for (const [, , po2] of syl) for (let k = 0; k <= 40; k++) ps.push(seg(k / 40, Q.pitch_start, Q.pitch_peak, Q.pitch_end, Q.pitch_peak_pos) + po2);
  let lo = Math.min(...ps), hi = Math.max(...ps); if (hi - lo < 6) { const m = (hi + lo) / 2; lo = m - 3; hi = m + 3; }
  const Yp = v => H - 6 - (v - lo) / (hi - lo) * (H - 12), lmin = Math.log(100), lmax = Math.log(10000), Yc = f => H - 6 - (Math.log(f) - lmin) / (lmax - lmin) * (H - 12);
  const maxAmp = Math.max(...syl.map(s => s[3])); g.lineWidth = 1.5;
  for (const [st, d, po3, a] of syl) {
    const line = (col, fn) => { g.strokeStyle = col; g.beginPath(); for (let k = 0; k <= 40; k++) { const u = k / 40, x = X(st + u * d), y = fn(u); k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); };
    g.globalAlpha = .55; line('#e0805a', u => H - 6 - envAt(u, Q) * a / maxAmp * (H - 12));
    g.globalAlpha = .9; line(css('--warm'), u => Yc(Math.exp(seg(u, Math.log(Q.cutoff_start), Math.log(Q.cutoff_peak), Math.log(Q.cutoff_end), Q.cutoff_peak_pos))));
    g.globalAlpha = 1; g.lineWidth = 2; line(css('--acc'), u => Yp(seg(u, Q.pitch_start, Q.pitch_peak, Q.pitch_end, Q.pitch_peak_pos) + po3)); g.lineWidth = 1.5;
  }
  g.globalAlpha = 1;
}

// ================================================================ history
function pushHistory() {
  const s = P(), snap = { snd: getSound(), label: s.label, mix: { ...s.mix } };
  const key = (x) => JSON.stringify(x.snd); if (s.hist[0] && key(s.hist[0]) === key(snap)) return;
  s.hist.unshift(snap); s.hist = s.hist.slice(0, 14); renderHistory();
}
function renderHistory() {
  const el = $('#hist'), s = P(); el.innerHTML = s.hist.length ? '' : '<span class="empty">nothing yet</span>';
  s.hist.forEach(h => { const b = document.createElement('button'); b.innerHTML = `<span>${esc(h.label)}</span><small>#${h.snd.seed}${h.snd.text ? ' · ' + esc(h.snd.text.replace(/\s+/g, ' ').slice(0, 18)) : ''}</small>`; b.title = 'Go back to this version'; b.onclick = () => setSound(h.snd, { label: h.label, mix: h.mix, history: false }); el.appendChild(b); });
}

// ================================================================ actions
async function randomSound() { const c = await jget('/api/random?kind=' + mode); const s = P(); s.mix = c.mix || {}; setSound({ kind: mode, params: c.params, qualities: c.qualities, seed: c.seed, text: mode === 'voice' ? $('#text').value : undefined, lang: mode === 'voice' ? $('#lang').value : undefined }, { label: c.label, mix: c.mix }); }
async function mutate() {
  const s = P(); const res = await jpost('/api/mutate', { kind: mode, params: s.params, amount: +$('#mutAmt').value, seed: Math.floor(Math.random() * 1e9) });
  setParams(res.params, false); if (!s.label.endsWith('*')) updateLabel(s.label + '*'); touched(); scheduleRender(true, 0);
}
function newSeed() { const s = P(); s.seed = 1 + Math.floor(Math.random() * 99999); $('#seed').value = s.seed; touched(); scheduleRender(true, 0); }
function newSound() { const first = Object.keys(M().presets)[0]; P().link = null; loadPreset(first); }
const PRESET_ICONS = ['star', 'heart', 'sparkles', 'flame', 'zap', 'snowflake', 'ghost', 'bot', 'skull', 'gamepad-2', 'music', 'mic-vocal', 'dog', 'cat', 'bird', 'rabbit', 'turtle', 'bug', 'tb-dragon', 'tb-alien', 'coins', 'tb-boom', 'crosshair', 'swords', 'wand-sparkles', 'rocket', 'bell', 'drum', 'guitar', 'piano'].map(v => ({ value: v, label: v.replace(/^(tb|ip)-/, '').replace(/-/g, ' ') }));
async function savePreset() {
  const r = await ask('Save as preset', [{ label: 'Preset name', value: P().label.replace(/\*$/, '').replace(/ \+ /g, '-').slice(0, 30) }, { label: 'Icon', type: 'select', value: 'star', options: PRESET_ICONS }], 'Save'); if (!r || !r[0].trim()) return;
  const s = P(), res = await jpost('/api/preset/save', { kind: mode, name: r[0], icon: r[1] || 'star', params: s.params, qualities: s.qualities });
  await reloadMeta(); s.mix = { [res.name]: 1 }; s.base = { ...s.params }; setParams(s.params); renderMixer(); markPresets(); updateLabel(); toast('Preset saved');
}
function savePatch() {
  const o = { pan: 1, label: P().label, ...getSound() };
  download(new Blob([JSON.stringify(o, null, 2)], { type: 'application/json' }), safeName(soundName()) + '.pan.json');
}
function importPatch(file) {
  const fr = new FileReader();
  fr.onload = () => {
    try { const d = JSON.parse(fr.result); const kind = d.kind || (d.text !== undefined ? 'voice' : mode); setSound({ kind, params: d.params, qualities: d.qualities, seed: d.seed, text: d.text, lang: d.lang }, { label: d.label, mix: d.mix || {} }); toast('Patch opened'); }
    catch (e) { toast('That file is not a Pan patch', 'warn'); }
  };
  fr.readAsText(file);
}
async function reloadMeta() { const keep = META.settings; META = await jget('/api/meta'); META.settings = keep; buildPresets(); }


// ================================================================ kits
async function saveToKit() {
  if (ws === 'mix') return Kits.addCurrent();
  const link = ws === 'qfx' ? Proj.P.doc.qfx.kitLink : P().link;
  if (link && await Kits.updateLinked(link)) { if (synthWs()) { P().dirty = false; updateHeader(); } toast(`Updated “${link.name}” in the kit`); return true; }
  return !!(await Kits.addCurrent());
}
/** The sound for a kit: cries/voices are recipes; Quick FX and Mixer results are audio files stored with the kit. */
async function getSoundForKit(kit) {
  if (synthWs()) return getSound();
  if (ws === 'midi') { const m = Midi.currentPart(); if (!m) throw new Error('Make a MIDI part first'); return { kind: 'midi', midi: { name: m.name, beats: m.beats, notes: m.notes }, instrument: Midi.currentInstrument(), bpm: Proj.P.doc.mixer.bpm }; }
  const put = async (bytes, ext = 'wav') => (await (await fetch(`/api/kit/media?kit=${kit.id}&ext=${ext}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes })).json()).media;
  const done = busy('Adding to the kit…');
  try {
    if (ws === 'qfx') {
      const q = Proj.P.doc.qfx, a = Proj.assetOf(q.asset); if (!a) throw new Error('Load a sound in Quick FX first');
      const media = await put(encodeWav(await Qfx.renderResult(), 16)), orig = await put(a.bytes, a.ext);
      return { kind: 'audio', kit: kit.id, media, meta: a.meta || {}, edit: { orig, origName: a.name, chain: q.chain, look: q.look || '', amount: q.amount, rate: q.rate, reverse: q.reverse, gain: q.gain, sel: q.sel } };
    }
    const buf = await mixdown(kitTrack ? new Set([kitTrack.id]) : null);
    return { kind: 'audio', kit: kit.id, media: await put(encodeWav(buf, 16)), meta: { source: kitTrack ? 'track' : 'mixdown' } };
  } finally { done(); }
}
function linkTo(nodeId, kitId, name) {
  const l = { nodeId, kitId, name, kitName: Kits.KIT?.name };
  if (ws === 'qfx') { Proj.P.doc.qfx.kitLink = l; Qfx.render(); return; }
  if (synthWs()) { const s = P(); s.link = l; s.dirty = false; updateHeader(); }
}
async function loadNode(node) {
  const s = node.sound;
  if (s.kind === 'midi') { Proj.checkpoint(); const id = Midi.newPart(node.name, s.midi.beats, JSON.parse(JSON.stringify(s.midi.notes)), s.instrument || null); Proj.P.doc.midiEdit = id; switchMode('midi', true); Midi.open(id); return; }
  if (s.kind === 'audio') {
    const e = s.edit || {}, done = busy('Opening…', node.name);
    try {
      const r = await api(`/api/kit/media?kit=${s.kit}&m=${e.orig || s.media}`);
      const id = await Proj.addFileAsset(new Uint8Array(await r.arrayBuffer()), (e.origName || node.name) + '.' + (e.orig || s.media).split('.').pop(), s.meta || {});
      switchMode('qfx');
      await Qfx.setAsset(id, { kitLink: { nodeId: node.id, kitId: Kits.KIT.id, name: node.name, kitName: Kits.KIT.name }, chain: e.orig ? (e.chain || []) : [], look: e.look, amount: e.orig ? e.amount ?? 1 : 1, rate: e.orig ? e.rate || 1 : 1, gain: e.orig ? e.gain || 0 : 0, reverse: e.orig ? !!e.reverse : false });
      if (e.orig && e.sel) { Proj.P.doc.qfx.sel = e.sel; Qfx.drawWave(); }
    } catch (err) { toast(err.message, 'warn'); } finally { done(); }
    return;
  }
  setSound(s, { label: node.name, link: { nodeId: node.id, kitId: Kits.KIT.id, name: node.name, kitName: Kits.KIT.name }, play: true, history: false });
}

// ================================================================ workspaces
/** open a workspace tab (built-in or the user's own) */
async function useWorkspace(id) {
  const d = Layout.wsDef(id); if (!d) return;
  wsId = id; if (SET.active_ws !== id) setSetting('active_ws', id);
  switchMode(d.editor, true);
}
function switchMode(m, force = false) {
  if (m === 'theme') return openTheme();
  if (m === ws && !themeOpen && !force) return;
  const prev = ws;
  if (prev === 'voice' && m !== prev) { S.voice.text = $('#text').value; S.voice.lang = $('#lang').value; }
  stopPlay(); closeTheme(false); clearTimeout(renderTimer); Media.stopPreview();
  if (prev === 'mix' && m !== 'mix') Mixer.onHide(); if (prev === 'qfx' && m !== 'qfx') Qfx.onHide(); if (prev === 'midi' && m !== 'midi') Midi.onHide();
  ws = m; if (Layout.wsDef(wsId)?.editor !== m) wsId = m; if (Proj.P.doc) { Proj.P.doc.workspace = m; Proj.P.doc.wsId = wsId; } document.body.dataset.ws = m;
  Layout.renderTabs(wsId, false);
  const synth = synthWs();
  $('#viewport').style.display = synth ? '' : 'none'; $('#qfxWS').style.display = m === 'qfx' ? '' : 'none'; $('#mixWS').style.display = m === 'mix' ? '' : 'none'; $('#midiWS').style.display = m === 'midi' ? '' : 'none';
  Layout.applyLayout(wsId, m);
  if (m === 'mix') { Mixer.onShow(); status('Mixer · Space play · R record · Ctrl+T split · X channel strips · drag sounds from Kits, Library or Files onto a track'); return; }
  if (m === 'midi') { Midi.onShow(); status('MIDI · click to add notes · play with A W S E D F T G… · Space play · R record · Generate… writes whole tracks'); return; }
  if (m === 'qfx') { Qfx.onShow(); status('Quick FX · drop or record a sound, pick a look · Space play · A compares original and effected'); return; }
  if (m !== mode || force) prevSynthSwap(m);
  else { drawWave(); drawContour(); }
  updateHeader();
}
function prevSynthSwap(m) {
  mode = m; document.body.classList.toggle('voice', m === 'voice');
  $('#voiceCard').style.display = m === 'voice' ? '' : 'none'; $('#contourWrap').style.display = m === 'cry' ? '' : 'none'; $('#sfxCard').style.display = m === 'sfx' ? '' : 'none';
  $('#presetsTitle').textContent = { cry: 'Creature presets', voice: 'Voices', sfx: 'Sound effects' }[m];
  document.body.classList.toggle('sfx', m === 'sfx'); renderAddonCards();
  buildPresets(); buildQualities(); buildParams(); renderMixer(); renderHistory();
  const s = P(); $('#seed').value = s.seed;
  if (m === 'voice') { if (!s.text) { $('#text').value = META.voice.default_text.en; $('#lang').value = 'en'; } else { $('#text').value = s.text; $('#lang').value = s.lang; } countChars(); }
  if (!Object.keys(s.params).length) { loadPreset(Object.keys(M().presets)[0]); } else { setParams(s.params, false); syncQualities(); updateLabel(s.label); drawWave(); drawContour(); markPresets(); }
  updateHeader();
}
function openTheme() {
  if (themeOpen) return; themeOpen = true; document.body.classList.add('themews');
  const tp = $('#themePanel'); tp.style.display = ''; renderTheme(tp, () => closeTheme());
  Layout.renderTabs(wsId, true); document.body.classList.remove('noRight');
}
function closeTheme(restoreTab = true) {
  if (!themeOpen) return; themeOpen = false; document.body.classList.remove('themews'); $('#themePanel').style.display = 'none';
  Layout.render();
  if (restoreTab) { Layout.renderTabs(wsId, false); if (ws === 'mix') Mixer.render(); if (ws === 'qfx') Qfx.render(); if (ws === 'midi') Midi.render(); }
  setTimeout(() => { drawWave(); drawContour(); }, 0);
}
function countChars() { $('#count').textContent = `${$('#text').value.length} / ${META.voice.max_chars}`; }
function sampleText() { const lang = $('#lang').value, other = META.voice.default_text[lang === 'en' ? 'it' : 'en'], cur = $('#text').value.trim(); if (!cur || cur === other || cur === META.voice.default_text[lang]) $('#text').value = META.voice.default_text[lang]; }

// ================================================================ project <-> app
function collect(doc) {
  if (ws === 'voice') { S.voice.text = $('#text').value; S.voice.lang = $('#lang').value; }
  const snd = (k) => { const s = S[k]; if (!Object.keys(s.params).length) return null; const o = { kind: k, params: s.params, qualities: s.qualities, seed: s.seed, label: s.label, mix: s.mix }; if (k === 'voice') { o.text = s.text; o.lang = s.lang; } return o; };
  doc.synth = { cry: snd('cry'), voice: snd('voice'), sfx: snd('sfx') }; doc.workspace = ws;
}
function docChanged(why) {
  if (why === 'undo') { if (ws === 'mix') { engine.setProject(Proj.P.doc.mixer); Mixer.render(); } if (ws === 'qfx') Qfx.render(); if (ws === 'midi') Midi.render(); return; }
  engine.stop(); engine.stopPos = 0; Mixer.resetSel(); engine.mx = Proj.P.doc.mixer; engine.setProject(Proj.P.doc.mixer);
  const syn = Proj.P.doc.synth || {};
  for (const k of ['cry', 'voice', 'sfx']) { if (!syn[k]) continue; const s = S[k]; Object.assign(s, { params: { ...syn[k].params }, base: { ...syn[k].params }, qualities: { ...(syn[k].qualities || {}) }, seed: syn[k].seed || 1, label: syn[k].label || 'custom', mix: syn[k].mix || {}, link: null, buffer: null });
    if (k === 'voice') { s.text = syn[k].text || ''; s.lang = syn[k].lang || 'en'; } }
  const target = Proj.P.doc.workspace || 'voice'; const wid = Layout.wsDef(Proj.P.doc.wsId)?.editor === target ? Proj.P.doc.wsId : (Layout.wsDef(SET.active_ws)?.editor === target ? SET.active_ws : target);
  wsId = wid; ws = '_'; switchMode(target, true); if (['cry', 'voice', 'sfx'].includes(target) && Object.keys(P().params).length) scheduleRender(false, 0);
  Media.renderFiles(); Proj.updateTitle();
}
let filesT = null;
const assetsChanged = () => { clearTimeout(filesT); filesT = setTimeout(() => Media.renderFiles(), 50); };
function toMixer(ids, aligned = false) { switchMode('mix'); Mixer.placeAssets(ids, null, aligned ? 0 : null, aligned); toast('Added to the Mixer'); }

// ================================================================ export by workspace
function quickExport() {
  if (ws === 'qfx') return quickExportBuffer(() => Qfx.renderResult(), soundName());
  if (ws === 'mix') return quickExportBuffer(() => mixdown(), soundName());
  return quickExportWav();
}
function exportDialog() {
  if (ws === 'qfx') return exportBufferDialog(() => Qfx.renderResult(), soundName(), 'Export the effected sound');
  if (ws === 'mix') return exportMix();
  return exportSoundDialog();
}
async function mixdown(only = null) {
  const mx = Proj.P.doc.mixer, L = mx.loop;
  return renderMix(mx, RES, { ...(L?.on && !only ? { from: L.a, to: L.b } : {}), only });
}
function exportMix() { const L = Proj.P.doc.mixer.loop; return exportBufferDialog(() => mixdown(), soundName(), L?.on ? 'Bounce the cycle region' : 'Bounce the whole mix'); }

// ================================================================ preferences
async function openPrefs(tab = 'general') {
  const m = $('#bigModal'), pr = Proj.P.doc.prefs || {};
  const tabs = [{ id: 'general', label: 'General' }, { id: 'project', label: 'This project' }, K.languageTab(), { id: 'addons', label: 'Add-ons' }, { id: 'plugins', label: 'Plug-ins' }];
  let body = '';
  if (tab === 'general') {
    let devices = []; try { devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch { }
    body = `<div class="opts"><span>Audio input</span><select id="pfMic" title="Microphone or audio interface used for recording and monitoring"><option value="">System default</option>${devices.map(d => `<option value="${esc(d.deviceId)}" ${SET.input_device === d.deviceId ? 'selected' : ''}>${esc(d.label || 'Input ' + d.deviceId.slice(0, 6))}</option>`).join('')}</select>
      <span>Mixer wheel</span><select id="pfWheel" data-doc="mixer-zoom" title="What the mouse wheel does over the Mixer's tracks"><option value="zoom" ${SET.mixer_wheel !== 'scroll' ? 'selected' : ''}>Zoom in and out (Ctrl+wheel scrolls)</option><option value="scroll" ${SET.mixer_wheel === 'scroll' ? 'selected' : ''}>Scroll (Ctrl+wheel zooms)</option></select>
      <span>Low latency</span><label class="chk" style="margin:0" data-doc="low-latency"><input type="checkbox" id="pfLL" ${SET.low_latency ? 'checked' : ''}> Low Latency Mode: bypass effects that delay live monitoring</label>
      <span>Audio buffer</span><select id="pfBuf" title="Smaller = less delay; a slow computer may crackle. Used after Pan reloads."><option value="low" ${(SET.audio_buffer || 'low') === 'low' ? 'selected' : ''}>Lowest latency</option><option value="mid" ${SET.audio_buffer === 'mid' ? 'selected' : ''}>Balanced</option><option value="safe" ${SET.audio_buffer === 'safe' ? 'selected' : ''}>Safe (no crackles)</option></select>
      <span>Recording offset</span><div class="row" style="margin:0"><input type="number" id="pfOff" min="-200" max="200" value="${SET.rec_offset || 0}" style="width:80px"> <span class="muted">ms, on top of the automatic latency compensation</span></div>
      <span>Mixer view</span><label class="chk" style="margin:0"><input type="checkbox" id="pfAdv" ${SET.advanced ? 'checked' : ''}> Advanced view (every effect, channel strips; off = Simple view)</label>
      <span>Freesound API key</span><input id="pfKey" value="${esc(SET.freesound_key || '')}" placeholder="get one free at freesound.org/apiv2/apply">
      <span>Start screen</span><label class="chk" style="margin:0"><input type="checkbox" id="pfStart" ${SET.show_start !== false ? 'checked' : ''}> Show the start window when Pan opens</label>
      <span>Recovery</span><label class="chk" style="margin:0"><input type="checkbox" id="pfAuto" ${SET.autosave !== false ? 'checked' : ''}> Keep a recovery copy of unsaved work</label>
      <span>Look</span><div><button id="pfTheme">Customize Theme…</button></div>${NATIVE ? `
      <span>This computer</span><div class="row wrap" style="margin:0" data-doc="desktop"><button id="pfDesk" title="Put a Pan shortcut on the desktop (the safe way to start Pan from there)">Desktop shortcut</button><button id="pfAssoc" title="Double-clicking .pan projects and .uitheme themes opens them in Pan">Open .pan &amp; .uitheme with Pan</button><button id="pfData" title="Presets, kits, settings and recovery copies">Open data folder</button></div>` : ''}</div>
      ${devices.length && !devices[0].label ? '<div class="hint">Input names appear after you allow Pan to use the microphone once (press Record).</div>' : ''}
      <div class="hint">Audio interfaces (e.g. a Focusrite with 2 inputs): choose it here, then pick <i>In 1</i>, <i>In 2</i> or <i>In 1+2</i> on each Mixer track and arm several tracks to record them together.</div>`;
  } else if (tab === 'project') {
    body = `<div class="hint">These settings are saved inside this project (.pan) only. A new project always starts with them switched back on.</div>
      <div class="opts"><span>Raw sounds</span><label class="chk" style="margin:0"><input type="checkbox" id="ppRaw" ${pr.rawPrompt !== false ? 'checked' : ''}> Ask whether to keep raw imported, downloaded and recorded sounds in the kit</label>
      <span>When not asking</span><select id="ppRawDef"><option value="kit" ${pr.rawDefault === 'kit' ? 'selected' : ''}>add them to the kit</option><option value="ignore" ${pr.rawDefault === 'ignore' ? 'selected' : ''}>add them to the kit's Ignore folder</option><option value="none" ${pr.rawDefault === 'none' ? 'selected' : ''}>don't add them</option></select></div>`;
  } else if (tab === 'language') {
    body = K.languagePane({ rerender: () => openPrefs('language') });
  } else if (tab === 'addons') {
    // Add-ons: built into Pan, switched on here (suite rule). Plug-ins (external) are on the next tab.
    body = K.addonsPane({ addons: [{ id: 'eleven', name: 'ElevenLabs', icon: 'sparkles', on: !!SET.addon_eleven,
      summary: 'High-quality AI text-to-speech and sound effects in the Voice and SFX workspaces.',
      details: 'Uses your own ElevenLabs account: get an API key at elevenlabs.io (profile ▸ API keys). Each generation uses your ElevenLabs credits and needs the internet. Results arrive as audio (MP3) in Quick FX and your project files, not as editable Pan recipes.',
      settings: `<div class="row"><input id="adElKey" type="password" placeholder="ElevenLabs API key" value="${esc(SET.eleven_key || '')}" style="flex:1"><button id="adElTest">Test key</button></div>`,
      toggle: async (on) => { await setSetting('addon_eleven', on); renderAddonCards(); } }] });
  } else {
    let pl = { plugins: [], folder: '' }; try { pl = await jget('/api/plugins'); } catch { }
    const vs = await refreshVst();
    const vst = `<div class="sect sm" data-doc="vst">VST3 plug-ins (your reverbs, synths and pianos)</div>
      ${vs?.installed ? `<div class="hint">${VST.plugins.length} VST3 plug-in${VST.plugins.length === 1 ? '' : 's'} found (${VST.plugins.filter(p => p.instrument).length} instruments)${Object.keys(VST.failed || {}).length ? ` · ${Object.keys(VST.failed).length} could not be loaded` : ''}. Add them from a track's <b>+ VST</b> button, the <b>+ effect</b> menu of a strip, or the instrument menu of a MIDI track.</div>
        <div class="vlist">${VST.plugins.map(p => `<div>${ic(p.instrument ? 'piano' : 'plug', 13)} <b>${esc(p.name)}</b> <span class="muted">${esc(p.vendor || '')}${p.category ? ' · ' + esc(p.category.replace(/\|/g, ' · ')) : ''}</span></div>`).join('') || '<span class="muted">None yet: scan your VST3 folder.</span>'}</div>
        <div class="row"><button id="vsScan" class="primary">Scan for plug-ins…</button></div>`
      : `<div class="hint">Use your own VST3 plug-ins in the Mixer. Pan installs a small helper for this the first time (about 20 MB).</div><div class="row"><button id="vsSetup" class="primary">Set up VST3 plug-ins…</button></div>`}
      <div class="sect sm">Pan plug-ins (JavaScript)</div>`;
    // Plug-ins: the suite's shared list and installer; Pan keeps its own on/off list (settings.plugins_enabled)
    body = K.pluginsPane({ before: vst, list: async () => (await jget('/api/plugins')).plugins,
      setEnabled: async (id, on) => { const en = new Set(SET.plugins_enabled || []); on ? en.add(id) : en.delete(id); await setSetting('plugins_enabled', [...en]); },
      remove: (id) => jpost('/api/plugins/remove', { id }), rerender: () => openPrefs('plugins'), onReload: async () => { if (await Proj.confirmLeave()) location.reload(); },
      folderNote: `Plug-ins live in <code>${esc(pl.folder)}</code>. Examples (an Auto-pan effect, a Supersaw instrument) are in Pan's <code>examples/plugins</code> folder; how to write one is in the manual.` });
  }
  // the suite's shared Preferences frame (packages/suite-core/ui)
  const { close } = K.prefs(m, { tabs, tab, body, onTab: (t) => openPrefs(t), onClose: () => { m.innerHTML = ''; } });
  const on = (id, ev, f) => { const el = $('#' + id); if (el) el['on' + ev] = f; };
  on('pfMic', 'change', (e) => setSetting('input_device', e.target.value));
  on('vsScan', 'click', async () => { close(); await scanDialog(); openPrefs('plugins'); }); on('vsSetup', 'click', async () => { close(); await ensureVst(); openPrefs('plugins'); });
  on('pfWheel', 'change', (e) => setSetting('mixer_wheel', e.target.value)); on('pfLL', 'change', (e) => setLowLatency(e.target.checked)); on('pfBuf', 'change', (e) => { setSetting('audio_buffer', e.target.value); toast('The new audio buffer is used after Pan reloads'); });
  on('pfOff', 'change', (e) => { const v = Math.max(-200, Math.min(200, +e.target.value || 0)); setSetting('rec_offset', v); engine.recOffset = v; }); on('pfKey', 'change', (e) => { setSetting('freesound_key', e.target.value.trim()); Media.renderLibrary(); });
  on('pfAdv', 'change', async (e) => { await setSetting('advanced', e.target.checked); if (ws === 'mix') Mixer.render(); });
  on('pfStart', 'change', (e) => setSetting('show_start', e.target.checked)); on('pfAuto', 'change', (e) => setSetting('autosave', e.target.checked));
  on('pfTheme', 'click', () => { close(); openTheme(); });
  on('pfDesk', 'click', async () => { const r = await NATIVE.desktopShortcut(true); toast(r.ok ? 'Pan shortcut added to the desktop' : 'Could not add the shortcut: ' + r.why, r.ok ? '' : 'warn'); });
  on('pfAssoc', 'click', async () => { const r = await NATIVE.registerPanFiles(); toast(r.ok ? '.pan and .uitheme files now open with Pan' : 'Could not set it: ' + r.why, r.ok ? '' : 'warn'); });
  on('pfData', 'click', () => NATIVE.openDataDir());
  on('ppRaw', 'change', (e) => { pr.rawPrompt = e.target.checked; Proj.markDirty(); }); on('ppRawDef', 'change', (e) => { pr.rawDefault = e.target.value; Proj.markDirty(); });
  on('adElKey', 'change', async (e) => { await setSetting('eleven_key', e.target.value.trim()); renderAddonCards(); });
  on('adElTest', 'click', async () => { await setSetting('eleven_key', $('#adElKey').value.trim()); if (!SET.addon_eleven) await setSetting('addon_eleven', true);
    const sw = $('[data-addon=eleven] input', m); if (sw) sw.checked = true;
    try { const r = await jget('/api/eleven/voices'); toast(`ElevenLabs works: ${r.voices.length} voices available`); renderAddonCards(); } catch (err) { toast(err.message, 'warn'); } });
}

// ================================================================ ElevenLabs add-on + SFX categories (cards in the Voice / SFX workspaces)
let elVoices = null;
async function renderAddonCards() {
  const vc = $('#elVoiceCard'), sc = $('#elSfxCard'); if (!vc || !sc) return;
  const on = !!SET.addon_eleven; vc.style.display = on && ws === 'voice' ? '' : 'none'; sc.style.display = on && ws === 'sfx' ? '' : 'none'; if (!on) return;
  if (ws === 'voice' && !elVoices && SET.eleven_key) { try { elVoices = (await jget('/api/eleven/voices')).voices; } catch (e) { elVoices = []; $('#elVoiceMsg').textContent = e.message; } }
  const vs = $('#elVoice'); if (vs && elVoices && !vs.options.length) vs.innerHTML = elVoices.map(v => `<option value="${esc(v.id)}">${esc(v.name)}${v.labels?.accent ? ' · ' + esc(v.labels.accent) : ''}</option>`).join('');
}
async function elevenResult(r, name) {
  if (!r.ok) { let msg = 'ElevenLabs failed'; try { msg = (await r.json()).error; } catch { } throw new Error(msg); }
  const id = await Proj.addFileAsset(new Uint8Array(await r.arrayBuffer()), name.slice(0, 50) + '.mp3', { source: 'elevenlabs', license: 'ElevenLabs (see your plan)' });
  await Media.rawPrompt([id], 'ElevenLabs sound'); switchMode('qfx'); Qfx.setAsset(id); toast('ElevenLabs result opened in Quick FX');
}
function wireAddonCards() {
  $('#elSay').onclick = async () => { const text = $('#text').value.trim(); if (!text) return toast('Type some text first', 'warn'); const done = busy('ElevenLabs is speaking…');
    try { await elevenResult(await fetch('/api/eleven/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice: $('#elVoice').value, text, model: $('#elModel').value }) }), 'ElevenLabs ' + text.slice(0, 24)); }
    catch (e) { toast(e.message, 'warn'); } finally { done(); } };
  $('#elSfxGo').onclick = async () => { const text = $('#elSfxText').value.trim(); if (!text) return toast('Describe the sound first', 'warn'); const done = busy('ElevenLabs is making the sound…');
    const dur = +$('#elSfxDur').value; try { await elevenResult(await fetch('/api/eleven/sfx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, duration: dur || null, influence: +$('#elSfxInf').value, loop: $('#elSfxLoop').checked }) }), text); }
    catch (e) { toast(e.message, 'warn'); } finally { done(); } };
  $('#elSfxDur').oninput = (e) => { e.target.nextElementSibling.textContent = +e.target.value ? (+e.target.value).toFixed(1) + ' s' : 'auto'; };
  $('#elSfxInf').oninput = (e) => { e.target.nextElementSibling.textContent = Math.round(e.target.value * 100) + '%'; };
  const cats = META.sfx.categories; $('#sfxCats').innerHTML = cats.map(c => `<button data-cat="${c.id}" title="Make a new random ${esc(c.label.toLowerCase())} sound (click again for another one)">${ic(c.icon, 26)}<b>${esc(c.label)}</b></button>`).join('');
  $$('#sfxCats [data-cat]').forEach(b => b.onclick = async () => { const c = await jget('/api/random?kind=sfx&cat=' + b.dataset.cat); P().mix = {}; setSound({ kind: 'sfx', params: c.params, qualities: c.qualities, seed: c.seed }, { label: c.label, play: true }); });
}

// ================================================================ Claude (MCP) dialog
async function openMcpDialog() {
  const m = $('#bigModal'); let info;
  try { info = await jget('/api/mcp/info'); } catch (e) { return toast(e.message, 'warn'); }
  const cfg = JSON.stringify(info.desktop_config, null, 2);
  m.innerHTML = `<div class="mini wide" data-doc="claude-code"><b>Claude Code (MCP)</b>
   <div class="muted">With this, Claude can design sounds in Pan for you: blend presets, tweak parameters, check the result, fill kits and export them. It runs only on this computer and only with the secret key below.</div>
   <label class="chk"><input type="checkbox" id="mcpOn" ${info.enabled ? 'checked' : ''}> Allow Claude to control Pan (local only, port ${info.port}) — <span class="chip ${info.enabled ? 'live' : ''}">${info.enabled ? 'listening' : 'off'}</span></label>
   <div class="lbl">1. Run once in a terminal</div><textarea readonly rows="3" id="mcpCmd">${esc(info.command)}</textarea>
   <div class="row"><button id="mcpCopy">Copy command</button><button id="mcpNew" title="Makes the old command stop working. You will need to run the new one.">New secret key</button><span class="muted">Pan keeps port ${info.port} when it can; if Pan starts on another port, copy the command again.</span></div>
   <div class="lbl">2. Keep Pan open, start <code>claude</code> and ask things like</div>
   <div class="muted">“In Pan, make a kit called Forest with a Small and a Big folder. Put 4 different frog and bird cries in Small, 2 growly ones in Big, check that none clip, then export the kit to C:\\Godot\\mygame\\audio.”</div>
   <details><summary class="muted" style="cursor:pointer">Using Claude Desktop instead?</summary><div class="muted" style="margin:6px 0">Claude Desktop talks to programs through a small bridge. Add this to <code>claude_desktop_config.json</code> (needs Python; the file <code>pan_mcp.py</code> sits next to Pan):</div><textarea readonly rows="7">${esc(cfg)}</textarea></details>
   <div class="row end"><button data-x class="primary">Close</button></div></div>`;
  m.classList.add('open'); const close = () => { m.classList.remove('open'); m.innerHTML = ''; }; $('[data-x]', m).onclick = close; m.onmousedown = (e) => { if (e.target === m) close(); };
  $('#mcpCopy').onclick = () => navigator.clipboard.writeText(info.command).then(() => toast('Command copied'), () => { $('#mcpCmd').select(); toast('Press Ctrl+C to copy'); });
  $('#mcpOn').onchange = async (e) => { await jpost('/api/mcp/set', { enabled: e.target.checked }); openMcpDialog(); };
  $('#mcpNew').onclick = async () => { if (await confirmBox('Make a new secret key? Claude Code will need the new command.', 'New key')) { await jpost('/api/mcp/set', { enabled: info.enabled, new_token: true }); openMcpDialog(); } };
}

async function onMcpCall({ id, method, args }) {
  let result;
  try {
    if (method === 'get_sound') result = { ...getSound(), label: P().label, kit_link: P().link ? { kit: P().link.kitName, sound: P().link.name } : null };
    else if (method === 'set_sound') { setSound(args.sound, { label: 'from Claude' }); result = { ok: true }; }
    else if (method === 'play') { if (args.sound) setSound(args.sound, { label: 'from Claude', play: true }); else play(); result = { ok: true }; }
    else result = { error: 'unknown call ' + method };
  } catch (e) { result = { error: e.message }; }
  try { await jpost('/api/mcp/result', { id, result }); } catch { }
}
function connectEvents() {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => { let d; try { d = JSON.parse(e.data); } catch { return; }
    if (d.event === 'kits') Kits.reloadFromServer(); else if (d.event === 'presets') reloadMeta(); else if (d.event === 'mcp-call') onMcpCall(d.data); };
}



// ================================================================ menus, shortcuts, layout
function fileMenu(e) {
  const hasKit = !!Kits.KIT, recent = (Proj.P.startup?.recent || []).filter(r => r.exists).slice(0, 5);
  const exportLabel = ws === 'mix' ? 'Bounce mix…  (WAV / MP3)' : ws === 'qfx' ? 'Export result…  (WAV / MP3)' : 'Export sound…  (WAV / MP3)';
  menuAt(e.currentTarget, [['New project…', newProjectFlow, 'Ctrl+N'], ['Open project…', Proj.openDialog, 'Ctrl+O'],
    ...recent.map(r => ['   ' + r.name, async () => { if (await Proj.confirmLeave()) Proj.openPath(r.path); }]),
    ['Save project', () => Proj.save(), 'Ctrl+S'], ['Save project as…', () => Proj.save(true), 'Ctrl+Shift+S'], null,
    ['Import audio files…', importAudio, 'Ctrl+I'], ['Import Ableton / Logic / GarageBand project…', () => importDaw()], null,
    [ws === 'mix' ? 'Add the mix to the kit' : 'Add sound to kit', saveToKit, 'Ctrl+K'], ['New kit…', async () => { await Kits.newKit(); showTab('kits'); }], null,
    ['Quick export as WAV', quickExport, 'Ctrl+E'], [exportLabel, exportDialog, 'Ctrl+Shift+E'], ['Export kit…  (folder with sub-folders)', () => exportKitDialog(Kits.KIT), 'Ctrl+Alt+E', !hasKit],
    ...(synthWs() ? [null, ['Open patch (.json)…', () => $('#impFile').click()], ['Save patch (.json)…', savePatch], ['Save as preset…', savePreset]] : [])]);
}
function soundMenu(e) {
  if (ws === 'mix') return menuAt(e.currentTarget, [['Play / stop', Mixer.togglePlay, 'Space'], ['Split at playhead', Mixer.splitAtPlayhead, 'Ctrl+T'], ['Add track', () => Mixer.addTrack(), 'Ctrl+Shift+N'], null, ['Undo', Proj.undo, 'Ctrl+Z'], ['Redo', Proj.redo, 'Ctrl+Shift+Z']]);
  if (ws === 'qfx') return menuAt(e.currentTarget, [['Play / stop', Qfx.togglePlay, 'Space'], null, ['Undo', Proj.undo, 'Ctrl+Z'], ['Redo', Proj.redo, 'Ctrl+Shift+Z']]);
  menuAt(e.currentTarget, [['Play', play, 'Space'], ['Random', randomSound, 'R'], ['Mutate', mutate, 'M'], ['New seed', newSeed, 'S'], ['New sound (first preset)', newSound], null, ['Revert to the loaded preset', () => { setParams(P().base); scheduleRender(true); }]]);
}
function viewMenu(e) {
  const b = document.body;
  menuAt(e.currentTarget, [
    ['Simple view', () => { setSetting('advanced', false); if (ws === 'mix') Mixer.render(); }, '', false, !SET.advanced], ['Advanced view', () => { setSetting('advanced', true); if (ws === 'mix') Mixer.render(); }, '', false, !!SET.advanced], null,
    ...(window.panPlugins.menu.length ? [...window.panPlugins.menu, null] : []),
    ['Status bar', () => b.classList.toggle('noStatus'), '', false, !b.classList.contains('noStatus')], null,
    ['Start window…', () => Proj.openStart()], ['Preferences…', openPrefs, 'Ctrl+,'], ['Pan manual', () => openDocs('start'), 'F1']]);
}
async function newProjectFlow() { await Proj.openStart(); }
async function importAudio() {
  const ids = await Media.importFiles(await Media.pickFiles(ws !== 'qfx')); if (!ids.length) return;
  if (ws === 'qfx') return Qfx.setAsset(ids[0]);
  if (ws === 'mix') return Mixer.placeAssets(ids);
  toast(`${ids.length} file${ids.length > 1 ? 's' : ''} imported. Opening Quick FX.`); switchMode('qfx'); Qfx.setAsset(ids[0]);
}
function showTab(t) { Layout.showPanel(t, true); }


function wireKeys() {
  addEventListener('keydown', (e) => {
    const inField = e.target.matches('input[type=number], input[type=text], input:not([type]), textarea, select');
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if ($('.modal.open') && k !== 'f1') return;
    if (ctrl && k === 's') { e.preventDefault(); Proj.save(e.shiftKey); return; }
    if (ctrl && k === 'o') { e.preventDefault(); Proj.openDialog(); return; }
    if (ctrl && k === 'n' && !e.shiftKey) { e.preventDefault(); newProjectFlow(); return; }
    if (ctrl && k === 'k') { e.preventDefault(); saveToKit(); return; }
    if (ctrl && k === 'i') { e.preventDefault(); importAudio(); return; }
    if (ctrl && k === ',') { e.preventDefault(); openPrefs(); return; }
    if (ctrl && k === 'e') { e.preventDefault(); if (e.altKey) exportKitDialog(Kits.KIT); else if (e.shiftKey) exportDialog(); else quickExport(); return; }
    if (ctrl && !e.shiftKey && /^[1-9]$/.test(k)) { const w = Layout.allWorkspaces()[+k - 1]; if (w) { e.preventDefault(); useWorkspace(w.id); } return; }
    if (e.key === 'F1') { e.preventDefault(); openDocs('start'); return; }
    if (!inField && ctrl && k === 'z' && !synthWs() && !$('.modal.open')) { e.preventDefault(); e.shiftKey ? Proj.redo() : Proj.undo(); return; }
    if (!inField && ctrl && k === 'y' && !synthWs()) { e.preventDefault(); Proj.redo(); return; }
    if (mode === 'voice' && ws === 'voice' && ctrl && e.key === 'Enter') { e.preventDefault(); doRender(true); return; }
    if (inField) return;
    if (ws === 'mix' && !themeOpen) { if (Mixer.mixerKey(e)) return; }
    else if (ws === 'midi' && !themeOpen) { if (Midi.midiKey(e)) return; }
    else if (ws === 'qfx' && !themeOpen) { if (Qfx.qfxKey(e)) return; }
    else if (!ctrl && !e.altKey) {
      if (e.code === 'Space') { e.preventDefault(); play(); return; } if (k === 'r') return randomSound(); if (k === 'm') return mutate(); if (k === 's') return newSeed();
    }
    if (ctrl || e.altKey) return;
    if (k === 't') Layout.toggleDock('L'); else if (k === 'n') Layout.toggleDock('R');
  });
}

// ================================================================ start
async function init() {
  META = await jget('/api/meta'); loadSettings(META.settings); initTheme(); onThemeChange(() => { drawWave(); drawContour(); if (ws === 'mix') Mixer.render(); if (ws === 'qfx') Qfx.drawWave(); });
  wireTips(); Layout.setupSplitters(); wireKeys();
  Layout.setLayoutHooks({ use: useWorkspace, theme: openTheme, tabs: () => Layout.renderTabs(wsId, themeOpen), tour: () => startTour(tourCtx), docs: (d) => openDocs(d),
    shown: (id) => { if (id === 'library') Media.renderLibrary(); else if (id === 'files') Media.renderFiles(); else Panels.shown(id); },
    resized: () => { drawWave(); drawContour(); if (ws === 'mix') Mixer.render(); }, changed: () => { setTimeout(() => { drawWave(); drawContour(); }, 0); } });
  Panels.initPanels(); initAudioPrefs();
  const ctx = { getSound, getSoundForKit, soundName, linkTo, getLink: () => ws === 'qfx' ? Proj.P.doc.qfx.kitLink : P().link, loadNode, updateNode: async (id) => { const l = { kitId: Kits.KIT.id, nodeId: id }; if (await Kits.updateLinked(l)) toast('Updated from the editor'); }, status, showKitsTab: () => showTab('kits'), exportKit: () => exportKitDialog(Kits.KIT) };
  Kits.initKits(ctx); initExport(ctx); Kits.wireKits();
  // project + new workspaces
  Proj.bindApp({ collect, docChanged, assetsChanged, importDaw: () => importDaw(), tour: () => startTour(tourCtx), importFiles: async (files) => { const ids = await Media.importFiles(files); switchMode('mix'); Mixer.placeAssets(ids, null, 0, true); } });
  Proj.P.doc = Proj.newDoc(); engine.mx = Proj.P.doc.mixer;
  Mixer.mountMixer($('#mixWS')); Qfx.mountQfx($('#qfxWS'));
  Mixer.mixerHooks({ importDaw, exportMix, exportTrack: (t) => exportBufferDialog(() => mixdown(new Set([t.id])), t.name, 'Export track “' + t.name + '”'),
    exportClip: (t, c) => { const a = Proj.assetOf(c.asset); exportBufferDialog(async () => sliceBuf(c.reverse ? a.rev() : a.buffer, c.offset, c.offset + c.len * (c.rate || 1)), c.name || a.name, 'Export clip'); },
    trackToKit: async (t, many = false) => {
      if (!many) { kitTrack = t; try { await Kits.addCurrent(); } finally { kitTrack = null; } return; }
      const done = busy('Bouncing ' + t.name + '…'); try { const buf = await mixdown(new Set([t.id])); const id = Proj.addBufferAsset(buf, t.name); await Kits.addAssets([id]); toast(`“${t.name}” added to the kit`); } catch (e) { toast(e.message, 'warn'); } finally { done(); } },
    editClipInQfx: (tid, cid) => { const t = Proj.P.doc.mixer.tracks.find(x => x.id === tid), c = t?.clips.find(x => x.id === cid), a = c && Proj.assetOf(c.asset); if (!a) return;
      const part = sliceBuf(c.reverse ? a.rev() : a.buffer, c.offset, c.offset + c.len * (c.rate || 1)); const id = Proj.addBufferAsset(part, c.name || a.name, a.meta);
      switchMode('qfx'); Qfx.setAsset(id, { clipRef: { track: tid, clip: cid }, chain: [], rate: 1, amount: 1, gain: 0, reverse: false }); toast('Change the sound, then press “Apply to clip in Mixer”.'); } });
  Qfx.qfxHooks({ undo: Proj.undo, quickWav: quickExport, exportDialog, addToKit: saveToKit, toMixer,
    applyToClip: (ref, id, dur) => { const t = Proj.P.doc.mixer.tracks.find(x => x.id === ref.track), c = t?.clips.find(x => x.id === ref.clip); if (!c) return toast('That clip is gone from the Mixer', 'warn');
      Proj.checkpoint(); Object.assign(c, { asset: id, offset: 0, len: dur, rate: 1, reverse: false, fadeIn: Math.min(c.fadeIn || 0, dur), fadeOut: Math.min(c.fadeOut || 0, dur) }); switchMode('mix'); toast('Clip updated'); } });
  Media.wireFiles();
  Midi.mountMidi($('#midiWS'));
  const addParts = (parts, bpm, name) => { Proj.checkpoint(); if (bpm) Proj.P.doc.mixer.bpm = bpm; switchMode('mix');
    for (const p of parts) { const id = Midi.newPart(p.name, p.beats, p.notes, p.instrument || null); const t = Mixer.addMidiTrack(p.name, p.instrument || cloneInstrument('Chip Square')); Mixer.placeMidi(id, t.id, 0); } toast(`${parts.length} MIDI track${parts.length > 1 ? 's' : ''} added${name ? ' from ' + name : ''}`); };
  Mixer.mixerHooks({ newPart: (name, beats, notes = []) => Midi.newPart(name, beats, notes),
    pitchCorrect: async (tid, cid) => { const t = Proj.P.doc.mixer.tracks.find(x => x.id === tid), c = t?.clips.find(x => x.id === cid); if (!c) return;
      const r = await pitchCorrectDialog(c); if (r) { Proj.checkpoint(); Object.assign(c, { asset: r.id, offset: 0, len: r.dur, rate: 1, reverse: false, edit: r.edit }); Mixer.render(); Proj.markDirty(); } },
    exportDaw: (kind) => exportDaw(kind),
    generate: () => Midi.generatorDialog(), editMidi: (mid, tid) => { switchMode('midi'); Midi.open(mid, tid); }, exportMid: (mid) => Midi.exportMid(mid),
    addMidiParts: addParts, editInstrument: (tid) => { const t = Proj.P.doc.mixer.tracks.find(x => x.id === tid); const c = t?.clips[0]; if (!c) { const id = Midi.newPart(t.name, 16, [], t.instrument); switchMode('midi'); Midi.open(id, tid); return; } switchMode('midi'); Midi.open(c.midi, tid); },
    pitchEditor: (tid, cid) => { const t = Proj.P.doc.mixer.tracks.find(x => x.id === tid), c = t?.clips.find(x => x.id === cid); if (!c) return;
      openPitchEditor(c, (id, dur, edit) => { Object.assign(c, { asset: id, offset: 0, len: dur, rate: 1, reverse: false, edit, fadeIn: Math.min(c.fadeIn || 0, dur), fadeOut: Math.min(c.fadeOut || 0, dur) }); Mixer.render(); if (engine.playing) engine.play(engine.position()); }); } });
  Midi.midiHooks({ addToKit: saveToKit, toMixer: (mid, inst) => { switchMode('mix'); Mixer.placeMidi(mid, null, null, inst); toast('Added to the Mixer on a MIDI track'); },
    bounced: (b, name) => { const id = Proj.addBufferAsset(b, name + ' (bounce)'); toast('Bounced to audio: it is in the Files tab'); Media.renderFiles(); return id; },
    generated: (g, o) => { addParts(g.parts.map(p => ({ name: p.name, beats: g.beats, notes: p.notes, instrument: cloneInstrument(p.instrument) })), g.bpm, o.style); },
    synthSound: (k) => { const s = S[k]; if (!Object.keys(s.params).length) return null; const snd = { kind: k, params: s.params, qualities: s.qualities, seed: s.seed }; if (k === 'voice') { snd.text = k === mode ? $('#text').value : s.text; snd.lang = s.lang || 'en'; } return { sound: snd, label: s.label }; } });
  wireAddonCards();
  $('#kitImportFolder').onclick = async () => { const go = await confirmBox('Import a folder as a kit: Pan keeps its sub-folders and imports only audio files (WAV, MP3, OGG, FLAC, AIFF, M4A…) and MIDI files (.mid). Images, documents and anything else are skipped. Continue?', 'Choose folder…'); if (!go) return;
    const inp = document.createElement('input'); inp.type = 'file'; inp.webkitdirectory = true; inp.onchange = () => Kits.importFolder(inp.files); inp.click(); };
  window.pan = { openInQfx: (id) => { switchMode('qfx'); Qfx.setAsset(id); }, addToMixer: (ids) => toMixer(ids), afterImport: () => { switchMode('mix', true); Mixer.render(); } };
  $('#panFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) Proj.openFileObject(f); };
  $('#fileBtn').onclick = fileMenu; $('#soundBtn').onclick = soundMenu; $('#viewBtn').onclick = viewMenu; $('#windowBtn').onclick = (e) => Layout.windowMenu(e.currentTarget); $('#workspaceBtn').onclick = (e) => Layout.workspaceMenu(e.currentTarget);
  $('#saveBtn').onclick = () => Proj.save(); $('#mcpBtn').onclick = openMcpDialog; $('#helpBtn').onclick = () => openDocs('');
  K.init({ id: 'pan', name: 'Pan', toast, i18nRoots: ['header', '#wsTabs', '.menu', '#splash', '#bigModal', '#askModal', '#busyModal', '#docsModal .pe-head', '#tip', '#tour'] }); K.syncSuiteTheme(applySuiteChoice); K.topbar({ claude: $('#mcpBtn'), help: $('#helpBtn') });   // Claude · Report a bug · Help, as in every Kitchen program

  [['#playBtn', 'play', 'Play'], ['#randBtn', 'dice-5', 'Random'], ['#mutBtn', 'wand-sparkles', 'Mutate'], ['#qexpBtn', 'download', 'Quick WAV'], ['#saveSoundBtn', 'star', 'Save as preset'], ['#addKitBtn', 'package', 'Add to kit'], ['#kitAddSound', 'plus', 'Add sound'], ['#kitAddFolder', 'folder-plus', 'New folder'], ['#kitExport', 'package', 'Export kit…']].forEach(([id, i, t]) => { const el = $(id); if (el) el.innerHTML = ic(i, 14) + t; });
  $('#playBtn').onclick = play; $('#wave').onclick = play; $('#randBtn').onclick = randomSound; $('#mutBtn').onclick = mutate; $('#seedBtn').onclick = newSeed;
  $('#seed').onchange = (e) => { P().seed = Math.max(1, +e.target.value | 0); touched(); scheduleRender(true, 0); };
  $('#qexpBtn').onclick = quickExport; $('#saveSoundBtn').onclick = savePreset; $('#addKitBtn').onclick = saveToKit;
  $('#clearMix').onclick = () => { P().mix = {}; renderMixer(); markPresets(); updateLabel(); };
  $('#clearQ').onclick = () => { P().qualities = {}; syncQualities(); updateLabel(); touched(); scheduleRender(true); };
  $('#resetP').onclick = () => { setParams(P().base); touched(); scheduleRender(true); };
  $('#impFile').onchange = (e) => { e.target.files[0] && importPatch(e.target.files[0]); e.target.value = ''; };
  $('#text').addEventListener('input', () => { countChars(); P().text = $('#text').value; touched(); });
  $('#text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doRender(true); } });
  $('#speakBtn').onclick = () => { P().playNext = true; doRender(true); }; $('#sample').onclick = () => { $('#text').value = META.voice.default_text[$('#lang').value]; countChars(); touched(); P().playNext = true; doRender(true); };
  $('#lang').onchange = () => { P().lang = $('#lang').value; sampleText(); countChars(); touched(); P().playNext = true; doRender(true); };
  $('#text').maxLength = META.voice.max_chars;
  addEventListener('resize', () => { drawWave(); drawContour(); if (ws === 'mix') Mixer.render(); });
  addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); if (synthWs()) document.body.classList.add('dropping'); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  addEventListener('drop', async (e) => {
    document.body.classList.remove('dropping'); const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return; e.preventDefault();
    const pan = files.find(f => /\.pan$/i.test(f.name)), json = files.find(f => /\.json$/i.test(f.name)), th = files.find(f => /\.uitheme$/i.test(f.name));
    if (th) { await importThemeFile(th); if (document.getElementById('themePanel')?.style.display !== 'none') openTheme?.(); return; }
    if (pan) return Proj.openFileObject(pan);
    if (json && synthWs()) return importPatch(json);
    const ids = await Media.importFiles(files); if (!ids.length) return;
    if (ws === 'mix') Mixer.placeAssets(ids); else { switchMode('qfx'); Qfx.setAsset(ids[0]); }
  });
  if (NATIVE) wireDesktop();           // the desktop app asks "save changes?" itself (like Whisk)
  else addEventListener('beforeunload', (e) => { if (Proj.P.dirty && Proj.hasContent()) { e.preventDefault(); e.returnValue = ''; } });
  wireContextMenu();
  await loadPlugins();
  wsId = Layout.wsDef(SET.active_ws) ? SET.active_ws : 'voice'; ws = '_'; switchMode(Layout.wsDef(wsId).editor, true); await Kits.initialKit(); connectEvents(); Proj.updateTitle();
  status('ready — press Space or click the screen to play · hover anything and wait for help · F1 opens the manual');
  // open a .pan given on the command line / by a second launch, else the start window
  const st = Proj.P.startup = await jget('/api/startup'); const qOpen = new URLSearchParams(location.search).get('open');
  if (qOpen || st.open) { history.replaceState(null, '', '/'); await Proj.openPath(qOpen || st.open); }
  else if (NATIVE && await openNativePaths(await NATIVE.startupFiles())) { }
  else if (SET.show_start !== false) await Proj.openStart();
  maybeTour(tourCtx); firstRunQuestions();
}
// ================================================================ desktop app (Electron): closing, shortcuts, files from Explorer
let closing = false;
async function onCloseRequest() {
  if (closing) return; closing = true;
  try {
    if (Proj.P.dirty && Proj.hasContent()) {
      const r = await saveChangesDialog(Proj.P.doc.name || 'Untitled', 'closing');
      if (r === 'cancel') { closing = false; return; }
      if (r === 'save' && !(await Proj.save())) { closing = false; return; }
      if (r === 'discard') await Proj.writeRecovery().catch(() => { });
    } else await fetch('/api/project/recovery/clear', { method: 'POST' }).catch(() => { });
  } catch (e) { console.error(e); }
  NATIVE.closeNow();
}
function wireDesktop() {
  NATIVE.onCloseRequest(onCloseRequest);
  NATIVE.onOpenPaths((paths) => openNativePaths(paths));
  document.title = 'Pan';
}
/** files Windows gave us (double-click on a .pan or .uitheme, or "Open with Pan") */
async function openNativePaths(paths) {
  for (const p of paths || []) {
    if (/\.uitheme$/i.test(p)) { const t = await NATIVE.readText(p); if (t) await importThemeFile({ text: async () => t }); continue; }
    if (/\.pan$/i.test(p)) { if (await Proj.confirmLeave()) await Proj.openPath(p); return true; }
  }
  return false;
}
/** first start of the desktop app: offer the desktop shortcut and "open .pan files with Pan" (Windows) */
async function firstRunQuestions() {
  if (!NATIVE) return; const info = await NATIVE.info(); if (!info.firstRun || info.platform !== 'win32') return;
  for (let i = 0; i < 600 && document.querySelector('#splash.open, .modal.open, #tour.on'); i++) await new Promise(r => setTimeout(r, 400));
  const m = $('#askModal');
  m.innerHTML = `<div class="mini"><b>Welcome to Pan</b><div class="muted">Pan is ready to use from this folder. A <b>Pan</b> shortcut was added to the Start menu, so searching “Pan” finds it.</div>
    <label class="chk"><input type="checkbox" id="frDesk" checked> Add a Pan shortcut to the desktop</label>
    <label class="chk"><input type="checkbox" id="frAssoc" checked> Open .pan projects and .uitheme themes with Pan (double-click in Explorer)</label>
    <div class="hint">Keep the Pan folder together: Pan.exe needs the files next to it, so start Pan from the shortcut instead of copying Pan.exe. You can do this later in Preferences.</div>
    <div class="row end"><button class="primary" data-ok>OK</button></div></div>`;
  m.classList.add('open');
  await new Promise(r => { $('[data-ok]', m).onclick = r; });
  const desk = $('#frDesk').checked, assoc = $('#frAssoc').checked; m.classList.remove('open'); m.innerHTML = '';
  if (desk) { const r = await NATIVE.desktopShortcut(true); toast(r.ok ? 'Desktop shortcut added' : 'Could not add the shortcut: ' + r.why, r.ok ? '' : 'warn'); }
  if (assoc) await NATIVE.registerPanFiles();
  await NATIVE.firstRunDone();
}

// ================================================================ right-click: Pan's own menus everywhere (no browser menu)
function wireContextMenu() {
  addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return;                         // a part of Pan already showed its own menu
    e.preventDefault();
    const t = e.target, field = t.closest('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color]), textarea');
    if (field) {
      const sel = field.selectionStart !== field.selectionEnd, ro = field.readOnly || field.disabled;
      const ex = (c) => { field.focus(); document.execCommand(c); };
      return menu(e, [['Undo', () => ex('undo'), 'Ctrl+Z', ro, false, 'undo-2'], null, ['Cut', () => ex('cut'), 'Ctrl+X', !sel || ro, false, 'scissors'], ['Copy', () => ex('copy'), 'Ctrl+C', !sel, false, 'copy'],
        ['Paste', async () => { try { const txt = await navigator.clipboard.readText(); field.focus(); document.execCommand('insertText', false, txt); } catch { ex('paste'); } }, 'Ctrl+V', ro, false, 'clipboard'], null, ['Select all', () => { field.focus(); field.select(); }, 'Ctrl+A', false, false, 'text-select']]);
    }
    if (t.closest('.modal.open, #tour, .menu')) return;
    const docEl = t.closest('[data-doc]'), synth = synthWs();
    menu(e, [
      ...(synth ? [['Play', play, 'Space', false, false, 'play'], ['Random sound', randomSound, 'R', false, false, 'dices'], ['Mutate', mutate, 'M', false, false, 'sparkles'], null] : []),
      ['Undo', () => Proj.undo?.(), 'Ctrl+Z', synth, false, 'undo-2'], ['Redo', () => Proj.redo?.(), 'Ctrl+Shift+Z', synth, false, 'redo-2'], null,
      [ws === 'mix' ? 'Add the mix to the kit' : 'Add to kit', saveToKit, 'Ctrl+K', false, false, 'package-plus'], ['Save project', () => Proj.save(), 'Ctrl+S', false, false, 'save'], null,
      ['Panels…', () => Layout.windowMenu($('#windowBtn')), '', false, false, 'app-window'], ['Customize Theme…', openTheme, '', false, false, 'palette'], ['Preferences…', () => openPrefs(), 'Ctrl+,', false, false, 'settings'],
      ...(docEl ? [null, ['Help on this', () => openDocs(docEl.dataset.doc), 'F1', false, false, 'circle-help']] : [])]);
  });
}

const tourCtx = { use: (id) => useWorkspace(id), theme: openTheme, closeTheme: () => closeTheme(), current: () => wsId };
init().catch(e => { document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:60px;color:#f88;background:#000d;padding:20px;z-index:200">Pan failed to start: ${esc(e.message)}\n${esc(e.stack || '')}</pre>`); console.error(e); });
