// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pan mixer engine: builds the Web Audio graph (tracks → FX → pan → fader → master FX → master fader),
// plays the arrangement (with cycle/loop and metronome), records from a microphone and renders mixdowns offline.
import { makeChain, setLowLatency, LOWLAT } from './fx.js';
import { createInstrument } from './instruments.js';
import { effective, applyAuto, hasAuto, velAt } from './automation.js';
import { vstActive, vstInst } from './vstfreeze.js';
import { SR } from './codec.js';

export const WORKLET = '/static/js/audio/worklets.js';
export const dbg = (db) => db <= -60 ? 0 : Math.pow(10, db / 20);
const LOADED = new WeakSet();
export async function prepare(ctx) { if (!LOADED.has(ctx)) { await ctx.audioWorklet.addModule(WORKLET); LOADED.add(ctx); } }

function strip(ctx, fx, dest, stereoIn = true) {
  const input = ctx.createGain();
  if (stereoIn) { input.channelCount = 2; input.channelCountMode = 'explicit'; input.channelInterpretation = 'speakers'; }   // mono clips become centred stereo
  const pan = ctx.createStereoPanner(), fader = ctx.createGain(), meter = ctx.createAnalyser(); meter.fftSize = 1024;
  const chain = makeChain(ctx, fx); input.connect(chain.input); chain.output.connect(pan).connect(fader).connect(meter); fader.connect(dest);
  return { input, chain, pan, fader, meter, fxKey: JSON.stringify((fx || []).map(f => f.type)) };
}
function setChain(ctx, s, fx) {
  if (s.chain.update(fx)) return;
  s.chain.dispose(); try { s.input.disconnect(); } catch { }
  s.chain = makeChain(ctx, fx); s.input.connect(s.chain.input); s.chain.output.connect(s.pan);
}
const asRes = (R) => typeof R === 'function' ? { asset: R } : R;
// Routing: tracks → (sends → buses) → master. A bus (aux) is a channel with its own effects that other tracks send to,
// e.g. one reverb shared by many tracks. A track can also output straight into a bus instead of the master.
export const graphKey = (mx) => JSON.stringify([mx.tracks.map(t => [t.id, t.out || '', (t.sends || []).map(x => x.bus + (x.pre ? 'p' : ''))]), (mx.buses || []).map(b => [b.id, b.out || ''])]);
export function buildGraph(ctx, mx, dest, R = null) {
  const master = strip(ctx, mx.master.fx, dest), tracks = new Map(), buses = new Map();
  for (const b of mx.buses || []) buses.set(b.id, strip(ctx, b.fx, master.input));
  for (const b of mx.buses || []) if (b.out && b.out !== b.id && buses.has(b.out)) { const s = buses.get(b.id); s.fader.disconnect(); s.fader.connect(s.meter); s.fader.connect(buses.get(b.out).input); }
  for (const t of mx.tracks) {
    const s = strip(ctx, t.fx, t.out && buses.has(t.out) ? buses.get(t.out).input : master.input); tracks.set(t.id, s); if (t.type === 'midi') setInstrument(ctx, s, t, R);
    s.sends = new Map();
    for (const x of t.sends || []) { const bus = buses.get(x.bus); if (!bus) continue; const gn = ctx.createGain(); (x.pre ? s.chain.output : s.fader).connect(gn).connect(bus.input); s.sends.set(x.bus, gn); }
  }
  const g = { master, tracks, buses }; applyMix(ctx, g, mx, true); return g;
}
const allStrips = (g) => [g.master, ...g.tracks.values(), ...(g.buses?.values() || [])];
/** sidechain: connect each "Sidechain (ducking)" effect's key input to the track or bus it listens to */
function wireSidechains(g) {
  for (const s of allStrips(g)) for (const n of s.chain.nodes || []) {
    if (!n.keyIn) continue; const src = n.keySrc ? (g.tracks.get(n.keySrc) || g.buses?.get(n.keySrc)) : null, out = src?.chain.output;
    if (n.keyFrom === out) continue;
    if (n.keyFrom) try { n.keyFrom.disconnect(n.keyIn.node, 0, n.keyIn.input); } catch { }
    n.keyFrom = null; if (out && src !== s) { out.connect(n.keyIn.node, 0, n.keyIn.input); n.keyFrom = out; }
  }
}
/** (Re)create a MIDI track's instrument when its settings changed. */
export function setInstrument(ctx, s, t, R) {
  const key = JSON.stringify(t.instrument || null); if (s.instKey === key && s.inst) return s.inst;
  s.inst?.dispose(); s.instKey = key; s.inst = createInstrument(ctx, t.instrument, s.input, R?.sample); return s.inst;
}
export function applyMix(ctx, g, mx, instant = false, only = null) {
  const set = (p, v) => instant ? (p.value = v) : p.setTargetAtTime(v, ctx.currentTime, 0.015);
  const anySolo = mx.tracks.some(t => t.solo);
  for (const t of mx.tracks) {
    const s = g.tracks.get(t.id); if (!s) continue;
    const audible = !t.mute && (!anySolo || t.solo) && (!only || only.has(t.id)), e = effective(t, g.autoTime);
    s.audible = audible; s.autoLast = {};
    set(s.fader.gain, audible ? dbg(e.vol) : 0); set(s.pan.pan, e.pan); setChain(ctx, s, e.fx);
    for (const x of t.sends || []) { const gn = s.sends?.get(x.bus); if (gn) set(gn.gain, audible && x.on !== false ? dbg(x.level ?? -6) : 0); }
    if (t.type === 'midi' && g.R) setInstrument(ctx, s, t, g.R);
  }
  for (const b of mx.buses || []) { const s = g.buses?.get(b.id); if (!s) continue; set(s.fader.gain, b.mute ? 0 : dbg(b.vol || 0)); set(s.pan.pan, b.pan || 0); setChain(ctx, s, b.fx || []); }
  set(g.master.fader.gain, dbg(mx.master.vol)); set(g.master.pan.pan, mx.master.pan || 0); setChain(ctx, g.master, mx.master.fx);
  wireSidechains(g);
}
export const clipEnd = (c) => c.start + c.len;
/** where a clip really ends, with its loop repeats (audio: loopLen) */
export const clipOuter = (c) => c.start + Math.max(c.len, c.loopLen || 0);
export const projectEnd = (mx) => Math.max(0, ...mx.tracks.flatMap(t => t.clips.map(clipOuter)));
/** Notes of a MIDI clip that sound inside [a, b) (project seconds), as [{p, v, t: project sec, d: sec}] */
export function clipNotes(c, midi, spb, a, b) {
  const out = []; if (!midi) return out;
  const loopLen = (midi.beats || 4) * spb, end = clipEnd(c), base = c.start - (c.offset || 0);
  const reps = c.loop ? Math.ceil((c.len + (c.offset || 0)) / loopLen) : 1;
  for (let r = 0; r < reps; r++) for (const n of midi.notes) { if (n.m) continue;
    const t = base + r * loopLen + n.t * spb; if (t < c.start - 1e-6 || t >= end) continue;
    if (t < a - 1e-6 || t >= b) continue; out.push({ p: n.p, v: n.v ?? 0.8, t, d: Math.max(0.01, Math.min(n.d * spb, end - t)) });
  }
  return out;
}

/** Schedule every clip part inside [from, to) (project seconds) to start at context time `when`. */
export function scheduleClips(ctx, g, mx, R, from, to, when, out = []) {
  R = asRes(R); const getAsset = R.asset, spb = 60 / (mx.bpm || 120);
  for (const t of mx.tracks) {
    const s = g.tracks.get(t.id); if (!s) continue;
    if (!g.noVst && vstActive(t)) {         // VST3 plug-ins: play the track's render (see vstfreeze.js); nothing until the first render is ready
      const F = t.vstRender && getAsset(t.vstRender.asset);
      if (F?.buffer) { const a = Math.max(from, 0), b = Math.min(to, F.buffer.duration); if (b > a + 1e-4) { const src = ctx.createBufferSource(); src.buffer = F.buffer; src.connect(s.input); src.start(Math.max(ctx.currentTime, when + (a - from)), a, b - a); out.push(src); } }
      if (F?.buffer || vstInst(t)) continue;
    }
    if (t.type === 'midi') {
      const inst = setInstrument(ctx, s, t, R);
      for (const c of t.clips) if (!c.mute) for (const n of clipNotes(c, R.midi?.(c.midi), spb, from, to)) {
        const at = when + (n.t - from); if (at < ctx.currentTime - 0.01) continue; inst.note(n.p, Math.max(0, Math.min(1, n.v * velAt(t, n.t))), Math.max(ctx.currentTime, at), Math.min(n.d, to - n.t));
      }
      out.push({ stop: () => inst.allOff() });
      continue;
    }
    for (const c of t.clips) {
      if (c.mute) continue;
      if (c.loopLen > c.len + 0.005) {        // looped audio clip: play it again and again until the loop end (each repeat keeps the clip's fades)
        const end = c.start + c.loopLen; for (let k = 0, st = c.start; st < end - 1e-4 && st < to; k++, st = c.start + k * c.len) {
          const part = { ...c, loopLen: 0, start: st, len: Math.min(c.len, end - st) }; if (part.len < c.len) part.fadeOut = Math.min(c.fadeOut || 0.005, part.len);
          scheduleClips(ctx, g, { ...mx, tracks: [{ ...t, clips: [part], vst: null }] }, R, from, to, when, out); }
        continue;
      }
      const a = Math.max(from, c.start), b = Math.min(to, clipEnd(c)); if (b <= a + 1e-4) continue;
      const asset = getAsset(c.asset); if (!asset?.buffer) continue;
      const src = ctx.createBufferSource(), gn = ctx.createGain(), rate = c.rate || 1;
      src.buffer = c.reverse ? asset.rev() : asset.buffer; src.playbackRate.value = rate;
      const full = dbg(c.gain || 0), at = (x) => when + (x - from);
      const fi = Math.min(c.fadeIn || 0, c.len), fo = Math.min(c.fadeOut || 0, c.len), env = (x) => {
        let v = 1; if (fi > 0 && x < c.start + fi) v = Math.min(v, (x - c.start) / fi); if (fo > 0 && x > clipEnd(c) - fo) v = Math.min(v, (clipEnd(c) - x) / fo); return Math.max(0, v) * full; };
      gn.gain.setValueAtTime(env(a), at(a));
      if (fi > 0 && c.start + fi > a && c.start + fi < b) gn.gain.linearRampToValueAtTime(full, at(c.start + fi));
      if (fo > 0) { const fs = Math.max(a, clipEnd(c) - fo); if (fs < b) { gn.gain.setValueAtTime(env(fs), at(fs)); gn.gain.linearRampToValueAtTime(env(b), at(b)); } }
      src.connect(gn).connect(s.input);
      const off = c.offset + (a - c.start) * rate;
      src.start(Math.max(ctx.currentTime, at(a)), Math.max(0, off), Math.max(0.001, (b - a) * rate));
      out.push(src);
    }
  }
  return out;
}
function click(ctx, dest, t, accent) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = accent ? 1760 : 1175; o.type = 'square';
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(dest); o.start(t); o.stop(t + 0.06);
}

export class Engine {
  constructor(R) { this.R = asRes(R); this.getAsset = this.R.asset; this.ctx = null; this.inputs = new Map(); this.known = {}; this.recOffset = 0; this.g = null; this.playing = false; this.srcs = []; this.segs = []; this.stopPos = 0; this.timer = null; this.mx = null; this.onTick = null; }
  async init() {
    if (!this.ctx) {
      // buffer: 'interactive' = the smallest the computer allows (Preferences ▸ Audio buffer can ask for a safer, larger one)
      this.ctx = new AudioContext({ sampleRate: SR, latencyHint: this.latencyHint || 'interactive' });
      // every live sound goes through this output bus, so the Meter panel sees it
      const out = this.out = this.ctx.createGain(), sp = this.ctx.createChannelSplitter(2); out.channelCount = 2; out.channelCountMode = 'explicit'; out.connect(this.ctx.destination); out.connect(sp);
      this.outMeters = [0, 1].map(i => { const a = this.ctx.createAnalyser(); a.fftSize = 2048; sp.connect(a, i); return a; });
      this.click = this.ctx.createGain(); this.click.connect(this.out);
      this._ready = prepare(this.ctx).then(() => { this.ok = true; if (this.mx) this.setProject(this.mx); });
    }
    await this._ready;
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }
  /** Low Latency Mode (like Logic's): bypasses effects that add delay (compressor look-ahead, oversampling) while you play live. */
  setLowLatency(on) { if (!!on === LOWLAT()) return; setLowLatency(!!on); this.gIds = null; if (this.mx && this.ctx) this.setProject(this.mx); }
  /** Estimated latencies in seconds: input (from the device), output (buffer + device) and the round trip you hear while monitoring. */
  latency() {
    const c = this.ctx, out = c ? (c.baseLatency || 0) + (c.outputLatency || 0) : 0, ins = [...this.inputs.values()].map(I => I.latency || 0);
    const inp = ins.length ? Math.max(...ins) : null; return { input: inp, output: out, total: out + (inp || 0), rate: c?.sampleRate || SR };
  }
  /** Peak and RMS of the output bus, per channel (0..1) */
  outLevels() {
    if (!this.outMeters) return null; const r = [];
    for (const a of this.outMeters) { const b = a._b ||= new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); let p = 0, s = 0; for (const v of b) { const x = Math.abs(v); if (x > p) p = x; s += v * v; } r.push({ peak: p, rms: Math.sqrt(s / b.length) }); }
    return r;
  }
  /** (Re)build the graph for a project. Call after adding/removing tracks. */
  setProject(mx) {
    this.mx = mx; if (!this.ctx || !this.ok) return;
    const ids = graphKey(mx);
    if (this.g && this.gIds === ids) { applyMix(this.ctx, this.g, mx); return; }
    const pos = this.position(), was = this.playing; if (was) this.stop(true);
    if (this.g) { for (const s of allStrips(this.g)) { try { s.fader.disconnect(); } catch { } try { s.chain.dispose(); } catch { } s.inst?.dispose?.(); } }
    this.g = buildGraph(this.ctx, mx, this.out, this.R); this.g.R = this.R; this.gIds = ids; this.reconnectMonitors?.();
    if (was) this.play(pos);
  }
  update() { if (this.g && this.mx) applyMix(this.ctx, this.g, this.mx); }
  position() {
    if (!this.playing) return this.stopPos;
    const now = this.ctx.currentTime; let s = this.segs[0];
    for (const x of this.segs) if (x.at <= now) s = x;
    return Math.max(0, s.from + Math.max(0, now - s.at));
  }
  async play(from = this.stopPos) {
    await this.init(); this.stop(true); this.setProject(this.mx);
    const mx = this.mx, t0 = this.ctx.currentTime + 0.05; this.playing = true; this.segs = []; this.srcs = []; this.nextClick = null;
    const loop = mx.loop?.on && mx.loop.b > mx.loop.a + 0.05 && from < mx.loop.b;
    if (loop) { this.addSeg(from, mx.loop.b, t0); } else { this.addSeg(from, Infinity, t0); }
    this.timer = setInterval(() => this.pump(), 60); this.pump();
  }
  addSeg(from, to, at) {
    this.segs.push({ from, to, at }); if (this.segs.length > 4) this.segs.shift();
    scheduleClips(this.ctx, this.g, this.mx, this.R, from, to === Infinity ? 1e7 : to, at, this.srcs);
  }
  pump() {
    if (!this.playing) return; const ctx = this.ctx, now = ctx.currentTime, mx = this.mx, last = this.segs[this.segs.length - 1];
    if (last.to !== Infinity) { const end = last.at + (last.to - last.from); if (now > end - 0.35 && !last.next) { last.next = true; if (mx.loop?.on) this.addSeg(mx.loop.a, mx.loop.b, end); else this.addSeg(last.to, Infinity, end); } }
    if (mx.metro) {           // metronome: schedule clicks for the next 0.3 s
      const spb = 60 / (mx.bpm || 120), horizon = now + 0.3;
      for (const s of this.segs) {
        const segEnd = s.to === Infinity ? Infinity : s.at + (s.to - s.from);
        let b = Math.ceil((s.from + Math.max(0, now - s.at)) / spb - 1e-6);
        for (; ; b++) { const t = s.at + (b * spb - s.from); if (t >= horizon || t >= segEnd) break; if (t < now - 0.01) continue; const key = s.at + ':' + b; if (this.clicked?.has(key)) continue; (this.clicked ||= new Set()).add(key); click(ctx, this.click, t, b % (mx.sig || 4) === 0); }
      }
      if (this.clicked?.size > 500) this.clicked = new Set([...this.clicked].slice(-100));
    }
    if (this.g) applyAuto(ctx, this.g, mx, this.position());
    this.onTick?.(this.position());
  }
  stop(keep = false) {
    const pos = this.position(); clearInterval(this.timer); this.timer = null;
    for (const s of this.srcs) { try { s.stop(); } catch { } } this.srcs = []; this.clicked = null;
    if (this.playing && !keep) this.stopPos = pos; this.playing = false; if (this.g) this.g.autoTime = this.stopPos;
  }
  seek(t) { const was = this.playing; this.stopPos = Math.max(0, t); if (was) this.play(this.stopPos); else if (this.g && this.mx) { this.g.autoTime = this.stopPos; applyMix(this.ctx, this.g, this.mx); } }
  level(s) { if (!s) return 0; const a = s._buf ||= new Float32Array(s.meter.fftSize); s.meter.getFloatTimeDomainData(a); let p = 0; for (const v of a) { const x = Math.abs(v); if (x > p) p = x; } return p; }
  levels() { if (!this.g) return null; const o = { master: this.level(this.g.master) }; for (const [id, s] of this.g.tracks) o[id] = this.level(s); for (const [id, s] of this.g.buses || []) o[id] = this.level(s); return o; }

  // ---------------- audio inputs (microphones, audio interfaces): shared by monitoring, recording, meters and the tuner.
  // Several devices can be open at once (some interfaces, e.g. bigger Behringer and Focusrite models, show up as one device per input pair).
  get input() { return this.inputs.get('') || this.inputs.values().next().value || null; }
  async openInput(dev = '') {
    await this.init(); dev = dev || ''; const had = this.inputs.get(dev); if (had) return had;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: dev ? { exact: dev } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 32 }, latency: 0 } });
    const tr = stream.getAudioTracks()[0], st = tr?.getSettings() || {}, chs = Math.max(1, st.channelCount || 2);
    const src = this.ctx.createMediaStreamSource(stream), split = this.ctx.createChannelSplitter(Math.max(2, chs)); src.connect(split);
    const meters = Array.from({ length: chs }, (_, i) => { const a = this.ctx.createAnalyser(); a.fftSize = 1024; split.connect(a, i); return a; });
    const I = { dev, stream, src, split, meters, channels: chs, latency: st.latency || 0, mons: new Map(), label: tr?.label || 'input', users: new Set() };
    this.inputs.set(dev, I); this.known[dev] = chs; this.onInputs?.(); this.reconnectMonitors(); return I;
  }
  /** close devices nobody uses (keep = device ids to keep open, e.g. the Inputs panel's meters) */
  closeInput(force = false, dev = null) {
    for (const [k, I] of [...this.inputs]) {
      if (dev !== null && k !== (dev || '')) continue;
      if (!force && ((this.rec && this.rec.parts.has(k)) || I.mons.size || I.users.size)) continue;
      for (const m of I.mons.values()) try { m.disconnect(); } catch { }
      I.stream.getTracks().forEach(t => t.stop()); try { I.src.disconnect(); } catch { } this.inputs.delete(k);
    }
    this.onInputs?.();
  }
  /** keep a device open for someone (Inputs panel, tuner) */
  async useInput(dev, who, on = true) { if (on) { const I = await this.openInput(dev); I.users.add(who); return I; } const I = this.inputs.get(dev || ''); if (I) { I.users.delete(who); this.closeInput(false, dev || ''); } return null; }
  inputLevels(dev = '') { const I = this.inputs.get(dev || ''); if (!I) return null; return I.meters.map(a => { const b = a._b ||= new Float32Array(a.fftSize); a.getFloatTimeDomainData(b); let p = 0; for (const v of b) { const x = Math.abs(v); if (x > p) p = x; } return p; }); }
  /** Input monitoring: route each track's input (device + channel or stereo pair) live through its effects. ch >= 0: one channel; ch < 0: the stereo pair starting at channel -ch-1 */
  async setMonitors(list) {
    this.monList = list || [];
    for (const m of this.monList) await this.openInput(m.dev || '');
    this.reconnectMonitors();
    for (const [k, I] of [...this.inputs]) if (!this.monList.some(m => (m.dev || '') === k)) { for (const m of I.mons.values()) try { m.disconnect(); } catch { } I.mons.clear(); this.closeInput(false, k); }
  }
  reconnectMonitors() {
    if (!this.g) return;
    for (const I of this.inputs.values()) { for (const m of I.mons.values()) try { m.disconnect(); } catch { } I.mons.clear(); }
    for (const { id, ch, dev, trim = 0 } of this.monList || []) {
      const s = this.g.tracks.get(id), I = this.inputs.get(dev || ''); if (!s || !I) continue;
      const last = I.channels - 1, tg = this.ctx.createGain(); tg.gain.value = dbg(trim);     // trim < 0: feedback protection (speakers)
      if (ch < 0) { const a = Math.min(-ch - 1, last), m = this.ctx.createChannelMerger(2); I.split.connect(m, a, 0); I.split.connect(m, Math.min(a + 1, last), 1); m.connect(tg).connect(s.input); I.mons.set(id, m); }
      else { const m = this.ctx.createChannelMerger(1); m.channelCount = 1; I.split.connect(m, Math.min(ch, last), 0); m.connect(tg).connect(s.input); I.mons.set(id, m); }
    }
  }
  /** Record from one or more devices at once. devs: device id or a list of them. */
  async startRecording(devs, onLevel) {
    const list = [...new Set((Array.isArray(devs) ? devs : [devs]).map(d => d || ''))], ctx = this.ctx || (await this.init(), this.ctx), parts = new Map();
    for (const dev of list) {
      const I = await this.openInput(dev);
      const node = new AudioWorkletNode(ctx, 'pan-recorder', { numberOfOutputs: 1, channelCount: Math.max(1, I.channels), channelCountMode: 'explicit', channelInterpretation: 'discrete' }), mute = ctx.createGain(); mute.gain.value = 0;
      I.src.connect(node).connect(mute).connect(ctx.destination);
      const chunks = []; node.port.onmessage = (e) => { chunks.push(e.data); onLevel?.(e.data.peak, dev); };
      parts.set(dev, { node, chunks, channels: I.channels, latency: I.latency || 0 });
    }
    const rec = { t0: ctx.currentTime + 0.05, startPos: this.position(), parts };
    this.rec = rec; return rec;
  }
  async stopRecording() {
    const rec = this.rec; if (!rec) return null; this.rec = null;
    for (const p of rec.parts.values()) { p.node.port.postMessage('stop'); p.node.disconnect(); }
    this.closeInput(); await new Promise(r => setTimeout(r, 60));
    // latency compensation: what you played lines up with what you heard (output + input latency + your manual offset)
    const ctx = this.ctx, out = (ctx.baseLatency || 0) + (ctx.outputLatency || 0), sr = ctx.sampleRate, buffers = new Map();
    for (const [dev, p] of rec.parts) {
      const ch = Math.min(p.channels || 2, Math.max(1, ...p.chunks.map(c => c.data.length))), parts = p.chunks.filter(c => c.t + c.data[0].length / sr > rec.t0);
      const startT = rec.t0 + out + (p.latency || 0) + (this.recOffset || 0) / 1000; let total = 0; for (const c of parts) total += c.data[0].length;
      const outCh = Array.from({ length: ch }, () => new Float32Array(total)); let q = 0, first = parts[0]?.t ?? startT;
      for (const c of parts) { for (let k = 0; k < ch; k++) outCh[k].set(c.data[k] || c.data[0], q); q += c.data[0].length; }
      const skip = Math.max(0, Math.round((startT - first) * sr)), data = outCh.map(d => d.subarray(Math.min(skip, d.length)));
      if (!data[0].length) continue;
      const buf = new AudioBuffer({ numberOfChannels: ch, length: data[0].length, sampleRate: sr }); data.forEach((d, i) => buf.copyToChannel(d, i)); buffers.set(dev, buf);
    }
    if (!buffers.size) return null;
    return { buffer: buffers.values().next().value, buffers, startPos: rec.startPos };
  }
}

/** Render the arrangement (or some tracks) offline to an AudioBuffer. */
export async function renderMix(mx, R, { from = 0, to = null, only = null, tail = 4, master = true, noVst = false } = {}) {
  R = asRes(R); if (!noVst) await globalThis.panBeforeRender?.();       // bring VST renders up to date first
  const end = to ?? projectEnd(mx); if (end <= from) throw new Error('Nothing to render: the arrangement is empty');
  const len = Math.ceil((end - from + tail) * SR), ctx = new OfflineAudioContext(2, len, SR); await prepare(ctx);
  const m2 = master ? mx : { ...mx, master: { vol: 0, pan: 0, fx: [] } };
  const g = buildGraph(ctx, m2, ctx.destination, R); g.R = R; g.autoTime = from; g.noVst = noVst;
  await Promise.all([...g.tracks.values()].map(s => s.inst?.ready)); if (only) applyMix(ctx, g, { ...m2, tracks: m2.tracks.map(t => ({ ...t, solo: false })) }, true, only);
  scheduleClips(ctx, g, m2, R, from, end, 0);
  if (hasAuto(m2)) {          // automation: move the automated params 50 times a second while rendering
    const dt = 0.02, n = Math.floor(len / SR / dt); applyAuto(ctx, g, m2, from);
    for (let k = 1; k < n; k++) ctx.suspend(k * dt).then(() => { applyAuto(ctx, g, m2, from + k * dt); ctx.resume(); });
  }
  const buf = await ctx.startRendering();
  // cut the silent part of the tail
  let last = Math.round((end - from) * SR); const thr = 0.0003;
  for (let i = buf.length - 1; i > last; i--) { if (Math.abs(buf.getChannelData(0)[i]) > thr || Math.abs(buf.getChannelData(1)[i]) > thr) { last = i + 1; break; } }
  if (last >= buf.length) return buf;
  const out = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, last), sampleRate: SR });
  for (let c = 0; c < 2; c++) out.copyToChannel(buf.getChannelData(c).subarray(0, last), c);
  return out;
}

/** Render one sound through an FX chain (Quick FX): amount = dry/wet of the whole chain, rate = speed/pitch. */
export async function renderFx(buffer, chain, { amount = 1, rate = 1, gainDb = 0, tail = 3 } = {}) {
  const len = Math.ceil((buffer.duration / rate + (chain.length ? tail : 0)) * SR), ctx = new OfflineAudioContext(2, len, SR); await prepare(ctx);
  const out = fxPlayer(ctx, buffer, chain, { amount, rate, gainDb }, ctx.destination); out.src.start(0);
  const buf = await ctx.startRendering();
  let last = Math.round(buffer.duration / rate * SR);
  for (let i = buf.length - 1; i > last; i--) if (Math.abs(buf.getChannelData(0)[i]) > 0.0003 || Math.abs(buf.getChannelData(1)[i]) > 0.0003) { last = i + 1; break; }
  const res = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, Math.min(last, buf.length)), sampleRate: SR });
  for (let c = 0; c < 2; c++) res.copyToChannel(buf.getChannelData(c).subarray(0, res.length), c);
  return res;
}
/** A source → (dry | chain → wet) → dest player, used live and offline. */
export function fxPlayer(ctx, buffer, chain, { amount = 1, rate = 1, gainDb = 0 } = {}, dest) {
  const src = ctx.createBufferSource(); src.buffer = buffer; src.playbackRate.value = rate;
  const inG = ctx.createGain(); inG.channelCount = 2; inG.channelCountMode = 'explicit';
  const ch = makeChain(ctx, chain), dry = ctx.createGain(), wet = ctx.createGain(), out = ctx.createGain(), meter = ctx.createAnalyser(); meter.fftSize = 1024;
  dry.gain.value = 1 - amount; wet.gain.value = amount; out.gain.value = dbg(gainDb);
  src.connect(inG); inG.connect(dry).connect(out); inG.connect(ch.input); ch.output.connect(wet).connect(out); out.connect(meter); out.connect(dest);
  return { src, chain: ch, dry, wet, out, meter, setAmount(a) { dry.gain.setTargetAtTime(1 - a, ctx.currentTime, 0.02); wet.gain.setTargetAtTime(a, ctx.currentTime, 0.02); } };
}

/** Render one MIDI part with an instrument (MIDI workspace preview export, kit export of MIDI sounds). */
export async function renderMidi(midi, instrument, bpm, R, tail = 2.5) {
  const spb = 60 / (bpm || 120), len = Math.max(0.2, (midi.beats || 4) * spb + tail), ctx = new OfflineAudioContext(2, Math.ceil(len * SR), SR); await prepare(ctx);
  const inst = createInstrument(ctx, instrument, ctx.destination, asRes(R).sample); await inst.ready;
  for (const n of midi.notes) if (!n.m) inst.note(n.p, n.v ?? 0.8, n.t * spb, Math.max(0.01, n.d * spb));
  const buf = await ctx.startRendering();
  let last = Math.round((midi.beats || 4) * spb * SR); for (let i = buf.length - 1; i > last; i--) if (Math.abs(buf.getChannelData(0)[i]) > 0.0003) { last = i + 1; break; }
  const out = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, Math.min(last, buf.length)), sampleRate: SR }); for (let c = 0; c < 2; c++) out.copyToChannel(buf.getChannelData(c).subarray(0, out.length), c);
  return out;
}
