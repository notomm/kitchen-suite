// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pitch & Time editor (Melodyne-style, simplified): Pan finds the notes in a recording; drag a note to change its pitch,
// straighten wobbly notes, snap everything to a key, shift the formants (voice character) and stretch the timing.
import { ic } from './icons.js';
import { $, $$, esc, toast } from './ui.js';
import { assetOf, addBufferAsset, checkpoint } from './project.js';
import { dsp, engine } from './audio/shared.js';
import { slice } from './audio/codec.js';
import { noteName } from './audio/instruments.js';
import { KEYS, SCALES } from './gen.js';

export async function openPitchEditor(clip, onApply) {
  const ed = clip.edit || {}, src = ed.src || { asset: clip.asset, offset: clip.offset, len: clip.len * (clip.rate || 1), reverse: !!clip.reverse };
  const sa = assetOf(src.asset); if (!sa) return toast('The audio of this clip is missing', 'warn');
  const part = slice(src.reverse ? sa.rev() : sa.buffer, src.offset, src.offset + src.len);
  let tr; try { tr = await dsp('pitchtrack', part, {}, 'Finding the notes'); } catch (e) { return toast(e.message, 'warn'); }
  const notes = tr.notes.map((n, i) => ({ ...n, dm: (ed.notes && ed.notes.length === tr.notes.length) ? ed.notes[i] : 0 }));
  const S = { semis: ed.semis || 0, cents: ed.cents || 0, formant: ed.formant || 0, keep: ed.keepFormants !== false, stretch: ed.stretch || 1, corr: ed.corr || 0, key: ed.key ?? 0, scale: ed.scale || 'major' };
  const dur = part.duration, midis = notes.map(n => n.midi), lo = Math.floor(Math.min(48, ...midis) - 3), hi = Math.ceil(Math.max(72, ...midis) + 3);
  const m = $('#bigModal'); let selN = -1, player = null;
  m.innerHTML = `<div class="docwin pe" data-doc="pitch-editor"><div class="dochead"><b>Pitch &amp; Time</b><span class="muted">${esc(clip.name || sa.name)} · ${notes.length} note${notes.length === 1 ? '' : 's'} found</span><span class="spacer" style="flex:1"></span><button class="ghost" data-x>✕ Close</button></div>
    <div class="pe-bar"><div class="sliders pe-sl">
      <label title="Move everything up or down (semitones)"><span>Pitch</span><input type="range" id="peSemi" min="-12" max="12" step="1" value="${S.semis}"><em></em></label>
      <label title="Fine tuning in cents (100 = one semitone)"><span>Fine</span><input type="range" id="peCents" min="-100" max="100" step="1" value="${S.cents}"><em></em></label>
      <label title="Voice character: lower = bigger / deeper throat, higher = smaller / chipmunk, without changing the notes"><span>Formant</span><input type="range" id="peForm" min="-12" max="12" step="0.5" value="${S.formant}"><em></em></label>
      <label title="Length without changing the pitch: 50% = twice as fast, 200% = twice as slow"><span>Time</span><input type="range" id="peTime" min="0.5" max="2" step="0.01" value="${S.stretch}"><em></em></label>
      <label title="Straighten the pitch inside each note (vibrato and drift): 0 = natural, 100% = perfectly straight (robotic)"><span>Straighten</span><input type="range" id="peCorr" min="0" max="1" step="0.05" value="${S.corr}"><em></em></label></div>
      <div class="pe-tools"><label class="chk"><input type="checkbox" id="peKeep" ${S.keep ? 'checked' : ''}> Keep formants when changing pitch (natural voice)</label>
      <div class="row" style="margin:0">Key <select id="peKey">${KEYS.map((k, i) => `<option value="${i}" ${i === S.key ? 'selected' : ''}>${k}</option>`).join('')}</select><select id="peScale">${Object.keys(SCALES).map(s => `<option ${s === S.scale ? 'selected' : ''}>${s}</option>`).join('')}<option value="chromatic" ${S.scale === 'chromatic' ? 'selected' : ''}>chromatic</option></select><button id="peSnap" title="Move every note to the nearest note of the key (auto-tune)">Snap notes to key</button><button id="peReset">Reset</button></div>
      <div class="row" style="margin:0"><button id="pePlayO" class="icb">${ic('play', 14)} Original</button><button id="pePlayE" class="primary icb">${ic('play', 14)} Edited</button><span class="muted" id="peInfo"></span></div></div></div>
    <div class="pe-wrap"><canvas id="peCv"></canvas></div>
    <div class="row pad"><span class="muted">Drag a note up or down to change it (Alt = fine, in cents). The grey line is the pitch Pan heard; coloured blocks are the notes.</span><span class="spacer" style="flex:1"></span><button data-x>Cancel</button><button class="primary" id="peApply">Apply to clip</button></div></div>`;
  m.classList.add('open');
  const cv = $('#peCv'), wrap = $('.pe-wrap', m);
  const lbl = () => { $('#peSemi').nextElementSibling.textContent = (S.semis > 0 ? '+' : '') + S.semis + ' st'; $('#peCents').nextElementSibling.textContent = (S.cents > 0 ? '+' : '') + S.cents + ' ct';
    $('#peForm').nextElementSibling.textContent = (S.formant > 0 ? '+' : '') + S.formant + ' st'; $('#peTime').nextElementSibling.textContent = Math.round(S.stretch * 100) + '%'; $('#peCorr').nextElementSibling.textContent = Math.round(S.corr * 100) + '%';
    $('#peInfo').textContent = `${(dur * S.stretch).toFixed(2)} s`; };
  const W = () => Math.max(wrap.clientWidth - 2, dur * 140), rowH = () => Math.max(9, (wrap.clientHeight - 10) / (hi - lo + 1));
  const X = (t) => t / dur * W(), Y = (p) => (hi - p) * rowH();
  function draw() {
    const w = W(), h = (hi - lo + 1) * rowH(), d = devicePixelRatio || 1; cv.width = w * d; cv.height = h * d; cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const g = cv.getContext('2d'), css = getComputedStyle(document.documentElement); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    const sc = SCALES[S.scale];
    for (let p = lo; p <= hi; p++) { const inKey = !sc || sc.includes(((p - S.key) % 12 + 12) % 12); g.fillStyle = [1, 3, 6, 8, 10].includes(p % 12) ? '#00000030' : '#ffffff06'; if (!inKey) g.fillStyle = '#00000055'; g.fillRect(0, Y(p) - rowH() / 2, w, rowH()); if (p % 12 === 0) { g.fillStyle = css.getPropertyValue('--muted'); g.font = '10px sans-serif'; g.fillText(noteName(p), 3, Y(p) + 3); } }
    g.strokeStyle = '#9aa09a'; g.globalAlpha = 0.6; g.lineWidth = 1; g.beginPath(); let pen = false;
    for (let f = 0; f < tr.f0.length; f++) { const hz = tr.f0[f]; if (!hz) { pen = false; continue; } const t = f * tr.hop / tr.sr + 0.012, y = Y(69 + 12 * Math.log2(hz / 440) + shiftAt(f)); if (pen) g.lineTo(X(t), y); else g.moveTo(X(t), y); pen = true; }
    g.stroke(); g.globalAlpha = 1;
    notes.forEach((n, i) => { const target = (n.dm || S.corr ? Math.round(n.midi) : n.midi) + n.dm + S.semis + S.cents / 100;
      g.fillStyle = i === selN ? '#ffffff' : css.getPropertyValue('--acc'); g.globalAlpha = n.dm ? 0.95 : 0.7;
      const x = X(n.a), ww = Math.max(4, X(n.b) - X(n.a)), y = Y(target) - rowH() * 0.45; g.beginPath(); g.roundRect(x, y, ww, rowH() * 0.9, 5); g.fill();
      g.globalAlpha = 1; g.fillStyle = '#000'; g.font = '10px sans-serif'; if (ww > 24) g.fillText(noteName(Math.round(target)), x + 4, y + rowH() * 0.6); });
  }
  // per pitch-track frame: semitone shift (note moves + straightening + global)
  function shiftAt(f) {
    const t = f * tr.hop / tr.sr, n = notes.find(n => t >= n.a && t < n.b), glob = S.semis + S.cents / 100; if (!n) return glob;
    const hz = tr.f0[f], cur = hz ? 69 + 12 * Math.log2(hz / 440) : n.midi, center = (n.dm || S.corr ? Math.round(n.midi) : n.midi) + n.dm;
    return glob + (center - n.midi) + S.corr * (n.midi - cur);
  }
  function ratioCurve() {
    const r = new Float32Array(tr.f0.length + 8), raw = Array.from({ length: tr.f0.length }, (_, f) => shiftAt(f));
    for (let f = 0; f < r.length; f++) { let s = 0, k = 0; for (let j = f - 2 - 4; j <= f - 2 + 4; j++) { const v = raw[Math.max(0, Math.min(raw.length - 1, j))]; s += v; k++; } r[f] = Math.pow(2, (s / k) / 12); }
    return r;
  }
  async function renderEdited() {
    const out = await dsp('vocode', part, { ratio: ratioCurve(), formant: S.formant, keepFormants: S.keep, stretch: S.stretch }, 'Rendering pitch and time');
    const b = new AudioBuffer({ numberOfChannels: out.length, length: out[0].length, sampleRate: 44100 }); out.forEach((d, i) => b.copyToChannel(d, i)); return b;
  }
  const stopP = () => { if (player) { try { player.stop(); } catch { } player = null; } };
  const playBuf = async (b) => { await engine.init(); stopP(); if (engine.playing) engine.stop(); const s = engine.ctx.createBufferSource(); s.buffer = b; s.connect(engine.out); s.start(); player = s; };
  const close = () => { stopP(); m.classList.remove('open'); m.innerHTML = ''; removeEventListener('resize', draw); };
  $$('[data-x]', m).forEach(b => b.onclick = close);
  for (const [id, k] of [['peSemi', 'semis'], ['peCents', 'cents'], ['peForm', 'formant'], ['peTime', 'stretch'], ['peCorr', 'corr']]) $('#' + id).oninput = (e) => { S[k] = +e.target.value; lbl(); draw(); };
  $('#peKeep').onchange = (e) => { S.keep = e.target.checked; };
  $('#peKey').onchange = (e) => { S.key = +e.target.value; draw(); }; $('#peScale').onchange = (e) => { S.scale = e.target.value; draw(); };
  $('#peSnap').onclick = () => { const sc = SCALES[S.scale]; notes.forEach(n => { const base = Math.round(n.midi); let best = base, bd = 99; for (let p = base - 2; p <= base + 2; p++) { if (sc && !sc.includes(((p - S.key) % 12 + 12) % 12)) continue; if (Math.abs(p - n.midi) < bd) { bd = Math.abs(p - n.midi); best = p; } } n.dm = best - base; }); if (!S.corr) { S.corr = 0.5; $('#peCorr').value = 0.5; } lbl(); draw(); toast('Notes snapped to ' + KEYS[S.key] + ' ' + S.scale); };
  $('#peReset').onclick = () => { notes.forEach(n => n.dm = 0); Object.assign(S, { semis: 0, cents: 0, formant: 0, stretch: 1, corr: 0 }); ['peSemi', 'peCents', 'peForm', 'peCorr'].forEach(i => $('#' + i).value = 0); $('#peTime').value = 1; lbl(); draw(); };
  $('#pePlayO').onclick = () => playBuf(part);
  $('#pePlayE').onclick = async () => { try { playBuf(await renderEdited()); } catch (e) { toast(e.message, 'warn'); } };
  $('#peApply').onclick = async () => {
    try { const b = await renderEdited(); stopP(); checkpoint();
      const id = addBufferAsset(b, sa.name.replace(/ \(edit.*$/, '') + ' (edited)', sa.meta);
      onApply(id, b.duration, { src, notes: notes.map(n => n.dm), semis: S.semis, cents: S.cents, formant: S.formant, keepFormants: S.keep, stretch: S.stretch, corr: S.corr, key: S.key, scale: S.scale }); close(); toast('Pitch & time applied. Ctrl+Z to undo.'); }
    catch (e) { toast(e.message, 'warn'); }
  };
  cv.onpointerdown = (e) => {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; const t = x / W() * dur;
    selN = notes.findIndex(n => { const target = (n.dm || S.corr ? Math.round(n.midi) : n.midi) + n.dm + S.semis + S.cents / 100; return t >= n.a && t <= n.b && Math.abs(Y(target) - y) < rowH() * 0.7; });
    draw(); if (selN < 0) return; const n = notes[selN], dm0 = n.dm, y0 = e.clientY; cv.setPointerCapture(e.pointerId);
    cv.onpointermove = (ev) => { const d = (y0 - ev.clientY) / rowH(); n.dm = ev.altKey ? Math.round((dm0 + d) * 10) / 10 : Math.round(dm0 + d); draw(); };
    cv.onpointerup = () => { cv.onpointermove = null; cv.onpointerup = null; };
  };
  addEventListener('resize', draw); lbl(); requestAnimationFrame(draw);
}

// ---------------------------------------------------------------- pitch correction (auto-tune to a key)
const SC = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], 'harmonic minor': [0, 2, 3, 5, 7, 8, 11], pentatonic: [0, 2, 4, 7, 9], 'minor pentatonic': [0, 3, 5, 7, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const KN = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
function guessKey(notes) {        // the major/minor key whose notes cover most of the sung time
  const w = new Float64Array(12); for (const n of notes) w[((Math.round(n.midi) % 12) + 12) % 12] += (n.b - n.a) || 1;
  let best = { key: 0, scale: 'major', s: -1 };
  for (const scale of ['major', 'minor']) for (let k = 0; k < 12; k++) { let s = 0; for (const iv of SC[scale]) s += w[(k + iv) % 12]; s += w[k] * 0.3; if (s > best.s) best = { key: k, scale, s }; }
  return best;
}
/** Pitch-aware correction: every sung or played note is pulled to the nearest note of the key. Returns {id, dur, edit} or null. */
export async function pitchCorrectDialog(clip) {
  const ed = clip.edit || {}, src = ed.src || { asset: clip.asset, offset: clip.offset, len: clip.len * (clip.rate || 1), reverse: !!clip.reverse };
  const sa = assetOf(src.asset); if (!sa) { toast('The audio of this clip is missing', 'warn'); return null; }
  const part = slice(src.reverse ? sa.rev() : sa.buffer, src.offset, src.offset + src.len);
  let tr; try { tr = await dsp('pitchtrack', part, {}, 'Listening to the notes'); } catch (e) { toast(e.message, 'warn'); return null; }
  if (!tr.notes.length) { toast('Pan found no clear notes in this clip (pitch correction works on one voice or instrument)', 'warn'); return null; }
  const g = guessKey(tr.notes);
  const m = $('#askModal');
  m.innerHTML = `<div class="mini" data-doc="pitch-correction"><b>Pitch correction</b><div class="muted">Pulls every note to the nearest note of the key, like Logic's Pitch Correction. Pan heard ${tr.notes.length} notes and thinks the key is <b>${KN[g.key]} ${g.scale}</b>.</div>
    <div class="opts"><span>Key</span><select id="pcKey">${KN.map((k, i) => `<option value="${i}" ${i === (ed.pcKey ?? g.key) ? 'selected' : ''}>${k}</option>`).join('')}</select>
    <span>Scale</span><select id="pcScale">${Object.keys(SC).map(s => `<option ${s === (ed.pcScale || g.scale) ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
    <div class="sliders"><label title="How far notes are pulled (100% = exactly on the note)"><span>Amount</span><input type="range" id="pcAmt" min="0" max="100" value="${Math.round((ed.pcAmt ?? 0.9) * 100)}"><em></em></label>
    <label title="How fast a note is pulled to the key: slow keeps natural slides and vibrato, fast is the 'robot' effect"><span>Speed</span><input type="range" id="pcSpd" min="0" max="100" value="${Math.round((ed.pcSpd ?? 0.4) * 100)}"><em></em></label></div>
    <div class="row end"><button data-x>Cancel</button><button id="pcPrev">${ic('play', 13)} Preview</button><button class="primary" data-ok>Apply</button></div></div>`;
  m.classList.add('open');
  const lbl = () => { $('#pcAmt').nextElementSibling.textContent = $('#pcAmt').value + '%'; const v = +$('#pcSpd').value; $('#pcSpd').nextElementSibling.textContent = v > 85 ? 'robot' : v > 50 ? 'fast' : v > 20 ? 'natural' : 'slow'; };
  lbl(); $('#pcAmt').oninput = lbl; $('#pcSpd').oninput = lbl;
  const opts = () => ({ key: +$('#pcKey').value, scale: $('#pcScale').value, amt: +$('#pcAmt').value / 100, spd: +$('#pcSpd').value / 100 });
  const render = async (o) => {
    const pcs = SC[o.scale], hop = tr.hop || 256, sr = tr.sr || 44100, tau = 0.004 + (1 - o.spd) * 0.15, k = 1 - Math.exp(-(hop / sr) / tau);
    const ratio = new Float32Array(tr.f0.length + 8); let corr = 0;
    for (let f = 0; f < ratio.length; f++) {
      const hz = tr.f0[Math.min(f, tr.f0.length - 1)]; let target = 0;
      if (hz > 0) { const mm = 69 + 12 * Math.log2(hz / 440); let best = 99; for (let o2 = -1; o2 <= 1; o2++) for (const iv of pcs) { const n = Math.round((mm - o.key - iv) / 12) * 12 + o.key + iv + o2 * 12; if (Math.abs(n - mm) < Math.abs(best)) best = n - mm; } target = best * o.amt; }
      corr += (target - corr) * (hz > 0 ? k : 0.2); ratio[f] = Math.pow(2, corr / 12);
    }
    const out = await dsp('vocode', part, { ratio, keepFormants: true, formant: ed.formant || 0, stretch: ed.stretch || 1 }, 'Correcting the pitch');
    const b = new AudioBuffer({ numberOfChannels: out.length, length: out[0].length, sampleRate: 44100 }); out.forEach((d, i) => b.copyToChannel(d, i)); return b;
  };
  let player = null; const stopP = () => { try { player?.stop(); } catch { } player = null; };
  $('#pcPrev').onclick = async () => { stopP(); const b = await render(opts()); await engine.init(); player = engine.ctx.createBufferSource(); player.buffer = b; player.connect(engine.out); player.start(); };
  return new Promise((res) => {
    const close = (v) => { stopP(); m.classList.remove('open'); m.innerHTML = ''; res(v); };
    $('[data-x]', m).onclick = () => close(null);
    $('[data-ok]', m).onclick = async () => { const o = opts(); const b = await render(o); const id = addBufferAsset(b, sa.name.replace(/ \((tuned|stretch).*$/, '') + ' (tuned)', sa.meta);
      close({ id, dur: b.duration, edit: { ...ed, src, pcKey: o.key, pcScale: o.scale, pcAmt: o.amt, pcSpd: o.spd } }); toast(`Tuned to ${KN[o.key]} ${o.scale}. Ctrl+Z to undo.`); };
  });
}
