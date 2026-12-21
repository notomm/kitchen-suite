// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// First-start guided tour (about 2 minutes, skippable). It keeps its emoji on
// purpose: the tour looks the same in every Kitchen Suite program.
import { $, h, esc } from './ui.js';
import { setSetting } from './state.js';

const STEPS = [
  { sel: null, t: '👋 Welcome to Diffuser', b: 'Diffuser makes real-time effects for games: you build them on a timeline like Godot\'s AnimationPlayer, preview them live, then bake and export them. This tour takes about two minutes.' },
  { sel: '#ws-tabs', t: '🗂️ Workspaces', b: 'Tabs at the top switch between layouts made for one job, like Blender. <b>Layout</b> builds the scene, <b>Animation</b> gives the timeline more room. The <b>+</b> saves your own layout.' },
  { sel: '[data-panel=scene]', t: '🌳 The Scene panel', b: 'Every node of your scene, like Godot\'s Scene dock. Drag a node onto another to make it a child. Double-click to rename. <b>Add</b> (Shift+A) makes shapes, cameras and lights.' },
  { sel: '[data-panel=viewport]', t: '🧊 The 3D viewport', b: 'Left-drag orbits, right-drag pans, the wheel zooms. Click to select. <kbd>G</kbd> <kbd>R</kbd> <kbd>S</kbd> move, rotate and scale like Blender; then <kbd>X</kbd> <kbd>Y</kbd> <kbd>Z</kbd> lock an axis. The round gizmo top right snaps to front, side and top views.' },
  { sel: '[data-panel=inspector]', t: '🔧 The Inspector', b: 'Properties of the selected node. The 🔑 key icon next to a property puts a key at the playhead, exactly like Godot.' },
  { sel: '[data-panel=animation]', t: '🎬 The timeline', b: 'Your animations, tracks and keys. Drag keys, right-click for easing, press <kbd>Space</kbd> to play. Turn on <b>Auto-key</b> and every move writes a key.' },
  { sel: '#mb-file', t: '📥 Import', b: 'File ▾ › Import brings in <b>.blend</b> files (through your Blender), Whisk <b>.wsk</b> kits and .glb, .gltf, .obj, .fbx models. You can also drop files on the window.' },
  { sel: '#btn-save', t: '💾 Save', b: '<kbd>Ctrl</kbd>+<kbd>S</kbd> saves a <b>.dfsr</b> project: scene, timeline and every imported file in one file you can send to a friend. Unsaved work is kept in a recovery copy.' },
  { sel: '#btn-claude', t: '🤖 Claude', b: 'Claude Code can drive Diffuser: add nodes, set keys, import files and save. This button shows the one command to run.' },
  { sel: '#btn-help', t: '❓ Help everywhere', b: 'Rest the mouse on any control for a tip, with <b>Open in docs ›</b> to the right page. <kbd>F1</kbd> opens the manual. Have fun! 🎉' },
];
let i = 0, hl, card;
export function startTour() {
  end(); i = 0;
  hl = h('<div class="tour-hl"></div>'); card = h('<div class="tour-card"></div>');
  document.body.append(hl, card);
  addEventListener('keydown', onKey, true);
  show();
}
function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(true); } else if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); next(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); back(); } }
function next() { if (i < STEPS.length - 1) { i++; show(); } else end(true); }
function back() { if (i > 0) { i--; show(); } }
function end(done) { if (hl) { hl.remove(); card.remove(); hl = card = null; removeEventListener('keydown', onKey, true); } if (done) setSetting('tourDone', true); }
function show() {
  const s = STEPS[i]; const el = s.sel ? $(s.sel) : null;
  const r = el && el.offsetParent !== null ? el.getBoundingClientRect() : null;
  if (r) Object.assign(hl.style, { display: 'block', left: r.left - 4 + 'px', top: r.top - 4 + 'px', width: r.width + 8 + 'px', height: r.height + 8 + 'px' });
  else Object.assign(hl.style, { display: 'block', left: innerWidth / 2 + 'px', top: innerHeight / 2 + 'px', width: '0px', height: '0px' });
  card.innerHTML = `<h3>${s.t}</h3><div>${s.b}</div><div class="btns"><span class="step">${i + 1} / ${STEPS.length}</span><button data-a="skip">Skip</button>${i ? '<button data-a="back">Back</button>' : ''}<button class="primary" data-a="next">${i === STEPS.length - 1 ? 'Finish' : 'OK'}</button></div>`;
  card.querySelector('[data-a=next]').onclick = next; card.querySelector('[data-a=skip]').onclick = () => end(true);
  const b = card.querySelector('[data-a=back]'); if (b) b.onclick = back;
  const cw = 330, ch = card.offsetHeight || 180;
  let x, y;
  if (!r) { x = innerWidth / 2 - cw / 2; y = innerHeight / 2 - ch / 2; }
  else if (r.right + cw + 20 < innerWidth) { x = r.right + 14; y = r.top; }
  else if (r.left - cw - 20 > 0) { x = r.left - cw - 14; y = r.top; }
  else { x = Math.min(innerWidth - cw - 10, Math.max(10, r.left)); y = r.bottom + 14 + ch < innerHeight ? r.bottom + 14 : r.top - ch - 14; }
  card.style.left = Math.max(10, x) + 'px'; card.style.top = Math.max(10, Math.min(innerHeight - ch - 10, y)) + 'px';
}
