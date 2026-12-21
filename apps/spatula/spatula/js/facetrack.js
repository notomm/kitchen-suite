// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Face tracking from video, fully on this computer: MediaPipe Face Landmarker (the same bundled runtime as the pose model)
// with its 52 ARKit-style blendshape scores. The optional model is downloaded once, only if the user agrees (Preferences ▸
// Motion capture), into SpatulaData\models-face. No network, no API: the video frames are analysed in this window.
import { NATIVE } from './ui.js';
import { prepFrame } from './posetrack.js';

export const FACEM = { installed: false, status: null, downloading: false, progress: null };
const listeners = new Set(); export const onFaceModel = (f) => listeners.add(f);
const changed = () => listeners.forEach(f => { try { f(FACEM); } catch { } });
if (NATIVE?.onModelProgress) NATIVE.onModelProgress((p) => { if (p?.face) { FACEM.progress = p; changed(); } });
export async function refreshFace(deep = false) {
  if (!NATIVE?.faceModelStatus) { FACEM.status ||= { installed: false, browser: true }; FACEM.installed = !!FACEM.status.installed; changed(); return FACEM; }
  FACEM.status = await NATIVE.faceModelStatus(deep); FACEM.installed = !!FACEM.status.installed; changed(); return FACEM;
}
export function faceBlurb() { const m = FACEM.status?.model; return m ? `${m.name} · ${m.license} · about ${m.approxMB} MB` : 'MediaPipe Face Landmarker (52 blendshapes) · Apache 2.0 · about 3.7 MB'; }
async function check(r) {
  if (!r.ok) return r; FACEM.progress = { status: 'Checking that MediaPipe can run the face model…' }; changed();
  try { unloadFace(); await loadFace(); unloadFace(); return r; }
  catch (err) { const why = 'the face model was downloaded, but MediaPipe could not open it: ' + String(err?.message || err).split('\n')[0]; try { await NATIVE.faceModelRemove(); } catch { } await refreshFace(); return { ok: false, why }; }
  finally { FACEM.progress = null; changed(); }
}
export async function installFace() {
  if (!NATIVE?.faceModelInstall) return { ok: false, why: 'The face model can be installed in the desktop app only' };
  FACEM.downloading = true; FACEM.progress = { got: 0, total: 0 }; changed(); const r = await NATIVE.faceModelInstall(); FACEM.downloading = false; await refreshFace(); return check(r);
}
export async function installFaceFromFile(path) { const r = await NATIVE.faceModelInstallFile(path); await refreshFace(); return check(r); }
export async function removeFace() { if (NATIVE?.faceModelRemove) await NATIVE.faceModelRemove(); unloadFace(); await refreshFace(); }
export const cancelFace = () => NATIVE?.modelCancel();

let lm = null, loading = null, ts = 0;
const WASM = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
export async function loadFace() {
  if (lm) return lm; if (loading) return loading;
  loading = (async () => {
    if (!FACEM.status?.path && !FACEM.status?.url) throw new Error('the face model is not installed (Preferences ▸ Motion capture)');
    const { FilesetResolver, FaceLandmarker } = await import('../vendor/mediapipe/vision_bundle.mjs');
    const bytes = NATIVE && FACEM.status.path ? await NATIVE.readFile(FACEM.status.path) : new Uint8Array(await (await fetch(FACEM.status.url)).arrayBuffer());   // browser: development only
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    lm = await FaceLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: bytes, delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
    return lm;
  })(); try { return await loading; } finally { loading = null; }
}
export const unloadFace = () => { try { lm?.close(); } catch { } lm = null; };
// MediaPipe names its left/right from the picture's side; the character's left is the person's left: swap the two
const swap = (n) => n.endsWith('Left') ? n.slice(0, -4) + 'Right' : n.endsWith('Right') ? n.slice(0, -5) + 'Left' : n;
function scores(r) { const c = r?.faceBlendshapes?.[0]?.categories; if (!c?.length) return null; const bs = {}; for (const x of c) if (x.categoryName !== '_neutral') bs[swap(x.categoryName)] = +x.score.toFixed(4); return bs; }
const seek = (video, t) => new Promise((res) => { if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) return res(); const f = () => { video.removeEventListener('seeked', f); res(); }; video.addEventListener('seeked', f); video.currentTime = t; });
/** the face at the video's current moment: { ARKit name: 0–1 } or null (Calibrate Neutral) */
export async function faceNow(video, prep) { const l = await loadFace(); ts += 33; return scores(l.detectForVideo(prepFrame(video, prep).draw(), ts)); }
/** analyse from `from` to `to` seconds at `fps`: one entry per frame, { t, bs } (bs null when no face was found) */
export async function trackFace(video, { from = 0, to = video.duration, fps = 30, onFrame = () => { }, signal, prep = null } = {}) {
  const l = await loadFace(); video.pause(); to = Math.min(to, video.duration); const n = Math.max(1, Math.round((to - from) * fps)), out = [], frame = prepFrame(video, prep);
  for (let i = 0; i <= n; i++) { if (signal?.aborted) throw new Error('cancelled');
    const t = from + (to - from) * i / n; await seek(video, Math.min(video.duration - 1e-3, t)); ts += Math.max(1, Math.round(1000 / fps));
    const bs = scores(l.detectForVideo(frame.draw(), ts)), f = { t: +(t - from).toFixed(5), bs }; out.push(f); onFrame(i, n, bs ? f : null); }
  return out;
}
