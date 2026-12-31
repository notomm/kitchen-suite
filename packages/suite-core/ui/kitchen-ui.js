// SPDX-FileCopyrightText: 2026 Tommaso Monaco and the Kitchen Suite contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Kitchen Suite shared interface kit (packages/suite-core/ui), loaded by every program from /kitchen-ui/.
// The pieces that must look and behave the same in Whisk, Pan, Spatula, Diffuser and Colander live here,
// so a change is made once:
//   topbar()        the top-right corner: Claude Code · Report a bug · Help, same icons, size and order
//   setClaudeState  the little status dot on the Claude button (off / waiting / connected)
//   openBugReport() the Bug Report dialog → a pre-filled issue on github.com/notomm/kitchen-suite
//   prefs()         the Preferences frame (sections down the side, Done at the bottom)
//   addonsPane()    Preferences ▸ Add-ons: built-in features you switch on
//   pluginsPane()   Preferences ▸ Plug-ins: external extensions you install (+ the official list)
//   themePanel()    marks a Customize Theme panel so it gets the one shared look
//   manualWindow()  marks a manual window so it gets the one shared look
//   checkForUpdates() Godot-style update prompt in the start window (Install now · Later · Skip this version)
//   syncSuiteTheme()  applies the theme the Kitchen Suite Manager set for the whole suite
//   languagePane()  Preferences ▸ Language: switch, install or uninstall Language Packs (docs/LOCALIZATION.md)
//   mac.js          on a Mac: every Ctrl shortcut works with Cmd, and menus, tooltips and manuals say so
//   t() / watchI18n() translations (i18n.js); init() loads them and shows the first-start language picker
// Styling: kitchen-ui.css (uses the theme colours every program already defines: --panel, --acc, --text …).
import './mac.js';   // first: Cmd works like Ctrl on a Mac
import { icon, ICONS } from './icons.js';
import { initI18n, t, tx, lang, localize, watchI18n, pluginStrings } from './i18n.js';
export { icon, t, tx, lang, localize, watchI18n, pluginStrings };
// for plug-ins, which can't always import this file: window.kitchenI18n.strings({ en: {…}, it: {…} }) (docs/PLUGINS.md)
window.kitchenI18n = { t, tx, lang, strings: pluginStrings, localize };

const REPO = 'notomm/kitchen-suite';
const K = () => window.kitchen || null;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

// ---------------------------------------------------------------- app identity + recent errors (for bug reports)
const STATE = { app: { id: '', name: '', version: '' }, info: null, errors: [], toast: null, extra: null };
const remember = (msg) => { STATE.errors.push(`${new Date().toISOString().slice(11, 19)} ${String(msg).slice(0, 300)}`); if (STATE.errors.length > 12) STATE.errors.shift(); };
window.addEventListener('error', (e) => remember(e.message || e.error));
window.addEventListener('unhandledrejection', (e) => remember((e.reason && (e.reason.message || e.reason)) || 'unhandled rejection'));

/**
 * Call once at start.
 * @param {{id:string,name:string,version?:string,toast?:(msg:string,kind?:string)=>void,bugExtra?:()=>string|Promise<string>}} o
 */
export async function init(o) {
  STATE.app = { id: o.id, name: o.name, version: o.version || '' };
  STATE.toast = o.toast || null; STATE.extra = o.bugExtra || null;
  try { STATE.info = K() ? await K().info() : null; if (STATE.info && !STATE.app.version) STATE.app.version = STATE.info.version; } catch { STATE.info = null; }
  document.documentElement.classList.add('k-suite');
  await initI18n(o.id);
  // the parts every program shares are translated wherever they appear (each program adds its own menus and dialogs)
  // the menus, dialogs and Preferences, plus (unless a program says i18nDeep: false) every panel of the page: their texts are the
  // "ui.*" strings of the program's English file (tools/i18n/harvest.mjs --deep)
  watchI18n(['.k-prefs-nav', '.k-prefs-head', '.k-tb', '.k-dlg', '.k-update', '.k-dochead', '.k-prefs-body', ...(o.i18nRoots || []), ...(o.i18nDeep === false ? [] : ['body'])]);
  STATE.job = await exportJob();
  if (STATE.job) document.documentElement.classList.add('k-export-job');
  if (o.languagePicker !== false && !STATE.job) firstStartLanguage();
  // after the window is up, never before: offline or not, the program starts at full speed
  if (o.updates !== false && !STATE.job) setTimeout(() => checkForUpdates({ bootWindow: o.bootWindow }), o.updateDelay ?? 2500);
  return STATE.info;
}

// ---------------------------------------------------------------- export jobs (docs/EXPORT_JOBS.md)
let jobPromise = null;
/** The export job this run was started for ({ input, out, what, options }), or null. Programs skip their start window,
 *  tours, recovery questions and first-run questions when there is one. */
export function exportJob() {
  return (jobPromise ||= (async () => { try { return K() && K().job ? await K().job.get() : null; } catch { return null; } })());
}
/**
 * Runs the program's part of an export job once the page is ready: handler(spec, io) opens spec.input, writes files with
 * io.write(relPath, bytes|string) and returns { items, warnings }. Errors are reported back to the tool that started it.
 * Does nothing (and returns false) when the program was started normally.
 */
export async function runExportJob(handler) {
  const spec = await exportJob(); if (!spec) return false;
  const k = K().job;
  const io = {
    write: async (rel, data) => k.write(rel, data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data instanceof ArrayBuffer ? new Uint8Array(data) : data),
    progress: (m) => k.progress(String(m)),
    read: () => k.read(),
  };
  try {
    const r = await handler(spec, io);
    await k.done({ items: (r && r.items) || [], warnings: (r && r.warnings) || [] });
  } catch (e) {
    console.error(e);
    await k.fail(e && e.message ? e.message : String(e));
  }
  return true;
}
const toast = (m, kind) => (STATE.toast ? STATE.toast(m, kind) : console.log(m));

// ---------------------------------------------------------------- top-right corner
/**
 * Puts the program's Claude, bug and help buttons into the shared cluster, in the suite order.
 * Existing buttons keep their ids, tooltips and click handlers; only their look changes.
 * @param {{claude:HTMLElement, help:HTMLElement, bug?:HTMLElement|null, onBug?:Function}} o
 */
export function topbar({ claude, help, bug = null, onBug = null }) {
  if (!help) return null;   // the Kitchen Suite Manager has no Claude Code server: its cluster is Report a bug · Help
  const box = el(`<div class="k-tb" role="group" aria-label="${esc(t('topbar.group'))}"></div>`);
  (claude || help).parentNode.insertBefore(box, claude || help);
  const bugBtn = bug || el(`<button id="kBugBtn" data-doc="report-bug"></button>`);
  const prep = (b, ic, label) => {
    b.className = 'k-tbtn'; b.innerHTML = icon(ic, 16); b.setAttribute('aria-label', label);
    if (!b.title && !b.dataset.tip) b.title = label;
    box.appendChild(b);
  };
  if (claude) { prep(claude, 'bot', t('topbar.claude')); claude.classList.add('k-claude'); }
  prep(bugBtn, 'bug', t('topbar.bug'));
  const bugTip = t('topbar.bug_tip');
  if (claude && claude.dataset.tip !== undefined) { bugBtn.dataset.tip = bugTip; bugBtn.removeAttribute('title'); } else bugBtn.title = bugTip;
  prep(help, 'circle-help', t('topbar.help'));
  // a fresh listener (the old Feedback dialogs are replaced by the shared Bug Report)
  bugBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); (onBug || openBugReport)(); };
  // the cluster ends 10 px from the window's right edge in every program, whatever padding its top bar has
  const align = () => { const p = box.parentElement; if (!p) return; const gap = innerWidth - p.getBoundingClientRect().right + parseFloat(getComputedStyle(p).paddingRight || 0); box.style.marginRight = (box.nextElementSibling ? 0 : Math.max(0, 10 - gap)) + 'px'; };
  align(); addEventListener('resize', align);
  return box;
}

/** 'off' | 'waiting' | 'on': the dot on the Claude button. */
export function setClaudeState(state, tip = '') {
  const b = document.querySelector('.k-tb .k-claude'); if (!b) return;
  let d = b.querySelector('.k-dot');
  if (state === 'off' || !state) { d && d.remove(); return; }
  if (!d) { d = document.createElement('i'); d.className = 'k-dot'; b.appendChild(d); }
  d.classList.toggle('wait', state === 'waiting');
  d.title = tip || (state === 'on' ? t('claude.connected') : t('claude.waiting'));
}

/**
 * "Claude Desktop": the part of every program's Claude window that adds the Kitchen Suite to the Claude chat app.
 * One extension serves every program. `before` is the element it goes above; without it, it goes at the end of `into`.
 */
export function claudeChat(into, before = null) {
  if (!into || !K() || !K().claudeDesktop) return null;
  const box = el(`<div class="k-chat"><div class="k-sect">${esc(t('claude.chat'))}</div><div class="k-small k-muted">${esc(t('claude.chat_text'))}</div>
    <div class="k-row k-wrap"><button data-chat>${icon('bot', 14)} ${esc(t('claude.chat_add'))}</button><span class="k-small k-muted">${esc(t('claude.chat_once'))}</span></div></div>`);
  box.querySelector('[data-chat]').onclick = async () => { const r = await K().claudeDesktop(); toast(r.ok ? t('claude.chat_opened') : t('claude.chat_missing'), r.ok ? '' : 'warn'); };
  into.insertBefore(box, before); return box;
}

// ---------------------------------------------------------------- generic overlay dialog (used by the bug report)
function overlay(inner, { wide = false, onClose } = {}) {
  const ov = el(`<div class="k-overlay"><div class="k-dlg ${wide ? 'wide' : ''}" role="dialog" aria-modal="true"></div></div>`);
  const box = ov.firstElementChild; box.appendChild(typeof inner === 'string' ? el(inner) : inner);
  const close = () => { ov.remove(); document.removeEventListener('keydown', key, true); onClose && onClose(); };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  document.body.appendChild(ov);
  setTimeout(() => { const f = box.querySelector('[autofocus], input, textarea'); f && f.focus(); }, 20);
  return { ov, box, close };
}

/** The suite's own yes/no question (programs never use the browser's confirm()). Resolves true / false. */
export function confirmBox(title, text = '', ok = t('dlg.ok')) {
  return new Promise((res) => {
    const { box, close } = overlay(`<div><div class="k-dlg-head"><b>${esc(title)}</b></div>${text ? `<p class="k-muted">${esc(text)}</p>` : ''}
      <div class="k-row k-end"><button data-n>${esc(t('dlg.cancel'))}</button><button class="primary k-primary" data-y autofocus>${esc(ok)}</button></div></div>`, { onClose: () => res(false) });
    box.querySelector('[data-n]').onclick = () => close();
    box.querySelector('[data-y]').onclick = () => { res(true); close(); };
  });
}

// ---------------------------------------------------------------- bug report
// The options must match .github/ISSUE_TEMPLATE/bug_report.yml exactly, so GitHub can pre-select them.
export const ISSUE_OS = ['Windows 11', 'Windows 10', 'macOS (Apple Silicon)', 'macOS (Intel)', 'Linux'];
export function osLabel(info = STATE.info) {
  if (!info) return '';
  if (info.platform === 'windows') { const b = +String(info.osRelease || '').split('.')[2] || 0; return b >= 22000 ? 'Windows 11' : 'Windows 10'; }
  if (info.platform === 'macos') return info.arch === 'arm64' ? 'macOS (Apple Silicon)' : 'macOS (Intel)';
  return 'Linux';
}
function systemText(info = STATE.info) {
  const a = STATE.app;
  return [`${a.name} ${a.version}`, info ? `${osLabel(info)} · ${info.osVersion || ''} ${info.osRelease || ''} · ${info.arch}` : navigator.userAgent,
    info ? `Electron ${info.electron || ''} · ${info.packaged ? 'installed build' : 'running from source'}` : ''].filter(Boolean).join('\n');
}
/** The GitHub "new issue" link with the bug-report form filled in (kept short enough for every browser). */
export function issueUrl({ title, steps, expected, extra, fix }) {
  const a = STATE.app, p = new URLSearchParams();
  p.set('template', 'bug_report.yml');
  p.set('title', `[${a.name}] ${title || 'Bug report'}`.slice(0, 120));
  p.set('app', a.name); p.set('version', a.version); const os = osLabel(); if (os) p.set('os', os);
  p.set('steps', String(steps || '').slice(0, 2500)); p.set('expected', String(expected || '').slice(0, 1500));
  p.set('extra', String(extra || '').slice(0, 2500));
  if (fix) p.set('fix', 'Yes, I would like to fix it myself (I will open a pull request)');
  return `https://github.com/${REPO}/issues/new?${p.toString()}`;
}

/** Opens the shared Bug Report dialog. */
export async function openBugReport() {
  const a = STATE.app;
  let extra = ''; try { extra = STATE.extra ? await STATE.extra() : ''; } catch { extra = ''; }
  const sys = systemText() + (extra ? `\n\n${extra}` : '') + (STATE.errors.length ? `\n\nRecent errors:\n${STATE.errors.join('\n')}` : '');
  const { box, close } = overlay(`<div class="k-bug">
    <div class="k-dlg-head">${icon('bug', 18)}<b>${esc(t('bug.title', { app: a.name }))}</b><span class="k-grow"></span><button class="k-x" data-x aria-label="${esc(t('dlg.close'))}">${icon('x', 16)}</button></div>
    <p class="k-muted">${t('bug.intro', { repo: REPO })}</p>
    <label class="k-field"><span>${esc(t('bug.field_title'))}</span><input data-f="title" maxlength="100" placeholder="${esc(t('bug.title_placeholder'))}" autofocus></label>
    <label class="k-field"><span>${esc(t('bug.field_steps'))}</span><textarea data-f="steps" rows="5" placeholder="${esc(t('bug.steps_placeholder'))}"></textarea></label>
    <label class="k-field"><span>${esc(t('bug.field_expected'))}</span><textarea data-f="expected" rows="2"></textarea></label>
    <details class="k-sys"><summary>${esc(t('bug.system', { app: a.name, version: a.version, os: osLabel() || t('bug.your_system') }))}</summary><pre dir="ltr">${esc(sys)}</pre></details>
    <label class="k-check"><input type="checkbox" data-f="fix"> ${esc(t('bug.fix'))}</label>
    <div class="k-row k-end"><button data-copy>${icon('copy', 14)} ${esc(t('bug.copy'))}</button><button data-x>${esc(t('dlg.cancel'))}</button><button class="primary k-primary" data-go>${icon('external-link', 14)} ${esc(t('bug.open'))}</button></div>
  </div>`, { wide: true });
  const v = (k) => box.querySelector(`[data-f=${k}]`);
  const data = () => ({ title: v('title').value.trim(), steps: v('steps').value.trim(), expected: v('expected').value.trim(), extra: sys, fix: v('fix').checked });
  const text = () => { const d = data(); return `${d.title || 'Bug report'}\n\nWhat happened:\n${d.steps}\n\nExpected:\n${d.expected}\n\n${sys}${d.fix ? '\n\nI would like to fix it myself.' : ''}`; };
  box.querySelectorAll('[data-x]').forEach((b) => (b.onclick = close));
  box.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(text()); toast(t('bug.copied')); } catch { toast(t('bug.copy_failed'), 'warn'); } };
  box.querySelector('[data-go]').onclick = async () => {
    const d = data(); if (!d.steps) { v('steps').focus(); v('steps').classList.add('k-need'); return; }
    const url = issueUrl(d);
    const r = K() ? await K().openIssue(url) : (window.open(url, '_blank'), { ok: true });
    if (r && r.ok === false) toast(r.why || t('bug.browser_failed'), 'warn'); else { toast(t('bug.opened')); close(); }
  };
}

// ---------------------------------------------------------------- Preferences frame
const SECTION_ICONS = { language: 'languages', general: 'settings', interface: 'layout-dashboard', project: 'package', addons: 'puzzle', plugins: 'plug', claude: 'bot', windows: 'monitor',
  system: 'monitor', files: 'folder-open', viewport: 'monitor', general: 'settings', animation: 'film', mocap: 'cpu', packs: 'library', libraries: 'library', viewport: 'monitor', testing: 'sparkles', theme: 'palette', help: 'circle-help' };
/**
 * Renders the shared Preferences window into the program's modal element.
 * @param {HTMLElement} host  the program's modal (it gets the "open" class)
 * @param {{title?:string, tabs:{id:string,label:string,icon?:string}[], tab:string, body:string|HTMLElement,
 *          onTab:(id:string)=>void, onClose?:()=>void, doc?:string, footer?:string}} o
 * @returns {{root:HTMLElement, body:HTMLElement, close:()=>void}}
 */
export function prefs(host, o) {
  const own = !host;
  if (own) { host = document.querySelector('.k-prefs-host') || document.body.appendChild(el('<div class="k-overlay k-prefs-host"></div>')); }
  const tabs = o.tabs.map((t) => `<button class="k-ptab ${t.id === o.tab ? 'on' : ''}" data-kptab="${esc(t.id)}">${icon(ICONS[t.icon] ? t.icon : SECTION_ICONS[t.id] || 'settings', 15)}<span>${esc(t.label)}</span></button>`).join('');
  host.innerHTML = `<div class="mini k-prefs" data-doc="${esc(o.doc || 'preferences')}" role="dialog" aria-modal="true">
    <div class="k-prefs-head"><b>${esc(o.title || t('prefs.title'))}</b><span class="k-grow"></span><button class="k-x" data-kclose aria-label="${esc(t('dlg.close'))}">${icon('x', 16)}</button></div>
    <nav class="k-prefs-nav">${tabs}</nav>
    <div class="k-prefs-body"></div>
    <div class="k-prefs-foot">${o.footer || ''}<span class="k-grow"></span><button class="primary k-primary" data-kclose data-x>${esc(t('prefs.done'))}</button></div></div>`;
  host.classList.add('open');
  const root = host.firstElementChild, body = root.querySelector('.k-prefs-body');
  if (typeof o.body === 'string') body.innerHTML = o.body; else if (o.body) body.appendChild(o.body);
  const close = () => { host.classList.remove('open'); host.innerHTML = ''; host.removeEventListener('keydown', key); host._kKey = null; if (own) host.remove(); o.onClose && o.onClose(); };
  const key = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close(); } };
  if (host._kKey) host.removeEventListener('keydown', host._kKey);
  host._kKey = key; host.addEventListener('keydown', key); root.tabIndex = -1; setTimeout(() => root.focus(), 10);
  root.querySelectorAll('[data-kclose]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); close(); }));
  root.querySelectorAll('[data-kptab]').forEach((b) => (b.onclick = () => o.onTab(b.dataset.kptab)));
  return { root, body, close };
}

// ---------------------------------------------------------------- Add-ons (built in, switched on in the editor)
/**
 * @param {{intro?:string, addons:{id:string,name:string,icon?:string,summary:string,details?:string,on:boolean,
 *          toggle:(on:boolean)=>any, needsReload?:boolean, onReload?:()=>void, settings?:string, mount?:(el:HTMLElement)=>void}[]}} o
 */
export function addonsPane(o) {
  const root = el(`<div class="k-pane">
    <p class="k-muted">${o.intro || t('addons.intro', { app: esc(STATE.app.name) })}</p>
    <div class="k-cards"></div></div>`);
  const list = root.querySelector('.k-cards');
  if (!o.addons.length) list.appendChild(el(`<div class="k-empty">${icon('puzzle', 18)}<span>${esc(t('addons.empty', { app: STATE.app.name }))}</span></div>`));
  for (const a of o.addons) {
    const card = el(`<div class="k-card ${a.on ? 'on' : ''}" data-addon="${esc(a.id)}">
      <div class="k-card-head"><label class="k-switch"><input type="checkbox" ${a.on ? 'checked' : ''}><i></i></label>${icon(a.icon || 'puzzle', 16)}<b>${esc(a.name)}</b><span class="k-badge">${esc(a.badge || t('addons.built_in'))}</span></div>
      <div class="k-muted">${a.summary}</div>${a.details ? `<div class="k-small">${a.details}</div>` : ''}
      ${a.settings ? `<div class="k-card-settings">${a.settings}</div>` : ''}
      <div class="k-row k-reload" hidden><span class="k-muted k-grow">${esc(t('addons.reload_note', { app: STATE.app.name }))}</span><button class="primary k-primary">${icon('refresh-cw', 14)} ${esc(t('addons.reload_now'))}</button></div></div>`);
    const box = card.querySelector('input');
    box.onchange = async () => { card.classList.toggle('on', box.checked); try { await a.toggle(box.checked); } catch (e) { toast(e.message || String(e), 'warn'); }
      if (a.needsReload) card.querySelector('.k-reload').hidden = false; };
    card.querySelector('.k-reload button').onclick = () => (a.onReload ? a.onReload() : location.reload());
    list.appendChild(card); a.mount && a.mount(card);
  }
  return root;
}

// ---------------------------------------------------------------- Plug-ins (external, installed by the user)
/** The installed plug-in that `id` belongs to, or null: pan-studio-keys is a part of pan-studio (docs/PLUGINS.md). */
export const parentPlugin = (id, ids) => ids.filter((x) => x !== id && id.startsWith(x + '-')).sort((a, b) => a.length - b.length)[0] || null;
const mb = (n) => (n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

/**
 * "What do you want in Pan Studio?": the optional parts of a plug-in, to tick. Installs and removes what changed.
 * @param {{name:string, parts:any[], have:Set<string>, install:(id:string)=>Promise<{ok:boolean,why?:string}>, remove:(id:string)=>any}} o  Resolves true when something changed.
 */
export function partsWindow({ name, parts, have, install, remove }) {
  return new Promise((res) => {
    let busy = false, changed = false;
    const { box, ov, close } = overlay(`<div class="k-parts"><div class="k-dlg-head"><b>${esc(t('plugins.parts_title', { name }))}</b></div><p class="k-muted">${esc(t('plugins.parts_text'))}</p>
      <div class="k-plist">${parts.map((p) => `<label class="k-plug"><input type="checkbox" value="${esc(p.id)}" ${have.has(p.id) ? 'checked' : ''}><div class="k-grow"><b>${esc(p.name)}</b>${p.ai ? ' <span class="k-tag">AI</span>' : ''}<div class="k-small k-muted">${esc(p.description || '')}</div></div><span class="k-small k-muted k-size">${p.size ? mb(p.size) : ''}</span></label>`).join('')}</div>
      <div class="k-row k-end">${parts.length > 2 ? `<button data-all>${esc(t('plugins.parts_all'))}</button>` : ''}<span class="k-grow k-small k-muted" data-sum></span><button data-n>${esc(t('dlg.cancel'))}</button><button class="primary k-primary" data-y>${esc(t('plugins.parts_apply'))}</button></div></div>`, { onClose: () => { window.removeEventListener('mousedown', hold, true); window.removeEventListener('keydown', hold, true); res(changed); } });
    const ticks = [...box.querySelectorAll('input')], sum = box.querySelector('[data-sum]'), yes = box.querySelector('[data-y]'), all = box.querySelector('[data-all]');
    const add = () => ticks.filter((i) => i.checked && !have.has(i.value)), drop = () => ticks.filter((i) => !i.checked && have.has(i.value)), of = (i) => parts.find((p) => p.id === i.value);
    const show = () => { const n = add().reduce((s, i) => s + (of(i).size || 0), 0); sum.textContent = n ? t('plugins.parts_download', { size: mb(n) }) : ''; yes.disabled = !add().length && !drop().length; };
    ticks.forEach((i) => i.onchange = show); show();
    if (all) all.onclick = () => { const on = ticks.some((i) => !i.checked); ticks.forEach((i) => i.checked = on); show(); };
    box.querySelector('[data-n]').onclick = () => { if (!busy) close(); };
    const hold = (e) => { if (busy && (e.type !== 'keydown' || e.key === 'Escape')) { e.stopImmediatePropagation(); e.preventDefault(); } };   // stays open until the downloads end
    window.addEventListener('mousedown', hold, true); window.addEventListener('keydown', hold, true);
    yes.onclick = async () => {
      const get = add(), off = drop(), bad = []; busy = true; box.querySelectorAll('input, button').forEach((b) => b.disabled = true);
      for (const i of off) { await remove(i.value); have.delete(i.value); changed = true; }
      for (const [k, i] of get.entries()) { sum.textContent = t('plugins.parts_busy', { name: of(i).name, n: k + 1, total: get.length }); const r = await Promise.resolve(install(i.value)).catch((e) => ({ ok: false, why: e.message })); if (r && r.ok) { have.add(i.value); changed = true; } else bad.push(`${of(i).name}: ${(r && r.why) || t('plugins.install_failed')}`); }
      busy = false; if (bad.length) toast(bad.join('\n'), 'warn'); close();
    };
  });
}

/**
 * @param {{list:()=>Promise<any[]>, setEnabled:(id:string,on:boolean)=>any, remove?:(id:string)=>any, rerender:()=>void,
 *          reloadNote?:string, onReload?:()=>void, before?:string|HTMLElement, folderNote?:string, canInstall?:boolean}} o
 */
const HAS_PARTS = new Set(['pan-studio', 'pan-score']);   // known before the official list is read; that list adds others
export function pluginsPane(o) {
  const app = STATE.app.name, native = !!K() && o.canInstall !== false;
  const root = el(`<div class="k-pane">
    <div class="k-before"></div>
    <div class="k-warn">${icon('triangle-alert', 16)}<span>${t('plugins.warn', { app: esc(app) })}</span></div>
    <div class="k-sect">${esc(t('plugins.installed'))}</div><div class="k-plist"><div class="k-muted">${esc(t('plugins.loading'))}</div></div>
    <div class="k-row k-wrap">
      <button class="primary k-primary" data-inst ${native ? '' : 'disabled'}>${icon('upload', 14)} ${esc(t('plugins.install'))}</button>
      <button data-instdir ${native ? '' : 'disabled'}>${icon('folder-open', 14)} ${esc(t('plugins.install_folder'))}</button>
      <button data-folder ${native ? '' : 'disabled'}>${icon('folder-open', 14)} ${esc(t('plugins.open_folder'))}</button>
      <span class="k-grow"></span><button data-reload>${icon('refresh-cw', 14)} ${esc(t('plugins.reload', { app }))}</button></div>
    <div class="k-small k-muted">${o.folderNote || t('plugins.folder_note', { app: esc(app) })}</div>
    <div class="k-sect">${esc(t('plugins.official'))} <span class="k-grow"></span><button class="k-link" data-refresh>${icon('refresh-cw', 13)} ${esc(t('plugins.refresh'))}</button></div>
    <div class="k-official"><div class="k-muted">${esc(t('plugins.official_hint'))}</div></div>
    <div class="k-small k-muted">${esc(t('plugins.registry_note'))} <button class="k-link" data-howto>${esc(t('plugins.howto'))}</button></div>
  </div>`);
  if (o.before) { const b = root.querySelector('.k-before'); typeof o.before === 'string' ? (b.innerHTML = o.before) : b.appendChild(o.before); }
  const plist = root.querySelector('.k-plist');
  const draw = async () => {
    let items = []; try { items = await o.list(); } catch (e) { plist.innerHTML = `<div class="k-muted">${esc(e.message || e)}</div>`; return; }
    plist.innerHTML = items.length ? '' : `<div class="k-empty">${icon('plug', 18)}<span>${esc(t('plugins.none'))}</span></div>`;
    const ids = items.map((p) => p.id), sub = (id) => items.filter((q) => parentPlugin(q.id, ids) === id);
    for (const p of items) {
      if (parentPlugin(p.id, ids)) continue;   // shown inside the plug-in it belongs to
      const mine = sub(p.id), grow = native && (mine.length || HAS_PARTS.has(p.id));
      const row = el(`<div class="k-plug ${p.error ? 'bad' : ''}"><label class="k-switch"><input type="checkbox" ${p.enabled ? 'checked' : ''} ${p.error ? 'disabled' : ''}><i></i></label>
        <div class="k-grow"><b>${esc(p.name || p.id)}</b> <span class="k-muted">${esc(p.version || '')}${p.author ? ' · ' + esc(p.author) : ''}</span><div class="k-small k-muted">${esc(p.error || p.description || '')}</div>${mine.length ? `<div class="k-small">${esc(t('plugins.parts_n', { n: mine.length }))}</div>` : ''}</div>
        ${grow ? `<button data-parts>${icon('puzzle', 14)} ${esc(t('plugins.parts_choose'))}</button>` : ''}
        <button class="k-ghost" data-rm title="${esc(t('plugins.uninstall'))}">${icon('trash-2', 14)}</button></div>`);
      row.querySelector('input').onchange = async (e) => { for (const q of [p, ...mine]) await o.setEnabled(q.id, e.target.checked); toast(t('plugins.reload', { app })); };
      if (grow) row.querySelector('[data-parts]').onclick = () => choose(p.id, p.name || p.id);
      row.querySelector('[data-rm]').onclick = async () => {
        if (!(await confirmBox(t('plugins.uninstall_q', { name: p.name || p.id }), t('plugins.uninstall_text'), t('plugins.uninstall')))) return;
        for (const q of [...mine, p]) await drop(q.id); o.rerender();
      };
      plist.appendChild(row);
    }
  };
  const drop = async (id) => { try { await o.setEnabled(id, false); } catch { /* it goes anyway */ } return o.remove ? o.remove(id) : K().plugins.remove(id); };
  /** The window with a plug-in's optional parts. After it, everything is listed again. */
  const choose = async (id, name) => {
    const r = await K().plugins.official(), parts = (r.plugins || []).filter((q) => q.part_of === id); if (!parts.length) { if (!r.ok) toast(r.why, 'warn'); return false; }
    const now = await o.list(), on = (now.find((q) => q.id === id) || {}).enabled !== false;
    const changed = await partsWindow({ name, parts, have: new Set(now.map((q) => q.id)), remove: drop, install: async (pid) => { const x = await K().plugins.installOfficial(pid); if (x.ok && on) await o.setEnabled(x.id, true); return x; } });
    if (changed) toast(t('plugins.reload', { app })); o.rerender(); return true;
  };
  const installed = async (r) => {
    if (!r || r.canceled) return;
    if (!r.ok) return toast(r.why || t('plugins.install_failed'), 'warn');
    try { await o.setEnabled(r.id, true); } catch { /* the app may switch new plug-ins on by itself */ }
    toast(t('plugins.installed_toast', { name: r.name, app })); if (HAS_PARTS.has(r.id) && await choose(r.id, r.name)) return; o.rerender();
  };
  root.querySelector('[data-inst]').onclick = async () => installed(await K().plugins.install('file'));
  root.querySelector('[data-instdir]').onclick = async () => installed(await K().plugins.install('folder'));
  root.querySelector('[data-folder]').onclick = () => K().plugins.openFolder();
  root.querySelector('[data-reload]').onclick = () => (o.onReload ? o.onReload() : location.reload());
  root.querySelector('[data-howto]').onclick = () => (K() ? K().openRepo('blob/main/docs/PLUGINS.md') : window.open(`https://github.com/${REPO}/blob/main/docs/PLUGINS.md`));
  const off = root.querySelector('.k-official');
  root.querySelector('[data-refresh]').onclick = async () => {
    if (!K()) { off.innerHTML = `<div class="k-muted">${esc(t('plugins.desktop_only'))}</div>`; return; }
    off.innerHTML = `<div class="k-muted">${esc(t('plugins.loading_official'))}</div>`;
    const r = await K().plugins.official();
    if (!r.plugins.length) { off.innerHTML = `<div class="k-empty">${icon('package', 18)}<span>${esc(r.ok ? t('plugins.none_official', { app }) : r.why)}</span></div>`; return; }
    off.innerHTML = ''; const top = new Set(r.plugins.map((p) => p.id)); for (const p of r.plugins) if (p.part_of) HAS_PARTS.add(p.part_of);
    for (const p of r.plugins.filter((q) => !top.has(q.part_of))) {
      const n = r.plugins.filter((q) => q.part_of === p.id).length;
      const row = el(`<div class="k-plug"><div class="k-grow"><b>${esc(p.name)}</b> <span class="k-muted">${esc(p.version || '')}${p.author ? ' · ' + esc(p.author) : ''}</span>
        <div class="k-small k-muted">${esc(p.description || '')}</div>${n ? `<div class="k-small">${esc(t('plugins.parts_offer', { n }))}</div>` : ''}${p.repository ? `<button class="k-link k-small" data-repo>github.com/${esc(p.repository)}</button>` : ''}</div>
        <button class="primary k-primary" data-get>${icon('download', 14)} ${esc(t('plugins.install_one'))}</button></div>`);
      row.querySelector('[data-get]').onclick = async (e) => { e.target.disabled = true; installed(await K().plugins.installOfficial(p.id)); };
      const rp = row.querySelector('[data-repo]'); if (rp) rp.onclick = () => window.open(`https://github.com/${p.repository}`, '_blank');
      off.appendChild(row);
    }
  };
  draw();
  return root;
}

/** A plug-in list that keeps its on/off state in suite-core (<Data>/plugins.json): for programs without their own. */
export const suitePluginStore = { list: () => K().plugins.list(), setEnabled: (id, on) => K().plugins.setEnabled(id, on), remove: (id) => K().plugins.remove(id) };

/** Loads the switched-on plug-ins of a program that uses suitePluginStore; each module may export activate(api). */
export async function loadSuitePlugins(api, base = 'plugins/') {
  if (!K()) return [];
  const out = [];
  for (const p of await K().plugins.list()) {
    if (!p.enabled || p.error) continue;
    try { const m = await import(`${base}${encodeURIComponent(p.id)}/${p.main}`); if (typeof m.activate === 'function') await m.activate({ ...api, plugin: p }); out.push(p.id); }
    catch (e) { remember(`plug-in ${p.id}: ${e.message}`); toast(t('plugins.start_failed', { name: p.name, why: e.message }), 'warn'); }
  }
  return out;
}

// ---------------------------------------------------------------- shared looks for existing panels
/** Customize Theme: give the panel the suite's one theme-panel look. */
export function themePanel(elm) { elm && elm.classList.add('k-themepanel'); }
/** Manual window: give it the suite's one manual-window look. */
export function manualWindow(elm) { if (!elm) return; elm.classList.add('k-docwin'); const h = elm.firstElementChild; h && h.classList.add('k-dochead'); }
/** The sentence every theme panel uses. */
export const THEME_HINT = 'Pick a theme or change anything: the whole interface updates live and is remembered. Theme files (.uitheme) work in every Kitchen Suite program.';
/** THEME_HINT in the program's language. */
export const themeHint = () => t('theme.hint');

// ---------------------------------------------------------------- updates (Godot-style; docs/UPDATE_CONTRACT.md)
// the start window's dialog box (not its full-screen backdrop): Whisk/Pan/Colander #splash > .mini, Spatula #splash .splash, Diffuser .start
const BOOT_SELECTORS = ['#splash.open > .mini', '#splash.open > *', '#splash .splash', '.overlay .start', '.start'];
const visible = (e) => { if (!e || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return false; const r = e.getBoundingClientRect(); return r.width > 200 && r.height > 120 && r.width < innerWidth - 4; };
function bootWindow(custom) {
  if (typeof custom === 'function') { const e = custom(); if (visible(e)) return e; }
  for (const s of BOOT_SELECTORS) for (const e of document.querySelectorAll(s)) if (visible(e)) return e;
  return null;
}
/** Keeps the card just above the start window (or below it when there is no room); floats bottom-right once it closes. */
function placeCard(card, host) {
  const tick = () => {
    if (!card.isConnected) return clearInterval(t);
    if (!visible(host)) { card.classList.remove('k-update-in'); card.classList.add('k-update-float'); Object.assign(card.style, { left: '', top: '', width: '' }); return clearInterval(t); }
    const r = host.getBoundingClientRect(), h = card.offsetHeight || 64;
    const top = r.top - h - 10 >= 6 ? r.top - h - 10 : Math.min(innerHeight - h - 6, r.bottom + 10);
    Object.assign(card.style, { left: `${Math.round(r.left)}px`, top: `${Math.round(top)}px`, width: `${Math.round(r.width)}px` });
  };
  const t = setInterval(tick, 400); tick(); addEventListener('resize', tick);
}
const sizeText = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(0)} MB` : b > 1e3 ? `${(b / 1e3).toFixed(0)} kB` : '');

/**
 * Asks GitHub once (cached 6 h) whether a newer version exists on this program's channel. When one does, the start
 * window gets a banner: "Update to version X available. Would you like to install it right now?" with
 * Install now · Later · Skip this version. Offline, private repository, development build: nothing happens.
 */
export async function checkForUpdates({ bootWindow: bw, force = false } = {}) {
  const k = K(); if (!k || !k.updates) return null;
  let r; try { r = await k.updates.check(force); } catch { return null; }
  if (!r || r.status !== 'available') { if (force) toast(r && r.status === 'none' ? t('update.up_to_date', { app: STATE.app.name }) : t('update.offline')); return r; }
  document.querySelector('.k-update')?.remove();
  const host = bootWindow(bw);
  const card = el(`<div class="k-update ${host ? 'k-update-in' : 'k-update-float'}" role="status" aria-live="polite">
    <span class="k-update-ic">${icon('download', 18)}</span>
    <div class="k-update-tx"><b>${esc(t('update.title', { version: r.version }))}</b> ${esc(t('update.question'))}
      <span class="k-update-sub">${esc(t('update.sub', { app: STATE.app.name, current: r.current, version: r.version, channel: t('update.channel.' + (r.channel || 'stable')) }))}${r.asset && r.asset.size ? ' · ' + sizeText(r.asset.size) : ''} · <a href="#" data-u="notes">${esc(t('update.whats_new'))}</a></span>
      <div class="k-update-bar" hidden><i></i></div></div>
    <div class="k-update-btns"><button class="primary" data-u="install">${esc(t('update.install'))}</button><button data-u="later">${esc(t('update.later'))}</button><button data-u="skip" class="k-link">${esc(t('update.skip'))}</button></div></div>`);
  document.body.appendChild(card); if (host) placeCard(card, host);
  const close = () => card.remove();
  card.querySelector('[data-u=later]').onclick = close;
  card.querySelector('[data-u=notes]').onclick = (e) => { e.preventDefault(); k.updates.open(); };
  card.querySelector('[data-u=skip]').onclick = async () => { await k.updates.skip(r.version); close(); toast(t('update.skipped', { version: r.version })); };
  card.querySelector('[data-u=install]').onclick = async (e) => {
    const b = e.currentTarget, bar = card.querySelector('.k-update-bar'); b.disabled = true; b.textContent = t('update.downloading'); bar.hidden = false;
    const off = k.updates.onProgress((p) => { bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; });
    const res = await k.updates.install(); off();
    if (res && res.ok) { b.textContent = res.how === 'opened' ? t('update.opened') : t('update.restarting'); if (res.how === 'opened') toast(t('update.open_toast', { version: r.version, app: STATE.app.name })); }
    else { b.disabled = false; b.textContent = t('update.install'); bar.hidden = true; toast(t('update.failed', { why: (res && res.why) || t('update.unknown_error') }), 'warn'); k.updates.open(); }
  };
  return r;
}

// ---------------------------------------------------------------- suite theme (set by the Kitchen Suite Manager)
/**
 * When the Manager applies a theme to the whole suite, each program picks it up once (on start, and when its
 * window comes back into focus). Afterwards the user can still change this program's theme in Customize Theme.
 * @param {(choice:{at:number, preset?:object, uitheme?:object})=>void} apply  the program's applySuiteChoice
 */
export function syncSuiteTheme(apply) {
  const k = K(); if (!k || !k.themes) return;
  const key = `kitchen-suite-theme-at:${STATE.app.id}`;
  const get = () => { try { return +localStorage.getItem(key) || 0; } catch { return 0; } };
  const run = async () => {
    let c; try { c = await k.themes.suite(); } catch { return; }
    if (!c || !(c.at > get())) return;
    try { apply(c); localStorage.setItem(key, String(c.at)); } catch (e) { console.warn('suite theme:', e); }
  };
  run(); window.addEventListener('focus', run);
}

/** Tells the Kitchen Suite Manager which files this program opened last (Recent projects). Paths or { path, name, time }. */
export function reportRecent(list) { const k = K(); if (k && k.hub) k.hub.recent(list).catch(() => {}); }

// ---------------------------------------------------------------- languages (docs/LOCALIZATION.md)
const TRANSLATE_DOC = 'blob/main/CONTRIBUTING.md#how-to-translate-kitchen-suite';
const native = (st, code) => ((st && st.locales || []).find((l) => l.code === code) || {}).native || code;
const openTranslateDoc = () => (K() ? K().openRepo(TRANSLATE_DOC) : window.open(`https://github.com/${REPO}/${TRANSLATE_DOC}`, '_blank'));

/** Asks for a restart (the language is applied everywhere on the next start). */
export async function askRestart(language) {
  const k = K(); const name = STATE.app.name;
  const yes = await confirmBox(t('lang.restart_title'), t('lang.restart_text', { app: name, language }), t('lang.restart_now'));
  if (yes && k && k.i18n) await k.i18n.restart(); else toast(t('lang.restart_needed', { app: name, language }));
}

/** Downloads a pack with a small progress toast. Returns true when it is installed. */
async function installPack(locale, language, onProgress) {
  const k = K(); toast(t('lang.downloading', { language }));
  const off = k.i18n.onProgress((p) => p.locale === locale && onProgress && onProgress(p.p));
  const r = await k.i18n.install(locale); off();
  if (!r || !r.ok) { toast(t('lang.install_failed', { language, why: (r && r.why) || t('update.unknown_error') }), 'warn'); return false; }
  toast(t('lang.installed_toast', { language })); return true;
}

/**
 * Switches to `locale` (installing it first if needed). When a non-English pack stops being used, asks whether to keep it.
 * scope 'app' | 'suite'; clearApps = the Manager's "Apply language to entire suite".
 */
export async function switchLanguage(locale, { scope = 'app', clearApps = false, restart = true, onProgress } = {}) {
  const k = K(); if (!k || !k.i18n) return false;
  const before = await k.i18n.state(), language = native(before, locale);
  if (!before.installed.some((p) => p.locale === locale) && !(await installPack(locale, language, onProgress))) return false;
  const prev = lang().locale;
  const r = await k.i18n.choose(locale, scope, clearApps); if (!r || !r.ok) { toast((r && r.why) || 'error', 'warn'); return false; }
  const after = await k.i18n.state();
  if (prev !== 'en' && prev !== locale && after.installed.some((p) => p.locale === prev) && !after.inUse.includes(prev)) {
    const prevName = native(after, prev);
    const keep = await new Promise((res) => {
      const { box, close } = overlay(`<div><div class="k-dlg-head">${icon('languages', 18)}<b>${esc(t('lang.keep_q', { language: prevName }))}</b></div>
        <p class="k-muted">${esc(t('lang.keep_text'))}</p>
        <div class="k-row k-end k-wrap"><button data-rm>${icon('trash-2', 14)} ${esc(t('lang.remove'))}</button><button class="primary k-primary" data-keep autofocus>${esc(t('lang.keep'))}</button></div></div>`, { onClose: () => res(true) });
      box.querySelector('[data-keep]').onclick = () => { res(true); close(); };
      box.querySelector('[data-rm]').onclick = () => { res(false); close(); };
    });
    if (!keep) await k.i18n.uninstall(prev);
  }
  if (restart && locale !== prev) await askRestart(language);
  return true;
}

const fmtSize = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b > 1e3 ? `${Math.round(b / 1e3)} kB` : b ? `${b} B` : '');
/**
 * Preferences ▸ Language. The same pane in every program and in the Manager (suiteToggle: true adds
 * "Apply language to entire suite").
 * @param {{rerender?:()=>void, suiteToggle?:boolean}} o
 */
export function languagePane(o = {}) {
  const k = K(), app = STATE.app.name, cur = lang();
  const root = el(`<div class="k-pane k-lang"><div class="k-lang-now"></div><div class="k-lang-scope"></div>
    <div class="k-sect">${esc(t('lang.installed'))}</div><div class="k-lang-inst"><div class="k-muted">${esc(t('plugins.loading'))}</div></div>
    <div class="k-sect">${esc(t('lang.available'))} <span class="k-grow"></span><button class="k-link" data-refresh>${icon('refresh-cw', 13)} ${esc(t('lang.refresh'))}</button></div>
    <div class="k-lang-av"><div class="k-muted">${esc(t('lang.loading'))}</div></div>
    <div class="k-row k-wrap"><button data-file ${k ? '' : 'disabled'}>${icon('upload', 14)} ${esc(t('lang.install_file'))}</button><span class="k-grow"></span><button class="k-link" data-howto>${esc(t('lang.translate_link'))}</button></div></div>`);
  root.querySelector('[data-howto]').onclick = openTranslateDoc;
  if (!k || !k.i18n) { root.querySelector('.k-lang-av').innerHTML = `<div class="k-muted">${esc(t('plugins.desktop_only'))}</div>`; return root; }
  let st = null, scope = 'app';
  const scopeBox = root.querySelector('.k-lang-scope');
  const rerender = () => (o.rerender ? o.rerender() : draw(false));
  const use = async (locale, btn) => {
    if (btn) btn.disabled = true;
    const bar = btn && btn.closest('.k-lang-row') && btn.closest('.k-lang-row').querySelector('.k-update-bar');
    if (bar) bar.hidden = false;
    const ok = await switchLanguage(locale, { scope: o.suiteToggle ? 'suite' : scope, clearApps: !!(o.suiteToggle && root.querySelector('[data-all]') && root.querySelector('[data-all]').checked),
      onProgress: (p) => { if (bar) bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; } });
    if (!ok && btn) btn.disabled = false;
    rerender();
  };
  const row = (p, kind) => {
    const active = st.locale ? p.locale === st.locale : p.locale === 'en';
    const pct = p.completion && typeof p.completion.overall === 'number' ? p.completion.overall : null;
    const meta = [p.locale === 'en' ? t('lang.built_in') : '', pct !== null && p.locale !== 'en' ? t('lang.complete', { n: pct }) : '', fmtSize(p.bytes || p.size || 0)].filter(Boolean).join(' · ');
    const r = el(`<div class="k-plug k-lang-row ${active ? 'on' : ''}"><div class="k-grow"><b lang="${esc(p.locale)}" dir="${esc(p.dir || 'ltr')}">${esc(p.native)}</b> <span class="k-muted">${esc(p.name || '')}</span>
      ${active ? `<span class="k-badge">${esc(t('lang.in_use'))}</span>` : ''}${p.draft ? `<span class="k-badge k-draft">${esc(t('lang.draft'))}</span>` : ''}
      <div class="k-small k-muted">${esc(meta)}</div><div class="k-update-bar" hidden><i></i></div></div>
      ${kind === 'inst' && !active ? `<button class="primary k-primary" data-use>${esc(t('lang.use'))}</button>` : ''}
      ${kind === 'inst' && !active && p.locale !== 'en' && !st.inUse.includes(p.locale) ? `<button class="k-ghost" data-rm title="${esc(t('lang.uninstall'))}">${icon('trash-2', 14)}</button>` : ''}
      ${kind === 'av' ? `<button class="primary k-primary" data-get>${icon('download', 14)} ${esc(t('lang.install_use'))}</button>` : ''}</div>`);
    const u = r.querySelector('[data-use]'); if (u) u.onclick = () => use(p.locale, u);
    const g = r.querySelector('[data-get]'); if (g) g.onclick = () => use(p.locale, g);
    const d = r.querySelector('[data-rm]'); if (d) d.onclick = async () => {
      if (!(await confirmBox(t('lang.uninstall_q', { language: p.native }), t('lang.uninstall_text'), t('lang.uninstall')))) return;
      const x = await k.i18n.uninstall(p.locale); if (x && x.ok === false) toast(x.why, 'warn'); rerender();
    };
    return r;
  };
  const draw = async (force) => {
    st = await k.i18n.state();
    const now = root.querySelector('.k-lang-now'), shownName = native(st, cur.locale);
    now.innerHTML = `<p>${icon('languages', 16)}<span>${t('lang.current', { app: esc(app), language: esc(shownName) })}</span></p>`
      + (cur.missing ? `<div class="k-warn">${icon('triangle-alert', 16)}<span>${t('lang.missing', { language: esc(native(st, cur.missing)), app: esc(app) })}</span></div>` : '')
      + (cur.draft ? `<div class="k-note">${t('lang.draft_note')}</div>` : '');
    const tr = now.querySelector('[data-k=translate]'); if (tr) tr.onclick = (e) => { e.preventDefault(); openTranslateDoc(); };
    if (o.suiteToggle) scopeBox.innerHTML = `<label class="k-check"><input type="checkbox" data-all checked> <span><b>${esc(t('lang.apply_suite'))}</b><br><span class="k-small k-muted">${esc(t('lang.apply_suite_note'))}</span></span></label>`;
    else {
      scope = st.scope === 'suite' || !st.scope ? 'suite' : 'app';
      scopeBox.innerHTML = `<div class="k-row k-wrap"><span class="k-muted">${esc(t('lang.scope'))}</span>
        <label class="k-check"><input type="radio" name="kls" value="app" ${scope === 'app' ? 'checked' : ''}> ${esc(t('lang.scope_app', { app }))}</label>
        <label class="k-check"><input type="radio" name="kls" value="suite" ${scope === 'suite' ? 'checked' : ''}> ${esc(t('lang.scope_suite'))}</label></div>`;
      scopeBox.querySelectorAll('input').forEach((i) => (i.onchange = () => { scope = i.value; }));
    }
    const inst = root.querySelector('.k-lang-inst'); inst.innerHTML = '';
    for (const p of st.installed) inst.appendChild(row({ ...p, native: native(st, p.locale), name: (st.locales.find((l) => l.code === p.locale) || {}).name, dir: (st.locales.find((l) => l.code === p.locale) || {}).dir }, 'inst'));
    const av = root.querySelector('.k-lang-av');
    if (!force) av.innerHTML = `<div class="k-muted">${esc(t('lang.loading'))}</div>`;
    const a = await k.i18n.available(!!force);
    const have = new Set(st.installed.map((p) => p.locale)), more = (a.packs || []).filter((p) => !have.has(p.locale));
    av.innerHTML = a.offline && !more.length ? `<div class="k-empty">${icon('triangle-alert', 18)}<span>${esc(t('lang.offline'))}</span></div>` : more.length ? '' : `<div class="k-muted">${esc(t('lang.none_more'))}</div>`;
    for (const p of more) av.appendChild(row(p, 'av'));
  };
  root.querySelector('[data-refresh]').onclick = () => draw(true);
  root.querySelector('[data-file]').onclick = async () => { const r = await k.i18n.installFile(); if (r && r.ok) { toast(t('lang.installed_toast', { language: r.locale })); rerender(); } else if (r && !r.canceled) toast(r.why, 'warn'); };
  draw(false);
  return root;
}
/** The Language tab every program adds to its Preferences. */
export const languageTab = () => ({ id: 'language', label: t('prefs.tab.language'), icon: 'languages' });

/**
 * First start: no language chosen yet (in this program or by the Manager for the whole suite) → a small picker on top of
 * the start window, in each language's own name. English is instant; another language downloads its pack, then the
 * page reloads in that language. Offline, the program continues in English and says how to install the pack later.
 */
export async function firstStartLanguage({ force = false } = {}) {
  const k = K(); if (!k || !k.i18n) return;
  let st; try { st = await k.i18n.state(); } catch { return; }
  if (st.locale && !force) return;
  const pick = st.system || 'en';
  const opts = st.locales.map((l) => `<button class="k-langopt ${l.code === pick ? 'on' : ''}" data-l="${esc(l.code)}" lang="${esc(l.code)}" dir="${esc(l.dir)}">${esc(l.native)}</button>`).join('');
  const ov = el(`<div class="k-overlay k-firstlang"><div class="k-dlg" role="dialog" aria-modal="true">
    <div class="k-dlg-head">${icon('languages', 18)}<b>Choose your language</b></div>
    <div class="k-langgrid">${opts}</div>
    <p class="k-small k-muted">${esc(t('lang.pick_sub'))} ${esc(t('lang.pick_draft'))}</p>
    <div class="k-update-bar" hidden><i></i></div>
    <div class="k-row k-end"><button class="primary k-primary" data-go>${esc(t('lang.pick_continue'))}</button></div></div></div>`);
  document.body.appendChild(ov);
  let sel = pick;
  ov.querySelectorAll('[data-l]').forEach((b) => (b.onclick = () => { sel = b.dataset.l; ov.querySelectorAll('[data-l]').forEach((x) => x.classList.toggle('on', x === b)); }));
  ov.querySelector('[data-go]').onclick = async (e) => {
    const go = e.currentTarget; go.disabled = true;
    if (sel === 'en') { await k.i18n.choose('en', 'suite'); ov.remove(); return; }
    const bar = ov.querySelector('.k-update-bar'); bar.hidden = false;
    const ok = await installPack(sel, native(st, sel), (p) => { bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; });
    await k.i18n.choose(sel, 'suite');
    if (ok) { location.reload(); return; }
    toast(t('lang.offline_fallback', { language: native(st, sel), app: STATE.app.name }), 'warn'); ov.remove();
  };
}
