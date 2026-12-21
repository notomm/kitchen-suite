// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// The page side of Kitchen Suite's languages (docs/LOCALIZATION.md). Every program loads it from /kitchen-ui/i18n.js.
//
//   await initI18n('whisk')            loads English (built in) + the chosen Language Pack, sets <html lang dir>
//   t('prefs.done')                    a shared string (packages/suite-core/i18n/<locale>/ui/common.json)
//   t('whisk:start.new', { n: 3 })     a program's own string, with {placeholders} instead of joined-up sentences
//   watchI18n(['.menu', '.modal'])     translates those parts of the page whenever they appear or change, by
//                                      matching their English text, tooltips and placeholders to the English files
// Any key a pack doesn't have yet falls back to English, so a half-translated pack still works.
import EN_COMMON from './i18n-en.js';   // the shared English strings, so t() works before initI18n() has finished
const ST = { locale: 'en', dir: 'ltr', native: 'English', draft: false, missing: null, en: { common: EN_COMMON }, tr: {}, app: '', byText: new Map(), patterns: [], ready: false };
const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
const fill = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : String(s));

/** Loads the strings for program `app`. Safe to call without the desktop bridge (then everything stays English). */
export async function initI18n(app, { kitchen = window.kitchen } = {}) {
  ST.app = app;
  try {
    const r = kitchen && kitchen.i18n ? await kitchen.i18n.strings() : null;
    if (r) Object.assign(ST, { locale: r.locale, dir: r.dir, native: r.native, draft: r.draft, missing: r.missing, en: { common: EN_COMMON, ...(r.en || {}) }, tr: r.tr || {} });
  } catch (e) { console.warn('[i18n]', e.message || e); }
  ST.byText.clear(); MISS.clear();
  ST.patterns = [];
  for (const ns of [ 'common', app ]) for (const [k, v] of Object.entries(ST.en[ns] || {})) {
    const n = norm(v); if (!n) continue;
    if (!ST.byText.has(n) || ns === app) ST.byText.set(n, [ns, k]);
    // English with {placeholders} also matches texts that have something in their place: Delete “{name}” ← Delete “Layout”
    const names = [...n.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    if (names.length && n.replace(/\{\w+\}/g, '').trim().length >= 3) {
      const re = new RegExp('^' + n.split(/\{\w+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)') + '$');
      ST.patterns.push({ re, names, ns, k, short: n.replace(/\{\w+\}/g, '').trim().length < 14 });
    }
  }
  const html = document.documentElement;
  html.lang = ST.locale; html.dir = ST.dir; html.classList.toggle('k-rtl', ST.dir === 'rtl');
  ST.ready = true;
  return lang();
}
/** { locale, dir, native, draft, missing } of the language this page shows. */
export function lang() { return { locale: ST.locale, dir: ST.dir, native: ST.native, draft: ST.draft, missing: ST.missing }; }

/** Translate a key: "prefs.done" (shared) or "whisk:start.new" (the program's own). Unknown keys show English, then the key. */
export function t(key, vars) {
  const i = key.indexOf(':'); const ns = i > 0 ? key.slice(0, i) : 'common', k = i > 0 ? key.slice(i + 1) : key;
  const s = (ST.tr[ns] && ST.tr[ns][k]) ?? (ST.en[ns] && ST.en[ns][k]) ?? k;
  return fill(s, vars);
}
/** Translate a piece of English text that is in the English files; anything else comes back unchanged. */
const MISS = new Set();   // texts that are in no English file: most of what the page shows, looked up once
export function tx(text) {
  if (ST.locale === 'en' || text == null) return text;
  const n = norm(text), keep = (s) => String(text).replace(/^(\s*)[\s\S]*?(\s*)$/, (m, a, b) => a + s + b);
  if (!n || MISS.has(n) || !/[A-Za-z]/.test(n)) return text;
  const hit = ST.byText.get(n);
  if (hit) { const s = ST.tr[hit[0]] && ST.tr[hit[0]][hit[1]]; return s ? keep(s) : text; }
  for (const p of ST.patterns) {
    const m = p.re.exec(n); if (!m) continue;
    // a short pattern ("{name} manual") only takes a name in its place, not a whole sentence that happens to end the same way
    if (p.short && m.slice(1).some((x) => x.length > 48 || /[·:;!?]|\. /.test(x))) continue;
    const s = ST.tr[p.ns] && ST.tr[p.ns][p.k]; if (!s) return text;
    const vars = Object.fromEntries(p.names.map((nm, i) => [nm, tx(m[i + 1])]));   // a known name (a built-in workspace) is translated too
    return keep(fill(s, vars));
  }
  // an icon character or a ▾ around known words: ＋ New piece, ⬇ Export library for Godot…, Window ▾
  const d = /^([^\p{L}\p{N}“"(]+)(.+?)(\s*▾)?$/u.exec(n) || /^()(.+?)(\s*▾)$/u.exec(n);
  if (d && d[2] !== n) { const x = tx(d[2]); if (x !== d[2]) return keep(d[1] + x + (d[3] || '')); }
  if (MISS.size > 20000) MISS.clear();
  MISS.add(n);
  return text;
}

/**
 * A plug-in's own strings (docs/PLUGINS.md › Localizing a plug-in). Plug-ins get it as window.kitchenI18n.strings:
 *   const T = kitchenI18n.strings({ en: { hello: 'Hello {name}' }, it: { hello: 'Ciao {name}' } });  T('hello', { name })
 * The program's language wins, then its base language (pt for pt-BR), then English, then the key.
 */
export function pluginStrings(table) {
  const pick = (k) => { for (const l of [ST.locale, ST.locale.split('-')[0], 'en']) { const s = table && table[l] && table[l][k]; if (s != null) return s; } return k; };
  const T = (key, vars) => fill(pick(key), vars);
  Object.defineProperties(T, { locale: { get: () => ST.locale }, dir: { get: () => ST.dir } });
  return T;
}

// ---------------------------------------------------------------- translating parts of the page
// never translated: code, typing fields, and the names the user gave to things (marked data-user, or the lists' name cells)
const SKIP = 'script,style,textarea,input,select option[data-user],canvas,svg,code,pre,kbd,[contenteditable],[data-no-i18n],[data-user],.name,.sname,.vname,.kit-name,.tex-name,.buildname,.tl-names,.an-names';
const ATTRS = ['title', 'data-tip', 'placeholder', 'aria-label'];
function localizeEl(e) {
  for (const a of ATTRS) { const v = e.getAttribute && e.getAttribute(a); if (v) { const n = tx(v); if (n !== v) e.setAttribute(a, n); } }
}
/** Translates the text and tooltips inside `root` (once). */
export function localize(root) {
  if (ST.locale === 'en' || !root) return;
  if (root.nodeType === 3) { if (!root.parentElement || !root.parentElement.closest(SKIP)) { const n = tx(root.nodeValue); if (n !== root.nodeValue) root.nodeValue = n; } return; }
  if (root.nodeType !== 1 || root.closest(SKIP)) return;
  localizeEl(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === 1 && n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === 3) { const v = n.nodeValue; if (v && v.trim()) { const x = tx(v); if (x !== v) n.nodeValue = x; } }
    else localizeEl(n);
  }
}
let OBS = null; const ROOTS = new Set();
/**
 * Keeps these parts of the page translated: the menus, dialogs, Preferences, the start window, tooltips…
 * (CSS selectors). Only text inside them is touched, never the user's own project content elsewhere.
 */
export function watchI18n(selectors) {
  for (const s of [].concat(selectors)) ROOTS.add(s);
  if (ST.locale === 'en') return;
  const sel = [...ROOTS].join(',');
  const inScope = (n) => { const e = n.nodeType === 1 ? n : n.parentElement; return e && e.closest(sel); };
  document.querySelectorAll(sel).forEach(localize);
  if (OBS) return;
  OBS = new MutationObserver((recs) => {
    const sel2 = [...ROOTS].join(',');
    for (const r of recs) {
      if (r.type === 'attributes') { if (ATTRS.includes(r.attributeName) && r.target.closest && r.target.closest(sel2)) localizeEl(r.target); continue; }
      if (r.type === 'characterData') { if (inScope(r.target)) localize(r.target); continue; }
      for (const n of r.addedNodes) {
        if (n.nodeType === 1) { if (n.closest(sel2)) localize(n); else n.querySelectorAll && n.querySelectorAll(sel2).forEach(localize); }
        else if (n.nodeType === 3 && inScope(n)) localize(n);
      }
    }
  });
  OBS.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
