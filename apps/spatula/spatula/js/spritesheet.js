// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Spritesheets: animations rendered frame by frame into PNG sheets, for 2D games (Godot AnimatedSprite2D first).
// 3D: a render camera is created only here (the 3D view itself has none): orthographic or perspective, an elevation, a base
// angle, and 1 / 4 / 8 directions around the subject, all with the same framing. 2D: the subject seen straight on.
// Output per animation: <name>.png (rows = directions, columns = frames, or one strip), <name>.json (frame rectangles, times,
// pivot) and a Godot SpriteFrames .tres + a ready AnimatedSprite2D .tscn.
import * as THREE from '../vendor/three.module.js';
import { P, animByName } from './core/doc.js';
import { captureFrame, captureBounds, facesReady } from './viewport.js';
import { applyEffects } from './sheetfx.js';

/** direction names, in the order rows are written: the character facing the viewer first (S), then clockwise as seen from above */
export const DIRS = { 1: ['S'], 4: ['S', 'W', 'N', 'E'], 8: ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE'] };
const DIR_ANGLE = { S: 0, SW: 45, W: 90, NW: 135, N: 180, NE: 225, E: 270, SE: 315 };   // camera azimuth around the subject (0 = in front of it)
export const DEFAULT_CAM = { proj: 'ortho', pitch: 30, yaw: 0, fov: 30, zoom: 1, margin: 0.06 };
export const DEFAULT_SHEET = { frameW: 128, frameH: 128, pixel: 1, filter: 'bilinear', fps: 12, dirs: 1, layout: 'grid', columns: 0, padding: 0, pot: false, bg: null, perAnim: true, effects: [] };

/** the render camera's settings, kept in the project (created the first time a 3D spritesheet is opened) */
export function renderCam() { return (P.doc.renderCam ||= { ...DEFAULT_CAM }); }
/** the times of the frames of an animation at fps (a looping animation does not repeat its first frame at the end) */
export function frameTimes(a, fps) {
  const L = Math.max(1e-3, a?.length || 0), n = a && a.loop !== 'none' ? Math.max(1, Math.round(L * fps)) : Math.max(1, Math.floor(L * fps + 1e-6) + 1);
  return Array.from({ length: n }, (_, i) => Math.min(L, i / fps));
}
/** the subject's box over an animation (sampled), so one camera fits every frame and every direction */
export function subjectBox(dim, only, anims) {
  const box = new THREE.Box3();
  for (const a of anims.length ? anims : [null]) { const ts = a ? frameTimes(a, 8) : [0]; const b = captureBounds({ dim, only, anim: a || null, times: ts.filter((_, i) => i % Math.max(1, Math.floor(ts.length / 10)) === 0) }); if (!b.isEmpty()) box.union(b); }
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, dim === '2d' ? 0 : 0.9, 0), new THREE.Vector3(1, dim === '2d' ? 1 : 1.8, 1).multiplyScalar(dim === '2d' ? 200 : 1));
  return box;
}
/**
 * The camera for one direction. 3D: around the box's centre, at the elevation `pitch`, azimuth = yaw + the direction's angle;
 * the size fits the box seen from every direction (the same for all of them). 2D: straight on, fitting the box.
 */
export function makeCamera(dim, box, cam, dir, aspect) {
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  if (dim === '2d') {
    let hw = size.x / 2, hh = size.y / 2; if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect; const m = 1 + (cam.margin ?? 0.06), z = 1 / (cam.zoom || 1);
    const o = new THREE.OrthographicCamera(-hw * m * z, hw * m * z, hh * m * z, -hh * m * z, -10000, 10000); o.position.set(c.x, c.y, 1000); o.updateMatrixWorld(); return { camera: o, target: c };
  }
  const pitch = THREE.MathUtils.degToRad(cam.pitch), R = size.length() / 2 || 1;
  const dirAt = (deg) => { const az = THREE.MathUtils.degToRad(deg); return new THREE.Vector3(Math.sin(az) * Math.cos(pitch), Math.sin(pitch), Math.cos(az) * Math.cos(pitch)); };
  // the half-size the box needs in front of any direction (the corners projected on the camera's right / up axes)
  const corners = []; for (let i = 0; i < 8; i++) corners.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(c));
  let need = 0; for (const d of Object.values(DIR_ANGLE)) { const f = dirAt(cam.yaw + d), right = new THREE.Vector3(0, 1, 0).cross(f).normalize(), up = f.clone().cross(right).normalize();
    for (const p of corners) need = Math.max(need, Math.abs(p.dot(up)), Math.abs(p.dot(right)) / aspect); }
  need *= (1 + (cam.margin ?? 0.06)) / (cam.zoom || 1);
  const f = dirAt(cam.yaw + (DIR_ANGLE[dir] || 0)); let camera;
  if (cam.proj === 'persp') { const fov = cam.fov || 30, dist = need / Math.tan(THREE.MathUtils.degToRad(fov / 2)) + R; camera = new THREE.PerspectiveCamera(fov, aspect, Math.max(0.01, dist - R * 3), dist + R * 3); camera.position.copy(c).addScaledVector(f, dist); }
  else { camera = new THREE.OrthographicCamera(-need * aspect, need * aspect, need, -need, 0.01, R * 8 + 10); camera.position.copy(c).addScaledVector(f, R * 4 + 2); }
  camera.up.set(0, 1, 0); camera.lookAt(c); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); return { camera, target: c };
}
/** one frame as RGBA at the final frame size: rendered small and enlarged without smoothing for pixel art (nearest), or rendered big and reduced smoothly (bilinear) */
export function renderFrame(dim, camera, target, s, anim, t, only) {
  const W = s.frameW, H = s.frameH, px = Math.max(1, s.pixel | 0);
  if (s.filter === 'nearest') {
    const w = Math.max(1, Math.round(W / px)), h = Math.max(1, Math.round(H / px)), rgba = applyEffects(captureFrame({ dim, camera, w, h, anim, t, only, msaa: false, target, bg: s.bg }), w, h, s.effects);
    if (px === 1) return rgba; return scaleRGBA(rgba, w, h, W, H, false);
  }
  const ss = W * 2 <= 4096 && H * 2 <= 4096 ? 2 : 1, rgba = captureFrame({ dim, camera, w: W * ss, h: H * ss, anim, t, only, msaa: true, target, bg: s.bg });
  return applyEffects(ss === 1 ? rgba : scaleRGBA(rgba, W * ss, H * ss, W, H, true), W, H, s.effects);
}
function scaleRGBA(rgba, w, h, W, H, smooth) {
  const a = document.createElement('canvas'); a.width = w; a.height = h; a.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
  const b = document.createElement('canvas'); b.width = W; b.height = H; const x = b.getContext('2d', { willReadFrequently: true }); x.imageSmoothingEnabled = smooth; x.imageSmoothingQuality = 'high'; x.drawImage(a, 0, 0, W, H);
  return x.getImageData(0, 0, W, H).data;
}
const pot = (n) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));
/** where each frame goes: rows = directions (grid), or every frame in one row (strip); columns = 0 means one row per direction */
export function layoutSheet(nFrames, nDirs, s) {
  const per = nFrames, total = per * nDirs, cols = s.layout === 'strip' ? total : s.columns > 0 ? Math.min(s.columns, total) : per;
  const rows = s.layout === 'strip' ? 1 : s.columns > 0 ? Math.ceil(total / cols) : nDirs, pad = s.padding | 0;
  let W = cols * s.frameW + (cols + 1) * pad, H = rows * s.frameH + (rows + 1) * pad; if (s.pot) { W = pot(W); H = pot(H); }
  const at = (d, i) => { const k = s.columns > 0 || s.layout === 'strip' ? d * per + i : null; const col = k === null ? i : k % cols, row = k === null ? d : Math.floor(k / cols); return [pad + col * (s.frameW + pad), pad + row * (s.frameH + pad)]; };
  return { W, H, cols, rows, at };
}
/**
 * Make the sheets. opt = { dim, only (object id or null), anims: [names], sheet: settings, cam: camera settings, onProgress, signal }.
 * Returns [{ anim, png (Uint8Array), json (object), w, h, dirs }].
 */
export async function makeSheets(opt) {
  const s = { ...DEFAULT_SHEET, ...opt.sheet }, dim = opt.dim, cam = { ...DEFAULT_CAM, ...(opt.cam || {}) }, dirs = dim === '3d' ? DIRS[s.dirs] || DIRS[1] : ['S'];
  const anims = opt.anims.map(a => typeof a === 'object' ? a : animByName(a)).filter(Boolean); if (!anims.length) throw new Error('choose at least one animation');
  await facesReady();   // face-plane pictures must be loaded before any frame is drawn
  let box = subjectBox(dim, opt.only, anims); const aspect = s.frameW / s.frameH, out = []; let done = opt.doneBefore || 0;
  // a shared framing (spritesheet kits): the reference box's size, moved onto this subject (3D: its ground centre; 2D: its centre)
  if (opt.frameBox) { const ref = opt.frameBox, rc = ref.getCenter(new THREE.Vector3()), oc = box.getCenter(new THREE.Vector3());
    const shift = dim === '3d' ? new THREE.Vector3(oc.x - rc.x, box.min.y - ref.min.y, oc.z - rc.z) : oc.clone().sub(rc); box = ref.clone().translate(shift); }
  const totalFrames = opt.total || anims.reduce((n, a) => n + frameTimes(a, s.fps).length, 0) * dirs.length;
  const cams = dirs.map(d => makeCamera(dim, box, cam, d, aspect));
  const pivot = pivotOf(dim, box, cams[0], s);
  for (const a of anims) {
    const times = frameTimes(a, s.fps), L = layoutSheet(times.length, dirs.length, s);
    const canvas = document.createElement('canvas'); canvas.width = L.W; canvas.height = L.H; const ctx = canvas.getContext('2d');
    if (s.bg) { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, L.W, L.H); }
    const frames = [];
    for (let d = 0; d < dirs.length; d++) for (let i = 0; i < times.length; i++) {
      if (opt.signal?.aborted) throw new Error('cancelled');
      const rgba = renderFrame(dim, cams[d].camera, cams[d].target, s, a, times[i], opt.only); const [x, y] = L.at(d, i);
      ctx.putImageData(new ImageData(rgba, s.frameW, s.frameH), x, y);
      frames.push({ direction: dirs[d], index: i, time: +times[i].toFixed(5), x, y, w: s.frameW, h: s.frameH, duration: +(1 / s.fps).toFixed(5) });
      done++; opt.onProgress?.(done, totalFrames, a.name, dirs[d]);
      if (done % 4 === 0) await new Promise(r => setTimeout(r, 0));
    }
    const png = new Uint8Array(await (await new Promise(r => canvas.toBlob(r, 'image/png'))).arrayBuffer());
    out.push({ anim: a.name, png, w: L.W, h: L.H, dirs, json: { format: 'spatula-spritesheet', version: 1, app: 'Spatula', animation: a.name, loop: a.loop, fps: s.fps,
      frameSize: [s.frameW, s.frameH], size: [L.W, L.H], filter: s.filter, pixelSize: s.pixel, effects: (s.effects || []).filter(e => e.on), directions: dirs, framesPerDirection: times.length, pivot,
      camera: dim === '3d' ? { projection: cam.proj, elevation: cam.pitch, baseAngle: cam.yaw, fov: cam.proj === 'persp' ? cam.fov : null, zoom: cam.zoom } : null, frames } });
  }
  return out;
}
/** where the subject's ground point (3D: the bottom centre of its box; 2D: the box centre) lands in a frame, in pixels */
function pivotOf(dim, box, c, s) {
  const p = dim === '3d' ? new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2) : box.getCenter(new THREE.Vector3());
  const v = p.project(c.camera); return [Math.round((v.x + 1) / 2 * s.frameW), Math.round((1 - v.y) / 2 * s.frameH)];
}
/** Godot SpriteFrames (.tres) for a set of sheets: one animation per sheet and direction, named <anim>_<dir> (just <anim> for one direction) */
export function godotSpriteFrames(sheets, pngName) {
  const ext = [], sub = [], anims = []; let n = 0;
  sheets.forEach((sh, si) => { const id = `${si + 1}_sheet`; ext.push(`[ext_resource type="Texture2D" path=${JSON.stringify(pngName(sh))} id="${id}"]`);
    for (const d of sh.dirs) { const frames = sh.json.frames.filter(f => f.direction === d).map(f => { const sid = `AtlasTexture_${++n}`; sub.push(`[sub_resource type="AtlasTexture" id="${sid}"]\natlas = ExtResource("${id}")\nregion = Rect2(${f.x}, ${f.y}, ${f.w}, ${f.h})\n`); return sid; });
      anims.push(`{\n"frames": [${frames.map(f => `{\n"duration": 1.0,\n"texture": SubResource("${f}")\n}`).join(', ')}],\n"loop": ${sh.json.loop !== 'none'},\n"name": &${JSON.stringify(sh.dirs.length > 1 ? `${sh.anim}_${d}` : sh.anim)},\n"speed": ${sh.json.fps}.0\n}`); } });
  return `[gd_resource type="SpriteFrames" load_steps=${ext.length + sub.length + 1} format=3]\n\n${ext.join('\n')}\n\n${sub.join('\n')}\n[resource]\nanimations = [${anims.join(', ')}]\n`;
}
/** a ready AnimatedSprite2D scene using the SpriteFrames (nearest filtering for pixel art, the pivot at the node's origin) */
export function godotSpriteScene(name, framesPath, first, sheet) {
  const [px, py] = sheet.json.pivot, [fw, fh] = sheet.json.frameSize;
  return `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="SpriteFrames" path=${JSON.stringify(framesPath)} id="1_frames"]\n\n[node name=${JSON.stringify(name)} type="AnimatedSprite2D"]\n${sheet.json.filter === 'nearest' ? 'texture_filter = 1\n' : ''}sprite_frames = ExtResource("1_frames")\nanimation = &${JSON.stringify(first)}\nautoplay = ${JSON.stringify(first)}\noffset = Vector2(${fw / 2 - px}, ${fh / 2 - py})\n`;
}
