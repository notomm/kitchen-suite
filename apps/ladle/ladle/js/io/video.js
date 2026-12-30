// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Video and picture sequences. MP4: draws every frame with drawPiece() and encodes it with WebCodecs (H.264; VP9 only when H.264 is missing).
import { drawPiece } from '../render.js';
import { loopTime } from '../core/anim.js';
import { writeWebm } from './webm.js';
const TRIES = [['avc', 'avc1.640034'], ['avc', 'avc1.64002a'], ['avc', 'avc1.4d002a'], ['avc', 'avc1.42e02a'], ['avc', 'avc1.42001f'], ['vp9', 'vp09.00.51.08']];
export const videoSize = (p, scale) => [Math.max(2, 2 * Math.round(p.w * scale / 2)), Math.max(2, 2 * Math.round(p.h * scale / 2))];   // H.264 needs even sizes
export const frameCount = (an, fps, loops) => Math.max(1, Math.round((an ? an.length * (an.loop === 'pingpong' ? 2 : 1) : 1) * (an && an.loop !== 'none' ? loops : 1) * fps));
async function pick(w, h, fps, bitrate) {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const [kind, codec] of TRIES) for (const hw of ['prefer-hardware', 'no-preference']) { const cfg = { codec, width: w, height: h, bitrate, framerate: fps, latencyMode: 'quality', hardwareAcceleration: hw, ...(kind === 'avc' ? { avc: { format: 'avc' } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return { kind, cfg }; } catch { /* the next one */ } }
  return null;
}
/** → { bytes, codec, frames, w, h } or null when cancelled. bg = [r, g, b]: MP4 has no transparency. */
export async function renderMp4(p, an, { fps = 60, scale = 1, loops = 1, quality = 1, bg = [0, 0, 0], onProgress = () => { }, cancelled = () => false } = {}) {
  const { Muxer, ArrayBufferTarget } = await import('../../vendor/mp4-muxer/mp4-muxer.mjs');
  const [w, h] = videoSize(p, scale), frames = frameCount(an, fps, loops), bitrate = Math.round(Math.max(1e6, w * h * fps * 0.12 * quality)), c = await pick(w, h, fps, bitrate); if (!c) throw new Error('no-encoder');
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const ctx = cv.getContext('2d', { alpha: false }), us = 1e6 / fps; let err = null;
  const mux = new Muxer({ target: new ArrayBufferTarget(), video: { codec: c.kind, width: w, height: h, frameRate: fps }, fastStart: 'in-memory' });
  const enc = new VideoEncoder({ output: (chunk, meta) => mux.addVideoChunk(chunk, meta), error: (e) => { err = e; } }); enc.configure(c.cfg);
  try {
    for (let i = 0; i < frames; i++) {
      if (err) throw err; if (cancelled()) return null;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgb(${bg.map((v) => Math.round(v * 255)).join(',')})`; ctx.fillRect(0, 0, w, h);
      ctx.setTransform(w / p.w, 0, 0, h / p.h, 0, 0); drawPiece(ctx, p, an, an ? loopTime(an, i / fps) : 0);
      const vf = new VideoFrame(cv, { timestamp: Math.round(i * us), duration: Math.round(us) }); enc.encode(vf, { keyFrame: i % (fps * 2) === 0 }); vf.close();
      while (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 4));
      if (i % 5 === 0) { onProgress((i + 1) / frames); await new Promise((r) => setTimeout(r, 0)); }
    }
    await enc.flush(); if (err) throw err; mux.finalize(); return { bytes: new Uint8Array(mux.target.buffer), codec: c.kind, frames, w, h };
  } finally { if (enc.state !== 'closed') enc.close(); }
}

const breathe = () => new Promise((r) => setTimeout(r, 0));
/** every frame with its transparency: step(canvas, i) for each. The artboard's own background is drawn when it has one */
async function frames(p, an, { fps, scale, loops, onProgress, cancelled }, step) {
  const [w, h] = videoSize(p, scale), n = frameCount(an, fps, loops), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const ctx = cv.getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < n; i++) { if (cancelled()) return null; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h); ctx.setTransform(w / p.w, 0, 0, h / p.h, 0, 0); drawPiece(ctx, p, an, an ? loopTime(an, i / fps) : 0); await step(cv, i, ctx); if (i % 3 === 0) { onProgress((i + 1) / n); await breathe(); } } return { w, h, frames: n };
}
/** WebM with transparency: the colours and, as a second grey stream, how solid each pixel is */
export async function renderWebm(p, an, { fps = 60, scale = 1, loops = 1, quality = 1, onProgress = () => { }, cancelled = () => false } = {}) {
  const [w, h] = videoSize(p, scale), us = 1e6 / fps, bitrate = Math.round(Math.max(1e6, w * h * fps * 0.12 * quality)), cfg = { codec: 'vp09.00.51.08', width: w, height: h, bitrate, framerate: fps, latencyMode: 'quality' }; if (typeof VideoEncoder === 'undefined' || !(await VideoEncoder.isConfigSupported(cfg)).supported) throw new Error('no-encoder');
  let err = null; const out = [[], []], enc = [0, 1].map((k) => { const e = new VideoEncoder({ output: (c) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); out[k].push({ t: c.timestamp / 1000, key: c.type === 'key', data: d }); }, error: (e_) => { err = e_; } }); e.configure(cfg); return e; }), solid = document.createElement('canvas'); solid.width = w; solid.height = h; const sx = solid.getContext('2d');
  try {
    const r = await frames(p, an, { fps, scale, loops, onProgress, cancelled }, async (cv, i, ctx) => {
      if (err) throw err; const d = ctx.getImageData(0, 0, w, h), a = new ImageData(w, h); for (let k = 0; k < d.data.length; k += 4) { const v = d.data[k + 3]; a.data[k] = a.data[k + 1] = a.data[k + 2] = v; a.data[k + 3] = 255; d.data[k + 3] = 255; } bleed(d, a, w, h);
      const y = new Uint8Array(w * h * 1.5).fill(128); for (let k = 0; k < w * h; k++) y[k] = a.data[k * 4]; sx.putImageData(d, 0, 0); const T = { timestamp: Math.round(i * us), duration: Math.round(us) };   // the brightness of the second stream is the opacity itself, 0 to 255
      for (const [k, vf] of [[0, new VideoFrame(solid, T)], [1, new VideoFrame(y, { ...T, format: 'I420', codedWidth: w, codedHeight: h })]]) { enc[k].encode(vf, { keyFrame: i % (fps * 2) === 0 }); vf.close(); } while (enc[0].encodeQueueSize + enc[1].encodeQueueSize > 8) await new Promise((q) => setTimeout(q, 4)); });
    if (!r) return null; await Promise.all(enc.map((e) => e.flush())); if (err) throw err; return { ...r, codec: 'vp9', bytes: writeWebm({ w, h, fps, frames: out[0].map((f, i) => ({ ...f, alpha: out[1][i].data })) }) };
  } finally { for (const e of enc) if (e.state !== 'closed') e.close(); }
}
/** empty pixels get the colour of the nearest solid ones on their row, so soft edges have no dark line after compression */
function bleed(d, a, w, h) { const p = d.data, s = a.data; for (let y = 0; y < h; y++) for (const back of [false, true]) { let from = -1; for (let i = 0; i < w; i++) { const k = (y * w + (back ? w - 1 - i : i)) * 4; if (s[k] > 0) from = k; else if (from >= 0 && (!back || !p[k] && !p[k + 1] && !p[k + 2])) { p[k] = p[from]; p[k + 1] = p[from + 1]; p[k + 2] = p[from + 2]; } } } }
/** each frame as a .png: save(number, bytes) */
export async function renderPngs(p, an, o, save) { return frames(p, an, { fps: 30, scale: 1, loops: 1, onProgress: () => { }, cancelled: () => false, ...o }, async (cv, i) => { await save(i, await pngOf(cv)); }); }
const pngOf = async (cv) => new Uint8Array(await (await new Promise((r) => cv.toBlob(r, 'image/png'))).arrayBuffer());
/** all the frames in one picture, row by row → { bytes, cols, rows, w, h (one frame), frames } */
export async function renderSheet(p, an, o = {}) {
  const [w, h] = videoSize(p, o.scale || 1), n = frameCount(an, o.fps || 30, o.loops || 1); let cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * h / w)))); while (cols > 1 && cols * w > 16384) cols--; const rows = Math.ceil(n / cols); if (cols * w > 16384 || rows * h > 16384) throw new Error('too-large'); const sheet = document.createElement('canvas'); sheet.width = cols * w; sheet.height = rows * h; const x = sheet.getContext('2d');
  const r = await frames(p, an, { fps: 30, scale: 1, loops: 1, onProgress: () => { }, cancelled: () => false, ...o }, async (cv, i) => { x.drawImage(cv, (i % cols) * w, Math.floor(i / cols) * h); }); return r && { ...r, cols, rows, bytes: await pngOf(sheet) };
}
