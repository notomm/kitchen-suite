// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Heavy offline processing for Pan, in a Web Worker so the window stays responsive.
//   split    : quick stem splitter (drums / bass / vocals / music) with harmonic-percussive separation + panning/frequency masks
//   denoise  : spectral-gate noise reduction (learns the noise from the quietest moments or from a selected region)
// The four stems always add back up to the original sound.

const N = 2048, HOP = 1024, BINS = N / 2 + 1;
const WIN = new Float32Array(N); for (let i = 0; i < N; i++) WIN[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));   // sqrt-Hann: perfect reconstruction at 50% overlap

// ---- radix-2 FFT
const LOG = Math.log2(N), REV = new Uint32Array(N); for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < LOG; b++) r |= ((i >> b) & 1) << (LOG - 1 - b); REV[i] = r; }
const COS = new Float64Array(N / 2), SIN = new Float64Array(N / 2); for (let i = 0; i < N / 2; i++) { COS[i] = Math.cos(2 * Math.PI * i / N); SIN[i] = Math.sin(2 * Math.PI * i / N); }
function fft(re, im, inv) {
  for (let i = 0; i < N; i++) { const j = REV[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let s = 0; s < N; s += size) for (let k = 0; k < half; k++) {
      const c = COS[k * step], si = inv ? SIN[k * step] : -SIN[k * step], a = s + k, b = a + half;
      const tr = re[b] * c - im[b] * si, ti = re[b] * si + im[b] * c;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
  if (inv) for (let i = 0; i < N; i++) { re[i] /= N; im[i] /= N; }
}
const frames = (len) => Math.ceil((len + N) / HOP) + 1;
const re = new Float64Array(N), im = new Float64Array(N);
function analyse(x, f) {          // frame f of signal x (padded by N/2 on the left) -> re/im
  const o = f * HOP - N / 2;
  for (let i = 0; i < N; i++) { const k = o + i; re[i] = k >= 0 && k < x.length ? x[k] * WIN[i] : 0; im[i] = 0; }
  fft(re, im, false);
}
function synth(out, f) {           // re/im (full, hermitian) -> overlap-add into out
  fft(re, im, true); const o = f * HOP - N / 2;
  for (let i = 0; i < N; i++) { const k = o + i; if (k >= 0 && k < out.length) out[k] += re[i] * WIN[i]; }
}
const mirror = () => { for (let k = 1; k < N / 2; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; } };

function magnitudes(x) {
  const F = frames(x.length), M = new Float32Array(F * BINS);
  for (let f = 0; f < F; f++) { analyse(x, f); for (let k = 0; k < BINS; k++) M[f * BINS + k] = Math.hypot(re[k], im[k]); }
  return { F, M };
}
const MB = new Float64Array(64);
function median(arr, n) {          // insertion sort of a small window (much faster than Array.sort here)
  for (let i = 0; i < n; i++) { const v = arr[i]; let j = i - 1; while (j >= 0 && MB[j] > v) { MB[j + 1] = MB[j]; j--; } MB[j + 1] = v; }
  return MB[n >> 1];
}

// ---------------------------------------------------------------- splitter
// snap (optional, like snapping in Whisk): makes the split follow the music instead of fixed frequency bands.
//   grid : { bpm (0 = detect), offset (s), div (beats: 1 = quarter notes, 0.5 = eighths, 0.25 = sixteenths), strength 0..1 }
//          drum hits are only taken on the beat grid; anything percussive between grid lines stays in "music".
//   notes: { key (-1 = detect), scale ('major' | 'minor' | 'chromatic'), strength 0..1, vocals, bass }
//          finds the melody and the bass line note by note (snapped to the key) and takes all their harmonics,
//          not just a frequency band: bass keeps its overtones, the voice is told apart from chords in the same range.
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };
const PROF = { major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] };
function detectKey(H, F, sr) {           // Krumhansl key profiles on the harmonic chroma of the whole song
  const chroma = new Float64Array(12);
  for (let k = 3; k < BINS; k++) { const f = k * sr / N; if (f < 60 || f > 2000) continue; const pc = ((Math.round(12 * Math.log2(f / 440)) % 12) + 12 + 9) % 12; let s = 0; for (let t = 0; t < F; t += 2) s += H[t * BINS + k]; chroma[pc] += s; }
  let best = { key: 0, scale: 'major', r: -2 };
  for (const sc of ['major', 'minor']) for (let key = 0; key < 12; key++) {
    const p = PROF[sc]; let mx = 0, mp = 0; for (let i = 0; i < 12; i++) { mx += chroma[i] / 12; mp += p[i] / 12; }
    let num = 0, dx = 0, dp = 0; for (let i = 0; i < 12; i++) { const a = chroma[(i + key) % 12] - mx, b = p[i] - mp; num += a * b; dx += a * a; dp += b * b; }
    const r = num / Math.sqrt(dx * dp + 1e-12); if (r > best.r) best = { key, scale: sc, r };
  }
  return best;
}
function detectGrid(P, F, sr) {          // tempo and phase from the percussive onsets
  const on = new Float32Array(F); for (let f = 1; f < F; f++) { let s = 0; for (let k = 1; k < BINS; k++) { const d = P[f * BINS + k] - P[(f - 1) * BINS + k]; if (d > 0) s += d; } on[f] = s; }
  const fps = sr / HOP; let best = 120, bv = -1;
  const score = (bpm) => { const lag = 60 / bpm * fps, l0 = Math.floor(lag), fr = lag - l0; let s = 0; for (let f = 0; f + l0 + 1 < F; f++) s += on[f] * (on[f + l0] * (1 - fr) + on[f + l0 + 1] * fr); return s / Math.max(1, F - l0); };
  for (let bpm = 70; bpm <= 180; bpm += 0.5) { const s = score(bpm); if (s > bv) { bv = s; best = bpm; } }
  // half / double tempo: prefer the one between 85 and 170 BPM when it fits almost as well
  if (best < 85 && score(best * 2) > 0.5 * bv) best *= 2; else if (best > 170 && score(best / 2) > 0.5 * bv) best /= 2;
  // refine tempo and phase together: the grid that lands on the most onsets over the whole song
  let off = 0, ov = -1, bb = best;
  for (let bpm = best - 2; bpm <= best + 2; bpm += 0.1) { const per = 60 / bpm * fps;
    for (let ph = 0; ph < per; ph += 0.25) { let s = 0, c = 0; for (let t = ph; t < F; t += per) { s += on[Math.round(t)] || 0; c++; } s /= c; if (s > ov) { ov = s; off = ph; bb = bpm; } } }
  best = Math.round(bb * 10) / 10;
  return { bpm: best, offset: off / fps };
}
// salience of a note = weighted sum of the spectrum at its harmonics
function salience(spec, f0, sr, nh, maxF) { let s = 0; for (let h = 1; h <= nh; h++) { const f = f0 * h; if (f > maxF) break; const x = f * N / sr, k = Math.floor(x), fr = x - k; if (k + 1 >= BINS) break; s += (spec[k] * (1 - fr) + spec[k + 1] * fr) / Math.pow(h, 0.6); } return s; }
function comb(out, f0, sr, nh, maxF, minW = 2, tp = 2) {   // 1 on the harmonics of f0, falling to 0 between them
  out.fill(0); if (!f0) return out; const bin = sr / N;
  for (let h = 1; h <= nh; h++) { const f = f0 * h; if (f > maxF) break; const c = f / bin, w = Math.max(minW, 0.02 * f / bin); for (let k = Math.max(0, Math.floor(c - w - tp)); k <= Math.min(BINS - 1, Math.ceil(c + w + tp)); k++) { const d = Math.abs(k - c), v = d <= w ? 1 : Math.max(0, 1 - (d - w) / tp); if (v > out[k]) out[k] = v; } }
  return out;
}
function split({ channels, sr, snap = null }, progress) {
  const len = channels[0].length, stereo = channels.length > 1;
  const mid = new Float32Array(len); for (let i = 0; i < len; i++) mid[i] = stereo ? 0.5 * (channels[0][i] + channels[1][i]) : channels[0][i];
  progress(0.05, 'analysing');
  const { F, M } = magnitudes(mid);
  // harmonic = median across time (steady tones), percussive = median across frequency (hits)
  const H = new Float32Array(F * BINS), P = new Float32Array(F * BINS), tmp = new Float64Array(64), LT = 12, LF = 12;
  for (let f = 0; f < F; f++) {
    for (let k = 0; k < BINS; k++) {
      let n = 0; for (let j = Math.max(0, f - LT); j <= Math.min(F - 1, f + LT); j++) tmp[n++] = M[j * BINS + k]; H[f * BINS + k] = median(tmp, n);
      n = 0; for (let j = Math.max(0, k - LF); j <= Math.min(BINS - 1, k + LF); j++) tmp[n++] = M[f * BINS + j]; P[f * BINS + k] = median(tmp, n);
    }
    if (f % 200 === 0) progress(0.05 + 0.4 * f / F, 'separating drums from tones');
  }
  const hz = (k) => k * sr / N, sm = (x, a, b) => x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  const bassW = new Float32Array(BINS), vocW = new Float32Array(BINS);
  for (let k = 0; k < BINS; k++) { const f = hz(k); bassW[k] = 1 - sm(f, 110, 260); vocW[k] = sm(f, 140, 320) * (1 - sm(f, 6000, 10000)); }
  // ---- snapping
  const info = {};
  const G = snap?.grid?.strength > 0 ? { ...snap.grid } : null, Nn = snap?.notes?.strength > 0 ? { vocals: true, bass: true, ...snap.notes } : null;
  let gridW = null;
  if (G) {
    progress(0.46, 'finding the beat');
    if (!(G.bpm > 0)) Object.assign(G, detectGrid(P, F, sr)); info.bpm = G.bpm; info.offset = G.offset || 0;
    const step = 60 / G.bpm * (G.div || 0.25); gridW = new Float32Array(F);
    for (let f = 0; f < F; f++) { const t = f * HOP / sr - (G.offset || 0), d = t - Math.round(t / step) * step;     // seconds after (or before) the nearest grid line
      gridW[f] = d >= -0.03 && d <= 0.09 ? 1 : d > 0.09 ? Math.max(0, 1 - (d - 0.09) / 0.06) : Math.max(0, 1 + (d + 0.03) / 0.03); }
  }
  let notes = null;
  if (Nn) {
    progress(0.48, 'finding the key');
    let key = Nn.key, scale = Nn.scale || 'major'; if (!(key >= 0)) { const k = detectKey(H, F, sr); key = k.key; if (Nn.scale === 'auto' || !Nn.scale) scale = k.scale; } if (scale === 'auto') scale = 'major';
    info.key = key; info.scale = scale;
    const pcs = SCALES[scale] || SCALES.chromatic, inKey = (m) => pcs.includes(((m - key) % 12 + 12) % 12);
    const cands = (lo, hi) => { const o = []; for (let m = lo; m <= hi; m++) if (inKey(m)) for (const c of [-0.3, 0, 0.3]) o.push(440 * Math.pow(2, (m + c - 69) / 12)); return o; };
    notes = { vc: cands(53, 86), bc: cands(28, 55), comV: new Float32Array(BINS), comB: new Float32Array(BINS), s: Nn.strength, vocals: Nn.vocals !== false, bass: Nn.bass !== false };
  }
  const names = ['drums', 'bass', 'vocals', 'music'], out = {};
  for (const n of names) out[n] = channels.map(() => new Float32Array(len));
  const specs = channels.map(() => ({ re: new Float64Array(BINS), im: new Float64Array(BINS) }));
  const cen = new Float32Array(BINS), hv = new Float32Array(BINS), hb = new Float32Array(BINS);
  let prevV = 0, prevB = 0;
  for (let f = 0; f < F; f++) {
    channels.forEach((x, c) => { analyse(x, f); specs[c].re.set(re.subarray(0, BINS)); specs[c].im.set(im.subarray(0, BINS)); });
    for (let k = 0; k < BINS; k++) {
      let center = 0.55;                          // mono: we can't tell voices from instruments by panning
      if (stereo) { const l = Math.hypot(specs[0].re[k], specs[0].im[k]), r = Math.hypot(specs[1].re[k], specs[1].im[k]), dr = specs[0].re[k] - specs[1].re[k], di = specs[0].im[k] - specs[1].im[k];
        center = Math.pow(Math.max(0, 1 - Math.hypot(dr, di) / (l + r + 1e-12)), 3); }
      cen[k] = center; const h = H[f * BINS + k]; hv[k] = h * center; hb[k] = h;
    }
    let combV = null, combB = null;
    if (notes) {
      // the strongest note in each range (snapped to the key), kept only if it really stands out; small jumps are smoothed
      const pick = (spec, cand, nh, maxF, prev, thr) => { let best = 0, bv = 0, tot = 1e-12; for (const f0 of cand) { let s = salience(spec, f0, sr, nh, maxF); if (prev && Math.abs(Math.log2(f0 / prev)) < 0.09) s *= 1.15; if (s > bv) { bv = s; best = f0; } tot += s; } return bv / (tot / cand.length) > thr ? best : 0; };
      if (notes.bass) { prevB = pick(hb, notes.bc, 6, 1200, prevB, 1.25); combB = prevB ? true : null; }
      if (notes.vocals) { prevV = pick(hv, notes.vc, 10, 5000, prevV, 2.2); combV = comb(notes.comV, prevV, sr, 24, 9000); }
    }
    const masks = { drums: new Float32Array(BINS), bass: new Float32Array(BINS), vocals: new Float32Array(BINS), music: new Float32Array(BINS) };
    const gw = gridW ? 1 - G.strength + G.strength * gridW[f] : 1;
    for (let k = 0; k < BINS; k++) {
      const h = H[f * BINS + k] ** 2, p = P[f * BINS + k] ** 2, s = h + p + 1e-12, mh = h / s, mp = p / s;
      const b = bassW[k], v = vocW[k] * cen[k];
      let dr = mp * gw;
      // on the grid, whatever suddenly rises above the steady level is a drum hit too (a kick drum is "tonal" and would end up in the bass)
      if (gridW && gridW[f] > 0) { const m = M[f * BINS + k], ex = m > 1e-9 ? Math.max(0, 1 - H[f * BINS + k] / m) : 0; dr = Math.max(dr, G.strength * gridW[f] * ex * ex * (hz(k) < 300 ? 1 : hz(k) > 6000 ? 0.7 : 0.15)); }
      const pool = 1 - dr;
      let bs = mh * b, vo = mh * (1 - b) * v;
      if (notes) {
        const S = notes.s;
        if (notes.bass && !combB) bs *= 1 - S * 0.5;                                   // no bass note here: less goes to the bass stem
        if (combV) { const cv = combV[k] * (stereo ? Math.max(cen[k], 0.35 * combV[k]) : 0.9); vo = vo * (1 - S) + S * mh * cv * sm(hz(k), 120, 200) * (1 - b); }
        else if (notes.vocals) vo = vo * (1 - S * 0.6);
      }
      bs = Math.min(bs, pool); vo = Math.min(vo, pool - bs);
      masks.drums[k] = dr; masks.bass[k] = bs; masks.vocals[k] = vo; masks.music[k] = Math.max(0, pool - bs - vo);
    }
    for (const n of names) channels.forEach((_, c) => {
      const m = masks[n]; for (let k = 0; k < BINS; k++) { re[k] = specs[c].re[k] * m[k]; im[k] = specs[c].im[k] * m[k]; } mirror(); synth(out[n][c], f);
    });
    if (f % 100 === 0) progress(0.5 + 0.5 * f / F, 'building stems');
  }
  out.info = info;
  return out;
}

// tempo of a sound (for "follow the project tempo"): onsets of the whole spectrum, autocorrelated
function tempo({ channels, sr }, progress) {
  const len = channels[0].length, mid = new Float32Array(len); for (let i = 0; i < len; i++) { let v = 0; for (const c of channels) v += c[i]; mid[i] = v / channels.length; }
  progress(0.2, 'listening for the beat'); const { F, M } = magnitudes(mid); const g = detectGrid(M, F, sr);
  return { bpm: Math.round(g.bpm * 10) / 10, offset: g.offset };
}

// ---------------------------------------------------------------- noise reduction
function denoise({ channels, sr, amount = 0.7, sensitivity = 0.5, region = null }, progress) {
  const len = channels[0].length, mid = new Float32Array(len);
  for (let i = 0; i < len; i++) { let s = 0; for (const c of channels) s += c[i]; mid[i] = s / channels.length; }
  progress(0.05, 'learning the noise');
  const { F, M } = magnitudes(mid), noise = new Float32Array(BINS);
  let f0 = 0, f1 = F; if (region && region[1] > region[0]) { f0 = Math.max(0, Math.floor(region[0] * sr / HOP)); f1 = Math.min(F, Math.max(f0 + 2, Math.ceil(region[1] * sr / HOP))); }
  const col = [];
  for (let k = 0; k < BINS; k++) {
    let n = 0; for (let f = f0; f < f1; f++) col[n++] = M[f * BINS + k]; col.length = n; col.sort((a, b) => a - b);
    noise[k] = region ? col[Math.floor(n * 0.6)] : col[Math.floor(n * 0.12)];   // a noise sample: its typical level; whole sound: the quiet moments
  }
  const floor = Math.pow(10, -amount * 30 / 20), thr = 1.2 + sensitivity * 3;
  const out = channels.map(() => new Float32Array(len)), G = new Float32Array(BINS), prev = new Float32Array(BINS).fill(1), sm = new Float32Array(BINS);
  for (let f = 0; f < F; f++) {
    for (let k = 0; k < BINS; k++) { const m = M[f * BINS + k], r = thr * noise[k] / (m + 1e-12); G[k] = Math.max(floor, Math.sqrt(Math.max(0, 1 - r * r))); }
    for (let k = 0; k < BINS; k++) { const a = G[Math.max(0, k - 1)], b = G[k], c = G[Math.min(BINS - 1, k + 1)]; const g = (a + 2 * b + c) / 4;
      sm[k] = g > prev[k] ? g : prev[k] * 0.55 + g * 0.45; prev[k] = sm[k]; }      // fast open, slower close: no "musical noise" chirps
    channels.forEach((x, c) => { analyse(x, f); for (let k = 0; k < BINS; k++) { re[k] *= sm[k]; im[k] *= sm[k]; } mirror(); synth(out[c], f); });
    if (f % 100 === 0) progress(0.1 + 0.9 * f / F, 'cleaning');
  }
  return out;
}


// ---------------------------------------------------------------- pitch tracking (YIN) + note segmentation
function pitchtrack({ channels, sr }, progress) {
  const len = channels[0].length, x = new Float32Array(len); for (let i = 0; i < len; i++) { let v = 0; for (const c of channels) v += c[i]; x[i] = v / channels.length; }
  const hop = 256, W = 1024, tauMin = Math.floor(sr / 1100), tauMax = Math.floor(sr / 55), nF = Math.floor((len - W - tauMax) / hop);
  const f0 = new Float32Array(Math.max(0, nF)), conf = new Float32Array(Math.max(0, nF)), rms = new Float32Array(Math.max(0, nF)), d = new Float32Array(tauMax + 1);
  for (let f = 0; f < nF; f++) {
    const o = f * hop; let e = 0; for (let i = 0; i < W; i++) e += x[o + i] * x[o + i]; rms[f] = Math.sqrt(e / W);
    if (rms[f] < 0.01) { f0[f] = 0; continue; }
    d[0] = 1; let run = 0;
    for (let tau = 1; tau <= tauMax; tau++) { let s2 = 0; for (let i = 0; i < W; i += 2) { const df = x[o + i] - x[o + i + tau]; s2 += df * df; } run += s2; d[tau] = run > 0 ? s2 * tau / run : 1; }
    let tau = -1; for (let t = tauMin; t < tauMax; t++) if (d[t] < 0.15 && d[t] < d[t + 1]) { while (t + 1 < tauMax && d[t + 1] < d[t]) t++; tau = t; break; }
    if (tau < 0) { f0[f] = 0; continue; }
    const a = d[tau - 1], b = d[tau], c = d[tau + 1], sh = (a - c) / (2 * (a - 2 * b + c) || 1);
    f0[f] = sr / (tau + (Math.abs(sh) < 1 ? sh : 0)); conf[f] = 1 - b;
    if (f % 400 === 0) progress(f / nF, 'finding notes');
  }
  const midi = (hz) => 69 + 12 * Math.log2(hz / 440), notes = [];
  let st = -1, vals = [];
  const close = (end) => { if (st >= 0 && end - st >= 6) { const s2 = [...vals].sort((p, q) => p - q), med = s2[s2.length >> 1]; notes.push({ a: st * hop / sr, b: (end * hop + W) / sr, midi: med, pitch: Math.round(med), dm: 0 }); } st = -1; vals = []; };
  for (let f = 0; f < nF; f++) {
    if (!f0[f]) { close(f); continue; }
    const m = midi(f0[f]);
    if (st >= 0) { const s2 = [...vals].sort((p, q) => p - q), med = s2[s2.length >> 1]; if (Math.abs(m - med) > 0.8) close(f); }
    if (st < 0) st = f; vals.push(m);
  }
  close(nF);
  return { hop, sr, f0, notes };
}

// ---------------------------------------------------------------- phase vocoder: pitch (time-varying), formant, time stretch
const PN = 2048, PB = PN / 2 + 1;
const HANN = new Float32Array(PN); for (let i = 0; i < PN; i++) HANN[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / PN);
function envelope(mag, env) {        // cepstral smoothing of the log spectrum -> spectral envelope (formants)
  for (let k = 0; k < PB; k++) { re[k] = Math.log(mag[k] + 1e-9); im[k] = 0; } for (let k = 1; k < PN / 2; k++) { re[PN - k] = re[k]; im[PN - k] = 0; }
  fft(re, im, false); const L = 40; for (let k = L; k <= PN - L; k++) { re[k] = 0; im[k] = 0; } fft(re, im, true);
  for (let k = 0; k < PB; k++) env[k] = Math.exp(re[k]);
}
function vocode({ channels, sr, ratio = null, semis = 0, formant = 0, keepFormants = true, stretch = 1, hopIn = 256 }, progress) {
  const Ha = hopIn, Hs = Math.max(32, Math.round(Ha * stretch)), len = channels[0].length, F = Math.ceil(len / Ha) + 4, outLen = Math.ceil(len * Hs / Ha) + PN;
  const fr = Math.pow(2, formant / 12), base = Math.pow(2, semis / 12);
  const out = channels.map(() => new Float64Array(outLen)), norm = new Float64Array(outLen);
  for (let f = 0; f < F; f++) { const o = f * Hs - PN / 2; for (let i = 0; i < PN; i++) { const k = o + i; if (k >= 0 && k < outLen) norm[k] += HANN[i] * HANN[i]; } }
  const mag = new Float64Array(PB), ph = new Float64Array(PB), env = new Float64Array(PB), env2 = new Float64Array(PB), omega = new Float64Array(PB), nm = new Float64Array(PB), nf = new Float64Array(PB);
  const expct = new Float64Array(PB); for (let k = 0; k < PB; k++) expct[k] = 2 * Math.PI * k * Ha / PN;
  channels.forEach((x, ci) => {
    const lastPh = new Float64Array(PB), sumPh = new Float64Array(PB);
    for (let f = 0; f < F; f++) {
      const o = f * Ha - PN / 2;
      for (let i = 0; i < PN; i++) { const k = o + i; re[i] = k >= 0 && k < len ? x[k] * HANN[i] : 0; im[i] = 0; }
      fft(re, im, false);
      for (let k = 0; k < PB; k++) { mag[k] = Math.hypot(re[k], im[k]); ph[k] = Math.atan2(im[k], re[k]); }
      for (let k = 0; k < PB; k++) { let dp = ph[k] - lastPh[k] - expct[k]; lastPh[k] = ph[k]; dp -= 2 * Math.PI * Math.round(dp / (2 * Math.PI)); omega[k] = (expct[k] + dp) / Ha; }
      const r = (ratio ? ratio[Math.min(ratio.length - 1, Math.floor(f * Ha / 256))] || 1 : 1) * base;
      const fmt = keepFormants || formant !== 0;
      if (fmt) envelope(mag, env);
      // shift: target bin k takes source bin k / r; formants: envelope stays (or moves by the formant ratio)
      nm.fill(0); nf.fill(0);
      for (let k = 0; k < PB; k++) {
        const sk = k / r, k0 = Math.floor(sk), t = sk - k0; if (k0 + 1 >= PB) break;
        let m = mag[k0] * (1 - t) + mag[k0 + 1] * t;
        if (fmt) { const e0 = env[k0] * (1 - t) + env[k0 + 1] * t, ek = k / fr, j = Math.floor(ek), u = ek - j, eT = j + 1 < PB ? env[j] * (1 - u) + env[j + 1] * u : env[PB - 1];
          m = m / (e0 + 1e-9) * (keepFormants ? eT : e0 * (eT / (env[Math.min(PB - 1, Math.round(k / r / fr * r))] + 1e-9))); }
        nm[k] = m; nf[k] = (omega[k0] * (1 - t) + omega[k0 + 1] * t) * r;
      }
      for (let k = 0; k < PB; k++) { sumPh[k] += nf[k] * Hs; re[k] = nm[k] * Math.cos(sumPh[k]); im[k] = nm[k] * Math.sin(sumPh[k]); }
      for (let k = 1; k < PN / 2; k++) { re[PN - k] = re[k]; im[PN - k] = -im[k]; }
      fft(re, im, true); const so = f * Hs - PN / 2;
      for (let i = 0; i < PN; i++) { const k = so + i; if (k >= 0 && k < outLen) out[ci][k] += re[i] * HANN[i]; }
      if (f % 300 === 0) progress((ci + f / F) / channels.length, 'processing');
    }
  });
  const n = Math.round(len * Hs / Ha);
  return out.map(o => { const r = new Float32Array(n); for (let i = 0; i < n; i++) r[i] = norm[i] > 1e-6 ? o[i] / norm[i] : 0; return r; });
}

self.onmessage = (e) => {
  const { id, op, args } = e.data;
  const progress = (p, msg) => self.postMessage({ id, progress: p, msg });
  try {
    const result = op === 'split' ? split(args, progress) : op === 'denoise' ? denoise(args, progress) : op === 'pitchtrack' ? pitchtrack(args, progress) : op === 'vocode' ? vocode(args, progress) : op === 'tempo' ? tempo(args, progress) : null;
    if (!result) throw new Error('unknown op ' + op);
    const transfer = []; const walk = (o) => { if (o instanceof Float32Array) transfer.push(o.buffer); else if (o && typeof o === 'object') Object.values(o).forEach(walk); }; walk(result);
    self.postMessage({ id, result }, transfer);
  } catch (err) { self.postMessage({ id, error: err.message }); }
};
