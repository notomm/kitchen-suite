// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The Animation Tree editor (Animation Tree workspace): Godot's AnimationTree state machine as a node graph.
// States (an animation, or a 1D blend space such as idle/walk/run by speed), transitions (switch mode, cross-fade,
// advance mode, condition), the start state, parameters, and a live preview in the viewport: click a state to travel to it.
import { $, $$, esc, toast, menu, ask } from './ui.js';
import { maskOf, bonesFor, guessSplit } from './bodymask.js';
import { ic } from './icons.js';
import { P, on, emit, checkpoint, markDirty, animByName, clipsFor as anims, charTree, obj } from './core/doc.js';
import { newTree, addState, addTransition, removeState, syncParams, uniqueStateName, SWITCH, ADVANCE, newPlayback, stepPlayback, travel, playbackLayers, explainPlayback, opposites, EASY_DEFAULT, PRESETS, guessEasy, condName, compileEasy } from './core/tree.js';
import { SET, setSetting } from './ui.js';
import { VP, invalidate } from './viewport.js';

const NW = 150, NH = 46;
const G = { host: null, cv: null, ctx: null, view: { x: 40, y: 40, z: 1 }, sel: null, drag: null, pb: null, raf: 0, last: 0 };
const tree = () => charTree();
const FONT = () => getComputedStyle(document.body).fontFamily || 'sans-serif';
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const animOf = (n) => animByName(n);
export function initTreeEditor(el) {
  G.host = el;
  el.innerHTML = `<div class="tree-ed" data-doc="animation-tree"><div class="vtool"><span class="seg2" data-view title="Easy: pick animations and presets in a form. Graph: the full state machine. Both edit the same tree."><button data-v="easy">${ic('list-checks', 13)} Easy</button><button data-v="graph">${ic('workflow', 13)} Graph</button></span><span class="graphonly"><button class="icb" data-add title="Add a state: an animation, or a 1D blend space (idle / walk / run by speed)">${ic('plus', 14)}<span>State</span> ▾</button>
    <button class="icb" data-start title="Make the selected state the one the tree starts in (Godot: Start → state)">${ic('flag', 14)}<span>Start</span></button>
    <button class="icb" data-del title="Delete the selected state or transition (Del)">${ic('trash-2', 14)}</button>
    <button class="icb" data-frame title="Fit every state in view (F)">${ic('scan', 14)}</button></span><span class="spacer"></span>
    <button class="icb" data-prev title="Preview the tree in the viewport: it starts in the start state, follows Auto transitions and conditions; click a state to travel to it">${ic('play', 14)}<span>Preview</span></button></div>
    <div class="tree-body"><canvas class="tree-cv" tabindex="0"></canvas><div class="tree-split" title="Drag to make the side panel wider or narrower"></div><div class="tree-props"></div></div><div class="tree-easy" hidden></div></div>`;
  G.cv = $('.tree-cv', el); G.ctx = G.cv.getContext('2d');
  $('[data-add]', el).onclick = (e) => addMenu(e, null); $('[data-start]', el).onclick = () => setStart(); $('[data-del]', el).onclick = () => delSel(); $('[data-frame]', el).onclick = () => frameAll(); $('[data-prev]', el).onclick = () => G.pb ? stopPreview() : startPreview();
  new ResizeObserver(() => { fit(); draw(); }).observe($('.tree-body', el)); wire();
  // the side panel is as wide as you drag it (kept between sessions)
  const tp = $('.tree-props', el), sp = $('.tree-split', el); tp.style.width = (SET.tree_props_w || 260) + 'px';
  sp.onpointerdown = (e) => { e.preventDefault(); sp.setPointerCapture(e.pointerId); const x0 = e.clientX, w0 = tp.offsetWidth;
    sp.onpointermove = (m) => { tp.style.width = Math.max(180, Math.min(620, w0 - (m.clientX - x0))) + 'px'; };
    sp.onpointerup = () => { sp.onpointermove = sp.onpointerup = null; setSetting('tree_props_w', tp.offsetWidth); }; };
  let last = null; on('change', () => { if (P.doc && !P.doc.tree) G.sel = null; const T = P.doc?.tree; if (T !== last) { last = T; G.sel = null; if (document.body.classList.contains('ed-tree')) requestAnimationFrame(frameAll); } props(); draw(); }); on('theme', draw);
  $$('[data-view] button', el).forEach(b => b.onclick = () => setView(b.dataset.v, true)); on('change', (k) => { if (k !== 'time' && view() === 'easy') easyRender(); });
  props(); setView(view());
}
// ---------------------------------------------------------------- Easy Mode (a form on top of the same state machine)
/** the workspace was opened: show the view that fits (the remembered one, or the automatic choice) */
export function treeShown() { setView(view()); }
const view = () => SET.tree_view || (P.doc?.tree?.states?.length && !P.doc.tree.easy ? 'graph' : 'easy');
function setView(v, chosen = false) {
  if (!G.host) return; if (chosen) setSetting('tree_view', v); /* only a click is remembered; otherwise: Easy for an empty tree, Graph for one made in the graph */ const easy = v === 'easy';
  $$('[data-view] button', G.host).forEach(b => b.classList.toggle('on', b.dataset.v === v)); $('.graphonly', G.host).hidden = easy;
  $('.tree-body', G.host).hidden = easy; $('.tree-easy', G.host).hidden = !easy; if (easy) easyRender(); else requestAnimationFrame(() => { fit(); frameAll(); });
}
function easyRender() {
  const el = G.host && $('.tree-easy', G.host); if (!el || el.hidden || !P.doc) return; const T = tree(), names = anims().filter(a => a.name !== 'RESET').sort((a, b) => (b.tracks.length > 0) - (a.tracks.length > 0)).map(a => a.name);   // animations with keys first (guesses prefer them)
  const cfg = { ...EASY_DEFAULT, ...(T.easy || guessEasy(names)) }; const opt = (v, none = '(none)') => `<option value="">${none}</option>` + names.map(n => `<option ${n === v ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const mine = T.states.filter(s => !s.easy).length, made = T.states.filter(s => s.easy).length;
  el.innerHTML = `<div class="easyform"><div class="sect">${ic('list-checks', 14)} Simple setup</div>
    <div class="hint">Pick your animations and how they connect: Spatula builds the state machine for you (switch to <b>Graph</b> to see or fine-tune it). It exports to Godot as the same AnimationTree.${mine ? ` Your own ${mine} state${mine > 1 ? 's are' : ' is'} kept.` : ''}</div>
    <div class="opts"><span>Preset</span><div class="seg2" data-preset>${Object.entries(PRESETS).map(([k, p]) => `<button data-v="${k}" class="${(k === 'blend') === (cfg.mode === 'blend') ? 'on' : ''}" title="${esc(p.hint)}">${esc(p.label)}</button>`).join('')}</div>
      <span>Idle</span><select data-k="idle">${opt(cfg.idle)}</select>
      <span>Walk</span><select data-k="walk">${opt(cfg.walk)}</select>
      <span>Run</span><select data-k="run">${opt(cfg.run)}</select>
      ${cfg.mode === 'blend' ? `<span>Walk at speed</span><div class="row"><input type="range" min="0.05" max="0.95" step="0.05" data-n="walkPos" value="${cfg.walkPos}"><em>${cfg.walkPos}</em><span class="muted small">idle = 0, run = 1</span></div>
        <span>Speed parameter</span><input data-t="param" value="${esc(cfg.param)}">`
      : `<span></span><label class="chk" title="Walk and Run keep their step when they switch (Godot switch mode Sync)"><input type="checkbox" data-c="sync" ${cfg.sync ? 'checked' : ''}> <span>Keep the step between Walk and Run</span></label>`}
      <span>Cross-fade</span><div class="row"><input type="number" min="0" max="2" step="0.05" data-n="xfade" value="${cfg.xfade}"> s</div></div>
    <div class="sect sm">${ic('zap', 13)} One-shots <span class="muted small">(Jump, Attack… play once, then go back)</span></div>
    <div class="oneshots">${cfg.oneshots.map((o, i) => `<div class="row oneshot"><select data-oa="${i}">${opt(o.anim, '(pick)')}</select><span class="muted small">when</span><input data-oc="${i}" value="${esc(o.cond || '')}" title="The condition (a true/false parameter) that starts it"><label class="chk" title="Go back to locomotion when it ends"><input type="checkbox" data-ob="${i}" ${o.back !== false ? 'checked' : ''}> <span>then back</span></label><button class="ghost icb" data-ox="${i}" title="Remove">${ic('x', 12)}</button></div>`).join('')}
      <button class="icb" data-oadd>${ic('plus', 13)} Add a one-shot</button></div>
    <div class="hint easysum">${!T.easy ? 'These are Spatula\'s guesses from the animation names: check them, then press <b>Create the tree</b>. ' : ''}${made ? `This setup makes <b>${made}</b> state${made > 1 ? 's' : ''}. ` : ''}In Godot, drive it from a script:<br><code>${cfg.mode === 'blend' ? `$AnimationTree.set("parameters/Locomotion/blend_position", speed)` : `$AnimationTree.set("parameters/conditions/moving", true)  # and stopped, running, walking`}</code>${cfg.oneshots.length ? `<br><code>$AnimationTree.set("parameters/conditions/${esc(cfg.oneshots[0].cond || 'jump')}", true)</code>` : ''}</div>
    <div class="row">${!T.easy ? `<button class="primary" data-create title="Build the states and transitions from this setup">${ic('check', 13)} Create the tree</button>` : ''}<button data-easyprev>${ic('play', 13)} Preview</button><button data-graph>${ic('workflow', 13)} Show in graph</button></div></div>`;
  const apply = (f) => { checkpoint('Easy Mode'); f(cfg); compileEasy(T, cfg); markDirty('tree'); easyRender(); draw(); };
  $$('[data-preset] button', el).forEach(b => b.onclick = () => apply(c => { c.mode = PRESETS[b.dataset.v].mode; }));
  $$('[data-k]', el).forEach(i => i.onchange = () => apply(c => { c[i.dataset.k] = i.value || null; }));
  $$('[data-n]', el).forEach(i => { i.onchange = () => apply(c => { c[i.dataset.n] = Math.max(+i.min, Math.min(+i.max, +i.value || 0)); }); if (i.type === 'range') i.oninput = () => { i.nextElementSibling.textContent = i.value; }; });
  $$('[data-t]', el).forEach(i => i.onchange = () => apply(c => { c[i.dataset.t] = i.value.trim().replace(/[^\w]/g, '_') || 'speed'; }));
  $$('[data-c]', el).forEach(i => i.onchange = () => apply(c => { c[i.dataset.c] = i.checked; }));
  $$('[data-oa]', el).forEach(i => i.onchange = () => apply(c => { const o = c.oneshots[+i.dataset.oa]; const auto = !o.cond || o.cond === condName(o.anim || ''); o.anim = i.value || null; if (auto && o.anim) o.cond = condName(o.anim); }));
  $$('[data-oc]', el).forEach(i => i.onchange = () => apply(c => { c.oneshots[+i.dataset.oc].cond = i.value.trim().replace(/[^\w]/g, '_'); }));
  $$('[data-ob]', el).forEach(i => i.onchange = () => apply(c => { c.oneshots[+i.dataset.ob].back = i.checked; }));
  $$('[data-ox]', el).forEach(b => b.onclick = () => apply(c => { c.oneshots.splice(+b.dataset.ox, 1); }));
  $('[data-oadd]', el).onclick = () => apply(c => { c.oneshots.push({ anim: null, cond: '', back: true }); });
  $('[data-create]', el) && ($('[data-create]', el).onclick = () => apply(() => { }));
  $('[data-graph]', el).onclick = () => setView('graph'); $('[data-easyprev]', el).onclick = () => { if (!T.states.length) apply(() => { }); G.pb ? stopPreview() : startPreview(); };
}
function fit() { const r = G.cv.getBoundingClientRect(), d = devicePixelRatio || 1; G.cv.width = Math.max(1, r.width * d); G.cv.height = Math.max(1, r.height * d); G.ctx.setTransform(d, 0, 0, d, 0, 0); G.w = r.width; G.h = r.height; }
const sx = (x) => (x - G.view.x) * G.view.z + 0, sy = (y) => (y - G.view.y) * G.view.z, wx = (x) => x / G.view.z + G.view.x, wy = (y) => y / G.view.z + G.view.y;
const stateById = (id) => tree().states.find(s => s.id === id);
const center = (s) => [s.x + NW / 2, s.y + NH / 2];
// ---------------------------------------------------------------- drawing
function arrowPts(t) { const a = stateById(t.from), b = stateById(t.to); if (!a || !b) return null; let [x1, y1] = center(a), [x2, y2] = center(b);
  const back = tree().transitions.some(u => u.from === t.to && u.to === t.from); if (back) { const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, ox = -dy / L * 8, oy = dx / L * 8; x1 += ox; y1 += oy; x2 += ox; y2 += oy; }
  const clip = (x, y, tx, ty) => { const dx = tx - x, dy = ty - y; const k = Math.min(Math.abs((NW / 2) / (dx || 1e-9)), Math.abs((NH / 2) / (dy || 1e-9))); return [x + dx * Math.min(1, k), y + dy * Math.min(1, k)]; };
  return [clip(x1, y1, x2, y2), clip(x2, y2, x1, y1)]; }
/** fit every state in view (F, and when the editor opens) */
export function frameAll() {
  if (!G.cv) return; fit(); const S = tree().states; if (!S.length || !G.w) { G.view = { x: 0, y: 0, z: 1 }; return draw(); }
  const x0 = Math.min(...S.map(s => s.x)) - (S.some(s => s.id === tree().start) ? 130 : 30), x1 = Math.max(...S.map(s => s.x + NW)) + 40, y0 = Math.min(...S.map(s => s.y)) - 40, y1 = Math.max(...S.map(s => s.y + NH)) + 40;
  const z = Math.max(0.5, Math.min(1.2, G.w / (x1 - x0), G.h / (y1 - y0))); G.view = { z, x: (x0 + x1) / 2 - G.w / 2 / z, y: (y0 + y1) / 2 - G.h / 2 / z }; draw();
}
export function draw() {
  const c = G.ctx; if (!c || !G.w || !P.doc) return; const T = tree(), acc = css('--acc'), text = css('--text'), muted = css('--muted'), panel = css('--panel2'), field = css('--field'), line = css('--border');
  c.clearRect(0, 0, G.w, G.h); c.fillStyle = field; c.fillRect(0, 0, G.w, G.h);
  c.strokeStyle = line; c.globalAlpha = 0.4; const st = 40 * G.view.z; for (let x = -((G.view.x * G.view.z) % st); x < G.w; x += st) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, G.h); c.stroke(); } for (let y = -((G.view.y * G.view.z) % st); y < G.h; y += st) { c.beginPath(); c.moveTo(0, y); c.lineTo(G.w, y); c.stroke(); } c.globalAlpha = 1;
  if (!T.states.length) { c.fillStyle = muted; c.font = '13px ' + FONT(); c.fillText('Right-click (or State ▾) to add states: one per animation (Idle, Walk, Attack, Hit…), or a blend space.', 20, 30); c.fillText('Shift+drag from one state to another to connect them with a transition.', 20, 52); return; }
  c.save(); c.scale(G.view.z, G.view.z); c.translate(-G.view.x, -G.view.y); c.font = '12px ' + FONT();
  // the Start pill
  const s0 = stateById(T.start); if (s0) { const px = s0.x - 90, py = s0.y + NH / 2; c.fillStyle = '#3e7d44'; c.beginPath(); c.roundRect(px - 30, py - 12, 60, 24, 12); c.fill(); c.fillStyle = '#fff'; c.fillText('Start', px - 14, py + 4); arrow(c, [px + 30, py], [s0.x, py], '#6fbf73', false); }
  for (const t of T.transitions) { const p = arrowPts(t); if (!p) continue; const sel = G.sel?.t === t.id; arrow(c, p[0], p[1], sel ? acc : t.advance === 'disabled' ? muted : text, t.advance === 'disabled', t);
    const mx = (p[0][0] + p[1][0]) / 2, my = (p[0][1] + p[1][1]) / 2; if (t.advance === 'auto') { c.fillStyle = sel ? acc : '#6fbf73'; c.beginPath(); c.arc(mx, my, 4, 0, 7); c.fill(); }
    // labels on the arrow's own side (each direction of a pair gets its side)
    const dx = p[1][0] - p[0][0], dy = p[1][1] - p[0][1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L; const lab = [t.condition, t.switch === 'at_end' ? 'at end' : ''].filter(Boolean).join(' · ');
    if (lab) { c.fillStyle = muted; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(lab, mx + nx * 14, my + ny * 14); c.textAlign = 'start'; c.textBaseline = 'alphabetic'; } }
  if (G.drag?.kind === 'link') arrow(c, center(stateById(G.drag.from)), [G.drag.x, G.drag.y], acc, true);
  const playing = G.pb && G.pb.cur, prev = G.pb?.prev;
  for (const s of T.states) {
    const sel = G.sel?.s === s.id; c.fillStyle = panel; c.strokeStyle = sel ? acc : playing === s.id ? acc : line; c.lineWidth = sel || playing === s.id ? 2.5 : 1;
    c.beginPath(); c.roundRect(s.x, s.y, NW, NH, 8); c.fill(); c.stroke(); c.lineWidth = 1;
    if (playing === s.id || prev === s.id) { const a = animOf(s.anim) || animOf(s.blend?.points?.[0]?.anim), L = a?.length || 1, f = playing === s.id ? (G.pb.t % L) / L : 1; c.fillStyle = acc; c.globalAlpha = playing === s.id ? 0.9 : 0.35; c.fillRect(s.x + 6, s.y + NH - 6, (NW - 12) * Math.min(1, f), 3); c.globalAlpha = 1; }
    c.fillStyle = text; c.font = 'bold 12.5px ' + FONT(); c.fillText(clipTxt(c, s.name, NW - 16), s.x + 8, s.y + 18);
    c.font = '11px ' + FONT(); c.fillStyle = s.type === 'blend1d' || animOf(s.anim) ? muted : '#e0a33a';
    c.fillText(clipTxt(c, s.type === 'mask' ? (s.mask?.bone || !s.mask?.face ? `${s.mask?.base || '?'} + ${s.mask?.overlay || '?'} @ ${s.mask?.bone || '?'}` : s.mask?.base || '?') + (s.mask?.face ? ` + face ${s.mask.face}` : '') : s.type === 'blend1d' ? `Blend ${s.blend.param} · ${s.blend.points.length} points` : s.anim ? (animOf(s.anim) ? s.anim : s.anim + ' (missing)') : '(no animation)', NW - 16), s.x + 8, s.y + 34);
  }
  c.restore();
}
function clipTxt(c, t, w) { if (c.measureText(t).width <= w) return t; while (t.length > 1 && c.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
function arrow(c, a, b, col, dashed) { c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 1.6; if (dashed) c.setLineDash([5, 4]); c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke(); c.setLineDash([]);
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); c.beginPath(); c.moveTo(...b); c.lineTo(b[0] - 10 * Math.cos(ang - 0.4), b[1] - 10 * Math.sin(ang - 0.4)); c.lineTo(b[0] - 10 * Math.cos(ang + 0.4), b[1] - 10 * Math.sin(ang + 0.4)); c.fill(); c.lineWidth = 1; }
// ---------------------------------------------------------------- mouse
function hitState(x, y) { const T = tree(); for (let i = T.states.length - 1; i >= 0; i--) { const s = T.states[i]; if (x >= s.x && x <= s.x + NW && y >= s.y && y <= s.y + NH) return s; } return null; }
function hitTrans(x, y) { let best = null, bd = 7 / G.view.z; for (const t of tree().transitions) { const p = arrowPts(t); if (!p) continue; const [a, b] = p, dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L)), d = Math.hypot(x - a[0] - u * dx, y - a[1] - u * dy); if (d < bd) { bd = d; best = t; } } return best; }
function wire() {
  const cv = G.cv; const pos = (e) => { const r = cv.getBoundingClientRect(); return [wx(e.clientX - r.left), wy(e.clientY - r.top), e.clientX - r.left, e.clientY - r.top]; };
  cv.onpointerdown = (e) => { cv.focus(); const [x, y, X, Y] = pos(e); cv.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) { G.drag = { kind: 'pan', X, Y, vx: G.view.x, vy: G.view.y, moved: false }; return; }
    const s = hitState(x, y); if (s) { G.sel = { s: s.id }; if (e.shiftKey) G.drag = { kind: 'link', from: s.id, x, y }; else { G.drag = { kind: 'move', s, dx: x - s.x, dy: y - s.y, moved: false }; } if (G.pb && !e.shiftKey) previewTravel(s.id); props(); draw(); return; }
    const t = hitTrans(x, y); G.sel = t ? { t: t.id } : null; props(); draw(); };
  cv.onpointermove = (e) => { const d = G.drag; if (!d) return; const [x, y, X, Y] = pos(e);
    if (d.kind === 'pan') { if (Math.abs(X - d.X) + Math.abs(Y - d.Y) > 3) d.moved = true; G.view.x = d.vx - (X - d.X) / G.view.z; G.view.y = d.vy - (Y - d.Y) / G.view.z; }
    if (d.kind === 'move') { if (!d.moved) { checkpoint('Move state'); d.moved = true; } d.s.x = Math.round((x - d.dx) / 10) * 10; d.s.y = Math.round((y - d.dy) / 10) * 10; }
    if (d.kind === 'link') { d.x = x; d.y = y; } draw(); };
  cv.onpointerup = (e) => { const d = G.drag; G.drag = null; if (!d) return; const [x, y] = pos(e);
    if (d.kind === 'move' && d.moved) markDirty('tree');
    if (d.kind === 'link') { const s = hitState(x, y); if (s && s.id !== d.from) { checkpoint('Add transition'); const t = addTransition(tree(), d.from, s.id); if (t) { G.sel = { t: t.id }; markDirty('tree'); } else { P.undo.pop(); toast('These two states are already connected', 'warn'); } } }
    if (d.kind === 'pan' && !d.moved && e.button === 2) ctxMenu(e, x, y); draw(); props(); };
  cv.oncontextmenu = (e) => e.preventDefault();
  cv.ondblclick = (e) => { const [x, y] = pos(e); const s = hitState(x, y); if (s && !G.pb) rename(s); };
  cv.onwheel = (e) => { e.preventDefault(); const [x, y, X, Y] = pos(e); G.view.z = Math.max(0.3, Math.min(2.5, G.view.z * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); G.view.x = x - X / G.view.z; G.view.y = y - Y / G.view.z; draw(); };
  cv.onkeydown = (e) => { if (e.key === 'Delete' || e.key === 'Backspace') { delSel(); e.stopPropagation(); e.preventDefault(); } if (e.key === 'f' || e.key === 'F') { frameAll(); e.stopPropagation(); } if (e.key === 'F2' && G.sel?.s) { rename(stateById(G.sel.s)); e.stopPropagation(); } };
}
function ctxMenu(e, x, y) {
  const s = hitState(x, y), t = !s && hitTrans(x, y);
  if (s) { G.sel = { s: s.id }; return menu(e, [['Set as start', () => setStart(), '', tree().start === s.id, false, 'flag'], ['Rename…', () => rename(s), 'F2', false, false, 'pencil'], ...(G.pb ? [['Travel here', () => previewTravel(s.id), '', false, false, 'route']] : []), null, ['Delete', () => delSel(), 'Del', false, false, 'trash-2']]); }
  if (t) { G.sel = { t: t.id }; props(); return menu(e, [['Delete transition', () => delSel(), 'Del', false, false, 'trash-2']]); }
  addMenu(e, [x, y]);
}
function addMenu(e, at) {
  const list = anims().filter(a => a.name !== 'RESET'); const pos = at || [wx(G.w / 2) - NW / 2, wy(G.h / 2) - NH / 2]; const T = tree();
  const add = (o) => { checkpoint('Add state'); const s = addState(T, { ...o, x: Math.round(pos[0] / 10) * 10, y: Math.round(pos[1] / 10) * 10 }); G.sel = { s: s.id }; markDirty('tree'); props(); draw(); };
  menu(e, [...(list.length ? list.map(a => [`Animation: ${a.name}`, () => add({ anim: a.name, name: a.name }), '', false, false, 'film']) : [['(make some animations first)', () => { }, '', true]]), null,
    ['Blend space 1D (e.g. idle / walk / run by speed)', () => add({ type: 'blend1d', name: 'Locomotion', param: 'speed', points: list.slice(0, 3).map((a, i) => ({ anim: a.name, pos: i / Math.max(1, Math.min(2, list.length - 1)) })) }), '', false, false, 'sliders-horizontal'],
    ['Body-Mask: lower clip + upper clip (split at a bone)', () => add({ type: 'mask', name: 'Body Mask', mask: { base: list.find(a => /walk|run|idle/i.test(a.name))?.name || list[0]?.name || null, overlay: list.find(a => /wave|attack|shoot|cheer|punch/i.test(a.name))?.name || list[1]?.name || null, bone: guessSplit(T.owner) } }), '', false, false, 'layers'],
    ['Face mask: body clip + face clip on top', () => add({ type: 'mask', name: 'Face Mask', mask: { base: list.find(a => /idle|walk/i.test(a.name))?.name || list[0]?.name || null, overlay: null, bone: '', face: list.find(a => /face|talk|lip|smile|mocap/i.test(a.name))?.name || null } }), '', false, false, 'smile'],
    ['Empty state', () => add({ name: 'State' }), '', false, false, 'square']]);
}
function setStart() { if (!G.sel?.s) return toast('Select a state first'); checkpoint('Start state'); tree().start = G.sel.s; markDirty('tree'); }
function delSel() { const T = tree(); if (!G.sel) return; checkpoint('Delete'); if (G.sel.s) removeState(T, G.sel.s); else T.transitions = T.transitions.filter(t => t.id !== G.sel.t); syncParams(T); G.sel = null; markDirty('tree'); props(); draw(); }
async function rename(s) { const r = await ask('Rename state', [{ label: 'Name (Godot uses it for travel("name"))', value: s.name }], 'Rename'); if (!r || !r[0].trim() || r[0].trim() === s.name) return; checkpoint('Rename state'); s.name = uniqueStateName({ states: tree().states.filter(x => x !== s) }, r[0].trim()); markDirty('tree'); }

// ---------------------------------------------------------------- properties (right side of the editor)
function props() {
  const el = G.host && $('.tree-props', G.host); if (!el || !P.doc) return; const T = tree(), opts = (sel) => `<option value="">—</option>` + anims().filter(a => a.name !== 'RESET').map(a => `<option ${a.name === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  let h = '';
  const s = G.sel?.s && stateById(G.sel.s), t = G.sel?.t && T.transitions.find(x => x.id === G.sel.t);
  if (s) { h += `<div class="sect">${ic(s.type === 'blend1d' ? 'sliders-horizontal' : s.type === 'mask' ? 'layers' : 'film', 14)} ${esc(s.name)}</div><div class="props">`;
    if (s.type === 'animation') h += `<label class="prop"><span>Animation</span><select data-sa>${opts(s.anim)}</select></label>`;
    else if (s.type === 'mask') { const m = s.mask, n = m.bone ? maskOf(T.owner, m.bone).size : 0;
      h += `<label class="prop" title="Plays on the whole body (Godot: the Blend2's first input)" data-doc="body-mask"><span>Lower / base</span><select data-mb>${opts(m.base)}</select></label>
      <label class="prop" title="Plays on the split bone and everything below it (Godot: the Blend2's second input, with filters)"><span>Upper / overlay</span><select data-mo>${opts(m.overlay)}</select></label>
      <label class="prop" title="On top of the others: this clip drives only the face (blend shapes, face bones, face planes, 2D swap groups); the base and the overlay keep the rest. Leave it empty for a plain Body-Mask." data-doc="face-mask"><span>Face (on top)</span><select data-mf>${opts(m.face)}</select></label>
      <label class="prop" title="The overlay drives this bone and all bones under it (and 2D parts that follow them). Several: separate them with commas."><span>Split bone</span><span class="bonepick"><input data-mbn value="${esc(m.bone || '')}" autocomplete="off" placeholder="click to pick a bone"><span class="bonedd" hidden></span></span></label></div>
      <div class="hint">${n ? `The overlay moves ${n} part${n > 1 ? 's' : ''} (the split bone and below); the base moves the rest.` : 'Pick a split bone of this character (e.g. Spine1 for a humanoid, Body for Spat 2D: its legs stay with the base).'} Godot: a Blend2 with filters. Unreal and other programs: also baked into one clip.</div><div class="props">`; }
    else h += `<label class="prop" title="The float parameter that moves the blend (parameters/${esc(s.name)}/blend_position in Godot)"><span>Parameter</span><input data-bp value="${esc(s.blend.param)}"></label>
      <label class="prop"><span>Range</span><span class="vec"><input type="number" step="0.1" data-bmin value="${s.blend.min}"><input type="number" step="0.1" data-bmax value="${s.blend.max}"></span></label></div>
      <div class="lbl">Blend points</div><div class="props">${s.blend.points.map((p, i) => `<div class="prop" style="grid-template-columns:1fr 64px auto"><select data-pa="${i}">${opts(p.anim)}</select><input type="number" step="0.05" data-pp="${i}" value="${p.pos}"><button class="ghost icb" data-px="${i}">${ic('x', 12)}</button></div>`).join('')}</div>
      <button class="icb" data-padd>${ic('plus', 13)} Add point</button><div class="props">`;
    h += `</div><div class="hint">${T.start === s.id ? 'This is the start state.' : ''} Shift+drag to another state to add a transition. ${G.pb ? 'Click it to travel here.' : 'Double-click to rename.'}</div>`; }
  else if (t) { const a = stateById(t.from), b = stateById(t.to);
    h += `<div class="sect">${ic('arrow-right', 14)} ${esc(a?.name)} → ${esc(b?.name)}</div><div class="props">
      <label class="prop" title="Immediate: switch now. Sync: the next state starts at the same time. At End: wait until the current animation ends."><span>Switch</span><select data-ts>${SWITCH.map(([v, l]) => `<option value="${v}" ${t.switch === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="prop" title="Cross-fade time in seconds"><span>Xfade</span><input type="number" min="0" step="0.05" data-tx value="${t.xfade}"></label>
      <label class="prop" title="Auto (the default): taken by itself, as soon as its condition is true (with no condition: right away, or at the end with At End). Enabled: only when code calls travel(); Godot ignores conditions on it. Disabled: never."><span>Advance</span><select data-ta>${ADVANCE.map(([v, l]) => `<option value="${v}" ${t.advance === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="prop" title="A bool parameter: with Advance = Auto, the transition happens when it becomes true (Godot: parameters/conditions/name)"><span>Condition</span><input data-tc value="${esc(t.condition)}" placeholder="e.g. jump"></label>
      <label class="prop adv" title="Lower = preferred when several Auto transitions are possible"><span>Priority</span><input type="number" min="0" step="1" data-tp value="${t.priority}"></label></div>`; }
  else h += `<div class="sect">${ic('workflow', 14)} Animation Tree</div><div class="hint">Godot's AnimationTree with a state machine: ${T.states.length} state${T.states.length === 1 ? '' : 's'}, ${T.transitions.length} transition${T.transitions.length === 1 ? '' : 's'}. Export ▸ Godot writes it as <code>animation_tree.tres</code> and an AnimationTree node.</div>`;
  const ps = Object.entries(T.params);
  // live parameters: tick as many conditions as you like; when several could fire, the lowest priority number wins (as in Godot) and
  // the badges say which one drives the state, which fires next and which are overridden; the status line explains any stop
  const owner = T.owner && obj(T.owner);
  h += `<div class="sect sm" data-doc="tree-params">${ic('sliders-horizontal', 13)} Parameters<span class="spacer"></span>${G.pb ? '<span class="tag live">LIVE</span>' : ''}</div>${owner ? `<div class="muted small">The tree of <b>${esc(owner.name)}</b></div>` : ''}
    ${G.pb ? `<div class="pstat" data-pstat></div>` : `<div class="hint">Press <b>Preview</b> to drive the tree live with these values.</div>`}`
    + (ps.length ? `<div class="tparams">${ps.map(([k, p]) => `<div class="tparam"><label>${p.type === 'bool' ? `<input type="checkbox" data-pv="${esc(k)}" ${p.value ? 'checked' : ''}> <b>${esc(k)}</b>` : `<b>${esc(k)}</b> <input type="range" min="${paramRange(k)[0]}" max="${paramRange(k)[1]}" step="0.01" data-pv="${esc(k)}" value="${p.value}"><em>${(+p.value).toFixed(2)}</em>`}</label><span class="pbadge" data-pb="${esc(k)}"></span><div class="pnote muted" data-pn="${esc(k)}"></div></div>`).join('')}</div>` : '<div class="hint">Conditions of transitions and blend-space positions appear here.</div>');
  el.innerHTML = h;
  const ch = (q, f) => $$(q, el).forEach(i => i.onchange = () => { checkpoint('Animation Tree'); f(i); syncParams(T); markDirty('tree'); props(); draw(); });
  ch('[data-sa]', (i) => s.anim = i.value || null); ch('[data-mb]', (i) => s.mask.base = i.value || null); ch('[data-mo]', (i) => s.mask.overlay = i.value || null); ch('[data-mbn]', (i) => s.mask.bone = i.value.trim()); ch('[data-mf]', (i) => s.mask.face = i.value || null); ch('[data-bp]', (i) => s.blend.param = i.value.trim().replace(/[^\w]/g, '_') || 'blend');
  ch('[data-bmin]', (i) => s.blend.min = +i.value || 0); ch('[data-bmax]', (i) => s.blend.max = +i.value || 1);
  ch('[data-pa]', (i) => s.blend.points[+i.dataset.pa].anim = i.value || null); ch('[data-pp]', (i) => s.blend.points[+i.dataset.pp].pos = +i.value || 0);
  $$('[data-px]', el).forEach(b => b.onclick = () => { checkpoint('Blend point'); s.blend.points.splice(+b.dataset.px, 1); markDirty('tree'); props(); });
  const pa = $('[data-padd]', el); if (pa) pa.onclick = () => { checkpoint('Blend point'); s.blend.points.push({ anim: null, pos: s.blend.max }); markDirty('tree'); props(); };
  ch('[data-ts]', (i) => t.switch = i.value); ch('[data-tx]', (i) => t.xfade = Math.max(0, +i.value || 0)); ch('[data-ta]', (i) => t.advance = i.value); ch('[data-tc]', (i) => { t.condition = i.value.trim().replace(/[^\w]/g, '_'); if (t.condition && t.advance === 'enabled') { t.advance = 'auto'; toast('Advance switched to Auto: Godot checks a condition only on Auto transitions (Enabled ones are taken by travel() only)'); } }); ch('[data-tp]', (i) => t.priority = Math.max(0, Math.round(+i.value || 0)));
  $$('[data-pv]', el).forEach(i => { i.oninput = i.onchange = () => { const p = T.params[i.dataset.pv]; p.value = i.type === 'checkbox' ? i.checked : +i.value;
    if (i.type === 'checkbox' && i.checked) { const off = opposites(T, i.dataset.pv).filter(k => T.params[k]?.value); for (const k of off) { T.params[k].value = false; const c = $(`[data-pv="${CSS.escape(k)}"]`, el); if (c) c.checked = false; } if (off.length) toast(`Unticked ${off.join(', ')}: it leads straight back, so both on would bounce`); } if (i.type === 'range') i.nextElementSibling.textContent = (+i.value).toFixed(2); invalidate(); paintLive(); }; });
  paintLive();
  // the split-bone field: a list of every bone of the character opens at once and filters as you type (the last name after a comma)
  const bi = $('[data-mbn]', el), dd = bi && bi.nextElementSibling;
  if (bi) { const all = bonesFor(T.owner), last = () => bi.value.split(',').pop().trim().toLowerCase();
    const show = () => { const q = last(), list = all.filter(b => !q || b.toLowerCase().includes(q)); dd.innerHTML = list.length ? list.map(b => `<i data-b="${esc(b)}">${esc(b)}</i>`).join('') : '<em>no bone matches</em>'; dd.hidden = false; };
    bi.onfocus = show; bi.onclick = show; bi.oninput = show; bi.onblur = () => setTimeout(() => { dd.hidden = true; }, 150);
    dd.onmousedown = (e) => { const b = e.target.closest('[data-b]'); if (!b) return; e.preventDefault(); const parts = bi.value.split(','); parts[parts.length - 1] = (parts.length > 1 ? ' ' : '') + b.dataset.b; bi.value = parts.join(','); dd.hidden = true; bi.dispatchEvent(new Event('change')); }; }
}
const BADGE = { conflict: ['Conflict', 'ovr'], driving: ['Active driver', 'drv'], next: ['Fires next', 'nxt'], overridden: ['Overridden', 'ovr'], travel: ['Not Auto', 'trv'], unused: ['Unused here', 'unu'], off: ['', 'off'] };
/** the badges and the status line of the live parameters (cheap: text only, called while previewing) */
function paintLive() {
  const el = G.host && $('.tree-props', G.host); if (!el || !G.pb) { if (el) $$('[data-pb]', el).forEach(b => { b.textContent = ''; b.className = 'pbadge'; }); return; }
  const x = explainPlayback(G.pb, tree(), animOf), stat = $('[data-pstat]', el); if (stat) stat.innerHTML = `<b>${esc(x.state || '—')}</b>${x.driver ? ` <span class="pbadge drv">driven by ${esc(x.driver)}</span>` : ''}<div class="muted">${esc(x.status)}</div>`;
  for (const [k, v] of Object.entries(x.params)) { const b = $(`[data-pb="${CSS.escape(k)}"]`, el), n = $(`[data-pn="${CSS.escape(k)}"]`, el); if (b) { b.textContent = BADGE[v.badge][0]; b.className = 'pbadge ' + BADGE[v.badge][1]; } if (n) n.textContent = v.note || ''; }
}
const paramRange = (k) => { const s = tree().states.find(x => x.type === 'blend1d' && x.blend.param === k); return s ? [s.blend.min, s.blend.max] : [0, 1]; };
// ---------------------------------------------------------------- preview in the viewport
function startPreview() {
  const T = tree(); if (!T.start) return toast('Add states first', 'warn'); G.pb = newPlayback(T); VP.layers = () => playbackLayers(G.pb, T, animOf);
  $('[data-prev]', G.host).classList.add('on'); $('[data-prev] span', G.host).textContent = 'Stop'; G.last = performance.now(); emit('tree-preview', true);
  let lp = 0; const tick = (now) => { if (!G.pb) return; stepPlayback(G.pb, T, Math.min(0.1, (now - G.last) / 1000), animOf); G.last = now; invalidate(); draw(); if (now - lp > 150) { lp = now; paintLive(); } G.raf = requestAnimationFrame(tick); }; G.raf = requestAnimationFrame(tick); props();
}
export function stopPreview() { if (!G.pb) return; cancelAnimationFrame(G.raf); G.pb = null; VP.layers = null; invalidate(); if (G.host) { $('[data-prev]', G.host).classList.remove('on'); $('[data-prev] span', G.host).textContent = 'Preview'; } emit('tree-preview', false); draw(); props(); }
function previewTravel(id) { if (!G.pb) return; travel(G.pb, tree(), id, animOf); draw(); }
export const treePreviewing = () => !!G.pb;
