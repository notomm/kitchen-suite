// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Guided tour, the same as in Whisk, Pan and Spatula (spotlight + card). The tour keeps its emoji on purpose.
import { $, esc, SET, setSetting } from './ui.js';

const TOUR = [
  { t: 'Welcome to Colander 👋', x: 'A two-minute tour. Colander tests game builds by pressing random keys and clicking inside their window, and keeps the video, the log and a summary. Press OK to continue, or Skip: Workspace ▾ › Take the tour starts it again.' },
  { s: '#wsTabs', ws: 'main', t: '🗂 Two workspaces', x: 'Main is where everything happens. Customize Theme changes colours, font and wallpaper, and is always the last tab.' },
  { s: '#dock-top', ws: 'main', t: '📦 Drop a build', x: 'Drop your game here: the exported game (.exe, .app, .dmg, Linux program) or its folder. Working on a Godot or Unreal project? Drop the project folder: Colander finds your editor and runs it, no export needed.' },
  { s: '#presetSel', ws: 'main', t: '🎛 Presets', x: 'Pick a ready-made setup, like in Adobe Media Encoder: Smoke test, Standard, Stress, Soak… Then change anything. Save preset… keeps your own.' },
  { s: '#dock-center', ws: 'main', t: '🐒 Debug options', x: 'How long to run, how wild the input is, what to record, launch flags and the seed. The same seed repeats exactly the same inputs, so a crash can be reproduced.' },
  { s: '#dock-right', ws: 'main', t: '▶️ Run', x: 'Start Run (Space) and Stop. The timer, a summary of the setup, and buttons that open the log, the recording and the Run Bundles folder.' },
  { s: '#dock-bottom', ws: 'main', t: '🧾 Console, Events, Report', x: 'Everything the game prints, every crash and freeze with its time, and the summary of the run: pass, crash or freeze.' },
  { s: '#windowBtn', ws: 'main', t: '🪟 Panels', x: 'Every panel is a tab: drag it to another side, drag the edges to resize. Window ▾ shows or hides panels; Workspace ▾ › Reset layout puts them back.' },
  { s: '#viewModeBtn', ws: 'main', t: '🔧 Simple or Advanced', x: 'Simple shows what most people need. Advanced adds every option: freeze timeout, edge margin, video FPS, working folder, platform mode…' },
  { s: '#helpBtn', t: '❓ Help is everywhere', x: 'Hover any control for a moment: a tooltip explains it, with an “Open in docs” link. F1 opens the manual. Happy hole hunting!' }];
let TI = 0, C = null, startWs = null;
export async function maybeTour(ctx) {
  if (SET.tour_done) return;
  for (let i = 0; i < 600 && document.querySelector('#splash.open, .modal.open'); i++) await new Promise(r => setTimeout(r, 300));   // wait for the start window
  // never on top of a dialog the user just opened
  const go = () => document.querySelector('#splash.open, .modal.open, body.running') ? setTimeout(go, 500) : startTour(ctx);
  setTimeout(go, 300);
}
export function startTour(ctx) { C = ctx; startWs = ctx.current(); TI = 0; C.closeSplash?.(); $('#tour').classList.add('on'); draw(); }
function end() { $('#tour').classList.remove('on'); $('#tour').innerHTML = ''; setSetting('tour_done', true); if (startWs && C.current() !== startWs) C.use(startWs); removeEventListener('resize', draw); }
async function draw() {
  const st = TOUR[TI], el = $('#tour');
  if (st.ws && C.current() !== st.ws) { await C.use(st.ws); await new Promise(r => setTimeout(r, 120)); }
  const tgt = st.s && $(st.s), r = tgt && tgt.offsetParent !== null ? tgt.getBoundingClientRect() : null;
  el.innerHTML = `<div class="spot"></div><div class="card"><h3>${esc(st.t)}</h3><p>${esc(st.x)}</p><div class="row"><span class="n">${TI + 1} / ${TOUR.length}</span>${TI ? '<button id="tBack">Back</button>' : ''}<button id="tSkip">Skip</button><button class="primary" id="tOk">${TI === TOUR.length - 1 ? 'Finish' : 'OK'}</button></div></div>`;
  const spot = $('.spot', el), card = $('.card', el);
  if (r) {
    Object.assign(spot.style, { left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' });
    // the card always sits outside the highlighted area: right, left, below or above, wherever it fits
    const cw = 340, ch = card.offsetHeight, gap = 16, m = 8;
    const fitX = (x) => Math.min(innerWidth - cw - m, Math.max(m, x)), fitY = (y) => Math.min(innerHeight - ch - m, Math.max(m, y));
    const sides = [
      { room: innerWidth - r.right - gap, need: cw, at: () => [r.right + gap, fitY(r.top)] },
      { room: r.left - gap, need: cw, at: () => [r.left - gap - cw, fitY(r.top)] },
      { room: innerHeight - r.bottom - gap, need: ch, at: () => [fitX(r.left + r.width / 2 - cw / 2), r.bottom + gap] },
      { room: r.top - gap, need: ch, at: () => [fitX(r.left + r.width / 2 - cw / 2), r.top - gap - ch] }];
    let side = sides.find(sd => sd.room >= sd.need + m), x, y, inside = false;
    if (side) [x, y] = side.at();
    else {
      // the area fills most of the window: put the card against the edge with the most room and point at the area
      side = sides.reduce((a, b) => (b.room > a.room ? b : a)); inside = true;
      const i = sides.indexOf(side);
      [x, y] = [[innerWidth - cw - m, fitY(r.top + 12)], [m, fitY(r.top + 12)], [fitX(r.left + r.width / 2 - cw / 2), innerHeight - ch - m], [fitX(r.left + r.width / 2 - cw / 2), m]][i];
    }
    card.classList.toggle('inside', inside);
    if (inside) card.insertAdjacentHTML('afterbegin', `<div class="tpoint">${['← here', '→ here', '↑ here', '↓ here'][sides.indexOf(side)]}</div>`);
    Object.assign(card.style, { left: x + 'px', top: y + 'px' });
  } else { Object.assign(spot.style, { left: innerWidth / 2 + 'px', top: innerHeight / 2 + 'px', width: '0px', height: '0px' }); Object.assign(card.style, { left: innerWidth / 2 - 170 + 'px', top: innerHeight / 2 - 90 + 'px' }); }
  $('#tOk').onclick = () => { if (TI === TOUR.length - 1) end(); else { TI++; draw(); } }; $('#tSkip').onclick = end;
  $('#tBack') && ($('#tBack').onclick = () => { TI--; draw(); }); $('#tOk').focus();
  el.onkeydown = (e) => { if (e.key === 'Escape') end(); };
  removeEventListener('resize', draw); addEventListener('resize', draw);
}
