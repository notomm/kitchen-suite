// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Renders for game engines (0.12, Render › Game engine): cutscenes, backgrounds, flipbook textures and
// 360° environment panoramas, written in the formats Godot 4 and Unreal Engine 5 play, with the files
// that put them to use there (a Godot scene and resources, or an Unreal import script).
// Frames come from the same engines and frame loop as videos (video.js renderFrames).
import * as THREE from 'three';
import { P } from './doc.js';
import { S, bus, APP } from './state.js';
import { bridge } from './bridge.js';
import { FrameRenderer } from './render.js';
import { viewportApi as vp } from './viewport.js';
import { setTime } from './player.js';
import { renderFrames, frameRange, VideoWriter, FlipbookWriter, VQUALITY } from './video.js';
import { OutDir, safeFile, rgbaPNG, writeEXR } from './export/common.js';
import { HDRI_YAW_GODOT } from './export/godot.js';
import { rgbeFile } from './luxcore.js';

export const GAME_ENGINES = {
  godot: { label: 'Godot 4', short: 'Godot' },
  unreal: { label: 'Unreal Engine 5', short: 'Unreal' },
};
export const GAME_USES = {
  cutscene: { label: 'Cutscene', icon: 'clapperboard', tip: 'A video that plays full screen (intros, story scenes), or over the game when it has a see-through background.' },
  background: { label: 'Background', icon: 'image', tip: 'A picture or a looping video behind menus, title screens and 2D levels.' },
  flipbook: { label: 'Flipbook texture', icon: 'grid-3x3', tip: 'Every frame in one texture grid, for particles and animated sprites: explosions, smoke puffs, magic, fire.' },
  environment: { label: 'Environment (360°)', icon: 'globe', tip: 'A 360° HDR panorama of the scene around the camera, for a sky that lights the level and shows in reflections.' },
};
// formats: video (one file), seq (one picture per frame), still; alpha: keeps a see-through background
export const GAME_FORMATS = {
  ogv: { label: 'Ogg Theora video (.ogv)', ext: 'ogv', video: true, ff: true, tip: 'The video format Godot plays (VideoStreamPlayer). Decoded on the CPU: Godot recommends 1080p at most on desktop, 720p on phones. No see-through background.' },
  mp4: { label: 'MP4 video (H.264)', ext: 'mp4', video: true, tip: 'What Unreal recommends for the best compatibility (Electra / Windows Media players, File Media Source). No see-through background.' },
  hap: { label: 'HAP video (.mov)', ext: 'mov', video: true, ff: true, alpha: true, tip: 'Decoded on the GPU by Unreal\'s HAP Media plugin (Windows): light on the CPU, up to 4K; HAP Alpha keeps a see-through background. Big files.' },
  png: { label: 'PNG sequence', ext: 'png', seq: true, alpha: true, tip: 'One lossless picture per frame, see-through background kept. Godot: an AnimatedSprite2D (best for short overlays); Unreal: an Img Media Source.' },
  exr: { label: 'EXR sequence (HDR)', ext: 'exr', seq: true, alpha: true, hdr: true, tip: 'Linear half-float pictures (ZIP compressed) with HDR light and alpha, for Unreal\'s Img Media (the format it was made for).' },
};
const STILL_FORMATS = {
  png: { label: 'PNG picture', ext: 'png', alpha: true, tip: 'Lossless, 8 bits, see-through background kept.' },
  exr: { label: 'EXR picture (HDR)', ext: 'exr', alpha: true, hdr: true, tip: 'Linear half-float with the full brightness range, for lighting and post effects.' },
};
const USE_FORMATS = {
  godot: { cutscene: ['ogv', 'png'], loop: ['ogv', 'png'] },
  unreal: { cutscene: ['mp4', 'hap', 'png', 'exr'], loop: ['mp4', 'hap', 'png', 'exr'] },
};
export const GAME_SIZES = {
  video: [[3840, 2160, '4K'], [2560, 1440, '1440p'], [1920, 1080, '1080p'], [1280, 720, '720p'], [1080, 1920, 'Vertical 1080×1920'], [720, 1280, 'Vertical 720×1280']],
  cell: [64, 128, 256, 512],
  pano: [[1024, 'Small, 1024×512'], [2048, 'Medium, 2048×1024'], [4096, 'Large, 4096×2048'], [8192, 'Huge, 8192×4096']],
};
const DEFAULTS = { engine: 'godot', use: 'cutscene', width: 1920, height: 1080, quality: 'high', transparent: false, format: '', still: true, still_format: 'png', cell: 256, flip_alpha: true, pano: 2048 };
export function gameSettings() { const r = P.doc.render; r.game = { ...DEFAULTS, ...(r.game || {}) }; return r.game; }

// what a render with these settings makes, and what the engine can't do with it
export function gamePlan(g = gameSettings()) {
  const eng = GAME_ENGINES[g.engine] ? g.engine : 'godot', use = GAME_USES[g.use] ? g.use : 'cutscene';
  const notes = []; const rs = P.doc.render; const engineR = rs.engine || 'path';
  const plan = { engine: eng, use, notes, kind: '', fmt: '', F: null, formats: [], w: 0, h: 0, frames: 0, transparent: false, hdr: false, renderer: engineR };
  const fr = frameRange();
  if (use === 'flipbook') {
    const cell = Math.max(16, Math.min(2048, g.cell | 0 || 256)); const n = fr.count; const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
    Object.assign(plan, { kind: 'flipbook', fmt: 'png', w: cell, h: cell, frames: n, cols, rows, transparent: g.flip_alpha !== false, range: fr });
    if (cols * cell > 8192 || rows * cell > 8192) notes.push(['skip', `${n} frames of ${cell}×${cell} make a ${cols * cell}×${rows * cell} sheet: engines load 8192 at most. Lower the cell size or the frames (Animation › Frames).`]);
    else if (cols * cell > 4096 || rows * cell > 4096) notes.push(['convert', `The sheet is ${cols * cell}×${rows * cell}: phones and the web often stop at 4096.`]);
    if ((cell & (cell - 1)) !== 0) notes.push(['convert', 'Cells that are not a power of two (64, 128, 256…) blur into each other in the smaller mipmaps.']);
    if (!plan.transparent) notes.push(['convert', 'Without a see-through background the particles show as squares: turn Transparent on for most effects.']);
    return plan;
  }
  if (use === 'environment') {
    const W = Math.max(512, Math.min(8192, (g.pano | 0) || 2048));
    Object.assign(plan, { kind: 'panorama', fmt: eng === 'godot' ? 'exr' : 'hdr', w: W, h: W / 2, frames: 1, hdr: true });
    if (engineR === 'cycles') notes.push(['convert', 'Cycles makes PNG pictures, not HDR: the panorama is rendered with Diffuser\'s path tracer instead.']);
    if (rs.camera !== 'view' && !vp.currentCameraNode()) notes.push(['convert', 'There is no Camera3D: the panorama is taken from the viewport\'s position.']);
    notes.push(['info', eng === 'godot' ? 'Godot: a PanoramaSkyMaterial in an Environment (.tres), lighting and reflections from the sky. The sky is infinitely far: nearby objects in it don\'t move with the player.' : 'Unreal: the .hdr imports as a cube texture; the script puts it in a Sky Light (light and reflections). The sky is infinitely far: nearby objects in it don\'t move with the player.']);
    return plan;
  }
  // cutscene, or background (still picture, or looping video)
  const still = use === 'background' && g.still !== false;
  let w = Math.max(16, g.width | 0 || 1920), h = Math.max(16, g.height | 0 || 1080);
  if (still) {
    const fmt = STILL_FORMATS[g.still_format] ? g.still_format : 'png'; const F = STILL_FORMATS[fmt];
    Object.assign(plan, { kind: 'still', fmt, F, formats: Object.keys(STILL_FORMATS), w, h, frames: 1, transparent: !!g.transparent, hdr: !!F.hdr });
    if (F.hdr && engineR === 'cycles') notes.push(['skip', 'Cycles makes PNG pictures, not HDR: choose PNG, or another engine for EXR.']);
    if (F.hdr && eng === 'godot') notes.push(['info', 'Godot shows an EXR in a TextureRect clipped to the screen\'s range: EXR is for HDR use (lighting, post effects).']);
    return plan;
  }
  const formats = USE_FORMATS[eng][use === 'background' ? 'loop' : 'cutscene'];
  let fmt = formats.includes(g.format) ? g.format : formats[0];
  let F = GAME_FORMATS[fmt];
  if (g.transparent && !F.alpha) {
    const alt = formats.find((k) => GAME_FORMATS[k].alpha && (!GAME_FORMATS[k].hdr || engineR !== 'cycles'));
    notes.push(['convert', `${F.label} has no see-through background: ${GAME_FORMATS[alt].label} is used instead.${eng === 'godot' ? ' Godot can\'t play videos with transparency (Theora has no alpha).' : ''}`]);
    fmt = alt; F = GAME_FORMATS[fmt];
  }
  if (F.video) { w -= w % 2; h -= h % 2; }
  if (fmt === 'hap') { w -= w % 4; h -= h % 4; if (w > 3840 || h > 3840) notes.push(['convert', 'Unreal\'s HAP player is tested up to 4K (3840×2160).']); }
  if (fmt === 'ogv' && w * h > 1920 * 1080) notes.push(['convert', 'Godot decodes Theora on the CPU: its docs recommend 1080p at most (720p on phones). Bigger videos may stutter.']);
  if (fmt === 'ogv' && fr.fps > 30) notes.push(['info', 'Godot recommends 30 fps or less for Theora videos.']);
  if (F.hdr && engineR === 'cycles') notes.push(['skip', 'Cycles makes PNG pictures, not HDR: choose PNG, or another engine for EXR.']);
  if (fmt === 'png' && eng === 'godot' && fr.count * w * h * 4 > 1.5e9) notes.push(['convert', `An AnimatedSprite2D keeps every frame in video memory: ${fr.count} frames of ${w}×${h} need about ${(fr.count * w * h * 4 / 1e9).toFixed(1)} GB. Use it for short overlays; render opaque cutscenes as Ogg Theora.`]);
  if (fmt === 'mp4' || fmt === 'ogv') notes.push(['info', 'No sound: Diffuser renders pictures only. Add music and sound in the engine.']);
  Object.assign(plan, { kind: F.video ? 'video' : 'sequence', fmt, F, formats, w, h, frames: fr.count, range: fr, transparent: !!g.transparent && !!F.alpha, hdr: !!F.hdr, loop: use === 'background' });
  return plan;
}

// ---------- 360° panorama: six 90° views from the camera, resampled to an equirectangular picture ----------
// three.js's layout (the one Diffuser's HDRIs use): the centre column looks along +X, a quarter to the
// right along +Z, the top row straight up. Godot gets it with HDRI_YAW_GODOT, as the scene export does.
const FACES = [[[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]]];
export async function renderPanorama({ width = 2048, engine = P.doc.render.engine || 'path', signal, onStatus } = {}) {
  width = Math.max(64, Math.round(width / 2) * 2); const H = width / 2;
  const N = Math.min(4096, Math.ceil(width / 4 * 1.04 / 2) * 2 + 2);   // face size: a little over a quarter of the width
  const eng = engine === 'cycles' ? 'path' : engine;
  const time0 = S.time; vp.beginRender(); let fr = null; const faces = [];
  try {
    fr = new FrameRenderer(vp, { width: N, height: N, engine: eng, camera: 'view', plain: true, keepHDR: true });
    await vp.prepareFrame(time0, null, { signal });
    const camNode = P.doc.render.camera !== 'view' ? vp.currentCameraNode() : null;
    const pos = new THREE.Vector3(); (camNode ? vp.cameraObjectOf(camNode.id) : vp.camera()).getWorldPosition(pos);
    for (let i = 0; i < 6; i++) {
      if (signal?.aborted) return null;
      const [d, up] = FACES[i]; const c = new THREE.PerspectiveCamera(90, 1, 0.05, 4000);
      c.position.copy(pos); c.up.set(...up); c.lookAt(pos.x + d[0], pos.y + d[1], pos.z + d[2]); c.updateMatrixWorld(); c.updateProjectionMatrix();
      fr.fixedCam = c; await vp.prepareFrame(time0, c, { signal });
      const res = await fr.render({ signal, onProgress: (pr) => onStatus?.({ phase: `View ${i + 1} of 6: ${pr.phase || `${Math.floor(pr.samples)} / ${pr.total} samples`}`, done: i, total: 6 }) });
      if (res.cancelled) return null;
      const e = c.matrixWorld.elements;
      faces.push({ px: res.hdrPixels, R: [e[0], e[1], e[2]], U: [e[4], e[5], e[6]], F: [-e[8], -e[9], -e[10]] });
      onStatus?.({ phase: `View ${i + 1} of 6`, done: i + 1, total: 6 });
    }
  } finally { setTime(time0); fr?.dispose(); vp.endRender(); }
  onStatus?.({ phase: 'Joining the views…' }); await new Promise((r) => setTimeout(r, 0));
  const out = new Float32Array(width * H * 3);
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < width; x++) {
      const ph = ((x + 0.5) / width - 0.5) * 2 * Math.PI; const dx = Math.cos(ph) * cl, dy = sl, dz = Math.sin(ph) * cl;
      let best = faces[0], bf = -2;
      for (const f of faces) { const v = dx * f.F[0] + dy * f.F[1] + dz * f.F[2]; if (v > bf) { bf = v; best = f; } }
      const px = (dx * best.R[0] + dy * best.R[1] + dz * best.R[2]) / bf, py = (dx * best.U[0] + dy * best.U[1] + dz * best.U[2]) / bf;
      const sx = Math.max(0, Math.min(N - 1.001, (px + 1) / 2 * N - 0.5)), sy = Math.max(0, Math.min(N - 1.001, (1 - py) / 2 * N - 0.5));
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, p = best.px, o = (y * width + x) * 3;
      const i00 = (y0 * N + x0) * 4, i10 = i00 + 4, i01 = i00 + N * 4, i11 = i01 + 4;
      for (let c = 0; c < 3; c++) out[o + c] = (p[i00 + c] * (1 - fx) + p[i10 + c] * fx) * (1 - fy) + (p[i01 + c] * (1 - fx) + p[i11 + c] * fx) * fy;
    }
  }
  return { rgb: out, width, height: H, face: N, engine: fr?.engine || eng };
}
// a quick look at an HDR picture (exposure 1, simple tone curve, sRGB) for previews and thumbnails
export function hdrPreviewRGBA(rgb, w, h, ch = 3) {
  const o = new Uint8Array(w * h * 4); const tc = (v) => { v = v / (1 + v * 0.15); return Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); };
  for (let i = 0; i < w * h; i++) { o[i * 4] = tc(rgb[i * ch]); o[i * 4 + 1] = tc(rgb[i * ch + 1]); o[i * 4 + 2] = tc(rgb[i * ch + 2]); o[i * 4 + 3] = 255; }
  return o;
}

// ---------- output: a folder (desktop) or a .zip download (browser) ----------
// small files are collected and written at the end; frames go straight to disk as they come
class Out {
  constructor(root) { this.root = root; this.dir = new OutDir(root); this.streamed = 0; this.count = 0; }
  async put(name, bytes) { this.count++; if (bridge.native) { await bridge.writeFile(`${this.root}/${name}`, bytes); this.streamed += bytes.length; } else this.dir.add(name, bytes); }
  add(name, data) { this.count++; this.dir.add(name, data); }
  abs(name) { return `${this.root}/${name}`; }
  async flush() { await this.dir.flush(); return { bytes: this.streamed + this.dir.size(), files: this.count }; }
}
const rgbaOf = (canvas) => new Uint8Array(canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data.buffer);
const rgbOf = (px, n) => { const o = new Float32Array(n * 3); for (let i = 0; i < n; i++) { o[i * 3] = px[i * 4]; o[i * 3 + 1] = px[i * 4 + 1]; o[i * 3 + 2] = px[i * 4 + 2]; } return o; };

// ---------- the job ----------
// dest: the folder to write into (asked for when missing); returns a summary for the UI and MCP
export async function renderForEngine({ dest = null, signal, onStatus, onFrame } = {}) {
  const g = gameSettings(); const plan = gamePlan(g); const rs = P.doc.render;
  const block = plan.notes.find((n) => n[0] === 'skip'); if (block) throw new Error(block[1]);
  if (plan.F?.ff || false) {
    const info = await bridge.ffInfo();
    if (!info.ok) throw new Error(`${plan.F.label} needs FFmpeg, which comes with the desktop app: ${info.error}`);
    if (plan.fmt === 'ogv' && !info.theora) throw new Error('This FFmpeg has no Theora encoder.');
    if (plan.fmt === 'hap' && !info.hap) throw new Error('This FFmpeg has no HAP encoder.');
  }
  const name = safeFile(P.doc.name || 'diffuser').replace(/\s+/g, '_');
  const folderName = `${name}_${plan.use}_${plan.engine}`;
  let parent = dest;
  if (!parent && bridge.native) { parent = await bridge.chooseFolder(`Choose where to put the ${GAME_ENGINES[plan.engine].label} files`); if (!parent) return null; }
  const root = bridge.native ? `${parent}/${folderName}` : folderName;
  if (bridge.native) await bridge.mkdir(root);
  const out = new Out(root); const t0 = performance.now(); const report = plan.notes.filter((n) => n[0] !== 'info');
  // where the pictures go inside the folder: Godot projects keep them under res://diffuser_renders/
  const R = plan.engine === 'godot' ? 'diffuser_renders/' : '';
  if (bridge.native && R) await bridge.mkdir(`${root}/${R.slice(0, -1)}`);
  const info = { name, plan, files: [], frames: 0, fps: plan.range?.fps || frameRange().fps };
  let cancelled = false;
  const status = (s) => onStatus?.(s);
  status({ phase: 'Preparing…', done: 0, total: plan.frames || 1 });

  if (plan.kind === 'panorama') {
    const pano = await renderPanorama({ width: plan.w, signal, onStatus: status });
    if (!pano) return { cancelled: true, frames: 0 };
    const sky = `${R}${name}_sky.${plan.fmt}`;
    await out.put(sky, plan.fmt === 'exr' ? writeEXR(pano.width, pano.height, pano.rgb, { zip: true }) : rgbeFile(pano.width, pano.height, pano.rgb));
    const prev = await rgbaPNG(pano.width, pano.height, hdrPreviewRGBA(pano.rgb, pano.width, pano.height));
    await out.put(`${R}${name}_sky_preview.png`, prev);
    info.files.push(sky); info.sky = sky; info.frames = 1; info.renderer = pano.engine; info.previewPng = prev;
  } else if (plan.kind === 'still') {
    const f = Math.round(S.time * info.fps);
    let shot = null;
    const r = await renderFrames({ engine: plan.renderer, width: plan.w, height: plan.h, start: f, end: f, fps: info.fps, transparent: plan.transparent, camera: rs.camera, signal, onStatus: status, keepHDR: plan.hdr,
      onFrame: async (canvas, i, res) => { shot = { png: plan.hdr ? null : await rgbaPNG(canvas.width, canvas.height, rgbaOf(canvas)), hdr: res.hdrPixels, canvas }; onFrame?.(canvas, { done: 1, total: 1 }); } });
    if (!shot) return { cancelled: true, frames: 0 };
    const file = `${R}${name}_background.${plan.fmt}`;
    await out.put(file, plan.hdr ? writeEXR(plan.w, plan.h, plan.transparent ? shot.hdr : rgbOf(shot.hdr, plan.w * plan.h), { channels: plan.transparent ? 4 : 3, zip: true }) : shot.png);
    info.files.push(file); info.file = file; info.frames = 1; info.renderer = r.stats.engine;
  } else {
    // frames: a video file, a picture sequence or a flipbook sheet
    const fr = plan.range; const count = fr.count; let writer = null, ffJob = null; const seqDir = `${R}${name}_frames`;
    if (plan.kind === 'flipbook') writer = FlipbookWriter.create(plan.w, plan.h, count);
    else if (plan.fmt === 'mp4') writer = await VideoWriter.create('mp4', plan.w, plan.h, fr.fps, g.quality);
    else if (plan.F.ff) {
      if (!bridge.native) throw new Error(`${plan.F.label} needs the desktop app.`);
      ffJob = 'ff-' + Math.random().toString(36).slice(2);
      await bridge.ffStart(ffJob, { codec: plan.fmt === 'ogv' ? 'theora' : plan.transparent ? 'hap_alpha' : 'hap', width: plan.w, height: plan.h, fps: fr.fps, quality: g.quality, out: out.abs(`${R}${name}.${plan.F.ext}`) });
    } else if (bridge.native) await bridge.mkdir(`${root}/${seqDir}`);
    let done = 0;
    try {
      const r = await renderFrames({ engine: plan.renderer, width: plan.w, height: plan.h, start: fr.start, end: fr.end, fps: fr.fps, transparent: plan.transparent, camera: rs.camera, signal, onStatus: status, keepHDR: plan.hdr,
        blur: rs.video?.motion_blur ? { shutter: rs.video.shutter ?? 0.5, samples: rs.video.blur_samples ?? 8 } : null,
        onFrame: async (canvas, i, res) => {
          if (writer) await writer.add(canvas, i);
          else if (ffJob) await bridge.ffFrame(ffJob, rgbaOf(canvas));
          else {
            const n = `${seqDir}/${name}_${String(i).padStart(4, '0')}.${plan.fmt}`;
            await out.put(n, plan.fmt === 'exr' ? writeEXR(plan.w, plan.h, plan.transparent ? res.hdrPixels : rgbOf(res.hdrPixels, plan.w * plan.h), { channels: plan.transparent ? 4 : 3, zip: true }) : await rgbaPNG(canvas.width, canvas.height, rgbaOf(canvas)));
            if (i === 0) info.firstFrame = n;
          }
          done++; const el = (performance.now() - t0) / 1000; onFrame?.(canvas, { done, total: count, elapsed: el, eta: el / done * (count - done), perFrame: el / done });
        } });
      cancelled = r.cancelled; info.renderer = r.stats.engine;
    } catch (e) { writer?.abort?.(); if (ffJob) bridge.ffAbort(ffJob); throw e; }
    if (!done) { writer?.abort?.(); if (ffJob) bridge.ffAbort(ffJob); return { cancelled: true, frames: 0 }; }
    status({ phase: 'Finishing the files…', done, total: count });
    info.frames = done;
    if (plan.kind === 'flipbook') {
      const file = `${R}${name}_flipbook_${writer.cols}x${writer.rows}.png`; await out.put(file, await writer.finish());
      Object.assign(info, { file, cols: writer.cols, rows: writer.rows }); info.files.push(file);
    } else if (writer) { const file = `${R}${name}.mp4`; await out.put(file, await writer.finish()); info.file = file; info.encoder = writer.label; info.files.push(file); }
    else if (ffJob) { const res = await bridge.ffFinish(ffJob); out.streamed += res.bytes; out.count++; info.file = `${R}${name}.${plan.F.ext}`; info.files.push(info.file); info.encoder = plan.fmt === 'ogv' ? 'Theora (FFmpeg)' : plan.transparent ? 'HAP Alpha (FFmpeg)' : 'HAP Q (FFmpeg)'; }
    else { info.folder = seqDir; info.files.push(seqDir + '/'); }
    if (cancelled) report.push(['convert', `Stopped early: ${done} of ${count} frames are in the files.`]);
  }
  // the engine side
  status({ phase: `Writing the ${GAME_ENGINES[plan.engine].short} files…` });
  const main = plan.engine === 'godot' ? godotFiles(out, info, g) : unrealFiles(out, info, g);
  const sz = await out.flush();
  const res = { dir: root, main, engine: plan.engine, use: plan.use, kind: plan.kind, format: plan.fmt, width: plan.w, height: plan.h, frames: info.frames, fps: info.fps, transparent: plan.transparent,
    files: sz.files, bytes: sz.bytes, seconds: (performance.now() - t0) / 1000, cancelled, renderer: info.renderer, encoder: info.encoder, report, native: bridge.native, grid: info.cols ? [info.cols, info.rows] : undefined };
  bus.emit('game-rendered', res);
  return res;
}

// ---------- Godot 4: the pictures under res://diffuser_renders/, a scene that uses them, a project to open ----------
const num = (v) => { const r = +(+v).toFixed(6); return Number.isInteger(r) ? r + '.0' : String(r); };
const str = (s) => JSON.stringify(String(s));
function tscn(ext, sub, nodes) {
  const ids = new Map(); const extLines = ext.map(([type, path], i) => { ids.set(path, `${i + 1}_r`); return `[ext_resource type="${type}" path="res://${path}" id="${i + 1}_r"]`; });
  return [`[gd_scene load_steps=${ext.length + sub.length + 1} format=3]`, '', ...extLines, '', ...sub.map((s) => s + '\n'), ...nodes].join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}
const FULL_RECT = ['layout_mode = 3', 'anchors_preset = 15', 'anchor_right = 1.0', 'anchor_bottom = 1.0', 'grow_horizontal = 2', 'grow_vertical = 2'];
const FILL = ['layout_mode = 1', 'anchors_preset = 15', 'anchor_right = 1.0', 'anchor_bottom = 1.0', 'grow_horizontal = 2', 'grow_vertical = 2'];
function godotFiles(out, info, g) {
  const { plan, name } = info; const E = () => 'ExtResource("1_r")'; let scene = '', main = `${name}_${plan.use}.tscn`; const readme = [];
  const fps = info.fps;
  if (plan.kind === 'video') {
    // Ogg Theora in a VideoStreamPlayer that keeps the picture's shape on any window
    scene = tscn([['VideoStreamTheora', info.file]], [], [
      `[node name=${str(plan.use === 'cutscene' ? 'Cutscene' : 'Background')} type="Control"]`, ...FULL_RECT, '',
      '[node name="Backdrop" type="ColorRect" parent="."]', ...FILL, 'color = Color(0, 0, 0, 1)', '',
      '[node name="Fit" type="AspectRatioContainer" parent="."]', ...FILL, `ratio = ${num(plan.w / plan.h)}`, plan.use === 'background' ? 'stretch_mode = 3' : '', '',
      '[node name="Video" type="VideoStreamPlayer" parent="Fit"]', 'layout_mode = 2', `stream = ${E()}`, 'autoplay = true', 'expand = true', plan.loop ? 'loop = true' : '', '']);
    readme.push(`${main}: a full-screen ${plan.use} that plays ${info.file} (Ogg Theora, ${plan.w}×${plan.h}, ${fps} fps)${plan.loop ? ' in a loop (Godot 4.3+)' : ''}.`,
      plan.use === 'cutscene' ? 'The Video node sends "finished" when it ends: connect it to change scene.' : 'The picture covers the window (cropped at the sides if the shapes differ).');
  } else if (plan.kind === 'sequence') {
    // a PNG sequence: SpriteFrames played by an AnimatedSprite2D (see-through overlays)
    const frames = []; for (let i = 0; i < info.frames; i++) frames.push(`${info.folder}/${name}_${String(i).padStart(4, '0')}.png`);
    const res = [`[gd_resource type="SpriteFrames" load_steps=${frames.length + 1} format=3]`, '', ...frames.map((f, i) => `[ext_resource type="Texture2D" path="res://${f}" id="${i + 1}_f"]`), '', '[resource]',
      `animations = [{\n"frames": [${frames.map((f, i) => `{\n"duration": 1.0,\n"texture": ExtResource("${i + 1}_f")\n}`).join(', ')}],\n"loop": ${plan.use === 'background' ? 'true' : 'false'},\n"name": &"default",\n"speed": ${num(fps)}\n}]`, ''].join('\n');
    const sf = `${R_GODOT}${name}_frames.tres`; out.add(sf, res);
    scene = tscn([['SpriteFrames', sf]], [], [
      `[node name=${str(plan.use === 'cutscene' ? 'Cutscene' : 'Background')} type="Node2D"]`, '',
      '[node name="Frames" type="AnimatedSprite2D" parent="."]', `sprite_frames = ${E()}`, 'autoplay = "default"', 'centered = false', '']);
    readme.push(`${main}: an AnimatedSprite2D playing ${info.frames} frames at ${fps} fps from ${sf} (${plan.w}×${plan.h} PNG with a see-through background).`, 'Move or scale the Frames node to place it. Its "animation_finished" signal tells when it ends.');
  } else if (plan.kind === 'still') {
    scene = tscn([['Texture2D', info.file]], [], [
      '[node name="Background" type="Control"]', ...FULL_RECT, '',
      '[node name="Picture" type="TextureRect" parent="."]', ...FILL, `texture = ${E()}`, 'expand_mode = 1', 'stretch_mode = 6', '']);
    readme.push(`${main}: ${info.file} (${plan.w}×${plan.h}) filling the window, cropped at the edges when the shapes differ (TextureRect, Keep Aspect Covered).`);
  } else if (plan.kind === 'flipbook') {
    const tex = info.file, c = info.cols, r = info.rows, n = info.frames;
    out.add(`${R_GODOT}${name}_flipbook_particles.tres`, [`[gd_resource type="StandardMaterial3D" load_steps=2 format=3]`, '', `[ext_resource type="Texture2D" path="res://${tex}" id="1_r"]`, '', '[resource]',
      'transparency = 1', 'shading_mode = 0', 'vertex_color_use_as_albedo = true', 'albedo_texture = ExtResource("1_r")', 'billboard_mode = 3', 'billboard_keep_scale = true', `particles_anim_h_frames = ${c}`, `particles_anim_v_frames = ${r}`, 'particles_anim_loop = false', ''].join('\n'));
    out.add(`${R_GODOT}${name}_flipbook_2d.tres`, ['[gd_resource type="CanvasItemMaterial" format=3]', '', '[resource]', 'particles_animation = true', `particles_anim_h_frames = ${c}`, `particles_anim_v_frames = ${r}`, 'particles_anim_loop = false', ''].join('\n'));
    // a preview: the sheet on a camera-facing Sprite3D, frame by frame by an AnimationPlayer
    const times = [], vals = []; for (let i = 0; i < n; i++) { times.push(num(i / fps)); vals.push(String(i)); }
    const anim = `[sub_resource type="Animation" id="Animation_play"]\nresource_name = "play"\nlength = ${num(n / fps)}\nloop_mode = 1\nstep = ${num(1 / fps)}\ntracks/0/type = "value"\ntracks/0/imported = false\ntracks/0/enabled = true\ntracks/0/path = NodePath("Sprite3D:frame")\ntracks/0/interp = 0\ntracks/0/loop_wrap = true\ntracks/0/keys = {\n"times": PackedFloat32Array(${times.join(', ')}),\n"transitions": PackedFloat32Array(${times.map(() => '1.0').join(', ')}),\n"update": 1,\n"values": [${vals.join(', ')}]\n}`;
    const lib = '[sub_resource type="AnimationLibrary" id="AnimationLibrary_1"]\n_data = {\n"play": SubResource("Animation_play")\n}';
    const env = '[sub_resource type="Environment" id="Env_1"]\nbackground_mode = 1\nbackground_color = Color(0.12, 0.12, 0.14, 1)';
    scene = tscn([['Texture2D', tex]], [env, anim, lib], [
      '[node name="FlipbookPreview" type="Node3D"]', '',
      '[node name="Sprite3D" type="Sprite3D" parent="."]', 'billboard = 1', `pixel_size = ${num(2 / plan.w)}`, `texture = ${E()}`, `hframes = ${c}`, `vframes = ${r}`, '',
      '[node name="AnimationPlayer" type="AnimationPlayer" parent="."]', 'libraries = {\n"": SubResource("AnimationLibrary_1")\n}', 'autoplay = "play"', '',
      '[node name="Camera3D" type="Camera3D" parent="."]', 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 3)', '',
      '[node name="WorldEnvironment" type="WorldEnvironment" parent="."]', 'environment = SubResource("Env_1")', '']);
    readme.push(`${tex}: ${n} frames in a ${c}×${r} grid (${plan.w}×${plan.h} each, ${fps} fps).`,
      `GPUParticles3D: use ${name}_flipbook_particles.tres as the draw pass material (Billboard: Particle Billboard, ${c} H frames, ${r} V frames), and in its ParticleProcessMaterial set Animation › Speed to 1 so each particle plays the sheet once over its lifetime (${num(n / fps)} s at the rendered speed).`,
      `GPUParticles2D: use ${name}_flipbook_2d.tres as the node's material and the sheet as its texture; Animation › Speed 1 in the process material.`,
      `${main}: a preview that plays the sheet on a Sprite3D.`);
  } else if (plan.kind === 'panorama') {
    const envF = `${R_GODOT}${name}_environment.tres`;
    out.add(envF, ['[gd_resource type="Environment" load_steps=4 format=3]', '', `[ext_resource type="Texture2D" path="res://${info.sky}" id="1_r"]`, '',
      '[sub_resource type="PanoramaSkyMaterial" id="PanoramaSkyMaterial_1"]', 'panorama = ExtResource("1_r")', '',
      '[sub_resource type="Sky" id="Sky_1"]', 'sky_material = SubResource("PanoramaSkyMaterial_1")', '',
      '[resource]', 'background_mode = 2', 'sky = SubResource("Sky_1")', `sky_rotation = Vector3(0, ${num(HDRI_YAW_GODOT * Math.PI / 180)}, 0)`, 'ambient_light_source = 3', 'reflected_light_source = 2', `tonemap_mode = ${TONEMAP_GODOT[P.doc.world.tonemap] ?? 3}`, `tonemap_exposure = ${num(P.doc.world.exposure ?? 1)}`, ''].join('\n'));
    scene = tscn([['Environment', envF]], [], [
      '[node name="Sky" type="Node3D"]', '', '[node name="WorldEnvironment" type="WorldEnvironment" parent="."]', `environment = ${E()}`, '',
      '[node name="Camera3D" type="Camera3D" parent="."]', '']);
    readme.push(`${info.sky}: a ${plan.w}×${plan.h} HDR panorama (linear, half float) of the scene around the camera.`, `${envF}: an Environment with it as the sky (PanoramaSkyMaterial), ambient light and reflections from the sky. Use it in your WorldEnvironment or Camera3D.`, `${main}: a WorldEnvironment with it; look around with the Camera3D.`);
  }
  out.add(main, scene);
  out.add('project.godot', `; Made by Diffuser ${APP.short}\nconfig_version=5\n\n[application]\n\nconfig/name=${str(`${P.doc.name || name} (${GAME_USES[plan.use].label})`)}\nrun/main_scene="res://${main}"\nconfig/features=PackedStringArray("4.3", "Forward Plus")\n`);
  out.add('README - Diffuser render.txt', [`Godot 4 files made by Diffuser (${GAME_USES[plan.use].label}).`, '', 'Open this folder as a project (Godot 4.3 or newer: Project Manager › Import), or copy diffuser_renders/ and the .tscn into your own project.', '', ...readme, '', ...(info.plan.notes.length ? ['Notes:', ...info.plan.notes.map((n) => '- ' + n[1])] : [])].join('\n'));
  return main;
}
const R_GODOT = 'diffuser_renders/';
const TONEMAP_GODOT = { linear: 0, reinhard: 1, filmic: 2, aces: 3, agx: 4 };

// ---------- Unreal Engine 5: the media, a manifest, and a Python script that makes the assets ----------
const UNREAL_RENDER_SCRIPT = String.raw`# Diffuser render -> Unreal Engine 5 (5.1 or newer).
# In the Unreal Editor: Edit > Plugins: enable "Python Editor Script Plugin" (and "HAP Media" for
# .mov HAP videos), restart, then Tools > Execute Python Script... and pick this file.
# Everything goes into /Game/Diffuser/Renders/<name>; videos and picture sequences are copied to
# Content/Movies/Diffuser, where Unreal packages media for the finished game.
import unreal, os, json, shutil
HERE = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(HERE, 'diffuser_render.json'), encoding='utf-8'))
NAME = M['name']
DEST = '/Game/Diffuser/Renders/' + NAME
tools = unreal.AssetToolsHelpers.get_asset_tools()
EAL = unreal.EditorAssetLibrary
MEL = unreal.MaterialEditingLibrary
MP = unreal.MaterialProperty

def log(s):
    unreal.log('Diffuser: ' + s)

def factory(cls_name):
    f = getattr(unreal, cls_name, None)
    return f() if f else None

def new_asset(name, cls, fac=None):
    path = DEST + '/' + name
    if EAL.does_asset_exist(path):
        EAL.delete_asset(path)
    return tools.create_asset(name, DEST, cls, fac)

def import_files(files):
    tasks = []
    for f in files:
        t = unreal.AssetImportTask()
        t.filename = os.path.join(HERE, f); t.destination_path = DEST
        t.automated = True; t.save = True; t.replace_existing = True
        tasks.append(t)
    tools.import_asset_tasks(tasks)
    return [unreal.load_asset(t.imported_object_paths[0]) for t in tasks if t.imported_object_paths]

def material(name, texture, alpha, external=False, subuv=False, linear=False):
    m = new_asset(name, unreal.Material, factory('MaterialFactoryNew'))
    m.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_UNLIT)
    if alpha:
        m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_TRANSLUCENT)
    cls = unreal.MaterialExpressionParticleSubUV if subuv else unreal.MaterialExpressionTextureSample
    s = MEL.create_material_expression(m, cls, -400, 0)
    s.set_editor_property('texture', texture)
    if external:
        s.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_EXTERNAL)
    elif linear:   # HDR (EXR) textures import as linear colour
        s.set_editor_property('sampler_type', unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    MEL.connect_material_property(s, 'RGB', MP.MP_EMISSIVE_COLOR)
    if alpha:
        MEL.connect_material_property(s, 'A', MP.MP_OPACITY)
    MEL.recompile_material(m)
    EAL.save_loaded_asset(m)
    return m

kind = M['kind']
if kind in ('video', 'sequence'):
    movies = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()), 'Movies', 'Diffuser')
    os.makedirs(movies, exist_ok=True)
    if kind == 'video':
        dst = os.path.join(movies, os.path.basename(M['file']))
        shutil.copyfile(os.path.join(HERE, M['file']), dst)
        src = new_asset(NAME + '_Source', unreal.FileMediaSource, factory('FileMediaSourceFactoryNew'))
        src.set_file_path(dst)
    else:
        dst = os.path.join(movies, NAME)
        if os.path.isdir(dst):
            shutil.rmtree(dst)
        shutil.copytree(os.path.join(HERE, M['folder']), dst)
        src = new_asset(NAME + '_Source', unreal.ImgMediaSource, factory('ImgMediaSourceFactoryNew'))
        src.set_sequence_path(dst)
        try:
            fps = float(M['fps'])
            src.set_editor_property('frame_rate_override', unreal.FrameRate(int(round(fps * 1000)), 1000))
        except Exception as e:
            log('frame rate: %s' % e)
    player = new_asset(NAME + '_Player', unreal.MediaPlayer, factory('MediaPlayerFactoryNew'))
    player.set_editor_property('play_on_open', True)
    player.set_looping(bool(M.get('loop')))
    tex = new_asset(NAME + '_Texture', unreal.MediaTexture, factory('MediaTextureFactoryNew'))
    tex.set_media_player(player)
    material(NAME + '_Material', tex, bool(M.get('alpha')), external=True)
    for a in (src, player, tex):
        EAL.save_loaded_asset(a)
    log('%s: open %s_Source with %s_Player (Blueprint: Open Source), show it through %s_Material (on a plane or a UMG Image), or drop %s_Source in the level for a Media Plate.' % (NAME, NAME, NAME, NAME, NAME))
elif kind == 'still':
    tex = import_files([M['file']])[0]
    material(NAME + '_Material', tex, bool(M.get('alpha')), linear=M['file'].lower().endswith('.exr'))
    log('%s: the picture and an unlit material that shows it.' % NAME)
elif kind == 'flipbook':
    tex = import_files([M['file']])[0]
    material(NAME + '_Material', tex, True, subuv=True)
    log('%s: in your Niagara system set Sprite Renderer > Sub UV > Sub Image Size to (%d, %d) and add a "Sub UV Animation" module (%d frames).' % (NAME, M['cols'], M['rows'], M['frames']))
elif kind == 'panorama':
    cube = import_files([M['file']])[0]   # a long-lat .hdr becomes a cube texture
    sky = unreal.EditorLevelLibrary.spawn_actor_from_class(unreal.SkyLight, unreal.Vector(0, 0, 0))
    sky.set_actor_label('Diffuser Sky Light ' + NAME)
    c = sky.get_component_by_class(unreal.SkyLightComponent)
    c.set_editor_property('source_type', unreal.SkyLightSourceType.SLS_SPECIFIED_CUBEMAP)
    c.set_editor_property('cubemap', cube)
    log('%s: a Sky Light lit by the panorama. To also see it as the sky, use the HDRI Backdrop plugin with %s.' % (NAME, os.path.basename(M['file'])))
log('done: ' + DEST)
`;
function unrealFiles(out, info, g) {
  const { plan, name } = info;
  const man = { diffuser: APP.version, name, use: plan.use, kind: plan.kind, format: plan.fmt, width: plan.w, height: plan.h, fps: info.fps, frames: info.frames, alpha: plan.transparent, loop: !!plan.loop,
    file: info.file || info.sky || null, folder: info.folder || null, cols: info.cols, rows: info.rows };
  out.add('diffuser_render.json', JSON.stringify(man, null, 1));
  out.add('import_into_unreal.py', UNREAL_RENDER_SCRIPT);
  const what = { video: () => `${info.file}: ${GAME_FORMATS[plan.fmt].label}, ${plan.w}×${plan.h}, ${info.fps} fps${plan.transparent ? ', see-through' : ''}.`, sequence: () => `${info.folder}/: ${info.frames} ${plan.fmt.toUpperCase()} pictures, ${plan.w}×${plan.h}, ${info.fps} fps${plan.transparent ? ', with alpha' : ''} (an Img Media Source).`,
    still: () => `${info.file}: ${plan.w}×${plan.h}.`, flipbook: () => `${info.file}: ${info.frames} frames in a ${info.cols}×${info.rows} grid (${plan.w}×${plan.h} each). Niagara: Sub Image Size (${info.cols}, ${info.rows}).`, panorama: () => `${info.sky}: a ${plan.w}×${plan.h} HDR panorama (Radiance .hdr).` }[plan.kind]();
  out.add('README - Diffuser render.txt', [`Unreal Engine 5 files made by Diffuser (${GAME_USES[plan.use].label}).`, '', what, '',
    'In the Unreal Editor (5.1 or newer): Edit › Plugins, enable "Python Editor Script Plugin"' + (plan.fmt === 'hap' ? ' and "HAP Media"' : '') + ', restart, then Tools › Execute Python Script… › import_into_unreal.py.',
    `It makes the assets in /Game/Diffuser/Renders/${name}` + (plan.kind === 'video' || plan.kind === 'sequence' ? ' (Media Source, Media Player, Media Texture and an unlit material) and copies the media to Content/Movies/Diffuser so it is packaged with the game.' : plan.kind === 'panorama' ? ' and a Sky Light lit by the panorama.' : ' and an unlit material.'),
    'Without Python: drag the files into the Content Browser.', '', ...(plan.notes.length ? ['Notes:', ...plan.notes.map((n) => '- ' + n[1])] : [])].join('\n'));
  return 'import_into_unreal.py';
}
export const gameVQuality = VQUALITY;
bus.on('project-loaded', () => gameSettings());
