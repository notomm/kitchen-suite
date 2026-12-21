// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Quick FX workspace: one sound, one click to give it a look (Pan Retro, Radio, Cave…), quick tools, export.
// For people who just want to effect a recording without the full Mixer.
import { $, $$, esc, toast, SET, setSetting, choose } from './ui.js';
import { P, assetOf, addBufferAsset, checkpoint, markDirty } from './project.js';
import { engine, busy } from './audio/shared.js';
import { fxPlayer, renderFx } from './audio/engine.js';
import { PRESETS, clonePreset } from './audio/fx.js';
import { renderChain } from './fxui.js';
import { resolveDrop, canDrop, importFiles, pickFiles, fmtDur, stopPreview, rawPrompt } from './media.js';
import { denoise, splitStems, stemsResult, STEMS } from './tools.js';
import { slice, normalize, fromChannels, SR } from './audio/codec.js';
import { ic } from './icons.js';

let root = null, player = null, playT0 = 0, playFrom = 0, raf = 0, ab = 'after', loop = false, rec = null, hooks = {};
const Q = () => P.doc.qfx;
const src = () => { const a = assetOf(Q().asset); return a ? (Q().reverse ? a.rev() : a.buffer) : null; };
export const qfxHooks = (h) => { hooks = h; };

export function mountQfx(el) {
  root = el;
  el.innerHTML = `<div class="card" data-doc="quickfx">
      <div class="row" style="margin-top:0"><button id="qImport" class="icb" title="Open an audio file from your computer (WAV, MP3, OGG, FLAC, AIFF…)">${ic('folder-open', 14)}Import file…</button>
        <button id="qRec" class="icb rec" data-doc="recording" title="Record from your microphone (click again to stop)">● Record</button>
        <span class="muted">or drag a sound here from Kits, Library or Files</span><span class="spacer"></span><b id="qName"></b><span class="muted" id="qDur"></span></div>
      <div class="screen qwrap"><div class="lcdlabel"><span><i id="qLed"></i><span id="qLabel">no sound</span></span><span id="qSelInfo"></span></div><canvas id="qWave" title="Click to play from here · drag to select a part (for Trim, or as a noise sample)"></canvas>
        <div class="qtrim l" id="qTrimL" data-doc="qfx-trim" title="Drag the scissors to cut off the start (snaps to the waveform, see Snap)">${ic('scissors', 13)}</div><div class="qtrim r" id="qTrimR" data-doc="qfx-trim" title="Drag the scissors to cut off the end (snaps to the waveform, see Snap)">${ic('scissors', 13)}</div>
        <div class="qdrop" id="qDrop"><b>Drop a sound here</b><span>or Import a file, or Record</span></div></div>
      <div class="transport" style="margin-top:8px"><button id="qPlay" class="primary icb" title="Play / stop (Space)">${ic('play', 14)}Play</button>
        <div class="seg2" data-doc="quickfx" title="Compare the original with the effected sound (A)"><button id="qBefore">Original</button><button id="qAfter" class="on">With effects</button></div>
        <label class="field" title="Play over and over"><input type="checkbox" id="qLoop"> loop</label><span class="spacer"></span>
        <label class="tiny" data-doc="qfx-trim" title="Where the trim scissors snap: to a zero crossing (no clicks) or to the start of a hit / note (transient)">Snap <select id="qSnap"><option value="zero">zero crossings</option><option value="transient">transients</option><option value="off">off</option></select></label>
        <button id="qClearSel" class="ghost" title="Clear the selection">clear selection</button></div></div>
    <div class="card" data-doc="looks"><div class="sect" style="margin-top:0">Looks <span class="muted" style="text-transform:none;letter-spacing:0">one click effects · fine-tune them on the right</span></div>
      <div class="looks" id="qLooks"></div>
      <div class="sliders qsl"><label title="How much of the effect you hear: 0 = original, 100 = full effect"><span>Amount</span><input type="range" id="qAmt" min="0" max="1" step="0.01"><em></em></label>
        <label title="Speed like a tape: faster = higher and shorter, slower = deeper and longer (double-click: 1×)"><span>Speed / pitch</span><input type="range" id="qRate" min="0.25" max="3" step="0.01"><em></em></label>
        <label title="Output volume (double-click: 0 dB)"><span>Volume</span><input type="range" id="qGain" min="-24" max="18" step="0.5"><em></em></label></div>
      <label class="chk"><input type="checkbox" id="qRev"> Reverse (play backwards)</label></div>
    <div class="card" data-doc="qtools"><div class="sect" style="margin-top:0">Tools</div><div class="row wrap">
      <button id="qTrim" title="Keep only the selected part">Trim to selection</button><button id="qCut" title="Remove the selected part">Delete selection</button>
      <button id="qNorm" title="As loud as possible without clipping">Normalize</button><button id="qDenoise" data-doc="denoise" title="Remove hiss, hum and background noise. Select a bit with only noise first for best results.">Noise reduction…</button>
      <button id="qStems" data-doc="splitter" title="Split a song into vocals, drums, bass and music">Split stems…</button><button id="qUndo" title="Undo (Ctrl+Z)">${ic('undo-2', 14)}</button></div></div>
    <div class="card" data-doc="export"><div class="sect" style="margin-top:0">Result</div><div class="row wrap">
      <button id="qApply" class="primary" style="display:none" title="Put the result back into the Mixer, replacing the clip you opened">Apply to clip in Mixer</button>
      <button id="qWav" class="icb" title="Save the result as a WAV file (Ctrl+E)">${ic('download', 14)}Quick WAV</button><button id="qExp" title="WAV or MP3 with options (Ctrl+Shift+E)">Export…</button>
      <button id="qKit" data-doc="save-kit" title="Add the result to the open kit (Ctrl+K). The original and the effects are kept, so you can change it later.">Add to kit</button><button id="qMix" title="Put the result on a new track in the Mixer">Send to Mixer</button></div></div>`;
  const looks = $('#qLooks');
  const grp = (g) => Object.entries(PRESETS).filter(([, p]) => (p.group || 'Looks') === g).map(([n, p]) => `<button data-look="${esc(n)}" title="${esc(p.desc)}">${ic(p.icon, 22)}<b>${esc(n)}</b></button>`).join('');
  looks.innerHTML = `<button data-look="" title="No effects">${ic('ban', 22)}<b>None</b></button>` + grp('Looks') + ['Guitar', 'Bass', 'Vocal', 'Plug-ins'].map(g => grp(g) ? `<div class="lookgrp">${{ Guitar: ic('guitar', 13) + ' Guitar amps &amp; pedals', Bass: ic('guitar', 13) + ' Bass', Vocal: ic('mic-vocal', 13) + ' Vocals' }[g] || ic('puzzle', 13) + ' Plug-ins'}</div>` + grp(g) : '').join('');
  $$('[data-look]', looks).forEach(b => b.onclick = () => { checkpoint(); Q().chain.splice(0, Q().chain.length, ...(b.dataset.look ? clonePreset(b.dataset.look) : [])); Q().look = b.dataset.look; if (Q().amount === 0) Q().amount = 1; liveChain(true); renderPanel(); syncControls(); if (!player && Q().asset) play(); });
  $('#qImport').onclick = async () => { const ids = await importFiles(await pickFiles(false)); if (ids[0]) setAsset(ids[0]); };
  $('#qRec').onclick = toggleRec; $('#qPlay').onclick = togglePlay;
  $('#qBefore').onclick = () => setAB('before'); $('#qAfter').onclick = () => setAB('after');
  $('#qLoop').onchange = (e) => { loop = e.target.checked; if (player) { player.src.loop = loop; setLoopPoints(); } };
  $('#qClearSel').onclick = () => { Q().sel = null; drawWave(); };
  const slider = (id, key, fmt, live) => { const i = $(id); let st = false;
    i.oninput = () => { if (!st) { checkpoint(); st = true; } Q()[key] = +i.value; i.nextElementSibling.textContent = fmt(+i.value); live(); };
    i.onchange = () => { st = false; markDirty(); };
    i.parentElement.ondblclick = (e) => { if (e.target === i) return; checkpoint(); Q()[key] = key === 'rate' ? 1 : key === 'amount' ? 1 : 0; syncControls(); live(); }; };
  slider('#qAmt', 'amount', v => Math.round(v * 100) + '%', () => player?.setAmount(ab === 'after' ? Q().amount : 0));
  slider('#qRate', 'rate', v => v.toFixed(2) + '×', () => { if (player) player.src.playbackRate.value = ab === 'after' ? Q().rate : 1; });
  slider('#qGain', 'gain', v => (v > 0 ? '+' : '') + v.toFixed(1) + ' dB', () => { if (player) player.out.gain.value = Math.pow(10, (ab === 'after' ? Q().gain : 0) / 20); });
  $('#qRev').onchange = (e) => { checkpoint(); Q().reverse = e.target.checked; drawWave(); restart(); };
  $('#qTrim').onclick = () => tool('trim'); $('#qCut').onclick = () => tool('cut'); $('#qNorm').onclick = () => tool('norm');
  $('#qDenoise').onclick = () => tool('denoise'); $('#qStems').onclick = () => tool('stems'); $('#qUndo').onclick = () => hooks.undo?.();
  $('#qWav').onclick = () => hooks.quickWav?.(); $('#qExp').onclick = async () => { if (await hooks.exportDialog?.()) markSaved(); };
  $('#qKit').onclick = async () => { if (await hooks.addToKit?.()) markSaved(); }; $('#qMix').onclick = sendToMixer; $('#qApply').onclick = applyToClip;
  wireWave();
  el.addEventListener('dragover', (e) => { if (canDrop(e.dataTransfer)) { e.preventDefault(); el.classList.add('dropping'); } });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('dropping'); });
  el.addEventListener('drop', async (e) => { el.classList.remove('dropping'); if (!canDrop(e.dataTransfer)) return; e.preventDefault(); e.stopPropagation(); const ids = await resolveDrop(e.dataTransfer); if (typeof ids[0] === 'object') return toast('That is a MIDI part: open it in the MIDI workspace'); if (ids[0]) setAsset(ids[0]); });
}

// ---------------------------------------------------------------- state -> UI
export function render() {
  if (!root || !P.doc) return; const q = Q(), a = assetOf(q.asset);
  $('#qDrop').style.display = a ? 'none' : ''; $('#qName').textContent = a?.name || ''; $('#qDur').textContent = a ? fmtDur(a.duration) : '';
  $('#qLabel').textContent = a ? (q.chain.length ? (q.look || 'custom effects') : 'no effects') : 'no sound';
  $('#qApply').style.display = q.clipRef ? '' : 'none'; $('#qKit').textContent = q.kitLink ? 'Update in kit' : 'Add to kit';
  $$('#qfxWS .card button:not(#qImport):not(#qRec):not(#qUndo)').forEach(b => { if (!b.closest('.looks') && !b.closest('.seg2')) b.disabled = !a; });
  syncControls(); drawWave(); renderPanel();
}
function syncControls() {
  const q = Q(); $('#qAmt').value = q.amount; $('#qAmt').nextElementSibling.textContent = Math.round(q.amount * 100) + '%';
  $('#qRate').value = q.rate; $('#qRate').nextElementSibling.textContent = (+q.rate).toFixed(2) + '×';
  $('#qGain').value = q.gain; $('#qGain').nextElementSibling.textContent = (q.gain > 0 ? '+' : '') + (+q.gain).toFixed(1) + ' dB';
  $('#qRev').checked = !!q.reverse; $$('[data-look]').forEach(b => b.classList.toggle('on', (q.look || '') === b.dataset.look && (q.look ? q.chain.length > 0 : !q.chain.length)));
  $('#qLabel').textContent = assetOf(q.asset) ? (q.chain.length ? (q.look || 'custom effects') : 'no effects') : 'no sound';
}
export function renderPanel() {
  const el = $('#fxPanel'); if (!el || document.body.dataset.ws !== 'qfx') return;
  renderChain(el, Q().chain, (structural, commit) => { if (structural) Q().look = ''; liveChain(structural); if (commit) markDirty(); syncControls(); }, { title: 'Effects (fine-tune)', before: checkpoint });
}
function liveChain(structural) { if (!player) return; if (structural || !player.chain.update(Q().chain)) restart(); }
// ---- "keep your edits?" before another sound replaces an edited one (like Whisk)
const sig = (q) => JSON.stringify([q.asset, q.chain, q.look || '', q.rate || 1, q.gain || 0, !!q.reverse, q.amount ?? 1]);
let baseSig = null;
export const isEdited = () => { const q = Q(); return !!q?.asset && baseSig !== null && sig(q) !== baseSig; };
export const markSaved = () => { baseSig = Q()?.asset ? sig(Q()) : null; };
export async function confirmReplace(what = 'Opening another sound') {
  if (!isEdited()) return true;
  const a = assetOf(Q().asset);
  const r = await choose(`Keep your edits of “${a?.name || 'this sound'}”?`, `The sound in Quick FX has effects or edits that are not saved in a kit or exported yet. ${esc(what)} replaces it.`,
    [['cancel', 'Cancel'], ['replace', 'Replace without saving'], ['export', 'Export…'], ['kit', Q().kitLink ? 'Update in kit, then replace' : 'Save to kit, then replace', true]]);
  if (!r || r === 'cancel') return false;
  if (r === 'kit' && !(await hooks.addToKit?.())) return false;
  if (r === 'export' && !(await hooks.exportDialog?.())) return false;
  return true;
}
export async function setAsset(id, opts = {}) {
  if (!opts.force && id !== Q().asset && !(await confirmReplace())) return false;
  stop(); checkpoint(); const q = Q(); q.asset = id; q.sel = null; q.clipRef = opts.clipRef || null; q.kitLink = opts.kitLink || null;
  if (opts.chain) { q.chain = opts.chain; q.look = opts.look || ''; } if (opts.rate) q.rate = opts.rate; if (opts.amount != null) q.amount = opts.amount; if (opts.gain != null) q.gain = opts.gain; if (opts.reverse != null) q.reverse = opts.reverse;
  render(); markSaved(); if (opts.play !== false && engine.ctx) play(); return true;
}

// ---------------------------------------------------------------- waveform + selection
function fit(c) { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1; c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return [g, r.width, r.height]; }
export function drawWave(pos = -1) {
  const c = $('#qWave'); if (!c) return; const [g, W, Hh] = fit(c), css = getComputedStyle(document.documentElement), a = assetOf(Q().asset);
  g.clearRect(0, 0, W, Hh); if (!a) return;
  const pk = a.peaks, n = pk.data.length / 2, mid = Hh / 2 + 8, amp = (Hh - 30) / 2, rev = Q().reverse, sel = Q().sel;
  if (sel) { g.fillStyle = css.getPropertyValue('--scope'); g.globalAlpha = 0.18; g.fillRect(sel[0] / a.duration * W, 20, (sel[1] - sel[0]) / a.duration * W, Hh - 22); g.globalAlpha = 1; }
  g.fillStyle = css.getPropertyValue('--scope') || css.getPropertyValue('--acc');
  for (let x = 0; x < W; x += 2) {
    let i0 = Math.floor(x / W * n), i1 = Math.max(i0 + 1, Math.floor((x + 2) / W * n)); if (rev) [i0, i1] = [n - i1, n - i0];
    let mn = 0, mx = 0; for (let i = i0; i < i1; i++) { if (pk.data[2 * i] < mn) mn = pk.data[2 * i]; if (pk.data[2 * i + 1] > mx) mx = pk.data[2 * i + 1]; }
    g.fillRect(x, mid - mx * amp, 2, Math.max(1, (mx - mn) * amp));
  }
  if (pos >= 0) { g.globalAlpha = .9; g.fillRect(pos / a.duration * W, 20, 2, Hh - 22); g.globalAlpha = 1; }
  if (trimView) { g.fillStyle = '#000'; g.globalAlpha = 0.6; const x0 = trimView[0] / a.duration * W, x1 = trimView[1] / a.duration * W; g.fillRect(0, 20, x0, Hh - 20); g.fillRect(x1, 20, W - x1, Hh - 20); g.globalAlpha = 1; g.fillStyle = '#fff'; g.fillRect(x0, 20, 1, Hh - 20); g.fillRect(x1 - 1, 20, 1, Hh - 20); }
  $('#qSelInfo').textContent = sel ? `selection ${fmtDur(sel[0])} – ${fmtDur(sel[1])} (${fmtDur(sel[1] - sel[0])})` : '';
}
// ---- trim scissors: drag either end of the waveform to cut it, snapping to zero crossings or transients
const onsetCache = new WeakMap();
function onsets(buf) {
  if (onsetCache.has(buf)) return onsetCache.get(buf);
  const d = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.round(sr * 0.005), out = []; let prev = 0, avg = 1e-6;
  for (let i = 0; i + hop <= d.length; i += hop) { let e = 0; for (let k = i; k < i + hop; k++) e += d[k] * d[k]; e = Math.sqrt(e / hop);
    if (e > 0.02 && e > avg * 2.5 && e > prev * 1.6 && (!out.length || i / sr - out[out.length - 1] > 0.05)) out.push(i / sr); avg = avg * 0.92 + e * 0.08; prev = e; }
  onsetCache.set(buf, out); return out;
}
function snapTime(buf, t, mode) {
  if (mode === 'off') return t; const sr = buf.sampleRate, d = buf.getChannelData(0);
  if (mode === 'transient') { let best = null; for (const o of onsets(buf)) if (Math.abs(o - t) < 0.08 && (best === null || Math.abs(o - t) < Math.abs(best - t))) best = o; if (best !== null) t = Math.max(0, best - 0.003); }
  const i0 = Math.round(t * sr), w = Math.round(sr * 0.01); let bi = i0, bd = 1e9;      // nearest zero crossing (no click at the cut)
  for (let i = Math.max(1, i0 - w); i < Math.min(d.length, i0 + w); i++) if ((d[i - 1] <= 0) !== (d[i] <= 0) && Math.abs(i - i0) < bd) { bd = Math.abs(i - i0); bi = i; }
  return bi / sr;
}
let trimView = null;
function wireTrim() {
  for (const side of ['L', 'R']) {
    const h = $('#qTrim' + side); h.onpointerdown = (e) => {
      const a = assetOf(Q().asset); if (!a) return; e.preventDefault(); h.setPointerCapture(e.pointerId); stop();
      const c = $('#qWave'), r = c.getBoundingClientRect(), dur = a.duration, rev = Q().reverse, mode = $('#qSnap').value;
      trimView = [0, dur];
      h.onpointermove = (ev) => { const x = Math.max(0, Math.min(dur, (ev.clientX - r.left) / r.width * dur)); const real = rev ? dur - x : x, sn = snapTime(a.buffer, real, mode), shown = rev ? dur - sn : sn;
        if (side === 'L') trimView[0] = Math.min(shown, trimView[1] - 0.01); else trimView[1] = Math.max(shown, trimView[0] + 0.01); drawWave(); };
      h.onpointerup = () => { h.onpointermove = h.onpointerup = null; const [x0, x1] = trimView; trimView = null; drawWave();
        if (x0 < 0.0005 && x1 > dur - 0.0005) return; const s0 = rev ? dur - x1 : x0, s1 = rev ? dur - x0 : x1;
        checkpoint(); Q().asset = addBufferAsset(slice(a.buffer, s0, s1), a.name.replace(/ \(trim\)$/, '') + ' (trim)', a.meta); Q().sel = null; render(); toast(`Trimmed to ${fmtDur(s1 - s0)}. Ctrl+Z to undo.`); };
    };
  }
  $('#qSnap').value = SET.qfx_snap || 'zero'; $('#qSnap').onchange = (e) => setSetting('qfx_snap', e.target.value);
}
function wireWave() {
  wireTrim();
  const c = $('#qWave');
  c.onpointerdown = (e) => {
    const a = assetOf(Q().asset); if (!a) return; const r = c.getBoundingClientRect(), t0 = (e.clientX - r.left) / r.width * a.duration; let moved = false;
    c.setPointerCapture(e.pointerId);
    c.onpointermove = (ev) => { const t1 = Math.max(0, Math.min(a.duration, (ev.clientX - r.left) / r.width * a.duration)); if (Math.abs(ev.clientX - e.clientX) < 4 && !moved) return; moved = true; Q().sel = [Math.min(t0, t1), Math.max(t0, t1)]; drawWave(); };
    c.onpointerup = () => { c.onpointermove = null; c.onpointerup = null; if (moved) { markDirty(); if (player) restart(); } else { Q().sel = null; play(t0); } };
  };
  addEventListener('resize', () => drawWave());
}

// ---------------------------------------------------------------- playback
const playing = () => !!player;
function setLoopPoints() { if (!player) return; const s = Q().sel; player.src.loopStart = s ? s[0] : 0; player.src.loopEnd = s ? s[1] : 0; }
export async function play(from = null) {
  const buf = src(); if (!buf) return; stopPreview(); await engine.init(); stop(); if (engine.playing) engine.stop();
  const q = Q(), on = ab === 'after';
  player = fxPlayer(engine.ctx, buf, q.chain, { amount: on ? q.amount : 0, rate: on ? q.rate : 1, gainDb: on ? q.gain : 0 }, engine.out);
  const sel = q.sel; playFrom = from ?? (sel ? sel[0] : 0); player.src.loop = loop; setLoopPoints();
  const dur = sel && from == null && !loop ? sel[1] - sel[0] : undefined;
  player.src.start(0, playFrom, dur); playT0 = engine.ctx.currentTime;
  const me = player; player.src.onended = () => { if (player === me) { stop(); } };
  $('#qPlay').innerHTML = ic('pause', 14) + 'Stop'; $('#qLed').classList.add('on'); tick();
}
function tick() {
  cancelAnimationFrame(raf); if (!player) return;
  const a = assetOf(Q().asset), rate = player.src.playbackRate.value; let pos = playFrom + (engine.ctx.currentTime - playT0) * rate;
  if (loop) { const s = Q().sel || [0, a.duration]; if (pos > s[1]) pos = s[0] + ((pos - s[0]) % (s[1] - s[0] || 1)); }
  drawWave(Q().reverse ? a.duration - pos : pos); raf = requestAnimationFrame(tick);
}
export function stop() {
  cancelAnimationFrame(raf); if (player) { const p = player; player = null; try { p.src.onended = null; p.src.stop(); } catch { } setTimeout(() => { try { p.out.disconnect(); p.chain.dispose(); } catch { } }, 4000); }
  if ($('#qPlay')) { $('#qPlay').innerHTML = ic('play', 14) + 'Play'; $('#qLed').classList.remove('on'); drawWave(); }
}
function restart() { if (!player) return; const rate = player.src.playbackRate.value, pos = playFrom + (engine.ctx.currentTime - playT0) * rate; play(Math.min(pos, (src()?.duration || 0) - 0.01)); }
export function togglePlay() { if (playing()) stop(); else play(); }
function setAB(m) { ab = m; $('#qBefore').classList.toggle('on', m === 'before'); $('#qAfter').classList.toggle('on', m === 'after'); if (player) { const q = Q(), on = m === 'after'; player.setAmount(on ? q.amount : 0); player.src.playbackRate.value = on ? q.rate : 1; player.out.gain.value = Math.pow(10, (on ? q.gain : 0) / 20); } }

// ---------------------------------------------------------------- tools
async function tool(name) {
  const a = assetOf(Q().asset); if (!a) return; const buf = a.buffer, sel = Q().sel; stop();
  const replace = (b, suffix) => { checkpoint(); Q().asset = addBufferAsset(b, a.name + suffix, a.meta); Q().sel = null; render(); toast('Done. Ctrl+Z to undo.'); };
  const realSel = sel && Q().reverse ? [a.duration - sel[1], a.duration - sel[0]] : sel;
  if (name === 'trim') { if (!sel) return toast('Drag on the waveform to select the part to keep'); return replace(slice(buf, realSel[0], realSel[1]), ' (trim)'); }
  if (name === 'cut') {
    if (!sel) return toast('Drag on the waveform to select the part to delete');
    const s0 = Math.floor(realSel[0] * buf.sampleRate), s1 = Math.ceil(realSel[1] * buf.sampleRate);
    const ch = Array.from({ length: buf.numberOfChannels }, (_, i) => { const d = buf.getChannelData(i), o = new Float32Array(d.length - (s1 - s0)); o.set(d.subarray(0, s0)); o.set(d.subarray(s1), s0); return o; });
    return replace(fromChannels(ch, buf.sampleRate), ' (edit)');
  }
  if (name === 'norm') return replace(normalize(buf, -1), '');
  if (name === 'denoise') { const out = await denoise(buf, realSel); if (out) replace(out, ' (clean)'); return; }
  if (name === 'stems') {
    const stems = await splitStems(buf); if (!stems) return;
    const r = await stemsResult(stems, [['keep', 'Keep the chosen stems here', true], ['mixer', 'Send them to the Mixer as tracks']]); if (!r || !r.keep.length) return;
    if (r.action === 'mixer') { const ids = r.keep.map(k => addBufferAsset(stems[k], `${a.name} - ${STEMS.find(s => s[0] === k)[1].split(' ')[0]}`, a.meta)); hooks.toMixer?.(ids, true); return; }
    const len = buf.length, ch = Array.from({ length: buf.numberOfChannels }, (_, c) => { const o = new Float32Array(len); for (const k of r.keep) { const d = stems[k].getChannelData(Math.min(c, stems[k].numberOfChannels - 1)); for (let i = 0; i < len; i++) o[i] += d[i] || 0; } return o; });
    replace(fromChannels(ch, buf.sampleRate), ' - ' + r.keep.join('+'));
  }
}

// ---------------------------------------------------------------- results
/** The effected sound as an AudioBuffer (stereo, 44.1 kHz). */
export async function renderResult() {
  const q = Q(), buf = src(); if (!buf) throw new Error('Load a sound first');
  const sel = q.sel; const part = sel ? slice(buf, sel[0], sel[1]) : buf;
  if (!q.chain.length && q.rate === 1 && !q.gain) return part;
  return renderFx(part, q.chain, { amount: q.amount, rate: q.rate, gainDb: q.gain });
}
export const resultName = () => (assetOf(Q().asset)?.name || 'sound') + (Q().look ? ' - ' + Q().look : '');
async function sendToMixer() { const done = busy('Rendering…'); try { const b = await renderResult(); const id = addBufferAsset(b, resultName(), assetOf(Q().asset)?.meta); hooks.toMixer?.([id]); } catch (e) { toast(e.message, 'warn'); } finally { done(); } }
async function applyToClip() {
  const q = Q(), ref = q.clipRef; if (!ref) return; const done = busy('Rendering…');
  try { const b = await renderResult(); const id = addBufferAsset(b, resultName(), assetOf(q.asset)?.meta); hooks.applyToClip?.(ref, id, b.duration); q.clipRef = null; render(); }
  catch (e) { toast(e.message, 'warn'); } finally { done(); }
}

// ---------------------------------------------------------------- recording
async function toggleRec() {
  if (rec) {
    const r = rec; rec = null; clearInterval(r.timer); $('#qRec').classList.remove('on'); $('#qRec').textContent = '● Record';
    const res = await engine.stopRecording(); if (!res) return toast('Nothing was recorded', 'warn');
    const rid = addBufferAsset(res.buffer, 'Recording ' + new Date().toLocaleTimeString(), { source: 'recording' }, 24); setAsset(rid, { play: false, force: true }); await rawPrompt([rid], 'recording'); return;
  }
  if (!(await confirmReplace('Recording a new sound'))) return;
  try {
    stop(); await engine.init(); if (engine.playing) engine.stop();
    await engine.startRecording(SET.input_device || undefined, (pk) => { const l = $('#qLed'); if (l) l.classList.toggle('on', pk > 0.05); });
    const t0 = Date.now(); rec = { timer: setInterval(() => { $('#qRec').textContent = '■ Stop ' + fmtDur((Date.now() - t0) / 1000); }, 200) };
    $('#qRec').classList.add('on'); $('#qRec').textContent = '■ Stop';
  } catch (e) { toast(e.name === 'NotAllowedError' ? 'Pan may not use the microphone. Allow it in the address bar (lock icon) and try again.' : 'Recording failed: ' + e.message, 'warn'); }
}
export function qfxKey(e) {
  const k = e.key.toLowerCase(); if (e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); return true; }
  if (k === 'a') { setAB(ab === 'after' ? 'before' : 'after'); return true; }
  if (k === 'r') { toggleRec(); return true; }
  if (k === 'l') { loop = !loop; $('#qLoop').checked = loop; if (player) { player.src.loop = loop; setLoopPoints(); } return true; }
  return false;
}
export function onShow() { render(); }
export function onHide() { stop(); }
export { SR };
