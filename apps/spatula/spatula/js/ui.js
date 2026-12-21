// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Small UI toolkit shared by all Spatula modules (the same as Pan's and Whisk's): DOM helpers, toast, dialogs, menus, tooltips, manual viewer.
import { ic } from './icons.js';
import { NATIVE, SET, setSetting } from './bridge.js';
export { NATIVE, SET, setSetting };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmt = (v, step) => step >= 1 ? String(Math.round(v)) : (+v).toFixed(step < 0.01 ? 3 : 2);
export const safeName = (s, fb = 'untitled') => (String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 80)) || fb;



export function toast(msg, kind = '') {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; $('#toasts').appendChild(t);
  setTimeout(() => t.classList.add('out'), kind === 'warn' ? 6000 : 3200); setTimeout(() => t.remove(), kind === 'warn' ? 6600 : 3800);
}

export function ask(title, fields, ok = 'OK') {
  return new Promise((res) => {
    const m = $('#askModal');
    m.innerHTML = `<div class="mini"><b>${esc(title)}</b>${fields.map((f, i) => f.type === 'select'
      ? `<label>${esc(f.label)}<select data-i="${i}">${f.options.map(o => `<option value="${esc(o.value ?? o)}" ${(o.value ?? o) === f.value ? 'selected' : ''}>${esc(o.label ?? o)}</option>`).join('')}</select></label>`
      : f.type === 'note' ? `<div class="muted">${esc(f.label)}</div>`
        : f.type === 'check' ? `<label class="chk"><input type="checkbox" data-i="${i}" ${f.value ? 'checked' : ''}> <span>${esc(f.label)}</span></label>`
        : `<label>${esc(f.label)}<input data-i="${i}" ${f.type === 'number' ? `type="number" step="${f.step ?? 'any'}" ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''}` : ''} value="${esc(f.value ?? '')}"></label>`).join('')}<div class="row end"><button data-x>Cancel</button><button class="primary" data-ok>${esc(ok)}</button></div></div>`;
    m.classList.add('open'); const first = $('input,select', m); first && first.focus(); first && first.select && first.select();
    const done = (v) => { m.classList.remove('open'); m.innerHTML = ''; res(v); };
    $('[data-x]', m).onclick = () => done(null); $('[data-ok]', m).onclick = () => done($$('[data-i]', m).map(i => i.type === 'checkbox' ? i.checked : i.value));
    m.onkeydown = (e) => { if (e.key === 'Enter') $('[data-ok]', m).click(); if (e.key === 'Escape') done(null); };
    m.onmousedown = (e) => { if (e.target === m) done(null); };
  });
}
export const confirmBox = async (msg, ok = 'Yes') => (await ask(msg, [], ok)) !== null;
/** Whisk-style question with three answers: resolves 'save' | 'discard' | 'cancel' */
export function saveChangesDialog(name, verb = 'closing', extra = 'If you don\'t save, a recovery copy is kept anyway: start window › Recover last session.') {
  return new Promise((res) => { const m = $('#askModal');
    m.innerHTML = `<div class="mini"><b>Save changes to “${esc(name)}” before ${esc(verb)}?</b><div class="muted">${esc(extra)}</div>
      <div class="row end"><button data-r="cancel">Cancel</button><button data-r="discard">Don't save</button><button class="primary" data-r="save">Save</button></div></div>`;
    m.classList.add('open'); const done = (v) => { m.classList.remove('open'); m.innerHTML = ''; res(v); }; $$('[data-r]', m).forEach(b => b.onclick = () => done(b.dataset.r));
    m.onkeydown = (e) => { if (e.key === 'Escape') done('cancel'); if (e.key === 'Enter') done('save'); }; m.onmousedown = null; setTimeout(() => $('[data-r=save]', m)?.focus(), 30); });
}
/** a question with any buttons: choices = [[value, label, primary?]]; resolves the value (or null on Escape) */
export function choose(title, text, choices) {
  return new Promise((res) => { const m = $('#askModal');
    m.innerHTML = `<div class="mini"><b>${esc(title)}</b>${text ? `<div class="muted">${text}</div>` : ''}<div class="row end wrap">${choices.map(([v, l, p]) => `<button data-r="${esc(v)}" class="${p ? 'primary' : ''}">${esc(l)}</button>`).join('')}</div></div>`;
    m.classList.add('open'); const done = (v) => { m.classList.remove('open'); m.innerHTML = ''; res(v); }; $$('[data-r]', m).forEach(b => b.onclick = () => done(b.dataset.r));
    m.onkeydown = (e) => { if (e.key === 'Escape') done(null); }; m.onmousedown = null; setTimeout(() => $('button.primary', m)?.focus(), 30); });
}
/** native file dialog (desktop app); in a browser it falls back to an <input type=file>: {path} | {file} | {cancel} */
export async function fileDialog(o) {
  if (NATIVE) { const p = await NATIVE.dialog({ mode: o.mode, title: o.title, defaultPath: o.defaultPath, name: o.name, filters: (o.filters || []).map(([name, ext]) => ({ name, ext })), multi: o.multi }); return p ? (o.multi ? { paths: p } : { path: p }) : { cancel: true }; }
  if (o.mode === 'save' || o.mode === 'folder') return { unsupported: true };
  return new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.multiple = !!o.multi; i.accept = (o.filters || []).flatMap(([, ext]) => ext.map(x => '.' + x)).join(',');
    i.onchange = () => res(i.files.length ? (o.multi ? { files: [...i.files] } : { file: i.files[0] }) : { cancel: true }); i.oncancel = () => res({ cancel: true }); i.click(); });
}

/** Popup menu. items: [label, fn, shortcut?, disabled?, checked?] or null for a divider. */
export function menu(e, items) {
  $$('.menu').forEach(m => m.remove());
  const m = document.createElement('div'); m.className = 'menu';
  m.innerHTML = items.map((it, i) => it ? `<div data-i="${i}" class="${it[3] ? 'dis' : ''} ${it[4] ? 'chk' : ''} ${it[5] !== undefined ? 'hasic' : ''}">${it[5] !== undefined ? `<i class="mi">${ic(it[5], 15, it[6] ? `style="color:${it[6]}"` : '')}</i>` : ''}<span>${esc(it[0])}</span>${it[2] ? `<kbd>${esc(it[2])}</kbd>` : ''}</div>` : '<hr>').join('');
  document.body.appendChild(m); m.style.left = e.clientX + 'px'; m.style.top = e.clientY + 'px';
  const r = m.getBoundingClientRect();
  if (r.bottom > innerHeight) m.style.top = Math.max(4, innerHeight - r.height - 4) + 'px';
  if (r.right > innerWidth) m.style.left = (innerWidth - r.width - 4) + 'px';
  m.onclick = (ev) => { const d = ev.target.closest('[data-i]'); if (!d) return; const it = items[+d.dataset.i]; if (it[3]) return; m.remove(); it && it[1](); };
  setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }), 0);
}
export const menuAt = (btn, items) => { const r = btn.getBoundingClientRect(); menu({ clientX: r.left, clientY: r.bottom + 2 }, items); };

// ---- manual viewer
export function openDocs(section = '') {
  const m = $('#docsModal');
  m.innerHTML = `<div class="docwin k-docwin"><div class="dochead k-dochead"><b>Spatula manual</b><span class="muted">Help ▸ ${esc(section || 'contents')}</span><span class="k-grow"></span>${NATIVE ? '<button data-pdf>Open PDF</button>' : ''}<button class="ghost" data-x>✕ Close</button></div><iframe src="docs.html${section ? '#' + encodeURIComponent(section) : ''}"></iframe></div>`;
  const pdf = $('[data-pdf]', m); if (pdf) pdf.onclick = async () => { if ((await NATIVE.openManual()) === 'not found') toast('Spatula Manual.pdf is not next to Spatula.exe', 'warn'); };
  m.classList.add('open');
  const close = () => { m.classList.remove('open'); m.innerHTML = ''; };
  m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $('[data-x]', m).onclick = close; m.onclick = (e) => { if (e.target === m) close(); };
}

// ---- hover tooltips with "Open in docs ›" (title attributes become tooltips)
export function wireTips() {
  const tip = $('#tip'); let timer = null, cur = null, hideT = null;
  const hide = () => { tip.style.display = 'none'; cur = null; };
  const show = (el) => {
    const text = el.dataset.tip; if (!text || !document.contains(el)) return;
    const doc = el.dataset.doc || el.closest('[data-doc]')?.dataset.doc;
    tip.innerHTML = esc(text).replace(/\(([^)]*(Ctrl|Shift|Alt|F\d|Space|[A-Z]\b)[^)]*)\)/g, '<span class="k">($1)</span>') + (doc ? `<br><a data-open="${esc(doc)}">Open in docs ›</a>` : '');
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
    if (tip.style.display === 'block') show(el); else timer = setTimeout(() => cur === el && show(el), 650);
  });
  tip.addEventListener('click', (e) => { const a = e.target.closest('[data-open]'); if (a) { hide(); openDocs(a.dataset.open); } });
  for (const ev of ['mousedown', 'wheel', 'keydown']) document.addEventListener(ev, (e) => { if (!tip.contains(e.target)) { clearTimeout(timer); hide(); } }, true);
}

export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// Escape closes an open menu (and nothing else happens for that key press)
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const ms = document.querySelectorAll('.menu'); if (ms.length) { ms.forEach(m => m.remove()); e.preventDefault(); e.stopImmediatePropagation(); } } }, true);
