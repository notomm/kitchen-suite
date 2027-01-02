// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Puppet warp: the tool on the canvas and its part of the Inspector (core/puppet.js has the maths).
import { $, $$, esc, toast, SET, setSetting } from './ui.js';
import { ic } from './icons.js';
import { P, piece, newNode, walk, selected, select, track, value, setValue, toggleTrack, hasKey, checkpoint, dropCheckpoint, changed, emit, posed } from './core/doc.js';
import { newId, setKey, findKey } from './core/anim.js';
import { inv, apply } from './core/geom.js';
import { SHAPE, toPath } from './core/outline.js';
import { warpPath } from './core/warp.js';
import { allButtons } from './core/act.js';
import * as PP from './core/puppet.js';
import * as C from './canvas.js';
import * as RU from './rasterui.js';
import * as R from './core/raster.js';
import { drawNode } from './render.js';
import { limber } from './liquify.js';
import { ALL } from './every.js';
import { T } from './text.js';
let sel = null; const TAU = Math.PI * 2;
/** where the pins live: the selected layer of an artboard, or a painted layer in the Raster workspace (its pins are only there while the tool is on) */
const BOARD = { one: () => { const S = selected(); return S.length === 1 && !S[0].locked ? S[0] : null; }, m: (n) => C.nodeM(n), inside: (n, x, y) => C.isInside(n, x, y), begin: checkpoint, cancel: dropCheckpoint, end: changed }, ras = { n: null, layer: null, past: [], pic: null }; let H = BOARD;
const RASTER = { one: () => ras.n, m: () => [RU.S.z, 0, 0, RU.S.z, RU.S.x, RU.S.y], inside: () => true, begin: () => { ras.past.push(JSON.stringify(ras.n.puppet || null)); if (ras.past.length > 60) ras.past.shift(); }, cancel: () => { ras.past.pop(); }, end: () => { ras.pic = null; RU.redraw(); RU.renderBrush(); } }, one = () => H.one(), now = (n) => PP.poseOf(n, posed(), P.time), shown = () => SET.puppetMesh !== false;
export const pin = () => { const n = one(); return n?.puppet?.pins.find((p) => p.id === sel) || null; };
const places = (n) => { const m = H.m(n); return now(n).map((o, i) => { const [x, y] = PP.pinAt(n, n.puppet.pins[i]); return { p: n.puppet.pins[i], i, o, at: apply(m, x + o[0], y + o[1]) }; }); };
const handle = (n, q) => { const m = H.m(n), a = Math.atan2(m[1], m[0]) + q.o[2] - Math.PI / 2; return [q.at[0] + Math.cos(a) * 26, q.at[1] + Math.sin(a) * 26]; };
const keyed = (n, a) => !!a && n.puppet.pins.some((p) => track(n, 'pin:' + p.id, a));

/** a new pin where the mouse is: the drawing stays as it is bent now, in every animation */
function addPin(n, lx, ly) {
  const N = (n.puppet ||= { detail: 20, pins: [] }), had = N.pins.length, M = had ? PP.meshOf(n) : null, rest = had ? PP.under(M, now(n), [lx, ly], true) : [lx, ly]; const W = had ? PP.weightsAt(M, rest) : [], names = new Set(N.pins.map((p) => p.name)); let i = 1; while (names.has(T('pup.pin', { n: i }))) i++;
  const poseAt = (pose) => { if (!had) return [0, 0, 0]; const [x, y] = PP.carry(M, pose, rest); return [+(x - rest[0]).toFixed(3), +(y - rest[1]).toFixed(3), +W.reduce((s, [k, w]) => s + pose[k][2] * w, 0).toFixed(5)]; };
  const p = { id: newId('q'), name: T('pup.pin', { n: i }), u: +(rest[0] / n.w).toFixed(5), v: +(rest[1] / n.h).toFixed(5) }; [p.x, p.y, p.r] = poseAt(had ? PP.poseOf(n, null, 0) : null);
  for (const a of piece().anims) if (had && keyed(n, a)) { const L = N.pins.map((q) => track(n, 'pin:' + q.id, a)).filter(Boolean), t = { id: newId('t'), node: n.id, prop: 'pin:' + p.id, keys: [] }; for (const k of L.flatMap((q) => q.keys).sort((x, y) => x.t - y.t)) if (findKey(t, k.t) < 0) setKey(t, k.t, poseAt(PP.poseOf(n, a, k.t)), structuredClone(k.e)); a.tracks.push(t); }
  N.pins.push(p); sel = p.id; return p;
}
export function deletePin() { const n = one(), p = pin(); if ((H === BOARD && C.V.tool !== 'puppet') || !p) return false; H.begin(); drop(n, [p]); H.end(); return true; }
function drop(n, L) { const ids = new Set(L.map((p) => 'pin:' + p.id)); for (const a of piece().anims) a.tracks = a.tracks.filter((t) => t.node !== n.id || !ids.has(t.prop)); for (const b of allButtons()) for (const s of Object.values(b.ui.states)) for (const k of ids) delete s[n.id]?.[k]; n.puppet.pins = n.puppet.pins.filter((p) => !L.includes(p)); if (!n.puppet.pins.length) delete n.puppet; sel = null; P.keys = []; }

// ---------------------------------------------------------------- on the canvas
export function down(e, x, y, pick) {
  let n = one(), q = null; if (n && PP.hasPins(n)) { const L = places(n), c = L.find((k) => k.p.id === sel); if (c) { const h = handle(n, c); if (Math.hypot(h[0] - x, h[1] - y) < 8) q = { ...c, turn: true }; } q ||= [...L].reverse().find((k) => Math.hypot(k.at[0] - x, k.at[1] - y) < 9); }
  let fresh = false; if (!q) { const on_ = n && PP.hasPins(n) && PP.under(PP.meshOf(n), now(n), apply(inv(H.m(n)), x, y)), h = on_ || (n && H.inside(n, x, y)) ? n : pick(x, y); if (!h) { sel = null; emit('points'); select([]); return null; } if (h !== n) { select([h.id]); n = one(); if (!n) return null; if (PP.hasPins(n)) return null; } H.begin(); addPin(n, ...apply(inv(H.m(n)), x, y)); fresh = true; q = places(n).at(-1); emit('points'); } else H.begin();
  sel = q.p.id; emit('points'); return { kind: 'puppet', n, i: q.i, x, y, turn: !!q.turn || (e.altKey && !fresh), pose: now(n).map((v) => [...v]), at: q.at, fresh, im: inv(H.m(n)) };
}
export function move(d, x, y, e) {
  if (!d.moved && Math.hypot(x - d.x, y - d.y) < 3) return; d.moved = true; const n = d.n, pins = n.puppet.pins, rest = pins.map((p) => PP.pinAt(n, p)), p = pins[d.i], to = d.pose.map((v) => [...v]);
  if (d.turn) { const m = H.m(n), s = Math.sign(m[0] * m[3] - m[1] * m[2]) || 1, a = Math.atan2(y - d.at[1], x - d.at[0]) - Math.atan2(d.y - d.at[1], d.x - d.at[0]); let r = d.pose[d.i][2] + Math.atan2(Math.sin(a), Math.cos(a)) * s; if (e.shiftKey) r = Math.round(r / (TAU / 24)) * TAU / 24; to[d.i][2] = +r.toFixed(5); p.held = true; }
  else { const a = apply(d.im, x, y), b = apply(d.im, d.x, d.y); to[d.i][0] = +(d.pose[d.i][0] + a[0] - b[0]).toFixed(2); to[d.i][1] = +(d.pose[d.i][1] + a[1] - b[1]).toFixed(2); PP.turns(rest, to, pins.map((q) => !!q.held)).forEach((r, i) => { to[i][2] = r; }); }
  put(n, to); emit('value');
}
export function up(d) { if (d.moved || d.fresh) H.end(); else H.cancel(); emit('points'); }
/** gives the pins a pose; only what really changes is written */
const put = (n, to) => n.puppet.pins.forEach((p, i) => { const k = 'pin:' + p.id, v = value(n, k); if (to[i].some((q, c) => Math.abs(q - v[c]) > 1e-5)) setValue(n, k, to[i]); });
export function draw(ctx, acc) {
  const n = one(); if (!n || !PP.hasPins(n)) return; const m = H.m(n); if (shown() && !P.playing) { const M = PP.meshOf(n), V = PP.bend(M, now(n)).map(([x, y]) => apply(m, x, y)); ctx.save(); ctx.globalAlpha = 0.4; ctx.lineWidth = 0.75; ctx.strokeStyle = acc; ctx.beginPath(); for (const [a, b, c] of M.tris) { ctx.moveTo(...V[a]); ctx.lineTo(...V[b]); ctx.lineTo(...V[c]); ctx.closePath(); } ctx.stroke(); ctx.restore(); }
  for (const q of places(n)) { const on_ = q.p.id === sel; if (on_) { const h = handle(n, q); for (const [w, c] of [[3, '#0008'], [1.5, '#fff']]) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(...q.at); ctx.lineTo(...h); ctx.stroke(); } ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(...h, 4, 0, 7); ctx.fill(); ctx.strokeStyle = '#0008'; ctx.stroke(); } ctx.beginPath(); ctx.arc(...q.at, on_ ? 7 : 5.5, 0, 7); ctx.fillStyle = on_ ? '#fff' : acc; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = on_ ? acc : '#fff'; ctx.stroke(); }
}

// ---------------------------------------------------------------- Inspector
const num = (k, l, v) => `<label class="nf"><span>${l}</span><input type="number" data-pn="${k}" value="${+(+v).toFixed(2)}"></label>`;
export function inspectorHtml(n) {
  const L = n.puppet?.pins || [], p = L.find((q) => q.id === sel), v = p && value(n, 'pin:' + p.id), on_ = H === RASTER || C.V.tool === 'puppet', a = P.motion && !P.state && L.length, had = a && L.some((q) => track(n, 'pin:' + q.id)), key = a && L.some((q) => hasKey(n, 'pin:' + q.id));
  return `<div class="sect sm" data-doc="puppet">${esc(T('pup.title'))}${a ? `<button class="kf ${had ? 'tr' : ''} ${key ? 'on' : ''}" data-pkey title="${esc(T('pup.key'))}">${ic('key-round', 13)}</button>` : ''}</div>
    <div class="row uib" data-doc="puppet">${H === RASTER ? '' : `<button data-ptool class="tog ${on_ ? 'on' : ''}">${ic('pin', 15)} ${esc(T('pup.pins'))}</button>`}${L.length ? `<button data-pmesh class="tog ${shown() ? 'on' : ''}">${ic('grid-3x3', 15)} ${esc(T('pup.mesh'))}</button>` : ''}</div>${!L.length ? (on_ && H === BOARD ? `<div class="hint">${esc(T('hint.puppet'))}</div>` : '') : `
    ${p ? `<div class="ir"><span class="il" data-user>${esc(p.name)}</span>${num('x', 'X', v[0])}${num('y', 'Y', v[1])}${num('r', '°', v[2] * 360 / TAU)}</div><label class="ck"><input type="checkbox" data-pauto ${p.held ? '' : 'checked'}> ${esc(T('pup.auto'))}</label>` : ''}
    <label class="sl"><span>${esc(T('pup.detail'))}</span><input type="range" min="6" max="40" value="${n.puppet.detail}" data-pdet><output>${n.puppet.detail}</output></label>
    <div class="row uib"><button data-preset>${esc(T('pup.reset'))}</button>${H === BOARD && SHAPE.test(n.type) && !n.children.length ? `<button data-pbake title="${esc(T('pup.bake_tip'))}">${esc(T('pup.bake'))}</button>` : ''}<button data-pdrop>${esc(T('pup.remove'))}</button></div>`}`;
}
export function wire(el, n) {
  const q = (s, f) => { const b = $(s, el); if (b) b.onclick = f; }, step = (f) => { H.begin(); f(); H.end(); }; q('[data-ptool]', () => C.setTool(C.V.tool === 'puppet' ? 'select' : 'puppet')); q('[data-pmesh]', () => { setSetting('puppetMesh', !shown()); emit('points'); if (H === RASTER) H.end(); C.redraw(); });
  q('[data-pkey]', () => step(() => keyAll(n))); q('[data-preset]', () => step(() => { for (const p of n.puppet.pins) p.held = false; put(n, n.puppet.pins.map(() => [0, 0, 0])); })); q('[data-pdrop]', () => step(() => drop(n, [...n.puppet.pins]))); q('[data-pbake]', () => bake(n));
  $$('[data-pn]', el).forEach((i) => { i.onchange = () => { const p = pin(); if (!p || !Number.isFinite(+i.value)) return; step(() => { const v = [...value(n, 'pin:' + p.id)], k = 'xyr'.indexOf(i.dataset.pn); v[k] = k === 2 ? +i.value * TAU / 360 : +i.value; if (k === 2) p.held = true; setValue(n, 'pin:' + p.id, v); }); }; });
  const a = $('[data-pauto]', el); if (a) a.onchange = () => step(() => { const p = pin(); p.held = !a.checked; if (a.checked) { const to = now(n).map((v) => [...v]); PP.turns(n.puppet.pins.map((k) => PP.pinAt(n, k)), to, n.puppet.pins.map((k) => !!k.held)).forEach((r, i) => { to[i][2] = r; }); put(n, to); } });
  const d = $('[data-pdet]', el); if (d) { d.oninput = () => { if (H === BOARD) checkpoint('puppet-detail'); n.puppet.detail = +d.value; d.nextElementSibling.textContent = d.value; ras.pic = null; RU.redraw(); C.redraw(); }; d.onchange = () => H.end(); }
}
/** a key for all the pins at the playhead; when they have one there, it goes away */
export function keyAll(n) { const L = n.puppet.pins.map((p) => 'pin:' + p.id), any = L.some((k) => hasKey(n, k)); for (const k of L) { const t = track(n, k); if (any) { if (!t) continue; if (t.keys.length === 1 && hasKey(n, k)) toggleTrack(n, k); else { const i = findKey(t, P.time); if (i >= 0) t.keys.splice(i, 1); } } else if (t) setKey(t, P.time, value(n, k)); else toggleTrack(n, k); } P.keys = []; }
/** the bent outline becomes the shape itself */
export function bake(n) { if (piece().anims.some((a) => keyed(n, a))) return toast(T('pup.bake_keys'), 'warn'); checkpoint(); const M = PP.meshOf(n), pose = PP.poseOf(n, null, 0), was = n.path && n.type === 'path' ? n.path : null; if (!was) toPath(n); n.path = warpPath(limber(n.path), (x, y) => PP.carry(M, pose, [x, y]), 0.25); drop(n, [...n.puppet.pins]); delete n.slice; C.normalize(n); changed(); }

// ---------------------------------------------------------------- in the Raster workspace: a painted layer is bent, or goes to an artboard with its pins to be animated
export const raster = {
  /** the tool is on (l = the layer) or off (null): other pins are forgotten */
  use(l) { if (!l) { H = BOARD; if (ras.n) sel = null; Object.assign(ras, { n: null, layer: null, past: [], pic: null }); return; } H = RASTER; if (ras.layer === l.id && ras.n) return; const c = RU.painting(); sel = null; Object.assign(ras, { layer: l.id, past: [], pic: null, n: newNode('image', { name: l.name, live: true, w: c.w, h: c.h, src: { canvas: c.id, layer: l.id, x: 0, y: 0, w: c.w, h: c.h } }) }); },
  down: (e, x, y) => { ras.pic = null; return down(e, x, y, () => null); }, move: (d, x, y, e) => { ras.pic = null; move(d, x, y, e); }, up, draw,
  /** the layer as it is bent now, for the painting: { id, c } */
  swap() { const n = ras.n; if (!n || !PP.hasPins(n) || PP.poseOf(n, null, 0).every((v) => v.every((q) => !q))) return null; ras.pic ||= new Map(); const of = (id) => { if (!ras.pic.has(id)) { const c = R.makeCanvas(n.w, n.h); drawNode(c.getContext('2d'), id === ras.layer ? n : { ...n, src: { ...n.src, layer: id } }, null, 0, [1, 1, 1, 1]); ras.pic.set(id, c); } return ras.pic.get(id); }, L = new Set(ALL.on ? RU.targets() : []); return { get: (l) => (l.id === ras.layer || L.has(l) ? of(l.id) : null) }; },
  pins: () => !!ras.n && PP.hasPins(ras.n), html: () => (ras.n ? `${inspectorHtml(ras.n)}${PP.hasPins(ras.n) ? `<button class="primary wide" data-ranim>${ic('film', 14)} ${esc(T('pup.animate'))}</button><div class="hint">${esc(T('pup.animate_tip'))}</div><button class="wide" data-rapply>${ic('check', 14)} ${esc(T('pup.pixels'))}</button>` : ''}` : ''),
  wire(el) { if (!ras.n) return; wire(el, ras.n); const a = $('[data-ranim]', el), b = $('[data-rapply]', el); if (a) a.onclick = animate; if (b) b.onclick = () => raster.apply(); },
  undo() { if (!ras.past.length) return false; const p = JSON.parse(ras.past.pop()); if (p) ras.n.puppet = p; else delete ras.n.puppet; H.end(); return true; },
  /** the bent pixels become the layer */
  apply() { const s = raster.swap(), c = RU.painting(); if (!s) return; checkpoint(); for (const [l, k] of c.layers.map((l) => [l, s.get(l)])) if (k) R.commit(l, k, { x: 0, y: 0, w: c.w, h: c.h }); raster.forget(); changed(); },
  forget() { delete ras.n?.puppet; ras.past = []; ras.pic = null; sel = null; RU.renderBrush(); RU.redraw(); },
};
/** the layer becomes a piece of an artboard (or is already there) and takes the pins with it, ready for keys */
async function animate() {
  const l = RU.layer(), c = RU.painting(), N = ras.n, pup = structuredClone(N.puppet), at = pup.pins.map((p) => PP.pinAt(N, p)); let to = null; const look = () => { for (const p of P.doc.pieces) walk(p.nodes, (n) => { if (!to && n.src?.canvas === c.id && n.src.layer === l.id) to = { p, n }; }); }; look(); const was = !!to; if (!to) { await RU.send(c, 'new', [l]); look(); } if (!to) return; const { p, n } = to; if (was) checkpoint();
  const kx = n.w / n.src.w, ky = n.h / n.src.h; pup.pins.forEach((q, i) => { q.u = +((at[i][0] - n.src.x) / n.src.w).toFixed(5); q.v = +((at[i][1] - n.src.y) / n.src.h).toFixed(5); q.x *= kx; q.y *= ky; }); for (const a of p.anims) a.tracks = a.tracks.filter((t) => t.node !== n.id || !t.prop.startsWith('pin:')); n.puppet = pup; raster.forget(); C.showPiece(p.id); changed(); emit('sent'); select([n.id]); C.setTool('puppet'); toast(T('pup.animated'));
}
