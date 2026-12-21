// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Animation panel: Godot's AnimationPlayer editor (tracks, keys, easing,
// loop modes, autoplay, Bezier curves) with Blender-style navigation.
import { $, $$, h, esc, icon, menu, ask, toast, numField, confirmBox, clamp } from './ui.js';
import { bus, S, SET, setSetting } from './state.js';
import { P, node, NODE_TYPES, MESHES, checkpoint, markDirty, currentAnim, animById } from './doc.js';
import { TRACK_TYPES, PROPS, INTERP, UPDATE, LOOP, EASES, newAnimation, addTrack, findTrack, setKey, sortKeys, trackLabel, propsFor, bezierTargets, currentValueFor, sampleTrack, godotPath, clipNames } from './anim.js';
import { PL, setTime, setAnim, play, stop } from './player.js';
import { insertKey } from './edit.js';
import { select } from './viewport.js';

const ROW = 24, RULER = 26, PADL = 12;
let root, tb, namesEl, namesInner, wrap, cv, g, emptyEl;
let pps = 200, x0 = -0.05, scrollY = 0, bezierMode = false, rows = [], clip = null;
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim();

export function createTimeline(el) {
  root = h('<div class="tl" data-doc="timeline"></div>'); el.appendChild(root);
  tb = h('<div class="toolbar"></div>'); root.appendChild(tb);
  const body = h(`<div class="tl-body" style="--tl-names:${SET.timelineNames || 250}px"></div>`); root.appendChild(body);
  namesEl = h('<div class="tl-names"></div>');
  const pad = h(`<div class="tl-ruler-pad"><button class="flat" data-a="addtrack" data-tip="Add a track for the selected node: position, rotation, scale, any property or a Bezier curve." data-doc="tracks">${icon('plus')}Track</button><span class="grow"></span><span class="muted" data-a="count"></span></div>`);
  namesInner = h('<div class="inner"></div>');
  const namesScroll = h('<div style="position:absolute;top:26px;left:0;right:0;bottom:0;overflow:hidden"></div>'); namesScroll.appendChild(namesInner);
  namesEl.append(pad, namesScroll);
  wrap = h('<div class="tl-canvas-wrap"></div>'); cv = document.createElement('canvas'); wrap.appendChild(cv); g = cv.getContext('2d');
  emptyEl = h('<div class="tl-empty"></div>'); wrap.appendChild(emptyEl);
  body.append(namesEl, wrap);
  $('[data-a=addtrack]', pad).onclick = (e) => addTrackMenu(e.currentTarget);
  new ResizeObserver(() => { fitCanvas(); draw(); }).observe(wrap);
  bindCanvas(); bindNames();
  for (const ev of ['doc', 'doc-soft', 'anim', 'sel']) bus.on(ev, refresh);
  bus.on('project-loaded', () => { lastAnim = undefined; refresh(); });
  bus.on('time', draw); bus.on('playing', drawToolbar); bus.on('theme', draw); bus.on('keysel', draw);
  bus.on('settings', (k) => { if (k === 'advanced') refresh(); });
  refresh();
  return { onShow: () => { fitCanvas(); refresh(); } };
}
function fitCanvas() { const r = wrap.getBoundingClientRect(); cv.width = Math.max(1, r.width * devicePixelRatio); cv.height = Math.max(1, r.height * devicePixelRatio); }
let lastAnim = undefined;
export function refresh() {
  if (!root) return;
  if (S.anim !== lastAnim && cv.width > 1) { lastAnim = S.anim; fitView(); }   // a new animation shows whole
  drawToolbar(); buildRows(); drawNames(); draw();
}
export const isBezierMode = () => bezierMode;

// ---------- toolbar ----------
function drawToolbar() {
  const a = currentAnim();
  const pl = S.playing;
  tb.innerHTML = `
    <div class="seg">
      <button data-a="pbe" data-tip="Play backwards from the end." data-doc="playback">${icon('skip-back')}</button>
      <button data-a="pb" class="${pl < 0 ? 'on' : ''}" data-tip="Play backwards from here." data-doc="playback"><span style="display:inline-flex;transform:scaleX(-1)">${icon('play')}</span></button>
      <button data-a="stop" data-tip="Stop. Press again to go back to the start." data-sc="" data-doc="playback">${icon('square')}</button>
      <button data-a="p" class="${pl > 0 ? 'on' : ''}" data-tip="Play from here." data-sc="Space" data-doc="playback">${icon('play')}</button>
      <button data-a="ps" data-tip="Play from the start." data-sc="Shift+Space" data-doc="playback">${icon('skip-forward')}</button>
    </div>
    <input class="tl-time" data-a="time" value="${S.time.toFixed(3)}" data-tip="Playhead time in seconds. Type a value or drag." data-doc="playback">
    <span class="sep"></span>
    <button data-a="animmenu" data-tip="New, duplicate, rename or delete animations." data-doc="animations">${icon('film')}Animation ▾</button>
    <select data-a="anim" style="max-width:170px" data-tip="The animation shown in the timeline." data-doc="animations">${P.doc.animations.length ? P.doc.animations.map((x) => `<option value="${x.id}" ${x.id === S.anim ? 'selected' : ''}>${esc(x.name)}${P.doc.player.autoplay === x.id ? ' (autoplay)' : ''}</option>`).join('') : '<option>— none —</option>'}</select>
    <button data-a="auto" class="${a && P.doc.player.autoplay === a.id ? 'on' : ''}" ${a ? '' : 'disabled'} data-tip="Autoplay on load: Godot plays this animation as soon as the scene starts." data-doc="animations">${icon('zap')}</button>
    <span class="sep"></span>
    <span data-tip="Animation length in seconds." data-doc="animations">${icon('timer')}</span><input data-a="len" style="width:56px" ${a ? '' : 'disabled'} value="${a ? a.length : ''}" data-tip="Animation length in seconds." data-doc="animations">
    <button data-a="loop" ${a ? '' : 'disabled'} class="${a && a.loop !== 'none' ? 'on' : ''}" data-tip="Loop mode: ${a ? LOOP[a.loop] : ''}. Click to switch between no loop, loop and ping-pong." data-doc="animations">${icon(a?.loop === 'pingpong' ? 'arrow-left-right' : 'repeat')}${a ? LOOP[a.loop] : ''}</button>
    <span class="grow"></span>
    <button data-a="autokey" class="${SET.autoKey ? 'on' : ''}" data-tip="Auto-key: moving, rotating or changing a property writes a key at the playhead (like Blender's record button)." data-doc="keys" style="${SET.autoKey ? 'background:color-mix(in srgb, var(--danger) 70%, var(--panel2))' : ''}">${icon('circle-dot')}Auto-key</button>
    <button data-a="snap" class="${SET.snapAnim ? 'on' : ''}" data-tip="Snap keys and the playhead to the step." data-doc="timeline">${icon('magnet')}</button>
    <input data-a="step" style="width:52px" value="${a ? (SET.showFps ? +(1 / a.step).toFixed(2) : a.step) : ''}" ${a ? '' : 'disabled'} data-tip="${SET.showFps ? 'Frames per second' : 'Step in seconds'} for snapping." data-doc="timeline">
    <button data-a="fps" class="flat" data-tip="Show the step in seconds or frames per second." data-doc="timeline">${SET.showFps ? 'FPS' : 's'}</button>
    <button data-a="bez" class="adv ${bezierMode ? 'on' : ''}" data-tip="Bezier curve editor: shape the curves of Bezier tracks with handles." data-doc="bezier">${icon('spline')}Bezier</button>
    <button data-a="fit" class="flat icon" data-tip="Fit the whole animation in view." data-sc="Home" data-doc="timeline">${icon('maximize-2')}</button>`;
  const A = (k) => $(`[data-a=${k}]`, tb);
  A('pbe').onclick = () => play(-1, true); A('pb').onclick = () => play(-1); A('p').onclick = () => (S.playing > 0 ? stop() : play(1)); A('ps').onclick = () => play(1, true);
  A('stop').onclick = () => (S.playing ? stop() : setTime(0));
  numField(A('time'), { step: 0.01, min: 0, decimals: 3, onChange: (v) => setTime(v) });
  A('animmenu').onclick = (e) => animMenu(e.currentTarget);
  A('anim').onchange = (e) => { setAnim(e.target.value); fitView(); };
  A('auto').onclick = () => { checkpoint(); P.doc.player.autoplay = P.doc.player.autoplay === a.id ? null : a.id; markDirty('anim'); drawToolbar(); };
  numField(A('len'), { step: 0.1, min: 0.001, decimals: 3, onStart: () => checkpoint(), onChange: (v) => { a.length = v; if (S.time > v) setTime(v); draw(); }, onEnd: () => markDirty('anim') });
  A('loop').onclick = () => { checkpoint(); a.loop = { none: 'linear', linear: 'pingpong', pingpong: 'none' }[a.loop]; markDirty('anim'); };
  A('autokey').onclick = () => { setSetting('autoKey', !SET.autoKey); drawToolbar(); };
  A('snap').onclick = () => { setSetting('snapAnim', !SET.snapAnim); drawToolbar(); };
  numField(A('step'), { step: SET.showFps ? 1 : 0.01, min: SET.showFps ? 1 : 0.001, decimals: 4, onStart: () => checkpoint(), onChange: (v) => { a.step = SET.showFps ? 1 / Math.max(1, v) : v; draw(); }, onEnd: () => markDirty('anim') });
  A('fps').onclick = () => { setSetting('showFps', !SET.showFps); drawToolbar(); };
  A('bez').onclick = () => { bezierMode = !bezierMode; drawToolbar(); draw(); };
  A('fit').onclick = () => { fitView(); draw(); };
}
export function fitView() { const a = currentAnim(); const w = cv.width / devicePixelRatio - PADL * 2; const L = a ? a.length : 1; pps = clamp(w / Math.max(0.1, L * 1.04), 10, 5000); x0 = -0.02 * L; }

function animMenu(btn) {
  const a = currentAnim();
  menu({}, [
    ['New animation…', newAnimDialog, '', 0, 0, 'plus'],
    ['Duplicate', () => { checkpoint(); const c = JSON.parse(JSON.stringify(a)); const n = newAnimation(a.name + '_copy'); Object.assign(n, { ...c, id: n.id, name: n.name }); n.tracks.forEach((t) => (t.id = 't' + Math.random().toString(36).slice(2, 9))); markDirty(); setAnim(n.id); }, '', !a, 0, 'copy'],
    ['Rename…', async () => { const r = await ask('Rename animation', [{ key: 'n', label: 'Name', value: a.name }]); if (r?.n) { checkpoint(); a.name = r.n.replace(/[/:]/g, '_'); markDirty('anim'); drawToolbar(); } }, '', !a, 0, 'pencil'],
    ['Delete', async () => { if (await confirmBox(`Delete the animation "${a.name}"?`, 'Its tracks and keys go too. You can undo this with Ctrl+Z.', 'Delete')) { checkpoint(); P.doc.animations = P.doc.animations.filter((x) => x !== a); if (P.doc.player.autoplay === a.id) P.doc.player.autoplay = null; markDirty(); setAnim(null); } }, '', !a, 0, 'trash-2'],
    null,
    ['Autoplay on load', () => $('[data-a=auto]', tb).click(), '', !a, a && P.doc.player.autoplay === a.id, 'zap'],
    ['Delete all keys after the end', () => { checkpoint(); a.tracks.forEach((t) => (t.keys = t.keys.filter((k) => k.t <= a.length + 1e-6))); markDirty(); }, '', !a, 0, 'scissors'],
  ], { below: btn });
}
export async function newAnimDialog() {
  const r = await ask('New animation', [{ key: 'n', label: 'Name', value: P.doc.animations.length ? 'new_animation' : 'idle' }, { key: 'l', label: 'Length (s)', type: 'number', value: 1, min: 0.01, step: 0.1 }, { key: 'loop', label: 'Loop', type: 'select', value: 'linear', options: Object.entries(LOOP) }]);
  if (!r?.n) return;
  checkpoint(); const a = newAnimation(r.n.replace(/[/:]/g, '_')); a.length = r.l > 0 ? r.l : 1; a.loop = r.loop; markDirty(); setAnim(a.id); fitView(); refresh();
}

// ---------- rows ----------
function buildRows() {
  rows = []; const a = currentAnim(); if (!a) return;
  const order = []; for (const t of a.tracks) if (!order.includes(t.node)) order.push(t.node);
  for (const nid of order) {
    rows.push({ kind: 'group', node: nid });
    for (const t of a.tracks) if (t.node === nid) rows.push({ kind: 'track', track: t });
  }
}
function drawNames() {
  const a = currentAnim();
  $('[data-a=count]', namesEl).textContent = a ? `${a.tracks.length} track${a.tracks.length === 1 ? '' : 's'}` : '';
  namesInner.innerHTML = '';
  for (const r of rows) {
    if (r.kind === 'group') {
      const n = node(r.node); const t = NODE_TYPES[n?.type] || NODE_TYPES.Node3D;
      const ic = n?.type === 'MeshInstance3D' ? MESHES[n.props.mesh?.type]?.icon || 'box' : t.icon;
      const el = h(`<div class="tl-row group" data-node="${r.node}" data-tip="${esc(n ? 'Node ' + n.name + '. Click to select it.' : 'Missing node')}"><span class="${t.cls}">${icon(ic)}</span><span class="name">${esc(n?.name || '(missing)')}</span></div>`);
      namesInner.appendChild(el);
    } else {
      const t = r.track, T = TRACK_TYPES[t.type];
      const el = h(`<div class="tl-row track ${S.trackSel === t.id ? 'sel' : ''} ${t.enabled === false ? 'disabled' : ''}" data-track="${t.id}" data-tip="${esc(T.label)}: ${esc(godotPath(t))}" data-doc="tracks">
        <span class="${T.cls}">${icon(T.icon)}</span><span class="name">${esc(trackLabel(t))}</span>
        ${t.type !== 'bezier' && t.type !== 'animation' ? `<button data-b="interp" data-tip="Interpolation: ${esc(INTERP[t.interp])}. Click to change." data-doc="interpolation">${esc((INTERP[t.interp] || '').split(' ')[0])}</button>` : ''}
        ${t.type === 'value' ? `<button class="adv" data-b="update" data-tip="Update mode: ${esc(UPDATE[t.update])}. Continuous blends between keys, Discrete jumps at each key, Capture starts from the current value." data-doc="interpolation">${icon(t.update === 'discrete' ? 'git-commit-horizontal' : t.update === 'capture' ? 'locate-fixed' : 'activity')}</button>` : ''}
        ${t.type !== 'bezier' && t.type !== 'animation' ? `<button class="adv" data-b="wrap" data-tip="Loop wrap ${t.wrap !== false ? 'on' : 'off'}: when the animation loops, blend from the last key back to the first one." data-doc="interpolation" style="${t.wrap !== false ? 'color:var(--acc)' : ''}">${icon('repeat-1')}</button>` : ''}
        <button data-b="en" data-tip="${t.enabled === false ? 'Track off: click to turn it on.' : 'Turn this track off without deleting it.'}">${icon(t.enabled === false ? 'eye-off' : 'eye')}</button>
        <button data-b="del" data-tip="Delete this track and its keys.">${icon('x')}</button></div>`);
      namesInner.appendChild(el);
    }
  }
  namesInner.style.transform = `translateY(${-scrollY}px)`;
  // empty states
  if (!a) emptyEl.innerHTML = `<div>No animation yet.<br><button class="primary" data-a="new">${icon('plus')}New animation</button><br><span style="font-size:.92em">Or select a node and press <kbd>I</kbd> in the viewport: Diffuser creates one for you.</span></div>`;
  else if (!a.tracks.length) emptyEl.innerHTML = `<div>No tracks in <b>${esc(a.name)}</b> yet.<br>Select a node, move the playhead, then press the key icon next to a property in the Inspector,<br>press <kbd>I</kbd> in the viewport, or turn on <b>Auto-key</b> and move things.</div>`;
  else emptyEl.innerHTML = '';
  const nb = $('[data-a=new]', emptyEl); if (nb) nb.onclick = newAnimDialog;
}
function bindNames() {
  namesInner.addEventListener('click', (e) => {
    const g0 = e.target.closest('.group'); if (g0) { select([g0.dataset.node]); return; }
    const r = e.target.closest('.track'); if (!r) return;
    const a = currentAnim(); const t = a.tracks.find((x) => x.id === r.dataset.track); if (!t) return;
    const b = e.target.closest('button')?.dataset.b;
    if (b === 'interp') { menu(e, Object.entries(INTERP).map(([k, l]) => [l, () => { checkpoint(); t.interp = k; markDirty(); }, '', 0, t.interp === k])); return; }
    if (b === 'update') { menu(e, Object.entries(UPDATE).map(([k, l]) => [l, () => { checkpoint(); t.update = k; markDirty(); }, '', 0, t.update === k])); return; }
    if (b === 'wrap') { checkpoint(); t.wrap = t.wrap === false; markDirty(); return; }
    if (b === 'en') { checkpoint(); t.enabled = t.enabled === false; markDirty(); return; }
    if (b === 'del') { checkpoint(); a.tracks = a.tracks.filter((x) => x !== t); S.keySel = []; markDirty(); return; }
    S.trackSel = t.id; S.keySel = t.keys.length && e.detail === 2 ? t.keys.map((_, i) => ({ track: t.id, index: i })) : S.keySel; drawNames(); draw(); bus.emit('keysel');
  });
  namesInner.addEventListener('contextmenu', (e) => {
    const r = e.target.closest('.track'), gr = e.target.closest('.group'); const a = currentAnim(); if (!a) return;
    if (gr) { menu(e, [['Select node', () => select([gr.dataset.node]), '', 0, 0, 'mouse-pointer-2'], ['Delete all tracks of this node', () => { checkpoint(); a.tracks = a.tracks.filter((t) => t.node !== gr.dataset.node); S.keySel = []; markDirty(); }, '', 0, 0, 'trash-2']]); return; }
    if (!r) return; const t = a.tracks.find((x) => x.id === r.dataset.track);
    menu(e, [
      ['Insert key at playhead', () => { checkpoint(); setKey(t, snapT(S.time), currentValueFor(t, PL.ev)); markDirty(); }, 'I', 0, 0, 'key-round'],
      ['Select all keys', () => { S.keySel = t.keys.map((_, i) => ({ track: t.id, index: i })); bus.emit('keysel'); }, '', !t.keys.length, 0, 'square-dashed-mouse-pointer'],
      { sub: 'Interpolation', icon: 'spline', items: Object.entries(INTERP).map(([k, l]) => [l, () => { checkpoint(); t.interp = k; markDirty(); }, '', t.type === 'bezier', t.interp === k]) },
      null,
      ['Delete track', () => { checkpoint(); a.tracks = a.tracks.filter((x) => x !== t); S.keySel = []; markDirty(); }, '', 0, 0, 'trash-2'],
    ]);
  });
}
function addTrackMenu(btn) {
  const id = S.sel[S.sel.length - 1]; const n = id && node(id);
  if (!n || id === P.doc.scene.root) { toast('Select a node first (in the viewport or the Scene panel), then add a track for it.'); return; }
  const mk = (type, prop) => () => {
    checkpoint();
    const a = currentAnim() || (() => { const x = newAnimation('idle'); setAnim(x.id); return x; })();
    if (findTrack(a, n.id, type, prop)) { toast('That track already exists.'); return; }
    const t = addTrack(a, n.id, type, prop); setKey(t, snapT(S.time), currentValueFor(t, PL.ev)); S.trackSel = t.id; markDirty();
  };
  menu({}, [
    { head: 'Tracks for ' + n.name },
    [TRACK_TYPES.position_3d.label, mk('position_3d'), '', 0, 0, 'move-3d', TRACK_TYPES.position_3d.colour],
    [TRACK_TYPES.rotation_3d.label, mk('rotation_3d'), '', 0, 0, 'rotate-3d', TRACK_TYPES.rotation_3d.colour],
    [TRACK_TYPES.scale_3d.label, mk('scale_3d'), '', 0, 0, 'scale-3d', TRACK_TYPES.scale_3d.colour],
    { sub: 'Property Track', icon: 'key-round', items: propsFor(n).map(([k, d]) => [d.label + `  (${d.godot})`, mk('value', k)]) },
    ...(SET.advanced ? [{ sub: 'Bezier Curve Track', icon: 'spline', items: bezierTargets(n).map(([k, l]) => [l, mk('bezier', k)]) }] : []),
    ...(n.type === 'Instance' ? [[TRACK_TYPES.animation.label + (clipNames(n).length ? '' : ' (this file has no animations)'), mk('animation', 'animation'), '', !clipNames(n).length, 0, 'clapperboard', TRACK_TYPES.animation.colour]] : []),
  ], { below: btn });
}

// ---------- drawing ----------
const tx = (t) => PADL + (t - x0) * pps;      // css px
const xt = (x) => (x - PADL) / pps + x0;
function snapT(t) { const a = currentAnim(); return a && SET.snapAnim && a.step > 0 ? Math.round(t / a.step) * a.step : t; }
function niceStep() { const target = 70 / pps; const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120]; return steps.find((s) => s >= target) || 300; }
export function draw() {
  if (!g) return;
  const dpr = devicePixelRatio, W = cv.width / dpr, H = cv.height / dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const a = currentAnim();
  const C = { bg: css('panel'), alt: css('raised'), line: css('line'), text: css('text'), muted: css('muted'), acc: css('acc'), header: css('header'), sel: css('sel'), warn: '#f0c050' };
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  const L = a ? a.length : 1;
  // beyond-the-end shading
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(Math.max(0, tx(L)), RULER, W, H); g.fillRect(0, RULER, Math.max(0, tx(0)), H);
  // rows
  if (!bezierMode) rows.forEach((r, i) => {
    const y = RULER + i * ROW - scrollY; if (y > H || y + ROW < RULER) return;
    if (r.kind === 'group') { g.fillStyle = C.header; g.fillRect(0, y, W, ROW); }
    else if (r.track.id === S.trackSel) { g.fillStyle = C.sel; g.globalAlpha = 0.5; g.fillRect(0, y, W, ROW); g.globalAlpha = 1; }
    g.fillStyle = C.line; g.fillRect(0, y + ROW - 1, W, 1);
  });
  // grid lines
  const st = niceStep(); const sub = st / 5;
  g.lineWidth = 1;
  for (let t = Math.floor(xt(0) / sub) * sub; tx(t) < W; t += sub) {
    const x = Math.round(tx(t)) + 0.5; const major = Math.abs(t / st - Math.round(t / st)) < 1e-6;
    g.strokeStyle = major ? 'rgba(128,128,128,0.25)' : 'rgba(128,128,128,0.09)'; g.beginPath(); g.moveTo(x, RULER); g.lineTo(x, H); g.stroke();
  }
  if (bezierMode) drawBezier(W, H, C);
  else rows.forEach((r, i) => {
    if (r.kind !== 'track') return;
    const y = RULER + i * ROW - scrollY + ROW / 2; if (y < RULER || y > H + ROW) return;
    const t = r.track, col = TRACK_TYPES[t.type].colour;
    // a faint line between keys shows the easing
    if (t.keys.length > 1) { g.strokeStyle = col; g.globalAlpha = 0.25; g.lineWidth = 2; g.beginPath(); g.moveTo(tx(t.keys[0].t), y); g.lineTo(tx(t.keys[t.keys.length - 1].t), y); g.stroke(); g.globalAlpha = 1; }
    t.keys.forEach((k, ki) => {
      const x = tx(k.t); if (x < -10 || x > W + 10) return;
      const sel = S.keySel.some((s) => s.track === t.id && s.index === ki);
      g.save(); g.translate(x, y); g.rotate(Math.PI / 4);
      g.fillStyle = sel ? C.acc : col; g.strokeStyle = sel ? '#fff' : 'rgba(0,0,0,0.6)'; g.lineWidth = sel ? 2 : 1;
      const s = t.enabled === false ? 4 : 5.5; g.fillRect(-s, -s, s * 2, s * 2); g.strokeRect(-s, -s, s * 2, s * 2); g.restore();
      if (t.type === 'animation' && pps > 20) { g.fillStyle = C.text; g.font = '10px Inter, sans-serif'; g.fillText(String(k.v), x + 8, y + 4); }
      else if (t.type !== 'bezier' && (k.e ?? 1) !== 1 && pps > 60) { g.fillStyle = C.muted; g.font = '9px Inter, sans-serif'; g.fillText((k.e ?? 1) === 0 ? 'hold' : 'ease', x + 7, y - 4); }
    });
  });
  // ruler
  g.fillStyle = C.header; g.fillRect(0, 0, W, RULER); g.fillStyle = C.line; g.fillRect(0, RULER - 1, W, 1);
  g.fillStyle = C.muted; g.font = '11px Inter, "Segoe UI", sans-serif'; g.textBaseline = 'middle';
  for (let t = Math.max(0, Math.floor(xt(0) / st) * st); tx(t) < W; t += st) {
    const x = Math.round(tx(t)) + 0.5; g.fillRect(x, RULER - 8, 1, 7);
    const lab = SET.showFps && a ? Math.round(t / a.step) + '' : (+t.toFixed(3)) + (st >= 1 ? 's' : '');
    g.fillText(lab, x + 3, RULER / 2 - 1);
  }
  if (a) { const ex = tx(L); g.fillStyle = C.acc; g.globalAlpha = 0.8; g.fillRect(ex - 1, 0, 2, H); g.globalAlpha = 1; }
  // playhead
  const px = Math.round(tx(S.time)) + 0.5;
  g.strokeStyle = C.acc; g.lineWidth = 1.5; g.beginPath(); g.moveTo(px, RULER - 2); g.lineTo(px, H); g.stroke();
  g.fillStyle = C.acc; const lab = S.time.toFixed(2); const lw = g.measureText(lab).width + 10;
  g.beginPath(); g.roundRect(px - lw / 2, 3, lw, RULER - 8, 4); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(lab, px, RULER / 2 - 1); g.textAlign = 'left';
  if (box) { g.strokeStyle = C.acc; g.fillStyle = 'rgba(178,87,188,0.12)'; g.lineWidth = 1; g.fillRect(box.x, box.y, box.w, box.h); g.strokeRect(box.x + 0.5, box.y + 0.5, box.w, box.h); }
  const ti = $('[data-a=time]', tb); if (ti && document.activeElement !== ti) ti.value = S.time.toFixed(3);
}

// ---------- Bezier editor ----------
let bz = { vmin: -1, vmax: 1 };
function bezierTracks() { const a = currentAnim(); return a ? a.tracks.filter((t) => t.type === 'bezier') : []; }
function fitBezier(H) {
  const tr = bezierTracks(); let mn = Infinity, mx = -Infinity;
  for (const t of tr) for (const k of t.keys) { mn = Math.min(mn, k.v, k.v + k.in[1], k.v + k.out[1]); mx = Math.max(mx, k.v, k.v + k.in[1], k.v + k.out[1]); }
  if (!isFinite(mn)) { mn = -1; mx = 1; } if (mx - mn < 1e-3) { mn -= 1; mx += 1; }
  const pad = (mx - mn) * 0.15; bz = { vmin: mn - pad, vmax: mx + pad, H };
}
const vy = (v) => RULER + 10 + (1 - (v - bz.vmin) / (bz.vmax - bz.vmin)) * (bz.H - RULER - 20);
const yv = (y) => bz.vmin + (1 - (y - RULER - 10) / (bz.H - RULER - 20)) * (bz.vmax - bz.vmin);
function drawBezier(W, H, C) {
  if (!bzDrag) fitBezier(H);
  const tr = bezierTracks();
  if (!tr.length) { g.fillStyle = C.muted; g.font = '13px Inter, sans-serif'; g.textAlign = 'center'; g.fillText('No Bezier tracks. Add one with + Track ▸ Bezier Curve Track.', W / 2, H / 2); g.textAlign = 'left'; return; }
  // zero line + value labels
  g.fillStyle = C.muted; g.font = '10px Inter, sans-serif';
  for (let i = 0; i <= 4; i++) { const v = bz.vmin + (bz.vmax - bz.vmin) * i / 4; const y = vy(v); g.fillStyle = 'rgba(128,128,128,0.15)'; g.fillRect(0, y, W, 1); g.fillStyle = C.muted; g.fillText(v.toFixed(2), 4, y - 6); }
  const a = currentAnim();
  for (const t of tr) {
    const dim = S.trackSel && S.trackSel !== t.id; const col = TRACK_TYPES.bezier.colour;
    g.globalAlpha = dim ? 0.35 : 1; g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
    for (let x = 0; x <= W; x += 2) { const v = sampleTrack(t, xt(x), a); const y = vy(v); x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    t.keys.forEach((k, ki) => {
      const sel = S.keySel.some((s) => s.track === t.id && s.index === ki);
      const kx = tx(k.t), ky = vy(k.v);
      if (sel && !dim) for (const hd of ['in', 'out']) {
        const hx = tx(k.t + k[hd][0]), hy = vy(k.v + k[hd][1]);
        g.strokeStyle = C.text; g.globalAlpha = 0.7; g.lineWidth = 1; g.beginPath(); g.moveTo(kx, ky); g.lineTo(hx, hy); g.stroke();
        g.globalAlpha = 1; g.fillStyle = C.text; g.beginPath(); g.arc(hx, hy, 4, 0, 7); g.fill();
      }
      g.fillStyle = sel ? C.acc : col; g.strokeStyle = '#000'; g.lineWidth = 1; g.beginPath(); g.arc(kx, ky, sel ? 6 : 5, 0, 7); g.fill(); g.stroke();
    });
    g.globalAlpha = 1;
  }
}
function bezierHit(x, y) {
  const a = currentAnim(); if (!a) return null;
  for (const t of bezierTracks()) {
    if (S.trackSel && S.trackSel !== t.id) continue;
    for (let ki = 0; ki < t.keys.length; ki++) {
      const k = t.keys[ki]; const sel = S.keySel.some((s) => s.track === t.id && s.index === ki);
      if (sel) for (const hd of ['in', 'out']) if (Math.hypot(tx(k.t + k[hd][0]) - x, vy(k.v + k[hd][1]) - y) < 7) return { t, ki, handle: hd };
      if (Math.hypot(tx(k.t) - x, vy(k.v) - y) < 8) return { t, ki };
    }
  }
  return null;
}

// ---------- mouse ----------
let box = null, bzDrag = null;
function rowAt(y) { const i = Math.floor((y - RULER + scrollY) / ROW); return rows[i]; }
function keyAt(x, y) {
  const r = rowAt(y); if (!r || r.kind !== 'track') return null;
  const t = r.track; let best = null, bd = 8;
  t.keys.forEach((k, i) => { const d = Math.abs(tx(k.t) - x); if (d < bd) { bd = d; best = i; } });
  return best == null ? { track: t, index: -1 } : { track: t, index: best };
}
const isSel = (tid, i) => S.keySel.some((s) => s.track === tid && s.index === i);
function bindCanvas() {
  cv.addEventListener('mousedown', (e) => {
    const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
    const a = currentAnim();
    if (e.button === 1) { // middle-drag pans time
      e.preventDefault(); const sx = e.clientX, s0 = x0;
      const mv = (ev) => { x0 = s0 - (ev.clientX - sx) / pps; draw(); }; const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up); return;
    }
    if (e.button !== 0) return;
    if (y < RULER || !a) { // scrub
      const mv = (ev) => setTime(xt(ev.clientX - r.left), { snap: !ev.shiftKey }); mv(e);
      const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up); return;
    }
    if (bezierMode) return bezierDown(e, x, y, r);
    const hit = keyAt(x, y);
    if (hit && hit.index >= 0) {
      const t = hit.track;
      S.trackSel = t.id;
      if (e.shiftKey || e.ctrlKey) { if (isSel(t.id, hit.index)) S.keySel = S.keySel.filter((s) => !(s.track === t.id && s.index === hit.index)); else S.keySel.push({ track: t.id, index: hit.index }); }
      else if (!isSel(t.id, hit.index)) S.keySel = [{ track: t.id, index: hit.index }];
      bus.emit('keysel'); drawNames(); draw();
      // drag selected keys in time
      const start = xt(x); let moved = false; const orig = S.keySel.map((s) => { const tr = a.tracks.find((q) => q.id === s.track); return { tr, k: tr?.keys[s.index], t: tr?.keys[s.index]?.t }; }).filter((o) => o.k);
      const mv = (ev) => {
        let dt = xt(ev.clientX - r.left) - start;
        if (!moved && Math.abs(dt * pps) < 3) return;
        if (!moved) { checkpoint(); moved = true; }
        const anchor = orig.find((o) => o.k === t.keys[hit.index]) || orig[0];
        if (SET.snapAnim && a.step > 0 && !ev.shiftKey) dt = snapT(anchor.t + dt) - anchor.t;
        dt = Math.max(dt, -Math.min(...orig.map((o) => o.t)));
        orig.forEach((o) => (o.k.t = Math.round((o.t + dt) * 10000) / 10000));
        markDirty('doc-soft'); draw();
      };
      const up = () => {
        removeEventListener('mousemove', mv); removeEventListener('mouseup', up);
        if (moved) { // keys keep their identity after sorting; a key dropped on another replaces it
          const keep = new Set(orig.map((o) => o.k));
          for (const o of orig) o.tr.keys = o.tr.keys.filter((k) => keep.has(k) || !orig.some((q) => q.tr === o.tr && Math.abs(q.k.t - k.t) < 1e-4));
          orig.forEach((o) => sortKeys(o.tr));
          S.keySel = orig.map((o) => ({ track: o.tr.id, index: o.tr.keys.indexOf(o.k) })).filter((s) => s.index >= 0);
          markDirty();
        }
      };
      addEventListener('mousemove', mv); addEventListener('mouseup', up); return;
    }
    // empty space: box select, or a click that clears the selection and moves the playhead
    const sx = x, sy = y; let dragging = false;
    const mv = (ev) => {
      const cx = ev.clientX - r.left, cy = ev.clientY - r.top;
      if (!dragging && Math.hypot(cx - sx, cy - sy) > 4) dragging = true;
      if (dragging) { box = { x: Math.min(sx, cx), y: Math.min(sy, cy), w: Math.abs(cx - sx), h: Math.abs(cy - sy) }; draw(); }
    };
    const up = (ev) => {
      removeEventListener('mousemove', mv); removeEventListener('mouseup', up);
      if (dragging && box) {
        const t0 = xt(box.x), t1 = xt(box.x + box.w); const add = ev.shiftKey ? S.keySel.slice() : [];
        rows.forEach((rw, i) => { if (rw.kind !== 'track') return; const yc = RULER + i * ROW - scrollY + ROW / 2; if (yc < box.y || yc > box.y + box.h) return; rw.track.keys.forEach((k, ki) => { if (k.t >= t0 && k.t <= t1 && !add.some((s) => s.track === rw.track.id && s.index === ki)) add.push({ track: rw.track.id, index: ki }); }); });
        S.keySel = add; box = null; bus.emit('keysel'); draw();
      } else {
        const hitRow = rowAt(sy); if (hitRow?.kind === 'track') S.trackSel = hitRow.track.id;
        S.keySel = []; bus.emit('keysel'); drawNames(); setTime(xt(sx), { snap: true });
      }
    };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  });
  cv.addEventListener('dblclick', (e) => {
    if (bezierMode) return;
    const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; if (y < RULER) return;
    const rw = rowAt(y); if (rw?.kind !== 'track') return; const hit = keyAt(x, y); if (hit && hit.index >= 0) return;
    checkpoint(); const k = setKey(rw.track, snapT(xt(x)), currentValueFor(rw.track, PL.ev)); S.keySel = [{ track: rw.track.id, index: rw.track.keys.indexOf(k) }]; markDirty(); bus.emit('keysel');
  });
  cv.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; const a = currentAnim(); if (!a || y < RULER) return;
    const hit = bezierMode ? null : keyAt(x, y); const t = xt(x);
    if (hit && hit.index >= 0 && !isSel(hit.track.id, hit.index)) { S.keySel = [{ track: hit.track.id, index: hit.index }]; bus.emit('keysel'); draw(); }
    const rw = bezierMode ? null : rowAt(y);
    menu(e, [
      ...(rw?.kind === 'track' ? [['Insert key here', () => { checkpoint(); const k = setKey(rw.track, snapT(t), currentValueFor(rw.track, PL.ev)); S.keySel = [{ track: rw.track.id, index: rw.track.keys.indexOf(k) }]; markDirty(); bus.emit('keysel'); }, 'Double-click', 0, 0, 'key-round']] : []),
      ['Duplicate keys to playhead', duplicateKeys, 'Ctrl+D', !S.keySel.length, 0, 'copy-plus'],
      ['Copy keys', copyKeys, 'Ctrl+C', !S.keySel.length, 0, 'copy'],
      ['Paste keys at playhead', pasteKeys, 'Ctrl+V', !clip, 0, 'clipboard-paste'],
      { sub: 'Easing', icon: 'spline', items: EASES.map(([v, l]) => [l, () => setEase(v), '', !S.keySel.length]) },
      null,
      ['Delete keys', deleteKeys, 'Del', !S.keySel.length, 0, 'trash-2'],
    ]);
  });
  wrap.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect(); const x = e.clientX - r.left;
    if (e.ctrlKey || e.altKey) { const t = xt(x); pps = clamp(pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 8, 8000); x0 = t - (x - PADL) / pps; }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) x0 += (e.shiftKey ? e.deltaY : e.deltaX) / pps;
    else { const max = Math.max(0, rows.length * ROW - (r.height - RULER) + 20); scrollY = clamp(scrollY + e.deltaY * 0.5, 0, max); namesInner.style.transform = `translateY(${-scrollY}px)`; }
    draw();
  }, { passive: false });
  namesEl.addEventListener('wheel', (e) => { const r = cv.getBoundingClientRect(); const max = Math.max(0, rows.length * ROW - (r.height - RULER) + 20); scrollY = clamp(scrollY + e.deltaY * 0.5, 0, max); namesInner.style.transform = `translateY(${-scrollY}px)`; draw(); }, { passive: true });
}
function bezierDown(e, x, y, r) {
  const hit = bezierHit(x, y); const a = currentAnim();
  if (!hit) { S.keySel = []; bus.emit('keysel'); draw(); return; }
  const { t, ki, handle } = hit; const k = t.keys[ki];
  S.trackSel = t.id;
  if (!handle) { if (!isSel(t.id, ki)) S.keySel = [{ track: t.id, index: ki }]; bus.emit('keysel'); drawNames(); }
  let moved = false;
  bzDrag = true;
  const mv = (ev) => {
    const cx = ev.clientX - r.left, cy = ev.clientY - r.top;
    if (!moved) { checkpoint(); moved = true; }
    if (handle) {
      const other = handle === 'in' ? 'out' : 'in';
      let dt = xt(cx) - k.t, dv = yv(cy) - k.v;
      dt = handle === 'in' ? Math.min(0, dt) : Math.max(0, dt);
      k[handle] = [dt, dv];
      if (k.mode === 'balanced' || k.mode === 'mirrored') {
        const len = k.mode === 'mirrored' ? Math.hypot(dt * pps, (vy(k.v + dv) - vy(k.v))) : Math.hypot(k[other][0] * pps, vy(k.v + k[other][1]) - vy(k.v));
        const ang = Math.atan2(vy(k.v + dv) - vy(k.v), dt * pps);
        const ox = -Math.cos(ang) * len, oy = -Math.sin(ang) * len;
        k[other] = [ox / pps, yv(vy(k.v) + oy) - k.v];
        if (other === 'in') k.in[0] = Math.min(0, k.in[0]); else k.out[0] = Math.max(0, k.out[0]);
      }
    } else {
      let nt = xt(cx); if (SET.snapAnim && a.step > 0 && !ev.shiftKey) nt = snapT(nt);
      k.t = Math.max(0, Math.round(nt * 10000) / 10000); k.v = Math.round(yv(cy) * 10000) / 10000;
    }
    markDirty('doc-soft'); draw();
  };
  const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); bzDrag = null; if (moved) { sortKeys(t); S.keySel = [{ track: t.id, index: t.keys.indexOf(k) }]; markDirty(); } };
  addEventListener('mousemove', mv); addEventListener('mouseup', up);
}

// ---------- key commands (also used by app.js shortcuts and the Inspector) ----------
function selectedKeys() { const a = currentAnim(); if (!a) return []; return S.keySel.map((s) => { const t = a.tracks.find((x) => x.id === s.track); return t && t.keys[s.index] ? { t, k: t.keys[s.index] } : null; }).filter(Boolean); }
export function deleteKeys() {
  const sk = selectedKeys(); if (!sk.length) return false;
  checkpoint(); for (const { t, k } of sk) t.keys = t.keys.filter((x) => x !== k);
  S.keySel = []; markDirty(); bus.emit('keysel'); return true;
}
export function copyKeys() { const sk = selectedKeys(); if (!sk.length) return; const t0 = Math.min(...sk.map((o) => o.k.t)); clip = sk.map(({ t, k }) => ({ track: t.id, node: t.node, type: t.type, prop: t.prop, k: JSON.parse(JSON.stringify({ ...k, t: k.t - t0 })) })); toast(`Copied ${clip.length} key${clip.length > 1 ? 's' : ''}.`); }
export function pasteKeys() {
  const a = currentAnim(); if (!a || !clip) return; checkpoint(); const sel = [];
  for (const c of clip) {
    let t = a.tracks.find((x) => x.id === c.track) || findTrack(a, c.node, c.type, c.prop);
    if (!t && node(c.node)) t = addTrack(a, c.node, c.type, c.prop); if (!t) continue;
    const k = setKey(t, snapT(S.time + c.k.t), JSON.parse(JSON.stringify(c.k.v)), { ...(c.k.e !== undefined ? { e: c.k.e } : {}), ...(c.k.in ? { in: c.k.in.slice(), out: c.k.out.slice(), mode: c.k.mode } : {}) });
    sel.push({ track: t.id, index: t.keys.indexOf(k) });
  }
  S.keySel = sel; markDirty(); bus.emit('keysel');
}
export function duplicateKeys() { if (!S.keySel.length) return; copyKeys(); pasteKeys(); }
function setEase(v) { const sk = selectedKeys(); if (!sk.length) return; checkpoint(); sk.forEach(({ t, k }) => { if (t.type !== 'bezier') k.e = v; }); markDirty(); }
export function selectAllKeys() { const a = currentAnim(); if (!a) return; S.keySel = a.tracks.flatMap((t) => t.keys.map((_, i) => ({ track: t.id, index: i }))); bus.emit('keysel'); draw(); }
export function nudgeTime(dir) { const a = currentAnim(); setTime(S.time + dir * (a?.step || 0.1)); }
