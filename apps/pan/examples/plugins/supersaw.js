// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// @pan-plugin {"name": "Supersaw", "version": "1.0", "author": "Pan examples", "description": "A big trance-style instrument made of 7 detuned saw waves."}
export function activate(pan) {
  pan.addInstrument({
    id: 'supersaw', name: 'Supersaw', icon: 'tb-wave-saw-tool',
    create(ctx, out) {
      const active = new Map(), mtof = (p) => 440 * Math.pow(2, (p - 69) / 12);
      const voice = (p, vel, t) => {
        const g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 5000; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.08, t + 0.02);
        const oscs = [-30, -20, -10, 0, 10, 20, 30].map(d => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(p); o.detune.value = d; o.connect(f); o.start(t); return o; });
        f.connect(g).connect(out);
        return { release(at) { g.gain.setTargetAtTime(0, at, 0.12); oscs.forEach(o => o.stop(at + 1)); return at + 1; }, kill() { g.gain.value = 0; oscs.forEach(o => { try { o.stop(); } catch { } }); } };
      };
      const sched = new Set();
      return {
        noteOn(p, v = 0.8, t = ctx.currentTime) { active.get(p)?.release(t); active.set(p, voice(p, v, t)); },
        noteOff(p, t = ctx.currentTime) { active.get(p)?.release(t); active.delete(p); },
        note(p, v, t, d) { const x = voice(p, v, t); sched.add(x); return x.release(t + d); },
        allOff() { for (const x of active.values()) x.release(ctx.currentTime); active.clear(); for (const x of sched) x.kill(); sched.clear(); },
      };
    },
  });
}
