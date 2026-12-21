// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Track automation (like Logic's): lanes of points that change a track's volume, pan, an effect parameter
// or (MIDI tracks) the velocity of the notes over time. Shared by live playback and offline rendering.
//   track.auto = { view: 'vol', lanes: [{ target: 'vol' | 'pan' | 'vel' | 'fx:<uid>:<param>', on: true, pts: [[seconds, value], …] }] }
import { FX } from './fx.js';

const dbg = (db) => db <= -60 ? 0 : Math.pow(10, db / 20);
let uidN = 0;
const fxUid = (it) => it.uid ||= 'fx' + Date.now().toString(36) + (uidN++).toString(36);

/** Every parameter of a track that can be automated: { key, label, min, max, unit, def, step } */
export function autoTargets(t) {
  const out = [{ key: 'vol', label: 'Volume', min: -60, max: 6, unit: 'dB', def: t.vol ?? 0, step: 0.1 },
    { key: 'pan', label: 'Pan', min: -1, max: 1, unit: '', def: t.pan ?? 0, step: 0.01 }];
  if (t.type === 'midi') out.push({ key: 'vel', label: 'Velocity (MIDI)', min: 0, max: 2, unit: '×', def: 1, step: 0.01 });
  for (const it of t.fx || []) {
    const d = FX[it.type]; if (!d) continue;
    for (const [k, l, min, max, step] of d.params || []) {
      if (typeof min !== 'number' || typeof max !== 'number') continue;
      out.push({ key: `fx:${fxUid(it)}:${k}`, label: `${d.label} · ${l}`, min, max, unit: '', def: it.p?.[k] ?? min, step: step || 0.01, fx: it, param: k });
    }
  }
  return out;
}
export const targetOf = (t, key) => autoTargets(t).find(x => x.key === key);
export const laneOf = (t, key) => t.auto?.lanes?.find(l => l.target === key);
export const activeLanes = (t) => (t.auto?.lanes || []).filter(l => l.on !== false && l.pts?.length);
export const hasAuto = (mx) => mx.tracks.some(t => activeLanes(t).length);

/** value of a lane at a time (straight lines between points, flat before the first and after the last) */
export function autoAt(lane, time) {
  const p = lane.pts; if (!p?.length) return null;
  if (time <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) if (time <= p[i][0]) { const [t0, v0] = p[i - 1], [t1, v1] = p[i]; return t1 - t0 < 1e-6 ? v1 : v0 + (v1 - v0) * (time - t0) / (t1 - t0); }
  return p[p.length - 1][1];
}
/** velocity multiplier for a MIDI note at a time */
export function velAt(t, time) { const l = laneOf(t, 'vel'); return l && l.on !== false && l.pts?.length ? autoAt(l, time) : 1; }

/** The track's volume, pan and effect list with automation applied at `time` (used by applyMix). */
export function effective(t, time) {
  const L = activeLanes(t); if (!L.length || time == null) return { vol: t.vol, pan: t.pan, fx: t.fx };
  let vol = t.vol, pan = t.pan, fx = t.fx;
  for (const l of L) {
    const v = autoAt(l, time);
    if (l.target === 'vol') vol = v; else if (l.target === 'pan') pan = v;
    else if (l.target.startsWith('fx:')) {
      const [, uid, k] = l.target.split(':'); const i = (t.fx || []).findIndex(x => x.uid === uid); if (i < 0) continue;
      if (fx === t.fx) fx = t.fx.slice(); fx[i] = { ...fx[i], p: { ...fx[i].p, [k]: v } };
    }
  }
  return { vol, pan, fx };
}

/** Called many times a second while playing (and at steps while rendering): moves only the automated params. */
export function applyAuto(ctx, g, mx, time) {
  g.autoTime = time; const now = ctx.currentTime;
  for (const t of mx.tracks) {
    const L = activeLanes(t); if (!L.length) continue; const s = g.tracks.get(t.id); if (!s) continue;
    s.autoLast ||= {};
    for (const l of L) {
      if (l.target === 'vel') continue;
      const v = autoAt(l, time); if (s.autoLast[l.target] === v) continue; s.autoLast[l.target] = v;
      if (l.target === 'vol') { if (s.audible !== false) s.fader.gain.setTargetAtTime(dbg(v), now, 0.012); }
      else if (l.target === 'pan') s.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, v)), now, 0.012);
      else {
        const [, uid, k] = l.target.split(':'); const i = (t.fx || []).findIndex(x => x.uid === uid), node = s.chain.nodes?.[i];
        if (node && node.type === t.fx[i].type) { const it = t.fx[i]; node.set({ ...it, p: { ...it.p, [k]: v } }); }
      }
    }
  }
}
/** how to show a value */
export function fmtVal(tg, v) {
  if (!tg) return String(v);
  if (tg.key === 'vol') return v <= -60 ? '-∞ dB' : (v > 0 ? '+' : '') + v.toFixed(1) + ' dB';
  if (tg.key === 'pan') return Math.abs(v) < 0.01 ? 'centre' : Math.round(Math.abs(v) * 100) + (v < 0 ? ' L' : ' R');
  if (tg.key === 'vel') return Math.round(v * 100) + '%';
  return (Math.abs(v) >= 100 ? Math.round(v) : +v.toFixed(2)) + (tg.unit ? ' ' + tg.unit : '');
}
