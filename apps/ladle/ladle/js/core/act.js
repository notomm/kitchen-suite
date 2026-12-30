// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// What makes a UI work (no DOM): buttons with states, what they do, values that change in the game, and pins to the screen's edges.
//   layer.ui = { kind: 'button'|'toggle', time, off, states: { hover|pressed|disabled|on: { layerId: { prop: values } } }, acts: [{ on, do, to, wait }] }
//     position in a state is a distance from the normal place, every other property is the value itself. States can change the button and anything inside it.
//   layer.bind = { name, as: 'text'|'bar' }   layer.pin = 'tl' … 'br' (top-level layers)   piece.open / piece.idle = animation ids
// Play (below) is the reference: Godot's ladle_ui.gd and Unreal's LadleWidget.cpp do the same steps.
import { P, walk, find, piece, rest, OVER } from './doc.js';
import { evalTrack } from './anim.js';
export const STATES = ['hover', 'pressed', 'disabled'], statesOf = (n) => (n.ui?.kind === 'toggle' ? ['on', ...STATES] : STATES);
export const EVENTS = { button: ['press', 'hover', 'leave'], toggle: ['on', 'off', 'press', 'hover', 'leave'] };
export const DOES = ['play', 'show', 'hide', 'flip', 'go', 'signal', 'recipe', 'quit'];
export const FEELS = { bounce: { hover: { scale: [1.05, 1.05] }, pressed: { scale: [0.94, 0.94] } }, sink: { hover: { position: [0, -2] }, pressed: { position: [0, 4], tint: [0.82, 0.82, 0.82] } }, dim: { hover: { tint: [0.88, 0.88, 0.88] }, pressed: { tint: [0.7, 0.7, 0.7] } }, none: { hover: {}, pressed: {} } };
/** relative values of a feel → the layer's own (scale and tint multiply) */
export function setFeel(n, id) { for (const s of ['hover', 'pressed']) { const o = {}; for (const [k, v] of Object.entries(FEELS[id][s])) o[k] = k === 'position' ? [...v] : rest(n, k).map((r, i) => +(r * v[i]).toFixed(4)); n.ui.states[s] = { ...(n.ui.states[s] || {}), [n.id]: o }; } }
export function makeButton(n, kind = 'button', feel = 'bounce') { if (n.ui) { n.ui.kind = kind; return n.ui; } n.ui = { kind, time: 0.12, off: false, states: { disabled: { [n.id]: { opacity: [0.4] } } }, acts: [] }; setFeel(n, feel); return n.ui; }

// ---------------------------------------------------------------- editing one state: P.state = { id, name }
export const stateNode = () => (P.state && P.doc ? find(P.state.id)?.node : null) || null;
const within = (n) => { const b = stateNode(); if (!b) return null; let r = null; walk([b], (q) => { if (q === n) { r = b; return false; } }); return r; };
/** the values of a button's layers in some states, later ones win: Map 'id|prop' → value */
export function merged(b, names) { const m = new Map(); for (const s of names) for (const [id, o] of Object.entries(b.ui.states[s] || {})) for (const [p, v] of Object.entries(o)) m.set(id + '|' + p, v); return m; }
export const absolute = (n, prop, v) => (prop === 'position' ? rest(n, prop).map((r, i) => r + v[i]) : v);
export function clearState(b, name) { b.ui.states[name] = {}; }
export function setupEditing() {
  OVER.get = (n, prop) => { const b = P.state && within(n), v = b?.ui?.states[P.state.name]?.[n.id]?.[prop]; return v ? absolute(n, prop, v) : null; };
  OVER.set = (n, prop, v) => { const b = P.state && within(n); if (!b?.ui) return false; const r = rest(n, prop); ((b.ui.states[P.state.name] ||= {})[n.id] ||= {})[prop] = prop === 'position' ? v.map((x, i) => +(x - r[i]).toFixed(3)) : [...v]; return true; };
}

// ---------------------------------------------------------------- buttons by name (Illustrator, Photoshop: “Start button”, “btn_start”, with layers called hover, pressed…)
const BTN = /^(btn|button)[ _-]+\S|\S[ _-]+(btn|button)$/i, TOG = /^(toggle|check(box)?|switch)[ _-]+\S|\S[ _-]+(toggle|check(box)?|switch)$/i, PART = /^(normal|hover|pressed|down|disabled|on|active|checked)$/i, ALIAS = { down: 'pressed', active: 'on', checked: 'on' };
export function autoButtons(nodes) {
  let n = 0; walk(nodes, (b) => { const kind = TOG.test(b.name) ? 'toggle' : BTN.test(b.name) ? 'button' : null; if (!kind || b.ui) return; const parts = b.children.filter((k) => PART.test(k.name.trim())), states = parts.map((k) => { const s = k.name.trim().toLowerCase(); return [k, ALIAS[s] || s]; }).filter(([, s]) => s === 'normal' || kind === 'toggle' || s !== 'on'); makeButton(b, kind, states.length > 1 ? 'none' : 'bounce'); n++;
    if (states.some(([, s]) => s === 'disabled')) b.ui.states.disabled = {}; const normal = states.find(([, s]) => s === 'normal')?.[0], full = new Map(states.map(([k]) => [k, k.mod[3] || 1]));
    for (const [k, s] of states) { if (s === 'normal') continue; k.visible = true; k.mod[3] = 0; const o = (b.ui.states[s] ||= {}); (o[k.id] ||= {}).opacity = [full.get(k)]; if (normal) (o[normal.id] ||= {}).opacity = [0]; for (const [q, z] of states) if (q !== k && z !== 'normal') (o[q.id] ||= {}).opacity = [0]; } });
  return n;
}
/** after copying layers: ids = Map old → new, or a function */
export function remapUi(n, ids) { const g = (id) => (typeof ids === 'function' ? ids(id) : ids.get(id)) || id; for (const o of Object.values(n.over || {})) for (const a of o.acts || []) if (a.to) a.to = g(a.to); if (!n.ui) return; for (const s of Object.keys(n.ui.states)) n.ui.states[s] = Object.fromEntries(Object.entries(n.ui.states[s]).map(([k, v]) => [g(k), v])); for (const a of n.ui.acts) if (a.to) a.to = g(a.to); }
export const allButtons = (p = piece()) => { const L = []; if (p) walk(p.nodes, (n) => { if (n.ui) L.push(n); }); return L; };
export const PINS = { tl: [0, 0], t: [0.5, 0], tr: [1, 0], l: [0, 0.5], c: [0.5, 0.5], r: [1, 0.5], bl: [0, 1], b: [0.5, 1], br: [1, 1] };
/** neighbours with the same pin together: [{ pin, nodes }] */
export function pinned(p) { const out = []; for (const n of p.nodes) { const pin = n.pin && PINS[n.pin] ? n.pin : null; if (out.at(-1)?.pin === pin) out.at(-1).nodes.push(n); else out.push({ pin, nodes: [n] }); } return out; }
export const usesPins = (p) => p.nodes.some((n) => n.pin && PINS[n.pin] && n.pin !== 'tl');
/** snake_case name for scripts */
export const codeName = (s, d = 'layer') => { let b = String(s).normalize('NFKD').replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || d; return /^\d/.test(b) ? '_' + b : b; };

// ---------------------------------------------------------------- playing it
const cubic = (k) => 1 - (1 - k) ** 3;
export class Play {
  /** say(kind, vars): what happened, for the list beside the preview */
  constructor(doc, id, say = () => { }) { this.doc = doc; this.say = say; this.open(id); }
  open(id) { this.p = this.doc.pieces.find((q) => q.id === id); if (!this.p) return; this.v = new Map(); this.tw = new Map(); this.vis = new Map(); this.b = new Map(); this.vals = this.vals || new Map(); this.an = null; this.queue = []; this.t = 0; this.time = 0; this.nodes = new Map(); walk(this.p.nodes, (n) => { this.nodes.set(n.id, n); if (n.ui) this.b.set(n.id, { n, over: false, down: false, on: false, off: !!n.ui.off, touched: new Set() }); }); for (const s of this.b.values()) this.apply(s, 0); const a = this.anim(this.p.open), i = this.anim(this.p.idle); if (a) this.play(a, i ? () => this.play(i) : null); else if (i) this.play(i); }
  anim(id) { return this.p.anims.find((a) => a.id === id) || null; }
  get(n, prop) { return this.v.get(n.id + '|' + prop) || null; }
  shown(n) { return this.vis.get(n.id) ?? n.visible; }
  names(s) { return [...(s.on ? ['on'] : []), ...(s.off ? ['disabled'] : s.down && s.over ? ['pressed'] : s.over ? ['hover'] : [])]; }
  apply(s, time = s.n.ui.time) { const m = merged(s.n, this.names(s)); for (const k of new Set([...s.touched, ...m.keys()])) { const [id, prop] = k.split('|'), n = this.nodes.get(id); if (!n) continue; s.touched.add(k); const to = m.has(k) ? absolute(n, prop, m.get(k)) : rest(n, prop), from = this.v.get(k) || rest(n, prop); if (time <= 0) { this.v.set(k, to); this.tw.delete(k); } else if (from.some((x, i) => Math.abs(x - to[i]) > 1e-5)) this.tw.set(k, { from, to, t: 0, time }); else this.tw.delete(k); } }
  play(a, then = null) { if (!a) return then?.(); this.an = a; this.t = 0; this.then = then; this.step(0); }
  step(dt) { const a = this.an; if (!a) return; this.t += dt; const L = Math.max(1e-6, a.length), end = a.loop === 'none' && this.t >= L, t = a.loop === 'linear' ? this.t % L : a.loop === 'pingpong' ? (this.t % (2 * L) > L ? 2 * L - this.t % (2 * L) : this.t % (2 * L)) : Math.min(this.t, L); for (const tr of a.tracks) if (this.nodes.has(tr.node)) { const v = evalTrack(tr, t); if (v) this.v.set(tr.node + '|' + tr.prop, v); } if (end) { this.an = null; const f = this.then; this.then = null; f?.(); } }
  update(dt) { this.time += dt; this.step(dt); for (const [k, w] of this.tw) { w.t += dt; const q = Math.min(1, w.t / w.time), e = cubic(q); this.v.set(k, w.from.map((x, i) => x + (w.to[i] - x) * e)); if (q >= 1) this.tw.delete(k); } }
  over(id) { for (const s of this.b.values()) { const o = s.n.id === id; if (o === s.over) continue; s.over = o; if (!s.off) { this.apply(s); this.fire(s, o ? 'hover' : 'leave'); } } }
  down(id) { const s = this.b.get(id); if (s && !s.off) { s.down = true; this.apply(s); } }
  up(id) { for (const s of this.b.values()) if (s.down) { s.down = false; if (s.n.id === id) this.press(s); else this.apply(s); } }
  press(s) { if (s.n.ui.kind === 'toggle') s.on = !s.on; this.apply(s); this.say('press', { name: s.n.name, on: s.n.ui.kind === 'toggle' ? s.on : null }); if (s.n.ui.kind === 'toggle') this.fire(s, s.on ? 'on' : 'off'); this.fire(s, 'press'); }
  fire(s, ev) { const L = s.n.ui.acts.filter((a) => a.on === ev); if (L.length) this.run(L, 0, this.p); }
  run(L, i, p) { if (this.p !== p) return; const a = L[i], next = () => this.run(L, i + 1, p); if (!a) return; if (a.do === 'play') { const an = this.anim(a.to); if (a.wait && an && an.loop === 'none') return this.play(an, next); this.play(an); } else if (a.do === 'show' || a.do === 'hide') this.vis.set(a.to, a.do === 'show'); else if (a.do === 'flip') { const n = this.nodes.get(a.to); if (n) this.vis.set(a.to, !this.shown(n)); } else if (a.do === 'go') { const q = this.doc.pieces.find((x) => x.id === a.to); if (q) { this.say('go', { name: q.name }); return this.open(q.id); } } else this.say(a.do, { name: a.to || '' }); next(); }
}
