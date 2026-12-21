// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Guided tour, the same in every Kitchen Suite program (spotlight + card). The tour keeps its emoji on purpose.
import { $, esc, SET, setSetting } from './ui.js';

const TOUR = [
  { t: 'Welcome to Spatula 👋', x: 'A two-minute tour of the interface. Press OK to continue, or Skip: you can start it again from Workspace ▾ › Take the tour, or from the start window.' },
  { s: '#wsTabs', ws: 'layout', t: '🗂 Workspaces', x: 'Each tab is a workspace, like in Blender: Layout to bring things in and place them, Animation with a big timeline, Mocap for motion capture from video. ＋ makes your own. Customize Theme is always last.' },
  { s: '.vtbar .dimseg', ws: 'layout', t: '🧭 2D and 3D', x: 'Switch the viewport between 3D (models, bones; orbit with the left mouse, pan with the right, wheel to zoom) and 2D (pictures and puppets, in pixels with Y down, like Godot). The blue frame is the game window.' },
  { s: '.vtbar .toolseg', ws: 'layout', t: '🛠 Tools', x: 'Select (Q), Move (W), Rotate (E) and Scale (R), the same keys as Godot. T opens the tool menu. Drag the gizmo handles to change the selected node.' },
  { s: '#dockL', ws: 'layout', t: '🌳 Scene and Assets', x: 'Scene lists your nodes like Godot’s scene tree: open a model to reach its bones. Assets keeps every file you imported inside the project. Drag a panel’s tab to move it anywhere, or out to make it float.' },
  { s: '#dockR', ws: 'layout', t: '🎛 Inspector', x: 'The properties of the selected node, with Godot’s names. The little key button next to each one inserts a key at the playhead. Drag a label left and right to change its value.' },
  { s: '#dockB', ws: 'animate', t: '🎞 The Animation panel', x: 'A copy of Godot’s AnimationPlayer: the five play buttons, the animation list, Autoplay, length and loop mode. Tracks are grouped by node; drag keys, box-select them, right-click for easing and more.' },
  { s: '#tlAdd', ws: 'animate', t: '➕ Tracks', x: 'Add Track ▾ makes property, 3D position, rotation and scale, blend shape, Bezier curve, method call, audio and animation tracks, exactly like Godot. The curve button opens the Bezier editor.' },
  { s: '#tlRec', ws: 'animate', t: '🔴 Keys the After Effects way', x: 'Once a property has a track, changing it writes a key at the playhead. Turn on Auto-key to record every change. K keys the selected node’s position, rotation and scale.' },
  { s: '#wsTabs [data-wsid=mocap]', ws: 'layout', t: '🎥 Mocap', x: 'Motion capture from a video, with a model that runs on this computer only (no API calls). If you skipped the model, this tab is locked: install it any time in Preferences ▸ Motion capture.' },
  { s: '#saveBtn', t: '💾 Save', x: 'Ctrl+S saves the whole project as a .spat file, with every model and picture inside. While you have unsaved changes, a recovery copy is kept too.' },
  { s: '#helpBtn', t: '❓ Help is everywhere', x: 'Rest the mouse on any button for a moment: a tooltip explains it, with an “Open in docs” link. F1 opens the manual. Have fun!' }];
let TI = 0, C = null, startWs = null;
export async function maybeTour(ctx) {
  if (SET.tour_done) return;
  for (let i = 0; i < 600 && document.querySelector('#splash.open, .modal.open, #bigModal.open'); i++) await new Promise(r => setTimeout(r, 300));   // wait for the start window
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
