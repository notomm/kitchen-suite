// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// On a Mac every shortcut works with Cmd, and says so. The programs are written with Ctrl only:
//   keys     an event with Cmd held also has ctrlKey, before any program sees it (Ctrl itself keeps working)
//   labels   "Ctrl" is shown as "Cmd" and "Alt" as "Option" in menus, tooltips, hints and manuals
// Nothing here runs on Windows and Linux. Names typed by the user (data-user) and text fields are left alone.
import { lang } from './i18n.js';
export const isMac = () => /mac/i.test(navigator.userAgentData?.platform || navigator.platform || '');
/** a text with the keys of a Mac. alone = the text is only the name of a key */
export function macText(s, { alt = true, alone = false } = {}) {
  if (!/Ctrl|Strg|Alt/.test(s)) return s; s = s.replace(/\b(Ctrl|Strg)\b/g, 'Cmd');
  return alt || alone ? s.replace(/\bAlt\b/g, 'Option') : s.replace(/\bAlt(?=\s*\+)/g, 'Option');   // in Turkish "Alt" is also the word for bottom
}
const SKIP = 'script, style, textarea, input, select[data-user], [data-user], [contenteditable], .CodeMirror, .cm-editor', TITLES = ['title', 'placeholder', 'aria-label', 'data-tip'];
const opt = () => ({ alt: !/^tr\b/i.test(lang()?.locale || '') });
function text(n) { const p = n.parentElement; if (!n.data || !p || p.closest(SKIP)) return; const v = macText(n.data, { ...opt(), alone: p.localName === 'kbd' }); if (v !== n.data) n.data = v; }
function titles(e) { if (e.matches('[data-user]')) return; for (const k of TITLES) { const v = e.getAttribute(k); if (v) { const w = macText(v, opt()); if (w !== v) e.setAttribute(k, w); } } }
function tree(root) {
  if (root.nodeType === 3) return text(root); if (root.nodeType !== 1) return; const all = [root, ...root.querySelectorAll('*')]; for (const e of all) { titles(e); if (e.localName === 'iframe') frame(e); }
  const w = root.ownerDocument.createTreeWalker(root, 4); for (let n = w.nextNode(); n; n = w.nextNode()) text(n);
}
/** the manual is a page of its own */
function frame(f) { if (f.macKeys) return; f.macKeys = true; const go = () => { try { if (f.contentDocument?.body) watch(f.contentDocument); } catch { /* another site */ } }; f.addEventListener('load', go); go(); }
function watch(doc) {
  if (doc.macKeys || !doc.body) return; doc.macKeys = true; keys(doc.defaultView); tree(doc.body);
  new doc.defaultView.MutationObserver((L) => { for (const m of L) { if (m.type === 'childList') m.addedNodes.forEach(tree); else if (m.type === 'characterData') text(m.target); else titles(m.target); } }).observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: TITLES });
}
function keys(win) {
  if (!win || win.macKeysOn) return; win.macKeysOn = true;
  const cmd = (e) => {
    if (!e.metaKey || e.ctrlKey) return; Object.defineProperty(e, 'ctrlKey', { value: true });
    if (e.altKey && /^Key[A-Z]$/.test(e.code || '')) { const k = e.code[3]; Object.defineProperty(e, 'key', { value: e.shiftKey ? k : k.toLowerCase() }); }   // Option turns letters into signs: Option+S is ß
  };
  for (const t of ['keydown', 'keyup', 'pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'wheel']) win.addEventListener(t, cmd, { capture: true, passive: true });
}
let on = false;
/** starts by itself on a Mac; force = for tests */
export function macKeys(force = false) { if (on || !(force || isMac())) return; on = true; keys(window); const go = () => watch(document); if (document.body) go(); else document.addEventListener('DOMContentLoaded', go); }
if (typeof window !== 'undefined') macKeys();
