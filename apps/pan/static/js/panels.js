// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Extra panels for the modular layout: Inputs (devices, meters, Low Latency Mode, latency), Meter (output level) and Tuner.
import { $, $$, esc, SET, setSetting, toast } from './ui.js';
import { ic } from './icons.js';
import { engine, listDevices, setLowLatency } from './audio/shared.js';
import { noteName } from './audio/instruments.js';

const live = (el) => el && el.isConnected && el.offsetParent !== null;
const db = (x) => x > 1e-5 ? 20 * Math.log10(x) : -100;
export function initPanels() {
  addEventListener('pan-ll', () => { if (live($('#inputsPanel'))) renderInputs(); });
  addEventListener('pan-devices', () => { if (live($('#inputsPanel'))) renderInputs(); if (live($('#tunerPanel'))) renderTuner(); });
  engine.onInputs = () => { if (live($('#inputsPanel'))) markOpen(); };
}
export function shown(id) { if (id === 'inputs') renderInputs(); else if (id === 'meter') renderMeter(); else if (id === 'tuner') renderTuner(); }

// ================================================================ Inputs
let inLoop = 0;
export async function renderInputs() {
  const el = $('#inputsPanel'); const devs = await listDevices(); const lat = engine.latency(), ms = (s) => s == null ? '–' : (s * 1000).toFixed(1) + ' ms';
  const noLabels = devs.length && !devs.some(d => d.label);
  el.innerHTML = `<div class="ip">
    <label class="llrow" title="Like Logic's Low Latency Mode: while you play through Pan, effects that add delay (compressor look-ahead, oversampling in amps and distortion) are bypassed"><input type="checkbox" id="ipLL" ${SET.low_latency ? 'checked' : ''}><span>${ic('gauge', 15)} <b>Low Latency Mode</b></span></label>
    <div class="lat" data-doc="low-latency"><span title="Delay of the input device (reported by the system)">In <b>${ms(lat.input)}</b></span><span title="Delay of the output: audio buffer + device">Out <b>${ms(lat.output)}</b></span><span title="What you hear while monitoring: input + output">Round trip <b>${ms(lat.input == null ? null : lat.total)}</b></span></div>
    <div class="opts small" style="grid-template-columns:auto 1fr"><span title="Size of Pan's audio buffer. Smaller = less delay, but a slow computer may crackle">Audio buffer</span><select id="ipBuf"><option value="low" ${(SET.audio_buffer || 'low') === 'low' ? 'selected' : ''}>Lowest latency</option><option value="mid" ${SET.audio_buffer === 'mid' ? 'selected' : ''}>Balanced</option><option value="safe" ${SET.audio_buffer === 'safe' ? 'selected' : ''}>Safe (no crackles)</option></select>
      <span title="Moves new recordings earlier (+) or later (−) after Pan's automatic latency compensation. Use it if your takes sound late or early.">Rec. offset</span><span class="row" style="margin:0"><input type="number" id="ipOff" min="-200" max="200" step="1" value="${SET.rec_offset || 0}" style="width:70px"> ms</span></div>
    <div class="sect sm">Input devices <span class="spacer"></span><button class="ghost" id="ipRefresh" title="Look for devices again">${ic('rotate-ccw', 13)}</button></div>
    ${noLabels ? `<div class="hint">Your browser hides device names until Pan may use the microphone. <a id="ipAllow">Allow access</a></div>` : ''}
    <div id="ipDevs">${devs.filter(d => d.deviceId !== 'default' || devs.length === 1).map(d => `<div class="ipdev" data-dev="${esc(d.deviceId === 'default' ? '' : d.deviceId)}">
      <div class="row" style="margin:0"><label class="chk" style="margin:0;flex:1" title="Show this device's levels (keeps it open)"><input type="checkbox" data-open> <b>${esc(d.label || 'Input device')}</b></label>${(SET.input_device || '') === d.deviceId ? '<span class="chip">default</span>' : `<button class="ghost tiny" data-def title="Use as the default input for every track">make default</button>`}</div>
      <div class="chs" data-chs></div></div>`).join('') || '<div class="muted">No input devices found.</div>'}</div>
    <div class="hint">Browsers give Pan up to two channels per device. Interfaces with more inputs often appear as several devices (e.g. “In 1-2”, “In 3-4”): open each one here and pick the device in a track's <i>Input</i> row, so you can record all of them at once.</div></div>`;
  $('#ipLL', el).onchange = (e) => setLowLatency(e.target.checked);
  $('#ipBuf', el).onchange = async (e) => { await setSetting('audio_buffer', e.target.value); toast('The new audio buffer is used after Pan reloads (View ▸ reload, or restart Pan)'); };
  $('#ipOff', el).onchange = (e) => { const v = Math.max(-200, Math.min(200, +e.target.value || 0)); setSetting('rec_offset', v); engine.recOffset = v; };
  $('#ipRefresh', el).onclick = () => renderInputs();
  $('#ipAllow', el)?.addEventListener('click', async () => { try { await engine.useInput('', 'inputs', true); await engine.useInput('', 'inputs', false); } catch { } renderInputs(); });
  $$('.ipdev', el).forEach(r => {
    const dev = r.dataset.dev; $('[data-open]', r).onchange = async (e) => { try { await engine.useInput(dev, 'inputs', e.target.checked); } catch (err) { e.target.checked = false; toast('Could not open it: ' + err.message, 'warn'); } markOpen(); };
    $('[data-def]', r)?.addEventListener('click', async () => { await setSetting('input_device', dev); renderInputs(); });
  });
  markOpen(); cancelAnimationFrame(inLoop);
  const tick = () => { if (!live(el)) { for (const I of engine.inputs.values()) if (I.users.has('inputs')) engine.useInput(I.dev, 'inputs', false); return; }
    for (const r of $$('.ipdev', el)) { const lv = engine.inputLevels(r.dataset.dev); if (!lv) continue; $$('[data-c]', r).forEach((b, i) => { const v = lv[i] || 0; b.style.width = Math.max(0, Math.min(100, (db(v) + 60) / 60 * 100)) + '%'; b.classList.toggle('hot', v > 0.89); }); }
    const L = engine.latency(); const spans = $$('.lat b', el); if (spans.length === 3) { spans[0].textContent = L.input == null ? '–' : (L.input * 1000).toFixed(1) + ' ms'; spans[1].textContent = (L.output * 1000).toFixed(1) + ' ms'; spans[2].textContent = L.input == null ? '–' : (L.total * 1000).toFixed(1) + ' ms'; }
    inLoop = requestAnimationFrame(tick); };
  inLoop = requestAnimationFrame(tick);
}
function markOpen() {
  for (const r of $$('#inputsPanel .ipdev')) {
    const I = engine.inputs.get(r.dataset.dev), box = $('[data-chs]', r), cb = $('[data-open]', r); if (cb) cb.checked = !!I && I.users.has('inputs');
    box.innerHTML = I ? Array.from({ length: I.channels }, (_, i) => `<div class="chm"><span>In ${i + 1}</span><i><b data-c="${i}"></b></i></div>`).join('') + `<div class="muted tiny">${I.channels} channel${I.channels > 1 ? 's' : ''}${I.latency ? ` · ${(I.latency * 1000).toFixed(1)} ms` : ''}${I.users.has('inputs') ? '' : ' · in use'}</div>` : '';
  }
}

// ================================================================ Meter (everything Pan plays)
let mLoop = 0; const hold = [{ v: 0, t: 0 }, { v: 0, t: 0 }]; let clip = [false, false];
export async function renderMeter() {
  const el = $('#meterPanel'); await engine.init();
  el.innerHTML = `<div class="mtr" data-doc="meter-panel"><div class="mtrc"><canvas id="mtrCv"></canvas></div><div class="mtrinfo"><span>Peak <b id="mtrPk">–</b></span><span>RMS <b id="mtrRms">–</b></span><button class="ghost tiny" id="mtrClip" title="Red = the sound went over 0 dB (it may distort when exported). Click to reset.">clip</button></div></div>`;
  $('#mtrClip', el).onclick = () => { clip = [false, false]; $('#mtrClip').classList.remove('hot'); };
  cancelAnimationFrame(mLoop);
  const cv = $('#mtrCv', el), x = cv.getContext('2d'); let maxPk = -100, lastTxt = 0;
  const tick = (t) => {
    if (!live(el)) return; const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const W = cv.width, H = cv.height, horiz = W > H * 1.3, lv = engine.outLevels() || [{ peak: 0, rms: 0 }, { peak: 0, rms: 0 }], cs = getComputedStyle(document.body);
    x.clearRect(0, 0, W, H); const acc = cs.getPropertyValue('--acc').trim() || '#5ebf56';
    const pos = (d) => Math.max(0, Math.min(1, (d + 60) / 66)); // −60 … +6 dB
    lv.forEach((c, i) => {
      if (c.peak > hold[i].v || t - hold[i].t > 1500) { hold[i] = { v: c.peak, t }; } if (c.peak >= 1) { clip[i] = true; $('#mtrClip')?.classList.add('hot'); }
      const n = 2, gap = 6 * dpr, len = horiz ? W : H, th = ((horiz ? H : W) - gap * (n + 1)) / n, o = gap + i * (th + gap);
      const bar = (v, col, alpha = 1) => { const l = pos(db(v)) * len; x.globalAlpha = alpha; x.fillStyle = col; if (horiz) x.fillRect(0, o, l, th); else x.fillRect(o, H - l, th, l); x.globalAlpha = 1; };
      x.fillStyle = '#ffffff12'; if (horiz) x.fillRect(0, o, W, th); else x.fillRect(o, 0, th, H);
      const grad = horiz ? x.createLinearGradient(0, 0, W, 0) : x.createLinearGradient(0, H, 0, 0); grad.addColorStop(0, acc); grad.addColorStop(pos(-12), acc); grad.addColorStop(pos(-3), '#e8c34a'); grad.addColorStop(pos(0), '#e05a5a'); grad.addColorStop(1, '#e05a5a');
      bar(c.peak, grad, 0.45); bar(c.rms, grad);
      const hp = pos(db(hold[i].v)) * len; x.fillStyle = hold[i].v >= 1 ? '#e05a5a' : '#fff'; if (horiz) x.fillRect(Math.max(0, hp - 2 * dpr), o, 2 * dpr, th); else x.fillRect(o, H - hp, th, 2 * dpr);
    });
    x.fillStyle = cs.getPropertyValue('--muted').trim() || '#999'; x.font = `${10 * dpr}px sans-serif`;
    for (const d of [-48, -24, -12, -6, 0]) { const p = pos(d); if (horiz) x.fillText(String(d), p * W + 2, H - 2); else x.fillText(String(d), 2, H - p * H - 2); }
    const pk = Math.max(...lv.map(c => c.peak)); maxPk = Math.max(maxPk, db(pk));
    if (t - lastTxt > 250) { lastTxt = t; const P = $('#mtrPk'), R = $('#mtrRms'); if (P) P.textContent = pk > 1e-4 ? db(pk).toFixed(1) + ' dB' : '–'; if (R) { const rm = Math.max(...lv.map(c => c.rms)); R.textContent = rm > 1e-4 ? db(rm).toFixed(1) + ' dB' : '–'; } }
    mLoop = requestAnimationFrame(tick);
  };
  mLoop = requestAnimationFrame(tick);
}

// ================================================================ Tuner
let tLoop = 0, tAn = null, tKey = '';
export async function renderTuner() {
  const el = $('#tunerPanel'), devs = window.panDevices.length ? window.panDevices : await listDevices();
  const devOpts = [['', 'Default input'], ...devs.filter(d => d.deviceId && d.deviceId !== 'default').map(d => [d.deviceId, d.label || 'Input'])];
  const dev = SET.tuner_dev ?? '', ch = SET.tuner_ch ?? 0, n = engine.known[dev] || 2;
  el.innerHTML = `<div class="tun" data-doc="tuner-panel"><div class="row" style="margin:0 0 6px"><select id="tuDev" title="Device to tune from">${devOpts.map(([v, l]) => `<option value="${esc(v)}" ${v === dev ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><select id="tuCh" title="Input channel">${Array.from({ length: n }, (_, i) => `<option value="${i}" ${i === ch ? 'selected' : ''}>In ${i + 1}</option>`).join('')}</select><button id="tuOn" class="${tAn ? 'on' : ''}" title="Start / stop listening">${ic('mic', 14)}</button></div>
    <div class="tunbig"><b id="tuNote">–</b><span id="tuHz"></span></div><canvas id="tuCv" height="40"></canvas>
    <div class="row" style="margin:4px 0 0"><span class="muted tiny">A4 =</span><input type="number" id="tuA" min="400" max="480" step="1" value="${SET.tuner_a4 || 440}" style="width:64px"><span class="muted tiny">Hz</span></div></div>`;
  const restart = async () => { stopTuner(); if (!$('#tuOn').classList.contains('on')) return; await startTuner(); };
  $('#tuDev', el).onchange = async (e) => { await setSetting('tuner_dev', e.target.value); await setSetting('tuner_ch', 0); renderTuner(); };
  $('#tuCh', el).onchange = async (e) => { await setSetting('tuner_ch', +e.target.value); restart(); };
  $('#tuA', el).onchange = (e) => setSetting('tuner_a4', Math.max(400, Math.min(480, +e.target.value || 440)));
  $('#tuOn', el).onclick = async () => { const b = $('#tuOn'); b.classList.toggle('on'); if (b.classList.contains('on')) await startTuner(); else stopTuner(); };
  if (tAn) { stopTuner(); $('#tuOn').classList.add('on'); await startTuner(); }
}
function stopTuner() { cancelAnimationFrame(tLoop); if (tAn) { try { tAn.disconnect(); } catch { } tAn = null; engine.useInput(tKey, 'tuner', false); } }
async function startTuner() {
  const dev = SET.tuner_dev ?? '', ch = SET.tuner_ch ?? 0; let I;
  try { I = await engine.useInput(dev, 'tuner', true); } catch (e) { $('#tuOn')?.classList.remove('on'); return toast('Could not open the input: ' + e.message, 'warn'); }
  tKey = dev; tAn = engine.ctx.createAnalyser(); tAn.fftSize = 4096; I.split.connect(tAn, Math.min(ch, I.channels - 1));
  const buf = new Float32Array(tAn.fftSize), el = $('#tunerPanel'); let sm = null, lastT = 0;
  const tick = (t) => {
    if (!live(el) || !tAn) { stopTuner(); return; }
    tAn.getFloatTimeDomainData(buf); const f = yin(buf, engine.ctx.sampleRate), a4 = SET.tuner_a4 || 440;
    const cv = $('#tuCv'), x = cv.getContext('2d'), W = cv.width = cv.clientWidth * (devicePixelRatio || 1), H = cv.height = 40 * (devicePixelRatio || 1);
    x.clearRect(0, 0, W, H); x.fillStyle = '#0003'; x.fillRect(0, H / 2 - 2, W, 4);
    for (let c = -50; c <= 50; c += 10) { x.fillStyle = c === 0 ? '#fff' : '#fff5'; x.fillRect(W / 2 + c / 50 * (W / 2 - 6), c === 0 ? 4 : 12, 2, c === 0 ? H - 8 : H - 24); }
    if (f) {
      const m = 69 + 12 * Math.log2(f / a4); sm = sm == null || Math.abs(sm - m) > 0.6 ? m : sm * 0.8 + m * 0.2; const nn = Math.round(sm), cents = (sm - nn) * 100, ok = Math.abs(cents) < 5;
      const xx = W / 2 + Math.max(-50, Math.min(50, cents)) / 50 * (W / 2 - 6); x.fillStyle = ok ? '#5ebf56' : Math.abs(cents) < 20 ? '#e8c34a' : '#e05a5a'; x.beginPath(); x.arc(xx, H / 2, 7 * (devicePixelRatio || 1), 0, 7); x.fill();
      if (t - lastT > 80) { lastT = t; $('#tuNote').textContent = noteName(nn); $('#tuNote').className = ok ? 'ok' : ''; $('#tuHz').textContent = `${f.toFixed(1)} Hz · ${cents >= 0 ? '+' : ''}${cents.toFixed(0)} cents`; }
    } else if (t - lastT > 400) { lastT = t; sm = null; $('#tuHz').textContent = 'play one string or note'; }
    tLoop = requestAnimationFrame(tick);
  };
  tLoop = requestAnimationFrame(tick);
}
// YIN pitch detection on one block (returns Hz or 0). Works from about 30 Hz (low B on a 5-string bass) to 1.5 kHz.
function yin(b, sr) {
  let rms = 0; for (const v of b) rms += v * v; if (Math.sqrt(rms / b.length) < 0.008) return 0;
  const W = Math.floor(b.length / 2), maxT = Math.min(W, Math.floor(sr / 30)), minT = Math.floor(sr / 1500), d = new Float32Array(maxT + 1);
  for (let t = 1; t <= maxT; t++) { let s = 0; for (let i = 0; i < W; i++) { const x = b[i] - b[i + t]; s += x * x; } d[t] = s; }
  let run = 0; d[0] = 1; for (let t = 1; t <= maxT; t++) { run += d[t]; d[t] = d[t] * t / (run || 1); }
  for (let t = minT; t < maxT; t++) if (d[t] < 0.12) { while (t + 1 < maxT && d[t + 1] < d[t]) t++; const a = d[t - 1], c = d[t + 1], den = a + c - 2 * d[t]; const p = den ? t + (a - c) / (2 * den) : t; return sr / p; }
  return 0;
}
