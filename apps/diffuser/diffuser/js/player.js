// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Playback and the evaluated scene: what every node looks like at the playhead.
// The viewport and the Inspector read PL.ev; only this module moves the playhead.
import { bus, S, SET } from './state.js';
import { P, currentAnim, animById } from './doc.js';
import { evaluate, advance } from './anim.js';
import { clamp } from './ui.js';

export const PL = { ev: new Map(), dir: 1 };

export function reevaluate() { PL.ev = evaluate(currentAnim(), S.time); bus.emit('evaluated'); }
export function setTime(t, { snap = false } = {}) {
  const a = currentAnim();
  let nt = Math.max(0, t);
  if (a) nt = clamp(nt, 0, a.length);
  if (snap && a && SET.snapAnim && a.step > 0) nt = Math.round(nt / a.step) * a.step;
  S.time = Math.round(nt * 10000) / 10000;
  bus.emit('time'); reevaluate();
}
export function setAnim(id) {
  S.anim = animById(id) ? id : (P.doc.animations[0]?.id || null);
  P.doc.player.current = S.anim;
  S.keySel = []; S.trackSel = null;
  const a = currentAnim(); if (a && S.time > a.length) S.time = a.length;
  bus.emit('anim'); reevaluate();
}

let raf = 0, last = 0;
function tick(now) {
  const a = currentAnim();
  if (!S.playing || !a) { stop(); return; }
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const r = advance(a, S.time, dt, PL.dir);
  S.time = r.t; PL.dir = r.dir;
  bus.emit('time'); reevaluate();
  if (r.stop) { stop(); return; }
  raf = requestAnimationFrame(tick);
}
// dir 1 forward, -1 backward; fromEdge starts at the start (or the end when playing backward)
export function play(dir = 1, fromEdge = false) {
  const a = currentAnim(); if (!a) return;
  if (fromEdge) S.time = dir > 0 ? 0 : a.length;
  else if (a.loop === 'none' && ((dir > 0 && S.time >= a.length) || (dir < 0 && S.time <= 0))) S.time = dir > 0 ? 0 : a.length;
  PL.dir = dir; S.playing = dir;
  cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(tick);
  bus.emit('playing');
}
export function stop(rewind = false) {
  cancelAnimationFrame(raf); raf = 0;
  const was = S.playing; S.playing = 0;
  if (rewind) setTime(0);
  if (was || rewind) bus.emit('playing');
}
export const togglePlay = () => (S.playing ? stop() : play(1));

bus.on('doc', reevaluate);
bus.on('doc-soft', reevaluate);
