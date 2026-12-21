// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Director ▸ Lip-sync from sound: a sound → mouth keys on a character, at the time the sound plays in the timeline.
// Two ways: "Simple" (no AI, built in): loudness and the colour of the sound (low / mid / high energy, zero crossings) pick a
// mouth shape per frame, Rhubarb-style (closed at plosives, rounded for dark vowels, wide for bright ones, rest in silence).
// "AI model" (optional, installed from Preferences ▸ Motion capture like the other models): HeadAudio (MIT, a small trained
// MFCC classifier by met4citizen) gives the 15 Oculus visemes. Both give cues → keys: 3D faces get the ARKit mouth controls
// (blend shapes or face bones, face.js), 2D characters get their swap group's matching mouth picture.
import { children, BLOBS } from './core/doc.js';
import { newTrack, setKey } from './core/anim.js';
import { faceInfo, faceBake } from './face.js';
import { trackSpec } from './edit.js';
import { NATIVE } from './ui.js';

export const VIS = ['aa', 'E', 'I', 'O', 'U', 'PP', 'SS', 'TH', 'DD', 'FF', 'kk', 'nn', 'RR', 'CH', 'sil'];   // Oculus viseme order (HeadAudio's)
const B2 = (b, v) => ({ [b + 'Left']: v, [b + 'Right']: v });
// each viseme as ARKit mouth controls (the jaw is scaled by the loudness)
const SHAPE = { aa: { jawOpen: 0.7, ...B2('mouthStretch', 0.15) }, E: { jawOpen: 0.35, ...B2('mouthStretch', 0.4) }, I: { jawOpen: 0.2, ...B2('mouthSmile', 0.25), ...B2('mouthStretch', 0.35) },
  O: { jawOpen: 0.45, mouthFunnel: 0.7 }, U: { jawOpen: 0.15, mouthPucker: 0.85 }, PP: { ...B2('mouthPress', 0.6), mouthClose: 0.3 }, SS: { jawOpen: 0.1, ...B2('mouthStretch', 0.4) },
  TH: { jawOpen: 0.15, tongueOut: 0.4 }, DD: { jawOpen: 0.25 }, FF: { mouthRollLower: 0.5, ...B2('mouthUpperUp', 0.3), jawOpen: 0.08 }, kk: { jawOpen: 0.3 }, nn: { jawOpen: 0.15 },
  RR: { jawOpen: 0.2, mouthFunnel: 0.3 }, CH: { jawOpen: 0.2, mouthFunnel: 0.3, mouthPucker: 0.3 }, sil: {} };
const MOUTHK = [...new Set(Object.values(SHAPE).flatMap(Object.keys))];   // every control a viseme sets (the others are 0 while talking)
// the mouth picture a 2D swap group may have for each viseme: Rhubarb letters (A–H, X), Preston Blair / Papagayo names, plain names
const PICS = { aa: ['D', 'AI', 'A_I', 'aa', 'a', 'open'], E: ['C', 'E', 'e'], I: ['C', 'E', 'i', 'I'], O: ['E', 'O', 'o'], U: ['F', 'U', 'WQ', 'u', 'w'], PP: ['A', 'MBP', 'M', 'closed'], FF: ['G', 'FV', 'f'],
  TH: ['B', 'etc', 'L'], DD: ['B', 'etc'], kk: ['B', 'etc'], nn: ['B', 'etc', 'L'], RR: ['B', 'etc'], CH: ['B', 'etc'], SS: ['B', 'etc'], sil: ['X', 'rest', 'Rest', 'neutral', 'closed'] };

// ---------------------------------------------------------------- the simple analyser (no AI)
function fftMag(re) { const n = re.length, im = new Float32Array(n); for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len; for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(a * k), s = Math.sin(a * k), xr = re[i + k + len / 2], xi = im[i + k + len / 2], tr = xr * c - xi * s, ti = xr * s + xi * c;
    re[i + k + len / 2] = re[i + k] - tr; im[i + k + len / 2] = im[i + k] - ti; re[i + k] += tr; im[i + k] += ti; } }
  const m = new Float32Array(n / 2); for (let i = 0; i < n / 2; i++) m[i] = Math.hypot(re[i], im[i]); return m; }
/** cues from loudness and the colour of the sound: [{ t, v: viseme name, amp: 0–1 }] at fps */
export function analyseSimple(buf, fps = 30) {
  const sr = buf.sampleRate, x = new Float32Array(buf.length); for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) x[i] += d[i] / buf.numberOfChannels; }
  const N = 1024, hop = sr / fps, F = Math.floor(buf.length / hop), feats = [], hz = sr / N;
  for (let f = 0; f < F; f++) { const s0 = Math.floor(f * hop), w = new Float32Array(N); let e = 0, z = 0;
    for (let i = 0; i < N; i++) { const v = x[s0 + i] || 0; w[i] = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); e += v * v; if (i && Math.sign(v) !== Math.sign(x[s0 + i - 1] || 0)) z++; }
    const m = fftMag(w); let lo = 0, mid = 0, hi = 0, cen = 0, tot = 0; for (let k = 1; k < m.length; k++) { const fq = k * hz, p = m[k] * m[k]; if (fq < 900) lo += p; else if (fq < 2500) mid += p; else if (fq < 8000) hi += p; cen += fq * p; tot += p; }
    feats.push({ db: 10 * Math.log10(e / N + 1e-10), zcr: z / N, lo, mid, hi, cen: tot ? cen / tot : 0 }); }
  const dbs = feats.map(f => f.db).sort((a, b) => a - b), floor = dbs[Math.floor(dbs.length * 0.1)] ?? -80, top = dbs[Math.floor(dbs.length * 0.97)] ?? -10, on = floor + Math.max(8, (top - floor) * 0.25);
  const cues = feats.map((f, i) => { const t = i / fps; if (f.db < on) return { t, v: 'sil', amp: 0 }; const amp = Math.max(0.15, Math.min(1, (f.db - on) / Math.max(6, top - on))), all = f.lo + f.mid + f.hi + 1e-12;
    if (f.hi / all > 0.45 && f.zcr > 0.12) return { t, v: f.hi / all > 0.6 ? 'SS' : 'FF', amp: amp * 0.5 };
    if (f.cen < 650) return { t, v: amp > 0.55 ? 'O' : 'U', amp }; if (f.cen < 1300) return { t, v: amp > 0.45 ? 'aa' : 'E', amp }; return { t, v: amp > 0.5 ? 'E' : 'I', amp }; });
  for (let i = 1; i < cues.length; i++) if (i > 1 && cues[i - 1].v === 'sil' && cues[i - 2].v === 'sil' && cues[i].v !== 'sil' && feats[i].db - feats[i - 1].db > 18) cues[i - 1] = { ...cues[i - 1], v: 'PP' };   // a burst out of silence: the lips were closed (p, b, m)
  for (let i = 1; i + 1 < cues.length; i++) if (cues[i].v !== cues[i - 1].v && cues[i].v !== cues[i + 1].v && cues[i].v !== 'PP') cues[i] = { ...cues[i], v: cues[i - 1].v };   // no one-frame flicker
  return cues;
}

// ---------------------------------------------------------------- the AI model (HeadAudio, installed from Preferences)
export const LIPM = { installed: false, status: null };
export async function refreshLip() { if (!NATIVE?.lipModelStatus) { LIPM.status ||= { installed: false, browser: true }; LIPM.installed = !!LIPM.status.installed; return LIPM; } LIPM.status = await NATIVE.lipModelStatus(); LIPM.installed = !!LIPM.status.installed; return LIPM; }
async function fileUrl(name, type) { const st = LIPM.status; if (st?.url) return st.url + name; const b = await NATIVE.readFile(st.dir + '/' + name); return URL.createObjectURL(new Blob([b], { type })); }
/** cues from the HeadAudio model (run offline over the whole sound, about 20 times faster than real time) */
export async function analyseAI(buf, fps = 30) {
  if (!LIPM.installed) throw new Error('the lip-sync model is not installed (Preferences ▸ Motion capture)');
  const pad = 0.3, sr = 48000, ctx = new OfflineAudioContext(1, Math.ceil((buf.duration + pad + 0.5) * sr), sr);
  await ctx.audioWorklet.addModule(await fileUrl('headworklet.min.mjs', 'text/javascript'));
  const { HeadAudio } = await import(await fileUrl('headaudio.min.mjs', 'text/javascript'));
  const ha = new HeadAudio(ctx, { processorOptions: { visemeEventsEnabled: true }, parameterData: { vadGateActiveDb: -45, vadGateInactiveDb: -58 } }), ev = [];
  ha.onviseme = (d) => ev.push({ t: d.t - pad, v: VIS[d.viseme] || 'sil', d: d.d }); ha.onended = (d) => ev.push({ t: d.t - pad, v: 'sil' });
  await ha.loadModel(await fileUrl('model-en-mixed.bin', 'application/octet-stream')); await new Promise(r => setTimeout(r, 150));
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ha); src.start(pad); await ctx.startRendering(); await new Promise(r => setTimeout(r, 300));
  ev.sort((a, b) => a.t - b.t); const n = Math.ceil(buf.duration * fps), out = []; let k = 0, cur = 'sil';
  for (let i = 0; i < n; i++) { const t = i / fps; while (k < ev.length && ev[k].t <= t) cur = ev[k++].v; out.push({ t, v: cur, amp: cur === 'sil' ? 0 : 0.8 }); }
  return out;
}

// ---------------------------------------------------------------- cues → keys
/** decode an audio asset (start / end offsets as on an audio key) */
export async function decodeSound(id, start = 0, endOff = 0) { const ctx = new OfflineAudioContext(1, 1, 48000), b = await ctx.decodeAudioData(BLOBS.get(id).slice().buffer);
  const s = Math.floor(start * b.sampleRate), e = Math.max(s + 1, Math.floor((b.duration - endOff) * b.sampleRate)), out = new AudioBuffer({ length: e - s, sampleRate: b.sampleRate, numberOfChannels: b.numberOfChannels });
  for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(s, e), c); return out; }
/** a 2D character's mouth: a swap group whose pictures are named like mouth shapes → { group, pick(viseme) } */
function mouth2D(o) { const all = [o]; for (let i = 0; i < all.length; i++) all.push(...children(all[i].id));
  for (const g of all.filter(x => x.swap)) { const names = children(g.id).map(c => c.name); const pick = (v) => (PICS[v] || []).find(n => names.includes(n)) ?? null;
    if (VIS.filter(v => pick(v)).length >= 4) return { group: g, pick }; } return null; }
export const lipTarget = (o) => o && (o.type === 'model' ? (faceInfo(o).mode !== 'none' ? '3d' : null) : mouth2D(o) ? '2d' : null);
/**
 * Write the cues into `anim` from time t0 (the keys in that span are replaced; before and after stay). Returns the ids of the
 * tracks written (to link them to the sound: moving the sound moves them).
 */
/** gain: 1 = as analysed, more = bigger mouth moves, less = subtler; smooth: frames averaged on each side (3D), or the shortest time a 2D mouth picture is held */
export function writeLips(o, anim, cues, t0, fps = 30, { gain = 1, smooth = 1 } = {}) {
  if (!cues.length) return []; const t1 = t0 + cues[cues.length - 1].t;
  if (o.type === 'model') { const frames = cues.map((c, i) => { const prev = cues[i - 1], st = Object.fromEntries(MOUTHK.map(k => [k, 0])), mix = (sh, w) => { for (const [k, v] of Object.entries(sh)) st[k] = (st[k] || 0) + v * w; };
      const s = SHAPE[c.v] || {}, a = c.v === 'sil' ? 0 : Math.max(0.35, c.amp); mix(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, k === 'jawOpen' ? v * a / 0.8 : v])), prev && prev.v !== c.v ? 0.65 : 1);
      if (prev && prev.v !== c.v) mix(SHAPE[prev.v] || {}, 0.35); for (const k in st) st[k] = Math.min(1, st[k]); return { t: +(t0 + c.t).toFixed(4), bs: st }; });
    faceBake(o, anim, frames, { smooth: Math.max(0, Math.round(smooth)), dead: 0, gain, regions: ['mouth'], merge: true }); return faceBake.ids || []; }
  const m = mouth2D(o); if (!m) return []; const sp = trackSpec({ obj: m.group, inner: '' }, 'expression'); let tr = anim.tracks.find(x => x.path === sp.path && x.type === sp.type);
  if (!tr) { tr = newTrack(sp.type, sp.path, sp.vt, { update: 'discrete' }); anim.tracks.push(tr); } tr.keys = tr.keys.filter(k => k.t < t0 - 1e-6 || k.t > t1 + 1e-6);
  // 2D: a softer gain lets quiet sounds rest the mouth, a stronger one opens the quiet ones; smooth holds each picture at least that many frames
  const hold = Math.max(1, Math.round(smooth) + 1) / fps; let last = null, since = -1e9;
  for (const c of cues) { const v = c.v !== 'sil' && c.amp * gain < 0.12 ? 'sil' : c.v !== 'sil' && gain > 1.2 && c.amp * gain > 0.75 && /E|I|DD|nn|kk/.test(c.v) ? 'aa' : c.v, pic = m.pick(v) || m.pick('sil');
    if (pic && pic !== last && c.t - since >= hold - 1e-6) { setKey(tr, +(t0 + c.t).toFixed(4), pic); last = pic; since = c.t; } }
  const rest = m.pick('sil'); if (rest) setKey(tr, +(t1 + 1 / fps).toFixed(4), rest); tr.keys.sort((a, b) => a.t - b.t); return [tr.id];
}
