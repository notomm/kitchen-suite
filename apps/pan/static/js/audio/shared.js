// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// One audio engine for the whole app + the worker that does the heavy offline jobs (splitter, noise reduction).
import { Engine } from './engine.js';
import { assetOf, P } from '../project.js';
import { $, esc } from '../ui.js';
import { fromChannels, decodeAudio } from './codec.js';

// How the engine finds things: audio assets, MIDI parts, and the sound behind a sampler instrument.
const sampleCache = new Map();
export const RES = {
  asset: (id) => assetOf(id),
  midi: (id) => P.doc?.midis?.[id],
  async sample(spec) {
    const src = spec.source || {}; const key = JSON.stringify(src);
    if (src.asset) { const a = assetOf(src.asset); if (!a) throw new Error('missing sample'); return a.buffer; }
    if (sampleCache.has(key)) return sampleCache.get(key);
    const pr = (async () => { const r = await fetch('/api/export/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sound: src.sound, options: { sample_rate: 44100, normalize: true, peak_db: -3, trim: true } }) });
      if (!r.ok) throw new Error('could not render the sampler sound'); return decodeAudio(new Uint8Array(await r.arrayBuffer()), 'sample.wav'); })();
    sampleCache.set(key, pr); return pr;
  },
};
export const engine = new Engine(RES);

let worker = null, seq = 0; const jobs = new Map();
function getWorker() {
  if (worker) return worker;
  worker = new Worker('/static/js/audio/dsp-worker.js');
  worker.onmessage = (e) => { const j = jobs.get(e.data.id); if (!j) return; if (e.data.progress !== undefined) return j.progress?.(e.data.progress, e.data.msg);
    jobs.delete(e.data.id); e.data.error ? j.reject(new Error(e.data.error)) : j.resolve(e.data.result); };
  return worker;
}
/** Run a worker job with a progress window. op: 'split' | 'denoise'. */
export function dsp(op, buffer, extra = {}, title = 'Working…') {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice());
  const m = $('#busyModal'); m.innerHTML = `<div class="mini"><b>${esc(title)}</b><div class="progress"><i></i></div><div class="muted" id="busyMsg">starting…</div></div>`; m.classList.add('open');
  return new Promise((resolve, reject) => {
    const id = ++seq;
    jobs.set(id, { resolve: (r) => { m.classList.remove('open'); resolve(r); }, reject: (e) => { m.classList.remove('open'); reject(e); },
      progress: (p, msg) => { $('.progress i', m).style.width = Math.round(p * 100) + '%'; if (msg) $('#busyMsg').textContent = msg; } });
    getWorker().postMessage({ id, op, args: { channels, sr: buffer.sampleRate, ...extra } }, channels.map(c => c.buffer));
  });
}
export const toBuffer = (chans, sr) => fromChannels(chans, sr);
export function busy(title, msg = '') { const m = $('#busyModal'); m.innerHTML = `<div class="mini"><b>${esc(title)}</b><div class="progress indet"><i></i></div><div class="muted">${esc(msg)}</div></div>`; m.classList.add('open'); return () => m.classList.remove('open'); }

// ---- audio devices + Low Latency Mode, shared by the Mixer, Quick FX, the Inputs panel and Preferences
import { SET, setSetting } from '../ui.js';
window.panDevices = [];
export async function listDevices() {
  try { window.panDevices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications'); } catch { window.panDevices = []; }
  return window.panDevices;
}
navigator.mediaDevices?.addEventListener?.('devicechange', async () => { await listDevices(); dispatchEvent(new Event('pan-devices')); });
export async function setLowLatency(on) {
  await setSetting('low_latency', !!on); engine.setLowLatency(!!on); dispatchEvent(new Event('pan-ll'));
}
export function initAudioPrefs() {
  engine.latencyHint = { low: 'interactive', mid: 'balanced', safe: 'playback' }[SET.audio_buffer || 'low'] || 'interactive';
  engine.recOffset = SET.rec_offset || 0; engine.setLowLatency(!!SET.low_latency); listDevices();
}
