// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Director workspace (cutscenes and video): the timeline keys several actors, cameras and sounds at once; camera cuts; Whisk
// levels as sets; performances driven with WASD / a gamepad and recorded into the cutscene; video render; engine export.
// Added through the layout's extension hooks (registerWorkspace / registerPanel): the other workspaces are not changed.
// Data: a cutscene is an animation with cutscene: true (cameras: keyed `current`); P.doc.director = { mode: 3d | 2d, res, fmt, inputs }.
import * as THREE from '../vendor/three.module.js';
import { $, $$, esc, toast, NATIVE, ask, fileDialog } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, obj, checkpoint, markDirty, currentAnim, animByName, uniqueAnimName, objectPath, is2D, select, addObject, makeObject } from './core/doc.js';
import { newAnimation, newTrack, setKey, optimizeTrack } from './core/anim.js';
import { addEmpty } from './scene.js';
import { registerWorkspace, registerPanel } from './layout.js';
import { VP, lookThrough, lockCamera, activeCamera, setDim, worldBox, FLAGS3D, sync as syncView, invalidate } from './viewport.js';
import { trackSpec } from './edit.js';
import { cutscenes, camAt, cutTo, cutList, clipLayers, linkToSound, syncLinks } from './core/cutscene.js';
import { TL, stop as stopPlay, play as playTL } from './timeline.js';
import { toWav } from './mocapcam.js';
import { addAsset } from './io/import.js';
import { lipTarget, analyseSimple, analyseAI, decodeSound, writeLips, LIPM, refreshLip } from './lipsync.js';

export const MODES = { '3d': ['3D', 'A 3D scene filmed by its current Camera3D (2D actors placed in 3D are Sprite3Ds)'], '2d': ['2D', 'A 2D scene filmed by its current Camera2D'] };
const dir = () => { const d = (P.doc.director ||= { mode: P.doc.dim === '2d' ? '2d' : '3d', res: [1920, 1080], fmt: 'webm' }); if (!MODES[d.mode]) d.mode = d.mode?.startsWith('2d') && d.mode !== '2d3d' ? '2d' : '3d'; return d; };
const cut = () => { const a = currentAnim(); return a?.cutscene ? a : null; };
const tops = () => P.doc.objects.filter(o => !o.parent);
const clipsOf = (o) => P.doc.anims.filter(a => a.owner === o.id && !a.cutscene);
const actors = () => tops().filter(o => /model|sprite|node2d/.test(o.type) && (clipsOf(o).length || o.type === 'model'));
const cams = () => P.doc.objects.filter(o => /camera/.test(o.type));
const fps = () => P.doc.fps || 30;

registerPanel('director', { title: 'Director', icon: 'clapperboard', editors: null, doc: 'director' });
registerWorkspace({ id: 'director', name: 'Director', editor: 'stage', doc: 'director', desc: 'Cutscenes: several actors, cameras and sounds on one timeline; performances with WASD or a gamepad; video render; Godot and Unreal export' },
  () => ({ L: { w: 280, groups: [{ tabs: ['scene', 'assets'], act: 'scene', size: 1 }] }, R: { w: 350, groups: [{ tabs: ['director', 'inspector'], act: 'director', size: 1 }] }, B: { h: 300, groups: [{ tabs: ['animation'], act: 'animation', size: 1 }] }, F: [], hide: {} }));

let host = null; const D = { view: false, perf: null, busy: null };
export function initDirector(el) {
  host = el; VP.under = () => { const a = cut(); return a ? clipLayers(a, P.time) : []; };
  for (const ev of ['change', 'select', 'anim', 'lipmodel']) on(ev, () => { if (!D.perf) render(); }); on('keys', () => !D.perf && render());
  on('time', () => { if (D.view) follow(); }); render();
}
/** Camera view: the viewport looks through the camera the cutscene cuts to at the playhead */
const spaceCam = () => dir().mode === '2d' ? 'camera2d' : 'camera3d';
function follow() { const a = cut(); const id = (a && camAt(a, P.time, spaceCam())) || camToUse()?.id; if (!id) { D.view = false; render(); return toast('No camera in the scene: add a Camera3D or Camera2D first', 'warn'); } const c = obj(id); if (c && (c.type === 'camera2d') !== (VP.dim === '2d')) setDim(c.type === 'camera2d' ? '2d' : '3d'); if (VP.lookCam !== id) lookThrough(id); }
/** the camera to look through / lock: the one the cutscene shows at the playhead, else the selected one, else the first */
function camToUse(type) { const a = cut(), at = a && obj(camAt(a, P.time, type || spaceCam())), s = P.sel && !P.sel.inner && obj(P.sel.id), ok = (c) => c && /camera/.test(c.type) && (!type || c.type === type);
  return ok(at) ? at : ok(s) ? s : cams().find(c => ok(c)) || null; }
// Numpad 0 (Blender): look through the active camera / back to the free view
addEventListener('keydown', (e) => { const ae = document.activeElement; if (e.code !== 'Numpad0' || e.ctrlKey || e.altKey || e.metaKey || ae?.tagName === 'TEXTAREA' || (ae?.tagName === 'INPUT' && !/checkbox|radio|button|range/.test(ae.type)) || ae?.isContentEditable) return;   /* a ticked box or a button keeps the focus: Numpad 0 still works */
  if (!P.doc) return; e.preventDefault(); e.stopPropagation(); setCamView(!(VP.lookCam || VP.lockCam)); }, true);
/** Camera view on / off (the tick and Numpad 0 are the same switch): on, the view follows the cuts at the playhead, or shows
 *  the selected / first camera when there are no cuts */
/** leaving the Director: a take or rehearsal stops (a take keeps what was recorded) and the view is the free one again */
export function leaveDirector() { if (D.perf) endPerform(); lockCamera(null); if (VP.lookCam) lookThrough(null); D.view = false; render(); }
export function setCamView(on) { if (on) { lockCamera(null); D.view = true; follow(); } else { lockCamera(null); lookThrough(null); D.view = false; } render(); }

function render() {
  if (!host || !P.doc) return; const a = cut(), d = dir(), list = cutscenes(); 
  let h = `<div class="dirpanel" data-doc="director"><div class="sect sm">${ic('clapperboard', 13)} Cutscene</div>
    <div class="row"><select data-cs aria-label="Cutscene"><option value="">${list.length ? '— choose —' : '(none yet)'}</option>${list.map(x => `<option ${x === a ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button data-new title="A new cutscene: an animation that keys the whole scene">${ic('plus', 13)} New</button><button class="ghost icb" data-tscn title="Import a Godot scene (.tscn): the characters and models it places, at their places, and its Camera3D nodes (desktop app)" data-doc="director-tscn">${ic('file-input', 13)}</button></div>`;
  if (!a) { host.innerHTML = h + `<div class="hint">A cutscene is one timeline for the whole scene: actors play their clips, cameras cut, sounds start. Make one with <b>New</b>; the Animation panel below shows its tracks.</div></div>`; wire(); return; }
  h += `<div class="row"><label class="tiny">Length <input type="number" min="0.1" step="0.5" data-len value="${+a.length.toFixed(2)}" style="width:70px"> s</label>
      <label class="tiny" title="${esc(MODES[d.mode][1])}">Scene <select data-mode>${Object.entries(MODES).map(([k, [n, t]]) => `<option value="${k}" title="${esc(t)}" ${d.mode === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
    <div class="sect sm">${ic('video', 13)} Cameras</div>
    <div class="row wrap"><button data-addcam="camera3d">${ic('video', 13)} Camera3D</button><button data-addcam="camera2d">${ic('scan', 13)} Camera2D</button><label class="tiny" title="The viewport looks through the camera the cutscene shows at the playhead (Numpad 0 looks through it once)"><input type="checkbox" data-view ${D.view || VP.lookCam ? 'checked' : ''}> Camera view</label>
      <label class="tiny" title="Lock Camera to View (as in Blender): the view becomes the Camera3D and orbiting, panning or zooming the view moves the camera (with autokey on it is keyed at the playhead). Off by default." data-doc="director-camlock"><input type="checkbox" data-lock ${VP.lockCam ? 'checked' : ''} ${cams().some(c => c.type === 'camera3d') ? '' : 'disabled'}> Lock camera to view</label></div>
    ${cams().map(c => `<div class="dirrow"><span>${ic(c.type === 'camera2d' ? 'scan' : 'video', 12)} ${esc(c.name)}</span><span class="spacer"></span><button class="ghost icb" data-look="${c.id}" title="Look through it">${ic('eye', 12)}</button><span class="chip ${camAt(a, P.time, c.type) === c.id ? 'live' : ''}" title="current: the camera its space (${c.type === 'camera2d' ? '2D' : '3D'}) is filmed by at the playhead. One per space; it is a keyable property (Camera3D.current / Camera2D.enabled in Godot).">${camAt(a, P.time, c.type) === c.id ? 'current' : 'off'}</span><button class="ghost" data-cutto="${c.id}" title="Make it the current camera from the playhead (keys “current” on every camera of its space)">${ic('scissors', 12)} Cut here</button></div>`).join('') || '<div class="hint">Add a camera, place it (Look through + move the view), then <b>Cut here</b> at each shot.</div>'}
    ${(() => { const cl = [...cutList(a, 'camera3d'), ...cutList(a, 'camera2d')]; return cl.length > 1 ? `<div class="cuts">${cl.sort((x, y) => x.t - y.t).map(c => `<span class="chip" title="Go there (delete a cut: remove the current keys at that time in the timeline)">${ic('scissors', 10)} <a data-cutgo="${c.t}">${c.t.toFixed(2)} s → ${esc(obj(c.cam)?.name || '?')}</a> <button class="ghost icb" data-cutdel="${c.t}" title="Remove this cut">${ic('x', 10)}</button></span>`).join('')}</div>` : ''; })()}
    <div class="sect sm" data-doc="director-cast">${ic('person-standing', 13)} Actors<span class="spacer"></span><span class="muted tiny" title="Untick the characters that are not in this cutscene: they are hidden in the Director, and a Godot export of this cutscene leaves them out">in it</span></div>
    ${actors().map(o => { const cl = clipsOf(o), inIt = !a.cast || a.cast.includes(o.id); return `<div class="dirrow ${inIt ? '' : 'muted'}"><input type="checkbox" data-cast="${o.id}" ${inIt ? 'checked' : ''} title="In this cutscene (unticked: hidden in the Director and left out of its Godot export)"><span title="${esc(o.name)}">${esc(o.name)}</span><span class="spacer"></span>${is2D(o) ? `<button class="ghost icb" data-in3d="${o.id}" title="Place in 3D Scene: on a board in the 3D world, standing on the ground and facing the camera (Director mode 2D + 3D)" data-doc="director-place3d">${ic('box', 11)}</button>` : ''}${cl.length ? `<select data-clip="${o.id}">${cl.map(x => `<option ${x.face ? 'data-face' : ''}>${esc(x.name)}</option>`).join('')}</select><button class="ghost" data-place="${o.id}" title="This actor plays the clip from the playhead (until its next clip), cross-fading from the clip before over the Blend time; a face animation goes on the actor's face lane, on top of the body clip. The clip's recorded sound comes with it.">${ic('play', 11)} At playhead</button>` : '<span class="muted tiny">no clips</span>'}</div>`; }).join('') || '<div class="hint">Add characters to the scene (+ Add, or import): each one plays its own clips here. Whisk levels (.wsk) come in as GridMap sets.</div>'}
    <div class="sect sm" data-doc="director-sound">${ic('audio-lines', 13)} Add a sound to the cutscene</div>
    <div class="hint">Puts a sound file of the project on the timeline at the playhead. The sounds already in the cutscene are listed under Lip-sync.</div>
    <div class="row wrap"><select data-snd title="A sound file of the project (import one with the button on the right)">${Object.entries(P.doc.assets).filter(([, x]) => x.kind === 'audio').map(([id, x]) => `<option value="${id}">${esc(x.name)}</option>`).join('') || '<option value="">(import a .wav .ogg .mp3)</option>'}</select>
      <select data-sndon title="Music plays everywhere (AudioStreamPlayer); on an actor it comes from that actor (AudioStreamPlayer3D / 2D)"><option value="">plays everywhere (music)</option>${actors().map(o => `<option value="${o.id}">comes from ${esc(o.name)}</option>`).join('')}</select>
      <button data-sndadd>${ic('plus', 12)} At playhead</button><button class="ghost icb" data-sndimp title="Import a sound file (.wav .ogg .mp3)">${ic('file-input', 12)}</button></div>
    <div class="sect sm" data-doc="director-lipsync">${ic('mic', 13)} Lip-sync</div>
    ${lipUI(a)}
    <div class="sect sm">${ic('gamepad-2', 13)} Perform</div>
    ${perfUI()}
    <div class="sect sm">${ic('film', 13)} Render video</div>
    <div class="row wrap"><select data-res>${[[1280, 720], [1920, 1080], [2560, 1440], [3840, 2160], [1080, 1920], [1080, 1080]].map(([w, hh]) => `<option value="${w}x${hh}" ${d.res[0] === w && d.res[1] === hh ? 'selected' : ''}>${w} × ${hh}</option>`).join('')}</select>
      <select data-fmt><option value="webm" ${d.fmt !== 'mp4' ? 'selected' : ''}>WebM (VP9 + Opus)</option><option value="mp4" ${d.fmt === 'mp4' ? 'selected' : ''}>MP4 (H.264 + AAC)</option></select><span class="muted tiny">${fps()} fps</span>
      <button class="primary" data-render ${D.busy ? 'disabled' : ''}>${ic('film', 13)} Render…</button></div>
    ${D.busy ? `<div class="progress"><i style="width:${D.busy.p * 100}%"></i></div><div class="row"><span class="muted tiny">${esc(D.busy.msg)}</span><span class="spacer"></span><button data-cancel>Cancel</button></div>` : ''}
    <div class="sect sm">${ic('package', 13)} Export the cutscene</div>
    <div class="row wrap"><button data-exp="godot" title="A Godot 4 scene: actors, cameras (cuts), sounds, the level as a GridMap, one AnimationPlayer with the cutscene (and the Animation Trees)">Godot…</button><button data-exp="unreal" title="Unreal: models with their cutscene clip, the level, cutscene.json and a Python script that builds a Level Sequence">Unreal…</button></div>
  </div>`;
  host.innerHTML = h; wire();
}
function wire() {
  const g = (q) => $(q, host), b = (q, f) => { const x = g(q); if (x) x.onclick = f; };
  const cs = g('[data-cs]'); if (cs) cs.onchange = () => { if (!cs.value) return; P.doc.current = cs.value; markDirty('anim'); emit('change', 'anim'); emit('keys'); render(); };
  b('[data-tscn]', async () => { if (!NATIVE) return toast('Importing a Godot scene needs the desktop app: it reads the files the scene points to', 'warn');
    const f = await fileDialog({ mode: 'open', title: 'Import a Godot scene', filters: [['Godot scene', ['tscn']]] }); if (!f.path) return;
    try { toast('Reading the Godot scene…'); const T = await import('./io/tscn.js'); const r = await T.importTscn(f.path); setDim('3d');
      toast(`${r.made.length} node${r.made.length === 1 ? '' : 's'} from the Godot scene${r.root ? '' : ' (no project.godot above it: res:// paths could not be read)'}${r.notes.length ? '. ' + r.notes.join(' ') : ''}`, r.made.length ? '' : 'warn'); }
    catch (e) { toast('The Godot scene could not be imported: ' + e.message, 'warn'); } });
  b('[data-new]', async () => { const def = uniqueAnimName('Cutscene'), r = await ask('New cutscene', [{ label: 'Name (Enter keeps the suggested one)', value: def }], 'Create'); if (!r) return; checkpoint('New cutscene'); const a = newAnimation(uniqueAnimName(r[0].trim() || def), { length: 10 }); a.cutscene = true; P.doc.anims.push(a); P.doc.current = a.name; markDirty('anim'); emit('change', 'anim'); emit('keys'); render(); });
  const a = cut(); if (!a) return; const d = dir();
  const len = g('[data-len]'); len.onchange = () => { checkpoint('Cutscene length'); a.length = Math.max(0.1, +len.value || 1); markDirty('anim'); emit('keys'); };
  g('[data-mode]').onchange = (e) => { checkpoint('Director scene'); d.mode = e.target.value; markDirty('objects'); setDim(d.mode); render(); };
  $$('[data-addcam]', host).forEach(x => x.onclick = () => addEmpty(x.dataset.addcam));
  g('[data-view]').onchange = (e) => { e.target.blur(); setCamView(e.target.checked); };
  g('[data-lock]').onchange = (e) => { if (!e.target.checked) { lockCamera(null); return render(); } const c = camToUse('camera3d'); if (!c) return render(); D.view = false; lockCamera(c.id); toast(`The view is locked to ${c.name}: orbit, pan and zoom move it`); render(); };
  $$('[data-look]', host).forEach(x => x.onclick = () => { const c = obj(x.dataset.look); setDim(c.type === 'camera2d' ? '2d' : '3d'); lookThrough(VP.lookCam === c.id ? null : c.id); select(c.id); });
  $$('[data-cutto]', host).forEach(x => x.onclick = () => { checkpoint('Camera cut'); cutTo(a, x.dataset.cutto, P.time); markDirty('anim'); toast(`Cut to ${obj(x.dataset.cutto).name} at ${P.time.toFixed(2)} s`); render(); if (D.view) follow(); });
  $$('[data-cutgo]', host).forEach(x => x.onclick = () => { P.time = +x.dataset.cutgo; emit('time'); });
  $$('[data-cutdel]', host).forEach(x => x.onclick = () => { checkpoint('Remove cut'); const t = +x.dataset.cutdel; for (const tr of a.tracks) if (tr.type === 'value' && /:current$/.test(tr.path)) tr.keys = tr.keys.filter(k => Math.abs(k.t - t) > 1e-3 || t === 0); markDirty('anim'); emit('keys'); render(); });
  $$('[data-cast]', host).forEach(x => x.onchange = () => { checkpoint('Cutscene cast'); const all = actors().map(o => o.id); const c = new Set(a.cast || all); x.checked ? c.add(x.dataset.cast) : c.delete(x.dataset.cast);
    a.cast = all.every(id => c.has(id)) ? undefined : [...c]; if (!a.cast) delete a.cast; markDirty('anim'); invalidate(); render(); });
  $$('[data-in3d]', host).forEach(x => x.onclick = () => placeIn3D(obj(x.dataset.in3d)));
  $$('[data-place]', host).forEach(x => x.onclick = () => placeClip(a, obj(x.dataset.place), $(`[data-clip="${x.dataset.place}"]`, host).value, P.time));
  b('[data-sndadd]', () => { const id = g('[data-snd]').value; if (!id) return toast('Import a sound first (.wav .ogg .mp3)', 'warn'); const on_ = g('[data-sndon]').value && obj(g('[data-sndon]').value);
    checkpoint('Add sound'); const { tr, node } = soundNode(a, on_, id, P.time); setKey(tr, +P.time.toFixed(4), undefined, { stream: id, start: 0, end: 0 });
    markDirty('objects'); markDirty('anim'); emit('change', 'objects'); emit('keys'); toast(`Sound on ${tr.path} at ${P.time.toFixed(2)} s${node ? ` (new sound node “${node.name}”)` : ''}`); });
  b('[data-sndimp]', () => emit('import')); wireLip(a);
  wirePerf();
  g('[data-res]').onchange = (e) => { d.res = e.target.value.split('x').map(Number); };
  g('[data-fmt]').onchange = (e) => { d.fmt = e.target.value; };
  b('[data-render]', () => renderUI(a)); b('[data-cancel]', () => D.busy?.ac.abort());
  $$('[data-exp]', host).forEach(x => x.onclick = () => exportCut(a, x.dataset.exp));
}
/**
 * The sound node a sound added at t goes on: "Music" (plays everywhere) or "<actor>/Sound" (comes from the actor). The node is
 * made when missing (Godot: AudioStreamPlayer / 2D / 3D). Nothing that is already there is replaced: when the node already
 * plays something at that time, the next free one is used ("Music2", "Sound2"…). Returns { tr, node: the node made or null }.
 */
export function soundNode(a, actor, stream, t) {
  const len = (P.doc.assets[stream]?.meta?.duration || 1), base = actor ? 'Sound' : 'Music', pre = actor ? objectPath(actor) + '/' : '';
  const busy = (tr) => tr && tr.keys.some(k => { const L = (P.doc.assets[k.stream]?.meta?.duration || 0) - (k.start || 0) - (k.end || 0); return k.t < t + len - 1e-3 && t < k.t + Math.max(0.01, L); });
  let n = 1, name = base; for (; ; name = base + ++n) { const tr = a.tracks.find(x => x.type === 'audio' && x.path === pre + name); if (!busy(tr)) break; }
  let tr = a.tracks.find(x => x.type === 'audio' && x.path === pre + name); if (!tr) { tr = newTrack('audio', pre + name, null); a.tracks.push(tr); }
  let node = P.doc.objects.find(o => objectPath(o) === pre + name), made = null;
  if (!node) { made = addObject(makeObject('audio', name), actor ? actor.id : null); made.props.position = actor && is2D(actor) ? undefined : [0, 0, 0]; if (!made.props.position) delete made.props.position; if (objectPath(made) !== tr.path) tr.path = objectPath(made); }
  return { tr, node: made };
}
/**
 * Place in 3D Scene (one click): a 2D actor (Spat 2D, a puppet, a picture) gets its own place in the 3D world, like a Godot
 * Sprite3D showing a SubViewport with the actor: a Node3D anchor "<name> 3D" standing on the ground, facing the Camera3D (or +Z),
 * 1 px = 1 cm unless that makes it shorter than 0.5 m or taller than 2.4 m (then 1.7 m tall), the actor above the other 2D actors. The Sprite3D flags (billboard...) are
 * in o.in3d; the 2D view still shows the actor on its canvas for editing.
 */
export async function placeIn3D(o, quiet = false, where = null) {
  if (!o || !is2D(o) || /camera/.test(o.type)) { if (!quiet) toast('Select a 2D actor (Spat 2D, a puppet or a picture) to place it in the 3D scene', 'warn'); return null; }
  while (o.parent && obj(o.parent)) o = obj(o.parent); if (o.in3d && obj(o.in3d.anchor)) { if (!quiet) { select(o.in3d.anchor); setDim('3d'); toast(`${o.name} is already in the 3D scene: move or turn its anchor “${obj(o.in3d.anchor).name}”`); } return obj(o.in3d.anchor); }
  if (!quiet) checkpoint('Place in 3D scene');
  const n = P.doc.objects.filter(x => x.in3d || (!x.parent && x.type === 'model')).length, an = addObject(makeObject('node3d', o.name + ' 3D')), cam = cams().find(c => c.type === 'camera3d');
  const at = where ? where.map(v => +v.toFixed(3)) : [n * 1.2, 0, 0], cp = cam?.props.position || [0, 0, 6], yaw = Math.atan2(cp[0] - at[0], cp[2] - at[2]); an.props.position = at; an.props.quaternion = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)].map(v => +v.toFixed(6));
  o.in3d = { anchor: an.id, origin: [...(o.props.position || [0, 0])], ...FLAGS3D };
  const z = Math.max(0, ...P.doc.objects.filter(x => !x.parent && is2D(x) && x !== o).map(x => x.props.z_index || 0)); if ((o.props.z_index || 0) <= z && P.doc.objects.some(x => !x.parent && is2D(x) && x !== o)) o.props.z_index = z + 1;
  setDim('3d'); syncView(); let box = worldBox(o.id), hgt = box ? box.max.y - box.min.y : 0;
  if (hgt > 0 && (hgt < 0.5 || hgt > 2.4)) { o.in3d.pixel_size = +(0.01 * 1.7 / hgt).toFixed(5); syncView(); box = worldBox(o.id); }
  if (box) { const c = box.getCenter(new THREE.Vector3()); an.props.position = [+(at[0] + at[0] - c.x).toFixed(4), +(-box.min.y).toFixed(4), +(at[2] + at[2] - c.z).toFixed(4)]; }
  markDirty('objects'); emit('change', 'objects'); select(o.id); render();
  if (!quiet) toast(`${o.name} is in the 3D scene on its anchor “${an.name}” (move or turn it to place it). Right-click ▸ 3D flags… for billboard and the other Sprite3D flags.`); return an;
}
/** back to the 2D canvas only (the anchor node is removed when nothing else hangs on it) */
export function removeFrom3D(o) { if (!o?.in3d) return; checkpoint('Back to the 2D canvas'); const an = obj(o.in3d.anchor); delete o.in3d;
  if (an && !P.doc.objects.some(x => x.parent === an.id) && !P.doc.objects.some(x => x.in3d?.anchor === an.id)) P.doc.objects = P.doc.objects.filter(x => x !== an); markDirty('objects'); emit('change', 'objects'); render(); }
const BILL = [['off', 'Disabled'], ['on', 'Enabled (faces the camera)'], ['y', 'Y-Billboard (turns around Y only)']], CUT = [['off', 'Disabled (blended)'], ['discard', 'Discard'], ['prepass', 'Opaque Pre-Pass'], ['hash', 'Alpha Hash']];
/** the Sprite3D flags of a 2D actor in the 3D scene, as in Godot's inspector */
export async function flagsDialog(o) {
  if (!o?.in3d) return; const f = { ...FLAGS3D, ...o.in3d };
  const r = await ask(`${o.name}: Sprite3D flags (3D scene)`, [{ label: 'Billboard', type: 'select', value: f.billboard, options: BILL.map(([value, label]) => ({ value, label })) },
    { label: 'Alpha cut', type: 'select', value: f.alpha_cut, options: CUT.map(([value, label]) => ({ value, label })) },
    { label: 'Texture filter', type: 'select', value: f.texture_filter, options: [{ value: 'linear', label: 'Linear (smooth)' }, { value: 'nearest', label: 'Nearest (pixel art)' }] },
    { label: 'Double sided', type: 'check', value: f.double_sided }, { label: 'No depth test (always drawn on top)', type: 'check', value: f.no_depth_test }, { label: 'Fixed size (same size on screen at any distance)', type: 'check', value: f.fixed_size },
    { label: 'Shaded (lit by the scene lights; shown lit in Godot, unlit here)', type: 'check', value: f.shaded }, { label: 'Cast shadow', type: 'check', value: f.cast_shadow },
    { label: 'Render priority (higher draws later among transparent objects)', type: 'number', step: 1, value: f.render_priority }, { label: 'Pixel size (m per pixel)', type: 'number', step: 0.0005, min: 0.0001, value: f.pixel_size }], 'Apply');
  if (!r) return; checkpoint('Sprite3D flags'); const [billboard, alpha_cut, texture_filter, double_sided, no_depth_test, fixed_size, shaded, cast_shadow, rp, ps] = r;
  Object.assign(o.in3d, { billboard, alpha_cut, texture_filter, double_sided, no_depth_test, fixed_size, shaded, cast_shadow, render_priority: Math.round(+rp || 0), pixel_size: Math.max(0.0001, +ps || 0.01) }); markDirty('objects'); emit('change', 'objects');
}
let FLAGCLIP = null;
export const flagClip = () => FLAGCLIP;
export function copyFlags(o) { if (!o?.in3d) return; const { anchor: _a, origin: _o, ...f } = o.in3d; FLAGCLIP = { from: o.name, f }; toast(`3D flags of ${o.name} copied: right-click other 2D actors (Ctrl / Shift + click to pick several) ▸ Paste 3D flags`); }
/** paste onto 2D actors only (3D characters in the selection are skipped); actors not yet in 3D are placed first */
export async function pasteFlags(list) {
  if (!FLAGCLIP) return; const two = [...new Set(list.map(o => { while (o?.parent && obj(o.parent)) o = obj(o.parent); return o; }).filter(o => o && is2D(o) && !/camera/.test(o.type)))];
  if (!two.length) return toast('No 2D actor in the selection: the 3D flags apply to 2D actors in the 3D scene only', 'warn'); checkpoint('Paste 3D flags');
  for (const o of two) { if (!o.in3d) await placeIn3D(o, true); Object.assign(o.in3d, JSON.parse(JSON.stringify(FLAGCLIP.f))); }
  markDirty('objects'); emit('change', 'objects'); const skipped = list.length - two.length; toast(`3D flags of ${FLAGCLIP.from} pasted on ${two.length} 2D actor${two.length > 1 ? 's' : ''}${skipped > 0 ? ` (${skipped} other node${skipped > 1 ? 's' : ''} skipped)` : ''}`);
}
/**
 * A face clip drives the face from the face lane; keys the cutscene itself holds on the same controls would win over it and
 * keep the mouth still (older versions keyed mouths into the cutscene): those tracks go. Returns how many.
 */
function faceOverClip(a, clip) { const own = new Set(clip.tracks.map(t => t.type + '|' + t.path)), n = a.tracks.length; a.tracks = a.tracks.filter(t => t.type === 'animation' || t.type === 'audio' || !own.has(t.type + '|' + t.path)); return n - a.tracks.length; }
/** the actor's animation track in a cutscene: lane 'body' (its clips) or 'face' (face animations, on top) */
export function laneTrack(a, o, lane = 'body') { const path = objectPath(o); let tr = a.tracks.find(x => x.type === 'animation' && x.path === path && (x.lane || 'body') === lane);
  if (!tr) { tr = newTrack('animation', path, null); if (lane === 'face') tr.lane = 'face'; a.tracks.push(tr); } return tr; }
/** an actor plays a clip from time t (an animation track on the actor; the clip's recorded sound is put on the cutscene too) */
export function placeClip(a, o, clipName, t, blend = PF.blend) {
  const clip = animByName(clipName); if (!clip || !o) return; checkpoint('Place clip'); if (clip.face) faceOverClip(a, clip); const tr = laneTrack(a, o, clip.face ? 'face' : 'body');
  setKey(tr, +t.toFixed(4), undefined, { anim: clip.name, ...(blend > 0 && !clip.face ? { blend: +blend.toFixed(3) } : {}) }); const ak = tr.keys.find(k => Math.abs(k.t - t) < 1e-4);
  /* the clip's sound comes along, linked to the clip key: moving the sound in the timeline moves the clip with it (and the reverse needs a move of the sound) */
  for (const st of clip.tracks.filter(x => x.type === 'audio')) { let at = a.tracks.find(x => x.type === 'audio' && x.path === st.path); if (!at) { at = newTrack('audio', st.path, null); a.tracks.push(at); }
    for (const k of st.keys) { const { t: kt, lid: _l, ...rest } = k, nt = +(t + kt).toFixed(4); if (at.keys.some(x => Math.abs(x.t - nt) < 1e-4)) continue; setKey(at, nt, undefined, rest);
      const nk = at.keys.find(x => Math.abs(x.t - nt) < 1e-4); if (nk && ak && !ak.lid) ak.lid = linkToSound(a, at, nk, [], [t, t + clip.length]); } }
  if (t + clip.length > a.length) a.length = +(t + clip.length).toFixed(3);
  markDirty('anim'); emit('keys'); toast(`${o.name} plays “${clip.name}” from ${t.toFixed(2)} s${clip.tracks.some(x => x.type === 'audio') ? ' (with its sound)' : ''}`);
}

// ---------------------------------------------------------------- Lip-sync: a sound in the cutscene → mouth keys on an actor
const LS = { key: '', actor: '', how: 'simple', busy: false, gain: 1, smooth: 1, rec: null, play: true };
const soundKeys = (a) => a.tracks.filter(t => t.type === 'audio').flatMap(t => t.keys.map((k, i) => ({ tr: t, k, i, id: t.id + '|' + i })));
function lipUI(a) {
  const who = P.doc.objects.filter(o => lipTarget(o)); if (!who.some(o => o.id === LS.actor)) LS.actor = who[0]?.id || ''; const actor = obj(LS.actor), ks = voicesFor(a, actor);
  if (!ks.some(x => x.id === LS.key)) LS.key = ks[0]?.id || '';
  const recRow = `<div class="row wrap">${LS.rec ? `<button class="primary" data-lsrec>${ic('square', 12)} Stop recording</button><span class="chip warn">${ic('mic', 11)} REC</span>` : `<button data-lsrec title="Record ${actor ? esc(actor.name) + '\'s' : 'a'} voice with the microphone, placed at the playhead and coming from ${actor ? esc(actor.name) : 'the character'} (the microphone is used only while recording; the take stays in this project)">${ic('mic', 12)} Record a voice…</button>`}
    <label class="tiny" title="The cutscene plays while you record, so you can talk over it"><input type="checkbox" data-lsplay ${LS.play ? 'checked' : ''} ${LS.rec ? 'disabled' : ''}> play the cutscene meanwhile</label></div>`;
  if (!who.length) return '<div class="hint">No character has a face to drive: a 3D character needs face controls (Rigging ▸ Face), a 2D one a swap group with mouth pictures named like A–H / X (Rhubarb) or AI, E, O, U, MBP, FV, rest.</div>';
  const cur = ks.find(x => x.id === LS.key);
  return `<div class="hint">1. the character, 2. its voice (a sound in this cutscene), 3. <b>Make the lip-sync</b>: a mouth animation that plays on the character where the voice plays.</div>
    <div class="props"><label class="prop"><span>Character</span><select data-lsa>${who.map(o => `<option value="${o.id}" ${LS.actor === o.id ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>
    <label class="prop"><span>Voice</span>${ks.length ? `<select data-lsk>${ks.map(x => `<option value="${x.id}" ${LS.key === x.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select>` : '<span class="muted tiny">no sound in this cutscene yet: record one below, or add one above</span>'}</label></div>
    ${cur ? `<div class="hint">${ic('clock', 11)} It plays at <a data-lsgoto="${cur.k.t}">${cur.k.t.toFixed(2)} s</a> in the cutscene${cur.k.t > 5 ? ' (the lip-sync goes there too: the link moves the playhead to it)' : ''}.</div>` : ''}
    ${ks.length ? `<div class="row wrap"><select data-lsm title="Simple: built in, no AI - loudness and the colour of the sound pick the mouth shapes. AI model: HeadAudio's 15 speech visemes (install it in Preferences ▸ Motion capture)">
      <option value="simple" ${LS.how === 'simple' ? 'selected' : ''}>Simple (no AI)</option><option value="ai" ${LS.how === 'ai' ? 'selected' : ''} ${LIPM.installed ? '' : 'disabled'}>AI model${LIPM.installed ? '' : ' (not installed)'}</option></select>
      <label class="tiny" title="Strength: more makes the mouth open wider and move more, less makes it subtler (1 = as analysed)">Strength <input type="range" min="0.3" max="2" step="0.05" data-lsg value="${LS.gain}"><em>${LS.gain}</em></label>
      <label class="tiny" title="Smooth: higher evens the motion out (3D: frames averaged on each side; 2D: each mouth picture is held at least this many extra frames)">Smooth <input type="range" min="0" max="6" step="1" data-lss value="${LS.smooth}"><em>${LS.smooth}</em></label></div>
    <div class="row wrap"><button class="primary" data-lsgo ${LS.busy ? 'disabled' : ''}>${ic('audio-lines', 12)} ${LS.busy ? 'Listening…' : 'Make the lip-sync'}</button>${LIPM.installed ? '' : `<button class="ghost" data-lsprefs title="Install the optional lip-sync model">${ic('download', 12)} AI model…</button>`}</div>` : ''}${recRow}`;
}
/** the sounds of the cutscene, this character's own first: [{ id, tr, k, label }] */
function voicesFor(a, actor) { const base = actor ? objectPath(actor) : null, all = soundKeys(a).map(x => { const from = x.tr.path.includes('/') ? x.tr.path.split('/').slice(0, -1).join('/') : null;
    return { ...x, mine: !!base && from === base, label: `${(P.doc.assets[x.k.stream]?.name || '?').replace(/\.\w+$/, '')} · at ${x.k.t.toFixed(2)} s · ${from ? 'from ' + from.split('/').pop() : 'plays everywhere'}` }; });
  return [...all.filter(x => x.mine), ...all.filter(x => !x.mine)]; }
function wireLip(a) {
  const g = (q) => $(q, host); if (g('[data-lsrec]')) g('[data-lsrec]').onclick = () => LS.rec ? LS.rec.stop() : recordVoice(a); if (g('[data-lsplay]')) g('[data-lsplay]').onchange = (e) => { LS.play = e.target.checked; };
  if (g('[data-lsk]')) g('[data-lsk]').onchange = (e) => { LS.key = e.target.value; render(); }; if (g('[data-lsa]')) g('[data-lsa]').onchange = (e) => { LS.actor = e.target.value; LS.key = ''; render(); }; if (g('[data-lsm]')) g('[data-lsm]').onchange = (e) => { LS.how = e.target.value; };
  if (g('[data-lsgoto]')) g('[data-lsgoto]').onclick = () => { P.time = +g('[data-lsgoto]').dataset.lsgoto; emit('time'); };
  if (!g('[data-lsgo]')) return;
  for (const [q, k] of [['[data-lsg]', 'gain'], ['[data-lss]', 'smooth']]) g(q).oninput = (e) => { LS[k] = +e.target.value; e.target.nextElementSibling.textContent = LS[k]; }; if (!LIPM.status) refreshLip().then(() => { if (!!g('[data-lsprefs]') === LIPM.installed) render(); });
  if (g('[data-lsprefs]')) g('[data-lsprefs]').onclick = () => emit('prefs', 'mocap');
  g('[data-lsgo]').onclick = () => lipSync(a, g('[data-lsk]').value, g('[data-lsa]').value, g('[data-lsm]').value, { gain: LS.gain, smooth: LS.smooth });
}
/**
 * Record a voice for lip-sync: the microphone only while recording; the take becomes a sound of the project (WAV), placed
 * at the playhead on the chosen actor's Sound node (or Music), and is picked for lip-sync. With "play the cutscene meanwhile"
 * the cutscene plays from the playhead and the take starts where the microphone really started.
 */
async function recordVoice(a) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('This window cannot use a microphone', 'warn');
  let mic; try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false }); } catch (e) { return toast('No microphone: ' + e.message, 'warn'); }
  const t0 = P.time, chunks = [], rec = new MediaRecorder(mic); let started = 0, play0 = 0; rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstart = () => { started = performance.now(); if (LS.play && !TL.playing) { P.time = t0; emit('time'); play0 = performance.now(); playTL(1); } };
  rec.onstop = async () => { mic.getTracks().forEach(t => t.stop()); LS.rec = null; if (LS.play) stopPlay(); render();
    try { const ab = await new Blob(chunks).arrayBuffer(), ctx = new AudioContext(), buf = await ctx.decodeAudioData(ab); ctx.close(); const bytes = toWav(buf), who = obj(LS.actor)?.name || 'Voice', n = Object.values(P.doc.assets).filter(x => x.name.startsWith(who + ' voice ')).length + 1;
      checkpoint('Record a voice'); const id = addAsset(`${who} voice ${n}.wav`, 'audio', bytes, { duration: buf.duration }), actor = obj(LS.actor) || null, at = +(t0 + (LS.play && play0 ? Math.max(0, (started - play0) / 1000) : 0)).toFixed(4);
      const { tr } = soundNode(a, actor && !/camera|audio/.test(actor.type) ? actor : null, id, at); setKey(tr, at, undefined, { stream: id, start: 0, end: 0 }); LS.key = tr.id + '|' + tr.keys.findIndex(k => Math.abs(k.t - at) < 1e-4);
      if (at + buf.duration > a.length) a.length = +(at + buf.duration).toFixed(3); markDirty('objects'); markDirty('anim'); emit('change', 'objects'); emit('keys'); toast(`Voice recorded (${buf.duration.toFixed(1)} s) on ${tr.path} at ${at.toFixed(2)} s: Make the lip-sync puts it on the mouth`); render();
    } catch (e) { toast('The recording could not be kept: ' + e.message, 'warn'); } };
  LS.rec = rec; rec.start(250); render(); toast('Recording: talk, then Stop recording');
}
/** read the sound, write the mouth keys at the time it plays, and bind them to it (moving or trimming the sound moves them) */
export async function lipSync(a, keyId, actorId, how = 'simple', opt = {}) {
  const x = soundKeys(a).find(s => s.id === keyId), o = obj(actorId); if (!x || !o) return 0; LS.busy = true; render();
  try { const buf = await decodeSound(x.k.stream, x.k.start || 0, x.k.end || 0), cues = how === 'ai' ? await analyseAI(buf, fps()) : analyseSimple(buf, fps());
    if (!cues.some(c => c.v !== 'sil')) throw new Error('no voice was heard in this sound (it is silent or very quiet)');
    // the mouth keys go into a face animation of the actor (its body clips stay as they are), played on the actor's face lane
    // where the sound plays; the lane keys follow the sound when it moves
    checkpoint('Lip-sync'); const snd = (P.doc.assets[x.k.stream]?.name || 'voice').replace(/\.\w+$/, ''), clip = newAnimation(uniqueAnimName(`${o.name} lips ${snd}`), { length: +(buf.duration + 1 / fps()).toFixed(3) });
    clip.owner = o.id; clip.face = true; P.doc.anims.push(clip); const ids = writeLips(o, clip, cues, 0, fps(), opt); if (!ids.length) { P.doc.anims.splice(P.doc.anims.indexOf(clip), 1); throw new Error('nothing to key on ' + o.name); }
    const freed = faceOverClip(a, clip), tr = laneTrack(a, o, 'face'), t0 = +x.k.t.toFixed(4), t1 = +(x.k.t + buf.duration + 1 / fps()).toFixed(4);
    tr.keys = tr.keys.filter(k => k.t < t0 - 1e-4 || k.t > t1 + 1e-4); setKey(tr, t0, undefined, { anim: clip.name }); if (!tr.keys.some(k => k.t > t1 + 1e-4)) setKey(tr, t1, undefined, { anim: '[stop]' });
    const id = x.k.lid || linkToSound(a, x.tr, x.k, [], [t0, t1]); for (const k of tr.keys) if (k.t >= t0 - 1e-4 && k.t <= t1 + 1e-4) k.lid = id;
    if (t1 > a.length) a.length = +t1.toFixed(3); P.time = t0; emit('time');   /* the playhead goes where it plays */
    markDirty('anim'); emit('keys'); emit('change', 'anim'); toast(`Lip-sync: “${clip.name}” (${cues.filter(c => c.v !== 'sil').length} talking frames, ${how === 'ai' ? 'AI model' : 'Simple'}) plays on ${o.name}'s face lane at ${t0.toFixed(2)} s, over the body clips${freed ? ` (${freed} old mouth track${freed > 1 ? 's' : ''} of the cutscene that held the mouth still removed)` : ''}`); return ids.length;
  } catch (e) { toast('Lip-sync did not work: ' + e.message, 'warn'); return 0; } finally { LS.busy = false; render(); }
}

// ---------------------------------------------------------------- Perform: drive an actor with WASD / a gamepad, record it
const PF = { actor: null, idle: '', walk: '', run: '', jump: '', speed: 1.6, runSpeed: 4.5, blend: 0.2, jumpH: 0.8 };
function perfUI() {
  const list = actors().filter(o => clipsOf(o).length); if (!list.length) return '<div class="hint">An actor with clips (Idle, Walk, Run…) can be driven live with WASD or a gamepad while the cutscene plays; the performance is keyed into it.</div>';
  const o = obj(PF.actor) && list.includes(obj(PF.actor)) ? obj(PF.actor) : list[0]; PF.actor = o.id; const cl = clipsOf(o).map(x => x.name), pick = (re, cur) => cl.includes(cur) ? cur : cl.find(n => re.test(n)) || '';
  PF.idle = pick(/idle|stand/i, PF.idle); PF.walk = pick(/walk/i, PF.walk); PF.run = pick(/run|jog|sprint/i, PF.run); PF.jump = pick(/jump|hop/i, PF.jump);
  const sel = (k) => `<select data-pf="${k}"><option value="">—</option>${cl.map(n => `<option ${PF[k] === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`, u = is2D(o) ? 'px/s' : 'm/s', k = is2D(o) ? 100 : 1;
  return `<div class="row wrap"><select data-pfa>${list.map(x => `<option value="${x.id}" ${x === o ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select><span class="tiny">Idle</span>${sel('idle')}<span class="tiny">Walk</span>${sel('walk')}<span class="tiny">Run</span>${sel('run')}<span class="tiny">Jump</span>${sel('jump')}</div>
    <div class="row wrap"><label class="tiny">Walk <input type="number" step="0.1" data-pfs value="${+(PF.speed * k).toFixed(1)}" style="width:56px"> ${u}</label><label class="tiny">Run <input type="number" step="0.1" data-pfr value="${+(PF.runSpeed * k).toFixed(1)}" style="width:56px"> ${u}</label>
      <label class="tiny" title="How high a jump lifts the actor (2D: 100 px per metre); the arc runs over the middle of the Jump clip">Jump <input type="number" min="0" step="0.1" data-pfjh value="${PF.jumpH}" style="width:52px"> m</label>
      <label class="tiny" title="Blend: the moment a new move is pressed, the new clip starts at once and cross-fades from the old one over this time (0 = a hard switch). Recorded keys keep it; Godot gets play(clip, blend)." data-doc="director-controls">Blend <input type="range" min="0" max="0.8" step="0.05" data-pfb value="${PF.blend}"><em>${PF.blend.toFixed(2)} s</em></label></div>
    <div class="row wrap">${D.perf ? `<button class="primary" data-pfstop>${ic('square', 12)} Stop (Esc)</button><span class="chip ${D.perf.rec ? 'warn' : 'live'}">${D.perf.rec ? 'REC' : 'rehearsal'} ${P.time.toFixed(1)} s</span>`
      : `<button data-pfgo="0" title="Drive the actor while the cutscene plays; nothing is written">${ic('gamepad-2', 12)} Rehearse</button><button class="primary" data-pfgo="1" title="From the playhead: the cutscene plays and the actor's moves and clips are keyed into it (Ctrl+Z takes it back)">${ic('circle', 12)} Record</button>`}</div>
    <div class="row wrap"><button class="ghost" data-pfctl title="Choose the keys and gamepad buttons, and map more keys to clips">${ic('keyboard', 12)} Controls…</button><span class="muted tiny">${esc(ctlHint())}</span></div>`;
}
function ctlHint() { const I = inputs(), K = (a) => (I.keys[a] || []).filter(Boolean).map(keyName).join('/') || '—';
  return `${K('up')} ${K('left')} ${K('down')} ${K('right')} or the left stick move, ${K('run')} runs, ${K('jump')} jumps${I.extra.filter(e => e.clip).length ? ', ' + I.extra.filter(e => e.clip).map(e => `${keyName(e.key)} ${e.name || e.clip}`).join(', ') : ''}. Esc stops.`; }
function wirePerf() {
  const g = (q) => $(q, host); if (!g('[data-pfa]')) return; g('[data-pfa]').onchange = (e) => { PF.actor = e.target.value; PF.idle = PF.walk = PF.run = PF.jump = ''; render(); };
  $$('[data-pf]', host).forEach(s => s.onchange = () => { PF[s.dataset.pf] = s.value; }); const o = obj(PF.actor), k = o && is2D(o) ? 100 : 1;
  g('[data-pfs]').onchange = (e) => { PF.speed = (+e.target.value || 1) / k; }; g('[data-pfjh]').onchange = (e) => { PF.jumpH = Math.max(0, +e.target.value || 0); }; g('[data-pfb]').oninput = (e) => { PF.blend = +e.target.value; e.target.nextElementSibling.textContent = PF.blend.toFixed(2) + ' s'; }; g('[data-pfr]').onchange = (e) => { PF.runSpeed = (+e.target.value || 2) / k; };
  if (g('[data-pfgo]')) $$('[data-pfgo]', host).forEach(x => x.onclick = () => perform(x.dataset.pfgo === '1'));
  if (g('[data-pfstop]')) g('[data-pfstop]').onclick = () => endPerform();
  if (g('[data-pfctl]')) g('[data-pfctl]').onclick = () => controlsDialog();
}
// ---------------------------------------------------------------- controls (Perform ▸ Controls…): keys and gamepad buttons
// P.doc.director.inputs = { keys: { up, down, left, right, run, jump: [codes] }, pad: { run, jump: button }, extra: [{ name, key, pad, clip, hold }] }
const PAD = [['', '—'], [0, 'A / Cross'], [1, 'B / Circle'], [2, 'X / Square'], [3, 'Y / Triangle'], [4, 'LB / L1'], [5, 'RB / R1'], [6, 'LT / L2'], [7, 'RT / R2'], [8, 'Back / Share'], [9, 'Start / Options'], [10, 'L3'], [11, 'R3'], [12, 'D-pad up'], [13, 'D-pad down'], [14, 'D-pad left'], [15, 'D-pad right']];
const ACTS = [['up', 'Move up / forward'], ['down', 'Move down / back'], ['left', 'Move left'], ['right', 'Move right'], ['run', 'Run (hold)'], ['jump', 'Jump']];
const DEF_INPUTS = () => ({ keys: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], run: ['ShiftLeft', 'ShiftRight'], jump: ['Space'] }, pad: { run: 7, jump: 0 }, extra: [] });
const inputs = () => { const d = dir(); d.inputs ||= DEF_INPUTS(); d.inputs.keys ||= DEF_INPUTS().keys; d.inputs.pad ||= {}; d.inputs.extra ||= []; return d.inputs; };
const keyName = (c) => !c ? '—' : c.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow(\w+)/, '$1 arrow').replace(/(Left|Right)$/, ' $1').replace(/^Space$/, 'Space');
const usedCodes = () => { const I = inputs(); return new Set([...Object.values(I.keys).flat(), ...I.extra.map(x => x.key)].filter(Boolean)); };
const KEYS = new Set(); let SHIFT = false;
addEventListener('keydown', (e) => { if (!D.perf) return; SHIFT = e.shiftKey; if (e.key === 'Escape') { e.preventDefault(); endPerform(); return; } if (usedCodes().has(e.code)) { KEYS.add(e.code); e.preventDefault(); e.stopImmediatePropagation(); } }, true);
addEventListener('keyup', (e) => { SHIFT = e.shiftKey; KEYS.delete(e.code); }, true); addEventListener('blur', () => { KEYS.clear(); SHIFT = false; });
function input() {
  const I = inputs(), k = (a) => (I.keys[a] || []).some(c => KEYS.has(c)), pads = [...(navigator.getGamepads?.() || [])].filter(Boolean), btn = (b) => b !== '' && b != null && pads.some(gp => gp.buttons[+b]?.pressed);
  let x = (k('right') ? 1 : 0) - (k('left') ? 1 : 0), y = (k('up') ? 1 : 0) - (k('down') ? 1 : 0);
  // Shift is read from the key events too, so a run held with Shift is never lost between frames
  let run = k('run') || ((I.keys.run || []).some(c => /^Shift/.test(c)) && SHIFT) || btn(I.pad.run);
  // the stick only when the keys give no direction, with a dead zone (a resting stick that drifts does not fight the keyboard)
  if (!x && !y) for (const gp of pads) { const ax = gp.axes[0] || 0, ay = -(gp.axes[1] || 0), m = Math.hypot(ax, ay); if (m > 0.25) { x = ax; y = ay; if (m > 0.9) run = true; break; } }
  for (const gp of pads) { const b = gp.buttons; const dx = (b[15]?.pressed ? 1 : 0) - (b[14]?.pressed ? 1 : 0), dy = (b[12]?.pressed ? 1 : 0) - (b[13]?.pressed ? 1 : 0); if (!x && !y && (dx || dy) && ![12, 13, 14, 15].some(n => Object.values(I.pad).includes(n) || I.extra.some(e => +e.pad === n))) { x = dx; y = dy; } }
  const m = Math.min(1, Math.hypot(x, y)), jump = k('jump') || btn(I.pad.jump), extra = I.extra.map(e => (e.key && KEYS.has(e.key)) || btn(e.pad));
  return { x, y, m, run, jump, extra };
}
/** Perform ▸ Controls…: the keys and gamepad buttons of each move, Jump, and your own actions (a key that plays a clip) */
function controlsDialog() {
  const I = JSON.parse(JSON.stringify(inputs())), o = obj(PF.actor), cl = o ? clipsOf(o).map(x => x.name) : [], m = $('#askModal'); let grab = null;
  const padSel = (v, at) => `<select ${at}>${PAD.map(([b, l]) => `<option value="${b}" ${String(v ?? '') === String(b) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const draw = () => { m.innerHTML = `<div class="mini wide ctrlmap" data-doc="director-controls"><b>${ic('gamepad-2', 14)} Perform controls</b><div class="muted">Click a key box, then press the key (Esc clears it). The left stick always moves; pushed far it runs.</div>
    <table><tr><th>Action</th><th>Keys</th><th>Gamepad</th></tr>${ACTS.map(([a, l]) => `<tr><td>${l}</td><td>${[0, 1].map(i => `<button class="ghost kbtn ${grab === a + i ? 'on' : ''}" data-grab="${a}|${i}">${grab === a + i ? 'press a key…' : esc(keyName(I.keys[a]?.[i]))}</button>`).join('')}</td><td>${/run|jump/.test(a) ? padSel(I.pad[a], `data-pad="${a}"`) : '<span class="muted tiny">stick / D-pad</span>'}</td></tr>`).join('')}
    ${I.extra.map((e, i) => `<tr><td><input data-xn="${i}" value="${esc(e.name || '')}" placeholder="Action" style="width:90px"> <select data-xc="${i}"><option value="">— clip —</option>${cl.map(n => `<option ${e.clip === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select> <select data-xh="${i}" title="Once: the clip plays to its end. Hold: it plays (looping) while held."><option value="">once</option><option value="1" ${e.hold ? 'selected' : ''}>while held</option></select></td>
      <td><button class="ghost kbtn ${grab === 'x' + i ? 'on' : ''}" data-grab="x|${i}">${grab === 'x' + i ? 'press a key…' : esc(keyName(e.key))}</button><button class="ghost icb" data-xdel="${i}" title="Remove">${ic('x', 11)}</button></td><td>${padSel(e.pad, `data-xp="${i}"`)}</td></tr>`).join('')}</table>
    <div class="row wrap"><button data-xadd>${ic('plus', 12)} Add an action (key → clip)</button><span class="spacer"></span><button class="ghost" data-def>Defaults</button><button data-x>Cancel</button><button class="primary" data-ok>Save</button></div></div>`;
    const q = (s) => $$(s, m); q('[data-grab]').forEach(b => b.onclick = () => { grab = b.dataset.grab.replace('|', ''); draw(); });
    q('[data-pad]').forEach(x => x.onchange = () => { I.pad[x.dataset.pad] = x.value === '' ? '' : +x.value; }); q('[data-xp]').forEach(x => x.onchange = () => { I.extra[+x.dataset.xp].pad = x.value === '' ? '' : +x.value; });
    q('[data-xn]').forEach(x => x.oninput = () => { I.extra[+x.dataset.xn].name = x.value; }); q('[data-xc]').forEach(x => x.onchange = () => { I.extra[+x.dataset.xc].clip = x.value; }); q('[data-xh]').forEach(x => x.onchange = () => { I.extra[+x.dataset.xh].hold = !!x.value; });
    q('[data-xdel]').forEach(x => x.onclick = () => { I.extra.splice(+x.dataset.xdel, 1); draw(); }); $('[data-xadd]', m).onclick = () => { I.extra.push({ name: 'Action ' + (I.extra.length + 1), key: '', pad: '', clip: cl.find(n => /punch|attack|wave/i.test(n)) || '', hold: false }); draw(); };
    $('[data-def]', m).onclick = () => { const d = DEF_INPUTS(); I.keys = d.keys; I.pad = d.pad; draw(); }; $('[data-x]', m).onclick = () => close(); $('[data-ok]', m).onclick = () => { checkpoint('Perform controls'); dir().inputs = I; markDirty('objects'); close(); render(); }; };
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; removeEventListener('keydown', key, true); };
  const key = (e) => { if (!grab) { if (e.key === 'Escape') { e.preventDefault(); close(); } return; } e.preventDefault(); e.stopImmediatePropagation(); const c = e.key === 'Escape' ? '' : e.code;
    if (grab.startsWith('x')) I.extra[+grab.slice(1)].key = c; else { const a = grab.slice(0, -1), i = +grab.slice(-1); (I.keys[a] ||= [])[i] = c; I.keys[a] = I.keys[a].map(v => v || '').slice(0, 2); }
    if (c) for (const [a, l] of Object.entries(I.keys)) I.keys[a] = l.map((v, i) => v === c && grab !== a + i ? '' : v);   // one key, one action
    grab = null; draw(); };
  addEventListener('keydown', key, true); m.classList.add('open'); draw();
}
function perform(rec) {
  const a = cut(), o = obj(PF.actor); if (!a || !o) return; stopPlay(); if (rec) checkpoint('Record performance');
  // a 2D actor placed in the 3D scene walks on its anchor (the Sprite3D's node): moving its 2D canvas position would leave it in place
  const an = o.in3d && dir().mode === '3d' ? obj(o.in3d.anchor) : null, mv = an || o;
  const td = is2D(o) && !an, path = objectPath(o), t0 = P.time; KEYS.clear(); host.focus?.();
  const spP = trackSpec({ obj: mv, inner: '' }, 'position'), spR = td ? trackSpec({ obj: mv, inner: '' }, 'scale') : trackSpec({ obj: mv, inner: '' }, 'quaternion');
  const fresh = (sp) => { const t = newTrack(sp.type, sp.path, sp.vt); return t; }, P0 = fresh(spP), R0 = fresh(spR), A0 = newTrack('animation', path, null);
  const pos = [...(mv.props.position || (td ? [0, 0] : [0, 0, 0]))], q = td ? null : [...(mv.props.quaternion || [0, 0, 0, 1])], sc = td ? [...(mv.props.scale || [1, 1])] : null;
  VP.skip = new Set([mv.id]); D.perf = { rec, a, o, mv, t0, last: performance.now(), state: '', P0, R0, A0, pos, q, sc, keep: { position: mv.props.position, quaternion: mv.props.quaternion, scale: mv.props.scale } }; render();
  toast(rec ? 'Recording: WASD / left stick to move, Shift to run, Esc to stop' : 'Rehearsal: nothing is written (Esc to stop)');
  const step = () => { const S = D.perf; if (!S) return; const now = performance.now(), dt = Math.min(0.1, (now - S.last) / 1000); S.last = now; const inp = input();
    const I = inputs(), ex = inp.extra.map((on, i) => on && I.extra[i]?.clip ? i : -1).filter(i => i >= 0);
    if (inp.jump && !S.jumpHeld && !S.act && !S.jump) { const c = PF.jump && animByName(PF.jump); if (c) S.act = { name: 'jump', clip: PF.jump, until: P.time + Math.max(0.1, c.length) };
      // the body leaves the ground: an arc of PF.jumpH over the middle of the jump clip (0.6 s without one)
      const L = c ? Math.max(0.3, c.length) : 0.6; S.jump = { t0: P.time + (c ? L * 0.15 : 0), len: Math.max(0.5, c ? L * 0.7 : L) }; } S.jumpHeld = inp.jump;
    for (const i of ex) if (!S.exHeld?.[i] && (!S.act || S.act.name !== 'x' + i)) { const e = I.extra[i], c = animByName(e.clip); if (c) S.act = { name: 'x' + i, clip: e.clip, hold: e.hold, i, until: e.hold ? Infinity : P.time + Math.max(0.1, c.length) }; }
    S.exHeld = inp.extra; if (S.act && (S.act.hold ? !inp.extra[S.act.i] : P.time >= S.act.until)) S.act = null;
    const loco = inp.m < 0.15 ? 'idle' : inp.run ? 'run' : 'walk', state = S.act ? S.act.name : loco, clip = S.act ? S.act.clip : PF[loco] || PF.walk || PF.idle;
    if (inp.m >= 0.15) { const sp = (inp.run ? PF.runSpeed : PF.speed) * inp.m;
      if (td) { S.pos[0] += Math.sign(inp.x) * sp * 100 * dt * (Math.abs(inp.x) > 0.15 ? 1 : 0); if (Math.abs(inp.x) > 0.15) S.sc[0] = Math.abs(S.sc[0]) * Math.sign(inp.x); }
      else { const f = new THREE.Vector3(); activeCamera().getWorldDirection(f); f.y = 0; const fl = Math.hypot(f.x, f.z) || 1; const fx = f.x / fl, fz = f.z / fl, rx = -fz, rz = fx;   // forward and right on the ground
        const mx = fx * inp.y + rx * inp.x, mz = fz * inp.y + rz * inp.x, ml = Math.hypot(mx, mz) || 1; S.pos[0] += mx / ml * sp * dt; S.pos[2] += mz / ml * sp * dt;
        const yaw = Math.atan2(mx, mz), tq = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]; S.q = slerp(S.q, tq, Math.min(1, dt * 10)); } }
    /* rehearsal runs on like a take (it used to jump back to the start every frame when the playhead was at the end) */
    P.time = S.t0 + (now - (S.start ||= now)) / 1000; if (P.time > S.a.length && S.rec) S.a.length = +P.time.toFixed(3);
    const out = S.pos.slice(); if (S.jump) { const u = (P.time - S.jump.t0) / S.jump.len; if (u >= 1) S.jump = null; else if (u > 0) { const hgt = PF.jumpH * 4 * u * (1 - u); if (td) out[1] -= hgt * 100; else out[1] += hgt; } }
    mv.props.position = out; if (td) mv.props.scale = S.sc.slice(); else mv.props.quaternion = S.q.slice();
    if (S.rec) { setKey(S.P0, +P.time.toFixed(4), out.slice()); setKey(S.R0, +P.time.toFixed(4), td ? S.sc.slice() : S.q.slice()); if (clip && state !== S.state) setKey(S.A0, +P.time.toFixed(4), undefined, { anim: clip, ...(PF.blend > 0 && S.state ? { blend: PF.blend } : {}) }); }
    if (state !== S.state) { S.state = state; S.clip = clip; }
    // a new move starts at once and cross-fades from the one before over PF.blend seconds
    if (S.prevClip !== S.clip) { if (S.prevClip && PF.blend > 0) S.from = { clip: S.prevClip, since: S.since ?? P.time, hold: S.prevHold }; S.since = P.time; S.prevClip = S.clip; S.prevHold = !!S.act?.hold; }
    VP.under = () => { const L = cut() ? clipLayers(cut(), P.time).filter(x => x.anim.owner !== S.o.id) : []; const tt = (c, u, hold) => (c.loop && c.loop !== 'none') || hold ? u % Math.max(1e-3, c.length) : Math.min(u, c.length);
      const c = S.clip && animByName(S.clip); if (!c) return L; const u = P.time - (S.since ??= P.time), f = S.from && animByName(S.from.clip), w = f && u < PF.blend ? u / PF.blend : 1;
      if (w < 1) L.push({ anim: f, t: tt(f, P.time - S.from.since, S.from.hold), w: 1 - w }); else S.from = null; L.push({ anim: c, t: tt(c, u, S.act?.hold), w }); return L; };
    emit('time'); const chip = $('.chip', host); if (chip) chip.textContent = `${S.rec ? 'REC' : 'rehearsal'} ${P.time.toFixed(1)} s`; requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function endPerform() {
  const S = D.perf; if (!S) return; D.perf = null; VP.skip = null; const o = S.o; VP.under = () => { const a = cut(); return a ? clipLayers(a, P.time) : []; };
  Object.assign(S.mv.props, { position: S.keep.position, ...(S.keep.quaternion ? { quaternion: S.keep.quaternion } : {}), ...(S.keep.scale ? { scale: S.keep.scale } : {}) });
  if (S.rec && S.P0.keys.length) { const a = S.a, t1 = P.time, inRange = (k) => k.t >= S.t0 - 1e-6 && k.t <= t1 + 1e-6;
    for (const T of [S.P0, S.R0, S.A0]) { if (!T.keys.length) continue; let tr = a.tracks.find(x => x.type === T.type && x.path === T.path && !x.lane);
      if (!tr) { tr = T; a.tracks.push(tr); } else { tr.keys = tr.keys.filter(k => !inRange(k)); tr.keys.push(...T.keys); } tr.keys.sort((x, y) => x.t - y.t); if (T.type !== 'animation') optimizeTrack(tr, 1e-3); }
    toast(`Performance recorded: ${(t1 - S.t0).toFixed(1)} s of ${o.name} in “${a.name}”`); }
  markDirty('anim'); emit('keys'); emit('time'); render();
}
function slerp(a, b, t) { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; if (d < 0) { b = b.map(v => -v); d = -d; } if (d > 0.9995) { const r = a.map((v, i) => v + (b[i] - v) * t), l = Math.hypot(...r); return r.map(v => v / l); }
  const th = Math.acos(d), s = Math.sin(th), w1 = Math.sin((1 - t) * th) / s, w2 = Math.sin(t * th) / s; return a.map((v, i) => v * w1 + b[i] * w2); }

// ---------------------------------------------------------------- render and export
async function renderUI(a) {
  const d = dir(), [w, h] = d.res, fmt = d.fmt; const { renderVideo, canMp4 } = await import('./io/render.js');
  if (fmt === 'mp4' && !(await canMp4(w, h))) return toast('This computer has no H.264 / AAC encoder for this size: choose WebM', 'warn');
  let path = null; if (NATIVE) { path = await NATIVE.dialog({ mode: 'save', title: 'Save the video', defaultPath: `${a.name}.${fmt}`, filters: [[fmt.toUpperCase(), [fmt]]] }); if (!path) return; }
  if (D.view) lookThrough(null); stopPlay(); const ac = new AbortController(); D.busy = { p: 0, msg: 'Preparing…', ac }; render();
  try { const bytes = await renderVideo({ anim: a, w, h, fps: fps(), fmt, mode: d.mode, signal: ac.signal, onProgress: (i, n) => { D.busy.p = i / n; D.busy.msg = `Frame ${i} of ${n}`; const bar = $('.progress i', host); if (bar) bar.style.width = (i / n * 100) + '%'; const m = $('.dirpanel .progress + .row .muted', host); if (m) m.textContent = D.busy.msg; } });
    if (NATIVE) { await NATIVE.writeFile(path, bytes); toast(`Video saved: ${path}`); NATIVE.showInFolder?.(path); }
    else { const u = URL.createObjectURL(new Blob([bytes], { type: fmt === 'mp4' ? 'video/mp4' : 'video/webm' })), l = document.createElement('a'); l.href = u; l.download = `${a.name}.${fmt}`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
    D.last = bytes; }
  catch (e) { toast('The video was not made: ' + e.message, 'warn'); }
  finally { D.busy = null; render(); if (D.view) follow(); }
}
async function exportCut(a, target) {
  const { runExport } = await import('./exportui.js'); let dirPath = null;
  if (NATIVE) { dirPath = await NATIVE.dialog({ mode: 'folder', title: `Export “${a.name}” for ${target === 'godot' ? 'Godot' : 'Unreal'} into which folder?` }); if (!dirPath) return; }
  try { await runExport({ target, dir: dirPath, reset: true, cutscene: a.name, reveal: true }); } catch (e) { toast('Export failed: ' + e.message, 'warn'); }
}
export const directorState = () => ({ D, PF, dir: P.doc ? dir() : null });
