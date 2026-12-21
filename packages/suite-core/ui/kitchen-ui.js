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
// Styling: kitchen-ui.css (uses the theme colours every program already defines: --panel, --acc, --text …).
import { icon, ICONS } from './icons.js';
export { icon };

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
  // after the window is up, never before: offline or not, the program starts at full speed
  if (o.updates !== false) setTimeout(() => checkForUpdates({ bootWindow: o.bootWindow }), o.updateDelay ?? 2500);
  return STATE.info;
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
  const box = el('<div class="k-tb" role="group" aria-label="Claude Code, report a bug, help"></div>');
  (claude || help).parentNode.insertBefore(box, claude || help);
  const bugBtn = bug || el(`<button id="kBugBtn" data-doc="report-bug"></button>`);
  const prep = (b, ic, label) => {
    b.className = 'k-tbtn'; b.innerHTML = icon(ic, 16); b.setAttribute('aria-label', label);
    if (!b.title && !b.dataset.tip) b.title = label;
    box.appendChild(b);
  };
  if (claude) { prep(claude, 'bot', 'Claude Code'); claude.classList.add('k-claude'); }
  prep(bugBtn, 'bug', 'Report a bug');
  const bugTip = 'Report a bug: describe what happened, and it opens a ready-made issue on GitHub (nothing is sent by itself)';
  if (claude && claude.dataset.tip !== undefined) { bugBtn.dataset.tip = bugTip; bugBtn.removeAttribute('title'); } else bugBtn.title = bugTip;
  prep(help, 'circle-help', 'Help');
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
  d.title = tip || (state === 'on' ? 'Claude is connected' : 'On, waiting for Claude Code');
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
export function confirmBox(title, text = '', ok = 'OK') {
  return new Promise((res) => {
    const { box, close } = overlay(`<div><div class="k-dlg-head"><b>${esc(title)}</b></div>${text ? `<p class="k-muted">${esc(text)}</p>` : ''}
      <div class="k-row k-end"><button data-n>Cancel</button><button class="primary k-primary" data-y autofocus>${esc(ok)}</button></div></div>`, { onClose: () => res(false) });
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
    <div class="k-dlg-head">${icon('bug', 18)}<b>Report a bug in ${esc(a.name)}</b><span class="k-grow"></span><button class="k-x" data-x aria-label="Close">${icon('x', 16)}</button></div>
    <p class="k-muted">Tell us what went wrong. <b>Open on GitHub</b> opens a ready-made issue in your browser on <b>github.com/${REPO}</b> (you need a free GitHub account); nothing is sent until you press <i>Submit</i> there. No account? <b>Copy report</b> and send it to the developer.</p>
    <label class="k-field"><span>Short title</span><input data-f="title" maxlength="100" placeholder="e.g. Export to Godot crashes with an empty kit" autofocus></label>
    <label class="k-field"><span>What did you do, and what happened?</span><textarea data-f="steps" rows="5" placeholder="1. Open …&#10;2. Click …&#10;3. The window …"></textarea></label>
    <label class="k-field"><span>What did you expect instead?</span><textarea data-f="expected" rows="2"></textarea></label>
    <details class="k-sys"><summary>System information that is included (${esc(a.name)} ${esc(a.version)}, ${esc(osLabel() || 'your system')})</summary><pre>${esc(sys)}</pre></details>
    <label class="k-check"><input type="checkbox" data-f="fix"> I'd like to fix this myself and send a pull request</label>
    <div class="k-row k-end"><button data-copy>${icon('copy', 14)} Copy report</button><button data-x>Cancel</button><button class="primary k-primary" data-go>${icon('external-link', 14)} Open on GitHub</button></div>
  </div>`, { wide: true });
  const v = (k) => box.querySelector(`[data-f=${k}]`);
  const data = () => ({ title: v('title').value.trim(), steps: v('steps').value.trim(), expected: v('expected').value.trim(), extra: sys, fix: v('fix').checked });
  const text = () => { const d = data(); return `${d.title || 'Bug report'}\n\nWhat happened:\n${d.steps}\n\nExpected:\n${d.expected}\n\n${sys}${d.fix ? '\n\nI would like to fix it myself.' : ''}`; };
  box.querySelectorAll('[data-x]').forEach((b) => (b.onclick = close));
  box.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(text()); toast('Report copied: paste it into a message or an issue'); } catch { toast('Could not copy the report', 'warn'); } };
  box.querySelector('[data-go]').onclick = async () => {
    const d = data(); if (!d.steps) { v('steps').focus(); v('steps').classList.add('k-need'); return; }
    const url = issueUrl(d);
    const r = K() ? await K().openIssue(url) : (window.open(url, '_blank'), { ok: true });
    if (r && r.ok === false) toast(r.why || 'Could not open the browser', 'warn'); else { toast('GitHub opened in your browser: check the form and press Submit'); close(); }
  };
}

// ---------------------------------------------------------------- Preferences frame
const SECTION_ICONS = { general: 'settings', interface: 'layout-dashboard', project: 'package', addons: 'puzzle', plugins: 'plug', claude: 'bot', windows: 'monitor',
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
    <div class="k-prefs-head"><b>${esc(o.title || 'Preferences')}</b><span class="k-grow"></span><button class="k-x" data-kclose aria-label="Close">${icon('x', 16)}</button></div>
    <nav class="k-prefs-nav">${tabs}</nav>
    <div class="k-prefs-body"></div>
    <div class="k-prefs-foot">${o.footer || ''}<span class="k-grow"></span><button class="primary k-primary" data-kclose data-x>Done</button></div></div>`;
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
    <p class="k-muted">${o.intro || `Add-ons are parts of ${esc(STATE.app.name)} that are <b>already included</b> in the download. They are off until you switch them on here, like Blender's add-ons. Nothing is downloaded.`}</p>
    <div class="k-cards"></div></div>`);
  const list = root.querySelector('.k-cards');
  if (!o.addons.length) list.appendChild(el(`<div class="k-empty">${icon('puzzle', 18)}<span>${esc(STATE.app.name)} has no add-ons yet. Built-in features that you switch on will appear here.</span></div>`));
  for (const a of o.addons) {
    const card = el(`<div class="k-card ${a.on ? 'on' : ''}" data-addon="${esc(a.id)}">
      <div class="k-card-head"><label class="k-switch"><input type="checkbox" ${a.on ? 'checked' : ''}><i></i></label>${icon(a.icon || 'puzzle', 16)}<b>${esc(a.name)}</b><span class="k-badge">built in</span></div>
      <div class="k-muted">${a.summary}</div>${a.details ? `<div class="k-small">${a.details}</div>` : ''}
      ${a.settings ? `<div class="k-card-settings">${a.settings}</div>` : ''}
      <div class="k-row k-reload" hidden><span class="k-muted k-grow">Reload ${esc(STATE.app.name)} to add or remove its panels. Save your work first.</span><button class="primary k-primary">${icon('refresh-cw', 14)} Reload now</button></div></div>`);
    const box = card.querySelector('input');
    box.onchange = async () => { card.classList.toggle('on', box.checked); try { await a.toggle(box.checked); } catch (e) { toast(e.message || String(e), 'warn'); }
      if (a.needsReload) card.querySelector('.k-reload').hidden = false; };
    card.querySelector('.k-reload button').onclick = () => (a.onReload ? a.onReload() : location.reload());
    list.appendChild(card); a.mount && a.mount(card);
  }
  return root;
}

// ---------------------------------------------------------------- Plug-ins (external, installed by the user)
/**
 * @param {{list:()=>Promise<any[]>, setEnabled:(id:string,on:boolean)=>any, remove?:(id:string)=>any, rerender:()=>void,
 *          reloadNote?:string, onReload?:()=>void, before?:string|HTMLElement, folderNote?:string, canInstall?:boolean}} o
 */
export function pluginsPane(o) {
  const app = STATE.app.name, native = !!K() && o.canInstall !== false;
  const root = el(`<div class="k-pane">
    <div class="k-before"></div>
    <div class="k-warn">${icon('triangle-alert', 16)}<span><b>Plug-ins are programs written by other people.</b> They can do anything ${esc(app)} can. Only install plug-ins you trust.</span></div>
    <div class="k-sect">Installed</div><div class="k-plist"><div class="k-muted">Loading…</div></div>
    <div class="k-row k-wrap">
      <button class="primary k-primary" data-inst ${native ? '' : 'disabled'}>${icon('upload', 14)} Install plug-in…</button>
      <button data-instdir ${native ? '' : 'disabled'}>${icon('folder-open', 14)} Install folder…</button>
      <button data-folder ${native ? '' : 'disabled'}>${icon('folder-open', 14)} Open plug-ins folder</button>
      <span class="k-grow"></span><button data-reload>${icon('refresh-cw', 14)} Reload ${esc(app)} to apply</button></div>
    <div class="k-small k-muted">${o.folderNote || `A plug-in is a <b>.zip</b> or a folder with a <code>plugin.json</code>, or a single <b>.js</b> file. Changes apply after reloading ${esc(app)}.`}</div>
    <div class="k-sect">Official plug-ins <span class="k-grow"></span><button class="k-link" data-refresh>${icon('refresh-cw', 13)} Refresh</button></div>
    <div class="k-official"><div class="k-muted">Press Refresh to see the official plug-ins (needs the internet).</div></div>
    <div class="k-small k-muted">Official plug-ins live in their own GitHub repositories and are listed in the Kitchen Suite plug-in registry. <button class="k-link" data-howto>How to make one</button></div>
  </div>`);
  if (o.before) { const b = root.querySelector('.k-before'); typeof o.before === 'string' ? (b.innerHTML = o.before) : b.appendChild(o.before); }
  const plist = root.querySelector('.k-plist');
  const draw = async () => {
    let items = []; try { items = await o.list(); } catch (e) { plist.innerHTML = `<div class="k-muted">${esc(e.message || e)}</div>`; return; }
    plist.innerHTML = items.length ? '' : `<div class="k-empty">${icon('plug', 18)}<span>No plug-ins installed yet.</span></div>`;
    for (const p of items) {
      const row = el(`<div class="k-plug ${p.error ? 'bad' : ''}"><label class="k-switch"><input type="checkbox" ${p.enabled ? 'checked' : ''} ${p.error ? 'disabled' : ''}><i></i></label>
        <div class="k-grow"><b>${esc(p.name || p.id)}</b> <span class="k-muted">${esc(p.version || '')}${p.author ? ' · ' + esc(p.author) : ''}</span><div class="k-small k-muted">${esc(p.error || p.description || '')}</div></div>
        <button class="k-ghost" data-rm title="Uninstall">${icon('trash-2', 14)}</button></div>`);
      row.querySelector('input').onchange = async (e) => { await o.setEnabled(p.id, e.target.checked); toast(`Reload ${app} to apply`); };
      row.querySelector('[data-rm]').onclick = async () => {
        if (!(await confirmBox(`Uninstall the plug-in “${p.name || p.id}”?`, 'Its files are removed from the plug-ins folder.', 'Uninstall'))) return;
        await (o.remove ? o.remove(p.id) : K().plugins.remove(p.id)); o.rerender();
      };
      plist.appendChild(row);
    }
  };
  const installed = async (r) => {
    if (!r || r.canceled) return;
    if (!r.ok) return toast(r.why || 'The plug-in could not be installed', 'warn');
    try { await o.setEnabled(r.id, true); } catch { /* the app may switch new plug-ins on by itself */ }
    toast(`Installed “${r.name}”: reload ${app} to use it`); o.rerender();
  };
  root.querySelector('[data-inst]').onclick = async () => installed(await K().plugins.install('file'));
  root.querySelector('[data-instdir]').onclick = async () => installed(await K().plugins.install('folder'));
  root.querySelector('[data-folder]').onclick = () => K().plugins.openFolder();
  root.querySelector('[data-reload]').onclick = () => (o.onReload ? o.onReload() : location.reload());
  root.querySelector('[data-howto]').onclick = () => (K() ? K().openRepo('blob/main/docs/PLUGINS.md') : window.open(`https://github.com/${REPO}/blob/main/docs/PLUGINS.md`));
  const off = root.querySelector('.k-official');
  root.querySelector('[data-refresh]').onclick = async () => {
    if (!K()) { off.innerHTML = '<div class="k-muted">Official plug-ins are installed by the desktop program.</div>'; return; }
    off.innerHTML = '<div class="k-muted">Loading the official list…</div>';
    const r = await K().plugins.official();
    if (!r.plugins.length) { off.innerHTML = `<div class="k-empty">${icon('package', 18)}<span>${esc(r.ok ? `No official plug-ins for ${app} yet.` : r.why)}</span></div>`; return; }
    off.innerHTML = '';
    for (const p of r.plugins) {
      const row = el(`<div class="k-plug"><div class="k-grow"><b>${esc(p.name)}</b> <span class="k-muted">${esc(p.version || '')}${p.author ? ' · ' + esc(p.author) : ''}</span>
        <div class="k-small k-muted">${esc(p.description || '')}</div>${p.repository ? `<button class="k-link k-small" data-repo>github.com/${esc(p.repository)}</button>` : ''}</div>
        <button class="primary k-primary" data-get>${icon('download', 14)} Install</button></div>`);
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
    catch (e) { remember(`plug-in ${p.id}: ${e.message}`); toast(`The plug-in “${p.name}” could not start: ${e.message}`, 'warn'); }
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
  if (!r || r.status !== 'available') { if (force) toast(r && r.status === 'none' ? `${STATE.app.name} is up to date.` : 'Could not check for updates (offline?).'); return r; }
  document.querySelector('.k-update')?.remove();
  const host = bootWindow(bw);
  const card = el(`<div class="k-update ${host ? 'k-update-in' : 'k-update-float'}" role="status" aria-live="polite">
    <span class="k-update-ic">${icon('download', 18)}</span>
    <div class="k-update-tx"><b>Update to version ${esc(r.version)} available.</b> Would you like to install it right now?
      <span class="k-update-sub">${esc(STATE.app.name)} ${esc(r.current)} → ${esc(r.version)} · ${esc(r.channel === 'stable' ? 'stable' : r.channel)} channel${r.asset && r.asset.size ? ' · ' + sizeText(r.asset.size) : ''} · <a href="#" data-u="notes">What's new</a></span>
      <div class="k-update-bar" hidden><i></i></div></div>
    <div class="k-update-btns"><button class="primary" data-u="install">Install now</button><button data-u="later">Later</button><button data-u="skip" class="k-link">Skip this version</button></div></div>`);
  document.body.appendChild(card); if (host) placeCard(card, host);
  const close = () => card.remove();
  card.querySelector('[data-u=later]').onclick = close;
  card.querySelector('[data-u=notes]').onclick = (e) => { e.preventDefault(); k.updates.open(); };
  card.querySelector('[data-u=skip]').onclick = async () => { await k.updates.skip(r.version); close(); toast(`Version ${r.version} skipped. You will be told about the next one.`); };
  card.querySelector('[data-u=install]').onclick = async (e) => {
    const b = e.currentTarget, bar = card.querySelector('.k-update-bar'); b.disabled = true; b.textContent = 'Downloading…'; bar.hidden = false;
    const off = k.updates.onProgress((p) => { bar.firstElementChild.style.width = `${Math.round(p * 100)}%`; });
    const res = await k.updates.install(); off();
    if (res && res.ok) { b.textContent = res.how === 'opened' ? 'Opened' : 'Restarting…'; if (res.how === 'opened') toast(`The ${r.version} download is open: finish the installation, then start ${STATE.app.name} again.`); }
    else { b.disabled = false; b.textContent = 'Install now'; bar.hidden = true; toast(`Could not install the update: ${(res && res.why) || 'unknown error'}. The release page opens instead.`, 'warn'); k.updates.open(); }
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
