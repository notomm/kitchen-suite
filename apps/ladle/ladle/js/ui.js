// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Small UI toolkit shared by every Ladle module: DOM helpers, settings, toasts, dialogs, menus, tooltips, manual viewer.
// Same helpers and behaviour as Whisk and Pan (Kitchen suite guide, section 5).
import { ic } from './icons.js';
import { T } from './text.js';
import { MODES } from './core/blend.js';
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// the desktop bridge (window.ladle); null when the page runs in a plain browser (tests, manual screenshots)
export const NATIVE = window.ladle || null;

// ---- settings: kept in LadleData\settings.json by the desktop app (localStorage in a browser)
export const SET = {};
const LS = 'ladle-settings';
export function loadSettings(o) { for (const k of Object.keys(SET)) delete SET[k]; Object.assign(SET, o || {}); }
export function setSetting(k, v) {
  if (v === undefined) delete SET[k]; else SET[k] = v;
  if (NATIVE) return NATIVE.setSettings({ [k]: v === undefined ? null : v });
  try { localStorage.setItem(LS, JSON.stringify(SET)); } catch { }
}
export const browserSettings = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } };

export function toast(msg, kind = '') {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('out'), kind === 'warn' ? 6000 : 3200); setTimeout(() => t.remove(), kind === 'warn' ? 6600 : 3800);
}

function modal() { const m = $('#askModal'); m.classList.add('open'); return m; }
function closeModal(m) { m.classList.remove('open'); m.innerHTML = ''; m.onkeydown = null; m.onmousedown = null; }

/** ask(title, fields, ok): a small form. fields: {label, value, type:'text'|'number'|'select'|'note', options} -> values[] or null */
export function ask(title, fields, ok = 'OK') {
  return new Promise((res) => {
    const m = modal();
    m.innerHTML = `<div class="mini"><b>${esc(title)}</b>${fields.map((f, i) => f.type === 'select' || f.options
      ? `<label>${esc(f.label)}<select data-i="${i}">${f.options.map(o => `<option value="${esc(o.value ?? o)}" ${(o.value ?? o) === f.value ? 'selected' : ''}>${esc(o.label ?? o)}</option>`).join('')}</select></label>`
      : f.type === 'note' ? `<div class="muted">${esc(f.label)}</div>`
        : `<label>${esc(f.label)}<input data-i="${i}" type="${f.type === 'number' ? 'number' : 'text'}" value="${esc(f.value ?? '')}"></label>`).join('')}
      <div class="row end"><button data-x>${esc(T('b.cancel'))}</button><button class="primary" data-ok>${esc(ok)}</button></div></div>`;
    const first = $('input,select', m); first && first.focus(); first && first.select && first.select();
    const done = (v) => { closeModal(m); res(v); };
    $('[data-x]', m).onclick = () => done(null); $('[data-ok]', m).onclick = () => done($$('[data-i]', m).map(i => i.value));
    m.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('[data-ok]', m).click(); } if (e.key === 'Escape') done(null); };
    m.onmousedown = (e) => { if (e.target === m) done(null); };
  });
}
/** choose(title, html, [[value, label, primary]]): any question with any buttons; Escape resolves null. Buttons go Cancel → secondary → primary. */
export function choose(title, html, choices) {
  return new Promise((res) => {
    const m = modal();
    m.innerHTML = `<div class="mini"><b>${esc(title)}</b>${html ? `<div class="muted">${html}</div>` : ''}<div class="row end wrap">${choices.map(([v, l, p]) => `<button data-r="${esc(v)}" class="${p ? 'primary' : ''}">${esc(l)}</button>`).join('')}</div></div>`;
    const done = (v) => { closeModal(m); res(v); };
    $$('[data-r]', m).forEach(b => b.onclick = () => done(b.dataset.r));
    m.onkeydown = (e) => { if (e.key === 'Escape') done(null); };
    setTimeout(() => $('button.primary', m)?.focus(), 30);
  });
}
/** saveChangesDialog(name, verb): 'save' | 'discard' | 'cancel' (the suite's standard question) */
export function saveChangesDialog(name, verb = '', extra = '') {
  return new Promise((res) => {
    const m = modal();
    m.innerHTML = `<div class="mini"><b>${esc(T('dlg.save_changes', { name, verb: verb || T('verb.close') }))}</b>${extra ? `<div class="muted">${esc(extra)}</div>` : ''}
      <div class="row end"><button data-r="cancel">${esc(T('b.cancel'))}</button><button data-r="discard">${esc(T('b.dont_save'))}</button><button class="primary" data-r="save">${esc(T('b.save'))}</button></div></div>`;
    const done = (v) => { closeModal(m); res(v); };
    $$('[data-r]', m).forEach(b => b.onclick = () => done(b.dataset.r));
    m.onkeydown = (e) => { if (e.key === 'Escape') done('cancel'); if (e.key === 'Enter') done('save'); };
    setTimeout(() => $('[data-r=save]', m)?.focus(), 30);
  });
}
export const isDialogOpen = () => $('#askModal').classList.contains('open') || $('#docsModal').classList.contains('open');

/** menu(event, items): items are [label, fn, shortcut, disabled, checked, icon, colour] or null for a separator */
export function menu(e, items) {
  closeMenus();
  const m = document.createElement('div'); m.className = 'menu';
  m.innerHTML = items.map((it, i) => it ? `<div data-i="${i}" class="${it[3] ? 'dis' : ''} ${it[4] ? 'chk' : ''}"><i class="mi">${it[4] ? ic('check', 14) : it[5] ? ic(it[5], 15, it[6] ? `style="color:${it[6]}"` : '') : ''}</i><span>${esc(it[0])}</span>${it[2] ? `<kbd>${esc(it[2])}</kbd>` : '<kbd></kbd>'}</div>` : '<hr>').join('');
  document.body.appendChild(m); m.style.left = e.clientX + 'px'; m.style.top = e.clientY + 'px';
  const r = m.getBoundingClientRect();
  if (r.bottom > innerHeight) m.style.top = Math.max(4, innerHeight - r.height - 4) + 'px';
  if (r.right > innerWidth) m.style.left = (innerWidth - r.width - 4) + 'px';
  m.onmousedown = (ev) => ev.stopPropagation();
  m.onclick = (ev) => { const d = ev.target.closest('[data-i]'); if (!d) return; const it = items[+d.dataset.i]; if (it[3]) return; closeMenus(); it[1] && it[1](); };
  m.oncontextmenu = (ev) => ev.preventDefault();
  return m;
}
export const menuAt = (btn, items) => { const r = btn.getBoundingClientRect(); const m = menu({ clientX: r.left, clientY: r.bottom + 2 }, items); btn.classList.add('open'); m.dataset.owner = btn.id || ''; return m; };
export function closeMenus() { $$('.menu').forEach(m => m.remove()); $$('.topbar .open').forEach(b => b.classList.remove('open')); }
document.addEventListener('mousedown', (e) => { if (!e.target.closest('.menu')) closeMenus(); });
// Escape closes an open menu first (and nothing else happens for that key press)
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $$('.menu').length) { closeMenus(); e.preventDefault(); e.stopImmediatePropagation(); } }, true);

// ---- manual viewer (F1, "Open in docs ›")
export function openDocs(section = '') {
  const m = $('#docsModal');
  m.innerHTML = `<div class="docwin k-docwin"><div class="dochead k-dochead"><b>Ladle manual</b><span class="muted">Help ▸ ${esc(section || 'contents')}</span><span class="k-grow"></span>${NATIVE ? '<button data-pdf>Open PDF</button>' : ''}<button class="ghost" data-x>✕ Close</button></div><iframe src="docs/manual.html${section ? '#' + encodeURIComponent(section) : ''}"></iframe></div>`;
  m.classList.add('open');
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
  $('[data-x]', m).onclick = close; m.onmousedown = (e) => { if (e.target === m) close(); };
  m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $('[data-pdf]', m) && ($('[data-pdf]', m).onclick = async () => { if (await NATIVE.openManual() === 'not found') toast('Ladle Manual.pdf is not next to Ladle.exe', 'warn'); });
  setTimeout(() => $('[data-x]', m)?.focus(), 30);
  // if the page cannot be shown here, the PDF opens instead
  setTimeout(() => { const f = $('iframe', m); let ok = false; try { ok = f.contentDocument.body.innerText.length > 200; } catch { /* not loaded */ } if (f && !ok && NATIVE) { console.warn('manual: the page did not load'); NATIVE.openManual(); } }, 2500);
}

// ---- hover tooltips with "Open in docs ›": every title attribute becomes a tooltip; data-doc names the manual section
export function wireTips() {
  const tip = $('#tip'); let timer = null, cur = null, hideT = null;
  const hide = () => { tip.style.display = 'none'; cur = null; };
  const show = (el) => {
    const text = el.dataset.tip; if (!text || !document.contains(el)) return;
    const doc = el.dataset.doc || el.closest('[data-doc]')?.dataset.doc;
    tip.innerHTML = esc(text).replace(/\(([^)]*(Ctrl|Shift|Alt|F\d|Space|Esc)[^)]*)\)/g, '<span class="k">($1)</span>') + (doc ? `<br><a data-open="${esc(doc)}">Open in docs ›</a>` : '');
    tip.style.display = 'block';
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
    let x = Math.min(innerWidth - t.width - 6, Math.max(6, r.left)), y = r.bottom + 6;
    if (y + t.height > innerHeight - 4) y = r.top - t.height - 6;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  };
  document.addEventListener('mouseover', (e) => {
    if (tip.contains(e.target)) { clearTimeout(hideT); return; }
    const el = e.target.closest('[title],[data-tip]');
    if (el && el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
    if (el === cur) { clearTimeout(hideT); return; }
    clearTimeout(timer); clearTimeout(hideT);
    if (!el || !el.dataset.tip) { hideT = setTimeout(hide, 300); return; }
    cur = el;
    if (tip.style.display === 'block') show(el); else timer = setTimeout(() => cur === el && show(el), 600);
  });
  tip.addEventListener('click', (e) => { const a = e.target.closest('[data-open]'); if (a) { hide(); openDocs(a.dataset.open); } });
  for (const ev of ['mousedown', 'wheel', 'keydown']) document.addEventListener(ev, (e) => { if (!tip.contains(e.target)) { clearTimeout(timer); hide(); } }, true);
}

// ---- right-click: never the browser's menu. Text fields get Cut/Copy/Paste/Select all; other areas register their own.
const ctxHandlers = [];
/** the choices of a blending menu, in Photoshop's order */
export const blendOptions = (now) => MODES.map((m) => (m ? `<option value="${m}" ${m === (now || 'normal') ? 'selected' : ''}>${esc(T('blend.' + m))}</option>` : '<hr>')).join('');
/** a second click on the same row. The first one draws the list again, so the browser never sees a double click there */
let lastRow = null, lastAt = 0; export const twice = (key) => { const now = performance.now(), hit = key === lastRow && now - lastAt < 450; lastRow = hit ? null : key; lastAt = now; return hit; };
/** the name of a row becomes a box to type in: Enter or a click elsewhere keeps it, Esc does not */
export function editName(row, value, keep) { const sp = row?.querySelector('.nm'); if (!sp || sp.querySelector('input')) return false; const was = row.draggable, i = document.createElement('input'); i.className = 'nmi'; i.value = value; i.spellcheck = false; row.draggable = false; sp.replaceChildren(i); let done = false; const end = (ok) => { if (done) return; done = true; const v = i.value.trim(); row.draggable = was; sp.textContent = ok && v ? v : value; if (ok && v && v !== value) keep(v); }; for (const n of ['onclick', 'ondblclick', 'onpointerdown', 'onmousedown']) i[n] = (e) => e.stopPropagation(); i.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } }; i.onblur = () => end(true); i.focus(); i.select(); return true; }
export const onContext = (selector, fn) => ctxHandlers.push([selector, fn]);
export function wireContextMenus() {
  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const field = e.target.closest('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),textarea');
    if (field) return textMenu(e, field);
    for (const [sel, fn] of ctxHandlers) { const el = e.target.closest(sel); if (el) return fn(e, el); }
  });
}
function textMenu(e, f) {
  const sel = f.selectionStart !== f.selectionEnd, ro = f.readOnly || f.disabled;
  const paste = async () => { try { const t = await navigator.clipboard.readText(); f.focus(); f.setRangeText(t, f.selectionStart, f.selectionEnd, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); } catch { toast('Paste with Ctrl+V', 'warn'); } };
  menu(e, [
    ['Cut', () => { navigator.clipboard.writeText(f.value.slice(f.selectionStart, f.selectionEnd)); f.setRangeText('', f.selectionStart, f.selectionEnd, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); }, 'Ctrl+X', !sel || ro, false, 'scissors'],
    ['Copy', () => navigator.clipboard.writeText(f.value.slice(f.selectionStart, f.selectionEnd)), 'Ctrl+C', !sel, false, 'copy'],
    ['Paste', paste, 'Ctrl+V', ro, false, 'clipboard-paste'], null,
    ['Select all', () => { f.focus(); f.select(); }, 'Ctrl+A', false, false, 'text-select']]);
}

export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export const pickFile = (accept) => new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => res(i.files[0] || null); i.click(); });
export const fmtBytes = (n) => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n >= 1e3 ? Math.round(n / 1e3) + ' KB' : (n || 0) + ' B';
export const fmtTime = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(x).padStart(2, '0'); };
