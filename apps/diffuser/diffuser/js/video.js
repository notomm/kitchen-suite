// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Videos and frame sequences (Render › Render animation, Ctrl+F12).
// Frames come from the FrameRenderer (Material, Baked lighting, Path tracer) or from Cycles in the
// user's Blender, and go into an MP4/WebM video (WebCodecs, hardware encoders when there are any),
// a PNG sequence, an animated GIF or a flipbook sprite sheet for game engines.
import * as THREE from 'three';
import { P } from './doc.js';
import { S, bus } from './state.js';
import { bridge } from './bridge.js';
import { FrameRenderer, renderSettings, ENGINES } from './render.js';
import { viewportApi as vp } from './viewport.js';
import { setTime } from './player.js';
import { rgbaPNG, safeFile, OutDir } from './export/common.js';
import { blenderInputs, BLENDER_SCRIPT } from './export/blender.js';

export const FORMATS = {
  mp4: { label: 'MP4 video (H.264)', ext: 'mp4', video: true, tip: 'Plays everywhere: video players, browsers, phones, social media and video editors.' },
  webm: { label: 'WebM video (VP9)', ext: 'webm', video: true, tip: 'Smaller files for web pages.' },
  png: { label: 'PNG sequence', ext: 'png', seq: true, alpha: true, tip: 'One lossless picture per frame, with a see-through background if you want. For compositing and video editors.' },
  gif: { label: 'Animated GIF', ext: 'gif', alpha: true, tip: 'For chats, docs and READMEs. 256 colours: best small (640 px or less) and short.' },
  flipbook: { label: 'Flipbook (sprite sheet)', ext: 'png', alpha: true, tip: 'Every frame in one texture grid, for game engines: Godot (particle Flipbook, H and V frames) and Unreal (SubUV). Use a small size (for example 256×256 per frame) and a transparent background.' },
};
export const VQUALITY = {
  standard: { label: 'Standard', bpp: 0.1, tip: 'Small files; fine for previews.' },
  high: { label: 'High', bpp: 0.25, tip: 'Clean sparks and smoke at a sensible size.' },
  max: { label: 'Maximum', bpp: 0.5, tip: 'Close to lossless. Big files.' },
};
const DEFAULTS = { format: 'mp4', quality: 'high', start: 0, end: 0, motion_blur: false, shutter: 0.5, blur_samples: 8 };
export function videoSettings() { const r = P.doc.render; r.video = { ...DEFAULTS, ...(r.video || {}) }; return r.video; }

// frames to render: start..end (frame numbers on the timeline, 0 = 0 s); end 0 = the whole length
export function frameRange() {
  const { fps, length } = vp.bakeSettings(); const v = videoSettings();
  const total = Math.max(1, Math.round(length * fps));
  const start = Math.max(0, Math.min(total - 1, v.start | 0));
  const end = v.end > 0 ? Math.max(start, Math.min(total - 1, v.end | 0)) : total - 1;
  return { fps, start, end, count: end - start + 1, total, length };
}
export function outputSize(fmt = videoSettings().format) {
  const rs = P.doc.render; let w = Math.max(16, Math.round(rs.width * rs.scale / 100)), h = Math.max(16, Math.round(rs.height * rs.scale / 100));
  if (FORMATS[fmt]?.video) { w -= w % 2; h -= h % 2; }   // video encoders want even sizes
  return { w, h };
}

// ---------- writers ----------
const AVC = ['avc1.640028', 'avc1.640032', 'avc1.640033', 'avc1.640034', 'avc1.4d0034', 'avc1.42e034'];
async function pickCodec(fmt, w, h, fps, bitrate) {
  const tries = fmt === 'mp4' ? [...AVC.map((c) => ['avc', c]), ['vp9', 'vp09.00.50.08'], ['av1', 'av01.0.08M.08']] : [['vp9', 'vp09.00.50.08'], ['vp8', 'vp8'], ['av1', 'av01.0.08M.08']];
  for (const [kind, codec] of tries) {
    const cfg = { codec, width: w, height: h, bitrate, framerate: fps, latencyMode: 'quality', ...(kind === 'avc' ? { avc: { format: 'avc' } } : {}) };
    for (const hw of ['prefer-hardware', 'no-preference']) {
      try { const r = await VideoEncoder.isConfigSupported({ ...cfg, hardwareAcceleration: hw }); if (r.supported) return { kind, cfg: { ...cfg, hardwareAcceleration: hw } }; } catch { /* next */ }
    }
  }
  return null;
}
export class VideoWriter {
  static async create(fmt, w, h, fps, quality) {
    if (typeof VideoEncoder === 'undefined') throw new Error('This window can\'t encode video (WebCodecs is missing). Choose PNG sequence instead.');
    const bitrate = Math.round(Math.min(150e6, Math.max(quality === 'standard' ? 1.5e6 : quality === 'max' ? 6e6 : 3e6, w * h * fps * (VQUALITY[quality] || VQUALITY.high).bpp)));
    const pick = await pickCodec(fmt, w, h, fps, bitrate);
    if (!pick) throw new Error(`No video encoder here can write ${w}×${h} ${fmt.toUpperCase()}. Try a smaller size or PNG sequence.`);
    const x = new VideoWriter(); x.fps = fps; x.kind = pick.kind; x.codec = pick.cfg.codec; x.hw = pick.cfg.hardwareAcceleration === 'prefer-hardware'; x.bitrate = bitrate;
    if (fmt === 'mp4') {
      const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
      x.target = new ArrayBufferTarget(); x.muxer = new Muxer({ target: x.target, video: { codec: pick.kind, width: w, height: h, frameRate: fps }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
    } else {
      const { Muxer, ArrayBufferTarget } = await import('webm-muxer');
      x.target = new ArrayBufferTarget(); x.muxer = new Muxer({ target: x.target, video: { codec: { vp9: 'V_VP9', vp8: 'V_VP8', av1: 'V_AV1' }[pick.kind], width: w, height: h, frameRate: fps }, firstTimestampBehavior: 'offset' });
    }
    x.enc = new VideoEncoder({ output: (chunk, meta) => x.muxer.addVideoChunk(chunk, meta), error: (e) => { x.err = e; } });
    x.enc.configure(pick.cfg);
    x.label = `${{ avc: 'H.264', vp9: 'VP9', vp8: 'VP8', av1: 'AV1' }[pick.kind]}${x.hw ? ' (hardware)' : ''}, ${(bitrate / 1e6).toFixed(1)} Mbit/s`;
    return x;
  }
  async add(canvas, i) {
    if (this.err) throw this.err;
    const us = 1e6 / this.fps;
    const vf = new VideoFrame(canvas, { timestamp: Math.round(i * us), duration: Math.round(us), alpha: 'discard' });
    this.enc.encode(vf, { keyFrame: i % Math.max(1, Math.round(this.fps * 2)) === 0 }); vf.close();
    while (this.enc.encodeQueueSize > 2) await new Promise((r) => setTimeout(r, 4));
  }
  async finish() { await this.enc.flush(); if (this.err) throw this.err; this.muxer.finalize(); this.enc.close(); return new Uint8Array(this.target.buffer); }
  abort() { try { this.enc.close(); } catch { /* closed */ } }
}
class GifWriter {
  static async create(w, h, fps, alpha) { const x = new GifWriter(); x.g = await import('gifenc'); x.gif = x.g.GIFEncoder(); x.w = w; x.h = h; x.delay = Math.max(20, Math.round(1000 / fps / 10) * 10); x.alpha = alpha; x.label = `GIF, ${Math.round(1000 / x.delay)} fps`; return x; }
  async add(canvas) {
    const data = canvas.getContext('2d').getImageData(0, 0, this.w, this.h).data; const { quantize, applyPalette } = this.g;
    // full colour palette (255 colours); with a see-through background, pixels under half opacity use one extra transparent index
    const palette = quantize(data, this.alpha ? 255 : 256, { format: 'rgb565' });
    // 4×4 ordered dither: smooth glows stay smooth with 256 colours
    const dd = new Uint8ClampedArray(data); const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const o = (y * this.w + x) * 4, d = (B[(y & 3) * 4 + (x & 3)] / 16 - 0.47) * 10; dd[o] += d; dd[o + 1] += d; dd[o + 2] += d; }
    const index = applyPalette(dd, palette, 'rgb565');
    let ti = -1;
    if (this.alpha) { ti = palette.length; palette.push([0, 0, 0]); for (let i = 0, n = this.w * this.h; i < n; i++) if (data[i * 4 + 3] < 128) index[i] = ti; }
    this.gif.writeFrame(index, this.w, this.h, { palette, delay: this.delay, repeat: 0, transparent: ti >= 0, transparentIndex: Math.max(0, ti), dispose: this.alpha ? 2 : -1 });
    await new Promise((r) => setTimeout(r, 0));
  }
  async finish() { this.gif.finish(); return this.gif.bytes(); }
  abort() {}
}
export class FlipbookWriter {
  static create(w, h, n) {
    const x = new FlipbookWriter(); x.cols = Math.ceil(Math.sqrt(n)); x.rows = Math.ceil(n / x.cols); x.w = w; x.h = h;
    if (x.cols * w > 8192 || x.rows * h > 8192) throw new Error(`${n} frames of ${w}×${h} need a ${x.cols * w}×${x.rows * h} sheet, bigger than game engines load (8192). Lower the Size or Scale (256×256 is typical), or render fewer frames.`);
    x.c = document.createElement('canvas'); x.c.width = x.cols * w; x.c.height = x.rows * h; x.ctx = x.c.getContext('2d', { willReadFrequently: true });
    x.label = `${x.cols}×${x.rows} grid, ${x.c.width}×${x.c.height}`; return x;
  }
  async add(canvas, i) { this.ctx.drawImage(canvas, (i % this.cols) * this.w, Math.floor(i / this.cols) * this.h); }
  async finish() { return rgbaPNG(this.c.width, this.c.height, new Uint8Array(this.ctx.getImageData(0, 0, this.c.width, this.c.height).data.buffer)); }
  abort() {}
}
export class PngSeqWriter {
  static create(dir, base, start) { const x = new PngSeqWriter(); x.dir = dir; x.base = base; x.start = start; x.out = bridge.native ? null : new OutDir(dir); x.n = 0; x.bytes = 0; x.label = 'PNG, lossless'; return x; }
  async add(canvas, i) {
    const c = canvas.getContext('2d'); const png = await rgbaPNG(canvas.width, canvas.height, new Uint8Array(c.getImageData(0, 0, canvas.width, canvas.height).data.buffer));
    const name = `${this.base}_${String(this.start + i).padStart(4, '0')}.png`; this.bytes += png.length; this.n++;
    if (this.out) this.out.add(name, png); else await bridge.writeFile(`${this.dir}/${name}`, png);
  }
  async finish() { if (this.out) await this.out.flush(); return null; }
  abort() {}
}

// ---------- Cycles (in the user's Blender) ----------
// the viewport's view as a Blender camera (glTF's Y-up turned into Blender's Z-up)
function blenderViewCamera(cam) {
  const C = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1); const M = C.multiply(cam.matrixWorld); const e = M.elements; const rows = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) rows.push(e[c * 4 + r]);
  return { matrix: rows, fov: cam.isPerspectiveCamera ? cam.fov : 50 };
}
// renders frame numbers (0-based) with Cycles; resolves to [{frame, png}]
export async function cyclesFrames({ frames, width, height, transparent, onProgress, signal, report = [] }) {
  if (!bridge.native) throw new Error('Cycles renders need the desktop app and Blender 3.6 or newer.');
  if (!(await bridge.findBlender())) throw new Error('Blender was not found. Set it in Preferences › Blender, or choose another engine.');
  { const ck = await bridge.blenderCheck(); if (!ck.ok) throw new Error(ck.error); }   // before the (long) scene build
  const rs = P.doc.render; const q = renderSettings();
  const camNode = rs.camera === 'view' ? null : vp.currentCameraNode();
  const job = { frames: frames.map((f) => f + 1), width, height, transparent: !!transparent, samples: q.samples, bounces: q.bounces, transmissive: q.transmissive, denoise: q.denoise !== 'off' };
  if (!camNode) { const c = vp.camera().clone(); c.aspect = width / height; c.updateProjectionMatrix(); c.updateMatrixWorld(); job.view = blenderViewCamera(c); }
  onProgress?.({ phase: 'Building the scene for Blender…' });
  const { files } = await blenderInputs({ blend: false, renderJob: job, report, onProgress: (t) => onProgress?.({ phase: t }) });
  onProgress?.({ phase: 'Blender is starting…' });
  let stopped = false;
  const listener = (m) => { if (m.text?.startsWith('device')) onProgress?.({ phase: `Cycles is rendering on ${m.text.slice(7) === 'CPU' ? 'the CPU' : 'the GPU (' + m.text.slice(7) + ')'}…`, device: m.text.slice(7) }); else onProgress?.({ done: m.done, total: m.total }); };
  cyclesListeners.add(listener);
  const onAbort = () => { stopped = true; bridge.blenderStop(); }; signal?.addEventListener('abort', onAbort);
  try {
    const res = await bridge.blenderRun(BLENDER_SCRIPT, files, { timeout: 24 * 3600 * 1000 });
    if (stopped) return { frames: framesFrom(res.files || {}), stopped: true };
    if (!res.ok) throw new Error(`Blender stopped: ${res.error}`);
    return { frames: framesFrom(res.files), version: res.version };
  } finally { cyclesListeners.delete(listener); signal?.removeEventListener('abort', onAbort); }
}
const cyclesListeners = new Set();
if (bridge.native) bridge.onBlenderProgress?.((m) => cyclesListeners.forEach((f) => f(m)));
function framesFrom(files) {
  return Object.entries(files).map(([p, d]) => { const m = /frames\/frame_(\d+)\.png$/.exec(p); return m ? { frame: +m[1] - 1, png: d instanceof Uint8Array ? d : new Uint8Array(d) } : null; }).filter(Boolean).sort((a, b) => a.frame - b.frame);
}
export async function pngToCanvas(png, canvas) {
  const bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }));
  canvas ||= document.createElement('canvas'); if (canvas.width !== bmp.width || canvas.height !== bmp.height) { canvas.width = bmp.width; canvas.height = bmp.height; }
  const c = canvas.getContext('2d', { willReadFrequently: true }); c.clearRect(0, 0, canvas.width, canvas.height); c.drawImage(bmp, 0, 0); bmp.close?.(); return canvas;
}

// ---------- the frame loop (videos, and the game-engine renders of gameout.js) ----------
// Renders frames start..end of the timeline with any engine and hands each one to onFrame(canvas, i, res)
// in order (i from 0); res.hdrPixels is the linear picture when keepHDR is set (not with Cycles).
export async function renderFrames({ engine, width: w, height: h, start, end, fps, transparent = false, camera = 'current', signal, onStatus, onFrame, blur = null, keepHDR = false }) {
  const count = end - start + 1; const stats = { engine, rebuilds: 0 }; let cancelled = false, done = 0;
  const time0 = S.time;
  if (engine === 'cycles') {
    if (keepHDR) throw new Error('Cycles renders come back as PNG pictures: choose PNG, or another engine for EXR.');
    const frames = []; for (let f = start; f <= end; f++) frames.push(f);
    const res = await cyclesFrames({ frames, width: w, height: h, transparent, signal, onProgress: (p) => onStatus?.({ ...p, phase: p.phase || (p.total ? `Cycles: frame ${p.done} of ${p.total}` : undefined) }) });
    if (res.stopped) cancelled = true;
    const cv = document.createElement('canvas');
    for (let i = 0; i < res.frames.length; i++) { await pngToCanvas(res.frames[i].png, cv); await onFrame(cv, i, { samples: renderSettings().samples, denoiser: 'Cycles' }); done++; }
    stats.blender = res.version; stats.count = res.frames.length;
    if (!res.frames.length) throw new Error(cancelled ? 'Stopped before the first frame was done.' : 'Blender rendered no frames.');
    return { cancelled, done, stats };
  }
  vp.beginRender(); let fr = null;
  try {
    fr = new FrameRenderer(vp, { width: w, height: h, engine, transparent, camera, keepHDR });
    stats.engine = fr.engine;
    const nb = blur && fr.engine !== 'path' && fr.engine !== 'luxcore' ? Math.max(2, Math.min(32, blur.samples | 0)) : 0;
    let cam = null;
    for (let f = start; f <= end; f++) {
      if (signal?.aborted) { cancelled = true; break; }
      let res;
      if (nb) {
        const times = []; for (let k = 0; k < nb; k++) times.push(Math.max(0, (f + blur.shutter * ((k + 0.5) / nb - 0.5)) / fps));
        res = await fr.renderBlurred(times, async (t) => { await vp.prepareFrame(t, cam, { signal }); cam = fr.camera(); });
      } else {
        await vp.prepareFrame(f / fps, cam, { signal }); if (signal?.aborted) { cancelled = true; break; } cam = fr.camera();
        res = await fr.render({ signal, onProgress: (pr) => onStatus?.({ phase: `Frame ${f - start + 1} of ${count}: ${pr.phase || `${Math.floor(pr.samples)} / ${pr.total} samples`}` }) });
        if (res.cancelled) { cancelled = true; break; }
      }
      await onFrame(res.canvas, f - start, res); done++;
      onStatus?.({ phase: `Frame ${f - start + 1} of ${count}`, done: f - start + 1, total: count });
      await new Promise((r) => setTimeout(r, 0));
    }
    stats.rebuilds = fr.rebuilds;
  } finally { setTime(time0); fr?.dispose(); vp.endRender(); }
  return { cancelled, done, stats };
}

// ---------- the job ----------
// dest: a file path (video, GIF, flipbook) or a folder (PNG sequence); null asks (desktop) or downloads (browser)
export async function renderAnimation({ dest = null, signal, onFrame, onStatus } = {}) {
  const v = videoSettings(); const fmt = FORMATS[v.format] ? v.format : 'mp4'; const F = FORMATS[fmt];
  const rs = P.doc.render; const engine = rs.engine || 'path';
  const { fps, start, end, count } = frameRange(); const { w, h } = outputSize(fmt);
  const base = safeFile(P.doc.name || 'diffuser');
  const transparent = !!rs.transparent && !!F.alpha;
  // where it goes
  let path = dest;
  if (!path) {
    if (!bridge.native) path = fmt === 'png' ? `${base}_frames` : `${base}${fmt === 'flipbook' ? '_flipbook' : ''}.${F.ext}`;
    else if (fmt === 'png') { const folder = await bridge.chooseFolder('Choose where to put the frames'); if (!folder) return null; path = `${folder}/${base}_frames`; }
    else { path = await bridge.saveDialog({ title: 'Save the render', defaultPath: `${base}${fmt === 'flipbook' ? '_flipbook' : ''}.${F.ext}`, filters: [{ name: F.label, extensions: [F.ext] }] }); if (!path) return null; if (!new RegExp(`\\.${F.ext}$`, 'i').test(path)) path += '.' + F.ext; }
  }
  if (fmt === 'png' && bridge.native) await bridge.mkdir(path);
  const t0 = performance.now();
  onStatus?.({ phase: 'Preparing…', done: 0, total: count });
  let writer;
  if (F.video) writer = await VideoWriter.create(fmt, w, h, fps, v.quality);
  else if (fmt === 'gif') writer = await GifWriter.create(w, h, fps, transparent);
  else if (fmt === 'flipbook') writer = FlipbookWriter.create(w, h, count);
  else writer = PngSeqWriter.create(path, base, start);
  const stats = { engine, fps, count, start, end, width: w, height: h, format: fmt, encoder: writer.label, rebuilds: 0 };
  let done = 0, cancelled = false, lastCanvas = null;
  const tick = (canvas, extra = {}) => { done++; lastCanvas = canvas; const el = (performance.now() - t0) / 1000; const per = el / done; onFrame?.(canvas, { done, total: count, elapsed: el, eta: per * (count - done), perFrame: per, ...extra }); };
  try {
    const r = await renderFrames({ engine, width: w, height: h, start, end, fps, transparent, camera: rs.camera, signal, onStatus,
      blur: v.motion_blur ? { shutter: v.shutter, samples: v.blur_samples } : null,
      onFrame: async (canvas, i, res) => { await writer.add(canvas, i); tick(canvas, { frame: start + i, samples: res.samples, denoiser: res.denoiser }); } });
    cancelled = r.cancelled; Object.assign(stats, r.stats);
    if (!done) { writer.abort(); return { cancelled: true, frames: 0 }; }
    onStatus?.({ phase: 'Finishing the file…', done, total: count });
    const bytes = await writer.finish();
    let size = 0, file = path;
    if (bytes) {
      if (fmt === 'flipbook' && !/_\d+x\d+\.png$/i.test(file)) file = file.replace(/\.png$/i, `_${writer.cols}x${writer.rows}.png`);
      await bridge.writeFile(file, bytes); size = bytes.length;
      stats.url = URL.createObjectURL(new Blob([bytes], { type: fmt === 'mp4' ? 'video/mp4' : fmt === 'webm' ? 'video/webm' : fmt === 'gif' ? 'image/gif' : 'image/png' }));
    } else size = writer.bytes;
    if (fmt === 'flipbook') stats.grid = [writer.cols, writer.rows];
    bus.emit('media-saved', { path: file, kind: F.video ? 'video' : fmt === 'png' ? 'sequence' : fmt, format: fmt, width: w, height: h, fps, frames: done, engine, bytes: size, canvas: lastCanvas });   // Kits › Media
    return { ...stats, path: file, frames: done, bytes: size, seconds: (performance.now() - t0) / 1000, cancelled, native: bridge.native };
  } catch (e) { writer?.abort?.(); throw e; }
}
export const formatLabel = (k) => FORMATS[k]?.label || k;
export const engineLabel = (k) => ENGINES[k]?.label || k;
bus.on('project-loaded', () => videoSettings());
