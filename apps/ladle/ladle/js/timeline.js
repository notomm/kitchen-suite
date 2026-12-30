// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The timeline (Motion workspace): play buttons, the piece's animations, and one row of keys per animated property.
import { $, $$, esc, ask, menu, menuAt, choose, setSetting, toast } from './ui.js';
import { ic } from './icons.js';
import { P, on, emit, piece, anim, walk, select, track, value, checkpoint, dropCheckpoint, changed, uniqueName, toggleTrack } from './core/doc.js';
import { newAnimation, newId, setKey, EASES } from './core/anim.js';
import { fxInfo } from './core/fx.js';
import { V as CV } from './canvas.js';
import { label3 } from './core/scene3.js';
import { keyProps } from './stageui.js';
import { pinOf, hasPins } from './core/puppet.js';
import { T } from './text.js';
const labelOf = (n, prop) => (prop.startsWith('3d:') ? label3(n, prop, T) : prop.startsWith('pin:') ? pinOf(n, prop)?.name : null) ?? fxInfo(n, prop)?.label ?? T('f.' + prop);
import { TYPE_IC } from './panels.js';
const RH = 24, HEAD = 26, KEYCOL = { position: '#e06a5a', rotation: '#7fd37a', scale: '#5b9cff', opacity: '#c38cff', tint: '#e8c44a' }, PROP_IC = { position: 'move', rotation: 'rotate-cw', scale: 'scaling', opacity: 'blend', tint: 'palette', frame: 'film' }, X = { z: 220, o: 0 }; let el, cv, ctx, rows = [], drag = null, clip = null, raf = 0, last = 0, dir = 1;
const xOf = (t) => 12 + (t - X.o) * X.z, tOf = (x) => (x - 12) / X.z + X.o, snap = (t) => { const s = anim()?.step || 0; return Math.max(0, s ? Math.round(t / s) * s : t); };
export const setTime = (t) => { P.time = Math.max(0, Math.min(anim()?.length ?? 0, t)); emit('time'); };

// ---- playing
/** plays forwards (1) or backwards (-1), from `from` or from the playhead (from the other end when it is already at the end) */
export function run(d, from = null) { const a = anim(); if (!a) return; if (P.playing) cancelAnimationFrame(raf); if (from !== null) P.time = from; else if (a.loop === 'none' && (d > 0 ? P.time >= a.length - 1e-4 : P.time <= 1e-4)) P.time = d > 0 ? 0 : a.length; P.playing = true; dir = d; last = performance.now(); emit('play'); raf = requestAnimationFrame(tick); }
export const play = () => (P.playing ? stop() : run(1));
export function stop() { if (!P.playing) return; P.playing = false; cancelAnimationFrame(raf); emit('play'); emit('select'); }
function tick(now) { const a = anim(); if (!P.playing || !a) return; let t = P.time + (now - last) / 1000 * dir; last = now;
  if (a.loop === 'linear') t = ((t % a.length) + a.length) % a.length; else if (a.loop === 'pingpong') { if (t > a.length) { t = 2 * a.length - t; dir = -1; } else if (t < 0) { t = -t; dir = 1; } } else if (dir > 0 ? t >= a.length : t <= 0) { setTime(dir > 0 ? a.length : 0); return stop(); }
  setTime(t); raf = requestAnimationFrame(tick); }

export function initTimeline(host) {
  el = host; el.innerHTML = `<div class="tlbar"></div><div class="tlbody"><div class="tlnames"></div><div class="tllanes"><canvas></canvas></div></div><div class="tlbar tlbot"></div>`; cv = $('canvas', el); ctx = cv.getContext('2d');
  new ResizeObserver(() => draw()).observe($('.tllanes', el)); const names = $('.tlnames', el), lanes = $('.tllanes', el); names.onscroll = () => draw();
  lanes.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey || e.metaKey) { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, t = tOf(x); X.z = Math.max(20, Math.min(4000, X.z * Math.exp(-e.deltaY * 0.0015))); X.o = Math.max(0, t - (x - 12) / X.z); } else if (e.shiftKey) X.o = Math.max(0, X.o + (e.deltaY || e.deltaX) / X.z); else names.scrollTop += e.deltaY; draw(); }, { passive: false });
  cv.onpointerdown = down; cv.onpointermove = move; cv.onpointerup = up; cv.ondblclick = (e) => { const [x, y] = at(e), r = rowAt(y); if (r?.tr && !keyAt(x, y)) { checkpoint(); setTime(snap(tOf(x))); setKey(r.tr, P.time, value(r.n, r.tr.prop)); changed(); } };
  cv.addEventListener('contextmenu', (e) => { const [x, y] = at(e), k = keyAt(x, y); if (k && !P.keys.some((q) => q.k === k.k)) { P.keys = [k]; emit('keys'); } menu(e, keyMenu()); e.stopPropagation(); e.preventDefault(); });
  on('open piece change select keys', refresh); on('time', () => { draw(); clock(); }); on('play', () => bar()); refresh();
}
const keyMenu = () => { const n = P.keys.length; return [...Object.keys(EASES).map((k) => [T('ease.' + k), () => { checkpoint(); for (const q of P.keys) q.k.e = structuredClone(EASES[k]); changed(); }, '', !n]), null, [T('m.copy_keys'), copyKeys, 'Ctrl+C', !n, false, 'copy'], [T('m.paste_keys'), pasteKeys, 'Ctrl+V', !clip, false, 'clipboard-paste'], [T('m.delete_keys'), deleteKeys, 'Del', !n, false, 'trash-2']]; };
export function deleteKeys() { if (!P.keys.length) return false; checkpoint(); const a = anim(); for (const { tr, k } of P.keys) tr.keys.splice(tr.keys.indexOf(k), 1); a.tracks = a.tracks.filter((t) => t.keys.length); P.keys = []; changed(); return true; }
export function copyKeys() { if (!P.keys.length) return false; const t0 = Math.min(...P.keys.map((q) => q.k.t)); clip = P.keys.map(({ tr, k }) => ({ node: tr.node, prop: tr.prop, t: k.t - t0, v: [...k.v], e: structuredClone(k.e) })); return true; }
/** pastes at the playhead: onto the selected node when the keys came from one node, otherwise back onto their own nodes */
export function pasteKeys() { if (!clip) return false; const a = anim(), one = new Set(clip.map((c) => c.node)).size === 1 && P.sel.length === 1 ? P.sel[0] : null; checkpoint(); P.keys = []; let ok = false;
  for (const c of clip) { const id = one || c.node; let n = null; walk(piece().nodes, (q) => { if (q.id === id) n = q; }); if (!n) continue; let tr = track(n, c.prop); if (!tr) { tr = { id: newId('t'), node: id, prop: c.prop, keys: [] }; a.tracks.push(tr); } P.keys.push({ tr, k: setKey(tr, P.time + c.t, [...c.v], structuredClone(c.e)) }); ok = true; } changed(); return ok; }
export function gotoKey(d) { const a = anim(); if (!a) return; const ts = [...new Set(a.tracks.flatMap((t) => t.keys.map((k) => k.t)))].sort((x, y) => x - y), n = d > 0 ? ts.find((t) => t > P.time + 1e-4) : ts.reverse().find((t) => t < P.time - 1e-4); if (n !== undefined) setTime(n); }
/** keys for the selected layers at the playhead: position, scale, rotation, opacity and whatever else moves already */
export function insertKeys() { const a = anim(), L = P.sel.map((id) => { let n = null; walk(piece()?.nodes || [], (q) => { if (q.id === id) n = q; }); return n; }).filter(Boolean); if (!a || !L.length) return toast(T('msg.key_select'), 'warn'); checkpoint(); P.keys = []; for (const n of L) for (const prop of CV.tool === 'three' && n.type === 'view3d' ? keyProps(n) : CV.tool === 'puppet' && hasPins(n) ? n.puppet.pins.map((q) => 'pin:' + q.id) : new Set(['position', 'scale', 'rotation', 'opacity', ...(n.sheet?.play === 'keys' ? ['frame'] : []), ...a.tracks.filter((t) => t.node === n.id).map((t) => t.prop)])) { const v = [...value(n, prop)]; let tr = track(n, prop); if (!tr) { tr = { id: newId('t'), node: n.id, prop, keys: [] }; a.tracks.push(tr); } P.keys.push({ tr, k: setKey(tr, P.time, v) }); } changed(); }
export function toggleAuto() { P.autokey = !P.autokey; setSetting('autokey', P.autokey); bar(); toast(T(P.autokey ? 'msg.auto_on' : 'msg.auto_off')); }
export const clearKeyClip = () => { clip = null; };

// ---- the bar
const LOOPS = ['none', 'linear', 'pingpong'];
function clock() { const c = $('[data-time]', el); if (c && document.activeElement !== c) c.value = P.time.toFixed(2); }
function bar() {
  const a = anim(), b = $('.tlbar', el); if (!piece()) { b.innerHTML = ''; return; }
  const B = (id, tip, icon, extra = '', cls = '') => `<button class="icb ${cls}" data-b="${id}" title="${esc(T(tip))}">${ic(icon, 15, extra)}</button>`, lp = { none: 'arrow-right-to-line', linear: 'repeat', pingpong: 'repeat-2' };   // the same buttons, icons and order as Spatula's Animation panel
  b.innerHTML = `<div class="seg">${B('revend', 'tip.revend', 'skip-back')}${B('rev', 'tip.rev', 'play', 'style="transform:scaleX(-1)"', P.playing && dir < 0 ? 'on' : '')}${B('stop', 'tip.stop', 'square')}${B('play', 'tip.play', 'play', '', P.playing && dir > 0 ? 'on' : '')}${B('start', 'tip.start', 'skip-forward')}</div>
    <input type="number" data-time step="0.05" min="0" value="${P.time.toFixed(2)}" title="${esc(T('tip.time'))}"><button class="icb" data-b="menu" title="${esc(T('tip.anim_menu'))}">${ic('film', 14)} ${esc(T('m.animation'))} ▾</button><select data-an title="${esc(T('tip.anim'))}">${piece().anims.map((q) => `<option value="${q.id}" ${q === a ? 'selected' : ''}>${esc(q.name)}</option>`).join('')}</select>${B('del', 'tip.del_anim', 'trash-2')}${B('auto', 'tip.autokey', 'circle-dot', '', 'rec ' + (P.autokey ? 'on' : ''))}${B('key', 'tip.insert_keys', 'key-round')}<span class="grow"></span>
    ${a ? `<label title="${esc(T('tip.length'))}">${ic('timer', 14)}<input type="number" data-len min="0.05" step="0.1" value="${+a.length.toFixed(3)}"></label><button class="icb ${a.loop === 'none' ? '' : 'on'}" data-b="loop" title="${esc(T('tip.loop', { mode: T('loop.' + a.loop) }))}">${ic(lp[a.loop], 15)}</button>` : ''}`;
  $('.tlbot', el).innerHTML = a ? `<button class="icb" data-b="edit" title="${esc(T('tip.edit_keys'))}">${ic('pencil', 14)} ${esc(T('m.edit'))} ▾</button><span class="grow"></span><label title="${esc(T('tip.snap'))}">${ic('magnet', 14)}<select data-step>${[24, 30, 60].map((f) => `<option value="${1 / f}" ${Math.abs(a.step - 1 / f) < 1e-6 ? 'selected' : ''}>${f} fps</option>`).join('')}<option value="0" ${a.step ? '' : 'selected'}>${esc(T('f.off'))}</option></select></label><input type="range" data-zoom min="3" max="8.3" step="0.05" value="${Math.log(X.z)}" title="${esc(T('tip.zoom'))}">` : '';
  const q = (s, f) => { const i = $(s, el); if (i) i.onchange = () => f(i.value); }; $$('[data-b]', el).forEach((x) => { x.onclick = () => ({ revend: () => run(-1, a.length), rev: () => run(-1), stop: () => { P.playing ? stop() : setTime(0); }, play: () => run(1), start: () => run(1, 0), menu: () => menuAt(x, animMenu()), auto: toggleAuto, key: insertKeys, del: () => animMenu()[3][1](), loop: () => { checkpoint(); a.loop = LOOPS[(LOOPS.indexOf(a.loop) + 1) % 3]; changed(); }, edit: () => menuAt(x, [...keyMenu(), null, [T('tip.prev'), () => gotoKey(-1), ','], [T('tip.next'), () => gotoKey(1), '.']]) }[x.dataset.b]()); });
  const zm = $('[data-zoom]', el); if (zm) zm.oninput = () => { X.z = Math.exp(+zm.value); draw(); };
  q('[data-time]', (v) => setTime(+v || 0)); q('[data-an]', (v) => { stop(); P.anim = v; P.keys = []; P.time = 0; emit('time'); emit('select'); emit('change-view'); refresh(); });
  q('[data-len]', (v) => { checkpoint(); a.length = Math.max(0.05, +v || 1); P.time = Math.min(P.time, a.length); changed(); }); q('[data-step]', (v) => { checkpoint(); a.step = +v; changed(); });
}
export function animMenu() {
  const p = piece(), a = anim(), names = new Set(p?.anims.map((x) => x.name)), named = async (title, v) => { const r = await ask(title, [{ label: T('f.name'), value: v }]); return r?.[0].trim() || null; }, open = (x) => { P.anim = x.id; P.keys = []; P.time = 0; changed(); emit('time'); };
  return [[T('m.new_anim'), async () => { const n = await named(T('m.new_anim'), uniqueName('idle', names)); if (!n) return; checkpoint(); const x = newAnimation(uniqueName(n, names)); p.anims.push(x); open(x); }, '', !p, false, 'plus'],
    [T('m.dup_anim'), () => { checkpoint(); const x = structuredClone(a); x.id = newId('a'); x.name = uniqueName(a.name, names); x.tracks.forEach((t) => { t.id = newId('t'); }); p.anims.push(x); open(x); }, '', !a, false, 'copy'],
    [T('m.rename_anim'), async () => { names.delete(a.name); const n = await named(T('dlg.rename'), a.name); if (n) { checkpoint(); a.name = uniqueName(n, names); changed(); } }, '', !a, false, 'pencil'],
    [T('m.delete_anim'), async () => { if (await choose(T('dlg.delete_anim', { name: a.name }), '', [['x', T('b.cancel')], ['y', T('b.delete'), true]]) !== 'y') return; checkpoint(); p.anims.splice(p.anims.indexOf(a), 1); if (!p.anims.length) p.anims.push(newAnimation('intro')); open(p.anims[0]); }, '', !a, false, 'trash-2']];
}

// ---- rows and drawing
export function refresh() {
  if (!el || !P.doc) return; P.keys = P.keys.filter(({ tr, k }) => anim()?.tracks.includes(tr) && tr.keys.includes(k)); bar(); rows = []; const a = anim(), p = piece(), order = ['position', 'scale', 'rotation', 'opacity', 'tint', 'frame'];
  if (a && p) walk(p.nodes, (n) => { const tr = [...order.map((q) => track(n, q)).filter(Boolean), ...a.tracks.filter((t) => t.node === n.id && /^(fx|pin|3d):/.test(t.prop))]; if (tr.length || P.sel.includes(n.id)) { rows.push({ n, tr: null }); for (const t of tr) rows.push({ n, tr: t }); } });
  const names = $('.tlnames', el), keep = names.scrollTop; names.innerHTML = `<div style="height:${HEAD}px"></div>` + (rows.map((r, i) => r.tr ? `<div class="tn sub" data-i="${i}">${ic(PROP_IC[r.tr.prop] || (r.tr.prop.startsWith('3d:') ? 'box' : r.tr.prop.startsWith('pin:') ? 'pin' : 'sparkles'), 13)}<span>${esc(labelOf(r.n, r.tr.prop))}</span><i data-x title="${esc(T('tip.remove_track'))}">${ic('x', 12)}</i></div>` : `<div class="tn ${P.sel.includes(r.n.id) ? 'on' : ''}" data-i="${i}">${ic(TYPE_IC[r.n.type], 13)}<span data-user>${esc(r.n.name)}</span></div>`).join('') || `<div class="hint">${esc(T('tl.empty'))}</div>`); names.scrollTop = keep;
  $$('.tn', names).forEach((d) => { d.onclick = (e) => { const r = rows[+d.dataset.i]; if (e.target.closest('[data-x]')) { checkpoint(); toggleTrack(r.n, r.tr.prop); return changed(); } if (P.sel[0] !== r.n.id) select([r.n.id]); if (r.tr) { P.keys = r.tr.keys.map((k) => ({ tr: r.tr, k })); emit('keys'); } }; }); draw();
}
const sy = () => $('.tlnames', el).scrollTop;
function draw() {
  if (!el || !P.doc) return; const r = $('.tllanes', el).getBoundingClientRect(), dpr = devicePixelRatio || 1; if (r.width < 4) return; if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px'; }
  const W = r.width, H = r.height, st = getComputedStyle(document.documentElement), c = (k) => st.getPropertyValue('--' + k).trim(), a = anim(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = st.getPropertyValue('--solid-bg'); ctx.fillRect(0, 0, W, H); if (!a) return;
  ctx.fillStyle = c('panel'); ctx.fillRect(xOf(0), HEAD, a.length * X.z, H - HEAD); const s0 = sy();
  rows.forEach((q, i) => { const y = HEAD + i * RH - s0; if (y < HEAD - RH || y > H) return; if (!q.tr) { ctx.fillStyle = c('raised'); ctx.fillRect(0, y, W, RH - 1); } else { ctx.fillStyle = c('line'); ctx.fillRect(0, y + RH - 1, W, 1); } });
  const step = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30].find((v) => v * X.z > 55) || 60; ctx.font = '10px ' + c('font');
  for (let i = Math.floor(X.o / step); i * step < X.o + W / X.z; i++) { const x = Math.round(xOf(i * step)) + 0.5; ctx.strokeStyle = c('border'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, HEAD); ctx.lineTo(x, H); ctx.stroke(); }
  rows.forEach((q, i) => { if (!q.tr) return; const y = HEAD + i * RH + RH / 2 - s0; if (y < HEAD || y > H + RH) return; const K = q.tr.keys; ctx.lineWidth = 2; ctx.strokeStyle = ((KEYCOL[q.tr.prop] || '#4ec9c0') || '#4ec9c0'); ctx.globalAlpha = 0.35; ctx.lineWidth = 1; if (K.length > 1) { ctx.beginPath(); ctx.moveTo(xOf(K[0].t), y); ctx.lineTo(xOf(K[K.length - 1].t), y); ctx.stroke(); } ctx.globalAlpha = 1;
    for (const k of K) { const x = xOf(k.t), on = P.keys.some((s) => s.k === k); ctx.fillStyle = on ? c('acc') : (KEYCOL[q.tr.prop] || '#4ec9c0'); ctx.beginPath(); if (k.e === 'hold') ctx.rect(x - 4, y - 4, 8, 8); else { ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); } ctx.closePath(); ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke(); if (k.e !== 'hold' && String(k.e) !== String(EASES.linear)) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x - 1.5, y - 1.5, 3, 3); } } });
  ctx.fillStyle = c('panel'); ctx.fillRect(0, 0, W, HEAD); ctx.font = '11px ' + c('font'); ctx.fillStyle = ctx.strokeStyle = c('muted'); ctx.lineWidth = 1;
  for (let i = Math.floor(X.o / step); i * step < X.o + W / X.z; i++) for (let k = 0; k < 5; k++) { const x = Math.round(xOf((i + k / 5) * step)) + 0.5; ctx.globalAlpha = k ? 0.35 : 0.6; ctx.beginPath(); ctx.moveTo(x, HEAD - (k ? 5 : 10)); ctx.lineTo(x, HEAD); ctx.stroke(); ctx.globalAlpha = 1; if (!k) ctx.fillText(+(i * step).toFixed(2), x + 3, 12); }
  const xe = Math.round(xOf(a.length)) + 0.5; ctx.strokeStyle = c('text'); ctx.globalAlpha = 0.5; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(xe, 0); ctx.lineTo(xe, H); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  const px = xOf(P.time); ctx.strokeStyle = ctx.fillStyle = c('acc'); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke(); ctx.beginPath(); for (const [x, y] of [[-6, 0], [6, 0], [6, 10], [0, 16], [-6, 10]]) ctx.lineTo(px + x, y); ctx.fill();
  if (drag?.box) { const b = drag.box; ctx.globalAlpha = 0.15; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.globalAlpha = 1; ctx.lineWidth = 1; ctx.strokeRect(b.x, b.y, b.w, b.h); }
}
const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const rowAt = (y) => y < HEAD ? null : rows[Math.floor((y - HEAD + sy()) / RH)] || null;
function keyAt(x, y) { const r = rowAt(y); if (!r?.tr) return null; const k = r.tr.keys.find((q) => Math.abs(xOf(q.t) - x) < 7); return k ? { tr: r.tr, k } : null; }
function down(e) {
  const [x, y] = at(e); if (e.button !== 0) return; cv.setPointerCapture(e.pointerId); if (y < HEAD) { stop(); drag = { kind: 'time' }; return setTime(snap(tOf(x))); }
  const k = keyAt(x, y); if (k) { const has = P.keys.some((q) => q.k === k.k); if (e.shiftKey) P.keys = has ? P.keys.filter((q) => q.k !== k.k) : [...P.keys, k]; else if (!has) P.keys = [k]; emit('keys'); checkpoint(); drag = { kind: 'keys', x, k: k.k, from: P.keys.map((q) => q.k.t), t0: k.k.t, moved: false }; return; }
  if (!e.shiftKey) P.keys = []; drag = { kind: 'box', x, y, box: { x, y, w: 0, h: 0 }, keep: [...P.keys] }; emit('keys');
}
function move(e) {
  if (!drag) return; const [x, y] = at(e); if (drag.kind === 'time') return setTime(snap(tOf(x)));
  if (drag.kind === 'keys') { if (!drag.moved && Math.abs(x - drag.x) < 3) return; drag.moved = true; const d = Math.max(snap(drag.t0 + (x - drag.x) / X.z) - drag.t0, -Math.min(...drag.from)); P.keys.forEach((q, i) => { q.k.t = +(drag.from[i] + d).toFixed(5); }); for (const q of P.keys) q.tr.keys.sort((a, b) => a.t - b.t); draw(); return emit('value'); }
  const b = drag.box = { x: Math.min(x, drag.x), y: Math.min(y, drag.y), w: Math.abs(x - drag.x), h: Math.abs(y - drag.y) }; P.keys = [...drag.keep]; rows.forEach((r, i) => { const ry = HEAD + i * RH + RH / 2 - sy(); if (r.tr && ry > b.y && ry < b.y + b.h) for (const k of r.tr.keys) { const kx = xOf(k.t); if (kx > b.x && kx < b.x + b.w && !P.keys.some((q) => q.k === k)) P.keys.push({ tr: r.tr, k }); } }); draw();
}
function up() {
  const d = drag; drag = null; if (!d) return; if (d.kind === 'box') return emit('keys'); if (d.kind !== 'keys') return; if (!d.moved) return dropCheckpoint();
  for (const { tr, k } of P.keys) tr.keys = tr.keys.filter((q) => q === k || P.keys.some((s) => s.k === q) || Math.abs(q.t - k.t) > 1e-4);   // a key dropped on another one replaces it
  const a = anim(), end = Math.max(...P.keys.map((q) => q.k.t)); if (end > a.length) a.length = end; changed();
}
