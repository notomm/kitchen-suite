// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Animation Tree: a 1:1 model of Godot 4's AnimationTree with an AnimationNodeStateMachine root (no DOM).
// doc.tree = { states: [{ id, name, type: 'animation' | 'blend1d', anim, x, y, blend: { param, min, max, points: [{ anim, pos }] } }],
//              transitions: [{ id, from, to, switch: 'immediate'|'sync'|'at_end', xfade, advance: 'auto'|'enabled'|'disabled', condition, priority }],
//              start: stateId, params: { name: { type: 'bool' | 'float', value } } }
// Godot: states -> AnimationNodeAnimation / AnimationNodeBlendSpace1D, transitions -> AnimationNodeStateMachineTransition
// (advance_mode, advance_condition, switch_mode, xfade_time), "Start" -> the start state; conditions are parameters/conditions/<name>,
// blend positions parameters/<state>/blend_position.
import { newId } from './anim.js';

export const SWITCH = [['immediate', 'Immediate'], ['sync', 'Sync'], ['at_end', 'At End']];
export const ADVANCE = [['auto', 'Auto'], ['enabled', 'Enabled (travel only)'], ['disabled', 'Disabled']];
export const newTree = () => ({ states: [], transitions: [], start: null, params: {} });
export function uniqueStateName(tree, n) { n = String(n || 'State').replace(/[/:]/g, '_').trim() || 'State'; if (['Start', 'End'].includes(n)) n += '_'; if (!tree.states.some(s => s.name === n)) return n; let i = 2; while (tree.states.some(s => s.name === n + i)) i++; return n + i; }
export function addState(tree, o) {
  const s = { id: newId('s'), name: uniqueStateName(tree, o.name || o.anim || 'State'), type: o.type || 'animation', anim: o.anim || null, x: o.x ?? 200, y: o.y ?? 120 };
  if (s.type === 'mask') s.mask = { base: o.mask?.base || null, overlay: o.mask?.overlay || null, bone: o.mask?.bone || '', face: o.mask?.face || null };
  if (s.type === 'blend1d') { s.blend = { param: o.param || 'speed', min: 0, max: 1, points: o.points || [] }; tree.params[s.blend.param] ||= { type: 'float', value: 0 }; }
  tree.states.push(s); if (!tree.start) tree.start = s.id; return s;
}
export function addTransition(tree, from, to, o = {}) {
  if (from === to || tree.transitions.some(t => t.from === from && t.to === to)) return null;
  const t = { id: newId('x'), from, to, switch: o.switch || 'immediate', xfade: o.xfade ?? 0.2, advance: o.advance || 'auto', condition: o.condition || '', priority: 1 };
  tree.transitions.push(t); if (t.condition) tree.params[t.condition] ||= { type: 'bool', value: false }; return t;
}
export function removeState(tree, id) { tree.states = tree.states.filter(s => s.id !== id); tree.transitions = tree.transitions.filter(t => t.from !== id && t.to !== id); if (tree.start === id) tree.start = tree.states[0]?.id || null; }
/** tidy parameters: keep the ones used by conditions and blend spaces */
export function syncParams(tree) {
  const used = new Map(); for (const t of tree.transitions) if (t.condition) used.set(t.condition, 'bool'); for (const s of tree.states) if (s.type === 'blend1d') used.set(s.blend.param, 'float');
  const p = {}; for (const [k, type] of used) p[k] = tree.params[k]?.type === type ? tree.params[k] : { type, value: type === 'bool' ? false : 0 }; tree.params = p;
}

// ---------------------------------------------------------------- playback (the preview), following Godot's rules
/** the animations a state plays and their weights (a blend space mixes its two nearest points) */
export function stateLayers(state, params) {
  if (!state) return [];
  if (state.type === 'animation') return state.anim ? [{ anim: state.anim, w: 1 }] : [];
  // Body-Mask: the base clip everywhere, the overlay on the split bone and below (the viewport and the export apply the mask)
  // + an optional Face layer on top (mask.face): the face clip drives the face (blend shapes, face bones, swap groups), the others the rest
  if (state.type === 'mask') { const m = state.mask || {}, nf = !!m.face; return [m.base && { anim: m.base, w: 1, mask: { bone: m.bone, side: 'base', other: m.overlay, noFace: nf } }, m.overlay && m.bone && { anim: m.overlay, w: 1, mask: { bone: m.bone, side: 'overlay', noFace: nf } }, nf && { anim: m.face, w: 1, mask: { bone: '@face', side: 'overlay' } }].filter(Boolean); }
  const pts = [...state.blend.points].filter(p => p.anim).sort((a, b) => a.pos - b.pos); if (!pts.length) return [];
  const x = params[state.blend.param]?.value ?? 0;
  if (x <= pts[0].pos) return [{ anim: pts[0].anim, w: 1 }]; if (x >= pts[pts.length - 1].pos) return [{ anim: pts[pts.length - 1].anim, w: 1 }];
  for (let i = 0; i < pts.length - 1; i++) if (x >= pts[i].pos && x <= pts[i + 1].pos) { const f = (x - pts[i].pos) / ((pts[i + 1].pos - pts[i].pos) || 1); return [{ anim: pts[i].anim, w: 1 - f }, { anim: pts[i + 1].anim, w: f }]; }
  return [];
}
export function newPlayback(tree) { return { cur: tree.start, t: 0, prev: null, prevT: 0, fade: 0, fadeLen: 0, path: [], ended: false }; }
const lengthOf = (tree, s, anims) => Math.max(...stateLayers(s, tree.params).map(l => anims(l.anim)?.length || 0), 0.001);
/** shortest path of enabled transitions from a to b (Godot's travel) */
export function findPath(tree, a, b) {
  const prev = new Map([[a, null]]), q = [a];
  while (q.length) { const x = q.shift(); if (x === b) break; for (const t of tree.transitions) if (t.from === x && t.advance !== 'disabled' && !prev.has(t.to)) { prev.set(t.to, t); q.push(t.to); } }
  if (!prev.has(b)) return null; const path = []; let c = b; while (prev.get(c)) { const t = prev.get(c); path.unshift(t); c = t.from; } return path;
}
function go(pb, tree, t, anims) {
  pb.driver = t.condition || null; pb.via = t.id; pb.from = pb.cur; pb.prev = pb.cur; pb.prevT = pb.t; pb.fadeLen = Math.max(0, t.xfade || 0); pb.fade = pb.fadeLen; pb.cur = t.to;
  pb.t = t.switch === 'sync' ? pb.prevT % lengthOf(tree, tree.states.find(s => s.id === t.to), anims) : 0; pb.ended = false;
}
/** advance the preview by dt seconds: auto transitions, conditions, At End, travel paths, cross-fades */
export function stepPlayback(pb, tree, dt, anims) {
  const st = (id) => tree.states.find(s => s.id === id); const s = st(pb.cur); if (!s) return pb;
  const L = lengthOf(tree, s, anims), loops = stateLayers(s, tree.params).every(l => anims(l.anim)?.loop !== 'none');
  const before = pb.t; pb.t += dt; if (pb.t >= L) { if (loops) pb.t %= L; else { pb.t = L; pb.ended = true; } }
  if (pb.prev) { pb.prevT += dt; pb.fade = Math.max(0, pb.fade - dt); if (!pb.fade) pb.prev = null; }
  const atEnd = pb.ended || (loops && pb.t < before);
  // a travel in progress takes the next transition on its path
  if (pb.path.length) { const t = pb.path[0]; if (t.from === pb.cur && (t.switch !== 'at_end' || atEnd)) { pb.path.shift(); go(pb, tree, t, anims); } return pb; }
  const out = tree.transitions.filter(t => t.from === pb.cur && t.advance === 'auto' && (!t.condition || tree.params[t.condition]?.value) && !bounce(pb, tree, t)).sort((a, b) => a.priority - b.priority);
  for (const t of out) if (t.switch !== 'at_end' || atEnd) { go(pb, tree, t, anims); break; }
  return pb;
}
/** a ping-pong: t goes straight back to the state we came from while the condition that brought us here is still on (both
 *  "moving" and "stopped" ticked): the preview stays where it is and the Parameters panel flags the conflict */
export function bounce(pb, tree, t) { if (!pb.from || t.to !== pb.from || !t.condition) return false; const via = tree.transitions.find(x => x.id === pb.via); return !!(via?.condition && tree.params[via.condition]?.value); }
/** the conditions that lead straight back over a transition with condition c (its opposites: moving ↔ stopped, running ↔ walking) */
export function opposites(tree, c) { const out = new Set(); for (const t of tree.transitions) if (t.condition === c) for (const u of tree.transitions) if (u.from === t.to && u.to === t.from && u.condition && u.condition !== c) out.add(u.condition); return [...out]; }
/** travel to a state (like AnimationNodeStateMachinePlayback.travel): follows the shortest path, or jumps when there is none */
export function travel(pb, tree, to, anims) {
  if (pb.cur === to) return true; const p = findPath(tree, pb.cur, to);
  if (!p) { pb.prev = pb.cur; pb.prevT = pb.t; pb.fade = pb.fadeLen = 0; pb.cur = to; pb.t = 0; pb.path = []; return false; }
  const first = p.shift(); pb.path = p; if (first.switch !== 'at_end') go(pb, tree, first, anims); else pb.path.unshift(first); return true;
}
/** all the animations playing now and their weights: [{ anim, t, w }] */
export function playbackLayers(pb, tree, anims) {
  const st = (id) => tree.states.find(s => s.id === id); const f = pb.prev && pb.fadeLen ? pb.fade / pb.fadeLen : 0; const out = [];
  for (const l of stateLayers(st(pb.cur), tree.params)) out.push({ anim: l.anim, t: wrap(pb.t, anims(l.anim)), w: l.w * (1 - f) });
  if (pb.prev && f > 0) for (const l of stateLayers(st(pb.prev), tree.params)) out.push({ anim: l.anim, t: wrap(pb.prevT, anims(l.anim)), w: l.w * f });
  return out.filter(l => l.w > 1e-4);
}
const wrap = (t, a) => { if (!a) return t; return a.loop === 'none' ? Math.min(t, a.length) : t % Math.max(1e-6, a.length); };
/** keep the tree's references when an animation is renamed */
export function renameTreeAnim(tree, from, to) { if (!tree) return; for (const s of tree.states) { if (s.anim === from) s.anim = to; for (const p of s.blend?.points || []) if (p.anim === from) p.anim = to; } }

// ---------------------------------------------------------------- Easy Mode: a simple setup compiled into the same state machine
// The form (presets, animation pickers, one-shots) writes ordinary states and transitions, marked `easy`, into the tree:
// the graph shows them, Godot gets the same AnimationNodeStateMachine. Applying again replaces only what Easy Mode made.
export const EASY_DEFAULT = { mode: 'states', idle: null, walk: null, run: null, walkPos: 0.5, param: 'speed', xfade: 0.2, sync: true, oneshots: [] };
export const PRESETS = {
  loco: { label: 'Idle ↔ Walk ↔ Run', mode: 'states', hint: 'Separate states switched by conditions: moving / stopped / running / walking.' },
  blend: { label: 'Blend by speed', mode: 'blend', hint: 'One Locomotion state that blends idle → walk → run by a speed parameter (0 to 1).' },
};
/** a first guess of which animation is which, from their names */
export function guessEasy(names) {
  const find = (re) => names.find(n => re.test(n)) || null;
  const idle = find(/idle|stand|breath/i), walk = find(/walk/i), run = find(/run|sprint|jog/i);
  const oneshots = names.filter(n => /jump|attack|hit|punch|kick|shoot|slash|wave|dodge|roll|hurt|die|death|cast/i.test(n) && ![idle, walk, run].includes(n)).slice(0, 6)
    .map(n => ({ anim: n, cond: condName(n), back: true }));
  return { ...EASY_DEFAULT, idle: idle || names[0] || null, walk, run, oneshots };
}
export const condName = (n) => String(n).toLowerCase().replace(/^.*?\b(jump|attack|hit|punch|kick|shoot|slash|wave|dodge|roll|hurt|die|death|cast)\b.*$/, '$1').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '') || 'trigger';
/** write the Easy Mode setup into the tree (returns a summary) */
export function compileEasy(tree, cfg) {
  const gen = new Set(tree.states.filter(s => s.easy).map(s => s.id)), startWasEasy = !tree.start || gen.has(tree.start);
  tree.states = tree.states.filter(s => !s.easy); tree.transitions = tree.transitions.filter(t => !t.easy && !gen.has(t.from) && !gen.has(t.to));
  const mk = (o) => { const s = addState(tree, o); s.easy = true; return s; };
  const link = (a, b, o) => { if (!a || !b) return; const t = addTransition(tree, a.id, b.id, { xfade: cfg.xfade, advance: 'auto', ...o }); if (t) t.easy = true; };
  let loco = [], entry = null;
  if (cfg.mode === 'blend') {
    const points = [[cfg.idle, 0], [cfg.walk, cfg.walkPos ?? 0.5], [cfg.run, 1]].filter(([a]) => a).map(([anim, pos]) => ({ anim, pos }));
    if (points.length) { const s = mk({ type: 'blend1d', name: 'Locomotion', param: cfg.param || 'speed', points, x: 200, y: 120 }); s.blend.min = 0; s.blend.max = 1; loco = [s]; entry = s; }
  } else {
    const I = cfg.idle && mk({ name: 'Idle', anim: cfg.idle, x: 200, y: 120 }), W = cfg.walk && mk({ name: 'Walk', anim: cfg.walk, x: 420, y: 120 }), R = cfg.run && mk({ name: 'Run', anim: cfg.run, x: 640, y: 120 });
    const sw = cfg.sync ? 'sync' : 'immediate';
    link(I, W, { condition: 'moving' }); link(W, I, { condition: 'stopped' });
    link(W, R, { condition: 'running', switch: sw }); link(R, W, { condition: 'walking', switch: sw });
    if (I && R) { link(I, R, { condition: 'running' }); link(R, I, { condition: 'stopped' }); }
    loco = [I, W, R].filter(Boolean); entry = I || W || R;
  }
  (cfg.oneshots || []).filter(o => o.anim).forEach((o, i) => {
    const s = mk({ name: o.anim, anim: o.anim, x: 200 + i * 200, y: 300 });
    for (const l of loco) link(l, s, { condition: o.cond || condName(o.anim) });
    if (o.back !== false && entry) link(s, entry, { switch: 'at_end' });
  });
  if (entry && startWasEasy) tree.start = entry.id;
  syncParams(tree); tree.easy = JSON.parse(JSON.stringify(cfg));
  return { states: tree.states.filter(s => s.easy).length, transitions: tree.transitions.filter(t => t.easy).length, params: Object.keys(tree.params) };
}
/**
 * Why the preview is where it is (the live Parameters panel): the parameter that brought the current state in (the active
 * driver), the transition that fires next, and for every parameter a badge: driving, next, overridden (a lower priority loses,
 * as in Godot: the lowest priority number wins), travel-only, unused here, or off. status never leaves a stop unexplained.
 */
export function explainPlayback(pb, tree, anims) {
  const st = (id) => tree.states.find(s => s.id === id), cur = st(pb.cur), outs = tree.transitions.filter(t => t.from === pb.cur);
  const blocked = outs.filter(t => t.advance === 'auto' && t.condition && tree.params[t.condition]?.value && bounce(pb, tree, t));
  const ready = outs.filter(t => t.advance === 'auto' && (!t.condition || tree.params[t.condition]?.value) && !bounce(pb, tree, t)).sort((a, b) => (a.priority ?? 1) - (b.priority ?? 1));
  const win = ready[0] || null, name = (id) => st(id)?.name || '?', params = {};
  for (const [k, p] of Object.entries(tree.params || {})) {
    if (p.type !== 'bool') { const bs = tree.states.find(s => s.type === 'blend1d' && s.blend.param === k); params[k] = bs && bs.id === pb.cur ? { badge: 'driving', note: `blends ${bs.name}` } : { badge: 'off', note: bs ? `blends ${bs.name} (not playing)` : '' }; continue; }
    const mine = outs.filter(t => t.condition === k);
    if (!p.value) params[k] = pb.driver === k ? { badge: 'driving', note: `brought ${cur?.name} in (now off)` } : { badge: 'off', note: mine.length ? `→ ${mine.map(t => name(t.to)).join(', ')} when on` : '' };
    else if (blocked.some(t => t.condition === k)) params[k] = { badge: 'conflict', note: `would go straight back to ${name(pb.from)} while ${pb.driver} is still on: untick one of them` };
    else if (win && win.condition === k) params[k] = { badge: 'next', note: `${win.switch === 'at_end' ? 'at the end' : 'now'} → ${name(win.to)}` };
    else if (mine.some(t => t.advance === 'auto') && win) params[k] = { badge: 'overridden', note: `loses to ${win.condition || 'an unconditional transition'} (priority ${win.priority ?? 1} beats ${Math.min(...mine.map(t => t.priority ?? 1))})` };
    else if (mine.length && mine.every(t => t.advance !== 'auto')) params[k] = { badge: 'travel', note: mine.some(t => t.advance === 'disabled') ? 'its transition is Disabled' : 'its transition is Enabled (travel only): set it to Auto' };
    else if (pb.driver === k) params[k] = { badge: 'driving', note: `brought ${cur?.name} in` };
    else params[k] = { badge: 'unused', note: `no transition from ${cur?.name} uses it` };
  }
  const loops = cur && stateLayers(cur, tree.params).every(l => anims(l.anim)?.loop !== 'none');
  const status = !cur ? 'No state' : pb.path.length ? `Travelling to ${name(pb.path[pb.path.length - 1].to)}`
    : win ? `${cur.name} → ${name(win.to)} ${win.switch === 'at_end' ? (loops ? 'at the end of the loop' : 'at the end') : 'now'}${win.condition ? ` (${win.condition})` : ''}`
    : blocked.length ? `Staying in ${cur.name}: ${blocked.map(t => t.condition).join(', ')} and ${pb.driver} are both on (they lead back and forth)`
    : pb.ended ? `Holding the last frame of ${cur.name}: ${outs.length ? `no way out is ready (${outs.map(t => t.condition ? t.condition : t.advance === 'auto' ? 'at end' : t.advance + ' transition').join(', ')})` : 'it has no transition out'}`
    : `Playing ${cur.name}${loops ? ' (looping)' : ''}${outs.length ? '' : ' · no transition out'}`;
  return { state: cur?.name || null, driver: pb.driver || null, next: win ? name(win.to) : null, status, params };
}

