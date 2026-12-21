// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Guided tour, in the same style as Whisk's (spotlight + card). Emoji are welcome here, as in Whisk.
import { $, esc, SET, setSetting } from './ui.js';

const TOUR = [
  { t: 'Welcome to Pan 👋', x: 'A two-minute tour of the interface. Press OK to continue, or Skip: you can start it again from Workspace ▾ › Take the tour.' },
  { s: '#wsTabs', ws: 'voice', t: '🗂 Workspaces', x: 'Each tab is a workspace: Voice, SFX and Cries make sounds from code, Quick FX effects one sound, MIDI writes music, Mixer puts everything together. ＋ makes your own workspace. Customize Theme is always last.' },
  { s: '#viewport .card', ws: 'voice', t: '🔊 The sound screen', x: 'Click it (or press Space) to play. Every change re-renders the sound in a moment. R makes a random one, M mutates it a little.' },
  { s: '#dockL', ws: 'voice', t: '📚 Panels', x: 'Presets, Kits, Parameters, Qualities… are panels. Drag a panel’s tab to move it to another side, under the sound, or out of the window to make it float. Drag the edges to resize.' },
  { s: '#windowBtn', ws: 'voice', t: '🪟 Window ▾', x: 'Shows or hides panels for this workspace, like in Adobe apps: Inputs, Meter and Tuner are here too. Your layout is remembered per workspace.' },
  { s: '#workspaceBtn', ws: 'voice', t: '🧩 Workspace ▾', x: 'Make, duplicate, rename, export or import workspaces. Try “Recording”: the Mixer with Inputs, Tuner and Meter already in place.' },
  { s: '#dockR', ws: 'voice', t: '🎛 Parameters', x: 'Every knob of the sound. Hover any of them for a moment to see what it does, with a link to the manual.' },
  { s: '#sfxCats', ws: 'sfx', t: '💥 Sound effects', x: 'Click a kind of sound – coin, laser, explosion, jump… – and Pan makes a new one each time. Then refine it like any other sound.' },
  { s: '#mixWS', ws: 'mix', t: '🎚 Mixer', x: 'Tracks, clips and recording. Drag sounds from Kits, Library or Files onto a track. Arm several tracks with ● to record them together; 🎧 lets you hear your guitar through amps and pedals.' },
  { s: '#mxLL', ws: 'mix', t: '⚡ Low Latency Mode', x: 'While you play live, it bypasses effects that add delay so monitoring feels instant, like Logic’s Low Latency Mode. The Inputs panel shows the latency in milliseconds.' },
  { s: '#midiWS', ws: 'midi', t: '🎹 MIDI', x: 'Click to add notes, play with your computer keyboard (A W S E D…) or a MIDI keyboard. Generate… writes whole tracks from a key, chords and a style.' },
  { s: '#dockL', ws: 'mix', t: '📦 Kits', x: 'Collect your sounds in kits with folders, then File ▸ Export kit writes them all as WAV, MP3 or MIDI for Godot, Unity or Unreal.' },
  { s: '#saveBtn', t: '💾 Save', x: 'Ctrl+S saves the whole project as a .pan file, kits included. The start window lists your recent projects.' },
  { s: '#helpBtn', t: '❓ Help is everywhere', x: 'Hover any button for a moment: a tooltip explains it, with an “Open in docs” link. F1 opens the manual. Have fun!' }];
let TI = 0, C = null, startWs = null;
export async function maybeTour(ctx) {
  if (SET.tour_done) return;
  for (let i = 0; i < 600 && document.querySelector('#splash.open, .modal.open'); i++) await new Promise(r => setTimeout(r, 300));   // wait for the start window
  setTimeout(() => startTour(ctx), 300);
}
export function startTour(ctx) { C = ctx; startWs = ctx.current(); TI = 0; C.closeTheme(); $('#tour').classList.add('on'); draw(); }
function end() { $('#tour').classList.remove('on'); $('#tour').innerHTML = ''; setSetting('tour_done', true); if (startWs && C.current() !== startWs) C.use(startWs); removeEventListener('resize', draw); }
async function draw() {
  const st = TOUR[TI], el = $('#tour');
  if (st.ws && C.current() !== st.ws) { await C.use(st.ws); await new Promise(r => setTimeout(r, 120)); }
  const tgt = st.s && $(st.s), r = tgt && tgt.offsetParent !== null ? tgt.getBoundingClientRect() : null;
  el.innerHTML = `<div class="spot"></div><div class="card"><h3>${esc(st.t)}</h3><p>${esc(st.x)}</p><div class="row"><span class="n">${TI + 1} / ${TOUR.length}</span>${TI ? '<button id="tBack">Back</button>' : ''}<button id="tSkip">Skip</button><button class="primary" id="tOk">${TI === TOUR.length - 1 ? 'Finish' : 'OK'}</button></div></div>`;
  const spot = $('.spot', el), card = $('.card', el);
  if (r) {
    Object.assign(spot.style, { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' }); const cw = 340, ch = card.offsetHeight;
    let x = r.right + 14, y = r.top; if (x + cw > innerWidth - 8) x = r.left - cw - 14;
    if (x < 8) { x = Math.min(innerWidth - cw - 8, Math.max(8, r.left + r.width / 2 - cw / 2)); y = r.bottom + 14; if (y + ch > innerHeight - 8) y = Math.max(8, r.top - ch - 14); }
    if (r.width > innerWidth * 0.45 && r.height > innerHeight * 0.5) { x = r.left + r.width / 2 - cw / 2; y = r.top + r.height / 2 - ch / 2; }
    Object.assign(card.style, { left: x + 'px', top: Math.max(8, Math.min(innerHeight - ch - 8, y)) + 'px' });
  } else { Object.assign(spot.style, { left: innerWidth / 2 + 'px', top: innerHeight / 2 + 'px', width: '0px', height: '0px' }); Object.assign(card.style, { left: innerWidth / 2 - 170 + 'px', top: innerHeight / 2 - 90 + 'px' }); }
  $('#tOk').onclick = () => { if (TI === TOUR.length - 1) end(); else { TI++; draw(); } }; $('#tSkip').onclick = end;
  $('#tBack') && ($('#tBack').onclick = () => { TI--; draw(); }); $('#tOk').focus();
  el.onkeydown = (e) => { if (e.key === 'Escape') end(); };
  removeEventListener('resize', draw); addEventListener('resize', draw);
}
