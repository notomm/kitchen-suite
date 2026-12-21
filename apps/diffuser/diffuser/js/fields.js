// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Property rows built from field lists (graph.js MODULES): numbers, vectors, switches, choices,
// colours, curves and colour ramps. Used by the Inspector and the node editor's parameter pane.
import { $, $$, h, esc, icon, numField, menu, fmtSig } from './ui.js';
import { getPath, setPath, fieldDefault } from './graph.js';
import { curveAt, rampAt } from './particles.js';
import { checkpoint, markDirty, node } from './doc.js';
import { SET } from './state.js';

// ids: nodes to edit; field: {k, label, type, min, max, step, options, tip, key, show, adv}; hooks: { keyBtn(prop), onAnimated(prop, v) }
export function fieldRow(ids, f, hooks = {}) {
  const n = node(ids[ids.length - 1]); const p = n.props;
  if (f.show && !f.show(p)) return null;
  const val = getPath(p, f.k) ?? f.def;   // f.def: what an older project without the key gets
  const set = (v, soft) => { for (const id of ids) setPath(node(id).props, f.k, Array.isArray(v) ? v.slice() : v); markDirty(soft ? 'doc-soft' : 'doc'); };
  const start = () => checkpoint();
  const row = h(`<div class="prop ${f.adv ? 'adv' : ''}" data-field="${f.k}"><label data-tip="${esc(f.tip || f.label)}">${esc(f.label)}</label><div class="fv"></div><span></span></div>`);
  const fv = $('.fv', row);
  // animatable properties go through the same Auto-key rules as everything else
  if (f.key && hooks.animated) { const el = hooks.animated(f.key, f); if (el) { if (f.adv) el.classList.add('adv'); const lb = $('label', el); if (f.tip && lb) lb.setAttribute('data-tip', f.tip + ' ' + (lb.getAttribute('data-tip') || '')); return el; } }
  switch (f.type) {
    case 'int': case 'float': {
      const inp = h(`<input value="${f.log ? fmtSig(+val || 0) : +(+val).toFixed(f.type === 'int' ? 0 : 3)}">`); fv.appendChild(inp);
      if (f.unit) { fv.classList.add('row'); inp.style.minWidth = '0'; inp.style.flex = '1'; fv.appendChild(h(`<span class="muted unit">${esc(f.unit)}</span>`)); }
      numField(inp, { step: f.step ?? (f.type === 'int' ? 1 : 0.05), min: f.min ?? -Infinity, max: f.max ?? Infinity, decimals: f.type === 'int' ? 0 : 3, log: !!f.log, onStart: start, onChange: (v) => set(f.type === 'int' ? Math.round(v) : v, true), onEnd: () => markDirty() });
      break;
    }
    case 'bool': { const c = h(`<label><input type="checkbox" ${val ? 'checked' : ''}>On</label>`); $('input', c).onchange = (e) => { start(); set(e.target.checked); }; fv.appendChild(c); break; }
    case 'select': { const sel = h(`<select>${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`); sel.onchange = () => { start(); set(sel.value); }; fv.appendChild(sel); break; }
    case 'color': { const c = h(`<div class="row"><input type="color" value="${val}"><span class="muted">${esc(val)}</span></div>`); const inp = $('input', c); let on = false; inp.oninput = () => { if (!on) { start(); on = true; } set(inp.value, true); inp.nextElementSibling.textContent = inp.value; }; inp.onchange = () => { on = false; markDirty(); }; fv.appendChild(c); break; }
    case 'vec3': case 'vec2': {
      const k = f.type === 'vec3' ? 3 : 2; const v = val || fieldDefault(f.k) || Array(k).fill(0);
      const box = h(`<div class="vec" style="grid-template-columns:repeat(${k},1fr)">${v.slice(0, k).map((x, i) => `<span class="ax" data-ax="${'XYZ'[i]}"><input data-i="${i}" value="${+(+x).toFixed(3)}"></span>`).join('')}</div>`);
      $$('input', box).forEach((inp) => numField(inp, { step: f.step ?? 0.05, decimals: 3, onStart: start, onChange: (x) => { const c = (getPath(node(ids[ids.length - 1]).props, f.k) || v).slice(); c[+inp.dataset.i] = x; set(c, true); }, onEnd: () => markDirty() }));
      fv.appendChild(box); break;
    }
    case 'curve': fv.appendChild(curveEditor(val, (v, soft) => set(v, soft), start)); break;
    case 'ramp': fv.appendChild(rampEditor(val, (v, soft) => set(v, soft), start)); break;
  }
  if (f.key && hooks.keyBtn) row.lastElementChild.replaceWith(hooks.keyBtn(f.key));
  return row;
}

// Curve (Godot CurveTexture): points [[t, value], ...] over the particle's life; null = constant 1
function curveEditor(pts, set, start) {
  const el = h(`<div><div class="row" style="margin-bottom:3px"><label><input type="checkbox" ${pts ? 'checked' : ''}>Use a curve</label><span class="grow"></span><span class="muted" style="font-size:11px">click: add · drag · right-click: delete</span></div><canvas class="curve" width="440" height="120" style="height:60px;${pts ? '' : 'opacity:.35'}"></canvas></div>`);
  const cv = $('canvas', el), g = cv.getContext('2d'); let P = pts ? pts.map((p) => p.slice()) : [[0, 1], [1, 1]];
  const maxV = () => Math.max(1, ...P.map((p) => p[1])) * 1.1;
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue('--' + n).trim();
  const X = (t) => 8 + t * (cv.width - 16), Y = (v) => cv.height - 8 - (v / maxV()) * (cv.height - 16);
  const draw = () => {
    g.clearRect(0, 0, cv.width, cv.height); g.strokeStyle = css('border'); g.beginPath(); g.moveTo(8, Y(1)); g.lineTo(cv.width - 8, Y(1)); g.stroke();
    g.strokeStyle = css('acc'); g.lineWidth = 3; g.beginPath(); for (let i = 0; i <= 60; i++) { const t = i / 60; const v = curveAt(P, t); i ? g.lineTo(X(t), Y(v)) : g.moveTo(X(t), Y(v)); } g.stroke();
    g.fillStyle = css('text'); for (const [t, v] of P) { g.beginPath(); g.arc(X(t), Y(v), 6, 0, 7); g.fill(); }
  };
  draw();
  $('input', el).onchange = (e) => { start(); set(e.target.checked ? P : null); };
  const pt = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, ((e.clientX - r.left) / r.width * cv.width - 8) / (cv.width - 16))), Math.max(0, (cv.height - 8 - (e.clientY - r.top) / r.height * cv.height) / (cv.height - 16) * maxV())]; };
  const hit = (e) => { const r = cv.getBoundingClientRect(); const sx = cv.width / r.width; return P.findIndex(([t, v]) => Math.hypot(X(t) - (e.clientX - r.left) * sx, Y(v) - (e.clientY - r.top) * (cv.height / r.height)) < 12); };
  cv.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return; start(); let i = hit(e);
    if (i < 0) { P.push(pt(e)); P.sort((a, b) => a[0] - b[0]); i = P.findIndex((p) => p[0] === pt(e)[0]); i = hit(e); }
    const mv = (ev) => { if (i < 0) return; const [t, v] = pt(ev); const end = i === 0 || i === P.length - 1; P[i] = [end ? P[i][0] : t, +v.toFixed(3)]; P.sort((a, b) => a[0] - b[0]); draw(); set(P.map((p) => p.slice()), true); };
    const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); set(P.map((p) => p.slice())); };
    addEventListener('mousemove', mv); addEventListener('mouseup', up); draw(); set(P.map((p) => p.slice()), true);
  });
  cv.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); const i = hit(e); if (i > 0 && i < P.length - 1) { start(); P.splice(i, 1); draw(); set(P.map((p) => p.slice())); } });
  return el;
}

// Colour ramp (Godot GradientTexture1D): stops [{t, c, a}]; null = no ramp (just the colour)
function rampEditor(stops, set, start) {
  const el = h(`<div><div class="row" style="margin-bottom:3px"><label><input type="checkbox" ${stops ? 'checked' : ''}>Use a ramp</label><span class="grow"></span><span class="muted" style="font-size:11px">click bar: add · drag · right-click: delete</span></div>
    <div class="ramp" style="${stops ? '' : 'opacity:.35'}"><canvas width="440" height="40"></canvas><div class="stops"></div></div>
    <div class="row rsel" style="margin-top:4px"><input type="color"><label style="flex:1" class="row">Alpha <input type="range" min="0" max="1" step="0.01" style="flex:1"></label></div></div>`);
  let S = stops ? stops.map((s) => ({ t: s.t, c: s.c, a: s.a ?? 1 })) : [{ t: 0, c: '#ffffff', a: 1 }, { t: 1, c: '#ffffff', a: 0 }];
  let cur = 0; const cv = $('canvas', el), g = cv.getContext('2d'), wrap = $('.stops', el); const col = $('.rsel input[type=color]', el), al = $('.rsel input[type=range]', el);
  const out = () => S.map((s) => ({ ...s }));
  const draw = () => {
    for (let x = 0; x < cv.width; x += 10) for (let y = 0; y < cv.height; y += 10) { g.fillStyle = ((x + y) / 10) % 2 ? '#777' : '#aaa'; g.fillRect(x, y, 10, 10); }
    const o = [0, 0, 0, 0]; for (let x = 0; x < cv.width; x++) { rampAt(S, x / (cv.width - 1), o); g.fillStyle = `rgba(${o[0] * 255 | 0},${o[1] * 255 | 0},${o[2] * 255 | 0},${o[3]})`; g.fillRect(x, 0, 1, cv.height); }
    wrap.innerHTML = S.map((s, i) => `<i data-i="${i}" class="${i === cur ? 'on' : ''}" style="left:${s.t * 100}%;background:${s.c}"></i>`).join('');
    col.value = S[cur].c; al.value = S[cur].a;
  };
  draw();
  $('input[type=checkbox]', el).onchange = (e) => { start(); set(e.target.checked ? out() : null); };
  const tAt = (e) => { const r = cv.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  $('.ramp', el).addEventListener('mousedown', (e) => {
    if (e.button !== 0) return; start();
    const hitEl = e.target.closest('i[data-i]'); let i;
    if (hitEl) i = +hitEl.dataset.i; else { const t = tAt(e); const o = [0, 0, 0, 0]; rampAt(S, t, o); const c = '#' + o.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join(''); S.push({ t, c, a: +o[3].toFixed(2) }); S.sort((a, b) => a.t - b.t); i = S.findIndex((s) => s.t === t); }
    cur = i; const stop = S[i]; draw(); set(out(), true);
    const mv = (ev) => { stop.t = +tAt(ev).toFixed(3); S.sort((a, b) => a.t - b.t); cur = S.indexOf(stop); draw(); set(out(), true); };
    const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); set(out()); };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  });
  $('.ramp', el).addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); const hi = e.target.closest('i[data-i]'); if (hi && S.length > 2) { start(); S.splice(+hi.dataset.i, 1); cur = 0; draw(); set(out()); } });
  let on = false;
  col.oninput = () => { if (!on) { start(); on = true; } S[cur].c = col.value; draw(); set(out(), true); }; col.onchange = () => { on = false; set(out()); };
  al.oninput = () => { if (!on) { start(); on = true; } S[cur].a = +al.value; draw(); set(out(), true); }; al.onchange = () => { on = false; set(out()); };
  return el;
}
