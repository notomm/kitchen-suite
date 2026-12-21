// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Director ▸ Render video: a cutscene, frame by frame through its cameras, encoded on this computer (WebCodecs) with its sound
// mixed in (every audio track of the cutscene and of the clips it plays). WebM (VP9 + Opus) always; MP4 (H.264 + AAC) when this
// computer's encoders offer it. Frames are rendered one by one, so nothing is dropped whatever the scene costs.
import { P, emit, BLOBS } from '../core/doc.js';
import { renderShot } from '../viewport.js';
import { camAt, flatten } from '../core/cutscene.js';

const RATE = 48000;
export async function canMp4(w = 1920, h = 1080) {
  try { return !!window.VideoEncoder && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640033', width: w, height: h, bitrate: 1e7 })).supported && (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: 192000 })).supported; } catch { return false; }
}
/** the cutscene's sound as one stereo buffer (or null when it has none) */
async function mix(a, length) {
  const flat = flatten(a), keys = []; for (const tr of flat.tracks) if (tr.type === 'audio' && tr.enabled !== false) for (const k of tr.keys) if (k.stream && BLOBS.get(k.stream)) keys.push(k);
  if (!keys.length) return null; const ctx = new OfflineAudioContext(2, Math.ceil(length * RATE), RATE), dec = new Map();
  for (const k of keys) { let b = dec.get(k.stream); if (!b) { try { b = await ctx.decodeAudioData(BLOBS.get(k.stream).slice().buffer); } catch { b = null; } dec.set(k.stream, b); } if (!b) continue;
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); const start = k.start || 0, end = b.duration - (k.end || 0); if (end - start > 0.01 && k.t < length) s.start(k.t, start, end - start); }
  return ctx.startRendering();
}
/**
 * o = { anim, w, h, fps, fmt: 'webm' | 'mp4', mode, bg, onProgress(f, n), signal } → Uint8Array of the video file.
 * mode: '3d' (the current Camera3D) | '2d' (the current Camera2D); the cameras follow their keyed `current`.
 */
export async function renderVideo({ anim, w = 1920, h = 1080, fps = 30, fmt = 'webm', mode = '3d', bg = null, onProgress = () => { }, signal } = {}) {
  if (!window.VideoEncoder) throw new Error('this window cannot encode video (WebCodecs is missing)');
  w -= w % 2; h -= h % 2; const mp4 = fmt === 'mp4', M = mp4 ? await import('../../vendor/mp4-muxer.mjs') : await import('../../vendor/webm-muxer.mjs');
  const sound = await mix(anim, anim.length), target = new M.ArrayBufferTarget();
  const muxer = new M.Muxer({ target, video: { codec: mp4 ? 'avc' : 'V_VP9', width: w, height: h, frameRate: fps }, ...(sound ? { audio: { codec: mp4 ? 'aac' : 'A_OPUS', sampleRate: RATE, numberOfChannels: 2 } } : {}), ...(mp4 ? { fastStart: 'in-memory' } : {}) });
  let err = null; const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { err = e; } });
  venc.configure({ codec: mp4 ? 'avc1.640033' : 'vp09.00.40.08', width: w, height: h, bitrate: Math.round(w * h * fps * 0.12), framerate: fps, latencyMode: 'quality' });
  const n = Math.max(1, Math.round(anim.length * fps)), keep = P.time;
  try {
    for (let i = 0; i < n; i++) {
      if (signal?.aborted) throw new Error('cancelled'); if (err) throw err; const t = i / fps; P.time = t;
      const c3 = camAt(anim, t, 'camera3d'), c2 = camAt(anim, t, 'camera2d');
      const cv = renderShot(w, h, { cam3: c3, cam2: c2, mode, bg }); const fr = new VideoFrame(cv, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps) });
      venc.encode(fr, { keyFrame: i % (fps * 2) === 0 }); fr.close(); onProgress(i + 1, n);
      while (venc.encodeQueueSize > 4) await new Promise(r => setTimeout(r, 5)); if (i % 4 === 3) await new Promise(r => setTimeout(r, 0));
    }
    await venc.flush(); if (err) throw err;
    if (sound) {
      let aerr = null; const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { aerr = e; } });
      aenc.configure({ codec: mp4 ? 'mp4a.40.2' : 'opus', sampleRate: RATE, numberOfChannels: 2, bitrate: 192000 });
      const L = sound.getChannelData(0), R = sound.getChannelData(1), step = 4800;
      for (let s = 0; s < sound.length; s += step) { const m = Math.min(step, sound.length - s), d = new Float32Array(m * 2); d.set(L.subarray(s, s + m), 0); d.set(R.subarray(s, s + m), m);
        const ad = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round(s / RATE * 1e6), data: d }); aenc.encode(ad); ad.close(); }
      await aenc.flush(); if (aerr) throw aerr;
    }
    muxer.finalize(); return new Uint8Array(target.buffer);
  } finally { try { venc.close(); } catch { } P.time = keep; emit('time'); }
}
