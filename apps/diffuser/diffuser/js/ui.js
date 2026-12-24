// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Small DOM helpers shared by every module: $, $$, esc, toast, menu, ask, choose,
// saveChangesDialog, tooltips. Same names and behaviour as Whisk and Pan (guide §5).
import { ICONS } from './icons.js';
import { t as kitchenT } from '/kitchen-ui/i18n.js';

/** a string of packages/suite-core/i18n/<locale>/ui/diffuser.json */
export const T = (key, vars) => kitchenT('diffuser:' + key, vars);

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const uid = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
export function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

// Lucide icons bundled as inline SVG (never fetched). `colour` tints one icon (icon families).
export function icon(name, cls = '', colour = '') {
  const body = ICONS[name] || ICONS['circle'];
  return `<svg class="i ${cls}" viewBox="0 0 24 24"${colour ? ` style="color:${colour}"` : ''}>${body}</svg>`;
}

// ---------- toasts ----------
let toastHost;
export function toast(msg, kind = '') {
  if (!toastHost) { toastHost = h('<div id="toasts"></div>'); document.body.appendChild(toastHost); }
  const t = h(`<div class="toast ${kind}"></div>`); t.innerHTML = msg;
  toastHost.appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, kind === 'warn' ? 6000 : (msg.includes('data-a="show"') ? 9000 : 3200));
  return t;
}
export function status(msg) { const el = $('#status-msg'); if (el) el.textContent = msg || ''; }

// ---------- menus ----------
// items: [label, fn, shortcut, disabled, checked, icon, colour] | null (separator) | {head:'Title'} | {sub:'Label', items:[...], icon}
let openMenus = [];
export function closeMenus() { openMenus.forEach((m) => m.remove()); openMenus = []; $$('.mbtn.open').forEach((b) => b.classList.remove('open')); }
export function menu(ev, items, opts = {}) {
  if (!opts.keep) closeMenus();
  const m = h('<div class="menu"></div>');
  for (const it of items) {
    if (it === null) { m.appendChild(h('<div class="msep"></div>')); continue; }
    if (it.head) { m.appendChild(h(`<div class="mhead">${esc(it.head)}</div>`)); continue; }
    if (it.sub) {
      const row = h(`<div class="mi"><span class="ic">${it.icon ? icon(it.icon) : ''}</span><span>${esc(it.sub)}</span><span class="sc"></span><span>${icon('chevron-right')}</span></div>`);
      row.addEventListener('mouseenter', () => {
        openMenus.filter((x) => x._level > (m._level || 0)).forEach((x) => { x.remove(); });
        openMenus = openMenus.filter((x) => x.isConnected);
        const r = row.getBoundingClientRect();
        const sm = menu({ clientX: r.right - 2, clientY: r.top - 4 }, it.items, { keep: true, level: (m._level || 0) + 1 });
        sm._level = (m._level || 0) + 1;
      });
      m.appendChild(row); continue;
    }
    const [label, fn, sc, disabled, checked, ic, col] = it;
    const row = h(`<div class="mi ${disabled ? 'disabled' : ''}"><span class="ic">${checked ? icon('check') : ic ? icon(ic, '', col) : ''}</span><span>${esc(label)}</span><span class="sc">${esc(sc || '')}</span><span></span></div>`);
    row.addEventListener('mouseenter', () => { openMenus.filter((x) => x._level > (m._level || 0)).forEach((x) => x.remove()); openMenus = openMenus.filter((x) => x.isConnected); });
    if (!disabled) row.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); fn && fn(); });
    m.appendChild(row);
  }
  m._level = opts.level || 0;
  document.body.appendChild(m); openMenus.push(m);
  const r = m.getBoundingClientRect();
  let x = ev.clientX, y = ev.clientY;
  if (opts.below) { const br = opts.below.getBoundingClientRect(); x = br.left; y = br.bottom + 1; }
  if (x + r.width > innerWidth - 4) x = Math.max(4, (opts.level ? x - r.width - 190 : innerWidth - r.width - 4));
  if (y + r.height > innerHeight - 4) y = Math.max(4, innerHeight - r.height - 4);
  m.style.left = x + 'px'; m.style.top = y + 'px';
  ev.preventDefault?.(); ev.stopPropagation?.();
  return m;
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest('.menu')) closeMenus(); }, true);

// ---------- dialogs ----------
const dialogStack = [];
export function anyDialogOpen() { return dialogStack.length > 0; }
export function openDialog(inner, { onKey, wide, cls = '' } = {}) {
  const ov = h('<div class="overlay"></div>');
  const card = h(`<div class="mini ${wide ? 'big' : ''} ${cls}"></div>`);
  if (typeof inner === 'string') card.innerHTML = inner; else card.appendChild(inner);
  ov.appendChild(card);
  $('#overlay-host').appendChild(ov);
  const entry = { ov, card, onKey };
  dialogStack.push(entry);
  const close = () => { ov.remove(); const i = dialogStack.indexOf(entry); if (i >= 0) dialogStack.splice(i, 1); };
  entry.close = close;
  setTimeout(() => { const f = card.querySelector('[autofocus], input, select, textarea, button.primary'); f && f.focus(); }, 20);
  return { ov, card, close };
}
document.addEventListener('keydown', (e) => {
  const top = dialogStack[dialogStack.length - 1];
  if (top && top.onKey) { top.onKey(e); }
}, true);

// choose(title, html, [[value, label, primary]]) -> value | null (Esc)
export function choose(title, html, buttons) {
  return new Promise((res) => {
    const d = openDialog(`<h3>${esc(title)}</h3><div class="expl">${html || ''}</div><div class="btns"></div>`, {
      onKey: (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.close(); res(null); }
        else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) { const p = buttons.find((b) => b[2]); if (p) { e.preventDefault(); e.stopPropagation(); d.close(); res(p[0]); } }
      },
    });
    const bh = $('.btns', d.card);
    for (const [v, label, primary] of buttons) {
      const b = h(`<button class="${primary ? 'primary' : ''}">${esc(label)}</button>`);
      b.onclick = () => { d.close(); res(v); };
      bh.appendChild(b);
    }
  });
}
export const confirmBox = (title, html, okLabel = 'OK') => choose(title, html, [[false, 'Cancel'], [true, okLabel, true]]).then((v) => !!v);
export const info = (title, html) => choose(title, html, [[true, 'OK', true]]);

// saveChangesDialog(name, verb) -> 'save' | 'discard' | 'cancel'
export async function saveChangesDialog(name, verb) {
  const v = await choose(`Save changes to "${name}" before ${verb}?`,
    'If you don\'t save, your changes will be lost. A recovery copy is still kept, and the start window offers <b>Recover last session</b>.',
    [['cancel', 'Cancel'], ['discard', "Don't save"], ['save', 'Save', true]]);
  return v || 'cancel';
}

// ask(title, fields) -> {key:value} | null. field: {key, label, type:'text'|'number'|'select'|'check', value, options:[[v,label]], min, max, step, help}
export function ask(title, fields, { expl = '', ok = 'OK' } = {}) {
  return new Promise((res) => {
    const rows = fields.map((f) => {
      const id = 'f_' + f.key;
      let ctl;
      if (f.type === 'select') ctl = `<select id="${id}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(f.value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      else if (f.type === 'check') ctl = `<label><input type="checkbox" id="${id}" ${f.value ? 'checked' : ''}>${esc(f.text || '')}</label>`;
      else ctl = `<input id="${id}" type="${f.type === 'number' ? 'number' : 'text'}" value="${esc(f.value ?? '')}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.step != null ? `step="${f.step}"` : ''}>`;
      return `<div class="field-row"><label for="${id}">${esc(f.label)}</label>${ctl}</div>${f.help ? `<div class="muted" style="margin:-2px 0 6px 138px;font-size:.9em">${f.help}</div>` : ''}`;
    }).join('');
    const d = openDialog(`<h3>${esc(title)}</h3>${expl ? `<p class="expl">${expl}</p>` : ''}${rows}<div class="btns"><button data-v="cancel">Cancel</button><button class="primary" data-v="ok">${esc(ok)}</button></div>`, {
      onKey: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(read()); } },
    });
    const read = () => { const o = {}; for (const f of fields) { const el = $('#f_' + f.key, d.card); o[f.key] = f.type === 'check' ? el.checked : f.type === 'number' ? parseFloat(el.value) : el.value; } return o; };
    const done = (v) => { d.close(); res(v); };
    $('[data-v=cancel]', d.card).onclick = () => done(null);
    $('[data-v=ok]', d.card).onclick = () => done(read());
    const first = d.card.querySelector('input,select'); if (first) setTimeout(() => { first.focus(); first.select?.(); }, 30);
  });
}

// ---------- tooltips with "Open in docs ›" (data-tip, data-sc, data-doc) ----------
let tipTimer = 0, tipEl = null, tipTarget = null, onDocs = null;
export function setDocsOpener(fn) { onDocs = fn; }
function hideTip() { clearTimeout(tipTimer); if (tipEl) tipEl.style.display = 'none'; tipTarget = null; }
export function initTooltips() {
  tipEl = $('#tooltip');
  document.addEventListener('mouseover', (e) => {
    if (e.target.closest('#tooltip')) { clearTimeout(tipTimer); return; }
    const t = e.target.closest('[data-tip]');
    if (t === tipTarget) return;
    clearTimeout(tipTimer);
    if (!t) { tipTimer = setTimeout(hideTip, 250); return; }
    tipTimer = setTimeout(() => showTip(t), tipEl.style.display === 'block' ? 80 : 550);
  });
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#tooltip')) hideTip(); }, true);
  tipEl.addEventListener('click', (e) => { const a = e.target.closest('a[data-open-doc]'); if (a) { const d = a.dataset.openDoc; hideTip(); onDocs && onDocs(d); } });
}
function showTip(t) {
  if (!t.isConnected) return;
  tipTarget = t;
  const doc = t.dataset.doc || t.closest('[data-doc]')?.dataset.doc;
  tipEl.innerHTML = `${esc(t.dataset.tip)}${t.dataset.sc ? `<span class="sc">${esc(t.dataset.sc)}</span>` : ''}${doc ? `<a data-open-doc="${esc(doc)}">Open in docs ›</a>` : ''}`;
  tipEl.style.display = 'block';
  const r = t.getBoundingClientRect(), tr = tipEl.getBoundingClientRect();
  let x = r.left, y = r.bottom + 6;
  if (x + tr.width > innerWidth - 6) x = innerWidth - tr.width - 6;
  if (y + tr.height > innerHeight - 6) y = r.top - tr.height - 6;
  tipEl.style.left = Math.max(6, x) + 'px'; tipEl.style.top = Math.max(6, y) + 'px';
}

// ---------- no browser behaviour: right-click on text fields gets Cut/Copy/Paste/Select all ----------
export function initTextFieldMenus() {
  document.addEventListener('contextmenu', (e) => {
    const f = e.target.closest('input[type=text], input[type=number], input:not([type]), textarea');
    if (f) {
      f.focus();
      const sel = f.selectionStart !== f.selectionEnd;
      menu(e, [
        ['Cut', () => document.execCommand('cut'), 'Ctrl+X', !sel, 0, 'scissors'],
        ['Copy', () => document.execCommand('copy'), 'Ctrl+C', !sel, 0, 'copy'],
        ['Paste', async () => { try { const t = await navigator.clipboard.readText(); f.setRangeText(t, f.selectionStart, f.selectionEnd, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); } catch { document.execCommand('paste'); } }, 'Ctrl+V', 0, 0, 'clipboard-paste'],
        null,
        ['Select all', () => f.select(), 'Ctrl+A', 0, 0, 'text-select'],
      ]);
      return;
    }
    // Anything that has no menu of its own gets no browser menu either.
    e.preventDefault();
  });
}

// Blender-style number field: drag left/right to change, click to type, Enter to commit.
// physical values spanning decades (viscosity 0.001..1000): 4 significant digits, plain or scientific
export const fmtSig = (v) => { if (!v) return '0'; const a = Math.abs(v); return a >= 1e5 || a < 1e-4 ? v.toExponential(2).replace('e+', 'e') : String(+v.toPrecision(4)); };
export function numField(input, { step = 0.1, min = -Infinity, max = Infinity, onChange, onStart, onEnd, decimals = 3, log = false }) {
  input.classList.add('num');
  let sx = 0, sv = 0, dragging = false, down = false;
  input.addEventListener('mousedown', (e) => {
    if (document.activeElement === input || e.button !== 0) return;
    e.preventDefault(); down = true; dragging = false; sx = e.clientX; sv = parseFloat(input.value) || 0;
    const mv = (ev) => {
      const dx = ev.clientX - sx;
      if (!dragging && Math.abs(dx) > 3) { dragging = true; onStart && onStart(); document.body.style.cursor = 'ew-resize'; }
      if (dragging) {
        const k = ev.shiftKey ? 0.1 : ev.ctrlKey ? 10 : 1;
        if (log) { const v = clamp((sv > 0 ? sv : Math.max(min, 1e-4) || 1e-4) * Math.exp(dx * 0.015 * k), min, max); const r = +v.toPrecision(4); input.value = fmtSig(r); onChange && onChange(r, true); return; }   // drag multiplies
        let v = clamp(sv + dx * step * k, min, max);
        if (ev.ctrlKey) v = Math.round(v / (step * 10)) * step * 10;
        input.value = +v.toFixed(decimals); onChange && onChange(+v.toFixed(decimals), true);
      }
    };
    const up = () => {
      removeEventListener('mousemove', mv); removeEventListener('mouseup', up); document.body.style.cursor = '';
      if (!dragging) { input.focus(); input.select(); } else onEnd && onEnd();
      down = false;
    };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  });
  const commit = () => {
    let v = parseFloat(evalMath(input.value));
    if (!isFinite(v)) return;
    v = clamp(v, min, max); if (log) { v = +v.toPrecision(6); input.value = fmtSig(v); } else input.value = +v.toFixed(decimals);
    onStart && onStart(); onChange && onChange(v, false); onEnd && onEnd();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); input.blur(); } else if (e.key === 'Escape') { input.blur(); } e.stopPropagation(); });
  input.addEventListener('change', commit);
}
// Typed values may be simple maths ("2*3", "90/4"), like Blender.
export function evalMath(s) {
  s = String(s).replace(/,/g, '.').trim();
  if (!/^[\d+\-*/(). e]+$/i.test(s)) return parseFloat(s);
  try { return Function('"use strict";return (' + s + ')')(); } catch { return parseFloat(s); }
}

export function section(title, body, { open = true, doc = '', extra = '' } = {}) {
  const el = h(`<div class="section ${open ? '' : 'closed'}" ${doc ? `data-doc="${doc}"` : ''}><h4>${icon('chevron-down', 'chev')}<span>${esc(title)}</span>${extra}</h4><div class="body"></div></div>`);
  $('h4', el).addEventListener('click', (e) => { if (e.target.closest('button')) return; el.classList.toggle('closed'); });
  const b = $('.body', el); if (typeof body === 'string') b.innerHTML = body; else if (body) b.appendChild(body);
  return el;
}

export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function fmtTime(t) { return (Math.round(t * 1000) / 1000).toFixed(2); }

// true while the user is typing in a field of this panel: panels skip redrawing then. A focused button,
// checkbox or select must not block it (a clicked toggle keeps focus, and its highlight went stale).
export function typingIn(host) { const ae = document.activeElement; return !!(host && ae && host.contains(ae) && ae.matches('input:not([type]), input[type=text], input[type=number], input[type=search], textarea, [contenteditable=""], [contenteditable=true]')); }
