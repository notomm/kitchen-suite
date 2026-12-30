// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pan instruments for MIDI: a polyphonic subtractive/FM synth, synthesized drum kits, and a sampler that can
// play any sound made in Pan (voice, SFX, cry, recordings) across the keyboard. Used live and offline.
import { SR } from './codec.js';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (p) => NOTE_NAMES[((p % 12) + 12) % 12] + (Math.floor(p / 12) - 1);
export const mtof = (p) => 440 * Math.pow(2, (p - 69) / 12);

// ---------------------------------------------------------------- synth parameters (shown in the MIDI instrument panel)
export const SYNTH_PARAMS = [
  ['w1', 'Osc 1 wave', 0, 6, 1, 2, 'sel', ['Sine', 'Triangle', 'Saw', 'Square', 'Pulse 25%', 'Pulse 12.5%', 'Organ']],
  ['w2', 'Osc 2 wave', 0, 6, 1, 2, 'sel', ['Sine', 'Triangle', 'Saw', 'Square', 'Pulse 25%', 'Pulse 12.5%', 'Organ']],
  ['mix2', 'Osc 2 level', 0, 1, 0.01, 0], ['semi2', 'Osc 2 semitones', -24, 24, 1, 0], ['det2', 'Osc 2 detune (cents)', -50, 50, 1, 7],
  ['sub', 'Sub osc (−1 oct)', 0, 1, 0.01, 0], ['noise', 'Noise', 0, 1, 0.01, 0],
  ['fm', 'FM amount', 0, 10, 0.05, 0], ['fmr', 'FM ratio', 0.5, 8, 0.01, 2], ['fmdec', 'FM decay (s)', 0.01, 4, 0.01, 0.6],
  ['cut', 'Filter cutoff (Hz)', 60, 18000, 1, 4000, 'log'], ['res', 'Resonance', 0.1, 20, 0.1, 1], ['fenv', 'Filter env (oct)', -4, 6, 0.1, 1],
  ['fa', 'Filter attack', 0.001, 3, 0.001, 0.005], ['fd', 'Filter decay', 0.01, 4, 0.01, 0.3], ['fs', 'Filter sustain', 0, 1, 0.01, 0.3],
  ['a', 'Attack', 0.001, 4, 0.001, 0.005], ['d', 'Decay', 0.01, 4, 0.01, 0.2], ['s', 'Sustain', 0, 1, 0.01, 0.7], ['r', 'Release', 0.01, 6, 0.01, 0.25],
  ['vib', 'Vibrato (cents)', 0, 100, 1, 0], ['vibr', 'Vibrato speed', 0.5, 12, 0.1, 5.5], ['glide', 'Glide (s)', 0, 1, 0.005, 0], ['vol', 'Volume (dB)', -30, 6, 0.5, -6],
];
export const synthDefaults = () => Object.fromEntries(SYNTH_PARAMS.map(p => [p[0], p[5]]));
const S = (name, icon, group, p) => [name, { type: 'synth', icon, group, p: { ...synthDefaults(), ...p } }];
export const INSTRUMENTS = Object.fromEntries([
  S('Chip Square', 'tb-wave-square', 'Chiptune', { w1: 3, cut: 18000, fenv: 0, a: 0.002, d: 0.1, s: 0.8, r: 0.05 }),
  S('Chip Pulse 25%', 'tb-wave-square', 'Chiptune', { w1: 4, cut: 18000, fenv: 0, a: 0.002, s: 0.8, r: 0.05 }),
  S('Chip Pulse 12.5%', 'activity', 'Chiptune', { w1: 5, cut: 18000, fenv: 0, s: 0.75, r: 0.05 }),
  S('Chip Triangle Bass', 'triangle', 'Chiptune', { w1: 1, cut: 18000, fenv: 0, s: 1, r: 0.03, vol: -3 }),
  S('Chip Arp Lead', 'zap', 'Chiptune', { w1: 4, cut: 18000, fenv: 0, vib: 18, vibr: 6, s: 0.8, r: 0.08 }),
  S('Saw Lead', 'tb-wave-saw-tool', 'Leads', { w1: 2, w2: 2, mix2: 0.6, det2: 9, cut: 3500, res: 3, fenv: 1.5, s: 0.8, glide: 0.04, vib: 10 }),
  S('Soft Lead', 'tb-wave-sine', 'Leads', { w1: 0, w2: 1, mix2: 0.4, semi2: 12, cut: 6000, fenv: 0, a: 0.03, s: 0.9, r: 0.3, vib: 15, vibr: 5 }),
  S('Pluck', 'guitar', 'Keys & plucks', { w1: 2, w2: 3, mix2: 0.3, cut: 800, res: 4, fenv: 4, fd: 0.18, fs: 0, d: 0.4, s: 0, r: 0.2 }),
  S('E-Piano', 'piano', 'Keys & plucks', { w1: 0, fm: 2.2, fmr: 1, fmdec: 0.9, cut: 9000, fenv: 0, d: 1.6, s: 0.25, r: 0.4 }),
  S('Piano-ish', 'keyboard-music', 'Keys & plucks', { w1: 1, w2: 0, mix2: 0.5, semi2: 12, fm: 1.2, fmr: 3, fmdec: 0.3, cut: 5000, fenv: 1, fd: 0.5, fs: 0.2, d: 2.2, s: 0, r: 0.5 }),
  S('Bell', 'bell', 'Keys & plucks', { w1: 0, fm: 4, fmr: 3.5, fmdec: 2, cut: 14000, fenv: 0, d: 3, s: 0, r: 1.5 }),
  S('Marimba', 'ip-music-rhythm', 'Keys & plucks', { w1: 0, fm: 3, fmr: 4, fmdec: 0.08, cut: 10000, fenv: 0, d: 0.45, s: 0, r: 0.2 }),
  S('Organ', 'church', 'Keys & plucks', { w1: 6, cut: 9000, fenv: 0, a: 0.01, s: 1, r: 0.08, vib: 6, vibr: 6.5 }),
  S('Synth Bass', 'guitar', 'Bass', { w1: 2, w2: 3, mix2: 0.5, semi2: -12, cut: 600, res: 5, fenv: 2.5, fd: 0.25, fs: 0.2, s: 0.8, r: 0.1, vol: -4 }),
  S('Sub Bass', 'speaker', 'Bass', { w1: 0, sub: 0.3, cut: 2000, fenv: 0, s: 1, r: 0.12, vol: -2 }),
  S('Acid Bass', 'flask-conical', 'Bass', { w1: 2, cut: 400, res: 14, fenv: 4, fd: 0.2, fs: 0, s: 0.7, glide: 0.06, vol: -6 }),
  S('Warm Pad', 'cloud', 'Pads & strings', { w1: 2, w2: 2, mix2: 0.8, det2: 14, cut: 1800, fenv: 1, fa: 1.2, fd: 2, fs: 0.6, a: 0.8, d: 1, s: 0.9, r: 1.8, vol: -9 }),
  S('Strings', 'audio-lines', 'Pads & strings', { w1: 2, w2: 2, mix2: 0.7, det2: 10, cut: 3500, fenv: 0.5, a: 0.25, s: 0.9, r: 0.6, vib: 12, vibr: 5.5, vol: -8 }),
  S('Brass', 'ip-trumpet', 'Pads & strings', { w1: 2, w2: 2, mix2: 0.5, det2: 5, cut: 900, res: 1.5, fenv: 2, fa: 0.06, fd: 0.4, fs: 0.5, a: 0.04, s: 0.85, r: 0.2, vol: -6 }),
  S('Choir Ahh', 'users', 'Pads & strings', { w1: 2, w2: 3, mix2: 0.3, det2: 12, noise: 0.05, cut: 1200, res: 6, fenv: 0, a: 0.4, s: 0.9, r: 1, vib: 14, vibr: 5, vol: -8 }),
  S('Flute', 'wind', 'Leads', { w1: 0, noise: 0.08, cut: 5000, fenv: 0, a: 0.06, s: 0.9, r: 0.15, vib: 14, vibr: 5, vol: -4 }),
  ['Chip Drums', { type: 'drums', icon: 'drum', group: 'Drums', p: { kit: 0, vol: -3 } }],
  ['808 Drums', { type: 'drums', icon: 'volume-2', group: 'Drums', p: { kit: 1, vol: -3 } }],
  ['Rock Kit', { type: 'drums', icon: 'drum', group: 'Drums', p: { kit: 2, vol: -3 } }],
]);
export const INSTRUMENT_GROUPS = ['Chiptune', 'Leads', 'Keys & plucks', 'Bass', 'Pads & strings', 'Drums'];
// every instrument family has its own colour: menus, track headers and new MIDI tracks use it so an instrument is quick to spot
export const GROUP_COLORS = { Chiptune: '#5ebf56', Leads: '#e8873a', 'Keys & plucks': '#56a3c1', Bass: '#9b7fd4', 'Pads & strings': '#2fb3a5', Drums: '#e05a5a', Sampler: '#d8b54a', 'Plug-ins': '#b0b0b0', Mine: '#d9668f' };
export function instColor(i) {
  if (!i) return GROUP_COLORS.Mine; if (i.color) return i.color;
  if (i.type === 'sampler') return GROUP_COLORS.Sampler; if (i.type === 'plugin') return window.panPlugins?.instruments?.[i.id]?.color || GROUP_COLORS['Plug-ins']; if (i.type === 'drums') return GROUP_COLORS.Drums;
  return GROUP_COLORS[i.group || INSTRUMENTS[i.name]?.group] || GROUP_COLORS.Mine;
}
export const instIcon = (i) => i?.icon || (i?.type === 'sampler' ? 'audio-waveform' : i?.type === 'plugin' ? (window.panPlugins?.instruments?.[i.id]?.icon || 'puzzle') : i?.type === 'drums' ? 'drum' : 'piano');
export const cloneInstrument = (name) => JSON.parse(JSON.stringify({ ...INSTRUMENTS[name], name }));
// General MIDI drum notes used by Pan's drum kits
export const DRUM_NOTES = { 36: 'Kick', 38: 'Snare', 39: 'Clap', 42: 'Closed hat', 46: 'Open hat', 41: 'Low tom', 45: 'Mid tom', 48: 'High tom', 49: 'Crash', 51: 'Ride', 37: 'Rim', 56: 'Cowbell' };

const waveCache = new WeakMap();
function periodic(ctx, kind) {
  let m = waveCache.get(ctx); if (!m) { m = {}; waveCache.set(ctx, m); }
  if (m[kind]) return m[kind];
  const n = 64, re = new Float32Array(n), im = new Float32Array(n);
  if (kind === 'organ') { [1, 0.6, 0.4, 0, 0.25, 0, 0, 0.18].forEach((a, i) => { im[i + 1] = a; }); }
  else { const duty = kind === 'p25' ? 0.25 : 0.125; for (let k = 1; k < n; k++) { re[k] = (2 / (k * Math.PI)) * Math.sin(2 * Math.PI * k * duty); im[k] = (2 / (k * Math.PI)) * (1 - Math.cos(2 * Math.PI * k * duty)); } }
  return (m[kind] = ctx.createPeriodicWave(re, im));
}
function setWave(ctx, osc, w) { const t = ['sine', 'triangle', 'sawtooth', 'square'][w]; if (t) osc.type = t; else osc.setPeriodicWave(periodic(ctx, ['p25', 'p12', 'organ'][w - 4])); }
let noiseBuf = null;
function noise(ctx) { if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf; const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0); let s = 7; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; } return (noiseBuf = b); }
const dbg = (db) => Math.pow(10, db / 20);

// ---------------------------------------------------------------- synth voice
function synthVoice(ctx, P, out, p, vel, t, lastFreq) {
  const f = mtof(p), amp = ctx.createGain(), filt = ctx.createBiquadFilter(), nodes = [];
  filt.type = 'lowpass'; filt.Q.value = P.res; amp.gain.value = 0; filt.connect(amp).connect(out);
  const pk = vel * dbg(P.vol), osc = (w, freq, det, lvl) => {
    const o = ctx.createOscillator(); setWave(ctx, o, w); o.frequency.setValueAtTime(lastFreq && P.glide > 0 ? lastFreq : freq, t);
    if (P.glide > 0 && lastFreq) o.frequency.exponentialRampToValueAtTime(freq, t + P.glide); o.detune.value = det;
    const g = ctx.createGain(); g.gain.value = lvl; o.connect(g).connect(filt); nodes.push(o); return o;
  };
  const o1 = osc(P.w1, f, 0, 1 - P.mix2 * 0.5);
  if (P.mix2 > 0) osc(P.w2, f * Math.pow(2, P.semi2 / 12), P.det2, P.mix2);
  if (P.sub > 0) osc(3, f / 2, 0, P.sub);
  if (P.noise > 0) { const n = ctx.createBufferSource(); n.buffer = noise(ctx); n.loop = true; const g = ctx.createGain(); g.gain.value = P.noise; n.connect(g).connect(filt); nodes.push(n); }
  if (P.fm > 0) {                                     // FM: a sine modulator on osc 1's frequency
    const m = ctx.createOscillator(), mg = ctx.createGain(); m.frequency.value = f * P.fmr;
    mg.gain.setValueAtTime(P.fm * f * vel, t); mg.gain.exponentialRampToValueAtTime(Math.max(0.001, P.fm * f * 0.05), t + P.fmdec);
    m.connect(mg).connect(o1.frequency); nodes.push(m);
  }
  if (P.vib > 0) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = P.vibr; lg.gain.value = P.vib; l.connect(lg); nodes.filter(n => n.detune).forEach(o => lg.connect(o.detune)); nodes.push(l); }
  // envelopes
  const cut = Math.min(18000, P.cut), peakCut = Math.min(19000, Math.max(30, cut * Math.pow(2, P.fenv))), susCut = Math.max(30, cut * Math.pow(2, P.fenv * P.fs));
  filt.frequency.setValueAtTime(cut, t); filt.frequency.linearRampToValueAtTime(peakCut, t + P.fa); filt.frequency.setTargetAtTime(susCut, t + P.fa, P.fd / 3);
  amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(pk, t + P.a); amp.gain.setTargetAtTime(pk * P.s, t + P.a, P.d / 3);
  nodes.forEach(n => n.start(t));
  return {
    freq: f,
    kill() { const now = ctx.currentTime; amp.gain.cancelScheduledValues(now); amp.gain.setTargetAtTime(0, now, 0.005); nodes.forEach(n => { try { n.stop(now + 0.05); } catch { } }); },
    release(at) { at = Math.max(at, t + 0.002); amp.gain.cancelScheduledValues(at); amp.gain.setValueAtTime(amp.gain.value || pk * P.s, at); amp.gain.setTargetAtTime(0, at, P.r / 4);
      filt.frequency.cancelScheduledValues(at); const end = at + P.r * 1.6 + 0.05; nodes.forEach(n => { try { n.stop(end); } catch { } }); if (!(ctx instanceof OfflineAudioContext)) setTimeout(() => { try { amp.disconnect(); } catch { } }, (end - ctx.currentTime + 0.5) * 1000 + 50); return end; },
  };
}

// ---------------------------------------------------------------- drums (synthesized)
function drumHit(ctx, kit, out, p, vel, t) {
  const g = ctx.createGain(); g.connect(out);
  const env = (node, peak, dec) => { const e = ctx.createGain(); e.gain.setValueAtTime(peak * vel, t); e.gain.exponentialRampToValueAtTime(0.0008, t + dec); node.connect(e).connect(g); return t + dec + 0.02; };
  const nz = (type, f, q) => { const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q || 0.7; s.connect(fl); s.start(t); return [s, fl]; };
  const tone = (f0, f1, dec, type = 'sine') => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dec); o.start(t); return o; };
  const chip = kit === 0, k808 = kit === 1; let end = t + 0.5, srcs = [];
  if (p === 36 || p === 35) { const o = tone(chip ? 220 : 150, k808 ? 38 : 45, k808 ? 0.5 : 0.12, chip ? 'square' : 'sine'); end = env(o, chip ? 0.5 : 1, k808 ? 0.9 : 0.35); srcs.push(o); if (!k808 && !chip) { const [s, f] = nz('lowpass', 3000); env(f, 0.25, 0.02); srcs.push(s); } }
  else if (p === 38 || p === 40 || p === 37) { const [s, f] = nz(chip ? 'highpass' : 'bandpass', chip ? 1500 : 2800, 0.6); end = env(f, p === 37 ? 0.4 : 0.8, p === 37 ? 0.04 : 0.18); srcs.push(s); if (p !== 37) { const o = tone(chip ? 320 : 220, 160, 0.08, chip ? 'square' : 'triangle'); env(o, 0.6, 0.1); srcs.push(o); } }
  else if (p === 39) { for (let i = 0; i < 3; i++) { const tt = t + i * 0.011; const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; const e = ctx.createGain(); e.gain.setValueAtTime(0.8 * vel, tt); e.gain.exponentialRampToValueAtTime(0.001, tt + (i === 2 ? 0.15 : 0.012)); s.connect(f).connect(e).connect(g); s.start(tt); s.stop(tt + 0.2); } end = t + 0.25; }
  else if (p === 42 || p === 44 || p === 46 || p === 51) { const [s, f] = nz('highpass', chip ? 6000 : 7500); end = env(f, p === 51 ? 0.25 : 0.5, p === 46 ? 0.4 : p === 51 ? 0.8 : 0.05); srcs.push(s); }
  else if (p === 49 || p === 57) { const [s, f] = nz('highpass', 5000); end = env(f, 0.55, 1.6); srcs.push(s); }
  else if (p === 56) { const o1 = tone(800, 790, 0.3, 'square'), o2 = tone(540, 535, 0.3, 'square'); env(o1, 0.25, 0.3); end = env(o2, 0.25, 0.3); srcs.push(o1, o2); }
  else { const base = { 41: 90, 43: 110, 45: 140, 47: 170, 48: 200, 50: 240 }[p] || 60 + (p % 24) * 10; const o = tone(base * 1.6, base, 0.3, chip ? 'square' : 'sine'); end = env(o, 0.8, 0.35); srcs.push(o); }
  srcs.forEach(s => { try { s.stop(end); } catch { } });
  return { release() { return end; }, kill() { const now = ctx.currentTime; g.gain.setTargetAtTime(0, now, 0.005); srcs.forEach(s => { try { s.stop(now + 0.05); } catch { } }); } };
}

/** Make an instrument. getSample(spec) -> Promise<AudioBuffer> is used by samplers. Returns {ready, noteOn, note, allOff}. */
export function createInstrument(ctx, spec, dest, getSample) {
  spec = spec || INSTRUMENTS['Chip Square'];
  const out = ctx.createGain(); out.connect(dest);
  const active = new Map(), sched = new Set(); let lastFreq = 0, sample = null, ready = Promise.resolve();
  if (spec.type === 'sampler') ready = (getSample ? getSample(spec) : Promise.reject(new Error('no sampler'))).then(b => { sample = b; }).catch(() => { });
  if (spec.type === 'plugin' && window.panPlugins?.instruments?.[spec.id]) { const inst = window.panPlugins.instruments[spec.id].create(ctx, out, spec.p || {}); return { ready, noteOn: inst.noteOn, noteOff: inst.noteOff, note: inst.note, allOff: inst.allOff || (() => { }), dispose: () => { inst.allOff?.(); setTimeout(() => { try { out.disconnect(); } catch { } }, 2000); }, out }; }
  const P = { ...synthDefaults(), ...(spec.p || {}) };
  const start = (p, vel, t) => {
    if (spec.type === 'drums') return drumHit(ctx, P.kit | 0, out, p, vel * dbg(P.vol ?? -3), t);
    if (spec.type === 'sampler') {
      if (!sample) return { release: () => t, kill() { } };
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = sample; s.playbackRate.value = Math.pow(2, (p - (spec.root ?? 60)) / 12);
      g.gain.setValueAtTime(vel * dbg(spec.p?.vol ?? 0), t); s.connect(g).connect(out); s.start(t);
      return { kill() { g.gain.setTargetAtTime(0, ctx.currentTime, 0.005); try { s.stop(ctx.currentTime + 0.05); } catch { } }, release(at) { const rel = spec.p?.oneShot !== false ? Math.max(at, t + sample.duration / s.playbackRate.value) : at; g.gain.setTargetAtTime(0, rel, 0.03); try { s.stop(rel + 0.2); } catch { } return rel + 0.2; } };
    }
    const v = synthVoice(ctx, P, out, p, vel, t, lastFreq); lastFreq = v.freq; return v;
  };
  return {
    ready, out,
    noteOn(p, vel = 0.8, t = ctx.currentTime) { this.noteOff(p, t); const v = start(p, vel, t); active.set(p, v); return v; },
    noteOff(p, t = ctx.currentTime) { const v = active.get(p); if (v) { v.release(t); active.delete(p); } },
    note(p, vel, t, dur) { const v = start(p, vel, t); const end = v.release(t + dur); if (!(ctx instanceof OfflineAudioContext)) { sched.add(v); setTimeout(() => sched.delete(v), (end - ctx.currentTime) * 1000 + 200); } return end; },
    allOff(t = ctx.currentTime) { for (const v of active.values()) v.release(t); active.clear(); for (const v of sched) v.kill?.(); sched.clear(); },
    dispose() { this.allOff(); setTimeout(() => { try { out.disconnect(); } catch { } }, 3000); },
  };
}
