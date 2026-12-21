// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// AudioWorklet processors used by Pan (loaded with audioWorklet.addModule in live and offline contexts).

// Bitcrusher: bit depth reduction + sample-rate reduction (sample & hold), like Pan's synth FX.
class PanCrush extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'bits', defaultValue: 8, minValue: 1, maxValue: 24 },
      { name: 'rate', defaultValue: 22050, minValue: 100, maxValue: 192000 }];
  }
  constructor() { super(); this.acc = []; this.hold = []; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || !inp.length) return true;
    const bits = p.bits[0], q = Math.pow(2, Math.max(1, bits) - 1), step = Math.min(1, p.rate[0] / sampleRate);
    for (let c = 0; c < out.length; c++) {
      const x = inp[c] || inp[0], y = out[c];
      let acc = this.acc[c] ?? 1, h = this.hold[c] ?? 0;
      for (let i = 0; i < y.length; i++) {
        acc += step;
        if (acc >= 1) { acc -= 1; h = Math.round(x[i] * q) / q; }
        y[i] = h;
      }
      this.acc[c] = acc; this.hold[c] = h;
    }
    return true;
  }
}
registerProcessor('pan-crush', PanCrush);

// Recorder: sends blocks of input samples (with the context time of the first sample) to the page.
class PanRecorder extends AudioWorkletProcessor {
  constructor() { super(); this.on = true; this.port.onmessage = (e) => { if (e.data === 'stop') this.on = false; }; this.buf = null; this.n = 0; this.t = 0; }
  process(inputs) {
    if (!this.on) return false;
    const inp = inputs[0];
    if (inp && inp.length) {
      const ch = inp.length, len = inp[0].length;
      if (!this.buf) { this.buf = Array.from({ length: ch }, () => new Float32Array(4096)); this.n = 0; this.t = currentTime; }
      for (let c = 0; c < ch && c < this.buf.length; c++) this.buf[c].set(inp[c], this.n);
      this.n += len;
      let peak = 0; for (let i = 0; i < len; i++) { const v = Math.abs(inp[0][i]); if (v > peak) peak = v; }
      if (this.n + len > 4096) { this.port.postMessage({ t: this.t, data: this.buf.map(b => b.slice(0, this.n)), peak }); this.buf = null; }
    }
    return true;
  }
}
registerProcessor('pan-recorder', PanRecorder);

// Noise gate: closes when the input stays below the threshold (removes hum/hiss between guitar notes).
class PanGate extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'thr', defaultValue: -50 }, { name: 'rel', defaultValue: 0.1 }]; }
  constructor() { super(); this.env = 0; this.g = 0; }
  process(inputs, outputs, p) {
    const inp = inputs[0], out = outputs[0]; if (!inp || !inp.length) return true;
    const thr = Math.pow(10, p.thr[0] / 20), relK = Math.exp(-1 / (Math.max(0.005, p.rel[0]) * sampleRate)), attK = Math.exp(-1 / (0.001 * sampleRate));
    const n = inp[0].length;
    for (let i = 0; i < n; i++) {
      let x = 0; for (let c = 0; c < inp.length; c++) x = Math.max(x, Math.abs(inp[c][i]));
      this.env = x > this.env ? x : this.env * 0.9995 + x * 0.0005;
      const target = this.env > thr ? 1 : 0;
      this.g = target > this.g ? target + (this.g - target) * attK : target + (this.g - target) * relK;
      for (let c = 0; c < out.length; c++) out[c][i] = (inp[c] || inp[0])[i] * this.g;
    }
    return true;
  }
}
registerProcessor('pan-gate', PanGate);

// Envelope follower: outputs the input's loudness (0..1-ish), used to drive the auto-wah.
class PanEnv extends AudioWorkletProcessor {
  constructor() { super(); this.e = 0; }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0]; const k = Math.exp(-1 / (0.03 * sampleRate));
    for (let i = 0; i < out[0].length; i++) {
      const x = inp && inp[0] ? Math.abs(inp[0][i]) : 0; this.e = x > this.e ? x : this.e * k + x * (1 - k);
      for (let c = 0; c < out.length; c++) out[c][i] = Math.min(1, this.e * 4);
    }
    return true;
  }
}
registerProcessor('pan-env', PanEnv);

// Sidechain ducker: input 0 = the sound, input 1 = the key (another track). The louder the key is above the threshold, the more the sound is turned down.
class PanDuck extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'thr', defaultValue: -30 }, { name: 'depth', defaultValue: 12 }, { name: 'att', defaultValue: 0.005 }, { name: 'rel', defaultValue: 0.25 }]; }
  constructor() { super(); this.env = 0; this.g = 1; }
  process(inputs, outputs, p) {
    const inp = inputs[0], key = inputs[1], out = outputs[0], n = out[0].length;
    const thr = Math.pow(10, p.thr[0] / 20), floor = Math.pow(10, -p.depth[0] / 20), aK = Math.exp(-1 / (Math.max(0.0005, p.att[0]) * sampleRate)), rK = Math.exp(-1 / (Math.max(0.005, p.rel[0]) * sampleRate));
    for (let i = 0; i < n; i++) {
      let k = 0; if (key && key.length) for (let c = 0; c < key.length; c++) k = Math.max(k, Math.abs(key[c][i]));
      this.env = k > this.env ? k : this.env * 0.9993 + k * 0.0007;
      const over = this.env > thr ? Math.min(1, Math.log10(this.env / thr) * 20 / 12) : 0, target = 1 - (1 - floor) * over;
      this.g = target < this.g ? target + (this.g - target) * aK : target + (this.g - target) * rK;
      for (let c = 0; c < out.length; c++) out[c][i] = inp && inp.length ? (inp[c] || inp[0])[i] * this.g : 0;
    }
    return true;
  }
}
registerProcessor('pan-duck', PanDuck);
