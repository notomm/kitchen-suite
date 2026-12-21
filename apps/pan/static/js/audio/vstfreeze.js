// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// VST3 plug-ins on a track are "frozen" like in Logic: Pan's engine renders the track through its plug-ins and the
// mixer plays that render (then Pan's own effects, pan, fader and automation work live on top).
// This file decides whether a track uses plug-ins and whether its render still matches the track.
import { laneOf } from './automation.js';

const on = (s) => s && s.on !== false;
export const vstInst = (t) => t.type === 'midi' && on(t.vst?.inst) ? t.vst.inst : null;
export const vstFx = (t) => (t.vst?.fx || []).filter(on);
export const vstActive = (t) => !!(vstInst(t) || vstFx(t).length);
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + ':' + str.length; }
/** a fingerprint of everything that changes the render: the clips, the notes, the tempo and every plug-in's settings */
export function vstKey(t, mx, R) {
  const clips = t.clips.filter(c => !c.mute).map(c => {
    if (t.type !== 'midi') return [c.asset, c.start, c.len, c.offset || 0, c.rate || 1, c.gain || 0, c.fadeIn || 0, c.fadeOut || 0, c.reverse ? 1 : 0, c.loopLen || 0];
    const m = R?.midi?.(c.midi); return [c.start, c.len, c.offset || 0, c.loop ? 1 : 0, m?.beats, JSON.stringify(m?.notes || [])];
  });
  const vel = t.type === 'midi' ? JSON.stringify(laneOf(t, 'vel') || null) : '';
  const panInst = t.type === 'midi' && !vstInst(t) ? JSON.stringify(t.instrument || null) : '';
  const slots = [vstInst(t), ...vstFx(t)].filter(Boolean).map(s => [s.path, s.plugin || '', s.state ? hash(s.state) : '']);
  return hash(JSON.stringify([clips, mx.bpm || 120, vel, panInst, slots]));
}
export const vstFresh = (t, mx, R) => !!t.vstRender && t.vstRender.key === vstKey(t, mx, R);
