// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Animation panel: a 1:1 copy of Godot's AnimationPlayer editor.
// Top: the five play buttons (backwards from the end, backwards, stop, play, play from the start), the time, Animation ▾,
// the animation list, Autoplay on load, then the length and the loop mode. Middle: tracks grouped by node, keys on the right.
// Bottom: Add Track ▾, Edit ▾, only-selected filter, Bezier curve editor, snap step, seconds/frames and zoom.
import { renameTreeAnim } from './core/tree.js';
import { $, $$, esc, menu, menuAt, ask, toast, choose, SET, setSetting } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, currentAnim, anims, clipsFor, animByName, addAnim, duplicateAnim, uniqueAnimName, checkpoint, markDirty, setTime, trackById, select, resolvePath, objectPath, obj, is2D } from './core/doc.js';
import { TRACK_TYPES, INTERPS, UPDATES, LOOPS, EASES, newTrack, setKey, sortKeys, evalTrack, findKey, snapTime, splitPath, optimizeTrack, clone, newId, advance, crossedKeys, keyBefore } from './core/anim.js';
import { parseTrack, propsOf, effectiveValue, nodePathOf, trackSpec, PROPS2D, PROPS3D, REST, clearParseCache } from './edit.js';
import { innerIndex } from './viewport.js';

const RH = 24, RULER = 26;
const T = { pps: 200, scroll: 0, vscroll: 0, playing: false, dir: 1, last: 0, frames: false, bezier: false, onlySel: false, focus: null, rows: [], canvas: null, ctx: null, w: 0, h: 0, drag: null, clip: null };
export const TL = T;
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

// ---------------------------------------------------------------- build
export function initTimeline(el) {
  el.innerHTML = `<div class="tl" data-doc="timeline">
   <div class="tl-top">
    <div class="seg"><button class="icb" data-tp="revend" title="Play the animation backwards from the end (Shift+A)">${ic('skip-back', 15)}</button><button class="icb" data-tp="rev" title="Play backwards from here (A)">${ic('play', 15, 'style="transform:scaleX(-1)"')}</button><button class="icb" data-tp="stop" title="Stop (S)">${ic('square', 14)}</button><button class="icb" data-tp="play" title="Play from here (D or Space)">${ic('play', 15)}</button><button class="icb" data-tp="start" title="Play from the start (Shift+D)">${ic('skip-forward', 15, 'style="transform:scaleX(-1) rotate(180deg)"')}</button></div>
    <input class="tl-time" title="Time of the playhead (seconds, or frames when the frames view is on). Type a value and press Enter." data-doc="timeline-time">
    <button class="icb" id="tlAnimMenu" data-doc="animations" title="Animation: new, duplicate, rename, delete, optimise">${ic('film', 14)}<span>Animation</span> ▾</button>
    <select id="tlAnim" title="The animation you are editing (and playing in the viewport)" data-doc="animations"></select>
    <button class="icb" id="tlDelAnim" data-doc="manage-animations" title="Delete this animation (Ctrl+Z brings it back)">${ic('trash-2', 14)}</button>
    <button class="icb" id="tlManage" data-doc="manage-animations" title="Manage animations: see every clip with its character and pack; delete, duplicate or rename many at once">${ic('list-checks', 14)}</button>
    <button class="icb" id="tlAuto" data-doc="autoplay" title="Autoplay on load: this animation starts by itself when the scene starts in the game (Godot's autoplay)">${ic('circle-play', 15)}</button>
    <span class="spacer"></span>
    <button class="icb tl-rec" id="tlRec" data-doc="autokey" title="Auto-key: every change you make in the viewport or the Inspector writes a key at the playhead (K inserts keys by hand)">${ic('circle-dot', 15)}</button>
    <button class="icb" id="tlKey" data-doc="keys" title="Insert keys for the selected node: position, rotation and scale (K)">${ic('key-round', 15)}</button>
    <label class="tiny" title="Length of the animation in seconds" data-doc="timeline-length">${ic('timer', 14)}<input class="tl-len" type="number" min="0.001" step="0.05"></label>
    <button class="icb" id="tlLoop" data-doc="timeline-length" title="Loop mode: no loop, loop, ping-pong (Godot's loop_mode)"></button>
   </div>
   <div class="tl-main"><div class="tl-heads"><div class="tl-hruler"><input class="tl-filter" placeholder="Filter tracks" title="Show only the tracks whose node or property contains this text"></div><div class="tl-rows"></div></div><canvas class="tl-lanes" tabindex="0"></canvas><div class="tl-empty"></div></div>
   <div class="tl-bot">
    <button class="icb" id="tlAdd" data-doc="tracks" title="Add a track: property, 3D position, rotation, scale, blend shape, bezier curve, method call, audio or animation playback">${ic('plus', 14)}<span>Add Track</span> ▾</button>
    <button class="icb" id="tlEdit" data-doc="keys" title="Edit: copy, paste, duplicate, delete and scale keys; optimise the animation">${ic('pencil', 14)}<span>Edit</span> ▾</button>
    <button class="icb" id="tlOnly" data-doc="tracks" title="Only show the tracks of the selected node">${ic('filter', 14)}</button>
    <button class="icb" id="tlBez" data-doc="bezier" title="Bezier curve editor: shape the curves of the Bezier tracks with handles">${ic('spline', 15)}</button>
    <span class="spacer"></span>
    <label class="tiny" title="Snap: keys and the playhead move in steps of this size (hold Shift to move freely)" data-doc="snap">${ic('magnet', 14)}<input class="tl-step" type="number" min="0" step="0.01"></label>
    <button class="icb" id="tlFps" data-doc="snap" title="Show time in seconds or in frames (at the project's frames per second)"></button>
    <input type="range" class="tl-zoom" min="10" max="2000" step="1" title="Zoom the timeline (Ctrl+wheel)">
   </div></div>`;
  T.root = el.querySelector('.tl'); T.canvas = $('.tl-lanes', el); T.ctx = T.canvas.getContext('2d'); T.heads = $('.tl-rows', el); T.headBox = $('.tl-heads', el);
  wireTop(); wireCanvas(); new ResizeObserver(() => { fit(); draw(); }).observe($('.tl-main', el));
  on('change', () => refresh()); on('time', () => { updateTime(); draw(); }); on('select', () => { if (T.onlySel) refresh(); else draw(); }); on('keys', () => draw()); on('theme', () => draw());
  refresh();
}
const anim = () => currentAnim();
const step = () => anim()?.step || 0;
const fps = () => P.doc?.fps || 30;
const fmtT = (t) => T.frames ? String(Math.round(t * fps())) : (+t).toFixed(t >= 100 ? 1 : 3).replace(/0+$/, '').replace(/\.$/, '');
const tx = (t) => (t - T.scroll) * T.pps;     // x of a time in the canvas
const xt = (x) => x / T.pps + T.scroll;
function fit() { const r = T.canvas.getBoundingClientRect(); const d = devicePixelRatio || 1; T.w = r.width; T.h = r.height; T.canvas.width = Math.max(1, r.width * d); T.canvas.height = Math.max(1, r.height * d); T.ctx.setTransform(d, 0, 0, d, 0, 0); }

// ---------------------------------------------------------------- top / bottom bars
function wireTop() {
  const R = T.root;
  $$('[data-tp]', R).forEach(b => b.onclick = () => transport(b.dataset.tp));
  const ti = $('.tl-time', R); ti.onkeydown = (e) => { if (e.key === 'Enter') { const v = +ti.value; if (Number.isFinite(v)) setTime(T.frames ? v / fps() : v); ti.blur(); } e.stopPropagation(); };
  // another clip plays at once, even while playing (no need to stop first): it starts from its beginning
  $('#tlAnim', R).onchange = (e) => { P.doc.current = e.target.value; setTime(0); T.last = performance.now(); markDirty('anim'); };
  $('#tlAnimMenu', R).onclick = (e) => animMenu(e.currentTarget);
  $('#tlDelAnim', R).onclick = async () => (await import('./animmanage.js')).deleteCurrent();
  $('#tlManage', R).onclick = async () => (await import('./animmanage.js')).manageAnimations();
  $('#tlAuto', R).onclick = () => { const a = anim(); if (!a) return; checkpoint('Autoplay'); P.doc.autoplay = P.doc.autoplay === a.name ? null : a.name; markDirty('anim'); };
  $('#tlRec', R).onclick = () => { setSetting('autokey', !SET.autokey); paintBars(); toast(SET.autokey ? 'Auto-key on: changes write keys at the playhead' : 'Auto-key off'); };
  $('#tlKey', R).onclick = () => emit('insert-keys');
  const len = $('.tl-len', R); len.onchange = () => { const a = anim(); if (!a) return; const v = Math.max(0.001, +len.value || 1); checkpoint('Animation length'); a.length = v; markDirty('anim'); };
  $('#tlLoop', R).onclick = () => { const a = anim(); if (!a) return; checkpoint('Loop mode'); a.loop = { none: 'linear', linear: 'pingpong', pingpong: 'none' }[a.loop] || 'none'; markDirty('anim'); };
  $('#tlAdd', R).onclick = (e) => addTrackMenu(e.currentTarget);
  $('#tlEdit', R).onclick = (e) => editMenu(e.currentTarget);
  $('#tlOnly', R).onclick = () => { T.onlySel = !T.onlySel; refresh(); };
  $('#tlBez', R).onclick = () => { T.bezier = !T.bezier; paintBars(); draw(); };
  const st = $('.tl-step', R); st.onchange = () => { const a = anim(); if (!a) return; checkpoint('Snap step'); a.step = Math.max(0, T.frames ? (+st.value || 0) / fps() : +st.value || 0); markDirty('anim'); };
  $('#tlFps', R).onclick = () => { T.frames = !T.frames; setSetting('tl_frames', T.frames); paintBars(); updateTime(); draw(); };
  const z = $('.tl-zoom', R); z.oninput = () => { T.pps = +z.value; draw(); };
  $('.tl-filter', R).oninput = () => refresh();
  T.frames = !!SET.tl_frames;
}
function paintBars() {
  const R = T.root, a = anim(); if (!R) return;
  const sel = $('#tlAnim', R); sel.innerHTML = clipsFor().map(x => `<option ${x.name === P.doc?.current ? 'selected' : ''} value="${esc(x.name)}">${esc(x.name)}${x.name === P.doc.autoplay ? '  ▶' : ''}</option>`).join('') || '<option value="">(no animation)</option>';
  $('#tlAuto', R).classList.toggle('on', !!a && P.doc.autoplay === a.name);
  $('#tlRec', R).classList.toggle('on', !!SET.autokey);
  $('.tl-len', R).value = a ? +a.length.toFixed(3) : ''; $('.tl-len', R).disabled = !a;
  const lp = { none: ['arrow-right-to-line', 'No loop'], linear: ['repeat', 'Loop'], pingpong: ['repeat-2', 'Ping-pong'] }[a?.loop || 'none'];
  $('#tlLoop', R).innerHTML = ic(lp[0], 15); $('#tlLoop', R).classList.toggle('on', a && a.loop !== 'none'); $('#tlLoop', R).dataset.tip = `Loop mode: ${lp[1]} (click to change: no loop › loop › ping-pong)`;
  $('#tlOnly', R).classList.toggle('on', T.onlySel); $('#tlBez', R).classList.toggle('on', T.bezier);
  $('.tl-step', R).value = a ? (T.frames ? Math.round(a.step * fps()) : +a.step.toFixed(4)) : ''; $('#tlFps', R).textContent = T.frames ? 'Frames' : 'Seconds';
  $('.tl-zoom', R).value = T.pps; $$('[data-tp]', R).forEach(b => b.classList.toggle('on', T.playing && ((b.dataset.tp === 'play' && T.dir > 0) || (b.dataset.tp === 'rev' && T.dir < 0))));
  updateTime();
}
function updateTime() { const ti = T.root && $('.tl-time', T.root); if (ti && document.activeElement !== ti) ti.value = fmtT(P.time); }

// ---------------------------------------------------------------- rows (tracks grouped by node, like Godot)
export function refresh() {
  if (!T.root || !P.doc) return; clearParseCache(); paintBars(); const a = anim(); const f = ($('.tl-filter', T.root).value || '').toLowerCase();
  const rows = []; const groups = new Map();
  if (a) for (const tr of a.tracks) {
    const { node } = splitPath(tr.path); const nodeKey = ['position_3d', 'rotation_3d', 'scale_3d'].includes(tr.type) ? node : node;
    if (f && !tr.path.toLowerCase().includes(f)) continue;
    if (T.onlySel && P.sel) { const pt = parseTrack(tr); if (!pt || pt.obj.id !== P.sel.id || (P.sel.inner && pt.inner !== P.sel.inner)) continue; }
    if (!groups.has(nodeKey)) groups.set(nodeKey, []); groups.get(nodeKey).push(tr);
  }
  for (const [node, list] of groups) { rows.push({ kind: 'node', node }); for (const tr of list) rows.push({ kind: 'track', tr, node }); }
  T.rows = rows; renderHeads(); const empty = $('.tl-empty', T.root);
  empty.innerHTML = !a ? `<div>No animation yet. <button class="primary" data-new>${ic('plus', 13)} New animation</button></div>` : !a.tracks.length ? `<div>${ic('info', 14)} No tracks yet: select a node and press <kbd>K</kbd> to key its position, rotation and scale, click a ${ic('key-round', 12)} in the Inspector, or use Add Track ▾.</div>` : '';
  empty.style.display = empty.innerHTML ? 'flex' : 'none'; const nb = $('[data-new]', empty); if (nb) nb.onclick = () => newAnimDialog();
  draw();
}
function nodeIcon(node) { const r = resolvePath(node); if (!r.obj) return ['triangle-alert', '#e0a33a']; if (r.inner) { const e = REST.get(r.obj, r.inner); return [e?.kind === 'bone' || e?.kind === 'bone2d' ? 'bone' : e?.kind === 'mesh' ? 'box' : e?.kind === 'skeleton' ? 'person-standing' : 'circle-dot', '']; } return [is2D(r.obj) ? (r.obj.type === 'sprite' ? 'image' : 'circle-dot') : r.obj.type === 'model' ? 'box' : 'axis-3d', '']; }
function renderHeads() {
  const adv = document.body.classList.contains('advanced');
  T.heads.innerHTML = T.rows.map((r, i) => {
    if (r.kind === 'node') { const [icn, col] = nodeIcon(r.node); return `<div class="tl-node" data-row="${i}" title="${esc(r.node)}${col ? ' (this node is not in the scene: the track does nothing until a node with this name exists)' : ''}">${ic(icn, 13, col ? `style="color:${col}"` : '')}<span>${esc(r.node.split('/').pop() || r.node)}</span></div>`; }
    const tr = r.tr, sub = splitPath(tr.path).sub, TT = TRACK_TYPES[tr.type]; const name = sub ? (tr.type === 'blend_shape' ? sub : sub) : TT.short;
    const ip = tr.interp ? INTERPS.find(x => x[0] === tr.interp)[1] : '', up = tr.update ? UPDATES.find(x => x[0] === tr.update)[1] : '';
    return `<div class="tl-track ${tr.enabled ? '' : 'off'} ${T.focus === tr.id ? 'focus' : ''}" data-row="${i}" data-tr="${tr.id}">
      <input type="checkbox" ${tr.enabled ? 'checked' : ''} data-en title="Enable or disable this track">
      <span class="tt" title="${esc(TT.label)}: ${esc(tr.path)}">${ic(TT.icon, 13)}<span>${esc(name)}</span></span>
      ${tr.type === 'value' && adv ? `<button class="mini-b" data-up title="Update mode: ${up}. Continuous = smooth, Discrete = jumps at keys, Capture = starts from the current value">${ic({ continuous: 'activity', discrete: 'chart-no-axes-column', capture: 'crosshair' }[tr.update], 12)}</button>` : ''}
      ${tr.interp ? `<button class="mini-b" data-ip title="Interpolation: ${ip}">${ic({ nearest: 'chart-no-axes-column', linear: 'trending-up', cubic: 'spline', linear_angle: 'rotate-cw', cubic_angle: 'refresh-cw' }[tr.interp], 12)}</button>` : ''}
      ${tr.interp && adv ? `<button class="mini-b ${tr.wrap ? 'on' : ''}" data-wr title="Loop wrap: ${tr.wrap ? 'on' : 'off'} (when the animation loops, interpolate from the last key back to the first)">${ic('iteration-ccw', 12)}</button>` : ''}
      <button class="mini-b" data-rm title="Remove this track">${ic('x', 12)}</button></div>`;
  }).join('');
  T.heads.style.height = T.rows.length * RH + 'px';
  $$('.tl-track', T.heads).forEach(el => {
    const tr = trackById(el.dataset.tr);
    $('[data-en]', el).onchange = (e) => { checkpoint('Enable track'); tr.enabled = e.target.checked; markDirty('anim'); };
    const ipB = $('[data-ip]', el); if (ipB) ipB.onclick = (e) => menu(e, INTERPS.map(([v, l]) => [l, () => { checkpoint('Interpolation'); tr.interp = v; markDirty('anim'); }, '', false, tr.interp === v]));
    const upB = $('[data-up]', el); if (upB) upB.onclick = (e) => menu(e, UPDATES.map(([v, l]) => [l, () => { checkpoint('Update mode'); tr.update = v; markDirty('anim'); }, '', false, tr.update === v]));
    const wr = $('[data-wr]', el); if (wr) wr.onclick = () => { checkpoint('Loop wrap'); tr.wrap = !tr.wrap; markDirty('anim'); };
    $('[data-rm]', el).onclick = () => removeTrack(tr);
    el.onclick = (e) => { if (e.target.closest('button,input')) return; T.focus = tr.id; const pt = parseTrack(tr); if (pt) select(pt.obj.id, pt.inner || ''); renderHeads(); draw(); };
    el.oncontextmenu = (e) => { e.preventDefault(); trackMenu(e, tr); };
  });
  $$('.tl-node', T.heads).forEach(el => { el.onclick = () => { const r = resolvePath(T.rows[+el.dataset.row].node); if (r.obj) select(r.obj.id, r.inner); }; });
  T.headBox.scrollTop = T.vscroll;
}
function removeTrack(tr) { const a = anim(); checkpoint('Remove track'); a.tracks = a.tracks.filter(x => x !== tr); P.selKeys = P.selKeys.filter(k => k.track !== tr.id); markDirty('anim'); }
function trackMenu(e, tr) {
  const a = anim();
  menu(e, [
    ['Insert key at the playhead', () => insertKeyAt(tr, P.time), 'K', false, false, 'key-round'],
    ...(tr.interp ? [null, ...INTERPS.map(([v, l]) => [`Interpolation: ${l}`, () => { checkpoint('Interpolation'); tr.interp = v; markDirty('anim'); }, '', false, tr.interp === v])] : []),
    ...(tr.update ? [null, ...UPDATES.map(([v, l]) => [`Update: ${l}`, () => { checkpoint('Update mode'); tr.update = v; markDirty('anim'); }, '', false, tr.update === v])] : []),
    ...(tr.interp ? [['Loop wrap', () => { checkpoint('Loop wrap'); tr.wrap = !tr.wrap; markDirty('anim'); }, '', false, tr.wrap]] : []), null,
    ['Edit path…', async () => { const r = await ask('Track path', [{ label: 'NodePath (Node/Child:property)', value: tr.path }]); if (r && r[0].trim()) { checkpoint('Track path'); tr.path = r[0].trim(); markDirty('anim'); } }, '', false, false, 'route'],
    ['Duplicate track', () => { checkpoint('Duplicate track'); const c = clone(tr); c.id = newId('tr'); a.tracks.splice(a.tracks.indexOf(tr) + 1, 0, c); markDirty('anim'); }, '', false, false, 'copy'],
    ['Copy track', () => { T.clipTracks = [clone(tr)]; toast('Track copied: Edit ▾ › Paste tracks puts it in another animation'); }, '', false, false, 'clipboard-copy'],
    ['Enabled', () => { checkpoint('Enable track'); tr.enabled = !tr.enabled; markDirty('anim'); }, '', false, tr.enabled], null,
    ['Remove track', () => removeTrack(tr), '', false, false, 'trash-2']]);
}

// ---------------------------------------------------------------- drawing
const KEYCOL = { value: '#d8d8d8', position_3d: '#e06a5a', rotation_3d: '#7fd37a', scale_3d: '#5b9cff', blend_shape: '#c38cff', bezier: '#e8c44a', method: '#56c1b8', audio: '#e8873a', animation: '#bfa226' };
export function draw() {
  const c = T.ctx; if (!c || !T.w) return; const W = T.w, H = T.h, a = anim(); c.clearRect(0, 0, W, H);
  const bg = css('--field') || '#1d1d1d', line = css('--line') || '#232323', muted = css('--muted') || '#a0a0a0', acc = css('--acc') || '#bfa226', text = css('--text') || '#e5e5e5', panel = css('--panel') || '#303030';
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  if (!a) return;
  T.vscroll = T.headBox.scrollTop;
  // length shading: time after the end of the animation is darker
  const xe = tx(a.length); if (xe < W) { c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(Math.max(0, xe), RULER, W, H); }
  // rows
  if (!T.bezier) {
    c.save(); c.beginPath(); c.rect(0, RULER, W, H - RULER); c.clip();
    T.rows.forEach((r, i) => {
      const y = RULER + i * RH - T.vscroll; if (y + RH < RULER || y > H) return;
      if (r.kind === 'node') { c.fillStyle = panel; c.fillRect(0, y, W, RH); return; }
      const tr = r.tr; c.fillStyle = i % 2 ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.04)'; c.fillRect(0, y, W, RH);
      if (T.focus === tr.id) { c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(0, y, W, RH); }
      c.strokeStyle = line; c.beginPath(); c.moveTo(0, y + RH - 0.5); c.lineTo(W, y + RH - 0.5); c.stroke();
      drawTrack(c, tr, y, W, tr.enabled ? KEYCOL[tr.type] : muted, acc, text);
    });
    c.restore();
  } else drawBezier(c, a, W, H, acc, muted, text, line);
  drawRuler(c, a, W, muted, text, line, panel);
  // playhead
  const xp = tx(P.time); if (xp >= -2 && xp <= W + 2) { c.strokeStyle = acc; c.lineWidth = 1.5; c.beginPath(); c.moveTo(xp, 0); c.lineTo(xp, H); c.stroke(); c.lineWidth = 1; c.fillStyle = acc; c.beginPath(); c.moveTo(xp - 6, 0); c.lineTo(xp + 6, 0); c.lineTo(xp + 6, 10); c.lineTo(xp, 16); c.lineTo(xp - 6, 10); c.fill(); }
  // box selection
  if (T.drag?.kind === 'box') { const d = T.drag; c.strokeStyle = acc; c.fillStyle = 'rgba(191,162,38,0.12)'; const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1); c.fillRect(x, y, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); c.strokeRect(x + 0.5, y + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); }
}
const isSel = (tr, k) => P.selKeys.some(s => s.track === tr.id && Math.abs(s.t - k.t) < 1e-6);
function drawTrack(c, tr, y, W, col, acc, text) {
  const cy = y + RH / 2, K = tr.keys;
  if (tr.type === 'audio' || tr.type === 'animation') {
    K.forEach((k, i) => { const x0 = tx(k.t), next = K[i + 1]?.t ?? Infinity; let len = tr.type === 'audio' ? Math.max(0.05, (k.end || 0) - (k.start || 0) || P.doc.assets[k.stream]?.meta?.duration || 1) : (animByName(k.anim)?.length || 0.2);
      len = Math.min(len, next - k.t); const x1 = tx(k.t + len); if (x1 < 0 || x0 > W) return; c.fillStyle = isSel(tr, k) ? acc : col; c.globalAlpha = 0.35; c.fillRect(x0, y + 3, Math.max(3, x1 - x0), RH - 6); c.globalAlpha = 1;
      c.fillStyle = text; c.font = '11px ' + (css('--font') || 'sans-serif'); c.fillText(tr.type === 'audio' ? (P.doc.assets[k.stream]?.name || '(no audio)') : (k.anim || '[stop]'), x0 + 4, cy + 4); diamond(c, x0, cy, isSel(tr, k) ? acc : col); });
    return;
  }
  // thin lines between keys show where values change
  c.strokeStyle = col; c.globalAlpha = 0.35; for (let i = 0; i < K.length - 1; i++) { const x0 = tx(K[i].t), x1 = tx(K[i + 1].t); if (x1 < 0 || x0 > W) continue; c.beginPath(); c.moveTo(x0, cy); c.lineTo(x1, cy); c.stroke(); } c.globalAlpha = 1;
  for (const k of K) { const x = tx(k.t); if (x < -8 || x > W + 8) continue; diamond(c, x, cy, isSel(tr, k) ? acc : col, k.e !== undefined && k.e !== 1);
    if (tr.type === 'method') { c.fillStyle = text; c.font = '11px sans-serif'; c.fillText((k.method || '?') + '()', x + 8, cy + 4); } }
}
function diamond(c, x, y, col, eased) { c.fillStyle = col; c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x + 6, y); c.lineTo(x, y + 6); c.lineTo(x - 6, y); c.closePath(); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.6)'; c.stroke(); if (eased) { c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(x - 1.5, y - 1.5, 3, 3); } }
function niceStep(pps) { const px = 80; const raw = px / pps; const steps = T.frames ? [1, 2, 5, 10, 15, 30, 60, 120, 300].map(f => f / fps()) : [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60]; return steps.find(s => s >= raw) || steps[steps.length - 1]; }
function drawRuler(c, a, W, muted, text, line, panel) {
  c.fillStyle = panel; c.fillRect(0, 0, W, RULER); c.strokeStyle = line; c.beginPath(); c.moveTo(0, RULER - 0.5); c.lineTo(W, RULER - 0.5); c.stroke();
  const st = niceStep(T.pps), t0 = Math.floor(T.scroll / st) * st; c.font = '11px ' + (css('--font') || 'sans-serif');
  for (let t = t0; tx(t) < W; t += st) { const x = Math.round(tx(t)) + 0.5; if (x < 0) continue; c.strokeStyle = muted; c.globalAlpha = 0.6; c.beginPath(); c.moveTo(x, RULER - 10); c.lineTo(x, RULER); c.stroke(); c.globalAlpha = 1; c.fillStyle = muted; c.fillText(fmtT(+t.toFixed(4)), x + 3, 12);
    const sub = st / 5; for (let k = 1; k < 5; k++) { const xs = Math.round(tx(t + sub * k)) + 0.5; c.globalAlpha = 0.35; c.beginPath(); c.moveTo(xs, RULER - 5); c.lineTo(xs, RULER); c.stroke(); c.globalAlpha = 1; } }
  const xe = tx(a.length); if (xe >= 0 && xe <= W) { c.strokeStyle = text; c.globalAlpha = 0.5; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(xe + 0.5, 0); c.lineTo(xe + 0.5, T.h); c.stroke(); c.setLineDash([]); c.globalAlpha = 1; }
}
// ---------------------------------------------------------------- Bezier curve editor
function bezTracks(a) { return a.tracks.filter(t => t.type === 'bezier' && T.rows.some(r => r.tr === t)); }
function bezRange(a) { let lo = Infinity, hi = -Infinity; for (const tr of bezTracks(a)) for (const k of tr.keys) { lo = Math.min(lo, k.v, k.v + k.in[1], k.v + k.out[1]); hi = Math.max(hi, k.v, k.v + k.in[1], k.v + k.out[1]); } if (!isFinite(lo)) { lo = 0; hi = 1; } if (hi - lo < 1e-3) { lo -= 0.5; hi += 0.5; } const m = (hi - lo) * 0.12; return [lo - m, hi + m]; }
function vy(v, R) { return RULER + 10 + (1 - (v - R[0]) / (R[1] - R[0])) * (T.h - RULER - 20); }
function yv(y, R) { return R[0] + (1 - (y - RULER - 10) / (T.h - RULER - 20)) * (R[1] - R[0]); }
function drawBezier(c, a, W, H, acc, muted, text, line) {
  const R = T.bezR = bezRange(a), list = bezTracks(a);
  c.strokeStyle = line; for (let i = 0; i <= 4; i++) { const v = R[0] + (R[1] - R[0]) * i / 4, y = vy(v, R); c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); c.fillStyle = muted; c.font = '10px sans-serif'; c.fillText(v.toFixed(2), 4, y - 2); }
  if (!list.length) { c.fillStyle = muted; c.font = '12px sans-serif'; c.fillText('No Bezier tracks here. Add Track ▾ › Bezier Curve Track, or right-click a track.', 14, RULER + 30); return; }
  const cols = ['#e8c44a', '#5b9cff', '#e06a5a', '#7fd37a', '#c38cff', '#56c1b8'];
  list.forEach((tr, ti) => {
    const col = cols[ti % cols.length], dim = T.focus && T.focus !== tr.id; c.globalAlpha = dim ? 0.3 : 1; c.strokeStyle = col; c.lineWidth = 2; c.beginPath();
    for (let x = 0; x <= W; x += 2) { const v = evalTrack({ ...tr, enabled: true }, xt(x), a.length, a.loop); const y = vy(v ?? 0, R); x ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); c.lineWidth = 1;
    if (!dim) for (const k of tr.keys) { const x = tx(k.t), y = vy(k.v, R);
      for (const h of ['in', 'out']) { const hx = tx(k.t + k[h][0]), hy = vy(k.v + k[h][1], R); c.strokeStyle = muted; c.beginPath(); c.moveTo(x, y); c.lineTo(hx, hy); c.stroke(); c.fillStyle = text; c.beginPath(); c.arc(hx, hy, 3.5, 0, 7); c.fill(); }
      c.fillStyle = isSel(tr, k) ? acc : col; c.fillRect(x - 4, y - 4, 8, 8); }
    c.globalAlpha = 1;
  });
}

// ---------------------------------------------------------------- mouse on the lanes
function rowAt(y) { const i = Math.floor((y - RULER + T.vscroll) / RH); return T.rows[i] || null; }
function keyAt(x, y) {
  const a = anim(); if (!a) return null;
  if (T.bezier) { const R = T.bezR; for (const tr of bezTracks(a)) { if (T.focus && T.focus !== tr.id) continue; for (const k of tr.keys) { for (const h of ['in', 'out']) if (Math.hypot(tx(k.t + k[h][0]) - x, vy(k.v + k[h][1], R) - y) < 6) return { tr, k, handle: h }; if (Math.hypot(tx(k.t) - x, vy(k.v, R) - y) < 7) return { tr, k }; } } return null; }
  const r = rowAt(y); if (!r || r.kind !== 'track') return null; let best = null, bd = 8;
  for (const k of r.tr.keys) { const d = Math.abs(tx(k.t) - x); if (d < bd) { bd = d; best = k; } } return best ? { tr: r.tr, k: best } : null;
}
function wireCanvas() {
  const cv = T.canvas;
  cv.addEventListener('pointerdown', (e) => {
    cv.focus(); const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; if (e.button === 1) { T.drag = { kind: 'pan', x, s: T.scroll, vy: y, vs: T.headBox.scrollTop }; cv.setPointerCapture(e.pointerId); return; }
    if (e.button !== 0) return; cv.setPointerCapture(e.pointerId);
    if (y < RULER) { T.drag = { kind: 'scrub' }; scrubTo(x, e.shiftKey); return; }
    const hit = keyAt(x, y);
    if (hit) {
      if (hit.handle) { checkpoint('Bezier handle'); T.drag = { kind: 'handle', hit }; return; }
      const s = isSel(hit.tr, hit.k); if (e.ctrlKey && s) { P.selKeys = P.selKeys.filter(q => !(q.track === hit.tr.id && Math.abs(q.t - hit.k.t) < 1e-6)); emit('keysel'); draw(); return; }
      if (!s) { if (!e.shiftKey && !e.ctrlKey) P.selKeys = []; P.selKeys.push({ track: hit.tr.id, t: hit.k.t }); emit('keysel'); }
      T.focus = hit.tr.id; T.drag = { kind: 'keys', x0: x, y0: y, moved: false, orig: P.selKeys.map(q => { const tr = trackById(q.track); return { tr, k: tr.keys[findKey(tr, q.t, 1e-6)] }; }).filter(o => o.k).map(o => ({ ...o, t: o.k.t, v: o.k.v })) };
      draw(); return;
    }
    if (!e.shiftKey && !e.ctrlKey) { P.selKeys = []; emit('keysel'); }
    T.drag = { kind: 'box', x0: x, y0: y, x1: x, y1: y, add: e.shiftKey || e.ctrlKey }; draw();
  });
  cv.addEventListener('pointermove', (e) => {
    const d = T.drag; if (!d) return; const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (d.kind === 'pan') { T.scroll = Math.max(0, d.s - (x - d.x) / T.pps); T.headBox.scrollTop = d.vs - (y - d.vy); draw(); return; }
    if (d.kind === 'scrub') { scrubTo(x, e.shiftKey); return; }
    if (d.kind === 'box') { d.x1 = x; d.y1 = y; draw(); return; }
    if (d.kind === 'handle') { const { tr, k, handle } = d.hit; const R = T.bezR; const dt = xt(x) - k.t, dv = yv(y, R) - k.v; k[handle] = handle === 'in' ? [Math.min(0, dt), dv] : [Math.max(0, dt), dv];
      const o = handle === 'in' ? 'out' : 'in'; if (k.mode !== 'free') { const L = k.mode === 'mirrored' ? Math.hypot(k[handle][0], k[handle][1]) : Math.hypot(k[o][0], k[o][1]); const ang = Math.atan2(-k[handle][1], -k[handle][0]); const ln = Math.hypot(...k[handle]) || 1; k[o] = [(-k[handle][0] / ln) * L, (-k[handle][1] / ln) * L]; void ang; }
      emit('keys'); emit('props'); draw(); return; }
    if (d.kind === 'keys') {
      if (!d.moved && Math.abs(x - d.x0) < 3 && Math.abs(y - d.y0) < 3) return; if (!d.moved) { checkpoint('Move keys'); d.moved = true; }
      let dt = (x - d.x0) / T.pps; const s = step(); if (s && !e.shiftKey && d.orig[0]) dt = snapTime(d.orig[0].t + dt, s) - d.orig[0].t;
      const minT = Math.min(...d.orig.map(o => o.t)); if (minT + dt < 0) dt = -minT;
      for (const o of d.orig) { o.k.t = +(o.t + dt).toFixed(6); if (T.bezier && o.tr.type === 'bezier') o.k.v = o.v + (yv(y, T.bezR) - yv(d.y0, T.bezR)); }
      const touched = new Set(d.orig.map(o => o.tr)); touched.forEach(sortKeys); P.selKeys = d.orig.map(o => ({ track: o.tr.id, t: o.k.t })); emit('keys'); emit('keysel'); draw();
    }
  });
  cv.addEventListener('pointerup', (e) => {
    const d = T.drag; T.drag = null; if (!d) return;
    if (d.kind === 'box') { const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      if (x1 - x0 < 3 && y1 - y0 < 3) { draw(); return; }
      const a = anim(); if (T.bezier) { for (const tr of bezTracks(a)) for (const k of tr.keys) { const x = tx(k.t), y = vy(k.v, T.bezR); if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && !isSel(tr, k)) P.selKeys.push({ track: tr.id, t: k.t }); } }
      else T.rows.forEach((r, i) => { if (r.kind !== 'track') return; const yy = RULER + i * RH - T.vscroll + RH / 2; if (yy < y0 || yy > y1) return; for (const k of r.tr.keys) { const x = tx(k.t); if (x >= x0 && x <= x1 && !isSel(r.tr, k)) P.selKeys.push({ track: r.tr.id, t: k.t }); } });
      emit('keysel'); draw(); return; }
    if (d.kind === 'keys' && d.moved) { markDirty('anim'); }
    if (d.kind === 'handle') markDirty('anim');
  });
  cv.addEventListener('dblclick', (e) => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; if (y < RULER || keyAt(x, y)) return; const row = rowAt(y); if (row?.kind === 'track') insertKeyAt(row.tr, snapIf(xt(x), e.shiftKey)); });
  cv.addEventListener('contextmenu', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; const hit = keyAt(x, y);
    if (hit && !isSel(hit.tr, hit.k)) { P.selKeys = [{ track: hit.tr.id, t: hit.k.t }]; emit('keysel'); draw(); }
    const row = rowAt(y), t = snapIf(xt(x), e.shiftKey);
    menu(e, [
      ...(row?.kind === 'track' ? [['Insert key here', () => insertKeyAt(row.tr, t), '', false, false, 'key-round']] : []),
      ['Duplicate selected keys', () => duplicateKeys(t), 'Ctrl+D', !P.selKeys.length, false, 'copy'], ['Copy keys', copyKeys, 'Ctrl+C', !P.selKeys.length, false, 'clipboard-copy'], ['Paste keys here', () => pasteKeys(t), 'Ctrl+V', !T.clip, false, 'clipboard-paste'],
      ['Delete selected keys', deleteKeys, 'Del', !P.selKeys.length, false, 'trash-2'], null,
      ...EASES.map(([v, l]) => [`Easing: ${l}`, () => setEasing(v), '', !P.selKeys.length]),
      ...(row?.kind === 'track' ? [null, ['Track options…', () => trackMenu(e, row.tr), '', false, false, 'settings-2']] : [])]); });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect();
    if (e.ctrlKey) { const t = xt(e.clientX - r.left); T.pps = Math.max(10, Math.min(2000, T.pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); T.scroll = Math.max(0, t - (e.clientX - r.left) / T.pps); paintBars(); }
    else if (e.shiftKey) T.scroll = Math.max(0, T.scroll + e.deltaY / T.pps); else { T.headBox.scrollTop += e.deltaY; } draw(); }, { passive: false });
  T.headBox.addEventListener('scroll', () => { T.vscroll = T.headBox.scrollTop; draw(); });
  cv.addEventListener('keydown', (e) => { const k = e.key.toLowerCase();
    if (e.key === 'Delete' || e.key === 'Backspace') { deleteKeys(); e.preventDefault(); e.stopPropagation(); }
    else if (e.ctrlKey && k === 'd') { duplicateKeys(P.time); e.preventDefault(); e.stopPropagation(); }
    else if (e.ctrlKey && k === 'c') { copyKeys(); e.stopPropagation(); } else if (e.ctrlKey && k === 'v') { pasteKeys(P.time); e.stopPropagation(); }
    else if (e.ctrlKey && k === 'a') { selectAllKeys(); e.preventDefault(); e.stopPropagation(); } });
}
const snapIf = (t, free) => Math.max(0, free || !step() ? t : snapTime(t, step()));
function scrubTo(x, free) { stop(); setTime(Math.max(0, snapIf(xt(x), free))); }

// ---------------------------------------------------------------- key operations
function keyObjs() { return P.selKeys.map(q => { const tr = trackById(q.track); const i = tr ? findKey(tr, q.t, 1e-6) : -1; return i >= 0 ? { tr, k: tr.keys[i] } : null; }).filter(Boolean); }
export function insertKeyAt(tr, t) {
  const a = anim(); checkpoint('Insert key');
  if (['method', 'audio', 'animation'].includes(tr.type)) { const prev = tr.keys[keyBefore(tr, t)]; setKey(tr, t, undefined, tr.type === 'method' ? { method: prev?.method || 'method_name', args: [] } : tr.type === 'audio' ? { stream: prev?.stream || Object.keys(P.doc.assets).find(id => P.doc.assets[id].kind === 'audio') || '', start: 0, end: 0 } : { anim: prev?.anim || anims().find(x => x !== a)?.name || '[stop]' }); }
  else { let v = evalTrack({ ...tr, enabled: true }, t, a.length, a.loop); if (v === null) { const pt = parseTrack(tr); v = pt ? effectiveValue({ obj: pt.obj, inner: pt.inner }, pt.prop) : 0; if (pt && pt.comp >= 0 && Array.isArray(v)) v = v[pt.comp]; if (tr.type === 'bezier' && typeof v !== 'number') v = 0; } setKey(tr, t, v ?? 0); }
  if (t > a.length) a.length = +t.toFixed(3); P.selKeys = [{ track: tr.id, t: +Math.max(0, t).toFixed(6) }]; markDirty('anim'); emit('keysel');
}
export function deleteKeys() { const ks = keyObjs(); if (!ks.length) return; checkpoint('Delete keys'); for (const { tr, k } of ks) tr.keys.splice(tr.keys.indexOf(k), 1); P.selKeys = []; markDirty('anim'); emit('keysel'); }
function copyKeys() { const ks = keyObjs(); if (!ks.length) return; const t0 = Math.min(...ks.map(o => o.k.t)); T.clip = ks.map(o => ({ track: o.tr.id, k: { ...clone(o.k), t: o.k.t - t0 } })); toast(`${ks.length} key${ks.length > 1 ? 's' : ''} copied`); }
function pasteKeys(t) { if (!T.clip) return; checkpoint('Paste keys'); const a = anim(); P.selKeys = []; for (const c of T.clip) { const tr = a.tracks.find(x => x.id === c.track) || (T.focus && a.tracks.find(x => x.id === T.focus)); if (!tr) continue; const nt = +(t + c.k.t).toFixed(6); const i = findKey(tr, nt); if (i >= 0) tr.keys.splice(i, 1); tr.keys.push({ ...clone(c.k), t: nt }); sortKeys(tr); P.selKeys.push({ track: tr.id, t: nt }); } markDirty('anim'); emit('keysel'); }
function duplicateKeys(t) { const ks = keyObjs(); if (!ks.length) return; copyKeys(); pasteKeys(Math.max(t, Math.max(...ks.map(o => o.k.t)) + (step() || 0.1))); }
function setEasing(v) { const ks = keyObjs(); if (!ks.length) return; checkpoint('Easing'); ks.forEach(o => { if ('e' in o.k || o.tr.type !== 'bezier') o.k.e = v; }); markDirty('anim'); emit('keysel'); }
function selectAllKeys() { const a = anim(); if (!a) return; P.selKeys = []; for (const r of T.rows) if (r.kind === 'track') for (const k of r.tr.keys) P.selKeys.push({ track: r.tr.id, t: k.t }); emit('keysel'); draw(); }
export function selectedKeyObjects() { return keyObjs(); }
async function scaleKeys() { const ks = keyObjs(); if (ks.length < 2) return toast('Select two or more keys first'); const r = await ask('Scale selected keys', [{ label: 'Scale (2 = twice as long, 0.5 = twice as fast)', type: 'number', value: 1, step: 0.1 }, { label: 'From', type: 'select', value: 'first', options: [{ value: 'first', label: 'the first selected key' }, { value: 'playhead', label: 'the playhead' }] }], 'Scale');
  if (!r) return; const f = +r[0]; if (!(f > 0)) return; const pivot = r[1] === 'playhead' ? P.time : Math.min(...ks.map(o => o.k.t)); checkpoint('Scale keys'); for (const o of ks) o.k.t = +Math.max(0, pivot + (o.k.t - pivot) * f).toFixed(6); new Set(ks.map(o => o.tr)).forEach(sortKeys); P.selKeys = ks.map(o => ({ track: o.tr.id, t: o.k.t })); markDirty('anim'); }
function editMenu(btn) {
  const n = P.selKeys.length, a = anim();
  menuAt(btn, [
    ['Copy keys', copyKeys, 'Ctrl+C', !n, false, 'clipboard-copy'], ['Paste keys at the playhead', () => pasteKeys(P.time), 'Ctrl+V', !T.clip, false, 'clipboard-paste'],
    ['Duplicate keys', () => duplicateKeys(P.time), 'Ctrl+D', !n, false, 'copy'], ['Delete keys', deleteKeys, 'Del', !n, false, 'trash-2'], ['Scale keys…', scaleKeys, '', n < 2, false, 'move-horizontal'],
    ['Select all keys', selectAllKeys, 'Ctrl+A', !a, false, 'square-dashed-mouse-pointer'], null,
    ['Go to the previous key', () => gotoKey(-1), ',', !a, false, 'chevron-left'], ['Go to the next key', () => gotoKey(1), '.', !a, false, 'chevron-right'], null,
    ['Paste tracks', () => { if (!T.clipTracks) return; checkpoint('Paste tracks'); for (const t of T.clipTracks) a.tracks.push({ ...clone(t), id: newId('tr') }); markDirty('anim'); }, '', !T.clipTracks || !a, false, 'clipboard-paste'],
    ['Optimize animation (remove keys that change nothing)', () => { checkpoint('Optimize'); let n = 0; a.tracks.forEach(t => n += optimizeTrack(t)); markDirty('anim'); toast(n ? `${n} key${n > 1 ? 's' : ''} removed` : 'Nothing to remove'); }, '', !a, false, 'sparkles'],
    ['Clean up (remove tracks of missing nodes)', () => { const bad = a.tracks.filter(t => !resolvePath(t.path).obj); if (!bad.length) return toast('Every track points at a node in the scene'); checkpoint('Clean up'); a.tracks = a.tracks.filter(t => !bad.includes(t)); markDirty('anim'); toast(`${bad.length} track${bad.length > 1 ? 's' : ''} removed`); }, '', !a, false, 'brush-cleaning']]);
}
export function gotoKey(dir) { const a = anim(); if (!a) return; let best = null; for (const tr of a.tracks) for (const k of tr.keys) { if (dir > 0 && k.t > P.time + 1e-6 && (best === null || k.t < best)) best = k.t; if (dir < 0 && k.t < P.time - 1e-6 && (best === null || k.t > best)) best = k.t; } if (best !== null) { stop(); setTime(best); } }

// ---------------------------------------------------------------- Add Track ▾ (choose the type, then the node, then the property)
function addTrackMenu(btn) {
  if (!anim()) return newAnimDialog();
  menuAt(btn, Object.entries(TRACK_TYPES).map(([type, d]) => [d.label, () => addTrackDialog(type), '', false, false, d.icon]));
}
function nodeChoices(type) {
  const out = []; const want3 = ['position_3d', 'rotation_3d', 'scale_3d'].includes(type);
  for (const o of P.doc.objects) {
    if (!(want3 && is2D(o)) && type !== 'blend_shape') out.push({ value: o.id + '|', label: objectPath(o) });
    const idx = innerIndex(o); if (idx) for (const [k, e] of idx) { if (type === 'blend_shape' ? !REST.blendNames(o, k).length : e.kind === 'skeleton') continue; if (want3 && e.kind === 'bone2d') continue; if (!want3 && type !== 'blend_shape' && type !== 'value' && type !== 'bezier' && e.kind === 'bone') continue; out.push({ value: o.id + '|' + k, label: objectPath(o) + '/' + k }); }
  }
  return out;
}
async function addTrackDialog(type) {
  const a = anim(); const nodes = nodeChoices(type); const T0 = TRACK_TYPES[type];
  if (!nodes.length) return toast(type === 'blend_shape' ? 'No mesh in the scene has blend shapes' : 'Add a node first (import a model or a picture)', 'warn');
  const selVal = P.sel ? P.sel.id + '|' + (P.sel.inner || '') : nodes[0].value;
  const r1 = await ask(`Add ${T0.label}`, [{ label: 'Node', type: 'select', value: nodes.some(n => n.value === selVal) ? selVal : nodes[0].value, options: nodes }], 'Next'); if (!r1) return;
  const [id, inner] = r1[0].split('|'); const t = { obj: obj(id), inner: inner || '' }; let path, vt;
  if (['position_3d', 'rotation_3d', 'scale_3d'].includes(type)) { path = nodePathOf(t); vt = T0.vt; }
  else if (type === 'blend_shape') { const names = REST.blendNames(t.obj, t.inner); const r2 = await ask('Blend shape', [{ label: 'Shape', type: 'select', value: names[0], options: names }], 'Add'); if (!r2) return; path = nodePathOf(t) + ':' + r2[0]; vt = 'float'; }
  else if (type === 'value' || type === 'bezier') {
    const props = propsOf(t).filter(p => !p.startsWith('blend:')); const opts = []; const D = (t.inner && REST.get(t.obj, t.inner)?.kind === 'bone2d') || (!t.inner && is2D(t.obj)) ? PROPS2D : PROPS3D;
    for (const p of props) { const d = D[p]; if (type === 'bezier') { const comps = d.vt === 'vec2' ? 'xy' : d.vt === 'vec3' ? 'xyz' : d.vt === 'color' ? 'rgba' : d.vt === 'float' ? ' ' : ''; for (const c of comps) opts.push({ value: c === ' ' ? p : p + ':' + c, label: c === ' ' ? d.label : `${d.label} ${c}` }); }
      else opts.push({ value: p, label: `${d.label} (${p})` }); }
    if (!t.inner && is2D(t.obj) && type === 'value') opts.push({ value: 'rotation_degrees', label: 'Rotation in degrees (rotation_degrees)' });
    const r2 = await ask(type === 'bezier' ? 'Bezier curve: which number?' : 'Property', [{ label: 'Property', type: 'select', value: opts[0]?.value, options: opts }, { label: 'or type a property path', value: '' }], 'Add'); if (!r2) return;
    const prop = (r2[1] || '').trim() || r2[0]; path = nodePathOf(t) + ':' + prop; const base = prop.split(':')[0]; vt = type === 'bezier' ? 'float' : (D[base]?.vt || 'float');
    if (prop === 'rotation_degrees') vt = 'float';
  } else path = nodePathOf(t);
  if (a.tracks.some(x => x.type === type && x.path === path)) return toast('This track is already there', 'warn');
  checkpoint('Add track'); const tr = newTrack(type, path, vt, { interp: SET.default_interp || 'linear' }); a.tracks.push(tr); T.focus = tr.id; markDirty('anim');
  if (type === 'bezier' || ['value', 'position_3d', 'rotation_3d', 'scale_3d', 'blend_shape'].includes(type)) insertKeyAt(tr, P.time);
}

// ---------------------------------------------------------------- Animation ▾
export async function newAnimDialog(name = 'new_animation') {
  const r = await ask('New animation', [{ label: 'Name', value: uniqueAnimName(name) }, { label: 'Length (seconds)', type: 'number', value: 1, step: 0.1, min: 0.001 }, { label: 'Loop', type: 'select', value: 'none', options: LOOPS.map(([value, label]) => ({ value, label })) }], 'Create');
  if (!r || !r[0].trim()) return; checkpoint('New animation'); const a = addAnim(r[0].trim(), { length: Math.max(0.001, +r[1] || 1), loop: r[2] }); if (!P.doc.autoplay && a.name !== 'RESET') P.doc.autoplay = null; setTime(0); markDirty('anim'); toast(`Animation “${a.name}” created`);
}
function animMenu(btn) {
  const a = anim();
  menuAt(btn, [
    ['New…', () => newAnimDialog(), '', false, false, 'plus'], ['Duplicate', () => { checkpoint('Duplicate animation'); duplicateAnim(a); markDirty('anim'); }, '', !a, false, 'copy'],
    ['Rename…', async () => { const r = await ask('Rename animation', [{ label: 'Name', value: a.name }], 'Rename'); if (!r || !r[0].trim() || r[0].trim() === a.name) return; const n = uniqueAnimName(r[0].trim()); checkpoint('Rename animation');
      for (const x of anims()) for (const tr of x.tracks) if (tr.type === 'animation') tr.keys.forEach(k => { if (k.anim === a.name) k.anim = n; }); if (P.doc.autoplay === a.name) P.doc.autoplay = n; renameTreeAnim(P.doc.tree, a.name, n); a.name = n; P.doc.current = n; markDirty('anim'); }, '', !a, false, 'pencil'],
    ['Manage animations…', async () => (await import('./animmanage.js')).manageAnimations(), '', false, false, 'list-checks'],
    ['Delete', async () => { if ((await choose(`Delete the animation “${a.name}”?`, 'Its tracks and keys go away (Ctrl+Z brings it back).', [['cancel', 'Cancel'], ['del', 'Delete', true]])) !== 'del') return; checkpoint('Delete animation'); P.doc.anims = P.doc.anims.filter(x => x !== a); if (P.doc.autoplay === a.name) P.doc.autoplay = null; P.doc.current = P.doc.anims[0]?.name || null; markDirty('anim'); }, '', !a, false, 'trash-2'], null,
    ['Autoplay on load', () => $('#tlAuto', T.root).click(), '', !a, !!a && P.doc.autoplay === a.name, 'circle-play'],
    ['Make RESET from the current pose', () => makeReset(), '', !a, false, 'rotate-ccw'], null,
    ['Frames per second…', async () => { const r = await ask('Frames per second', [{ label: 'Used to show time in frames and for the frame step (the game itself is not limited to it)', type: 'number', value: fps(), step: 1, min: 1 }]); if (r && +r[0] > 0) { checkpoint('FPS'); P.doc.fps = Math.round(+r[0]); markDirty('anim'); } }, '', false, false, 'gauge']]);
}
function makeReset() { const a = anim(); if (!a) return; checkpoint('RESET'); let reset = animByName('RESET'); if (!reset) { reset = { name: 'RESET', length: 0.001, loop: 'none', step: 0.05, tracks: [] }; P.doc.anims.unshift(reset); }
  for (const tr of a.tracks) { if (!('vt' in tr) || reset.tracks.some(x => x.path === tr.path && x.type === tr.type)) continue; const pt = parseTrack(tr); if (!pt) continue; const c = newTrack(tr.type, tr.path, tr.vt); let v = effectiveValue({ obj: pt.obj, inner: pt.inner }, pt.prop, null); if (pt.comp >= 0 && Array.isArray(v)) v = v[pt.comp]; if (v === null || v === undefined) continue; setKey(c, 0, v); reset.tracks.push(c); }
  markDirty('anim'); toast('RESET animation updated with the rest pose of every animated property'); }

// ---------------------------------------------------------------- playback (Godot's AnimationPlayer rules)
export function transport(what) {
  const a = anim(); if (!a) return;
  if (what === 'stop') { stop(); return; }
  if (what === 'start') { setTime(0); play(1); } else if (what === 'revend') { setTime(a.length); play(-1); } else if (what === 'play') { if (P.time >= a.length - 1e-6 && a.loop === 'none') setTime(0); play(1); } else if (what === 'rev') { if (P.time <= 1e-6 && a.loop === 'none') setTime(a.length); play(-1); }
}
export function togglePlay() { if (T.playing) stop(); else transport('play'); }
export function play(dir) { T.playing = true; T.dir = dir; T.last = performance.now(); paintBars(); emit('playing', true); requestAnimationFrame(tick); }
export function stop() { if (!T.playing) return; T.playing = false; paintBars(); emit('playing', false); }
function tick(now) {
  if (!T.playing) return; const a = anim(); if (!a) { stop(); return; }
  const dt = Math.min(0.1, (now - T.last) / 1000); T.last = now; const t0 = P.time; const r = advance(a, t0, dt, T.dir);
  if (r.flipped) T.dir = -T.dir;
  const ev = r.t < t0 && T.dir > 0 && a.loop === 'linear' ? [...crossedKeys(a, t0, a.length), ...crossedKeys(a, -1e-9, r.t)] : crossedKeys(a, t0, r.t);
  for (const x of ev) emit('anim-event', x);
  setTime(r.t); if (r.ended) { stop(); return; } requestAnimationFrame(tick);
}
export const isPlaying = () => T.playing;
export function zoomToFit() { const a = anim(); if (!a || !T.w) return; T.pps = Math.max(10, Math.min(2000, (T.w - 30) / Math.max(0.1, a.length))); T.scroll = 0; paintBars(); draw(); }
export const fpsOf = fps;
