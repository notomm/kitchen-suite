// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Pose tracking from video, fully on this computer: the MediaPipe Tasks runtime (WebAssembly, bundled in vendor/mediapipe)
// runs the Pose Landmarker model the user installed (SpatulaData\models). No network, no API: the model file is read
// from disk and handed to the runtime as bytes; each video frame is analysed in this window.
import { NATIVE } from './ui.js';
import { MOCAP } from './mocap.js';

let landmarker = null, loading = null, lastTs = 0;
const WASM = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
/** load (once) the runtime and the installed model */
export async function loadLandmarker() {
  if (landmarker) return landmarker; if (loading) return loading;
  loading = (async () => {
    if (!MOCAP.installed) throw new Error('the local motion-capture model is not installed (Preferences ▸ Motion capture)');
    const { FilesetResolver, PoseLandmarker } = await import('../vendor/mediapipe/vision_bundle.mjs');
    let bytes; if (NATIVE) bytes = await NATIVE.readFile(MOCAP.status.path); else bytes = new Uint8Array(await (await fetch(MOCAP.status.url)).arrayBuffer());   // browser: development only
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    landmarker = await PoseLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: bytes, delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    return landmarker;
  })(); try { return await loading; } finally { loading = null; }
}
export const unloadLandmarker = () => { try { landmarker?.close(); } catch { } landmarker = null; };
const seek = (video, t) => new Promise((res) => { if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) return res(); const f = () => { video.removeEventListener('seeked', f); res(); }; video.addEventListener('seeked', f); video.currentTime = t; });
/**
 * Analyse the video from `from` to `to` seconds at `fps`. Returns one entry per frame:
 * { t (seconds from `from`), world: [[x,y,z,visibility] × 33] in metres around the hips (MediaPipe: Y down), image: [[x,y,visibility] × 33] (0–1) } or null when nobody was found.
 */
export async function trackVideo(video, { from = 0, to = video.duration, fps = 30, onFrame = () => { }, signal, prep = null } = {}) {
  if (!isFinite(video.duration) || !(to > from)) throw new Error('the video is not ready yet (its length is unknown): wait a moment and track again'); to = Math.min(to, video.duration);
  const lm = await loadLandmarker(); video.pause(); const n = Math.max(1, Math.round((to - from) * fps)), out = []; const frame = prepFrame(video, prep);
  for (let i = 0; i <= n; i++) {
    if (signal?.aborted) throw new Error('cancelled');
    const t = from + (to - from) * i / n; await seek(video, Math.min(video.duration - 1e-3, t));
    lastTs += Math.max(1, Math.round(1000 / fps)); const r = lm.detectForVideo(frame.draw(), lastTs);
    const w = r.worldLandmarks?.[0], im = r.landmarks?.[0];
    const f = w && im ? { t: +(t - from).toFixed(5), world: w.map(p => [p.x, p.y, p.z, p.visibility ?? 1]), image: im.map(p => [...frame.back(p.x, p.y), p.visibility ?? 1]) } : null;
    out.push(f); onFrame(i, n, f);
  }
  return out;
}
/**
 * Quick prep before tracking, nothing is re-encoded: prep = { mirror, flip, crop: {x, y, w, h} (0–1, in the mirrored/flipped picture) }.
 * draw() returns what the model looks at (the video itself when there is nothing to do); back() turns the model's 0–1 points
 * into 0–1 points of the whole (mirrored/flipped) picture, as shown on screen.
 */
export function prepFrame(video, prep) {
  const c0 = prep?.crop, crop = c0 && c0.w > 0.02 && c0.h > 0.02 ? c0 : null;
  if (!prep || (!prep.mirror && !prep.flip && !crop)) return { draw: () => video, back: (x, y) => [x, y] };
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { willReadFrequently: true }), k = crop || { x: 0, y: 0, w: 1, h: 1 };
  return {
    draw() { const vw = video.videoWidth, vh = video.videoHeight; cv.width = Math.max(2, Math.round(vw * k.w)); cv.height = Math.max(2, Math.round(vh * k.h));
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.translate(-k.x * vw, -k.y * vh); ctx.translate(prep.mirror ? vw : 0, prep.flip ? vh : 0); ctx.scale(prep.mirror ? -1 : 1, prep.flip ? -1 : 1); ctx.drawImage(video, 0, 0, vw, vh); return cv; },
    back: (x, y) => [k.x + x * k.w, k.y + y * k.h] };
}
// the skeleton lines MediaPipe's 33 points make (for drawing over the video)
export const LINKS = [[11, 12], [11, 13], [13, 15], [15, 19], [12, 14], [14, 16], [16, 20], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [27, 31], [27, 29], [24, 26], [26, 28], [28, 32], [28, 30], [0, 7], [0, 8], [9, 10]];
