// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// MIDI workspace: a piano roll for one MIDI part, its instrument, live playing (computer keyboard or a MIDI controller),
// recording, the track generator, and .mid import / export.
import { icc } from './icons.js';
import { $, $$, esc, toast, ask, confirmBox, menu, menuAt, SET, setSetting, download, safeName } from './ui.js';
import { P, checkpoint, markDirty, newId, assetOf, ASSETS } from './project.js';
import { engine, RES } from './audio/shared.js';
import { createInstrument, INSTRUMENTS, INSTRUMENT_GROUPS, cloneInstrument, SYNTH_PARAMS, synthDefaults, noteName, DRUM_NOTES, instColor, instIcon } from './audio/instruments.js';
import { readMidi, writeMidi } from './audio/midifile.js';
import { generate, STYLES, KEYS, SCALES, PROGRESSIONS, PART_NAMES } from './gen.js';
import { ic } from './icons.js';

const ROW = 13, KEYW = 54, LO = 24, HI = 108;
let root = null, hooks = {}, sel = new Set(), pxb = 56, grid = 0.25, inst = null, instKey = '', playing = null, rec = null, raf = 0, ctxTrack = null, keyOct = 4;
const M = () => P.doc.midis?.[P.doc.midiEdit];
const bpm = () => P.doc.mixer.bpm || 120;
export const midiHooks = (h) => { hooks = { ...hooks, ...h }; };
const trackFor = () => ctxTrack ? P.doc.mixer.tracks.find(t => t.id === ctxTrack) : null;
const curInst = () => trackFor()?.instrument || M()?.instrument || INSTRUMENTS['Chip Square'];
function setCurInst(i) { checkpoint(); const t = trackFor(); if (t) t.instrument = i; else if (M()) M().instrument = i; inst = null; renderPanel(); markDirty(); engine.update(); }
const isDrums = () => curInst()?.type === 'drums';

export function newPart(name = 'MIDI part', beats = 16, notes = [], instrument = null) {
  const id = newId('m'); P.doc.midis[id] = { id, name, beats, notes, instrument: instrument || cloneInstrument('Chip Square') }; return id;
}
export function open(id, trackId = null) { if (id && P.doc.midis[id]) P.doc.midiEdit = id; ctxTrack = trackId; sel.clear(); render(); }

// ---------------------------------------------------------------- skeleton
export function mountMidi(el) {
  root = el;
  el.innerHTML = `<div class="mx-bar" data-doc="midi">
      <select id="miPart" title="The MIDI part you are editing" style="max-width:190px"></select><button id="miNew" title="New empty MIDI part">${ic('plus', 14)}</button><button id="miRen" title="Rename the part">${ic('text-cursor-input', 14)}</button>
      <div class="seg tools" id="miTools" data-doc="midi-tools">${MTOOLS.map(([k, n, icn], i) => `<button data-mtool="${k}" title="${n} tool (T then ${i + 1})">${ic(icn, 15)}</button>`).join('')}</div>
      <label class="tiny" title="Length of the part in bars">bars <input type="number" id="miBars" min="1" max="256" style="width:52px"></label>
      <div class="seg"><button id="miPlay" class="primary" title="Play / stop (Space)">${ic('play', 15)}</button><button id="miRec" class="rec" data-doc="midi-record" title="Record what you play on the computer keyboard or a MIDI controller (R)">●</button><button id="miLoop" title="Loop the part (L)">${ic('repeat', 15)}</button></div>
      <label class="tiny" data-doc="snapping" title="Note grid">grid <select id="miGrid"><option value="1">1/4</option><option value="0.5">1/8</option><option value="0.25" selected>1/16</option><option value="0.125">1/32</option><option value="0.3333">1/8 triplet</option></select></label>
      <div class="seg"><button id="miQuant" title="Quantize: move the selected notes (or all) onto the grid (Q)">Quantize</button><button id="miUp" title="Transpose selected notes up (↑, Shift = octave)">▲</button><button id="miDn" title="Transpose down (↓)">▼</button><button id="miDel" title="Delete selected notes (Del)">${ic('trash-2', 14)}</button></div>
      <label class="tiny" title="Velocity (loudness) of the selected notes">vel <input type="range" id="miVel" min="0.05" max="1" step="0.01" style="width:70px"></label>
      <div class="seg"><button id="miZo">${ic('zoom-out', 14)}</button><button id="miZi">${ic('zoom-in', 14)}</button></div>
      <span class="spacer"></span>
      <button id="miGen" class="icb" data-doc="generator" title="Generate whole tracks from a key, chords, tempo and style">${ic('sparkles', 14)}Generate…</button>
      <button id="miFile" class="icb" title="Import / export .mid, add to kit, send to the Mixer">File ▾</button></div>
    <div class="mi-main" id="miMain"><div class="mi-cols"><div class="mi-keys" id="miKeys"></div><div class="mi-grid" id="miGridEl"><div class="mi-ruler" id="miRuler"></div><div class="mi-notes" id="miNotes"></div><div class="mx-ph" id="miPh"></div></div></div></div>
    <div class="mi-foot muted" id="miFoot"></div>`;
  const b = (id) => $('#' + id, el);
  b('miPart').onchange = (e) => { if (e.target.value === '__new') return newPartUI(); P.doc.midiEdit = e.target.value; ctxTrack = null; sel.clear(); render(); };
  b('miNew').onclick = newPartUI; b('miRen').onclick = async () => { const m = M(); if (!m) return; const v = await ask('Rename part', [{ label: 'Name', value: m.name }]); if (v?.[0]) { checkpoint(); m.name = v[0].slice(0, 60); render(); } };
  b('miBars').onchange = (e) => { const m = M(); if (!m) return; checkpoint(); m.beats = Math.max(1, +e.target.value | 0) * 4; render(); };
  b('miPlay').onclick = togglePlay; b('miRec').onclick = toggleRec; b('miLoop').onclick = () => { SET.midi_loop = !SET.midi_loop; setSetting('midi_loop', SET.midi_loop); b('miLoop').classList.toggle('on', !!SET.midi_loop); };
  b('miGrid').onchange = (e) => { grid = +e.target.value; drawGrid(); };
  b('miQuant').onclick = quantize; b('miUp').onclick = (e) => transpose(e.shiftKey ? 12 : 1); b('miDn').onclick = (e) => transpose(e.shiftKey ? -12 : -1); b('miDel').onclick = delSel;
  let vs = false; b('miVel').oninput = (e) => { const m = M(); if (!m) return; if (!vs) { checkpoint(); vs = true; } for (const i of targets()) m.notes[i].v = +e.target.value; renderNotes(); };
  b('miVel').onchange = () => { vs = false; };
  b('miZo').onclick = () => { pxb = Math.max(14, pxb / 1.3); render(); }; b('miZi').onclick = () => { pxb = Math.min(240, pxb * 1.3); render(); };
  b('miGen').onclick = () => generatorDialog();
  b('miFile').onclick = (e) => menuAt(e.currentTarget, [['Import .mid file…', importMid], ['Export this part as .mid…', () => exportMid(P.doc.midiEdit)], null,
    ['Add this part to the kit (Ctrl+K)', () => hooks.addToKit?.()], ['Send this part to the Mixer (new MIDI track)', sendToMixer], ['Bounce this part to audio (Files)', bounce], null, ['Duplicate this part', () => { const m = M(); if (!m) return; checkpoint(); P.doc.midiEdit = newPart(m.name + ' copy', m.beats, JSON.parse(JSON.stringify(m.notes)), JSON.parse(JSON.stringify(m.instrument))); render(); }],
    ['Delete this part', async () => { const m = M(); if (!m || !(await confirmBox(`Delete the MIDI part “${m.name}”? Clips using it in the Mixer will be removed too.`, 'Delete'))) return; checkpoint(); delete P.doc.midis[m.id]; for (const t of P.doc.mixer.tracks) t.clips = t.clips.filter(c => c.midi !== m.id); P.doc.midiEdit = Object.keys(P.doc.midis)[0] || null; render(); }]]);
  $$('[data-mtool]', el).forEach(x => x.onclick = () => setMTool(x.dataset.mtool));
  wireRoll(); wireKeys(); wireMidiInput(); setMTool(SET.midi_tool || 'pencil', true);
}
// ---------------------------------------------------------------- tools (like Logic's piano roll: T opens the menu)
export const MTOOLS = [['pointer', 'Pointer', 'mouse-pointer-2'], ['pencil', 'Pencil', 'pencil'], ['eraser', 'Eraser', 'eraser'], ['scissors', 'Scissors', 'scissors'], ['glue', 'Glue', 'combine'], ['velocity', 'Velocity', 'gauge'], ['mute', 'Mute', 'volume-x'], ['hand', 'Hand', 'hand']];
const MHELP = { pointer: 'click to select, drag to move, drag either end of a note to change its length, double-click an empty spot to add a note', pencil: 'click to add a note, drag to the right to make it longer; notes can still be moved and resized',
  eraser: 'click or drag over notes to delete them', scissors: 'click a note to cut it in two at that point', glue: 'click a note to join it with the next one of the same pitch (or join the selected notes)',
  velocity: 'drag up or down on a note to make it louder or softer', mute: 'click notes to mute or unmute them', hand: 'drag to move around' };
let mtool = 'pencil', pendingT = false;
export function setMTool(k, quiet = false) { mtool = k; if (root) { root.dataset.tool = k; $$('[data-mtool]', root).forEach(b => b.classList.toggle('on', b.dataset.mtool === k)); const f = $('#miFoot'); if (f) f.textContent = `${MTOOLS.find(x => x[0] === k)[1]}: ${MHELP[k]} · right-drag selects several notes · right-click for more · T changes the tool · play with your keyboard: A W S E D F T G… (Z / X change octave)`; } if (!quiet) setSetting('midi_tool', k); }
function mtoolMenu(e) { const items = MTOOLS.map(([k, n, icn], i) => [n, () => setMTool(k), String(i + 1), false, mtool === k, icn]); e?.clientX ? menu(e, items) : menuAt($('#miTools'), items); pendingT = true; setTimeout(() => { pendingT = false; }, 1500); }
async function newPartUI() { checkpoint(); P.doc.midiEdit = newPart(`Part ${Object.keys(P.doc.midis).length + 1}`); ctxTrack = null; sel.clear(); render(); }

// ---------------------------------------------------------------- render
export function render() {
  if (!root || !P.doc) return;
  if (!M()) { const first = Object.keys(P.doc.midis)[0]; P.doc.midiEdit = first || newPart('Part 1'); }
  const m = M(), s = $('#miPart');
  s.innerHTML = Object.values(P.doc.midis).map(x => `<option value="${x.id}" ${x.id === m.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') + '<option value="__new">+ new part…</option>';
  $('#miBars').value = Math.ceil(m.beats / 4); $('#miLoop').classList.toggle('on', !!SET.midi_loop);
  const rows = HI - LO + 1, W = Math.max(($('#miMain').clientWidth || 1000) - KEYW, (m.beats + 4) * pxb);
  $('#miGridEl').style.width = W + 'px'; $('#miGridEl').style.height = rows * ROW + 24 + 'px';
  $('#miKeys').innerHTML = '<div class="mi-corner"></div>' + Array.from({ length: rows }, (_, i) => { const p = HI - i, blk = [1, 3, 6, 8, 10].includes(p % 12);
    const lbl = isDrums() && DRUM_NOTES[p] ? DRUM_NOTES[p] : (p % 12 === 0 ? noteName(p) : ''); return `<div class="pk ${blk ? 'b' : 'w'} ${isDrums() && DRUM_NOTES[p] ? 'dr' : ''}" data-p="${p}" style="height:${ROW}px">${lbl}</div>`; }).join('');
  drawGrid(); renderNotes(); renderPanel();
  if (!render.scrolled) { render.scrolled = true; requestAnimationFrame(() => { $('#miMain').scrollTop = (HI - 76) * ROW; }); }
}
function drawGrid() {
  const m = M(), el = $('#miGridEl'), r = $('#miRuler'); if (!m) return;
  el.style.setProperty('--beat', pxb + 'px'); el.style.setProperty('--bar', pxb * 4 + 'px'); el.style.setProperty('--sub', pxb * grid + 'px'); el.style.setProperty('--row', ROW + 'px');
  r.innerHTML = Array.from({ length: Math.ceil(m.beats / 4) + 1 }, (_, i) => `<span style="left:${i * 4 * pxb}px">${i + 1}</span>`).join('') + `<i class="pend" style="left:${m.beats * pxb}px" title="End of the part"></i>`;
}
function renderNotes() {
  const m = M(), el = $('#miNotes'); if (!m) return;
  el.innerHTML = m.notes.map((n, i) => `<div class="nt ${sel.has(i) ? 'sel' : ''} ${n.m ? 'muted' : ''}" data-i="${i}" style="left:${n.t * pxb}px;top:${(HI - n.p) * ROW}px;width:${Math.max(3, n.d * pxb - 1)}px;height:${ROW - 1}px;--v:${n.v ?? 0.8}" title="${noteName(n.p)}${isDrums() && DRUM_NOTES[n.p] ? ' ' + DRUM_NOTES[n.p] : ''} · velocity ${Math.round((n.v ?? 0.8) * 127)}"></div>`).join('');
  const t = targets(); if (t.length) $('#miVel').value = m.notes[t[0]].v ?? 0.8;
}
const targets = () => sel.size ? [...sel] : M().notes.map((_, i) => i);

// ---------------------------------------------------------------- piano roll interaction
function wireRoll() {
  const gridEl = () => $('#miGridEl');
  const at = (e) => { const r = gridEl().getBoundingClientRect(); return { t: Math.max(0, (e.clientX - r.left) / pxb), p: HI - Math.floor((e.clientY - r.top - 24) / ROW) }; };
  const snapT = (t, e) => e?.altKey ? t : Math.round(t / grid) * grid;
  const edge = (nd, e) => { const r = nd.getBoundingClientRect(), z = Math.max(4, Math.min(10, r.width * 0.3)); return r.right - e.clientX < z ? 'len' : e.clientX - r.left < z && r.width > 12 ? 'start' : 'move'; };
  const marquee = (e, add) => {
    const G = gridEl(), m = M(), start = at(e); G.setPointerCapture(e.pointerId); const box = document.createElement('div'); box.className = 'mi-box'; G.appendChild(box); let moved = false; const base = add ? new Set(sel) : new Set();
    const mv = (ev) => { moved = true; const c = at(ev), x0 = Math.min(start.t, c.t), x1 = Math.max(start.t, c.t), p0 = Math.min(start.p, c.p), p1 = Math.max(start.p, c.p);
      Object.assign(box.style, { left: x0 * pxb + 'px', width: (x1 - x0) * pxb + 'px', top: (HI - p1) * ROW + 24 + 'px', height: (p1 - p0 + 1) * ROW + 'px' });
      sel = new Set([...base, ...m.notes.map((n, i) => [n, i]).filter(([n]) => n.p >= p0 && n.p <= p1 && n.t < x1 && n.t + n.d > x0).map(([, i]) => i)]); $$('.nt').forEach(d => d.classList.toggle('sel', sel.has(+d.dataset.i))); };
    return new Promise((res) => { const up = () => { G.removeEventListener('pointermove', mv); G.removeEventListener('pointerup', up); box.remove(); renderNotes(); res(moved); }; G.addEventListener('pointermove', mv); G.addEventListener('pointerup', up); });
  };
  root.addEventListener('pointerdown', async (e) => {
    if (e.target.closest('.pk')) { const p = +e.target.closest('.pk').dataset.p; audition(p); return; }
    if (!e.target.closest('#miGridEl')) return; const m = M(); if (!m) return;
    if (e.button === 2) { const moved = await marquee(e, e.shiftKey || e.ctrlKey); if (!moved) rollMenu(e); return; }     // right-drag: select several notes
    if (e.button !== 0) return;
    if (e.target.closest('#miRuler')) { seek(Math.max(0, at(e).t)); return; }
    const G = gridEl(), start = at(e), nd = e.target.closest('.nt'), ni = nd ? +nd.dataset.i : -1;
    if (mtool === 'hand') { const mm = $('#miMain'), x0 = e.clientX, y0 = e.clientY, sl = mm.scrollLeft, st = mm.scrollTop; G.setPointerCapture(e.pointerId); const mv = (ev) => { mm.scrollLeft = sl - (ev.clientX - x0); mm.scrollTop = st - (ev.clientY - y0); }; const up = () => { G.removeEventListener('pointermove', mv); G.removeEventListener('pointerup', up); }; G.addEventListener('pointermove', mv); G.addEventListener('pointerup', up); return; }
    if (mtool === 'eraser') { checkpoint(); const gone = new Set(); G.setPointerCapture(e.pointerId); const hit = (ev) => { const d = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.nt'); if (d && !gone.has(+d.dataset.i)) { gone.add(+d.dataset.i); d.style.opacity = '.15'; } }; hit(e);
      const up = () => { G.removeEventListener('pointermove', hit); G.removeEventListener('pointerup', up); if (gone.size) { m.notes = m.notes.filter((_, i) => !gone.has(i)); sel.clear(); markDirty(); render(); } }; G.addEventListener('pointermove', hit); G.addEventListener('pointerup', up); return; }
    if (nd && mtool === 'mute') { checkpoint(); const list = sel.has(ni) ? [...sel] : [ni], to = !m.notes[ni].m; for (const k of list) m.notes[k].m = to; markDirty(); renderNotes(); return; }
    if (nd && mtool === 'scissors') { const n = m.notes[ni], cut = snapT(start.t, e); if (cut <= n.t + 1e-4 || cut >= n.t + n.d - 1e-4) return; checkpoint(); m.notes.push({ ...n, t: cut, d: +(n.t + n.d - cut).toFixed(4) }); n.d = +(cut - n.t).toFixed(4); sel.clear(); markDirty(); renderNotes(); return; }
    if (nd && mtool === 'glue') { glueNotes(ni); return; }
    if (nd && mtool === 'velocity') { checkpoint(); if (!sel.has(ni)) sel = new Set([ni]); const orig = [...sel].map(k => [k, m.notes[k].v ?? 0.8]), y0 = e.clientY; G.setPointerCapture(e.pointerId);
      const tip = document.createElement('div'); tip.className = 'velTip'; document.body.appendChild(tip);
      const mv = (ev) => { const dv = (y0 - ev.clientY) / 150; for (const [k, v] of orig) m.notes[k].v = Math.max(0.02, Math.min(1, v + dv)); tip.textContent = 'velocity ' + Math.round(m.notes[ni].v * 127); tip.style.left = ev.clientX + 14 + 'px'; tip.style.top = ev.clientY - 10 + 'px'; renderNotes(); };
      const up = () => { G.removeEventListener('pointermove', mv); G.removeEventListener('pointerup', up); tip.remove(); markDirty(); }; G.addEventListener('pointermove', mv); G.addEventListener('pointerup', up); return; }
    if (!nd && (mtool === 'pointer' || ['scissors', 'glue', 'velocity', 'mute'].includes(mtool))) {      // empty spot: rubber band, double-click adds a note
      const now = performance.now(); if (mtool === 'pointer' && now - (wireRoll.lastEmpty || 0) < 350) { wireRoll.lastEmpty = 0; return addNoteDrag(e, start); }
      wireRoll.lastEmpty = now; const moved = await marquee(e, e.shiftKey || e.ctrlKey); if (!moved && !e.shiftKey && !e.ctrlKey) { sel.clear(); renderNotes(); } return;
    }
    if (!nd) return addNoteDrag(e, start);                    // pencil on an empty spot
    // pointer / pencil on a note: move, or change either end
    checkpoint(); const mode = edge(nd, e); if (!sel.has(ni)) sel = e.shiftKey || e.ctrlKey ? new Set([...sel, ni]) : new Set([ni]);
    const orig = [...sel].map(k => ({ k, ...m.notes[k] })); let moved = false, lastP = m.notes[ni].p; G.setPointerCapture(e.pointerId);
    const mv = (ev) => { const c = at(ev); moved = true;
      if (mode === 'len') for (const o of orig) m.notes[o.k].d = Math.max(grid / 4, snapT(o.t + o.d + (c.t - start.t), ev) - o.t || grid / 4);
      else if (mode === 'start') for (const o of orig) { const end = o.t + o.d, nt = Math.max(0, Math.min(end - grid / 4, snapT(o.t + (c.t - start.t), ev))); m.notes[o.k].t = nt; m.notes[o.k].d = end - nt; }
      else { const dt = snapT(c.t - start.t, ev), dp = c.p - start.p; for (const o of orig) { m.notes[o.k].t = Math.max(0, o.t + dt); m.notes[o.k].p = Math.max(LO, Math.min(HI, o.p + dp)); } if (m.notes[ni].p !== lastP) { lastP = m.notes[ni].p; audition(lastP); } }
      renderNotes(); };
    const up = () => { G.removeEventListener('pointermove', mv); G.removeEventListener('pointerup', up); if (!moved && !e.shiftKey && !e.ctrlKey) { sel = new Set([ni]); audition(m.notes[ni].p); } finishEdit(); };
    G.addEventListener('pointermove', mv); G.addEventListener('pointerup', up);
  });
  const addNoteDrag = (e, start) => {
    const m = M(), G = gridEl(); checkpoint(); const n = { p: Math.max(LO, Math.min(HI, start.p)), t: Math.floor(start.t / grid) * grid, d: grid, v: SET.midi_vel || 0.8 }; m.notes.push(n); const i = m.notes.length - 1; sel = new Set([i]); audition(n.p); renderNotes();
    G.setPointerCapture(e.pointerId); const mv = (ev) => { const c = at(ev); n.d = Math.max(grid, Math.ceil((c.t - n.t) / grid - 1e-6) * grid); renderNotes(); };
    const up = () => { G.removeEventListener('pointermove', mv); G.removeEventListener('pointerup', up); finishEdit(); }; G.addEventListener('pointermove', mv); G.addEventListener('pointerup', up);
  };
  root.addEventListener('contextmenu', (e) => { if (e.target.closest('#miGridEl')) e.preventDefault(); });
}
function finishEdit() { const m = M(); m.notes.forEach(n => { n.t = +n.t.toFixed(4); n.d = +n.d.toFixed(4); }); const last = Math.max(0, ...m.notes.map(n => n.t + n.d)); if (last > m.beats) m.beats = Math.ceil(last / 4) * 4; markDirty(); render(); }
function glueNotes(ni) {
  const m = M(); let list = sel.has(ni) && sel.size > 1 ? [...sel].map(k => m.notes[k]) : null;
  if (list && !list.some((n, i) => list.some((x, j) => j !== i && x.p === n.p))) list = null;      // nothing to join in the selection: join with the next note
  if (!list) { const n = m.notes[ni], next = m.notes.filter(x => x !== n && x.p === n.p && x.t >= n.t + n.d - 1e-4).sort((a, b) => a.t - b.t)[0]; if (!next) return toast('No later note of the same pitch to join'); list = [n, next]; }
  checkpoint(); const byP = new Map(); for (const n of list) (byP.get(n.p) || byP.set(n.p, []).get(n.p)).push(n);
  for (const [, ns] of byP) { if (ns.length < 2) continue; ns.sort((a, b) => a.t - b.t); const first = ns[0], end = Math.max(...ns.map(n => n.t + n.d)); first.d = +(end - first.t).toFixed(4); m.notes = m.notes.filter(n => !ns.slice(1).includes(n)); }
  sel.clear(); markDirty(); render();
}
function rollMenu(e) {
  const m = M(), has = sel.size > 0;
  menu(e, [['Tools…', () => mtoolMenu(e), 'T', false, false, MTOOLS.find(x => x[0] === mtool)[2]], null,
    ['Select all notes', () => { sel = new Set(m.notes.map((_, i) => i)); renderNotes(); }, 'Ctrl+A', false, false, 'text-select'],
    ['Quantize', quantize, 'Q', false, false, 'align-start-vertical'], ['Transpose up', () => transpose(1), '↑', false, false, 'arrow-up'], ['Transpose down', () => transpose(-1), '↓', false, false, 'arrow-down'],
    ['Longer (one grid step)', () => resizeSel(1), 'Shift+→', !has, false, 'move-horizontal'], ['Shorter (one grid step)', () => resizeSel(-1), 'Shift+←', !has, false, 'move-horizontal'],
    ['Join (glue) selected notes', () => has && glueNotes([...sel][0]), '', sel.size < 2, false, 'combine'], [has && [...sel].every(i => m.notes[i].m) ? 'Unmute notes' : 'Mute notes', () => { checkpoint(); const to = ![...sel].every(i => m.notes[i].m); for (const i of sel) m.notes[i].m = to; renderNotes(); markDirty(); }, '', !has, false, 'volume-x'], null,
    ['Delete', delSel, 'Del', !has, false, 'trash-2']]);
}
function resizeSel(dir) { const m = M(); if (!m || !sel.size) return; checkpoint(); for (const i of sel) m.notes[i].d = Math.max(grid / 4, +(m.notes[i].d + dir * grid).toFixed(4)); finishEdit(); }
function nudgeSel(dir) { const m = M(); if (!m || !sel.size) return; checkpoint(); for (const i of sel) m.notes[i].t = Math.max(0, +(m.notes[i].t + dir * grid).toFixed(4)); finishEdit(); }
function quantize() { const m = M(); if (!m) return; checkpoint(); for (const i of targets()) { const n = m.notes[i]; n.t = Math.round(n.t / grid) * grid; n.d = Math.max(grid, Math.round(n.d / grid) * grid); } renderNotes(); toast('Quantized'); }
function transpose(k) { const m = M(); if (!m) return; checkpoint(); for (const i of targets()) m.notes[i].p = Math.max(LO, Math.min(HI, m.notes[i].p + k)); renderNotes(); }
function delSel() { const m = M(); if (!m || !sel.size) return; checkpoint(); m.notes = m.notes.filter((_, i) => !sel.has(i)); sel.clear(); renderNotes(); }

// ---------------------------------------------------------------- sound
async function getInst() {
  await engine.init(); const spec = curInst(), key = JSON.stringify(spec);
  if (!inst || instKey !== key) { inst?.dispose(); inst = createInstrument(engine.ctx, spec, engine.out, RES.sample); instKey = key; await inst.ready; }
  return inst;
}
async function audition(p) { const i = await getInst(); i.note(p, 0.8, engine.ctx.currentTime + 0.01, 0.35); }
let playFrom = 0;
function seek(beat) { playFrom = beat; const ph = $('#miPh'); if (ph) ph.style.left = beat * pxb + 'px'; if (playing) { stop(); play(); } }
export async function play() {
  const m = M(); if (!m) return; const i = await getInst(); stop(); if (engine.playing) engine.stop();
  const spb = 60 / bpm(), t0 = engine.ctx.currentTime + 0.05, from = playFrom >= m.beats ? 0 : playFrom; let k = 0;
  const schedule = (start, at) => { for (const n of m.notes) if (n.t >= start && !n.m) i.note(n.p, n.v ?? 0.8, at + (n.t - start) * spb, n.d * spb); };
  schedule(from, t0); playing = { t0, from, spb, loops: 0 };
  $('#miPlay').innerHTML = ic('pause', 15);
  const tick = () => {
    if (!playing) return; const beat = playing.from + (engine.ctx.currentTime - playing.t0) / spb;
    if (beat >= m.beats) { if (SET.midi_loop || rec) { const at = playing.t0 + (m.beats - playing.from) * spb; playing = { ...playing, t0: at, from: 0 }; schedule(0, at); } else { stop(); return; } }
    const ph = $('#miPh'); if (ph) ph.style.left = Math.max(0, beat) * pxb + 'px'; raf = requestAnimationFrame(tick);
  };
  tick();
}
export function stop() { cancelAnimationFrame(raf); if (playing) { inst?.allOff(); playing = null; } const b = $('#miPlay'); if (b) b.innerHTML = ic('play', 15); }
export function togglePlay() { if (playing) stop(); else play(); }
const curBeat = () => playing ? playing.from + (engine.ctx.currentTime - playing.t0) / playing.spb : playFrom;

// live playing: computer keyboard + MIDI controllers; recording writes notes into the part
const KEYMAP = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15 };
const held = new Map();
async function liveOn(p, v = 0.8) { const i = await getInst(); i.noteOn(p, v); if (rec) held.set(p, { t: curBeat(), v }); }
function liveOff(p) { inst?.noteOff(p); const h = held.get(p); if (rec && h) { const m = M(); let t = h.t % m.beats, d = Math.max(grid / 2, curBeat() - h.t); if (SET.midi_quant_rec !== false) { t = Math.round(t / grid) * grid; d = Math.max(grid, Math.round(d / grid) * grid); } m.notes.push({ p, t, d, v: h.v }); held.delete(p); renderNotes(); markDirty(); } }
function wireKeys() {
  addEventListener('keydown', (e) => { if (document.body.dataset.ws !== 'midi' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.matches('input,textarea,select') || $('.modal.open')) return;
    const k = e.key.toLowerCase(); if (k === 'z') { keyOct = Math.max(1, keyOct - 1); toast('Keyboard octave ' + keyOct); return; } if (k === 'x') { keyOct = Math.min(7, keyOct + 1); toast('Keyboard octave ' + keyOct); return; }
    if (k in KEYMAP) { e.preventDefault(); e.stopImmediatePropagation(); liveOn(12 * (keyOct + 1) + KEYMAP[k]); } }, true);
  addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); if (k in KEYMAP && document.body.dataset.ws === 'midi') liveOff(12 * (keyOct + 1) + KEYMAP[k]); }, true);
}
async function wireMidiInput() {
  if (!navigator.requestMIDIAccess) return;
  try { const acc = await navigator.requestMIDIAccess(); const hook = () => { for (const inp of acc.inputs.values()) inp.onmidimessage = (ev) => { if (document.body.dataset.ws !== 'midi') return; const [st, a, b] = ev.data, c = st & 0xf0; if (c === 0x90 && b > 0) liveOn(a, b / 127); else if (c === 0x80 || (c === 0x90 && b === 0)) liveOff(a); }; }; hook(); acc.onstatechange = hook; } catch { }
}
async function toggleRec() {
  if (rec) { rec = null; stop(); for (const p of [...held.keys()]) liveOff(p); $('#miRec').classList.remove('on'); render(); return; }
  checkpoint(); rec = true; $('#miRec').classList.add('on'); toast('Recording: play on your keyboard (A W S E D…) or a MIDI controller. Press R or ● to stop.'); await play();
}
export function midiKey(e) {
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (pendingT && /^[1-8]$/.test(k) && !ctrl) { pendingT = false; document.querySelector('.menu')?.remove(); setMTool(MTOOLS[+k - 1][0]); return true; }
  if (k === 'escape' && !document.querySelector('.menu, .modal.open')) { mtoolMenu(); return true; }
  if (e.shiftKey && !ctrl && (k === 'arrowleft' || k === 'arrowright')) { e.preventDefault(); resizeSel(k === 'arrowright' ? 1 : -1); return true; }
  if (e.altKey && !ctrl && (k === 'arrowleft' || k === 'arrowright')) { e.preventDefault(); nudgeSel(k === 'arrowright' ? 1 : -1); return true; }
  if (ctrl && k === 'a') { e.preventDefault(); sel = new Set(M()?.notes.map((_, i) => i)); renderNotes(); return true; }
  if (ctrl && k === 'd') { e.preventDefault(); const m = M(); if (!m || !sel.size) return true; checkpoint(); const span = Math.max(...[...sel].map(i => m.notes[i].t + m.notes[i].d)) - Math.min(...[...sel].map(i => m.notes[i].t)); const add = [...sel].map(i => ({ ...m.notes[i], t: m.notes[i].t + span })); sel = new Set(add.map((_, j) => m.notes.length + j)); m.notes.push(...add); render(); return true; }
  if (ctrl || e.altKey) return false;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); return true; }
  if (k === 'r') { toggleRec(); return true; } if (k === 'q') { quantize(); return true; } if (k === 'l') { $('#miLoop').click(); return true; }
  if (k === 'delete' || k === 'backspace') { delSel(); return true; }
  if (k === 'arrowup' || k === 'arrowdown') { e.preventDefault(); transpose((k === 'arrowup' ? 1 : -1) * (e.shiftKey ? 12 : 1)); return true; }
  return false;
}

// ---------------------------------------------------------------- instrument panel (right)
export function renderPanel() {
  const el = $('#fxPanel'); if (!el || document.body.dataset.ws !== 'midi' || !M()) return; const i = curInst(), t = trackFor();
  const head = `<div class="sect" style="margin-top:0" data-doc="instruments">Instrument <span class="muted">${t ? 'of track “' + esc(t.name) + '”' : 'of this part'}</span><span class="spacer"></span><button class="ghost" id="inPick">Change ▾</button></div>
    <div class="instcard"><b>${icc(instIcon(i), instColor(i), 18)} ${esc(i.name || (i.type === 'sampler' ? 'Sampler' : 'Instrument'))}</b><span class="muted">${{ synth: 'synthesizer', drums: 'drum kit (C1 kick, D1 snare, F#1 hat…)', sampler: 'sampler', plugin: 'plug-in' }[i.type] || ''}</span></div>`;
  let body = '';
  if (i.type === 'synth') body = `<div class="sliders">${SYNTH_PARAMS.map(p => `<label title="double-click to reset"><span>${esc(p[1])}</span>${p[6] === 'sel' ? `<select data-k="${p[0]}">${p[7].map((o, k) => `<option value="${k}" ${k === (i.p[p[0]] | 0) ? 'selected' : ''}>${o}</option>`).join('')}</select><em></em>` : `<input type="range" data-k="${p[0]}" min="${p[6] === 'log' ? 0 : p[2]}" max="${p[6] === 'log' ? 1000 : p[3]}" step="${p[6] === 'log' ? 1 : p[4]}" value="${p[6] === 'log' ? Math.round(1000 * Math.log(i.p[p[0]] / p[2]) / Math.log(p[3] / p[2])) : i.p[p[0]]}"><em>${fmtv(p, i.p[p[0]])}</em>`}</label>`).join('')}</div>`;
  else if (i.type === 'drums') body = `<label class="num wide"><span>Kit</span><select data-dk>${['Chip', '808', 'Rock'].map((n, k) => `<option value="${k}" ${k === (i.p?.kit | 0) ? 'selected' : ''}>${n}</option>`).join('')}</select></label><div class="hint">Drum notes (General MIDI): ${Object.entries(DRUM_NOTES).map(([p, n]) => `${noteName(+p)} ${n}`).join(', ')}.</div>`;
  else if (i.type === 'sampler') body = `<div class="hint">Plays ${i.source?.sound ? `a sound made in Pan's <b>${esc(i.source.sound.kind)}</b> designer` : i.source?.asset ? `the audio “${esc(assetOf(i.source.asset)?.name || '?')}”` : 'a sound'} across the keyboard.</div>
    <label class="num wide"><span>Root note</span><select data-root>${Array.from({ length: 61 }, (_, k) => 36 + k).map(p => `<option value="${p}" ${p === (i.root ?? 60) ? 'selected' : ''}>${noteName(p)}</option>`).join('')}</select></label>
    <label class="chk"><input type="checkbox" data-oneshot ${i.p?.oneShot !== false ? 'checked' : ''}> Play the whole sound (one-shot)</label>`;
  el.innerHTML = head + body + `<div class="sect sm" data-doc="sampler">Make an instrument from a Pan sound</div><div class="row wrap">
    <button data-from="voice" title="Use the sound currently in the Voice workspace">From Voice</button><button data-from="sfx" title="Use the sound currently in the SFX workspace">From SFX</button><button data-from="cry" title="Use the sound currently in the Cries workspace">From Cries</button><button data-from="asset" title="Use any audio in the project (recordings, imports, library downloads)">From audio…</button></div>
    <div class="row wrap"><button data-save title="Keep this instrument in your presets (Change ▾)">Save as preset…</button></div>`;
  $('#inPick').onclick = (e) => { const items = []; for (const g of INSTRUMENT_GROUPS) { items.push(null); for (const [n, x] of Object.entries(INSTRUMENTS)) if (x.group === g) items.push([n, () => setCurInst(cloneInstrument(n)), '', false, curInst()?.name === n, x.icon, instColor(x)]); }
    for (const [n, x] of Object.entries(SET.instruments || {})) items.push([n, () => setCurInst({ ...JSON.parse(JSON.stringify(x)), name: n }), '', false, false, x.icon || 'star', instColor(x)]);
    for (const [id, pi] of Object.entries(window.panPlugins?.instruments || {})) items.push([pi.name, () => setCurInst({ type: 'plugin', id, name: pi.name, p: {} }), '', false, false, pi.icon || 'puzzle', instColor({ type: 'plugin' })]);
    menu(e, items.slice(1)); };
  let st = false;
  $$('[data-k]', el).forEach(inp => { const p = SYNTH_PARAMS.find(x => x[0] === inp.dataset.k), em = inp.nextElementSibling;
    const val = () => p[6] === 'sel' ? +inp.value : p[6] === 'log' ? +(p[2] * Math.pow(p[3] / p[2], inp.value / 1000)).toFixed(1) : +inp.value;
    inp.oninput = () => { if (!st) { checkpoint(); st = true; } i.p[p[0]] = val(); if (em) em.textContent = fmtv(p, i.p[p[0]]); inst = null; engine.update(); };
    inp.onchange = () => { st = false; markDirty(); audition(60); };
    inp.parentElement.ondblclick = (e) => { if (e.target === inp) return; checkpoint(); i.p[p[0]] = p[5]; inst = null; renderPanel(); }; });
  $('[data-dk]', el)?.addEventListener('change', (e) => { checkpoint(); i.p.kit = +e.target.value; inst = null; engine.update(); audition(36); });
  $('[data-root]', el)?.addEventListener('change', (e) => { checkpoint(); i.root = +e.target.value; inst = null; engine.update(); });
  $('[data-oneshot]', el)?.addEventListener('change', (e) => { checkpoint(); i.p = { ...(i.p || {}), oneShot: e.target.checked }; inst = null; engine.update(); });
  $$('[data-from]', el).forEach(b => b.onclick = async () => {
    if (b.dataset.from === 'asset') { const list = [...ASSETS.values()]; if (!list.length) return toast('No audio in this project yet (import, record or download something)', 'warn');
      const v = await ask('Sampler from audio', [{ type: 'select', label: 'Sound', value: list[0].id, options: list.map(a => ({ value: a.id, label: a.name })) }], 'Use'); if (!v) return;
      setCurInst({ type: 'sampler', name: 'Sampler: ' + ASSETS.get(v[0]).name, icon: 'sliders-horizontal', source: { asset: v[0] }, root: 60, p: { oneShot: true } }); return; }
    const snd = hooks.synthSound?.(b.dataset.from); if (!snd) return toast(`Make a sound in the ${b.dataset.from === 'cry' ? 'Cries' : b.dataset.from === 'sfx' ? 'SFX' : 'Voice'} workspace first`, 'warn');
    setCurInst({ type: 'sampler', name: `Sampler: ${snd.label || b.dataset.from}`, icon: 'sliders-horizontal', source: { sound: snd.sound }, root: 60, p: { oneShot: true } }); toast('Sampler ready: play it with your keyboard');
  });
  $('[data-save]', el).onclick = async () => { const v = await ask('Save instrument preset', [{ label: 'Name', value: i.name || 'My instrument' }], 'Save'); if (!v || !v[0].trim()) return; await setSetting('instruments', { ...(SET.instruments || {}), [v[0].trim().slice(0, 40)]: JSON.parse(JSON.stringify(i)) }); toast('Instrument saved'); };
}
const fmtv = (p, v) => p[6] === 'sel' ? p[7][v | 0] : (p[4] >= 1 ? Math.round(v) : (+v).toFixed(p[4] < 0.01 ? 3 : 2));

// ---------------------------------------------------------------- files, kit, mixer
async function importMid() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.mid,.midi';
  inp.onchange = async () => { const f = inp.files[0]; if (!f) return; try { const m = readMidi(new Uint8Array(await f.arrayBuffer())); if (!m.tracks.length) return toast('No notes in that file', 'warn');
    checkpoint(); let first = null; for (const t of m.tracks) { const id = newPart(m.tracks.length > 1 ? `${f.name.replace(/\.midi?$/i, '')} - ${t.name}` : f.name.replace(/\.midi?$/i, ''), t.beats, t.notes, t.drums ? cloneInstrument('808 Drums') : null); first ||= id; }
    P.doc.midiEdit = first; ctxTrack = null; render(); toast(`Imported ${m.tracks.length} part${m.tracks.length > 1 ? 's' : ''} (${m.bpm} BPM in the file)`); } catch (e) { toast(e.message, 'warn'); } };
  inp.click();
}
export function exportMid(id) { const m = P.doc.midis[id]; if (!m) return; download(new Blob([writeMidi([{ name: m.name, notes: m.notes, drums: m.instrument?.type === 'drums' }], bpm())], { type: 'audio/midi' }), safeName(m.name) + '.mid'); }
function sendToMixer() { const m = M(); if (!m) return; hooks.toMixer?.(m.id, trackFor()?.id ? null : curInst()); }
async function bounce() { const m = M(); if (!m) return; try { const b = await (await import('./audio/engine.js')).renderMidi(m, curInst(), bpm(), RES); hooks.bounced?.(b, m.name); } catch (e) { toast(e.message, 'warn'); } }
export const currentPart = () => M();
export const currentInstrument = () => curInst();

// ---------------------------------------------------------------- generator
export function generatorDialog() {
  const G = SET.gen || { style: 'Chiptune adventure', key: 0, bars: 8, per: 1 };
  const st = STYLES[G.style] || STYLES['Chiptune adventure'];
  const m = $('#bigModal');
  const instSel = (part, val) => `<select data-pi="${part}"><option value="">— none —</option>${Object.entries(INSTRUMENTS).filter(([, x]) => part === 'drums' ? x.type === 'drums' : x.type !== 'drums').map(([n, x]) => `<option ${n === val ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  m.innerHTML = `<div class="mini wide" data-doc="generator"><b>Generate tracks</b><div class="muted">Pick a style, key and chords: Pan writes drums, bass, chords, an arpeggio, a pad and a melody that fit together, as MIDI tracks you can edit.</div>
    <div class="opts"><span>Style</span><select id="gStyle">${Object.keys(STYLES).map(s => `<option ${s === G.style ? 'selected' : ''}>${s}</option>`).join('')}</select>
    <span>Key</span><div class="row" style="margin:0"><select id="gKey">${KEYS.map((k, i) => `<option value="${i}" ${i === G.key ? 'selected' : ''}>${k}</option>`).join('')}</select><select id="gScale">${Object.keys(SCALES).map(s => `<option ${s === (G.scale || st.scale) ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
    <span>Chords</span><div><input id="gChords" list="gProg" value="${esc(G.chords || st.prog)}" style="width:100%" title="Chord names (C Am F G) or numbers in the key (I V vi IV, i VI III VII…)"><datalist id="gProg">${PROGRESSIONS.map(p => `<option value="${p}">`).join('')}</datalist></div>
    <span>Tempo</span><div class="row" style="margin:0"><input type="number" id="gBpm" min="40" max="260" value="${G.bpm || st.bpm}" style="width:70px"> BPM · <select id="gBars">${[4, 8, 16, 32].map(b => `<option ${b === G.bars ? 'selected' : ''}>${b}</option>`).join('')}</select> bars · <select id="gPer"><option value="1" ${G.per !== 2 ? 'selected' : ''}>1 chord per bar</option><option value="2" ${G.per === 2 ? 'selected' : ''}>2 chords per bar</option></select></div>
    ${Object.entries(PART_NAMES).map(([k, n]) => `<span><label class="chk" style="margin:0"><input type="checkbox" data-pt="${k}" ${st.inst[k] ? 'checked' : ''}> ${n}</label></span>${instSel(k, st.inst[k])}`).join('')}
    <span>Variation</span><div class="row" style="margin:0"><input type="number" id="gSeed" value="${G.seed || 1}" style="width:80px"><button id="gDice" title="Another variation">🎲</button></div></div>
    <div class="hint">The tempo becomes the project tempo. Generated parts go on new MIDI tracks in the Mixer; nothing existing is changed.</div>
    <div class="row end"><button data-x>Cancel</button><button id="gPrev" class="icb">${ic('play', 14)} Preview</button><button class="primary" id="gGo">Create tracks in the Mixer</button></div></div>`;
  m.classList.add('open'); let prev = null;
  const close = () => { stopPrev(); m.classList.remove('open'); m.innerHTML = ''; };
  const stopPrev = () => { if (prev) { prev.forEach(x => x.dispose()); prev = null; } };
  const readO = () => { const inst = {}, parts = {}; $$('[data-pt]', m).forEach(c => { parts[c.dataset.pt] = c.checked; }); $$('[data-pi]', m).forEach(s => { inst[s.dataset.pi] = s.value || null; });
    for (const k of Object.keys(parts)) if (!inst[k]) parts[k] = false;
    return { style: $('#gStyle').value, key: +$('#gKey').value, scale: $('#gScale').value, chords: $('#gChords').value, bpm: +$('#gBpm').value, bars: +$('#gBars').value, chordsPerBar: +$('#gPer').value, seed: +$('#gSeed').value, parts, inst }; };
  $('#gStyle').onchange = () => { const s = STYLES[$('#gStyle').value]; $('#gChords').value = s.prog; $('#gBpm').value = s.bpm; $('#gScale').value = s.scale; $$('[data-pi]', m).forEach(x => { x.value = s.inst[x.dataset.pi] || ''; }); $$('[data-pt]', m).forEach(c => { c.checked = !!s.inst[c.dataset.pt]; }); };
  $('#gDice').onclick = () => { $('#gSeed').value = 1 + Math.floor(Math.random() * 9999); };
  $('[data-x]', m).onclick = close;
  $('#gPrev').onclick = async () => { stopPrev(); try { const o = readO(), g = generate(o); await engine.init(); if (engine.playing) engine.stop(); stop(); const spb = 60 / g.bpm, t0 = engine.ctx.currentTime + 0.1; prev = [];
    for (const p of g.parts) { const i = createInstrument(engine.ctx, cloneInstrument(p.instrument), engine.out, RES.sample); await i.ready; prev.push(i); for (const n of p.notes) if (n.t < 16) i.note(n.p, n.v, t0 + n.t * spb, n.d * spb); } toast('Previewing the first 4 bars'); } catch (e) { toast(e.message, 'warn'); } };
  $('#gGo').onclick = () => { try { const o = readO(), g = generate(o); setSetting('gen', { style: o.style, key: o.key, scale: o.scale, chords: o.chords, bpm: o.bpm, bars: o.bars, per: o.chordsPerBar, seed: o.seed }); close(); hooks.generated?.(g, o); } catch (e) { toast(e.message, 'warn'); } };
}
export function onShow() { render(); }
export function onHide() { stop(); if (rec) toggleRec(); }
