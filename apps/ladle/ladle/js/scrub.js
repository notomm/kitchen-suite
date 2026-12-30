// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Every number box is also a slider: drag over it, left or right, to change the number. A click still types. Shift = ten times faster, Alt = ten times finer; a whole drag is one undo step.
import { $$, esc, SET, setSetting } from './ui.js';
import { ic } from './icons.js';
import { gesture } from './core/doc.js';
import { T } from './text.js';
const SEL = 'input[type=number]:not([disabled]):not([readonly])';
/** the same box after the panel was drawn again */
const again = (i) => { const d = [...i.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join(''), L = d ? [...document.querySelectorAll(`input[type=number]${d}`)].filter((q) => q.getClientRects().length) : []; return L[0] || null; };
/** what one pixel of the mouse is worth */
const worth = (i) => +i.dataset.drag || (() => { const s = +i.step || 1, a = +i.min, b = +i.max; return i.min !== '' && i.max !== '' && b > a ? Math.max(s >= 1 ? 0 : s / 2, (b - a) / 250) || s / 4 : s < 1 ? s / 4 : s; })();
let d = null, raf = 0;
function set() {
  raf = 0; if (!d?.on) return; let i = d.i; if (!i.isConnected) i = d.i = again(i); if (!i) return; const w = d.w, v0 = d.v + d.sum * w, dec = Math.min(4, Math.max(0, Math.ceil(-Math.log10(w * (d.fine ? 0.1 : 1)) - 1e-6))); let v = +v0.toFixed(dec); if (i.min !== '' && v < +i.min) { v = +i.min; d.sum = (v - d.v) / w; } if (i.max !== '' && v > +i.max) { v = +i.max; d.sum = (v - d.v) / w; } if (v === d.last) return; d.last = v; i.value = String(v); i.dispatchEvent(new Event('input', { bubbles: true })); if (i.isConnected) i.dispatchEvent(new Event('change', { bubbles: true })); const q = i.isConnected ? i : again(i); if (q) { d.i = q; q.classList.add('drag'); }
}
export function init() {
  addEventListener('pointerdown', (e) => { const i = e.target.closest?.(SEL); if (!i || e.button || document.activeElement === i) return; const old = document.activeElement; e.preventDefault(); if (old?.matches?.('input, textarea')) old.blur(); const q = i.isConnected ? i : again(i); if (!q) return; d = { i: q, x: e.clientX, last0: e.clientX, v: +q.value || 0, last: +q.value || 0, sum: 0, w: worth(q), on: false }; }, true);
  addEventListener('pointermove', (e) => { if (!d) return; if (!d.on) { if (Math.abs(e.clientX - d.x) < 3) return; d.on = true; d.last0 = e.clientX; gesture(true); document.body.classList.add('scrub'); } d.fine ||= e.altKey; d.sum += (e.clientX - d.last0) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1); d.last0 = e.clientX; e.preventDefault(); e.stopPropagation(); raf ||= requestAnimationFrame(set); }, true);
  const end = (e) => { if (!d) return; const q = d; if (q.on) { if (raf) { cancelAnimationFrame(raf); set(); } gesture(false); document.body.classList.remove('scrub'); q.i?.classList.remove('drag'); e.stopPropagation(); } else if (e.type === 'pointerup' && q.i.isConnected) { q.i.focus(); q.i.select(); } d = null; };
  addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true); addEventListener('blur', (e) => { if (e.target === window) end(e); });
}
// ---- numbers that change together (scale, size), or each on its own
export const linked = (k) => SET.linked?.[k] ?? k !== 'size';
export const lk = (k) => `<button class="icb lnk ${linked(k) ? 'on' : ''}" data-lkd="${k}" data-doc="number-boxes" title="${esc(T(linked(k) ? 'f.linked' : 'f.unlinked'))}">${ic(linked(k) ? 'link-2' : 'unlink-2', 13)}</button>`;
export const wireLinks = (el, again_) => $$('[data-lkd]', el).forEach((b) => { b.onclick = () => { setSetting('linked', { ...(SET.linked || {}), [b.dataset.lkd]: !linked(b.dataset.lkd) }); again_(); }; });
/** number i of a becomes v; linked = the others keep their proportion to it */
export const along = (a, i, v, on) => (!on ? a.map((q, j) => (j === i ? v : q)) : a[i] ? a.map((q) => q * v / a[i]) : a.map(() => v));
