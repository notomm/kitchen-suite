// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The local motion-capture model (Spatula is the only Kitchen Suite program with a local AI model).
// It is downloaded once, only if the user agrees, and then runs on this computer: no API calls, no video leaves the PC.
// Without it the Mocap workspace is disabled (its tab shows a lock). This module keeps that state and draws the Mocap editor.
import { $, esc, toast, choose, NATIVE, fileDialog } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, obj, selected, checkpoint, markDirty, uniqueAnimName, objectPath } from './core/doc.js';
import { entryOf, SOLO } from './viewport.js';
import { humanoidMap, floorLock } from './rig3d.js';
import { solveMocap } from './mocapsolve.js';
import { solveMocap2D, mocap2DReady, floor2D, floorable2D } from './mocap2d.js';
import { trackVideo, LINKS } from './posetrack.js';
import { TL, stop as stopPlay } from './timeline.js';
import { FACEM, onFaceModel, refreshFace, trackFace, faceNow } from './facetrack.js';
import { faceInfo, faceReady, faceBake, REGIONS } from './face.js';
import { linkToSound } from './core/cutscene.js';
import { newAnimation, newTrack, setKey } from './core/anim.js';
import { addAsset } from './io/import.js';

export const MOCAP = { installed: false, status: null, downloading: false, progress: null };
const listeners = new Set(); export const onMocap = (f) => listeners.add(f);
const changed = () => listeners.forEach(f => { try { f(MOCAP); } catch { } });
export async function refreshMocap(deep = false) {
  if (!NATIVE) { MOCAP.installed = false; MOCAP.status = { installed: false, browser: true }; changed(); return MOCAP; }
  MOCAP.status = await NATIVE.modelStatus(deep); MOCAP.installed = !!MOCAP.status.installed; changed(); return MOCAP;
}
export const mocapAvailable = () => MOCAP.installed;
if (NATIVE) NATIVE.onModelProgress((p) => { if (p?.face) return; MOCAP.progress = p; changed(); });
/** download and install; resolves { ok, why } */
export async function installModel() {
  if (!NATIVE) return { ok: false, why: 'The model can be installed in the desktop app only' };
  MOCAP.downloading = true; MOCAP.progress = { got: 0, total: 0 }; changed();
  const r = await NATIVE.modelInstall(); MOCAP.downloading = false; await refreshMocap(); return r.ok ? healthCheck(r) : r;
}
/** after an install: MediaPipe really opens the model (runtime files, model format). If it cannot, say why and remove the copy */
async function healthCheck(r) {
  MOCAP.progress = { status: 'Checking that MediaPipe can run the model…' }; changed();
  try { const P = await import('./posetrack.js'); P.unloadLandmarker(); await P.loadLandmarker(); P.unloadLandmarker(); return r; }
  catch (err) { const why = 'the model was downloaded, but MediaPipe could not open it: ' + String(err?.message || err).split('\n')[0]; console.warn(why, err); try { await NATIVE.modelRemove(); } catch { } await refreshMocap(); return { ok: false, why }; }
  finally { MOCAP.progress = null; changed(); }
}
export async function installModelFromFile() {
  const f = await fileDialog({ mode: 'open', title: 'Choose the pose_landmarker_full.task file', filters: [['MediaPipe model', ['task']]] }); if (!f.path) return { ok: false, why: 'cancelled' };
  const r = await NATIVE.modelInstallFile(f.path); await refreshMocap(); return r.ok ? healthCheck(r) : r;
}
export async function removeModel() { if (!NATIVE) return; await NATIVE.modelRemove(); await refreshMocap(); }
export const cancelInstall = () => NATIVE?.modelCancel();
export function modelBlurb() { const m = MOCAP.status?.model; return m ? `${m.name} · ${m.license} · about ${m.approxMB} MB` : 'MediaPipe Pose Landmarker (full) · Apache 2.0 · about 9 MB'; }

// ---------------------------------------------------------------- the Mocap editor (centre of the Mocap workspace)
let host = null, video = null, videoUrl = null, offset = 0, videoBlob = null, cropping = null;
/** quick prep applied while tracking (nothing is re-encoded): mirror / flip the picture, crop to the person (0–1 of the shown picture) */
const PREP = { mirror: false, flip: false, crop: null };
export function initMocapEditor(el) { host = el; onMocap(() => render()); onFaceModel(() => { if (!TR.busy) render(); }); refreshFace();
  // follow the character being worked on: just the Character list changes (the video and the settings stay)
  const follow = () => { const t = host && $('[data-tgt]', host); if (!t || TR.busy) return; const models = trackTargets(), sel = selected(), topOf = (o) => { let c = o; while (c?.parent && obj(c.parent)) c = obj(c.parent); return c; };
    const active = [SOLO.id && obj(SOLO.id), sel && topOf(sel)].find(o => o && models.some(m => m.id === o.id))?.id || null; if (active && active !== TR.active) { TR.target = active; t.value = active; } TR.active = active; };
  on('select', follow); on('solo', follow); on('instance', () => { if (videoUrl && !TR.busy) render(); }); on('time', syncVideo); on('playing', (p) => { if (!video || TR.busy) return; if (p && TL.dir > 0) { video.currentTime = Math.max(0, P.time + offset); video.play().catch(() => { }); } else video.pause(); }); render(); }
function render() {
  if (!host) return;
  if (!MOCAP.installed) {
    host.innerHTML = `<div class="mlocked" data-doc="mocap"><div class="lk">${ic('lock', 34)}</div><h3>Mocap is disabled</h3>
      <p>Motion capture turns a video of a person into animation keys. It uses a pose-detection model that is <b>installed and run on this computer</b>: no API calls, no account, your videos never leave your PC.</p>
      <p class="muted">The model is not installed${MOCAP.status?.damaged ? ' (the installed copy is damaged: install it again)' : ''}. ${esc(modelBlurb())}.</p>
      <div class="row center"><button class="primary" data-inst>${ic('download', 14)} Install the model…</button><button data-prefs>${ic('settings', 14)} Preferences ▸ Motion capture</button></div></div>`;
    $('[data-inst]', host).onclick = () => emit('prefs', 'mocap'); $('[data-prefs]', host).onclick = () => emit('prefs', 'mocap'); return;
  }
  // the character being worked on (its Kits panel piece, else the selection's character) is the default whenever it changes;
  // a choice made in the list stays until then
  const models = trackTargets(), sel = selected(), topOf = (o) => { let c = o; while (c?.parent && obj(c.parent)) c = obj(c.parent); return c; };
  const active = [SOLO.id && obj(SOLO.id), sel && topOf(sel)].find(o => o && models.some(m => m.id === o.id))?.id || null;
  if (active && active !== TR.active) TR.target = active; TR.active = active;
  const tgtId = TR.target && models.some(m => m.id === TR.target) ? TR.target : (active || models[0]?.id);
  host.innerHTML = `<div class="mocap" data-doc="mocap"><div class="vtool"><button class="icb" data-open title="Open a video (.mp4, .mov, .webm) of a person moving: it plays in step with the timeline">${ic('file-video', 14)}<span>Open video…</span></button>
    <button class="icb" data-rec title="Record a take with the webcam, with a countdown (the camera is used only while this window is open, and the take stays on this computer)">${ic('video', 14)}<span>Record…</span></button>
    ${videoUrl ? `<button class="icb" data-savev title="Save this video as a file (${NATIVE ? 'choose where' : 'download'}), e.g. to keep a webcam take" ${videoBlob ? '' : 'disabled'}>${ic('save', 14)}</button><button class="icb danger" data-closev title="Close this video: it leaves the Mocap editor and the project. The animations made from it stay.">${ic('trash-2', 14)}</button><span class="sep"></span>
    <button class="icb ${PREP.mirror ? 'on' : ''}" data-mir title="Mirror left and right. Use it for videos a phone or webcam saved mirrored, so the person's left arm drives the character's left arm">${ic('flip-horizontal-2', 14)}<span>Mirror</span></button>
    <button class="icb ${PREP.flip ? 'on' : ''}" data-flip title="Turn the picture upside down (a phone held the wrong way)">${ic('flip-vertical-2', 14)}</button>
    <button class="icb ${cropping ? 'on' : ''}" data-crop title="Crop: drag a box around the person so only that part is tracked (other people, a busy background, a far-away person)">${ic('crop', 14)}<span>Crop</span></button>${PREP.crop ? `<button class="icb" data-uncrop title="Track the whole picture again">${ic('x', 13)}</button>` : ''}<span class="sep"></span>` : ''}
    <label class="tiny" title="Where the video starts on the timeline (seconds)">Offset <input type="number" step="0.04" data-off value="${offset}"></label>
    <label class="tiny" title="Draw the tracked points over the video">${'<input type="checkbox" data-pts ' + (TR.showPts ? 'checked' : '') + '>'} Points</label>
    <span class="spacer"></span><span class="chip live" title="${esc(modelBlurb())}">${ic('cpu', 12)} Local model ready</span></div>
    <div class="vbox">${videoUrl ? `<div class="vwrap"><video muted playsinline style="transform:scale(${PREP.mirror ? -1 : 1},${PREP.flip ? -1 : 1})"></video><canvas class="vpts ${cropping ? 'cropping' : ''}"></canvas></div>` : `<div class="hint center">${ic('film', 28)}<br>Open a video of the movement you want, or <b>Record…</b> one with the webcam: one person, whole body in the picture, a camera that does not move.<br>Spatula tracks the body and turns it into keys on a rigged character.<br><span class="muted">Everything stays on this computer.</span></div>`}</div>
    ${videoUrl ? `<div class="trimrow" data-doc="mocap-prep"><span class="tiny muted">${ic('scissors', 12)} Trim</span>
      <div class="vtrim" title="Trim the video: drag the two handles to choose the part that is tracked. Click or drag anywhere else to look at a moment."><i class="io"></i><i class="h hin" data-h="in" title="In: tracking starts here (drag)"></i><i class="h hout" data-h="out" title="Out: tracking stops here (drag)"></i><i class="ph"></i></div>
      <span class="tiny trimlbl" data-triml></span>
      <button class="ghost icb" data-tplay title="Play only the trimmed part (In → Out)">${ic('play', 13)}</button><button class="ghost icb" data-treset title="Track the whole video again (no trim)">${ic('rotate-ccw', 13)}</button></div>` : ''}
    ${videoUrl ? `<div class="trackbar" data-doc="mocap-track">
      <label class="tiny" title="The character that gets the animation: a rigged 3D humanoid, or a 2D character with the usual bone names (Auto-rig and Auto-rig 2D make them)">Character <select data-tgt>${models.length ? models.map(m => `<option value="${m.id}" ${m.id === tgtId ? 'selected' : ''}>${esc(m.name)}</option>`).join('') : '<option value="">(no rigged character: auto-rig one first, 3D or 2D)</option>'}</select></label>
      <span class="tiny trimctl" title="Trim: the part of the video to track (seconds)"><button class="ghost icb" data-inhere title="Start tracking at the video's current moment">${ic('arrow-right-to-line', 13)}</button>In <input type="number" step="0.1" min="0" data-from value="${TR.from ?? 0}"> Out <input type="number" step="0.1" min="0" data-to value="${TR.to ?? (video && isFinite(video.duration) ? +video.duration.toFixed(2) : '')}"><button class="ghost icb" data-outhere title="Stop tracking at the video's current moment">${ic('arrow-left-to-line', 13)}</button></span>
      <label class="tiny" title="Smoothing: averages each point over nearby frames (removes jitter; too much softens fast moves)">Smooth <input type="number" min="0" max="10" step="1" data-sm value="${TR.smooth}"></label>
      <label class="tiny" title="Move the character's hips like the person moves in the picture"><input type="checkbox" data-root ${TR.root ? 'checked' : ''}> Root motion</label>
      <label class="tiny" title="Run Floor Snapping and Foot Lock on the result"><input type="checkbox" data-feet ${TR.feet ? 'checked' : ''}> Fix feet</label><span class="sep"></span>
      <label class="tiny" title="Body: make the body animation (a new animation). Off = face only: the face keys go into the open animation and its body keys stay"><input type="checkbox" data-body ${TR.body ? 'checked' : ''}> Body</label>
      <label class="tiny" title="${FACEM.installed ? 'Face tracking: the 52 ARKit face controls from the video drive the blend shapes or face bones (Rigging ▸ Face)' : 'Face tracking needs the optional face model: Preferences ▸ Motion capture'}"><input type="checkbox" data-face ${TR.face && FACEM.installed ? 'checked' : ''} ${FACEM.installed ? '' : 'disabled'}> Face</label>${FACEM.installed ? '' : `<button class="ghost icb" data-faceinst title="Install the optional face model (about 3.7 MB, runs on this computer)">${ic('download', 13)}</button>`}
      <span class="spacer"></span>${TR.frames ? `<button data-rebake title="Make the animation again from the tracked points, with the settings above (no new tracking)">${ic('refresh-cw', 14)} Bake again</button>` : ''}
      <button class="primary" data-track ${models.length ? '' : 'disabled'}>${ic('scan-eye', 14)} ${!TR.body && !(TR.face && FACEM.installed) && TR.lipSync && TR.sound ? 'Make the lip-sync' : 'Track the video'}</button></div>
      ${TR.face && FACEM.installed ? faceBar(models.find(m => m.id === tgtId)) : ''}
      ${TR.sound ? `<div class="trackbar"><span class="chip live">${ic('mic', 11)} sound recorded</span><label class="tiny" title="The recorded voice drives the lips with lip-sync (the AI model when it is installed, else Simple). With face tracking the captured mouth is replaced, eyes and brows stay from the video; without it, a lip-sync face animation is made from the voice alone." data-doc="mocap-lipsync"><input type="checkbox" data-lipsnd ${TR.lipSync ? 'checked' : ''}> Lips from the sound</label><label class="tiny" title="How much later the sound started than the picture (measured while recording). Raise it if the mouth moves before the voice, lower it if after.">Sound sync <input type="number" step="5" data-soff value="${Math.round((TR.soundOff ?? TR.sound.offset ?? 0) * 1000)}" style="width:64px"> ms</label><button class="ghost" data-soffr title="Back to the offset measured while recording">${ic('rotate-ccw', 12)} Measured (${Math.round((TR.sound.offset || 0) * 1000)} ms)</button></div>` : ''}
      <div class="trackprog" ${TR.busy ? '' : 'hidden'}><div class="progress"><i></i></div><span class="muted" data-msg></span><button data-cancel>Cancel</button></div>` : ''}</div>`;
  $('[data-open]', host).onclick = openVideo; $('[data-rec]', host).onclick = recordTake;
  if (videoUrl) { const t = (q, f) => { const b = $(q, host); if (b) b.onclick = f; };
    t('[data-savev]', saveTake); t('[data-closev]', closeVideo); t('[data-mir]', () => { PREP.mirror = !PREP.mirror; TR.frames = null; render(); }); t('[data-flip]', () => { PREP.flip = !PREP.flip; TR.frames = null; render(); });
    t('[data-crop]', () => { cropping = cropping ? null : {}; render(); }); t('[data-uncrop]', () => { PREP.crop = null; TR.frames = null; render(); });
    t('[data-inhere]', () => setTrim(video.currentTime, null)); t('[data-outhere]', () => setTrim(null, video.currentTime));
    t('[data-treset]', () => setTrim(0, dur())); t('[data-tplay]', playTrim);
    // the trim strip: drag a handle to move In or Out (the video shows that moment), drag elsewhere to scrub
    const bar = $('.vtrim', host); bar.onpointerdown = (e) => { const d = dur(); if (!d) return; video.pause(); stopTrimPlay(); try { bar.setPointerCapture(e.pointerId); } catch {}
      const at = (ev) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(d, (ev.clientX - r.left) / r.width * d)); }, h = e.target.dataset?.h;
      const move = (ev) => { const t = at(ev); if (h === 'in') setTrim(Math.min(t, (TR.to ?? d) - 0.1), null); else if (h === 'out') setTrim(null, Math.max(t, (TR.from || 0) + 0.1)); video.currentTime = h === 'in' ? TR.from : h === 'out' ? TR.to : t; };
      move(e); bar.onpointermove = move; bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = bar.onpointerup = bar.onpointercancel = null; }; };
    for (const q of ['[data-from]', '[data-to]']) $(q, host)?.addEventListener('change', () => setTrim(+$('[data-from]', host).value || 0, +$('[data-to]', host).value || dur()));
    wireCrop(); } $('[data-off]', host).onchange = (e) => { offset = +e.target.value || 0; syncVideo(); };
  $('[data-pts]', host).onchange = (e) => { TR.showPts = e.target.checked; drawPts(); };
  // one <video> per video, kept across redraws: a new element would have to load (and, for a webcam take, find its length) again,
  // and tracking right after a redraw would seek a video whose length is not known yet
  const fresh = $('video', host); video = fresh;
  if (fresh) { if (keptVideo && keptVideo.dataset.url === videoUrl) { keptVideo.style.transform = fresh.style.transform; fresh.replaceWith(keptVideo); video = keptVideo; }
    else { keptVideo = fresh; fresh.dataset.url = videoUrl; fresh.src = videoUrl; videoReady = new Promise((res) => { fresh.onloadedmetadata = async () => { await fixDuration(fresh); res(); if (video !== fresh) return; syncVideo(); const to = $('[data-to]', host); if (to && !to.value) to.value = +fresh.duration.toFixed(2); trimBar(); drawPts(); }; }); }
    video.onseeked = () => { drawPts(); trimBar(); }; video.ontimeupdate = () => { drawPts(); trimBar(); };
    if (video === keptVideo && isFinite(video.duration)) { const to = $('[data-to]', host); if (to && !to.value) to.value = +video.duration.toFixed(2); requestAnimationFrame(() => { trimBar(); drawPts(); }); } }
  const g = (q) => $(q, host); if (g('[data-track]')) {
    const read = () => { TR.target = g('[data-tgt]').value; TR.from = Math.max(0, +g('[data-from]').value || 0); TR.to = Math.min(video.duration || 1e9, +g('[data-to]').value || video.duration); TR.smooth = Math.max(0, Math.min(10, +g('[data-sm]').value || 0)); TR.root = g('[data-root]').checked; TR.feet = g('[data-feet]').checked; TR.body = g('[data-body]').checked; TR.face = !!g('[data-face]')?.checked;
      if (g('[data-fsm]')) { TR.fsmooth = +g('[data-fsm]').value; TR.fdead = +g('[data-fdz]').value; TR.fgain = +g('[data-fgain]').value; TR.regions = Object.keys(REGIONS).filter(r => g(`[data-freg=${r}]`).checked); } TR.lipSync = !!g('[data-lipsnd]')?.checked; };
    for (const q of ['[data-body]', '[data-face]', '[data-lipsnd]']) if (g(q)) g(q).onchange = () => { read(); render(); };
    if (g('[data-faceinst]')) g('[data-faceinst]').onclick = () => emit('prefs', 'mocap');
    if (g('[data-soff]')) { g('[data-soff]').onchange = (e) => { TR.soundOff = (+e.target.value || 0) / 1000; }; g('[data-soffr]').onclick = () => { TR.soundOff = null; render(); }; }
    if (g('[data-fcal]')) g('[data-fcal]').onclick = async () => { read(); await videoReady; try { const bs = await faceNow(video, PREP); if (!bs) return toast('No face at this moment of the video: go to a frame where the face is visible and relaxed', 'warn'); TR.neutral = bs; toast('Neutral face set from this frame: the face keys are measured from it'); render(); } catch (err) { toast('Face model: ' + String(err.message).split('\n')[0], 'warn'); } };
    if (g('[data-fcalx]')) g('[data-fcalx]').onclick = () => { TR.neutral = null; render(); };
    for (const q of ['[data-fsm]', '[data-fdz]', '[data-fgain]']) if (g(q)) g(q).oninput = (ev) => { ev.target.nextElementSibling.textContent = ev.target.value; };
    g('[data-track]').onclick = () => { read(); track(); }; if (g('[data-rebake]')) g('[data-rebake]').onclick = () => { read(); bake(); }; g('[data-cancel]').onclick = () => TR.abort?.abort();
  }
}
// ---------------------------------------------------------------- tracking + baking
const TR = { active: null, smooth: 3, root: true, feet: true, showPts: true, frames: null, from: 0, to: null, busy: false, target: null, abort: null, body: true, face: false, fsmooth: 1, fdead: 0.04, fgain: 1.6, regions: ['eyes', 'brows', 'mouth'], neutral: null, faceFrames: null };
/** the face options under the track bar: regions, smoothing, dead zone, Calibrate Neutral, and what drives the character's face */
function faceBar(o) { const f = o && o.type === 'model' ? faceInfo(o) : { mode: 'none' };
  const pill = f.mode === 'blend' ? `<span class="chip live">${Object.keys(f.map).length} face controls</span>` : f.mode === 'bones' ? '<span class="chip">No blend shapes — Bone Rig fallback</span>' : `<span class="chip warn" title="Rigging ▸ Face: add face bones, or use a model with blend shapes">No face controls on ${esc(o?.name || 'this character')}</span>`;
  return `<div class="trackbar facebar" data-doc="mocap-face">${ic('smile', 13)} ${pill}
    ${Object.entries(REGIONS).map(([r, n]) => `<label class="tiny" title="Record this part of the face (the other parts keep their keys)"><input type="checkbox" data-freg="${r}" ${TR.regions.includes(r) ? 'checked' : ''}> ${n}</label>`).join('')}
    <label class="tiny" title="Face smoothing: averages each control over this many frames on each side (removes webcam jitter)">Smooth <input type="range" min="0" max="8" step="1" data-fsm value="${TR.fsmooth}"><em>${TR.fsmooth}</em></label>
    <label class="tiny" title="Strength: the tracker reads strong expressions as medium ones; this multiplies every face control (1 = as tracked)">Strength <input type="range" min="0.5" max="3" step="0.1" data-fgain value="${TR.fgain}"><em>${TR.fgain}</em></label>
    <label class="tiny" title="Dead zone: values below this count as 0 (no twitching on a still face)">Dead zone <input type="range" min="0" max="0.3" step="0.01" data-fdz value="${TR.fdead}"><em>${TR.fdead}</em></label>
    <button data-fcal title="Go to a frame where the face is relaxed, then click: every face control is measured from that face (your neutral is not a smile or a frown)">${ic('crosshair', 13)} Calibrate Neutral</button>${TR.neutral ? `<span class="chip live">neutral set</span><button class="ghost icb" data-fcalx title="Forget the neutral face">${ic('x', 12)}</button>` : ''}</div>`; }
function trackTargets() { return (P.doc?.objects || []).filter(o => { if (o.type !== 'model') return !o.parent && ['sprite', 'node2d'].includes(o.type) && mocap2DReady(o); const e = entryOf(o); return e?.inst && (TR.face && FACEM.installed && faceReady(o)) || e?.inst && humanoidMap(e.inst.index).Hips; }); }
let keptVideo = null, videoReady = Promise.resolve();
async function track() {
  await videoReady; if (!dur()) return toast('The video is still loading: try again in a moment', 'warn'); if (!(TR.to > 0)) TR.to = +dur().toFixed(2); TR.from = Math.max(0, TR.from || 0); if (TR.to <= TR.from) return toast('“to” must be after “from”', 'warn');
  const faceOn = TR.face && FACEM.installed, lips = TR.lipSync && TR.sound;
  if (!TR.body && !faceOn && !lips) return toast('Tick Body, Face or Lips from the sound', 'warn');
  // face / lips: their own face animation (the default: an idle or a walk does not talk forever), or in the same animation
  if (faceOn || lips) { const what = faceOn && lips ? 'face and lips' : faceOn ? 'face' : 'lip-sync', cur = P.doc.anims.find(x => x.name === P.doc.current && !x.cutscene && x.owner === TR.target);
    const r = await choose(`How to keep the ${what}?`, TR.body ? `A separate face animation can be layered on any body animation (Animation Tree ▸ Face mask, Director face lane, Godot's FaceAnimationPlayer). In one animation, the face is part of the body clip.` : `A separate face animation can be layered on any body animation (Animation Tree ▸ Face mask, Director face lane, Godot's FaceAnimationPlayer). ${cur ? `Or the keys go into “${cur.name}” (its body keys stay).` : ''}`,
      [['x', 'Cancel'], ...(TR.body ? [['together', 'Body + face in one animation']] : cur ? [['current', `Into “${cur.name}”`]] : []), ['separate', TR.body ? 'Body and face separate' : 'New face animation', true]]);
    if (r === 'x' || !r) return; TR.faceHow = r; }
  TR.busy = true; TR.abort = new AbortController(); render(); const bar = $('.trackprog .progress i', host), msg = $('[data-msg]', host);
  msg.textContent = 'Loading the local model…'; stopPlay();
  try {
    const fps = P.doc.fps || 30; let found = 0, faces = 0; TR.frames = TR.faceFrames = null;
    if (TR.face && FACEM.installed) { TR.faceFrames = await trackFace(video, { from: TR.from, to: TR.to, fps, prep: PREP, signal: TR.abort.signal, onFrame: (i, n, f) => { if (f) faces++; bar.style.width = (i / n * 100) + '%'; msg.textContent = `Face: frame ${i} of ${n} · face found in ${faces}`; } }); if (!faces) { toast('No face was found in this part of the video', 'warn'); TR.faceFrames = null; } }
    if (TR.body) TR.frames = await trackVideo(video, { from: TR.from, to: TR.to, fps, prep: PREP, signal: TR.abort.signal, onFrame: (i, n, f) => { if (f) found++; bar.style.width = (i / n * 100) + '%'; msg.textContent = `Tracking frame ${i} of ${n} · person found in ${found}`; TR.cur = f; drawPts(); } });
    TR.range = [TR.from, TR.to]; if (TR.body && !found) { toast('No person was found in this part of the video', 'warn'); TR.frames = null; } if (TR.frames || TR.faceFrames || lips) await bake();
  } catch (e) { if (e.message !== 'cancelled') toast('Tracking failed: ' + String(e.message).split('\n')[0], 'warn'); else toast('Tracking cancelled'); }
  TR.busy = false; TR.abort = null; render();
}
async function bake() {
  const o = obj(TR.target), body = TR.body && TR.frames ? bakeBody() : null, lips = TR.lipSync && TR.sound && o?.type === 'model' && faceReady(o), faceOn = TR.face && TR.faceFrames;
  let fa = null; if (faceOn || lips) fa = faceTarget(o, body); if (faceOn && fa) bakeFace(fa);
  const lip = lips && fa ? await lipFromSound(fa) : []; if (TR.lipSync && TR.sound && !lips) toast(`${o?.name || 'This character'} has no face controls for lip-sync: Rigging ▸ Face`, 'warn');
  if (!TR.sound) return; const an = fa || body || P.doc.anims.find(x => x.name === P.doc.current && !x.cutscene); if (!an) return;
  if (!fa) return attachSound(an, null);
  /* after face capture the sound can be bound to the face keys: moving or trimming the sound then moves them along */
  const r = await choose('Bind the recorded sound to the face?', `The take has sound. Bound, it plays with “${an.name}” and the face keys follow it when you move or trim it in the timeline (lip-sync stays locked). Not bound, it is only added as a sound track.`, [['skip', 'Leave it out'], ['add', 'Add, not bound'], ['bind', 'Bind to the face', true]]);
  if (r === 'bind') attachSound(an, [...new Set([...(faceOn ? faceBake.ids || [] : []), ...lip])]); else if (r === 'add') attachSound(an, null); }
/** where the face keys go (TR.faceHow): a new face animation of the character (default), the body animation just made, or the open one */
function faceTarget(o, body) {
  if (!o) return null; const how = TR.faceHow || 'separate';
  if (how === 'together' && body) return body;
  if (how === 'current') { const c = P.doc.anims.find(x => x.name === P.doc.current && !x.cutscene && x.owner === o.id); if (c) { checkpoint('Face capture'); return c; } }
  checkpoint('Face capture'); const a = newAnimation(uniqueAnimName(`${o.name} ${(videoName || 'take').replace(/\.[^.]+$/, '')} face`), { length: +Math.max(0.1, TR.range[1] - TR.range[0]).toFixed(3) });
  a.owner = o.id; a.face = true; P.doc.anims.push(a); if (!body) { P.doc.current = a.name; offset = TR.range[0]; } return a;
}
/** "Lips from the sound": the take's voice → lip-sync keys over the captured mouth (same timing as the sound track gets) */
async function lipFromSound(an) {
  const o = obj(TR.target); if (!o || !an) return [];
  try { const L = await import('./lipsync.js'); await L.refreshLip(); const ctx = new OfflineAudioContext(1, 1, 48000), full = await ctx.decodeAudioData(TR.sound.bytes.slice().buffer);
    const off = TR.soundOff ?? TR.sound.offset ?? 0, s0 = TR.range[0] - off, a = Math.max(0, s0), b = Math.min(full.duration, TR.range[1] - off); if (b - a < 0.05) return [];
    const n = Math.floor((b - a) * full.sampleRate), buf = new AudioBuffer({ length: n, sampleRate: full.sampleRate, numberOfChannels: full.numberOfChannels });
    for (let c = 0; c < full.numberOfChannels; c++) buf.copyToChannel(full.getChannelData(c).subarray(Math.floor(a * full.sampleRate), Math.floor(a * full.sampleRate) + n), c);
    const fps = P.doc.fps || 30, cues = L.LIPM.installed ? await L.analyseAI(buf, fps) : L.analyseSimple(buf, fps), ids = L.writeLips(o, an, cues, Math.max(0, -s0), fps);
    toast(`Lips from the sound: ${cues.filter(c => c.v !== 'sil').length} talking frames (${L.LIPM.installed ? 'AI model' : 'Simple'}) over the captured mouth`); markDirty('anim'); emit('keys'); return ids;
  } catch (e) { toast('Lip-sync from the sound did not work: ' + e.message, 'warn'); return []; } }
/** the take's sound (Record sound) goes on the animation it made, as an audio track on the character ("<name>/Voice"), cut to In / Out:
 *  wherever the animation plays (Director included), the sound plays with it, frame for frame */
function attachSound(an, link) {
  const o = obj(TR.target); if (!TR.sound || !o || !an) return;
  if (!TR.soundId || !P.doc.assets[TR.soundId]) TR.soundId = addAsset(TR.sound.name, 'audio', TR.sound.bytes, { duration: TR.sound.bytes.length > 44 ? (TR.sound.bytes.length - 44) / (new DataView(TR.sound.bytes.buffer).getUint32(28, true) || 1) : 0 });
  /* the sound started off s after the picture (measured when recording, adjustable): picture time v is sound time v - off */
  const dur = P.doc.assets[TR.soundId].meta.duration || 0, off = TR.soundOff ?? TR.sound.offset ?? 0; let path = objectPath(o) + '/Voice', n = 2;
  while (an.tracks.some(t => t.type === 'audio' && t.path === path && t.keys.length)) path = objectPath(o) + '/Voice' + n++;   // never over an existing sound
  const s0 = TR.range[0] - off, key = { stream: TR.soundId, start: +Math.max(0, s0).toFixed(4), end: +Math.max(0, dur - (TR.range[1] - off)).toFixed(4) };
  const tr = newTrack('audio', path, null); setKey(tr, +Math.max(0, -s0).toFixed(4), undefined, key); an.tracks.push(tr); an.sound = TR.soundId;
  if (link?.length) linkToSound(an, tr, tr.keys[0], link, [0, an.length]);
  markDirty('anim'); emit('keys'); toast(`The take's sound is on “${an.name}” (track ${path})${link?.length ? ', bound to the face keys' : ''}: it plays with the animation`);
}
/** the face keys: into the body animation just made, else into the open animation (its body keys stay), else a new one */
function bakeFace(made) {
  const o = obj(TR.target); if (!o || o.type !== 'model' || !faceReady(o)) return toast(`${o?.name || 'This character'} has no face controls: Rigging ▸ Face (blend shapes or face bones)`, 'warn');
  const a = made;
  let n; try { n = faceBake(o, a, TR.faceFrames, { smooth: TR.fsmooth, dead: TR.fdead, gain: TR.fgain, neutral: TR.neutral, regions: TR.regions }); } catch (err) { return toast(err.message, 'warn'); }
  if (a.length < TR.range[1] - TR.range[0]) a.length = +(TR.range[1] - TR.range[0]).toFixed(3); markDirty('anim'); emit('keys'); emit('change', 'anim'); toast(`Face keys written into “${a.name}”: ${n} track${n === 1 ? '' : 's'} (${TR.regions.map(r => REGIONS[r]).join(', ')})${a.face ? ' (a face animation: layer it on a body clip)' : ''}`);
}
function bakeBody() {
  const o = obj(TR.target); const e = o && entryOf(o); const name = uniqueAnimName((videoName || 'mocap').replace(/\.[^.]+$/, '')); let anim;
  if (o && o.type !== 'model') {   // a 2D character: its 2D bones follow the tracked body
    let r; try { r = solveMocap2D(o, TR.frames, { name, fps: P.doc.fps || 30, smoothing: TR.smooth, rootMotion: TR.root, aspect: (video?.videoWidth || 16) / (video?.videoHeight || 9) }); } catch (err) { return toast(err.message, 'warn'); }
    checkpoint('Motion capture'); P.doc.anims.push(r.anim); r.anim.owner = o.id; if (TR.feet && floorable2D(o)) { try { floor2D(o, r.anim, { fps: P.doc.fps || 30 }); } catch (err) { toast('Feet: ' + err.message, 'warn'); } } P.doc.current = r.anim.name; offset = TR.range[0]; markDirty('anim'); emit('keys'); emit('change', 'anim');
    return toast(`2D animation “${r.anim.name}” made from the video (${r.anim.length.toFixed(2)} s${r.mode === 'depth' ? ', a side character from a front video: forward and back read from the tracked depth' : r.mode === 'side-video' ? ', filmed from the side' : ''}): edit its keys like any other`); }
  if (!e?.inst) return toast('Choose a rigged character', 'warn');
  try { anim = solveMocap(e, TR.frames, { name, fps: P.doc.fps || 30, rootMotion: TR.root, smoothing: TR.smooth }); } catch (err) { return toast(err.message, 'warn'); }
  checkpoint('Motion capture'); P.doc.anims.push(anim); P.doc.current = anim.name;
  if (TR.feet && humanoidMap(e.inst.index).LeftFoot) { try { floorLock(e, anim, { fps: P.doc.fps || 30 }); } catch (err) { toast('Feet: ' + err.message, 'warn'); } }
  offset = TR.range[0]; markDirty('anim'); emit('keys'); emit('change', 'anim');
  toast(`Animation “${anim.name}” made from the video (${anim.length.toFixed(2)} s): edit its keys like any other`); return anim;
}
/** frame of the tracked points closest to the video's current time */
function drawPts() {
  const c = host && $('.vpts', host); if (!c || !video) return; const W = c.getBoundingClientRect(); c.width = W.width; c.height = W.height; const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height);
  const B = shownBox(); if (!B) return;
  const cr = cropping?.box || PREP.crop;
  if (cr) { x.fillStyle = 'rgba(0,0,0,.55)'; const X0 = B.x + cr.x * B.w, Y0 = B.y + cr.y * B.h, X1 = X0 + cr.w * B.w, Y1 = Y0 + cr.h * B.h;
    x.fillRect(B.x, B.y, B.w, Y0 - B.y); x.fillRect(B.x, Y1, B.w, B.y + B.h - Y1); x.fillRect(B.x, Y0, X0 - B.x, Y1 - Y0); x.fillRect(X1, Y0, B.x + B.w - X1, Y1 - Y0);
    x.setLineDash([6, 4]); x.strokeStyle = '#fff'; x.lineWidth = 1.5; x.strokeRect(X0, Y0, X1 - X0, Y1 - Y0); x.setLineDash([]); }
  else if (cropping) { x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(B.x, B.y, B.w, B.h); x.fillStyle = '#fff'; x.font = '13px sans-serif'; x.textAlign = 'center'; x.fillText('Drag a box around the person', B.x + B.w / 2, B.y + 24); x.textAlign = 'start'; }
  if (!TR.showPts) return; let f = TR.busy ? TR.cur : null;
  if (!f && TR.frames && TR.range) { const fps = P.doc.fps || 30, i = Math.round((video.currentTime - TR.range[0]) * fps); f = TR.frames[i] || null; }
  if (!f) return; const P2 = (p) => [B.x + p[0] * B.w, B.y + p[1] * B.h];
  x.lineWidth = 3; x.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--acc') || '#bfa226';
  for (const [a, b] of LINKS) { const pa = f.image[a], pb = f.image[b]; if (pa[2] < 0.3 || pb[2] < 0.3) continue; x.beginPath(); x.moveTo(...P2(pa)); x.lineTo(...P2(pb)); x.stroke(); }
  x.fillStyle = '#fff'; for (const p of f.image) { if (p[2] < 0.3) continue; const [px, py] = P2(p); x.beginPath(); x.arc(px, py, 3, 0, 7); x.fill(); }
}
/** where the picture is shown inside the overlay canvas (px): the video is centred in its box, letterboxed */
function shownBox() {
  const c = $('.vpts', host); if (!c || !video?.videoWidth) return null; const W = c.getBoundingClientRect(), V = video.getBoundingClientRect(), vw = video.videoWidth, vh = video.videoHeight, k = Math.min(V.width / vw, V.height / vh);
  return { x: V.left - W.left + (V.width - vw * k) / 2, y: V.top - W.top + (V.height - vh * k) / 2, w: vw * k, h: vh * k };
}
function wireCrop() {
  const c = $('.vpts', host); if (!c) return;
  const at = (e) => { const B = shownBox(), r = c.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left - B.x) / B.w)), Math.max(0, Math.min(1, (e.clientY - r.top - B.y) / B.h))]; };
  c.onpointerdown = (e) => { if (!cropping || !shownBox()) return; c.setPointerCapture(e.pointerId); cropping.a = at(e); cropping.box = null; };
  c.onpointermove = (e) => { if (!cropping?.a) return; const [x0, y0] = cropping.a, [x1, y1] = at(e); cropping.box = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }; drawPts(); };
  c.onpointerup = () => { if (!cropping?.a) return; const b = cropping.box; cropping = null; if (b && b.w > 0.05 && b.h > 0.05) { PREP.crop = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, +v.toFixed(4)])); TR.frames = null; } else toast('The crop box is too small: drag a bigger one', 'warn'); render(); };
}
/** take the video out of the editor (and, at the next save, out of the project); the animations made from it stay */
async function closeVideo() {
  if (TR.busy) return toast('Wait for the tracking to finish (or cancel it) first', 'warn');
  const r = await choose(`Close “${videoName || 'the video'}”?`, `It leaves the Mocap editor and the project; the animations made from it stay. A webcam take is only kept if you saved it as a file (the disk button).`, [['cancel', 'Cancel'], ['close', 'Close the video', true]]);
  if (r !== 'close') return; stopPlay(); if (keptVideo) { keptVideo.pause(); keptVideo.removeAttribute('src'); keptVideo.load(); keptVideo = null; } mocapRestore(null); markDirty('objects'); toast('Video closed');
}
/** the In-Out part and the video's moment, under the video */
function trimBar() {
  const bar = host && $('.vtrim', host), d = dur(); if (!bar || !d) return; const a = Math.max(0, +$('[data-from]', host)?.value || 0), b = Math.min(d, +$('[data-to]', host)?.value || d);
  const io = $('.io', bar), ph = $('.ph', bar); io.style.left = (a / d * 100) + '%'; io.style.width = (Math.max(0, b - a) / d * 100) + '%'; ph.style.left = (video.currentTime / d * 100) + '%';
  $('.hin', bar).style.left = (a / d * 100) + '%'; $('.hout', bar).style.left = (b / d * 100) + '%';
  const l = $('[data-triml]', host); if (l) l.textContent = `${a.toFixed(2)} s → ${b.toFixed(2)} s  (${Math.max(0, b - a).toFixed(2)} of ${d.toFixed(2)} s)`;
  if (trimPlay && video.currentTime >= b) { video.pause(); video.currentTime = b; stopTrimPlay(); }
}
/** set In and/or Out (seconds; null keeps it): the fields, the strip and the take's settings follow. A new trim needs new tracking. */
function setTrim(a, b) {
  const d = dur(); if (!d || !host) return; const fi = $('[data-from]', host), ti = $('[data-to]', host);
  let from = a == null ? Math.max(0, +fi.value || 0) : a, to = b == null ? Math.min(d, +ti.value || d) : b; from = Math.max(0, Math.min(d, from)); to = Math.max(0, Math.min(d, to));
  if (to - from < 0.1) { if (a != null) from = Math.max(0, to - 0.1); else to = Math.min(d, from + 0.1); }
  if (from !== TR.from || to !== TR.to) { TR.from = +from.toFixed(2); TR.to = +to.toFixed(2); fi.value = TR.from; ti.value = TR.to; }
  trimBar();
}
let trimPlay = false; const stopTrimPlay = () => { trimPlay = false; const b = host && $('[data-tplay]', host); if (b) b.innerHTML = ic('play', 13); };
/** play In -> Out once (to check the trim), or stop */
function playTrim() {
  if (!video || !dur()) return; if (trimPlay) { video.pause(); stopTrimPlay(); return; }
  const a = TR.from || 0, b = TR.to ?? dur(); if (video.currentTime < a || video.currentTime >= b - 0.05) video.currentTime = a;
  trimPlay = true; $('[data-tplay]', host).innerHTML = ic('pause', 13); video.play().catch(() => stopTrimPlay());
}
const dur = () => video && isFinite(video.duration) ? video.duration : 0;
/** WebM files from a recorder have no length written in them: seek to the end once so the browser finds it */
function fixDuration(v) {
  if (isFinite(v.duration) && v.duration > 0) return Promise.resolve();
  return new Promise((res) => { const done = () => { v.removeEventListener('durationchange', ch); v.currentTime = 0; res(); }; const ch = () => { if (isFinite(v.duration)) done(); };
    v.addEventListener('durationchange', ch); v.currentTime = 1e7; setTimeout(() => { v.removeEventListener('durationchange', ch); res(); }, 4000); });
}
async function recordTake() {
  if (TR.busy) return; stopPlay(); const { recordDialog } = await import('./mocapcam.js'); const r = await recordDialog(); if (!r) return;
  setVideoBlob(r.blob, r.name); TR.sound = r.sound || null; TR.soundOff = null; toast(`Take recorded (${r.seconds.toFixed(1)} s): set In / Out, then Track the video. Save it with ${NATIVE ? 'the disk button' : 'the download button'} if you want to keep it.`);
}
async function saveTake() {
  if (!videoBlob) return; const ext = (videoName.match(/\.(\w+)$/) || [, 'webm'])[1];
  if (!NATIVE) { const a = document.createElement('a'); a.href = URL.createObjectURL(videoBlob); a.download = videoName; a.click(); return; }
  const f = await fileDialog({ mode: 'save', title: 'Save the video', name: videoName, filters: [['Video', [ext]]] }); if (!f.path) return;
  try { await NATIVE.writeFile(f.path, new Uint8Array(await videoBlob.arrayBuffer())); toast('Saved ' + f.path); } catch (e) { toast('Could not save: ' + e.message, 'warn'); }
}
let videoName = '';
async function openVideo() {
  const f = await fileDialog({ mode: 'open', title: 'Open a video', filters: [['Videos', ['mp4', 'mov', 'm4v', 'webm']]] }); if (f.cancel || f.unsupported) return;
  let blob; try { blob = f.file ? f.file : new Blob([await NATIVE.readFile(f.path)]); } catch (e) { return toast('Could not open the video: ' + e.message, 'warn'); }
  stopPlay(); setVideoBlob(blob, f.file ? f.file.name : f.path.split(/[\\/]/).pop());
}
export function setVideoBlob(blob, name) { videoName = name; videoBlob = blob; TR.sound = null; if (videoUrl) URL.revokeObjectURL(videoUrl); videoUrl = URL.createObjectURL(blob); TR.frames = null; TR.to = null; TR.from = 0; Object.assign(PREP, { mirror: false, flip: false, crop: null }); cropping = null; render(); }
/** set the quick prep from outside (Claude): { mirror, flip, crop: {x, y, w, h} | null } */
export function setPrep(p) { Object.assign(PREP, p); TR.frames = null; render(); }
export const mocapState = () => TR;
export { track as trackNow, bake as bakeNow };
function syncVideo() { if (!video || !dur() || TR.busy || (TL.playing && TL.dir > 0)) return; const t = Math.max(0, Math.min(video.duration, P.time + offset)); if (Math.abs(video.currentTime - t) > 0.02) video.currentTime = t; }
export const hasVideo = () => !!videoUrl;

/** the Mocap clip and its settings, for the project file (.spat): the video, quick prep, trim, tracking settings and the tracked points */
export function mocapSnapshot() {
  if (!videoBlob) return null; const r4 = (v) => +v.toFixed(4);
  return { blob: videoBlob, name: videoName, offset, prep: { ...PREP }, from: TR.from, to: TR.to, smooth: TR.smooth, root: TR.root, feet: TR.feet, target: TR.target, range: TR.range || null,
    frames: TR.frames ? TR.frames.map(f => f && { t: f.t, world: f.world.map(p => p.map(r4)), image: f.image.map(p => p.map(r4)) }) : null };
}
/** put a saved clip back (or clear the editor with null) */
export function mocapRestore(m, blob) {
  if (!m || !blob) { videoBlob = null; videoName = ''; if (videoUrl) URL.revokeObjectURL(videoUrl); videoUrl = null; TR.frames = null; Object.assign(PREP, { mirror: false, flip: false, crop: null }); render(); return; }
  setVideoBlob(blob, m.name); offset = m.offset || 0; Object.assign(PREP, m.prep || {}); Object.assign(TR, { from: m.from ?? 0, to: m.to ?? null, smooth: m.smooth ?? 3, root: m.root !== false, feet: m.feet !== false, target: m.target || null, range: m.range || null, frames: m.frames || null }); render();
}
