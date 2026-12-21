// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Whisk - "Animation" workspace: an AnimationPlayer-like panel (like Godot's): animations of the piece, tracks per part property, keyframes on a timeline.
// The viewport shows the pose at the playhead; with Auto-key on, moving / rotating / scaling a part writes a key at the playhead instead of moving its rest pose.
import * as THREE from '../vendor/three.module.js';
import { partMatrix } from './geom.js';
import { ic } from './icons.js';
import { PROPS, EASES, ANIM_PRESETS, newAnim, animsOf, trackOf, offsets, poseMatrix, offsetsFromMatrix, setKey, evalTrack, localTime, applyPreset, sortKeys } from './anim.js';

let D = null;
export const AS = { active: false, playing: false, t: 0, cur: null, autokey: true, sel: null /* {track, key} */, snap: 0.1, zoom: 1, last: 0 };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const piece = () => D.ED.piece;
export function curAnim() { const a = animsOf(piece()); let x = a.find(z => z.id === AS.cur); if (!x && a.length) { x = a.find(z => z.autoplay) || a[0]; AS.cur = x.id; } return x || null; }
const r3 = (v) => +(+v).toFixed(3);

export function initAnim(deps) { D = deps;
  D.E.setPoseHooks({ active: () => AS.active, keying: () => AS.active && AS.autokey,
    matrix: (part) => { const a = curAnim(); return a ? poseMatrix(part, offsets(a, part.id, AS.t)) : null; },
    write: (part, N, kind) => { if (!AS.autokey) return false; let a = curAnim(); if (!a) { a = ensureAnim(); }
      const prop = kind === 'rotate' ? 'rot' : kind === 'scale' ? 'scl' : 'pos'; const tr = trackOf(a, part.id, prop); const near = tr && tr.keys.length ? evalTrack(tr, localTime(a, AS.t)) : null;
      const o = offsetsFromMatrix(part, N, prop === 'rot' ? near : null); setKey(a, part.id, prop, snapT(AS.t), o[prop]); renderSoon(); return true; } });
  D.E.onFrame((t) => tick()); }
function ensureAnim() { const p = piece(); p.anims = p.anims || []; const a = newAnim('idle'); p.anims.push(a); AS.cur = a.id; return a; }
const snapT = (t) => AS.snap ? Math.round(t / AS.snap) * AS.snap : t;
// frame hook: advance the playhead and pose the meshes
function tick() { D.E.setAnimating(AS.active && AS.playing); if (!AS.active || !piece()) return; const a = curAnim(); const now = performance.now(); const dt = AS.last ? (now - AS.last) / 1000 : 0; AS.last = now;
  if (AS.playing && a) { AS.t += dt; if (!a.loop && AS.t >= a.length) { AS.t = a.length; AS.playing = false; renderSoon(); } else if (a.loop) AS.t = AS.t % Math.max(0.01, a.length); updateHead(); }
  const { meshes } = D.E.ctx(); const dragging = new Set(D.E.draggedIds());
  for (const p of piece().parts) { const m = meshes.get(p.id); if (!m || (dragging.has(p.id))) continue; m.matrix.copy(a ? poseMatrix(p, offsets(a, p.id, AS.t)) : partMatrix(p)); m.matrixWorldNeedsUpdate = true; }
  D.E.updateHelpers && D.E.updateHelpers(); if (AS.t !== AS.lastPosed) { AS.lastPosed = AS.t; D.E.refreshGizmo(); D.E.invalidate(); } }
export function setActive(on) { AS.active = on; AS.playing = false; AS.last = 0; const el = $('#animWS'); if (el) el.classList.toggle('open', on);
  if (!on && piece()) { const { meshes } = D.E.ctx(); for (const p of piece().parts) { const m = meshes.get(p.id); if (m) m.matrix.copy(partMatrix(p)); } }
  D.E.resize(); if (on) render(); D.E.setMode && D.E.setMode(D.ED.mode); }
let rT = null; function renderSoon() { clearTimeout(rT); rT = setTimeout(render, 60); }

// ---------------- panel ----------------
const PX = () => 160 * AS.zoom; // pixels per second
export function render() { const el = $('#animWS'); if (!el || !AS.active) return; const p = piece(); const list = animsOf(p); const a = curAnim(); const parts = new Map((p?.parts || []).map(x => [x.id, x]));
  const sel = D.E.selectedParts(); const L = a ? a.length : 2; const W = Math.max(400, L * PX() + 40);
  const tracks = a ? a.tracks.filter(t => parts.has(t.part)) : [];
  el.innerHTML = `<div class="an-bar">
    <select id="anSel" title="Animation of this piece">${list.map(x => `<option value="${x.id}" ${a && x.id === a.id ? 'selected' : ''}>${D.esc(x.name)}${x.autoplay ? ' ★' : ''}</option>`).join('') || '<option>(none)</option>'}</select>
    <button id="anNew" title="New animation">＋</button><button id="anMore" title="Rename, duplicate, delete">⋯</button>
    <span class="sep"></span><button id="anStart" class="icb" title="Go to start (Home)">${ic('skip-back', 15)}</button><button id="anPlay" class="icb ${AS.playing ? 'on' : ''}" title="Play / pause (Space)">${ic(AS.playing ? 'pause' : 'play', 15)}</button><button id="anStop" class="icb" title="Stop and go back to the rest pose">${ic('square', 15)}</button>
    <span class="time" id="anTime">${AS.t.toFixed(2)} s</span>
    <span class="sep"></span>${a ? `<label title="Length of the animation (seconds)">Length <input type="number" id="anLen" step="0.1" min="0.1" value="${a.length}"></label>
    <label class="chk" title="Loop: play again from the start (idle animations usually loop)"><input type="checkbox" id="anLoop" ${a.loop ? 'checked' : ''}> Loop</label>
    <label class="chk" title="Autoplay: this is the animation exported for the piece (MeshLibrary items play it forever)"><input type="checkbox" id="anAuto" ${a.autoplay ? 'checked' : ''}> Autoplay</label>` : ''}
    <span class="sep"></span><button id="anKey" class="${AS.autokey ? 'rec on' : 'rec'}" title="Auto-key: moving / rotating / scaling a part writes a keyframe at the playhead (instead of moving the part itself)">${ic('circle-dot', 14)} Auto-key</button>
    <label title="Keys snap to this time step">Snap <select id="anSnap">${[[0, 'off'], [0.05, '0.05 s'], [0.1, '0.1 s'], [0.25, '0.25 s'], [0.5, '0.5 s']].map(([v, n]) => `<option value="${v}" ${v === AS.snap ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="spacer"></div><button id="anPreset" title="One-click idle animations for the selected parts">Presets ▾</button><button id="anTrack" title="Add a track for the selected part(s)">＋ Track ▾</button>
    <button id="anIns" class="icb" title="Insert keys for the selected parts at the playhead (I)">${ic('key', 14)}<span>Key</span></button></div>
   <div class="an-body"><div class="an-names"><div class="an-rh">${sel.length ? D.esc(sel.length === 1 ? (sel[0].name || 'part') : sel.length + ' parts') + ' selected' : 'Tracks'}</div>
     ${tracks.map(t => `<div class="an-tn ${sel.some(s => s.id === t.part) ? 'hl' : ''}" data-tr="${t.id}"><span>${D.esc(parts.get(t.part).name || 'part')}</span><em>${PROPS[t.prop].name}</em><a data-tk="${t.id}" title="Key this track at the playhead">◆</a><a data-tx="${t.id}" title="Delete track">×</a></div>`).join('')
       || `<div class="muted an-empty">${a ? 'No tracks yet. Select a part, then ▸ Presets for a ready-made idle animation, or move it with Auto-key on (G / R / S or the gizmo) to record keys.' : 'This piece has no animation. ＋ makes one (“idle”).'}</div>`}</div>
     <div class="an-tl" id="anTl"><div class="an-inner" style="width:${W}px"><div class="an-ruler" id="anRuler">${ruler(L)}</div>
       ${tracks.map(t => `<div class="an-row ${sel.some(s => s.id === t.part) ? 'hl' : ''}" data-row="${t.id}">${t.keys.map((k, i) => `<i class="kf ${k.ease} ${AS.sel && AS.sel.track === t.id && AS.sel.key === i ? 'on' : ''}" data-kt="${t.id}" data-ki="${i}" style="left:${k.t * PX() + 10}px" title="${k.t}s · ${k.v.map(v => r3(v)).join(', ')} ${PROPS[t.prop].unit} · ${k.ease}"></i>`).join('')}</div>`).join('')}
       ${a ? `<div class="an-end" style="left:${L * PX() + 10}px"></div>` : ''}<div class="an-head" id="anHead" style="left:${AS.t * PX() + 10}px"></div></div></div>
     <div class="an-key">${keyPanel(a, parts)}</div></div>`;
  wire(el, a, parts); }
function ruler(L) { let s = ''; const step = AS.zoom >= 1.5 ? 0.1 : 0.25; for (let t = 0; t <= L + 1e-6 + 1; t += step) { const major = Math.abs(t - Math.round(t)) < 1e-6 || (step < 0.25 && Math.abs(t * 2 - Math.round(t * 2)) < 1e-6);
  s += `<b class="${major ? 'mj' : ''}" style="left:${t * PX() + 10}px">${major ? r3(t) : ''}</b>`; } return s; }
function keyPanel(a, parts) { const S = AS.sel; const tr = a && S ? a.tracks.find(t => t.id === S.track) : null; const k = tr && tr.keys[S.key];
  if (!k) return `<div class="muted">Click a key ◆ to edit it.<br>Drag keys to move them in time, Delete removes the selected key.<br><br>Values are <b>offsets</b> from the part's own position / rotation / scale, so you can still move the part later.</div>`;
  const P = PROPS[tr.prop]; return `<div class="sect sm">${D.esc(parts.get(tr.part)?.name || 'part')} · ${P.name}</div>
   <label class="num wide"><span>Time (s)</span><input type="number" step="0.05" id="kT" value="${k.t}"></label>
   <div class="grid3">${['X', 'Y', 'Z'].map((ax, i) => `<label class="num"><span>${ax}</span><input type="number" step="${P.step}" data-kv="${i}" value="${r3(k.v[i])}"></label>`).join('')}</div>
   <label class="num wide"><span>To next key</span><select id="kE">${EASES.map(([v, n]) => `<option value="${v}" ${v === k.ease ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
   <div class="row"><button id="kDel">Delete key</button><button id="kDup" title="Copy this key to the end of the animation (closes a loop)">Copy to end</button></div>`; }
function updateHead() { const h = $('#anHead'); if (h) h.style.left = (AS.t * PX() + 10) + 'px'; const tm = $('#anTime'); if (tm) tm.textContent = AS.t.toFixed(2) + ' s'; }
function changed() { D.scheduleSave(); D.E.emit('changed'); render(); }
function wire(el, a, parts) {
  el.onkeydown = (e) => { if (e.target.matches('input, select')) e.stopPropagation(); };
  $('#anSel').onchange = (e) => { AS.cur = e.target.value; AS.sel = null; render(); };
  $('#anNew').onclick = async () => { const nm = await D.promptBox('Name of the new animation', animsOf(piece()).length ? 'anim' + (animsOf(piece()).length + 1) : 'idle'); if (!nm) return; D.E.pushUndo(); const p = piece(); p.anims = p.anims || [];
    const an = newAnim(nm); if (p.anims.some(x => x.autoplay)) an.autoplay = false; p.anims.push(an); AS.cur = an.id; changed(); };
  $('#anMore').onclick = (e) => { if (!a) return; D.menu(e, [['Rename…', async () => { const nm = await D.promptBox('Rename animation', a.name); if (nm) { a.name = nm; changed(); } }],
    ['Duplicate', () => { D.E.pushUndo(); const c = JSON.parse(JSON.stringify(a)); c.id = 'an_' + Date.now().toString(36); c.name = a.name + '_copy'; c.autoplay = false; piece().anims.push(c); AS.cur = c.id; changed(); }],
    ['Delete', async () => { if (!await D.confirmBox(`Delete animation “${a.name}”?`)) return; D.E.pushUndo(); piece().anims = piece().anims.filter(x => x !== a); AS.cur = null; AS.sel = null; changed(); }]]); };
  $('#anStart').onclick = () => { AS.t = 0; updateHead(); }; $('#anPlay').onclick = () => togglePlay(); $('#anStop').onclick = () => { AS.playing = false; AS.t = 0; render(); };
  $('#anKey').onclick = () => { AS.autokey = !AS.autokey; render(); };
  $('#anSnap').onchange = (e) => { AS.snap = +e.target.value; };
  if (a) { $('#anLen').onchange = (e) => { a.length = Math.max(0.1, +e.target.value || 1); changed(); }; $('#anLoop').onchange = (e) => { a.loop = e.target.checked; changed(); };
    $('#anAuto').onchange = (e) => { piece().anims.forEach(x => x.autoplay = false); a.autoplay = e.target.checked; changed(); }; }
  $('#anPreset').onclick = (e) => { const sel = D.E.selectedParts(); D.menu(e, [['— for the selected part' + (sel.length > 1 ? 's' : '') + ' —', null, '', true], ...Object.entries(ANIM_PRESETS).map(([k, p]) => [p.name, () => {
    if (!sel.length) return D.toast('Select one or more parts first', 'warn'); D.E.pushUndo(); const an = curAnim() || ensureAnim(); applyPreset(an, sel.map(x => x.id), k); changed(); AS.playing = true; render(); }])]); };
  $('#anTrack').onclick = (e) => { const sel = D.E.selectedParts(); D.menu(e, Object.entries(PROPS).map(([k, P]) => [P.name + ' track', () => { if (!sel.length) return D.toast('Select a part first', 'warn'); D.E.pushUndo(); const an = curAnim() || ensureAnim();
    for (const s of sel) { const tr = trackOf(an, s.id, k, true); if (!tr.keys.length) tr.keys.push({ t: 0, v: P.rest.slice(), ease: 'smooth' }); } changed(); }])); };
  $('#anIns').onclick = () => insertKeys();
  $$('[data-tk]', el).forEach(b => b.onclick = (e) => { e.stopPropagation(); const tr = a.tracks.find(t => t.id === b.dataset.tk); D.E.pushUndo(); setKey(a, tr.part, tr.prop, snapT(AS.t), evalTrack(tr, localTime(a, AS.t))); changed(); });
  $$('[data-tx]', el).forEach(b => b.onclick = (e) => { e.stopPropagation(); D.E.pushUndo(); a.tracks = a.tracks.filter(t => t.id !== b.dataset.tx); AS.sel = null; changed(); });
  $$('.an-tn', el).forEach(r => r.onclick = () => { const tr = a.tracks.find(t => t.id === r.dataset.tr); if (tr) D.E.setSelection([tr.part]); });
  // timeline: click / drag on the ruler or an empty row = move the playhead; drag a key = retime it
  const tl = $('#anTl', el); const tAt = (x) => Math.max(0, (x - tl.getBoundingClientRect().left + tl.scrollLeft - 10) / PX());
  tl.onpointerdown = (e) => { const kf = e.target.closest('.kf'); if (kf) { e.preventDefault(); const tr = a.tracks.find(t => t.id === kf.dataset.kt); const k = tr.keys[+kf.dataset.ki]; AS.sel = { track: tr.id, key: +kf.dataset.ki }; D.E.pushUndo(); let moved = false;
      const mv = (ev) => { moved = true; k.t = r3(Math.min(a.length, snapT(tAt(ev.clientX)))); kf.style.left = (k.t * PX() + 10) + 'px'; };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); sortKeys(tr); AS.sel.key = tr.keys.indexOf(k); if (!moved) AS.t = k.t; changed(); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); return; }
    e.preventDefault(); AS.playing = false; const set = (ev) => { AS.t = Math.min(a ? a.length : 10, snapT(tAt(ev.clientX))); updateHead(); }; set(e);
    const up = () => { window.removeEventListener('pointermove', set); window.removeEventListener('pointerup', up); }; window.addEventListener('pointermove', set); window.addEventListener('pointerup', up); };
  tl.onwheel = (e) => { if (!e.ctrlKey) return; e.preventDefault(); AS.zoom = Math.max(0.4, Math.min(4, AS.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); render(); };
  // key panel
  const S = AS.sel; const tr = a && S ? a.tracks.find(t => t.id === S.track) : null; const k = tr && tr.keys[S.key];
  if (k) { $('#kT').onchange = (e) => { D.E.pushUndo(); k.t = r3(Math.max(0, Math.min(a.length, +e.target.value))); sortKeys(tr); S.key = tr.keys.indexOf(k); changed(); };
    $$('[data-kv]', el).forEach(i => i.onchange = () => { D.E.pushUndo(); k.v[+i.dataset.kv] = +i.value; changed(); });
    $('#kE').onchange = (e) => { D.E.pushUndo(); k.ease = e.target.value; changed(); };
    $('#kDel').onclick = () => deleteKey(); $('#kDup').onclick = () => { D.E.pushUndo(); setKey(a, tr.part, tr.prop, a.length, k.v, k.ease); changed(); }; }
}
export function togglePlay() { const a = curAnim(); if (!a) return D.toast('Make an animation first (＋)', 'warn'); if (!AS.playing && !a.loop && AS.t >= a.length - 1e-3) AS.t = 0; AS.playing = !AS.playing; AS.last = 0; render(); }
export function deleteKey() { const a = curAnim(); const S = AS.sel; const tr = a && S ? a.tracks.find(t => t.id === S.track) : null; if (!tr) return false; D.E.pushUndo(); tr.keys.splice(S.key, 1); if (!tr.keys.length) a.tracks = a.tracks.filter(t => t !== tr); AS.sel = null; changed(); return true; }
export function insertKeys() { const sel = D.E.selectedParts(); if (!sel.length) return D.toast('Select a part first', 'warn'); D.E.pushUndo(); const a = curAnim() || ensureAnim(); let n = 0;
  for (const p of sel) { const trs = a.tracks.filter(t => t.part === p.id); if (!trs.length) trs.push(trackOf(a, p.id, 'pos', true)); for (const tr of trs) { setKey(a, p.id, tr.prop, snapT(AS.t), tr.keys.length ? evalTrack(tr, localTime(a, AS.t)) : PROPS[tr.prop].rest.slice()); n++; } }
  D.toast(`${n} key${n > 1 ? 's' : ''} at ${snapT(AS.t).toFixed(2)} s`); changed(); }
// keyboard in the Animation workspace (returns true when handled)
export function animKey(e) { if (!AS.active) return false; const k = e.key;
  if (k === ' ') { togglePlay(); return true; } if (k === 'Home') { AS.t = 0; updateHead(); return true; }
  if ((k === 'i' || k === 'I') && !e.ctrlKey) { insertKeys(); return true; }
  if ((k === 'Delete' || k === 'x') && AS.sel) { deleteKey(); return true; }
  if (k === 'ArrowRight' && e.shiftKey) { AS.t = Math.min(curAnim()?.length || 1, AS.t + (AS.snap || 0.1)); updateHead(); return true; }
  if (k === 'ArrowLeft' && e.shiftKey) { AS.t = Math.max(0, AS.t - (AS.snap || 0.1)); updateHead(); return true; }
  return false; }
